// WhatsApp oficial (Cloud API da Meta). Alternativa ao QR: a Meta hospeda tudo e entrega as
// mensagens por webhook. O contato é o telefone puro, a mesma identidade do WhatsApp por QR.
//
// Este arquivo guarda os números conectados e faz as chamadas. O resto fica em server/whatsapp/:
//   cloudWebhook.js (recebimento), cloudTemplates.js (modelos), cloudSignup.js (conexão),
//   send.js (escolhe entre QR e oficial), cloudErrors.js (erros em português).
//
// Janela de 24 h: texto livre só até 24 h depois da última mensagem do cliente. Fora disso a
// Meta só aceita modelo aprovado (erro WINDOW_CLOSED).
const axios = require('axios')
const { supabase, isConfigured } = require('./supabaseClient')
const { decryptSecret } = require('./secretCrypto')
const { emitToUser } = require('./realtime')
const { toError } = require('./whatsapp/cloudErrors')
const templates = require('./whatsapp/cloudTemplates')
const { toSend } = require('./whatsapp/phone')

const GRAPH = 'https://graph.facebook.com/v27.0'
const NOT_CONNECTED = 'Nenhum número do WhatsApp oficial conectado nesta conta.'
const LIST_TTL = 60_000

const numbers = new Map()   // userId -> { phoneNumberId, token, wabaId, displayNumber, coexist }
const byPhoneId = new Map() // phoneNumberId -> userId (dono do número no webhook)
const lists = new Map()     // userId -> { at, items } (modelos)

let onIncoming = null
const init = ({ incomingHandler }) => { onIncoming = incomingHandler }
const incoming = (msg) => (onIncoming ? onIncoming(msg) : null)

function emitIntegrationConnected(userId) {
  emitToUser(userId, 'integration_connected', { channel: 'whatsapp' })
}

function registerNumber({ userId, phoneNumberId, token, wabaId, displayNumber, coexist = false }) {
  const uid = String(userId)
  unregisterFor(uid) // trocou de número: o antigo deixa de entregar aqui
  numbers.set(uid, { phoneNumberId: String(phoneNumberId), token, wabaId: wabaId ? String(wabaId) : null, displayNumber: displayNumber || null, coexist: Boolean(coexist) })
  byPhoneId.set(String(phoneNumberId), uid)
}

function unregisterFor(userId) {
  const uid = String(userId), entry = numbers.get(uid)
  if (entry && byPhoneId.get(entry.phoneNumberId) === uid) byPhoneId.delete(entry.phoneNumberId)
  numbers.delete(uid); lists.delete(uid)
}

const isActiveFor = (userId) => userId != null && numbers.has(String(userId))
const entryFor = (userId) => (userId != null ? numbers.get(String(userId)) || null : null)
const ownerOfPhoneId = (id) => (id ? byPhoneId.get(String(id)) || null : null)
const ownersOfWaba = (wabaId) => (wabaId ? [...numbers].filter(([, e]) => e.wabaId === String(wabaId)).map(([u]) => u) : [])

function getStatus(userId) {
  const e = entryFor(userId)
  return e ? { connected: true, displayNumber: e.displayNumber, coexist: e.coexist, templates: Boolean(e.wabaId) } : { connected: false }
}

async function graph(method, path, { token, params, data, headers, timeout = 20_000 } = {}) {
  try {
    const r = await axios({ method, url: `${GRAPH}/${path}`, params, data, timeout, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers } })
    return r.data
  } catch (err) { throw toError(err) }
}

// Estritamente o número do dono: nunca cai no "único conectado", que poderia ser de outra conta.
function need(userId) {
  const e = entryFor(userId)
  if (!e) throw Object.assign(new Error(NOT_CONNECTED), { status: 400, code: 'NOT_CONNECTED' })
  return e
}

// Valida phoneNumberId + token na Meta.
async function verifyCredentials({ phoneNumberId, token }) {
  const data = await graph('get', phoneNumberId, { token, params: { fields: 'display_phone_number,verified_name' } })
  return { displayNumber: data.display_phone_number || null, verifiedName: data.verified_name || null }
}

/* ─── Envio ────────────────────────────────────────────────────────────────── */
async function post(userId, number, content) {
  const e = need(userId)
  const data = await graph('post', `${e.phoneNumberId}/messages`, {
    token: e.token, data: { messaging_product: 'whatsapp', recipient_type: 'individual', to: toSend(number), ...content },
  })
  return { success: true, key: { id: data.messages?.[0]?.id ?? null } }
}

const sendTextTo = (number, text, userId = null) => post(userId, number, { type: 'text', text: { preview_url: /https?:\/\//.test(text), body: String(text).slice(0, 4096) } })

async function sendTemplate(userId, number, tpl, values = {}) {
  if (!tpl?.usable) throw Object.assign(new Error('Este modelo ainda não pode ser enviado.'), { status: 400, code: 'TEMPLATE', fatal: true })
  const missing = templates.missingVars(tpl, values)
  if (missing.length) throw Object.assign(new Error(`Preencha o campo ${missing.map((v) => `{{${v}}}`).join(', ')} do modelo.`), { status: 400, code: 'TEMPLATE_VALUES' })
  const components = templates.sendComponents(tpl, values)
  const r = await post(userId, number, { type: 'template', template: { name: tpl.name, language: { code: tpl.language }, ...(components.length ? { components } : {}) } })
  return { ...r, text: templates.render(tpl, values) }
}

// kind: image | audio | video | document. O arquivo sobe para a Meta e vai pelo id.
async function sendMedia(userId, number, { kind, buffer, mime, filename, caption }) {
  const e = need(userId)
  const form = new FormData()
  form.append('messaging_product', 'whatsapp')
  form.append('type', mime)
  form.append('file', new Blob([buffer], { type: mime }), filename || 'arquivo')
  const up = await graph('post', `${e.phoneNumberId}/media`, { token: e.token, data: form, timeout: 60_000 })
  const body = { id: up.id }
  if (caption && kind !== 'audio') body.caption = String(caption).slice(0, 1024)
  if (kind === 'document') body.filename = filename || 'arquivo'
  if (kind === 'audio' && /ogg/i.test(mime)) body.voice = true
  return post(userId, number, { type: kind, [kind]: body })
}

const sendMediaLink = (userId, number, { kind, url, filename, caption }) =>
  post(userId, number, { type: kind, [kind]: { link: url, ...(caption ? { caption } : {}), ...(kind === 'document' ? { filename: filename || 'arquivo' } : {}) } })

// Baixa um arquivo recebido. O link da Meta vale 5 minutos e exige o token; por isso só
// mandamos o token para endereço da própria Meta.
const MAX_MEDIA = 16 * 1024 * 1024 // a VM tem 1 GB de memória
async function downloadMedia(userId, mediaId) {
  const e = need(userId)
  const info = await graph('get', String(mediaId), { token: e.token })
  const host = new URL(info.url).hostname
  if (!/(^|\.)(fbsbx\.com|facebook\.com|whatsapp\.net|fbcdn\.net)$/.test(host)) throw new Error(`endereço de mídia inesperado (${host})`)
  if (Number(info.file_size) > MAX_MEDIA) throw new Error('arquivo grande demais')
  const r = await axios.get(info.url, { responseType: 'arraybuffer', headers: { Authorization: `Bearer ${e.token}` }, timeout: 45_000, maxContentLength: MAX_MEDIA })
  return { buffer: Buffer.from(r.data), mime: info.mime_type || 'application/octet-stream' }
}

/* ─── Modelos aprovados ────────────────────────────────────────────────────── */
function needWaba(userId) {
  const e = need(userId)
  if (!e.wabaId) throw Object.assign(new Error('Falta o ID da conta do WhatsApp (WABA). Conecte de novo em Integrações e preencha esse campo.'), { status: 400, code: 'NO_WABA' })
  return e
}

async function listTemplates(userId, { fresh = false } = {}) {
  const e = needWaba(userId), uid = String(userId), hit = lists.get(uid)
  if (!fresh && hit && Date.now() - hit.at < LIST_TTL) return hit.items
  const items = []
  let after
  for (let page = 0; page < 10; page++) {
    const data = await graph('get', `${e.wabaId}/message_templates`, {
      token: e.token, params: { fields: 'id,name,status,category,language,components,parameter_format,rejected_reason,quality_score', limit: 100, ...(after ? { after } : {}) },
    })
    items.push(...(data.data || []).map(templates.parse))
    after = data.paging?.next ? data.paging?.cursors?.after : null
    if (!after) break
  }
  lists.set(uid, { at: Date.now(), items })
  return items
}

async function findTemplate(userId, name, language) {
  const match = (t) => t.name === name && (!language || t.language === language)
  const found = (await listTemplates(userId)).find(match) || (await listTemplates(userId, { fresh: true })).find(match)
  if (!found) throw Object.assign(new Error('Este modelo não existe mais na sua conta da Meta.'), { status: 404, code: 'TEMPLATE', fatal: true })
  return found
}

async function createTemplate(userId, input) {
  const payload = templates.build(input)
  const e = needWaba(userId)
  const data = await graph('post', `${e.wabaId}/message_templates`, { token: e.token, data: payload })
  lists.delete(String(userId))
  return { id: data.id, name: payload.name, status: data.status || 'PENDING', category: data.category || payload.category }
}

async function deleteTemplate(userId, name) {
  if (!/^[a-z0-9_]+$/.test(String(name || ''))) throw Object.assign(new Error('Modelo inválido.'), { status: 400 })
  const e = needWaba(userId)
  await graph('delete', `${e.wabaId}/message_templates`, { token: e.token, params: { name } })
  lists.delete(String(userId))
}

const forgetTemplates = (userId) => lists.delete(String(userId))

/* ─── Boot: recarrega números conectados (integrations type='whatsapp_cloud') ─ */
function registerRow(row) {
  const cfg = row.config || {}, token = decryptSecret(cfg.token)
  if (!cfg.phone_number_id || !token) return false
  registerNumber({ userId: row.user_id, phoneNumberId: cfg.phone_number_id, token, wabaId: cfg.waba_id, displayNumber: cfg.display_number, coexist: cfg.coexist })
  return true
}

async function resumeNumbers() {
  if (!isConfigured) return
  try {
    const { data } = await supabase.from('integrations')
      .select('user_id, config').eq('type', 'whatsapp_cloud').eq('status', 'connected')
    for (const row of data || []) {
      if (registerRow(row)) console.log(`[wa-cloud] número ${row.config.phone_number_id} religado p/ user ${row.user_id}`)
    }
  } catch (e) {
    console.warn('[wa-cloud] resumeNumbers falhou:', e?.message ?? e)
  }
}

module.exports = {
  init, incoming, registerNumber, registerRow, unregisterFor, isActiveFor, entryFor, ownerOfPhoneId, ownersOfWaba, getStatus,
  graph, verifyCredentials, sendTextTo, sendTemplate, sendMedia, sendMediaLink, downloadMedia,
  listTemplates, findTemplate, createTemplate, deleteTemplate, forgetTemplates, resumeNumbers, emitIntegrationConnected,
  handleWebhookEvent: (body) => require('./whatsapp/cloudWebhook').handle(body),
}
