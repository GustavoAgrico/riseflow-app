import { describe, it, expect, beforeEach } from 'vitest'
import { createRequire } from 'module'
const require = createRequire(import.meta.url)
const H = require('./linkedinHunt')
const L = require('./linkedinFind')
const IG = require('./instagram')

describe('caçada no LinkedIn: termos e filtro', () => {
  it('nicho vira as variações de cargo; cargo exato ganha o outro gênero', () => {
    expect(H.expandTerms({ niche: 'vendas' })).toEqual(['mentor de vendas', 'mentora de vendas', 'mentoria de vendas', 'consultor de vendas', 'consultora de vendas', 'especialista em vendas'])
    expect(H.expandTerms({ terms: ['Mentora de Carreira'] })).toEqual(['mentora de carreira', 'mentor de carreira'])
    expect(H.expandTerms({ terms: 'coach de liderança', niche: ['finanças'] })[0]).toBe('coach de liderança')
    expect(H.expandTerms({ niche: 'x' })).toEqual([])
  })
  it('filtro: bons = A/B, whatsapp = com telefone, todos = tudo', () => {
    expect(H.passesFilter({ tier: 'B' }, 'bons')).toBe(true)
    expect(H.passesFilter({ tier: 'C', phone: '+55' }, 'bons')).toBe(false)
    expect(H.passesFilter({ tier: 'C', phone: '+55' }, 'whatsapp')).toBe(true)
    expect(H.passesFilter({ tier: 'C' }, 'todos')).toBe(true)
  })
  it('funcionário não conta como especialista', () => {
    expect(L.isEmployee('Consultor de vendas | Vendedor Externo')).toBe(true)
    expect(L.isEmployee('Analista Comercial')).toBe(true)
    expect(L.isEmployee('Mentora de Negócios | Analista')).toBe(false)
    expect(L.isEmployee('Consultor de Vendas B2B')).toBe(false)
  })
})

describe('caçada no LinkedIn: job', () => {
  const person = (slug, name, headline, desc = '') => ({ url: `https://br.linkedin.com/in/${slug}`, title: `${name} - ${headline} | LinkedIn`, description: desc })
  let calls, used, cursorMem, savedRows
  const web = (pages, left = 500) => ({
    isAvailable: () => true,
    usage: () => ({ used, limit: 900, left: left - used }),
    search: async (q, { offset = 0 } = {}) => { used++; calls.push({ q, offset }); return q.startsWith('site:instagram.com') ? [] : (pages[q]?.[offset] || []) },
  })
  const deps = (w, extra = {}) => ({
    web: w, gapMs: 0, sleep: async () => {},
    ig: { ...IG, loadAccount: async () => null },
    quality: { screenFor: async (_u, leads) => leads.map(() => ({ status: 'novo' })) },
    saved: { saveLeads: async (_u, leads, opts) => { savedRows.push(...leads.map(l => ({ ...l, opts }))); return { added: leads.length, updated: 0 } } },
    cursorStore: { load: () => ({ ...cursorMem }), save: (_u, c) => { cursorMem = { ...c } } },
    known: new Set(['ja.salvo']),
    ...extra,
  })
  const waitDone = async (uid) => { for (let i = 0; i < 200; i++) { const j = H.get(uid); if (!['rodando', 'pausado'].includes(j.status)) return j; await new Promise(r => setTimeout(r, 5)) } throw new Error('não terminou') }
  beforeEach(() => { calls = []; used = 0; cursorMem = {}; savedRows = []; H._jobs.clear() })

  it('pula já salvos, sem oferta e funcionários; salva com origem linkedin e lembra a página', async () => {
    const q = L.buildQuery('mentora de carreira')
    const page0 = [
      person('ana', 'Ana Lima', 'Mentora de Carreira', 'WhatsApp (11) 98888-7777'),
      person('ja.salvo', 'Velho Lead', 'Mentor de Carreira'),
      person('beto', 'Beto Souza', 'Gerente de Loja'),
      person('caio', 'Caio Reis', 'Analista de RH', 'mentoria'),
      ...Array.from({ length: 16 }, (_, i) => person(`p${i}`, `Pessoa ${i}`, 'Mentora de carreira')),
    ]
    const w = web({ [q]: [page0, [person('dani', 'Dani Prado', 'Mentora de carreira', '(21) 97777-6666')]] })
    await H.start('u1', { terms: ['mentora de carreira'], target: 5, only: 'whatsapp', crossInstagram: false }, deps(w))
    const job = await waitDone('u1')
    expect(job.status).toBe('concluido')
    expect(job.stats).toMatchObject({ ja_salvos: 1, sem_oferta: 1, funcionario: 1, salvos: 2 })
    expect(savedRows.map(l => l.key)).toEqual(['li:ana', 'li:dani'])
    expect(savedRows[0].opts).toMatchObject({ source: 'linkedin', status: 'novo' })
    // Lidas as duas páginas de "mentora de carreira" (a 2ª veio curta = fim); "mentor de carreira" não tinha nada.
    expect(cursorMem['mentora de carreira']).toBe(10)
    expect(job.notes.join(' ')).toMatch(/Acabaram os resultados/)
  })

  it('próxima caçada começa da página onde a anterior parou', async () => {
    cursorMem = { 'mentora de vendas': 3 }
    const w = web({})
    await H.start('u2', { terms: ['mentora de vendas'], target: 5 }, deps(w))
    await waitDone('u2')
    expect(calls.find(c => c.q.includes('mentora de vendas')).offset).toBe(3)
  })

  it('para no alvo e no orçamento de buscas', async () => {
    const q = L.buildQuery('mentor de vendas')
    const full = (p) => Array.from({ length: 20 }, (_, i) => person(`v${p}-${i}`, `Pessoa ${p} ${i}`, 'Mentor de vendas', `(11) 9${p}${String(i).padStart(3, '0')}-0000`.replace(/\s/, ' ')))
    const pages = { [q]: Array.from({ length: 10 }, (_, p) => full(p)) }
    await H.start('u3', { terms: ['mentor de vendas'], target: 3, only: 'todos' }, deps(web(pages)))
    const a = await waitDone('u3')
    expect(a.stats.salvos).toBe(3)
    expect(savedRows).toHaveLength(3)

    savedRows = []; cursorMem = {}
    await H.start('u4', { terms: ['mentor de vendas'], target: 300, only: 'todos', maxSearches: 10 }, deps(web(pages, 32)))
    const b = await waitDone('u4')
    expect(b.searches).toBeLessThanOrEqual(10)
    expect(b.notes.join(' ')).toMatch(/orçamento/)
  })

  it('teto de buscas por lead depende do filtro (A/B 15, WhatsApp 20, todos 4)', async () => {
    const slow = { ...web({}, 900), search: () => new Promise(() => {}) }
    expect((await H.start('t1', { niche: 'vendas', target: 20 }, deps(slow))).maxSearches).toBe(300)
    expect((await H.start('t2', { niche: 'vendas', target: 20, only: 'whatsapp' }, deps(slow))).maxSearches).toBe(400)
    expect((await H.start('t3', { niche: 'vendas', target: 20, only: 'todos' }, deps(slow))).maxSearches).toBe(80)
    // Nunca passa do que sobra no mês (menos a reserva).
    expect((await H.start('t4', { niche: 'vendas', target: 100 }, deps({ ...slow, usage: () => ({ used: 0, limit: 900, left: 120 }) }))).maxSearches).toBe(100)
    for (const u of ['t1', 't2', 't3', 't4']) H.cancel(u)
  })

  it('erros claros: sem nicho, sem chave, crédito acabando e caçada repetida', async () => {
    await expect(H.start('u5', {}, deps(web({})))).rejects.toMatchObject({ status: 400 })
    await expect(H.start('u5', { niche: 'vendas' }, { web: { isAvailable: () => false } })).rejects.toMatchObject({ status: 503 })
    await expect(H.start('u5', { niche: 'vendas' }, deps(web({}, 15)))).rejects.toMatchObject({ status: 429 })
    const slow = { ...web({}), search: () => new Promise(() => {}) }
    await H.start('u6', { niche: 'vendas' }, deps(slow))
    await expect(H.start('u6', { niche: 'vendas' }, deps(slow))).rejects.toMatchObject({ status: 409 })
    expect(H.cancel('u6').cancelled).toBeUndefined()
  })
})

describe('caçada no LinkedIn: país, empresa e fila do Instagram', () => {
  it('país pelo endereço e pelo texto', () => {
    expect(L.countryOf('https://mx.linkedin.com/in/carlos', '')).toBe('MX')
    expect(L.countryOf('https://br.linkedin.com/in/ana', 'Lisboa')).toBe('BR')
    expect(L.countryOf('https://www.linkedin.com/in/x', 'Toluca, Estado de México, México')).toBe('MX')
    expect(L.countryOf('https://www.linkedin.com/in/x', 'Curitiba, Paraná, Brasil')).toBe('BR')
    expect(L.countryOf('https://www.linkedin.com/in/x', 'Lisboa, Portugal')).toBe('PT')
    expect(L.countryOf('https://www.linkedin.com/in/x', 'mentora de vendas')).toBe(null)
  })
  it('página de empresa no lugar de pessoa', () => {
    expect(L.isCompanyName('Line Consultoria')).toBe(true)
    expect(L.isCompanyName('R.P. Cursos Tributários')).toBe(true)
    expect(L.isCompanyName('Vendas & Cia')).toBe(true)
    expect(L.isCompanyName('Vanessa Carvalho')).toBe(false)
    expect(L.isCompanyName('Sérgio Frota')).toBe(false)
    expect(L.isCompanyName('Maria Sá')).toBe(false)
    expect(L.isCompanyName('consultor claro')).toBe(true)
    expect(L.isCompanyName('Mentora de Vendas')).toBe(true)
    expect(L.isCompanyName('Bárbara Moreira')).toBe(false)
    expect(L.isCompanyName('Gerson Mentor')).toBe(false)
    expect(L.isCompanyName('Acme S/A')).toBe(true)
  })
  it('triagem: fora do Brasil e empresa saem antes de gastar busca (o Brasil pode ser desligado)', () => {
    const offer = ['mentor']
    const base = { headline: 'Mentor de vendas', snippet: '' }
    expect(L.screenPerson({ ...base, name: 'Carlos Mayer', country: 'MX' }, offer)).toEqual({ skip: 'fora_do_brasil' })
    expect(L.screenPerson({ ...base, name: 'Carlos Mayer', country: 'MX' }, offer, { brazilOnly: false })).toEqual({ offerHit: 'mentor' })
    expect(L.screenPerson({ ...base, name: 'Line Consultoria', country: null }, offer)).toEqual({ skip: 'empresa' })
    expect(L.screenPerson({ ...base, name: 'Ana Lima', country: 'BR' }, offer)).toEqual({ offerHit: 'mentor' })
  })

  it('na pausa da Meta a caçada segue lendo o LinkedIn e o Instagram fica na fila', async () => {
    H._jobs.clear()
    let t = 0, used = 0
    const events = []
    const q = L.buildQuery('mentora de carreira')
    const person = (slug, name) => ({ url: `https://br.linkedin.com/in/${slug}`, title: `${name} - Mentora de carreira | LinkedIn`, description: '' })
    const page0 = Array.from({ length: 20 }, (_, i) => person(`p${i}`, `Pessoa ${i}`))
    const page1 = [person('ultima', 'Última Pessoa')]
    const w = {
      isAvailable: () => true,
      usage: () => ({ used, limit: 900, left: 800 - used }),
      search: async (qq, { offset = 0 } = {}) => { used++; if (qq === q) { events.push(`linkedin:${offset}`); return [page0, page1][offset] || [] } return [] },
    }
    const real = L.crossInstagram1
    let n = 0
    L.crossInstagram1 = async (_acc, p) => {
      n++
      if (n === 1) { events.push('meta:429'); throw Object.assign(new Error('limite'), { status: 429 }) }
      events.push('instagram'); p.phone = '+5511999990000'
    }
    try {
      await H.start('ig1', { terms: ['mentora de carreira'], target: 3, only: 'whatsapp' }, {
        web: w, gapMs: 0, now: () => t, sleep: async (ms) => { t += ms },
        ig: { ...IG, loadAccount: async () => ({ id: 'acc' }) },
        quality: { screenFor: async (_u, leads) => leads.map(() => ({ status: 'novo' })) },
        saved: { saveLeads: async (_u, leads) => ({ added: leads.length, updated: 0 }) },
        cursorStore: { load: () => ({}), save: () => {} }, known: new Set(),
      })
      let job
      for (let i = 0; i < 400; i++) { job = H.get('ig1'); if (!['rodando', 'pausado'].includes(job.status)) break; await new Promise(r => setTimeout(r, 5)) }
      expect(job.status).toBe('concluido')
      expect(job.stats.salvos).toBe(3)
      expect(job.pauses).toBe(1)
      // A 2ª página do LinkedIn foi lida DURANTE a pausa, antes de o Instagram voltar.
      expect(events.indexOf('linkedin:1')).toBeGreaterThan(events.indexOf('meta:429'))
      expect(events.indexOf('linkedin:1')).toBeLessThan(events.indexOf('instagram'))
      expect(t).toBeGreaterThanOrEqual(20 * 60 * 1000)
      expect(job.igQueue).toBe(18)
      expect(job.pauseReason).toBe(null)
    } finally { L.crossInstagram1 = real }
  })
})

describe('cidade do perfil sem o texto padrão do LinkedIn', () => {
  const r = (description) => L.parseResult({ url: 'https://br.linkedin.com/in/x', title: 'Ana Lima - Mentora | LinkedIn', description })
  it('corta no fim da frase e no "View … profile"', () => {
    expect(r("Localização: Mogi das Cruzes. View consultor claro’s profile on LinkedIn, a professional community of 1 billion members.").city).toBe('Mogi das Cruzes')
    expect(r('Location: São Paulo, São Paulo, Brasil · 500+ conexões').city).toBe('São Paulo, São Paulo, Brasil')
    expect(r('Localização: Curitiba Veja o perfil de Ana').city).toBe('Curitiba')
    expect(r('Localização: View Ana’s profile on LinkedIn').city).toBe(null)
  })
})
