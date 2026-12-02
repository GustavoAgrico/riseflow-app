// /api/lgpd — consentimento por contato (server/lgpd/consent.js).
// Escopo sempre pelo sub do JWT (membros caem na conta do dono); quem registrou = e-mail do login.
const { Router } = require('express')
const { isConfigured } = require('../supabaseClient')
const consent = require('../lgpd/consent')

const router = Router()
const MIGRATION = 'Rode supabase/lgpd_consent.sql no Supabase para ativar o consentimento LGPD.'

router.use((req, res, next) => {
  if (!isConfigured) return res.status(503).json({ error: 'Supabase não configurado' })
  if (!req.user?.sub) return res.status(401).json({ error: 'Não autenticado' })
  next()
})

const fail = (res, e) => {
  if (consent.isMissing(e)) return res.status(409).json({ error: MIGRATION, code: 'migration_missing' })
  const status = e?.status && e.status < 600 ? e.status : 500
  if (status >= 500) console.error('[lgpd]', e?.message ?? e)
  res.status(status).json({ error: status === 500 ? 'Falha no consentimento LGPD.' : e.message })
}
const run = (fn) => async (req, res) => { try { res.json(await fn(req)) } catch (e) { fail(res, e) } }
const actorOf = (req) => req.user.email || req.user.member_email || 'equipe'

router.get('/summary', run((req) => consent.summary(req.user.sub)))
router.put('/settings', run((req) => consent.saveSettings(req.user.sub, req.body || {})))
router.get('/clients/:id', run((req) => consent.forClient(req.user.sub, req.params.id)))

// Registro manual (ficha do cliente): { clientId?, phone?, email?, status, basis, evidence }
router.post('/record', run(async (req) => {
  const b = req.body || {}
  let { phone, email } = b
  if (b.clientId) {
    const c = await consent.forClient(req.user.sub, b.clientId) // valida que o cliente é da conta
    phone = phone ?? c.client.phone
    email = email ?? c.client.email
  }
  const out = await consent.record(req.user.sub, {
    phone, email, clientId: b.clientId || null, status: b.status, basis: b.basis || 'consentimento',
    source: b.source === 'formulario' || b.source === 'importacao' ? b.source : 'manual',
    evidence: b.evidence, actor: actorOf(req),
  })
  return b.clientId ? { ...out, ...(await consent.forClient(req.user.sub, b.clientId)) } : out
}))

// Prévia da campanha: quantos vão ser pulados. { channel, recipients: [{ phone, email }] }
router.post('/screen', run(async (req) => {
  const email = req.body?.channel === 'email'
  const list = (Array.isArray(req.body?.recipients) ? req.body.recipients : []).slice(0, 20000)
    .map((r, i) => ({ i, phone: email ? null : r?.phone, email: email ? r?.email : null }))
  const { blocked, settings } = await consent.screen(req.user.sub, list)
  return { total: list.length, blocked: blocked.length, strict: !!settings.strict_campaigns, footer: !!settings.optout_footer && !settings.missing, reasons: blocked.slice(0, 50).map(b => ({ i: b.i, reason: b.reason })) }
}))

router.get('/export.csv', async (req, res) => {
  try {
    const csv = await consent.exportLogCsv(req.user.sub)
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="consentimentos-${new Date().toISOString().slice(0, 10)}.csv"`)
    res.send(csv)
  } catch (e) { fail(res, e) }
})

// Pedido do titular: tudo o que a conta guarda sobre um telefone/e-mail (JSON para entregar a ele).
router.get('/titular', run((req) => consent.exportSubject(req.user.sub, { phone: req.query.phone, email: req.query.email })))

module.exports = router
