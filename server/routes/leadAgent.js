// /api/lead-agent — Agente de Qualificação e Follow-up (server/leadAgent/agent.js).
// Escopo sempre pelo sub do JWT (membros caem na conta do dono).
const { Router } = require('express')
const { isConfigured } = require('../supabaseClient')
const agent = require('../leadAgent/agent')

const router = Router()
const MIGRATION = 'Rode supabase/lead_agent.sql no Supabase para ativar o Agente de Qualificação.'

router.use((req, res, next) => {
  if (!isConfigured) return res.status(503).json({ error: 'Supabase não configurado' })
  if (!req.user?.sub) return res.status(401).json({ error: 'Não autenticado' })
  next()
})

const fail = (res, e) => {
  if (e?.missing || agent.isMissing(e)) return res.status(409).json({ error: MIGRATION, code: 'migration_missing' })
  const status = e?.status && e.status < 600 ? e.status : 500
  if (status >= 500) console.error('[agente-leads]', e?.message ?? e)
  res.status(status).json({ error: status === 500 ? 'Falha no Agente de Qualificação.' : e.message })
}
const run = (fn) => async (req, res) => { try { res.json(await fn(req)) } catch (e) { fail(res, e) } }

router.get('/summary', run((req) => agent.summary(req.user.sub)))
router.put('/settings', run((req) => agent.saveSettings(req.user.sub, req.body || {})))
router.get('/leads', run((req) => agent.listLeads(req.user.sub, {
  status: ['active', 'all', 'qualifying', 'qualified', 'disqualified', 'cold'].includes(req.query.status) ? req.query.status : 'active',
  limit: Number(req.query.limit) || 100,
})))
router.patch('/leads/:id', run((req) => agent.updateLead(req.user.sub, req.params.id, req.body || {})))
router.get('/actions', run((req) => agent.listActions(req.user.sub, {
  status: ['pending', 'sent', 'all', 'failed', 'expired', 'rejected', 'skipped'].includes(req.query.status) ? req.query.status : 'pending',
  limit: Number(req.query.limit) || 100,
})))
router.post('/actions/:id/approve', run((req) => agent.approve(req.user.sub, req.params.id, req.body || {})))
router.post('/actions/:id/reject', run((req) => agent.reject(req.user.sub, req.params.id, req.body || {})))

// Analisa conversas antigas (no máximo uma vez por minuto por conta).
const lastScan = new Map()
router.post('/scan', async (req, res) => {
  const last = lastScan.get(req.user.sub) || 0
  if (Date.now() - last < 60_000) return res.status(429).json({ error: 'Aguarde um minuto antes de analisar de novo.' })
  lastScan.set(req.user.sub, Date.now())
  try {
    const days = Math.min(180, Math.max(1, Number(req.body?.days) || 60))
    res.json(await agent.backfill(req.user.sub, { days }))
  } catch (e) { lastScan.delete(req.user.sub); fail(res, e) }
})

module.exports = router
