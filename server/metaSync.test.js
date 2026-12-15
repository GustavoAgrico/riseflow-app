import { describe, it, expect, afterEach } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const sync = require('./metaSync')

const busy = () => Object.assign(new Error('500'), { response: { status: 500, data: { error: { code: 1, message: "Please reduce the amount of data you're asking for" } } } })
const denied = () => Object.assign(new Error('403'), { response: { status: 403, data: { error: { code: 200, message: 'sem permissão' } } } })
const thread = { participants: { data: [{ id: 'IG', username: 'eu' }, { id: '77', username: 'ana' }] }, messages: { data: [
  { id: 'm2', message: 'Oi Ana', from: { id: 'IG' }, created_time: '2026-12-01T10:05:00+0000' },
  { id: 'm1', message: 'Olá', from: { id: '77' }, created_time: '2026-12-01T10:00:00+0000' },
  { id: 'm3', message: '', attachments: { data: [{}] }, from: { id: '77' }, created_time: '2026-12-01T10:06:00+0000' },
  { id: 'm4', message: '', from: { id: '77' }, created_time: '2026-12-01T10:07:00+0000' },
] } }
const ctx = { userId: 'U', channel: 'instagram', pageId: 'P', token: 't', selfIds: ['IG', 'eu'] }
const wait = () => sync._jobs.get('U:instagram').promise

afterEach(() => sync.cancel('U', 'instagram'))

describe('importação do Direct', () => {
  it('separa contato, direção, ordem e anexos', () => {
    const t = sync.parseThread(thread, ctx)
    expect(t).toMatchObject({ phone: 'ig77', name: 'ana' })
    expect(t.messages.map(m => [m.id, m.direction, m.text])).toEqual([['m1', 'inbound', 'Olá'], ['m2', 'outbound', 'Oi Ana'], ['m3', 'inbound', '📎 Anexo']])
  })
  it('não duplica o que o webhook já gravou com outro id', () => {
    const { messages } = sync.parseThread(thread, ctx)
    const have = [{ external_id: 'instagram-123', content: 'Olá', direction: 'inbound', created_at: '2026-12-01T10:00:02Z' }, { external_id: 'm2', content: 'x', direction: 'outbound', created_at: '2026-12-01T10:05:00Z' }]
    expect(sync.onlyNew(messages, have).map(m => m.id)).toEqual(['m3'])
  })
  it('responde na hora, diminui o pedido quando a Meta recusa e termina', async () => {
    const limits = []
    const get = async (url, { params }) => {
      if (!url.endsWith('/conversations')) return { data: thread }
      limits.push(params.limit)
      if (limits.length < 3) throw busy()
      return { data: { data: [{ id: 't1' }] } }
    }
    const chats = []
    expect(sync.start({ ...ctx, onChat: (p) => chats.push(p) }, { get, sleep: async () => {}, store: async ({ thread: t }) => t.messages.length })).toMatchObject({ state: 'running' })
    await wait()
    expect(limits).toEqual([20, 5, 1])
    expect(chats).toEqual(['ig77'])
    expect(sync.status('U', 'instagram')).toMatchObject({ state: 'done', conversations: 1, messages: 3 })
  })
  it('app sem aprovação: diz o motivo em vez de insistir na listagem', async () => {
    const urls = []
    const get = async (url, { params }) => {
      urls.push(url)
      if (url.endsWith('/media')) return { data: { data: [{ comments: { data: [{ from: { id: 'IG' } }, { from: { id: '9' } }] } }] } }
      if (params.user_id) throw Object.assign(new Error('403'), { response: { status: 403, data: { error: { code: 200, error_subcode: 2534048, message: 'sem acesso avançado' } } } })
      throw busy()
    }
    sync.start({ ...ctx, igId: 'IG' }, { get, sleep: async () => {} })
    await wait()
    expect(sync.status('U', 'instagram')).toMatchObject({ state: 'blocked', nextAt: null, error: sync.NO_ACCESS_MSG })
    expect(urls.length).toBe(2)
    sync._access.clear()
  })
  it('Meta fora: agenda nova tentativa; sem permissão: para e mostra o motivo', async () => {
    sync.start(ctx, { get: async () => { throw busy() }, sleep: async () => {} })
    await wait()
    const s = sync.status('U', 'instagram')
    expect(s).toMatchObject({ state: 'waiting' }); expect(s.error).toMatch(/Meta/); expect(new Date(s.nextAt) > new Date()).toBe(true)
    sync.start(ctx, { get: async () => { throw denied() }, sleep: async () => {} })
    await wait()
    expect(sync.status('U', 'instagram')).toMatchObject({ state: 'error', error: 'sem permissão', nextAt: null })
  })
})
