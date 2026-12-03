import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const o = require('./outreach')

const S = { ...o.SETTINGS_DEFAULTS }
// Brasília = UTC−3: 2026-12-02 (quarta) 12:00 local = 15:00Z
const WED_NOON = new Date('2026-12-02T15:00:00Z')

describe('janela e regras', () => {
  it('horário comercial de Brasília e dias úteis', () => {
    expect(o.inWindow(WED_NOON, S)).toBe(true)
    expect(o.inWindow(new Date('2026-12-02T11:30:00Z'), S)).toBe(false) // 8h30 local
    expect(o.inWindow(new Date('2026-12-02T21:00:00Z'), S)).toBe(false) // 18h local
    expect(o.inWindow(new Date('2026-12-05T15:00:00Z'), S)).toBe(false) // sábado
    expect(o.inWindow(new Date('2026-12-05T15:00:00Z'), { ...S, weekdays_only: false })).toBe(true)
  })
  it('início do dia em Brasília', () => {
    expect(o.dayStart(new Date('2026-12-03T01:00:00Z')).toISOString()).toBe('2026-12-02T03:00:00.000Z') // 22h do dia 2 local
  })
  it('limpa as regras (limites e horário coerente)', () => {
    expect(o.cleanSettings({ daily_limit: 500, min_gap_minutes: 0, followup_days: -1, start_hour: 20, end_hour: 8, paused: 1 }))
      .toEqual({ daily_limit: 60, min_gap_minutes: 2, followup_days: 0, start_hour: 20, end_hour: 21, paused: true })
  })
})

describe('mensagens', () => {
  it('modelo com variáveis; variável vazia some com a pontuação', () => {
    const lead = { name: 'Clínica Sorriso Ltda', city: 'Londrina', category: 'Odontologia' }
    expect(o.fillTemplate('Oi{, nome_curto}! Vi vocês em {cidade} ({segmento}).', lead)).toBe('Oi, Clínica Sorriso! Vi vocês em Londrina (odontologia).')
    expect(o.fillTemplate('Oi{, nome_curto}! Tudo bem?', {})).toBe('Oi! Tudo bem?')
  })
  it('abertura padrão usa a oferta quando existe', () => {
    expect(o.defaultOpening({ name: 'Acme', city: 'Campinas' }, { offer: 'tráfego pago' })).toMatch(/Acme aí em Campinas .*tráfego pago/)
    expect(o.defaultOpening({ name: 'Acme' }, {})).toMatch(/^Oi, tudo bem\? Vi a Acme e queria/)
  })
})

describe('quem pode ser abordado', () => {
  const base = { name: 'Acme', phone: '(11) 98765-4321', status: 'novo' }
  it('ok com telefone válido', () => {
    expect(o.eligibility(base, {})).toEqual({ ok: true, phone: '5511987654321' })
  })
  it('bloqueia sem telefone, sem WhatsApp, excluído, opt-out, LGPD, repetido e quem já conversa', () => {
    expect(o.eligibility({ name: 'x' }).reason).toBe('sem telefone')
    expect(o.eligibility({ ...base, has_whatsapp: false }).reason).toBe('número sem WhatsApp')
    expect(o.eligibility(base, { excluded: new Map([['phone:5511987654321', 'opt_out']]) }).reason).toBe('pediu para sair')
    expect(o.eligibility(base, { excluded: new Map([['phone:5511987654321', 'descartado']]) }).reason).toBe('na lista de exclusão')
    expect(o.eligibility(base, { optedOut: new Set(['5511987654321']) }).reason).toMatch(/LGPD/)
    expect(o.eligibility(base, { contacted: new Map([['5511987654321', 'aprovado']]) }).reason).toMatch(/na fila/)
    expect(o.eligibility(base, { contacted: new Map([['5511987654321', 'enviado']]) }).reason).toMatch(/30 dias/)
    expect(o.eligibility(base, { conversations: new Set(['5511987654321']) }).reason).toMatch(/já conversa/)
  })
})

describe('motor de envio (uma conta)', () => {
  const row = (id, extra = {}) => ({ id, phone: '5511987654321', message: 'Oi', step: 1, ...extra })
  const mk = (over = {}) => {
    const log = []
    return {
      log,
      deps: {
        now: WED_NOON, sentToday: async () => 0, lastSentAt: async () => null,
        claim: async (r) => { log.push(['claim', r.id]); return true },
        isBlocked: async () => null,
        send: async (r) => { log.push(['send', r.id]) },
        finish: async (r, p) => { log.push(['finish', r.id, p.status, p.reason || null]) },
        ...over,
      },
    }
  }
  it('envia só 1 por vez e marca como enviado', async () => {
    const { deps, log } = mk()
    expect(await o.processUser('u', S, [row('a'), row('b')], deps)).toEqual({ sent: 'a' })
    expect(log.filter(l => l[0] === 'send')).toEqual([['send', 'a']])
    expect(log.at(-1)).toEqual(['finish', 'a', 'enviado', null])
  })
  it('respeita pausa, horário, limite do dia e intervalo', async () => {
    expect((await o.processUser('u', { ...S, paused: true }, [row('a')], mk().deps)).skipped).toBe('pausado')
    expect((await o.processUser('u', S, [row('a')], mk({ now: new Date('2026-12-05T15:00:00Z') }).deps)).skipped).toBe('fora do horário')
    expect((await o.processUser('u', S, [row('a')], mk({ sentToday: async () => 20 }).deps)).skipped).toBe('limite do dia')
    expect((await o.processUser('u', S, [row('a')], mk({ lastSentAt: async () => new Date(WED_NOON.getTime() - 60_000).toISOString() }).deps)).skipped).toBe('intervalo')
  })
  it('bloqueado na conferência final não envia e passa para o próximo', async () => {
    const { deps, log } = mk({ isBlocked: async (r) => (r.id === 'a' ? 'pediu para sair' : null) })
    expect(await o.processUser('u', S, [row('a'), row('b')], deps)).toEqual({ sent: 'b' })
    expect(log).toContainEqual(['finish', 'a', 'bloqueado', 'pediu para sair'])
  })
  it('WhatsApp desconectado volta para a fila; outro erro vira falha', async () => {
    const off = mk({ send: async () => { throw Object.assign(new Error('x'), { response: { status: 409, data: { error: 'WhatsApp não conectado' } } }) } })
    expect(await o.processUser('u', S, [row('a')], off.deps)).toEqual({ skipped: 'desconectado' })
    expect(off.log.at(-1)).toEqual(['finish', 'a', 'aprovado', 'WhatsApp desconectado — envia quando reconectar'])
    const bad = mk({ send: async () => { throw new Error('número inválido') } })
    expect(await o.processUser('u', S, [row('a')], bad.deps)).toEqual({ failed: 'a' })
    expect(bad.log.at(-1)).toEqual(['finish', 'a', 'falhou', 'número inválido'])
  })
  it('outro processo já pegou a mensagem → não envia em dobro', async () => {
    const { deps, log } = mk({ claim: async () => false })
    expect((await o.processUser('u', S, [row('a')], deps)).skipped).toBe('nada liberado')
    expect(log.some(l => l[0] === 'send')).toBe(false)
  })
})
