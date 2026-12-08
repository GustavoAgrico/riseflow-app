import { describe, it, expect, vi } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const D = require('./instagramDiscover')
const IG = require('./instagram')

const NOW = Date.parse('2026-12-08T12:00:00Z')

// Formato real do ator apify/instagram-search-scraper (campos usados).
const item = (over = {}) => ({
  username: 'Clinica.Bella', fullName: 'Clínica Bella', biography: 'Estética facial em Moema', private: false,
  followersCount: 4000, followsCount: 300, postsCount: 250, isBusinessAccount: true, businessCategoryName: 'Health/beauty', verified: false,
  externalUrl: 'https://wa.me/5511941522299',
  externalUrls: [{ lynx_url: 'https://l.instagram.com/?u=https%3A%2F%2Fwa.me%2F5511941522299&e=x' }, { url: 'https://clinicabella.com.br' }],
  latestPosts: [
    { likesCount: 120, commentsCount: 10, timestamp: '2026-12-01T10:00:00.000Z', url: 'https://www.instagram.com/p/A/' },
    { likesCount: 80, commentsCount: 6, timestamp: '2026-11-20T10:00:00.000Z', url: 'https://www.instagram.com/p/B/' },
    { likesCount: -1, commentsCount: 2, timestamp: '2026-11-10T10:00:00.000Z', url: 'https://www.instagram.com/p/C/' },
  ],
  ...over,
})

describe('Instagram — nomes citados sem @ e WhatsApp do link', () => {
  it('pega "Siga leocbrittoo" e "insta: clinica.bella", ignora frases comuns', () => {
    expect(IG.extractHandleHints('Você concorda? Siga leocbrittoo para vender mais')).toEqual(['leocbrittoo'])
    expect(IG.extractHandleHints('Agende! insta: Clinica.Bella · conheça dra_ana2')).toEqual(['clinica.bella', 'dra_ana2'])
    expect(IG.extractHandleHints('siga firme! siga nossa página, conheça tratamentos, siga as instruções')).toEqual([])
    expect(IG.extractHandleHints('siga @dra.ana', { exclude: ['dra.ana'] })).toEqual([])
  })

  it('telefone de wa.me, api.whatsapp e do redirecionador do Instagram', () => {
    expect(IG.phoneFromLinks(['https://linktr.ee/x', 'https://wa.me/5511941522299'])).toBe('+5511941522299')
    expect(IG.phoneFromLinks(['https://api.whatsapp.com/send?phone=11987654321&text=oi'])).toBe('+5511987654321')
    expect(IG.phoneFromLinks(['https://l.instagram.com/?u=https%3A%2F%2Fwa.me%2F5543999990000&e=AT'])).toBe('+5543999990000')
    expect(IG.phoneFromLinks(['https://wa.me/message/NXEQHKORBOVNJ1'])).toBeNull()
  })

  it('a hashtag junta citados com @ e sem @, os com @ primeiro', async () => {
    const db = { from: () => {
      const q = { select: () => q, eq: () => q, gte: async () => ({ data: [], error: null }), maybeSingle: async () => ({ data: { config: { page_token: 'tok', page_id: 'P1', ig_id: 'IG1', ig_username: 'eu' } }, error: null }), upsert: async () => ({ error: null }) }
      return q
    } }
    const get = vi.fn(async (url) => (url.endsWith('/ig_hashtag_search')
      ? { data: { data: [{ id: 'H1' }] } }
      : { data: { data: [{ id: 'm1', caption: 'Siga leocbrittoo e @clinica.bella' }, { id: 'm2', caption: 'com @clinica.bella' }] } }))
    const out = await IG.searchHashtag('u1', { hashtag: 'estetica' }, { supabase: db, axios: { get }, now: NOW })
    expect(out.candidates).toEqual([{ username: 'clinica.bella', mentions: 2 }, { username: 'leocbrittoo', mentions: 1, hint: true }])
  })
})

describe('Instagram por palavra-chave (Apify)', () => {
  it('perfil do Apify vira lead com nota, site e WhatsApp do link', () => {
    const lead = D.apifyProfileToLead(item(), { icp: { segments: 'estética' }, foundVia: 'busca: estetica', now: NOW })
    expect(lead).toMatchObject({ key: 'ig:clinica.bella', igUsername: 'clinica.bella', website: 'https://clinicabella.com.br', phone: '+5511941522299' })
    expect(lead.igProfile).toMatchObject({ followers: 4000, isBusiness: true, category: 'Health/beauty', foundVia: 'busca: estetica', lastPostAt: '2026-12-01T10:00:00.000Z' })
    expect(lead.igProfile.engagement).toBe(2.7) // post com curtidas ocultas (-1) não entra na média
    expect(lead.tier).toBe('A')
    expect(D.apifyProfileToLead(item({ private: true }))).toBeNull()
  })

  it('normaliza a busca e respeita o crédito grátis', () => {
    expect(D.normalizeQuery(' clínica, estética\nSP ')).toBe('clínica estética SP')
    expect(D.normalizeQuery('ab')).toBeNull()
    expect(D.plan(50, { remainingUsd: 5 }).limit).toBe(30)
    expect(D.plan(20, { remainingUsd: 0.03 }).limit).toBe(7)
    expect(D.plan(2, { remainingUsd: 5 }).limit).toBe(5)
  })

  it('busca: chama o Apify com teto de gasto, ordena pela nota e tira repetidos', async () => {
    const calls = []
    const fetch = vi.fn(async (url, opts) => {
      calls.push({ url, body: JSON.parse(opts.body) })
      return { ok: true, text: async () => JSON.stringify([
        item({ username: 'fraca', followersCount: 40, latestPosts: [], externalUrl: null, externalUrls: [], biography: '' }),
        item(), item(),
      ]) }
    })
    const out = await D.discover('u1', { query: 'clínica de estética, são paulo', limit: 10 }, { available: true, getCredit: async () => ({ remainingUsd: 4 }), fetch, icp: {}, now: NOW })
    expect(calls[0].body).toEqual({ search: 'clínica de estética são paulo', searchType: 'user', searchLimit: 10 })
    expect(calls[0].url).toMatch(/instagram-search-scraper\/run-sync-get-dataset-items\?timeout=170&maxTotalChargeUsd=0\.04\d$/)
    expect(out.leads.map(l => l.igUsername)).toEqual(['clinica.bella', 'fraca'])
    expect(out).toMatchObject({ query: 'clínica de estética são paulo', costUsd: 0.008, creditLeftUsd: 3.992 })
  })

  it('erros claros: sem chave, sem crédito, Apify recusou', async () => {
    await expect(D.discover('u1', { query: 'estetica' }, { available: false })).rejects.toMatchObject({ status: 503 })
    await expect(D.discover('u1', { query: 'estetica' }, { available: true, getCredit: async () => ({ remainingUsd: 0.01 }) })).rejects.toMatchObject({ status: 402 })
    const fetch = async () => ({ ok: false, status: 402, text: async () => JSON.stringify({ error: { type: 'not-enough-usage-to-run-paid-actor' } }) })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(D.discover('u1', { query: 'estetica' }, { available: true, getCredit: async () => ({ remainingUsd: 4 }), fetch, icp: {} })).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/crédito do Apify/) })
  })
})
