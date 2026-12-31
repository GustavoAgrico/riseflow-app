// Rotas de mensagens (proxy do servidor WhatsApp interno / Baileys).
// Prefixos de canal: "tg…" = Telegram (bot), "fb…"/"ig…" = Meta (página);
// qualquer outro número vai pro Baileys (WhatsApp).
const { Router } = require('express')
const { baileys } = require('../baileysClient')
const telegram = require('../telegramClient')
const meta = require('../metaClient')
const { sendText } = require('../whatsapp/send')

const usage = require('../usage')
const { assertPublicUrl } = require('../security/publicUrl')

const router = Router()
const fail = (res, err) => res.status(err.status || 400).json({ error: err.message, ...(err.code ? { code: err.code } : {}) })

// GET /api/messages → histórico de TODAS as mensagens (usado na sincronização/stats).
// O Baileys (multi-file auth) NÃO persiste histórico: as mensagens recebidas/enviadas
// fluem via webhook → Supabase (realtime). Aqui devolvemos lista vazia; o frontend
// trata isso normalmente (0 conversas a importar numa instância nova é o esperado).
router.get('/', (req, res) => {
  res.json([])
})

// GET /api/messages/:jid → mensagens de um contato. Mesmo motivo acima: vazio.
router.get('/:jid', (req, res) => {
  res.json([])
})

// POST /api/messages/send → envia uma mensagem de texto.
// Body esperado: { number: "5511999999999", text: "olá" }
router.post('/send', async (req, res, next) => {
  try {
    const { number, text } = req.body || {}
    if (!number || !text) {
      return res
        .status(400)
        .json({ error: 'Campos obrigatórios: "number" e "text".' })
    }

    // Você respondeu pelo CRM (qualquer canal): a IA sai dessa conversa.
    require('../handoff').onCrmSend(req.user.sub, number).catch(() => {})

    // Telegram: contato "tg<chatId>" → envia pelo bot conectado.
    if (telegram.isTelegramNumber(number)) {
      try {
        return res.json(await usage.metered(req.user.sub, () => telegram.sendTextTo(number, text, req.user.sub)))
      } catch (err) {
        return fail(res, err)
      }
    }

    // Meta: contato "fb<PSID>"/"ig<IGSID>" → envia pela página conectada.
    if (meta.isMetaNumber(number)) {
      try {
        return res.json(await usage.metered(req.user.sub, () => meta.sendTextTo(number, text, req.user.sub)))
      } catch (err) {
        return fail(res, err)
      }
    }

    // WhatsApp: oficial (Cloud API) ou QR, o que estiver conectado → { success, key, provider }
    res.json(await usage.metered(req.user.sub, () => sendText(req.user.sub, number, text)))
  } catch (err) {
    if (err.code) return err.isAxiosError ? next(err) : fail(res, err)
    next(err)
  }
})

// POST /api/messages/send-audio → envia nota de voz.
// Body esperado: { number, audio } (audio = base64 sem prefixo data: ou URL).
router.post('/send-audio', async (req, res, next) => {
  try {
    const { number, audio } = req.body || {}
    if (!number || !audio) {
      return res
        .status(400)
        .json({ error: 'Campos obrigatórios: "number" e "audio".' })
    }

    // Áudio por link: só endereço público (o servidor do WhatsApp é quem baixa).
    if (/^\s*[a-z][a-z0-9+.-]*:/i.test(String(audio).slice(0, 40)) && !/^\s*data:/i.test(String(audio))) {
      try { assertPublicUrl(audio) } catch (e) { return res.status(400).json({ error: e.message }) }
    }
    const { data } = await usage.metered(req.user.sub, () => baileys.post('/send/audio', { userId: req.user.sub, number, audio: String(audio) }))
    res.json(data)
  } catch (err) {
    if (err.code === 'PLAN_LIMIT') return fail(res, err)
    next(err)
  }
})

// POST /api/messages/send-media → áudio, foto ou arquivo mandado pelo Chat.
// Body: { number, kind: 'audio'|'image'|'document', data: base64, mime, filename, caption, name }
router.post('/send-media', async (req, res) => {
  try {
    const saved = await require('../whatsapp/chatMedia').send(req.user, req.body || {})
    res.json(saved)
  } catch (err) {
    const detail = err.response?.data?.error
    fail(res, detail ? new Error(detail) : err)
  }
})

module.exports = router
