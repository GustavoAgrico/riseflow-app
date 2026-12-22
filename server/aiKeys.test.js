import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)

describe('chaves de IA', () => {
  const env = { ...process.env }
  let K, crypto
  beforeAll(() => {
    process.env.TOKEN_ENC_KEY = 'a'.repeat(64)
    for (const m of ['./secretCrypto', './aiKeys']) delete require.cache[require.resolve(m)]
    crypto = require('./secretCrypto')
    K = require('./aiKeys')
  })
  afterAll(() => { process.env = env; for (const m of ['./secretCrypto', './aiKeys']) delete require.cache[require.resolve(m)] })

  it('reconhece o provedor pelo formato (inclui chave do Google no campo errado)', () => {
    expect(K.detectProvider('sk-ant-api03-' + 'x'.repeat(40))).toBe('claude')
    expect(K.detectProvider('gsk_' + 'a'.repeat(40))).toBe('groq')
    expect(K.detectProvider('AIzaSy' + 'b'.repeat(33))).toBe('gemini')
    expect(K.detectProvider('AQ.Ab8RN' + 'c'.repeat(40))).toBe('gemini')
    expect(K.detectProvider('sk-proj-' + 'd'.repeat(40))).toBe('openai')
    expect(K.detectProvider('qualquer coisa')).toBeNull()
  })

  it('máscara mostra só os 4 últimos', () => {
    expect(K.hint('sk-ant-123456789WXYZ')).toBe('••••WXYZ')
    expect(K.hint('')).toBe('')
  })

  it('lê cifrada e texto puro antigo; nunca devolve lixo', () => {
    const enc = crypto.encryptSecret('gsk_' + 'z'.repeat(40))
    expect(enc.startsWith('enc:v1:')).toBe(true)
    const row = K.decryptRow({ groq_key: enc, openai_key: 'sk-legado-em-texto-puro-123456', anthropic_key: null, gemini_key: 'enc:v1:quebrado' })
    expect(row).toEqual({ groq_key: 'gsk_' + 'z'.repeat(40), openai_key: 'sk-legado-em-texto-puro-123456', anthropic_key: null, gemini_key: null })
  })

  it('salvar no campo errado é recusado com a sugestão do campo certo (sem testar no provedor)', async () => {
    await expect(K.save('u1', 'openai', 'AQ.Ab8RN' + 'c'.repeat(40))).rejects.toMatchObject({ status: 400, mismatch: 'gemini', message: expect.stringMatching(/Gemini/) })
    await expect(K.save('u1', 'hack', 'x'.repeat(30))).rejects.toMatchObject({ status: 400 })
    await expect(K.save('u1', 'groq', 'curta')).rejects.toMatchObject({ status: 400 })
  })
})

describe('proxy REST não entrega nem aceita chaves de IA', () => {
  const { scopeRequest, hideFields } = require('./routes/restProxy')
  it('leitura de settings sai sem as chaves', () => {
    const out = JSON.parse(hideFields('settings', JSON.stringify([{ user_id: 'a', webhook_url: 'x', anthropic_key: 'sk-ant-1', gemini_key: 'enc:v1:z', groq_key: 'g', openai_key: 'o' }])))
    expect(out).toEqual([{ user_id: 'a', webhook_url: 'x' }])
    expect(JSON.parse(hideFields('settings', JSON.stringify({ openai_key: 'o', ok: 1 })))).toEqual({ ok: 1 })
    expect(hideFields('clients', '[{"anthropic_key":"fica"}]')).toBe('[{"anthropic_key":"fica"}]') // só settings
  })
  it('gravação em settings descarta as chaves vindas do navegador', () => {
    const r = scopeRequest({ table: 'settings', method: 'POST', params: new URLSearchParams('on_conflict=user_id'), body: { webhook_url: 'x', openai_key: 'sk-x', anthropic_key: 'sk-ant' }, headers: {}, userId: 'a' })
    expect(r.body).toEqual({ webhook_url: 'x', user_id: 'a' })
  })
})

describe('ordem dos provedores dos agentes', () => {
  const { orderFor } = require('./agents/providers')
  const keys = { gemini_key: 'g', groq_key: 'q', anthropic_key: 'a', openai_key: 'o' }
  const adapters = { gemini: {}, groq: {}, groq_qwen: {}, groq_fast: {}, claude: {}, openai: {} }
  it('padrão antigo ["claude","openai"] vira a ordem grátis', () => {
    expect(orderFor(['claude', 'openai'], keys, adapters)).toEqual(['groq', 'groq_qwen', 'groq_fast', 'gemini', 'claude', 'openai'])
  })
  it('ordem escolhida de propósito é respeitada', () => {
    expect(orderFor(['openai'], keys, adapters)[0]).toBe('openai')
  })
  it('provedor sem chave é pulado', () => {
    expect(orderFor(null, { groq_key: 'q' }, adapters)).toEqual(['groq', 'groq_qwen', 'groq_fast'])
  })
})

describe('/api/ai/chat e gerar mensagem: grátis primeiro', () => {
  const stub = (rel, exportsObj) => { const p = require.resolve(rel); require.cache[p] = { id: p, filename: p, loaded: true, exports: exportsObj } }
  afterAll(() => { for (const m of ['./aiKeys', './aiFree', './aiProvider']) delete require.cache[require.resolve(m)] })
  it('sem pedir provedor: Groq primeiro; Claude/OpenAI quebradas não atrapalham', async () => {
    const calls = []
    stub('./aiKeys', { getEffectiveKeys: async () => ({ gemini_key: 'g', groq_key: 'q', anthropic_key: 'bad', openai_key: null }) })
    stub('./aiFree', { askGemini: async (k, s, t) => { calls.push(['gemini', t]); return 'oi do gemini' }, askGroq: async (k, s, t) => { calls.push(['groq', t]); return 'oi do groq' } })
    delete require.cache[require.resolve('./aiProvider')]
    const { chatComplete } = require('./aiProvider')
    const r = await chatComplete({ userId: 'u1', provider: 'auto', systemPrompt: 's', userMessage: 'quero preço', conversationHistory: [{ direction: 'inbound', content: 'olá' }] })
    expect(r).toEqual({ success: true, response: 'oi do groq' })
    expect(calls[0][0]).toBe('groq')
    expect(calls[0][1]).toContain('Cliente: olá')
  })
  it('sem nenhuma chave: mensagem clara', async () => {
    stub('./aiKeys', { getEffectiveKeys: async () => ({}) })
    delete require.cache[require.resolve('./aiProvider')]
    const { chatComplete } = require('./aiProvider')
    expect(await chatComplete({ userId: 'u1', userMessage: 'x' })).toMatchObject({ success: false, error: expect.stringMatching(/Gemini, Groq/) })
  })
})
