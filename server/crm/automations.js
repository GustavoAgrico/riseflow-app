// CRM 3.2 — Gatilhos: regras "quando entrar na etapa X → ações".
// O banco enfileira (supabase/crm_automations.sql, a partir de client_events);
// aqui ficam a validação das regras, a API de leitura/escrita e o executor da fila.
const { supabase } = require('../supabaseClient')
const { resolveDueDate } = require('../crmActions')

const NOT_READY = 'Gatilhos ainda não ativados: rode supabase/crm_automations.sql no Supabase.'
const missing = (e) => ['42P01', 'PGRST205', 'PGRST202', '42883'].includes(e?.code)
const httpError = (status, message) => Object.assign(new Error(message), { status })
const raise = (error) => { if (missing(error)) throw httpError(503, NOT_READY); throw error }

const ACTION_TYPES = ['task', 'notify', 'whatsapp', 'tag', 'assign']
const OPT_OUT_TAGS = ['nao-contatar', 'não-contatar', 'nao contatar', 'opt-out', 'optout', 'sair', 'bloqueado']
const WA_PER_HOUR = 30            // teto de mensagens automáticas por conta/hora
const WA_MAX_LATE_MS = 24 * 3600e3 // mensagem com mais de 24 h de atraso não sai

const str = (v, max) => String(v ?? '').trim().slice(0, max)
const int = (v, min, max, dflt) => {
  const n = Math.round(Number(v))
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt
}

function cleanAction(a) {
  const type = String(a?.type || '')
  if (!ACTION_TYPES.includes(type)) throw httpError(400, `Ação desconhecida: ${type || '(vazia)'}.`)
  if (type === 'task') {
    const title = str(a.title, 200)
    if (!title) throw httpError(400, 'A tarefa precisa de um título.')
    return { type, title, due_in_days: int(a.due_in_days, 0, 365, 0) }
  }
  if (type === 'notify') return { type, text: str(a.text, 300) }
  if (type === 'whatsapp') {
    const text = str(a.text, 1000)
    if (!text) throw httpError(400, 'Escreva a mensagem do WhatsApp.')
    return { type, text }
  }
  if (type === 'tag') {
    const tag = str(a.tag, 40)
    if (!tag) throw httpError(400, 'Informe a etiqueta.')
    return { type, tag }
  }
  const to = str(a.to, 80)
  if (!to) throw httpError(400, 'Informe para quem atribuir.')
  return { type, to }
}

// Valida o corpo vindo da tela. Em edição, só os campos enviados mudam.
function cleanAutomation(body = {}, { creating = false } = {}) {
  const out = {}
  if (creating || 'name' in body) {
    out.name = str(body.name, 120)
    if (!out.name) throw httpError(400, 'Dê um nome ao gatilho.')
  }
  if ('active' in body) out.active = !!body.active
  if (creating || 'event' in body) out.event = body.event === 'created' ? 'created' : 'enter_stage'
  if (creating || 'stage' in body) out.stage = str(body.stage, 60) || null
  if (creating || 'scope' in body) out.scope = ['principal', 'extra'].includes(body.scope) ? body.scope : 'any'
  if (creating || 'delay_minutes' in body) out.delay_minutes = int(body.delay_minutes, 0, 525600, 0)
  if ('only_if_still' in body) out.only_if_still = body.only_if_still !== false
  if (creating || 'actions' in body) {
    if (!Array.isArray(body.actions) || !body.actions.length) throw httpError(400, 'Adicione pelo menos uma ação.')
    if (body.actions.length > 6) throw httpError(400, 'No máximo 6 ações por gatilho.')
    out.actions = body.actions.map(cleanAction)
  }
  return out
}

// {nome} {primeiro_nome} {empresa} {negocio} {etapa} {valor} {responsavel}
function buildVars({ client = {}, deal = null, stageLabel = '' }) {
  const name = String(client.name || '').trim()
  const value = Number(deal ? (deal.won_value ?? deal.value) : (client.won_value ?? client.value)) || 0
  return {
    nome: name,
    primeiro_nome: name.split(/\s+/)[0] || '',
    empresa: client.company || '',
    negocio: deal?.title || '',
    etapa: stageLabel,
    valor: value ? value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : '',
    responsavel: (deal?.assigned_to || client.assigned_to || '').trim(),
  }
}
const render = (text, vars) => String(text || '').replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)).replace(/[ \t]{2,}/g, ' ').trim()

// Teto por conta de mensagens automáticas (janela deslizante de 1 h, em memória).
const waSent = new Map()
function waAllowed(userId, now = Date.now()) {
  const list = (waSent.get(userId) || []).filter(t => now - t < 3600e3)
  waSent.set(userId, list)
  return list.length < WA_PER_HOUR
}
function waMark(userId, now = Date.now()) { (waSent.get(userId) || waSent.set(userId, []).get(userId)).push(now) }

const skipped = (reason) => Object.assign(new Error(reason), { skipped: true })

const ACTIONS = {
  async task(ctx, a) {
    const title = render(a.title, ctx.vars) || 'Tarefa do gatilho'
    const { error } = await ctx.db.from('crm_tasks').insert({
      user_id: ctx.userId, client_id: ctx.client.id, title: title.slice(0, 300),
      due_date: resolveDueDate(`+${a.due_in_days || 0}`, ctx.now), done: false,
    })
    if (error) throw error
    return `Tarefa: ${title}`
  },
  async notify(ctx, a) {
    const who = ctx.vars.responsavel
    const base = render(a.text, ctx.vars) || `${ctx.vars.nome}${ctx.vars.negocio ? ` (${ctx.vars.negocio})` : ''} entrou em ${ctx.vars.etapa}.`
    const message = who && !base.includes(who) ? `${base} Responsável: ${who}.` : base
    const title = `⚡ ${ctx.automation.name}`
    const url = `/crm?abrir=${ctx.client.id}`
    const { data } = await ctx.db.from('notifications').insert({ user_id: ctx.userId, type: 'crm_automation', title, message })
      .select('id, created_at').maybeSingle()
    try { ctx.deps.emitToUser(ctx.userId, 'notification', { id: data?.id, type: 'crm_automation', title, message, created_at: data?.created_at || ctx.now.toISOString(), read: false, url }) } catch { /* sem socket */ }
    try { await ctx.deps.sendPush(ctx.userId, { title, body: message, url }) } catch { /* sem push */ }
    return who ? `Aviso para ${who}` : 'Aviso enviado'
  },
  async whatsapp(ctx, a) {
    const tags = (ctx.client.tags || []).map(t => String(t).toLowerCase())
    if (tags.some(t => OPT_OUT_TAGS.includes(t))) throw skipped('Contato marcado para não receber mensagens.')
    if (ctx.deps.canMarket && !(await ctx.deps.canMarket(ctx.userId, { phone: ctx.client.phone, email: ctx.client.email }))) throw skipped('Contato pediu para não receber mensagens (LGPD).')
    if (ctx.lateMs > WA_MAX_LATE_MS) throw skipped('Mais de 24 h de atraso — mensagem não enviada.')
    const raw = String(ctx.client.phone || '').trim()
    const prefixed = /^(tg|fb|ig)[/:]/i.test(raw)
    const jid = prefixed ? raw : raw.replace(/\D/g, '')
    if (!prefixed && jid.length < 10) throw skipped('Contato sem telefone válido.')
    if (!waAllowed(ctx.userId, ctx.now.getTime())) throw skipped(`Limite de ${WA_PER_HOUR} mensagens automáticas por hora atingido.`)
    const text = render(a.text, ctx.vars)
    if (!text) throw skipped('Mensagem vazia depois de preencher as variáveis.')
    await ctx.deps.sendText({ jid, userId: ctx.userId, pushName: ctx.client.name, contact: { name: ctx.client.name } }, text.slice(0, 1000))
    waMark(ctx.userId, ctx.now.getTime())
    return 'Mensagem enviada'
  },
  async tag(ctx, a) {
    const tag = render(a.tag, ctx.vars)
    const tags = ctx.client.tags || []
    if (tags.some(t => String(t).toLowerCase() === tag.toLowerCase())) return `Já tinha "${tag}"`
    const { error } = await ctx.db.from('clients').update({ tags: [...tags, tag] }).eq('id', ctx.client.id).eq('user_id', ctx.userId)
    if (error) throw error
    ctx.client.tags = [...tags, tag]
    return `Etiqueta "${tag}"`
  },
  async assign(ctx, a) {
    const to = render(a.to, ctx.vars)
    const q = ctx.deal
      ? ctx.db.from('deals').update({ assigned_to: to }).eq('id', ctx.deal.id).eq('user_id', ctx.userId)
      : ctx.db.from('clients').update({ assigned_to: to }).eq('id', ctx.client.id).eq('user_id', ctx.userId)
    const { error } = await q
    if (error) throw error
    ctx.vars.responsavel = to
    return `Atribuído a ${to}`
  },
}

function defaultDeps() {
  return {
    db: supabase,
    sendText: (...args) => require('../flowEngine').sendText(...args),
    sendPush: (...args) => require('../pushSender').sendPush(...args),
    emitToUser: (...args) => require('../realtime').emitToUser(...args),
    canMarket: (...args) => require('../lgpd/consent').canMarket(...args),
  }
}

// Executa uma execução já "pega" da fila. Devolve { status, result, error }.
async function executeRun(run, deps = defaultDeps(), now = new Date()) {
  const db = deps.db
  const skip = (error) => ({ status: 'skipped', result: [], error })
  const { data: automation } = await db.from('crm_automations').select('*').eq('id', run.automation_id).maybeSingle()
  if (!automation || !automation.active) return skip('Gatilho desativado ou removido.')
  const { data: client } = await db.from('clients')
    .select('id, user_id, name, phone, company, stage, value, won_value, assigned_to, tags').eq('id', run.client_id).maybeSingle()
  if (!client || client.user_id !== run.user_id) return skip('O contato não existe mais.')
  let deal = null
  if (run.deal_id) {
    const r = await db.from('deals').select('id, user_id, title, stage, value, won_value, assigned_to').eq('id', run.deal_id).maybeSingle()
    deal = r.data
    if (!deal || deal.user_id !== run.user_id) return skip('O negócio não existe mais.')
  }
  const current = deal ? deal.stage : client.stage
  if (automation.delay_minutes > 0 && automation.only_if_still !== false && run.stage && current !== run.stage) {
    return skip('Saiu da etapa antes do prazo — nada a fazer.')
  }

  const { data: stages } = await db.from('pipeline_stages').select('key, label').eq('user_id', run.user_id)
  const stageLabel = (stages || []).find(s => s.key === run.stage)?.label || run.stage || ''
  const ctx = {
    db, deps, now, automation, client, deal, userId: run.user_id,
    vars: buildVars({ client, deal, stageLabel }),
    // Atraso em relação ao horário previsto (criação + espera); run_at muda ao ser pego da fila.
    lateMs: Math.max(0, now.getTime() - new Date(run.created_at || now).getTime() - (automation.delay_minutes || 0) * 60e3),
  }

  const result = []
  for (const action of automation.actions || []) {
    const fn = ACTIONS[action.type]
    if (!fn) { result.push({ type: action.type, ok: false, error: 'Ação desconhecida' }); continue }
    try {
      result.push({ type: action.type, ok: true, info: await fn(ctx, action) })
    } catch (e) {
      result.push({ type: action.type, ok: false, ...(e.skipped ? { skipped: true } : {}), error: String(e?.message || e).slice(0, 300) })
    }
  }
  const failed = result.filter(r => !r.ok && !r.skipped).length
  const okCount = result.filter(r => r.ok).length
  const status = !failed ? (okCount ? 'done' : 'skipped') : (okCount ? 'partial' : 'error')
  const error = result.filter(r => !r.ok).map(r => r.error).join(' · ') || null
  return { status, result, error }
}

// ── Fila ────────────────────────────────────────────────────────────────
let busy = false
async function tick(deps = defaultDeps()) {
  if (busy) return 0
  busy = true
  try {
    const { data: runs, error } = await deps.db.rpc('rf_claim_crm_automation_runs', { p_limit: 20 })
    if (error) { if (!missing(error)) console.warn('[gatilhos] fila:', error.message); return 0 }
    for (const run of runs || []) {
      let out
      try { out = await executeRun(run, deps) } catch (e) { out = { status: 'error', result: [], error: String(e?.message || e).slice(0, 300) } }
      await deps.db.rpc('rf_finish_crm_automation_run', { p_id: run.id, p_status: out.status, p_result: out.result, p_error: out.error })
    }
    return (runs || []).length
  } finally { busy = false }
}

const TICK_MS = 15_000
function start() {
  setTimeout(() => tick().catch(() => {}), 5_000).unref?.()
  setInterval(() => tick().catch(e => console.warn('[gatilhos]', e?.message || e)), TICK_MS).unref?.()
}

// ── API ─────────────────────────────────────────────────────────────────
async function list(userId) {
  const { data, error } = await supabase.from('crm_automations').select('*').eq('user_id', userId).order('created_at', { ascending: true })
  if (error) raise(error)
  return data || []
}
async function create(userId, body) {
  const row = cleanAutomation(body, { creating: true })
  const { data, error } = await supabase.from('crm_automations').insert({ ...row, user_id: userId }).select('*').single()
  if (error) raise(error)
  return data
}
async function update(userId, id, body) {
  const row = cleanAutomation(body)
  if (!Object.keys(row).length) throw httpError(400, 'Nada para alterar.')
  const { data, error } = await supabase.from('crm_automations').update(row).eq('id', id).eq('user_id', userId).select('*').maybeSingle()
  if (error) raise(error)
  if (!data) throw httpError(404, 'Gatilho não encontrado.')
  return data
}
async function remove(userId, id) {
  const { error } = await supabase.from('crm_automations').delete().eq('id', id).eq('user_id', userId)
  if (error) raise(error)
  return { ok: true }
}
async function runs(userId, { automationId = null, limit = 40 } = {}) {
  let q = supabase.from('crm_automation_runs')
    .select('id, automation_id, client_id, deal_id, stage, status, run_at, result, error, created_at, finished_at, client:clients(name), deal:deals(title)')
    .eq('user_id', userId).order('created_at', { ascending: false }).limit(Math.min(100, limit))
  if (automationId) q = q.eq('automation_id', automationId)
  const { data, error } = await q
  if (error) raise(error)
  return data || []
}

module.exports = {
  NOT_READY, ACTION_TYPES, cleanAction, cleanAutomation, buildVars, render, executeRun, tick, start,
  list, create, update, remove, runs, _waSent: waSent,
}
