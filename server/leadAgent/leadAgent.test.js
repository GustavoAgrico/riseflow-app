import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const PB = require('./playbooks')
const A = require('./agent')

const S = { ...A.DEFAULTS, enabled: true, business_name: 'Clínica Sorriso' }
const clinica = PB.getPlaybook('clinica')
const H = 3600 * 1000
// Terça, 14h em Brasília (17h UTC).
const NOW = new Date('2026-12-01T17:00:00Z')
const ago = (h) => new Date(NOW.getTime() - h * H).toISOString()

describe('roteiros por nicho', () => {
  it('todo roteiro tem critérios válidos, perguntas e pesos que somam 100', () => {
    for (const p of PB.PLAYBOOKS) {
      expect(p.criteria.reduce((s, c) => s + c.weight, 0)).toBe(100)
      expect(p.criteria.some(c => c.required)).toBe(true)
      expect(p.criteria.every(c => c.question.endsWith('?') || c.question.endsWith(')'))).toBe(true)
      expect(new Set(p.criteria.map(c => c.key)).size).toBe(p.criteria.length)
    }
  })
  it('sugere o roteiro pelo nicho escrito pelo dono', () => {
    expect(PB.suggestPlaybook('Clínica odontológica')?.id).toBe('clinica')
    expect(PB.suggestPlaybook('Studio de Pilates')?.id).toBe('academia')
    expect(PB.suggestPlaybook('Oficina mecânica')?.id).toBe('automotivo')
    expect(PB.suggestPlaybook('')).toBeNull()
  })
})

describe('qualificação', () => {
  it('clínica: procedimento + quando = qualificado; guarda o trecho respondido', () => {
    const a = PB.evaluate({}, 'Oi, queria fazer um clareamento', clinica, { intentScore: 20 })
    expect(a.qualified).toBe(false)
    expect(a.answers.procedimento.value).toBe('clareamento')
    expect(a.missing).toContain('prazo')
    const b = PB.evaluate(a.answers, 'Pode ser sábado de manhã? Vai ser no pix', clinica, { intentScore: 20 })
    expect(b.found).toEqual(['prazo', 'pagamento'])
    expect(b.score).toBe(85)
    expect(b.qualified).toBe(true)
  })
  it('sem a resposta obrigatória não qualifica, mesmo com intenção alta', () => {
    const r = PB.evaluate({}, 'Quanto custa? Quero fechar hoje, aceita pix?', clinica, { intentScore: 90 })
    expect(r.answers.procedimento).toBeUndefined()
    expect(r.qualified).toBe(false)
  })
  it('recusa e palavras de fora do perfil desqualificam', () => {
    expect(PB.evaluate({}, 'Já marquei com outra clínica, obrigado', clinica).disqualified).toMatch(/outro/)
    expect(PB.evaluate({}, 'Sou de Curitiba, vocês atendem?', clinica, { extraDisqualify: 'curitiba, atacado' }).disqualified).toMatch(/curitiba/)
  })
  it('imobiliária exige tipo, região e orçamento', () => {
    const imob = PB.getPlaybook('imobiliaria')
    const r = PB.evaluate({}, 'Procuro apartamento 2 quartos para comprar no centro, até R$ 300 mil com FGTS', imob, { intentScore: 30 })
    expect(Object.keys(r.answers).sort()).toEqual(['orcamento', 'regiao', 'tipo'])
    expect(r.qualified).toBe(true)
  })
  it('mensagem usa o primeiro nome e a próxima pergunta obrigatória; sem nome não fica estranha', () => {
    const lead = { contact_name: 'ana paula', answers: { procedimento: { value: 'implante' } } }
    const text = PB.render(PB.DEFAULT_FOLLOWUPS[0].text, PB.varsFor(lead, clinica, S))
    expect(text).toBe('Oi Ana! Passando para saber se ficou alguma dúvida. Qual o melhor dia e período para você vir? (manhã, tarde ou noite)')
    expect(PB.render('{nome}, conseguiu ver?', PB.varsFor({ contact_name: '5543999', answers: {} }, clinica, S))).toBe('Conseguiu ver?')
    expect(PB.render(PB.DEFAULT_REENGAGE, PB.varsFor(lead, clinica, S))).toMatch(/da Clínica Sorriso\. Faz um tempo que conversamos sobre implante\./)
  })
})

describe('decisão do follow-up', () => {
  const lead = (x = {}) => ({ id: 'l1', contact_phone: '5543999990000', contact_name: 'Ana', status: 'qualifying', answers: { procedimento: { value: 'limpeza' } }, followup_step: 0, ...x })
  it('só depois do silêncio do lead após NOSSA mensagem, na ordem da sequência', () => {
    expect(A.decide(lead(), { out: true, at: ago(10) }, S, clinica, NOW).type).toBe('none')
    const d1 = A.decide(lead(), { out: true, at: ago(25) }, S, clinica, NOW)
    expect(d1).toMatchObject({ type: 'followup', step: 0 })
    expect(d1.text).toMatch(/^Oi Ana!.*Qual o melhor dia/)
    expect(A.decide(lead({ followup_step: 1 }), { out: true, at: ago(49) }, S, clinica, NOW)).toMatchObject({ type: 'followup', step: 1 })
    expect(A.decide(lead({ followup_step: 3 }), { out: true, at: ago(80) }, S, clinica, NOW).type).toBe('cold')
  })
  it('não manda "ficou alguma dúvida?" atrasado: conversa velha esfria', () => {
    expect(A.decide(lead(), { out: true, at: ago(24 * 10) }, S, clinica, NOW).type).toBe('cold')
  })
  it('lead esperando a equipe: só alerta, uma vez por mensagem, e nunca manda follow-up', () => {
    expect(A.decide(lead(), { out: false, at: ago(1) }, S, clinica, NOW)).toEqual({ type: 'alert', minutes: 60 })
    expect(A.decide(lead({ alerted_at: ago(0.5) }), { out: false, at: ago(1) }, S, clinica, NOW).type).toBe('none')
    expect(A.decide(lead(), { out: false, at: ago(0.2) }, S, clinica, NOW).type).toBe('none')
  })
  it('pausado, desqualificado ou Instagram fora da janela de 24 h não recebem', () => {
    expect(A.decide(lead({ paused: true }), { out: true, at: ago(25) }, S, clinica, NOW).type).toBe('none')
    expect(A.decide(lead({ status: 'disqualified' }), { out: true, at: ago(25) }, S, clinica, NOW).type).toBe('none')
    const ig = A.decide(lead({ contact_phone: 'ig123', last_inbound_at: ago(30) }), { out: true, at: ago(25) }, S, clinica, NOW)
    expect(ig.type).toBe('cold')
    expect(A.decide(lead({ contact_phone: 'ig123', last_inbound_at: ago(26) }), { out: true, at: ago(25) }, { ...S, followups: [{ after_hours: 2, text: 'x' }] }, clinica, NOW).type).toBe('cold')
    expect(A.decide(lead({ contact_phone: 'ig123', last_inbound_at: ago(3) }), { out: true, at: ago(2.5) }, { ...S, followups: [{ after_hours: 2, text: 'Oi {nome}' }] }, clinica, NOW)).toMatchObject({ type: 'followup', text: 'Oi Ana' })
  })
  it('reativação: esfriou há mais que o prazo, uma vez a cada 90 dias', () => {
    const cold = lead({ status: 'cold', followup_step: 99 })
    expect(A.decide(cold, { out: true, at: ago(24 * 20) }, S, clinica, NOW).type).toBe('none')
    expect(A.decide(cold, { out: true, at: ago(24 * 31) }, S, clinica, NOW)).toMatchObject({ type: 'reengage' })
    expect(A.decide({ ...cold, reengaged_at: ago(24 * 40) }, { out: true, at: ago(24 * 31) }, S, clinica, NOW).type).toBe('none')
    expect(A.decide(cold, { out: true, at: ago(24 * 31) }, { ...S, reengage_enabled: false }, clinica, NOW).type).toBe('none')
  })
})

describe('horário, configurações e métrica semanal', () => {
  it('horário comercial em Brasília, dias escolhidos', () => {
    expect(A.inBusinessHours(S, NOW)).toBe(true) // terça 14h
    expect(A.inBusinessHours(S, new Date('2026-12-01T23:30:00Z'))).toBe(false) // terça 20h30
    expect(A.inBusinessHours(S, new Date('2026-12-06T15:00:00Z'))).toBe(false) // domingo
  })
  it('valida as configurações', () => {
    expect(A.cleanSettings({ mode: 'auto', niche: 'clinica', max_per_hour: 999, weekly_goal: '15', enabled: true })).toEqual({ mode: 'auto', niche: 'clinica', max_per_hour: 60, weekly_goal: 15, enabled: true })
    expect(A.cleanSettings({ niche: 'inexistente', mode: 'x' })).toEqual({})
    expect(() => A.cleanSettings({ hours_start: 18, hours_end: 9 })).toThrow(/depois do início/)
    expect(() => A.cleanSettings({ followups: [{ after_hours: 24, text: '' }] })).toThrow(/sem mensagem/)
    expect(A.cleanSettings({ followups: [{ after_hours: '48', text: ' Oi ' }] }).followups).toEqual([{ after_hours: 48, text: 'Oi' }])
  })
  it('qualificados por semana começam na segunda 00:00 de Brasília', () => {
    expect(A.weekStart(NOW).toISOString()).toBe('2026-11-30T03:00:00.000Z')
    const weeks = A.weeklySeries(['2026-11-30T03:00:00Z', '2026-12-01T10:00:00Z', '2026-11-30T02:59:00Z', '2026-11-20T12:00:00Z'], 3, NOW)
    expect(weeks.map(w => w.qualified)).toEqual([1, 1, 2])
  })
})
