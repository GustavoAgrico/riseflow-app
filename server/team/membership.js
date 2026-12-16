// Quem é membro da equipe de quem — só com ACEITE da própria pessoa.
//
// Cadastrar um e-mail em team_members é apenas um CONVITE: qualquer conta pode
// escrever o e-mail de qualquer um ali. Antes, isso bastava para o próximo login da
// pessoa cair na conta de quem cadastrou. Agora o vínculo só vale se ela aceitou, e o
// aceite fica em app_metadata do login DELA (gravado só pelo servidor, com a service
// key) — quem convida não tem como forjar.
//   app_metadata.rf_team          = { member_id, owner_id, accepted_at }
//   app_metadata.rf_team_declined = [member_id, ...]
const { supabase, isConfigured } = require('../supabaseClient')

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const COLS = 'id, user_id, name, email, role, created_at'
const MAX_DECLINED = 30

const httpError = (status, message) => Object.assign(new Error(message), { status })
const norm = (e) => String(e || '').trim().toLowerCase()
const confirmed = (user) => Boolean(user?.email && (user.email_confirmed_at || user.confirmed_at))
const declinedOf = (user) => (Array.isArray(user?.app_metadata?.rf_team_declined) ? user.app_metadata.rf_team_declined : [])

// A linha é mesmo um convite para esta pessoa? (e-mail igual, conta de outro dono)
const isFor = (row, user) => Boolean(row && row.user_id && row.user_id !== user.id && norm(row.email) === norm(user.email))

async function rowById(id) {
  if (!UUID.test(String(id || ''))) return null
  const { data, error } = await supabase.from('team_members').select(COLS).eq('id', id).maybeSingle()
  if (error) throw error
  return data || null
}

// Vínculo ativo (aceito e ainda existente) ou null. Usado no login.
async function activeMembership(user) {
  const link = user?.app_metadata?.rf_team
  if (!isConfigured || !link?.member_id || !confirmed(user)) return null
  const row = await rowById(link.member_id)
  return isFor(row, user) && row.user_id === link.owner_id ? row : null
}

// Convites esperando resposta. Quem já está numa equipe não recebe outros.
async function pendingInvites(user) {
  if (!isConfigured || !confirmed(user) || await activeMembership(user)) return []
  // ilike ignora maiúsculas; _ e % são curingas e precisam de escape (e o isFor confere de novo).
  const pattern = norm(user.email).replace(/[\\%_]/g, '\\$&')
  const { data, error } = await supabase.from('team_members').select(COLS)
    .ilike('email', pattern).neq('user_id', user.id).order('created_at', { ascending: false }).limit(50)
  if (error) throw error
  const declined = declinedOf(user)
  const rows = []
  for (const r of data || []) {
    if (isFor(r, user) && !declined.includes(r.id) && !rows.some(x => x.user_id === r.user_id)) rows.push(r)
    if (rows.length === 5) break
  }
  return Promise.all(rows.map(async (r) => {
    const [{ data: org }, owner] = await Promise.all([
      supabase.from('organizations').select('name').eq('owner_user_id', r.user_id).maybeSingle(),
      supabase.auth.admin.getUserById(r.user_id).catch(() => null),
    ])
    return { id: r.id, role: r.role || 'Atendente', company: org?.name || null, invited_by: owner?.data?.user?.email || null }
  }))
}

// O Supabase junta as chaves de app_metadata (null apaga): só mandamos as nossas.
async function saveMeta(user, patch) {
  const { error } = await supabase.auth.admin.updateUserById(user.id, { app_metadata: patch })
  if (error) throw error
}

async function inviteFor(user, id) {
  if (!confirmed(user)) throw httpError(403, 'Confirme seu e-mail antes de responder ao convite.')
  const row = await rowById(id)
  if (!isFor(row, user)) throw httpError(404, 'Convite não encontrado. Ele pode ter sido cancelado.')
  return row
}

async function accept(user, id) {
  const row = await inviteFor(user, id)
  if (await activeMembership(user)) throw httpError(409, 'Você já faz parte de uma equipe. Saia dela antes de aceitar outro convite.')
  await saveMeta(user, {
    rf_team: { member_id: row.id, owner_id: row.user_id, accepted_at: new Date().toISOString() },
    rf_team_declined: declinedOf(user).filter(x => x !== row.id),
  })
  return { ok: true }
}

const withDeclined = (user, id) => [...declinedOf(user).filter(x => x !== id), id].slice(-MAX_DECLINED)

async function decline(user, id) {
  const row = await inviteFor(user, id)
  if (user.app_metadata?.rf_team?.member_id === row.id) throw httpError(409, 'Você já aceitou este convite. Use "Sair da equipe".')
  await saveMeta(user, { rf_team_declined: withDeclined(user, row.id) })
  return { ok: true }
}

// Volta para a própria conta. O convite antigo conta como recusado, senão reapareceria na hora.
async function leave(user) {
  const id = user?.app_metadata?.rf_team?.member_id
  if (!id) throw httpError(400, 'Você não faz parte de uma equipe.')
  await saveMeta(user, { rf_team: null, rf_team_declined: withDeclined(user, id) })
  return { ok: true }
}

module.exports = { activeMembership, pendingInvites, accept, decline, leave }
