// Por qual WhatsApp a mensagem sai: o oficial (Cloud API) ou o conectado por QR.
//
// Só um conectado → é ele. Os dois (números diferentes) → pelo número em que o cliente falou por
// último; contato que nunca escreveu sai pelo QR, porque no oficial texto livre seria recusado.
const { supabase, isConfigured } = require('../supabaseClient')
const { baileys } = require('../baileysClient')
const cloud = require('../whatsappCloudClient')

const { digits, variants } = require('./phone')
const fromCloud = (externalId) => /^wamid/i.test(String(externalId || ''))

const qrCache = new Map() // userId -> { at, value: { connected, phone } }
async function qrState(userId, deps = {}) {
  if (deps.qr) return deps.qr(userId)
  const hit = qrCache.get(userId)
  if (hit && Date.now() - hit.at < 60_000) return hit.value
  let value = { connected: false, phone: '' }
  try {
    const { data } = await baileys.get('/status', { params: { userId }, timeout: 5000 })
    value = { connected: ['connected', 'open'].includes(String(data?.status || data?.state || '').toLowerCase()) || data?.connected === true, phone: digits(data?.phone) }
  } catch { /* nó do WhatsApp fora do ar: conta como desconectado */ }
  qrCache.set(userId, { at: Date.now(), value })
  return value
}

async function lastInbound(userId, phone) {
  if (!isConfigured) return null
  const { data } = await supabase.from('messages').select('external_id, created_at').eq('user_id', userId).in('contact_phone', variants(phone))
    .in('direction', ['inbound', 'received']).order('created_at', { ascending: false }).limit(1)
  return data?.[0] || null
}

async function providerFor(userId, number, deps = {}) {
  if (!(deps.isActive || cloud.isActiveFor)(userId)) return 'qr'
  const qr = await qrState(userId, deps)
  if (!qr.connected) return 'cloud'
  const last = await (deps.lastInbound || lastInbound)(userId, digits(number)).catch(() => null)
  return fromCloud(last?.external_id) ? 'cloud' : 'qr'
}

async function sendText(userId, number, text, deps = {}) {
  const provider = await providerFor(userId, number, deps)
  if (provider === 'cloud') return { ...(await cloud.sendTextTo(number, text, userId)), provider }
  const r = await baileys.post('/send/text', { userId, number, text })
  return { ...r?.data, provider }
}

// Foto ou documento por link, com o texto junto (no QR, documento não leva legenda: o texto vai em seguida).
async function sendMediaUrl(userId, number, { kind, url, text }, deps = {}) {
  const provider = await providerFor(userId, number, deps)
  const filename = decodeURIComponent(String(url).split(/[?#]/)[0].split('/').pop() || 'documento')
  if (provider === 'cloud') return { ...(await cloud.sendMediaLink(userId, number, { kind, url, caption: text, filename })), provider }
  if (kind === 'image') return { ...(await baileys.post('/send/image', { userId, number, url, caption: text }))?.data, provider }
  const r = await baileys.post('/send/document', { userId, number, url, filename })
  if (text) await baileys.post('/send/text', { userId, number, text })
  return { ...r?.data, provider }
}

// Janela de 24 h do contato no oficial: conta da última mensagem dele que chegou pela Meta.
async function windowFor(userId, number, deps = {}) {
  const provider = await providerFor(userId, number, deps)
  if (provider !== 'cloud') return { official: false, open: true, until: null }
  const last = await (deps.lastInbound || lastInbound)(userId, digits(number)).catch(() => null)
  const until = fromCloud(last?.external_id) ? new Date(new Date(last.created_at).getTime() + 24 * 3600_000) : null
  return { official: true, open: Boolean(until && until > new Date()), until: until?.toISOString() || null }
}

const forgetQr = (userId) => qrCache.delete(userId)

module.exports = { providerFor, sendText, sendMediaUrl, windowFor, qrState, forgetQr, fromCloud, digits }
