import { describe, it, expect } from 'vitest'
import { channelOf, segmentOf, growthReport, monthlyTrend, insightsOf, NO_SEGMENT } from './growth'

const STAGES = [{ key: 'lead', kind: 'open' }, { key: 'won', kind: 'won' }, { key: 'lost', kind: 'lost' }]
const NOW = new Date('2026-12-02T12:00:00Z').getTime()
const day = (n) => new Date(NOW - n * 86_400_000).toISOString()

describe('canal de origem', () => {
  it('origem gravada manda sobre o canal da conversa', () => {
    expect(channelOf({ source: 'planilha Contatos_Documento1', channel: 'whatsapp' })).toBe('importacao')
    expect(channelOf({ source: 'contatos antigos' })).toBe('importacao')
    expect(channelOf({ source: 'google_maps', channel: 'whatsapp' })).toBe('prospeccao')
    expect(channelOf({ source: 'cnpj' })).toBe('prospeccao')
    expect(channelOf({ source: 'meta_lead_ad' })).toBe('anuncios')
    expect(channelOf({ source: 'whatsapp', source_meta: { via: 'comentario' } })).toBe('comente')
    expect(channelOf({ source: 'manual' })).toBe('manual')
  })

  it('sem origem usa canal ou prefixo do telefone', () => {
    expect(channelOf({ source: '', channel: 'instagram' })).toBe('instagram')
    expect(channelOf({ phone: 'fb/123' })).toBe('facebook')
    expect(channelOf({ phone: 'tg/9' })).toBe('telegram')
    expect(channelOf({ source: 'WhatsApp' })).toBe('whatsapp')
    expect(channelOf({ source: 'software house' })).toBe('outros')
    expect(channelOf({})).toBe('sem_origem')
  })
})

describe('segmento', () => {
  it('empresa > source_meta, com nome padronizado', () => {
    const companies = new Map([['e1', { segment: ' odontologia ' }]])
    expect(segmentOf({ company_id: 'e1', source_meta: { category: 'Outro' } }, companies)).toBe('Odontologia')
    expect(segmentOf({ source_meta: { category: 'contabilidade' } }, companies)).toBe('Contabilidade')
    expect(segmentOf({ source_meta: { atividade: 'Academia' } })).toBe('Academia')
    expect(segmentOf({})).toBe(NO_SEGMENT)
  })
})

describe('relatório', () => {
  const rows = [
    { id: 1, source: 'whatsapp', stage: 'won', value: 1000, won_value: 1200, created_at: day(20), won_at: day(10), source_meta: { category: 'Odontologia' } },
    { id: 2, source: 'whatsapp', stage: 'lead', value: 500, created_at: day(5), source_meta: { category: 'odontologia' } },
    { id: 3, source: 'google_maps', stage: 'lost', created_at: day(3) },
    { id: 4, source: 'google_maps', stage: 'won', value: 800, created_at: day(8), won_at: day(4) },
    { id: 5, source: 'whatsapp', stage: 'won', value: 9999, created_at: day(200), won_at: day(150) }, // fora do período
  ]

  it('conta leads, ganhos, conversão, receita, ticket e dias até ganhar por canal', () => {
    const r = growthReport(rows, STAGES, { start: NOW - 30 * 86_400_000, now: NOW })
    expect(r.total).toMatchObject({ leads: 4, won: 2, lost: 1, open: 1, revenue: 2000, conv: 50, ticket: 1000, daysToWin: 7 })
    const wa = r.channels.find((c) => c.key === 'whatsapp')
    expect(wa).toMatchObject({ leads: 2, won: 1, revenue: 1200, conv: 50, ticket: 1200, daysToWin: 10, share: 0.5 })
    const seg = r.segments.find((s) => s.key === 'Odontologia')
    expect(seg).toMatchObject({ leads: 2, won: 1 })
    expect(r.segments.find((s) => s.key === NO_SEGMENT).leads).toBe(2)
  })

  it('negócio adicional ganho soma receita no canal do cliente, sem virar lead', () => {
    const extras = [{ client_id: 5, kind: 'extra', stage: 'won', value: 300, created_at: day(2), won_at: day(1) }]
    const r = growthReport(rows, STAGES, { start: NOW - 30 * 86_400_000, extras, now: NOW })
    const wa = r.channels.find((c) => c.key === 'whatsapp')
    expect(wa).toMatchObject({ leads: 2, revenue: 1500, extraRevenue: 300 })
    expect(r.total.revenue).toBe(2300)
  })

  it('tendência mensal por canal', () => {
    const t = monthlyTrend(rows, { months: 3, now: NOW })
    expect(t.map((m) => m.key)).toEqual(['2026-10', '2026-11', '2026-12'])
    expect(t[1].total + t[2].total).toBe(4)
  })

  it('frases só com volume mínimo', () => {
    const many = (key, leads, won, revenue = 0) => ({ key, leads, won, conv: leads ? (won / leads) * 100 : 0, revenue, share: 0 })
    const ins = insightsOf([many('whatsapp', 10, 3, 3000), many('prospeccao', 2, 2, 9000), many('instagram', 12, 0)], [])
    expect(ins.map((i) => i.text)).toEqual([
      'WhatsApp converte melhor: 30,0% dos leads viram venda.',
      'Prospecção trouxe mais receita no período.',
      'Instagram trouxe 12 leads e nenhuma venda ainda.',
    ])
  })
})
