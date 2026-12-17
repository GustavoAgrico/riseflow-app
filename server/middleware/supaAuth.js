// Autentica pelo access token do Supabase (a PESSOA que fez login), não pelo JWT do
// proxy (cujo `sub` pode ser o dono da conta em que ela trabalha). Usado pelo 2FA e
// pelos convites de equipe.
const { supabase, isConfigured } = require('../supabaseClient')
const mfa = require('../mfa')

async function supaAuth(req, res, next) {
  if (!isConfigured) return res.status(503).json({ error: 'Supabase não configurado' })
  const [scheme, token] = String(req.headers.authorization || '').split(' ')
  if (scheme !== 'Bearer' || !token) return res.status(401).json({ error: 'Sessão ausente.' })
  try {
    const { data, error } = await supabase.auth.getUser(token)
    if (error || !data?.user) return res.status(401).json({ error: 'Sessão inválida ou expirada.' })
    req.supaUser = data.user
    req.supaToken = token
    req.mfaState = await mfa.evaluate(data.user, token)
    next()
  } catch (e) {
    res.status(401).json({ error: 'Falha ao validar a sessão.' })
  }
}

module.exports = supaAuth
