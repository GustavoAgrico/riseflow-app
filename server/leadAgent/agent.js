// Agente de Qualificação e Follow-up (tela /agente-leads, rotas /api/lead-agent).
//
//  1. QUALIFICA: toda mensagem recebida (server/inbox.js) é lida contra o roteiro do nicho
//     (playbooks.js). Respondeu o que precisa (ex.: procedimento + quando) → "qualificado":
//     etiqueta, avanço de etapa no CRM e aviso para a equipe. Métrica: qualificados por semana.
//  2. FOLLOW-UP: quem parou de responder depois da NOSSA última mensagem recebe a sequência
//     do roteiro (1 dia, +2, +4), já com a próxima pergunta que falta. Lead que respondeu
//     volta a ser atendido; a sequência recomeça só se ele sumir de novo.
//  3. REATIVAÇÃO: quem esfriou há N dias recebe UMA mensagem de retomada (limite por dia).
//  4. ALERTA: lead esperando resposta da equipe há X minutos → aviso (não é o agente que responde).
//
// Travas: desligado por padrão; modo "aprovar antes" por padrão; só em horário comercial;
// limite por hora; etiqueta nao-contatar e recusa ("não tenho interesse") param tudo;
// Instagram/Messenger fora da janela de 24 h da Meta não recebem; pendência expira em 48 h.
const { supabase, isConfigured } = require('../supabaseClient')
const { emitToUser } = require('../realtime')
const { scoreMessage } = require('../sales/intent')
const PB = require('./playbooks')

const OPT_OUT_TAGS = ['nao-contatar', 'não-contatar', 'nao contatar', 'opt-out', 'optout', 'sair', 'bloqueado']
const DEFAULTS = {
  enabled: false, niche: 'padrao', mode: 'approve', business_name: '', min_score: 60,
  followups: null, reengage_enabled: true, reengage_after_days: 30, reengage_per_day: 15,
  max_per_hour: 20, hours_start: 8, hours_end: 20, weekdays: [1, 2, 3, 4, 5, 6],
  weekly_goal: 10, alert_minutes: 30, auto_stage: true, extra_disqualify: '',
}
const TZ_OFFSET_H = -3 // America/Sao_Paulo (sem horário de verão desde 2019)
const PENDING_TTL_MS = 48 * 3600 * 1000
const META_WINDOW_MS = 24 * 3600 * 1000
const FOLLOWUP_GRACE_H = 72 // passou disso do prazo do passo: não manda "ficou alguma dúvida?" atrasado
const COLD_AFTER_LAST_H = 72

const now = () => new Date()
const iso = (d) => new Date(d).toISOString()
const httpError = (status, message) => Object.assign(new Error(message), { status })
const isMissing = (error) => /42P01|PGRST205|does not exist|schema cache/i.test(`${error?.code || ''} ${error?.message || ''}`)
const isOut = (d) => ['outbound', 'sent', 'out'].includes(String(d || '').toLowerCase())
const isMeta = (phone) => /^(fb|ig)\d/.test(String(phone || ''))

// ── Configurações ───────────────────────────────────────────────────────
function cleanSettings(patch = {}) {
  const out = {}
  const int = (v, lo, hi) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : undefined)
  if (typeof patch.enabled === 'boolean') out.enabled = patch.enabled
  if (typeof patch.niche === 'string' && PB.PLAYBOOKS.some(p => p.id === patch.niche)) out.niche = patch.niche
  if (['approve', 'auto'].includes(patch.mode)) out.mode = patch.mode
  if (typeof patch.business_name === 'string') out.business_name = patch.business_name.trim().slice(0, 80)
  if (typeof patch.extra_disqualify === 'string') out.extra_disqualify = patch.extra_disqualify.slice(0, 300)
  for (const k of ['reengage_enabled', 'auto_stage']) if (typeof patch[k] === 'boolean') out[k] = patch[k]
  const ints = { min_score: [30, 100], reengage_after_days: [7, 365], reengage_per_day: [0, 100], max_per_hour: [1, 60], hours_start: [0, 23], hours_end: [1, 24], weekly_goal: [1, 1000], alert_minutes: [5, 1440] }
  for (const [k, [lo, hi]] of Object.entries(ints)) { const v = int(patch[k], lo, hi); if (v !== undefined && patch[k] !== undefined && patch[k] !== null && patch[k] !== '') out[k] = v }
  if (out.hours_start != null && out.hours_end != null && out.hours_end <= out.hours_start) throw httpError(400, 'O horário de fim precisa ser depois do início.')
  if (Array.isArray(patch.weekdays)) out.weekdays = [...new Set(patch.weekdays.map(Number).filter(d => d >= 0 && d <= 6))].sort()
  if (patch.followups === null) out.followups = null
  else if (Array.isArray(patch.followups)) {
    if (patch.followups.length > 5) throw httpError(400, 'No máximo 5 follow-ups.')
    out.followups = patch.followups.map((f, i) => {
      const text = String(f?.text || '').trim().slice(0, 600)
      const h = int(f?.after_hours, 1, 24 * 30)
      if (!text) throw httpError(400, `O follow-up ${i + 1} está sem mensagem.`)
      if (!h) throw httpError(400, `O follow-up ${i + 1} está sem prazo.`)
      return { after_hours: h, text }
    })
  }
  if (typeof patch.reengage === 'string') out.reengage = patch.reengage.trim().slice(0, 600) || null
  return out
}

const settingsCache = new Map()
async function getSettings(userId, db = supabase) {
  const hit = settingsCache.get(userId)
  if (hit && Date.now() - hit.at < 60_000) return hit.value
  const { data, error } = await db.from('lead_agent_settings').select('*').eq('user_id', userId).maybeSingle()
  if (error) { if (isMissing(error)) throw Object.assign(new Error('missing'), { missing: true }); throw error }
  const value = { ...DEFAULTS, ...(data || {}) }
  // Sem nome próprio neste agente, usa o que a conta informou na Prospecção.
  if (!value.business_name) {
    try {
      const { data: p } = await db.from('prospecting_profiles').select('profile').eq('user_id', userId).maybeSingle()
      value.business_name = String(p?.profile?.company || '').slice(0, 80)
    } catch { /* sem perfil de prospecção */ }
  }
  settingsCache.set(userId, { at: Date.now(), value })
  return value
}

async function saveSettings(userId, patch) {
  const row = cleanSettings(patch)
  const cur = await getSettings(userId)
  if ((row.hours_end ?? cur.hours_end) <= (row.hours_start ?? cur.hours_start)) throw httpError(400, 'O horário de fim precisa ser depois do início.')
  const { error } = await supabase.from('lead_agent_settings').upsert({ user_id: userId, ...row, updated_at: iso(now()) }, { onConflict: 'user_id' })
  if (error) { if (isMissing(error)) throw Object.assign(new Error('missing'), { missing: true }); throw error }
  settingsCache.delete(userId)
  return getSettings(userId)
}

const followupsOf = (s, playbook) => (Array.isArray(s.followups) && s.followups.length ? s.followups : playbook.followups)
const reengageOf = (s, playbook) => s.reengage || playbook.reengage

// ── Relógio local ───────────────────────────────────────────────────────
function localClock(d = now()) {
  const local = new Date(new Date(d).getTime() + TZ_OFFSET_H * 3600 * 1000)
  return { hour: local.getUTCHours(), weekday: local.getUTCDay() }
}
function inBusinessHours(s, d = now()) {
  const { hour, weekday } = localClock(d)
  return (s.weekdays || DEFAULTS.weekdays).includes(weekday) && hour >= s.hours_start && hour < s.hours_end
}
// Segunda-feira 00:00 (horário de Brasília) da semana de d, em UTC.
function weekStart(d = now()) {
  const local = new Date(new Date(d).getTime() + TZ_OFFSET_H * 3600 * 1000)
  const day = (local.getUTCDay() + 6) % 7 // seg = 0
  const start = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - day)
  return new Date(start - TZ_OFFSET_H * 3600 * 1000)
}

// ── Decisão (pura): o que fazer com um lead agora ───────────────────────
// lead: linha de lead_qualifications · last: { out: bool, at } · lastInboundAt: ISO
function decide(lead, last, s, playbook, d = now()) {
  if (!last || lead.status === 'disqualified') return { type: 'none' }
  const t = new Date(d).getTime()
  const ageMin = (t - new Date(last.at).getTime()) / 60000
  if (!last.out) {
    // A bola está com a equipe: só avisa (uma vez por mensagem), e só se for recente.
    if (ageMin >= s.alert_minutes && ageMin < 24 * 60 && (!lead.alerted_at || new Date(lead.alerted_at) < new Date(last.at))) {
      return { type: 'alert', minutes: Math.round(ageMin) }
    }
    return { type: 'none' }
  }
  if (lead.paused) return { type: 'none' }
  const steps = followupsOf(s, playbook)
  const k = Number(lead.followup_step) || 0
  const silentH = ageMin / 60
  if (lead.status === 'cold') {
    if (!s.reengage_enabled || silentH < s.reengage_after_days * 24) return { type: 'none' }
    if (lead.reengaged_at && t - new Date(lead.reengaged_at).getTime() < 90 * 86400000) return { type: 'none' }
    if (isMeta(lead.contact_phone)) return { type: 'none' } // fora da janela da Meta, sempre
    return { type: 'reengage', text: PB.render(reengageOf(s, playbook), PB.varsFor(lead, playbook, s)) }
  }
  if (k >= steps.length) return silentH >= COLD_AFTER_LAST_H ? { type: 'cold' } : { type: 'none' }
  const due = steps[k].after_hours
  if (silentH < due) return { type: 'none' }
  if (silentH > due + FOLLOWUP_GRACE_H) return { type: 'cold' } // velho demais para "ficou alguma dúvida?"
  if (isMeta(lead.contact_phone) && (!lead.last_inbound_at || t - new Date(lead.last_inbound_at).getTime() > META_WINDOW_MS)) {
    return { type: 'cold', reason: 'Instagram/Messenger só permite responder até 24 h após a última mensagem do lead.' }
  }
  return { type: 'followup', step: k, text: PB.render(steps[k].text, PB.varsFor(lead, playbook, s)) }
}

// ── Recebimento ─────────────────────────────────────────────────────────
async function findClient(userId, phone) {
  try { return await require('../crmActions').findClientByPhone(userId, phone) } catch { return null }
}

async function notify(userId, title, message, url = '/agente-leads') {
  const { data } = await supabase.from('notifications').insert({ user_id: userId, type: 'lead', title, message })
    .select('id, created_at').maybeSingle().then(r => r, () => ({}))
  emitToUser(userId, 'notification', { id: data?.id, type: 'lead', title, message, url, created_at: data?.created_at || iso(now()), read: false })
  try { await require('../pushSender').sendPush(userId, { title, body: message, url }) } catch { /* sem push */ }
}

// Lead acabou de ficar qualificado: etiqueta, avança "1ª etapa → 2ª" e avisa.
async function onQualified(userId, lead, playbook, s) {
  const answered = playbook.criteria.filter(c => lead.answers?.[c.key]).map(c => `${c.label}: ${lead.answers[c.key].value}`)
  await notify(userId, `✅ Lead qualificado: ${lead.contact_name || lead.contact_phone}`, answered.join(' · ').slice(0, 200) || 'Respondeu o roteiro de qualificação.')
  if (!lead.client_id) return
  const { data: client } = await supabase.from('clients').select('id, stage, tags').eq('id', lead.client_id).eq('user_id', userId).maybeSingle()
  if (!client) return
  const patch = {}
  const tags = Array.isArray(client.tags) ? client.tags : []
  if (!tags.includes('Qualificado')) patch.tags = [...tags, 'Qualificado']
  if (s.auto_stage) {
    const stages = (await require('../crmActions').getStages(userId)).filter(x => x.kind === 'open')
    if (stages.length >= 2 && (client.stage || stages[0].key) === stages[0].key) patch.stage = stages[1].key
  }
  if (Object.keys(patch).length) await supabase.from('clients').update(patch).eq('id', client.id).eq('user_id', userId)
}

async function onInbound({ userId, phone, name, text, channel = 'whatsapp' }) {
  if (!isConfigured || !userId || !phone || !text) return null
  try {
    const s = await getSettings(userId)
    if (!s.enabled) return null
    const playbook = PB.getPlaybook(s.niche)
    const { data: prev } = await supabase.from('lead_qualifications').select('*').eq('user_id', userId).eq('contact_phone', phone).maybeSingle()
    const intent = Math.max(Number(prev?.intent) || 0, scoreMessage(text).score)
    const at = iso(now())
    const ev = PB.evaluate(prev?.answers, text, playbook, { intentScore: intent, minScore: s.min_score, extraDisqualify: s.extra_disqualify, at })
    let status = prev?.status || 'qualifying'
    if (ev.disqualified) status = 'disqualified'
    else if (status !== 'disqualified') status = ev.qualified || prev?.qualified_at ? 'qualified' : 'qualifying'
    const client = prev?.client_id ? { id: prev.client_id } : await findClient(userId, phone)
    const row = {
      user_id: userId, contact_phone: phone, contact_name: (name && !/^\+?[\d\s()-]+$/.test(name) ? name : prev?.contact_name) || phone,
      client_id: client?.id || null, channel, status, answers: ev.answers, score: ev.score, intent, missing: ev.missing,
      disqualified_reason: ev.disqualified || (status === 'disqualified' ? prev?.disqualified_reason : null),
      qualified_at: prev?.qualified_at || (status === 'qualified' ? at : null),
      followup_step: 0, last_inbound_at: at, updated_at: at,
    }
    const { data: lead, error } = await supabase.from('lead_qualifications').upsert(row, { onConflict: 'user_id,contact_phone' }).select('*').single()
    if (error) throw error
    // Respondeu a um follow-up/reativação recente: conta na métrica de resposta.
    const { data: lastSent } = await supabase.from('lead_agent_actions').select('id').eq('user_id', userId).eq('contact_phone', phone)
      .eq('status', 'sent').is('replied_at', null).gte('sent_at', iso(Date.now() - 14 * 86400000)).order('sent_at', { ascending: false }).limit(1)
    if (lastSent?.[0]) await supabase.from('lead_agent_actions').update({ replied_at: at }).eq('id', lastSent[0].id)
    // Lead respondeu: pendência de follow-up para ele perde o sentido.
    await supabase.from('lead_agent_actions').update({ status: 'skipped', reason: 'O lead respondeu antes do envio.', decided_at: at })
      .eq('user_id', userId).eq('contact_phone', phone).eq('status', 'pending')
    if (status === 'qualified' && !prev?.qualified_at) await onQualified(userId, lead, playbook, s)
    emitToUser(userId, 'lead_agent', { lead })
    const office = require('../office/feed')
    const who = office.firstName(row.contact_name) || 'lead'
    office.track(userId, 'qualificacao', 'prompt', { text: `Lendo a resposta de ${who}` })
    office.track(userId, 'qualificacao', 'activity', {
      kind: status === 'qualified' ? 'done' : 'plan',
      text: status === 'qualified' ? `${who} qualificado (nota ${ev.score})` : status === 'disqualified' ? `${who} desqualificado` : `Qualificando ${who} (nota ${ev.score})`,
    })
    office.track(userId, 'qualificacao', 'idle')
    return lead
  } catch (e) {
    if (!e?.missing) console.warn('[agente-leads] recebimento:', e?.message ?? e)
    return null
  }
}

// ── Envio ───────────────────────────────────────────────────────────────
async function deliver(userId, action, deps) {
  const { data: lead } = await supabase.from('lead_qualifications').select('*').eq('user_id', userId).eq('contact_phone', action.contact_phone).maybeSingle()
  if (lead?.status === 'disqualified') throw httpError(409, 'Lead desqualificado — mensagem não enviada.')
  if (lead?.client_id) {
    const { data: c } = await supabase.from('clients').select('tags').eq('id', lead.client_id).eq('user_id', userId).maybeSingle()
    if ((c?.tags || []).some(t => OPT_OUT_TAGS.includes(String(t).toLowerCase()))) throw httpError(409, 'Contato marcado para não receber mensagens.')
  }
  // Follow-up/reativação é contato ativo: quem pediu para sair (LGPD) não recebe.
  if (deps.canMarket && !(await deps.canMarket(userId, { phone: action.contact_phone }))) {
    throw httpError(409, 'Contato pediu para não receber mensagens (LGPD).')
  }
  if (isMeta(action.contact_phone) && (!lead?.last_inbound_at || Date.now() - new Date(lead.last_inbound_at).getTime() > META_WINDOW_MS)) {
    throw httpError(409, 'Fora da janela de 24 h do Instagram/Messenger.')
  }
  await deps.sendText({ jid: action.contact_phone, userId, pushName: action.contact_name, contact: { name: action.contact_name } }, String(action.message).slice(0, 1000))
}

// Marca o lead depois de enviar (ou descartar) a ação: anda a sequência.
async function advance(userId, action, sent) {
  const { data: lead } = await supabase.from('lead_qualifications').select('followup_step, followups_sent').eq('user_id', userId).eq('contact_phone', action.contact_phone).maybeSingle()
  if (!lead) return
  const patch = { updated_at: iso(now()) }
  if (action.kind === 'followup') {
    patch.followup_step = Math.max(Number(lead.followup_step) || 0, (Number(action.step) || 0) + 1)
    if (sent) patch.followups_sent = (Number(lead.followups_sent) || 0) + 1
  } else {
    patch.reengaged_at = iso(now())
    if (sent) { patch.status = 'qualifying'; patch.followup_step = 0 }
  }
  await supabase.from('lead_qualifications').update(patch).eq('user_id', userId).eq('contact_phone', action.contact_phone)
}

const defaultDeps = () => ({
  sendText: (...a) => require('../flowEngine').sendText(...a),
  canMarket: (...a) => require('../lgpd/consent').canMarket(...a),
})

async function approve(userId, id, { message } = {}, deps = defaultDeps()) {
  const { data: action } = await supabase.from('lead_agent_actions').select('*').eq('id', id).eq('user_id', userId).maybeSingle()
  if (!action) throw httpError(404, 'Ação não encontrada.')
  if (action.status !== 'pending') throw httpError(409, 'Esta mensagem já foi tratada.')
  const text = typeof message === 'string' && message.trim() ? message.trim().slice(0, 1000) : action.message
  const at = iso(now())
  try {
    await deliver(userId, { ...action, message: text }, deps)
  } catch (e) {
    await supabase.from('lead_agent_actions').update({ status: 'failed', reason: String(e.message).slice(0, 300), decided_at: at }).eq('id', id)
    await advance(userId, action, false)
    throw httpError(e.status && e.status < 500 ? e.status : 502, `Não enviada: ${e.message}`)
  }
  const { data } = await supabase.from('lead_agent_actions').update({ status: 'sent', message: text, decided_at: at, sent_at: at }).eq('id', id).select('*').single()
  await advance(userId, action, true)
  return data
}

async function reject(userId, id, { stop = false } = {}) {
  const { data: action } = await supabase.from('lead_agent_actions').select('*').eq('id', id).eq('user_id', userId).maybeSingle()
  if (!action) throw httpError(404, 'Ação não encontrada.')
  if (action.status !== 'pending') throw httpError(409, 'Esta mensagem já foi tratada.')
  const { data } = await supabase.from('lead_agent_actions').update({ status: 'rejected', reason: stop ? 'Follow-ups parados pela equipe.' : 'Pulado pela equipe.', decided_at: iso(now()) }).eq('id', id).select('*').single()
  await advance(userId, action, false)
  if (stop) await supabase.from('lead_qualifications').update({ paused: true, updated_at: iso(now()) }).eq('user_id', userId).eq('contact_phone', action.contact_phone)
  return data
}

// ── Ciclo (a cada 5 min) ────────────────────────────────────────────────
async function tickAccount(userId, s, deps = defaultDeps(), d = now()) {
  const playbook = PB.getPlaybook(s.niche)
  const out = { followups: 0, reengage: 0, alerts: 0, cold: 0, pending: 0 }
  // Pendências velhas expiram (não sai "ficou alguma dúvida?" 3 dias depois).
  const { data: stale } = await supabase.from('lead_agent_actions').select('*').eq('user_id', userId).eq('status', 'pending').lt('created_at', iso(d.getTime() - PENDING_TTL_MS)).limit(100)
  for (const a of stale || []) {
    await supabase.from('lead_agent_actions').update({ status: 'expired', reason: 'Ninguém aprovou em 48 h.', decided_at: iso(d) }).eq('id', a.id)
    await advance(userId, a, false)
  }
  if (!inBusinessHours(s, d)) return out

  const [{ count: sentHour }, { count: reengToday }, { data: pend }] = await Promise.all([
    supabase.from('lead_agent_actions').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('status', 'sent').gte('sent_at', iso(d.getTime() - 3600_000)),
    supabase.from('lead_agent_actions').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('kind', 'reengage').gte('created_at', iso(d.getTime() - 86400_000)),
    supabase.from('lead_agent_actions').select('contact_phone').eq('user_id', userId).eq('status', 'pending'),
  ])
  let budget = Math.max(0, s.max_per_hour - (sentHour || 0))
  let reengBudget = Math.max(0, s.reengage_per_day - (reengToday || 0))
  const pending = new Set((pend || []).map(p => p.contact_phone))

  const { data: leads } = await supabase.from('lead_qualifications').select('*').eq('user_id', userId)
    .in('status', ['qualifying', 'qualified', 'cold']).order('updated_at', { ascending: false }).limit(400)
  const list = (leads || []).filter(l => !pending.has(l.contact_phone))
  if (!list.length) return out

  // Última mensagem (qualquer lado) de cada lead.
  const last = new Map()
  for (let i = 0; i < list.length; i += 150) {
    const phones = list.slice(i, i + 150).map(l => l.contact_phone)
    const { data: msgs } = await supabase.from('messages').select('contact_phone, direction, created_at').eq('user_id', userId)
      .in('contact_phone', phones).gte('created_at', iso(d.getTime() - 400 * 86400000)).order('created_at', { ascending: false }).limit(3000)
    for (const m of msgs || []) if (!last.has(m.contact_phone)) last.set(m.contact_phone, { out: isOut(m.direction), at: m.created_at })
  }
  // CRM: ganho/perdido ou "não contatar" ficam de fora.
  const ids = [...new Set(list.map(l => l.client_id).filter(Boolean))]
  const clients = new Map()
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabase.from('clients').select('id, stage, tags').eq('user_id', userId).in('id', ids.slice(i, i + 200))
    for (const c of data || []) clients.set(c.id, c)
  }
  const stages = await require('../crmActions').getStages(userId)
  const kinds = new Map(stages.map(x => [x.key, x.kind]))
  const openIdx = new Map(stages.filter(x => x.kind === 'open').map((x, i) => [x.key, i]))

  // Leads ainda sem ficha ligada (a ficha pode ter sido criada depois da 1ª mensagem).
  for (const lead of list.filter(l => !l.client_id).slice(0, 20)) {
    const c = await findClient(userId, lead.contact_phone)
    if (c?.id) { lead.client_id = c.id; clients.set(c.id, c); await supabase.from('lead_qualifications').update({ client_id: c.id }).eq('id', lead.id) }
  }

  for (const lead of list) {
    const c = lead.client_id ? clients.get(lead.client_id) : null
    if (c && ['won', 'lost'].includes(kinds.get(c.stage))) continue
    if (c && (c.tags || []).some(t => OPT_OUT_TAGS.includes(String(t).toLowerCase()))) continue
    let dec = decide(lead, last.get(lead.contact_phone), s, playbook, d)
    // Lead que já andou no funil (ex.: "Consulta agendada", "Proposta") é da equipe:
    // o agente só avisa, não manda "ficou alguma dúvida?".
    if (dec.type === 'followup' && c && (openIdx.get(c.stage) ?? 0) >= 2) dec = { type: 'none' }
    if (dec.type === 'alert') {
      await notify(userId, `⏰ ${lead.contact_name || lead.contact_phone} está esperando resposta`, `Há ${dec.minutes} min sem resposta da equipe.`, '/chat')
      await supabase.from('lead_qualifications').update({ alerted_at: iso(d) }).eq('id', lead.id)
      out.alerts++
    } else if (dec.type === 'cold') {
      await supabase.from('lead_qualifications').update({ status: 'cold', updated_at: iso(d) }).eq('id', lead.id)
      out.cold++
    } else if (dec.type === 'followup' || dec.type === 'reengage') {
      if (dec.type === 'reengage' && reengBudget <= 0) continue
      const auto = s.mode === 'auto'
      if (auto && budget <= 0) continue
      const action = {
        user_id: userId, contact_phone: lead.contact_phone, contact_name: lead.contact_name, client_id: lead.client_id,
        kind: dec.type, step: dec.step ?? null, message: dec.text, status: 'pending', created_at: iso(d),
      }
      const { data: saved, error } = await supabase.from('lead_agent_actions').insert(action).select('*').single()
      if (error) { if (!/duplicate|unique/i.test(error.message || '')) console.warn('[agente-leads] ação:', error.message); continue }
      if (dec.type === 'reengage') reengBudget--
      if (auto) {
        budget--
        try { await approve(userId, saved.id, {}, deps) } catch (e) { /* já marcada como falha */ }
      } else out.pending++
      out[dec.type === 'followup' ? 'followups' : 'reengage']++
    }
  }
  if (out.pending) emitToUser(userId, 'lead_agent', { pending: out.pending })
  return out
}

let busy = false
async function tick(deps = defaultDeps()) {
  if (busy || !isConfigured) return
  busy = true
  try {
    const { data, error } = await supabase.from('lead_agent_settings').select('*').eq('enabled', true).limit(500)
    if (error) { if (!isMissing(error)) console.warn('[agente-leads] contas:', error.message); return }
    for (const row of data || []) {
      try { await tickAccount(row.user_id, { ...DEFAULTS, ...row }, deps) } catch (e) { console.warn('[agente-leads]', row.user_id, e?.message ?? e) }
    }
  } finally { busy = false }
}
function start() {
  setTimeout(() => tick().catch(() => {}), 20_000).unref?.()
  setInterval(() => tick().catch(e => console.warn('[agente-leads]', e?.message || e)), 5 * 60_000).unref?.()
}

// ── Analisar conversas antigas (uma vez, ao ligar) ──────────────────────
// Lê as mensagens recebidas dos últimos dias, aplica o roteiro e cria as fichas de
// qualificação. Não manda nada nem avisa ninguém. Quem está parado há mais que o prazo
// de reativação entra como "esfriou" — e a reativação cuida dele (com limite por dia).
async function backfill(userId, { days = 60 } = {}) {
  const s = await getSettings(userId)
  const playbook = PB.getPlaybook(s.niche)
  const since = iso(Date.now() - days * 86400000)
  const { data: msgs, error } = await supabase.from('messages').select('contact_phone, content, direction, created_at')
    .eq('user_id', userId).gte('created_at', since).order('created_at', { ascending: true }).limit(8000)
  if (error) throw error
  const by = new Map()
  for (const m of msgs || []) {
    if (!m.contact_phone || !m.content) continue
    const cur = by.get(m.contact_phone) || { answers: {}, intent: 0, lastAt: null, lastIn: null, disq: null, qualifiedAt: null, inbound: 0 }
    cur.lastAt = m.created_at
    if (!isOut(m.direction)) {
      cur.inbound++
      cur.lastIn = m.created_at
      cur.intent = Math.max(cur.intent, scoreMessage(m.content).score)
      const ev = PB.evaluate(cur.answers, m.content, playbook, { intentScore: cur.intent, minScore: s.min_score, extraDisqualify: s.extra_disqualify, at: m.created_at })
      cur.answers = ev.answers
      if (ev.disqualified) cur.disq = ev.disqualified
      if (ev.qualified && !cur.qualifiedAt) cur.qualifiedAt = m.created_at
    }
    by.set(m.contact_phone, cur)
  }
  const { data: existing } = await supabase.from('lead_qualifications').select('contact_phone').eq('user_id', userId)
  const have = new Set((existing || []).map(r => r.contact_phone))
  const { data: convs } = await supabase.from('conversations').select('contact_phone, contact_name').eq('user_id', userId).in('contact_phone', [...by.keys()].slice(0, 1000))
  const names = Object.fromEntries((convs || []).map(c => [c.contact_phone, c.contact_name]))
  const coldBefore = Date.now() - s.reengage_after_days * 86400000
  const rows = []
  const counts = { qualified: 0, qualifying: 0, cold: 0, disqualified: 0 }
  for (const [phone, v] of by) {
    if (!v.inbound || have.has(phone)) continue
    const status = v.disq ? 'disqualified' : v.qualifiedAt ? 'qualified' : new Date(v.lastAt).getTime() < coldBefore ? 'cold' : 'qualifying'
    counts[status]++
    rows.push({
      user_id: userId, contact_phone: phone, contact_name: names[phone] || phone, status, answers: v.answers,
      score: PB.scoreOf(v.answers, playbook, v.intent), intent: v.intent, missing: playbook.criteria.filter(c => !v.answers[c.key]).map(c => c.key),
      qualified_at: v.qualifiedAt, disqualified_reason: v.disq, last_inbound_at: v.lastIn, source: 'backfill',
      // Conversa antiga já parada: começa a sequência do fim (não manda "ficou dúvida?" de mês passado).
      followup_step: status === 'qualifying' ? 0 : 99,
    })
  }
  for (let i = 0; i < rows.length; i += 200) {
    const { error: e } = await supabase.from('lead_qualifications').upsert(rows.slice(i, i + 200), { onConflict: 'user_id,contact_phone', ignoreDuplicates: true })
    if (e) throw e
  }
  return { scanned: (msgs || []).length, contacts: by.size, created: rows.length, ...counts }
}

// ── Painel ──────────────────────────────────────────────────────────────
function weeklySeries(qualifiedDates, weeks = 8, d = now()) {
  const start0 = weekStart(d).getTime()
  const out = []
  for (let i = weeks - 1; i >= 0; i--) {
    const a = start0 - i * 7 * 86400000, b = a + 7 * 86400000
    out.push({ start: iso(a), qualified: qualifiedDates.filter(t => { const x = new Date(t).getTime(); return x >= a && x < b }).length })
  }
  return out
}

async function summary(userId) {
  const s = await getSettings(userId)
  const playbook = PB.getPlaybook(s.niche)
  const since8w = iso(weekStart().getTime() - 7 * 7 * 86400000)
  const since30 = iso(Date.now() - 30 * 86400000)
  const [qual, acts, byStatus, nicheRow] = await Promise.all([
    supabase.from('lead_qualifications').select('qualified_at').eq('user_id', userId).gte('qualified_at', since8w),
    supabase.from('lead_agent_actions').select('kind, status, sent_at, replied_at, created_at').eq('user_id', userId).gte('created_at', since30).limit(5000),
    supabase.from('lead_qualifications').select('status').eq('user_id', userId).limit(10000),
    supabase.from('niche_config').select('niche').eq('user_id', userId).maybeSingle().then(r => r, () => ({ data: null })),
  ])
  if (qual.error) { if (isMissing(qual.error)) throw Object.assign(new Error('missing'), { missing: true }); throw qual.error }
  const weeks = weeklySeries((qual.data || []).map(r => r.qualified_at))
  const a = acts.data || []
  const sent = a.filter(x => x.status === 'sent')
  const fu = sent.filter(x => x.kind === 'followup'), re = sent.filter(x => x.kind === 'reengage')
  const counts = { qualifying: 0, qualified: 0, cold: 0, disqualified: 0 }
  for (const r of byStatus.data || []) counts[r.status] = (counts[r.status] || 0) + 1
  const thisWeek = weeks[weeks.length - 1].qualified
  const prev4 = weeks.slice(-5, -1)
  return {
    settings: s,
    playbook: { ...PB.publicPlaybook(playbook), followups: followupsOf(s, playbook), reengage: reengageOf(s, playbook) },
    playbooks: PB.PLAYBOOKS.map(PB.publicPlaybook),
    suggested: PB.suggestPlaybook(nicheRow?.data?.niche)?.id || null,
    week: { qualified: thisWeek, goal: s.weekly_goal, avgPrev4: Math.round(prev4.reduce((x, w) => x + w.qualified, 0) / 4 * 10) / 10 },
    weeks,
    followups: { sent: fu.length, replied: fu.filter(x => x.replied_at).length },
    reengage: { sent: re.length, replied: re.filter(x => x.replied_at).length },
    pending: a.filter(x => x.status === 'pending').length,
    counts,
    open: inBusinessHours(s),
  }
}

async function listLeads(userId, { status = 'active', limit = 100 } = {}) {
  let q = supabase.from('lead_qualifications').select('*').eq('user_id', userId)
  if (status === 'active') q = q.in('status', ['qualifying', 'qualified'])
  else if (status !== 'all') q = q.eq('status', status)
  const { data, error } = await q.order('updated_at', { ascending: false }).limit(Math.min(300, limit))
  if (error) throw error
  return data || []
}

async function listActions(userId, { status = 'pending', limit = 100 } = {}) {
  let q = supabase.from('lead_agent_actions').select('*').eq('user_id', userId)
  if (status !== 'all') q = q.eq('status', status)
  const { data, error } = await q.order('created_at', { ascending: false }).limit(Math.min(300, limit))
  if (error) throw error
  return data || []
}

// Ajuste manual da equipe na ficha do lead.
async function updateLead(userId, id, body = {}) {
  const patch = { updated_at: iso(now()) }
  if (body.status) {
    if (!['qualifying', 'qualified', 'disqualified', 'cold'].includes(body.status)) throw httpError(400, 'Situação inválida.')
    patch.status = body.status
    if (body.status === 'qualifying') { patch.followup_step = 0; patch.disqualified_reason = null }
    if (body.status === 'disqualified') patch.disqualified_reason = String(body.reason || 'Desqualificado pela equipe.').slice(0, 200)
  }
  if (typeof body.paused === 'boolean') patch.paused = body.paused
  const { data: prev } = await supabase.from('lead_qualifications').select('*').eq('id', id).eq('user_id', userId).maybeSingle()
  if (!prev) throw httpError(404, 'Lead não encontrado.')
  if (patch.status === 'qualified' && !prev.qualified_at) patch.qualified_at = iso(now())
  const { data, error } = await supabase.from('lead_qualifications').update(patch).eq('id', id).eq('user_id', userId).select('*').single()
  if (error) throw error
  if (patch.status === 'qualified' && !prev.qualified_at) {
    const s = await getSettings(userId)
    await onQualified(userId, data, PB.getPlaybook(s.niche), s).catch(() => {})
  }
  if (patch.status === 'disqualified' || patch.paused) {
    await supabase.from('lead_agent_actions').update({ status: 'skipped', reason: 'Lead pausado/desqualificado.', decided_at: iso(now()) })
      .eq('user_id', userId).eq('contact_phone', prev.contact_phone).eq('status', 'pending')
  }
  return data
}

module.exports = {
  DEFAULTS, cleanSettings, getSettings, saveSettings, decide, localClock, inBusinessHours, weekStart, weeklySeries,
  onInbound, approve, reject, tickAccount, tick, start, backfill, summary, listLeads, listActions, updateLead, isMissing,
}
