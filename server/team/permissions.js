// O que cada cargo pode MUDAR pelo servidor. Espelha src/constants/access.js (o que cada um vê):
// antes a regra só existia na tela, e um atendente conseguia, chamando a API direto, virar
// Admin, trocar configurações da conta ou desconectar o WhatsApp.
// Dono da conta: tudo. Membro: Admin ⊇ Supervisor ⊇ Atendente.

const roleOf = (text) => {
  const r = String(text || '').trim().toLowerCase()
  if (r === 'admin' || r === 'administrador') return 'admin'
  return r === 'supervisor' ? 'supervisor' : 'atendente'
}

const OWNER = 'Só o dono da conta pode fazer isso.'
const ADMIN = 'Só o dono da conta ou um Admin pode fazer isso.'

const isWrite = (m) => !['GET', 'HEAD', 'OPTIONS'].includes(m)

// [caminho depois de /api, métodos ('*' = todos, 'w' = só escrita), quem pode]
const ROUTES = [
  [/^\/billing(\/|$)/, 'w', 'owner'],
  [/^\/access-requests(\/|$)/, 'w', 'owner'],
  [/^\/instance\/(connect|qr|pair-code|logout|webhook)/, '*', 'admin'], // GET também: abre o QR da conta
  [/^\/telegram\/(connect|disconnect)/, '*', 'admin'],
  [/^\/whatsapp-cloud\/(connect|disconnect|signup)/, '*', 'admin'],
  [/^\/whatsapp-cloud\/templates/, 'w', 'admin'],
  [/^\/meta\/(connect|disconnect|oauth)/, '*', 'admin'],
  [/^\/instagram-login\/(connect|callback|disconnect)/, '*', 'admin'],
  [/^\/google\/(connect|callback|disconnect)/, '*', 'admin'],
  [/^\/email\/test/, 'w', 'admin'],
  [/^\/ai-keys(\/|$)/, 'w', 'admin'],
  [/^\/calendar\/token\/regenerate/, 'w', 'admin'],
  [/^\/crm-automations(\/|$)/, 'w', 'admin'],
  [/^\/comment-dm(\/|$)/, 'w', 'admin'],
  [/^\/prospecting(\/|$)/, 'w', 'admin'],
  [/^\/pipeline(\/|$)/, 'w', 'admin'],
  [/^\/routing\/(settings|queues|members)/, 'w', 'admin'],
  [/^\/lgpd\/settings/, 'w', 'admin'],
  [/^\/lgpd\/(export|titular)/, '*', 'admin'],
  [/^\/voice-agent\/?$/, 'w', 'admin'],
  [/^\/voice-agent\/phone/, 'w', 'admin'],
  [/^\/scheduling-agent\/?$/, 'w', 'admin'],
  [/^\/lead-agent\/settings/, 'w', 'admin'],
  [/^\/handoff\/(settings|test)/, 'w', 'admin'],
]

const TABLE_WRITE = {
  team_members: 'owner', team_queues: 'owner', settings: 'owner', invoices: 'owner', profiles: 'owner',
  integrations: 'admin', niche_config: 'admin', sales_goals: 'admin', pipeline_stages: 'admin',
}

// null = pode; texto = motivo da recusa. role = cargo do membro (dono nem chega aqui).
function denial({ role, method, path }) {
  const m = String(method || 'GET').toUpperCase()
  // O Express casa rotas sem diferenciar maiúsculas e decodifica %xx: normaliza igual.
  let p = String(path || '').split('?')[0]
  try { p = decodeURIComponent(p) } catch { return 'Endereço inválido.' }
  p = p.replace(/\/{2,}/g, '/').toLowerCase().replace(/^\/api(?=\/)/, '')
  const can = (who) => who === 'admin' && roleOf(role) === 'admin'

  const table = p.match(/^\/rest\/v1\/([^/]+)/)?.[1]
  if (table) {
    const who = isWrite(m) ? TABLE_WRITE[table] : null
    if (table === 'activity_logs' && isWrite(m) && m !== 'POST') return OWNER // histórico não se apaga
    return who && !can(who) ? (who === 'owner' ? OWNER : ADMIN) : null
  }
  for (const [re, methods, who] of ROUTES) {
    if (re.test(p) && (methods === '*' || isWrite(m))) return can(who) ? null : (who === 'owner' ? OWNER : ADMIN)
  }
  return null
}

module.exports = { denial, roleOf }
