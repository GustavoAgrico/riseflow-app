import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const { buildReport, median } = require('./reports')

const NOW = Date.parse('2026-12-02T12:00:00Z')
const DAY = 86400
const ago = (d) => new Date(NOW - d * DAY * 1000).toISOString()
const STAGES = [
  { key: 'lead', label: 'Novo Lead', kind: 'open' },
  { key: 'prop', label: 'Proposta', kind: 'open' },
  { key: 'closed', label: 'Fechado', kind: 'won' },
  { key: 'lost', label: 'Perdido', kind: 'lost' },
]
// Linhas no formato de all_deals: principal (id = cliente) e extra (id = negócio).
const P = (id, o) => ({ id, client_id: id, deal_id: null, kind: 'principal', name: id.toUpperCase(), ...o })
const DEALS = [
  P('c1', { stage: 'closed', created_at: ago(20), won_at: ago(5), value: 1000, won_value: 900, assigned_to: 'Ana' }),
  P('c2', { stage: 'lost', lost_reason: 'preco', created_at: ago(15), lost_at: ago(2), value: 500, assigned_to: 'Ana' }),
  { id: 'd1', client_id: 'c1', deal_id: 'd1', kind: 'extra', name: 'C1', title: 'Recompra', stage: 'lost', created_at: ago(4), lost_at: ago(1), value: 300, assigned_to: 'Caio' },
  P('c3', { stage: 'prop', created_at: ago(40), value: 2000, assigned_to: 'Caio' }),
  P('c4', { stage: 'lead', created_at: ago(1), value: 100 }),
  P('c5', { stage: 'lost', lost_reason: 'timing', created_at: ago(90), lost_at: ago(60), value: 999, assigned_to: 'Ana' }),
]
const st = (client_id, from_stage, to_stage, at, secsDays, deal_id = null) => ({ client_id, deal_id, kind: 'stage', from_stage, to_stage, seconds_in_prev: secsDays * DAY, created_at: ago(at) })
const EVENTS = [
  { client_id: 'c1', kind: 'created', to_stage: 'lead', created_at: ago(20) },
  st('c1', 'lead', 'prop', 15, 5), st('c1', 'prop', 'closed', 5, 10),
  { client_id: 'c2', kind: 'created', to_stage: 'lead', created_at: ago(15) },
  st('c2', 'lead', 'prop', 10, 5), st('c2', 'prop', 'lost', 2, 8),
  { client_id: 'c1', deal_id: 'd1', kind: 'deal_created', to_stage: 'lead', created_at: ago(4) },
  st('c1', 'lead', 'lost', 1, 3, 'd1'),
  { client_id: 'c3', kind: 'created', to_stage: 'lead', created_at: ago(40) },
  st('c3', 'lead', 'prop', 31, 9),
  { client_id: 'c4', kind: 'created', to_stage: 'lead', created_at: ago(1) },
]
const R = buildReport({ deals: DEALS, events: EVENTS, stages: STAGES, from: NOW - 30 * DAY * 1000, now: NOW })

describe('perdas', () => {
  it('conta só as perdas do período (principal + negócios adicionais)', () => {
    expect(R.losses).toMatchObject({ count: 2, value: 800, withoutReason: 1, avgDaysToLose: 8 })
    expect(R.losses.rate).toBeCloseTo(2 / 3)
  })
  it('motivos, etapa de onde perdeu e vendedor', () => {
    expect(R.losses.byReason.map(r => [r.key, r.count])).toEqual([['preco', 1], ['sem_motivo', 1]])
    expect(R.losses.lostFromStage.map(r => [r.stage, r.count]).sort()).toEqual([['lead', 1], ['prop', 1]])
    const ana = R.losses.bySeller.find(s => s.seller === 'Ana')
    expect(ana).toMatchObject({ won: 1, lost: 1, rate: 0.5, topReason: 'preco', reasons: { preco: 1 } })
    expect(R.losses.bySeller.find(s => s.seller === 'Caio')).toMatchObject({ won: 0, lost: 1, topReason: 'sem_motivo' })
  })
})

describe('ciclo de venda', () => {
  it('dias até ganhar e receita pelo valor fechado', () => {
    expect(R.cycle).toMatchObject({ won: 1, wonValue: 900, avgDays: 15, medianDays: 15 })
    expect(R.cycle.bySeller).toEqual([{ seller: 'Ana', won: 1, wonValue: 900, avgDays: 15, medianDays: 15 }])
  })
  it('tempo por etapa só com saídas do período; gargalo e taxa de perda por etapa', () => {
    const lead = R.cycle.stages.find(s => s.stage === 'lead'), prop = R.cycle.stages.find(s => s.stage === 'prop')
    expect(lead).toMatchObject({ exits: 3, medianSec: 5 * DAY, openNow: 1 })
    expect(lead.lostShare).toBeCloseTo(1 / 3)
    expect(prop).toMatchObject({ exits: 2, avgSec: 9 * DAY, lostShare: 0.5, openNow: 1, openValue: 2000, stuck: 1 })
    expect(R.cycle.stages.map(s => s.stage)).toEqual(['lead', 'prop'])
    expect(R.cycle.bottleneck).toBe('lead') // única etapa com 3+ saídas
  })
  it('parados: acima do dobro do tempo típico da etapa', () => {
    expect(R.cycle.stuck).toEqual([{ client_id: 'c3', deal_id: null, name: 'C3', title: null, stage: 'prop', ageSec: 31 * DAY, value: 2000, seller: 'Caio' }])
  })
  it('sem histórico (crm_core.sql não rodado) ainda calcula o que dá', () => {
    const r = buildReport({ deals: DEALS, events: [], stages: STAGES, from: NOW - 30 * DAY * 1000, now: NOW, history: false })
    expect(r.history).toBe(false)
    expect(r.losses.count).toBe(2)
    expect(r.cycle.avgDays).toBe(15)
    expect(r.cycle.stages.every(s => s.exits === 0)).toBe(true)
    expect(r.cycle.stuck.map(s => s.client_id)).toEqual(['c3']) // 40 dias > 14 dias sem histórico
  })
  it('mediana', () => {
    expect(median([3, 1, 2])).toBe(2)
    expect(median([4, 1, 2, 3])).toBe(2.5)
    expect(median([])).toBeNull()
  })
})
