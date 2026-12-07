import { describe, it, expect, vi } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const A = require('./analyze')

const MSGS = [
  { direction: 'inbound', content: 'Oi, sou a Ana da Clínica Sorriso' },
  { direction: 'outbound', content: 'Olá Ana! Como posso ajudar?' },
  { direction: 'received', content: 'Quanto custa o plano para 3 dentistas? Achei caro o outro sistema.' },
  { direction: 'sent', content: 'O plano Pro sai R$ 197/mês.' },
  { direction: 'inbound', content: '   ' },
]

describe('análise de conversa — partes puras', () => {
  it('transcrição: cliente × atendente, ignora vazias, corta do começo', () => {
    expect(A.buildTranscript(MSGS)).toBe('Cliente: Oi, sou a Ana da Clínica Sorriso\nAtendente: Olá Ana! Como posso ajudar?\nCliente: Quanto custa o plano para 3 dentistas? Achei caro o outro sistema.\nAtendente: O plano Pro sai R$ 197/mês.')
    const long = Array.from({ length: 50 }, (_, i) => ({ direction: 'inbound', content: `mensagem ${i} ` + 'x'.repeat(200) }))
    const t = A.buildTranscript(long, { max: 1000 })
    expect(t.length).toBeLessThanOrEqual(1000)
    expect(t).toContain('mensagem 49')
    expect(t).not.toContain('mensagem 0 ')
  })

  it('prompt leva a memória atual e pede JSON', () => {
    const { system, user } = A.buildPrompt({ memory: { facts: ['Tem 3 dentistas'], profile: 'Dona de clínica' }, transcript: 'Cliente: oi', contactName: 'Ana' })
    expect(system).toMatch(/SOMENTE com um objeto JSON/)
    expect(user).toContain('- Tem 3 dentistas')
    expect(user).toContain('Perfil atual: Dona de clínica')
  })

  it('lê o JSON mesmo com texto em volta e valida os campos', () => {
    const r = A.parseInsight('Claro! ```json\n{"resumo":"Ana pediu preço.","sentimento":"Positivo","intencao":"média","objecoes":["achou caro"],"interesses":["plano Pro"],"proximo_passo":"Enviar proposta","fatos":["Ana, dona da Clínica Sorriso","3 dentistas"],"perfil":"Dona de clínica"}\n```')
    expect(r).toEqual({ summary: 'Ana pediu preço.', sentiment: 'positivo', intent: 'media', objections: ['achou caro'], interests: ['plano Pro'], nextStep: 'Enviar proposta', facts: ['Ana, dona da Clínica Sorriso', '3 dentistas'], profile: 'Dona de clínica' })
    expect(A.parseInsight('{"resumo":"x","sentimento":"furioso","intencao":"talvez"}')).toMatchObject({ sentiment: 'neutro', intent: 'baixa', objections: [] })
    expect(A.parseInsight('sem json')).toBeNull()
    expect(A.parseInsight('{"sentimento":"positivo"}')).toBeNull() // sem resumo não serve
    expect(A.parseInsight('{"resumo": quebrado')).toBeNull()
  })

  it('memória: sem fatos novos mantém os antigos; remove repetidos; limita', () => {
    const ins = A.parseInsight('{"resumo":"x","fatos":[]}')
    expect(A.mergeMemory({ facts: ['A', { text: 'B' }], profile: 'p' }, ins)).toEqual({ facts: ['A', 'B'], profile: 'p' })
    const many = A.parseInsight(JSON.stringify({ resumo: 'x', fatos: ['Ana', 'ana ', ...Array.from({ length: 20 }, (_, i) => `f${i}`)], perfil: 'novo' }))
    const m = A.mergeMemory({}, many)
    expect(m.facts[0]).toBe('Ana')
    expect(m.facts).not.toContain('ana')
    expect(m.facts.length).toBeLessThanOrEqual(A.MAX_FACTS)
    expect(m.profile).toBe('novo')
  })
})

describe('análise de conversa — chamada à IA', () => {
  it('usa as chaves da conta (grátis primeiro) e devolve análise + memória', async () => {
    const chat = vi.fn(async () => ({ success: true, response: '{"resumo":"Ana quer o plano Pro.","sentimento":"positivo","intencao":"alta","fatos":["3 dentistas"],"perfil":"Dona de clínica"}' }))
    const r = await A.analyze({ userId: 'u1', memory: { facts: [] }, messages: MSGS, contactName: 'Ana' }, { chat })
    expect(chat.mock.calls[0][0]).toMatchObject({ userId: 'u1', provider: 'auto', temperature: 0.2 })
    expect(r.insight).toMatchObject({ intent: 'alta', sentiment: 'positivo' })
    expect(r.memory).toEqual({ facts: ['3 dentistas'], profile: 'Dona de clínica' })
  })
  it('falha da IA ou formato errado vira erro claro (memória intacta)', async () => {
    expect(await A.analyze({ userId: 'u', messages: MSGS }, { chat: async () => ({ success: false, error: 'sem chave' }) })).toEqual({ error: 'sem chave' })
    expect((await A.analyze({ userId: 'u', messages: MSGS }, { chat: async () => ({ success: true, response: 'não sei' }) })).error).toMatch(/fora do formato/)
    expect((await A.analyze({ userId: 'u', messages: [] }, { chat: async () => ({}) })).error).toMatch(/sem texto/)
  })
})
