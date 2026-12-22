import { describe, it, expect } from 'vitest'
const { applyVars, varMatches, keywordMatches } = require('./flowEngine')

describe('funil: variáveis e condições', () => {
  it('nome vazio não deixa vírgula sobrando', () => {
    expect(applyVars('Olá, {{nome}}, tudo bem?', {}, { contact: { name: '' } })).toBe('Olá, tudo bem?')
    expect(applyVars('Olá, {{nome}}!', {}, { contact: { name: '' } })).toBe('Olá!')
    expect(applyVars('Olá, {{nome}}! Desafio: {{desafio}}', { desafio: 'vendas' }, { contact: { name: 'Ana' } })).toBe('Olá, Ana! Desafio: vendas')
  })
  it('{{primeiro_nome}} usa só o primeiro nome', () => {
    expect(applyVars('Oi, {{primeiro_nome}}, tudo bem?', {}, { contact: { name: ' Gustavo Agrico ' } })).toBe('Oi, Gustavo, tudo bem?')
    expect(applyVars('Oi, {{primeiro_nome}}, tudo bem?', {}, { contact: { name: '' } })).toBe('Oi, tudo bem?')
    expect(applyVars('{{nome}}', {}, { contact: { name: 'Gustavo Agrico' } })).toBe('Gustavo Agrico')
  })
  it('"contém" aceita lista e o nome da variável com chaves', () => {
    expect(varMatches('varContains', { resposta: 'Sim, sou o dono' }, '{{resposta}}', 'dono, sócio')).toBe(true)
    expect(varMatches('varContains', { resposta: 'não sei' }, 'resposta', 'sim,quero')).toBe(false)
    expect(varMatches('varContains', { resposta: 'QUERO' }, 'resposta', 'quero')).toBe(true)
  })
  it('"igual" compara sem diferenciar maiúsculas e aceita lista', () => {
    expect(varMatches('varEquals', { opcao: '1' }, 'opcao', '1,um')).toBe(true)
    expect(varMatches('varEquals', { opcao: '12' }, 'opcao', '1')).toBe(false)
    expect(varMatches('varEquals', { opcao: 'Sim' }, 'opcao', 'sim')).toBe(true)
  })
  it('palavra-chave "contém" só casa no começo de uma palavra', () => {
    const d = { keywords: 'oi, ola, olá, bom dia, diagnóstico,', exactMatch: false, ignoreCase: true }
    expect(keywordMatches(d, 'Oi, tudo bem?')).toBe(true)
    expect(keywordMatches(d, 'Olá!')).toBe(true)
    expect(keywordMatches(d, 'Bom dia, pessoal')).toBe(true)
    expect(keywordMatches(d, 'quero o diagnósticos')).toBe(true)
    expect(keywordMatches(d, 'foi ótimo, depois te falo')).toBe(false)
    expect(keywordMatches(d, 'oito pessoas')).toBe(true) // começa com "oi": limitação aceita
    expect(keywordMatches({ keywords: 'oi', exactMatch: true }, 'oi tudo bem')).toBe(false)
  })
})
