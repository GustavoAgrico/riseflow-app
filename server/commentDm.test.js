import { describe, it, expect, beforeEach } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const cdm = require('./commentDm')

// Banco falso mínimo (só o que o commentDm usa): filtros eq/gte/is, insert com chave única.
function fakeDb(tables) {
  let seq = 0
  const from = (name) => {
    const rows = (tables[name] = tables[name] || [])
    const q = { filters: [], op: 'select', payload: null, opts: {} }
    const match = (r) => q.filters.every(([k, v, kind]) => (kind === 'gte' ? String(r[k] || '') >= v : kind === 'is' ? (r[k] ?? null) === v : r[k] === v))
    const run = () => {
      if (q.op === 'insert') {
        const row = { id: `id${++seq}`, created_at: new Date().toISOString(), ...q.payload }
        if (name === 'comment_dm_events' && rows.some(r => r.user_id === row.user_id && r.comment_id === row.comment_id)) {
          return { data: null, error: { code: '23505', message: 'duplicate key' } }
        }
        rows.push(row)
        return { data: row, error: null }
      }
      if (q.op === 'upsert') { const row = { id: `conv${++seq}`, ...q.payload }; rows.push(row); return { data: row, error: null } }
      if (q.op === 'update') { rows.filter(match).forEach(r => Object.assign(r, q.payload)); return { data: null, error: null } }
      const found = rows.filter(match)
      if (q.opts.head) return { count: found.length, data: null, error: null }
      return { data: q.limit ? found.slice(0, q.limit) : found, error: null }
    }
    const api = {
      select: (_f, opts) => { if (q.op === 'select') q.opts = opts || {}; return api },
      insert: (p) => { q.op = 'insert'; q.payload = p; return api },
      upsert: (p) => { q.op = 'upsert'; q.payload = p; return api },
      update: (p) => { q.op = 'update'; q.payload = p; return api },
      eq: (k, v) => { q.filters.push([k, v, 'eq']); return api },
      gte: (k, v) => { q.filters.push([k, v, 'gte']); return api },
      is: (k, v) => { q.filters.push([k, v, 'is']); return api },
      order: () => api,
      limit: (n) => { q.limit = n; return api },
      single: () => Promise.resolve(run()),
      maybeSingle: () => Promise.resolve(run()),
      then: (ok, ko) => Promise.resolve(run()).then(ok, ko),
    }
    return api
  }
  return { from }
}

const PAGE = { userId: 'u1', channel: 'instagram', token: 'tok', pageId: 'P1', igId: 'IG1' }
const TRIGGER = { id: 't1', user_id: 'u1', enabled: true, channel: 'instagram', keywords: ['QUERO', 'eu quero'], match_mode: 'contains', media_id: null, dm_text: 'Oi {nome}! Aqui está o link: https://x.co', public_reply: 'Te chamei no Direct, {usuario}! 📩' }
const igChange = (id, text, from = { id: '777', username: 'ana.souza' }, media = 'M1') => ({ field: 'comments', value: { id, text, from, media: { id: media } } })

let tables, posts, http
beforeEach(() => {
  cdm._forget('u1')
  tables = { comment_dm_triggers: [{ ...TRIGGER }], comment_dm_events: [], conversations: [], messages: [] }
  posts = []
  http = { post: async (url, body, cfg) => { posts.push({ url, body, params: cfg?.params }); return { data: url.endsWith('/me/messages') ? { recipient_id: '9001', message_id: 'mid1' } : { id: 'r1' } } } }
})
const handle = (change, extra = {}) => cdm.handleComment({ page: PAGE, channel: 'instagram', change, http, db: fakeDb(tables), configured: true, ...extra })

describe('palavra-chave', () => {
  it('acha a palavra no comentário, ignorando acento, caixa, pontuação e emoji', () => {
    const t = { keywords: ['QUERO'], match_mode: 'contains' }
    expect(cdm.matches(t, 'Quero!!! 🔥')).toBe(true)
    expect(cdm.matches(t, 'eu QUERÓ muito')).toBe(true)
    expect(cdm.matches(t, 'queroo')).toBe(false)
    expect(cdm.matches(t, 'não sei')).toBe(false)
    expect(cdm.matches({ keywords: ['quero'], match_mode: 'exact' }, 'quero sim')).toBe(false)
    expect(cdm.matches({ keywords: ['quero'], match_mode: 'exact' }, ' QUERO! ')).toBe(true)
  })
  it('gatilho do post específico vence o de "qualquer post"; canal e ligado contam', () => {
    const any = { id: 'a', enabled: true, channel: 'both', keywords: ['quero'], media_id: null }
    const post = { id: 'p', enabled: true, channel: 'instagram', keywords: ['quero'], media_id: 'M9' }
    const off = { id: 'o', enabled: false, channel: 'instagram', keywords: ['quero'], media_id: 'M1' }
    expect(cdm.pickTrigger([any, post, off], { channel: 'instagram', mediaId: 'M9', text: 'quero' }).id).toBe('p')
    expect(cdm.pickTrigger([any, post, off], { channel: 'instagram', mediaId: 'M1', text: 'quero' }).id).toBe('a')
    expect(cdm.pickTrigger([post], { channel: 'facebook', mediaId: 'M9', text: 'quero' })).toBeNull()
  })
  it('lê o comentário do Instagram e o do Facebook (feed) no mesmo formato', () => {
    expect(cdm.parseChange(igChange('c1', 'quero'), 'instagram')).toEqual({ commentId: 'c1', mediaId: 'M1', fromId: '777', fromName: 'ana.souza', text: 'quero' })
    const fb = { field: 'feed', value: { item: 'comment', verb: 'add', comment_id: 'P1_55', post_id: 'P1_10', message: 'QUERO', from: { id: '42', name: 'Carlos Lima' } } }
    expect(cdm.parseChange(fb, 'facebook')).toEqual({ commentId: 'P1_55', mediaId: 'P1_10', fromId: '42', fromName: 'Carlos Lima', text: 'QUERO' })
    expect(cdm.parseChange({ field: 'feed', value: { item: 'like', verb: 'add' } }, 'facebook')).toBeNull()
    expect(cdm.parseChange({ field: 'feed', value: { item: 'comment', verb: 'edited', comment_id: 'x', message: 'quero' } }, 'facebook')).toBeNull()
  })
  it('valida o gatilho', () => {
    expect(() => cdm.cleanTrigger({ keywords: '', dm_text: 'oi' })).toThrow(/palavra-chave/)
    expect(() => cdm.cleanTrigger({ keywords: 'quero', dm_text: ' ' })).toThrow(/Direct/)
    expect(cdm.cleanTrigger({ keywords: 'QUERO, eu quero,QUERO', dm_text: 'oi', channel: 'both' })).toMatchObject({ keywords: ['QUERO', 'eu quero'], channel: 'both' })
    expect(() => cdm.cleanTrigger({ channel: 'tiktok' }, { partial: true })).toThrow(/Canal/)
  })
})

describe('comentário → Direct', () => {
  it('manda a resposta privada pelo comment_id, responde em público e espelha no Chat', async () => {
    const r = await handle(igChange('c1', 'QUERO 🔥'))
    expect(r.status).toBe('sent')
    expect(posts[0]).toMatchObject({ url: expect.stringMatching(/\/me\/messages$/), body: { recipient: { comment_id: 'c1' }, message: { text: 'Oi Ana! Aqui está o link: https://x.co' } } })
    expect(posts[1].url).toMatch(/\/c1\/replies$/)
    expect(posts[1].params.message).toBe('Te chamei no Direct, @ana.souza! 📩')
    const ev = tables.comment_dm_events[0]
    expect(ev).toMatchObject({ status: 'sent', contact_phone: 'ig9001', trigger_id: 't1' })
    expect(tables.messages[0]).toMatchObject({ contact_phone: 'ig9001', direction: 'outbound' })
  })
  it('webhook repetido do mesmo comentário não manda de novo', async () => {
    await handle(igChange('c1', 'quero'))
    expect(await handle(igChange('c1', 'quero'))).toEqual({ skipped: 'repetido' })
    expect(posts.filter(p => p.url.endsWith('/me/messages'))).toHaveLength(1)
  })
  it('a mesma pessoa comentando de novo no mesmo dia não recebe outro Direct', async () => {
    await handle(igChange('c1', 'quero'))
    const r = await handle(igChange('c2', 'quero de novo'))
    expect(r.status).toBe('skipped')
    expect(posts.filter(p => p.url.endsWith('/me/messages'))).toHaveLength(1)
  })
  it('ignora comentários da própria conta e sem a palavra-chave', async () => {
    expect(await handle(igChange('c3', 'quero', { id: 'IG1', username: 'minha.loja' }))).toEqual({ skipped: 'proprio' })
    expect(await handle(igChange('c4', 'que lindo'))).toEqual({ skipped: 'sem_gatilho' })
    expect(posts).toHaveLength(0)
  })
  it('erro da Meta fica registrado como falha (sem resposta pública)', async () => {
    http.post = async (url) => { posts.push({ url }); throw { response: { data: { error: { message: 'Comment too old' } } } } }
    const r = await handle(igChange('c5', 'quero'))
    expect(r).toMatchObject({ status: 'failed', error: 'Comment too old' })
    expect(posts).toHaveLength(1)
  })
  it('resposta ao Direct conta como conversa iniciada', () => {
    const s = cdm.statsOf([{ status: 'sent', replied_at: 'x' }, { status: 'sent' }, { status: 'failed' }, { status: 'skipped' }])
    expect(s).toEqual({ comments: 4, sent: 2, replied: 1, failed: 1, skipped: 1, replyRate: 50 })
  })
})
