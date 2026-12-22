import { describe, it, expect, beforeEach } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const { onConnected, revive } = require('./waLine')

// Banco falso: conversas e o número guardado em integrations, com os filtros que o módulo usa.
let convs, line, calls, missingColumn
function db() {
  return {
    from(table) {
      const st = { table, op: 'select', patch: null, f: [] }
      const b = {
        select: () => b,
        update: (p) => { st.op = 'update'; st.patch = p; return b },
        upsert: (row) => { line = row.config; return Promise.resolve({ error: null }) },
        eq: (k, v) => { st.f.push((r) => r[k] === v); return b },
        is: (k, v) => { st.f.push((r) => (r[k] ?? null) === v); return b },
        in: (k, list) => { st.f.push((r) => list.includes(r[k])); return b },
        not: (k, op, v) => { st.f.push(op === 'like' ? (r) => !String(r[k]).includes('/') : (r) => (r[k] ?? null) !== v); return b },
        maybeSingle: async () => ({ data: line ? { config: line } : null, error: null }),
        then: (res, rej) => {
          if (st.op === 'update') {
            if (missingColumn) return Promise.resolve({ error: { message: 'column conversations.wa_line does not exist' } }).then(res, rej)
            calls.push(st.patch)
            for (const r of convs.filter((r) => st.f.every((fn) => fn(r)))) Object.assign(r, st.patch)
          }
          return Promise.resolve({ error: null }).then(res, rej)
        },
      }
      return b
    },
  }
}
const visible = () => convs.filter((c) => (c.wa_line ?? null) === null).map((c) => c.contact_phone).sort()

describe('troca de número do WhatsApp', () => {
  beforeEach(() => {
    calls = []; missingColumn = false; line = null
    convs = [
      { user_id: 'u1', contact_phone: '5511900000001', wa_line: null },
      { user_id: 'u1', contact_phone: '5511900000002', wa_line: null },
      { user_id: 'u1', contact_phone: 'tg/123', wa_line: null },          // Telegram fica
      { user_id: 'u2', contact_phone: '5511900000009', wa_line: null },   // outra conta fica
    ]
  })

  it('primeira conexão só guarda o número, nada some', async () => {
    const r = await onConnected({ userId: 'u1', phone: '5511974216693' }, { supabase: db() })
    expect(r.changed).toBe(false)
    expect(line.phone).toBe('5511974216693')
    expect(visible()).toHaveLength(4)
  })

  it('mesmo número reconectando não mexe em nada', async () => {
    line = { phone: '5511974216693' }
    const r = await onConnected({ userId: 'u1', phone: '5511974216693@s.whatsapp.net' }, { supabase: db() })
    expect(r.changed).toBe(false)
    expect(calls).toHaveLength(0)
  })

  it('número novo: as conversas do WhatsApp anterior saem do Chat; Telegram e outras contas ficam', async () => {
    line = { phone: '5511974216693' }
    const r = await onConnected({ userId: 'u1', phone: '5511920828160' }, { supabase: db() })
    expect(r).toMatchObject({ changed: true, before: '5511974216693', phone: '5511920828160' })
    expect(visible()).toEqual(['5511900000009', 'tg/123'])
    expect(convs[0].wa_line).toBe('5511974216693')
    expect(line).toMatchObject({ phone: '5511920828160', previous: '5511974216693' })
  })

  it('voltar ao número antigo traz as conversas dele de volta e esconde as do outro', async () => {
    line = { phone: '5511974216693' }
    await onConnected({ userId: 'u1', phone: '5511920828160' }, { supabase: db() })
    convs.push({ user_id: 'u1', contact_phone: '5511900000003', wa_line: null }) // conversa do número novo
    await onConnected({ userId: 'u1', phone: '5511974216693' }, { supabase: db() })
    expect(visible()).toEqual(['5511900000001', '5511900000002', '5511900000009', 'tg/123'])
    expect(convs.find((c) => c.contact_phone === '5511900000003').wa_line).toBe('5511920828160')
  })

  it('contato do número anterior que escreve para o atual volta ao Chat', async () => {
    convs[0].wa_line = '5511974216693'
    await revive({ userId: 'u1', phones: ['5511900000001'] }, { supabase: db() })
    expect(convs[0].wa_line).toBeNull()
  })

  it('sem a coluna (SQL não rodado): não grava o número novo, para refazer a troca depois', async () => {
    line = { phone: '5511974216693' }
    missingColumn = true
    const r = await onConnected({ userId: 'u1', phone: '5511920828160' }, { supabase: db() })
    expect(r.changed).toBe(false)
    expect(line.phone).toBe('5511974216693')
  })
})
