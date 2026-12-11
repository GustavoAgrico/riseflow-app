// Ligações automáticas do agente (uma por vez por conta, dentro do horário configurado):
//   1. confirmar: horários de amanhã ainda não confirmados (marcados com telefone)
//   2. qualificar: leads novos (últimos 7 dias) que ainda não receberam ligação
//   3. reativar: clientes que compraram há mais de N dias e não foram chamados nesse período
const { supabase, isConfigured } = require('../supabaseClient')
const slots = require('../schedulingAgent/slots')
const agent = require('./agent')
const telephony = require('./telephony')
const { inWindow } = require('../aiCallQueue')

const TICK_MS = 60_000
const DAY = 86_400_000

async function callsToday(userId, now) {
  const since = new Date(`${slots.brtNow(now).date}T03:00:00Z`).toISOString()
  const { count } = await supabase.from('ai_calls').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('engine', 'proprio').gte('created_at', since)
  return count || 0
}

async function alreadyCalled(userId, field, ids, purpose, sinceIso) {
  if (!ids.length) return new Set()
  let q = supabase.from('ai_calls').select(field).eq('user_id', userId).eq('engine', 'proprio').eq('purpose', purpose).in(field, ids)
  if (sinceIso) q = q.gte('created_at', sinceIso)
  const { data } = await q
  return new Set((data || []).map(r => r[field]))
}

// Próxima ligação da conta (ou null). Exportada para teste.
async function nextTarget(cfg, userId, now = new Date()) {
  if (cfg.auto_confirm) {
    const tomorrow = slots.addDays(slots.brtNow(now).date, 1)
    const { data } = await supabase.from('meetings').select('id, contact_phone, source').eq('user_id', userId).eq('date', tomorrow).eq('status', 'agendado')
      .not('contact_phone', 'is', null).limit(30)
    const list = (data || []).filter(m => m.source !== 'teste' && agent.digits(m.contact_phone).length >= 10)
    const done = await alreadyCalled(userId, 'meeting_id', list.map(m => m.id), 'confirmar')
    const m = list.find(x => !done.has(x.id))
    if (m) return { purpose: 'confirmar', target: await agent.targetFromMeeting(userId, m.id) }
  }
  if (cfg.auto_qualify) {
    const { data } = await supabase.from('clients').select('id, phone').eq('user_id', userId).eq('stage', 'lead').not('phone', 'is', null)
      .gte('created_at', new Date(now.getTime() - 7 * DAY).toISOString()).order('created_at', { ascending: false }).limit(40)
    const list = (data || []).filter(c => agent.digits(c.phone).length >= 10)
    const done = await alreadyCalled(userId, 'client_id', list.map(c => c.id), 'qualificar')
    for (const c of list.filter(x => !done.has(x.id))) {
      if (await require('../lgpd/consent').canMarket(userId, { phone: c.phone }).catch(() => true)) return { purpose: 'qualificar', target: await agent.targetFromClient(userId, c.id) }
    }
  }
  if (cfg.auto_reactivate) {
    const cut = new Date(now.getTime() - cfg.reactivate_after_days * DAY).toISOString()
    const { data } = await supabase.from('clients').select('id, phone').eq('user_id', userId).not('won_at', 'is', null).lt('won_at', cut)
      .lt('updated_at', cut).not('phone', 'is', null).order('won_at', { ascending: true }).limit(40)
    const list = (data || []).filter(c => agent.digits(c.phone).length >= 10)
    const done = await alreadyCalled(userId, 'client_id', list.map(c => c.id), 'reativar', cut)
    for (const c of list.filter(x => !done.has(x.id))) {
      if (await require('../lgpd/consent').canMarket(userId, { phone: c.phone }).catch(() => true)) return { purpose: 'reativar', target: await agent.targetFromClient(userId, c.id) }
    }
  }
  return null
}

async function tick(now = new Date()) {
  if (!isConfigured || !telephony.enabled()) return
  const { data, error } = await supabase.from('voice_agent').select('user_id').eq('enabled', true).not('sip_host', 'is', null)
    .or('auto_confirm.eq.true,auto_qualify.eq.true,auto_reactivate.eq.true')
  if (error) { if (!agent.isMissing(error)) console.warn('[ligação] fila:', error.message); return }
  for (const { user_id: userId } of data || []) {
    try {
      if (telephony.activeCount(userId)) continue
      const cfg = await agent.getConfig(userId)
      if (!agent.sipReady(cfg) || !inWindow(now, `${cfg.call_days} ${cfg.call_start}-${cfg.call_end}`)) continue
      if ((await callsToday(userId, now)) >= cfg.max_per_day) continue
      const next = await nextTarget(cfg, userId, now)
      if (!next) continue
      await telephony.placeCall({ userId, ...next, source: 'fila' }).catch(e => console.warn('[ligação] fila não discou:', e.message))
    } catch (e) {
      console.warn('[ligação] fila:', e.message)
    }
  }
}

let timer = null
function start() {
  if (timer || !telephony.enabled()) return
  telephony.start()
  timer = setInterval(() => tick().catch(() => {}), TICK_MS)
  console.log('[ligação] fila automática ativa (confirmar, qualificar, reativar)')
}

module.exports = { nextTarget, tick, start }
