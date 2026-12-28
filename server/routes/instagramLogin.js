// /api/instagram-login — conectar pelo Login do Instagram, e o webhook público desse app
// (/api/webhook/instagram). Ver server/instagramLogin.js.
const { Router } = require('express')
const L = require('../instagramLogin')
const meta = require('../metaClient')

const webhookRouter = Router()
webhookRouter.get('/', (req, res) => {
  const want = (process.env.IG_VERIFY_TOKEN || '').trim()
  if (want && req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === want) {
    console.log('[instagram-login] webhook verificado pelo painel da Meta')
    return res.status(200).type('text/plain').send(String(req.query['hub.challenge'] || ''))
  }
  res.sendStatus(403)
})
webhookRouter.post('/', (req, res) => {
  if (!L.validSignature(req.headers['x-hub-signature-256'], req.rawBody)) {
    console.warn('[instagram-login] aviso com assinatura inválida — descartado')
    return res.sendStatus(401)
  }
  res.sendStatus(200)
  meta.handleWebhookEvent(req.body, { login: true }).catch((e) => console.error('[instagram-login] aviso:', e?.message ?? e))
})

const router = Router()
// 401 aqui faria o app deslogar a pessoa: erro do Instagram nunca sai como 401.
const run = (fn) => async (req, res) => {
  try { res.json(await fn(req)) } catch (e) {
    const st = e.status && e.status !== 401 ? e.status : 500
    if (st >= 500) console.error('[instagram-login] rota:', e.message)
    res.status(st).json({ error: st === 500 ? 'Falha na conexão com o Instagram.' : e.message })
  }
}
router.get('/status', run((req) => L.status(req.user.sub)))
router.post('/connect', run(async (req) => ({ url: L.authUrl(req.user.sub) })))
router.post('/callback', run((req) => L.finishAuth(req.user.sub, req.body || {})))
router.post('/disconnect', run(async (req) => { await L.disconnect(req.user.sub); return { ok: true } }))

module.exports = router
module.exports.webhookRouter = webhookRouter
