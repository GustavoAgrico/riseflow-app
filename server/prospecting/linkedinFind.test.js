import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const L = require('./linkedinFind')
const IG = require('./instagram')

describe('leitura do resultado da busca', () => {
  it('tira nome, cargo, cidade e seguidores do título e do resumo', () => {
    const p = L.parseResult({
      url: 'https://br.linkedin.com/in/marcia-sehn-123?trk=x',
      title: 'Marcia Sehn - Mentora de Carreira | Estratégia de LinkedIn | LinkedIn',
      description: 'Ajudo profissionais a se posicionar. Localização: Porto Alegre · 50 mil seguidores · 500+ conexões. Insta: @marcia.sehn',
    })
    expect(p).toMatchObject({ slug: 'marcia-sehn-123', linkedin: 'https://www.linkedin.com/in/marcia-sehn-123', name: 'Marcia Sehn', headline: 'Mentora de Carreira | Estratégia de LinkedIn', city: 'Porto Alegre', followers: 50000, igHandle: 'marcia.sehn' })
  })
  it('ignora o que não é perfil de pessoa', () => {
    expect(L.parseResult({ url: 'https://www.linkedin.com/company/rise' })).toBeNull()
    expect(L.parseResult({ url: 'https://example.com' })).toBeNull()
  })
  it('entende seguidores em vários formatos', () => {
    expect(L.parseFollowers('1.234 seguidores')).toBe(1234)
    expect(L.parseFollowers('26K followers')).toBe(26000)
    expect(L.parseFollowers('2,5 mil seguidores')).toBe(2500)
    expect(L.parseFollowers('sem número')).toBeNull()
  })
  it('monta a busca e compara nomes', () => {
    expect(L.buildQuery('mentora de carreira', { city: 'São Paulo' })).toBe('site:linkedin.com/in "mentora de carreira" "São Paulo"')
    expect(L.sameName('Marcia Sehn', 'Márcia Sehn | Mentora marcia.sehn')).toBe(true)
    expect(L.sameName('Marcia Sehn', 'Joana Prado')).toBe(false)
  })
})

describe('busca completa', () => {
  const web = (pages) => ({
    isAvailable: () => true, usage: () => ({ used: 3, limit: 900, left: 897 }),
    search: async (q, { offset = 0 } = {}) => (q.startsWith('site:instagram.com') ? [{ url: 'https://www.instagram.com/joao.consultor/' }] : pages[offset] || []),
  })
  it('filtra pela oferta e acha o WhatsApp pelo Instagram', async () => {
    const pages = [[
      { url: 'https://br.linkedin.com/in/joao', title: 'João Lima - Consultor Financeiro para PMEs | LinkedIn', description: '12 mil seguidores' },
      { url: 'https://br.linkedin.com/in/maria', title: 'Maria Souza - Gerente de Contas na Empresa X | LinkedIn', description: 'Localização: Rio' },
    ]]
    const ig = { ...IG, loadAccount: async () => ({ igId: '1', token: 't' }), discoverRaw: async () => ({ username: 'joao.consultor', name: 'João Lima', biography: 'Consultoria · (11) 98888-7777', followers_count: 9000 }) }
    const out = await L.find('u1', { terms: ['consultor financeiro'], limit: 10 }, { web: web(pages), ig })
    expect(out.leads).toHaveLength(1)
    expect(out.leads[0]).toMatchObject({ key: 'li:joao', name: 'João Lima', phone: '+5511988887777', igUsername: 'joao.consultor', tier: 'A' })
    expect(out.leads[0].liProfile.phoneVia).toBe('instagram')
    expect(out.stats.sem_oferta).toBe(1)
  })
  it('homônimo no Instagram (mesmo nome, outro assunto) não empresta o WhatsApp', async () => {
    const pages = [[{ url: 'https://br.linkedin.com/in/joao', title: 'João Lima - Consultor Financeiro | LinkedIn', description: '' }]]
    const ig = { ...IG, loadAccount: async () => ({ igId: '1', token: 't' }), discoverRaw: async () => ({ username: 'joaolima.cantor', name: 'João Lima', biography: 'Cantor sertanejo · (11) 98888-7777' }) }
    const out = await L.find('u1', { terms: ['consultor financeiro'], limit: 10 }, { web: web(pages), ig })
    expect(out.leads[0]).toMatchObject({ phone: '', igUsername: '' })
    expect(out.stats.homonimos).toBe(1)
  })
  it('testa até 3 @ candidatos e fica com o que é a pessoa', async () => {
    const pages = [[{ url: 'https://br.linkedin.com/in/joao', title: 'João Lima - Consultor Financeiro | LinkedIn', description: '' }]]
    const w = { ...web(pages), search: async (q) => (q.startsWith('site:instagram.com') ? [{ url: 'https://www.instagram.com/outro.joao/' }, { url: 'https://www.instagram.com/joao.consultor/' }] : pages[0]) }
    const perfis = { 'outro.joao': { username: 'outro.joao', name: 'Pedro Alves', biography: 'Consultoria' }, 'joao.consultor': { username: 'joao.consultor', name: 'João Lima', biography: 'Consultoria financeira · (11) 98888-7777' } }
    const ig = { ...IG, loadAccount: async () => ({ igId: '1', token: 't' }), discoverRaw: async (_a, h) => perfis[h] }
    const out = await L.find('u1', { terms: ['consultor financeiro'], limit: 10 }, { web: w, ig })
    expect(out.leads[0]).toMatchObject({ igUsername: 'joao.consultor', phone: '+5511988887777' })
  })
  it('usa os trechos extras do buscador (Sobre, experiência, cidade)', () => {
    const p = L.parseResult({
      url: 'https://br.linkedin.com/in/osvi', title: 'Osvi da Silva - Consultor de vendas | LinkedIn',
      description: 'Experience: Grupo Açotubo Consultor de vendas Nov 2024 - Present 9 months Joinville, Santa Catarina, Brasil',
      extra: ['Mentoria de vendas para PMEs. WhatsApp (47) 99999-1234'],
    })
    expect(p.city).toBe('Joinville, Santa Catarina')
    expect(p.phone).toBe('+5547999991234')
    expect(p.snippet).toMatch(/Mentoria de vendas/)
  })
  it('sem chave do buscador explica o que fazer', async () => {
    await expect(L.find('u1', { terms: ['x y z'] }, { web: { isAvailable: () => false } })).rejects.toMatchObject({ status: 503 })
  })
})
