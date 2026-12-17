// /api/team-invites — a pessoa convidada decide se entra na equipe (ver team/membership.js).
//   GET  /             → convites esperando resposta
//   POST /:id/accept   → entra na equipe (o próximo token do proxy já sai com a conta do dono)
//   POST /:id/decline  → recusa; o convite não aparece mais
//   POST /leave        → sai da equipe e volta para a própria conta
const { Router } = require('express')
const supaAuth = require('../middleware/supaAuth')
const membership = require('../team/membership')

const router = Router()
router.use(supaAuth)
router.use((req, res, next) => (req.mfaState.satisfied
  ? next()
  : res.status(403).json({ error: 'Confirme a verificação em duas etapas primeiro.', mfa_required: true })))

const handle = (fn) => async (req, res) => {
  try { res.json(await fn(req)) } catch (e) {
    if (!e?.status) console.error('[convites]', e?.message ?? e)
    res.status(e?.status || 500).json({ error: e?.status ? e.message : 'Não foi possível concluir. Tente de novo.' })
  }
}

router.get('/', handle(async (req) => ({ invites: await membership.pendingInvites(req.supaUser) })))
router.post('/leave', handle(async (req) => { const r = await membership.leave(req.supaUser); require('../team/session').forget(); return r }))
router.post('/:id/accept', handle((req) => membership.accept(req.supaUser, req.params.id)))
router.post('/:id/decline', handle((req) => membership.decline(req.supaUser, req.params.id)))

module.exports = router
