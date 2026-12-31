// Áudio, foto e arquivo mandados pelo Chat: guarda no bucket privado, envia pelo WhatsApp
// conectado (QR ou oficial) e só então grava a mensagem como enviada.
const { supabase } = require('../supabaseClient')
const { baileys } = require('../baileysClient')
const media = require('../media')
const usage = require('../usage')
const cloud = require('../whatsappCloudClient')
const { providerFor } = require('./send')
const { storeMedia } = require('./cloudWebhook')
const { digits, variants } = require('./phone')

const MAX = 10 * 1024 * 1024
const LABEL = { audio: '🎵 Mensagem de voz', image: '📷 Imagem' }
const TYPES = {
  image: ['image/jpeg', 'image/png', 'image/webp'],
  audio: ['audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac'],
}
const bad = (message) => Object.assign(new Error(message), { status: 400, code: 'INVALID' })

function check({ number, kind, data, mime, filename, caption }) {
  if (!['audio', 'image', 'document'].includes(kind)) throw bad('Tipo de arquivo inválido.')
  if (/^(ig|fb|tg)/i.test(String(number))) throw bad('Por enquanto, áudio e arquivo só saem pelo WhatsApp.')
  if (digits(number).length < 10) throw bad('Número inválido.')
  if (typeof data !== 'string' || !data) throw bad('O arquivo chegou vazio.')
  const buffer = Buffer.from(data, 'base64')
  if (!buffer.length) throw bad('O arquivo chegou vazio.')
  if (buffer.length > MAX) throw bad('O arquivo passou de 10 MB.')
  let base = String(mime || '').split(';')[0].trim().toLowerCase()
  if (!/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(base)) base = 'application/octet-stream'
  if (TYPES[kind] && !TYPES[kind].includes(base)) throw bad(kind === 'image' ? 'Use uma foto JPG, PNG ou WebP.' : 'O navegador gravou o áudio em um formato que o WhatsApp não aceita. Tente pelo Chrome ou Edge atualizado.')
  // Página da web guardada como arquivo não pode abrir como página.
  if (/html|svg|xml|javascript/.test(base)) base = 'application/octet-stream'
  const name = String(filename || '').replace(/[\\/\r\n\t"]/g, '_').trim().slice(-120) || 'arquivo'
  return { number: String(number), kind, buffer, mime: base, filename: name, caption: String(caption || '').trim().slice(0, 1024) }
}

async function send(user, body) {
  const userId = user.sub
  const f = check(body)
  require('../handoff').onCrmSend(userId, f.number).catch(() => {}) // você respondeu: a IA sai
  const provider = await providerFor(userId, f.number)
  const url = await storeMedia(userId, f.buffer, f.mime, f.kind === 'document' ? f.filename : null)

  let id
  try {
    id = await usage.metered(userId, async () => {
      if (provider === 'cloud') {
        const r = await cloud.sendMedia(userId, f.number, f)
        return r.key?.id
      }
      // O QR só toca Ogg como voz: áudio de outro formato (Safari antigo) vai como arquivo.
      if (f.kind === 'audio' && f.mime === 'audio/ogg') return (await baileys.post('/send/audio', { userId, number: f.number, audio: f.buffer.toString('base64') }, { timeout: 60_000, maxBodyLength: Infinity })).data?.key?.id
      const link = await media.signMedia(url, userId, 600)
      const { data } = f.kind === 'image'
        ? await baileys.post('/send/image', { userId, number: f.number, url: link, caption: f.caption }, { timeout: 60_000 })
        : await baileys.post('/send/document', { userId, number: f.number, url: link, filename: f.kind === 'audio' ? 'audio.m4a' : f.filename }, { timeout: 60_000 })
      return data?.key?.id
    })
  } catch (e) {
    const path = media.mediaPath(url)
    if (path) await supabase.storage.from(media.BUCKET).remove([path]).catch(() => {}) // não saiu: não guarda
    throw e
  }

  const now = new Date().toISOString()
  const content = f.kind === 'document' ? f.filename : f.caption || LABEL[f.kind]
  const { data: found } = await supabase.from('conversations').select('id').eq('user_id', userId).in('contact_phone', variants(f.number)).order('last_message_at', { ascending: false }).limit(1)
  const convId = found?.[0]?.id || null
  if (convId) await supabase.from('conversations').update({ last_message: content, last_message_at: now, updated_at: now }).eq('id', convId)
  const sender = require('../team/senderName')
  const row = {
    user_id: userId, conversation_id: convId, contact_phone: digits(f.number), content, direction: 'outbound', type: f.kind, media_url: url,
    status: 'sent', read: true, created_at: now, external_id: id ? (provider === 'cloud' ? id : `wa-${id}`) : null,
  }
  const [stamped] = await sender.stampForUser([row], user, 'POST')
  const { data: saved, error } = await supabase.from('messages').insert(stamped).select().single()
  if (error) console.warn('[chat] arquivo enviado, mas não gravado:', error.message)
  return saved || { ...row, id: id || null }
}

module.exports = { send, check, MAX }
