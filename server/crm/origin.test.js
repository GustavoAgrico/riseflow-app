import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const { normChannel, channelOfPhone, withOrigin, planBackfill, applyBackfill } = require('./origin')
const { phoneKey } = require('./core')

describe('origem do lead — canal', () => {
  it('padroniza nomes de canal', () => {
    expect(normChannel('WhatsApp')).toBe('whatsapp')
    expect(normChannel('wa')).toBe('whatsapp')
    expect(normChannel('IG')).toBe('instagram')
    expect(normChannel('Messenger')).toBe('facebook')
    expect(normChannel('tg')).toBe('telegram')
    expect(normChannel('email')).toBeNull()
    expect(normChannel('')).toBeNull()
  })

  it('descobre o canal pelo identificador do contato', () => {
    expect(channelOfPhone('ig/123')).toBe('instagram')
    expect(channelOfPhone('fb/9')).toBe('facebook')
    expect(channelOfPhone('tg/77')).toBe('telegram')
    expect(channelOfPhone('+55 (11) 98888-7777')).toBe('whatsapp')
    expect(channelOfPhone('123')).toBeNull()
    expect(channelOfPhone(null)).toBeNull()
  })
})

describe('origem do lead — lead novo', () => {
  it('quem já manda source não é alterado', () => {
    const row = { name: 'A', source: 'google_maps' }
    expect(withOrigin(row, 'manual')).toBe(row)
    expect(withOrigin(row, 'contact')).toBe(row)
  })

  it('cadastro na tela vira manual', () => {
    expect(withOrigin({ name: 'A', phone: '11999998888' }, 'manual').source).toBe('manual')
    expect(withOrigin({ name: 'A', source: '  ' }).source).toBe('manual')
  })

  it('criado a partir do contato usa o canal (gravado ou do telefone), senão manual', () => {
    expect(withOrigin({ channel: 'instagram' }, 'contact').source).toBe('instagram')
    expect(withOrigin({ phone: 'tg/5' }, 'contact').source).toBe('telegram')
    expect(withOrigin({ phone: '5511999998888' }, 'contact').source).toBe('whatsapp')
    expect(withOrigin({ name: 'Sem nada' }, 'contact').source).toBe('manual')
  })
})

describe('origem do lead — preencher os antigos', () => {
  const rows = [
    { id: 1, source: null, phone: 'ig/abc', channel: 'whatsapp' }, // prefixo manda
    { id: 2, source: '', channel: 'Telegram', phone: null },
    { id: 3, source: null, phone: '5511988887777' }, // tem conversa
    { id: 4, source: null, phone: '5511900001111' }, // sem conversa, sem canal
    { id: 5, source: 'cnpj', phone: '5511977776666' }, // já tem origem
    { id: 6, source: null, phone: null, channel: null },
  ]
  const keys = new Set([phoneKey('5511988887777')])

  it('só preenche com evidência e conta o resto como desconhecido', () => {
    const out = planBackfill(rows, keys)
    expect(out.byChannel).toEqual({ instagram: 1, telegram: 1, whatsapp: 1 })
    expect(out.total).toBe(3)
    expect(out.unknown).toBe(2)
    expect(out.plan.get('instagram')).toEqual([1])
  })

  it('aplica por origem, filtrando dono e só onde ainda está vazio', async () => {
    const calls = []
    const q = (table) => {
      const st = { table, ops: [] }
      const chain = {
        select: (c) => { st.ops.push(['select', c]); return chain },
        update: (v) => { st.ops.push(['update', v]); return chain },
        eq: (k, v) => { st.ops.push(['eq', k, v]); return chain },
        in: (k, v) => { st.ops.push(['in', k, v]); return chain },
        or: (f) => { st.ops.push(['or', f]); return chain },
        limit: () => chain,
        then: (res) => {
          calls.push(st)
          const isUpdate = st.ops.some((o) => o[0] === 'update')
          if (isUpdate) return res({ error: null })
          if (table === 'clients') return res({ data: rows.filter((r) => r.source == null || r.source === ''), error: null })
          return res({ data: [{ contact_phone: '5511988887777' }], error: null })
        },
      }
      return chain
    }
    const db = { from: q }
    const out = await applyBackfill('u1', db)
    expect(out).toEqual({ updated: 3, unknown: 2 })
    const updates = calls.filter((c) => c.ops.some((o) => o[0] === 'update'))
    expect(updates).toHaveLength(3)
    for (const u of updates) {
      expect(u.ops).toContainEqual(['eq', 'user_id', 'u1'])
      expect(u.ops).toContainEqual(['or', 'source.is.null,source.eq.'])
    }
    expect(updates.find((u) => u.ops.some((o) => o[0] === 'update' && o[1].source === 'whatsapp')).ops).toContainEqual(['in', 'id', [3]])
  })
})
