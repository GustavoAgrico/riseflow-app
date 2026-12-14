import { describe, it, expect, beforeEach } from 'vitest'
import { createRequire } from 'module'
const require = createRequire(import.meta.url)
const H = require('./index')
const outbox = require('./outbox')

const settings = (over = {}) => H.cleanSettings({ admin_phones: ['(11) 97421-6693'], ...over })

function fakes(over = {}) {
  const calls = { sent: [], notified: [], status: [], tasks: [], acks: [] }
  return {
    calls,
    deps: {
      settings: settings(),
      aiActive: async () => true,
      convStatus: async () => 'active',
      setStatus: async (u, p, s) => { calls.status.push([p, s]); return true },
      notify: (u, title, msg) => calls.notified.push({ title, msg }),
      task: async (u, p) => calls.tasks.push(p),
      send: async (u, number, text) => calls.sent.push({ number, text }),
      sendText: async (ctx, text) => calls.acks.push(text),
      lines: ['Cliente: oi'],
      own: '5511974216693',
      ...over,
    },
  }
}

beforeEach(() => { H._reset(); outbox._reset() })

describe('classify', () => {
  it('reconhece pedido de pessoa, irritação e IA perdida', () => {
    expect(H.classify('Quero falar com um atendente por favor').reason).toBe('falar_com_pessoa')
    expect(H.classify('tem como falar com alguém de verdade? com uma pessoa')?.reason).toBe('falar_com_pessoa')
    expect(H.classify('atendente').reason).toBe('falar_com_pessoa')
    expect(H.classify('isso é um absurdo, ninguém resolve nada').reason).toBe('reclamacao')
    expect(H.classify('você não entendeu o que eu perguntei').reason).toBe('ia_nao_entendeu')
  })
  it('não dispara em conversa normal', () => {
    expect(H.classify('Oi, quero marcar um horário amanhã')).toBeNull()
    expect(H.classify('quanto custa o site?')).toBeNull()
    expect(H.classify('a pessoa que vai usar é minha mãe')).toBeNull()
  })
})

describe('configuração', () => {
  it('normaliza telefones e limita a opção de devolver', () => {
    const s = H.cleanSettings({ admin_phones: '(11) 97421-6693, 5524998231501; 123', resume_hours: 7 })
    expect(s.admin_phones).toEqual(['5511974216693', '5524998231501'])
    expect(s.resume_hours).toBe(0)
    expect(H.cleanSettings({ resume_hours: 4 }).resume_hours).toBe(4)
  })
  it('samePhone tolera o nono dígito', () => {
    expect(H.samePhone('5511974216693', '551174216693')).toBe(true)
    expect(H.samePhone('5511974216693', '5524998231501')).toBe(false)
  })
})

describe('gate (antes da IA)', () => {
  it('cliente pede pessoa: pausa a IA, avisa no CRM e no WhatsApp do responsável e responde ao cliente', async () => {
    const { calls, deps } = fakes()
    const held = await H.gate({ userId: 'u1', jid: '5524998231501@s.whatsapp.net', text: 'quero falar com uma pessoa', pushName: 'Taisa' }, deps)
    expect(held).toBe(true)
    expect(calls.status).toEqual([['5524998231501', 'waiting_human']])
    expect(calls.notified[0].title).toBe('Cliente precisa de você')
    expect(calls.sent).toHaveLength(1)
    expect(calls.sent[0].number).toBe('5511974216693')
    expect(calls.sent[0].text).toContain('Taisa')
    expect(calls.sent[0].text).toContain('parou')
    expect(calls.sent[0].text).toContain('/chat?phone=5524998231501')
    expect(calls.acks[0]).toBe(H.ACK)
    expect(calls.tasks).toHaveLength(1)
  })

  it('momento de venda: avisa mas a IA continua', async () => {
    const { calls, deps } = fakes()
    const held = await H.gate({ userId: 'u1', jid: '5524998231501@s.whatsapp.net', text: 'quero contratar, me manda o pix', pushName: 'Taisa' }, deps)
    expect(held).toBe(false)
    await new Promise(r => setTimeout(r, 0))
    expect(calls.status).toEqual([])
    expect(calls.notified[0].title).toBe('Momento de venda')
    expect(calls.sent[0].text).toContain('continua atendendo')
  })

  it('não repete o aviso para o mesmo contato', async () => {
    const { calls, deps } = fakes()
    const msg = { userId: 'u1', jid: '5524998231501@s.whatsapp.net', text: 'quero falar com um atendente', pushName: 'Taisa' }
    await H.gate(msg, deps)
    deps.convStatus = async () => 'active'
    await H.gate(msg, deps)
    expect(calls.sent).toHaveLength(1)
  })

  it('conversa já com humano, IA desligada ou mensagem do responsável: não faz nada', async () => {
    const a = fakes({ convStatus: async () => 'waiting_human' })
    expect(await H.gate({ userId: 'u1', jid: '5524998231501@s.whatsapp.net', text: 'quero falar com uma pessoa' }, a.deps)).toBe(false)
    expect(a.calls.sent).toHaveLength(0)
    const b = fakes({ aiActive: async () => false })
    expect(await H.gate({ userId: 'u1', jid: '5524998231501@s.whatsapp.net', text: 'quero falar com uma pessoa' }, b.deps)).toBe(false)
    const c = fakes()
    expect(await H.gate({ userId: 'u1', jid: '5511974216693@s.whatsapp.net', text: 'teste' }, c.deps)).toBe(true)
    expect(c.calls.sent).toHaveLength(0)
  })

  it('sem número de responsável configurado, não manda WhatsApp mas avisa no CRM', async () => {
    const { calls, deps } = fakes({ settings: settings({ notify_whatsapp: false }) })
    await H.gate({ userId: 'u1', jid: '5524998231501@s.whatsapp.net', text: 'quero falar com um humano' }, deps)
    expect(calls.sent).toHaveLength(0)
    expect(calls.notified).toHaveLength(1)
  })
})

describe('assumir pelo celular (fromMe)', () => {
  it('mensagem digitada pela pessoa pausa a IA', async () => {
    const { calls, deps } = fakes()
    expect(await H.onFromMe({ userId: 'u1', jid: '5524998231501@s.whatsapp.net', text: 'Oi Taisa, aqui é o Gustavo' }, deps)).toBe(true)
    expect(calls.status).toEqual([['5524998231501', 'waiting_human']])
  })
  it('eco do que o sistema mandou não conta', async () => {
    const { calls, deps } = fakes()
    outbox.markSystemSend('u1', 'Oi, Taisa!  Aqui é a Ana.')
    expect(await H.onFromMe({ userId: 'u1', jid: '5524998231501@s.whatsapp.net', text: 'oi, taisa! aqui é a ana.' }, deps)).toBe(false)
    expect(calls.status).toEqual([])
    // o mesmo texto de novo (sem envio do sistema) já é da pessoa
    expect(await H.onFromMe({ userId: 'u1', jid: '5524998231501@s.whatsapp.net', text: 'oi, taisa! aqui é a ana.' }, deps)).toBe(true)
  })
  it('opção desligada, grupo ou conversa com o próprio número: ignora', async () => {
    const a = fakes({ settings: settings({ takeover_on_reply: false }) })
    expect(await H.onFromMe({ userId: 'u1', jid: '5524998231501@s.whatsapp.net', text: 'oi' }, a.deps)).toBe(false)
    const b = fakes()
    expect(await H.onFromMe({ userId: 'u1', jid: '123@g.us', text: 'oi' }, b.deps)).toBe(false)
    const c = fakes({ settings: settings({ admin_phones: [] }) })
    expect(await H.onFromMe({ userId: 'u1', jid: '5511974216693@s.whatsapp.net', text: 'oi' }, c.deps)).toBe(false)
  })
})

describe('texto do aviso', () => {
  it('traz motivo, resumo, últimas mensagens e link', () => {
    const t = H.alertText({ name: 'Taisa', phone: '5524998231501', reason: 'reclamacao', summary: 'cobrança errada', stopAI: true, lines: ['Cliente: cobrança errada'], assistant: 'Ana' })
    expect(t).toContain('+55 24 99823-1501')
    expect(t).toContain('reclamação')
    expect(t).toContain('"cobrança errada"')
    expect(t).toContain('› Cliente: cobrança errada')
    expect(t).toContain('Ana *parou*')
  })
})
