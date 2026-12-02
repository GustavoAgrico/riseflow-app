// /api/routing — distribuição de leads por habilidade (server/team/routing.js).
// Escopo sempre pelo sub do JWT (membros caem na conta do dono).
const { Router } = require('express')
const { isConfigured } = require('../supabaseClient')
const routing = require('../team/routing')

const router = Router()
const MIGRATION = 'Rode supabase/lead_routing.sql no Supabase para ativar a distribuição por habilidade.'

router.use((req, res, next) => {
  if (!isConfigured) return res.status(503).json({ error: 'Supabase não configurado' })
  if (!req.user?.sub) return res.status(401).json({ error: 'Não autenticado' })
  next()
})

const fail = (res, e) => {
  if (routing.isMissing(e)) return res.status(409).json({ error: MIGRATION, code: 'migration_missing' })
  const status = e?.status && e.status < 600 ? e.status : 500
  if (status >= 500) console.error('[distribuição]', e?.message ?? e)
  res.status(status).json({ error: status === 500 ? 'Falha na distribuição de leads.' : e.message })
}
const run = (fn) => async (req, res) => { try { res.json(await fn(req)) } catch (e) { fail(res, e) } }

router.get('/summary', run((req) => routing.summary(req.user.sub)))
router.put('/settings', run((req) => routing.saveSettings(req.user.sub, req.body || {})))
router.put('/queues/:id', run((req) => routing.updateQueue(req.user.sub, req.params.id, req.body || {})))
router.put('/members/:id/skills', run((req) => routing.updateMemberSkills(req.user.sub, req.params.id, req.body?.skills)))
router.post('/simulate', run((req) => routing.simulate(req.user.sub, { text: String(req.body?.text || '').slice(0, 500), channel: req.body?.channel, campaign: req.body?.campaign || null })))
router.post('/assign', run((req) => routing.assign(req.user.sub, req.body?.conversationId, req.body?.memberId)))
router.post('/drain', run(async (req) => ({ assigned: await routing.drain(req.user.sub) })))

module.exports = router
