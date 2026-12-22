import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)

// Banco e WhatsApp falsos, injetados no cache do require antes de carregar o motor.
let rows, usageRow, updates, sent
function fakeDb() {
  const q = (table) => {
    const st = { table, op: 'select', patch: null, filters: {} }
    const b = {
      select: () => b, eq: (k, v) => { st.filters[k] = v; return b }, lte: () => b, gte: () => b, ilike: () => b,
      update: (patch) => { st.op = 'update'; st.patch = patch; return b },
      maybeSingle: async () => ({ data: table === 'usage' ? usageRow : null, error: null }),
      then: (res, rej) => {
        if (st.op === 'update') { updates.push({ table, id: st.filters.id, ...st.patch }); return Promise.resolve({ error: null }).then(res, rej) }
        return Promise.resolve({ data: table === 'schedules' ? rows : [], error: null }).then(res, rej)
      },
    }
    return b
  }
  return { from: q }
}
const stub = (path, exports) => { require.cache[require.resolve(path)] = { id: path, filename: path, loaded: true, exports } }
const fresh = () => {
  for (const p of ['./scheduleEngine', './usage']) delete require.cache[require.resolve(p)]
  stub('./supabaseClient', { supabase: fakeDb(), isConfigured: true })
  stub('./baileysClient', { baileys: { post: async (url, body) => { sent.push(body) } } })
  stub('./pushSender', { sendPush: async () => {} })
  return require('./scheduleEngine')
}
afterAll(() => { for (const p of ['./scheduleEngine', './usage', './supabaseClient', './baileysClient', './pushSender']) delete require.cache[require.resolve(p)] })

// 22/12/2026 17:55 UTC = 14:55 em Brasília
const NOW = new Date('2026-12-22T17:55:00Z')

describe('agendamentos: horário de Brasília', () => {
  it('converte o "agora" do servidor (UTC) para Brasília', () => {
    const { brt } = fresh()
    expect(brt(NOW)).toEqual({ date: '2026-12-22', time: '14:55', hour: 14 })
    expect(brt(new Date('2026-12-23T01:30:00Z')).date).toBe('2026-12-22') // 22h30 em Brasília ainda é dia 22
  })
  it('só vence no horário digitado, não 3h antes', () => {
    const { isDue } = fresh()
    expect(isDue({ send_date: '2026-12-22', send_time: '14:52' }, NOW)).toBe(true)
    expect(isDue({ send_date: '2026-12-22', send_time: '14:55:00' }, NOW)).toBe(true)
    expect(isDue({ send_date: '2026-12-22', send_time: '17:00' }, NOW)).toBe(false) // antes disparava às 14h
    expect(isDue({ send_date: '2026-12-21', send_time: '23:00' }, NOW)).toBe(true)
  })
})

describe('agendamentos: envio', () => {
  beforeEach(() => {
    updates = []; sent = []
    rows = [{ id: 's1', user_id: 'u1', phone: '5511999990000', msg: 'Olá {nome}', name: 'Ana', send_date: '2020-01-01', send_time: '09:00', type: 'unica', status: 'agendado' }]
  })

  it('plano sem envios: marca falhou com o motivo, em vez de ficar "Agendado" para sempre', async () => {
    usageRow = { plan: 'free', messages_limit: 50, messages_sent: 0, created_at: '2026-09-08T19:56:36' }
    const E = fresh()
    await E.tick()
    expect(sent).toHaveLength(0)
    expect(updates).toEqual([{ table: 'schedules', id: 's1', status: 'falhou', error: E.LIMIT_REASON }])
  })

  it('plano liberado: envia e marca enviado', async () => {
    usageRow = { plan: 'enterprise', messages_limit: -1, messages_sent: 0 }
    const E = fresh()
    await E.tick()
    expect(sent).toEqual([{ userId: 'u1', number: '5511999990000', text: 'Olá Ana' }])
    expect(updates.find(u => u.table === 'schedules')).toMatchObject({ id: 's1', status: 'enviado' })
  })
})
