// Motor de agendamentos server-side.
// Verifica agendamentos vencidos a cada minuto para TODOS os usuários.
// Substitui o dispatch client-side (setInterval no browser) da página Schedules.
const { supabase, isConfigured } = require('./supabaseClient')
const { sendText } = require('./whatsapp/send')
const { sendPush } = require('./pushSender')
const usage = require('./usage')

const POLL_INTERVAL_MS = 60_000

const pad = n => String(n).padStart(2, '0')
const dstr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

// A data/hora do agendamento é digitada no horário de Brasília, mas a VM roda em UTC.
// Antes o motor comparava em UTC e disparava 3h adiantado. Mesmo padrão do resto do
// servidor (UTC−3, o Brasil não tem horário de verão desde 2019).
function brt(d = new Date()) {
  const b = new Date(d.getTime() - 3 * 3600_000)
  return { date: b.toISOString().slice(0, 10), time: `${pad(b.getUTCHours())}:${pad(b.getUTCMinutes())}`, hour: b.getUTCHours() }
}

// O agendamento já venceu? Compara "AAAA-MM-DD HH:MM" no horário de Brasília.
function isDue(row, now = new Date()) {
  if (!row?.send_date) return false
  const n = brt(now)
  return `${row.send_date} ${String(row.send_time || '00:00').slice(0, 5)}` <= `${n.date} ${n.time}`
}

const LIMIT_REASON = 'Não enviado: o plano desta conta não permite mais envios (teste grátis encerrado ou limite atingido).'

function nextDate(dateStr, freq) {
  const d = new Date(dateStr + 'T00:00:00')
  if      (freq === 'diario')  d.setDate(d.getDate() + 1)
  else if (freq === 'semanal') d.setDate(d.getDate() + 7)
  else if (freq === 'mensal')  d.setMonth(d.getMonth() + 1)
  else if (freq === 'segsex')  { do { d.setDate(d.getDate() + 1) } while (d.getDay() === 0 || d.getDay() === 6) }
  else                         d.setDate(d.getDate() + 1)
  return dstr(d)
}

function substitute(template, ctx) {
  return String(template ?? '')
    .replace(/\{+nome\}+/gi,     ctx.name    || 'Cliente')
    .replace(/\{+empresa\}+/gi,  ctx.company || '')
    .replace(/\{+telefone\}+/gi, ctx.phone   || '')
}

async function tick() {
  if (!isConfigured) return
  try {
    const now = new Date()
    const { date: todayStr, hour } = brt(now)

    // Busca todos os agendamentos pendentes cuja data já passou ou é hoje
    const { data: rows } = await supabase
      .from('schedules')
      .select('*')
      .eq('status', 'agendado')
      .lte('send_date', todayStr)

    if (!rows?.length) return

    for (const r of rows) {
      // Verifica se o horário chegou (horário de Brasília)
      if (!isDue(r, now)) continue

      // Horário comercial (8h–18h)
      if (r.business_hours && (hour < 8 || hour >= 18)) continue

      // Limite do plano: antes só pulava e o agendamento ficava "Agendado" para sempre.
      // Agora marca como falhou e diz o motivo na tela.
      if (!(await usage.canSend(r.user_id))) {
        await supabase.from('schedules').update({ status: 'falhou', error: LIMIT_REASON }).eq('id', r.id)
        console.warn(`[schedule] ${r.id} não enviado: limite do plano (user ${r.user_id})`)
        continue
      }

      // Busca nome da empresa do contato (melhor esforço)
      const { data: contact } = await supabase
        .from('clients')
        .select('name, company')
        .eq('user_id', r.user_id)
        .ilike('phone', `%${String(r.phone ?? '').replace(/\D/g, '')}%`)
        .maybeSingle()

      const ctx = { name: r.name || contact?.name || 'Cliente', phone: r.phone || '', company: contact?.company || '' }
      const text = substitute(r.msg, ctx)

      try {
        const number = String(r.phone).replace(/\D/g, '')
        const out = await sendText(r.user_id, number, text)
        // No oficial não existe eco do celular: guarda no Chat aqui.
        if (out.provider === 'cloud') await require('./flowEngine').saveSentMessage({ jid: number, userId: r.user_id, contact: { name: ctx.name } }, text, out.key?.id)
        await usage.increment(r.user_id)

        const nowIso = now.toISOString()
        if (r.type === 'recorrente') {
          const nd = nextDate(r.send_date, r.freq)
          const ended = r.end_date && nd > r.end_date
          await supabase.from('schedules').update(
            ended
              ? { status: 'enviado', last_sent_at: nowIso }
              : { send_date: nd, last_sent_at: nowIso }
          ).eq('id', r.id)
        } else {
          await supabase.from('schedules').update({ status: 'enviado', last_sent_at: nowIso }).eq('id', r.id)
        }
        console.log(`[schedule] enviado para ${r.phone} (user ${r.user_id})`)
      } catch (e) {
        const why = e?.response?.data?.error || e?.response?.data?.message || e.message
        await supabase.from('schedules').update({ status: 'falhou', error: `Não enviado: ${String(why).slice(0, 200)}` }).eq('id', r.id)
        console.error(`[schedule] falha ao enviar para ${r.phone}:`, e.message)
      }
    }
  } catch (e) {
    console.error('[schedule] erro no tick:', e.message)
  }
}

const notifiedSet = new Set()

async function reminderTick() {
  if (!isConfigured) return
  try {
    const now = new Date()
    const in15 = new Date(now.getTime() + 15 * 60_000)
    const { date: todayStr, time: nowTime } = brt(now)
    const { time: futTime } = brt(in15)

    const { data: upcoming } = await supabase
      .from('schedules')
      .select('id, user_id, name, send_date, send_time')
      .eq('status', 'agendado')
      .eq('send_date', todayStr)
      .gte('send_time', nowTime)
      .lte('send_time', futTime)

    for (const s of (upcoming ?? [])) {
      const key = `${s.id}-${s.send_date}`
      if (notifiedSet.has(key)) continue
      notifiedSet.add(key)
      sendPush(s.user_id, {
        title: 'Lembrete de agendamento',
        body: `${s.name || 'Agendamento'} às ${s.send_time}`,
      }).catch(() => {})
    }

    const { data: tasks } = await supabase
      .from('crm_tasks')
      .select('id, user_id, title, due_date')
      .eq('done', false)
      .not('due_date', 'is', null)

    for (const t of (tasks ?? [])) {
      const due = new Date(t.due_date)
      if (due < now || due > in15) continue
      const key = `task-${t.id}`
      if (notifiedSet.has(key)) continue
      notifiedSet.add(key)
      sendPush(t.user_id, {
        title: 'Lembrete de tarefa',
        body: t.title || 'Tarefa pendente',
      }).catch(() => {})
    }

    if (notifiedSet.size > 500) notifiedSet.clear()
  } catch (e) {
    console.error('[reminder] erro:', e.message)
  }
}

function start() {
  if (!isConfigured) {
    console.warn('[schedule] Supabase não configurado — motor de agendamentos desativado')
    return
  }
  tick()
  reminderTick()
  setInterval(tick, POLL_INTERVAL_MS)
  setInterval(reminderTick, POLL_INTERVAL_MS)
  console.log('[schedule] motor iniciado — verifica a cada 60s (envios + lembretes push)')
}

module.exports = { start, tick, brt, isDue, LIMIT_REASON }
