// /api/ai-keys — chaves de IA da conta (nunca devolve o valor).
//   GET  /            → { gemini, groq, claude, openai }: { label, set, hint, mismatch? }   (?test=1 testa no provedor)
//   PUT  /:provider   { key, force? } → testa e grava cifrada (dono/admin)
//   DELETE /:provider → apaga (dono/admin)
const { Router } = require('express')
const aiKeys = require('../aiKeys')
const orgs = require('../orgs')

const router = Router()
const tests = new Map()

router.get('/', async (req, res) => {
  const test = req.query.test === '1'
  if (test) {
    const last = tests.get(req.user.sub) || 0
    if (Date.now() - last < 20_000) return res.status(429).json({ error: 'Aguarde alguns segundos para testar de novo.' })
    tests.set(req.user.sub, Date.now())
  }
  try { res.json(await aiKeys.status(req.user.sub, { test })) } catch (e) { res.status(500).json({ error: e.message }) }
})

const canEdit = (req, res) => {
  if (orgs.atLeast(orgs.roleOf(req.user), 'admin')) return true
  res.status(403).json({ error: 'Só o dono ou um admin pode mudar as chaves de IA.' })
  return false
}

router.put('/:provider', async (req, res) => {
  if (!canEdit(req, res)) return
  try { res.json(await aiKeys.save(req.user.sub, req.params.provider, req.body?.key, { force: Boolean(req.body?.force) })) }
  catch (e) { res.status(e.status || 500).json({ error: e.message, mismatch: e.mismatch, test: e.test }) }
})

router.delete('/:provider', async (req, res) => {
  if (!canEdit(req, res)) return
  try { res.json(await aiKeys.save(req.user.sub, req.params.provider, '')) }
  catch (e) { res.status(e.status || 500).json({ error: e.message }) }
})

module.exports = router
