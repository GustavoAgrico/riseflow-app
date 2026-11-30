// Memória do cliente + análises de conversa (tabelas: customer_memory.sql).
//   • automático: a cada 10 min, conversas paradas há 20+ min com mensagens novas (3+) são analisadas;
//   • ligações por IA: ao terminar, a transcrição entra na memória;
//   • manual: "Analisar agora", editar/apagar fatos, "Esquecer cliente" (LGPD).
// Tudo pela IA da conta (Gemini/Groq grátis primeiro); sem chave de IA, nada roda.
const { supabase, isConfigured } = require('../supabaseClient')
const { analyze } = require('./analyze')

const TICK_MS = 10 * 60_000
const IDLE_MS = 20 * 60_000
const LOOKBACK_MS = 3 * 86400_000
const MIN_NEW = 3
const MAX_MESSAGES = 60
const PER_USER_HOUR = 40

const digits = (p) => String(p || '').replace(/\D/g, '')
const httpError = (status, message) => Object.assign(new Error(message), { status })
function missing(error) {
  return ['42P01', 'PGRST205'].includes(String(error?.code || '')) || /does not exist|schema cache/i.test(error?.message || '')
}
const storageOff = () => httpError(503, 'Memória do cliente indisponível: rode a migração supabase/customer_memory.sql.')

const runs = new Map()
function takeQuota(userId) {
  const now = Date.now()
  const list = (runs.get(userId) || []).filter(t => now - t < 3600_000)
  if (list.length >= PER_USER_HOUR) { runs.set(userId, list); return false }
  list.push(now); runs.set(userId, list); return true
}

async function getMemory(userId, phone) {
  const { data, error } = await supabase.from('customer_memory').select('*').eq('user_id', userId).eq('contact_phone', phone).maybeSingle()
  if (error) { if (missing(error)) throw storageOff(); throw error }
  return data
}

async function listInsights(userId, phone, limit = 5) {
  const { data, error } = await supabase.from('conversation_insights').select('*')
    .eq('user_id', userId).eq('contact_phone', phone).order('created_at', { ascending: false }).limit(limit)
  if (error) { if (missing(error)) throw storageOff(); throw error }
  return data || []
}

// Texto curto para colocar no prompt do atendente automático (vazio se não houver).
async function memoryForPrompt(userId, phone) {
  try {
    const m = await getMemory(userId, phone)
    if (!m) return ''
    const facts = (m.facts || []).map(f => `- ${f}`).join('\n')
    return [m.profile ? `Perfil: ${m.profile}` : '', facts].filter(Boolean).join('\n')
  } catch { return '' }
}

async function save(userId, phone, { insight, memory, contactName, source, sourceId, count, until }) {
  const { data: row, error } = await supabase.from('conversation_insights').insert({
    user_id: userId, contact_phone: phone, source, source_id: sourceId || null,
    summary: insight.summary, sentiment: insight.sentiment, intent: insight.intent,
    objections: insight.objections, interests: insight.interests, next_step: insight.nextStep || null,
    messages_count: count, analyzed_until: until,
  }).select('id').single()
  if (error) { if (missing(error)) throw storageOff(); throw error }
  const { error: e2 } = await supabase.from('customer_memory').upsert({
    user_id: userId, contact_phone: phone, contact_name: contactName || null,
    facts: memory.facts, profile: memory.profile || null, last_insight_id: row.id,
    ...(source === 'whatsapp' || source === 'manual' ? { analyzed_until: until } : {}),
    updated_at: new Date().toISOString(),
  }, { onConflict: 'user_id,contact_phone' })
  if (e2) throw e2
  try { require('../realtime').emitToUser(userId, 'customer_memory', { phone }) } catch { /* sem socket */ }
  return row.id
}

// Analisa a conversa de WhatsApp de um contato. manual: analisa mesmo sem mensagens novas.
async function runForContact(userId, phone, { manual = false, contactName = null, deps } = {}) {
  if (!takeQuota(userId)) throw httpError(429, `Limite de ${PER_USER_HOUR} análises por hora atingido.`)
  const mem = await getMemory(userId, phone)
  let q = supabase.from('messages').select('content, direction, created_at').eq('user_id', userId).eq('contact_phone', phone)
  if (mem?.analyzed_until && !manual) q = q.gt('created_at', mem.analyzed_until)
  const { data, error } = await q.order('created_at', { ascending: false }).limit(MAX_MESSAGES)
  if (error) throw error
  const msgs = (data || []).reverse().filter(m => String(m.content || '').trim())
  if (!msgs.length) throw httpError(400, 'Nenhuma mensagem de texto para analisar.')
  if (!manual && msgs.length < MIN_NEW) return { skipped: true }
  const r = await analyze({ userId, memory: { facts: mem?.facts || [], profile: mem?.profile }, messages: msgs, contactName: contactName || mem?.contact_name, source: 'whatsapp' }, deps)
  if (r.error) throw httpError(502, r.error)
  const id = await save(userId, phone, { ...r, contactName: contactName || mem?.contact_name, source: manual ? 'manual' : 'whatsapp', count: msgs.length, until: msgs.at(-1).created_at })
  return { insightId: id, insight: r.insight, memory: r.memory }
}

// Ligação por IA terminada (ai_calls): a transcrição vira análise + memória.
async function runForCall(userId, call, deps) {
  const phone = digits(call.to_number)
  const messages = (call.transcript || []).map(t => ({ direction: t.role === 'agent' ? 'outbound' : 'inbound', content: t.message }))
  if (!phone || !messages.some(m => m.direction === 'inbound')) return { skipped: true }
  if (!takeQuota(userId)) return { skipped: true }
  const mem = await getMemory(userId, phone).catch(() => null)
  const r = await analyze({ userId, memory: { facts: mem?.facts || [], profile: mem?.profile }, messages, contactName: mem?.contact_name, source: 'call' }, deps)
  if (r.error) return { error: r.error }
  const id = await save(userId, phone, { ...r, contactName: mem?.contact_name, source: 'call', sourceId: call.id, count: messages.length, until: new Date().toISOString() })
  return { insightId: id }
}

// Edição manual dos fatos/perfil (corrigir algo errado ou acrescentar).
async function editMemory(userId, phone, { facts, profile }) {
  const clean = (Array.isArray(facts) ? facts : []).map(f => String(f || '').replace(/\s+/g, ' ').trim().slice(0, 160)).filter(Boolean).slice(0, 20)
  const { error } = await supabase.from('customer_memory').upsert({
    user_id: userId, contact_phone: phone, facts: clean, profile: profile == null ? null : String(profile).trim().slice(0, 320),
    updated_at: new Date().toISOString(),
  }, { onConflict: 'user_id,contact_phone' })
  if (error) { if (missing(error)) throw storageOff(); throw error }
  return { facts: clean }
}

// "Esquecer cliente": apaga memória e análises desse contato.
async function forget(userId, phone) {
  const a = await supabase.from('customer_memory').delete().eq('user_id', userId).eq('contact_phone', phone)
  const b = await supabase.from('conversation_insights').delete().eq('user_id', userId).eq('contact_phone', phone)
  if (a.error && !missing(a.error)) throw a.error
  if (b.error && !missing(b.error)) throw b.error
  return { ok: true }
}

// ── Automático ──────────────────────────────────────────────────────────────
let busy = false
async function tick({ deps } = {}) {
  if (busy || !isConfigured) return { analyzed: 0 }
  busy = true
  let analyzed = 0
  try {
    const now = Date.now()
    const { data: convs, error } = await supabase.from('conversations').select('user_id, contact_phone, contact_name, last_message_at')
      .gte('last_message_at', new Date(now - LOOKBACK_MS).toISOString()).lte('last_message_at', new Date(now - IDLE_MS).toISOString())
      .order('last_message_at', { ascending: false }).limit(60)
    if (error || !convs?.length) return { analyzed }
    const phones = [...new Set(convs.map(c => c.contact_phone))]
    const { data: mems, error: e2 } = await supabase.from('customer_memory').select('user_id, contact_phone, analyzed_until').in('contact_phone', phones)
    if (e2) { if (missing(e2)) return { analyzed }; throw e2 }
    const until = new Map((mems || []).map(m => [`${m.user_id}|${m.contact_phone}`, m.analyzed_until]))
    const keysCache = new Map()
    for (const c of convs) {
      if (analyzed >= 10) break
      const last = until.get(`${c.user_id}|${c.contact_phone}`)
      if (last && new Date(last) >= new Date(c.last_message_at)) continue
      if (!keysCache.has(c.user_id)) {
        const k = await require('../aiKeys').getKeys(c.user_id).catch(() => ({}))
        keysCache.set(c.user_id, Object.values(k).some(Boolean))
      }
      if (!keysCache.get(c.user_id)) continue // conta sem chave de IA
      try {
        const r = await runForContact(c.user_id, c.contact_phone, { contactName: c.contact_name, deps })
        if (!r.skipped) analyzed++
      } catch (e) { if (e.status !== 400 && e.status !== 429) console.warn('[memória]', e.message) }
    }
  } finally { busy = false }
  if (analyzed) console.log(`[memória] ${analyzed} conversa(s) analisada(s)`)
  return { analyzed }
}

function start() {
  setTimeout(() => tick().catch(() => {}), 60_000)
  setInterval(() => tick().catch(() => {}), TICK_MS).unref?.()
  console.log('[memória] análise de conversas ativa (a cada 10 min)')
}

module.exports = { getMemory, listInsights, memoryForPrompt, runForContact, runForCall, editMemory, forget, tick, start, MIN_NEW }
