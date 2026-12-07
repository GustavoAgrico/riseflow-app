import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const A = require('./automations')

const U = 'u1'
// Banco de mentira: from().select/eq/insert/update/maybeSingle e await.
function fakeDb(tables) {
  const log = []
  const from = (t) => {
    const st = { op: 'select', filters: [], patch: null, row: null }
    const rows = () => (tables[t] || []).filter(r => st.filters.every(([k, v]) => r[k] === v))
    const q = {
      select: () => q,
      eq: (k, v) => { st.filters.push([k, v]); return q },
      insert: (row) => { st.op = 'insert'; st.row = row; (tables[t] ||= []).push(row); log.push(['insert', t, row]); return q },
      update: (p) => { st.op = 'update'; st.patch = p; return q },
      maybeSingle: async () => ({ data: st.op === 'insert' ? { id: 'n1', created_at: '2026-12-02T10:00:00Z' } : rows()[0] || null, error: null }),
      then: (ok, ko) => {
        if (st.op === 'update') { const r = rows(); r.forEach(x => Object.assign(x, st.patch)); log.push(['update', t, st.patch, r.length]) }
        return Promise.resolve({ data: rows(), error: null }).then(ok, ko)
      },
    }
    return q
  }
  return { from, log }
}
const NOW = new Date('2026-12-02T15:00:00Z')
function setup({ automation = {}, client = {}, deal = null, run = {} } = {}) {
  const tables = {
    crm_automations: [{ id: 'a1', user_id: U, name: 'Proposta parada', active: true, delay_minutes: 0, only_if_still: true, actions: [], ...automation }],
    clients: [{ id: 'c1', user_id: U, name: 'Ana Souza', phone: '(43) 99999-0000', company: 'Clínica Sorriso', stage: 'prop', value: 1500, tags: [], assigned_to: 'Bia', ...client }],
    deals: deal ? [{ id: 'd1', user_id: U, title: 'Recompra', stage: 'prop', value: 900, ...deal }] : [],
    pipeline_stages: [{ user_id: U, key: 'prop', label: 'Proposta' }],
    crm_tasks: [], notifications: [],
  }
  const db = fakeDb(tables)
  const deps = { db, sendText: vi.fn(async () => {}), sendPush: vi.fn(async () => {}), emitToUser: vi.fn() }
  const r = { id: 'r1', user_id: U, automation_id: 'a1', client_id: 'c1', deal_id: deal ? 'd1' : null, stage: 'prop', created_at: NOW.toISOString(), ...run }
  return { tables, db, deps, run: r }
}

beforeEach(() => A._waSent.clear())

describe('regras', () => {
  it('valida nome, ações e limites', () => {
    expect(() => A.cleanAutomation({ actions: [{ type: 'task', title: 'x' }] }, { creating: true })).toThrow(/nome/)
    expect(() => A.cleanAutomation({ name: 'x', actions: [] }, { creating: true })).toThrow(/pelo menos uma/)
    expect(() => A.cleanAutomation({ name: 'x', actions: [{ type: 'hack' }] }, { creating: true })).toThrow(/desconhecida/)
    expect(() => A.cleanAutomation({ name: 'x', actions: [{ type: 'task' }] }, { creating: true })).toThrow(/título/)
    expect(() => A.cleanAutomation({ name: 'x', actions: [{ type: 'whatsapp', text: ' ' }] }, { creating: true })).toThrow(/mensagem/)
    expect(() => A.cleanAutomation({ name: 'x', actions: Array(7).fill({ type: 'notify' }) }, { creating: true })).toThrow(/6/)
    const r = A.cleanAutomation({ name: ' Ganhou ', event: 'x', stage: '', scope: 'hack', delay_minutes: 9e9, user_id: 'outra', actions: [{ type: 'task', title: 'Oi', due_in_days: '3', extra: 1 }] }, { creating: true })
    expect(r).toEqual({ name: 'Ganhou', event: 'enter_stage', stage: null, scope: 'any', delay_minutes: 525600, actions: [{ type: 'task', title: 'Oi', due_in_days: 3 }] })
    expect(A.cleanAutomation({ active: false })).toEqual({ active: false })
  })
  it('variáveis da mensagem', () => {
    const v = A.buildVars({ client: { name: 'Ana Souza', company: 'Sorriso', value: 1500, assigned_to: 'Bia' }, deal: { title: 'Recompra', value: 900, won_value: 800 }, stageLabel: 'Proposta' })
    expect(v).toMatchObject({ nome: 'Ana Souza', primeiro_nome: 'Ana', empresa: 'Sorriso', negocio: 'Recompra', etapa: 'Proposta', responsavel: 'Bia' })
    expect(v.valor).toMatch(/800/)
    expect(A.render('Oi {primeiro_nome}, {xyz} {negocio}', { primeiro_nome: 'Ana', negocio: '' })).toBe('Oi Ana, {xyz}')
  })
})

describe('executor', () => {
  it('cria tarefa, avisa (socket + push), etiqueta e atribui', async () => {
    const s = setup({ automation: { actions: [
      { type: 'task', title: 'Follow-up com {primeiro_nome}', due_in_days: 2 },
      { type: 'notify', text: '' },
      { type: 'tag', tag: 'quente' },
      { type: 'assign', to: 'Caio' },
    ] } })
    const out = await A.executeRun(s.run, s.deps, NOW)
    expect(out.status).toBe('done')
    expect(s.tables.crm_tasks[0]).toMatchObject({ user_id: U, client_id: 'c1', title: 'Follow-up com Ana', due_date: '2026-12-04', done: false })
    expect(s.tables.notifications[0]).toMatchObject({ user_id: U, type: 'crm_automation', message: 'Ana Souza entrou em Proposta. Responsável: Bia.' })
    expect(s.deps.emitToUser).toHaveBeenCalledWith(U, 'notification', expect.objectContaining({ url: '/crm?abrir=c1' }))
    expect(s.deps.sendPush).toHaveBeenCalled()
    expect(s.tables.clients[0].tags).toEqual(['quente'])
    expect(s.tables.clients[0].assigned_to).toBe('Caio')
  })
  it('negócio adicional: atribui no negócio, não no contato', async () => {
    const s = setup({ deal: {}, automation: { actions: [{ type: 'assign', to: 'Caio' }, { type: 'task', title: '{negocio} de {nome}' }] } })
    await A.executeRun(s.run, s.deps, NOW)
    expect(s.tables.deals[0].assigned_to).toBe('Caio')
    expect(s.tables.clients[0].assigned_to).toBe('Bia')
    expect(s.tables.crm_tasks[0].title).toBe('Recompra de Ana Souza')
  })
  it('com espera: pula se saiu da etapa; desativado também pula', async () => {
    let s = setup({ automation: { delay_minutes: 2880, actions: [{ type: 'task', title: 'x' }] }, client: { stage: 'neg' } })
    expect(await A.executeRun(s.run, s.deps, NOW)).toMatchObject({ status: 'skipped', error: expect.stringMatching(/Saiu da etapa/) })
    expect(s.tables.crm_tasks).toHaveLength(0)
    s = setup({ automation: { delay_minutes: 2880, only_if_still: false, actions: [{ type: 'task', title: 'x' }] }, client: { stage: 'neg' } })
    expect((await A.executeRun(s.run, s.deps, NOW)).status).toBe('done')
    s = setup({ automation: { active: false, actions: [{ type: 'task', title: 'x' }] } })
    expect((await A.executeRun(s.run, s.deps, NOW)).status).toBe('skipped')
  })
  it('WhatsApp: envia com variáveis; respeita nao-contatar, telefone, atraso e teto por hora', async () => {
    let s = setup({ automation: { actions: [{ type: 'whatsapp', text: 'Oi {primeiro_nome}!' }] } })
    expect((await A.executeRun(s.run, s.deps, NOW)).status).toBe('done')
    expect(s.deps.sendText).toHaveBeenCalledWith(expect.objectContaining({ jid: '43999990000', userId: U }), 'Oi Ana!')

    s = setup({ automation: { actions: [{ type: 'whatsapp', text: 'Oi' }] }, client: { tags: ['Nao-Contatar'] } })
    let out = await A.executeRun(s.run, s.deps, NOW)
    expect(out.status).toBe('skipped'); expect(s.deps.sendText).not.toHaveBeenCalled()

    s = setup({ automation: { actions: [{ type: 'whatsapp', text: 'Oi' }] }, client: { phone: '123' } })
    expect((await A.executeRun(s.run, s.deps, NOW)).result[0]).toMatchObject({ skipped: true, error: expect.stringMatching(/telefone/) })

    s = setup({ automation: { actions: [{ type: 'whatsapp', text: 'Oi' }] }, run: { created_at: '2026-11-30T10:00:00Z' } })
    expect((await A.executeRun(s.run, s.deps, NOW)).result[0].error).toMatch(/24 h/)

    s = setup({ automation: { actions: [{ type: 'whatsapp', text: 'Oi' }] }, client: { phone: 'tg/998877' } })
    await A.executeRun(s.run, s.deps, NOW)
    expect(s.deps.sendText).toHaveBeenCalledWith(expect.objectContaining({ jid: 'tg/998877' }), 'Oi')

    A._waSent.clear()
    s = setup({ automation: { actions: [{ type: 'whatsapp', text: 'Oi' }] } })
    for (let i = 0; i < 30; i++) await A.executeRun(s.run, s.deps, NOW)
    out = await A.executeRun(s.run, s.deps, NOW)
    expect(s.deps.sendText).toHaveBeenCalledTimes(30)
    expect(out.result[0].error).toMatch(/30 mensagens/)
  })
  it('falha de uma ação não impede as outras (status "em parte")', async () => {
    const s = setup({ automation: { actions: [{ type: 'whatsapp', text: 'Oi' }, { type: 'task', title: 'Ligar' }] } })
    s.deps.sendText.mockRejectedValueOnce(new Error('WhatsApp desconectado'))
    const out = await A.executeRun(s.run, s.deps, NOW)
    expect(out.status).toBe('partial')
    expect(out.error).toMatch(/desconectado/)
    expect(s.tables.crm_tasks).toHaveLength(1)
  })
  it('contato de outra conta nunca é tocado', async () => {
    const s = setup({ automation: { actions: [{ type: 'task', title: 'x' }] }, client: { user_id: 'outra' } })
    expect((await A.executeRun(s.run, s.deps, NOW)).status).toBe('skipped')
    expect(s.tables.crm_tasks).toHaveLength(0)
  })
})

describe('fila', () => {
  it('pega lote, executa e devolve o resultado; sem migração não quebra', async () => {
    const s = setup({ automation: { actions: [{ type: 'task', title: 'x' }] } })
    const calls = []
    s.db.rpc = async (fn, args) => { calls.push([fn, args]); return fn === 'rf_claim_crm_automation_runs' ? { data: [s.run], error: null } : { error: null } }
    expect(await A.tick(s.deps)).toBe(1)
    expect(calls[1]).toEqual(['rf_finish_crm_automation_run', expect.objectContaining({ p_id: 'r1', p_status: 'done', p_error: null })])
    s.db.rpc = async () => ({ data: null, error: { code: 'PGRST202', message: 'não existe' } })
    expect(await A.tick(s.deps)).toBe(0)
  })
})
