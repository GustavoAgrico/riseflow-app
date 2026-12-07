// /api/memory — memória do cliente e análises de conversa (por telefone).
//   GET    /?phone=           → { memory, insights }
//   POST   /analyze { phone } → analisa agora
//   PATCH  / { phone, facts, profile } → corrige/edita
//   DELETE /?phone=           → "esquecer cliente" (apaga memória e análises)
const { Router } = require('express')
const memory = require('../insights/memory')

const router = Router()
// Mesmo formato das conversas do WhatsApp (com DDI): "(11) 99999-0000" do CRM vira 5511999990000.
const phoneOf = (v) => {
  const d = String(v || '').replace(/\D/g, '').slice(0, 20)
  return d.length === 10 || d.length === 11 ? `55${d}` : d
}
const fail = (res, e, fallback) => {
  if (!e?.status) console.error('[memória]', fallback, e?.message)
  res.status(e?.status || 500).json({ error: e?.status ? e.message : fallback })
}

router.get('/', async (req, res) => {
  const phone = phoneOf(req.query.phone)
  if (!phone) return res.status(400).json({ error: 'Telefone obrigatório.' })
  try {
    const [mem, insights] = await Promise.all([memory.getMemory(req.user.sub, phone), memory.listInsights(req.user.sub, phone, 5)])
    res.json({ memory: mem || null, insights })
  } catch (e) {
    if (e.status === 503) return res.json({ memory: null, insights: [], unavailable: true })
    fail(res, e, 'Erro ao carregar a memória.')
  }
})

router.post('/analyze', async (req, res) => {
  const phone = phoneOf(req.body?.phone)
  if (!phone) return res.status(400).json({ error: 'Telefone obrigatório.' })
  try { res.json(await memory.runForContact(req.user.sub, phone, { manual: true, contactName: req.body?.name || null })) } catch (e) { fail(res, e, 'Erro ao analisar a conversa.') }
})

router.patch('/', async (req, res) => {
  const phone = phoneOf(req.body?.phone)
  if (!phone) return res.status(400).json({ error: 'Telefone obrigatório.' })
  try { res.json(await memory.editMemory(req.user.sub, phone, req.body || {})) } catch (e) { fail(res, e, 'Erro ao salvar a memória.') }
})

router.delete('/', async (req, res) => {
  const phone = phoneOf(req.query.phone)
  if (!phone) return res.status(400).json({ error: 'Telefone obrigatório.' })
  try { res.json(await memory.forget(req.user.sub, phone)) } catch (e) { fail(res, e, 'Erro ao apagar a memória.') }
})

module.exports = router
