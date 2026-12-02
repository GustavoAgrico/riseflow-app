// /api/pipeline — trocar as etapas do funil (CRM 3.4). Conta = sub do JWT.
const { Router } = require('express')
const { isConfigured } = require('../supabaseClient')
const { emitSalesUpdate } = require('../realtime')
const P = require('../crm/pipelineSetup')

const router = Router()
router.post('/apply', async (req, res) => {
  if (!isConfigured) return res.status(503).json({ error: 'Supabase não configurado' })
  try {
    const out = await P.apply(req.user?.sub, req.body || {})
    try { for (const t of ['pipeline_stages', 'clients', 'deals']) emitSalesUpdate(req.user?.sub, t) } catch { /* sem socket */ }
    res.json(out)
  } catch (e) { res.status(e.status || 500).json({ error: e.message }) }
})

module.exports = router
