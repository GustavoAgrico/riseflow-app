// Prospecção Fase 3 — Diagnóstico por IA de cada lead.
//
// 1. Lê o site da empresa (mesma proteção do enriquecimento: só páginas públicas) e tira sinais
//    objetivos: botão de WhatsApp, formulário, agendamento online, pixel/Google, chat, celular,
//    ano do rodapé, plataforma.
// 2. Junta com o que já se sabe do lead (nota e nº de avaliações no Google, porte/idade do CNPJ,
//    Instagram, WhatsApp validado) e com o que a conta vende (perfil: "O que você vende").
// 3. A IA (Groq/Gemini grátis primeiro) devolve: nota 0–100 de encaixe, oportunidades, riscos e
//    uma frase de abertura citando um detalhe real. Sem IA disponível → nota por regras.
// Resultado guardado em lead_diagnoses (30 dias). Limite: 60 diagnósticos por hora por conta.
const { supabase, isConfigured } = require('../supabaseClient')
const { fetchPage, normalizeUrl } = require('./enrich')
const { leadKey } = require('./saved')

const CACHE_DAYS = 30
const PER_HOUR = 60
const BATCH = 10
const TEXT_CHARS = 2500
const MISSING = /lead_diagnoses|does not exist|schema cache|PGRST20[45]|42P01/i
const isMissing = (e) => MISSING.test(`${e?.code || ''} ${e?.message || ''}`)
const httpError = (status, message) => Object.assign(new Error(message), { status })
const clamp = (n, a, b) => Math.max(a, Math.min(b, Math.round(Number(n) || 0)))

// ── Sinais do site (puro) ─────────────────────────────────────────────────────
function decode(s) {
  return String(s || '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
}
function pageText(html) {
  return decode(String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
}

function siteSignals(html, finalUrl = '', now = new Date()) {
  const h = String(html || '')
  const low = h.toLowerCase()
  const title = decode((h.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '').replace(/\s+/g, ' ').trim().slice(0, 140)
  const description = decode((h.match(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i) || h.match(/<meta[^>]+content=["']([^"']*)["'][^>]*name=["']description["']/i) || [])[1] || '').trim().slice(0, 240)
  const years = [...pageText(h).matchAll(/(?:©|&copy;|copyright)\s*(?:\d{4}\s*[-–]\s*)?(20\d{2})/gi)].map(m => Number(m[1]))
  const year = years.length ? Math.max(...years) : null
  const cms = /wp-content|wordpress/.test(low) ? 'WordPress' : /wix\.com|wixstatic/.test(low) ? 'Wix' : /cdn\.shopify|shopify/.test(low) ? 'Shopify'
    : /nuvemshop|lojaintegrada/.test(low) ? 'Loja virtual' : /squarespace/.test(low) ? 'Squarespace' : null
  return {
    https: /^https:/i.test(String(finalUrl)),
    title, description,
    whatsappButton: /wa\.me\/|api\.whatsapp\.com|whatsapp:\/\/|web\.whatsapp\.com\/send/.test(low),
    form: /<form[\s>]/.test(low),
    booking: /agend(e|ar|amento)|marque (sua|seu)|doctoralia|calendly|simples ?agenda|agendor|booksy/.test(low),
    adsPixel: /fbq\(|connect\.facebook\.net\/[^"']*fbevents|facebook\.com\/tr\?/.test(low),
    google: /googletagmanager\.com|gtag\(|google-analytics\.com/.test(low),
    chat: /tawk\.to|jivochat|zendesk|crisp\.chat|intercom|tidio|blip\.ai|octadesk|chatwoot/.test(low),
    mobile: /<meta[^>]+name=["']viewport["']/i.test(h),
    year, outdated: year != null && year < now.getFullYear() - 2,
    cms,
    text: pageText(h).slice(0, TEXT_CHARS),
  }
}

// ── Regras (puro): oportunidades objetivas + nota de reserva ─────────────────
function ruleDiagnosis(lead = {}, sig = null) {
  const opp = [], risks = []
  let score = 50
  if (!lead.website) { opp.push('Não tem site — depende só de redes sociais e indicação'); score += 6 }
  else if (sig?.error) { risks.push(`Site fora do ar ou bloqueado (${sig.error})`); opp.push('Site com problema para abrir'); score += 4 }
  if (sig && !sig.error) {
    if (!sig.whatsappButton) { opp.push('Site sem botão de WhatsApp'); score += 8 }
    if (!sig.adsPixel && !sig.google) { opp.push('Sem rastreamento de anúncios (pixel/Google)'); score += 5 }
    if (!sig.booking && !sig.form) { opp.push('Sem agendamento ou formulário no site'); score += 5 }
    if (sig.outdated) { opp.push(`Site desatualizado (rodapé de ${sig.year})`); score += 4 }
    if (!sig.mobile) { opp.push('Site não adaptado ao celular'); score += 4 }
    if (!sig.https) risks.push('Site sem HTTPS')
    if (sig.chat) { risks.push('Já usa chat/atendimento automático no site'); score -= 6 }
  }
  const r = Number(lead.rating), n = Number(lead.reviews) || 0
  if (n >= 100) { opp.push(`${n} avaliações no Google: muito movimento para organizar`); score += 8 }
  else if (n >= 30) score += 4
  else if (lead.rating != null && n < 10) { risks.push('Poucas avaliações no Google (movimento baixo)'); score -= 6 }
  if (Number.isFinite(r) && lead.rating != null) {
    if (r < 4 && n >= 10) { opp.push(`Nota ${String(r).replace('.', ',')} no Google: atendimento pode ser uma dor`); score += 4 }
    if (r >= 4.7) score += 2
  }
  if (!lead.instagram) opp.push('Sem Instagram encontrado')
  if (lead.hasWhatsapp === false) { risks.push('Telefone sem WhatsApp'); score -= 12 }
  if (lead.hasWhatsapp === true) score += 4
  const c = lead.company || {}
  if (/MEI/i.test(String(c.porte || ''))) { risks.push('MEI (empresa muito pequena)'); score -= 8 }
  if (c.abertura) {
    const years = (Date.now() - new Date(c.abertura).getTime()) / (365.25 * 864e5)
    if (years < 1) { risks.push('Aberta há menos de 1 ano'); score -= 4 }
    else if (years >= 3) score += 3
  }
  score = clamp(score, 0, 100)
  return { score, fit: fitOf(score), summary: null, opportunities: opp.slice(0, 5), risks: risks.slice(0, 4), opening: null }
}
const fitOf = (score) => (score >= 70 ? 'alto' : score >= 45 ? 'medio' : 'baixo')

// ── IA ────────────────────────────────────────────────────────────────────────
const SYSTEM = `Você é analista de prospecção B2B no Brasil. Avalie se a empresa é um bom cliente para a OFERTA do vendedor, usando só os dados fornecidos (não invente fatos).
Responda APENAS um JSON válido, sem texto fora dele, no formato:
{"nota": 0-100, "encaixe": "alto"|"medio"|"baixo", "resumo": "1 frase", "oportunidades": ["até 3 itens curtos, ligados à oferta"], "riscos": ["até 2 itens curtos"], "abertura": "primeira mensagem de WhatsApp, até 300 caracteres"}
Regras da abertura: português do Brasil, tom humano e educado, cite 1 detalhe real da empresa (do site, da nota no Google ou do segmento), uma pergunta no final, sem promessas exageradas, sem emojis em excesso, sem links. Não use o nome do vendedor, não se apresente como alguém da empresa avaliada e não deixe campos por preencher, como [Sua Empresa].`

function promptFor(lead, sig, rules, profile = {}) {
  const c = lead.company || {}
  const lines = [
    `OFERTA DO VENDEDOR: ${profile.offer || 'não informada — avalie como serviço de marketing digital/atendimento por WhatsApp'}`,
    profile.segments ? `SEGMENTOS QUE O VENDEDOR BUSCA: ${profile.segments}` : null,
    '',
    `EMPRESA: ${lead.name || '—'}`,
    `Segmento: ${lead.category || c.atividade || '—'}`,
    `Cidade: ${[lead.city, lead.state].filter(Boolean).join('/') || '—'}`,
    lead.rating != null ? `Google: nota ${lead.rating} com ${lead.reviews || 0} avaliações` : 'Google: sem nota',
    c.porte ? `Porte: ${c.porte}${c.abertura ? ` · aberta em ${String(c.abertura).slice(0, 4)}` : ''}${c.capital ? ` · capital R$ ${Math.round(c.capital)}` : ''}` : null,
    `Instagram: ${lead.instagram ? 'sim' : 'não encontrado'} · WhatsApp: ${lead.hasWhatsapp === true ? 'confirmado' : lead.hasWhatsapp === false ? 'não tem' : 'não verificado'}`,
    lead.website ? `Site: ${lead.website}` : 'Site: não tem',
  ]
  if (sig && !sig.error) {
    lines.push(`Sinais do site: ${[
      sig.whatsappButton ? 'tem botão de WhatsApp' : 'sem botão de WhatsApp',
      sig.form ? 'tem formulário' : 'sem formulário',
      sig.booking ? 'fala em agendamento' : 'sem agendamento online',
      sig.adsPixel || sig.google ? 'tem pixel/Google' : 'sem pixel/Google',
      sig.chat ? 'tem chat automático' : null,
      sig.mobile ? null : 'não adaptado ao celular',
      sig.outdated ? `rodapé de ${sig.year}` : null,
      sig.cms,
    ].filter(Boolean).join('; ')}`)
    if (sig.title) lines.push(`Título do site: ${sig.title}`)
    if (sig.description) lines.push(`Descrição: ${sig.description}`)
    if (sig.text) lines.push(`Trecho do site: ${sig.text.slice(0, 1500)}`)
  } else if (sig?.error) lines.push(`Site não abriu: ${sig.error}`)
  lines.push('', `Pontos já detectados por regras: ${rules.opportunities.join('; ') || 'nenhum'}`)
  return lines.filter(l => l != null).join('\n')
}

function parseAi(text) {
  const raw = String(text || '')
  const start = raw.indexOf('{'), end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  let j
  try { j = JSON.parse(raw.slice(start, end + 1)) } catch { return null }
  const nota = Number(j.nota ?? j.score)
  if (!Number.isFinite(nota)) return null
  const list = (v, n) => (Array.isArray(v) ? v : []).map(x => String(x || '').trim().slice(0, 160)).filter(Boolean).slice(0, n)
  const score = clamp(nota, 0, 100)
  const fit = ['alto', 'medio', 'baixo'].includes(j.encaixe) ? j.encaixe : String(j.encaixe || '').startsWith('m') ? 'medio' : fitOf(score)
  const opening = String(j.abertura || '').replace(/https?:\/\/\S+/g, '').trim().slice(0, 400) || null
  return { score, fit, summary: String(j.resumo || '').trim().slice(0, 240) || null, opportunities: list(j.oportunidades, 3), risks: list(j.riscos, 2), opening }
}

// ── Execução ──────────────────────────────────────────────────────────────────
const quota = new Map()
function takeQuota(userId, n, now = Date.now()) {
  const used = (quota.get(userId) || []).filter(t => now - t < 3600_000)
  if (used.length + n > PER_HOUR) { quota.set(userId, used); return Math.max(0, PER_HOUR - used.length) }
  quota.set(userId, [...used, ...Array(n).fill(now)])
  return n
}

async function readSite(website) {
  const url = normalizeUrl(website)
  if (!url) return { error: 'site inválido' }
  try { const { html, finalUrl } = await fetchPage(url); return siteSignals(html, finalUrl.toString()) }
  catch (e) { return { error: String(e?.message || e).slice(0, 80) } }
}

async function diagnoseOne(userId, lead, profile, deps = {}) {
  const sig = lead.website ? await (deps.readSite || readSite)(lead.website) : null
  const rules = ruleDiagnosis(lead, sig)
  let out = { ...rules, source: 'regras' }
  const chat = deps.chatComplete || require('../aiProvider').chatComplete
  try {
    const r = await chat({ userId, provider: 'auto', systemPrompt: SYSTEM, userMessage: promptFor(lead, sig, rules, profile), temperature: 0.4, maxTokens: 500 })
    const ai = r?.success ? parseAi(r.response) : null
    if (ai) {
      out = {
        ...ai,
        // Fatos objetivos que a IA esqueceu continuam valendo.
        opportunities: [...ai.opportunities, ...rules.opportunities.filter(o => !ai.opportunities.some(a => a.toLowerCase().includes(o.slice(0, 18).toLowerCase())))].slice(0, 5),
        risks: [...ai.risks, ...rules.risks.filter(o => !ai.risks.includes(o))].slice(0, 4),
        source: 'ia',
      }
    }
  } catch (e) { console.warn('[diagnóstico] IA:', e?.message ?? e) }
  const signals = sig ? Object.fromEntries(Object.entries(sig).filter(([k]) => k !== 'text')) : {}
  return { ...out, signals }
}

async function cached(userId, keys) {
  if (!keys.length) return new Map()
  const since = new Date(Date.now() - CACHE_DAYS * 864e5).toISOString()
  const { data, error } = await supabase.from('lead_diagnoses').select('*').eq('user_id', userId).in('lead_key', keys).gte('created_at', since)
  if (error) { if (isMissing(error)) return null; throw error }
  return new Map((data || []).map(r => [r.lead_key, r]))
}

const toApi = (row, clientKey) => ({
  key: clientKey, leadKey: row.lead_key, score: row.score, fit: row.fit, summary: row.summary,
  opportunities: row.opportunities || [], risks: row.risks || [], opening: row.opening, signals: row.signals || {},
  source: row.source, at: row.created_at,
})

// leads: [{ key (da tela), name, website, rating, reviews, category, city, state, instagram, hasWhatsapp, company, cnpj, placeId, phone }]
async function diagnose(userId, leads, { force = false, deps = {} } = {}) {
  if (!isConfigured) throw httpError(503, 'Supabase não configurado')
  const list = (Array.isArray(leads) ? leads : []).slice(0, BATCH).map(l => ({ ...l, _lk: l.leadKey || leadKey(l) })).filter(l => l._lk)
  if (!list.length) throw httpError(400, 'Nenhum lead para analisar.')
  const cache = await cached(userId, list.map(l => l._lk))
  if (cache === null) throw Object.assign(new Error('lead_diagnoses does not exist'), { code: '42P01' })
  const results = [], todo = []
  for (const l of list) { const hit = !force && cache.get(l._lk); if (hit) results.push(toApi(hit, l.key)); else todo.push(l) }
  const allowed = takeQuota(userId, todo.length)
  const run = todo.slice(0, allowed)
  const { data: prof } = await supabase.from('prospecting_profiles').select('profile').eq('user_id', userId).maybeSingle().then(r => r, () => ({ data: null }))
  const profile = prof?.profile || {}
  for (let i = 0; i < run.length; i += 3) {
    const part = await Promise.all(run.slice(i, i + 3).map(async (l) => {
      const d = await diagnoseOne(userId, l, profile, deps)
      const row = { user_id: userId, lead_key: l._lk, name: String(l.name || '').slice(0, 160) || null, score: d.score, fit: d.fit, summary: d.summary, opportunities: d.opportunities, risks: d.risks, opening: d.opening, signals: d.signals, source: d.source, created_at: new Date().toISOString() }
      const { error } = await supabase.from('lead_diagnoses').upsert(row, { onConflict: 'user_id,lead_key' })
      if (error) console.warn('[diagnóstico] salvar:', error.message)
      return toApi(row, l.key)
    }))
    results.push(...part)
  }
  return { results, limited: todo.length - run.length, perHour: PER_HOUR, noOffer: !profile.offer }
}

// Diagnósticos já feitos (para mostrar ao reabrir uma busca ou em "Meus leads").
async function lookup(userId, leads) {
  const list = (Array.isArray(leads) ? leads : []).slice(0, 500).map(l => ({ key: l.key, _lk: l.leadKey || leadKey(l) })).filter(l => l._lk)
  const cache = await cached(userId, [...new Set(list.map(l => l._lk))])
  if (cache === null) return { results: [], missing: true }
  return { results: list.filter(l => cache.has(l._lk)).map(l => toApi(cache.get(l._lk), l.key)) }
}

module.exports = { siteSignals, ruleDiagnosis, promptFor, parseAi, diagnoseOne, diagnose, lookup, takeQuota, isMissing, PER_HOUR, BATCH, CACHE_DAYS }
