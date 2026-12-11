import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'
const require = createRequire(import.meta.url)
const S = require('./slots')
const A = require('./agent')

// Segunda-feira, 14/12/2026, 09:00 em Brasília.
const NOW = new Date('2026-12-14T12:00:00Z')
const CFG = A.normalizeConfig({
  business_name: 'Clínica Bella', services: [{ name: 'Limpeza de pele', duration: 60, price: 'R$ 180' }, { name: 'Peeling', duration: 30 }],
  hours: { 1: ['09:00', '19:00'], 2: ['09:00', '19:00'], 3: ['09:00', '19:00'], 4: ['09:00', '19:00'], 5: ['09:00', '19:00'], 6: ['09:00', '13:00'] },
  buffer_min: 15, step_min: 30, min_notice_hours: 2, days_ahead: 30, address: 'Rua das Flores, 100', maps_url: 'https://maps.example/x',
})

describe('agenda: horários livres', () => {
  it('respeita a antecedência mínima e espalha 2 por dia (manhã e tarde)', () => {
    const free = S.freeSlots(CFG, [], { duration: 60, now: NOW, limit: 4 })
    expect(free.map(f => `${f.date} ${f.time}`)).toEqual(['2026-12-14 11:00', '2026-12-14 12:00', '2026-12-15 09:00', '2026-12-15 12:00'])
    expect(free[0].label).toBe('segunda, 14/12 às 11:00')
  })
  it('não encosta em outro atendimento (com o intervalo de limpeza)', () => {
    const busy = [{ date: '2026-12-14', time: '11:00', duration: 60, status: 'agendado' }]
    const today = S.freeSlots(CFG, busy, { duration: 60, date: '2026-12-14', now: NOW, limit: 2 })
    expect(today.map(f => f.time)).toEqual(['12:30', '13:00'])
    // Cancelado não ocupa.
    expect(S.freeSlots(CFG, [{ ...busy[0], status: 'cancelado' }], { duration: 60, date: '2026-12-14', now: NOW, limit: 1 })[0].time).toBe('11:00')
  })
  it('turno, folgas e domingo', () => {
    expect(S.freeSlots(CFG, [], { duration: 60, date: '2026-12-15', period: 'tarde', now: NOW, limit: 1 })[0].time).toBe('12:00')
    const closed = { ...CFG, closed_dates: ['2026-12-15'] }
    expect(S.freeSlots(closed, [], { duration: 60, date: '2026-12-15', now: NOW })).toEqual([])
    expect(S.freeSlots(CFG, [], { duration: 60, date: '2026-12-20', now: NOW })).toEqual([]) // domingo
  })
  it('confere um horário exato e explica por que não dá', () => {
    expect(S.checkSlot(CFG, [], { date: '2026-12-15', time: '10:00', duration: 60, now: NOW })).toMatchObject({ ok: true, label: 'terça, 15/12 às 10:00' })
    expect(S.checkSlot(CFG, [], { date: '2026-12-20', time: '10:00', duration: 60, now: NOW }).reason).toMatch(/Não atendemos em domingo/)
    expect(S.checkSlot(CFG, [], { date: '2026-12-15', time: '18:30', duration: 60, now: NOW }).reason).toMatch(/Fora do expediente/)
    expect(S.checkSlot(CFG, [], { date: '2026-12-14', time: '09:30', duration: 60, now: NOW }).reason).toMatch(/já passou/)
    expect(S.checkSlot(CFG, [{ date: '2026-12-15', time: '10:30', duration: 30 }], { date: '2026-12-15', time: '10:00', duration: 60, now: NOW }).reason).toMatch(/ocupado/)
    expect(S.checkSlot(CFG, [], { date: '15/12', time: '10h', now: NOW }).ok).toBe(false)
  })
  it('expediente em texto', () => {
    expect(S.hoursText(CFG)).toBe('segunda 09:00–19:00; terça 09:00–19:00; quarta 09:00–19:00; quinta 09:00–19:00; sexta 09:00–19:00; sábado 09:00–13:00; domingo fechado')
  })
})

describe('agente: configuração, prompt e lembrete', () => {
  it('limpa a configuração e recusa horário inválido', () => {
    const c = A.normalizeConfig({ services: [{ name: '' }, { name: 'Botox', duration: 9999 }], business_kind: 'xpto', reminder_hour: 3 })
    expect(c.services).toEqual([{ name: 'Botox', duration: 600, price: '', notes: '' }])
    expect(c.business_kind).toBe('outro')
    expect(c.reminder_hour).toBe(6)
    expect(() => A.normalizeConfig({ hours: { 1: ['19:00', '09:00'] } }, { strict: true })).toThrow(/inválido/)
  })
  it('não liga sem nome do negócio ou sem serviço', async () => {
    await expect(A.saveConfig('u', { enabled: true, services: [{ name: 'X', duration: 30 }] })).rejects.toThrow(/nome do negócio/)
    await expect(A.saveConfig('u', { enabled: true, business_name: 'Y' })).rejects.toThrow(/serviço/)
  })
  it('prompt tem serviços, regra das 2 opções e saúde só para clínica', () => {
    const p = A.systemPrompt(CFG, { now: NOW, contactName: 'Maria', phone: '5511999990000' })
    expect(p).toMatch(/Limpeza de pele — 60 min — R\$ 180/)
    expect(p).toMatch(/ofereça logo 3 opções/)
    expect(p).toMatch(/NÃO pergunte antes qual dia ou turno/)
    expect(p).toMatch(/segunda, 14\/12\/2026, 09:00/)
    expect(p).toMatch(/dúvida de saúde/)
    expect(A.systemPrompt({ ...CFG, business_kind: 'salao' }, { now: NOW })).not.toMatch(/dúvida de saúde/)
  })
  it('lembrete preenchido', () => {
    expect(A.fillReminder('', { nome: 'Maria Souza', servico: 'Peeling', data: '2026-12-15', hora: '10:00', empresa: 'Clínica Bella' }))
      .toBe('Oi, Maria! Passando para lembrar do seu horário de Peeling amanhã, 15/12, às 10:00, na Clínica Bella. Pode confirmar sua presença? Se precisar remarcar, é só responder aqui. 😊')
  })
  it('histórico vira mensagens alternadas começando pela cliente', () => {
    expect(A.toMessages([{ role: 'assistant', content: 'oi' }, { role: 'user', content: 'a' }, { role: 'user', content: 'b' }, { role: 'assistant', content: 'c' }], 'd'))
      .toEqual([{ role: 'user', content: 'a\nb' }, { role: 'assistant', content: 'c' }, { role: 'user', content: 'd' }])
  })
})

describe('agente: mensagens recebidas', () => {
  const setup = (over = {}) => {
    const sent = [], calls = []
    const deps = {
      ready: true, debounceMs: 15,
      getConfig: async () => ({ ...CFG, enabled: true }),
      getKeys: async () => ({ groq_key: 'k' }),
      sendText: async (_ctx, t) => { sent.push(t) },
      getWaitingExecution: async () => null, hasMatchingFlow: async () => false,
      convStatus: async () => null, history: async () => [{ role: 'assistant', content: 'Olá!' }],
      transcribe: async () => 'quero marcar uma limpeza de pele',
      runChain: async (args) => { calls.push(args); return { text: 'Claro! Tenho terça às 10:00 ou quarta às 15:00.', provider: 'fake' } },
      ...over,
    }
    return { sent, calls, deps }
  }
  const until = async (fn) => { for (let i = 0; i < 100; i++) { if (fn()) return; await new Promise(r => setTimeout(r, 10)) } throw new Error('não aconteceu') }

  it('junta mensagens seguidas e responde uma vez só', async () => {
    const { sent, calls, deps } = setup()
    const jid = '5511911110000@s.whatsapp.net'
    expect(await A.onIncoming({ jid, text: 'oi', userId: 'u1', pushName: 'Maria' }, deps)).toBe(true)
    expect(await A.onIncoming({ jid, text: 'queria marcar', userId: 'u1', pushName: 'Maria' }, deps)).toBe(true)
    await until(() => sent.length)
    expect(calls).toHaveLength(1)
    expect(calls[0].messages.at(-1)).toEqual({ role: 'user', content: 'oi\nqueria marcar' })
    expect(calls[0].tools.map(t => t.name)).toContain('marcar_horario')
    expect(sent).toEqual(['Claro! Tenho terça às 10:00 ou quarta às 15:00.'])
  })

  it('áudio é transcrito; só imagem recebe resposta fixa', async () => {
    const a = setup()
    await A.onIncoming({ jid: '5511922220000', text: '🎵 Áudio', type: 'audio', mediaUrl: 'https://m/x.ogg', userId: 'u2' }, a.deps)
    await until(() => a.sent.length)
    expect(a.calls[0].messages.at(-1).content).toBe('(áudio) quero marcar uma limpeza de pele')

    const b = setup()
    await A.onIncoming({ jid: '5511933330000', text: '📷 Imagem', type: 'image', mediaUrl: 'https://m/x.jpg', userId: 'u3' }, b.deps)
    await until(() => b.sent.length)
    expect(b.calls).toHaveLength(0)
    expect(b.sent[0]).toMatch(/texto e ouvir áudio/)
  })

  it('fica quieto: desligado, grupo, humano assumiu ou funil esperando', async () => {
    const off = setup({ getConfig: async () => ({ ...CFG, enabled: false }) })
    expect(await A.onIncoming({ jid: '551199', text: 'oi', userId: 'u4' }, off.deps)).toBe(false)
    const on = setup()
    expect(await A.onIncoming({ jid: '1203@g.us', text: 'oi', userId: 'u4' }, on.deps)).toBe(false)
    expect(await A.onIncoming({ jid: '551199', text: 'oi', userId: 'u4', fromMe: true }, on.deps)).toBe(false)
    const human = setup({ convStatus: async () => 'waiting_human' })
    expect(await A.onIncoming({ jid: '551199', text: 'oi', userId: 'u4' }, human.deps)).toBe(false)
    const flow = setup({ getWaitingExecution: async () => ({ id: 'f' }) })
    expect(await A.onIncoming({ jid: '551199', text: 'oi', userId: 'u4' }, flow.deps)).toBe(false)
  })

  it('localização sai antes da resposta e não repete no mesmo turno', async () => {
    const { sent, deps } = setup({
      runChain: async ({ execute }) => {
        await execute('enviar_localizacao', {})
        await execute('enviar_localizacao', {})
        return { text: 'Marcado para terça às 10:00! Te mandei a localização.', provider: 'fake' }
      },
    })
    await A.onIncoming({ jid: '5511944440000', text: 'sim', userId: 'u5' }, deps)
    await until(() => sent.length >= 2)
    expect(sent).toEqual(['📍 Rua das Flores, 100\nhttps://maps.example/x', 'Marcado para terça às 10:00! Te mandei a localização.'])
  })
})
