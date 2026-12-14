// Caçada de leads no LinkedIn em segundo plano (sem login, sem custo).
// Diferente da busca rápida (linkedinFind.find, que responde na hora e para em 100 perfis),
// a caçada roda no servidor até juntar a quantidade pedida e salva cada lote em "Meus leads":
//   • Termos inteligentes: de um nicho ("vendas") monta as variações que as pessoas usam no cargo
//     (mentor/mentora/mentoria/consultor/consultora/especialista de vendas).
//   • Continua de onde parou: guarda, por termo, a última página já lida (server/.cache/li-hunt).
//     A próxima caçada do mesmo termo traz gente nova em vez de repetir os primeiros resultados.
//   • Não gasta busca com quem já está salvo, com funcionário (vendedor, analista…) nem com quem
//     não cita a oferta. O WhatsApp vem do Instagram da pessoa (API oficial da Meta).
//   • Respeita o crédito grátis do Brave: nunca passa do orçamento de buscas da caçada nem do mês.
const fs = require('fs')
const path = require('path')
const web = require('./webSearch')
const ig = require('./instagram')
const crawl = require('./instagramCrawl')
const li = require('./linkedinFind')

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const httpError = (status, message) => Object.assign(new Error(message), { status })
const clampInt = (v, min, max, dflt) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : dflt }

const MAX_TARGET = 300
const MAX_TERMS = 20
const PAGES = 10 // o Brave entrega até 10 páginas (200 resultados) por termo
const RESERVE = 20 // buscas do mês que a caçada nunca usa (sobra para a busca rápida)
const GAP_MS = 1100 // o plano grátis do Brave aceita 1 busca por segundo
const PAUSE_MS = 20 * 60_000
const MAX_PAUSES = 3
const ONLY = {
  bons: 'Tier A e B (com WhatsApp ou Instagram)',
  whatsapp: 'só com WhatsApp',
  todos: 'todos que citam a oferta',
}
// Teto de buscas por lead pedido, conforme o filtro (quanto mais exigente, mais buscas por lead).
const PER_LEAD = { bons: 15, whatsapp: 20, todos: 4 }
const CACHE_DIR = path.join(__dirname, '..', '.cache', 'li-hunt')

// ── Funções puras (testadas) ────────────────────────────────────────────────
const ROLE = /^(mentor|mentora|mentoria|consultor|consultora|consultoria|especialista|coach|estrategista|treinador|treinadora|palestrante)\b/i
const PAIR = { mentor: 'mentora', mentora: 'mentor', consultor: 'consultora', consultora: 'consultor', treinador: 'treinadora', treinadora: 'treinador' }

// "vendas" → mentor de vendas, mentora de vendas, mentoria de vendas, consultor(a) de vendas, especialista em vendas.
// "mentora de carreira" → ela mesma + "mentor de carreira".
function expandTerms({ niche, terms } = {}) {
  const raw = [
    ...(Array.isArray(terms) ? terms : String(terms || '').split(/[,;\n]/)),
    ...(Array.isArray(niche) ? niche : String(niche || '').split(/[,;\n]/)),
  ].map(t => String(t).replace(/["]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()).filter(t => t.length >= 3)
  const out = []
  const add = (t) => { if (t && !out.includes(t)) out.push(t) }
  for (const t of raw) {
    const m = t.match(ROLE)
    if (m) {
      add(t)
      const other = PAIR[m[1].toLowerCase()]
      if (other) add(other + t.slice(m[1].length))
    } else {
      const de = /^(em|de|da|do|para)\s/.test(t) ? t : `de ${t}`
      add(`mentor ${de}`); add(`mentora ${de}`); add(`mentoria ${de}`)
      add(`consultor ${de}`); add(`consultora ${de}`)
      add(`especialista ${de.replace(/^de\s/, 'em ')}`)
    }
  }
  return out.slice(0, MAX_TERMS)
}

function passesFilter(lead, only) {
  if (only === 'todos') return true
  if (only === 'whatsapp') return !!lead.phone
  return lead.tier === 'A' || lead.tier === 'B'
}

// ── Onde parou (por usuário e termo) ────────────────────────────────────────
const fileStore = {
  load(userId) {
    try { return JSON.parse(fs.readFileSync(path.join(CACHE_DIR, `${String(userId).replace(/[^\w-]/g, '')}.json`), 'utf8')) || {} } catch { return {} }
  },
  save(userId, cursor) {
    try {
      fs.mkdirSync(CACHE_DIR, { recursive: true })
      fs.writeFileSync(path.join(CACHE_DIR, `${String(userId).replace(/[^\w-]/g, '')}.json`), JSON.stringify(cursor))
    } catch { /* sem disco: a caçada segue, só não lembra a página */ }
  },
}

// Pessoas do LinkedIn que já estão em "Meus leads" (pela chave li: ou pelo link salvo).
async function knownSlugs(userId) {
  const set = new Set()
  try {
    const { supabase } = require('../supabaseClient')
    for (let from = 0; from < 20000; from += 1000) {
      const { data, error } = await supabase.from('prospect_leads').select('key, linkedin:data->>linkedin')
        .eq('user_id', userId).in('source', ['linkedin', 'lista']).range(from, from + 999)
      if (error || !data?.length) break
      for (const r of data) {
        if (String(r.key).startsWith('li:')) set.add(String(r.key).slice(3))
        const p = li.profileUrl(r.linkedin)
        if (p) set.add(p.slug)
      }
      if (data.length < 1000) break
    }
  } catch { /* sem banco: só não pula os já salvos */ }
  return set
}

// ── Caçada ──────────────────────────────────────────────────────────────────
const jobs = new Map()
const emptyStats = () => ({ perfis: 0, ja_salvos: 0, sem_oferta: 0, fora_do_brasil: 0, empresa: 0, funcionario: 0, cruzados_instagram: 0, whatsapp_instagram: 0, homonimos: 0, fora_do_filtro: 0, no_crm: 0, excluido: 0, salvos: 0 })

function snapshot(job) {
  if (!job) return null
  const { userId, cancelled, seen, spent, ...pub } = job
  return { ...pub, searches: spent ? spent() : pub.searches, found: job.found.slice(-100) }
}
const get = (userId) => snapshot(jobs.get(userId))

function cancel(userId) {
  const job = jobs.get(userId)
  if (!job || !['rodando', 'pausado'].includes(job.status)) throw httpError(404, 'Nenhuma caçada em andamento.')
  job.cancelled = true
  return snapshot(job)
}

async function start(userId, input = {}, deps = {}) {
  const webApi = deps.web || web
  if (!webApi.isAvailable()) throw httpError(503, 'Busca no LinkedIn desligada: crie a chave grátis do Brave Search (api-dashboard.search.brave.com) e coloque BRAVE_SEARCH_KEY no server/.env.')
  const cur = jobs.get(userId)
  if (cur && ['rodando', 'pausado'].includes(cur.status)) throw httpError(409, 'Já existe uma caçada em andamento. Acompanhe ou pare a atual antes de começar outra.')
  const terms = expandTerms(input)
  if (!terms.length) throw httpError(400, 'Diga o nicho (ex.: vendas, finanças) ou os cargos (ex.: mentora de carreira).')
  const target = clampInt(input.target, 1, MAX_TARGET, 50)
  const only = ONLY[input.only] ? input.only : 'bons'
  const left = Number(webApi.usage().left) || 0
  // Teste real (2026-12-09): no filtro A/B sai ~1 lead bom a cada 10–15 buscas (perfil + Instagram).
  const budget = Math.min(left - RESERVE, clampInt(input.maxSearches, 10, 800, target * PER_LEAD[only]))
  if (budget < 5) throw httpError(429, `O crédito grátis de buscas do mês está acabando (${left} restantes). A caçada volta no dia 1º.`)
  const city = String(input.city || '').replace(/"/g, '').trim().slice(0, 80)
  const used0 = Number(webApi.usage().used) || 0
  const job = {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    userId, status: 'rodando', startedAt: new Date().toISOString(), finishedAt: null,
    label: String(input.label || `LinkedIn · caçada ${terms.slice(0, 2).join(', ')}${terms.length > 2 ? '…' : ''}${city ? ` · ${city}` : ''}`).slice(0, 200),
    terms, city: city || null, target, only, onlyLabel: ONLY[only], crossInstagram: input.crossInstagram !== false,
    brazilOnly: input.brazilOnly !== false,
    maxSearches: budget, searches: 0, pauses: 0, pauseUntil: null, igPauseUntil: null, pauseReason: null, igQueue: 0, error: null, notes: [],
    stats: emptyStats(), saved: { added: 0, updated: 0 }, found: [],
    seen: new Set(), cancelled: false,
    spent: () => Math.max(0, (Number(webApi.usage().used) || 0) - used0),
  }
  jobs.set(userId, job)
  run(job, deps).catch((e) => { job.status = 'erro'; job.error = e?.message || 'Erro na caçada.'; job.finishedAt = new Date().toISOString(); job.searches = job.spent() })
  return snapshot(job)
}

async function run(job, deps = {}) {
  const rawWeb = deps.web || web
  const igApi = deps.ig || ig
  const quality = deps.quality || require('./quality')
  const saved = deps.saved || require('./saved')
  const store = deps.cursorStore || fileStore
  const sleep = deps.sleep || ((ms) => new Promise(r => setTimeout(r, ms)))
  const nowFn = deps.now || (() => Date.now())
  const gap = deps.gapMs ?? GAP_MS
  // Todas as buscas (perfis e Instagram) passam por aqui: 1 por segundo, no máximo.
  let last = 0
  const webApi = { ...rawWeb, search: async (...a) => { const wait = last + gap - nowFn(); if (wait > 0) await sleep(wait); last = nowFn(); return rawWeb.search(...a) } }
  const offerList = crawl.offerTerms(crawl.DEFAULT_RULES.offer)
  const room = () => job.spent() < job.maxSearches && (Number(rawWeb.usage().left) || 0) > RESERVE / 2
  const enough = () => job.cancelled || job.stats.salvos >= job.target

  let acc = null
  if (job.crossInstagram) {
    acc = await igApi.loadAccount(job.userId, deps).catch(() => null)
    if (!acc) job.notes.push('Instagram não conectado: a caçada segue, mas sem procurar o WhatsApp das pessoas.')
  }
  const known = deps.known || await knownSlugs(job.userId)
  const cursor = store.load(job.userId)
  const pending = () => job.terms.filter(t => (cursor[t] || 0) < PAGES)
  if (!pending().length) job.notes.push('Todos esses termos já foram lidos até o fim em caçadas anteriores. Use outros cargos ou outro nicho.')

  // ── Instagram: na pausa da Meta, quem precisa do Instagram espera numa fila e o LinkedIn segue ──
  let igPausedUntil = 0
  const deferred = []
  const queueMax = Math.max(30, job.target * 4)
  const igReady = () => !!acc && nowFn() >= igPausedUntil
  const setIgPause = () => {
    job.pauses++
    if (job.pauses > MAX_PAUSES) {
      acc = null
      job.igPauseUntil = null; job.pauseReason = null
      job.notes.push('A Meta limitou as consultas ao Instagram várias vezes; segui sem procurar WhatsApp no Instagram.')
      return
    }
    igPausedUntil = nowFn() + PAUSE_MS
    job.igPauseUntil = new Date(igPausedUntil).toISOString()
    job.pauseReason = 'A Meta limitou as consultas ao Instagram (limite por hora). Sigo lendo o LinkedIn e deixo o Instagram para quando liberar.'
  }
  // Procura o Instagram de uma pessoa (também de quem já tem WhatsApp: o lead chega com o Instagram).
  // false = a Meta pausou (a pessoa volta para a fila).
  const cross = async (p) => {
    if (!acc || (!p.igHandle && !room())) return true
    try { await li.crossInstagram1(acc, p, { offerList, stats: job.stats, deps, webApi, igApi }); return true } catch (e) {
      if (e.status !== 429) return true
      setIgPause()
      return !acc // sem Instagram de vez: segue sem ele
    }
  }
  const waitIg = async () => {
    if (!acc || igReady() || job.cancelled) return
    job.status = 'pausado'; job.pauseUntil = job.igPauseUntil
    while (!job.cancelled && acc && !igReady()) await sleep(Math.min(5000, Math.max(0, igPausedUntil - nowFn())) || 1)
    job.status = 'rodando'; job.pauseUntil = null
    if (igReady()) { job.igPauseUntil = null; job.pauseReason = null }
  }

  // Filtro → triagem (CRM/exclusão) → salva. Corta no que falta para o alvo.
  const finalize = async (people) => {
    if (!people.length || enough()) return
    let leads = people.map(li.personToLead)
    const kept = leads.filter(l => passesFilter(l, job.only))
    job.stats.fora_do_filtro += leads.length - kept.length
    leads = kept
    if (!leads.length) return
    const screen = await quality.screenFor(job.userId, leads).catch(() => null)
    leads = leads.filter((l, i) => {
      const st = screen?.[i]?.status
      if (st === 'no_crm' || st === 'excluido') { job.stats[st]++; return false }
      return true
    }).slice(0, Math.max(0, job.target - job.stats.salvos))
    if (!leads.length) return
    try {
      const r = await saved.saveLeads(job.userId, leads, { source: 'linkedin', status: 'novo', searchLabel: job.label })
      job.saved.added += r.added || 0; job.saved.updated += r.updated || 0
      job.stats.salvos += leads.length
      for (const l of leads) {
        known.add(l.key.slice(3))
        job.found.push({ key: l.key, name: l.name, headline: l.liProfile?.headline || '', city: l.city || '', tier: l.tier, score: l.icpScore,
          phone: !!l.phone, instagram: l.igUsername || '', igFollowers: l.liProfile?.igFollowers ?? null, linkedin: l.linkedin, term: l.liProfile?.term || '' })
      }
    } catch (e) { job.notes.push(`Não consegui salvar um lote: ${e.message}`) }
  }
  // Esvazia a fila do Instagram enquanto ele estiver liberado.
  const drain = async () => {
    while (deferred.length && !enough() && (igReady() || !acc)) {
      const p = deferred.shift()
      if (!(await cross(p))) { deferred.unshift(p); break }
      await finalize([p])
    }
    job.igQueue = deferred.length
  }

  let stopped = false
  while (!enough() && room() && pending().length && !stopped) {
    for (const term of pending()) {
      if (enough() || !room()) break
      await drain()
      // Fila cheia e Instagram pausado: espera liberar em vez de ler gente que não dá para avaliar.
      if (deferred.length >= queueMax) { await waitIg(); await drain(); if (enough()) break }
      const page = cursor[term] || 0
      let rows
      try {
        rows = await webApi.search(li.buildQuery(term, { city: job.city }), { count: 20, offset: page }, deps)
      } catch (e) {
        if (e.status === 401 || e.status === 503) throw e
        job.notes.push(`${term}: ${e.message}`)
        if (e.status === 429) { stopped = true; break }
        cursor[term] = PAGES; store.save(job.userId, cursor)
        continue
      }
      cursor[term] = rows.length < 20 ? PAGES : page + 1
      store.save(job.userId, cursor)

      const ready = []
      for (const r of rows) {
        const p = li.parseResult(r)
        if (!p || job.seen.has(p.slug)) continue
        job.seen.add(p.slug)
        job.stats.perfis++
        if (known.has(p.slug)) { job.stats.ja_salvos++; continue }
        const chk = li.screenPerson(p, offerList, { brazilOnly: job.brazilOnly })
        if (chk.skip) { job.stats[chk.skip] = (job.stats[chk.skip] || 0) + 1; continue }
        const person = { ...p, offerHit: chk.offerHit, term }
        if (!acc) { ready.push(person); continue }
        // Já tem WhatsApp: procura o Instagram se a Meta deixar agora; se estiver em pausa, não segura o lead.
        if (person.phone) { if (igReady()) await cross(person); ready.push(person); continue }
        if (!igReady()) { deferred.push(person); continue }
        if (await cross(person)) ready.push(person); else deferred.push(person)
      }
      await finalize(ready)
      job.igQueue = deferred.length
      job.searches = job.spent()
    }
  }

  // LinkedIn acabou (ou o orçamento): termina a fila do Instagram, esperando a Meta se preciso.
  while (deferred.length && !enough()) {
    if (acc && !igReady()) await waitIg()
    if (job.cancelled) break
    await drain()
  }
  job.igQueue = deferred.length

  job.searches = job.spent()
  job.status = job.cancelled ? 'cancelado' : 'concluido'
  job.pauseUntil = null; job.igPauseUntil = null; job.pauseReason = null
  job.finishedAt = new Date().toISOString()
  if (!job.cancelled && job.stats.salvos < job.target) {
    if (stopped) job.notes.push('O Brave Search pediu para parar (limite do crédito). Rode de novo mais tarde para continuar de onde parou.')
    else if (!room()) job.notes.push(`Parei no orçamento de ${job.maxSearches} buscas desta caçada (o crédito grátis do mês é limitado). Rode de novo para continuar de onde parou.`)
    else if (!pending().length) job.notes.push('Acabaram os resultados desses termos. Tente outros cargos ou outro nicho para achar mais gente.')
  }
}

module.exports = { MAX_TARGET, ONLY, expandTerms, passesFilter, knownSlugs, start, get, cancel, _jobs: jobs }
