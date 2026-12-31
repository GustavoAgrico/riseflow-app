import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRequire } from 'module'
const require = createRequire(import.meta.url)
const { pagedFetch } = require('./restPaging')

const URL_ = 'https://x.supabase.co/rest/v1/messages?select=*'
let calls, table, real
const json = (rows, from, total = '*', status = 200) => new Response(JSON.stringify(rows), { status, headers: { 'content-type': 'application/json', 'content-range': rows.length ? `${from}-${from + rows.length - 1}/${total}` : `*/${total}` } })
beforeEach(() => {
  calls = []; real = globalThis.fetch
  globalThis.fetch = async (u, init) => {
    const url = new URL(u); calls.push(url)
    const from = Number(url.searchParams.get('offset') || 0), n = Math.min(1000, Number(url.searchParams.get('limit') || 1000))
    return json(table.slice(from, from + n), from, new Headers(init?.headers).get('prefer') ? table.length : '*')
  }
})
afterEach(() => { globalThis.fetch = real; vi.restoreAllMocks() })
const fill = (n) => { table = Array.from({ length: n }, (_, id) => ({ id })) }

describe('leitura acima de 1000 linhas', () => {
  it('traz todas as linhas, com ordem estável', async () => {
    fill(2263)
    const rows = await (await pagedFetch(`${URL_}&order=created_at.asc`)).json()
    expect(rows).toHaveLength(2263)
    expect(rows.at(-1).id).toBe(2262)
    expect(calls.at(-1).searchParams.get('order')).toBe('created_at.asc,id.asc')
  })
  it('até 999 linhas faz uma chamada só; com 1000 exatas não duplica', async () => {
    fill(999); expect(await (await pagedFetch(URL_)).json()).toHaveLength(999); expect(calls).toHaveLength(1)
    fill(1000); expect(await (await pagedFetch(URL_)).json()).toHaveLength(1000)
  })
  it('quem pediu limite, faixa ou um item só continua como pediu; escrita também', async () => {
    fill(3000)
    for (const [u, init] of [[`${URL_}&limit=1000`], [URL_, { headers: { Range: '0-999' } }], [URL_, { headers: { Accept: 'application/vnd.pgrst.object+json' } }], [URL_, { method: 'POST' }], ['https://x.supabase.co/rest/v1/rpc/f']]) {
      calls = []
      expect(await (await pagedFetch(u, init)).json()).toHaveLength(1000)
      expect(calls).toHaveLength(1)
    }
  })
  it('mantém o total pedido e o servidor aceita os cabeçalhos do supabase-js', async () => {
    fill(1500)
    const r = await pagedFetch(URL_, { headers: new Headers({ Prefer: 'count=exact' }) })
    expect(r.headers.get('content-range')).toBe('0-1499/1500')
  })
  it('linha que muda de página enquanto lê não aparece duas vezes', async () => {
    fill(1500); const base = globalThis.fetch
    globalThis.fetch = async (u, i) => { if (/offset=1000/.test(u)) table.unshift({ id: 'nova' }); return base(u, i) }
    const ids = (await (await pagedFetch(URL_)).json()).map(r => r.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
  it('sem coluna id devolve o que veio; erro no meio não vira lista incompleta; tem teto', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    fill(1500); const base = globalThis.fetch
    globalThis.fetch = async (u, i) => (/order=/.test(u) ? new Response('{}', { status: 400 }) : base(u, i))
    expect(await (await pagedFetch(URL_)).json()).toHaveLength(1000)
    globalThis.fetch = async (u, i) => (/offset=1000/.test(u) ? new Response('{}', { status: 500 }) : base(u, i))
    expect((await pagedFetch(URL_)).status).toBe(500)
    globalThis.fetch = base; fill(25000)
    expect(await (await pagedFetch(URL_)).json()).toHaveLength(20000)
  })
})
