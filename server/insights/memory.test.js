import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)

// Supabase falso com as tabelas usadas pela memória.
function fakeDb() {
  const t = { messages: [], conversations: [], customer_memory: [], conversation_insights: [] }
  let seq = 0
  const q = (table) => {
    const f = []; let op = 'select', payload, opts = {}, order = null, lim = null, single = false
    const rows = () => t[table].filter(r => f.every(fn => fn(r)))
    const api = {
      select() { if (op === 'insert') single = true; return api },
      eq(k, v) { f.push(r => r[k] === v); return api }, gt(k, v) { f.push(r => r[k] > v); return api },
      gte(k, v) { f.push(r => r[k] >= v); return api }, lte(k, v) { f.push(r => r[k] <= v); return api },
      in(k, vs) { f.push(r => vs.includes(r[k])); return api },
      order(k, o) { order = [k, o?.ascending !== false]; return api }, limit(n) { lim = n; return api },
      insert(p) { op = 'insert'; payload = p; return api }, upsert(p, o) { op = 'upsert'; payload = p; opts = o; return api },
      delete() { op = 'delete'; return api },
      maybeSingle() { return run().then(r => ({ data: (r.data || [])[0] || null, error: null })) },
      single() { return run().then(r => ({ data: Array.isArray(r.data) ? r.data[0] : r.data, error: null })) },
      then(a, b) { return run().then(a, b) },
    }
    async function run() {
      if (op === 'insert') { const row = { id: `i${++seq}`, created_at: new Date().toISOString(), ...payload }; t[table].push(row); return { data: single ? [row] : null, error: null } }
      if (op === 'upsert') {
        const keys = opts.onConflict.split(',')
        const hit = t[table].find(r => keys.every(k => r[k] === payload[k]))
        if (hit) Object.assign(hit, payload); else t[table].push({ ...payload })
        return { error: null }
      }
      if (op === 'delete') { const del = new Set(rows()); t[table] = t[table].filter(r => !del.has(r)); return { error: null } }
      let r = rows()
      if (order) r = [...r].sort((a, b) => (a[order[0]] > b[order[0]] ? 1 : -1) * (order[1] ? 1 : -1))
      if (lim) r = r.slice(0, lim)
      return { data: r, error: null }
    }
    return api
  }
  return { t, client: { from: q } }
}

const stub = (rel, exp) => { const p = require.resolve(rel); require.cache[p] = { id: p, filename: p, loaded: true, exports: exp } }
const at = (min) => new Date(Date.now() - min * 60_000).toISOString()
const AI = JSON.stringify({ resumo: 'Ana pediu preço do plano Pro.', sentimento: 'positivo', intencao: 'alta', objecoes: ['achou caro'], interesses: ['plano Pro'], proximo_passo: 'Enviar proposta hoje', fatos: ['Clínica com 3 dentistas', 'Achou o concorrente caro'], perfil: 'Dona de clínica' })

describe('memória do cliente', () => {
  let db, M, emitted, chatCalls
  const deps = { chat: async (args) => { chatCalls.push(args); return { success: true, response: AI } } }
  beforeAll(() => {
    db = fakeDb()
    emitted = []
    stub('../supabaseClient', { supabase: db.client, isConfigured: true })
    stub('../realtime', { emitToUser: (u, ev, p) => emitted.push([u, ev, p]) })
    stub('../aiKeys', { getKeys: async (u) => (u === 'sem-chave' ? {} : { groq_key: 'g' }) })
    delete require.cache[require.resolve('./memory')]
    M = require('./memory')
  })
  afterAll(() => { for (const r of ['../supabaseClient', '../realtime', '../aiKeys', './memory']) delete require.cache[require.resolve(r)] })
  beforeEach(() => { for (const k of Object.keys(db.t)) db.t[k] = []; emitted.length = 0; chatCalls = [] })

  const msgs = (user, phone, n, start = 60) => Array.from({ length: n }, (_, i) => ({ user_id: user, contact_phone: phone, content: `msg ${i}`, direction: i % 2 ? 'outbound' : 'inbound', created_at: at(start - i) }))

  it('analisar agora: grava análise + memória, avisa a tela e só lê mensagens da conta', async () => {
    db.t.messages.push(...msgs('u1', '5511999', 4), ...msgs('outra-conta', '5511999', 3))
    const r = await M.runForContact('u1', '5511999', { manual: true, contactName: 'Ana', deps })
    expect(r.insight).toMatchObject({ intent: 'alta', nextStep: 'Enviar proposta hoje' })
    expect(chatCalls[0].userMessage.match(/msg \d/g)).toHaveLength(4) // só as 4 da conta u1
    expect(db.t.conversation_insights[0]).toMatchObject({ user_id: 'u1', contact_phone: '5511999', source: 'manual', intent: 'alta', messages_count: 4 })
    expect(db.t.customer_memory[0]).toMatchObject({ facts: ['Clínica com 3 dentistas', 'Achou o concorrente caro'], profile: 'Dona de clínica', contact_name: 'Ana' })
    expect(emitted).toEqual([['u1', 'customer_memory', { phone: '5511999' }]])
    expect(await M.memoryForPrompt('u1', '5511999')).toBe('Perfil: Dona de clínica\n- Clínica com 3 dentistas\n- Achou o concorrente caro')
  })

  it('automático: só conversa parada, com 3+ mensagens novas, conta com chave de IA', async () => {
    db.t.conversations.push(
      { user_id: 'u1', contact_phone: 'parada', contact_name: 'A', last_message_at: at(30) },
      { user_id: 'u1', contact_phone: 'ativa', contact_name: 'B', last_message_at: at(2) },          // ainda conversando
      { user_id: 'u1', contact_phone: 'pouca', contact_name: 'C', last_message_at: at(40) },         // só 2 msgs novas
      { user_id: 'sem-chave', contact_phone: 'x', contact_name: 'D', last_message_at: at(30) },      // conta sem IA
      { user_id: 'u1', contact_phone: 'vista', contact_name: 'E', last_message_at: at(50) },         // já analisada
    )
    db.t.messages.push(...msgs('u1', 'parada', 5, 60), ...msgs('u1', 'pouca', 2, 60), ...msgs('sem-chave', 'x', 5), ...msgs('u1', 'vista', 5, 90))
    db.t.customer_memory.push({ user_id: 'u1', contact_phone: 'vista', analyzed_until: at(45), facts: [] })
    const r = await M.tick({ deps })
    expect(r.analyzed).toBe(1)
    expect(db.t.conversation_insights.map(i => i.contact_phone)).toEqual(['parada'])
  })

  it('mensagens novas depois da última análise: só elas entram, e a memória antiga vai junto', async () => {
    db.t.customer_memory.push({ user_id: 'u1', contact_phone: 'p', facts: ['Fato antigo'], profile: 'antigo', analyzed_until: at(30) })
    db.t.messages.push(...msgs('u1', 'p', 3, 60), ...msgs('u1', 'p', 4, 20))
    await M.runForContact('u1', 'p', { deps })
    expect(chatCalls[0].userMessage).toContain('- Fato antigo')
    expect(chatCalls[0].userMessage.match(/msg \d/g)).toHaveLength(4)
  })

  it('ligação por IA: transcrição vira análise com origem "ligação"', async () => {
    const r = await M.runForCall('u1', { id: 'call1', to_number: '+55 11 98888-7777', transcript: [{ role: 'agent', message: 'Oi!' }, { role: 'user', message: 'Quero saber o preço' }] }, deps)
    expect(r.insightId).toBeTruthy()
    expect(db.t.conversation_insights[0]).toMatchObject({ contact_phone: '5511988887777', source: 'call', source_id: 'call1' })
    expect(await M.runForCall('u1', { id: 'c2', to_number: '5511', transcript: [{ role: 'agent', message: 'alô?' }] }, deps)).toEqual({ skipped: true }) // cliente não falou
  })

  it('editar fatos e "esquecer cliente"', async () => {
    await M.editMemory('u1', 'q', { facts: ['  Decide com o sócio  ', '', 'x'.repeat(300)], profile: 'Sócio' })
    expect(db.t.customer_memory[0].facts).toEqual(['Decide com o sócio', 'x'.repeat(160)])
    db.t.conversation_insights.push({ user_id: 'u1', contact_phone: 'q', summary: 's' }, { user_id: 'u2', contact_phone: 'q', summary: 'outra conta' })
    await M.forget('u1', 'q')
    expect(db.t.customer_memory).toHaveLength(0)
    expect(db.t.conversation_insights).toEqual([{ user_id: 'u2', contact_phone: 'q', summary: 'outra conta' }])
  })

  it('sem mensagens de texto: erro claro', async () => {
    await expect(M.runForContact('u1', 'vazio', { manual: true, deps })).rejects.toMatchObject({ status: 400 })
  })
})
