// Busca na web pela API oficial do Brave Search. O plano dá US$ 5 de crédito por mês
// (~1.000 buscas) — para ficar no grátis, contamos as buscas do mês e paramos antes.
//   server/.env: BRAVE_SEARCH_KEY=<chave do painel api-dashboard.search.brave.com>
//                BRAVE_MONTHLY_LIMIT=900 (opcional; teto de buscas por mês)
// Buscadores comuns (Google, Bing, DuckDuckGo) bloqueiam consultas automáticas vindas de
// servidor; não tentamos contornar isso — a API existe para esse uso.
const fs = require('fs')
const path = require('path')

const ENDPOINT = 'https://api.search.brave.com/res/v1/web/search'
const USAGE_FILE = path.join(__dirname, '..', '.cache', 'brave-usage.json')
const httpError = (status, message) => Object.assign(new Error(message), { status })

const isAvailable = () => Boolean(process.env.BRAVE_SEARCH_KEY)
const monthlyLimit = () => Math.max(1, Number(process.env.BRAVE_MONTHLY_LIMIT) || 900)
const monthOf = (now = Date.now()) => new Date(now).toISOString().slice(0, 7)

// Contador do mês (arquivo local; se não der para gravar, fica na memória).
let mem = null
function readUsage(now = Date.now()) {
  const month = monthOf(now)
  if (mem?.month === month) return mem
  try {
    const u = JSON.parse(fs.readFileSync(USAGE_FILE, 'utf8'))
    mem = u?.month === month ? { month, used: Number(u.used) || 0 } : { month, used: 0 }
  } catch { mem = { month, used: 0 } }
  return mem
}
function addUsage(n = 1, now = Date.now()) {
  const u = readUsage(now)
  u.used += n
  try { fs.mkdirSync(path.dirname(USAGE_FILE), { recursive: true }); fs.writeFileSync(USAGE_FILE, JSON.stringify(u)) } catch { /* só memória */ }
  return u
}
function usage(now = Date.now()) {
  const u = readUsage(now)
  return { month: u.month, used: u.used, limit: monthlyLimit(), left: Math.max(0, monthlyLimit() - u.used) }
}

// Uma busca. Devolve [{ url, title, description }].
async function search(q, { count = 20, offset = 0, country = 'BR', lang = 'pt-br' } = {}, deps = {}) {
  const key = deps.key ?? process.env.BRAVE_SEARCH_KEY
  if (!key) throw httpError(503, 'Busca na web desligada: crie a chave grátis do Brave Search (api-dashboard.search.brave.com) e coloque BRAVE_SEARCH_KEY no server/.env.')
  const now = deps.now || Date.now()
  if (usage(now).left <= 0) throw httpError(429, `Chegou no limite de ${monthlyLimit()} buscas deste mês (para ficar no crédito grátis do Brave). Volta no dia 1º.`)
  // extra_snippets: até 5 trechos a mais por resultado (no LinkedIn trazem o "Sobre" e a experiência).
  const params = new URLSearchParams({ q: String(q).slice(0, 400), count: String(Math.max(1, Math.min(20, count))), offset: String(Math.max(0, Math.min(9, offset))), country, search_lang: lang, safesearch: 'off', extra_snippets: 'true' })
  const doFetch = deps.fetch || fetch
  let res
  try {
    res = await doFetch(`${ENDPOINT}?${params}`, { headers: { Accept: 'application/json', 'X-Subscription-Token': key }, signal: AbortSignal.timeout(15_000) })
  } catch { throw httpError(504, 'A busca na web demorou para responder. Tente de novo.') }
  addUsage(1, now)
  const data = await res.json().catch(() => ({}))
  // O Brave responde 422 (não 401) quando a chave é inválida.
  if (res.status === 401 || res.status === 403 || data?.error?.code === 'SUBSCRIPTION_TOKEN_INVALID') throw httpError(401, 'A chave do Brave Search foi recusada. Confira BRAVE_SEARCH_KEY no server/.env (a chave começa com "BSA").')
  if (res.status === 429) throw httpError(429, 'O Brave Search pediu para ir mais devagar (ou o crédito do mês acabou). Tente em alguns minutos.')
  if (!res.ok) throw httpError(502, `Busca na web falhou (${res.status}).`)
  const clean = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'")
  return (data?.web?.results || []).map(r => ({
    url: String(r.url || ''), title: clean(r.title), description: clean(r.description),
    extra: (Array.isArray(r.extra_snippets) ? r.extra_snippets : []).map(clean).filter(Boolean),
  }))
}

module.exports = { isAvailable, usage, search, monthlyLimit, _reset: () => { mem = null } }
