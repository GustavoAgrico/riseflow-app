// Passagem para humano: configuração e assumir/devolver conversa (ver server/handoff).
const express = require('express')
const H = require('../handoff')

const router = express.Router()
const phoneOf = (req) => H.contactKey(req.body?.phone)

router.get('/settings', async (req, res, next) => {
  try {
    const s = await H.getSettings(req.user.sub)
    res.json({ ...s, own_number: await H.ownNumber(req.user.sub) })
  } catch (e) { next(e) }
})

router.put('/settings', async (req, res, next) => {
  try { res.json(await H.saveSettings(req.user.sub, req.body || {})) } catch (e) { next(e) }
})

// Você assume: a IA (agente de agendamento e atendente) para de responder este contato.
router.post('/take', async (req, res, next) => {
  try {
    const phone = phoneOf(req)
    if (!phone) return res.status(400).json({ error: 'Informe o telefone da conversa.' })
    await H.takeOver(req.user.sub, phone)
    res.json({ ok: true, status: 'waiting_human' })
  } catch (e) { next(e) }
})

// Devolve para a IA.
router.post('/release', async (req, res, next) => {
  try {
    const phone = phoneOf(req)
    if (!phone) return res.status(400).json({ error: 'Informe o telefone da conversa.' })
    await H.release(req.user.sub, phone)
    res.json({ ok: true, status: 'active' })
  } catch (e) { next(e) }
})

// Mensagem de teste para o número do responsável.
router.post('/test', async (req, res) => {
  try {
    const s = await H.getSettings(req.user.sub)
    const r = await H.escalate({ userId: req.user.sub, phone: '5500000000000', name: 'Cliente de teste', reason: 'falar_com_pessoa', summary: 'Teste do aviso: quando um cliente precisar de você, chega assim.', stopAI: false },
      { force: true, noTicket: true, settings: { ...s, notify_whatsapp: true }, notify: () => {}, setStatus: async () => false, task: async () => {}, lines: ['Cliente: Oi, quero falar com uma pessoa'] })
    res.json({ ok: true, whatsapp: r.whatsapp || 0 })
  } catch (e) { res.status(400).json({ error: e.message }) }
})

module.exports = router
