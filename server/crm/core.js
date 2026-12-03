// CRM — motivo de perda, valor fechado, histórico do lead e duplicados.
// Funções puras (testadas) + acesso ao banco. Tabelas: supabase/crm_core.sql.
const { supabase } = require('../supabaseClient')

const LOSS_REASONS = {
  preco: 'Preço',
  concorrente: 'Fechou com concorrente',
  sem_resposta: 'Parou de responder',
  sem_orcamento: 'Sem orçamento agora',
  timing: 'Não é o momento',
  sem_fit: 'Não precisa / não serve',
  desistiu: 'Desistiu sem motivo claro',
  outro: 'Outro',
}

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const httpError = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra })
const isOut = (d) => ['outbound', 'sent'].includes(d)

// ── Duplicados ──────────────────────────────────────────────────────────────
// Telefone canônico brasileiro: DDD + 8 dígitos (sem 55 e sem o 9 do celular),
// para "(11) 98888-7777", "5511988887777" e "1188887777" darem a mesma chave.
function phoneKey(raw) {
  let d = String(raw || '').replace(/\D/g, '')
  if (!d) return null
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) d = d.slice(2)
  if (d.length === 11 && d[2] === '9') d = d.slice(0, 2) + d.slice(3)
  if (d.length === 10) return d
  return d.length >= 8 ? d : null
}
const emailKey = (e) => { const s = String(e || '').trim().toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : null }
const cnpjKey = (c) => { const d = String(c || '').replace(/\D/g, ''); return d.length === 14 ? d : null }

function duplicateKeys(c = {}) {
  const keys = []
  const p = phoneKey(c.phone); if (p) keys.push(`phone:${p}`)
  const e = emailKey(c.email); if (e) keys.push(`email:${e}`)
  const j = cnpjKey(c.cnpj || c.source_meta?.cnpj); if (j) keys.push(`cnpj:${j}`)
  return keys
}

const KEY_LABEL = { phone: 'mesmo telefone', email: 'mesmo e-mail', cnpj: 'mesmo CNPJ' }

// Clientes que batem com um novo/editado (exceto ele mesmo).
function matchDuplicates(candidate, clients, excludeId = null) {
  const keys = new Set(duplicateKeys(candidate))
  if (!keys.size) return []
  return clients.filter(c => c.id !== excludeId).map(c => {
    const hit = duplicateKeys(c).filter(k => keys.has(k))
    return hit.length ? { ...c, why: hit.map(k => KEY_LABEL[k.split(':')[0]]) } : null
  }).filter(Boolean)
}

// Grupos de prováveis duplicados na base inteira (união por chave em comum).
function duplicateGroups(clients) {
  const parent = new Map(clients.map(c => [c.id, c.id]))
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x) } return x }
  const owner = new Map()
  const reasons = new Map()
  for (const c of clients) {
    for (const k of duplicateKeys(c)) {
      if (owner.has(k)) {
        const a = find(owner.get(k)), b = find(c.id)
        if (a !== b) parent.set(b, a)
        reasons.set(k, true)
      } else owner.set(k, c.id)
    }
  }
  const groups = new Map()
  for (const c of clients) { const r = find(c.id); groups.set(r, [...(groups.get(r) || []), c]) }
  return [...groups.values()].filter(g => g.length > 1).map(g => {
    const counts = {}
    for (const c of g) for (const k of duplicateKeys(c)) counts[k] = (counts[k] || 0) + 1
    const why = [...new Set(Object.entries(counts).filter(([, n]) => n > 1).map(([k]) => KEY_LABEL[k.split(':')[0]]))]
    // Sugere manter o mais completo (mais campos e etiquetas), depois o mais antigo.
    const score = (c) => ['phone', 'email', 'company', 'assigned_to'].filter(f => c[f]).length + (c.tags?.length || 0) + Number(c.value > 0)
    const sorted = [...g].sort((a, b) => score(b) - score(a) || String(a.created_at).localeCompare(String(b.created_at)))
    return { keep: sorted[0].id, why, clients: sorted }
  })
}

// ── Motivo de perda (sugestão pela conversa, sem custo) ─────────────────────
const LOSS_RULES = [
  ['preco', /\b(caro|cara|preco|valor alto|desconto|barato|mais em conta|nao cabe no bolso|muito dinheiro)\b/],
  ['concorrente', /\b(concorrente|outro sistema|outra empresa|ja uso|ja tenho|fechei com|fechamos com|contratei outr|outro fornecedor)\b/],
  ['sem_orcamento', /\b(sem verba|sem orcamento|nao tenho (dinheiro|verba|orcamento)|apertado|sem grana|corte de custos?)\b/],
  ['timing', /\b(agora nao|mais pra frente|mais para frente|ano que vem|proximo (mes|ano)|depois (eu|a gente) (vejo|ve|falo)|momento nao|nao e o momento|vou pensar)\b/],
  ['sem_fit', /\b(nao preciso|nao serve|nao atende|nao e pra mim|nao e para mim|nao faz sentido|sem interesse|nao tenho interesse)\b/],
]

// objections: da memória do cliente; inbound: mensagens do cliente (mais novas primeiro);
// lastInboundAt/lastOutboundAt: para "parou de responder".
function suggestLossReason({ objections = [], inbound = [], lastInboundAt = null, lastOutboundAt = null, now = Date.now() } = {}) {
  const found = new Map()
  const add = (key, why, weight) => {
    const cur = found.get(key)
    if (!cur || cur.weight < weight) found.set(key, { key, label: LOSS_REASONS[key], why, weight })
  }
  for (const o of objections) for (const [key, re] of LOSS_RULES) if (re.test(fold(o))) add(key, `objeção na conversa: "${o}"`, 3)
  for (const m of inbound.slice(0, 15)) for (const [key, re] of LOSS_RULES) if (re.test(fold(m))) add(key, `cliente disse: "${String(m).slice(0, 80)}"`, 2)
  const out = lastOutboundAt ? new Date(lastOutboundAt).getTime() : null
  const inn = lastInboundAt ? new Date(lastInboundAt).getTime() : null
  if (out && (!inn || inn < out) && now - out > 5 * 86400_000) add('sem_resposta', `sem resposta do cliente há ${Math.floor((now - out) / 86400_000)} dias`, 2.5)
  return [...found.values()].sort((a, b) => b.weight - a.weight).slice(0, 3).map(({ weight, ...r }) => r)
}

// ── Histórico (linha do tempo) ──────────────────────────────────────────────
function formatDuration(sec) {
  const s = Math.max(0, Number(sec) || 0)
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min`
  if (s < 86400) return `${Math.round(s / 3600)} h`
  const d = Math.round(s / 86400)
  return `${d} dia${d !== 1 ? 's' : ''}`
}

const brl = (v) => `R$ ${Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}`

// Junta tudo num histórico só (mais novo primeiro). stageLabel(key) → nome da etapa.
function buildTimeline(src, stageLabel = (k) => k) {
  const out = []
  const push = (at, type, title, detail = '', extra = {}) => { if (at) out.push({ at, type, title, detail, ...extra }) }
  for (const e of src.events || []) {
    // Eventos de um negócio adicional levam o nome dele na frente.
    const pre = e.data?.deal ? `«${e.data.title || 'Negócio'}» ` : ''
    const deal = e.data?.deal ? { dealId: e.deal_id || null } : {}
    if (e.kind === 'created') push(e.created_at, 'stage', 'Lead criado', [stageLabel(e.to_stage), e.data?.source ? `origem: ${e.data.source}` : ''].filter(Boolean).join(' · '))
    if (e.kind === 'deal_created') push(e.created_at, 'stage', `Novo negócio: ${e.data?.title || ''}`, [stageLabel(e.to_stage), brl(e.to_value), e.data?.product].filter(Boolean).join(' · '), deal)
    if (e.kind === 'deal_deleted') push(e.created_at, 'stage', `Negócio removido: ${e.data?.title || ''}`, `estava em ${stageLabel(e.from_stage)} · ${brl(e.from_value)}`)
    if (e.kind === 'stage') {
      const extra = e.data?.lost_reason ? ` · motivo: ${LOSS_REASONS[e.data.lost_reason] || e.data.lost_reason}${e.data.lost_note ? ` (${e.data.lost_note})` : ''}`
        : e.data?.won_value != null ? ` · fechado por ${brl(e.data.won_value)}` : ''
      push(e.created_at, 'stage', `${pre}${stageLabel(e.from_stage)} → ${stageLabel(e.to_stage)}`, `ficou ${formatDuration(e.seconds_in_prev)} em ${stageLabel(e.from_stage)}${extra}`, { from: e.from_stage, to: e.to_stage, seconds: e.seconds_in_prev, ...deal })
    }
    if (e.kind === 'value') push(e.created_at, 'value', `${pre}Valor alterado`,[e.from_value != null && Number(e.from_value) !== Number(e.to_value) ? `estimado ${brl(e.from_value)} → ${brl(e.to_value)}` : '', e.data?.won_value != null ? `fechado ${brl(e.data.won_value)}` : ''].filter(Boolean).join(' · '))
    if (e.kind === 'assigned') push(e.created_at, 'assigned', 'Responsável', `${e.data?.from || 'ninguém'} → ${e.data?.to || 'ninguém'}`)
    if (e.kind === 'lost_reason') push(e.created_at, 'stage', 'Motivo de perda', LOSS_REASONS[e.data?.lost_reason] || e.data?.lost_reason || '')
    if (e.kind === 'merged') push(e.created_at, 'merged', 'Duplicados mesclados', (e.data?.merged || []).map(m => m.name).join(', '))
  }
  for (const t of src.tasks || []) push(t.created_at, 'task', t.done ? 'Tarefa concluída' : 'Tarefa', `${t.title}${t.due_date ? ` · prazo ${t.due_date.split('-').reverse().join('/')}` : ''}`, { done: Boolean(t.done) })
  for (const n of src.notes || []) push(n.created_at, 'note', 'Nota', String(n.content || '').slice(0, 240))
  for (const c of src.calls || []) push(c.created_at, 'call', `Ligação ${c.direction === 'inbound' ? 'recebida' : 'feita'}`, [c.outcome, c.duration_sec ? formatDuration(c.duration_sec) : '', c.notes].filter(Boolean).join(' · '))
  for (const c of src.aiCalls || []) push(c.created_at, 'call', 'Ligação por IA', [c.summary, c.score != null ? `nota ${c.score}` : '', c.status].filter(Boolean).join(' · '))
  for (const p of src.proposals || []) push(p.created_at, 'proposal', `Proposta ${({ draft: 'em rascunho', sent: 'enviada', accepted: 'aceita', rejected: 'recusada' })[p.status] || p.status}`, `${p.title} · ${brl(p.value)}`)
  for (const i of src.invoices || []) push(i.paid_at || i.created_at, 'invoice', i.paid_at ? 'Cobrança paga' : 'Cobrança', `${i.description || 'cobrança'} · ${brl(i.amount)}${i.due_date && !i.paid_at ? ` · vence ${i.due_date.split('-').reverse().join('/')}` : ''}`)
  for (const s of src.insights || []) push(s.created_at, 'insight', `Análise da conversa · intenção ${s.intent === 'media' ? 'média' : s.intent}`, [s.summary, s.next_step ? `próximo passo: ${s.next_step}` : ''].filter(Boolean).join(' · '))
  // Mensagens: agrupadas por dia (o detalhe fica no Chat).
  const days = new Map()
  for (const m of src.messages || []) {
    const day = String(m.created_at || '').slice(0, 10)
    if (!day) continue
    const g = days.get(day) || { day, total: 0, fromClient: 0, last: null, lastAt: null }
    g.total++
    if (!isOut(m.direction)) g.fromClient++
    if (!g.lastAt || m.created_at > g.lastAt) { g.lastAt = m.created_at; g.last = m }
    days.set(day, g)
  }
  for (const g of days.values()) {
    push(g.lastAt, 'message', `WhatsApp · ${g.total} mensage${g.total !== 1 ? 'ns' : 'm'}`, `${g.fromClient} do cliente · última: ${String(g.last?.content || '').slice(0, 120)}`)
  }
  return out.sort((a, b) => String(b.at).localeCompare(String(a.at)))
}

// Quanto tempo ficou em cada etapa (soma do histórico + etapa atual até agora).
// Só o negócio principal (eventos de negócios adicionais têm data.deal).
function timeInStages(events = [], currentStage, now = Date.now()) {
  const totals = {}
  const ordered = [...events].filter(e => (e.kind === 'created' || e.kind === 'stage') && !e.data?.deal && !e.deal_id).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
  for (const e of ordered) if (e.kind === 'stage' && e.from_stage) totals[e.from_stage] = (totals[e.from_stage] || 0) + (Number(e.seconds_in_prev) || 0)
  const last = ordered.at(-1)
  if (last && currentStage) totals[currentStage] = (totals[currentStage] || 0) + Math.max(0, Math.round((now - new Date(last.created_at).getTime()) / 1000))
  return totals
}

// ── Banco ───────────────────────────────────────────────────────────────────
function missing(error) { return ['42P01', 'PGRST205', 'PGRST202', '42883'].includes(String(error?.code || '')) || /does not exist|schema cache|could not find the function/i.test(error?.message || '') }

async function allClients(userId) {
  const { data, error } = await supabase.from('clients').select('id, name, phone, email, company, stage, value, tags, assigned_to, source_meta, created_at').eq('user_id', userId).limit(20000)
  if (error) throw error
  return data || []
}

async function checkDuplicates(userId, candidate, excludeId = null) {
  return matchDuplicates(candidate, await allClients(userId), excludeId).slice(0, 5)
}

async function findGroups(userId) {
  return duplicateGroups(await allClients(userId)).slice(0, 100)
}

async function merge(userId, keepId, otherIds) {
  const others = [...new Set((otherIds || []).map(String))].filter(id => id !== keepId).slice(0, 20)
  if (!keepId || !others.length) throw httpError(400, 'Escolha o cliente que fica e pelo menos um duplicado.')
  const { data, error } = await supabase.rpc('rf_merge_clients', { p_user: userId, p_keep: keepId, p_others: others })
  if (error) {
    if (missing(error)) throw httpError(503, 'Mesclar indisponível: rode a migração supabase/crm_core.sql.')
    throw httpError(400, error.message)
  }
  return data
}

async function getClient(userId, id) {
  const { data, error } = await supabase.from('clients').select('*').eq('id', id).eq('user_id', userId).maybeSingle()
  if (error) throw error
  if (!data) throw httpError(404, 'Cliente não encontrado.')
  return data
}

const phoneDigits = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.length === 10 || d.length === 11 ? `55${d}` : d }
const safe = (p) => p.then(r => (r.error ? [] : r.data || [])).catch(() => [])

async function timeline(userId, id, stageLabel) {
  const c = await getClient(userId, id)
  const phone = phoneDigits(c.phone)
  const [events, tasks, notes, calls, aiCalls, proposals, invoices, insights, messages] = await Promise.all([
    safe(supabase.from('client_events').select('*').eq('client_id', id).eq('user_id', userId).order('created_at', { ascending: false }).limit(200)),
    safe(supabase.from('crm_tasks').select('title, due_date, done, created_at').eq('user_id', userId).eq('client_id', id).limit(100)),
    safe(supabase.from('notes').select('content, created_at').eq('user_id', userId).eq('contact_id', String(id)).limit(100)),
    safe(supabase.from('calls').select('direction, outcome, duration_sec, notes, created_at').eq('user_id', userId).eq('client_id', id).limit(100)),
    safe(supabase.from('ai_calls').select('status, summary, score, created_at').eq('user_id', userId).eq('client_id', id).limit(50)),
    safe(supabase.from('proposals').select('title, value, status, created_at').eq('user_id', userId).eq('client_id', id).limit(50)),
    safe(supabase.from('invoices').select('description, amount, due_date, paid_at, created_at').eq('user_id', userId).eq('client_id', id).limit(100)),
    phone ? safe(supabase.from('conversation_insights').select('summary, intent, sentiment, next_step, created_at').eq('user_id', userId).eq('contact_phone', phone).limit(20)) : [],
    phone ? safe(supabase.from('messages').select('content, direction, created_at').eq('user_id', userId).eq('contact_phone', phone).order('created_at', { ascending: false }).limit(300)) : [],
  ])
  return {
    items: buildTimeline({ events, tasks, notes, calls, aiCalls, proposals, invoices, insights, messages }, stageLabel).slice(0, 150),
    stageTime: timeInStages(events, c.stage),
    hasHistory: events.length > 0,
    // Ficha 360°: saúde do relacionamento + resumo (server/crm/client360.js).
    ...require('./client360').overview({ client: c, events, tasks, calls, aiCalls, proposals, invoices, insights, messages }),
  }
}

async function lossSuggestion(userId, id) {
  const c = await getClient(userId, id)
  const phone = phoneDigits(c.phone)
  if (!phone) return []
  const [ins, msgs] = await Promise.all([
    safe(supabase.from('conversation_insights').select('objections').eq('user_id', userId).eq('contact_phone', phone).order('created_at', { ascending: false }).limit(3)),
    safe(supabase.from('messages').select('content, direction, created_at').eq('user_id', userId).eq('contact_phone', phone).order('created_at', { ascending: false }).limit(40)),
  ])
  const inbound = msgs.filter(m => !isOut(m.direction))
  const outbound = msgs.filter(m => isOut(m.direction))
  return suggestLossReason({
    objections: ins.flatMap(i => (Array.isArray(i.objections) ? i.objections : [])),
    inbound: inbound.map(m => m.content),
    lastInboundAt: inbound[0]?.created_at || null,
    lastOutboundAt: outbound[0]?.created_at || null,
  })
}

// Valor fechado sugerido: proposta aceita do cliente (a mais recente).
async function closeSuggestion(userId, id) {
  const c = await getClient(userId, id)
  const accepted = await safe(supabase.from('proposals').select('title, value, created_at').eq('user_id', userId).eq('client_id', id).eq('status', 'accepted').order('created_at', { ascending: false }).limit(1))
  if (accepted[0]) return { value: Number(accepted[0].value) || null, why: `proposta aceita "${accepted[0].title}"` }
  return { value: Number(c.value) || null, why: c.value ? 'valor estimado do negócio' : null }
}

module.exports = {
  LOSS_REASONS, phoneKey, duplicateKeys, matchDuplicates, duplicateGroups, suggestLossReason, formatDuration, buildTimeline, timeInStages,
  checkDuplicates, findGroups, merge, timeline, lossSuggestion, closeSuggestion, httpError,
}
