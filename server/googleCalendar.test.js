import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createRequire } from 'module'
const require = createRequire(import.meta.url)
const G = require('./googleCalendar')

const M = { id: '3f2a9c1e-0b4d-4e8f-9a6b-1c2d3e4f5a6b', title: 'Reunião de orçamento | Taisa', date: '2026-12-14', time: '12:30', duration: 30, client_name: 'Taisa', contact_phone: '5524998231501', location: 'Rua A, 10', service: 'Orçamento', status: 'agendado', source: 'agente' }
const ROW = { config: { refresh_token: 'rt', calendar_id: 'primary' } }

function fakeGoogle({ missing = new Set() } = {}) {
  const calls = []
  const fetch = vi.fn(async (url, opts = {}) => {
    calls.push({ url, method: opts.method, body: opts.body })
    const res = (status, body = {}) => ({ ok: status < 300, status, json: async () => body })
    if (url.includes('oauth2.googleapis.com/token')) return res(200, { access_token: 'at', expires_in: 3600 })
    const id = (url.split('/events/')[1] || '').split('?')[0]
    if (opts.method === 'PATCH' && missing.has(id)) return res(404, { error: { message: 'Not Found' } })
    if (opts.method === 'DELETE') return { ok: true, status: 204, json: async () => ({}) }
    const body = opts.body ? JSON.parse(opts.body) : {}
    return res(200, { id, ...(body.conferenceData ? { hangoutLink: 'https://meet.google.com/abc-defg-hij' } : {}) })
  })
  return { fetch, calls }
}

describe('Google Agenda', () => {
  beforeEach(() => { G._reset(); process.env.GOOGLE_CLIENT_ID = 'cid'; process.env.GOOGLE_CLIENT_SECRET = 'sec'; process.env.APP_URL = 'https://app.test' })

  it('id do evento é estável e só usa caracteres aceitos pelo Google', () => {
    expect(G.eventId(M.id)).toBe('rf3f2a9c1e0b4d4e8f9a6b1c2d3e4f5a6b')
    expect(G.eventId(M.id)).toMatch(/^[a-v0-9]{5,1024}$/)
  })

  it('monta o evento no fuso de Brasília com fim pela duração', () => {
    const ev = G.eventFor(M)
    expect(ev.start).toEqual({ dateTime: '2026-12-14T12:30:00', timeZone: 'America/Sao_Paulo' })
    expect(ev.end).toEqual({ dateTime: '2026-12-14T13:00:00', timeZone: 'America/Sao_Paulo' })
    expect(ev.description).toMatch(/WhatsApp: \+5524998231501/)
    expect(G.eventFor({ ...M, time: null }).end).toEqual({ date: '2026-12-15' })
  })

  it('URL de autorização pede acesso offline à agenda e volta para o app', () => {
    const u = new URL(G.authUrl('u1'))
    expect(u.searchParams.get('redirect_uri')).toBe('https://app.test/google-agenda/retorno')
    expect(u.searchParams.get('access_type')).toBe('offline')
    expect(u.searchParams.get('scope')).toMatch(/calendar\.events/)
  })

  it('sincroniza: cria quando não existe, não repete sem mudança, atualiza e cancela', async () => {
    const g = fakeGoogle({ missing: new Set([G.eventId(M.id)]) })
    let list = [M, { ...M, id: '00000000-0000-0000-0000-00000000000a', source: 'teste' }]
    const deps = { fetch: g.fetch, listMeetings: async () => list, now: new Date('2026-12-11T17:00:00Z') }
    expect(await G.syncUser('u1', ROW, deps)).toMatchObject({ pushed: 1 })
    const methods = g.calls.filter(c => c.url.includes('/events')).map(c => c.method)
    expect(methods).toEqual(['PATCH', 'POST']) // PATCH deu 404 → cria com o id fixo
    expect(JSON.parse(g.calls.at(-1).body).id).toBe(G.eventId(M.id))

    g.calls.length = 0
    expect(await G.syncUser('u1', ROW, deps)).toEqual({ pushed: 0, removed: 0 })
    expect(g.calls).toHaveLength(0)

    list = [{ ...M, time: '15:00' }]
    expect(await G.syncUser('u1', ROW, deps)).toMatchObject({ pushed: 1 })
    list = [{ ...M, time: '15:00', status: 'cancelado' }]
    expect(await G.syncUser('u1', ROW, deps)).toMatchObject({ removed: 1 })
    expect(g.calls.at(-1).method).toBe('DELETE')
  })

  it('reunião apagada do banco sai do Google', async () => {
    const g = fakeGoogle()
    let list = [M]
    const deps = { fetch: g.fetch, listMeetings: async () => list, now: new Date('2026-12-11T17:00:00Z') }
    await G.syncUser('u1', ROW, deps)
    list = []
    expect(await G.syncUser('u1', ROW, deps)).toMatchObject({ removed: 1 })
    expect(g.calls.at(-1)).toMatchObject({ method: 'DELETE' })
  })
})

describe('Google Meet', () => {
  beforeEach(() => { G._reset(); process.env.GOOGLE_CLIENT_ID = 'cid'; process.env.GOOGLE_CLIENT_SECRET = 'sec' })
  it('reunião online sem link pede sala do Meet, grava o link uma vez só', async () => {
    const g = fakeGoogle()
    let list = [{ ...M, location: 'Online: o link da videochamada vai pelo WhatsApp' }]
    const links = []
    const deps = { fetch: g.fetch, listMeetings: async () => list, now: new Date('2026-12-11T17:00:00Z'), onMeetLink: async (u, m, link) => { links.push(link); list = [{ ...m, location: link }] } }
    await G.syncUser('u1', ROW, deps)
    const call = g.calls.find(c => c.method === 'PATCH')
    expect(call.url).toMatch(/conferenceDataVersion=1/)
    expect(JSON.parse(call.body).conferenceData.createRequest.conferenceSolutionKey.type).toBe('hangoutsMeet')
    expect(links).toEqual(['https://meet.google.com/abc-defg-hij'])
    g.calls.length = 0
    await G.syncUser('u1', ROW, deps)
    expect(g.calls).toHaveLength(0) // já tem o link: nada a fazer
    expect(links).toHaveLength(1)
  })
  it('presencial (endereço) não ganha Meet', () => {
    expect(G.wantsMeet({ location: 'Rua das Flores, 100' })).toBe(false)
    expect(G.wantsMeet({ location: 'https://meet.google.com/x' })).toBe(false)
    expect(G.wantsMeet({ location: null })).toBe(true)
    expect(G.wantsMeet({ location: 'Online pelo Google Meet' })).toBe(true)
  })
})

describe('Google Agenda: erros não deslogam', () => {
  it('credencial errada vira 422 com mensagem clara (nunca 401)', async () => {
    process.env.GOOGLE_CLIENT_ID = 'cid'; process.env.GOOGLE_CLIENT_SECRET = 'sec'; process.env.JWT_SECRET = 'j'
    const jwt = require('jsonwebtoken'); const crypto = require('crypto')
    const state = jwt.sign({ sub: 'u1', scope: 'google-oauth' }, crypto.createHmac('sha256', 'j').update('riseflow-google-oauth').digest())
    const fetch = async () => ({ ok: false, status: 401, json: async () => ({ error: 'invalid_client' }) })
    const err = await G.finishAuth('u1', { code: 'x', state }, { fetch }).catch(e => e)
    expect(err.status).toBe(422)
    expect(err.message).toMatch(/credencial do Google no servidor está errada/)
  })
})
