import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const X = require('./exportData')

// Banco falso: tabelas em memória, com .eq/.order/.range e count no head.
function fakeDb(tables, { noCreatedAt = [] } = {}) {
  const calls = []
  return {
    calls,
    from(table) {
      const st = { table, filters: [], range: null, order: null, head: false }
      const q = {
        select(_c, opts) { st.head = !!opts?.head; return q },
        eq(col, v) { st.filters.push([col, v]); return q },
        order(col) { st.order = col; return q },
        range(a, b) { st.range = [a, b]; return q },
        then(res, rej) {
          calls.push({ table, ...st })
          if (!(table in tables)) return Promise.resolve({ data: null, error: { code: '42P01', message: `relation "${table}" does not exist` } }).then(res, rej)
          if (st.order === 'created_at' && noCreatedAt.includes(table)) return Promise.resolve({ data: null, error: { message: 'column created_at does not exist' } }).then(res, rej)
          let rows = tables[table].filter((r) => st.filters.every(([c, v]) => r[c] === v))
          if (st.head) return Promise.resolve({ count: rows.length, error: null }).then(res, rej)
          if (st.range) rows = rows.slice(st.range[0], st.range[1] + 1)
          return Promise.resolve({ data: rows, error: null }).then(res, rej)
        },
      }
      return q
    },
  }
}

describe('exportar meus dados', () => {
  it('só o dono exporta', () => {
    expect(X.isOwner({ sub: 'u1' })).toBe(true)
    expect(X.isOwner({ sub: 'u1', member_id: 'm1' })).toBe(false)
    expect(X.isOwner(null)).toBe(false)
  })

  it('tira colunas de segredo e mantém as comuns', () => {
    expect(X.stripSecrets({ id: 1, name: 'Ana', lead_key: 'cnpj:1', name_key: 'ana', openai_key: 'sk-x', wa_access_token: 't', calendar_token: 'c', code_hash: 'h', session_id: 's' }))
      .toEqual({ id: 1, name: 'Ana', lead_key: 'cnpj:1', name_key: 'ana', session_id: 's' })
  })

  it('pagina, filtra pela conta, pula tabela ausente e não inclui settings', async () => {
    const clients = Array.from({ length: 2500 }, (_, i) => ({ id: i, user_id: i % 2 ? 'u1' : 'outra', name: `C${i}`, created_at: '2026-01-01' }))
    const db = fakeDb({ clients, messages: [{ id: 'm', user_id: 'u1', content: 'oi', created_at: '2026-01-01' }], settings: [{ user_id: 'u1', openai_key: 'x' }], team_queues: [{ id: 'q', user_id: 'u1' }] }, { noCreatedAt: ['team_queues'] })
    const out = await X.exportAll({ sub: 'u1', email: 'a@b.com' }, { db, now: new Date('2026-12-02T12:00:00Z') })
    expect(out).toMatchObject({ format: 'riseflow-export', version: 1, exported_at: '2026-12-02T12:00:00.000Z', account: { user_id: 'u1', email: 'a@b.com' } })
    expect(out.tables.clients).toHaveLength(1250)
    expect(out.tables.clients.every((c) => c.user_id === 'u1')).toBe(true)
    expect(out.counts.clients).toEqual({ label: 'Clientes e leads', rows: 1250 })
    expect(out.tables.messages).toHaveLength(1)
    expect(out.tables.team_queues).toEqual([{ id: 'q', user_id: 'u1' }])
    expect(out.tables.settings).toBeUndefined()
    expect(out.skipped.find((s) => s.table === 'deals')).toMatchObject({ reason: 'não existe nesta conta' })
    expect(db.calls.filter((c) => c.table === 'clients').every((c) => c.filters.some(([k, v]) => k === 'user_id' && v === 'u1'))).toBe(true)
  })

  it('prévia conta linhas só das tabelas que existem', async () => {
    const db = fakeDb({ clients: [{ user_id: 'u1' }, { user_id: 'u1' }, { user_id: 'x' }] })
    expect(await X.preview({ sub: 'u1' }, { db })).toEqual({ items: [{ table: 'clients', label: 'Clientes e leads', rows: 2 }] })
    expect(X.filename(new Date('2026-12-02T12:00:00Z'))).toBe('riseflow-dados-2026-12-02.json')
  })
})
