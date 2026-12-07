// Quem enviou cada mensagem (messages.sender_name). Alimenta o Painel da Equipe:
// "respostas hoje" por atendente e o feed ao vivo.
// O nome é carimbado pelo SERVIDOR a partir do login (o navegador não escolhe).
// Sem a migração supabase/add_messages_sender_name.sql, nada é gravado e o envio
// segue normal — a coluna é conferida de novo a cada 5 min.
const { supabase, isConfigured } = require('../supabaseClient')

const TTL_MS = 5 * 60 * 1000
const AUTOMATION = 'Automação'
const OUT = new Set(['outbound', 'sent', 'out'])
const isOut = (d) => OUT.has(String(d || '').toLowerCase())

let colCache = { at: 0, value: false }
const nameCache = new Map()

async function hasColumn() {
  if (!isConfigured) return false
  if (Date.now() - colCache.at < TTL_MS) return colCache.value
  let value = colCache.value
  try {
    const { error } = await supabase.from('messages').select('sender_name').limit(1)
    if (!error) value = true
    else if (error.code === '42703' || /sender_name/.test(error.message || '')) value = false
  } catch { /* rede: mantém o último valor conhecido */ }
  colCache = { at: Date.now(), value }
  return value
}

const emailName = (email) => {
  const local = String(email || '').split('@')[0].replace(/[._-]+/g, ' ').trim()
  return local ? local.replace(/\b\w/g, (c) => c.toUpperCase()) : ''
}

// user = req.user do JWT do proxy: { sub, email, member_id? }.
// Membro → nome cadastrado na Equipe. Dono → a linha dele na Equipe (pelo e-mail),
// senão o nome da conta, senão o começo do e-mail.
async function nameFor(user) {
  if (!user?.sub || !isConfigured) return null
  const key = `${user.sub}|${user.member_id || ''}|${user.email || ''}`
  const hit = nameCache.get(key)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.name
  let name = null
  try {
    if (user.member_id) {
      const { data } = await supabase.from('team_members').select('name').eq('id', user.member_id).eq('user_id', user.sub).maybeSingle()
      name = data?.name || null
    } else if (user.email) {
      const { data } = await supabase.from('team_members').select('name').eq('user_id', user.sub).ilike('email', user.email).limit(1)
      name = data?.[0]?.name || null
    }
    if (!name && !user.member_id) {
      const { data } = await supabase.auth.admin.getUserById(user.sub)
      const meta = data?.user?.user_metadata || {}
      name = meta.full_name || meta.name || null
    }
  } catch { /* sem nome: cai no e-mail */ }
  name = String(name || emailName(user.email) || '').trim().slice(0, 80) || null
  nameCache.set(key, { at: Date.now(), name })
  return name
}

// Função pura: carimba as enviadas com o nome de quem está logado e tira qualquer
// sender_name que o navegador tenha mandado. Sem a coluna, só remove o campo.
function stampRows(body, { name, enabled }) {
  if (body === undefined || body === null) return body
  const fix = (r) => {
    if (!r || typeof r !== 'object') return r
    const out = { ...r }
    delete out.sender_name
    if (enabled && name && isOut(out.direction)) out.sender_name = name
    return out
  }
  return Array.isArray(body) ? body.map(fix) : fix(body)
}

// Usado pelo proxy REST para POST/PATCH em messages.
async function stampForUser(body, user, method) {
  const enabled = method === 'POST' && await hasColumn()
  const name = enabled ? await nameFor(user) : null
  return stampRows(body, { name, enabled })
}

// Mensagens que o próprio servidor envia (funil, IA, abordagem, LGPD…).
async function automationFields() {
  return (await hasColumn()) ? { sender_name: AUTOMATION } : {}
}

const _reset = () => { colCache = { at: 0, value: false }; nameCache.clear() }

module.exports = { hasColumn, nameFor, stampRows, stampForUser, automationFields, AUTOMATION, _reset }
