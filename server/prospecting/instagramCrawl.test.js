import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const C = require('./instagramCrawl')
const IG = require('./instagram')

const NOW = Date.parse('2026-12-08T12:00:00Z')
const bd = (over = {}) => ({
  username: 'mentora.ana', name: 'Ana Mentora', biography: 'Mentoria para empresárias 🚀', website: 'https://linktr.ee/ana',
  followers_count: 80000, follows_count: 500, media_count: 900,
  media: { data: [{ caption: 'Live com @convidado.top hoje! Siga marcos.vendas', timestamp: '2026-12-01T10:00:00Z', like_count: 900, comments_count: 40 }] },
  ...over,
})

describe('regras da varredura', () => {
  it('aprova perfil do nicho, ativo e na faixa; ouro entre 50 e 300 mil', () => {
    const r = C.normalizeRules()
    const ev = C.evaluate(bd(), r, NOW)
    expect(ev).toMatchObject({ pass: true, gold: true, offerHit: 'mentoria' })
  })
  it('recusa pelos motivos certos', () => {
    const r = C.normalizeRules()
    expect(C.evaluate(bd({ followers_count: 900 }), r, NOW).reason).toBe('seguidores_fora')
    expect(C.evaluate(bd({ media: { data: [{ timestamp: '2026-01-01T00:00:00Z' }] } }), r, NOW).reason).toBe('parado')
    expect(C.evaluate(bd({ biography: 'Fotografia de casamentos', name: 'Ana', username: 'ana.fotos' }), r, NOW).reason).toBe('sem_oferta')
  })
  it('normaliza regras inválidas sem quebrar', () => {
    const r = C.normalizeRules({ minFollowers: 'abc', maxFollowers: 5, offer: '' })
    expect(r.minFollowers).toBe(10000)
    expect(r.maxFollowers).toBe(10000) // nunca abaixo do mínimo
    expect(C.offerTerms(r.offer)).toContain('mentoria')
  })
  it('segue @menções e "siga fulano" das legendas', () => {
    expect(C.captionHandles(bd())).toEqual(['convidado.top', 'marcos.vendas'])
  })
  it('acha WhatsApp na página do link (Linktree)', async () => {
    const html = '<a href="https://api.whatsapp.com/send/?phone=5511987654321&text=oi">WhatsApp</a>'
    expect(C.phoneFromPage(html)).toBe('+5511987654321')
    const wa = await C.whatsappFor(bd(), { fetchPage: async () => ({ html }) })
    expect(wa).toEqual({ phone: '+5511987654321', via: 'pagina' })
    expect((await C.whatsappFor(bd({ biography: 'Mentoria · (11) 98765-4321' }))).via).toBe('bio')
    expect(await C.whatsappFor(bd({ biography: 'Agende: wa.me/5521999998888', website: '' }))).toEqual({ phone: '+5521999998888', via: 'bio' })
    expect((await C.whatsappFor(bd({ website: '' }))).phone).toBeNull()
  })
})

describe('job de varredura', () => {
  const flush = () => new Promise(r => setTimeout(r, 0))
  it('lê sementes, segue menções, salva só os aprovados e para no alvo', async () => {
    const profiles = {
      'mentora.ana': bd(),
      'convidado.top': bd({ username: 'convidado.top', followers_count: 30000, biography: 'Consultoria de vendas · wa.me/5521999998888', website: '' }),
      'marcos.vendas': bd({ username: 'marcos.vendas', followers_count: 2000 }),
    }
    const saved = []
    const deps = {
      ig: { ...IG, requireAccount: async () => ({ igId: '1', token: 't', username: 'minhaconta' }), discoverRaw: async (_a, u) => profiles[u] || null },
      quality: { screenFor: async (_u, leads) => leads.map(() => ({ status: 'novo' })) },
      saved: { saveLeads: async (_u, leads) => { saved.push(...leads); return { added: leads.length } } },
      fetchPage: async () => ({ html: 'https://wa.me/5511912345678' }),
      sleep: async () => {}, gapMs: 0, icp: {}, now: () => NOW,
    }
    C._jobs.clear()
    await C.start('u1', { seeds: ['@mentora.ana'], target: 2 }, deps)
    for (let i = 0; i < 20; i++) await flush()
    const job = C.get('u1')
    expect(job.status).toBe('concluido')
    expect(job.stats.qualificados).toBe(2)
    expect(job.stats.ouro).toBe(1)
    expect(saved.map(l => l.igUsername)).toEqual(['mentora.ana', 'convidado.top'])
    expect(job.qualified[0].whatsappVia).toBe('pagina')
    expect(job.qualified[1].whatsappVia).toBe('bio')
  })
  it('exige semente ou hashtag e não deixa rodar duas ao mesmo tempo', async () => {
    C._jobs.clear()
    await expect(C.start('u2', {}, {})).rejects.toMatchObject({ status: 400 })
    C._jobs.set('u3', { status: 'rodando', queue: [], qualified: [] })
    await expect(C.start('u3', { seeds: ['a.b'] }, {})).rejects.toMatchObject({ status: 409 })
  })
})
