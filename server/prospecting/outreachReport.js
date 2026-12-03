// Relatório da Abordagem (Prospecção → Abordagem → Resultados).
// Responde: quantos responderam, qual tipo de mensagem funciona melhor (diagnóstico,
// IA, modelo, escrita à mão), abertura x follow-up, melhor horário/dia, segmento e
// quais aberturas tiveram resposta.
//
// Crédito da resposta: quando o lead responde, TODAS as mensagens enviadas a ele viram
// "respondeu" (outreach.onInbound). A resposta conta só para a ÚLTIMA mensagem enviada
// antes dela — se respondeu depois do follow-up, o mérito é do follow-up.
const { supabase } = require('../supabaseClient')

const TZ_OFFSET_H = -3 // Brasília
const SENT = ['enviado', 'respondeu']
const ORIGINS = ['diagnostico', 'ia', 'modelo', 'manual']
const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const MIN_SENT = 5 // abaixo disso, a taxa não entra nas comparações
const DAY = 864e5

const ts = (v) => { const t = v ? new Date(v).getTime() : NaN; return Number.isFinite(t) ? t : null }
const local = (t) => new Date(t + TZ_OFFSET_H * 3600_000)
const rate = (r, s) => (s ? Math.round((r / s) * 1000) / 10 : null)
const bucket = () => ({ sent: 0, replied: 0, replyMs: [] })
const close = (b) => {
  const ms = b.replyMs.sort((a, c) => a - c)
  return { sent: b.sent, replied: b.replied, rate: rate(b.replied, b.sent), medianReplyHours: ms.length ? Math.round((ms[Math.floor((ms.length - 1) / 2)] / 3600_000) * 10) / 10 : null }
}
const lengthOf = (msg) => { const n = String(msg || '').trim().length; return n < 160 ? 'curta' : n <= 280 ? 'media' : 'longa' }
const endsWithQuestion = (msg) => /\?\s*[^\s\w]{0,3}\s*$/u.test(String(msg || '').trim())
const pretty = (v) => { const t = String(v ?? '').replace(/\s+/g, ' ').trim(); return t ? t.charAt(0).toUpperCase() + t.slice(1) : '' }

// rows: prospect_outreach. leads: Map lead_id → { category, city, tier }.
function buildReport(rows, leads = new Map(), { since = 0 } = {}) {
  const sent = (rows || []).filter((r) => SENT.includes(r.status) && ts(r.sent_at) != null && ts(r.sent_at) >= since)
  const funnel = {}
  for (const r of rows || []) if (ts(r.created_at) == null || ts(r.created_at) >= since) funnel[r.status] = (funnel[r.status] || 0) + 1

  // Quem recebe o crédito: por telefone, a última enviada antes da resposta.
  const credited = new Map() // id → ms até a resposta
  const byPhone = new Map()
  for (const r of sent) { const k = r.phone || r.id; if (!byPhone.has(k)) byPhone.set(k, []); byPhone.get(k).push(r) }
  let leadsContacted = 0, leadsReplied = 0
  for (const list of byPhone.values()) {
    leadsContacted++
    const replied = list.filter((r) => r.status === 'respondeu' && ts(r.replied_at) != null)
    if (!replied.length) continue
    leadsReplied++
    const at = Math.min(...replied.map((r) => ts(r.replied_at)))
    const before = list.filter((r) => ts(r.sent_at) <= at).sort((a, b) => ts(b.sent_at) - ts(a.sent_at))
    const win = before[0] || replied.sort((a, b) => ts(b.sent_at) - ts(a.sent_at))[0]
    credited.set(win.id, Math.max(0, at - ts(win.sent_at)))
  }

  const total = bucket()
  const byOrigin = Object.fromEntries(ORIGINS.map((o) => [o, bucket()]))
  const byStep = { 1: bucket(), 2: bucket() }
  const byHour = new Map()
  const byWeekday = WEEKDAYS.map(() => bucket())
  const bySegment = new Map()
  const byLength = { curta: bucket(), media: bucket(), longa: bucket() }
  const byQuestion = { sim: bucket(), nao: bucket() }
  const winners = []

  const add = (b, ms) => { b.sent++; if (ms != null) { b.replied++; b.replyMs.push(ms) } }
  for (const r of sent) {
    const ms = credited.has(r.id) ? credited.get(r.id) : null
    const d = local(ts(r.sent_at))
    add(total, ms)
    add(byStep[r.step === 2 ? 2 : 1], ms)
    const h = d.getUTCHours()
    if (!byHour.has(h)) byHour.set(h, bucket())
    add(byHour.get(h), ms)
    add(byWeekday[d.getUTCDay()], ms)
    if (r.step !== 2) {
      add(byOrigin[ORIGINS.includes(r.origin) ? r.origin : 'modelo'], ms)
      add(byLength[lengthOf(r.message)], ms)
      add(byQuestion[endsWithQuestion(r.message) ? 'sim' : 'nao'], ms)
      const seg = pretty(leads.get?.(r.lead_id)?.category) || 'Sem segmento'
      if (!bySegment.has(seg)) bySegment.set(seg, bucket())
      add(bySegment.get(seg), ms)
      if (ms != null) winners.push({ id: r.id, name: r.name, message: r.message, origin: r.origin, segment: seg, replyHours: Math.round((ms / 3600_000) * 10) / 10, reply: r.reply_text || null, sent_at: r.sent_at })
    }
  }

  const list = (entries, keyName) => entries.map(([k, b]) => ({ [keyName]: k, ...close(b) }))
  const origins = list(Object.entries(byOrigin), 'origin').filter((o) => o.sent)
  const hours = list([...byHour.entries()].sort((a, b) => a[0] - b[0]), 'hour')
  const weekdays = list(byWeekday.map((b, i) => [i, b]), 'weekday').map((w) => ({ ...w, label: WEEKDAYS[w.weekday] })).filter((w) => w.sent)
  const segments = list([...bySegment.entries()], 'segment').sort((a, b) => b.sent - a.sent).slice(0, 15)
  const best = (arr, key) => arr.filter((x) => x.sent >= MIN_SENT && x.replied > 0).sort((a, b) => b.rate - a.rate || b.sent - a.sent)[0]?.[key] ?? null
  // Aberturas que funcionaram: mais rápidas primeiro (resposta rápida = gancho forte).
  winners.sort((a, b) => a.replyHours - b.replyHours)

  return {
    total: { ...close(total), leadsContacted, leadsReplied, leadRate: rate(leadsReplied, leadsContacted) },
    funnel,
    origins,
    steps: [{ step: 1, label: 'Abertura', ...close(byStep[1]) }, { step: 2, label: 'Follow-up', ...close(byStep[2]) }],
    hours, weekdays, segments,
    length: [['curta', 'Curta (até 160)'], ['media', 'Média (160–280)'], ['longa', 'Longa (280+)']].map(([k, label]) => ({ key: k, label, ...close(byLength[k]) })).filter((x) => x.sent),
    question: [['sim', 'Termina com pergunta'], ['nao', 'Sem pergunta no fim']].map(([k, label]) => ({ key: k, label, ...close(byQuestion[k]) })).filter((x) => x.sent),
    best: { origin: best(origins, 'origin'), hour: best(hours, 'hour'), weekday: best(weekdays, 'label'), segment: best(segments.filter((s) => s.segment !== 'Sem segmento'), 'segment') },
    winners: winners.slice(0, 8),
    minSent: MIN_SENT,
  }
}

async function report(userId, { days = 90, now = Date.now() } = {}) {
  const d = Math.max(1, Math.min(365, Math.round(Number(days)) || 90))
  const since = now - d * DAY
  const { data, error } = await supabase.from('prospect_outreach')
    .select('id, lead_id, name, phone, step, message, status, origin, sent_at, replied_at, reply_text, created_at')
    .eq('user_id', userId).gte('created_at', new Date(since - 60 * DAY).toISOString()).limit(20000)
  if (error) throw error
  const rows = data || []
  const ids = [...new Set(rows.map((r) => r.lead_id).filter(Boolean))]
  const leads = new Map()
  for (let i = 0; i < ids.length; i += 300) {
    const { data: ls } = await supabase.from('prospect_leads').select('id, category, city, tier').eq('user_id', userId).in('id', ids.slice(i, i + 300))
    for (const l of ls || []) leads.set(l.id, l)
  }
  return { days: d, ...buildReport(rows, leads, { since }) }
}

module.exports = { buildReport, report, lengthOf, endsWithQuestion, MIN_SENT, WEEKDAYS }
