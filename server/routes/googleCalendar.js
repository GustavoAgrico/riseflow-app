// /api/google — conectar o Google Agenda (OAuth) e ver o estado da sincronização.
const { Router } = require('express')
const G = require('../googleCalendar')

const router = Router()

// 401 aqui faria o app deslogar a pessoa: erros do Google nunca saem como 401.
const fail = (res, e) => { console.error('[google-agenda] rota:', e.status || 500, e.message); const st = e.status === 401 ? 422 : (e.status || 500); res.status(st).json({ error: e.message || 'Erro no Google Agenda' }) }

router.get('/status', async (req, res) => {
  try { res.json(await G.status(req.user.sub)) } catch (e) { fail(res, e) }
})

router.post('/connect', (req, res) => {
  try { res.json({ url: G.authUrl(req.user.sub) }) } catch (e) { fail(res, e) }
})

// O Google devolve o usuário para <APP_URL>/google-agenda/retorno; aquela tela manda o code para cá.
router.post('/callback', async (req, res) => {
  try { const r = await G.finishAuth(req.user.sub, req.body || {}); console.log('[google-agenda] conectado:', req.user.sub.slice(0, 8)); res.json({ ok: true, ...r }) } catch (e) { fail(res, e) }
})

router.post('/disconnect', async (req, res) => {
  try { await G.disconnect(req.user.sub); res.json({ ok: true }) } catch (e) { fail(res, e) }
})

router.post('/sync', (req, res) => { G.kick(req.user.sub); res.json({ ok: true }) })

module.exports = router
