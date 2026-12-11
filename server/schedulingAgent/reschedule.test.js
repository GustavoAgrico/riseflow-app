import { describe, it, expect, vi } from 'vitest'
import { createRequire } from 'module'
const require = createRequire(import.meta.url)
const R = require('./reschedule')

const before = { id: 'm1', date: '2026-12-14', time: '12:30', client_name: 'Taisa Agrico', contact_phone: '5524998231501', service: 'Reunião de orçamento de site', status: 'agendado', source: 'agente' }
const db = () => {
  const updates = []
  const chain = { update: (v) => { updates.push(v); return chain }, eq: () => chain, select: () => chain, maybeSingle: async () => ({ data: null }) }
  return { from: () => chain, updates }
}

describe('aviso de remarcação', () => {
  it('texto humano, em nome da empresa, com o horário antigo e o novo', () => {
    const t = R.message(before, { ...before, date: '2026-12-15', time: '15:00' }, { business_name: 'Sites', assistant_name: 'Ana' })
    expect(t).toBe('Oi, Taisa! Aqui é a Ana, da Sites. Passando para avisar que sua reunião de orçamento de site mudou de segunda, 14/12 às 12h30 para *terça, 15/12 às 15h*. Se esse novo horário não ficar bom pra você, é só me responder aqui que a gente acerta outro. 😊')
  })
  it('manda no WhatsApp e zera o lembrete quando o horário muda', async () => {
    const d = db(); const sendText = vi.fn(async () => {})
    const r = await R.notifyReschedule('u1', before, { ...before, time: '16:00' }, { db: d, sendText, config: { business_name: 'Sites' }, optedOut: async () => false })
    expect(r).toEqual({ notified: true })
    expect(sendText.mock.calls[0][0].jid).toBe('5524998231501')
    expect(d.updates[0]).toEqual({ reminder_sent_at: null, confirmed_at: null })
  })
  it('não manda sem mudança de horário, em teste, cancelada ou sem consentimento', async () => {
    const sendText = vi.fn()
    const deps = { db: db(), sendText, config: {}, optedOut: async () => false }
    expect((await R.notifyReschedule('u1', before, { ...before, title: 'outro' }, deps)).notified).toBe(false)
    expect((await R.notifyReschedule('u1', before, { ...before, time: '16:00', status: 'cancelado' }, deps)).notified).toBe(false)
    expect((await R.notifyReschedule('u1', { ...before, source: 'teste' }, { ...before, source: 'teste', time: '16:00' }, deps)).notified).toBe(false)
    const out = await R.notifyReschedule('u1', before, { ...before, time: '16:00' }, { ...deps, optedOut: async () => true })
    expect(out).toEqual({ notified: false, reason: 'cliente pediu para não receber mensagens' })
    expect(sendText).not.toHaveBeenCalled()
  })
  it('link do Meet: mensagem com o link e o horário', async () => {
    const sendText = vi.fn(async () => {})
    const r = await R.notifyMeetLink('u1', before, 'https://meet.google.com/abc-defg-hij', { db: db(), sendText, config: { business_name: 'RiseFlow', assistant_name: 'Ana' }, optedOut: async () => false })
    expect(r).toEqual({ notified: true })
    expect(sendText.mock.calls[0][1]).toBe('Prontinho, Taisa! Aqui está o link da videochamada da reunião de orçamento de site, segunda, 14/12 às 12h30:\nhttps://meet.google.com/abc-defg-hij\n\nÉ só clicar no horário marcado, pelo celular ou computador. Até lá! 😊 (Ana, da RiseFlow)')
  })
  it('remarcação lembra que o link continua o mesmo', () => {
    expect(R.message(before, { ...before, time: '18:30', location: 'https://meet.google.com/abc' }, {})).toMatch(/O link da videochamada continua o mesmo: https:\/\/meet.google.com\/abc/)
  })
  it('cancelamento: avisa com o horário e oferece remarcar', async () => {
    const sendText = vi.fn(async () => {})
    const r = await R.notifyCancel('u1', { ...before, time: '18:30' }, { db: db(), sendText, config: { business_name: 'RiseFlow', assistant_name: 'Ana' }, optedOut: async () => false, today: '2026-12-11' })
    expect(r).toEqual({ notified: true })
    expect(sendText.mock.calls[0][1]).toBe('Oi, Taisa! Aqui é a Ana, da RiseFlow. Infelizmente precisamos cancelar a sua reunião de orçamento de site de segunda, 14/12 às 18h30. Desculpa pelo transtorno! Se quiser marcar um novo horário, é só me responder aqui que eu te mostro as opções. 😊')
  })
  it('cancelamento não avisa reunião passada, já cancelada ou de teste', async () => {
    const sendText = vi.fn()
    const deps = { db: db(), sendText, config: {}, optedOut: async () => false, today: '2026-12-15' }
    expect((await R.notifyCancel('u1', before, deps)).reason).toBe('reunião já passou')
    expect((await R.notifyCancel('u1', { ...before, status: 'cancelado' }, { ...deps, today: '2026-12-11' })).notified).toBe(false)
    expect((await R.notifyCancel('u1', { ...before, source: 'teste' }, { ...deps, today: '2026-12-11' })).notified).toBe(false)
    expect(sendText).not.toHaveBeenCalled()
  })
})
