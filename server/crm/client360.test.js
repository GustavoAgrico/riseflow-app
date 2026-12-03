import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const { summarize, health, overview } = require('./client360')

const NOW = new Date('2026-12-02T12:00:00Z').getTime()
const ago = (d) => new Date(NOW - d * 864e5).toISOString()

describe('ficha 360 — resumo', () => {
  it('junta conversa, ligações, cobranças, tarefas e valor da relação', () => {
    const s = summarize({
      client: { stage: 'closed', value: 1000, won_value: 1500, won_at: ago(10), created_at: ago(40) },
      events: [{ kind: 'created', created_at: ago(40) }, { kind: 'stage', created_at: ago(10) }, { kind: 'stage', deal_id: 'd1', data: { deal: true, won_value: 700 }, created_at: ago(2) }],
      messages: [{ direction: 'inbound', created_at: ago(45) }, { direction: 'outbound', created_at: ago(3) }, { direction: 'received', created_at: ago(1) }],
      calls: [{ created_at: ago(5) }], aiCalls: [{ created_at: ago(6) }],
      proposals: [{ status: 'accepted' }, { status: 'sent' }],
      invoices: [{ amount: 500, paid_at: ago(8) }, { amount: 300, due_date: '2026-11-20' }, { amount: 200, due_date: '2026-12-20' }],
      tasks: [{ done: false, due_date: '2026-11-30' }, { done: false }, { done: true }],
      insights: [{ sentiment: 'neutro', created_at: ago(9) }, { sentiment: 'positivo', intent: 'alta', next_step: 'Mandar contrato', created_at: ago(1) }],
    }, NOW)
    expect(s).toMatchObject({
      status: 'cliente', firstContactAt: ago(45), customerSince: ago(10), lastContactAt: ago(1), daysSinceContact: 1, daysInStage: 10,
      messages: { total: 3, fromClient: 2 }, calls: 2, proposals: { total: 2, accepted: 1, open: 1 },
      invoices: { paid: 1, paidValue: 500, open: 2, openValue: 500, overdue: 1, overdueValue: 300 },
      tasks: { open: 2, late: 1 }, lifetimeValue: 2200, sentiment: 'positivo', intent: 'alta', nextStep: 'Mandar contrato',
    })
  })
})

describe('ficha 360 — saúde', () => {
  it('relação ativa e positiva fica boa', () => {
    const { health: h } = overview({
      client: { stage: 'prop', created_at: ago(5) }, events: [{ kind: 'created', created_at: ago(5) }],
      messages: [{ direction: 'outbound', created_at: ago(2) }, { direction: 'inbound', created_at: ago(1) }],
      insights: [{ sentiment: 'positivo', intent: 'alta', created_at: ago(1) }],
    }, NOW)
    expect(h.level).toBe('boa')
    expect(h.score).toBe(100)
    expect(h.factors.map((f) => f.text)).toContain('Respondeu nos últimos 7 dias')
  })

  it('sem resposta, cobrança vencida e parado viram risco, com o motivo', () => {
    const { health: h } = overview({
      client: { stage: 'prop', created_at: ago(60) }, events: [{ kind: 'created', created_at: ago(60) }],
      messages: [{ direction: 'inbound', created_at: ago(50) }, { direction: 'outbound', created_at: ago(20) }],
      invoices: [{ amount: 900, due_date: '2026-11-01' }],
    }, NOW)
    expect(h.level).toBe('risco')
    expect(h.factors[0]).toMatchObject({ ok: false, text: '1 cobrança vencida (R$ 900)' }) // o pior primeiro
    expect(h.factors.map((f) => f.text)).toEqual(expect.arrayContaining(['Sem contato há 20 dias', 'Você mandou a última mensagem e ele não responde há 20 dias', 'Parado na mesma etapa há 60 dias']))
  })

  it('sem nada registrado e perdido', () => {
    expect(health(summarize({ client: { stage: 'lead', created_at: ago(1) } }, NOW), NOW)).toMatchObject({ score: 45, level: 'atencao' })
    expect(health(summarize({ client: { stage: 'lost', created_at: ago(1) } }, NOW), NOW).level).toBe('risco')
  })
})
