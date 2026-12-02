import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const stub = (rel, exp) => { const p = require.resolve(rel); require.cache[p] = { id: p, filename: p, loaded: true, exports: exp } }

describe('/api/clients: duplicados e campos protegidos', () => {
  let server, base, writes
  const DUP = [{ id: 'c1', name: 'Ana Souza', why: ['mesmo telefone'] }]
  beforeAll(async () => {
    writes = []
    const chain = (table) => {
      let op, payload
      const api = {
        insert(p) { op = 'insert'; payload = p; return api }, update(p) { op = 'update'; payload = p; return api },
        select() { return api }, eq() { return api },
        single: async () => { writes.push({ table, op, payload }); return { data: { id: 'novo', ...payload }, error: null } },
      }
      return api
    }
    stub('../supabaseClient', { supabase: { from: chain }, isConfigured: true })
    stub('../realtime', { emitSalesUpdate: () => {} })
    const core = require('./core')
    stub('./core', { ...core, checkDuplicates: async (u, cand) => (String(cand.phone || '').includes('8888') ? DUP : []) })
    delete require.cache[require.resolve('../routes/clients')]
    const express = require('express')
    const app = express()
    app.use(express.json())
    app.use((req, res, next) => { req.user = { sub: 'u1' }; next() })
    app.use('/api/clients', require('../routes/clients'))
    await new Promise(r => { server = app.listen(0, '127.0.0.1', r) })
    base = `http://127.0.0.1:${server.address().port}/api/clients`
  })
  afterAll(async () => { await new Promise(r => server?.close(r)); for (const m of ['../supabaseClient', '../realtime', './core', '../routes/clients']) delete require.cache[require.resolve(m)] })

  const post = (body) => fetch(base, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async r => ({ status: r.status, body: await r.json() }))

  it('duplicado: 409 com quem já existe (a tela decide)', async () => {
    const r = await post({ name: 'Ana', phone: '(11) 98888-7777' })
    expect(r.status).toBe(409)
    expect(r.body).toMatchObject({ error: 'Já existe: Ana Souza (mesmo telefone).', duplicates: DUP })
    expect(writes).toHaveLength(0)
  })
  it('criação rápida reaproveita o existente; "criar mesmo assim" cria', async () => {
    expect((await post({ name: 'Ana', phone: '11988887777', onDuplicate: 'return' })).body).toMatchObject({ id: 'c1', duplicateOf: true })
    const r = await post({ name: 'Ana', phone: '11988887777', allowDuplicate: true })
    expect(r.status).toBe(200)
    expect(writes.at(-1).payload).toMatchObject({ name: 'Ana', user_id: 'u1' })
    expect(writes.at(-1).payload).not.toHaveProperty('allowDuplicate')
  })
  it('PATCH ignora id/dono/datas automáticas e valida motivo, valor e data', async () => {
    writes.length = 0
    await fetch(`${base}/c9`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ owner: 'x', id: 'hack', user_id: 'outro', won_at: '2020-01-01', lost_at: 'x', stage: 'lost', lost_reason: 'inventado', won_value: '-5', expected_close: '31/12/2026' }) })
    expect(writes[0].payload).toEqual({ stage: 'lost', lost_reason: 'outro', won_value: 0, expected_close: null })
  })
})
