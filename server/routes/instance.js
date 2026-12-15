// Rotas de gerenciamento da instância (status, conexão/QR, logout, webhook).
// Proxy do servidor WhatsApp interno (Baileys). Mantém o MESMO formato de resposta
// que o frontend já esperava da Evolution, para não exigir mudanças na UI.
const { Router } = require('express')
const { baileys } = require('../baileysClient')

const router = Router()

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const INSTANCE = 'riseflow'

// A sessão Baileys é keyed pelo user_id (multi-sessão). O JWT do proxy traz o
// UUID do usuário em req.user.sub — repassamos como ?userId= ao wa-server.
const uid = (req) => req.user?.sub || req.user?.id || null

// Converte o { status, phone, name } do Baileys no shape de fetchInstances da Evolution
// que o frontend (parseStatus / WhatsAppManagePanel) sabe ler.
const toEvolutionShape = (s) => {
  const open = s?.status === 'connected'
  // reconnecting = caiu há instantes e volta sozinho (o pareamento continua valendo)
  const state = open ? 'open' : ['reconnecting', 'blocked'].includes(s?.status) ? s.status : 'close'
  return [{
    instance: {
      instanceName: INSTANCE,
      state,
      status: state,
      profileName: s?.name || 'WhatsApp',
      owner: s?.phone ? `${s.phone}@s.whatsapp.net` : '',
      wuid: s?.phone || '',
    },
  }]
}

// GET /api/instance/status → estado da conexão do usuário.
router.get('/status', async (req, res, next) => {
  try {
    const userId = uid(req)
    if (!userId) return res.status(401).json({ error: 'não autenticado' })
    const { data } = await baileys.get('/status', { params: { userId } })
    res.json(toEvolutionShape(data))
  } catch (err) {
    next(err)
  }
})

// GET /api/instance/connect → retorna o QR Code (como imagem base64) para parear.
// Mapeia o /qr do Baileys para { base64 } — o que o extractQR do frontend espera.
router.get('/connect', async (req, res, next) => {
  try {
    const userId = uid(req)
    if (!userId) return res.status(401).json({ error: 'não autenticado' })
    let { data } = await baileys.get('/qr', { params: { userId } })
    if (data?.status === 'connected') {
      return res.json({ instance: { state: 'open' }, connected: true })
    }

    // Já pareado e voltando sozinho: pedir QR aqui só confundiria.
    if (data?.status === 'reconnecting') return res.json({ instance: { state: 'reconnecting' } })

    let img = data?.qrImage
    // Sessão nova/fechada ainda não tem QR: dispara o connect e aguarda o QR.
    if (!img) {
      await baileys.post('/reconnect', { userId }).catch(() => {})
      for (let i = 0; i < 8 && !img; i++) {
        await sleep(1000)
        const r = await baileys.get('/qr', { params: { userId } })
        if (r.data?.status === 'connected') {
          return res.json({ instance: { state: 'open' }, connected: true })
        }
        img = r.data?.qrImage
      }
    }

    res.json({ base64: img || null })
  } catch (err) {
    next(err)
  }
})

// GET /api/instance/qr → QR que está valendo agora (a tela troca sozinha quando ele muda).
router.get('/qr', async (req, res, next) => {
  try {
    const userId = uid(req)
    if (!userId) return res.status(401).json({ error: 'não autenticado' })
    const { data } = await baileys.get('/qr', { params: { userId } })
    res.json({ status: data?.status || null, base64: data?.qrImage || null })
  } catch (err) {
    next(err)
  }
})

// POST /api/instance/pair-code { number } → código de 8 letras para digitar no celular.
router.post('/pair-code', async (req, res, next) => {
  try {
    const userId = uid(req)
    if (!userId) return res.status(401).json({ error: 'não autenticado' })
    const { data } = await baileys.post('/pair-code', { userId, number: req.body?.number }, { timeout: 60_000 })
    res.json(data)
  } catch (err) {
    if (err.response?.data?.error) return res.status(409).json({ error: err.response.data.error })
    next(err)
  }
})

// DELETE /api/instance/logout → desconecta e apaga a sessão do usuário no Baileys.
router.delete('/logout', async (req, res, next) => {
  try {
    const userId = uid(req)
    if (!userId) return res.status(401).json({ error: 'não autenticado' })
    const { data } = await baileys.post('/logout', { userId })
    res.json(data)
  } catch (err) {
    next(err)
  }
})

// POST /api/instance/webhook → no-op.
// No modelo Baileys o webhook é fixo no próprio servidor (WEBHOOK_URL no .env do
// whatsapp-server, apontando para a Edge Function do Supabase). Não há nada para
// configurar remotamente; respondemos OK para a UI de Configurações não quebrar.
router.post('/webhook', (req, res) => {
  res.json({
    success: true,
    message: 'Webhook gerenciado pelo servidor Baileys (WEBHOOK_URL no .env do whatsapp-server).',
  })
})

module.exports = router
