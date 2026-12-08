// Prospecção → Instagram por palavra-chave ("clínica de estética são paulo").
//
// A API oficial da Meta não tem busca de perfis por palavra-chave nem por cidade, e na busca
// por hashtag não diz quem postou. Para pesquisar no Instagram inteiro, usamos a mesma conta
// Apify da busca do Google Maps (ator apify/instagram-search-scraper, só dados públicos de
// perfis), pagando com o crédito grátis do mês: cada perfil custa ~US$ 0,0027 e a busca
// nunca passa do que resta do crédito (leadSearch.getCredit).
//
// Cada perfil vira lead no mesmo formato da consulta oficial (profileToLead): nota A/B/C,
// engajamento dos últimos posts, site e telefone (bio ou link de WhatsApp do perfil).
// Não precisa do Instagram conectado.
const leadSearch = require('../leadSearch')
const ig = require('./instagram')

const ACTOR = process.env.APIFY_IG_SEARCH_ACTOR || 'apify~instagram-search-scraper'
const API = 'https://api.apify.com/v2'
const PRICE_PER_PROFILE = 0.0027 // US$, plano gratuito do Apify
const SAFETY = 1.5
const MIN_PROFILES = 5
const MAX_PROFILES = 30
const httpError = (status, message, extra = {}) => Object.assign(new Error(message), { status, expected: true, ...extra })
const num = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : null }

const isAvailable = () => leadSearch.isConfigured()

// "Clínica, estética  SP" → "Clínica estética SP" (vírgula separaria em várias buscas no Apify).
function normalizeQuery(q) {
  const s = String(q || '').replace(/[,;\n\r]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
  return s.length >= 3 ? s : null
}

// Item do Apify → lead da Prospecção (ou null para conta privada / sem @).
function apifyProfileToLead(x = {}, { icp = {}, foundVia = null, now = Date.now() } = {}) {
  if (!x || x.private) return null
  const urls = [x.externalUrl, ...(Array.isArray(x.externalUrls) ? x.externalUrls : []).map(e => e?.url || e?.lynx_url)].filter(Boolean)
  const site = urls.find(u => !ig.isWhatsappLink(u)) || null
  const bd = {
    username: x.username, name: x.fullName || null, biography: x.biography || '', website: site,
    followers_count: num(x.followersCount), follows_count: num(x.followsCount), media_count: num(x.postsCount),
    profile_picture_url: x.profilePicUrl || null,
    // Curtidas ocultas vêm como -1: esse post fica fora da média de engajamento.
    media: { data: (Array.isArray(x.latestPosts) ? x.latestPosts : []).slice(0, 12).filter(p => !(Number(p?.likesCount) < 0)).map(p => ({
      like_count: num(p?.likesCount), comments_count: num(p?.commentsCount), timestamp: p?.timestamp || null, permalink: p?.url || null,
    })) },
  }
  const lead = ig.profileToLead(bd, { icp, foundVia, now, phone: ig.phoneFromLinks(urls) })
  if (!lead) return null
  lead.igProfile.isBusiness = x.isBusinessAccount == null ? null : Boolean(x.isBusinessAccount)
  lead.igProfile.category = x.businessCategoryName && x.businessCategoryName !== 'None' ? String(x.businessCategoryName) : null
  lead.igProfile.verified = Boolean(x.verified)
  return lead
}

// Quantos perfis buscar: o pedido, dentro de 5–30 e do crédito grátis que resta.
function plan(requested, credit) {
  const want = Math.min(MAX_PROFILES, Math.max(MIN_PROFILES, Math.round(Number(requested) || 20)))
  const affordable = Math.floor((Number(credit?.remainingUsd) || 0) / (PRICE_PER_PROFILE * SAFETY))
  const limit = Math.min(want, affordable)
  return { limit, capUsd: Math.max(0.01, limit * PRICE_PER_PROFILE * SAFETY) }
}

async function discover(userId, { query, limit } = {}, deps = {}) {
  const q = normalizeQuery(query)
  if (!q) throw httpError(400, 'Digite o que procurar (3+ letras), ex.: clínica de estética são paulo.')
  if (!(deps.available ?? isAvailable())) throw httpError(503, 'A busca por palavra-chave não está disponível: o servidor não tem a chave do Apify (APIFY_TOKEN).')
  const credit = await (deps.getCredit || leadSearch.getCredit)()
  const { limit: n, capUsd } = plan(limit, credit)
  if (n < MIN_PROFILES) throw httpError(402, 'O crédito grátis do mês para buscas acabou. Ele renova no início do próximo ciclo do Apify.')

  const doFetch = deps.fetch || fetch
  const url = `${API}/acts/${ACTOR}/run-sync-get-dataset-items?timeout=170&maxTotalChargeUsd=${capUsd.toFixed(3)}`
  let res
  try {
    res = await doFetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.APIFY_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ search: q, searchType: 'user', searchLimit: n }),
      signal: AbortSignal.timeout(200_000),
    })
  } catch (e) {
    throw httpError(504, 'A busca no Instagram demorou demais. Tente de novo com menos perfis.')
  }
  const text = await res.text()
  if (!res.ok) throw httpError(res.status >= 500 ? 502 : 400, leadSearch.friendlyApifyError(res.status, text))
  let items = []
  try { items = JSON.parse(text) } catch { throw httpError(502, 'Resposta inesperada da busca no Instagram.') }
  if (!Array.isArray(items)) items = []

  const icp = deps.icp !== undefined ? deps.icp : await loadIcp(userId)
  const now = deps.now || Date.now()
  const seen = new Set()
  const leads = []
  for (const x of items) {
    const lead = apifyProfileToLead(x, { icp: icp || {}, foundVia: `busca: ${q}`, now })
    if (!lead || seen.has(lead.igUsername)) continue
    seen.add(lead.igUsername)
    leads.push(lead)
  }
  leads.sort((a, b) => b.icpScore - a.icpScore)
  const costUsd = Math.round(items.length * PRICE_PER_PROFILE * 1000) / 1000
  return {
    query: q, leads, costUsd,
    creditLeftUsd: credit?.remainingUsd != null ? Math.max(0, Math.round((credit.remainingUsd - costUsd) * 1000) / 1000) : null,
  }
}

async function loadIcp(userId) {
  try { return (await require('./quality').getProfile(userId))?.profile || {} } catch { return {} }
}

module.exports = { discover, apifyProfileToLead, normalizeQuery, plan, isAvailable, PRICE_PER_PROFILE, MIN_PROFILES, MAX_PROFILES }
