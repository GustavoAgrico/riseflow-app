// "Comente QUERO e receba no Direct" — resposta privada a comentários (Private Replies da Meta).
//
// Quem comenta a palavra-chave num post do Instagram (webhook `comments`) ou da Página do
// Facebook (webhook `feed`, item=comment) recebe UMA mensagem no Direct/Messenger, enviada com
// recipient.comment_id — o único jeito permitido de puxar conversa por comentário. Regras da Meta:
// uma resposta privada por comentário, até 7 dias depois dele; a próxima mensagem só depois que
// a pessoa responder (aí vale a janela de 24 h normal e o Agente de Qualificação assume).
//
// Opcional: responder também em público no comentário ("Te chamei no Direct! 📩").
// Métrica: comentários captados → Directs enviados → pessoas que responderam.
const axios = require('axios')
const { supabase, isConfigured } = require('./supabaseClient')
const { emitToUser } = require('./realtime')

const GRAPH = 'https://graph.facebook.com/v21.0'
const CACHE_MS = 60_000
const PER_HOUR = 150          // abaixo do limite de respostas privadas da Meta
const SAME_PERSON_H = 24      // a mesma pessoa no mesmo gatilho: um Direct por dia
const REPLY_WINDOW_D = 7

const nowIso = () => new Date().toISOString()
const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const MISSING = /comment_dm_|does not exist|schema cache|PGRST20[45]|42P01/i
const isMissing = (e) => MISSING.test(`${e?.code || ''} ${e?.message || ''}`)
const httpError = (status, message) => Object.assign(new Error(message), { status })

// ── Regras puras ──────────────────────────────────────────────────────────────
function parseKeywords(input) {
  const list = Array.isArray(input) ? input : String(input || '').split(/[,;\n]/)
  return [...new Set(list.map(k => String(k).trim()).filter(Boolean).map(k => k.slice(0, 40)))].slice(0, 10)
}

// Só letras/números (emoji e pontuação não contam): "QUERO!!! 🔥" = "quero".
const plain = (s) => fold(s).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()

function matches(trigger, text) {
  const t = plain(text)
  if (!t) return false
  return (trigger.keywords || []).some((k) => {
    const kw = plain(k)
    if (!kw) return false
    if (trigger.match_mode === 'exact') return t === kw
    return (` ${t} `).includes(` ${kw} `)
  })
}

// Gatilho que vale para este comentário: o do post específico vence o "qualquer post".
function pickTrigger(triggers, { channel, mediaId, text }) {
  const ok = (triggers || []).filter(tr => tr.enabled && (tr.channel === 'both' || tr.channel === channel) && matches(tr, text))
  return ok.find(tr => tr.media_id && String(tr.media_id) === String(mediaId))
    || ok.find(tr => !tr.media_id)
    || null
}

const firstName = (s) => {
  const w = String(s || '').replace(/[._]+/g, ' ').trim().split(/\s+/)[0] || ''
  return /^[\p{L}]{2,}$/u.test(w) ? w[0].toUpperCase() + w.slice(1).toLowerCase() : ''
}

function render(text, vars) {
  return String(text || '')
    .replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''))
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/^\s*[,!.]\s*/, '')
    .replace(/\s+([,!.?])/g, '$1')
    .trim()
    .replace(/^\p{Ll}/u, c => c.toUpperCase())
}

// Normaliza o change do webhook nos dois canais → { commentId, mediaId, fromId, fromName, text } | null.
function parseChange(change, channel) {
  const v = change?.value || {}
  if (channel === 'instagram' && change?.field === 'comments') {
    if (!v.id || !v.text) return null
    return { commentId: String(v.id), mediaId: v.media?.id ? String(v.media.id) : null, fromId: v.from?.id ? String(v.from.id) : null, fromName: v.from?.username || null, text: String(v.text) }
  }
  if (channel === 'facebook' && change?.field === 'feed' && v.item === 'comment' && v.verb === 'add') {
    if (!v.comment_id || !v.message) return null
    return { commentId: String(v.comment_id), mediaId: v.post_id ? String(v.post_id) : null, fromId: v.from?.id ? String(v.from.id) : null, fromName: v.from?.name || null, text: String(v.message) }
  }
  return null
}

function cleanTrigger(body = {}, { partial = false } = {}) {
  const out = {}
  if (body.name !== undefined) out.name = String(body.name || '').trim().slice(0, 80) || 'Comente e receba'
  if (body.channel !== undefined) {
    if (!['instagram', 'facebook', 'both'].includes(body.channel)) throw httpError(400, 'Canal inválido.')
    out.channel = body.channel
  }
  if (body.keywords !== undefined) {
    out.keywords = parseKeywords(body.keywords)
    if (!out.keywords.length) throw httpError(400, 'Informe ao menos uma palavra-chave (ex.: QUERO).')
  }
  if (body.match_mode !== undefined) out.match_mode = body.match_mode === 'exact' ? 'exact' : 'contains'
  if (body.media_id !== undefined) out.media_id = body.media_id ? String(body.media_id).slice(0, 80) : null
  if (body.media_caption !== undefined) out.media_caption = body.media_caption ? String(body.media_caption).slice(0, 200) : null
  if (body.media_url !== undefined) out.media_url = body.media_url ? String(body.media_url).slice(0, 600) : null
  if (body.dm_text !== undefined) {
    out.dm_text = String(body.dm_text || '').trim().slice(0, 900)
    if (!out.dm_text) throw httpError(400, 'Escreva a mensagem que vai no Direct.')
  }
  if (body.public_reply !== undefined) out.public_reply = String(body.public_reply || '').trim().slice(0, 300) || null
  if (typeof body.enabled === 'boolean') out.enabled = body.enabled
  if (!partial) {
    if (!out.keywords) throw httpError(400, 'Informe ao menos uma palavra-chave (ex.: QUERO).')
    if (!out.dm_text) throw httpError(400, 'Escreva a mensagem que vai no Direct.')
  }
  return out
}

// ── Banco ─────────────────────────────────────────────────────────────────────
const cache = new Map() // userId → { at, list }
async function triggersOf(userId, db = supabase) {
  const hit = cache.get(userId)
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.list
  const { data, error } = await db.from('comment_dm_triggers').select('*').eq('user_id', userId).eq('enabled', true)
  if (error) { if (!isMissing(error)) console.warn('[comente-receba] gatilhos:', error.message); cache.set(userId, { at: Date.now(), list: [] }); return [] }
  cache.set(userId, { at: Date.now(), list: data || [] })
  return data || []
}
const forget = (userId) => cache.delete(userId)

// ── Envio (Graph) ─────────────────────────────────────────────────────────────
async function sendPrivateReply({ token, commentId, text, http = axios }) {
  const { data } = await http.post(`${GRAPH}/me/messages`, {
    recipient: { comment_id: commentId },
    message: { text },
  }, { params: { access_token: token }, timeout: 15_000 })
  return { recipientId: data?.recipient_id ? String(data.recipient_id) : null, messageId: data?.message_id || null }
}

async function sendPublicReply({ token, commentId, channel, text, http = axios }) {
  const path = channel === 'instagram' ? 'replies' : 'comments'
  await http.post(`${GRAPH}/${commentId}/${path}`, null, { params: { message: text, access_token: token }, timeout: 15_000 })
}

const graphMsg = (e) => e?.response?.data?.error?.message || e?.message || 'erro'

// ── Webhook → Direct ──────────────────────────────────────────────────────────
// page: { userId, channel, token, pageId, igId }. Nunca lança (o webhook já respondeu 200).
async function handleComment({ page, channel, change, http = axios, db = supabase, configured = isConfigured }) {
  if (!configured || !page?.userId || !page?.token) return { skipped: 'sem_conta' }
  const c = parseChange(change, channel)
  if (!c) return { skipped: 'nao_e_comentario' }
  // Comentário da própria conta (inclusive a resposta pública que nós mesmos postamos).
  if (c.fromId && [page.pageId, page.igId].filter(Boolean).map(String).includes(c.fromId)) return { skipped: 'proprio' }

  const userId = page.userId
  const trigger = pickTrigger(await triggersOf(userId, db), { channel, mediaId: c.mediaId, text: c.text })
  if (!trigger) return { skipped: 'sem_gatilho' }

  // Trava por comentário: a Meta só aceita uma resposta privada por comentário.
  const base = {
    user_id: userId, trigger_id: trigger.id, channel, comment_id: c.commentId, media_id: c.mediaId,
    from_id: c.fromId, from_name: c.fromName, comment_text: c.text.slice(0, 500), status: 'processing',
  }
  const { data: ev, error: insErr } = await db.from('comment_dm_events').insert(base).select('id').single()
  if (insErr) return { skipped: /duplicate|23505/.test(`${insErr.code} ${insErr.message}`) ? 'repetido' : 'erro_banco' }

  const finish = async (patch) => {
    await db.from('comment_dm_events').update({ ...patch, updated_at: nowIso() }).eq('id', ev.id).eq('user_id', userId)
    emitToUser(userId, 'comment_dm', { trigger_id: trigger.id, status: patch.status })
    return patch
  }

  // Mesma pessoa comentando de novo no mesmo gatilho: não manda outro Direct no mesmo dia.
  if (c.fromId) {
    const since = new Date(Date.now() - SAME_PERSON_H * 3600_000).toISOString()
    const { data: prev } = await db.from('comment_dm_events').select('id').eq('user_id', userId)
      .eq('trigger_id', trigger.id).eq('from_id', c.fromId).eq('status', 'sent').gte('created_at', since).limit(1)
    if (prev?.length) return finish({ status: 'skipped', error: 'Já recebeu este Direct nas últimas 24 h.' })
  }
  const hourAgo = new Date(Date.now() - 3600_000).toISOString()
  const { count } = await db.from('comment_dm_events').select('id', { count: 'exact', head: true })
    .eq('user_id', userId).eq('status', 'sent').gte('created_at', hourAgo)
  if ((count || 0) >= PER_HOUR) return finish({ status: 'skipped', error: `Limite de ${PER_HOUR} Directs por hora atingido.` })

  const vars = { nome: firstName(c.fromName), usuario: c.fromName ? `@${String(c.fromName).replace(/^@/, '')}` : '' }
  const text = render(trigger.dm_text, vars)
  let sent
  try {
    sent = await sendPrivateReply({ token: page.token, commentId: c.commentId, text, http })
  } catch (e) {
    console.warn(`[comente-receba] Direct falhou (${channel}):`, graphMsg(e))
    return finish({ status: 'failed', error: graphMsg(e).slice(0, 300) })
  }

  const prefix = channel === 'instagram' ? 'ig' : 'fb'
  const phone = sent.recipientId ? `${prefix}${sent.recipientId}` : null
  let publicError = null
  if (trigger.public_reply) {
    try { await sendPublicReply({ token: page.token, commentId: c.commentId, channel, text: render(trigger.public_reply, vars), http }) }
    catch (e) { publicError = graphMsg(e).slice(0, 200) }
  }
  if (phone) await mirrorToChat({ userId, phone, name: c.fromName || phone, text, db })
  console.log(`[comente-receba] → ${phone || c.fromId} (${channel}) "${c.text.slice(0, 30)}"`)
  return finish({ status: 'sent', contact_phone: phone, dm_text: text, sent_at: nowIso(), error: publicError ? `Resposta pública falhou: ${publicError}` : null })
}

// O Direct aparece no Chat como mensagem enviada (a conversa continua de lá quando a pessoa responder).
async function mirrorToChat({ userId, phone, name, text, db = supabase }) {
  try {
    const { data: conv } = await db.from('conversations').upsert({
      user_id: userId, contact_phone: phone, contact_name: name, last_message: text, last_message_at: nowIso(), updated_at: nowIso(),
    }, { onConflict: 'user_id,contact_phone' }).select('id').single()
    await db.from('messages').insert({
      user_id: userId, conversation_id: conv?.id, contact_phone: phone, content: text, direction: 'outbound', type: 'text',
      external_id: `cdm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, status: 'sent', read: true, created_at: nowIso(),
      ...(db === supabase ? await require('./team/senderName').automationFields() : {}),
    })
  } catch (e) { console.warn('[comente-receba] não espelhou no Chat:', e?.message ?? e) }
}

// A pessoa respondeu o Direct → conta como conversa iniciada (métrica do gatilho).
async function onInbound({ userId, phone }) {
  if (!isConfigured || !userId || !/^(ig|fb)\d+$/.test(String(phone || ''))) return
  const since = new Date(Date.now() - REPLY_WINDOW_D * 86400_000).toISOString()
  const { data, error } = await supabase.from('comment_dm_events').select('id').eq('user_id', userId).eq('contact_phone', phone)
    .eq('status', 'sent').is('replied_at', null).gte('sent_at', since).order('sent_at', { ascending: false }).limit(1)
  if (error || !data?.length) return
  await supabase.from('comment_dm_events').update({ replied_at: nowIso(), updated_at: nowIso() }).eq('id', data[0].id).eq('user_id', userId)
  emitToUser(userId, 'comment_dm', { replied: true })
}

// ── Tela ──────────────────────────────────────────────────────────────────────
async function listTriggers(userId) {
  const { data, error } = await supabase.from('comment_dm_triggers').select('*').eq('user_id', userId).order('created_at', { ascending: false })
  if (error) throw error
  return data || []
}

async function createTrigger(userId, body) {
  const row = cleanTrigger(body)
  const { data, error } = await supabase.from('comment_dm_triggers').insert({
    user_id: userId, name: 'Comente e receba', channel: 'instagram', match_mode: 'contains', enabled: true, ...row,
  }).select('*').single()
  if (error) throw error
  forget(userId)
  return data
}

async function updateTrigger(userId, id, body) {
  const row = cleanTrigger(body, { partial: true })
  const { data, error } = await supabase.from('comment_dm_triggers').update({ ...row, updated_at: nowIso() }).eq('id', id).eq('user_id', userId).select('*').maybeSingle()
  if (error) throw error
  if (!data) throw httpError(404, 'Gatilho não encontrado.')
  forget(userId)
  return data
}

async function deleteTrigger(userId, id) {
  const { error } = await supabase.from('comment_dm_triggers').delete().eq('id', id).eq('user_id', userId)
  if (error) throw error
  forget(userId)
  return { ok: true }
}

function statsOf(events) {
  const s = { comments: 0, sent: 0, replied: 0, failed: 0, skipped: 0 }
  for (const e of events) {
    s.comments += 1
    if (e.status === 'sent') s.sent += 1
    if (e.status === 'failed') s.failed += 1
    if (e.status === 'skipped') s.skipped += 1
    if (e.replied_at) s.replied += 1
  }
  s.replyRate = s.sent ? Math.round((s.replied / s.sent) * 100) : 0
  return s
}

async function summary(userId, { days = 30 } = {}) {
  const since = new Date(Date.now() - days * 86400_000).toISOString()
  const [{ data: triggers, error }, { data: events, error: e2 }] = await Promise.all([
    supabase.from('comment_dm_triggers').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
    supabase.from('comment_dm_events').select('id, trigger_id, channel, from_name, comment_text, status, error, contact_phone, created_at, sent_at, replied_at')
      .eq('user_id', userId).gte('created_at', since).order('created_at', { ascending: false }).limit(2000),
  ])
  if (error) throw error
  if (e2) throw e2
  const ev = events || []
  return {
    days,
    total: statsOf(ev),
    triggers: (triggers || []).map(t => ({ ...t, stats: statsOf(ev.filter(e => e.trigger_id === t.id)) })),
    recent: ev.slice(0, 30),
  }
}

// Posts recentes para escolher o gatilho de um post específico.
async function recentMedia(page, channel, http = axios) {
  if (!page?.token) return []
  if (channel === 'instagram') {
    if (!page.igId) return []
    const { data } = await http.get(`${GRAPH}/${page.igId}/media`, {
      params: { fields: 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp', limit: 24, access_token: page.token }, timeout: 15_000,
    })
    return (data?.data || []).map(m => ({ id: String(m.id), caption: (m.caption || '').slice(0, 140), image: m.thumbnail_url || m.media_url || null, permalink: m.permalink || null, at: m.timestamp || null }))
  }
  const { data } = await http.get(`${GRAPH}/${page.pageId}/posts`, {
    params: { fields: 'id,message,full_picture,permalink_url,created_time', limit: 24, access_token: page.token }, timeout: 15_000,
  })
  return (data?.data || []).map(m => ({ id: String(m.id), caption: (m.message || '').slice(0, 140), image: m.full_picture || null, permalink: m.permalink_url || null, at: m.created_time || null }))
}

module.exports = {
  parseKeywords, matches, pickTrigger, firstName, render, parseChange, cleanTrigger, statsOf,
  handleComment, onInbound, listTriggers, createTrigger, updateTrigger, deleteTrigger, summary, recentMedia,
  sendPrivateReply, isMissing, PER_HOUR, _forget: forget,
}
