// Prospecção com IA: busca empresas no Google Maps, importa para o CRM e,
// se pedido, coloca os leads na fila de ligações da IA (aiCallQueue.js).
//   GET  /api/prospecting/credit                                  → crédito grátis restante no mês
//   POST /api/prospecting/search            { query, location, max }  (limitada ao crédito grátis)
//   POST /api/prospecting/enrich            { leads: [{ key, website, cnpj }] } → e-mail, redes, WhatsApp, CNPJ e sócios (grátis)
//   POST /api/prospecting/import            { leads: [...], call: boolean, source }
//   GET  /api/prospecting/queue                                   → fila e últimas ligações
//   POST /api/prospecting/queue/:id/cancel                        → tira da fila
//   POST /api/prospecting/screen            { leads, record? }     → novo | no_crm | excluido | repetido
//   POST /api/prospecting/check-whatsapp    { phones }             → tem WhatsApp? (até 25, cache 30 dias)
//   GET  /api/prospecting/exclusions | POST /exclusions { leads, reason } | DELETE /exclusions/:id
//   GET|PUT /api/prospecting/profile                               → perfil de cliente ideal da conta
//   GET  /api/prospecting/searches                                 → histórico de buscas
//   GET  /api/prospecting/cnpj/status | cnaes?q= | cidades?q=&uf=  → base local da Receita (Fase 2)
//   POST /api/prospecting/cnpj/search       { cnaes, uf, cidade, portes, mei, phone, … }
//   "Meus leads" (tudo o que foi prospectado, guardado na conta):
//   GET    /api/prospecting/saved?status&source&tier&q&offset   POST /saved { leads, source, searchLabel }
//   PATCH  /api/prospecting/saved { ids, status } | { id, notes }  DELETE /saved { ids }
//   POST   /api/prospecting/saved/import { ids, call }   POST /saved/check-whatsapp { ids }
//   Diagnóstico por IA (Fase 3): POST /diagnose { leads (até 10), force? } · POST /diagnoses { leads } → já feitos
//   Abordagem (Fase 4): GET /outreach?status · GET /outreach/summary · PUT /outreach/settings · GET|PUT /outreach/identity { company, sender } · POST /outreach/apply-template · POST /outreach/prepare { ids | leads, identity }
//     PATCH /outreach/:id { message } · POST /outreach/approve|cancel|retry { ids }
//   Busca automática do Pino: GET /watches · POST /watches · PATCH|DELETE /watches/:id · POST /watches/:id/run
//   Instagram (API oficial, conta conectada em Integrações): GET /instagram/status → conectado, @, hashtags usadas na semana (limite 30)
//     POST /instagram/hashtag { hashtag, kind: recent|top } → posts + @perfis citados · POST /instagram/profile { usernames | username } → perfis com nota A/B/C
//     POST /instagram/discover { query, limit } → perfis achados por palavra-chave (Apify, crédito grátis; sem conta conectada)
//     GET|POST|DELETE /instagram/crawl → varredura em rede grátis (segue @menções; salva em Meus leads)
//   LinkedIn (perfis públicos via API do Brave Search, sem login): GET /linkedin/status · POST /linkedin/search { terms, city, limit, crossInstagram }
//     · caçada em segundo plano: GET/POST/DELETE /linkedin/hunt { niche, terms, city, target, only }
// As regras de busca e importação ficam em server/prospectingService.js (também usadas pelos agentes).
const { Router } = require('express')
const { supabase, isConfigured } = require('../supabaseClient')
const leadSearch = require('../leadSearch')
const prospecting = require('../prospectingService')
const enrich = require('../prospecting/enrich')
const quality = require('../prospecting/quality')
const { baileys } = require('../baileysClient')
const cnpj = require('../cnpj')
const saved = require('../prospecting/saved')
const watcher = require('../prospecting/watcher')
const diagnose = require('../prospecting/diagnose')
const outreach = require('../prospecting/outreach')
const instagram = require('../prospecting/instagram')
const igDiscover = require('../prospecting/instagramDiscover')
const igCrawl = require('../prospecting/instagramCrawl')
const liFind = require('../prospecting/linkedinFind')
const webSearch = require('../prospecting/webSearch')
const liHunt = require('../prospecting/linkedinHunt')

const router = Router()

const MAX_SEARCHES_PER_HOUR = 10
const recentSearches = new Map()

const guard = (req, res, next) => {
  if (!isConfigured) return res.status(503).json({ error: 'Supabase não configurado' })
  next()
}

function hitSearchLimit(userId) {
  const now = Date.now()
  const list = (recentSearches.get(userId) || []).filter(t => now - t < 3600_000)
  if (list.length >= MAX_SEARCHES_PER_HOUR) { recentSearches.set(userId, list); return true }
  list.push(now)
  recentSearches.set(userId, list)
  return false
}

router.post('/search', guard, async (req, res) => {
  const userId = req.user?.sub
  if (!leadSearch.isConfigured()) return res.status(503).json({ error: 'Busca de leads não configurada no servidor (APIFY_TOKEN).' })
  const query = String(req.body?.query || '').trim().slice(0, 120)
  const location = String(req.body?.location || '').trim().slice(0, 120)
  const max = Math.min(prospecting.MAX_RESULTS, Math.max(5, parseInt(req.body?.max, 10) || 20))
  if (!query || !location) return res.status(400).json({ error: 'Informe o que buscar e onde.' })
  if (hitSearchLimit(userId)) return res.status(429).json({ error: `Limite de ${MAX_SEARCHES_PER_HOUR} buscas por hora atingido.` })

  try {
    res.json(await prospecting.searchFreeLeads(userId, { query, location, max }))
  } catch (e) {
    console.error('[prospecting] erro na busca:', e?.message)
    res.status(e?.status || 502).json({ error: e?.message ?? 'Erro na busca de leads.', ...(e?.credit ? { credit: e.credit } : {}) })
  }
})

router.get('/credit', guard, async (req, res) => {
  if (!leadSearch.isConfigured()) return res.status(503).json({ error: 'Busca de leads não configurada no servidor (APIFY_TOKEN).' })
  try {
    res.json(await leadSearch.getCredit())
  } catch (e) {
    res.status(502).json({ error: e?.message ?? 'Erro ao consultar o crédito.' })
  }
})

// Enriquecimento por fontes públicas (site da empresa + CNPJ na BrasilAPI). Até 20 por chamada.
const recentEnrich = new Map()
router.post('/enrich', guard, async (req, res) => {
  const userId = req.user?.sub
  const items = (Array.isArray(req.body?.leads) ? req.body.leads : []).slice(0, 20)
    .map(l => ({
      key: String(l?.key || '').slice(0, 120), website: String(l?.website || '').slice(0, 300), cnpj: String(l?.cnpj || '').slice(0, 20),
      // social: procura Instagram/Facebook/LinkedIn pelo nome (1 busca na web por empresa, se o site não trouxe).
      name: String(l?.name || '').slice(0, 160), city: String(l?.city || '').slice(0, 80), social: l?.social === true,
    }))
    .filter(l => l.key && (l.website || l.cnpj || (l.social && l.name)))
  if (!items.length) return res.status(400).json({ error: 'Nenhum lead com site ou CNPJ para enriquecer.' })
  const now = Date.now()
  const used = (recentEnrich.get(userId) || []).filter(t => now - t < 3600_000)
  if (used.length + items.length > 300) return res.status(429).json({ error: 'Limite de 300 enriquecimentos por hora atingido.' })
  recentEnrich.set(userId, [...used, ...items.map(() => now)])
  try {
    const results = await enrich.enrichMany(items)
    const web = require('../prospecting/webSearch')
    res.json({ results, webSearchesLeft: web.isAvailable() ? web.usage().left : 0 })
  } catch (e) {
    console.error('[prospecting] erro no enriquecimento:', e?.message)
    res.status(500).json({ error: 'Não foi possível enriquecer agora.' })
  }
})

router.post('/import', guard, async (req, res) => {
  try {
    const source = ['lista', 'cnpj'].includes(req.body?.source) ? req.body.source : 'google_maps'
    const leadsIn = Array.isArray(req.body?.leads) ? req.body.leads : []
    const { clientIds, items, ...out } = await prospecting.importLeads(req.user?.sub, leadsIn, { call: Boolean(req.body?.call), source })
    // Guarda em "Meus leads" como importados (ligados à ficha do CRM). Não atrapalha a importação.
    const done = (items || []).filter(it => it.status === 'importado' || it.status === 'no_crm')
    if (done.length) {
      saved.saveLeads(req.user.sub, done.map(it => leadsIn[it.i]), { source, status: 'importado', searchLabel: req.body?.searchLabel, clientIds: done.map(it => it.clientId || null) })
        .catch(e => console.warn('[prospecting] meus leads:', e.message))
    }
    if (source === 'lista' && req.body?.record) {
      quality.recordSearch(req.user?.sub, { source: 'lista', query: req.body.record.name, found: req.body.record.found, new_count: out.imported, excluded: out.excluded })
    }
    res.json(out)
  } catch (e) {
    console.error('[prospecting] erro ao importar:', e?.message)
    res.status(e?.status || 500).json({ error: e?.message ?? 'Erro ao importar leads.' })
  }
})

router.get('/queue', guard, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('ai_calls')
      .select('id, status, call_result, duration_secs, score, temperature, qualified, summary, error, created_at, to_number, client_id, clients(name, company)')
      .eq('user_id', req.user?.sub)
      .order('created_at', { ascending: false })
      .limit(50)
    if (error) throw error
    res.json(data || [])
  } catch (e) {
    res.status(500).json({ error: e?.message ?? 'Erro ao carregar a fila.' })
  }
})

router.post('/queue/:id/cancel', guard, async (req, res) => {
  try {
    const { data, error } = await supabase.from('ai_calls')
      .update({ status: 'canceled', updated_at: new Date().toISOString() })
      .eq('id', req.params.id).eq('user_id', req.user?.sub).eq('status', 'queued')
      .select('id, status').maybeSingle()
    if (error) throw error
    if (!data) return res.status(409).json({ error: 'Só dá para cancelar ligações que ainda estão na fila.' })
    res.json(data)
  } catch (e) {
    res.status(500).json({ error: e?.message ?? 'Erro ao cancelar.' })
  }
})

// ── Qualidade dos leads (Fase 1) ──────────────────────────────────────────
const fail = (res, e, fallback) => {
  if (!e?.status) console.error('[prospecting]', fallback, e?.message)
  res.status(e?.status || 500).json({ error: e?.status ? e.message : fallback })
}
const leadIn = l => ({
  key: String(l?.key ?? '').slice(0, 120), name: String(l?.name || '').slice(0, 200),
  phone: String(l?.phone || '').slice(0, 30), whatsapp: String(l?.whatsapp || '').slice(0, 30),
  website: String(l?.website || '').slice(0, 300), email: String(l?.email || '').slice(0, 160),
  cnpj: String(l?.cnpj || l?.company?.cnpj || '').slice(0, 20),
})

router.post('/screen', guard, async (req, res) => {
  const leads = (Array.isArray(req.body?.leads) ? req.body.leads : []).slice(0, 500).map(leadIn)
  if (!leads.length) return res.json({ results: [], summary: quality.summarize([]) })
  try {
    const screen = await quality.screenFor(req.user.sub, leads)
    res.json({ results: leads.map((l, i) => ({ key: l.key, ...screen[i] })), summary: quality.summarize(screen) })
  } catch (e) { fail(res, e, 'Não foi possível conferir os leads.') }
})

router.post('/check-whatsapp', guard, async (req, res) => {
  const phones = (Array.isArray(req.body?.phones) ? req.body.phones : []).slice(0, quality.CHECK_BATCH).map(p => String(p || '').slice(0, 30))
  try { res.json(await quality.checkWhatsApp(req.user.sub, phones, { baileys })) }
  catch (e) { fail(res, e, 'Não foi possível validar os números.') }
})

router.get('/exclusions', guard, async (req, res) => {
  try { res.json(await quality.listExclusions(req.user.sub)) } catch (e) { fail(res, e, 'Erro ao carregar a lista de exclusão.') }
})

router.post('/exclusions', guard, async (req, res) => {
  const reason = ['descartado', 'cliente', 'manual'].includes(req.body?.reason) ? req.body.reason : 'descartado'
  const leads = (Array.isArray(req.body?.leads) ? req.body.leads : []).slice(0, 200).map(leadIn)
  if (!leads.length) return res.status(400).json({ error: 'Nenhum lead para excluir.' })
  try { res.json(await quality.addExclusions(req.user.sub, leads, reason)) } catch (e) { fail(res, e, 'Erro ao salvar na lista de exclusão.') }
})

router.delete('/exclusions/:id', guard, async (req, res) => {
  try {
    const n = await quality.removeExclusion(req.user.sub, req.params.id)
    if (!n) return res.status(404).json({ error: 'Item não encontrado.' })
    res.json({ removed: n })
  } catch (e) { fail(res, e, 'Erro ao remover da lista de exclusão.') }
})

router.get('/profile', guard, async (req, res) => {
  try { res.json(await quality.getProfile(req.user.sub) || { profile: null, unavailable: true }) } catch (e) { fail(res, e, 'Erro ao carregar o perfil.') }
})

router.put('/profile', guard, async (req, res) => {
  try { res.json({ profile: await quality.saveProfile(req.user.sub, req.body?.profile || {}) }) } catch (e) { fail(res, e, 'Erro ao salvar o perfil.') }
})

// ── Base do CNPJ (Receita Federal, importada na VM) ────────────────────────
const MAX_CNPJ_SEARCHES_PER_HOUR = 120
const recentCnpj = new Map()
router.get('/cnpj/status', guard, async (req, res) => {
  try { res.json(await cnpj.status()) } catch (e) { res.json({ ready: false, error: e.message }) }
})
router.get('/cnpj/cnaes', guard, async (req, res) => {
  try { res.json(await cnpj.cnaes(String(req.query.q || '').slice(0, 80))) } catch (e) { fail(res, e, 'Erro ao buscar setores.') }
})
router.get('/cnpj/cidades', guard, async (req, res) => {
  try { res.json(await cnpj.cidades(String(req.query.q || '').slice(0, 80), String(req.query.uf || '').toUpperCase().slice(0, 2))) } catch (e) { fail(res, e, 'Erro ao buscar cidades.') }
})
router.post('/cnpj/search', guard, async (req, res) => {
  const userId = req.user.sub
  const now = Date.now()
  const used = (recentCnpj.get(userId) || []).filter(t => now - t < 3600_000)
  if (used.length >= MAX_CNPJ_SEARCHES_PER_HOUR) return res.status(429).json({ error: `Limite de ${MAX_CNPJ_SEARCHES_PER_HOUR} buscas por hora na base de CNPJ.` })
  recentCnpj.set(userId, [...used, now])
  try {
    // "Melhores primeiro": a nota usa o perfil de cliente ideal salvo na conta.
    const prof = await quality.getProfile(userId).catch(() => null)
    const out = await cnpj.search({ ...(req.body || {}), profile: prof?.profile || {} })
    if (out?.error) return res.status(out.notReady ? 503 : 400).json({ error: out.error })
    const screen = await quality.screenFor(userId, out.results)
    const results = out.results.map((l, i) => ({ ...l, inCrm: screen[i].status === 'no_crm', screen: screen[i] }))
    const summary = quality.summarize(screen)
    if (!out.filters.offset) {
      const label = String(req.body?.label || '').slice(0, 200)
      quality.recordSearch(userId, { source: 'cnpj', query: label || `CNAE ${out.filters.cnaes.join(', ')}`, location: String(req.body?.locationLabel || out.filters.uf || 'Brasil').slice(0, 200), requested: out.filters.limit, ...summary, found: out.results.length })
    }
    res.json({ results, hasMore: out.hasMore, baseTotal: out.baseTotal, baseCapped: out.baseCapped, ranked: out.ranked || null, summary, offset: out.filters.offset, limit: out.filters.limit })
  } catch (e) { fail(res, e, 'Erro na busca da base de CNPJ.') }
})

// ── Meus leads ────────────────────────────────────────────────────────────
router.get('/saved', guard, async (req, res) => {
  try { res.json(await saved.listLeads(req.user.sub, req.query || {})) } catch (e) { fail(res, e, 'Erro ao carregar os leads.') }
})
router.post('/saved', guard, async (req, res) => {
  const leads = (Array.isArray(req.body?.leads) ? req.body.leads : []).slice(0, 500)
  if (!leads.length) return res.status(400).json({ error: 'Nenhum lead para salvar.' })
  try { res.json(await saved.saveLeads(req.user.sub, leads, { source: req.body?.source, status: 'novo', searchLabel: req.body?.searchLabel })) }
  catch (e) { fail(res, e, 'Erro ao salvar os leads.') }
})
router.patch('/saved', guard, async (req, res) => {
  try {
    if (req.body?.id && 'notes' in (req.body || {})) return res.json(await saved.setNotes(req.user.sub, String(req.body.id), req.body.notes))
    res.json(await saved.setStatus(req.user.sub, req.body?.ids, req.body?.status))
  } catch (e) { fail(res, e, 'Erro ao atualizar os leads.') }
})
router.delete('/saved', guard, async (req, res) => {
  try { res.json(await saved.removeLeads(req.user.sub, req.body?.ids)) } catch (e) { fail(res, e, 'Erro ao excluir os leads.') }
})
router.post('/saved/import', guard, async (req, res) => {
  try { res.json(await saved.importSaved(req.user.sub, req.body?.ids, { call: Boolean(req.body?.call) })) } catch (e) { fail(res, e, 'Erro ao importar os leads.') }
})
router.post('/saved/check-whatsapp', guard, async (req, res) => {
  try { res.json(await saved.checkSavedWhatsApp(req.user.sub, req.body?.ids, { baileys })) } catch (e) { fail(res, e, 'Não foi possível validar os números.') }
})

// ── Busca automática do Pino ──────────────────────────────────────────────
const MAX_WATCHES = 10
const watchMissing = (e) => /schema cache|does not exist/i.test(e?.message || '')
router.get('/watches', guard, async (req, res) => {
  const { data, error } = await supabase.from('prospect_watches').select('*').eq('user_id', req.user.sub).order('created_at', { ascending: false })
  if (error) return watchMissing(error) ? res.json({ watches: [], unavailable: true }) : res.status(500).json({ error: error.message })
  res.json({ watches: data || [] })
})
router.post('/watches', guard, async (req, res) => {
  const w = watcher.cleanWatch(req.body || {})
  if (!w.params.cnaes.length && !w.params.cidade) return res.status(400).json({ error: 'Escolha pelo menos um setor ou uma cidade.' })
  const { count } = await supabase.from('prospect_watches').select('id', { count: 'exact', head: true }).eq('user_id', req.user.sub)
  if ((count || 0) >= MAX_WATCHES) return res.status(400).json({ error: `Limite de ${MAX_WATCHES} buscas automáticas.` })
  const { data, error } = await supabase.from('prospect_watches')
    .insert({ ...w, user_id: req.user.sub, next_run_at: watcher.nextRun(w).toISOString() }).select('*').single()
  if (error) return res.status(watchMissing(error) ? 503 : 500).json({ error: watchMissing(error) ? 'Rode a migração supabase/prospect_leads.sql para ativar a busca automática.' : error.message })
  res.json({ watch: data })
})
router.patch('/watches/:id', guard, async (req, res) => {
  const b = req.body || {}
  const { data: cur } = await supabase.from('prospect_watches').select('*').eq('id', req.params.id).eq('user_id', req.user.sub).maybeSingle()
  if (!cur) return res.status(404).json({ error: 'Busca não encontrada.' })
  const w = watcher.cleanWatch({ ...cur, ...b, params: cur.params })
  const patch = { name: w.name, frequency: w.frequency, hour: w.hour, max_per_run: w.max_per_run, min_tier: 'minTier' in b || 'min_tier' in b ? w.min_tier : cur.min_tier }
  if (typeof b.active === 'boolean') patch.active = b.active
  if (patch.active !== false && (b.frequency || b.hour != null || b.active === true)) patch.next_run_at = watcher.nextRun(w).toISOString()
  const { data, error } = await supabase.from('prospect_watches').update(patch).eq('id', cur.id).eq('user_id', req.user.sub).select('*').single()
  if (error) return res.status(500).json({ error: error.message })
  res.json({ watch: data })
})
router.delete('/watches/:id', guard, async (req, res) => {
  const { data, error } = await supabase.from('prospect_watches').delete().eq('id', req.params.id).eq('user_id', req.user.sub).select('id')
  if (error) return res.status(500).json({ error: error.message })
  if (!data?.length) return res.status(404).json({ error: 'Busca não encontrada.' })
  res.json({ ok: true })
})
const recentRuns = new Map()
router.post('/watches/:id/run', guard, async (req, res) => {
  const last = recentRuns.get(req.params.id) || 0
  if (Date.now() - last < 120_000) return res.status(429).json({ error: 'Aguarde 2 minutos para rodar de novo.' })
  const { data: w } = await supabase.from('prospect_watches').select('*').eq('id', req.params.id).eq('user_id', req.user.sub).maybeSingle()
  if (!w) return res.status(404).json({ error: 'Busca não encontrada.' })
  recentRuns.set(req.params.id, Date.now())
  try { res.json(await watcher.execute(w)) } catch (e) { res.status(502).json({ error: e.message }) }
})

// ── Diagnóstico por IA (Fase 3) ───────────────────────────────────────────
const diagMissing = (res) => res.status(409).json({ code: 'migration_missing', error: 'Rode a migração supabase/lead_diagnoses.sql para ativar o diagnóstico.' })
const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const diagLeadIn = (l = {}) => {
  const c = l.company && typeof l.company === 'object' ? l.company : {}
  return {
    key: String(l.key ?? '').slice(0, 120), leadKey: l.leadKey ? String(l.leadKey).slice(0, 200) : undefined,
    name: String(l.name || '').slice(0, 200), website: String(l.website || '').slice(0, 300) || null,
    rating: num(l.rating), reviews: num(l.reviews), category: String(l.category || '').slice(0, 120) || null,
    city: String(l.city || '').slice(0, 80) || null, state: String(l.state || '').slice(0, 4) || null,
    instagram: String(l.instagram || '').slice(0, 200) || null,
    hasWhatsapp: typeof l.hasWhatsapp === 'boolean' ? l.hasWhatsapp : null,
    cnpj: String(l.cnpj || c.cnpj || '').replace(/\D/g, '').slice(0, 14) || null,
    placeId: l.placeId ? String(l.placeId).slice(0, 200) : null,
    phone: String(l.phone || l.whatsapp || '').slice(0, 30) || null,
    company: { porte: String(c.porte || '').slice(0, 40) || null, abertura: String(c.abertura || '').slice(0, 10) || null, capital: num(c.capital), atividade: String(c.atividade || '').slice(0, 160) || null },
  }
}
router.post('/diagnose', guard, async (req, res) => {
  const leads = (Array.isArray(req.body?.leads) ? req.body.leads : []).slice(0, diagnose.BATCH).map(diagLeadIn)
  if (!leads.length) return res.status(400).json({ error: 'Nenhum lead para analisar.' })
  try { res.json(await diagnose.diagnose(req.user.sub, leads, { force: Boolean(req.body?.force) })) }
  catch (e) { if (diagnose.isMissing(e)) return diagMissing(res); fail(res, e, 'Erro ao diagnosticar os leads.') }
})
router.post('/diagnoses', guard, async (req, res) => {
  const leads = (Array.isArray(req.body?.leads) ? req.body.leads : []).slice(0, 500).map(diagLeadIn)
  try { res.json(await diagnose.lookup(req.user.sub, leads)) } catch (e) { fail(res, e, 'Erro ao carregar os diagnósticos.') }
})

// ── Abordagem com aprovação (Fase 4) ──────────────────────────────────────
const outMissing = (res) => res.status(409).json({ code: 'migration_missing', error: 'Rode a migração supabase/prospect_outreach.sql para ativar a abordagem.' })
const outFail = (res, e, msg) => (outreach.isMissing(e) ? outMissing(res) : fail(res, e, msg))
router.get('/outreach/summary', guard, async (req, res) => {
  try { const s = await outreach.summary(req.user.sub); if (s.missing) return outMissing(res); res.json(s) } catch (e) { outFail(res, e, 'Erro ao carregar a abordagem.') }
})
router.get('/outreach/report', guard, async (req, res) => {
  try { res.json(await require('../prospecting/outreachReport').report(req.user.sub, { days: req.query?.days })) } catch (e) { outFail(res, e, 'Erro ao montar o relatório da abordagem.') }
})
router.get('/outreach', guard, async (req, res) => {
  try { res.json(await outreach.list(req.user.sub, { status: String(req.query?.status || '') })) } catch (e) { outFail(res, e, 'Erro ao carregar a abordagem.') }
})
router.put('/outreach/settings', guard, async (req, res) => {
  try { res.json(await outreach.saveSettings(req.user.sub, req.body || {})) } catch (e) { outFail(res, e, 'Erro ao salvar as regras de envio.') }
})
router.get('/outreach/identity', guard, async (req, res) => {
  try { res.json(await outreach.getIdentity(req.user.sub)) } catch (e) { outFail(res, e, 'Erro ao carregar o nome da empresa.') }
})
router.put('/outreach/identity', guard, async (req, res) => {
  try { res.json(await outreach.saveIdentity(req.user.sub, req.body || {})) } catch (e) { outFail(res, e, 'Erro ao salvar o nome da empresa.') }
})
router.post('/outreach/apply-template', guard, async (req, res) => {
  try { res.json(await outreach.applyTemplate(req.user.sub)) } catch (e) { outFail(res, e, 'Erro ao aplicar o modelo.') }
})
router.post('/outreach/prepare', guard, async (req, res) => {
  const b = req.body || {}
  const leads = (Array.isArray(b.leads) ? b.leads : []).slice(0, 50)
  const ids = (Array.isArray(b.ids) ? b.ids : []).slice(0, 50)
  if (!leads.length && !ids.length) return res.status(400).json({ error: 'Escolha os leads para abordar.' })
  try { res.json(await outreach.prepare(req.user.sub, { ids, leads, source: b.source, searchLabel: String(b.searchLabel || '').slice(0, 200), useAi: b.useAi !== false, identity: b.identity })) }
  catch (e) { outFail(res, e, 'Erro ao preparar a abordagem.') }
})
router.patch('/outreach/:id', guard, async (req, res) => {
  try { res.json(await outreach.editMessage(req.user.sub, req.params.id, req.body?.message)) } catch (e) { outFail(res, e, 'Erro ao salvar a mensagem.') }
})
router.post('/outreach/approve', guard, async (req, res) => {
  try { res.json(await outreach.approve(req.user.sub, req.body?.ids, req.user.member_email || req.user.email)) } catch (e) { outFail(res, e, 'Erro ao aprovar.') }
})
router.post('/outreach/cancel', guard, async (req, res) => {
  try { res.json(await outreach.cancel(req.user.sub, req.body?.ids)) } catch (e) { outFail(res, e, 'Erro ao cancelar.') }
})
router.post('/outreach/retry', guard, async (req, res) => {
  try { res.json(await outreach.retry(req.user.sub, req.body?.ids)) } catch (e) { outFail(res, e, 'Erro ao reenviar.') }
})

// ── Instagram (Graph API oficial) ─────────────────────────────────────────
const MAX_IG_CALLS_PER_HOUR = 60
const recentIg = new Map()
const igLimited = (userId) => {
  const now = Date.now()
  const used = (recentIg.get(userId) || []).filter(t => now - t < 3600_000)
  if (used.length >= MAX_IG_CALLS_PER_HOUR) { recentIg.set(userId, used); return true }
  recentIg.set(userId, [...used, now])
  return false
}
const igFail = (res, e, fallback) => {
  if (!e?.status) console.error('[prospecting/instagram]', fallback, e?.message)
  res.status(e?.status || 500).json({ error: e?.status ? e.message : fallback, reconnect: Boolean(e?.reconnect), notConnected: Boolean(e?.notConnected) })
}
router.get('/instagram/status', guard, async (req, res) => {
  try { res.json({ ...await instagram.status(req.user.sub), discover: igDiscover.isAvailable() }) } catch (e) { igFail(res, e, 'Erro ao verificar o Instagram.') }
})
// Busca por palavra-chave no Instagram inteiro (Apify, crédito grátis do mês; não precisa da conta conectada).
router.post('/instagram/discover', guard, async (req, res) => {
  if (igLimited(req.user.sub)) return res.status(429).json({ error: `Limite de ${MAX_IG_CALLS_PER_HOUR} consultas por hora no Instagram.` })
  try {
    const out = await igDiscover.discover(req.user.sub, { query: req.body?.query, limit: req.body?.limit })
    const screen = await quality.screenFor(req.user.sub, out.leads).catch(() => null)
    res.json({ ...out, leads: out.leads.map((l, i) => ({ ...l, inCrm: screen?.[i]?.status === 'no_crm', screen: screen?.[i] || null })) })
  } catch (e) { igFail(res, e, 'Erro na busca de perfis do Instagram.') }
})
router.post('/instagram/hashtag', guard, async (req, res) => {
  if (igLimited(req.user.sub)) return res.status(429).json({ error: `Limite de ${MAX_IG_CALLS_PER_HOUR} consultas por hora no Instagram.` })
  try { res.json(await instagram.searchHashtag(req.user.sub, { hashtag: req.body?.hashtag, kind: req.body?.kind === 'top' ? 'top' : 'recent' })) }
  catch (e) { igFail(res, e, 'Erro na busca por hashtag.') }
})
router.post('/instagram/profile', guard, async (req, res) => {
  if (igLimited(req.user.sub)) return res.status(429).json({ error: `Limite de ${MAX_IG_CALLS_PER_HOUR} consultas por hora no Instagram.` })
  const usernames = Array.isArray(req.body?.usernames) ? req.body.usernames : [req.body?.username]
  try {
    const out = await instagram.lookupProfiles(req.user.sub, { usernames, foundVia: String(req.body?.foundVia || '').slice(0, 120) || null })
    // Mesma conferência das outras fontes: já está no CRM? está na lista de exclusão?
    const screen = await quality.screenFor(req.user.sub, out.leads).catch(() => null)
    const leads = out.leads.map((l, i) => ({ ...l, inCrm: screen?.[i]?.status === 'no_crm', screen: screen?.[i] || null }))
    res.json({ leads, failures: out.failures })
  } catch (e) { igFail(res, e, 'Erro ao consultar os perfis.') }
})

// Varredura em rede (grátis, API oficial): segue as @menções a partir de perfis/hashtags do nicho,
// em segundo plano, e salva os aprovados em "Meus leads". Um job por usuário.
router.get('/instagram/crawl', guard, (req, res) => res.json({ job: igCrawl.get(req.user.sub) }))
router.post('/instagram/crawl', guard, async (req, res) => {
  const b = req.body || {}
  try { res.json({ job: await igCrawl.start(req.user.sub, { seeds: b.seeds, hashtags: b.hashtags, target: b.target, maxLookups: b.maxLookups, rules: b.rules, label: b.label }) }) }
  catch (e) { igFail(res, e, 'Erro ao começar a varredura.') }
})
router.delete('/instagram/crawl', guard, (req, res) => {
  try { res.json({ job: igCrawl.cancel(req.user.sub) }) } catch (e) { igFail(res, e, 'Erro ao parar a varredura.') }
})

// LinkedIn: perfis públicos achados pela API do Brave Search (crédito grátis do mês) +
// WhatsApp cruzado pelo Instagram oficial. Sem login no LinkedIn.
router.get('/linkedin/status', guard, (req, res) => res.json({ available: webSearch.isAvailable(), usage: webSearch.usage() }))
router.post('/linkedin/search', guard, async (req, res) => {
  const b = req.body || {}
  try {
    const out = await liFind.find(req.user.sub, { terms: b.terms, city: b.city, limit: b.limit, crossInstagram: b.crossInstagram !== false, offer: b.offer })
    const screen = await quality.screenFor(req.user.sub, out.leads).catch(() => null)
    res.json({ ...out, leads: out.leads.map((l, i) => ({ ...l, inCrm: screen?.[i]?.status === 'no_crm', screen: screen?.[i] || null })) })
  } catch (e) {
    if (!e?.status) console.error('[prospecting/linkedin]', e?.message)
    res.status(e?.status || 500).json({ error: e?.status ? e.message : 'Erro na busca do LinkedIn.' })
  }
})

// Caçada em segundo plano: junta N leads, continua de onde parou e salva em "Meus leads".
const liFail = (res, e, fallback) => {
  if (!e?.status) console.error('[prospecting/linkedin/hunt]', e?.message)
  res.status(e?.status || 500).json({ error: e?.status ? e.message : fallback })
}
router.get('/linkedin/hunt', guard, (req, res) => res.json({ job: liHunt.get(req.user.sub), usage: webSearch.usage(), options: liHunt.ONLY }))
router.post('/linkedin/hunt', guard, async (req, res) => {
  const b = req.body || {}
  try { res.json({ job: await liHunt.start(req.user.sub, { niche: b.niche, terms: b.terms, city: b.city, target: b.target, only: b.only, crossInstagram: b.crossInstagram !== false }) }) }
  catch (e) { liFail(res, e, 'Erro ao começar a caçada.') }
})
router.delete('/linkedin/hunt', guard, (req, res) => {
  try { res.json({ job: liHunt.cancel(req.user.sub) }) } catch (e) { liFail(res, e, 'Erro ao parar a caçada.') }
})

router.get('/searches', guard, async (req, res) => {
  try { res.json(await quality.listSearches(req.user.sub)) } catch (e) { fail(res, e, 'Erro ao carregar o histórico.') }
})

module.exports = router
