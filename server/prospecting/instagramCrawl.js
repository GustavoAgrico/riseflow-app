// Varredura em rede do Instagram: grátis, só com a API oficial (Business Discovery da
// conta conectada em Integrações). Sem Apify, sem raspar instagram.com.
//
//   sementes (@perfis do nicho) + hashtags (posts populares)
//     → lê cada perfil → aplica as regras (seguidores, ativo, oferta, WhatsApp)
//     → as @menções e os "siga fulano" das legendas de perfis do nicho entram na fila
//   WhatsApp: escrito na bio, link wa.me da bio ou dentro da página do link (Linktree/site).
//
// Roda em segundo plano (um job por usuário), salva cada aprovado em "Meus leads" na hora
// e pausa sozinha quando a Meta avisa limite de consultas, retomando depois.
const ig = require('./instagram')

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const httpError = (status, message) => Object.assign(new Error(message), { status })
const clampInt = (v, min, max, dflt) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : dflt }

const DEFAULT_OFFER = 'mentoria, mentor, mentora, curso, consultoria, consultor, método, turma, imersão, treinamento, formação, programa, aceleradora, masterclass'
const DEFAULT_RULES = { minFollowers: 10000, maxFollowers: 500000, goldMin: 50000, goldMax: 300000, activeDays: 90, offer: DEFAULT_OFFER, requireWhatsapp: true }
const MAX_TARGET = 300
const MAX_LOOKUPS = 1500
const GAP_MS = 2500 // entre consultas: ~1.400/hora no máximo, longe de bater no teto à toa
const PAUSE_MS = 20 * 60_000 // quando a Meta avisa limite
const MAX_PAUSES = 6
const WA_IN_PAGE = /(?:wa\.me(?:\/|%2F)|whatsapp\.com(?:\/|%2F)send(?:\/|%2F)?(?:\?|%3F)(?:[^"'\s<>]*?(?:&|%26))?phone(?:=|%3D))\+?(\d{10,13})/i

// ── Funções puras (testadas) ────────────────────────────────────────────────
function offerTerms(text) {
  return [...new Set(String(text || '').split(/[,;\n]/).map(t => fold(t).trim()).filter(t => t.length >= 3))]
}

function normalizeRules(input = {}) {
  const r = { ...DEFAULT_RULES, ...(input || {}) }
  const minFollowers = clampInt(r.minFollowers, 0, 50_000_000, DEFAULT_RULES.minFollowers)
  const maxFollowers = Math.max(minFollowers, clampInt(r.maxFollowers, 0, 500_000_000, DEFAULT_RULES.maxFollowers))
  const goldMin = clampInt(r.goldMin, 0, 500_000_000, DEFAULT_RULES.goldMin)
  return {
    minFollowers, maxFollowers, goldMin, goldMax: Math.max(goldMin, clampInt(r.goldMax, 0, 500_000_000, DEFAULT_RULES.goldMax)),
    activeDays: clampInt(r.activeDays, 1, 3650, DEFAULT_RULES.activeDays),
    offer: offerTerms(r.offer).length ? String(r.offer).slice(0, 600) : DEFAULT_OFFER,
    requireWhatsapp: r.requireWhatsapp !== false,
  }
}

const lastPostOf = (bd) => (bd?.media?.data || []).map(m => m.timestamp).filter(Boolean).sort().pop() || null

// O perfil passa nas regras (menos o WhatsApp, que vem depois porque pode abrir a página do link)?
function evaluate(bd = {}, rules = DEFAULT_RULES, now = Date.now()) {
  const followers = Number(bd.followers_count) || 0
  const terms = offerTerms(rules.offer)
  const hay = fold(`${bd.name || ''} ${bd.biography || ''} ${bd.username || ''}`)
  const offerHit = terms.find(t => hay.includes(t)) || null
  const lastPostAt = lastPostOf(bd)
  const base = { followers, offerHit, lastPostAt, gold: followers >= rules.goldMin && followers <= rules.goldMax }
  if (followers < rules.minFollowers || followers > rules.maxFollowers) return { ...base, pass: false, reason: 'seguidores_fora' }
  if (!lastPostAt || now - Date.parse(lastPostAt) > rules.activeDays * 864e5) return { ...base, pass: false, reason: 'parado' }
  if (!offerHit) return { ...base, pass: false, reason: 'sem_oferta' }
  return { ...base, pass: true, reason: null }
}

// Próximos da fila: @menções e "siga fulano" nas legendas dos últimos posts.
function captionHandles(bd = {}, { exclude = [] } = {}) {
  const out = []
  const skip = [bd.username, ...exclude].filter(Boolean)
  for (const m of bd?.media?.data || []) {
    const mentions = ig.extractMentions(m.caption, { exclude: skip })
    for (const u of [...mentions, ...ig.extractHandleHints(m.caption, { exclude: [...skip, ...mentions] })]) if (!out.includes(u)) out.push(u)
  }
  return out
}

function phoneFromPage(html) {
  const m = String(html || '').match(WA_IN_PAGE)
  if (!m) return null
  const d = m[1]
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) return `+${d}`
  if (d.length === 10 || d.length === 11) return `+55${d}`
  return null
}

// WhatsApp do perfil: bio → link da bio → página do link (Linktree, site). Nunca lança.
async function whatsappFor(bd = {}, deps = {}) {
  // Número escrito ou link wa.me/… colado no texto da bio.
  const bio = ig.phoneFromLinks([bd.biography]) || ig.contactsFromBio(bd.biography).phone
  if (bio) return { phone: bio, via: 'bio' }
  const site = String(bd.website || '').trim()
  if (!site) return { phone: null, via: null }
  const link = ig.phoneFromLinks([site])
  if (link) return { phone: link, via: 'link' }
  try {
    const fetchPage = deps.fetchPage || require('./enrich').fetchPage
    const page = await fetchPage(new URL(/^https?:\/\//i.test(site) ? site : `https://${site}`))
    const p = phoneFromPage(page?.html)
    if (p) return { phone: p, via: 'pagina' }
  } catch { /* link fora do ar ou bloqueado: segue sem */ }
  return { phone: null, via: null }
}

// ── Jobs (um por usuário, na memória do servidor) ───────────────────────────
const jobs = new Map()
const emptyStats = () => ({ lidos: 0, nao_comercial: 0, seguidores_fora: 0, parado: 0, sem_oferta: 0, sem_whatsapp: 0, no_crm: 0, excluido: 0, qualificados: 0, ouro: 0 })

function snapshot(job) {
  if (!job) return null
  const { userId, queue, seen, cancelled, ...pub } = job
  return { ...pub, queued: queue.length, qualified: job.qualified.slice(-100) }
}

function get(userId) { return snapshot(jobs.get(userId)) }

function cancel(userId) {
  const job = jobs.get(userId)
  if (!job || !['rodando', 'pausado'].includes(job.status)) throw httpError(404, 'Nenhuma varredura em andamento.')
  job.cancelled = true
  return snapshot(job)
}

async function start(userId, input = {}, deps = {}) {
  const cur = jobs.get(userId)
  if (cur && ['rodando', 'pausado'].includes(cur.status)) throw httpError(409, 'Já existe uma varredura em andamento. Acompanhe ou pare a atual antes de começar outra.')
  const seeds = [...new Set((Array.isArray(input.seeds) ? input.seeds : String(input.seeds || '').split(/[\s,;]+/)).map(ig.normalizeUsername).filter(Boolean))].slice(0, 50)
  const hashtags = [...new Set((Array.isArray(input.hashtags) ? input.hashtags : String(input.hashtags || '').split(/[\s,;]+/)).map(ig.normalizeHashtag).filter(Boolean))].slice(0, 10)
  if (!seeds.length && !hashtags.length) throw httpError(400, 'Informe pelo menos um @perfil de referência ou uma hashtag do nicho.')
  const igApi = deps.ig || ig
  const acc = await igApi.requireAccount(userId, deps)
  const rules = normalizeRules(input.rules)
  const job = {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    userId, status: 'rodando', startedAt: new Date().toISOString(), finishedAt: null,
    label: String(input.label || `Instagram · varredura ${[...seeds.map(s => '@' + s), ...hashtags.map(h => '#' + h)].slice(0, 3).join(' ')}`).slice(0, 200),
    rules, seeds, hashtags,
    target: clampInt(input.target, 1, MAX_TARGET, 50), maxLookups: clampInt(input.maxLookups, 10, MAX_LOOKUPS, 400),
    lookups: 0, pauses: 0, pauseUntil: null, error: null, notes: [],
    stats: emptyStats(), saved: { added: 0, updated: 0 }, qualified: [],
    queue: seeds.map(u => ({ u, via: 'semente' })), seen: new Set(seeds), cancelled: false,
  }
  jobs.set(userId, job)
  run(job, acc, deps).catch((e) => { job.status = 'erro'; job.error = e?.message || 'Erro na varredura.'; job.finishedAt = new Date().toISOString() })
  return snapshot(job)
}

async function run(job, acc, deps = {}) {
  const igApi = deps.ig || ig
  const quality = deps.quality || require('./quality')
  const saved = deps.saved || require('./saved')
  const sleep = deps.sleep || ((ms) => new Promise(r => setTimeout(r, ms)))
  const nowFn = deps.now || (() => Date.now())
  const gap = deps.gapMs ?? GAP_MS
  const icp = deps.icp !== undefined ? deps.icp : await loadIcp(job.userId)
  const enqueue = (u, via, front = false) => {
    if (!u || job.seen.has(u)) return
    job.seen.add(u)
    if (front) job.queue.unshift({ u, via }); else job.queue.push({ u, via })
  }
  const waitOrCancel = async (ms) => { for (let t = 0; t < ms && !job.cancelled; t += 5000) await sleep(Math.min(5000, ms - t)) }

  // Hashtags: os @ citados nos posts populares entram na fila (contam no limite de 30/semana da Meta).
  for (const tag of job.hashtags) {
    if (job.cancelled) break
    try {
      const out = await igApi.searchHashtag(job.userId, { hashtag: tag, kind: 'top' }, deps)
      for (const c of out.candidates || []) enqueue(c.username, `#${tag}`)
    } catch (e) { job.notes.push(`#${tag}: ${e.message}`) }
    await sleep(gap)
  }

  while (!job.cancelled && job.queue.length && job.stats.qualificados < job.target && job.lookups < job.maxLookups) {
    const { u, via } = job.queue.shift()
    let bd
    try {
      job.lookups++
      bd = await igApi.discoverRaw(acc, u, deps)
    } catch (e) {
      if (e.status === 429) {
        if (job.pauses >= MAX_PAUSES) { job.notes.push('Limite da Meta atingido várias vezes; parei por hoje.'); break }
        job.pauses++
        job.queue.unshift({ u, via }) // tenta de novo depois da pausa
        job.lookups--
        job.status = 'pausado'
        job.pauseUntil = new Date(nowFn() + PAUSE_MS).toISOString()
        await waitOrCancel(PAUSE_MS)
        job.status = 'rodando'; job.pauseUntil = null
        continue
      }
      if (e.status === 401 || e.status === 403) throw e
      if (e.status === 404) job.stats.nao_comercial++
      else job.notes.push(`@${u}: ${e.message}`)
      await sleep(gap)
      continue
    }
    if (!bd) { job.stats.nao_comercial++; await sleep(gap); continue }
    job.stats.lidos++

    const ev = evaluate(bd, job.rules, nowFn())
    // Só segue as menções de quem é do nicho (oferta na bio): menção de perfil aleatório traz ruído.
    if (ev.offerHit) for (const h of captionHandles(bd, { exclude: [acc.username] })) enqueue(h, `@${bd.username}`, ev.pass)
    if (!ev.pass) { job.stats[ev.reason]++; await sleep(gap); continue }

    const wa = await whatsappFor(bd, deps)
    if (!wa.phone && job.rules.requireWhatsapp) { job.stats.sem_whatsapp++; await sleep(gap); continue }

    const lead = igApi.profileToLead(bd, { icp: icp || {}, foundVia: via, now: nowFn(), phone: wa.phone })
    if (!lead) { await sleep(gap); continue }
    const screen = (await quality.screenFor(job.userId, [lead]).catch(() => null))?.[0]?.status
    if (screen === 'no_crm') { job.stats.no_crm++; await sleep(gap); continue }
    if (screen === 'excluido') { job.stats.excluido++; await sleep(gap); continue }

    job.stats.qualificados++
    if (ev.gold) job.stats.ouro++
    try {
      const r = await saved.saveLeads(job.userId, [{ ...lead, category: ev.offerHit }], { source: 'instagram', status: 'novo', searchLabel: job.label })
      job.saved.added += r.added || 0; job.saved.updated += r.updated || 0
    } catch (e) { job.notes.push(`Não salvei @${bd.username}: ${e.message}`) }
    job.qualified.push({
      username: lead.igUsername, name: lead.name, followers: ev.followers, gold: ev.gold, phone: wa.phone, whatsappVia: wa.via,
      offer: ev.offerHit, tier: lead.tier, score: lead.icpScore, foundVia: via, bio: String(bd.biography || '').slice(0, 160),
    })
    await sleep(gap)
  }
  job.status = job.cancelled ? 'cancelado' : 'concluido'
  job.finishedAt = new Date().toISOString()
  if (!job.cancelled && !job.queue.length && job.stats.qualificados < job.target) job.notes.push('A fila acabou: adicione mais @perfis de referência ou hashtags para ir além.')
}

async function loadIcp(userId) {
  try { return (await require('./quality').getProfile(userId))?.profile || {} } catch { return {} }
}

module.exports = {
  DEFAULT_RULES, MAX_TARGET, MAX_LOOKUPS,
  offerTerms, normalizeRules, evaluate, captionHandles, phoneFromPage, whatsappFor,
  start, get, cancel, _jobs: jobs,
}
