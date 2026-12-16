import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
process.env.JWT_SECRET ||= 'teste-equipe'

const VITIMA = '11111111-1111-4111-8111-111111111111'
const DONO = '22222222-2222-4222-8222-222222222222'
const OUTRO = '33333333-3333-4333-8333-333333333333'
const CONVITE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const CONVITE2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const CAMPANHA = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'

// Banco de mentira com os filtros que o código usa (o ilike trata _ e % como curinga, igual ao real).
let db, users
function table(name) {
  const filters = []
  let patch = null
  const like = (p) => new RegExp('^' + p.replace(/\\([\\%_])|([.*+?^${}()|[\]])|%|_/g, (m, esc, sp) => (esc ? '\\' + esc : sp ? '\\' + sp : m === '%' ? '.*' : '.')) + '$', 'i')
  const run = () => {
    const rows = (db[name] || []).filter(r => filters.every(f => f(r)))
    if (patch) rows.forEach(r => Object.assign(r, patch))
    return rows.map(r => ({ ...r }))
  }
  const q = {
    select: () => q, order: () => q, limit: () => q,
    update: (p) => { patch = p; return q },
    eq: (k, v) => { filters.push(r => r[k] === v); return q },
    neq: (k, v) => { filters.push(r => r[k] !== v); return q },
    ilike: (k, v) => { filters.push(r => like(v).test(r[k] || '')); return q },
    maybeSingle: async () => ({ data: run()[0] || null, error: null }),
    then: (ok, bad) => Promise.resolve({ data: run(), error: null }).then(ok, bad),
  }
  return q
}
const fake = {
  isConfigured: true,
  supabase: {
    from: table,
    auth: {
      getUser: async (t) => (users[t] ? { data: { user: users[t] }, error: null } : { data: null, error: new Error('x') }),
      admin: {
        getUserById: async (id) => ({ data: { user: users[id] || null } }),
        updateUserById: async (id, { app_metadata }) => {
          const meta = { ...users[id].app_metadata, ...app_metadata }
          for (const k of Object.keys(meta)) if (meta[k] === null) delete meta[k]
          users[id].app_metadata = meta
          return { error: null }
        },
      },
    },
  },
}
const stub = require.resolve('../supabaseClient')
const FRESH = /[\\/]server[\\/](team[\\/](membership|presence)|routes[\\/](teamInvites|campaigns)|middleware[\\/](supaAuth|auth)|mfa|campaignEngine|supabaseClient)\.js$/
const purge = () => { for (const k of Object.keys(require.cache)) if (FRESH.test(k)) delete require.cache[k] }
purge()
require.cache[stub] = { id: stub, filename: stub, loaded: true, exports: fake }
const membership = require('./membership')
const { createPresence } = require('./presence')
afterAll(purge)

const pessoa = (id, email, extra = {}) => ({ id, email, email_confirmed_at: '2026-01-01', app_metadata: {}, factors: [], ...extra })
beforeEach(() => {
  users = { [VITIMA]: pessoa(VITIMA, 'ana_b@ex.com'), [DONO]: pessoa(DONO, 'dono@ex.com'), [OUTRO]: pessoa(OUTRO, 'anaxb@ex.com') }
  db = {
    team_members: [{ id: CONVITE, user_id: DONO, email: 'Ana_B@ex.com', role: 'Atendente', status: 'offline' }],
    organizations: [{ owner_user_id: DONO, name: 'Clínica' }],
    campaigns: [{ id: CAMPANHA, user_id: DONO, status: 'sending' }],
  }
})

describe('entrar na equipe exige aceite', () => {
  it('cadastrar o e-mail de alguém NÃO leva o login dela para a conta de quem cadastrou', async () => {
    expect(await membership.activeMembership(users[VITIMA])).toBeNull()
    expect(await membership.pendingInvites(users[VITIMA])).toEqual([{ id: CONVITE, role: 'Atendente', company: 'Clínica', invited_by: 'dono@ex.com' }])
  })

  it('aceitou: vira membro; a linha apagada pelo dono encerra o vínculo', async () => {
    await membership.accept(users[VITIMA], CONVITE)
    expect((await membership.activeMembership(users[VITIMA])).user_id).toBe(DONO)
    expect(await membership.pendingInvites(users[VITIMA])).toEqual([])
    db.team_members = []
    expect(await membership.activeMembership(users[VITIMA])).toBeNull()
  })

  it('segundo convite não derruba nem troca quem já aceitou outro', async () => {
    await membership.accept(users[VITIMA], CONVITE)
    db.team_members.push({ id: CONVITE2, user_id: OUTRO, email: 'ana_b@ex.com', role: 'Admin' })
    expect((await membership.activeMembership(users[VITIMA])).id).toBe(CONVITE)
    await expect(membership.accept(users[VITIMA], CONVITE2)).rejects.toMatchObject({ status: 409 })
  })

  it('convite de outra pessoa não aparece nem pode ser aceito (inclusive com curinga no e-mail)', async () => {
    expect(await membership.pendingInvites(users[OUTRO])).toEqual([])
    await expect(membership.accept(users[OUTRO], CONVITE)).rejects.toMatchObject({ status: 404 })
    await expect(membership.accept(users[DONO], CONVITE)).rejects.toMatchObject({ status: 404 })
  })

  it('trocar o e-mail da linha depois do aceite desfaz o vínculo', async () => {
    await membership.accept(users[VITIMA], CONVITE)
    db.team_members[0].email = 'anaxb@ex.com'
    expect(await membership.activeMembership(users[VITIMA])).toBeNull()
    expect(await membership.activeMembership(users[OUTRO])).toBeNull()
  })

  it('e-mail não confirmado não vê nem aceita convite', async () => {
    users[VITIMA].email_confirmed_at = null
    expect(await membership.pendingInvites(users[VITIMA])).toEqual([])
    await expect(membership.accept(users[VITIMA], CONVITE)).rejects.toMatchObject({ status: 403 })
  })

  it('recusar e sair não fazem o convite voltar', async () => {
    users[VITIMA].app_metadata = { mfa_email: true }
    await membership.accept(users[VITIMA], CONVITE)
    await membership.leave(users[VITIMA])
    expect(await membership.activeMembership(users[VITIMA])).toBeNull()
    expect(await membership.pendingInvites(users[VITIMA])).toEqual([])
    expect(users[VITIMA].app_metadata.mfa_email).toBe(true)
  })
})

describe('presença', () => {
  it('só muda o membro do próprio login, dentro da própria conta', async () => {
    const seen = []
    const p = createPresence((u, c) => seen.push([u, c.status]))
    expect(await p.identify({ sub: OUTRO, member_id: CONVITE })).toBe(false) // linha é de outra conta
    expect(db.team_members[0].status).toBe('offline')
    expect(await p.identify({ sub: DONO })).toBe(false) // dono não é membro
    expect(await p.identify({ sub: DONO, member_id: CONVITE })).toBe(true)
    expect(db.team_members[0].status).toBe('online')
    await p.leave()
    expect(seen).toEqual([[DONO, 'online'], [DONO, 'offline']])
  })
})

describe('rotas', () => {
  const jwt = require('jsonwebtoken')
  async function withServer(fn) {
    const express = require('express')
    const app = express()
    app.use('/api/campaigns', require('../middleware/auth'), require('../routes/campaigns'))
    app.use('/api/team-invites', require('../routes/teamInvites'))
    const server = app.listen(0)
    const call = (method, path, token) => fetch(`http://127.0.0.1:${server.address().port}${path}`, { method, headers: token ? { Authorization: `Bearer ${token}` } : {} })
    try { await fn(call) } finally { server.close() }
  }
  const token = (sub) => jwt.sign({ sub }, process.env.JWT_SECRET)

  it('campanha de outra conta não pode ser pausada nem iniciada', () => withServer(async (call) => {
    const path = `/api/campaigns/${CAMPANHA}`
    expect((await call('POST', `${path}/pause`)).status).toBe(401)
    expect((await call('POST', `${path}/pause`, token(OUTRO))).status).toBe(404)
    expect((await call('POST', `${path}/send`, token(OUTRO))).status).toBe(404)
    expect(db.campaigns[0].status).toBe('sending')
    expect((await call('POST', '/api/campaigns/xyz/pause', token(DONO))).status).toBe(404)
    expect((await call('POST', `${path}/pause`, token(DONO))).status).toBe(200)
    expect(db.campaigns[0].status).toBe('paused')
  }))

  it('convite: exige login da pessoa e a 2ª etapa quando ativa', () => withServer(async (call) => {
    expect((await call('GET', '/api/team-invites')).status).toBe(401)
    expect((await (await call('GET', '/api/team-invites', VITIMA)).json()).invites).toHaveLength(1)
    users[VITIMA].factors = [{ id: 'f', factor_type: 'totp', status: 'verified' }]
    expect((await call('POST', `/api/team-invites/${CONVITE}/accept`, VITIMA)).status).toBe(403)
    users[VITIMA].factors = []
    expect((await call('POST', `/api/team-invites/${CONVITE}/accept`, VITIMA)).status).toBe(200)
    expect(users[VITIMA].app_metadata.rf_team.member_id).toBe(CONVITE)
  }))
})
