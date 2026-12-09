// Prospecção no Instagram — só pela API oficial (Graph API da Meta), com a conta
// profissional que o usuário já conectou em Integrações → Instagram.
//
//   1. Hashtag  → posts recentes/populares com a hashtag (legenda, curtidas, link) e os
//                 @perfis citados nas legendas, que viram candidatos para o passo 2.
//                 A Meta NÃO informa o autor do post nessa busca (privacidade) — por isso
//                 o link do post e as menções. Limite da Meta: 30 hashtags diferentes por
//                 conta a cada 7 dias (contado em ig_hashtag_usage).
//   2. Perfil   → Business Discovery: dado um @ de conta comercial/criador, traz nome, bio,
//                 site, seguidores, posts e engajamento dos últimos posts.
//   3. Nota     → Tier A/B/C com sinais do Instagram + perfil de cliente ideal da conta.
//                 Telefone/WhatsApp e e-mail públicos da bio entram no lead (abordagem por
//                 WhatsApp); sem eles, o contato é pelo Direct quando o lead escrever primeiro.
// Nada de raspar instagram.com nem endpoints não oficiais.
const axios = require('axios')
const { supabase } = require('../supabaseClient')
const { decryptSecret } = require('../secretCrypto')

const GRAPH = 'https://graph.facebook.com/v21.0'
const TIMEOUT = 12_000
const WEEK_MS = 7 * 864e5
const HASHTAG_LIMIT = 30
const PROFILE_BATCH = 20
const httpError = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra })
const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

// ── Funções puras (testadas) ────────────────────────────────────────────────

// "#Clínica Estética" → "clínicaestética" (a hashtag é o texto sem # e sem espaços).
function normalizeHashtag(raw) {
  const h = String(raw || '').trim().replace(/^#+/, '').replace(/\s+/g, '').toLowerCase()
  return /^[\p{L}\p{N}_]{1,100}$/u.test(h) ? h : null
}

// "@Loja.X", "instagram.com/loja.x/", "https://www.instagram.com/loja.x?hl=pt" → "loja.x"
function normalizeUsername(raw) {
  let u = String(raw || '').trim()
  const m = u.match(/instagram\.com\/([A-Za-z0-9._]+)/i)
  if (m) u = m[1]
  u = u.replace(/^@+/, '').replace(/\/+$/, '').toLowerCase()
  if (['p', 'reel', 'reels', 'explore', 'stories', 'tv'].includes(u)) return null
  return /^[a-z0-9._]{1,30}$/.test(u) && !/^\.|\.$|\.\./.test(u) ? u : null
}

// @perfis citados num texto (legenda), sem repetir, sem o próprio dono da conta.
function extractMentions(text, { exclude = [] } = {}) {
  const skip = new Set(exclude.map(normalizeUsername).filter(Boolean))
  const out = []
  for (const m of String(text || '').matchAll(/(?:^|[^\w.@])@([A-Za-z0-9._]{1,30})/g)) {
    const u = normalizeUsername(m[1].replace(/\.+$/, ''))
    if (u && !skip.has(u) && !out.includes(u)) out.push(u)
  }
  return out
}

// Perfis citados SEM @ ("Siga leocbrittoo", "insta: clinica.bella"). Muitas legendas
// fazem assim; são só sugestões — a consulta do perfil confirma se existem.
const HINT_STOP = new Set(['nosso', 'nossa', 'nossos', 'nossas', 'para', 'agora', 'tambem', 'também', 'perfil', 'pagina', 'página', 'link',
  'mais', 'aqui', 'gente', 'todos', 'todas', 'esse', 'essa', 'este', 'esta', 'meu', 'minha', 'seu', 'sua', 'pra', 'nos', 'conta', 'canal', 'dicas', 'conteudo', 'conteúdo', 'profissional'])
function extractHandleHints(text, { exclude = [] } = {}) {
  const skip = new Set(exclude.map(normalizeUsername).filter(Boolean))
  const out = []
  const re = /(?:^|[^\p{L}])(siga|segue|sigam|seguir|follow|conhe[cç]a|insta(?:gram)?|ig)\s*(?:[:\-–]\s*)?(?:o\s+perfil\s+|a\s+|o\s+)?@?([A-Za-z0-9._]{4,30})(?![\p{L}])/giu
  for (const m of String(text || '').matchAll(re)) {
    const u = normalizeUsername(m[2].replace(/\.+$/, ''))
    if (!u || skip.has(u) || HINT_STOP.has(u) || out.includes(u)) continue
    // Sem ponto, _ ou número, só vale depois de "siga/segue/follow/insta:" e com 7+ letras
    // ("Siga leocbrittoo"); "conheça tratamentos" ou "siga firme" não viram perfil.
    const strong = /^(siga|segue|sigam|seguir|follow|insta|instagram|ig)$/i.test(m[1])
    if (!/[._\d]/.test(u) && (!strong || u.length < 7)) continue
    out.push(u)
  }
  return out
}

// Telefone de link do WhatsApp (wa.me/55…, api.whatsapp.com/send?phone=…), inclusive
// dentro do redirecionador do Instagram (l.instagram.com/?u=<url codificada>).
function phoneFromLinks(urls = []) {
  for (const raw of urls) {
    let u = String(raw || '')
    const wrapped = u.match(/[?&]u=([^&]+)/)
    if (wrapped) { try { u = decodeURIComponent(wrapped[1]) } catch { /* segue com o original */ } }
    const m = u.match(/(?:wa\.me\/|whatsapp\.com\/send\/?\?(?:[^#]*&)?phone=)\+?(\d{10,13})/i)
    if (!m) continue
    const d = m[1]
    if (d.startsWith('55') && (d.length === 12 || d.length === 13)) return `+${d}`
    if (d.length === 10 || d.length === 11) return `+55${d}`
  }
  return null
}
const isWhatsappLink = (u) => /wa\.me\/|whatsapp\.com\/|l\.instagram\.com\/\?u=https?%3A%2F%2F(?:wa\.me|api\.whatsapp)/i.test(String(u || ''))

// Telefone (BR) e e-mail escritos na bio — dados que o próprio negócio publicou.
function contactsFromBio(bio) {
  const text = String(bio || '')
  const email = (text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/) || [])[0] || null
  let phone = null
  for (const m of text.matchAll(/(?:\+?55[\s.-]?)?\(?\b([1-9]{2})\)?[\s.-]?(9?\d{4})[\s.-]?(\d{4})\b/g)) {
    const local = m[2] + m[3]
    if (local.length === 9 && local[0] !== '9') continue
    phone = `+55${m[1]}${local}`
    break
  }
  return { phone, email: email ? email.toLowerCase() : null }
}

// Engajamento médio dos últimos posts: (curtidas + comentários) / seguidores, em %.
function engagementRate(media = [], followers = 0) {
  const posts = (media || []).filter(p => Number.isFinite(p?.like_count) || Number.isFinite(p?.comments_count))
  if (!posts.length || !(followers > 0)) return null
  const avg = posts.reduce((a, p) => a + (p.like_count || 0) + (p.comments_count || 0), 0) / posts.length
  return Math.round((avg / followers) * 10000) / 100
}

// Nota 0–100 e Tier (mesma régua do resto da Prospecção: A 70+, B 45–69, C abaixo).
function scoreProfile(p = {}, icp = {}, now = Date.now()) {
  let score = 0
  const reasons = []
  const f = Number(p.followers) || 0
  if (f >= 1000 && f < 10000) { score += 25; reasons.push('perfil de negócio local (1 mil–10 mil seguidores)') }
  else if (f >= 10000 && f < 100000) { score += 20; reasons.push('audiência grande (10 mil–100 mil)') }
  else if (f >= 300 && f < 1000) { score += 12; reasons.push('perfil pequeno (300–1 mil)') }
  else if (f >= 100000) { score += 8; reasons.push('perfil muito grande (100 mil+)') }
  const er = p.engagement
  if (er != null) {
    if (er >= 3) { score += 20; reasons.push(`engajamento alto (${String(er).replace('.', ',')}%)`) }
    else if (er >= 1) { score += 14; reasons.push(`engajamento bom (${String(er).replace('.', ',')}%)`) }
    else if (er >= 0.3) { score += 6; reasons.push('engajamento baixo') }
  }
  if (p.lastPostAt) {
    const days = (now - new Date(p.lastPostAt).getTime()) / 864e5
    if (days <= 30) { score += 15; reasons.push('postou no último mês') }
    else if (days <= 90) { score += 7; reasons.push('postou nos últimos 3 meses') }
  }
  if (p.website) { score += 10; reasons.push('tem site') }
  if (p.phone) { score += 12; reasons.push('telefone/WhatsApp na bio') }
  else if (p.email) { score += 5; reasons.push('e-mail na bio') }

  const hay = fold(`${p.name || ''} ${p.biography || ''} ${p.username || ''}`)
  const terms = (s) => String(s || '').split(/[,;\n]/).map(t => fold(t).trim()).filter(t => t.length >= 3)
  const seg = terms(icp.segments).find(t => hay.includes(t))
  if (seg) { score += 15; reasons.push(`bate com o segmento "${seg}"`) }
  const city = terms(icp.cities).find(t => t.length > 2 && hay.includes(t))
  if (city) { score += 5; reasons.push(`cita a região "${city}"`) }
  if (icp.needSite && !p.website) score -= 15
  if ((icp.needPhone || icp.needWhatsapp) && !p.phone) score -= 15
  if (icp.needEmail && !p.email) score -= 10

  score = Math.max(0, Math.min(100, Math.round(score)))
  return { score, tier: score >= 70 ? 'A' : score >= 45 ? 'B' : 'C', reasons: reasons.slice(0, 6) }
}

// Resposta do Business Discovery → lead no formato da Prospecção / "Meus leads".
// `phone` (opcional): número já achado fora da bio, ex.: o link de WhatsApp do perfil.
function profileToLead(bd = {}, { icp = {}, foundVia = null, now = Date.now(), phone: linkPhone = null } = {}) {
  const username = normalizeUsername(bd.username)
  if (!username) return null
  const media = bd.media?.data || []
  const lastPostAt = media.map(m => m.timestamp).filter(Boolean).sort().pop() || null
  const bio = contactsFromBio(bd.biography)
  const phone = bio.phone || linkPhone || null
  const email = bio.email
  const p = {
    username, name: bd.name || null, biography: bd.biography || '', website: bd.website || null,
    followers: bd.followers_count ?? null, follows: bd.follows_count ?? null, mediaCount: bd.media_count ?? null,
    profilePic: bd.profile_picture_url || null, engagement: engagementRate(media, bd.followers_count), lastPostAt, phone, email,
  }
  const { score, tier, reasons } = scoreProfile(p, icp, now)
  return {
    key: `ig:${username}`, igUsername: username, name: p.name || `@${username}`,
    instagram: `https://www.instagram.com/${username}/`, website: p.website || '', phone: phone || '', email: email || '',
    icpScore: score, tier, icpReasons: reasons,
    igProfile: {
      username, followers: p.followers, follows: p.follows, mediaCount: p.mediaCount, engagement: p.engagement,
      biography: p.biography.slice(0, 300), profilePic: p.profilePic, lastPostAt, foundVia,
      recentPosts: media.slice(0, 3).map(m => ({ permalink: m.permalink || null, likes: m.like_count ?? null, comments: m.comments_count ?? null, at: m.timestamp || null })),
    },
  }
}

// Post da busca por hashtag → linha da tela.
function mediaToPost(m = {}, { owner } = {}) {
  const exclude = owner ? [owner] : []
  const mentions = extractMentions(m.caption, { exclude })
  return {
    id: String(m.id || ''), permalink: m.permalink || null, caption: String(m.caption || '').slice(0, 400),
    mediaType: m.media_type || null, likes: m.like_count ?? null, comments: m.comments_count ?? null, at: m.timestamp || null,
    mentions, hints: extractHandleHints(m.caption, { exclude: [...exclude, ...mentions] }),
  }
}

// Erro da Graph API → mensagem clara para a tela.
function mapGraphError(err) {
  const g = err?.response?.data?.error
  if (!g) {
    if (err?.status) return err
    if (/timeout|ECONNRESET|ENOTFOUND|EAI_AGAIN/i.test(`${err?.code} ${err?.message}`)) return httpError(504, 'O Instagram demorou para responder. Tente de novo em instantes.')
    return httpError(502, 'Não foi possível falar com o Instagram agora.')
  }
  const code = Number(g.code), sub = Number(g.error_subcode)
  if (code === 190) return httpError(401, 'A conexão com o Instagram expirou. Reconecte em Integrações → Instagram.', { reconnect: true })
  if ([4, 17, 32, 613].includes(code) || sub === 2207051) return httpError(429, 'Limite de consultas do Instagram atingido. Espere alguns minutos e tente de novo.')
  if (code === 10 || code === 200 || code === 803 || /permission|#10\)|#200\)/i.test(g.message || '')) {
    return httpError(403, 'O Instagram não liberou esta consulta para o seu app. Reconecte o Instagram em Integrações; para clientes de fora, a Meta precisa aprovar a permissão na Análise do App.', { reconnect: true, permission: true })
  }
  if (code === 24 || /hashtag.*limit|30 unique hashtags/i.test(g.message || '')) return httpError(429, 'A Meta limita a 30 hashtags diferentes por semana nesta conta. As já usadas continuam liberadas.')
  if (code === 110 || sub === 2207013 || /cannot find user|not.*business|invalid user id/i.test(g.message || '')) {
    return httpError(404, 'Perfil não encontrado ou não é uma conta comercial/criador (o Instagram só mostra dados de contas profissionais).')
  }
  return httpError(502, `Instagram: ${String(g.message || 'erro desconhecido').slice(0, 200)}`)
}

// Medido em 2026-12-08: 50 posts sempre dá "reduce the amount of data"; 25 leva ~9 s.
const MEDIA_LIMITS = [25, 10]
const MEDIA_TIMEOUT = 30_000
const isTooMuchData = (err) => {
  const g = err?.response?.data?.error
  return Boolean(g) && (Number(g.code) === 1 || /reduce the amount of data/i.test(g.message || ''))
}

// Contador semanal de hashtags: as que já estão na janela de 7 dias não contam de novo.
function hashtagWindow(rows = [], now = Date.now()) {
  const active = rows.filter(r => now - new Date(r.used_at).getTime() < WEEK_MS)
  const oldest = active.map(r => new Date(r.used_at).getTime()).sort((a, b) => a - b)[0]
  return {
    used: active.length, limit: HASHTAG_LIMIT, hashtags: active.map(r => r.hashtag),
    nextFreeAt: active.length >= HASHTAG_LIMIT && oldest ? new Date(oldest + WEEK_MS).toISOString() : null,
  }
}

// ── Conta conectada ─────────────────────────────────────────────────────────
async function loadAccount(userId, deps = {}) {
  const db = deps.supabase || supabase
  const http = deps.axios || axios
  const { data, error } = await db.from('integrations').select('config')
    .eq('user_id', userId).eq('type', 'instagram').eq('status', 'connected').maybeSingle()
  if (error) throw error
  const cfg = data?.config || {}
  if (!cfg.page_token || !cfg.page_id) return null
  const token = decryptSecret(cfg.page_token)
  let igId = cfg.ig_id ? String(cfg.ig_id) : null
  let username = cfg.ig_username || null
  if (!igId) {
    try {
      const { data: page } = await http.get(`${GRAPH}/${cfg.page_id}`, { params: { fields: 'instagram_business_account{id,username}', access_token: token }, timeout: TIMEOUT })
      igId = page?.instagram_business_account?.id ? String(page.instagram_business_account.id) : null
      username = username || page?.instagram_business_account?.username || null
    } catch (e) { throw mapGraphError(e) }
  }
  return igId ? { token, igId, username } : null
}
async function requireAccount(userId, deps) {
  const acc = await loadAccount(userId, deps)
  if (!acc) throw httpError(409, 'Conecte a conta profissional do Instagram em Integrações para buscar leads.', { notConnected: true })
  return acc
}

// ── Uso semanal de hashtags (tabela ig_hashtag_usage; sem ela, conta na memória) ──
const memUsage = new Map() // userId -> [{ hashtag, used_at }]
const isMissing = (e) => ['42P01', 'PGRST205'].includes(String(e?.code || '')) || /does not exist|schema cache/i.test(e?.message || '')

async function usageRows(userId, deps = {}) {
  const db = deps.supabase || supabase
  const since = new Date((deps.now || Date.now()) - WEEK_MS).toISOString()
  const { data, error } = await db.from('ig_hashtag_usage').select('hashtag, used_at').eq('user_id', userId).gte('used_at', since)
  if (error) { if (isMissing(error)) return { rows: memUsage.get(userId) || [], persisted: false }; throw error }
  return { rows: data || [], persisted: true }
}
async function markHashtag(userId, hashtag, persisted, deps = {}) {
  const used_at = new Date(deps.now || Date.now()).toISOString()
  if (!persisted) { memUsage.set(userId, [...(memUsage.get(userId) || []).filter(r => r.hashtag !== hashtag), { hashtag, used_at }]); return }
  const db = deps.supabase || supabase
  const { error } = await db.from('ig_hashtag_usage').upsert({ user_id: userId, hashtag, used_at }, { onConflict: 'user_id,hashtag' })
  if (error) throw error
}

// ── Rotas ───────────────────────────────────────────────────────────────────
async function status(userId, deps = {}) {
  const acc = await loadAccount(userId, deps)
  const { rows, persisted } = await usageRows(userId, deps)
  return { connected: Boolean(acc), username: acc?.username || null, ...hashtagWindow(rows, deps.now || Date.now()), persisted }
}

async function searchHashtag(userId, { hashtag, kind = 'recent' } = {}, deps = {}) {
  const tag = normalizeHashtag(hashtag)
  if (!tag) throw httpError(400, 'Digite uma hashtag válida (só letras, números e _), ex.: clinicaestetica.')
  const http = deps.axios || axios
  const acc = await requireAccount(userId, deps)
  const { rows, persisted } = await usageRows(userId, deps)
  const win = hashtagWindow(rows, deps.now || Date.now())
  const already = win.hashtags.includes(tag)
  if (!already && win.used >= HASHTAG_LIMIT) {
    throw httpError(429, `Você já usou as ${HASHTAG_LIMIT} hashtags desta semana (limite da Meta). Pode repetir as já usadas ou esperar até ${new Date(win.nextFreeAt).toLocaleDateString('pt-BR')}.`)
  }
  let hashtagId
  try {
    const { data } = await http.get(`${GRAPH}/ig_hashtag_search`, { params: { user_id: acc.igId, q: tag, access_token: acc.token }, timeout: TIMEOUT })
    hashtagId = data?.data?.[0]?.id
  } catch (e) { throw mapGraphError(e) }
  const now = deps.now || Date.now()
  if (!already) await markHashtag(userId, tag, persisted, deps)
  const usage = hashtagWindow(already ? rows : [...rows, { hashtag: tag, used_at: new Date(now).toISOString() }], now)
  if (!hashtagId) return { hashtag: tag, kind, posts: [], candidates: [], usage }

  // A Meta recusa lotes grandes ("Please reduce the amount of data…", código 1)
  // e é lenta nesta rota: tenta 25 posts e, se recusar, 10.
  let media = []
  for (const limit of MEDIA_LIMITS) {
    try {
      const { data } = await http.get(`${GRAPH}/${hashtagId}/${kind === 'top' ? 'top_media' : 'recent_media'}`, {
        params: { user_id: acc.igId, fields: 'id,caption,media_type,permalink,timestamp,like_count,comments_count', limit, access_token: acc.token }, timeout: MEDIA_TIMEOUT,
      })
      media = data?.data || []
      break
    } catch (e) {
      if (isTooMuchData(e) && limit !== MEDIA_LIMITS[MEDIA_LIMITS.length - 1]) continue
      throw mapGraphError(e)
    }
  }
  const posts = media.map(m => mediaToPost(m, { owner: acc.username }))
  // Candidatos: @perfis citados (e nomes citados sem @, marcados como hint), do mais citado para o menos.
  const count = new Map()
  const add = (u, hint) => { const c = count.get(u) || { n: 0, hint: true }; c.n += 1; c.hint = c.hint && hint; count.set(u, c) }
  for (const p of posts) { for (const u of p.mentions) add(u, false); for (const u of p.hints || []) add(u, true) }
  const candidates = [...count.entries()]
    .sort((a, b) => (a[1].hint - b[1].hint) || (b[1].n - a[1].n)).slice(0, 40)
    .map(([username, c]) => ({ username, mentions: c.n, ...(c.hint ? { hint: true } : {}) }))
  return { hashtag: tag, kind, posts, candidates, usage }
}

const BD_FIELDS = 'username,name,biography,website,followers_count,follows_count,media_count,profile_picture_url,media.limit(12){like_count,comments_count,timestamp,permalink}'

async function lookupProfiles(userId, { usernames = [], foundVia = null } = {}, deps = {}) {
  const list = [...new Set((Array.isArray(usernames) ? usernames : [usernames]).map(normalizeUsername).filter(Boolean))]
  if (!list.length) throw httpError(400, 'Digite um @ de perfil válido, ex.: @clinicasorriso.')
  if (list.length > PROFILE_BATCH) throw httpError(400, `Consulte até ${PROFILE_BATCH} perfis por vez.`)
  const http = deps.axios || axios
  const acc = await requireAccount(userId, deps)
  const icp = deps.icp !== undefined ? deps.icp : await loadIcp(userId)
  const leads = [], failures = []
  for (const username of list) {
    try {
      const { data } = await http.get(`${GRAPH}/${acc.igId}`, {
        params: { fields: `business_discovery.username(${username}){${BD_FIELDS}}`, access_token: acc.token }, timeout: TIMEOUT,
      })
      const lead = profileToLead(data?.business_discovery || {}, { icp: icp || {}, foundVia, now: deps.now || Date.now() })
      if (lead) leads.push(lead); else failures.push({ username, error: 'Perfil sem dados.' })
    } catch (e) {
      const m = mapGraphError(e)
      // Falha de conta/permissão/limite vale para todos: para aqui com a mensagem clara.
      if ([401, 403, 429, 504].includes(m.status)) { if (!leads.length) throw m; failures.push({ username, error: m.message }); break }
      failures.push({ username, error: m.message })
    }
  }
  leads.sort((a, b) => b.icpScore - a.icpScore)
  return { leads, failures }
}

// Um perfil cru do Business Discovery (com legendas, para seguir as @menções).
// Usado pela varredura em rede (instagramCrawl.js); erros já saem traduzidos.
const BD_CRAWL_FIELDS = 'username,name,biography,website,followers_count,follows_count,media_count,profile_picture_url,media.limit(12){caption,like_count,comments_count,timestamp,permalink}'
async function discoverRaw(acc, username, deps = {}) {
  const http = deps.axios || axios
  try {
    const { data } = await http.get(`${GRAPH}/${acc.igId}`, {
      params: { fields: `business_discovery.username(${username}){${BD_CRAWL_FIELDS}}`, access_token: acc.token }, timeout: TIMEOUT,
    })
    return data?.business_discovery || null
  } catch (e) { throw mapGraphError(e) }
}

async function loadIcp(userId) {
  try { return (await require('./quality').getProfile(userId))?.profile || {} } catch { return {} }
}

module.exports = {
  HASHTAG_LIMIT, PROFILE_BATCH,
  normalizeHashtag, normalizeUsername, extractMentions, extractHandleHints, phoneFromLinks, isWhatsappLink, contactsFromBio, engagementRate, scoreProfile, profileToLead, mediaToPost, mapGraphError, hashtagWindow,
  loadAccount, requireAccount, discoverRaw, status, searchHashtag, lookupProfiles,
}
