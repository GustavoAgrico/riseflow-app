import { describe, it, expect, afterAll } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)

describe('Pino — agenda (horário de Brasília)', () => {
  const W = require('./watcher')
  const iso = (d) => d.toISOString()
  it('diário: hoje às 8h se ainda não passou, senão amanhã', () => {
    // 2026-11-30 (segunda) 07:00 em Brasília = 10:00 UTC
    expect(iso(W.nextRun({ frequency: 'daily', hour: 8 }, new Date('2026-11-30T10:00:00Z')))).toBe('2026-11-30T11:00:00.000Z')
    expect(iso(W.nextRun({ frequency: 'daily', hour: 8 }, new Date('2026-11-30T11:00:00Z')))).toBe('2026-12-01T11:00:00.000Z')
  })
  it('dias úteis: sexta à noite pula para segunda', () => {
    // 2026-12-04 é sexta; 22:00 em Brasília = 01:00 UTC do sábado
    expect(iso(W.nextRun({ frequency: 'weekdays', hour: 9 }, new Date('2026-12-05T01:00:00Z')))).toBe('2026-12-07T12:00:00.000Z')
  })
  it('semanal: toda segunda', () => {
    expect(iso(W.nextRun({ frequency: 'weekly', hour: 7 }, new Date('2026-12-01T12:00:00Z')))).toBe('2026-12-07T10:00:00.000Z')
  })
  it('limpa a busca salva e o Tier mínimo', () => {
    const w = W.cleanWatch({ name: '  Dentistas   Londrina ', params: { cnaes: ['8630504', 'x', 1], uf: 'PR', cidade: '7667', portes: [1, 9], mei: 'hack', phone: 'mobile' }, frequency: 'hourly', hour: 30, maxPerRun: 500, minTier: 'C' })
    expect(w).toMatchObject({ name: 'Dentistas Londrina', frequency: 'weekdays', hour: 23, max_per_run: 100, min_tier: null })
    expect(w.params).toMatchObject({ cnaes: [8630504], uf: 'PR', cidade: 7667, portes: [1], mei: 'exclude', phone: 'mobile', matriz: true })
    expect([W.tierOk('A', 'A'), W.tierOk('B', 'A'), W.tierOk('B', 'B'), W.tierOk('C', 'B'), W.tierOk('C', null)]).toEqual([true, false, true, false, true])
  })
})

describe('Pino — uma rodada', () => {
  const saves = []
  const stub = (rel, exportsObj) => { const p = require.resolve(rel); require.cache[p] = { id: p, filename: p, loaded: true, exports: exportsObj } }
  const realSaved = require('./saved')
  const realQuality = require('./quality')
  // Já está na lista: o lead 2. No CRM: o lead 3. Excluído: o lead 4.
  stub('./quality', { ...realQuality, getProfile: async () => ({ profile: { segments: 'odontolog', needPhone: true } }),
    screenFor: async (_u, leads) => leads.map(l => ({ status: l.cnpj.endsWith('3') ? 'no_crm' : l.cnpj.endsWith('4') ? 'excluido' : 'novo' })) })
  stub('./saved', { ...realSaved, saveLeads: async (u, leads, opts) => { saves.push({ u, leads, opts }); return { added: leads.length } } })
  stub('../supabaseClient', { isConfigured: true, supabase: { from: () => ({ select: () => ({ eq: () => ({ in: async (_k, keys) => ({ data: keys.filter(k => k.endsWith('2')).map(key => ({ key })), error: null }) }) }) }) } })
  delete require.cache[require.resolve('./watcher')]
  const W = require('./watcher')
  afterAll(() => { for (const r of ['./quality', './saved', '../supabaseClient', './watcher']) delete require.cache[require.resolve(r)] })

  const lead = (n, extra = {}) => ({ key: `cnpj-${n}`, name: `Clínica ${n}`, phone: '+5543999990000', cnpj: `1122233300018${n}`, category: 'Atividade odontológica', company: { situacao: 'ATIVA' }, ...extra })
  const cnpj = (pages) => ({
    status: async () => ({ ready: true }),
    search: async ({ offset }) => { const p = pages[offset / 100] || []; return { results: p, hasMore: offset / 100 < pages.length - 1 } },
  })

  it('guarda só os novos, com Tier e motivos, e para no limite', async () => {
    saves.length = 0
    const w = { user_id: 'u1', name: 'Dentistas Londrina', params: { cnaes: [8630504] }, max_per_run: 2, min_tier: null }
    const asked = []
    const enrich = { enrichMany: async (items) => { asked.push(...items); return items.map(it => ({ key: it.key, ...(it.name === 'Clínica 1' ? { instagram: 'https://www.instagram.com/clinica1/', foundSite: 'https://clinica1.com.br' } : { socialSearched: true }) })) } }
    const r = await W.runWatch(w, { cnpj: cnpj([[lead(1), lead(2), lead(3), lead(4), lead(5), lead(6)]]), enrich })
    expect(r.found).toBe(2)
    expect(saves[0].leads.map(l => l.name)).toEqual(['Clínica 1', 'Clínica 5'])
    // Redes procuradas antes de salvar
    expect(asked.every(a => a.social === true)).toBe(true)
    expect(saves[0].leads[0]).toMatchObject({ instagram: 'https://www.instagram.com/clinica1/', website: 'https://clinica1.com.br' })
    expect(saves[0].leads[1].instagram).toBeFalsy()
    expect(saves[0].opts).toMatchObject({ source: 'cnpj', status: 'novo', searchLabel: 'Pino · Dentistas Londrina' })
    expect(saves[0].leads[0]).toMatchObject({ tier: expect.stringMatching(/[ABC]/), icpScore: expect.any(Number) })
    expect(saves[0].leads[0].icpReasons).toContain('é do segmento-alvo')
  })

  it('Tier mínimo filtra; sem novidades não salva nada', async () => {
    saves.length = 0
    const semTelefone = (n) => lead(n, { phone: '' }) // "falta telefone" → Tier C
    const r = await W.runWatch({ user_id: 'u1', name: 'x', params: {}, max_per_run: 10, min_tier: 'B' }, { cnpj: cnpj([[semTelefone(1), semTelefone(5)]]), enrich: { enrichMany: async () => [] } })
    expect(r).toEqual({ found: 0, tierA: 0 })
    expect(saves).toHaveLength(0)
  })

  it('base não importada vira erro claro', async () => {
    await expect(W.runWatch({ user_id: 'u1', name: 'x', params: {}, max_per_run: 5 }, { cnpj: { status: async () => ({ ready: false }) } })).rejects.toThrow(/não importada/)
  })
})
