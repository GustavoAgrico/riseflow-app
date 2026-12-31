// Rotas do canal WhatsApp Cloud API (oficial da Meta).
//
// PÚBLICAS (a Meta não envia JWT):
//   GET  /api/webhook/whatsapp   — verificação do webhook (hub.challenge)
//   POST /api/webhook/whatsapp   — eventos de mensagem (assinatura X-Hub-Signature-256)
//
// PROTEGIDAS (JWT do proxy), em /api/whatsapp-cloud:
//   connect, signup/finish, disconnect, status, window, templates, send-template
const crypto = require('crypto')
const { Router } = require('express')
const { isConfigured } = require('../supabaseClient')
const waCloud = require('../whatsappCloudClient')
const signup = require('../whatsapp/cloudSignup')
const templates = require('../whatsapp/cloudTemplates')
const { windowFor, digits } = require('../whatsapp/send')
const usage = require('../usage')

// Verify token e app secret podem ser próprios do WhatsApp ou reaproveitar os da
// Meta (FB/IG) se o mesmo app Meta for usado.
const VERIFY_TOKEN = process.env.WHATSAPP_VERIFY_TOKEN || process.env.META_VERIFY_TOKEN
const APP_SECRET = process.env.WHATSAPP_APP_SECRET || process.env.META_APP_SECRET

/* ─── Webhook público ─────────────────────────────────────────────────────── */
const webhookRouter = Router()

// GET — verificação do webhook no painel da Meta (echo do hub.challenge).
webhookRouter.get('/', (req, res) => {
  const mode = req.query['hub.mode']
  const token = req.query['hub.verify_token']
  const challenge = req.query['hub.challenge']
  if (mode === 'subscribe' && VERIFY_TOKEN && token === VERIFY_TOKEN) {
    console.log('[wa-cloud] webhook verificado pelo painel da Meta')
    return res.status(200).send(challenge)
  }
  res.sendStatus(403)
})

// Assinatura: X-Hub-Signature-256 = 'sha256=' + HMAC-SHA256(app_secret, corpo cru).
// req.rawBody é capturado pelo express.json({ verify }) no index.js.
function validSignature(req) {
  if (!APP_SECRET) {
    console.warn('[wa-cloud] APP_SECRET ausente — assinatura do webhook NÃO validada (só aceito em dev)')
    return process.env.NODE_ENV !== 'production'
  }
  const header = String(req.headers['x-hub-signature-256'] || '')
  if (!header.startsWith('sha256=') || !req.rawBody) return false
  const expected = 'sha256=' + crypto.createHmac('sha256', APP_SECRET).update(req.rawBody).digest('hex')
  try {
    return crypto.timingSafeEqual(Buffer.from(header), Buffer.from(expected))
  } catch {
    return false // tamanhos diferentes
  }
}

// POST — eventos de mensagens (object='whatsapp_business_account').
webhookRouter.post('/', (req, res) => {
  if (!validSignature(req)) {
    console.warn('[wa-cloud] webhook com assinatura inválida — descartado')
    return res.sendStatus(401)
  }
  // Responde 200 imediato (a Meta exige resposta rápida) e processa async.
  res.sendStatus(200)
  waCloud.handleWebhookEvent(req.body)
    .catch((err) => console.error('[wa-cloud] erro ao processar webhook:', err?.message ?? err))
})

/* ─── Rotas protegidas ─────────────────────────────────────────────────────── */
const router = Router()
const run = (fn) => async (req, res) => {
  const userId = req.user?.sub
  if (!userId) return res.status(401).json({ error: 'Sessão não identificada.' })
  if (!isConfigured) return res.status(503).json({ error: 'Servidor sem banco de dados: canal indisponível.' })
  try { res.json(await fn(req, userId)) } catch (err) {
    if (!err.status) console.warn('[wa-cloud] rota:', err?.message ?? err)
    res.status(err.status && err.status < 600 ? err.status : 400).json({ error: err.message || 'Não deu certo. Tente de novo.', ...(err.code ? { code: err.code } : {}) })
  }
}
const invalid = (message) => Object.assign(new Error(message), { status: 400, code: 'INVALID' })

// Conexão manual: { phoneNumberId, token, wabaId? }.
router.post('/connect', run((req, userId) => {
  const { phoneNumberId, token, wabaId } = req.body || {}
  if (!phoneNumberId || !token) throw invalid('O ID do número e o token são obrigatórios.')
  return signup.connectManual({ userId, phoneNumberId: String(phoneNumberId).trim(), token: String(token).trim(), wabaId: wabaId ? String(wabaId).trim() : null }).then((r) => ({ ok: true, ...r }))
}))
// Fim da conexão pelo fluxo da Meta (mesmo número no celular e no CRM).
router.post('/signup/finish', run((req, userId) => {
  const { code, phoneNumberId, wabaId, coexist } = req.body || {}
  const id = (v) => (/^\d{5,25}$/.test(String(v || '')) ? String(v) : null)
  return signup.finishSignup({ userId, code: String(code || ''), phoneNumberId: id(phoneNumberId), wabaId: id(wabaId), coexist: coexist === true }).then((r) => ({ ok: true, ...r }))
}))
router.post('/disconnect', run((req, userId) => signup.disconnect(userId).then(() => ({ ok: true }))))
router.get('/status', run(async (req, userId) => ({ ...waCloud.getStatus(userId), signup: signup.signupConfig() })))

// Janela de 24 h de um contato (o Chat avisa quando só cabe modelo aprovado).
router.get('/window', run((req, userId) => windowFor(userId, String(req.query.phone || ''))))

// Modelos aprovados.
router.get('/templates', run(async (req, userId) => ({ templates: await waCloud.listTemplates(userId, { fresh: req.query.fresh === '1' }) })))
router.post('/templates', run((req, userId) => waCloud.createTemplate(userId, req.body || {})))
router.delete('/templates/:name', run((req, userId) => waCloud.deleteTemplate(userId, req.params.name).then(() => ({ ok: true }))))

// Envia um modelo para um contato, pelo Chat: { number, name, language, values, contactName }.
router.post('/send-template', run(async (req, userId) => {
  const { number, name, language, values, contactName } = req.body || {}
  if (digits(number).length < 10) throw invalid('Número inválido.')
  const tpl = await waCloud.findTemplate(userId, String(name || ''), language)
  if (tpl.category === 'MARKETING' && !(await require('../lgpd/consent').canMarket(userId, { phone: number }))) throw invalid('Este contato pediu para não receber mensagens (LGPD).')
  const out = await usage.metered(userId, () => waCloud.sendTemplate(userId, number, tpl, templates.contactValues(tpl, { name: contactName, phone: digits(number) }, values || {})))
  require('../handoff').onCrmSend(userId, number).catch(() => {})
  await require('../flowEngine').saveSentMessage({ jid: digits(number), userId, contact: { name: contactName }, sender: req.user }, out.text, out.key?.id)
  return { ok: true, text: out.text }
}))

module.exports = router
module.exports.webhookRouter = webhookRouter
