import { supabase } from '@/lib/supabase'
import {
  sendMessage as evoSend,
  sendWhatsAppAudio as evoAudioSend,
  getMessages,
} from '@/services/evolutionApi'
import api from '@/services/api'
import { channelOf } from '@/lib/channels'

const sendByChannel = async (phone, text, userId) => {
  const ch = channelOf(phone)
  if (ch === 'facebook' || ch === 'instagram') {
    const r = await api.post('/meta/send', { number: phone, text, userId }).then(r => r.data)
    if (!r.success) throw new Error(r.error || 'Falha ao enviar pela Meta')
    return r
  }
  if (ch === 'telegram') {
    const r = await api.post('/telegram/send', { number: phone, text, userId }).then(r => r.data)
    if (!r.success) throw new Error(r.error || 'Falha ao enviar pelo Telegram')
    return r
  }
  // WhatsApp — Evolution API (usa apenas dígitos)
  return evoSend(String(phone).replace(/\D/g, ''), text)
}

/* Converte um Blob de áudio gravado em base64 puro (sem prefixo data:) */
const blobToBase64 = (blob) => new Promise((resolve, reject) => {
  const fr = new FileReader()
  fr.onloadend = () => resolve(String(fr.result).split(',')[1] ?? '')
  fr.onerror = reject
  fr.readAsDataURL(blob)
})

/* A apikey, a URL e a instância da Evolution vivem só no backend proxy.
   O frontend não conhece mais nenhuma credencial da Evolution. */

/* ─── Supabase CRUD ───────────────────────────────────────────────────── */

// Canais e grupos do WhatsApp têm id "120363…": não são clientes (o servidor já não os grava mais).
const isChannelId = (phone) => /^120363\d{12,}$/.test(String(phone ?? ''))

// Conversas de um número de WhatsApp que não está mais conectado têm wa_line preenchido e
// ficam fora do Chat (server/waLine.js). Sem a coluna (supabase/wa_line.sql), lista tudo.
let lineColumn = true
export const fetchConversations = async (userId, { assignedTo } = {}) => {
  const run = (withLine) => {
    let q = supabase.from('conversations').select('*').eq('user_id', userId)
    if (withLine) q = q.is('wa_line', null)
    if (assignedTo) q = q.eq('assigned_to', assignedTo)
    return q.order('last_message_at', { ascending: false })
  }
  let { data, error } = await run(lineColumn)
  if (error && lineColumn && /wa_line/.test(error.message || '')) {
    lineColumn = false
    ;({ data, error } = await run(false))
  }
  if (error) throw error
  return (data ?? []).filter(c => !isChannelId(c.contact_phone))
}

export const fetchMessages = async (conversationId) => {
  const { data, error } = await supabase
    .from('messages')
    .select('*')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: true })
  if (error) throw error
  return data ?? []
}

export const sendChatMessage = async (userId, conversationId, contactPhone, content) => {
  const phone = String(contactPhone)
  const ch = channelOf(phone)

  // Salva otimisticamente no Supabase; o status é atualizado após o envio.
  const { data: msg, error } = await supabase
    .from('messages')
    .insert({ conversation_id: conversationId, user_id: userId, contact_phone: phone, content, direction: 'outbound', status: 'sent', channel: ch })
    .select()
    .single()
  if (error) throw error

  await supabase.from('conversations')
    .update({ last_message: content, last_message_at: new Date().toISOString() })
    .eq('id', conversationId)

  console.log('[Chat] Enviando para:', phone, '(canal:', ch + ')')
  let r
  try {
    r = await sendByChannel(phone, content, userId)
    console.log('[Chat] Resposta canal:', JSON.stringify(r))
  } catch (e) {
    console.error('[Chat] Envio falhou:', e.message)
    const err = new Error(e.message || `Falha ao enviar para ${ch}`)
    err.savedMsg = msg
    throw err
  }

  const ok = !!(r?.key?.id || r?.messageId || r?.success || r?.status === 'PENDING' || r?.status === 'success')
  // Guarda o ID externo (Cloud: messages[0].id) p/ casar status updates do webhook.
  const externalId = r?.messageId || r?.key?.id || null
  // WhatsApp Cloud manda o status real por webhook (sent→delivered→read/failed);
  // então marca só 'sent' (aceito) e deixa o webhook conduzir. Canais sem esse
  // retorno (Telegram) seguem com 'delivered' otimista.
  const okStatus = ch === 'whatsapp' ? 'sent' : 'delivered'
  await supabase.from('messages')
    .update({ status: ok ? okStatus : 'sent', ...(externalId ? { external_id: externalId } : {}) })
    .eq('id', msg.id)
  console.log('[Chat] Mensagem salva no Supabase')
  return msg
}

export const sendChatAudio = async (userId, conversationId, contactPhone, blob) => {
  const { data: msg, error } = await supabase
    .from('messages')
    .insert({ conversation_id: conversationId, user_id: userId, contact_phone: String(contactPhone), content: '🎵 Mensagem de voz', direction: 'outbound', status: 'sent', channel: 'whatsapp' })
    .select()
    .single()
  if (error) throw error

  await supabase.from('conversations')
    .update({ last_message: '🎵 Mensagem de voz', last_message_at: new Date().toISOString() })
    .eq('id', conversationId)

  const phone = String(contactPhone).replace(/\D/g, '')
  try {
    const b64 = await blobToBase64(blob)
    await evoAudioSend(phone, b64)
    supabase.from('messages').update({ status: 'delivered' }).eq('id', msg.id)
  } catch (e) { console.warn('[WA audio send offline]', e.message) }

  return msg
}

export const createConversation = async (userId, { contactName, contactPhone, contactChannel, initialMessage }) => {
  // Preserva o prefixo de canal (fb/ig/tg) — é ele que faz channelOf rotear o
  // envio. Só limpa para dígitos quando é um telefone puro (WhatsApp).
  const raw = String(contactPhone).trim()
  const phone = /^(fb|ig|tg)-?\d+$/i.test(raw) ? raw.toLowerCase() : raw.replace(/\D/g, '')
  let { data: conv, error } = await supabase
    .from('conversations')
    .upsert({
      user_id: userId,
      contact_name: contactName,
      contact_phone: phone,
      contact_channel: contactChannel ?? 'whatsapp',
      last_message: initialMessage ?? null,
      last_message_at: new Date().toISOString(),
      unread_count: 0, status: 'active',
    }, { onConflict: 'user_id,contact_phone' })
    .select().single()
  if (error) {
    // Se o upsert falhar, busca a conversa existente
    const { data: existing } = await supabase
      .from('conversations')
      .select('*')
      .eq('user_id', userId)
      .eq('contact_phone', phone)
      .single()
    if (!existing) throw error
    conv = existing
  }
  if (initialMessage) await sendChatMessage(userId, conv.id, contactPhone, initialMessage)
  return conv
}

export const markConversationRead = async (id) =>
  supabase.from('conversations').update({ unread_count: 0 }).eq('id', id)

/* Exclui a conversa (o número) e todas as suas mensagens. */
export const deleteConversation = async (conversationId) => {
  await supabase.from('messages').delete().eq('conversation_id', conversationId)
  const { error } = await supabase.from('conversations').delete().eq('id', conversationId)
  if (error) throw error
}

/* ─── WhatsApp helpers ────────────────────────────────────────────────── */

const toUnix = (ts) => {
  if (!ts) return 0
  if (typeof ts === 'number') return ts
  if (typeof ts === 'object' && 'low' in ts) return ts.low  // Protobuf Long
  return Number(ts) || 0
}

const extractText = (m) => {
  const msg = m?.message
  if (!msg) return ''
  return (
    msg.conversation ??
    msg.extendedTextMessage?.text ??
    msg.imageMessage?.caption ??
    msg.videoMessage?.caption ??
    (msg.imageMessage    ? '📷 Imagem'    : null) ??
    (msg.audioMessage   ? '🎵 Áudio'     : null) ??
    (msg.videoMessage   ? '🎬 Vídeo'     : null) ??
    (msg.documentMessage ? '📄 Documento' : null) ??
    (msg.stickerMessage ? '🎭 Sticker'   : null) ??
    ''
  )
}

/* ─── checkWhatsAppConnection ─────────────────────────────────────────── */
export const checkWhatsAppConnection = async () => {
  try {
    const data = await getInstanceStatus()
    const instances = Array.isArray(data) ? data : (data ? [data] : [])
    // O proxy responde por uma única instância, então basta a primeira.
    const inst = instances[0]
    return inst?.instance?.state === 'open' || inst?.instance?.status === 'open' || inst?.state === 'open'
  } catch { return false }
}

/* ─── loadConversationMessages ───────────────────────────────────────────
   Fetches and upserts messages for one conversation from Evolution API.
   Called when user clicks a conversation.
   ──────────────────────────────────────────────────────────────────────── */
export const loadConversationMessages = async (userId, conversationId, contactPhone) => {
  const jid = `${contactPhone}@s.whatsapp.net`
  console.log('[msgs] Loading for JID:', jid)

  let evoMsgs = []
  try {
    const raw = await getMessages(jid)
    evoMsgs = Array.isArray(raw) ? raw : (raw?.messages?.records ?? raw?.records ?? raw?.messages ?? [])
    console.log('[msgs] Evolution returned:', evoMsgs.length, 'messages')
  } catch (e) { console.warn('[msgs] Evolution offline:', e.message) }

  if (evoMsgs.length > 0) {
    const toUnixLocal = (ts) => {
      if (!ts) return 0
      if (typeof ts === 'number') return ts
      if (typeof ts === 'object' && 'low' in ts) return ts.low
      return Number(ts) || 0
    }
    const rows = evoMsgs
      .filter(m => m?.key?.id && extractText(m))
      .map(m => {
        const unix = toUnixLocal(m.messageTimestamp)
        return {
          conversation_id: conversationId,
          user_id: userId,
          content: extractText(m),
          direction: m.key?.fromMe ? 'outbound' : 'inbound',
          status: 'delivered',
          channel: 'whatsapp',
          external_id: m.key.id,
          created_at: unix ? new Date(unix * 1000).toISOString() : new Date().toISOString(),
        }
      })

    if (rows.length > 0) {
      const { error } = await supabase.from('messages')
        .upsert(rows, { onConflict: 'external_id', ignoreDuplicates: true })
      if (error) console.warn('[msgs] upsert warning:', error.message)
      else console.log('[msgs] upserted', rows.length, 'messages')
    }
  }

  const { data } = await supabase
    .from('messages')
    .select('*')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: true })
  return data ?? []
}
