// Conexão do Instagram pelo "Login do Instagram" (Instagram API with Instagram Login):
// a pessoa entra direto no Instagram, sem Página do Facebook. Pela documentação da Meta, um app
// que só atende contas próprias ou administradas não precisa de aprovação.
//
// É um SEGUNDO app da Meta (os dois tipos de login não funcionam no mesmo app). Convive com a
// conexão pela Página: a prospecção (hashtag, perfis) continua nela; Direct e comentários passam para cá.
//
// .env: IG_APP_ID, IG_APP_SECRET (do produto Instagram, não os do app da Meta), IG_VERIFY_TOKEN,
//   IG_META_APP_SECRET (opcional: a doc não diz qual dos dois assina o webhook) e
//   IG_LOGIN_USERS (contas do RiseFlow que veem a opção; vazio = todas).
// Redirect cadastrado no painel: <APP_URL>/instagram/retorno
const crypto = require('crypto')
const jwt = require('jsonwebtoken')
const axios = require('axios')
const { supabase, isConfigured } = require('./supabaseClient')
const { encryptSecret, decryptSecret } = require('./secretCrypto')
const { INSTAGRAM } = require('./metaGraph')

const TYPE = 'instagram_login'
const SCOPES = ['instagram_business_basic', 'instagram_business_manage_messages', 'instagram_business_manage_comments']
const FIELDS = ['messages,messaging_postbacks,comments', 'messages,messaging_postbacks']
const DAY = 86400_000
const REFRESH_BEFORE = 30 * DAY // o token vale 60 dias
const CHECK_MS = 12 * 3600_000

const env = (k) => (process.env[k] || '').trim()
const redirectUri = () => `${(process.env.APP_URL || 'http://localhost:3001').replace(/\/$/, '')}/instagram/retorno`
const stateKey = () => crypto.createHmac('sha256', process.env.JWT_SECRET || 'dev').update('riseflow-instagram-login').digest()
const httpError = (status, message) => Object.assign(new Error(message), { status })
const metaMsg = (e) => e?.response?.data?.error?.message || e?.response?.data?.error_message || e?.message || 'erro'

function configuredFor(userId) {
  if (!env('IG_APP_ID') || !env('IG_APP_SECRET')) return false
  const only = env('IG_LOGIN_USERS').split(',').map(s => s.trim()).filter(Boolean)
  return !only.length || only.includes(String(userId))
}

function authUrl(userId) {
  if (!configuredFor(userId)) throw httpError(503, 'O Login do Instagram ainda não foi configurado no servidor.')
  const state = jwt.sign({ sub: userId, n: crypto.randomBytes(8).toString('hex'), scope: 'instagram-login' }, stateKey(), { expiresIn: '15m' })
  const q = new URLSearchParams({ client_id: env('IG_APP_ID'), redirect_uri: redirectUri(), response_type: 'code', scope: SCOPES.join(','), enable_fb_login: 'false', state })
  return `https://www.instagram.com/oauth/authorize?${q}`
}

async function getRow(userId, db = supabase) {
  const { data, error } = await db.from('integrations').select('*').eq('user_id', userId).eq('type', TYPE).maybeSingle()
  if (error) throw error
  return data || null
}

async function patchConfig(userId, patch, db = supabase) {
  const row = await getRow(userId, db)
  if (!row || row.status !== 'connected') return
  const { error } = await db.from('integrations').update({ config: { ...row.config, ...patch } }).eq('user_id', userId).eq('type', TYPE)
  if (error) throw error
}

async function subscribe(token, http) {
  let last
  for (const fields of FIELDS) {
    try {
      await http.post(`${INSTAGRAM}/me/subscribed_apps`, null, { params: { subscribed_fields: fields, access_token: token }, timeout: 15_000 })
      return fields
    } catch (e) { last = e }
  }
  console.warn('[instagram-login] assinatura dos avisos falhou:', metaMsg(last))
  return null
}

const register = (userId, token, c) => require('./metaClient').registerLogin({
  userId, token, igId: c.ig_id, scopedId: c.ig_scoped_id, username: c.ig_username, alive: !!c.webhook_at,
})

// O Instagram devolve a pessoa para a tela <APP_URL>/instagram/retorno, que manda o código para cá já logada:
// assim ninguém conecta o próprio Instagram na conta de outra pessoa por um link recebido.
async function finishAuth(userId, { code, state }, { http = axios, db = supabase } = {}) {
  if (!configuredFor(userId)) throw httpError(503, 'O Login do Instagram ainda não foi configurado no servidor.')
  let st
  try { st = jwt.verify(String(state || ''), stateKey()) } catch { throw httpError(400, 'A autorização expirou. Clique em Conectar de novo.') }
  if (st.scope !== 'instagram-login' || st.sub !== userId) throw httpError(403, 'Esta autorização foi iniciada por outra conta.')
  const clean = String(code || '').replace(/#_$/, '')
  if (!clean) throw httpError(400, 'O Instagram não devolveu o código de autorização.')

  let token, expires, me
  try {
    const body = new URLSearchParams({ client_id: env('IG_APP_ID'), client_secret: env('IG_APP_SECRET'), grant_type: 'authorization_code', redirect_uri: redirectUri(), code: clean })
    const r = await http.post('https://api.instagram.com/oauth/access_token', body.toString(), { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 20_000 })
    const short = Array.isArray(r.data?.data) ? r.data.data[0] : r.data
    if (!short?.access_token) throw new Error('resposta sem token')
    const granted = [].concat(short.permissions || []).join(',')
    if (granted && SCOPES.some(s => !granted.includes(s))) throw httpError(400, 'Faltou aceitar alguma permissão no Instagram. Conecte de novo e deixe todas marcadas.')
    const long = await http.get('https://graph.instagram.com/access_token', { params: { grant_type: 'ig_exchange_token', client_secret: env('IG_APP_SECRET'), access_token: short.access_token }, timeout: 20_000 })
    token = long.data?.access_token
    if (!token) throw new Error('resposta sem token de longa duração')
    expires = Number(long.data.expires_in) || 60 * 86400
    me = (await http.get(`${INSTAGRAM}/me`, { params: { fields: 'id,user_id,username', access_token: token }, timeout: 15_000 })).data
  } catch (e) {
    if (e.status && !e.response) throw e
    console.error('[instagram-login] conexão:', metaMsg(e))
    throw httpError(422, `O Instagram recusou a conexão: ${metaMsg(e)}`)
  }
  if (!me?.user_id) throw httpError(422, 'Esta conta não é profissional. No Instagram, mude para Criador ou Empresa e conecte de novo.')

  const { data: others, error: e1 } = await db.from('integrations').select('user_id').eq('type', TYPE).eq('status', 'connected').eq('config->>ig_id', String(me.user_id))
  if (e1) throw e1
  if ((others || []).some(o => o.user_id !== userId)) throw httpError(409, 'Este Instagram já está conectado em outra conta do RiseFlow.')

  const config = {
    page_token: encryptSecret(token), ig_id: String(me.user_id), ig_scoped_id: me.id ? String(me.id) : null, ig_username: me.username || null,
    expires_at: new Date(Date.now() + expires * 1000).toISOString(), refreshed_at: new Date().toISOString(),
    subscribed_fields: await subscribe(token, http), webhook_at: null, last_error: null,
  }
  const { error } = await db.from('integrations').upsert({ user_id: userId, type: TYPE, status: 'connected', config, connected_at: new Date().toISOString() }, { onConflict: 'user_id,type' })
  if (error) throw error
  require('./metaClient').unregisterLogin(userId)
  register(userId, token, config)
  require('./metaSync').forgetAccess(userId)
  return { username: config.ig_username, notifications: !!config.subscribed_fields }
}

async function status(userId, db = supabase) {
  const configured = configuredFor(userId)
  if (!configured || !isConfigured) return { configured, connected: false }
  const row = await getRow(userId, db)
  if (row?.status !== 'connected') return { configured, connected: false }
  const c = row.config || {}
  return { configured, connected: true, username: c.ig_username || null, expiresAt: c.expires_at || null, notifiedAt: c.webhook_at || null, error: c.last_error || null }
}

async function disconnect(userId, db = supabase) {
  require('./metaClient').unregisterLogin(userId)
  require('./metaSync').forgetAccess(userId)
  const { error } = await db.from('integrations').update({ status: 'disconnected', config: {} }).eq('user_id', userId).eq('type', TYPE)
  if (error) throw error
}

const connectedRows = async (db) => {
  const { data, error } = await db.from('integrations').select('user_id, config').eq('type', TYPE).eq('status', 'connected')
  if (error) throw error
  return data || []
}

async function resume(db = supabase) {
  for (const row of await connectedRows(db)) {
    const token = decryptSecret(row.config?.page_token)
    if (!token || !row.config?.ig_id) continue
    register(row.user_id, token, row.config)
    console.log(`[instagram-login] @${row.config.ig_username} religado p/ user ${row.user_id.slice(0, 8)}`)
  }
}

// O token vence em 60 dias: renova sozinho quando faltam menos de 30.
async function refreshDue({ http = axios, db = supabase, now = Date.now() } = {}) {
  let done = 0
  for (const row of await connectedRows(db)) {
    const c = row.config || {}
    const age = now - new Date(c.refreshed_at || 0).getTime()
    if (new Date(c.expires_at || 0).getTime() - now > REFRESH_BEFORE || age < DAY) continue
    try {
      const { data } = await http.get('https://graph.instagram.com/refresh_access_token', { params: { grant_type: 'ig_refresh_token', access_token: decryptSecret(c.page_token) }, timeout: 20_000 })
      if (!data?.access_token) throw new Error('resposta sem token')
      const patch = { page_token: encryptSecret(data.access_token), refreshed_at: new Date(now).toISOString(), expires_at: new Date(now + (Number(data.expires_in) || 60 * 86400) * 1000).toISOString(), last_error: null }
      await patchConfig(row.user_id, patch, db)
      require('./metaClient').unregisterLogin(row.user_id)
      register(row.user_id, data.access_token, { ...c, ...patch })
      done += 1
    } catch (e) {
      console.warn('[instagram-login] renovação:', metaMsg(e))
      await patchConfig(row.user_id, { last_error: 'Não consegui renovar o acesso ao Instagram. Conecte de novo.' }, db).catch(() => {})
    }
  }
  return done
}

// ── Avisos da Meta ────────────────────────────────────────────────────────────
function validSignature(header, rawBody) {
  const got = Buffer.from(String(header || ''))
  if (!rawBody) return false
  return [env('IG_APP_SECRET'), env('IG_META_APP_SECRET')].filter(Boolean).some((secret) => {
    const want = Buffer.from('sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex'))
    return got.length === want.length && crypto.timingSafeEqual(got, want)
  })
}

// Primeiro aviso recebido: a partir daqui os avisos do app antigo para este Instagram são ignorados.
const markAlive = (userId) => patchConfig(userId, { webhook_at: new Date().toISOString() }).catch((e) => console.warn('[instagram-login]', e.message))

let timer = null
function start() {
  if (timer || !isConfigured) return
  const run = () => refreshDue().catch((e) => console.warn('[instagram-login] ciclo:', e.message))
  timer = setInterval(run, CHECK_MS)
  run()
}

module.exports = { TYPE, SCOPES, configuredFor, authUrl, finishAuth, status, disconnect, resume, refreshDue, validSignature, markAlive, redirectUri, start }
