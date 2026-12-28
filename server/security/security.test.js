// Auditoria de segurança (dez/2026): cada teste reproduz uma brecha que existia.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const OWNER = 'aaaaaaaa-0000-4000-8000-00000000000a'
const stub = (rel, exportsObj) => {
  const p = require.resolve(rel)
  require.cache[p] = { id: p, filename: p, loaded: true, exports: exportsObj }
}
const fresh = (rel) => { delete require.cache[require.resolve(rel)]; return require(rel) }

describe('endereços internos (SSRF)', () => {
  const { isPrivateIp, assertPublicUrl, publicLookup, resolvePublicHost, publicAxios } = require('./publicUrl')
  it('reconhece IPs internos em todas as formas', () => {
    for (const ip of ['127.0.0.1', '10.0.0.5', '169.254.169.254', '192.168.1.1', '172.20.0.1', '100.64.0.1', '0.0.0.0', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '64:ff9b::7f00:1', 'x']) expect(isPrivateIp(ip), ip).toBe(true)
    for (const ip of ['8.8.8.8', '167.234.229.1', '2606:4700::1111']) expect(isPrivateIp(ip), ip).toBe(false)
  })
  it('recusa URL interna, arquivo e disfarces', () => {
    for (const u of ['http://127.0.0.1:3334/qr', 'http://2130706433/', 'http://0x7f.1/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://localhost', 'http://a.localhost', 'file:///etc/passwd', '/home/ubuntu/.env', 'gopher://x']) expect(() => assertPublicUrl(u), u).toThrow()
    expect(assertPublicUrl('https://exemplo.com/a').href).toBe('https://exemplo.com/a')
  })
  it('nome que aponta para a própria máquina é barrado na hora de conectar', async () => {
    const err = await new Promise(r => publicLookup('localhost', {}, (e) => r(e)))
    expect(err?.code).toBe('EPRIVATE')
    await expect(resolvePublicHost('localhost')).rejects.toMatchObject({ code: 'EPRIVATE' })
  })
  it('redirecionamento para dentro é barrado', () => {
    expect(() => publicAxios().beforeRedirect({ href: 'http://169.254.169.254/opc/v1/' })).toThrow()
  })
})

describe('e-mail', () => {
  let mail, transports
  beforeAll(() => {
    transports = []
    stub('nodemailer', { createTransport: (o) => { transports.push(o); return { verify: async () => true, sendMail: async (m) => { o.sent = m; return { messageId: '1' } } } } })
    stub('../supabaseClient', { isConfigured: true, supabase: { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { status: 'connected', config: { host: '8.8.8.8', port: 587, email: 'a@a.com', pass: 'x' } } }) }) }) }) }) } })
    mail = fresh('../emailClient')
  })
  afterAll(() => { for (const r of ['nodemailer', '../supabaseClient', '../emailClient']) delete require.cache[require.resolve(r)] })
  it('corpo em objeto ({ path }) não lê arquivo do servidor', async () => {
    await expect(mail.sendMailForUser(OWNER, { to: 'a@a.com', subject: 's', html: { path: '/home/ubuntu/riseflow-app/server/.env' } })).rejects.toThrow(/texto/)
    await mail.sendMailForUser(OWNER, { to: 'a@a.com', subject: 's\r\nBcc: x@x.com', text: 'oi', html: { path: '/x' } })
    expect(transports.at(-1)).toMatchObject({ disableFileAccess: true, disableUrlAccess: true })
    expect(transports.at(-1).sent).toMatchObject({ text: 'oi', html: undefined, subject: 's Bcc: x@x.com' })
  })
  it('SMTP interno ou porta que não é de e-mail é recusado', async () => {
    await expect(mail.verifySmtp({ host: '127.0.0.1', port: 587, user: 'a', pass: 'b' })).rejects.toThrow(/não permitido/)
    await expect(mail.verifySmtp({ host: '8.8.8.8', port: 5038, user: 'a', pass: 'b' })).rejects.toThrow(/porta/)
  })
})

describe('ligação (Asterisk)', () => {
  const { amiBody, pjsipConfig } = require('../voiceAgent/telephony')
  it('texto do usuário não vira outro comando', () => {
    const body = amiBody({ Action: 'Originate', CallerID: '"Loja\r\nApplication: System\r\nData: id" <55>' })
    expect(body.split('\r\n').filter(l => l.startsWith('Application')).length).toBe(0)
    expect(body.match(/\r\n\r\n/g)).toHaveLength(1)
  })
  it('servidor SIP com quebra de linha não injeta configuração', () => {
    const txt = pjsipConfig([{ user_id: OWNER, sip_host: 'sip.x.com\n[intruso]\ntype=endpoint', sip_port: 5060, sip_user: 'u', sip_pass: 'p' }])
    expect(txt).not.toMatch(/^\[intruso\]/m)
  })
})

describe('cargos', () => {
  const { denial } = require('../team/permissions')
  const no = (role, method, path) => expect(denial({ role, method, path }), `${role} ${method} ${path}`).toBeTruthy()
  const ok = (role, method, path) => expect(denial({ role, method, path }), `${role} ${method} ${path}`).toBeNull()
  it('atendente não se promove, não mexe na conta nem no WhatsApp', () => {
    no('Atendente', 'PATCH', '/api/rest/v1/team_members?id=eq.1')
    no('Atendente', 'PATCH', '/API/rest/v1/team_members')
    no('Atendente', 'POST', '/api/rest/v1/settings')
    no('Atendente', 'DELETE', '/api/instance/logout')
    no('Atendente', 'GET', '/api/instance/qr')
    no('Supervisor', 'POST', '/api/meta/disconnect')
    no('Atendente', 'POST', '/api/instagram-login/connect')
    no('Supervisor', 'DELETE', '/api/rest/v1/activity_logs')
    no('Atendente', 'PUT', '/api/voice-agent')
    no('Administrativo', 'POST', '/api/rest/v1/integrations') // texto livre não vira Admin
  })
  it('Admin mexe nos canais, mas equipe, plano e configurações são do dono', () => {
    ok('Admin', 'POST', '/api/meta/connect'); ok('admin', 'POST', '/api/rest/v1/integrations')
    no('Admin', 'PATCH', '/api/rest/v1/team_members'); no('Admin', 'POST', '/api/billing/checkout')
  })
  it('o dia a dia do atendente continua livre', () => {
    ok('Atendente', 'GET', '/api/rest/v1/team_members'); ok('Atendente', 'POST', '/api/messages/send')
    ok('Atendente', 'PATCH', '/api/rest/v1/clients?id=eq.1'); ok('Atendente', 'GET', '/api/instance/status')
    ok('Atendente', 'POST', '/api/rest/v1/activity_logs'); ok('Atendente', 'POST', '/api/voice-agent/call')
  })
})

describe('servidor: membro removido, cobrança e freio', () => {
  let server, base, jwt, member, meta
  const env = { ...process.env }
  const tok = (p) => jwt.sign(p, 'segredo-teste')
  const call = (path, o = {}) => fetch(base + path, { method: o.method || 'GET', headers: { 'content-type': 'application/json', ...(o.token ? { Authorization: `Bearer ${o.token}` } : {}) }, body: o.body ? JSON.stringify(o.body) : undefined })
  const touched = ['../supabaseClient', '../team/session', '../middleware/auth', '../routes/billing', '../routes/meta']
  let upserts

  beforeAll(async () => {
    process.env.JWT_SECRET = 'segredo-teste'
    upserts = []
    stub('../supabaseClient', {
      isConfigured: true,
      supabase: {
        from: (t) => ({
          select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: member }) }), maybeSingle: async () => ({ data: null }) }) }),
          upsert: async (row) => { upserts.push([t, row]); return {} },
        }),
        auth: { admin: { getUserById: async () => ({ data: { user: { app_metadata: meta } } }) } },
      },
    })
    for (const r of touched.slice(1)) delete require.cache[require.resolve(r)]
    jwt = require('jsonwebtoken')
    const express = require('express')
    const auth = require('../middleware/auth')
    const billing = require('../routes/billing')
    const { rateLimit } = require('./rateLimit')
    const app = express()
    app.use(express.json())
    app.use('/api/billing/webhook', billing.webhookRouter)
    app.use('/api/meta/oauth', require('../routes/meta').oauthRouter)
    app.use('/api/billing', auth, billing)
    app.use('/api/livre', rateLimit({ max: 2, key: () => 'mesma-pessoa' }), (req, res) => res.json({ ok: 1 }))
    app.use('/api', auth, (req, res) => res.json({ role: req.member?.role || 'dono' }))
    await new Promise(r => { server = app.listen(0, '127.0.0.1', r) })
    base = `http://127.0.0.1:${server.address().port}/api`
  })
  beforeEach(() => { require('../team/session').forget(); delete process.env.ABACATE_WEBHOOK_SECRET; upserts.length = 0 })
  afterAll(async () => {
    await new Promise(r => server?.close(r))
    for (const r of touched) delete require.cache[require.resolve(r)]
    process.env = env
  })

  it('removido da equipe perde o acesso na hora, mesmo com token válido', async () => {
    const token = tok({ sub: OWNER, member_id: 'm1', uid: 'u1' })
    member = { id: 'm1', user_id: OWNER, role: 'Atendente' }; meta = { rf_team: { member_id: 'm1' } }
    expect(await (await call('/clients', { token })).json()).toEqual({ role: 'Atendente' })
    member = null; require('../team/session').forget()
    const r = await call('/clients', { token })
    expect(r.status).toBe(401); expect((await r.json()).code).toBe('TEAM_ENDED')
  })
  it('quem saiu da equipe por conta própria também', async () => {
    member = { id: 'm1', user_id: OWNER, role: 'Admin' }; meta = { rf_team: null }
    expect((await call('/clients', { token: tok({ sub: OWNER, member_id: 'm1', uid: 'u1' }) })).status).toBe(401)
  })
  it('cargo vale o de agora, e o dono não é afetado', async () => {
    member = { id: 'm1', user_id: OWNER, role: 'Atendente' }; meta = { rf_team: { member_id: 'm1' } }
    expect((await call('/rest/v1/team_members?id=eq.1', { method: 'PATCH', body: { role: 'Admin' }, token: tok({ sub: OWNER, member_id: 'm1' }) })).status).toBe(403)
    expect((await call('/rest/v1/team_members?id=eq.1', { method: 'PATCH', body: {}, token: tok({ sub: OWNER }) })).status).toBe(200)
  })
  it('aviso de pagamento sem segredo não ativa plano', async () => {
    const body = { event: 'billing.completed', data: { metadata: { userId: OWNER, planId: 'enterprise' } } }
    expect((await call('/billing/webhook/webhook', { method: 'POST', body })).status).toBe(503)
    process.env.ABACATE_WEBHOOK_SECRET = 'certo'
    expect((await call('/billing/webhook?webhookSecret=errado', { method: 'POST', body })).status).toBe(401)
    expect(upserts).toEqual([])
    expect((await call('/billing/webhook?webhookSecret=certo', { method: 'POST', body })).status).toBe(200)
    await new Promise(r => setTimeout(r, 20))
    expect(upserts).toEqual([['usage', { user_id: OWNER, plan: 'enterprise', messages_limit: -1 }]])
  })
  it('checkout não fica mais acessível pela porta pública', async () => {
    expect((await call('/billing/webhook/checkout', { method: 'POST', body: { planId: 'pro', userId: OWNER, email: 'x' } })).status).toBe(401)
    expect(upserts).toEqual([])
  })
  it('retorno da Meta não executa script vindo da URL', async () => {
    const html = await (await fetch(`${base}/meta/oauth/callback?error=${encodeURIComponent('</script><script>alert(1)</script>')}`)).text()
    expect(html.match(/<script>/g)).toHaveLength(1)
    expect(html.match(/<\/script>/g)).toHaveLength(1)
  })
  it('freio responde 429 depois do limite', async () => {
    expect([(await call('/livre')).status, (await call('/livre')).status, (await call('/livre')).status]).toEqual([200, 200, 429])
  })
})

describe('limite do plano no servidor', () => {
  const { allowed } = require('../usage')
  it('segue o plano e o teste de 2 dias', () => {
    const now = Date.now()
    expect(allowed({ plan: 'enterprise', messages_limit: -1, messages_sent: 9e9 }, now)).toBe(true)
    expect(allowed({ plan: 'free', messages_limit: 50, messages_sent: 50, created_at: new Date(now).toISOString() }, now)).toBe(false)
    expect(allowed({ plan: 'free', messages_limit: 50, messages_sent: 0, created_at: new Date(now - 3 * 864e5).toISOString() }, now)).toBe(false)
    expect(allowed({ plan: 'pro', messages_limit: 10000, messages_sent: 3, created_at: '2020-01-01' }, now)).toBe(true)
  })
})
