// /api/crm-automations — gatilhos do CRM (3.2). Conta = sub do JWT (membros já mapeiam p/ o dono).
const { Router } = require('express')
const { isConfigured } = require('../supabaseClient')
const A = require('../crm/automations')

const router = Router()
const guard = (req, res, next) => (isConfigured ? next() : res.status(503).json({ error: 'Supabase não configurado' }))
const owner = (req) => req.user?.sub
const fail = (res, e) => res.status(e.status || 500).json({ error: e.message })
const isId = (s) => /^[0-9a-f-]{36}$/i.test(String(s || ''))

router.get('/', guard, async (req, res) => {
  try { res.json(await A.list(owner(req))) } catch (e) { fail(res, e) }
})
router.get('/runs', guard, async (req, res) => {
  try {
    const id = isId(req.query.automation_id) ? req.query.automation_id : null
    res.json(await A.runs(owner(req), { automationId: id, limit: Number(req.query.limit) || 40 }))
  } catch (e) { fail(res, e) }
})
router.post('/', guard, async (req, res) => {
  try { res.json(await A.create(owner(req), req.body || {})) } catch (e) { fail(res, e) }
})
router.patch('/:id', guard, async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ error: 'Gatilho não encontrado.' })
    res.json(await A.update(owner(req), req.params.id, req.body || {}))
  } catch (e) { fail(res, e) }
})
router.delete('/:id', guard, async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(404).json({ error: 'Gatilho não encontrado.' })
    res.json(await A.remove(owner(req), req.params.id))
  } catch (e) { fail(res, e) }
})

module.exports = router
