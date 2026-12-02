import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const r = require('./routing')

const ANA = { id: 'a', name: 'Ana', status: 'online', conv_limit: 5, skills: ['implante', 'Espanhol'] }
const BIA = { id: 'b', name: 'Bia', status: 'online', conv_limit: 5, skills: ['ortodontia'] }
const CAIO = { id: 'c', name: 'Caio', status: 'offline', conv_limit: 5, skills: ['implante'] }
const MEMBERS = [ANA, BIA, CAIO]
const VENDAS = { id: 'qv', name: 'Vendas', mode: 'Rodízio', member_ids: ['a', 'b', 'c'], skills: [], keywords: ['preço', 'orçamento', 'implante'], channels: [], priority: 10, only_online: true, enabled: true }
const GERAL = { id: 'qg', name: 'Geral', mode: 'Rodízio', member_ids: ['a', 'b'], skills: [], keywords: [], channels: [], priority: 100, only_online: true, enabled: true }
const INSTA = { id: 'qi', name: 'Instagram', mode: 'Menos ocupado', member_ids: ['b'], skills: [], keywords: [], channels: ['instagram'], priority: 50, only_online: true, enabled: true }

describe('canal e listas', () => {
  it('canal pelo prefixo do contato', () => {
    expect(r.channelOf('ig123')).toBe('instagram')
    expect(r.channelOf('fb9')).toBe('facebook')
    expect(r.channelOf('tg5')).toBe('telegram')
    expect(r.channelOf('5543999990000')).toBe('whatsapp')
  })
  it('limpa listas (vírgula, repetidos, vazios)', () => {
    expect(r.cleanList(' implante, espanhol ,, implante ')).toEqual(['implante', 'espanhol'])
  })
})

describe('escolha da fila', () => {
  it('palavra-chave puxa para a fila (sem acento/caixa); sem palavra cai na geral', () => {
    expect(r.matchQueue([GERAL, VENDAS], { text: 'Qual o PRECO do implante?', channel: 'whatsapp' })).toMatchObject({ queue: { id: 'qv' }, matched: ['preço', 'implante'] })
    expect(r.matchQueue([GERAL, VENDAS], { text: 'Bom dia', channel: 'whatsapp' }).queue.id).toBe('qg')
  })
  it('palavra inteira: "implantes" não é "implante"; campanha e tags também contam', () => {
    expect(r.matchQueue([VENDAS], { text: 'falo de implantes', channel: 'whatsapp' })).toBeNull()
    expect(r.matchQueue([VENDAS], { text: 'oi', campaign: 'Implante dentário', channel: 'facebook' }).queue.id).toBe('qv')
  })
  it('canal restrito e fila desligada ficam de fora; empate vai pela prioridade', () => {
    expect(r.matchQueue([GERAL, INSTA], { text: 'oi', channel: 'instagram' }).queue.id).toBe('qi')
    expect(r.matchQueue([GERAL, INSTA], { text: 'oi', channel: 'whatsapp' }).queue.id).toBe('qg')
    expect(r.matchQueue([{ ...GERAL, enabled: false }], { text: 'oi', channel: 'whatsapp' })).toBeNull()
  })
})

describe('escolha da pessoa', () => {
  it('quem tem a habilidade citada pelo lead vem primeiro', () => {
    const wanted = r.leadSkills(MEMBERS, { text: 'Hola, hablo espanhol' })
    expect(wanted).toEqual(['Espanhol'])
    expect(r.pickMember(VENDAS, MEMBERS, { wanted, lastAt: { a: new Date().toISOString() } }).member.id).toBe('a')
  })
  it('rodízio: quem recebeu há mais tempo; offline e lotado ficam de fora', () => {
    const lastAt = { a: '2026-12-02T10:00:00Z', b: '2026-12-02T09:00:00Z' }
    expect(r.pickMember(VENDAS, MEMBERS, { lastAt }).member.id).toBe('b')
    expect(r.pickMember(VENDAS, MEMBERS, { lastAt, load: { Bia: 5 } }).member.id).toBe('a')
    expect(r.pickMember({ ...VENDAS, only_online: false }, MEMBERS, { lastAt: { ...lastAt, c: null } }).member.id).toBe('c')
  })
  it('menos ocupado: menos conversas ativas', () => {
    expect(r.pickMember({ ...VENDAS, mode: 'Menos ocupado' }, MEMBERS, { load: { Ana: 3, Bia: 1 } }).member.id).toBe('b')
  })
  it('habilidade exigida pela fila filtra; explica quando ninguém serve', () => {
    expect(r.pickMember({ ...VENDAS, skills: ['ortodontia'] }, MEMBERS).member.id).toBe('b')
    expect(r.pickMember({ ...VENDAS, skills: ['libras'] }, MEMBERS).why).toMatch(/libras/)
    expect(r.pickMember({ ...VENDAS, member_ids: ['c'] }, MEMBERS).why).toMatch(/online/)
    expect(r.pickMember({ ...VENDAS, mode: 'Manual' }, MEMBERS).why).toBe('manual')
  })
})

describe('decisão completa', () => {
  const base = { queues: [GERAL, VENDAS], members: MEMBERS, load: {}, lastAt: {} }
  it('cliente com responsável volta para a mesma pessoa', () => {
    expect(r.decide({ ...base, lead: { text: 'preço', channel: 'whatsapp' }, sticky: 'Caio' })).toMatchObject({ status: 'sticky', member: { id: 'c' } })
  })
  it('responsável que saiu da equipe → distribui normalmente, com o motivo', () => {
    const d = r.decide({ ...base, lead: { text: 'orçamento de implante', channel: 'whatsapp' }, sticky: 'Fulano' })
    expect(d.status).toBe('assigned')
    expect(d.queue.id).toBe('qv')
    expect(d.reason).toMatch(/Fila Vendas \(orçamento, implante\)/)
    expect(d.member.id).toBe('a') // tem implante, citado pelo lead
  })
  it('ninguém disponível → esperando; fila manual → manual', () => {
    const off = MEMBERS.map(m => ({ ...m, status: 'offline' }))
    expect(r.decide({ ...base, members: off, lead: { text: 'oi', channel: 'whatsapp' } })).toMatchObject({ status: 'waiting', queue: { id: 'qg' } })
    expect(r.decide({ ...base, queues: [{ ...GERAL, mode: 'Manual' }], lead: { text: 'oi', channel: 'whatsapp' } }).status).toBe('manual')
    expect(r.decide({ ...base, queues: [], lead: { text: 'oi', channel: 'whatsapp' } }).status).toBe('waiting')
  })
})
