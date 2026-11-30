// Chaves de IA da conta (Gemini, Groq, Claude, OpenAI) — tabela settings.
//   • gravadas CIFRADAS (secretCrypto, AES-256-GCM; valores antigos em texto puro seguem legíveis);
//   • NUNCA vão ao navegador: a tela recebe só "configurada", os 4 últimos caracteres e o teste;
//   • ao salvar: confere o formato (chave do Google no campo da OpenAI etc.) e testa no provedor
//     pela listagem de modelos (sem custo).
const { supabase, isConfigured } = require('./supabaseClient')
const { encryptSecret, decryptSecret } = require('./secretCrypto')

const FIELDS = { gemini: 'gemini_key', groq: 'groq_key', claude: 'anthropic_key', openai: 'openai_key' }
const LABEL = { gemini: 'Gemini (Google)', groq: 'Groq', claude: 'Claude (Anthropic)', openai: 'OpenAI' }
const KEY_COLUMNS = Object.values(FIELDS)

const httpError = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra })

// ── Funções puras (testadas) ────────────────────────────────────────────────
// De qual provedor a chave parece ser, pelo formato.
function detectProvider(raw) {
  const k = String(raw || '').trim()
  if (/^sk-ant-/.test(k)) return 'claude'
  if (/^gsk_/.test(k)) return 'groq'
  if (/^AIza[0-9A-Za-z_-]{20,}$/.test(k) || /^AQ\.[0-9A-Za-z._-]{20,}$/.test(k)) return 'gemini'
  if (/^sk-[A-Za-z0-9_-]{20,}$/.test(k)) return 'openai'
  return null
}

const hint = (k) => (k ? `••••${String(k).slice(-4)}` : '')

// Linha da tabela → chaves decifradas { anthropic_key, openai_key, groq_key, gemini_key }.
function decryptRow(row) {
  const out = {}
  for (const col of KEY_COLUMNS) {
    const v = row?.[col]
    out[col] = v ? (decryptSecret(v) || null) : null
  }
  return out
}

// ── Banco / provedores ──────────────────────────────────────────────────────
async function getKeys(userId) {
  if (!isConfigured || !userId) return {}
  const { data } = await supabase.from('settings').select(KEY_COLUMNS.join(', ')).eq('user_id', userId).maybeSingle()
  return decryptRow(data || {})
}

// Teste no provedor (listagem de modelos: não gasta crédito).
async function probe(kind, key) {
  const opts = { signal: AbortSignal.timeout(15_000) }
  let r
  try {
    if (kind === 'claude') r = await fetch('https://api.anthropic.com/v1/models?limit=1', { ...opts, headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' } })
    else if (kind === 'openai') r = await fetch('https://api.openai.com/v1/models', { ...opts, headers: { Authorization: `Bearer ${key}` } })
    else if (kind === 'groq') r = await fetch('https://api.groq.com/openai/v1/models', { ...opts, headers: { Authorization: `Bearer ${key}` } })
    else if (kind === 'gemini') r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { ...opts, headers: { 'x-goog-api-key': key } })
    else return { ok: false, status: 0, message: 'Provedor desconhecido.' }
  } catch (e) {
    return { ok: null, status: 0, message: 'Sem resposta do provedor agora. A chave foi salva; teste de novo mais tarde.' }
  }
  if (r.ok) return { ok: true, status: 200, message: 'Chave aceita.' }
  if (r.status === 401 || r.status === 403 || r.status === 400) return { ok: false, status: r.status, message: 'O provedor recusou a chave (inválida, revogada ou sem permissão).' }
  if (r.status === 429) return { ok: true, status: 429, message: 'Chave aceita, mas no limite de uso agora.' }
  return { ok: null, status: r.status, message: `O provedor respondeu ${r.status}. Tente de novo mais tarde.` }
}

// Situação das chaves para a tela (sem valores).
async function status(userId, { test = false } = {}) {
  const keys = await getKeys(userId)
  const out = {}
  for (const [kind, col] of Object.entries(FIELDS)) {
    const k = keys[col]
    out[kind] = { label: LABEL[kind], set: Boolean(k), hint: hint(k) }
    if (k) {
      const looks = detectProvider(k)
      if (looks && looks !== kind) out[kind].mismatch = looks
      if (test) out[kind].test = await probe(kind, k)
    }
  }
  return out
}

// Salva (ou apaga, com value vazio) a chave de um provedor.
async function save(userId, kind, value, { force = false } = {}) {
  const col = FIELDS[kind]
  if (!col) throw httpError(400, 'Provedor inválido.')
  const key = String(value || '').replace(/\s+/g, '')
  if (!key) {
    const { error } = await supabase.from('settings').upsert({ user_id: userId, [col]: null }, { onConflict: 'user_id' })
    if (error) throw error
    return { removed: true }
  }
  if (key.length < 20 || key.length > 400) throw httpError(400, 'Isso não parece uma chave de API.')
  const looks = detectProvider(key)
  if (looks && looks !== kind && !force) {
    throw httpError(400, `Essa chave parece ser do ${LABEL[looks]}, não do ${LABEL[kind]}. Cole no campo ${LABEL[looks]}.`, { mismatch: looks })
  }
  const test = await probe(kind, key)
  if (test.ok === false && !force) throw httpError(400, test.message, { test })
  const { error } = await supabase.from('settings').upsert({ user_id: userId, [col]: encryptSecret(key) }, { onConflict: 'user_id' })
  if (error) throw error
  return { saved: true, hint: hint(key), test }
}

module.exports = { FIELDS, LABEL, KEY_COLUMNS, detectProvider, hint, decryptRow, getKeys, probe, status, save }
