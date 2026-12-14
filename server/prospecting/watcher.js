// Busca automática do Pino (agente de prospecção).
// A cada 5 min procura buscas salvas vencidas; roda na Base CNPJ (grátis), aplica a
// triagem (CRM, exclusões, repetidos) e o perfil de cliente ideal, guarda só as
// empresas NOVAS em "Meus leads" e avisa: notificação no app + push no celular.
const { supabase, isConfigured } = require('../supabaseClient')
const quality = require('./quality')
const saved = require('./saved')

const TICK_MS = 5 * 60_000
const PAGE = 100
const MAX_PAGES = 5
const BRT_OFFSET_H = 3 // Brasília = UTC−3 (sem horário de verão desde 2019)
const FREQ = ['daily', 'weekdays', 'weekly']

// ── Funções puras (testadas) ────────────────────────────────────────────────
// Próximo horário (Brasília) depois de `from`. weekly = toda segunda.
function nextRun({ frequency = 'weekdays', hour = 8 } = {}, from = new Date()) {
  const h = Math.max(0, Math.min(23, Number(hour) || 0))
  const brtNow = new Date(from.getTime() - BRT_OFFSET_H * 3600_000) // relógio de Brasília em campos UTC
  for (let d = 0; d <= 8; d++) {
    const day = new Date(Date.UTC(brtNow.getUTCFullYear(), brtNow.getUTCMonth(), brtNow.getUTCDate() + d, h))
    const cand = new Date(day.getTime() + BRT_OFFSET_H * 3600_000)
    if (cand <= from) continue
    const wd = day.getUTCDay() // dia da semana em Brasília
    if (frequency === 'weekdays' && (wd === 0 || wd === 6)) continue
    if (frequency === 'weekly' && wd !== 1) continue
    return cand
  }
  return new Date(from.getTime() + 86400_000)
}

function cleanWatch(b = {}) {
  const p = b.params || {}
  return {
    name: String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Busca automática',
    params: {
      cnaes: (Array.isArray(p.cnaes) ? p.cnaes : []).map(Number).filter(n => n >= 100000 && n <= 9999999).slice(0, 20),
      uf: /^[A-Z]{2}$/.test(String(p.uf || '')) ? p.uf : undefined,
      cidade: Number(p.cidade) || undefined,
      portes: (Array.isArray(p.portes) ? p.portes : []).map(Number).filter(n => [1, 3, 5].includes(n)),
      mei: ['only', 'exclude', 'any'].includes(p.mei) ? p.mei : 'exclude',
      phone: ['mobile', 'has', 'any'].includes(p.phone) ? p.phone : 'mobile',
      email: Boolean(p.email), matriz: p.matriz !== false,
      minYears: Number(p.minYears) || undefined, maxYears: Number(p.maxYears) || undefined,
    },
    location_label: String(b.locationLabel || b.location_label || '').slice(0, 120) || null,
    frequency: FREQ.includes(b.frequency) ? b.frequency : 'weekdays',
    hour: Math.max(0, Math.min(23, Number.isFinite(Number(b.hour)) ? Number(b.hour) : 8)),
    max_per_run: Math.max(1, Math.min(100, Number(b.maxPerRun ?? b.max_per_run) || 20)),
    min_tier: ['A', 'B'].includes(b.minTier ?? b.min_tier) ? (b.minTier ?? b.min_tier) : null,
  }
}

const tierOk = (tier, min) => !min || (min === 'A' ? tier === 'A' : tier === 'A' || tier === 'B')

// ── Execução ────────────────────────────────────────────────────────────────
let icpMod = null
async function icp() {
  if (!icpMod) icpMod = await import('../../src/lib/icp.js') // mesma regra da tela
  return icpMod
}

async function existingKeys(userId, keys) {
  const set = new Set()
  for (let i = 0; i < keys.length; i += 100) {
    const { data, error } = await supabase.from('prospect_leads').select('key').eq('user_id', userId).in('key', keys.slice(i, i + 100))
    if (error) throw error
    for (const r of data || []) set.add(r.key)
  }
  return set
}

// Antes de salvar: site (o do e-mail comercial, se for da empresa), CNPJ e redes pelo nome.
// Os SOCIAL_MAX primeiros (melhores) gastam 1 busca na web cada. Falha aqui não impede salvar.
const SOCIAL_MAX = 20
async function addSocials(picked, deps = {}) {
  try {
    const enrich = deps.enrich || require('./enrich')
    const { guessSite } = await import('../../src/lib/site.js')
    const items = picked.map((l, i) => ({ key: String(i), website: l.website || guessSite(l) || '', cnpj: l.cnpj || '', name: l.name || '', city: l.city || l.company?.cidade || '', social: i < SOCIAL_MAX }))
    const out = await enrich.enrichMany(items, 3)
    for (const r of out || []) {
      const l = picked[Number(r.key)]
      if (!l) continue
      for (const k of ['instagram', 'facebook', 'linkedin', 'whatsapp']) if (!l[k] && r[k]) l[k] = r[k]
      if (!l.website && (r.site || r.foundSite)) l.website = r.site || r.foundSite
      if (!l.email && r.emails?.[0]) l.email = r.emails[0]
    }
  } catch (e) { console.warn('[pino] redes/site não lidos:', e.message) }
}

// Roda uma busca automática. Devolve { found, tierA }.
async function runWatch(w, deps = {}) {
  const cnpj = deps.cnpj || require('../cnpj')
  const st = await cnpj.status()
  if (!st?.ready) throw new Error('Base de CNPJ ainda não importada no servidor.')
  const { scoreLead, DEFAULT_PROFILE } = await icp()
  const prof = await quality.getProfile(w.user_id).catch(() => null)
  const profile = { ...DEFAULT_PROFILE, ...(prof?.profile || {}) }

  const picked = []
  for (let page = 0; page < MAX_PAGES && picked.length < w.max_per_run; page++) {
    // Melhores primeiro (nota pelo perfil de cliente ideal), já filtrando pelo Tier mínimo.
    const out = await cnpj.search({ ...w.params, order: 'qualidade', profile: prof?.profile || {}, minTier: w.min_tier || undefined, limit: PAGE, offset: page * PAGE })
    if (out?.error) throw new Error(out.error)
    const results = out.results || []
    if (!results.length) break
    const screen = await quality.screenFor(w.user_id, results)
    const have = await existingKeys(w.user_id, results.map(saved.leadKey).filter(Boolean))
    for (const [i, l] of results.entries()) {
      if (picked.length >= w.max_per_run) break
      if (screen[i].status !== 'novo' || have.has(saved.leadKey(l))) continue
      const s = scoreLead(l, profile)
      if (!tierOk(s.tier, w.min_tier)) continue
      picked.push({ ...l, tier: s.tier, icpScore: s.score, icpReasons: s.reasons.map(r => r.text) })
    }
    if (!out.hasMore) break
  }

  if (picked.length) await addSocials(picked, deps)
  if (picked.length) await saved.saveLeads(w.user_id, picked, { source: 'cnpj', status: 'novo', searchLabel: `Pino · ${w.name}` })
  return { found: picked.length, tierA: picked.filter(l => l.tier === 'A').length }
}

async function notify(w, { found, tierA }) {
  const title = `Pino achou ${found} lead${found !== 1 ? 's' : ''} novo${found !== 1 ? 's' : ''}`
  const message = `${w.name}${w.location_label ? ` (${w.location_label})` : ''}${tierA ? ` · ${tierA} Tier A` : ''}. Veja em Prospecção → Meus leads.`
  const { data } = await supabase.from('notifications').insert({ user_id: w.user_id, type: 'prospecting', title, message }).select('id, created_at').maybeSingle()
  try { require('../realtime').emitToUser(w.user_id, 'notification', { id: data?.id, type: 'prospecting', title, message, created_at: data?.created_at || new Date().toISOString(), read: false, url: '/prospeccao?aba=leads' }) } catch { /* sem socket */ }
  try { await require('../pushSender').sendPush(w.user_id, { title, body: message, url: '/prospeccao?aba=leads' }) } catch { /* sem push */ }
}

// Executa e grava o resultado na busca (usado pelo motor e pelo "rodar agora").
async function execute(w, deps) {
  const now = new Date()
  try {
    const r = await runWatch(w, deps)
    await supabase.from('prospect_watches').update({
      last_run_at: now.toISOString(), next_run_at: nextRun(w, now).toISOString(),
      last_found: r.found, total_found: (w.total_found || 0) + r.found, last_error: null,
    }).eq('id', w.id)
    if (r.found) await notify(w, r)
    console.log(`[pino] "${w.name}": ${r.found} lead(s) novo(s)`)
    return r
  } catch (e) {
    await supabase.from('prospect_watches').update({
      last_run_at: now.toISOString(), last_error: String(e.message || e).slice(0, 300),
      next_run_at: new Date(now.getTime() + 3600_000).toISOString(), // tenta de novo em 1 h
    }).eq('id', w.id)
    console.warn(`[pino] "${w.name}" falhou:`, e.message)
    throw e
  }
}

let running = false
async function tick() {
  if (running || !isConfigured) return
  running = true
  try {
    const { data, error } = await supabase.from('prospect_watches').select('*')
      .eq('active', true).lte('next_run_at', new Date().toISOString()).order('next_run_at').limit(5)
    if (error) { if (!/schema cache|does not exist/i.test(error.message)) console.warn('[pino]', error.message); return }
    for (const w of data || []) await execute(w).catch(() => {})
  } finally { running = false }
}

function start() {
  setTimeout(tick, 30_000)
  setInterval(tick, TICK_MS).unref?.()
  console.log('[pino] busca automática ativa (verifica a cada 5 min)')
}

module.exports = { nextRun, cleanWatch, tierOk, runWatch, execute, tick, start }
