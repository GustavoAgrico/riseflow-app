import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const { extractContacts, cnpjValid, isPrivateIp, normalizeUrl } = require('./enrich')

describe('enriquecimento por site', () => {
  const html = `
    <a href="mailto:contato@clinicasorriso.com.br?subject=oi">Fale</a>
    <p>Suporte: suporte&#64;clinicasorriso.com.br · imagem logo@2x.png · user@example.com</p>
    <a href="https://www.instagram.com/clinicasorriso/">Insta</a>
    <a href="https://www.facebook.com/sharer/sharer.php?u=x">share</a>
    <a href="https://facebook.com/clinicasorrisosp">Face</a>
    <a href="https://br.linkedin.com/company/clinica-sorriso">LinkedIn</a>
    <a href="https://wa.me/5511987654321">WhatsApp</a>
    <footer>CNPJ 11.222.333/0001-81 · 00.000.000/0000-00</footer>`

  it('acha e-mail do próprio domínio primeiro e descarta lixo', () => {
    const r = extractContacts(html, 'www.clinicasorriso.com.br')
    expect(r.emails).toEqual(['contato@clinicasorriso.com.br', 'suporte@clinicasorriso.com.br'])
  })

  it('acha redes sociais ignorando links de compartilhar', () => {
    const r = extractContacts(html, 'clinicasorriso.com.br')
    expect(r.instagram).toBe('https://www.instagram.com/clinicasorriso')
    expect(r.facebook).toBe('https://facebook.com/clinicasorrisosp')
    expect(r.linkedin).toBe('https://br.linkedin.com/company/clinica-sorriso')
    expect(r.whatsapp).toBe('5511987654321')
  })

  it('só aceita CNPJ com dígito verificador certo', () => {
    expect(cnpjValid('11.222.333/0001-81')).toBe(true)
    expect(cnpjValid('11.222.333/0001-82')).toBe(false)
    expect(cnpjValid('00000000000000')).toBe(false)
    expect(extractContacts(html).cnpj).toBe('11222333000181')
  })
})

describe('segurança da busca em sites', () => {
  it('bloqueia endereços internos e portas estranhas', () => {
    for (const ip of ['127.0.0.1', '10.0.0.5', '192.168.1.1', '172.20.0.1', '169.254.169.254', '::1', 'fd00::1', '::ffff:127.0.0.1']) expect(isPrivateIp(ip), ip).toBe(true)
    expect(isPrivateIp('8.8.8.8')).toBe(false)
    expect(normalizeUrl('clinica.com.br').href).toBe('https://clinica.com.br/')
    expect(normalizeUrl('http://site.com:8080')).toBeNull()
    expect(normalizeUrl('ftp://site.com')).toBeNull()
    expect(normalizeUrl('https://user:pass@site.com')).toBeNull()
  })
})

describe('redes pelo nome da empresa (busca na web)', () => {
  const { enrichLead } = require('./enrich')
  const web = (rows, left = 500) => {
    const calls = []
    return { calls, isAvailable: () => true, usage: () => ({ left }), search: async (q) => { calls.push(q); return rows } }
  }
  const rows = [
    { url: 'https://www.instagram.com/clinicacaella/', title: 'Clínica Caella (@clinicacaella)' },
    { url: 'https://www.facebook.com/clinicacaella', title: 'Clínica Caella' },
    { url: 'https://clinicacaella.com.br/', title: 'Clínica Caella' },
  ]

  it('sem site: acha Instagram/Facebook, visita o site achado e marca como procurado', async () => {
    const w = web(rows)
    const visited = []
    const out = await enrichLead({ name: 'Clinica Caella LTDA', city: 'São Paulo', social: true }, {
      web: w, enrichWebsite: async (u) => { visited.push(u); return { site: 'https://clinicacaella.com.br', emails: ['oi@clinicacaella.com.br'], whatsapp: '5511999990000' } },
    })
    expect(w.calls).toEqual(['Clinica Caella São Paulo instagram'])
    expect(out).toMatchObject({ socialSearched: true, instagram: 'https://www.instagram.com/clinicacaella/', facebook: 'https://www.facebook.com/clinicacaella', foundSite: 'https://clinicacaella.com.br', whatsapp: '5511999990000' })
    expect(visited).toEqual(['https://clinicacaella.com.br'])
    expect(out.emails).toContain('oi@clinicacaella.com.br')
  })

  it('não gasta busca sem pedir, com nome genérico ou com a cota na reserva', async () => {
    const w = web(rows)
    expect(await enrichLead({ name: 'Clinica Caella', social: false }, { web: w })).toEqual({})
    expect((await enrichLead({ name: 'Clinica Estetica LTDA', social: true }, { web: w })).socialSearched).toBe(false)
    const low = web(rows, 50)
    expect((await enrichLead({ name: 'Clinica Caella', social: true }, { web: low })).socialSearched).toBe(false)
    expect([...w.calls, ...low.calls]).toEqual([])
  })
})
