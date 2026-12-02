import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const d = require('./diagnose')

const HTML = `<!doctype html><html><head><title>Clínica Sorriso &amp; Cia</title>
<meta name="viewport" content="width=device-width"><meta name="description" content="Implantes e ortodontia em Campinas">
<script>fbq('init','1')</script><link href="/wp-content/themes/x.css"></head>
<body><h1>Agende sua avaliação</h1><a href="https://wa.me/5519999990000">WhatsApp</a>
<form><input name="nome"></form><footer>© 2019 Clínica Sorriso</footer></body></html>`

describe('sinais do site', () => {
  it('reconhece WhatsApp, formulário, agendamento, pixel, celular, ano e plataforma', () => {
    const s = d.siteSignals(HTML, 'https://sorriso.com.br/', new Date('2026-12-02'))
    expect(s).toMatchObject({ https: true, title: 'Clínica Sorriso & Cia', description: 'Implantes e ortodontia em Campinas', whatsappButton: true, form: true, booking: true, adsPixel: true, google: false, chat: false, mobile: true, year: 2019, outdated: true, cms: 'WordPress' })
    expect(s.text).toContain('Agende sua avaliação')
    expect(s.text).not.toContain('fbq')
  })
  it('site simples: nada encontrado', () => {
    const s = d.siteSignals('<html><body>Olá</body></html>', 'http://x.com')
    expect(s).toMatchObject({ https: false, whatsappButton: false, form: false, adsPixel: false, mobile: false, year: null, outdated: false, cms: null })
  })
})

describe('regras (sem IA)', () => {
  it('sem site, muitas avaliações → oportunidades e nota alta', () => {
    const r = d.ruleDiagnosis({ name: 'X', rating: 4.8, reviews: 240 }, null)
    expect(r.opportunities[0]).toMatch(/Não tem site/)
    expect(r.opportunities.join(' ')).toMatch(/240 avaliações/)
    expect(r.score).toBeGreaterThanOrEqual(60)
  })
  it('site sem botão de WhatsApp e sem pixel; telefone sem WhatsApp e MEI viram riscos', () => {
    const sig = d.siteSignals('<html><head><meta name="viewport" content="x"></head><body>oi</body></html>', 'https://a.com')
    const r = d.ruleDiagnosis({ website: 'a.com', hasWhatsapp: false, company: { porte: 'MEI' } }, sig)
    expect(r.opportunities).toEqual(expect.arrayContaining(['Site sem botão de WhatsApp', 'Sem rastreamento de anúncios (pixel/Google)']))
    expect(r.risks).toEqual(expect.arrayContaining(['Telefone sem WhatsApp', 'MEI (empresa muito pequena)']))
    expect(['medio', 'baixo']).toContain(r.fit)
  })
  it('site fora do ar entra como risco', () => {
    expect(d.ruleDiagnosis({ website: 'a.com' }, { error: 'timeout' }).risks[0]).toMatch(/fora do ar/)
  })
})

describe('resposta da IA', () => {
  it('extrai o JSON mesmo com texto em volta; limita nota e tira links da abertura', () => {
    const p = d.parseAi('Claro! {"nota": 140, "encaixe": "médio", "resumo": "Boa", "oportunidades": ["a","b","c","d"], "riscos": [], "abertura": "Oi! veja https://x.com tudo bem?"} fim')
    expect(p).toMatchObject({ score: 100, fit: 'medio', summary: 'Boa', risks: [] })
    expect(p.opportunities).toHaveLength(3)
    expect(p.opening).not.toMatch(/https/)
  })
  it('JSON inválido ou sem nota → null', () => {
    expect(d.parseAi('não sei')).toBeNull()
    expect(d.parseAi('{"resumo":"x"}')).toBeNull()
  })
  it('o pedido leva a oferta do vendedor e os sinais do site', () => {
    const sig = d.siteSignals(HTML, 'https://sorriso.com.br/')
    const txt = d.promptFor({ name: 'Sorriso', rating: 4.7, reviews: 120, website: 'sorriso.com.br' }, sig, d.ruleDiagnosis({}, sig), { offer: 'tráfego pago para clínicas' })
    expect(txt).toContain('OFERTA DO VENDEDOR: tráfego pago para clínicas')
    expect(txt).toContain('Google: nota 4.7 com 120 avaliações')
    expect(txt).toContain('tem botão de WhatsApp')
  })
})

describe('diagnóstico de um lead', () => {
  const lead = { name: 'Sorriso', website: 'sorriso.com.br', rating: 4.2, reviews: 150 }
  const readSite = async () => d.siteSignals('<html><body>Clínica</body></html>', 'https://sorriso.com.br')
  it('com IA: usa a resposta e mantém os fatos das regras', async () => {
    const chatComplete = async () => ({ success: true, response: '{"nota":82,"encaixe":"alto","resumo":"Clínica com muito movimento","oportunidades":["Automatizar agendamento"],"riscos":["Já tem agência?"],"abertura":"Oi! Vi as 150 avaliações de vocês no Google…"}' })
    const r = await d.diagnoseOne('u1', lead, { offer: 'x' }, { readSite, chatComplete })
    expect(r).toMatchObject({ source: 'ia', score: 82, fit: 'alto' })
    expect(r.opportunities[0]).toBe('Automatizar agendamento')
    expect(r.opportunities).toContain('Site sem botão de WhatsApp')
    expect(r.signals.text).toBeUndefined()
  })
  it('IA fora do ar → nota por regras', async () => {
    const chatComplete = async () => ({ success: false, error: 'sem chave' })
    const r = await d.diagnoseOne('u1', lead, {}, { readSite, chatComplete })
    expect(r.source).toBe('regras')
    expect(r.opening).toBeNull()
    expect(r.score).toBeGreaterThan(0)
  })
})

describe('limite por hora', () => {
  it('libera até 60 por hora por conta', () => {
    const now = Date.now()
    expect(d.takeQuota('q1', 50, now)).toBe(50)
    expect(d.takeQuota('q1', 20, now)).toBe(10)
    expect(d.takeQuota('q2', 5, now)).toBe(5)
    expect(d.takeQuota('q1', 5, now + 3600_001)).toBe(5)
  })
})
