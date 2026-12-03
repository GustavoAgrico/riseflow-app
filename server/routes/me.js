// /api/me — perfil da pessoa logada e seus favoritos (server/profile/me.js).
const { Router } = require('express')
const { isConfigured } = require('../supabaseClient')
const me = require('../profile/me')

const router = Router()
const MIGRATION = 'Rode supabase/user_profiles.sql no Supabase para ativar o perfil e os favoritos.'

router.use((req, res, next) => {
  if (!isConfigured) return res.status(503).json({ error: 'Supabase não configurado' })
  if (!req.user?.sub) return res.status(401).json({ error: 'Não autenticado' })
  next()
})

const run = (fn) => async (req, res) => {
  try { res.json(await fn(req)) } catch (e) {
    if (me.isMissing(e)) return res.status(409).json({ error: MIGRATION, code: 'migration_missing' })
    const status = e?.status && e.status < 600 ? e.status : 500
    if (status >= 500) console.error('[perfil]', e?.message ?? e)
    res.status(status).json({ error: status === 500 ? 'Falha ao salvar o perfil.' : e.message })
  }
}

router.get('/', run((req) => me.get(req.user)))
router.put('/', run((req) => me.save(req.user, req.body || {})))
router.put('/favorites', run((req) => me.setFavorites(req.user, req.body?.favorites)))

// Exportar meus dados (Configurações → Dados). Só o dono; membros recebem 403 com explicação.
const exporter = require('../account/exportData')
const ownerOnly = (req, res, next) => (exporter.isOwner(req.user) ? next() : res.status(403).json({ error: 'Só o dono da conta pode exportar todos os dados.' }))
router.get('/export/preview', ownerOnly, async (req, res) => {
  try { res.json(await exporter.preview(req.user)) } catch (e) { console.error('[exportar]', e?.message ?? e); res.status(500).json({ error: 'Não foi possível contar os dados.' }) }
})
router.get('/export', ownerOnly, async (req, res) => {
  try {
    const data = await exporter.exportAll(req.user)
    res.setHeader('Content-Disposition', `attachment; filename="${exporter.filename()}"`)
    res.setHeader('Cache-Control', 'no-store')
    res.type('application/json').send(JSON.stringify(data, null, 2))
  } catch (e) { console.error('[exportar]', e?.message ?? e); res.status(500).json({ error: 'Não foi possível gerar a exportação.' }) }
})

module.exports = router
