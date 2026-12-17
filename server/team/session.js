// O token do proxy vale por horas; o vínculo com a equipe pode acabar antes. A cada pedido de
// um membro confere se ele continua na equipe e qual é o cargo AGORA (com cache curto).
const { supabase, isConfigured } = require('../supabaseClient')

const TTL_MS = 15_000
const cache = new Map() // member_id → { at, value }

async function load(user) {
  const { data, error } = await supabase.from('team_members').select('id, user_id, role')
    .eq('id', user.member_id).eq('user_id', user.sub).maybeSingle()
  if (error) throw error
  if (!data) return null
  // Saiu da equipe por conta própria (uid = login da pessoa; tokens antigos não têm).
  if (user.uid) {
    const { data: u, error: e2 } = await supabase.auth.admin.getUserById(user.uid)
    if (e2) throw e2
    if (u?.user?.app_metadata?.rf_team?.member_id !== data.id) return null
  }
  return { id: data.id, role: data.role || 'Atendente' }
}

// Devolve { id, role } ou null (não é mais da equipe). Erro de banco sobe: melhor recusar.
async function memberOf(user) {
  if (!user?.member_id) return null
  if (!isConfigured) return { id: user.member_id, role: 'Atendente' }
  const key = `${user.member_id}:${user.uid || ''}`
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value
  const value = await load(user)
  if (cache.size > 2000) cache.clear()
  cache.set(key, { at: Date.now(), value })
  return value
}

const forget = () => cache.clear()

module.exports = { memberOf, forget }
