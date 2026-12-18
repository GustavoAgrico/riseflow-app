// POST /api/media/sign { urls: [...] } → { urls: { endereço: link temporário | null } }
// Só assina arquivos da conta de quem pede (req.user.sub é a conta, também para membros).
const express = require('express')
const { signMany } = require('../media')

const router = express.Router()

router.post('/sign', async (req, res) => {
  const urls = Array.isArray(req.body?.urls) ? req.body.urls.filter((u) => typeof u === 'string' && u.length < 2000) : []
  if (!urls.length) return res.json({ urls: {} })
  if (urls.length > 200) return res.status(400).json({ error: 'Máximo de 200 arquivos por pedido.' })
  try {
    res.json({ urls: await signMany(urls, req.user?.sub) })
  } catch (e) {
    console.warn('[media] assinar:', e.message)
    res.status(502).json({ error: 'Não foi possível abrir os arquivos agora.' })
  }
})

module.exports = router
