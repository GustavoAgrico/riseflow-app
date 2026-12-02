import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const C = require('./core')

describe('duplicados', () => {
  it('telefone com/sem 55, com/sem 9, com máscara dá a mesma chave', () => {
    const k = C.phoneKey('1188887777')
    for (const p of ['(11) 98888-7777', '5511988887777', '+55 11 98888-7777', '11988887777', '551188887777']) expect(C.phoneKey(p), p).toBe(k)
    expect(C.phoneKey('(11) 3333-4444')).toBe('1133334444')
    expect(C.phoneKey('12')).toBeNull()
  })

  it('acha o existente por telefone, e-mail ou CNPJ e diz o porquê', () => {
    const base = [
      { id: 'a', name: 'Ana', phone: '5511988887777' },
      { id: 'b', name: 'Bia', email: 'Bia@X.com' },
      { id: 'c', name: 'Clínica', source_meta: { cnpj: '11.222.333/0001-81' } },
    ]
    expect(C.matchDuplicates({ phone: '(11) 8888-7777' }, base).map(x => [x.id, x.why])).toEqual([['a', ['mesmo telefone']]])
    expect(C.matchDuplicates({ email: ' bia@x.com ' }, base)[0].id).toBe('b')
    expect(C.matchDuplicates({ cnpj: '11222333000181' }, base)[0].why).toEqual(['mesmo CNPJ'])
    expect(C.matchDuplicates({ phone: '5511988887777' }, base, 'a')).toEqual([]) // ele mesmo
    expect(C.matchDuplicates({ name: 'Só nome' }, base)).toEqual([])
  })

  it('grupos na base inteira (encadeia: A=B por telefone, B=C por e-mail) e sugere manter o mais completo', () => {
    const groups = C.duplicateGroups([
      { id: '1', name: 'Ana', phone: '11988887777', created_at: '2026-01-02' },
      { id: '2', name: 'Ana S.', phone: '5511988887777', email: 'ana@x.com', company: 'Sorriso', tags: ['VIP'], created_at: '2026-01-05' },
      { id: '3', name: 'Ana Souza', email: 'ANA@x.com', created_at: '2026-01-01' },
      { id: '4', name: 'Outro', phone: '21999990000' },
    ])
    expect(groups).toHaveLength(1)
    expect(groups[0].clients.map(c => c.id).sort()).toEqual(['1', '2', '3'])
    expect(groups[0].keep).toBe('2')
    expect(groups[0].why.sort()).toEqual(['mesmo e-mail', 'mesmo telefone'])
  })
})

describe('motivo de perda sugerido', () => {
  const now = Date.parse('2026-12-01T12:00:00Z')
  it('objeção da memória pesa mais que mensagem solta', () => {
    const r = C.suggestLossReason({ objections: ['achou caro (R$ 197 vs R$ 120)'], inbound: ['vou pensar e te falo'] })
    expect(r.map(x => x.key)).toEqual(['preco', 'timing'])
    expect(r[0]).toMatchObject({ label: 'Preço', why: expect.stringContaining('achou caro') })
  })
  it('concorrente, sem orçamento e sem interesse pelas palavras do cliente', () => {
    expect(C.suggestLossReason({ inbound: ['Fechamos com outra empresa, obrigado'] })[0].key).toBe('concorrente')
    expect(C.suggestLossReason({ inbound: ['Estamos sem orçamento esse mês'] })[0].key).toBe('sem_orcamento')
    expect(C.suggestLossReason({ inbound: ['Não tenho interesse'] })[0].key).toBe('sem_fit')
  })
  it('"parou de responder" quando a última mensagem foi nossa há mais de 5 dias', () => {
    const r = C.suggestLossReason({ lastOutboundAt: '2026-11-20T10:00:00Z', lastInboundAt: '2026-11-18T10:00:00Z', now })
    expect(r[0]).toMatchObject({ key: 'sem_resposta', why: 'sem resposta do cliente há 11 dias' })
    expect(C.suggestLossReason({ lastOutboundAt: '2026-11-30T10:00:00Z', now })).toEqual([]) // ainda é cedo
    expect(C.suggestLossReason({})).toEqual([])
  })
})

describe('histórico do lead', () => {
  const label = (k) => ({ lead: 'Novo Lead', qual: 'Qualificado', lost: 'Perdido', closed: 'Fechado' })[k] || k
  it('junta etapas, tarefas, notas, ligações, propostas, cobranças, análises e WhatsApp por dia', () => {
    const items = C.buildTimeline({
      events: [
        { kind: 'created', to_stage: 'lead', data: { source: 'cnpj' }, created_at: '2026-11-01T10:00:00Z' },
        { kind: 'stage', from_stage: 'lead', to_stage: 'qual', seconds_in_prev: 3 * 86400, data: {}, created_at: '2026-11-04T10:00:00Z' },
        { kind: 'stage', from_stage: 'qual', to_stage: 'lost', seconds_in_prev: 7200, data: { lost_reason: 'preco', lost_note: 'achou caro' }, created_at: '2026-11-04T12:00:00Z' },
      ],
      tasks: [{ title: 'Ligar', due_date: '2026-11-05', done: true, created_at: '2026-11-02T09:00:00Z' }],
      proposals: [{ title: 'Plano Pro', value: 197, status: 'sent', created_at: '2026-11-03T09:00:00Z' }],
      invoices: [{ description: 'Mensalidade', amount: 197, paid_at: '2026-11-10T09:00:00Z', created_at: '2026-11-09T09:00:00Z' }],
      insights: [{ summary: 'Pediu preço', intent: 'media', next_step: 'Enviar proposta', created_at: '2026-11-03T20:00:00Z' }],
      messages: [
        { direction: 'inbound', content: 'oi', created_at: '2026-11-03T10:00:00Z' },
        { direction: 'outbound', content: 'olá!', created_at: '2026-11-03T10:01:00Z' },
        { direction: 'received', content: 'quanto custa?', created_at: '2026-11-03T10:02:00Z' },
      ],
    }, label)
    expect(items[0].type).toBe('invoice')
    expect(items.find(i => i.title === 'Qualificado → Perdido').detail).toBe('ficou 2 h em Qualificado · motivo: Preço (achou caro)')
    expect(items.find(i => i.title === 'Novo Lead → Qualificado').detail).toBe('ficou 3 dias em Novo Lead')
    expect(items.find(i => i.type === 'message')).toMatchObject({ title: 'WhatsApp · 3 mensagens', detail: '2 do cliente · última: quanto custa?' })
    expect(items.find(i => i.type === 'insight').title).toBe('Análise da conversa · intenção média')
    expect(items.find(i => i.type === 'task')).toMatchObject({ title: 'Tarefa concluída', detail: 'Ligar · prazo 05/11/2026' })
    expect(items.map(i => i.at)).toEqual([...items.map(i => i.at)].sort().reverse())
  })
  it('tempo em cada etapa inclui a etapa atual até agora', () => {
    const t = C.timeInStages([
      { kind: 'created', created_at: '2026-11-01T00:00:00Z' },
      { kind: 'stage', from_stage: 'lead', to_stage: 'qual', seconds_in_prev: 3600, created_at: '2026-11-01T01:00:00Z' },
    ], 'qual', Date.parse('2026-11-01T03:00:00Z'))
    expect(t).toEqual({ lead: 3600, qual: 7200 })
    expect(C.formatDuration(90)).toBe('2 min')
    expect(C.formatDuration(5 * 3600)).toBe('5 h')
    expect(C.formatDuration(86400)).toBe('1 dia')
  })
})
