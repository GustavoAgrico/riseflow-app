import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const id = require('./identity')
const o = require('./outreach')

const ME = { company: 'Studio Sol', sender: '' }
const LEAD = { name: 'Metal Process', city: 'São Paulo' }

describe('quem está falando na abordagem', () => {
  it('limpa o que a pessoa digita', () => {
    expect(id.cleanIdentity({ company: '  [Studio]\n Sol ', sender: null })).toEqual({ company: 'Studio Sol', sender: '' })
    expect(id.cleanIdentity(null)).toEqual({ company: '', sender: '' })
  })
  it('preenche [Sua Empresa] e [Seu Nome]; o que não sabe fica para trocar', () => {
    expect(id.fillPlaceholders('Sou [Seu Nome], da [Sua Empresa].', { company: 'Studio Sol', sender: 'Ana' })).toBe('Sou Ana, da Studio Sol.')
    expect(id.hasPlaceholder(id.fillPlaceholders('Sou [Seu Nome], da [Sua Empresa].', ME))).toBe(true)
    expect(id.hasPlaceholder('Oi! Nota 4,8 (200 avaliações) :)')).toBe(false)
  })
  it('percebe quando a IA se passa por outra empresa', () => {
    for (const t of ['Oi, tudo bem? Sou da XYZ Solutions e vi vocês.', 'Oi! Sou representante da Three Capital Business, em São Paulo.', 'Sou da Navecto Importação Estratégica, de São Paulo']) expect(id.falseIdentity(t, ME), t).toBe(true)
    for (const t of ['Oi! Sou da Studio Sol, de São Paulo.', 'Oi! Aqui é a Ana, da Studio Sol.', 'Sou da equipe de soluções para WhatsApp.', 'Vi que a Navecto é referência em São Paulo.']) expect(id.falseIdentity(t, ME), t).toBe(false)
  })
  it('põe a apresentação depois do cumprimento, uma vez só', () => {
    expect(id.introduce('Olá, tudo bem? Vi a Wrx em SP.', ME)).toBe('Olá, tudo bem? Aqui é da Studio Sol. Vi a Wrx em SP.')
    expect(id.introduce('Olá! Tudo bem? Vi a Wrx.', ME)).toBe('Olá! Tudo bem? Aqui é da Studio Sol. Vi a Wrx.')
    expect(id.introduce('Oi, vi que a Clínica Sorriso Londrina tem nota alta no Google.', ME)).toBe('Oi! Aqui é da Studio Sol. Vi que a Clínica Sorriso Londrina tem nota alta no Google.')
    expect(id.introduce('Vi o site de vocês.', ME)).toBe('Olá! Aqui é da Studio Sol. Vi o site de vocês.')
    expect(id.introduce('Oi! Sou da Studio Sol.', ME)).toBe('Oi! Sou da Studio Sol.')
    expect(id.introduce('Oi! Vi vocês.', {})).toBe('Oi! Vi vocês.')
  })
  it('troca o nome só como palavra inteira', () => {
    expect(id.swapName('Sou da Rise. A RiseCash é outra.', 'Rise', 'Studio Sol')).toBe('Sou da Studio Sol. A RiseCash é outra.')
  })
})

describe('mensagens que ainda não saíram', () => {
  const row = (message, over = {}) => ({ message, status: 'rascunho', origin: 'ia', step: 1, ...over })
  it('preenche o nome e mantém o resto do texto', () => {
    expect(o.refreshMessage(row('Olá! Sou da [Sua Empresa] e vi a Metal Process.'), LEAD, ME, {})).toEqual({ message: 'Olá! Sou da Studio Sol e vi a Metal Process.' })
  })
  it('texto que se passa por outra empresa vira a abertura padrão', () => {
    const r = o.refreshMessage(row('Oi! Sou da Metal Process e ajudo clientes.'), LEAD, ME, {})
    expect(r.origin).toBe('modelo')
    expect(r.message).toMatch(/^Oi, tudo bem\? Aqui é da Studio Sol\. Vi a Metal Process aí em São Paulo/)
  })
  it('troca o nome antigo pelo novo', () => {
    expect(o.refreshMessage(row('Oi! Aqui é da Studio Sol. Vi vocês.'), LEAD, { company: 'Casa Lua' }, ME).message).toBe('Oi! Aqui é da Casa Lua. Vi vocês.')
  })
  it('abertura padrão do CRM ganha o nome; modelo da pessoa fica como está', () => {
    const old = o.defaultOpening(LEAD, {})
    expect(o.refreshMessage(row(old, { origin: 'modelo' }), LEAD, ME, {}).message).toBe(o.defaultOpening(LEAD, ME))
    expect(o.refreshMessage(row('Oi! Tudo bem?', { origin: 'modelo' }), LEAD, ME, {}).message).toBe('Oi! Tudo bem?')
  })
  it('texto escrito ou aprovado pela pessoa só tem o nome trocado', () => {
    expect(o.refreshMessage(row('Oi! Vi vocês.', { origin: 'manual' }), LEAD, ME, {}).message).toBe('Oi! Vi vocês.')
    expect(o.refreshMessage(row('Oi! Vi vocês.', { status: 'aprovado' }), LEAD, ME, {}).message).toBe('Oi! Vi vocês.')
    expect(o.refreshMessage(row('Oi [Algo aqui]!', { origin: 'manual' }), LEAD, ME, {})).toBeNull()
  })
  it('modelo aceita {minha_empresa} e {meu_nome}', () => {
    expect(o.fillTemplate('Oi! Aqui é {meu_nome} da {minha_empresa}.', LEAD, { company: 'Studio Sol', sender: 'Ana' })).toBe('Oi! Aqui é Ana da Studio Sol.')
  })
})

describe('modelo Empresarial', () => {
  const TPL = 'Olá, [Nome], tudo bem?\n\n{apresentacao}\n\nTemos um diagnóstico empresarial gratuito.\n\nGostaria de disponibilizar essa análise para a [Empresa].\n\nFaz sentido para você?'
  it('sem o nome da pessoa, o cumprimento fica sem vírgula sobrando', () => {
    expect(o.fillTemplate(TPL, { name: 'Studio Sol' }, { company: 'ECE Brasil', sender: 'Taísa' }))
      .toBe('Olá, tudo bem?\n\nAqui é Taísa, da ECE Brasil.\n\nTemos um diagnóstico empresarial gratuito.\n\nGostaria de disponibilizar essa análise para a Studio Sol.\n\nFaz sentido para você?')
  })
  it('com o nome da pessoa, cumprimenta pelo nome', () => {
    expect(o.fillTemplate('Olá{, contato}, tudo bem?', { name: 'X', contact_name: 'Ana' }, {})).toBe('Olá, Ana, tudo bem?')
    expect(o.fillTemplate('Olá{, contato}, tudo bem?', { name: 'X' }, {})).toBe('Olá, tudo bem?')
  })
  it('sem a pessoa, a apresentação sai só com a empresa', () => {
    expect(o.fillTemplate('{apresentacao} Tudo bem?', { name: 'X' }, { company: 'ECE Brasil' })).toBe('Aqui é da ECE Brasil. Tudo bem?')
  })
  it('nome da empresa do lead sai como se fala', () => {
    expect(o.businessName({ name: '12.345.678 PADARIA SAO JOSE LTDA ME' })).toBe('Padaria Sao Jose')
    expect(o.businessName({ name: 'X COMERCIO LTDA', data: { company: { nome_fantasia: 'CAFE DA PRACA' } } })).toBe('Cafe da Praca')
    expect(o.businessName({ name: 'Studio Sol Ltda.' })).toBe('Studio Sol')
    expect(o.businessName({ name: 'Odonto Prime' })).toBe('Odonto Prime')
    expect(o.businessName({ name: 'Liftup Participacoes LTDA - Scp' })).toBe('Liftup Participacoes')
    expect(o.businessName({ name: 'DC EMPREENDEDORAS' })).toBe('DC Empreendedoras')
  })
  it('lead que é uma pessoa: cumprimenta pelo primeiro nome e fala "sua empresa"', () => {
    const T = 'Olá{, contato}, tudo bem? Gostaria de disponibilizar essa análise para a {empresa}.'
    expect(o.fillTemplate(T, { name: 'ANDRE MOURA' }, {})).toBe('Olá, Andre, tudo bem? Gostaria de disponibilizar essa análise para a sua empresa.')
    expect(o.fillTemplate(T, { name: 'NABOR ALVES MONTEIRO' }, {})).toBe('Olá, Nabor, tudo bem? Gostaria de disponibilizar essa análise para a sua empresa.')
    expect(o.fillTemplate(T, { name: 'Gustavo Salles (Hiring for Top BR Startups)' }, {})).toMatch(/^Olá, Gustavo,.*sua empresa\.$/)
    expect(o.fillTemplate(T, { name: 'Prof. Rafael Gonçalves' }, {})).toMatch(/^Olá, Rafael,/)
    expect(o.fillTemplate(T, { name: 'Andreia Oliveira, MSc.' }, {})).toMatch(/^Olá, Andreia,/)
    expect(o.fillTemplate(T, { name: 'Napumuceno Engenharia' }, {})).toBe('Olá, tudo bem? Gostaria de disponibilizar essa análise para a Napumuceno Engenharia.')
    expect(o.fillTemplate(T, { name: 'Maria Silva', data: { company: { nome_fantasia: 'Doce Maria' } } }, {})).toBe('Olá, tudo bem? Gostaria de disponibilizar essa análise para a Doce Maria.')
  })
  it('campo entre colchetes que o CRM não conhece continua aparecendo (e bloqueia o envio)', () => {
    expect(o.fillTemplate('Oi [Telefone]', { name: 'X' }, {})).toBe('Oi [Telefone]')
  })
})
