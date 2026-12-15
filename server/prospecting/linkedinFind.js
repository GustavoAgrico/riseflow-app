// Prospecção no LinkedIn sem custo e sem login: perfis PÚBLICOS achados por busca na web
// (API oficial do Brave Search, crédito grátis do mês — ver webSearch.js).
//   1. Busca  → site:linkedin.com/in "<termo>" → nome, cargo (headline), cidade e seguidores
//               vêm do título e do resumo que o buscador mostra. Nada de abrir o LinkedIn.
//   2. Filtro → a oferta (mentoria, curso, consultoria…) tem que aparecer no cargo/resumo.
//   3. Contato → o LinkedIn quase nunca mostra telefone. Se o resumo trouxer @instagram, site
//               ou WhatsApp, usamos; senão (opcional) procuramos o Instagram da pessoa e lemos
//               o WhatsApp pela API oficial da Meta (bio ou link da bio) — também grátis.
const web = require('./webSearch')
const ig = require('./instagram')
const crawl = require('./instagramCrawl')

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const httpError = (status, message) => Object.assign(new Error(message), { status })
const MAX_TERMS = 6
const MAX_LIMIT = 100
const MAX_CROSS = 40

// ── Funções puras (testadas) ────────────────────────────────────────────────
function profileUrl(url) {
  const m = String(url || '').match(/^https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/in\/([^/?#]+)/i)
  if (!m) return null
  let slug = m[1]
  try { slug = decodeURIComponent(slug) } catch { /* mantém */ }
  slug = slug.toLowerCase()
  return { slug, url: `https://www.linkedin.com/in/${encodeURIComponent(slug)}` }
}

// "26 mil seguidores", "26K followers", "1.234 seguidores" → número
function parseFollowers(text) {
  const m = String(text || '').match(/([\d][\d.,]*)\s*(mil|k|mi|m)?\s*(?:seguidores|followers)/i)
  if (!m) return null
  const unit = (m[2] || '').toLowerCase()
  let n = unit ? Number(m[1].replace(',', '.')) : Number(m[1].replace(/[.,]/g, ''))
  if (!Number.isFinite(n)) return null
  if (unit === 'mil' || unit === 'k') n *= 1000
  if (unit === 'mi' || unit === 'm') n *= 1_000_000
  return Math.round(n)
}

// País do perfil. O endereço já diz muito (br.linkedin.com = Brasil, mx.linkedin.com = México);
// no www, vale o texto: "Brasil", uma UF/estado brasileiro ou o nome de outro país.
// Devolve 'BR', o código de outro país ou null (não dá para saber; aí o perfil fica).
const FOREIGN = [
  ['MX', /m[eé]xico/], ['PT', /portugal|lisboa|porto, portugal/], ['AR', /argentina|buenos aires/], ['CL', /\bchile\b|santiago de chile/],
  ['CO', /col[oô]mbia|bogot[aá]/], ['PE', /\bper[uú]\b|\blima, per/], ['UY', /urugua[iy]|montevid/], ['PY', /paragua[iy]|assun[cç][aã]o|asunci[oó]n/],
  ['US', /estados unidos|united states|\busa\b/], ['ES', /espanha|espana|\bspain\b|madrid|barcelona/], ['CA', /canad[aá]|toronto/],
  ['GB', /reino unido|united kingdom|london|londres/], ['AO', /angola|luanda/], ['MZ', /mo[cç]ambique|maputo/],
  ['DE', /alemanha|germany/], ['FR', /fran[cç]a|france/], ['IT', /it[aá]lia|italy/], ['IE', /irlanda|ireland/],
]
const BR_HINT = /\bbra[sz]il\b|s[aã]o paulo|rio de janeiro|minas gerais|paran[aá]|santa catarina|rio grande do sul|bahia|pernambuco|cear[aá]|goi[aá]s|distrito federal|bras[ií]lia|esp[ií]rito santo|paraiba|amazonas|mato grosso/
function countryOf(url, text = '') {
  const sub = String(url || '').match(/^https?:\/\/([a-z]{2})\.linkedin\.com\//i)?.[1]?.toLowerCase()
  if (sub && sub !== 'br') return sub.toUpperCase()
  if (sub === 'br') return 'BR'
  const t = fold(text)
  if (BR_HINT.test(t)) return 'BR'
  for (const [code, re] of FOREIGN) if (re.test(t)) return code
  return null
}

// Nome de empresa/página no lugar de pessoa ("Line Consultoria", "R.P. Cursos Tributários").
const COMPANY = /\b(consultoria|assessoria|cursos?|treinamentos?|ltda|eireli|s\/a|instituto|escola|academia|ag[eê]ncia|grupo|solu[cç][oõ]es|editora|comunidade|hub|company|oficial|servi[cç]os|empresa|neg[oó]cios digitais|marketing digital|educa[cç][aã]o|associa[cç][aã]o|clube|studio|est[uú]dio)\b/i
// "Localização: Mogi das Cruzes. View X's profile on LinkedIn…" → "Mogi das Cruzes".
// Corta no fim da frase e no texto padrão do LinkedIn (inglês e português).
function cleanCity(raw) {
  let c = String(raw || '')
  c = c.split(/\.\s|\s(?:View|Veja|Visualize|Ver o perfil|Experi[eê]ncia|Experience|Education|Forma[cç][aã]o|Conex[oõ]es|connections|followers|seguidores)\b/i)[0]
  c = c.replace(/[.\s,;:–—-]+$/, '').trim()
  if (!c || c.length > 60 || /linkedin|profile|perfil|\d{2,}/i.test(c)) return null
  return c
}

// Cargo no lugar do nome ("consultor claro", "Mentora de Vendas"): perfil genérico, não pessoa.
const ROLE_AS_NAME = /^(?:consultor|consultora|mentor|mentora|vendedor|vendedora|representante|especialista|coach|corretor|corretora|gerente|diretor|diretora|analista|assistente|atendimento|vendas|comercial|marketing)\b/i
function isCompanyName(name = '') {
  const n = String(name || '').trim()
  if (!n) return false
  if (/[&®™]|\.com\b/i.test(n)) return true
  if (ROLE_AS_NAME.test(fold(n))) return true
  return COMPANY.test(fold(n))
}

// Resultado do buscador → pessoa. Título típico: "Nome Sobrenome - Cargo | Empresa | LinkedIn".
function parseResult(r = {}) {
  const p = profileUrl(r.url)
  if (!p) return null
  const title = String(r.title || '').replace(/\s*[|·-]\s*LinkedIn\s*$/i, '').trim()
  const cut = title.search(/\s[-–—]\s/)
  const name = (cut > 0 ? title.slice(0, cut) : title).trim()
  const headline = cut > 0 ? title.slice(cut).replace(/^\s*[-–—]\s*/, '').trim() : ''
  // Resumo + trechos extras do buscador (o "Sobre" e a experiência costumam vir aí).
  const extra = (Array.isArray(r.extra) ? r.extra : []).filter(x => x && !String(r.description || '').includes(x))
  const desc = [String(r.description || ''), ...extra].join(' · ')
  const city = cleanCity((desc.match(/(?:Localiza[cç][aã]o|Location)\s*:\s*([^·|\n]+)/i) || [])[1]) ||
    (desc.match(/([A-ZÀ-Ý][A-Za-zÀ-ÿ' ]{1,40}?),\s*([A-ZÀ-Ý][A-Za-zÀ-ÿ ]{1,30}?),\s*Bra[sz]il\b/) || []).slice(1, 3).join(', ').replace(/^\s*(?:\d+\s+)?(?:months?|years?|meses|anos?|mos?|yrs?)\s+/i, '') || null
  const igHandle = ig.normalizeUsername((desc.match(/instagram\.com\/([A-Za-z0-9._]+)/i) || [])[1] || '') ||
    ig.extractMentions(desc).find(u => u.length >= 4) || null
  const site = (desc.match(/\bhttps?:\/\/(?!(?:www\.)?(?:linkedin|instagram|facebook)\.com)[^\s)]+/i) || [])[0] || null
  return {
    slug: p.slug, linkedin: p.url, name: name || null, headline: headline || null, city,
    country: countryOf(r.url, `${desc} ${city || ''}`),
    followers: parseFollowers(desc) ?? parseFollowers(title),
    phone: ig.contactsFromBio(desc).phone || ig.phoneFromLinks([desc]) || null,
    igHandle, website: site, snippet: desc.slice(0, 600),
  }
}

function buildQuery(term, { city } = {}) {
  const t = String(term || '').replace(/"/g, '').trim()
  const c = String(city || '').replace(/"/g, '').trim()
  return `site:linkedin.com/in "${t}"${c ? ` "${c}"` : ''}`
}

// Nota 0–100 com a mesma régua do resto da Prospecção (A 70+, B 45–69).
function scorePerson(p = {}, { offerHit } = {}) {
  let score = 0
  const reasons = []
  if (offerHit) { score += 30; reasons.push(`oferece "${offerHit}"`) }
  if (p.phone) { score += 30; reasons.push(p.phoneVia === 'instagram' ? 'WhatsApp achado no Instagram' : 'telefone/WhatsApp público') }
  if (p.igUsername) { score += 10; reasons.push('Instagram encontrado') }
  const f = Number(p.followers) || 0
  if (f >= 20000) { score += 25; reasons.push('20 mil+ seguidores no LinkedIn') }
  else if (f >= 5000) { score += 15; reasons.push('5 mil+ seguidores no LinkedIn') }
  if (p.website) { score += 5; reasons.push('tem site') }
  score = Math.min(100, score)
  return { score, tier: score >= 70 ? 'A' : score >= 45 ? 'B' : 'C', reasons }
}

// Nome do LinkedIn bate com o nome do perfil do Instagram? (evita pegar o WhatsApp de outra pessoa)
function sameName(a, b) {
  const words = (s) => fold(s).replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(w => w.length >= 3)
  const A = words(a), B = new Set(words(b))
  if (!A.length || !B.size) return false
  const hits = A.filter(w => B.has(w)).length
  return hits >= Math.min(2, A.length)
}

// Cargo de funcionário (vendedor de loja, analista…): não é especialista com oferta própria.
const EMPLOYEE = /\b(vendedora?|representante comercial|analista|assistente|auxiliar|estagi[aá]ri[oa]|operadora?|atendente|recepcionista|promotora? de vendas|caixa|propagandista|sdr|bdr|executiv[oa] de (?:vendas|contas))\b/i
function isEmployee(headline = '') {
  const h = String(headline || '')
  // "Mentora | Analista" ainda vale: só descarta quando não há sinal de oferta própria no cargo.
  if (/mentor|mentoria|fundador|founder|ceo|s[oó]ci[oa]|criador|palestrante|coach|autor/i.test(h)) return false
  return EMPLOYEE.test(h)
}

// Triagem de um perfil antes de gastar qualquer busca com ele.
// → { skip: 'sem_oferta' | 'fora_do_brasil' | 'empresa' | 'funcionario' } ou { offerHit }
function screenPerson(p, offerList, { brazilOnly = true } = {}) {
  const hay = fold(`${p.headline || ''} ${p.snippet || ''}`)
  const offerHit = offerList.find(t => hay.includes(t)) || null
  if (!offerHit) return { skip: 'sem_oferta' }
  if (brazilOnly && p.country && p.country !== 'BR') return { skip: 'fora_do_brasil' }
  if (isCompanyName(p.name)) return { skip: 'empresa' }
  if (isEmployee(p.headline)) return { skip: 'funcionario' }
  return { offerHit }
}

// Procura o Instagram da pessoa e lê o WhatsApp de lá (bio, link ou página do link).
// Devolve true se gastou uma checagem (achou candidatos). Erro 429 da Meta sobe para quem chamou.
async function crossInstagram1(acc, p, { offerList, stats, deps = {}, webApi = web, igApi = ig } = {}) {
  let handles = p.igHandle ? [p.igHandle] : []
  if (!handles.length && webApi.usage().left > 0) {
    try {
      const rows = await webApi.search(`site:instagram.com "${p.name}"`, { count: 5 }, deps)
      stats.buscas = (stats.buscas || 0) + 1
      handles = [...new Set(rows.map(r => ig.normalizeUsername(r.url)).filter(Boolean))].slice(0, 3)
    } catch (e) { if (e.status === 429) throw e }
  }
  if (!handles.length) return false
  // Até 3 candidatos: o primeiro resultado nem sempre é a pessoa.
  let bd = null
  for (const h of handles) {
    const cand = await igApi.discoverRaw(acc, h, deps).catch(e => { if (e.status === 429) throw e; return null })
    if (!cand || !sameName(p.name, `${cand.name || ''} ${cand.username || ''}`)) continue
    // Mesmo nome não basta (homônimos): o Instagram também tem que falar da oferta.
    const igHay = fold(`${cand.name || ''} ${cand.username || ''} ${cand.biography || ''}`)
    if (!offerList.some(t => igHay.includes(t))) { stats.homonimos = (stats.homonimos || 0) + 1; continue }
    bd = cand; break
  }
  if (!bd) return true
  stats.cruzados_instagram = (stats.cruzados_instagram || 0) + 1
  p.igUsername = bd.username
  p.igFollowers = bd.followers_count ?? null
  if (!p.website && bd.website) p.website = bd.website
  if (p.phone) return true // já tem WhatsApp: só faltava o Instagram
  const wa = await crawl.whatsappFor(bd, deps)
  if (wa.phone) { p.phone = wa.phone; p.phoneVia = 'instagram'; stats.whatsapp_instagram = (stats.whatsapp_instagram || 0) + 1 }
  return true
}

// Pessoa achada → lead no formato da Prospecção.
function personToLead(p) {
  const s = scorePerson(p, { offerHit: p.offerHit })
  return {
    key: `li:${p.slug}`, name: p.name || p.slug, phone: p.phone || '', email: '', website: p.website || '',
    linkedin: p.linkedin, instagram: p.igUsername ? `https://www.instagram.com/${p.igUsername}/` : '', igUsername: p.igUsername || '',
    city: p.city || '', category: p.offerHit, icpScore: s.score, tier: s.tier, icpReasons: s.reasons,
    liProfile: { headline: p.headline, followers: p.followers, snippet: p.snippet, term: p.term, phoneVia: p.phoneVia || (p.phone ? 'linkedin' : null), igFollowers: p.igFollowers ?? null },
  }
}

// ── Busca ───────────────────────────────────────────────────────────────────
async function find(userId, { terms = [], city = '', limit = 30, crossInstagram = true, offer, brazilOnly = true } = {}, deps = {}) {
  const webApi = deps.web || web
  const igApi = deps.ig || ig
  if (!webApi.isAvailable()) throw httpError(503, 'Busca no LinkedIn desligada: crie a chave grátis do Brave Search (api-dashboard.search.brave.com) e coloque BRAVE_SEARCH_KEY no server/.env.')
  const list = [...new Set((Array.isArray(terms) ? terms : String(terms).split(/[,;\n]/)).map(t => String(t).trim()).filter(t => t.length >= 3))].slice(0, MAX_TERMS)
  if (!list.length) throw httpError(400, 'Diga o que procurar, ex.: mentora de carreira, consultor financeiro.')
  const max = Math.max(1, Math.min(MAX_LIMIT, Number(limit) || 30))
  const offerList = crawl.offerTerms(offer || crawl.DEFAULT_RULES.offer)

  const people = new Map()
  const stats = { buscas: 0, resultados: 0, sem_oferta: 0, cruzados_instagram: 0, whatsapp_instagram: 0 }
  // Rodízio entre os termos, uma página (20) por vez, até juntar o pedido ou esgotar (10 páginas/termo).
  for (let page = 0; page < 10 && people.size < max; page++) {
    let gotAny = false
    for (const term of list) {
      if (people.size >= max) break
      let rows
      try { rows = await webApi.search(buildQuery(term, { city }), { count: 20, offset: page }, deps) } catch (e) {
        if (!people.size) throw e
        stats.parou = e.message; break
      }
      stats.buscas++
      for (const r of rows) {
        const p = parseResult(r)
        if (!p || people.has(p.slug)) continue
        stats.resultados++
        gotAny = true
        const chk = screenPerson(p, offerList, { brazilOnly })
        if (chk.skip) { stats[chk.skip] = (stats[chk.skip] || 0) + 1; continue }
        people.set(p.slug, { ...p, offerHit: chk.offerHit, term })
        if (people.size >= max) break
      }
    }
    if (!gotAny || stats.parou) break
  }

  // Contato pelo Instagram (grátis, API oficial): handle do resumo ou uma busca "nome site:instagram.com".
  const out = [...people.values()]
  let acc = null
  if (crossInstagram) acc = await igApi.loadAccount(userId, deps).catch(() => null)
  if (acc) {
    let checks = 0
    for (const p of out) {
      if (p.phone || checks >= MAX_CROSS) continue
      try {
        if (await crossInstagram1(acc, p, { offerList, stats, deps, webApi, igApi })) checks++
      } catch (e) { if (e.status === 429) break }
    }
  }

  const leads = out.map(personToLead).sort((a, b) => b.icpScore - a.icpScore)
  return { terms: list, city: city || null, leads, stats, usage: webApi.usage() }
}

module.exports = { profileUrl, parseFollowers, parseResult, buildQuery, scorePerson, sameName, isEmployee, isCompanyName, countryOf, screenPerson, crossInstagram1, personToLead, find, MAX_LIMIT, MAX_TERMS }
