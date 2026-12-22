import { describe, it, expect } from 'vitest'
const { applyVars, varMatches } = require('./flowEngine')

describe('funil: variáveis e condições', () => {
  it('nome vazio não deixa vírgula sobrando', () => {
    expect(applyVars('Olá, {{nome}}, tudo bem?', {}, { contact: { name: '' } })).toBe('Olá, tudo bem?')
    expect(applyVars('Olá, {{nome}}!', {}, { contact: { name: '' } })).toBe('Olá!')
    expect(applyVars('Olá, {{nome}}! Desafio: {{desafio}}', { desafio: 'vendas' }, { contact: { name: 'Ana' } })).toBe('Olá, Ana! Desafio: vendas')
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
})
