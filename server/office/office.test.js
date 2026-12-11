import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { createRequire } from 'module'
const require = createRequire(import.meta.url)
process.env.JWT_SECRET = process.env.JWT_SECRET || 'segredo-de-teste-escritorio'
const express = require('express')
const jwt = require('jsonwebtoken')
const feed = require('./feed')
const router = require('../routes/office')
const auth = require('../middleware/auth')

let server, base
const userToken = jwt.sign({ sub: 'user-1' }, process.env.JWT_SECRET)
const call = async (path, { method = 'GET', token, body } = {}) => {
  const res = await fetch(base + path, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: res.status, data: await res.json().catch(() => null) }
}

beforeAll(async () => {
  const app = express()
  app.use(express.json())
  app.use('/api/office', router)
  app.get('/api/privado', auth, (req, res) => res.json({ ok: true }))
  await new Promise(r => { server = app.listen(0, '127.0.0.1', r) })
  base = `http://127.0.0.1:${server.address().port}`
})
afterAll(() => server?.close())
beforeEach(() => feed._reset())

describe('feed do escritório', () => {
  it('guarda eventos por conta, corta textos e só aceita eventos conhecidos', () => {
    feed.track('u1', 'agendamento', 'prompt', { text: 'Mensagem de Maria' })
    feed.track('u1', 'agendamento', 'activity', { kind: 'inexistente', text: 'x'.repeat(500) })
    feed.track('u1', 'agendamento', 'explodir', { text: 'não entra' })
    feed.track('u2', 'ligacao', 'idle')
    const u1 = feed.since('u1')
    expect(u1.map(e => e.event)).toEqual(['prompt', 'activity'])
    expect(u1[1].kind).toBe('other')
    expect(u1[1].text.length).toBeLessThanOrEqual(140)
    expect(feed.since('u1', u1[0].id)).toHaveLength(1)
    expect(feed.since('u2')).toHaveLength(1)
    expect(feed.firstName('Maria da Silva')).toBe('Maria')
  })
  it('rastreio com erro nunca derruba o agente', () => {
    expect(() => feed.track(null, 'x', 'prompt')).not.toThrow()
  })
})

describe('pareamento e chave da ponte', () => {
  it('código → aprovação com login → chave entregue uma vez só', async () => {
    const p = await call('/api/office/pair', { method: 'POST' })
    expect(p.status).toBe(201)
    expect(p.data.code).toMatch(/^[A-Z2-9]{8}$/)
    expect((await call(`/api/office/pair/${p.data.code}`)).status).toBe(202)
    expect((await call(`/api/office/pair/${p.data.code}/approve`, { method: 'POST' })).status).toBe(401)
    expect((await call(`/api/office/pair/${p.data.code}/approve`, { method: 'POST', token: userToken })).status).toBe(200)
    const got = await call(`/api/office/pair/${p.data.code}`)
    expect(got.status).toBe(200)
    expect(typeof got.data.token).toBe('string')
    expect((await call(`/api/office/pair/${p.data.code}`)).status).toBe(404)

    // A chave da ponte lê os eventos da própria conta…
    feed.track('user-1', 'atendente', 'prompt', { text: 'Mensagem de Ana no WhatsApp' })
    feed.track('outra-conta', 'atendente', 'prompt', { text: 'não pode aparecer' })
    const ev = await call('/api/office/events?after=0', { token: got.data.token })
    expect(ev.status).toBe(200)
    expect(ev.data.events.map(e => e.text)).toEqual(['Mensagem de Ana no WhatsApp'])
    expect(ev.data.agents.map(a => a.key)).toContain('atendente')
    expect(ev.data.boot).toBe(feed.BOOT)

    // …mas não serve como login no resto da API.
    expect((await call('/api/privado', { token: got.data.token })).status).toBe(401)
    // E o login normal não serve como chave da ponte.
    expect((await call('/api/office/events', { token: userToken })).status).toBe(401)
  })
  it('código inválido ou vencido dá 404', async () => {
    expect((await call('/api/office/pair/ZZZZZZZZ')).status).toBe(404)
    expect((await call('/api/office/pair/ZZZZZZZZ/approve', { method: 'POST', token: userToken })).status).toBe(404)
  })
})
