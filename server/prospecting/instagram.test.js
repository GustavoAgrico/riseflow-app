import { describe, it, expect, vi } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const IG = require('./instagram')
const S = require('./saved')

const NOW = new Date('2026-12-08T12:00:00Z').getTime()

// Supabase falso: integrations (conta conectada) + ig_hashtag_usage.
function fakeDb({ connected = true, usage = [], missingUsage = false } = {}) {
  const writes = []
  const from = (table) => {
    const q = {
      _t: table, select: () => q, eq: () => q, gte: () => q,
      maybeSingle: async () => ({ data: connected ? { config: { page_id: 'P1', page_token: 'tok', ig_id: 'IG1', ig_username: 'minhaconta' } } : null, error: null }),
      upsert: async (row) => { writes.push({ table, row }); return { error: null } },
      then: (res) => res(table === 'ig_hashtag_usage'
        ? (missingUsage ? { data: null, error: { code: 'PGRST205', message: 'schema cache' } } : { data: usage, error: null })
        : { data: [], error: null }),
    }
    return q
  }
  return { from, writes }
}

describe('Instagram — funções puras', () => {
  it('normaliza hashtag e @', () => {
    expect(IG.normalizeHashtag('#Clínica Estética')).toBe('clínicaestética')
    expect(IG.normalizeHashtag('##odonto_sp')).toBe('odonto_sp')
    expect(IG.normalizeHashtag('a-b')).toBeNull()
    expect(IG.normalizeHashtag('')).toBeNull()
    expect(IG.normalizeUsername('@Loja.X')).toBe('loja.x')
    expect(IG.normalizeUsername('https://www.instagram.com/loja.x/?hl=pt')).toBe('loja.x')
    expect(IG.normalizeUsername('instagram.com/p/ABC123')).toBeNull()
    expect(IG.normalizeUsername('a..b')).toBeNull()
    expect(IG.normalizeUsername('x'.repeat(31))).toBeNull()
  })

  it('acha @ citados na legenda, sem repetir e sem o dono', () => {
    const cap = 'Parceria com @Clinica.Bella e @dra.ana. Fale com @minhaconta! email@site.com @clinica.bella'
    expect(IG.extractMentions(cap, { exclude: ['minhaconta'] })).toEqual(['clinica.bella', 'dra.ana'])
  })

  it('lê telefone e e-mail públicos da bio', () => {
    expect(IG.contactsFromBio('Agende: (11) 98765-4321 · contato@Bella.com.br')).toEqual({ phone: '+5511987654321', email: 'contato@bella.com.br' })
    expect(IG.contactsFromBio('Fixo 43 3322-1100')).toEqual({ phone: '+554333221100', email: null })
    expect(IG.contactsFromBio('Desde 2015 · 100% natural')).toEqual({ phone: null, email: null })
  })

  it('engajamento médio em %', () => {
    expect(IG.engagementRate([{ like_count: 90, comments_count: 10 }, { like_count: 40, comments_count: 0 }], 2000)).toBe(3.5)
    expect(IG.engagementRate([], 1000)).toBeNull()
    expect(IG.engagementRate([{ like_count: 5 }], 0)).toBeNull()
  })

  it('nota e Tier: negócio local ativo, com contato e no segmento é A', () => {
    const good = IG.scoreProfile({ username: 'clinica.bella', name: 'Clínica Bella Estética', biography: 'Estética em Londrina', followers: 5000, engagement: 3.2, lastPostAt: '2026-12-01T00:00:00Z', website: 'x.com', phone: '+5543999990000' }, { segments: 'estética, odontologia', cities: 'Londrina' }, NOW)
    expect(good.tier).toBe('A')
    expect(good.score).toBe(100)
    expect(good.reasons).toContain('bate com o segmento "estetica"')
    const weak = IG.scoreProfile({ username: 'x', followers: 150, engagement: 0.1, lastPostAt: '2026-01-01T00:00:00Z' }, {}, NOW)
    expect(weak).toMatchObject({ tier: 'C', score: 0 })
    // Exigências do perfil de cliente ideal tiram pontos.
    const noSite = IG.scoreProfile({ followers: 5000, engagement: 3.2, lastPostAt: '2026-12-01T00:00:00Z', phone: '+5543999990000' }, { needSite: true }, NOW)
    expect(noSite.score).toBe(25 + 20 + 15 + 12 - 15)
  })

  it('Business Discovery → lead para "Meus leads"', () => {
    const lead = IG.profileToLead({
      username: 'Clinica.Bella', name: 'Clínica Bella', biography: 'WhatsApp (43) 99999-0000', website: 'https://bella.com', followers_count: 4000, follows_count: 300, media_count: 210,
      media: { data: [{ like_count: 100, comments_count: 20, timestamp: '2026-12-05T10:00:00+0000', permalink: 'https://instagram.com/p/1' }, { like_count: 60, comments_count: 0, timestamp: '2026-11-30T10:00:00+0000' }] },
    }, { foundVia: '#estetica', now: NOW })
    expect(lead).toMatchObject({ key: 'ig:clinica.bella', igUsername: 'clinica.bella', name: 'Clínica Bella', phone: '+5543999990000', instagram: 'https://www.instagram.com/clinica.bella/', tier: 'A' })
    expect(lead.igProfile).toMatchObject({ followers: 4000, engagement: 2.25, lastPostAt: '2026-12-05T10:00:00+0000', foundVia: '#estetica' })
    expect(IG.profileToLead({})).toBeNull()

    // Salvo com chave estável pelo @ e volta com o perfil.
    const row = S.toRow(lead, { source: 'instagram', searchLabel: '#estetica' })
    expect(row).toMatchObject({ key: 'ig:clinica.bella', source: 'instagram', tier: 'A', instagram: 'https://www.instagram.com/clinica.bella/' })
    expect(row.data.igProfile.username).toBe('clinica.bella')
    expect(S.toLead({ id: 'L1', ...row })).toMatchObject({ igUsername: 'clinica.bella', igProfile: { followers: 4000 } })
  })

  it('traduz erros da Graph API', () => {
    const g = (code, extra = {}) => ({ response: { data: { error: { code, message: 'x', ...extra } } } })
    expect(IG.mapGraphError(g(190))).toMatchObject({ status: 401, reconnect: true })
    expect(IG.mapGraphError(g(10))).toMatchObject({ status: 403, permission: true })
    expect(IG.mapGraphError(g(4))).toMatchObject({ status: 429 })
    expect(IG.mapGraphError(g(24))).toMatchObject({ status: 429 })
    expect(IG.mapGraphError(g(100, { error_subcode: 2207013 }))).toMatchObject({ status: 404 })
    expect(IG.mapGraphError({ code: 'ECONNABORTED', message: 'timeout of 12000ms exceeded' })).toMatchObject({ status: 504 })
  })

  it('janela de 7 dias das hashtags', () => {
    const rows = [{ hashtag: 'a', used_at: '2026-12-07T00:00:00Z' }, { hashtag: 'velha', used_at: '2026-11-20T00:00:00Z' }]
    expect(IG.hashtagWindow(rows, NOW)).toMatchObject({ used: 1, limit: 30, hashtags: ['a'], nextFreeAt: null })
    const full = Array.from({ length: 30 }, (_, i) => ({ hashtag: `h${i}`, used_at: new Date(NOW - (i + 1) * 3600_000).toISOString() }))
    expect(IG.hashtagWindow(full, NOW).nextFreeAt).toBe(new Date(NOW - 30 * 3600_000 + 7 * 864e5).toISOString())
  })
})

describe('Instagram — chamadas', () => {
  it('sem conta conectada: status avisa e a busca pede para conectar', async () => {
    const db = fakeDb({ connected: false })
    expect(await IG.status('u1', { supabase: db, now: NOW })).toMatchObject({ connected: false, used: 0 })
    await expect(IG.searchHashtag('u1', { hashtag: 'estetica' }, { supabase: db, axios: { get: vi.fn() } })).rejects.toMatchObject({ status: 409, notConnected: true })
  })

  it('hashtag: acha o id, traz os posts, conta a hashtag e lista os citados', async () => {
    const db = fakeDb()
    const get = vi.fn(async (url, { params }) => {
      if (url.endsWith('/ig_hashtag_search')) { expect(params).toMatchObject({ user_id: 'IG1', q: 'estetica' }); return { data: { data: [{ id: 'H1' }] } } }
      expect(url).toMatch(/\/H1\/recent_media$/)
      return { data: { data: [
        { id: 'm1', caption: 'com @clinica.bella e @dra.ana', like_count: 10, comments_count: 2, permalink: 'https://instagram.com/p/1', timestamp: '2026-12-07T10:00:00+0000' },
        { id: 'm2', caption: 'de novo @clinica.bella e @minhaconta', like_count: 3 },
      ] } }
    })
    const out = await IG.searchHashtag('u1', { hashtag: '#Estetica' }, { supabase: db, axios: { get }, now: NOW })
    expect(out.posts).toHaveLength(2)
    expect(out.candidates).toEqual([{ username: 'clinica.bella', mentions: 2 }, { username: 'dra.ana', mentions: 1 }])
    expect(out.usage).toMatchObject({ used: 1, hashtags: ['estetica'] })
    expect(db.writes).toEqual([{ table: 'ig_hashtag_usage', row: expect.objectContaining({ user_id: 'u1', hashtag: 'estetica' }) }])
  })

  it('hashtag: quando a Meta pede menos dados, tenta de novo com menos posts', async () => {
    const tooMuch = Object.assign(new Error('x'), { response: { data: { error: { code: 1, message: "Please reduce the amount of data you're asking for, then retry your request" } } } })
    const limits = []
    const get = vi.fn(async (url, { params }) => {
      if (url.endsWith('/ig_hashtag_search')) return { data: { data: [{ id: 'H1' }] } }
      limits.push(params.limit)
      if (params.limit > 10) throw tooMuch
      return { data: { data: [{ id: 'm1', caption: 'oi @clinica.bella' }] } }
    })
    const out = await IG.searchHashtag('u1', { hashtag: 'estetica' }, { supabase: fakeDb(), axios: { get }, now: NOW })
    expect(limits).toEqual([25, 10])
    expect(out.candidates).toEqual([{ username: 'clinica.bella', mentions: 1 }])
    // Se nem com 10 a Meta aceitar, a mensagem de erro chega à tela.
    const always = vi.fn(async (url) => { if (url.endsWith('/ig_hashtag_search')) return { data: { data: [{ id: 'H1' }] } }; throw tooMuch })
    await expect(IG.searchHashtag('u1', { hashtag: 'estetica' }, { supabase: fakeDb(), axios: { get: always }, now: NOW })).rejects.toMatchObject({ status: 502 })
  })

  it('hashtag: no limite de 30 bloqueia as novas, mas repetir uma já usada não conta', async () => {
    const usage = Array.from({ length: 30 }, (_, i) => ({ hashtag: `h${i}`, used_at: new Date(NOW - 3600_000).toISOString() }))
    const get = vi.fn(async (url) => (url.endsWith('/ig_hashtag_search') ? { data: { data: [{ id: 'H' }] } } : { data: { data: [] } }))
    await expect(IG.searchHashtag('u1', { hashtag: 'nova' }, { supabase: fakeDb({ usage }), axios: { get }, now: NOW })).rejects.toMatchObject({ status: 429 })
    expect(get).not.toHaveBeenCalled()
    const db = fakeDb({ usage })
    const out = await IG.searchHashtag('u1', { hashtag: 'h3' }, { supabase: db, axios: { get }, now: NOW })
    expect(out.usage.used).toBe(30)
    expect(db.writes).toHaveLength(0)
  })

  it('sem a tabela de uso, conta na memória e não quebra', async () => {
    const get = vi.fn(async (url) => (url.endsWith('/ig_hashtag_search') ? { data: { data: [] } } : { data: { data: [] } }))
    const out = await IG.searchHashtag('u-mem', { hashtag: 'semtabela' }, { supabase: fakeDb({ missingUsage: true }), axios: { get }, now: NOW })
    expect(out).toMatchObject({ posts: [], usage: { used: 1 } })
    expect((await IG.status('u-mem', { supabase: fakeDb({ missingUsage: true }), now: NOW })).used).toBe(1)
  })

  it('perfis: consulta cada @, ordena pela nota e separa as falhas', async () => {
    const get = vi.fn(async (url, { params }) => {
      expect(url).toMatch(/\/IG1$/)
      if (params.fields.includes('username(naoexiste)')) throw { response: { data: { error: { code: 110, message: 'Cannot find User' } } } }
      const small = params.fields.includes('username(pequena)')
      return { data: { business_discovery: { username: small ? 'pequena' : 'grande', followers_count: small ? 200 : 5000, media: { data: [{ like_count: small ? 1 : 200, comments_count: 0, timestamp: '2026-12-06T00:00:00+0000' }] } } } }
    })
    const out = await IG.lookupProfiles('u1', { usernames: ['@pequena', 'instagram.com/grande', 'naoexiste', 'grande'] }, { supabase: fakeDb(), axios: { get }, icp: {}, now: NOW })
    expect(get).toHaveBeenCalledTimes(3)
    expect(out.leads.map(l => l.igUsername)).toEqual(['grande', 'pequena'])
    expect(out.failures).toEqual([{ username: 'naoexiste', error: expect.stringMatching(/conta comercial/) }])
  })

  it('perfis: permissão negada para tudo e avisa para reconectar', async () => {
    const get = vi.fn(async () => { throw { response: { data: { error: { code: 10, message: '(#10) Application does not have permission' } } } } })
    await expect(IG.lookupProfiles('u1', { usernames: ['a', 'b'] }, { supabase: fakeDb(), axios: { get }, icp: {} })).rejects.toMatchObject({ status: 403, reconnect: true })
    expect(get).toHaveBeenCalledTimes(1)
    await expect(IG.lookupProfiles('u1', { usernames: ['%%%'] }, { supabase: fakeDb(), axios: { get }, icp: {} })).rejects.toMatchObject({ status: 400 })
  })
})
