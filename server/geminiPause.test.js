import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const G = require('./geminiModels')
const gemini = require('./agents/providers/gemini')

const err = (status, message, details) => ({ response: { status, data: { error: { message, details } } } })

describe('pausa do Gemini (plano gratuito)', () => {
  it('429 respeita o "retry in" do Google; 503 pausa 30 s; outros erros não pausam', () => {
    expect(G.pauseMsFor(429, 'Quota exceeded... Please retry in 52.045217409s.')).toBe(52_046)
    expect(G.pauseMsFor(429, 'x', [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '20s' }])).toBe(20_000)
    expect(G.pauseMsFor(429, 'sem prazo')).toBe(60_000)
    expect(G.pauseMsFor(429, 'retry in 1s')).toBe(15_000)
    expect(G.pauseMsFor(503, 'high demand')).toBe(30_000)
    expect(G.pauseMsFor(400, 'bad')).toBe(0)
    expect(G.pauseMsFor(401, 'key')).toBe(0)
  })

  it('pausa só a chave que falhou e expira sozinha', () => {
    const t = 1_000_000
    expect(G.noteGeminiFailure('k1', err(503, 'high demand'), t)).toBe(30_000)
    expect(G.geminiPausedFor('k1', t + 1000)).toBe(29_000)
    expect(G.geminiPausedFor('k2', t + 1000)).toBe(0)
    expect(G.geminiPausedFor('k1', t + 31_000)).toBe(0)
  })

  it('agente em pausa troca de provedor sem chamar o Google', async () => {
    G.noteGeminiFailure('k3', err(429, 'retry in 40s'))
    const http = { get: () => { throw new Error('não devia chamar') }, post: () => { throw new Error('não devia chamar') } }
    await expect(gemini.run({ apiKey: 'k3', system: 's', messages: [{ role: 'user', content: 'oi' }], http }))
      .rejects.toMatchObject({ name: 'ProviderError', switchable: true, status: 429 })
  })
})
