import { describe, it, expect, vi } from 'vitest'
import { createRequire } from 'module'
const require = createRequire(import.meta.url)
const audio = require('./audio')
const tel = require('./telephony')
const A = require('./agent')
const SA = require('../schedulingAgent/agent')

const NOW = new Date('2026-12-14T12:00:00Z') // segunda, 09:00 em Brasília
const SCHED = SA.normalizeConfig({
  business_name: 'Clínica Bella', services: [{ name: 'Limpeza de pele', duration: 60, price: 'R$ 180' }],
  hours: { 1: ['09:00', '19:00'], 2: ['09:00', '19:00'] }, buffer_min: 15, step_min: 30, min_notice_hours: 2, days_ahead: 30, address: 'Rua A, 1',
})
const pcm = (...vals) => { const b = Buffer.alloc(vals.length * 2); vals.forEach((v, i) => b.writeInt16LE(v, i * 2)); return b }
const vals = (b) => Array.from({ length: b.length / 2 }, (_, i) => b.readInt16LE(i * 2))

describe('áudio', () => {
  it('8 kHz → 16 kHz interpola e 24 kHz → 8 kHz faz média, guardando a sobra', () => {
    expect(vals(audio.up8to16(pcm(0, 100, 200)))).toEqual([0, 50, 100, 150, 200, 200])
    const a = audio.down24to8(pcm(3, 6, 9, 30, 30))
    expect(vals(a.out)).toEqual([6])
    const b = audio.down24to8(pcm(30, 1, 2, 3), a.carry)
    expect(vals(b.out)).toEqual([30, 2])
    expect(b.carry.length).toBe(0)
  })
})

describe('telefonia', () => {
  it('lê quadros do AudioSocket picados e juntos', () => {
    const got = []
    const read = tel.frameReader((k, p) => got.push([k, p.length]))
    const id = Buffer.from('0123456789abcdef0123456789abcdef', 'hex')
    const all = Buffer.concat([tel.frame(tel.KIND.uuid, id), tel.frame(tel.KIND.audio, Buffer.alloc(320)), tel.frame(tel.KIND.hangup)])
    read(all.subarray(0, 10)); read(all.subarray(10, 200)); read(all.subarray(200))
    expect(got).toEqual([[1, 16], [16, 320], [0, 0]])
    expect(tel.uuidOf(id)).toBe('01234567-89ab-cdef-0123-456789abcdef')
  })
  it('toca o áudio do agente em quadros de 20 ms e para ao interromper', () => {
    vi.useFakeTimers()
    const writes = []
    const t = tel.socketTransport({ write: (b) => writes.push(b), end: (b) => writes.push(b) })
    t.play(Buffer.alloc(24 * 2 * 40)) // 40 ms a 24 kHz → 2 quadros
    vi.advanceTimersByTime(60)
    expect(writes.length).toBe(3)
    expect(writes.every(w => w[0] === 0x10 && w.readUInt16BE(1) === 320)).toBe(true)
    t.play(Buffer.alloc(24 * 2 * 200)); t.clear()
    t.hangup()
    expect(writes.at(-1)[0]).toBe(0x00)
    vi.useRealTimers()
  })
  it('número para discar e tronco SIP', () => {
    expect(tel.dialNumber('(11) 98888-7777')).toBe('5511988887777')
    expect(tel.dialNumber('+55 11 3333-4444')).toBe('551133334444')
    expect(tel.dialNumber('123')).toBe(null)
    const conf = tel.pjsipConfig([{ user_id: 'cca5eba3-a63c-4b61-b311-34cc4d2e1364', sip_host: 'sip.op.com.br', sip_port: 5060, sip_user: '1133334444', sip_pass: 'se;cr\net' }], { publicIp: '1.2.3.4' })
    expect(conf).toContain('[rf_cca5eba3a63c]')
    expect(conf).toContain('server_uri=sip:sip.op.com.br:5060')
    expect(conf).toContain('password=secret') // sem quebra de linha nem ";" (injeção no arquivo)
    expect(conf).toContain('external_media_address=1.2.3.4')
  })
  it('Twilio: tronco sem registro e sem from_user (o número de origem vai no CallerID)', () => {
    expect(tel.isTwilio('meutrunk.pstn.twilio.com')).toBe(true)
    expect(tel.isTwilio('meutrunk.pstn.sao-paulo.twilio.com')).toBe(true)
    expect(tel.isTwilio('sip.operadora.com.br')).toBe(false)
    const conf = tel.pjsipConfig([{ user_id: 'cca5eba3-a63c-4b61-b311-34cc4d2e1364', sip_host: 'meutrunk.pstn.twilio.com', sip_port: 5060, sip_user: 'riseflow', sip_pass: 'Senha123456789' }])
    expect(conf).toContain('from_domain=meutrunk.pstn.twilio.com')
    expect(conf).not.toContain('type=registration')
    expect(conf).not.toContain('from_user=')
    expect(conf).toContain('outbound_auth=rf_cca5eba3a63c_auth')
  })
  it('celular de teste: ramal próprio numa porta separada, login estável por conta', () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'segredo-de-teste'
    const uid = 'cca5eba3-a63c-4b61-b311-34cc4d2e1364'
    const login = tel.phoneLogin(uid)
    expect(login.user).toBe('rf_cca5eba3a63c_fone')
    expect(login.password).toMatch(/^[a-zA-Z0-9]{16,20}$/)
    expect(tel.phoneLogin(uid).password).toBe(login.password)
    expect(tel.phoneLogin('outra-conta').password).not.toBe(login.password)
    const conf = tel.pjsipConfig([], { publicIp: '1.2.3.4', phones: [{ user_id: uid, password: login.password }], phonePort: 5080 })
    expect(conf).toContain('[rf-fone]')
    expect(conf).toContain('bind=0.0.0.0:5080')
    expect(conf).toContain('[rf_cca5eba3a63c_fone]')
    expect(conf).toContain('transport=rf-fone')
    expect(conf).toContain('max_contacts=1')
    expect(tel.pjsipConfig([], {})).not.toContain('[rf-fone]')
  })
  it('lê a resposta do AMI', () => {
    expect(tel.parseAmi('Response: Success\r\nActionID: rf1\r\nOutput: linha 1\r\nOutput: linha 2')).toEqual({ Response: 'Success', ActionID: 'rf1', Output: 'linha 1\nlinha 2' })
  })
})

describe('configuração e roteiro', () => {
  it('valida e limpa', () => {
    const c = A.normalizeConfig({ voice: 'X', call_start: '18:00', call_end: '09:00', test_numbers: '11 98888-7777, 12', sip_caller_id: '+55 (11) 3333-4444', max_per_day: 999 })
    expect(c.voice).toBe('Kore')
    expect([c.call_start, c.call_end]).toEqual(['09:00', '18:00'])
    expect(c.test_numbers).toBe('11988887777')
    expect(c.sip_caller_id).toBe('551133334444')
    expect(c.max_per_day).toBe(300)
    expect(() => A.normalizeConfig({ sip_host: 'x y' }, { strict: true })).toThrow(/Servidor SIP/)
    expect(A.publicConfig({ ...c, sip_pass: 'abc123' })).toMatchObject({ sip_pass_set: true, sip_pass_hint: '••••23' })
    expect(A.publicConfig({ ...c, sip_pass: 'abc123' }).sip_pass).toBeUndefined()
  })
  it('roteiro por objetivo, com agenda', () => {
    const cfg = A.normalizeConfig({ business_name: 'Clínica Bella', questions: 'Qual tratamento?\nPara quando?' })
    const q = A.systemPrompt(cfg, SCHED, { purpose: 'qualificar', target: { name: 'Maria Souza' }, now: NOW })
    expect(q).toContain('assistente virtual da Clínica Bella')
    expect(q).toContain('- Qual tratamento?')
    expect(q).toContain('EXATAMENTE 2 opções')
    expect(q).toContain('Limpeza de pele (60 min, R$ 180)')
    expect(q).toContain('segunda, 14/12 às 09:00')
    const c = A.systemPrompt(cfg, SCHED, { purpose: 'confirmar', target: { name: 'Maria', meeting: { service: 'Limpeza de pele', label: 'terça, 15/12 às 10:00' } }, now: NOW })
    expect(c).toContain('confirmar o horário de Limpeza de pele marcado para terça, 15/12 às 10:00')
    expect(A.toolsFor('confirmar', true).map(t => t.name)).toEqual(['confirmar_presenca', 'remarcar_horario', 'cancelar_horario', 'ver_horarios_livres', 'registrar_resultado', 'chamar_atendente', 'encerrar_ligacao'])
    expect(A.toolsFor('qualificar', false).map(t => t.name)).not.toContain('marcar_horario')
  })
})

// Gemini Live falso: guarda o que o agente manda e deixa o teste disparar os eventos.
function fakeLive() {
  const sent = { audio: 0, texts: [], tools: [] }
  let handlers
  const open = vi.fn(async (opts) => {
    handlers = opts.handlers
    return { model: 'fake-live', sendAudio: () => { sent.audio++ }, sendText: (t) => sent.texts.push(t), respondTools: (r) => sent.tools.push(r), close: vi.fn() }
  })
  return { open, sent, h: () => handlers }
}

const deps = (live, finish = vi.fn()) => ({
  getConfig: async () => A.normalizeConfig({ business_name: 'Clínica Bella', enabled: true }),
  getSchedConfig: async () => SCHED,
  getKeys: async () => ({ gemini_key: 'k' }),
  getNicheQuestions: async () => [],
  openLive: live.open, finish, now: () => NOW, kickoffMs: 10, notify: vi.fn(),
})

describe('ligação (sessão)', () => {
  it('fala, transcreve, registra o resultado e desliga depois da despedida', async () => {
    vi.useFakeTimers()
    const live = fakeLive()
    const finish = vi.fn()
    const played = []
    const transport = { play: (b) => played.push(b.length), clear: vi.fn(), hangup: vi.fn(), onLine: vi.fn(), onAction: vi.fn() }
    const call = await A.startCall({ userId: 'u1', purpose: 'reativar', target: { name: 'Maria' }, transport, sandbox: true }, deps(live, finish))
    expect(call.model).toBe('fake-live')
    vi.advanceTimersByTime(20)
    expect(live.sent.texts[0]).toMatch(/Comece agora/) // a pessoa ficou calada: o agente começa

    const h = live.h()
    h.onAudio(Buffer.alloc(480)); h.onAgentText('Oi, Maria! '); h.onAgentText('Aqui é a Ana.')
    h.onUserText('Oi, '); h.onUserText('tudo bem.')
    h.onTurnComplete()
    expect(call.state.transcript.map(l => `${l.role}:${l.message}`)).toEqual(['agent:Oi, Maria! Aqui é a Ana.', 'user:Oi, tudo bem.'])
    h.onInterrupted()
    expect(transport.clear).toHaveBeenCalled()

    await h.onToolCall([{ id: '1', name: 'registrar_resultado', args: { resultado: 'sem_interesse', nota: 20, resumo: 'Não quer voltar agora.' } }])
    await h.onToolCall([{ id: '2', name: 'encerrar_ligacao', args: {} }])
    // O encerrar não é respondido enquanto a despedida chega (a resposta faria o modelo se despedir de novo).
    expect(live.sent.tools.map(r => r[0].name)).toEqual(['registrar_resultado'])
    h.onAudio(Buffer.alloc(48 * 500)) // despedida de 500 ms
    h.onAgentText('Até logo!')
    h.onTurnComplete()
    expect(transport.hangup).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1300)
    expect(transport.hangup).toHaveBeenCalled()
    const state = await call.done
    expect(state.result).toMatchObject({ resultado: 'sem_interesse', nota: 20 })
    expect(state.endReason).toBe('agente')
    expect(finish).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it('despedida falada antes de encerrar: não devolve a resposta (sem 2ª despedida) e desliga após o áudio', async () => {
    vi.useFakeTimers()
    const live = fakeLive()
    const transport = { play: vi.fn(), clear: vi.fn(), hangup: vi.fn() }
    const call = await A.startCall({ userId: 'u1', purpose: 'qualificar', target: { name: 'Carla' }, transport, sandbox: true }, deps(live))
    const h = live.h()
    await h.onToolCall([{ id: '1', name: 'registrar_resultado', args: { resultado: 'interessado', nota: 80, resumo: 'Quer site.' } }])
    expect(live.sent.tools[0][0].response.observacao).toMatch(/UMA única frase/)
    h.onAudio(Buffer.alloc(48 * 2000)) // "Combinado, Carla! Até mais!" (2 s)
    h.onAgentText('Combinado, Carla! Até mais!')
    await h.onToolCall([{ id: '2', name: 'encerrar_ligacao', args: {} }])
    expect(live.sent.tools).toHaveLength(1) // a resposta do encerrar não vai: o modelo não fala de novo
    expect(transport.hangup).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2800)
    expect(transport.hangup).toHaveBeenCalled()
    const state = await call.done
    expect(state.transcript.map(l => l.message)).toEqual(['Combinado, Carla! Até mais!'])
    vi.useRealTimers()
  })

  it('encerrar sem ter falado nada: depois de 3 s libera a resposta para o modelo se despedir', async () => {
    vi.useFakeTimers()
    const live = fakeLive()
    const transport = { play: vi.fn(), clear: vi.fn(), hangup: vi.fn() }
    const call = await A.startCall({ userId: 'u1', purpose: 'qualificar', target: { name: 'Carla' }, transport, sandbox: true }, deps(live))
    const h = live.h()
    await h.onToolCall([{ id: '9', name: 'encerrar_ligacao', args: {} }])
    expect(live.sent.tools).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(3100)
    expect(live.sent.tools.map(r => r[0].name)).toEqual(['encerrar_ligacao'])
    h.onAudio(Buffer.alloc(48 * 1000)); h.onAgentText('Até mais!'); h.onTurnComplete()
    await vi.advanceTimersByTimeAsync(2500)
    expect(transport.hangup).toHaveBeenCalled()
    await call.done
    vi.useRealTimers()
  })

  it('confirmar no teste não grava nada e não marca nota inválida', async () => {
    const live = fakeLive()
    const transport = { play: vi.fn(), clear: vi.fn(), hangup: vi.fn() }
    const call = await A.startCall({ userId: 'u1', purpose: 'confirmar', target: { name: 'Maria', meeting: { id: null, service: 'Limpeza de pele', label: 'terça' } }, transport, sandbox: true }, deps(live))
    await live.h().onToolCall([{ id: '1', name: 'confirmar_presenca', args: {} }, { id: '2', name: 'registrar_resultado', args: { resultado: 'xpto', nota: 'abc', resumo: 'ok' } }])
    expect(live.sent.tools[0][0].response).toMatchObject({ ok: true })
    expect(call.state.result).toMatchObject({ resultado: 'interessado', nota: null })
    expect(call.state.outcomeHint).toBe('confirmado')
    await call.end('teste')
  })

  it('sem chave do Gemini explica o que fazer', async () => {
    const live = fakeLive()
    await expect(A.startCall({ userId: 'u1', purpose: 'qualificar', transport: {} }, { ...deps(live), getKeys: async () => ({}) })).rejects.toThrow(/chave do Google Gemini/)
    await expect(A.startCall({ userId: 'u1', purpose: 'vender', transport: {} }, deps(live))).rejects.toThrow(/Objetivo/)
  })
})

describe('celular de teste: app conectado', () => {
  const T = require('./telephony')
  it('cabeçalho da tabela não conta como app conectado', () => {
    const vazio = '      Aor:  <Aor..............>  <MaxContact>\n    Contact:  <Aor/ContactUri............> <Hash....> <Status> <RTT(ms)..>\n==========\n      Aor:  rf_abc_fone   1\n'
    expect(T.hasContact(vazio)).toBe(false)
  })
  it('contato real conta', () => {
    const ok = '    Contact:  <Aor/ContactUri......> <Hash....> <Status> <RTT(ms)..>\n      Aor:  rf_abc_fone   1\n    Contact:  rf_abc_fone/sip:rf_abc_fone@179.1.2.3:41234;ob  a1b2c3d4e5 Avail   38.201\n'
    expect(T.hasContact(ok)).toBe(true)
  })
})
