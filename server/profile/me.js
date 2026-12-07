// Perfil do usuário + Favoritos (tabela user_profiles, migração supabase/user_profiles.sql).
// Uma linha por PESSOA: dono ('owner') ou membro ('m:<member_id>'). Membros entram com o
// user_id do dono (JWT sub), então a pessoa vem do member_id do JWT, nunca do navegador.
const { supabase } = require('../supabaseClient')

const MISSING = /42P01|PGRST205|user_profiles|does not exist|schema cache/i
const isMissing = (e) => MISSING.test(`${e?.code || ''} ${e?.message || ''}`)
const httpError = (status, message) => Object.assign(new Error(message), { status })

const FAV_TYPES = new Set(['page', 'client', 'company', 'project'])
const FAV_MAX = 30
const AVATAR_MAX = 120000
const COLS = 'person,email,display_name,job_title,phone,avatar,start_page,favorites,updated_at'

const personOf = (user) => (user?.member_id ? `m:${user.member_id}` : 'owner')

const str = (v, max) => {
  if (v === null || v === undefined) return null
  const s = String(v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
  return s ? s.slice(0, max) : null
}

// Caminho interno do app: começa com "/" (não "//"), sem esquema nem espaços.
const safePath = (p, max = 200) => {
  const s = String(p || '').trim()
  if (!s.startsWith('/') || s.startsWith('//') || s.length > max) return null
  if (!/^\/[A-Za-z0-9\-._~/?=&%:+]*$/.test(s)) return null
  return s
}

// ── Regras puras ──────────────────────────────────────────────────────────────

// Só os campos conhecidos; ausente = não mexe; null/'' = limpa.
function cleanProfile(body = {}) {
  const out = {}
  if ('display_name' in body) out.display_name = str(body.display_name, 80)
  if ('job_title' in body) out.job_title = str(body.job_title, 80)
  if ('phone' in body) {
    const p = str(body.phone, 30)
    out.phone = p ? p.replace(/[^\d+()\- ]/g, '').trim() || null : null
  }
  if ('avatar' in body) {
    const a = body.avatar
    if (a === null || a === '') out.avatar = null
    else if (typeof a === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(a)) {
      if (a.length > AVATAR_MAX) throw httpError(400, 'A foto ficou grande demais. Use uma imagem menor.')
      out.avatar = a
    } else throw httpError(400, 'Foto inválida.')
  }
  if ('start_page' in body) {
    const p = body.start_page ? safePath(body.start_page, 60) : null
    if (body.start_page && !p) throw httpError(400, 'Página inicial inválida.')
    out.start_page = p
  }
  return out
}

function cleanFavorites(list) {
  if (!Array.isArray(list)) throw httpError(400, 'Lista de favoritos inválida.')
  const seen = new Set()
  const out = []
  for (const f of list) {
    if (!f || !FAV_TYPES.has(f.type)) continue
    const id = str(f.id, 80)
    const path = safePath(f.path)
    if (!id || !path) continue
    const key = `${f.type}:${id}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ type: f.type, id, label: str(f.label, 80) || id, path })
    if (out.length >= FAV_MAX) break
  }
  return out
}

// ── Banco ─────────────────────────────────────────────────────────────────────

// Nome de reserva quando a pessoa ainda não preencheu o perfil.
async function fallbackName(user) {
  try {
    if (user.member_id) {
      const { data } = await supabase.from('team_members').select('name').eq('id', user.member_id).eq('user_id', user.sub).maybeSingle()
      if (data?.name) return data.name
    } else {
      const { data } = await supabase.auth.admin.getUserById(user.sub)
      const meta = data?.user?.user_metadata || {}
      if (meta.full_name || meta.name) return meta.full_name || meta.name
    }
  } catch { /* sem nome: usa o e-mail */ }
  return String(user.email || '').split('@')[0] || 'Usuário'
}

async function get(user) {
  const person = personOf(user)
  const { data, error } = await supabase.from('user_profiles').select(COLS).eq('user_id', user.sub).eq('person', person).maybeSingle()
  if (error) throw error
  const base = data || { person, email: user.email || null, display_name: null, job_title: null, phone: null, avatar: null, start_page: null, favorites: [] }
  return { ...base, favorites: Array.isArray(base.favorites) ? base.favorites : [], fallback_name: await fallbackName(user) }
}

async function upsert(user, fields) {
  const row = { user_id: user.sub, person: personOf(user), email: user.email || null, ...fields, updated_at: new Date().toISOString() }
  const { data, error } = await supabase.from('user_profiles').upsert(row, { onConflict: 'user_id,person' }).select(COLS).single()
  if (error) throw error
  return { ...data, fallback_name: await fallbackName(user) }
}

const save = (user, body) => upsert(user, cleanProfile(body))
const setFavorites = (user, list) => upsert(user, { favorites: cleanFavorites(list) })

module.exports = { personOf, cleanProfile, cleanFavorites, safePath, get, save, setFavorites, isMissing, FAV_MAX, AVATAR_MAX }
