// Freio de pedidos em memória (um processo só). Janela fixa por chave (conta ou IP).
// O IP vem do req.ip: só o Caddy está na frente (trust proxy = 1).
const { isPrivateIp } = require('./publicUrl')

const byIp = (req) => req.ip || req.socket?.remoteAddress || '?'
const byUser = (req) => (req.user?.member_id || req.user?.sub || byIp(req))

function rateLimit({ windowMs = 60_000, max, key = byIp, message = 'Muitos pedidos em pouco tempo. Aguarde 1 minuto e tente de novo.' }) {
  const hits = new Map() // chave → { n, reset }
  const limiter = (req, res, next) => {
    const now = Date.now()
    const k = key(req)
    if (key === byIp && isPrivateIp(k) && k !== '?') return next() // servidor do WhatsApp e testes locais
    let h = hits.get(k)
    if (!h || now >= h.reset) {
      if (hits.size > 10_000) for (const [x, v] of hits) if (now >= v.reset) hits.delete(x)
      h = { n: 0, reset: now + windowMs }
      hits.set(k, h)
    }
    if (++h.n > max) {
      res.setHeader('Retry-After', Math.ceil((h.reset - now) / 1000))
      return res.status(429).json({ error: message })
    }
    next()
  }
  return limiter
}

module.exports = { rateLimit, byIp, byUser }
