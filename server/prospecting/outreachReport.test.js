import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const { buildReport, lengthOf, endsWithQuestion } = require('./outreachReport')

// Segunda 2026-11-30, 10h e 15h em Brasília (13h e 18h UTC).
const MON10 = '2026-11-30T13:00:00Z'
const MON15 = '2026-11-30T18:00:00Z'
const plus = (iso, h) => new Date(new Date(iso).getTime() + h * 3600_000).toISOString()

describe('regras da mensagem', () => {
  it('tamanho e pergunta no fim', () => {
    expect(lengthOf('Oi')).toBe('curta')
    expect(lengthOf('x'.repeat(200))).toBe('media')
    expect(lengthOf('x'.repeat(300))).toBe('longa')
    expect(endsWithQuestion('Posso te mostrar?')).toBe(true)
    expect(endsWithQuestion('Posso te mostrar? 🙂')).toBe(true)
    expect(endsWithQuestion('Abraço!')).toBe(false)
  })
})

describe('relatório da abordagem', () => {
  const rows = [
    // Lead A: respondeu à abertura (diagnóstico) em 2 h
    { id: 'a1', phone: '1', lead_id: 'L1', step: 1, origin: 'diagnostico', status: 'respondeu', message: 'Vi a clínica no Google, posso ajudar?', sent_at: MON10, replied_at: plus(MON10, 2), created_at: MON10, reply_text: 'Pode sim' },
    // Lead B: abertura sem resposta, follow-up respondido → crédito do follow-up
    { id: 'b1', phone: '2', lead_id: 'L2', step: 1, origin: 'modelo', status: 'respondeu', message: 'Olá! Trabalhamos com marketing.', sent_at: MON10, replied_at: plus(MON10, 80), created_at: MON10 },
    { id: 'b2', phone: '2', lead_id: 'L2', step: 2, origin: 'modelo', status: 'respondeu', message: 'Conseguiu ver?', sent_at: plus(MON10, 72), replied_at: plus(MON10, 80), created_at: plus(MON10, 72) },
    // Lead C: sem resposta (IA)
    { id: 'c1', phone: '3', lead_id: 'L3', step: 1, origin: 'ia', status: 'enviado', message: 'Oi, tudo bem?', sent_at: MON15, created_at: MON15 },
    // Rascunho e falha não contam como enviadas
    { id: 'd1', phone: '4', step: 1, origin: 'ia', status: 'rascunho', message: 'x', created_at: MON15 },
    { id: 'e1', phone: '5', step: 1, origin: 'ia', status: 'falhou', message: 'x', created_at: MON15 },
  ]
  const leads = new Map([['L1', { category: 'odontologia' }], ['L2', { category: 'Odontologia' }], ['L3', { category: 'academia' }]])
  const r = buildReport(rows, leads)

  it('totais por mensagem e por lead', () => {
    expect(r.total).toMatchObject({ sent: 4, replied: 2, rate: 50, leadsContacted: 3, leadsReplied: 2, leadRate: 66.7 })
    expect(r.funnel).toMatchObject({ respondeu: 3, enviado: 1, rascunho: 1, falhou: 1 })
  })

  it('resposta conta para a última mensagem antes dela', () => {
    expect(r.steps).toEqual([
      expect.objectContaining({ step: 1, sent: 3, replied: 1 }),
      expect.objectContaining({ step: 2, sent: 1, replied: 1, medianReplyHours: 8 }),
    ])
    expect(r.origins.find((o) => o.origin === 'modelo')).toMatchObject({ sent: 1, replied: 0 })
    expect(r.origins.find((o) => o.origin === 'diagnostico')).toMatchObject({ sent: 1, replied: 1, rate: 100, medianReplyHours: 2 })
  })

  it('horário e dia em Brasília, segmento das aberturas', () => {
    expect(r.hours.map((h) => [h.hour, h.sent, h.replied])).toEqual([[10, 3, 2], [15, 1, 0]])
    expect(r.weekdays.map((w) => [w.label, w.sent])).toEqual([['Seg', 3], ['Qui', 1]])
    expect(r.segments.find((s) => s.segment === 'Odontologia')).toMatchObject({ sent: 2, replied: 1 })
  })

  it('aberturas que funcionaram e "melhor" só com volume mínimo', () => {
    expect(r.winners.map((w) => w.id)).toEqual(['a1'])
    expect(r.winners[0]).toMatchObject({ segment: 'Odontologia', replyHours: 2, reply: 'Pode sim' })
    expect(r.best.origin).toBeNull() // nenhum tipo com 5+ envios
  })
})
