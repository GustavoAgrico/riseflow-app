// 3.6 — Distribuição de leads por habilidade.
//
// Conversa nova sem responsável (qualquer canal) → escolhe a FILA e a PESSOA:
//   1. Cliente que já tem responsável da equipe volta para a mesma pessoa ("fixo", configurável).
//   2. Fila: a que tem mais palavras-chave presentes na mensagem / campanha / tags do lead
//      (e aceita o canal). Fila sem palavras é a "geral". Empate → menor número de prioridade.
//   3. Pessoa: está na fila, tem TODAS as habilidades exigidas pela fila, está online (se a fila
//      pedir) e abaixo do limite de conversas. Quem tem habilidades citadas pelo lead
//      (ex.: "espanhol") vem primeiro; depois o modo da fila: Rodízio (quem recebeu há mais tempo)
//      ou Menos ocupado (menos conversas ativas). Modo Manual só põe na fila.
//   Ninguém disponível → fica "esperando" e é distribuída quando alguém entrar (ou a cada minuto).
//
// Começa DESLIGADA por conta (routing_settings.enabled). Nada aqui derruba o recebimento.
const { supabase, isConfigured } = require('../supabaseClient')

const SETTINGS_DEFAULTS = { enabled: false, sticky: true, active_hours: 24 }
const MODES = ['Rodízio', 'Menos ocupado', 'Manual']
const CHANNELS = ['whatsapp', 'instagram', 'facebook', 'telegram']
const CLOSED = ['closed', 'resolved', 'done', 'finished', 'encerrada']
const RETRY_MS = 60_000

const MISSING = /lead_assignments|routing_settings|routing_status|queue_id|skills|keywords|only_online|does not exist|schema cache|PGRST20[45]|42P01|42703/i
const isMissing = (e) => MISSING.test(`${e?.code || ''} ${e?.message || ''}`)
const httpError = (status, message) => Object.assign(new Error(message), { status })
const iso = (d = new Date()) => new Date(d).toISOString()

// ── Regras puras ──────────────────────────────────────────────────────────────
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const has = (hay, word) => { const w = norm(word); return !!w && new RegExp(`(^|[^a-z0-9])${esc(w)}([^a-z0-9]|$)`).test(hay) }
const cleanList = (v, max = 20) => [...new Set((Array.isArray(v) ? v : String(v || '').split(','))
  .map(s => String(s).trim().replace(/\s+/g, ' ').slice(0, 40)).filter(Boolean))].slice(0, max)

function channelOf(phone) {
  const p = String(phone || '')
  if (/^ig/.test(p)) return 'instagram'
  if (/^fb/.test(p)) return 'facebook'
  if (/^tg/.test(p)) return 'telegram'
  return 'whatsapp'
}

// Texto que descreve o lead: mensagem + campanha/nicho + tags.
const haystackOf = (lead) => norm([lead.text, lead.campaign, ...(lead.tags || [])].filter(Boolean).join(' \n '))

// → { queue, matched } | null
function matchQueue(queues, lead) {
  const hay = haystackOf(lead)
  const cands = []
  for (const q of queues || []) {
    if (q.enabled === false) continue
    const chans = (q.channels || []).filter(Boolean)
    if (chans.length && !chans.includes(lead.channel)) continue
    const kws = (q.keywords || []).filter(Boolean)
    const matched = kws.filter(k => has(hay, k))
    if (kws.length && !matched.length) continue
    cands.push({ queue: q, matched, score: matched.length })
  }
  cands.sort((a, b) => b.score - a.score || (a.queue.priority ?? 100) - (b.queue.priority ?? 100) || String(a.queue.created_at || '').localeCompare(String(b.queue.created_at || '')))
  return cands[0] ? { queue: cands[0].queue, matched: cands[0].matched } : null
}

// Habilidades da equipe citadas pelo lead (ex.: "atendimento em espanhol" → espanhol).
function leadSkills(members, lead) {
  const hay = haystackOf(lead)
  const all = new Set()
  for (const m of members || []) for (const s of m.skills || []) all.add(s)
  return [...all].filter(s => has(hay, s))
}

const hasSkill = (m, s) => (m.skills || []).some(x => norm(x) === norm(s))

// → { member, reason } | { member: null, why }
function pickMember(queue, members, { load = {}, lastAt = {}, wanted = [] } = {}) {
  if (queue.mode === 'Manual') return { member: null, why: 'manual' }
  const ids = new Set((queue.member_ids || []).map(String))
  const inQueue = (members || []).filter(m => ids.has(String(m.id)))
  if (!inQueue.length) return { member: null, why: 'Fila sem pessoas.' }
  const req = (queue.skills || []).filter(Boolean)
  const skilled = inQueue.filter(m => req.every(s => hasSkill(m, s)))
  if (!skilled.length) return { member: null, why: `Ninguém da fila tem: ${req.join(', ')}.` }
  const online = queue.only_online === false ? skilled : skilled.filter(m => m.status === 'online')
  if (!online.length) return { member: null, why: 'Ninguém da fila está online.' }
  const free = online.filter(m => !(m.conv_limit > 0) || (load[m.name] || 0) < m.conv_limit)
  if (!free.length) return { member: null, why: 'Todos no limite de conversas.' }
  const fit = (m) => wanted.filter(s => hasSkill(m, s)).length
  const last = (m) => (lastAt[m.id] ? new Date(lastAt[m.id]).getTime() : 0)
  const busy = (m) => load[m.name] || 0
  const ranked = [...free].sort((a, b) => fit(b) - fit(a) || (queue.mode === 'Menos ocupado'
    ? busy(a) - busy(b) || last(a) - last(b)
    : last(a) - last(b) || busy(a) - busy(b)) || String(a.name).localeCompare(String(b.name)))
  const m = ranked[0]
  const parts = []
  if (req.length) parts.push(`exige ${req.join(', ')}`)
  if (fit(m)) parts.push(`habilidade: ${wanted.filter(s => hasSkill(m, s)).join(', ')}`)
  parts.push(queue.mode === 'Menos ocupado' ? `menos ocupado (${busy(m)} conversa${busy(m) === 1 ? '' : 's'})` : 'vez no rodízio')
  return { member: m, reason: parts.join(' · ') }
}

// Decisão completa. sticky: membro que já cuida do cliente (ou null).
function decide({ queues, members, load, lastAt, lead, sticky }) {
  if (sticky) {
    const m = (members || []).find(x => x.name === sticky)
    if (m) return { status: 'sticky', queue: null, member: m, matched: [], reason: 'Já é responsável por este cliente.' }
  }
  const hit = matchQueue(queues, lead)
  if (!hit) return { status: 'waiting', queue: null, member: null, matched: [], reason: 'Nenhuma fila aceita este lead.' }
  const wanted = leadSkills(members, lead)
  const p = pickMember(hit.queue, members, { load, lastAt, wanted })
  const why = hit.matched.length ? `Fila ${hit.queue.name} (${hit.matched.join(', ')})` : `Fila ${hit.queue.name}`
  if (p.member) return { status: 'assigned', queue: hit.queue, member: p.member, matched: [...hit.matched, ...wanted.filter(s => hasSkill(p.member, s))], reason: `${why} · ${p.reason}` }
  if (p.why === 'manual') return { status: 'manual', queue: hit.queue, member: null, matched: hit.matched, reason: `${why} · distribuição manual` }
  return { status: 'waiting', queue: hit.queue, member: null, matched: hit.matched, reason: `${why} · ${p.why}` }
}

// ── Banco ─────────────────────────────────────────────────────────────────────
async function getSettings(userId, db = supabase) {
  const { data, error } = await db.from('routing_settings').select('*').eq('user_id', userId).maybeSingle()
  if (error) { if (isMissing(error)) return { ...SETTINGS_DEFAULTS, missing: true }; throw error }
  return { ...SETTINGS_DEFAULTS, ...(data || {}) }
}

async function saveSettings(userId, body = {}) {
  const row = {}
  for (const k of ['enabled', 'sticky']) if (typeof body[k] === 'boolean') row[k] = body[k]
  if (body.active_hours != null) row.active_hours = Math.min(168, Math.max(1, Math.round(Number(body.active_hours) || 24)))
  const { error } = await supabase.from('routing_settings').upsert({ user_id: userId, ...row, updated_at: iso() }, { onConflict: 'user_id' })
  if (error) throw error
  const s = await getSettings(userId)
  if (s.enabled) drain(userId).catch(() => {})
  return s
}

async function context(userId, settings, db = supabase) {
  const since = iso(Date.now() - (settings.active_hours || 24) * 3600_000)
  const [{ data: queues, error: e1 }, { data: members, error: e2 }, { data: convs }, { data: recent }] = await Promise.all([
    db.from('team_queues').select('*').eq('user_id', userId),
    db.from('team_members').select('id, name, status, conv_limit, skills, role').eq('user_id', userId),
    db.from('conversations').select('assigned_to, status').eq('user_id', userId).not('assigned_to', 'is', null).gte('last_message_at', since).limit(5000),
    db.from('lead_assignments').select('member_id, created_at').eq('user_id', userId).not('member_id', 'is', null).order('created_at', { ascending: false }).limit(500),
  ])
  if (e1) throw e1
  if (e2) throw e2
  const load = {}
  for (const c of convs || []) if (!CLOSED.includes(String(c.status || '').toLowerCase())) load[c.assigned_to] = (load[c.assigned_to] || 0) + 1
  const lastAt = {}
  for (const r of recent || []) if (!lastAt[r.member_id]) lastAt[r.member_id] = r.created_at
  return { queues: queues || [], members: members || [], load, lastAt }
}

async function clientOf(userId, phone, db = supabase) {
  if (!phone) return null
  const { data } = await db.from('clients').select('id, assigned_to, tags, source_meta').eq('user_id', userId).eq('phone', phone).limit(1).maybeSingle().then(r => r, () => ({ data: null }))
  return data || null
}

function announce(userId, d, lead) {
  if (d.status !== 'assigned' && d.status !== 'sticky') return
  const title = `🎯 Novo lead para ${d.member.name}`
  const message = `${lead.name || lead.phone || 'Contato'}${d.queue ? ` · fila ${d.queue.name}` : ''}${lead.text ? ` — “${String(lead.text).slice(0, 80)}”` : ''}`
  supabase.from('notifications').insert({ user_id: userId, type: 'lead_assigned', title, message }).then(() => {}, () => {})
  try {
    require('../realtime').emitToUser(userId, 'lead_assigned', {
      memberId: d.member.id, memberName: d.member.name, contactName: lead.name || null, phone: lead.phone || null,
      queueName: d.queue?.name || null, reason: d.reason, text: lead.text ? String(lead.text).slice(0, 160) : null, at: iso(),
    })
  } catch { /* sem socket */ }
}

async function logAssignment(userId, d, lead, extra = {}) {
  await supabase.from('lead_assignments').insert({
    user_id: userId, conversation_id: extra.conversationId || null, client_id: extra.clientId || null,
    contact_phone: lead.phone || null, contact_name: lead.name || null, channel: lead.channel,
    queue_id: d.queue?.id || null, queue_name: d.queue?.name || null,
    member_id: d.member?.id || null, member_name: d.member?.name || null,
    status: d.status, reason: String(d.reason || '').slice(0, 300), matched: d.matched || [],
  }).then(() => {}, (e) => console.warn('[distribuição] histórico:', e?.message ?? e))
}

// Conversa recebida. force: ignora a espera mínima entre tentativas (drain/manual).
async function routeConversation(userId, { conversationId, phone, name, text, channel }, { force = false, settings = null } = {}) {
  const s = settings || await getSettings(userId)
  if (!s.enabled || s.missing) return null
  let conv = null
  if (conversationId) {
    const r = await supabase.from('conversations').select('id, assigned_to, routing_status, routed_at').eq('id', conversationId).eq('user_id', userId).maybeSingle()
    if (r.error) { if (isMissing(r.error)) return null; throw r.error }
    conv = r.data
  } else if (phone) {
    const r = await supabase.from('conversations').select('id, assigned_to, routing_status, routed_at').eq('user_id', userId).eq('contact_phone', phone).maybeSingle()
    if (r.error) { if (isMissing(r.error)) return null; throw r.error }
    conv = r.data
  }
  if (!conv || conv.assigned_to || conv.routing_status === 'manual') return null
  if (!force && conv.routing_status === 'waiting' && conv.routed_at && Date.now() - new Date(conv.routed_at).getTime() < RETRY_MS) return null

  const client = await clientOf(userId, phone)
  const lead = { phone, name, text, channel: channel || channelOf(phone), tags: client?.tags || [], campaign: client?.source_meta?.campaign || null }
  const ctx = await context(userId, s)
  const d = decide({ ...ctx, lead, sticky: s.sticky ? client?.assigned_to : null })

  const patch = { queue_id: d.queue?.id || null, routing_status: d.member ? 'assigned' : d.status, routed_at: iso() }
  if (d.member) patch.assigned_to = d.member.name
  // Só grava se ninguém atribuiu nesse meio-tempo (duas mensagens seguidas, atendente pegou na mão).
  const { data: upd, error } = await supabase.from('conversations').update(patch).eq('id', conv.id).eq('user_id', userId).is('assigned_to', null).select('id')
  if (error) { if (isMissing(error)) return null; throw error }
  if (!upd?.length) return null
  // Lista de espera não repete o mesmo registro a cada tentativa.
  if (d.member || conv.routing_status !== d.status) await logAssignment(userId, d, lead, { conversationId: conv.id, clientId: client?.id })
  if (d.member && client?.id && !client.assigned_to) {
    await supabase.from('clients').update({ assigned_to: d.member.name }).eq('id', client.id).eq('user_id', userId).is('assigned_to', null).then(() => {}, () => {})
  }
  announce(userId, d, lead)
  if (d.member) console.log(`[distribuição] ${lead.channel} → ${d.member.name} (${d.reason})`)
  return d
}

// Lead que chega sem conversa (Lead Ads): define o responsável do cliente.
async function routeLead(userId, { clientId, name, phone, channel, campaign, text }) {
  const s = await getSettings(userId)
  if (!s.enabled || s.missing || !clientId) return null
  const { data: c } = await supabase.from('clients').select('id, assigned_to, tags').eq('id', clientId).eq('user_id', userId).maybeSingle()
  if (!c || c.assigned_to) return null
  const lead = { phone, name, text: text || null, channel: channel || channelOf(phone), tags: c.tags || [], campaign: campaign || null }
  const ctx = await context(userId, s)
  const d = decide({ ...ctx, lead, sticky: null })
  if (d.member) {
    const { data: upd } = await supabase.from('clients').update({ assigned_to: d.member.name }).eq('id', c.id).eq('user_id', userId).is('assigned_to', null).select('id')
    if (!upd?.length) return null
  }
  await logAssignment(userId, d, lead, { clientId: c.id })
  announce(userId, d, lead)
  return d
}

// Distribui quem está esperando (alguém entrou, regra mudou, ou a cada minuto).
const draining = new Set()
async function drain(userId) {
  if (!isConfigured || draining.has(userId)) return 0
  draining.add(userId)
  try {
    const s = await getSettings(userId)
    if (!s.enabled || s.missing) return 0
    const { data, error } = await supabase.from('conversations').select('id, contact_phone, contact_name, last_message')
      .eq('user_id', userId).eq('routing_status', 'waiting').is('assigned_to', null).order('routed_at', { ascending: true }).limit(30)
    if (error) { if (!isMissing(error)) console.warn('[distribuição]', error.message); return 0 }
    let n = 0
    for (const c of data || []) {
      const d = await routeConversation(userId, { conversationId: c.id, phone: c.contact_phone, name: c.contact_name, text: c.last_message }, { force: true, settings: s }).catch(() => null)
      if (d?.member) n++
    }
    return n
  } finally { draining.delete(userId) }
}

async function tick() {
  if (!isConfigured) return
  const { data, error } = await supabase.from('routing_settings').select('user_id').eq('enabled', true).limit(500)
  if (error) return
  for (const r of data || []) await drain(r.user_id).catch(() => {})
}

let timer = null
function start() {
  if (!isConfigured || timer) return
  timer = setInterval(() => tick().catch(() => {}), 60_000)
  if (timer.unref) timer.unref()
}

// Chamado pelo inbox.js para toda mensagem recebida. Nunca lança.
async function onInbound({ userId, conversationId, phone, name, text }) {
  if (!isConfigured || !userId) return null
  try { return await routeConversation(userId, { conversationId, phone, name, text, channel: channelOf(phone) }) }
  catch (e) { if (!isMissing(e)) console.warn('[distribuição]', e?.message ?? e); return null }
}

// ── Tela ──────────────────────────────────────────────────────────────────────
async function summary(userId) {
  const settings = await getSettings(userId)
  if (settings.missing) throw Object.assign(new Error('routing_settings does not exist'), { code: '42P01' })
  const ctx = await context(userId, settings)
  const since = iso(Date.now() - 7 * 864e5)
  const [{ data: recent, error }, { data: week }, { data: waiting }] = await Promise.all([
    supabase.from('lead_assignments').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(40),
    supabase.from('lead_assignments').select('member_id, status').eq('user_id', userId).gte('created_at', since).limit(5000),
    supabase.from('conversations').select('id, contact_phone, contact_name, last_message, last_message_at, queue_id, routing_status')
      .eq('user_id', userId).in('routing_status', ['waiting', 'manual']).is('assigned_to', null).order('last_message_at', { ascending: false }).limit(30),
  ])
  if (error) throw error
  const perMember = {}
  for (const r of week || []) if (r.member_id && r.status !== 'waiting') perMember[r.member_id] = (perMember[r.member_id] || 0) + 1
  return {
    settings,
    queues: ctx.queues.sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100)),
    members: ctx.members.map(m => ({ ...m, skills: m.skills || [], load: ctx.load[m.name] || 0, week: perMember[m.id] || 0, last_assigned_at: ctx.lastAt[m.id] || null })),
    recent: recent || [],
    waiting: waiting || [],
    totalWeek: Object.values(perMember).reduce((a, b) => a + b, 0),
  }
}

async function updateQueue(userId, id, body = {}) {
  const row = {}
  if (body.name !== undefined) { const n = String(body.name || '').trim().slice(0, 60); if (!n) throw httpError(400, 'Dê um nome à fila.'); row.name = n }
  if (body.mode !== undefined) { if (!MODES.includes(body.mode)) throw httpError(400, 'Modo inválido.'); row.mode = body.mode }
  if (body.skills !== undefined) row.skills = cleanList(body.skills)
  if (body.keywords !== undefined) row.keywords = cleanList(body.keywords, 40)
  if (body.channels !== undefined) row.channels = cleanList(body.channels).filter(c => CHANNELS.includes(c))
  if (body.priority !== undefined) row.priority = Math.min(999, Math.max(1, Math.round(Number(body.priority) || 100)))
  for (const k of ['only_online', 'enabled']) if (typeof body[k] === 'boolean') row[k] = body[k]
  if (body.member_ids !== undefined) {
    const { data: ms } = await supabase.from('team_members').select('id').eq('user_id', userId)
    const ok = new Set((ms || []).map(m => String(m.id)))
    row.member_ids = cleanList(body.member_ids, 200).filter(x => ok.has(x))
  }
  const { data, error } = await supabase.from('team_queues').update(row).eq('id', id).eq('user_id', userId).select('*').maybeSingle()
  if (error) throw error
  if (!data) throw httpError(404, 'Fila não encontrada.')
  drain(userId).catch(() => {})
  return data
}

async function updateMemberSkills(userId, memberId, skills) {
  const { data, error } = await supabase.from('team_members').update({ skills: cleanList(skills) }).eq('id', memberId).eq('user_id', userId).select('id, name, skills').maybeSingle()
  if (error) throw error
  if (!data) throw httpError(404, 'Pessoa não encontrada.')
  drain(userId).catch(() => {})
  return data
}

// Teste: para onde iria um lead com esta mensagem/canal (sem gravar nada).
async function simulate(userId, { text, channel = 'whatsapp', campaign = null }) {
  const s = await getSettings(userId)
  const ctx = await context(userId, s)
  const d = decide({ ...ctx, lead: { text, channel: CHANNELS.includes(channel) ? channel : 'whatsapp', campaign, tags: [] }, sticky: null })
  return { status: d.status, queue: d.queue ? { id: d.queue.id, name: d.queue.name } : null, member: d.member ? { id: d.member.id, name: d.member.name } : null, matched: d.matched, reason: d.reason }
}

// Atribuição manual de quem está esperando.
async function assign(userId, conversationId, memberId) {
  const { data: m } = await supabase.from('team_members').select('id, name').eq('id', memberId).eq('user_id', userId).maybeSingle()
  if (!m) throw httpError(404, 'Pessoa não encontrada.')
  const { data: c } = await supabase.from('conversations').select('id, contact_phone, contact_name, last_message, queue_id').eq('id', conversationId).eq('user_id', userId).maybeSingle()
  if (!c) throw httpError(404, 'Conversa não encontrada.')
  const { error } = await supabase.from('conversations').update({ assigned_to: m.name, routing_status: 'assigned', routed_at: iso() }).eq('id', c.id).eq('user_id', userId)
  if (error) throw error
  const { data: q } = c.queue_id ? await supabase.from('team_queues').select('id, name').eq('id', c.queue_id).maybeSingle() : { data: null }
  const d = { status: 'assigned', queue: q || null, member: m, matched: [], reason: 'Atribuído manualmente.' }
  const lead = { phone: c.contact_phone, name: c.contact_name, text: c.last_message, channel: channelOf(c.contact_phone) }
  await logAssignment(userId, d, lead, { conversationId: c.id })
  announce(userId, d, lead)
  return { ok: true, member: m.name }
}

module.exports = {
  SETTINGS_DEFAULTS, MODES, CHANNELS,
  norm, channelOf, matchQueue, leadSkills, pickMember, decide, cleanList,
  getSettings, saveSettings, routeConversation, routeLead, drain, tick, start, onInbound,
  summary, updateQueue, updateMemberSkills, simulate, assign, isMissing,
}
