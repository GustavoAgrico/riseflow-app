// "Meus leads": tudo o que foi achado na Prospecção, guardado na conta.
//   novo → contatado → importado (tem ficha no CRM) | descartado (vai para a lista de exclusão)
// Sem repetir: a chave é o CNPJ, o lugar do Maps, o @ do Instagram, o telefone ou o nome (nessa ordem).
const { supabase } = require('../supabaseClient')
const quality = require('./quality')

const STATUSES = ['novo', 'contatado', 'importado', 'descartado']
const SOURCES = ['cnpj', 'google_maps', 'lista', 'instagram', 'linkedin']
const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
const str = (v, n = 300) => (v == null || v === '' ? null : String(v).trim().slice(0, n) || null)
const httpError = (status, message) => Object.assign(new Error(message), { status })

// ── Funções puras (testadas) ────────────────────────────────────────────────
function leadKey(l = {}) {
  const cnpj = String(l.cnpj || l.company?.cnpj || '').replace(/\D/g, '')
  if (cnpj.length === 14) return `cnpj:${cnpj}`
  if (l.placeId) return `place:${String(l.placeId).slice(0, 200)}`
  const ig = String(l.igUsername || '').trim().toLowerCase().replace(/^@/, '')
  if (/^[a-z0-9._]{1,30}$/.test(ig)) return `ig:${ig}`
  const li = String(l.linkedin || '').match(/linkedin\.com\/in\/([^/?#]+)/i)?.[1]
  if (li) return `li:${li.toLowerCase().slice(0, 120)}`
  const phone = quality.phoneKey(l.phone || l.whatsapp)
  if (phone) return `phone:${phone}`
  const name = fold(l.name)
  return name ? `name:${name.slice(0, 120)}|${fold(l.city).slice(0, 60)}` : null
}

// Lead da tela → linha da tabela.
function toRow(l, { source = 'cnpj', status = 'novo', searchLabel = null } = {}) {
  const tier = ['A', 'B', 'C'].includes(l.tier) ? l.tier : null
  return {
    key: leadKey(l),
    source: SOURCES.includes(source) ? source : 'cnpj',
    status: STATUSES.includes(status) ? status : 'novo',
    name: str(l.name, 200) || 'Sem nome',
    phone: str(l.phone || l.whatsapp, 30),
    email: str(l.email, 160),
    website: str(l.website),
    instagram: str(l.instagram),
    city: str(l.city, 120),
    state: str(l.state, 60),
    category: str(l.category || l.company?.atividade, 200),
    cnpj: str(String(l.cnpj || l.company?.cnpj || '').replace(/\D/g, ''), 14),
    has_whatsapp: typeof l.hasWhatsapp === 'boolean' ? l.hasWhatsapp : null,
    icp_score: Number.isFinite(l.icpScore) ? Math.round(l.icpScore) : null,
    tier,
    search_label: str(searchLabel, 200),
    data: {
      company: l.company && typeof l.company === 'object' ? l.company : null,
      facebook: str(l.facebook), linkedin: str(l.linkedin), whatsapp: str(l.whatsapp, 20),
      phone2: str(l.phone2, 30), address: str(l.address), rating: l.rating ?? null, reviews: l.reviews ?? null,
      mapsUrl: str(l.mapsUrl, 500), placeId: str(l.placeId, 200),
      igProfile: l.igProfile && typeof l.igProfile === 'object' ? l.igProfile : null,
      liProfile: l.liProfile && typeof l.liProfile === 'object' ? l.liProfile : null,
      icpReasons: Array.isArray(l.icpReasons) ? l.icpReasons.slice(0, 6).map(r => (typeof r === 'string' ? r : r?.text)).filter(Boolean) : null,
    },
  }
}

// Junta o que já estava salvo com o que chegou: só preenche o que veio; não volta situação.
function mergeRow(old, neu) {
  const out = {}
  for (const k of ['name', 'phone', 'email', 'website', 'instagram', 'city', 'state', 'category', 'cnpj', 'icp_score', 'tier', 'search_label']) {
    if (neu[k] != null && neu[k] !== old[k]) out[k] = neu[k]
  }
  if (neu.has_whatsapp != null && neu.has_whatsapp !== old.has_whatsapp) out.has_whatsapp = neu.has_whatsapp
  const data = { ...(old.data || {}) }
  let dataChanged = false
  for (const [k, v] of Object.entries(neu.data || {})) if (v != null && JSON.stringify(v) !== JSON.stringify(data[k])) { data[k] = v; dataChanged = true }
  if (dataChanged) out.data = data
  // Situação só avança para "importado"/"descartado"; nunca volta para "novo".
  if (neu.status === 'importado' && old.status !== 'importado') out.status = 'importado'
  if (neu.status === 'descartado' && old.status !== 'descartado') out.status = 'descartado'
  if (neu.client_id && neu.client_id !== old.client_id) out.client_id = neu.client_id
  return out
}

// Linha → lead no formato da Prospecção (para importar, validar, exportar).
function toLead(r) {
  const d = r.data || {}
  return {
    key: r.id, savedId: r.id, name: r.name, phone: r.phone || '', email: r.email || '', website: r.website || '',
    instagram: r.instagram || '', facebook: d.facebook || '', linkedin: d.linkedin || '', whatsapp: d.whatsapp || '',
    city: r.city || '', state: r.state || '', category: r.category || '', address: d.address || '', cnpj: r.cnpj || '',
    company: d.company || null, rating: d.rating ?? null, reviews: d.reviews ?? null, mapsUrl: d.mapsUrl || '',
    hasWhatsapp: r.has_whatsapp ?? undefined, icpScore: r.icp_score, tier: r.tier, icpReasons: d.icpReasons || [],
    igUsername: d.igProfile?.username || '', igProfile: d.igProfile || null, liProfile: d.liProfile || null,
  }
}

// ── Banco ───────────────────────────────────────────────────────────────────
function missing(error) {
  return ['42P01', 'PGRST205'].includes(String(error?.code || '')) || /does not exist|schema cache/i.test(error?.message || '')
}
const storageOff = () => httpError(503, 'Lista de leads indisponível: rode a migração supabase/prospect_leads.sql.')
const chunks = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n))

async function saveLeads(userId, leads, opts = {}) {
  const rows = []
  const seen = new Set()
  for (const [i, l] of (leads || []).entries()) {
    const row = toRow(l, opts)
    if (!row.key || seen.has(row.key)) continue
    seen.add(row.key)
    const clientId = opts.clientIds?.[i]
    if (clientId) row.client_id = clientId
    rows.push(row)
  }
  if (!rows.length) return { added: 0, updated: 0 }
  let added = 0, updated = 0
  for (const part of chunks(rows, 100)) {
    const { data: olds, error } = await supabase.from('prospect_leads').select('id, key, status, client_id, data, name, phone, email, website, instagram, city, state, category, cnpj, has_whatsapp, icp_score, tier, search_label')
      .eq('user_id', userId).in('key', part.map(r => r.key))
    if (error) { if (missing(error)) throw storageOff(); throw error }
    const byKey = new Map((olds || []).map(o => [o.key, o]))
    const fresh = part.filter(r => !byKey.has(r.key)).map(r => ({ ...r, user_id: userId }))
    if (fresh.length) {
      let { error: e2 } = await supabase.from('prospect_leads').upsert(fresh, { onConflict: 'user_id,key', ignoreDuplicates: true })
      // Banco sem a migração prospecting_linkedin.sql: a origem "linkedin" ainda não é aceita → salva como lista.
      if (e2 && String(e2.code) === '23514' && fresh.some(r => r.source === 'linkedin')) {
        ({ error: e2 } = await supabase.from('prospect_leads').upsert(fresh.map(r => (r.source === 'linkedin' ? { ...r, source: 'lista' } : r)), { onConflict: 'user_id,key', ignoreDuplicates: true }))
      }
      if (e2) throw e2
      added += fresh.length
    }
    for (const r of part.filter(r => byKey.has(r.key))) {
      const old = byKey.get(r.key)
      const patch = mergeRow(old, r)
      if (!Object.keys(patch).length) continue
      const { error: e3 } = await supabase.from('prospect_leads').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', old.id).eq('user_id', userId)
      if (e3) throw e3
      updated++
    }
  }
  return { added, updated }
}

async function listLeads(userId, { status, source, tier, q, offset = 0, limit = 50 } = {}) {
  const lim = Math.max(1, Math.min(200, Number(limit) || 50))
  const off = Math.max(0, Number(offset) || 0)
  let query = supabase.from('prospect_leads').select('*').eq('user_id', userId)
  if (STATUSES.includes(status)) query = query.eq('status', status)
  if (SOURCES.includes(source)) query = query.eq('source', source)
  if (['A', 'B', 'C'].includes(tier)) query = query.eq('tier', tier)
  const text = String(q || '').replace(/[%,()*]/g, ' ').trim().slice(0, 80)
  if (text) query = query.or(`name.ilike.%${text}%,city.ilike.%${text}%,category.ilike.%${text}%,phone.ilike.%${text.replace(/\D/g, '') || text}%,cnpj.ilike.%${text.replace(/\D/g, '') || text}%`)
  const { data, error } = await query.order('created_at', { ascending: false }).range(off, off + lim)
  if (error) { if (missing(error)) return { rows: [], hasMore: false, counts: null, unavailable: true }; throw error }
  // Contagem por situação (para as abas).
  const { data: all, error: e2 } = await supabase.from('prospect_leads').select('status').eq('user_id', userId).limit(20000)
  if (e2) throw e2
  const counts = Object.fromEntries(STATUSES.map(s => [s, 0]))
  for (const r of all || []) counts[r.status] = (counts[r.status] || 0) + 1
  counts.total = (all || []).length
  return { rows: (data || []).slice(0, lim), hasMore: (data || []).length > lim, counts }
}

async function loadRows(userId, ids) {
  const list = [...new Set((ids || []).map(String))].slice(0, 200)
  if (!list.length) throw httpError(400, 'Nenhum lead selecionado.')
  const { data, error } = await supabase.from('prospect_leads').select('*').eq('user_id', userId).in('id', list)
  if (error) { if (missing(error)) throw storageOff(); throw error }
  return data || []
}

// Muda a situação; "descartado" também entra na lista de exclusão.
async function setStatus(userId, ids, status) {
  if (!['novo', 'contatado', 'descartado'].includes(status)) throw httpError(400, 'Situação inválida.')
  const rows = await loadRows(userId, ids)
  if (!rows.length) return { updated: 0 }
  const { error } = await supabase.from('prospect_leads').update({ status, updated_at: new Date().toISOString() })
    .eq('user_id', userId).in('id', rows.map(r => r.id)).neq('status', 'importado')
  if (error) throw error
  if (status === 'descartado') await quality.addExclusions(userId, rows.map(toLead), 'descartado').catch(() => {})
  return { updated: rows.filter(r => r.status !== 'importado').length }
}

async function setNotes(userId, id, notes) {
  const { data, error } = await supabase.from('prospect_leads').update({ notes: str(notes, 2000), updated_at: new Date().toISOString() })
    .eq('user_id', userId).eq('id', id).select('id')
  if (error) throw error
  if (!data?.length) throw httpError(404, 'Lead não encontrado.')
  return { ok: true }
}

async function removeLeads(userId, ids) {
  const rows = await loadRows(userId, ids)
  if (!rows.length) return { removed: 0 }
  const { error } = await supabase.from('prospect_leads').delete().eq('user_id', userId).in('id', rows.map(r => r.id))
  if (error) throw error
  return { removed: rows.length }
}

// Importa os salvos para o CRM (mesmas regras da tela de busca) e marca a situação.
async function importSaved(userId, ids, { call = false } = {}) {
  const prospecting = require('../prospectingService')
  const rows = (await loadRows(userId, ids)).filter(r => r.status !== 'importado')
  if (!rows.length) throw httpError(400, 'Esses leads já foram importados.')
  const bySource = new Map()
  for (const r of rows) bySource.set(r.source, [...(bySource.get(r.source) || []), r])
  const total = { imported: 0, skipped: 0, excluded: 0, queued: 0, notQueued: 0 }
  for (const [source, list] of bySource) {
    const out = await prospecting.importLeads(userId, list.map(toLead), { call, source })
    for (const k of Object.keys(total)) total[k] += out[k] || 0
    const now = new Date().toISOString()
    for (const it of out.items || []) {
      const row = list[it.i]
      if (!row) continue
      const patch = it.status === 'importado' ? { status: 'importado', client_id: it.clientId }
        : it.status === 'no_crm' ? { status: 'importado' }
        : it.status === 'excluido' ? { status: 'descartado' } : null
      if (patch) await supabase.from('prospect_leads').update({ ...patch, updated_at: now }).eq('id', row.id).eq('user_id', userId)
    }
  }
  return total
}

// Valida WhatsApp dos salvos e grava o resultado.
async function checkSavedWhatsApp(userId, ids, deps) {
  const rows = (await loadRows(userId, ids)).filter(r => r.phone).slice(0, quality.CHECK_BATCH)
  if (!rows.length) throw httpError(400, 'Nenhum lead com telefone.')
  const res = await quality.checkWhatsApp(userId, rows.map(r => r.phone), deps)
  const byPhone = new Map(res.results.map(r => [r.phone, r.whatsapp]))
  const out = {}
  for (const r of rows) {
    const v = byPhone.get(quality.phoneKey(r.phone))
    out[r.id] = v ?? null
    if (typeof v === 'boolean') await supabase.from('prospect_leads').update({ has_whatsapp: v, updated_at: new Date().toISOString() }).eq('id', r.id).eq('user_id', userId)
  }
  return { results: out, checked: res.checked, fromCache: res.fromCache }
}

module.exports = { STATUSES, SOURCES, leadKey, toRow, mergeRow, toLead, saveLeads, listLeads, setStatus, setNotes, removeLeads, importSaved, checkSavedWhatsApp }
