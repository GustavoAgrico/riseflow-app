import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const D = require('./deals')
const C = require('./core')
const { pipelineQuery, revenueOf } = require('./pipeline')

describe('empresas', () => {
  it('chave de nome igual à do banco (acento, pontuação, Ltda/ME/S.A.)', () => {
    expect(D.companyKey('Clínica Sorriso Ltda.')).toBe('clinica sorriso')
    expect(D.companyKey('CLINICA SORRISO ME')).toBe('clinica sorriso')
    expect(D.companyKey('Sorriso S.A.')).toBe('sorriso')
    expect(D.companyKey('X Ltda ME')).toBe('x')
    expect(D.companyKey('  ')).toBeNull()
  })
  it('valida empresa: nome obrigatório, CNPJ com 14 números, UF maiúscula', () => {
    expect(() => D.cleanCompany({}, { creating: true })).toThrow(/nome/)
    expect(() => D.cleanCompany({ name: 'A', cnpj: '123' })).toThrow(/14/)
    expect(D.cleanCompany({ name: ' Sorriso ', cnpj: '11.222.333/0001-81', uf: 'pr', hack: 1 })).toEqual({ name: 'Sorriso', cnpj: '11222333000181', uf: 'PR' })
  })
  it('resumo por empresa: contatos, abertos, receita ganha (fechado), perdidos', () => {
    const [s, t] = D.summarizeCompanies(
      [{ id: 'a', name: 'A', created_at: '2026-01-01' }, { id: 'b', name: 'B', created_at: '2026-01-01' }],
      [
        { company_id: 'a', value: 1000, created_at: '2026-11-01' },
        { company_id: 'a', value: 500, won_value: 400, revenue: 400, won_at: '2026-11-10', updated_at: '2026-11-10' },
        { company_id: 'a', value: 300, lost_at: '2026-11-05' },
        { company_id: 'z', value: 9999 },
      ],
      [{ company_id: 'a' }, { company_id: 'a' }, { company_id: 'b' }],
    )
    expect(s).toMatchObject({ id: 'a', contacts: 2, openDeals: 1, openValue: 1000, wonDeals: 1, wonValue: 400, lostDeals: 1, lastActivity: '2026-11-10' })
    expect(t).toMatchObject({ id: 'b', contacts: 1, openValue: 0 })
  })
})

describe('negócios', () => {
  it('criação exige cliente e título; campos travados não passam', () => {
    expect(() => D.cleanDeal({ title: 'x' }, { creating: true })).toThrow(/cliente/)
    expect(() => D.cleanDeal({ client_id: '11111111-1111-4111-8111-111111111111' }, { creating: true })).toThrow(/nome/)
    const d = D.cleanDeal({ client_id: '11111111-1111-4111-8111-111111111111', title: ' Renovação ', value: '-3', user_id: 'x', won_at: 'x', id: 'x', lost_reason: 'inventado', expected_close: '31/12' }, { creating: true })
    expect(d).toEqual({ client_id: '11111111-1111-4111-8111-111111111111', title: 'Renovação', value: 0, lost_reason: 'outro', expected_close: null })
  })
  it('situação pelas datas do banco', () => {
    expect([{ won_at: 'x' }, { lost_at: 'x' }, {}].map(D.dealKind)).toEqual(['won', 'lost', 'open'])
  })
  it('receita = fechado quando houver', () => {
    expect(revenueOf({ value: 1000, won_value: 800 })).toBe(800)
    expect(revenueOf({ value: 1000, won_value: null })).toBe(1000)
  })
  it('funil lê all_deals e cai para clients se a migração não rodou', async () => {
    const seen = []
    const db = (fail) => ({ from: (t) => { seen.push(t); return { t } } })
    const build = async ({ t }) => (t === 'all_deals' ? { error: { code: 'PGRST205', message: 'not in schema cache' } } : { data: [{ value: 1 }] })
    expect(await pipelineQuery(db(), build)).toEqual({ data: [{ value: 1 }] })
    expect(seen).toEqual(['all_deals', 'clients'])
    seen.length = 0
    expect(await pipelineQuery(db(), async ({ t }) => ({ data: [t] }))).toEqual({ data: ['all_deals'] })
    expect(seen).toEqual(['all_deals'])
  })
  it('histórico: eventos do negócio com o nome dele; tempo por etapa só do principal', () => {
    const label = (k) => ({ lead: 'Novo Lead', qual: 'Qualificado', closed: 'Fechado' })[k] || k
    const events = [
      { kind: 'created', to_stage: 'lead', data: {}, created_at: '2026-11-01T00:00:00Z' },
      { kind: 'deal_created', deal_id: 'd1', to_stage: 'lead', to_value: 800, data: { deal: true, title: 'Clareamento' }, created_at: '2026-11-02T00:00:00Z' },
      { kind: 'stage', deal_id: 'd1', from_stage: 'lead', to_stage: 'closed', seconds_in_prev: 86400, data: { deal: true, title: 'Clareamento', won_value: 750 }, created_at: '2026-11-03T00:00:00Z' },
      { kind: 'deal_deleted', from_stage: 'qual', from_value: 200, data: { deal: true, title: 'Manutenção' }, created_at: '2026-11-04T00:00:00Z' },
    ]
    const items = C.buildTimeline({ events }, label)
    expect(items.find(i => i.title === 'Novo negócio: Clareamento').detail).toBe('Novo Lead · R$ 800')
    expect(items.find(i => i.title === '«Clareamento» Novo Lead → Fechado')).toMatchObject({ dealId: 'd1', detail: 'ficou 1 dia em Novo Lead · fechado por R$ 750' })
    expect(items.find(i => i.title === 'Negócio removido: Manutenção').detail).toBe('estava em Qualificado · R$ 200')
    expect(C.timeInStages(events, 'lead', Date.parse('2026-11-01T02:00:00Z'))).toEqual({ lead: 7200 })
  })
})

describe('/api/deals e /api/companies', () => {
  let server, base
  const calls = []
  const stub = (rel, exp) => { const p = require.resolve(rel); require.cache[p] = { id: p, filename: p, loaded: true, exports: exp } }
  beforeAll(async () => {
    stub('../supabaseClient', { supabase: {}, isConfigured: true })
    stub('../realtime', { emitSalesUpdate: (u, t) => calls.push(['emit', u, t]) })
    const real = require('./deals')
    stub('./deals', {
      ...real,
      createDeal: async (u, b) => { calls.push(['create', u, b]); if (b.client_id === 'outro') throw C.httpError(404, 'Cliente não encontrado.'); return { id: 'd1', ...b } },
      updateDeal: async (u, id, b) => { calls.push(['update', u, id, b]); return { id, ...b } },
      createCompany: async () => { throw C.httpError(409, 'Já existe: Sorriso.', { existing: { id: 'c1', name: 'Sorriso' } }) },
      listCompanies: async (u) => [{ id: 'c1', user: u }],
    })
    delete require.cache[require.resolve('../routes/deals')]
    const express = require('express')
    const app = express()
    app.use(express.json())
    app.use((req, res, next) => { req.user = { sub: 'dono' }; next() })
    const r = require('../routes/deals')
    app.use('/api/deals', r.deals)
    app.use('/api/companies', r.companies)
    await new Promise(ok => { server = app.listen(0, '127.0.0.1', ok) })
    base = `http://127.0.0.1:${server.address().port}/api`
  })
  afterAll(async () => { await new Promise(ok => server?.close(ok)); for (const m of ['../supabaseClient', '../realtime', './deals', '../routes/deals']) delete require.cache[require.resolve(m)] })
  const call = (method, path, body) => fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) }).then(async r => ({ status: r.status, body: await r.json() }))

  it('cria negócio para o dono do token e avisa o painel ao vivo', async () => {
    const r = await call('POST', '/deals', { client_id: 'c', title: 'Plano Pro', user_id: 'hacker' })
    expect(r.status).toBe(200)
    expect(calls.find(c => c[0] === 'create')[1]).toBe('dono')
    expect(calls).toContainEqual(['emit', 'dono', 'deals'])
    expect((await call('POST', '/deals', { client_id: 'outro', title: 'x' })).status).toBe(404)
  })
  it('id inválido → 404 sem tocar no banco', async () => {
    const n = calls.length
    expect((await call('PATCH', '/deals/abc', { stage: 'x' })).status).toBe(404)
    expect(calls.length).toBe(n)
  })
  it('empresa duplicada → 409 com a existente', async () => {
    const r = await call('POST', '/companies', { name: 'Sorriso Ltda' })
    expect(r).toEqual({ status: 409, body: { error: 'Já existe: Sorriso.', existing: { id: 'c1', name: 'Sorriso' } } })
    expect((await call('GET', '/companies')).body).toEqual([{ id: 'c1', user: 'dono' }])
  })
})
