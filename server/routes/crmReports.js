// /api/crm-reports — perdas e ciclo de venda (CRM 3.3). Conta = sub do JWT.
const { Router } = require('express')
const { isConfigured } = require('../supabaseClient')
const R = require('../crm/reports')

const router = Router()
router.get('/', async (req, res) => {
  if (!isConfigured) return res.status(503).json({ error: 'Supabase não configurado' })
  try { res.json(await R.report(req.user?.sub, { days: req.query.days })) }
  catch (e) { res.status(e.status || 500).json({ error: e.message || 'Erro ao montar o relatório.' }) }
})

module.exports = router
