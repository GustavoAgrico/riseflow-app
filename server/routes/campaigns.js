// /api/campaigns — iniciar e pausar o envio no servidor. Só o dono da campanha.
const { Router } = require('express')
const { supabase, isConfigured } = require('../supabaseClient')
const campaignEngine = require('../campaignEngine')

const router = Router()
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

router.use((req, res, next) => {
  if (!isConfigured) return res.status(503).json({ error: 'Supabase não configurado' })
  if (!req.user?.sub) return res.status(401).json({ error: 'Não autenticado' })
  next()
})
router.param('id', (req, res, next, id) => (UUID.test(id) ? next() : res.status(404).json({ error: 'Campanha não encontrada' })))

router.post('/:id/pause', async (req, res) => {
  try {
    const paused = await campaignEngine.pauseCampaign(req.params.id, req.user.sub)
    if (!paused) return res.status(404).json({ error: 'Campanha não encontrada' })
    res.json({ ok: true })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

router.post('/:id/send', async (req, res) => {
  try {
    const { data: camp } = await supabase.from('campaigns').select('*').eq('id', req.params.id).eq('user_id', req.user.sub).maybeSingle()
    if (!camp) return res.status(404).json({ error: 'Campanha não encontrada' })
    campaignEngine.runCampaign(camp).catch(() => {})
    res.json({ ok: true, message: 'Campanha iniciada no servidor' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

module.exports = router
