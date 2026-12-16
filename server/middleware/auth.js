// Middleware de autenticação JWT.
// Valida o header `Authorization: Bearer <token>` em todas as rotas protegidas. Para membro de
// equipe, confere também se ele continua na equipe e se o cargo permite a ação.
const jwt = require('jsonwebtoken')
const session = require('../team/session')
const { denial } = require('../team/permissions')

const { JWT_SECRET } = process.env

module.exports = function auth(req, res, next) {
  const header = req.headers.authorization || ''
  const [scheme, token] = header.split(' ')

  if (scheme !== 'Bearer' || !token) {
    return res
      .status(401)
      .json({ error: 'Token ausente. Use o header Authorization: Bearer <token>.' })
  }

  try {
    req.user = jwt.verify(token, JWT_SECRET, { clockTolerance: 30, algorithms: ['HS256'] })
  } catch (err) {
    return res.status(401).json({ error: 'Token inválido ou expirado.' })
  }
  if (!req.user.member_id) return next()

  return session.memberOf(req.user).then((member) => {
    if (!member) return res.status(401).json({ error: 'Seu acesso a esta equipe foi encerrado.', code: 'TEAM_ENDED' })
    const why = denial({ role: member.role, method: req.method, path: req.originalUrl })
    if (why) return res.status(403).json({ error: why, message: why })
    req.member = member
    next()
  }, (e) => {
    console.error('[auth] falha ao conferir o membro:', e?.message ?? e)
    res.status(503).json({ error: 'Não foi possível confirmar seu acesso agora. Tente de novo.' })
  })
}
