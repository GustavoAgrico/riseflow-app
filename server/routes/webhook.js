// Recebe os eventos da Evolution API e os repassa ao frontend via Socket.io.
// Esta rota é PÚBLICA (a Evolution não envia JWT). Opcionalmente protegida por
// WEBHOOK_TOKEN: se definido no .env, a Evolution deve incluir ?token=... na URL.
const { Router } = require('express')
const { handleIncomingMessage } = require('../flowEngine')
const { aiRespond } = require('../aiAttendant')
const { saveIncomingMessage } = require('../inbox')
const { emitToUser } = require('../realtime')
const safeEqual = require('../security/safeEqual')

const { WEBHOOK_TOKEN } = process.env

// jid (5511...@s.whatsapp.net / @lid) → número puro.
const jidToNumber = (jid) => String(jid || '').split('@')[0].split(':')[0]

/* Extrai um texto legível do objeto message da Evolution. */
const extractText = (m) => {
  const msg = m?.message
  if (!msg) return ''
  return (
    msg.conversation ??
    msg.extendedTextMessage?.text ??
    msg.imageMessage?.caption ??
    msg.videoMessage?.caption ??
    (msg.imageMessage ? '📷 Imagem' : null) ??
    (msg.audioMessage ? '🎵 Áudio' : null) ??
    (msg.videoMessage ? '🎬 Vídeo' : null) ??
    (msg.documentMessage ? '📄 Documento' : null) ??
    (msg.stickerMessage ? '🎭 Sticker' : null) ??
    ''
  )
}

/* Normaliza o nome do evento: "messages.upsert" | "MESSAGES_UPSERT" → "MESSAGES_UPSERT". */
const normalizeEvent = (raw) =>
  String(raw || '').toUpperCase().replace(/[.-]/g, '_')

/* A Evolution manda mensagens ora como objeto único, ora como { messages: [...] }. */
const toMessageArray = (data) => {
  if (!data) return []
  if (Array.isArray(data.messages)) return data.messages
  if (Array.isArray(data)) return data
  if (data.key) return [data] // objeto único de mensagem
  return []
}

/* `io` é injetado pelo index.js para que o handler possa emitir eventos. */
module.exports = function createWebhookRouter(io) {
  const router = Router()

  // Aceita /api/webhook e /api/webhook/<evento> (quando webhook_by_events=true,
  // a Evolution acrescenta o nome do evento no path, ex.: /api/webhook/messages-upsert).
  router.post(['/', '/:event'], (req, res) => {
    // Checagem opcional de token compartilhado.
    if (WEBHOOK_TOKEN && !safeEqual(req.query.token || req.headers['x-webhook-token'], WEBHOOK_TOKEN)) {
      return res.status(401).json({ error: 'webhook token inválido' })
    }

    const body = req.body || {}
    const event = normalizeEvent(body.event || req.params.event)
    // Multi-sessão: o wa-server envia o dono da sessão (user_id UUID). Sem ele,
    // cai no comportamento legado não escopado (instância única, em desativação).
    const userId = body.userId || body.data?.userId || null
    // Eventos com conteúdo vão só para a sala da conta dona da sessão. Sem dono
    // (Evolution antiga, instância única) não há para quem mandar — antes ia para
    // TODAS as contas conectadas.
    const emit = (name, payload) => { if (userId) emitToUser(userId, name, payload) }
    if (!userId && ['MESSAGES_UPSERT', 'CHATS_UPSERT', 'CONNECTION_UPDATE'].includes(event)) {
      console.warn(`[webhook] ${event} sem userId — não repassado ao navegador`)
    }

    try {
      if (event === 'MESSAGES_UPSERT') {
        for (const m of toMessageArray(body.data)) {
          const jid = m?.key?.remoteJid
          if (!jid) continue
          const fromMe = !!m.key?.fromMe
          const text = extractText(m)
          const pushName = m.pushName ?? ''
          emit('new_message', {
            jid,
            userId,
            message: { id: m.key?.id ?? null, fromMe, text, pushName, timestamp: m.messageTimestamp ?? null },
          })
          // Persiste a mensagem RECEBIDA já escopada ao dono da sessão (fonte única
          // no proxy; a Edge Function não é mais necessária no modelo multi-sessão).
          // Inclui a mídia hospedada (media_url/type) quando o wa-server a enviou.
          if (!fromMe && userId && (text || m.mediaUrl)) {
            saveIncomingMessage({ userId, phone: jidToNumber(jid), name: pushName, text, channel: 'whatsapp', mediaUrl: m.mediaUrl || null, type: m.messageType || 'text' })
              .catch((err) => console.error('[webhook] saveIncoming:', err?.message ?? err))
          }
          // Atendimento IA primeiro; se a IA respondeu, os funis não rodam para
          // esta mensagem (evita resposta dupla). A IA cede sozinha quando há
          // funil aguardando resposta ou conversa transferida para humano.
          // Fire-and-forget: não bloqueia a resposta do webhook.
          // Agente de Agendamento (quando ligado) vem antes do Atendente IA e dos funis.
          if (fromMe) {
            // Você respondeu pelo celular: a IA sai dessa conversa (eco do sistema é ignorado).
            if (userId) require('../handoff').onFromMe({ userId, jid, text }).catch((err) => console.warn('[webhook] humano:', err?.message ?? err))
            continue
          }
          // A mídia fica em bucket privado: o aviso ao responsável e a transcrição recebem um
          // link temporário (7 dias, para o responsável conseguir abrir o arquivo depois).
          const linkMedia = m.mediaUrl
            ? require('../media').signMedia(m.mediaUrl, userId, 7 * 86400).catch(() => null)
            : Promise.resolve(null)
          // Passagem para humano primeiro: pedido de pessoa / irritação nem chega à IA.
          linkMedia
            .then((mediaUrl) => require('../handoff').gate({ userId, jid, text, pushName, mediaUrl })
              .then((held) => (held ? true : require('../schedulingAgent/agent').onIncoming({ jid, text, pushName, fromMe, userId, mediaUrl, type: m.messageType || 'text' }))))
            .then((booked) => (booked ? true : aiRespond({ jid, text, pushName, fromMe, userId })))
            .then((handled) => (handled ? null : handleIncomingMessage({ jid, text, pushName, fromMe, userId })))
            .catch((err) => console.error('[webhook] IA/flowEngine:', err?.message ?? err))
        }
      } else if (event === 'HISTORY_BATCH') {
        // Histórico do pareamento: grava conversas/mensagens antigas sem IA, funis nem avisos.
        if (userId) {
          const { importHistory } = require('../inbox')
          importHistory({ userId, messages: body.data?.messages || [], missed: Boolean(body.data?.missed) })
            .then((r) => {
              console.log(`[history] ${userId}: ${r.messages} mensagens em ${r.conversations} conversas (${r.newConversations} novas)`)
              if (r.messages || r.newConversations) emitToUser(userId, 'history_synced', r)
            })
            .catch((err) => console.error('[webhook] histórico:', err?.message ?? err))
        }
      } else if (event === 'CHATS_UPSERT') {
        const chats = Array.isArray(body.data) ? body.data : [body.data].filter(Boolean)
        for (const chat of chats) emit('new_chat', { chat })
      } else if (event === 'CONNECTION_UPDATE') {
        emit('connection_update', { state: body.data?.state ?? body.data?.status ?? null, reason: body.data?.reason ?? null })
        // Caiu de verdade (removido no celular, restrito ou fora do ar): avisa a pessoa.
        require('../waConnection').onUpdate({ userId, state: body.data?.state, reason: body.data?.reason })
          .catch((err) => console.warn('[webhook] conexão WhatsApp:', err?.message ?? err))
        // Conectou um número diferente do anterior: as conversas do anterior saem do Chat.
        const cloud = require('../whatsappCloudClient').entryFor(userId)
        require('../whatsapp/send').forgetQr(userId)
        if (body.data?.state === 'open' && body.data?.phone && cloud) {
          // O oficial já usa este mesmo número: com os dois, cada mensagem chegaria duas vezes.
          if (jidToNumber(body.data.phone) === String(cloud.displayNumber || '').replace(/\D/g, '')) {
            require('../whatsapp/cloudSignup').leaveQr(userId).catch(() => {})
          }
        } else if (body.data?.state === 'open' && body.data?.phone) {
          require('../waLine').onConnected({ userId, phone: body.data.phone })
            .then((r) => { if (r?.changed) emit('history_synced', { lineChanged: true }) })
            .catch((err) => console.warn('[webhook] troca de número:', err?.message ?? err))
        }
      }
    } catch (err) {
      console.error('[webhook] erro ao processar evento:', err.message)
      // Ainda respondemos 200: erro de processamento não deve fazer a Evolution reenviar em loop.
    }

    // Responde rápido para a Evolution não considerar timeout.
    res.json({ ok: true })
  })

  return router
}
