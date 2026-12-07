import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/lib/supabase', () => ({
  supabase: { auth: { signOut: vi.fn() } },
  getProxyToken: vi.fn(async () => 'tok'),
  clearProxyToken: vi.fn(),
}))
import { api, isConnectionError, connectionMessage } from './api'

// Adaptador falso: cada chamada consome a próxima resposta da fila.
let queue, calls
const netErr = (config) => Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK', config, isAxiosError: true })
const httpErr = (config, status, data) => Object.assign(new Error(`Request failed with status code ${status}`), { config, response: { status, data, headers: {}, config }, isAxiosError: true })
beforeEach(() => {
  vi.useFakeTimers()
  queue = []; calls = 0
  api.defaults.adapter = async (config) => {
    calls++
    const next = queue.shift() || 'ok'
    if (next === 'ok') return { data: { ok: true }, status: 200, statusText: 'OK', headers: {}, config }
    throw next(config)
  }
})
afterEach(() => vi.useRealTimers())

const settle = async (p) => { const out = p.then(v => ({ v }), e => ({ e })); await vi.advanceTimersByTimeAsync(20000); return out }

describe('queda de conexão', () => {
  it('leitura: tenta de novo sozinha e funciona quando o servidor volta', async () => {
    queue = [netErr, (c) => httpErr(c, 502, '<html>Bad gateway</html>')]
    const { v } = await settle(api.get('/prospecting/saved'))
    expect(v.data).toEqual({ ok: true })
    expect(calls).toBe(3)
  })
  it('leitura: desiste depois de ~10 s com mensagem legível', async () => {
    queue = [netErr, netErr, netErr, netErr]
    const { e } = await settle(api.get('/prospecting/saved'))
    expect(calls).toBe(4)
    expect(e.message).toMatch(/Não foi possível falar com o servidor/)
  })
  it('escrita não é repetida (evita duplicar)', async () => {
    queue = [netErr]
    const { e } = await settle(api.post('/clients', { name: 'Ana' }))
    expect(calls).toBe(1)
    expect(e.message).toMatch(/servidor/)
  })
  it('503 com erro nosso (ex.: rode a migração) não é tratado como queda', async () => {
    queue = [(c) => httpErr(c, 503, { error: 'Rode a migração' })]
    const { e } = await settle(api.get('/crm-automations'))
    expect(calls).toBe(1)
    expect(e.response.data.error).toBe('Rode a migração')
  })
  it('classificação e mensagens', () => {
    expect(isConnectionError({ response: { status: 504 } })).toBe(true)
    expect(isConnectionError({ response: { status: 500, data: {} } })).toBe(false)
    expect(isConnectionError({ code: 'ERR_CANCELED' })).toBe(false)
    expect(connectionMessage({ code: 'ECONNABORTED', message: 'timeout of 10000ms exceeded' })).toMatch(/demorou/)
  })
})
