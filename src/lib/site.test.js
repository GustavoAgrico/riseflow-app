import { describe, it, expect } from 'vitest'
import { emailDomain, guessSite, siteStatus, matchSiteFilter, pickSocials, socialQuery } from './site'

describe('presença de site do lead', () => {
  it('ignora provedores gratuitos de e-mail', () => {
    expect(emailDomain('clinica@gmail.com')).toBe('')
    expect(emailDomain('x@hotmail.com.br')).toBe('')
    expect(emailDomain('contato@clinicacaella.com.br')).toBe('clinicacaella.com.br')
  })

  it('usa o domínio do e-mail só quando parece com o nome da empresa', () => {
    expect(guessSite({ name: 'Clinica Caella LTDA', email: 'contato@clinicacaella.com.br' })).toBe('clinicacaella.com.br')
    // e-mail do contador: domínio não tem nada do nome
    expect(guessSite({ name: 'Clinica Caella LTDA', email: 'fiscal@contabilidadeprime.com.br' })).toBe('')
    // palavras genéricas sozinhas não bastam
    expect(guessSite({ name: 'Clinica Estetica LTDA', email: 'a@clinicaestetica.com.br' })).toBe('')
    expect(guessSite({ name: 'Caella', website: 'caella.com.br', email: 'a@caella.com.br' })).toBe('')
  })

  it('escolhe as redes da empresa nos resultados da busca e ignora diretórios e homônimos', () => {
    const lead = { name: 'Clinica Caella LTDA', city: 'São Paulo' }
    expect(socialQuery(lead)).toBe('Clinica Caella São Paulo instagram')
    const rows = [
      { url: 'https://cnpj.biz/12345678000190', title: 'CLINICA CAELLA LTDA - CNPJ' },
      { url: 'https://www.instagram.com/p/AbC123/', title: 'Post da Caella' },
      { url: 'https://www.instagram.com/outraclinica/', title: 'Outra Clínica (@outraclinica)' },
      { url: 'https://www.instagram.com/clinicacaella/', title: 'Clínica Caella (@clinicacaella) • Instagram' },
      { url: 'https://pt-br.facebook.com/clinicacaella/', title: 'Clínica Caella | São Paulo' },
      { url: 'https://br.linkedin.com/company/caella-estetica', title: 'Caella' },
      { url: 'https://clinicacaella.com.br/contato', title: 'Contato' },
    ]
    expect(pickSocials(rows, lead)).toEqual({
      instagram: 'https://www.instagram.com/clinicacaella/',
      facebook: 'https://www.facebook.com/clinicacaella',
      linkedin: 'https://www.linkedin.com/company/caella-estetica',
      website: 'https://clinicacaella.com.br',
    })
    // nome só com palavras genéricas: não arrisca
    expect(pickSocials(rows, { name: 'Clinica Estetica LTDA' })).toEqual({})
  })

  it('classifica e filtra', () => {
    const comSite = { website: 'x.com.br' }
    const provavel = { siteGuess: 'caella.com.br', siteChecked: false }
    const conferidoSem = { siteGuess: 'caella.com.br', siteChecked: true }
    const nada = {}
    expect([comSite, provavel, conferidoSem, nada].map(siteStatus)).toEqual(['sim', 'provavel', 'nao', 'nao'])
    expect([comSite, provavel, conferidoSem, nada].filter(l => matchSiteFilter(l, 'sem'))).toEqual([conferidoSem, nada])
    expect([comSite, provavel, conferidoSem, nada].filter(l => matchSiteFilter(l, 'com'))).toEqual([comSite, provavel])
    expect([comSite, nada].filter(l => matchSiteFilter(l, 'all'))).toHaveLength(2)
  })
})
