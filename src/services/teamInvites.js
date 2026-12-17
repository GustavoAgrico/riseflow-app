// Convites de equipe. Autentica com o token do Supabase (a pessoa), não com o do proxy:
// quem decide é quem recebeu o convite, seja qual for a conta em que está trabalhando.
import { supabase, clearProxyToken } from '@/lib/supabase'

const API_BASE = `${import.meta.env.VITE_API_URL || ''}/api`

async function call(path, method = 'POST') {
  const { data } = await supabase.auth.getSession()
  const token = data?.session?.access_token
  if (!token) throw new Error('Sessão expirada. Entre de novo.')
  const res = await fetch(`${API_BASE}/team-invites${path}`, { method, headers: { Authorization: `Bearer ${token}` } })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(json.error || `Erro ${res.status}`), { status: res.status })
  return json
}

// Trocar de conta muda tudo na tela: joga fora o token antigo e recarrega.
const reloadAs = (path) => { clearProxyToken(); window.location.assign(path) }

export const teamInvites = {
  list: async () => (await call('/', 'GET')).invites || [],
  accept: async (id) => { await call(`/${id}/accept`); reloadAs('/dashboard') },
  decline: (id) => call(`/${id}/decline`),
  leave: async () => { await call('/leave'); reloadAs('/dashboard') },
}
