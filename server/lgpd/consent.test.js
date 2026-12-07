import { describe, it, expect, beforeEach } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const consent = require('./consent')

// Banco falso mínimo: eq/in/not(is null), upsert por chave, insert, delete.
const KEYS = { contact_consents: ['user_id', 'kind', 'contact_key'], lead_exclusions: ['user_id', 'kind', 'value'], lgpd_settings: ['user_id'] }
function fakeDb(tables, { missing = [] } = {}) {
  let seq = 0
  const from = (name) => {
    const rows = (tables[name] = tables[name] || [])
    const q = { filters: [], op: 'select', payload: null }
    const match = (r) => q.filters.every(([k, v, kind]) => (kind === 'in' ? v.includes(r[k]) : kind === 'notnull' ? r[k] != null : r[k] === v))
    const run = () => {
      if (missing.includes(name)) return { data: null, error: { code: '42P01', message: `relation "${name}" does not exist` } }
      if (q.op === 'insert') { const row = { id: `id${++seq}`, created_at: new Date().toISOString(), ...q.payload }; rows.push(row); return { data: row, error: null } }
      if (q.op === 'upsert') {
        const keys = KEYS[name] || ['id']
        const hit = rows.find(r => keys.every(k => r[k] === q.payload[k]))
        if (hit) Object.assign(hit, q.payload); else rows.push({ id: `id${++seq}`, ...q.payload })
        return { data: null, error: null }
      }
      if (q.op === 'delete') { for (const r of rows.filter(match)) rows.splice(rows.indexOf(r), 1); return { data: null, error: null } }
      const found = rows.filter(match)
      return { data: q.single ? (found[0] || null) : found, error: null }
    }
    const api = {
      select: () => api,
      insert: (p) => { q.op = 'insert'; q.payload = p; return api },
      upsert: (p) => { q.op = 'upsert'; q.payload = p; return api },
      delete: () => { q.op = 'delete'; return api },
      eq: (k, v) => { q.filters.push([k, v, 'eq']); return api },
      in: (k, v) => { q.filters.push([k, v, 'in']); return api },
      not: (k) => { q.filters.push([k, null, 'notnull']); return api },
      order: () => api,
      limit: () => api,
      maybeSingle: () => { q.single = true; return Promise.resolve(run()) },
      then: (ok, ko) => Promise.resolve(run()).then(ok, ko),
    }
    return api
  }
  return { from }
}

describe('chaves do contato', () => {
  it('normaliza telefone (DDI 55), mantém @ do Instagram/Messenger e e-mail minúsculo', () => {
    expect(consent.contactKey('phone', '(43) 99999-0000')).toBe('5543999990000')
    expect(consent.contactKey('phone', 'ig123456')).toBe('ig123456')
    expect(consent.contactKey('email', ' Ana@Exemplo.COM ')).toBe('ana@exemplo.com')
    expect(consent.contactKey('email', 'sem-arroba')).toBeNull()
    expect(consent.keysOf({ phone: '43999990000', email: 'a@b.co' })).toEqual([{ kind: 'phone', key: '5543999990000' }, { kind: 'email', key: 'a@b.co' }])
  })
})

describe('quem recebe campanha', () => {
  const state = (o = {}) => ({ revoked: new Set(), granted: new Set(), tagged: new Set(), strict: false, ...o })
  it('pula quem revogou ou tem tag de não contatar; libera o resto', () => {
    expect(consent.decideRecipient({ phone: '43999990000' }, state({ revoked: new Set(['phone:5543999990000']) })).ok).toBe(false)
    expect(consent.decideRecipient({ phone: '43999990000' }, state({ tagged: new Set(['phone:5543999990000']) })).reason).toMatch(/marcado/)
    expect(consent.decideRecipient({ phone: '43999990000' }, state()).ok).toBe(true)
  })
  it('modo estrito: só quem autorizou (e revogação vence autorização antiga do outro canal)', () => {
    expect(consent.decideRecipient({ phone: '43999990000' }, state({ strict: true })).ok).toBe(false)
    expect(consent.decideRecipient({ phone: '43999990000' }, state({ strict: true, granted: new Set(['phone:5543999990000']) })).ok).toBe(true)
    expect(consent.decideRecipient({ phone: '43999990000', email: 'a@b.co' }, state({ strict: true, granted: new Set(['email:a@b.co']), revoked: new Set(['phone:5543999990000']) })).ok).toBe(false)
    expect(consent.decideRecipient({}, state({ strict: true })).ok).toBe(false)
  })
})

describe('rodapé e configurações', () => {
  it('adiciona o rodapé uma vez; não adiciona sem a migração ou desligado', () => {
    const on = { optout_footer: true, footer_text: null }
    const out = consent.withFooter('Promoção de dezembro!', on)
    expect(out).toBe(`Promoção de dezembro!\n\n${consent.DEFAULT_FOOTER}`)
    expect(consent.withFooter(out, on)).toBe(out)
    expect(consent.withFooter('Oi', { ...on, missing: true })).toBe('Oi')
    expect(consent.withFooter('Oi', { optout_footer: false })).toBe('Oi')
    expect(consent.withFooter('Oi', on, 'email')).toMatch(/responda este e-mail com SAIR/)
  })
  it('só aceita os campos conhecidos', () => {
    expect(consent.cleanSettings({ strict_campaigns: true, footer_text: '  ', hack: 1, optout_footer: 'sim' })).toEqual({ strict_campaigns: true, footer_text: null })
  })
  it('VOLTAR é pedido de volta; frase solta não', () => {
    expect(consent.OPT_IN.test('Voltar')).toBe(true)
    expect(consent.OPT_IN.test('quero receber!')).toBe(true)
    expect(consent.OPT_IN.test('aceito o orçamento de 300')).toBe(false)
  })
})

describe('registro e triagem', () => {
  let tables
  beforeEach(() => { tables = { contact_consents: [], contact_consent_log: [], lead_exclusions: [], lgpd_settings: [], clients: [] } })

  it('revogar grava situação + histórico e entra na exclusão da prospecção; autorizar de novo tira', async () => {
    const db = fakeDb(tables)
    await consent.record('u1', { phone: '43999990000', email: 'Ana@x.com', status: 'revoked', source: 'mensagem', evidence: 'sair', actor: 'contato' }, db)
    expect(tables.contact_consents).toHaveLength(2)
    expect(tables.contact_consent_log).toHaveLength(2)
    expect(tables.lead_exclusions).toEqual([expect.objectContaining({ kind: 'phone', value: '5543999990000', reason: 'opt_out' })])
    await consent.record('u1', { phone: '43999990000', status: 'granted', source: 'manual', basis: 'contrato' }, db)
    expect(tables.contact_consents.find(r => r.kind === 'phone').status).toBe('granted')
    expect(tables.contact_consent_log).toHaveLength(3) // histórico só cresce
    expect(tables.lead_exclusions).toHaveLength(0)
  })

  it('recusa situação/base inválida e contato sem chave', async () => {
    const db = fakeDb(tables)
    await expect(consent.record('u1', { phone: '43999990000', status: 'talvez' }, db)).rejects.toMatchObject({ status: 400 })
    await expect(consent.record('u1', { phone: '43999990000', status: 'granted', basis: 'achismo' }, db)).rejects.toMatchObject({ status: 400 })
    await expect(consent.record('u1', { phone: '12', status: 'granted' }, db)).rejects.toMatchObject({ status: 400 })
  })

  it('handle do Instagram não vai para a exclusão da prospecção', async () => {
    await consent.record('u1', { phone: 'ig777', status: 'revoked' }, fakeDb(tables))
    expect(tables.contact_consents[0].contact_key).toBe('ig777')
    expect(tables.lead_exclusions).toHaveLength(0)
  })

  it('triagem da campanha junta revogados, SAIR antigos (exclusões) e tags; estrito exige autorização', async () => {
    tables.contact_consents.push({ user_id: 'u1', kind: 'phone', contact_key: '5543911111111', status: 'revoked' })
    tables.contact_consents.push({ user_id: 'u1', kind: 'phone', contact_key: '5543944444444', status: 'granted' })
    tables.lead_exclusions.push({ user_id: 'u1', kind: 'phone', value: '5543922222222', reason: 'opt_out' })
    tables.clients.push({ user_id: 'u1', phone: '43933333333', tags: ['Não-Contatar'] })
    tables.contact_consents.push({ user_id: 'outra', kind: 'phone', contact_key: '5543955555555', status: 'revoked' })
    const list = ['43911111111', '43922222222', '43933333333', '43944444444', '43955555555'].map((phone, i) => ({ i, phone }))
    let out = await consent.screen('u1', list, fakeDb(tables))
    expect(out.allowed.map(r => r.i)).toEqual([3, 4])
    expect(out.blocked.map(r => r.i)).toEqual([0, 1, 2])

    tables.lgpd_settings.push({ user_id: 'u2', strict_campaigns: true })
    tables.contact_consents.push({ user_id: 'u2', kind: 'phone', contact_key: '5543944444444', status: 'granted' })
    out = await consent.screen('u2', list, fakeDb(tables))
    expect(out.allowed.map(r => r.i)).toEqual([3])
  })

  it('sem a migração: SAIR antigos continuam valendo e nada quebra', async () => {
    tables.lead_exclusions.push({ user_id: 'u3', kind: 'phone', value: '5543922222222', reason: 'opt_out' })
    const db = fakeDb(tables, { missing: ['contact_consents', 'lgpd_settings'] })
    const out = await consent.screen('u3', [{ phone: '43922222222' }, { phone: '43911111111' }], db)
    expect(out.blocked).toHaveLength(1)
    expect(out.settings.missing).toBe(true)
    expect(await consent.canMarket('u3', { phone: '43922222222' }, db)).toBe(false)
    expect(await consent.canMarket('u3', { phone: '43911111111' }, db)).toBe(true)
  })
})
