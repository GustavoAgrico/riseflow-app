import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { createRequire } from 'module'
import crypto from 'crypto'
const require = createRequire(import.meta.url)
const L = require('./instagramLogin')
const meta = require('./metaClient')
const G = require('./metaGraph')
const cdm = require('./commentDm')

const KEYS = ['IG_APP_ID', 'IG_APP_SECRET', 'IG_META_APP_SECRET', 'IG_LOGIN_USERS', 'APP_URL', 'JWT_SECRET']
const before = Object.fromEntries(KEYS.map(k => [k, process.env[k]]))
afterAll(() => { for (const k of KEYS) { if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k] } })

// Banco falso: só a tabela integrations.
function fakeDb(rows) {
  return { from: () => {
    const f = []; let op = 'select', payload
    const get = (r, k) => (k.includes('->>') ? r.config?.[k.split('->>')[1]] : r[k])
    const run = () => {
      const hit = rows.filter(r => f.every(([k, v]) => get(r, k) === v))
      if (op === 'update') hit.forEach(r => Object.assign(r, payload))
      if (op === 'upsert') { const old = rows.find(r => r.user_id === payload.user_id && r.type === payload.type); if (old) Object.assign(old, payload); else rows.push({ ...payload }) }
      return { data: hit.map(r => ({ ...r })), error: null }
    }
    const api = {
      select: () => api, update: (p) => { op = 'update'; payload = p; return api }, upsert: (p) => { op = 'upsert'; payload = p; return api },
      eq: (k, v) => { f.push([k, v]); return api }, maybeSingle: async () => { const r = run(); return { ...r, data: r.data[0] || null } }, then: (ok, ko) => Promise.resolve(run()).then(ok, ko),
    }
    return api
  } }
}
let calls, perms, me
const http = {
  post: async (url, body, o) => {
    calls.push(['POST', url, body, o])
    if (url.includes('api.instagram.com')) return { data: { data: [{ access_token: 'curto', user_id: '1', permissions: perms }] } }
    return { data: { success: true } }
  },
  get: async (url, o) => {
    calls.push(['GET', url, null, o])
    if (url.endsWith('/access_token')) return { data: { access_token: 'LONGO', expires_in: 5184000 } }
    if (url.endsWith('/refresh_access_token')) return { data: { access_token: 'NOVO', expires_in: 5184000 } }
    return { data: me }
  },
}
const stateOf = (u) => new URL(L.authUrl(u)).searchParams.get('state')

beforeEach(() => {
  calls = []; perms = L.SCOPES.join(','); me = { id: 'escopo1', user_id: 'IG9', username: 'gugahagrico' }
  Object.assign(process.env, { IG_APP_ID: 'app1', IG_APP_SECRET: 'segredo-ig', IG_META_APP_SECRET: '', IG_LOGIN_USERS: 'u1,u2', APP_URL: 'https://app.test', JWT_SECRET: 'x' })
  for (const u of ['u1', 'u2']) { meta.unregisterLogin(u); meta.unregisterPagesOf(u, 'instagram') }
})

describe('Login do Instagram', () => {
  it('só para as contas liberadas, com as permissões e o retorno certos', () => {
    expect(L.configuredFor('u1')).toBe(true)
    expect(L.configuredFor('outro')).toBe(false)
    expect(() => L.authUrl('outro')).toThrow(/ainda não foi configurado/)
    const u = new URL(L.authUrl('u1'))
    expect(u.origin + u.pathname).toBe('https://www.instagram.com/oauth/authorize')
    expect(u.searchParams.get('redirect_uri')).toBe('https://app.test/instagram/retorno')
    expect(u.searchParams.get('scope')).toBe('instagram_business_basic,instagram_business_manage_messages,instagram_business_manage_comments')
  })
  it('conecta: troca o código, assina os avisos, guarda e passa a ter preferência', async () => {
    const rows = []
    meta.registerPage({ pageId: 'P1', userId: 'u1', channel: 'instagram', token: 'fb', igId: 'IG9' })
    expect(await L.finishAuth('u1', { code: 'abc#_', state: stateOf('u1') }, { http, db: fakeDb(rows) })).toEqual({ username: 'gugahagrico', notifications: true })
    expect(calls[0][2]).toMatch(/code=abc&?/); expect(calls[0][2]).not.toMatch(/%23_/)
    expect(calls.find(c => /subscribed_apps/.test(c[1]))[3].params.subscribed_fields).toBe('messages,messaging_postbacks,comments')
    expect(rows[0]).toMatchObject({ user_id: 'u1', type: 'instagram_login', status: 'connected', config: { ig_id: 'IG9', ig_username: 'gugahagrico' } })
    expect(meta.pageOf('u1', 'instagram')).toMatchObject({ token: 'LONGO', login: true, igId: 'IG9' })
    expect(meta.resolvePage('ig777', 'u1').token).toBe('LONGO')
    expect(G.graphOf('LONGO')).toBe(G.INSTAGRAM)
    expect(G.graphOf('fb')).toBe(G.FACEBOOK)
    // Desconectar a da Página não derruba esta, e vice-versa.
    meta.unregisterLogin('u1')
    expect(meta.pageOf('u1', 'instagram').token).toBe('fb')
    expect(meta.resolvePage('ig777', 'u1').token).toBe('fb')
    expect(G.graphOf('LONGO')).toBe(G.FACEBOOK)
  })
  it('recusa state de outra conta, permissão faltando, conta não profissional e Instagram de outra pessoa', async () => {
    const go = (u, st, rows = []) => L.finishAuth(u, { code: 'abc', state: st }, { http, db: fakeDb(rows) })
    await expect(go('u1', stateOf('u2'))).rejects.toMatchObject({ status: 403 })
    await expect(go('u1', 'lixo')).rejects.toMatchObject({ status: 400 })
    expect(calls).toHaveLength(0)
    await expect(go('u1', stateOf('u1'), [{ user_id: 'u2', type: 'instagram_login', status: 'connected', config: { ig_id: 'IG9' } }])).rejects.toMatchObject({ status: 409 })
    perms = 'instagram_business_basic'
    await expect(go('u1', stateOf('u1'))).rejects.toThrow(/permissão/)
    perms = L.SCOPES.join(','); me = {}
    await expect(go('u1', stateOf('u1'))).rejects.toThrow(/profissional/)
    expect(meta.pageOf('u1', 'instagram')).toBeNull()
  })
  it('renova sozinho perto do vencimento; falha vira aviso na tela', async () => {
    const now = Date.now(), at = (d) => new Date(now + d * 86400_000).toISOString()
    const row = (u, exp) => ({ user_id: u, type: 'instagram_login', status: 'connected', config: { page_token: `velho-${u}`, ig_id: `IG${u}`, expires_at: at(exp), refreshed_at: at(exp - 60) } })
    const rows = [row('u1', 20), row('u2', 45)]
    expect(await L.refreshDue({ http, db: fakeDb(rows), now })).toBe(1)
    expect(new Date(rows[0].config.expires_at).getTime()).toBeGreaterThan(now + 59 * 86400_000)
    expect(meta.pageOf('u1', 'instagram').token).toBe('NOVO')
    expect(calls).toHaveLength(1)
    rows[1].config.expires_at = at(5)
    await L.refreshDue({ http: { get: async () => { throw new Error('fora') } }, db: fakeDb(rows), now })
    expect(rows[1].config).toMatchObject({ page_token: 'velho-u2', last_error: expect.stringMatching(/Conecte de novo/) })
  })
  it('assinatura do aviso aceita qualquer um dos dois segredos, e nada mais', () => {
    const raw = Buffer.from('{"a":1}')
    const sign = (s) => 'sha256=' + crypto.createHmac('sha256', s).update(raw).digest('hex')
    expect(L.validSignature(sign('segredo-ig'), raw)).toBe(true)
    expect(L.validSignature(sign('segredo-meta'), raw)).toBe(false)
    process.env.IG_META_APP_SECRET = 'segredo-meta'
    expect(L.validSignature(sign('segredo-meta'), raw)).toBe(true)
    expect(L.validSignature(sign(''), raw)).toBe(false)
    expect(L.validSignature('', raw)).toBe(false)
    process.env.IG_APP_SECRET = ''; process.env.IG_META_APP_SECRET = ''
    expect(L.validSignature(sign(''), raw)).toBe(false)
  })
  it('aviso do app novo vai para a conta dona; depois disso o app antigo não repete', async () => {
    const got = []
    require('./realtime').setIo({ to: (room) => ({ emit: (e, p) => got.push([room, p?.message?.text]) }), emit: () => {} })
    meta.init({ socketIo: null, incomingHandler: null })
    meta.registerPage({ pageId: 'P1', userId: 'u1', channel: 'instagram', token: null, igId: 'IG9' })
    meta.registerLogin({ userId: 'u1', token: null, igId: 'IG9', username: 'gugahagrico' })
    const dm = (id, text) => ({ object: 'instagram', entry: [{ id, messaging: [{ sender: { id: '777' }, message: { mid: 'm', text } }] }] })
    await meta.handleWebhookEvent(dm('IG9', 'pelo antigo'))
    await meta.handleWebhookEvent(dm('IG9', 'pelo novo'), { login: true })
    await meta.handleWebhookEvent(dm('IG9', 'repetido'))
    await meta.handleWebhookEvent(dm('IGX', 'desconhecido'), { login: true })
    expect(got).toEqual([['user:u1', 'pelo antigo'], ['user:u1', 'pelo novo']])
  })
  it('envia pelo endereço do Instagram e ignora o comentário da própria conta', async () => {
    G.markLogin('TK')
    const posts = []
    const send = { post: async (url, body) => { posts.push([url, body]); return { data: { recipient_id: '9', message_id: 'm' } } } }
    await cdm.sendPrivateReply({ token: 'TK', commentId: 'c1', text: 'oi', http: send })
    expect(posts[0]).toEqual(['https://graph.instagram.com/v24.0/me/messages', { recipient: { comment_id: 'c1' }, message: { text: 'oi' } }])
    const page = { userId: 'u1', token: 'TK', pageId: 'IG9', igId: 'IG9', username: 'gugahagrico' }
    const change = { field: 'comments', value: { comment_id: 'c9', text: 'QUERO', from: { id: 'outro-id', username: 'GugahAgrico' } } }
    expect(await cdm.handleComment({ page, channel: 'instagram', change, configured: true, db: {} })).toEqual({ skipped: 'proprio' })
    G.unmarkLogin('TK')
  })
})
