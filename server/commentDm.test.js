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
    const get = (r, k) => (k.includes('->>') ? r[k.split('->>')[0]]?.[k.split('->>')[1]] : r[k])
    const match = (r) => q.filters.every(([k, v, kind]) => (kind === 'gte' ? String(r[k] || '') >= v : kind === 'is' ? (r[k] ?? null) === v : kind === 'in' ? v.includes(r[k]) : get(r, k) === v))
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
      if (q.op === 'update') { const hit = rows.filter(match); hit.forEach(r => Object.assign(r, q.payload)); return { data: hit.map(r => ({ ...r })), error: null } }
      const found = rows.filter(match).map(r => ({ ...r }))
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
      in: (k, v) => { q.filters.push([k, v, 'in']); return api },
      order: () => api,
      limit: (n) => { q.limit = n; return api },
      single: () => Promise.resolve(run()),
      maybeSingle: () => { const r = run(); return Promise.resolve({ ...r, data: Array.isArray(r.data) ? r.data[0] || null : r.data }) },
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
    expect(s).toEqual({ comments: 4, sent: 2, replied: 1, delivered: 0, phones: 0, failed: 1, skipped: 1, replyRate: 50 })
  })
})

// ── Fluxo com botões: comentário → botão → segue? → link → WhatsApp ───────────
describe('fluxo com botões', () => {
  const FLOW = { open_button: 'Quero o link', follow_on: true, follow_text: 'Só para seguidores', follow_button: 'Já sigo', final_text: 'Aqui está, {nome}!', link_url: 'https://x.co/guia', link_label: 'Abrir guia', ask_phone: true, ask_text: 'Me manda seu WhatsApp?' }
  let follows
  beforeEach(() => {
    follows = true
    tables.clients = []
    Object.assign(tables.comment_dm_triggers[0], { name: 'Guia', flow: { ...FLOW }, public_reply: null })
    http.get = async () => { if (follows === 'erro') throw { response: { data: { error: { code: 200, message: 'User consent is required' } } } }; return { data: { is_user_follow_business: follows } } }
  })
  const reply = (over = {}) => cdm.onReply({ page: PAGE, phone: 'ig9001', text: 'Quero o link', http, db: fakeDb(tables), configured: true, ...over })
  const tap = () => reply({ payload: `cdm:${tables.comment_dm_events[0].id}` })
  const ev = () => tables.comment_dm_events[0]
  const texts = () => posts.map(p => p.body?.message?.attachment?.payload?.text || p.body?.message?.text)
  const age = (ms) => { ev().updated_at = new Date(Date.now() - ms).toISOString() }

  it('a primeira mensagem vai com botão e o comentário vira lead no CRM', async () => {
    await handle(igChange('c1', 'QUERO'))
    expect(posts[0].body).toMatchObject({ recipient: { comment_id: 'c1' }, message: { attachment: { type: 'template', payload: { template_type: 'button', buttons: [{ type: 'postback', title: 'Quero o link', payload: `cdm:${ev().id}` }] } } } })
    expect(ev()).toMatchObject({ status: 'sent', step: 'opened', delivered_at: null, client_id: tables.clients[0].id })
    expect(tables.clients[0]).toMatchObject({ name: 'ana.souza', phone: 'ig9001', source: 'comment_dm', stage: 'lead', tags: ['comente e receba', 'Guia'], source_meta: { via: 'comente_receba' } })
  })
  it('quem já segue recebe o link direto e depois o pedido do WhatsApp', async () => {
    await handle(igChange('c1', 'QUERO'))
    const r = await tap(); await r.after()
    expect(r.handled).toBe(true)
    expect(posts[1].body).toMatchObject({ recipient: { id: '9001' }, message: { attachment: { payload: { text: 'Aqui está, Ana!', buttons: [{ type: 'web_url', url: 'https://x.co/guia', title: 'Abrir guia' }] } } } })
    expect(texts()[2]).toBe('Me manda seu WhatsApp?')
    expect(ev()).toMatchObject({ step: 'phone', follows: true })
    expect(ev().delivered_at).toBeTruthy()
    expect(tables.messages.map(m => m.content)).toContain('Aqui está, Ana!\n🔗 Abrir guia: https://x.co/guia')
  })
  it('quem não segue é convidado a seguir; só recebe depois que seguir', async () => {
    follows = false
    await handle(igChange('c1', 'QUERO'))
    await tap()
    expect(texts()[1]).toBe('Só para seguidores')
    expect(ev()).toMatchObject({ step: 'follow', follows: false })
    await tap()
    expect(texts()[2]).toMatch(/Ainda não apareceu/)
    expect(ev().delivered_at).toBeFalsy()
    follows = true
    await tap()
    expect(texts()[3]).toBe('Aqui está, Ana!')
  })
  it('se a Meta não informa se segue, não entrega: pede para responder e confere de novo', async () => {
    follows = 'erro'
    await handle(igChange('c1', 'QUERO'))
    await tap()
    expect(texts()[1]).toBe('Só para seguidores')
    await tap()
    expect(texts()[2]).toMatch(/Me responde "já sigo"/)
    expect(ev()).toMatchObject({ step: 'follow', error: expect.stringMatching(/não informou/) })
    expect(ev().delivered_at).toBeFalsy()
    follows = true
    await reply({ text: 'Já sigo!' })
    expect(texts()[3]).toBe('Aqui está, Ana!')
    expect(ev().error).toBeNull()
  })
  it('lê o toque direto na conversa quando a Meta não avisa, uma vez só', async () => {
    follows = false
    await handle(igChange('c1', 'QUERO'))
    age(60_000)
    const at = (ms) => new Date(Date.now() - ms).toISOString().replace(/\.\d+Z$/, '+0000')
    let msgs = [{ id: 'm2', created_time: at(30_000), from: { id: '9001' }, message: 'Quero o link' }, { id: 'm1', created_time: at(59_000), from: { id: 'IG1' }, message: 'sim' }]
    const saved = []
    const conv = { ...http, get: async (url, o) => (/\/P1\/conversations$/.test(url) ? { data: { data: [{ messages: { data: msgs } }] } } : http.get(url, o)) }
    const read = (h = conv) => cdm.readReplies({ pageOf: () => PAGE, sinceMs: 3600_000, http: h, db: fakeDb(tables), configured: true, save: async (m) => { saved.push(m.text) } })
    expect(await read()).toBe(1)
    expect(texts()[1]).toBe('Só para seguidores')
    expect(ev().step).toBe('follow')
    expect(saved).toEqual(['Quero o link'])
    // O mesmo toque de novo (na conversa ou no aviso atrasado da Meta) não repete o passo.
    expect(await read()).toBe(0)
    expect(await reply({ payload: `cdm:${ev().id}`, at: Date.now() - 30_000 })).toEqual({ handled: true })
    expect(posts).toHaveLength(2)
    // Pergunta não é toque: fica para a IA.
    age(60_000)
    msgs = [{ id: 'm3', created_time: at(20_000), from: { id: '9001' }, message: 'quanto custa?' }]
    expect(await read()).toBe(0)
    // Recusa da Meta: para de insistir nessa conversa por um tempo.
    let calls = 0
    const denied = { ...http, get: async () => { calls += 1; throw { response: { data: { error: { code: 200, message: 'no access' } } } } } }
    await read(denied); await read(denied)
    expect(calls).toBe(1)
  })
  it('quando a pessoa passa a seguir, recebe sozinha, uma vez só e dentro das 24 h', async () => {
    const release = () => cdm.releaseFollowers({ page: PAGE, triggers: tables.comment_dm_triggers, http, db: fakeDb(tables) })
    follows = false
    await handle(igChange('c1', 'QUERO'))
    await tap()
    expect(await release()).toBe(0)
    expect(posts).toHaveLength(2)
    follows = true
    age(24 * 3600_000)
    expect(await release()).toBe(0)
    age(3600_000)
    expect(await release()).toBe(1)
    expect(texts().slice(2)).toEqual(['Aqui está, Ana!', 'Me manda seu WhatsApp?'])
    expect(ev()).toMatchObject({ step: 'phone', follows: true })
    expect(await release()).toBe(0)
    expect(posts).toHaveLength(4)
  })
  it('toque duplo não manda duas vezes; tocar de novo mais tarde reenvia só o link', async () => {
    await handle(igChange('c1', 'QUERO'))
    await Promise.all([tap(), tap()])
    expect(posts).toHaveLength(3)
    await tap()
    expect(posts).toHaveLength(3)
    age(120_000)
    await tap()
    expect(posts).toHaveLength(4)
    expect(texts()[3]).toBe('Aqui está, Ana!')
  })
  it('"sim" escrito vale como toque; pergunta segue para a IA', async () => {
    await handle(igChange('c1', 'QUERO'))
    expect(await reply({ text: 'quanto custa?' })).toEqual({ handled: false })
    expect(posts).toHaveLength(1)
    expect((await reply({ text: 'Sim!' })).handled).toBe(true)
    expect(texts()[1]).toBe('Aqui está, Ana!')
  })
  it('guarda o WhatsApp respondido na ficha do lead', async () => {
    await handle(igChange('c1', 'QUERO'))
    await tap()
    expect(await reply({ text: 'qual o preço?' })).toEqual({ handled: false })
    expect((await reply({ text: 'é (43) 99999-1234' })).handled).toBe(true)
    expect(ev()).toMatchObject({ step: 'delivered', lead_phone: '5543999991234' })
    expect(tables.clients[0]).toMatchObject({ phone: '5543999991234', source_meta: { chat_id: 'ig9001', whatsapp: '5543999991234' } })
  })
  it('toque de outra pessoa ou de outra conta não avança o fluxo', async () => {
    await handle(igChange('c1', 'QUERO'))
    expect((await reply({ phone: 'ig555', payload: `cdm:${ev().id}` })).handled).toBe(false)
    expect((await reply({ page: { ...PAGE, userId: 'u2' }, payload: `cdm:${ev().id}` })).handled).toBe(false)
    expect(posts).toHaveLength(1)
  })
  it('falha ao entregar volta ao passo anterior, e um novo toque funciona', async () => {
    await handle(igChange('c1', 'QUERO'))
    const ok = http.post
    http.post = async () => { throw { response: { data: { error: { code: 2, message: 'instável' } } } } }
    await tap()
    expect(ev()).toMatchObject({ step: 'opened', error: 'instável' })
    http.post = ok
    await tap()
    expect(ev().step).toBe('phone')
  })
  it('botão recusado pela Meta: manda a mesma mensagem em texto', async () => {
    const ok = http.post
    http.post = async (url, body, cfg) => { if (body?.message?.attachment) throw { response: { data: { error: { code: 100, message: 'Invalid parameter' } } } }; return ok(url, body, cfg) }
    expect((await handle(igChange('c1', 'QUERO'))).status).toBe('sent')
    expect(posts[0].body.message.text).toMatch(/Responda "Quero o link"/)
  })
  it('app sem aprovação: guarda o lead, explica e responde no comentário', async () => {
    tables.comment_dm_triggers[0].flow.fallback_reply = 'Me chama no Direct, {usuario}!'
    http.post = async (url, body, cfg) => { posts.push({ url, body, params: cfg?.params }); if (url.endsWith('/me/messages')) throw { response: { data: { error: { code: 200, error_subcode: 2534048, message: 'App does not have Advanced Access' } } } }; return { data: {} } }
    const r = await handle(igChange('c1', 'QUERO'))
    expect(r).toMatchObject({ status: 'failed', error: cdm.NO_ACCESS_ERR })
    expect(posts).toHaveLength(2)
    expect(posts[1]).toMatchObject({ url: expect.stringMatching(/c1\/replies$/), params: { message: 'Me chama no Direct, @ana.souza!' } })
    expect(tables.clients[0]).toMatchObject({ phone: 'ig777', source: 'comment_dm' })
    // Depois da aprovação: tenta de novo sem repetir a resposta pública nem duplicar o lead.
    http.post = async (url, body, cfg) => { posts.push({ url, body, params: cfg?.params }); return { data: { recipient_id: '777' } } }
    expect(await cdm.retryFailed({ page: PAGE, http, db: fakeDb(tables), pause: 0 })).toEqual({ matched: 1, sent: 1, failed: 0 })
    expect(posts).toHaveLength(3)
    expect(ev()).toMatchObject({ status: 'sent', step: 'opened', contact_phone: 'ig777' })
    expect(tables.clients).toHaveLength(1)
  })
  it('valida os passos', () => {
    const base = { keywords: 'quero', dm_text: 'oi' }
    expect(() => cdm.cleanTrigger({ ...base, flow: { follow_on: true, link_url: 'x.co' } })).toThrow(/precisa ter um botão/)
    expect(() => cdm.cleanTrigger({ ...base, flow: { open_button: 'Quero' } })).toThrow(/depois de tocar/)
    expect(() => cdm.cleanTrigger({ ...base, flow: { open_button: 'Quero', link_url: 'javascript:alert(1)' } })).toThrow(/link/)
    expect(cdm.cleanTrigger({ ...base, flow: { open_button: 'Quero', link_url: 'x.co/a' } }).flow.link_url).toBe('https://x.co/a')
  })
  it('reconhece o telefone no meio da frase', () => {
    expect(cdm.findPhone('meu zap é 43 9 9999 1234 obg')).toBe('5543999991234')
    expect(cdm.findPhone('+55 (11) 98888-7777')).toBe('5511988887777')
    expect(cdm.findPhone('pedido 123456')).toBeNull()
  })
})

describe('leitura dos comentários (sem webhook)', () => {
  const ago = (min) => new Date(Date.now() - min * 60_000).toISOString()
  const c = (id, text, min, from = { id: `p${id}`, username: `pessoa${id}` }) => ({ id, text, timestamp: ago(min), from })
  let list
  beforeEach(() => {
    tables.clients = []
    Object.assign(tables.comment_dm_triggers[0], { flow: {}, public_reply: null, updated_at: ago(60) })
    list = [c('1', 'quero', 10), c('2', 'quero', 120), c('3', 'lindo', 5), c('4', 'quero', 5, { id: 'IG1', username: 'eu' }), c('5', 'quero', 8 * 24 * 60)]
    http.get = async () => ({ data: { data: [{ id: 'M1', comments: { data: list } }] } })
  })
  const scan = (over = {}) => cdm.scan({ page: PAGE, triggers: tables.comment_dm_triggers, http, db: fakeDb(tables), pause: 0, ...over })

  it('só dispara para comentários feitos depois que o gatilho foi ligado', async () => {
    expect(await scan()).toEqual({ matched: 1, sent: 1, failed: 0 })
    expect(posts.map(p => p.body.recipient.comment_id)).toEqual(['1'])
    expect(await scan()).toEqual({ matched: 0, sent: 0, failed: 0 }) // já registrado
  })
  it('"enviar para quem já comentou" inclui os antigos, até o prazo de 7 dias', async () => {
    expect(await scan({ since: 0 })).toEqual({ matched: 2, sent: 2, failed: 0 })
    expect(posts.map(p => p.body.recipient.comment_id)).toEqual(['2', '1'])
  })
  it('gatilho desligado não lê nada', async () => {
    tables.comment_dm_triggers[0].enabled = false
    http.get = async () => { throw new Error('não devia ler') }
    expect(await scan()).toEqual({ matched: 0, sent: 0, failed: 0 })
  })
})
