// CRM 3.3 — Relatórios de perda e de ciclo de venda.
// Fonte: all_deals (principal + negócios adicionais) + client_events (histórico de
// etapas, gravado por gatilho em crm_core.sql / deals_companies.sql).
// buildReport é puro (testável); report() só carrega os dados.
const { supabase } = require('../supabaseClient')
const { pipelineQuery } = require('./pipeline')
const { getStages } = require('../crmActions')

const DAY = 86400
const NO_SELLER = 'Sem responsável'
const ms = (t) => (t ? Date.parse(t) : NaN)
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
function median(xs) {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const round1 = (n) => (n == null ? null : Math.round(n * 10) / 10)
const keyOf = (clientId, dealId) => (dealId ? `d:${dealId}` : `c:${clientId}`)
const dealKey = (d) => keyOf(d.client_id || d.id, d.deal_id || (d.kind === 'extra' ? d.id : null))
const sellerOf = (d) => String(d.assigned_to || '').trim() || NO_SELLER

function buildReport({ deals = [], events = [], stages = [], from, now = Date.now(), history = true }) {
  const kind = (key) => stages.find(s => s.key === key)?.kind || 'open'
  const inP = (t) => { const x = ms(t); return Number.isFinite(x) && x >= from && x <= now }
  const wonAt = (d) => d.won_at || (kind(d.stage) === 'won' ? d.updated_at : null)
  const lostAt = (d) => d.lost_at || (kind(d.stage) === 'lost' ? d.updated_at : null)

  // Histórico por negócio, em ordem.
  const byKey = new Map()
  for (const e of events) {
    if (!['created', 'deal_created', 'stage'].includes(e.kind)) continue
    const k = keyOf(e.client_id, e.deal_id)
    if (!byKey.has(k)) byKey.set(k, [])
    byKey.get(k).push(e)
  }
  for (const list of byKey.values()) list.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))

  const won = deals.filter(d => kind(d.stage) === 'won' && inP(wonAt(d)))
  const lost = deals.filter(d => kind(d.stage) === 'lost' && inP(lostAt(d)))
  const value = (d) => Number(d.value) || 0
  const revenue = (d) => Number(d.won_value != null && d.won_value !== '' ? d.won_value : d.value) || 0

  // ── Perdas ──────────────────────────────────────────────────────────────
  const reasonOf = (d) => d.lost_reason || 'sem_motivo'
  const lostFrom = (d) => {
    const list = byKey.get(dealKey(d)) || []
    for (let i = list.length - 1; i >= 0; i--) if (list[i].kind === 'stage' && list[i].to_stage === d.stage) return list[i].from_stage || null
    return null
  }
  const reasons = new Map()
  for (const d of lost) {
    const r = reasons.get(reasonOf(d)) || { key: reasonOf(d), count: 0, value: 0 }
    r.count++; r.value += value(d); reasons.set(r.key, r)
  }
  const byReason = [...reasons.values()].map(r => ({ ...r, share: r.count / lost.length })).sort((a, b) => b.count - a.count || b.value - a.value)

  const sellers = new Map()
  const seller = (name) => sellers.get(name) || sellers.set(name, { seller: name, won: 0, lost: 0, wonValue: 0, lostValue: 0, reasons: {}, cycles: [] }).get(name)
  for (const d of lost) { const s = seller(sellerOf(d)); s.lost++; s.lostValue += value(d); s.reasons[reasonOf(d)] = (s.reasons[reasonOf(d)] || 0) + 1 }
  for (const d of won) {
    const s = seller(sellerOf(d)); s.won++; s.wonValue += revenue(d)
    const c = (ms(wonAt(d)) - ms(d.created_at)) / 1000
    if (Number.isFinite(c) && c >= 0) s.cycles.push(c)
  }

  const fromStage = new Map()
  for (const d of lost) { const k = lostFrom(d) || '__unknown'; fromStage.set(k, (fromStage.get(k) || 0) + 1) }
  const lostFromStage = [...fromStage.entries()].map(([stage, count]) => ({ stage: stage === '__unknown' ? null : stage, count, share: count / lost.length }))
    .sort((a, b) => b.count - a.count)

  const daysToLose = lost.map(d => (ms(lostAt(d)) - ms(d.created_at)) / 1000 / DAY).filter(x => Number.isFinite(x) && x >= 0)
  const losses = {
    count: lost.length,
    value: lost.reduce((a, d) => a + value(d), 0),
    rate: won.length + lost.length ? lost.length / (won.length + lost.length) : null,
    withoutReason: lost.filter(d => !d.lost_reason).length,
    avgDaysToLose: round1(avg(daysToLose)),
    byReason,
    lostFromStage,
    bySeller: [...sellers.values()].filter(s => s.lost || s.won).map(s => {
      const top = Object.entries(s.reasons).sort((a, b) => b[1] - a[1])[0]
      return { seller: s.seller, won: s.won, lost: s.lost, lostValue: s.lostValue, rate: s.won + s.lost ? s.lost / (s.won + s.lost) : null, reasons: s.reasons, topReason: top ? top[0] : null }
    }).sort((a, b) => b.lost - a.lost || a.seller.localeCompare(b.seller)),
  }

  // ── Ciclo de venda ──────────────────────────────────────────────────────
  const cycleDays = won.map(d => (ms(wonAt(d)) - ms(d.created_at)) / 1000 / DAY).filter(x => Number.isFinite(x) && x >= 0)

  // Tempo em cada etapa: saídas de etapa dentro do período.
  const passages = new Map()
  for (const list of byKey.values()) {
    for (const e of list) {
      if (e.kind !== 'stage' || !e.from_stage || !inP(e.created_at)) continue
      const p = passages.get(e.from_stage) || { secs: [], exits: 0, toLost: 0, toWon: 0 }
      p.exits++
      if (Number(e.seconds_in_prev) >= 0) p.secs.push(Number(e.seconds_in_prev))
      if (kind(e.to_stage) === 'lost') p.toLost++
      if (kind(e.to_stage) === 'won') p.toWon++
      passages.set(e.from_stage, p)
    }
  }

  // Quem está aberto agora e há quanto tempo na etapa atual.
  const open = deals.filter(d => kind(d.stage) === 'open').map(d => {
    const list = byKey.get(dealKey(d)) || []
    const last = list.length ? list[list.length - 1] : null
    const since = ms(last?.created_at) || ms(d.created_at)
    return { d, age: Number.isFinite(since) ? Math.max(0, (now - since) / 1000) : null }
  })

  const stageRows = stages.filter(s => (s.kind || 'open') === 'open').map(s => {
    const p = passages.get(s.key) || { secs: [], exits: 0, toLost: 0, toWon: 0 }
    const here = open.filter(o => o.d.stage === s.key)
    const med = median(p.secs)
    // "Parado": mais que o dobro do tempo típico da etapa (mínimo 3 dias; sem histórico, 14 dias).
    const limit = med != null ? Math.max(2 * med, 3 * DAY) : 14 * DAY
    return {
      stage: s.key, label: s.label,
      avgSec: avg(p.secs), medianSec: med, exits: p.exits,
      lostShare: p.exits ? p.toLost / p.exits : null,
      openNow: here.length, openValue: here.reduce((a, o) => a + value(o.d), 0),
      avgAgeSec: avg(here.map(o => o.age).filter(x => x != null)),
      stuck: here.filter(o => o.age != null && o.age > limit).length,
      stuckLimitSec: limit,
    }
  })
  const withData = stageRows.filter(r => r.exits >= 3 && r.avgSec != null)
  const bottleneck = withData.length ? withData.reduce((a, b) => (b.avgSec > a.avgSec ? b : a)).stage : null

  const limitOf = new Map(stageRows.map(r => [r.stage, r.stuckLimitSec]))
  const stuck = open.filter(o => o.age != null && o.age > (limitOf.get(o.d.stage) ?? 14 * DAY))
    .sort((a, b) => b.age - a.age).slice(0, 15)
    .map(({ d, age }) => ({ client_id: d.client_id || d.id, deal_id: d.deal_id || (d.kind === 'extra' ? d.id : null), name: d.name, title: d.title || null, stage: d.stage, ageSec: Math.round(age), value: value(d), seller: sellerOf(d) }))

  const cycle = {
    won: won.length,
    wonValue: won.reduce((a, d) => a + revenue(d), 0),
    avgDays: round1(avg(cycleDays)),
    medianDays: round1(median(cycleDays)),
    stages: stageRows.map(({ stuckLimitSec, ...r }) => r),
    bottleneck,
    stuck,
    bySeller: [...sellers.values()].filter(s => s.won).map(s => ({
      seller: s.seller, won: s.won, wonValue: s.wonValue, avgDays: round1(avg(s.cycles.map(c => c / DAY))), medianDays: round1(median(s.cycles.map(c => c / DAY))),
    })).sort((a, b) => b.won - a.won || a.seller.localeCompare(b.seller)),
  }

  return { from: new Date(from).toISOString(), to: new Date(now).toISOString(), history, losses, cycle }
}

const missing = (e) => ['42P01', 'PGRST205', '42703', 'PGRST204'].includes(String(e?.code || '')) || /does not exist|schema cache/i.test(e?.message || '')

async function loadEvents(userId) {
  const base = (cols) => supabase.from('client_events').select(cols).eq('user_id', userId)
    .in('kind', ['created', 'deal_created', 'stage']).order('created_at', { ascending: true }).limit(50000)
  let r = await base('client_id, deal_id, kind, from_stage, to_stage, seconds_in_prev, created_at')
  if (r.error && missing(r.error)) r = await base('client_id, kind, from_stage, to_stage, seconds_in_prev, created_at') // sem deals_companies.sql
  if (r.error && missing(r.error)) return { events: [], history: false }                                                 // sem crm_core.sql
  if (r.error) throw r.error
  return { events: r.data || [], history: true }
}

async function report(userId, { days = 30, now = Date.now() } = {}) {
  const d = Math.min(366, Math.max(1, Math.round(Number(days)) || 30))
  const [dealsRes, ev, stages] = await Promise.all([
    pipelineQuery(supabase, (t) => t.select('*').eq('user_id', userId).limit(20000)),
    loadEvents(userId),
    getStages(userId),
  ])
  if (dealsRes.error) throw dealsRes.error
  return buildReport({ deals: dealsRes.data || [], events: ev.events, stages, from: now - d * DAY * 1000, now, history: ev.history })
}

module.exports = { buildReport, report, median, NO_SELLER }
