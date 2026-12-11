// Google Agenda direto (OAuth + Calendar API v3).
//
// Conexão: o usuário autoriza a conta Google uma vez; guardamos só o refresh token,
// cifrado (secretCrypto), em integrations (type 'google_calendar').
// Sincronização: toda reunião da tabela meetings (de hoje em diante) vira um evento no
// calendário principal. O id do evento é derivado do id da reunião ("rf" + uuid sem
// hífens), então não precisamos guardar mapeamento: a mesma reunião sempre cai no mesmo
// evento (PUT idempotente). Roda a cada 30 s e logo depois de marcar/editar (kick).
//
// .env do servidor: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET (credencial OAuth "Aplicativo
// da Web" no Google Cloud) e APP_URL. Redirect autorizado: <APP_URL>/google-agenda/retorno
const crypto = require('crypto')
const jwt = require('jsonwebtoken')
const { supabase, isConfigured } = require('./supabaseClient')
const { encryptSecret, decryptSecret } = require('./secretCrypto')

const TYPE = 'google_calendar'
const TZ = 'America/Sao_Paulo'
const SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/calendar.events']
const API = 'https://www.googleapis.com/calendar/v3'
const POLL_MS = 30_000

const clientId = () => (process.env.GOOGLE_CLIENT_ID || '').trim()
const clientSecret = () => (process.env.GOOGLE_CLIENT_SECRET || '').trim()
const appUrl = () => (process.env.APP_URL || 'http://localhost:3001').replace(/\/$/, '')
const redirectUri = () => `${appUrl()}/google-agenda/retorno`
const configured = () => !!(clientId() && clientSecret())
const stateKey = () => crypto.createHmac('sha256', process.env.JWT_SECRET || 'dev').update('riseflow-google-oauth').digest()

// ── Puros (testados) ─────────────────────────────────────────────────────────
const eventId = meetingId => 'rf' + String(meetingId).toLowerCase().replace(/[^0-9a-f]/g, '')

function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

function eventFor(m) {
  const time = /^\d{1,2}:\d{2}/.test(String(m.time || '')) ? String(m.time).slice(0, 5).padStart(5, '0') : null
  const dur = Math.max(5, Math.min(Number(m.duration) || 60, 24 * 60))
  let start, end
  if (time) {
    const s = new Date(`${m.date}T${time}:00Z`)
    const e = new Date(s.getTime() + dur * 60_000)
    start = { dateTime: s.toISOString().slice(0, 19), timeZone: TZ }
    end = { dateTime: e.toISOString().slice(0, 19), timeZone: TZ }
  } else {
    start = { date: m.date }
    end = { date: addDays(m.date, 1) }
  }
  const phone = String(m.contact_phone || '').replace(/\D/g, '')
  const description = [
    m.description,
    m.service && `Serviço: ${m.service}`,
    m.client_name && `Cliente: ${m.client_name}`,
    phone && `WhatsApp: +${phone} (https://wa.me/${phone})`,
    'Criado pelo RiseFlow',
  ].filter(Boolean).join('\n')
  return {
    summary: String(m.title || 'Reunião').slice(0, 300),
    description,
    ...(m.location ? { location: String(m.location).slice(0, 300) } : {}),
    start, end,
    status: 'confirmed',
    extendedProperties: { private: { riseflow_meeting: String(m.id) } },
  }
}

const isCancelled = m => /cancel/i.test(String(m.status || ''))
const URL_RE = /https?:\/\/\S+/i
// Reunião online (ou sem local) ainda sem link: pede uma sala do Google Meet junto com o evento.
const wantsMeet = m => !URL_RE.test(String(m.location || '')) && (!m.location || /online|meet|v[ií]deo|chamada|remot/i.test(String(m.location)))
const meetLinkOf = ev => ev?.hangoutLink || ev?.conferenceData?.entryPoints?.find(e => e.entryPointType === 'video')?.uri || null
const hashOf = obj => crypto.createHash('sha1').update(JSON.stringify(obj)).digest('hex')

// ── OAuth ────────────────────────────────────────────────────────────────────
function authUrl(userId) {
  if (!configured()) throw Object.assign(new Error('Google Agenda ainda não configurado no servidor (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).'), { status: 503 })
  const state = jwt.sign({ sub: userId, n: crypto.randomBytes(8).toString('hex'), scope: 'google-oauth' }, stateKey(), { expiresIn: '15m' })
  const q = new URLSearchParams({
    client_id: clientId(), redirect_uri: redirectUri(), response_type: 'code',
    scope: SCOPES.join(' '), access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state,
  })
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`
}

async function tokenRequest(params, deps = {}) {
  const f = deps.fetch || fetch
  const r = await f('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId(), client_secret: clientSecret(), ...params }),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) {
    // Nunca repassar 401/403 do Google: o app trata 401 como sessão vencida e desloga.
    const msg = j.error === 'invalid_client'
      ? 'A credencial do Google no servidor está errada (ID ou chave secreta). Grave de novo com o script google-agenda-config.sh.'
      : j.error === 'invalid_grant' ? 'O código do Google expirou ou já foi usado. Clique em Conectar de novo.'
      : (j.error_description || j.error || `Google ${r.status}`)
    console.error('[google-agenda] token:', r.status, j.error || '')
    throw Object.assign(new Error(msg), { code: j.error, status: j.error === 'invalid_client' ? 422 : 400 })
  }
  return j
}

function emailFromIdToken(idToken) {
  try { return JSON.parse(Buffer.from(String(idToken).split('.')[1], 'base64url').toString()).email || null } catch { return null }
}

async function getRow(userId) {
  const { data } = await supabase.from('integrations').select('*').eq('user_id', userId).eq('type', TYPE).maybeSingle()
  return data || null
}

async function saveConfig(userId, patch, status) {
  const row = await getRow(userId)
  const config = { ...(row?.config || {}), ...patch }
  const { error } = await supabase.from('integrations').upsert(
    { user_id: userId, type: TYPE, status: status || row?.status || 'connected', config, ...(status === 'connected' && !row ? { connected_at: new Date().toISOString() } : {}) },
    { onConflict: 'user_id,type' })
  if (error) throw error
}

async function finishAuth(userId, { code, state }, deps = {}) {
  if (!configured()) throw Object.assign(new Error('Google Agenda não configurado no servidor.'), { status: 503 })
  let st
  try { st = jwt.verify(String(state || ''), stateKey()) } catch { throw Object.assign(new Error('Link de autorização expirado. Clique em Conectar de novo.'), { status: 400 }) }
  if (st.scope !== 'google-oauth' || st.sub !== userId) throw Object.assign(new Error('Esta autorização foi iniciada por outra conta.'), { status: 403 })
  const tok = await tokenRequest({ code: String(code || ''), redirect_uri: redirectUri(), grant_type: 'authorization_code' }, deps)
  if (!tok.refresh_token) throw Object.assign(new Error('O Google não devolveu acesso permanente. Remova o RiseFlow em myaccount.google.com/permissions e conecte de novo.'), { status: 400 })
  if (!String(tok.scope || '').includes('calendar.events')) throw Object.assign(new Error('Faltou marcar a permissão de agenda na tela do Google. Conecte de novo e marque a caixa da agenda.'), { status: 400 })
  const email = emailFromIdToken(tok.id_token)
  await supabase.from('integrations').upsert({
    user_id: userId, type: TYPE, status: 'connected', connected_at: new Date().toISOString(),
    config: { email, calendar_id: 'primary', refresh_token: encryptSecret(tok.refresh_token), last_sync: null, last_error: null, synced: 0 },
  }, { onConflict: 'user_id,type' })
  tokens.set(userId, { token: tok.access_token, exp: Date.now() + (Number(tok.expires_in) || 3000) * 1000 - 60_000 })
  seen.delete(userId)
  kick(userId)
  return { email }
}

async function disconnect(userId, deps = {}) {
  const row = await getRow(userId)
  const refresh = row?.config?.refresh_token ? decryptSecret(row.config.refresh_token) : null
  if (refresh) {
    const f = deps.fetch || fetch
    await f(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(refresh)}`, { method: 'POST' }).catch(() => {})
  }
  await supabase.from('integrations').delete().eq('user_id', userId).eq('type', TYPE)
  tokens.delete(userId); seen.delete(userId)
}

async function status(userId) {
  const row = await getRow(userId)
  const c = row?.config || {}
  return {
    configured: configured(),
    connected: row?.status === 'connected' && !!c.refresh_token,
    needsReconnect: row?.status === 'error',
    email: c.email || null, lastSync: c.last_sync || null, lastError: c.last_error || null, synced: c.synced || 0,
  }
}

// ── Calendar API ─────────────────────────────────────────────────────────────
const tokens = new Map() // userId → { token, exp }
const seen = new Map()   // userId → Map(meetingId → { hash, date })

async function accessToken(userId, row, deps) {
  const t = tokens.get(userId)
  if (t && t.exp > Date.now()) return t.token
  const refresh = decryptSecret(row.config.refresh_token)
  try {
    const tok = await tokenRequest({ refresh_token: refresh, grant_type: 'refresh_token' }, deps)
    tokens.set(userId, { token: tok.access_token, exp: Date.now() + (Number(tok.expires_in) || 3000) * 1000 - 60_000 })
    return tok.access_token
  } catch (e) {
    if (e.code === 'invalid_grant') {
      await saveConfig(userId, { last_error: 'O Google revogou o acesso. Conecte o Google Agenda de novo.' }, 'error')
      tokens.delete(userId)
    }
    throw e
  }
}

async function gcal(token, method, path, body, deps) {
  const f = deps.fetch || fetch
  const r = await f(`${API}${path}`, {
    method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  if (r.status === 204) return { status: 204 }
  const j = await r.json().catch(() => ({}))
  return { status: r.status, body: j }
}

// PATCH (não PUT): mantém a sala do Meet já criada no evento. conferenceDataVersion=1 permite criar a sala.
async function upsertEvent(token, cal, m, deps) {
  const id = eventId(m.id)
  const ev = eventFor(m)
  if (wantsMeet(m)) {
    ev.conferenceData = { createRequest: { requestId: `${id}meet`, conferenceSolutionKey: { type: 'hangoutsMeet' } } }
    delete ev.location
  }
  const base = `/calendars/${encodeURIComponent(cal)}/events`
  const q = '?conferenceDataVersion=1'
  let r = await gcal(token, 'PATCH', `${base}/${id}${q}`, ev, deps)
  if (r.status === 404) r = await gcal(token, 'POST', `${base}${q}`, { id, ...ev }, deps)
  if (r.status >= 300) throw new Error(r.body?.error?.message || `Google Agenda ${r.status}`)
  return r.body || {}
}

// Link novo do Meet: grava na reunião (vira o "local") e manda para o cliente no WhatsApp.
async function onMeetLink(userId, m, link) {
  await supabase.from('meetings').update({ location: link }).eq('id', m.id).eq('user_id', userId)
  await require('./schedulingAgent/reschedule').notifyMeetLink(userId, { ...m, location: link }, link)
}

async function deleteEvent(token, cal, meetingId, deps) {
  const r = await gcal(token, 'DELETE', `/calendars/${encodeURIComponent(cal)}/events/${eventId(meetingId)}`, null, deps)
  if (r.status >= 300 && r.status !== 404 && r.status !== 410) throw new Error(r.body?.error?.message || `Google Agenda ${r.status}`)
}

function todayBrt(now = new Date()) {
  return new Date(now.getTime() - 3 * 3600_000).toISOString().slice(0, 10)
}

// Sincroniza uma conta. deps: { fetch, listMeetings(userId, from), now }
async function syncUser(userId, row, deps = {}) {
  const from = addDays(todayBrt(deps.now), -1)
  const list = deps.listMeetings
    ? await deps.listMeetings(userId, from)
    : (await supabase.from('meetings').select('*').eq('user_id', userId).gte('date', from).limit(1000)).data || []
  const cal = row.config.calendar_id || 'primary'
  const mine = seen.get(userId) || new Map()
  const pending = []
  for (const m of list) {
    if (m.source === 'teste' || !m.date) continue
    const h = isCancelled(m) ? 'cancelado' : hashOf(eventFor(m))
    if (mine.get(m.id)?.hash !== h) pending.push({ m, h })
  }
  const ids = new Set(list.map(m => m.id))
  const gone = [...mine.entries()].filter(([id, v]) => !ids.has(id) && v.date >= from && v.hash !== 'cancelado')
  if (!pending.length && !gone.length) { seen.set(userId, mine); return { pushed: 0, removed: 0 } }

  const token = await accessToken(userId, row, deps)
  let pushed = 0, removed = 0, lastErr = null
  for (let { m, h } of pending) {
    try {
      if (h === 'cancelado') { await deleteEvent(token, cal, m.id, deps); removed++ }
      else {
        const ev = await upsertEvent(token, cal, m, deps); pushed++
        const link = meetLinkOf(ev)
        if (link && !String(m.location || '').includes(link)) {
          await (deps.onMeetLink || onMeetLink)(userId, m, link)
          m = { ...m, location: link }
        }
      }
      mine.set(m.id, { hash: isCancelled(m) ? 'cancelado' : hashOf(eventFor(m)), date: m.date })
    } catch (e) { lastErr = e.message }
  }
  for (const [id] of gone) {
    try { await deleteEvent(token, cal, id, deps); removed++; mine.delete(id) } catch (e) { lastErr = e.message }
  }
  seen.set(userId, mine)
  if (!deps.listMeetings) {
    await saveConfig(userId, { last_sync: new Date().toISOString(), last_error: lastErr, synced: (row.config.synced || 0) + pushed }).catch(() => {})
  }
  if (pushed || removed) console.log(`[google-agenda] ${userId.slice(0, 8)}: ${pushed} enviada(s), ${removed} removida(s)${lastErr ? ` — erro: ${lastErr}` : ''}`)
  return { pushed, removed, error: lastErr }
}

// Reunião apagada pela tela: tira do Google na hora.
async function removeMeeting(userId, meetingId) {
  try {
    const row = await getRow(userId)
    if (row?.status !== 'connected' || !row.config?.refresh_token) return
    const token = await accessToken(userId, row, {})
    await deleteEvent(token, row.config.calendar_id || 'primary', meetingId, {})
    seen.get(userId)?.delete(meetingId)
  } catch (e) { console.error('[google-agenda] remover:', e.message) }
}

// ── Laço ─────────────────────────────────────────────────────────────────────
const running = new Set()
const kicks = new Map()

async function runFor(userId, row) {
  if (running.has(userId)) return
  running.add(userId)
  try { await syncUser(userId, row || await getRow(userId)) }
  catch (e) { console.error('[google-agenda]', userId.slice(0, 8), e.message) }
  finally { running.delete(userId) }
}

// Sincroniza uma conta daqui a pouco (depois de marcar/editar uma reunião).
function kick(userId) {
  if (!userId || !configured() || !isConfigured) return
  clearTimeout(kicks.get(userId))
  kicks.set(userId, setTimeout(async () => {
    kicks.delete(userId)
    const row = await getRow(userId).catch(() => null)
    if (row?.status === 'connected' && row.config?.refresh_token) runFor(userId, row)
  }, 2000))
}

async function tick() {
  const { data } = await supabase.from('integrations').select('*').eq('type', TYPE).eq('status', 'connected')
  for (const row of data || []) if (row.config?.refresh_token) await runFor(row.user_id, row)
}

let timer = null
function start() {
  if (timer || !isConfigured) return
  if (!configured()) { console.log('[google-agenda] desligado (faltam GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)'); return }
  console.log('[google-agenda] sincronização ativa (a cada 30 s)')
  timer = setInterval(() => tick().catch(e => console.error('[google-agenda] ciclo:', e.message)), POLL_MS)
  setTimeout(() => tick().catch(() => {}), 5000)
}

module.exports = {
  authUrl, finishAuth, disconnect, status, kick, removeMeeting, start, syncUser,
  eventId, eventFor, redirectUri, configured, wantsMeet, meetLinkOf, _reset: () => { tokens.clear(); seen.clear() },
}
