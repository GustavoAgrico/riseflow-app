// Presença da equipe (online/offline) ligada ao LOGIN, não ao que o navegador diz.
// Antes o socket mandava o id do membro e o servidor acreditava, sem login: quem
// soubesse um id mudava o status de outra conta.
const { supabase, isConfigured } = require('../supabaseClient')

// onChange(userId, { memberId, status }) avisa a tela Equipe da mesma conta.
function createPresence(onChange) {
  let current = null // { memberId, userId }

  async function set(who, status) {
    if (!isConfigured) return false
    try {
      const { data, error } = await supabase.from('team_members').update({ status })
        .eq('id', who.memberId).eq('user_id', who.userId).select('id')
      if (error) throw error
      if (!data?.length) return false
      onChange(who.userId, { memberId: who.memberId, status })
      return true
    } catch (e) { console.warn(`[presence] ${status} falhou:`, e?.message ?? e); return false }
  }

  return {
    // payload = JWT do proxy já verificado. Dono da conta não tem member_id.
    async identify(payload) {
      const next = payload?.member_id && payload?.sub ? { memberId: payload.member_id, userId: payload.sub } : null
      const prev = current
      current = next
      if (prev && prev.memberId !== next?.memberId) await set(prev, 'offline')
      return next ? set(next, 'online') : false
    },
    async leave() {
      const prev = current
      current = null
      return prev ? set(prev, 'offline') : false
    },
  }
}

module.exports = { createPresence }
