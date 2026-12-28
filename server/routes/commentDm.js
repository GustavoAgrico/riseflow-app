// /api/comment-dm — "Comente QUERO e receba no Direct" (server/commentDm.js).
// Escopo sempre pelo sub do JWT (membros caem na conta do dono).
const { Router } = require('express')
const { isConfigured } = require('../supabaseClient')
const cdm = require('../commentDm')
const meta = require('../metaClient')

const router = Router()
const MIGRATION = 'Rode supabase/comment_dm.sql no Supabase para ativar o "Comente e receba".'

router.use((req, res, next) => {
  if (!isConfigured) return res.status(503).json({ error: 'Supabase não configurado' })
  if (!req.user?.sub) return res.status(401).json({ error: 'Não autenticado' })
  next()
})

const fail = (res, e) => {
  if (cdm.isMissing(e)) return res.status(409).json({ error: MIGRATION, code: 'migration_missing' })
  const status = e?.status && e.status < 600 ? e.status : 500
  if (status >= 500) console.error('[comente-receba]', e?.message ?? e)
  res.status(status).json({ error: status === 500 ? 'Falha no "Comente e receba".' : e.message })
}
const run = (fn) => async (req, res) => { try { res.json(await fn(req)) } catch (e) { fail(res, e) } }

const channelsOf = (userId) => ({
  instagram: meta.getStatus(userId, 'instagram'),
  facebook: meta.getStatus(userId, 'facebook'),
})

router.get('/summary', run(async (req) => ({ ...(await cdm.summary(req.user.sub)), channels: channelsOf(req.user.sub) })))
router.post('/triggers', run((req) => cdm.createTrigger(req.user.sub, req.body || {})))
router.put('/triggers/:id', run((req) => cdm.updateTrigger(req.user.sub, req.params.id, req.body || {})))
router.delete('/triggers/:id', run((req) => cdm.deleteTrigger(req.user.sub, req.params.id)))

// Dispara para quem comentou a palavra nos últimos 7 dias / tenta de novo os que falharam.
router.post('/triggers/:id/past', run((req) => cdm.sendToPast(req.user.sub, req.params.id)))
router.post('/retry-failed', run(async (req) => cdm.startRetry(req.user.sub)))

// A Meta já deixa mandar Direct para qualquer pessoa? 'ok' | 'blocked' | 'unknown'
router.get('/access', run(async (req) => {
  const page = meta.pageOf(req.user.sub, 'instagram')
  return { state: page ? await require('../metaSync').checkAccess({ ...page, channel: 'instagram' }) : 'unknown' }
}))

// Posts recentes do canal (para o gatilho de um post específico).
router.get('/media', async (req, res) => {
  const channel = req.query.channel === 'facebook' ? 'facebook' : 'instagram'
  const page = meta.pageOf(req.user.sub, channel)
  if (!page) return res.status(409).json({ error: `Conecte o ${channel === 'instagram' ? 'Instagram' : 'Facebook'} em Integrações primeiro.`, code: 'not_connected' })
  try { res.json(await cdm.recentMedia(page, channel)) }
  catch (e) { res.status(502).json({ error: `A Meta não devolveu os posts: ${e?.response?.data?.error?.message || e.message}` }) }
})

module.exports = router
