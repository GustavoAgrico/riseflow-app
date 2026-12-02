// CRM 3.1 — empresas e vários negócios por cliente (supabase/deals_companies.sql).
// O negócio principal continua no próprio cliente; aqui ficam os ADICIONAIS e a
// visão por empresa. A tabela/visão que junta tudo é all_deals.
const { supabase } = require('../supabaseClient')
const { LOSS_REASONS, httpError } = require('./core')

// Mesma regra de rf_company_key() no banco: "Clínica Sorriso Ltda." = "clinica sorriso".
const SUFFIX = /(^| )(ltda|me|epp|eireli|sa|s a|cia|limitada|mei)( |$)/g
function companyKey(name) {
  let s = String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ')
  s = s.replace(SUFFIX, ' ').replace(SUFFIX, ' ').replace(/ +/g, ' ').trim()
  return s || null
}

const missing = (error) => ['42P01', 'PGRST205', 'PGRST202', '42883', '42703'].includes(String(error?.code || '')) || /does not exist|schema cache/i.test(error?.message || '')
const NOT_READY = 'Empresas e negócios indisponíveis: rode a migração supabase/deals_companies.sql.'
const dbError = (error) => (missing(error) ? httpError(503, NOT_READY) : error)

const DEAL_FIELDS = ['title', 'stage', 'value', 'won_value', 'lost_reason', 'lost_note', 'expected_close', 'assigned_to', 'product', 'notes', 'company_id']
const money = (v) => (v === '' || v == null ? null : Math.max(0, Number(v) || 0))

// Só campos conhecidos, validados. creating=true exige cliente e título.
function cleanDeal(body = {}, { creating = false } = {}) {
  const out = {}
  for (const k of DEAL_FIELDS) if (k in body) out[k] = body[k]
  if ('title' in out || creating) {
    out.title = String(out.title || '').trim().slice(0, 120)
    if (!out.title) throw httpError(400, 'Dê um nome ao negócio (ex.: "Renovação 2027", "Plano Pro").')
  }
  if ('stage' in out) out.stage = String(out.stage || '').trim().slice(0, 60) || 'lead'
  if ('value' in out) out.value = money(out.value) ?? 0
  if ('won_value' in out) out.won_value = money(out.won_value)
  if ('lost_reason' in out && out.lost_reason != null && !LOSS_REASONS[out.lost_reason]) out.lost_reason = 'outro'
  if ('lost_note' in out) out.lost_note = out.lost_note ? String(out.lost_note).slice(0, 500) : null
  if ('expected_close' in out) out.expected_close = /^\d{4}-\d{2}-\d{2}$/.test(String(out.expected_close || '')) ? out.expected_close : null
  for (const k of ['assigned_to', 'product', 'notes']) if (k in out) out[k] = out[k] ? String(out[k]).slice(0, k === 'notes' ? 2000 : 120) : null
  if ('company_id' in out && out.company_id && !/^[0-9a-f-]{36}$/i.test(String(out.company_id))) out.company_id = null
  if (creating) {
    if (!body.client_id || !/^[0-9a-f-]{36}$/i.test(String(body.client_id))) throw httpError(400, 'Escolha o cliente do negócio.')
    out.client_id = body.client_id
  }
  return out
}

const COMPANY_FIELDS = ['name', 'cnpj', 'segment', 'city', 'uf', 'phone', 'email', 'website', 'notes']
function cleanCompany(body = {}, { creating = false } = {}) {
  const out = {}
  for (const k of COMPANY_FIELDS) if (k in body) out[k] = body[k] == null ? null : String(body[k]).trim().slice(0, k === 'notes' ? 2000 : 160) || null
  if ('name' in out || creating) {
    if (!out.name) throw httpError(400, 'Informe o nome da empresa.')
  }
  if ('cnpj' in out && out.cnpj) {
    const d = out.cnpj.replace(/\D/g, '')
    if (d.length !== 14) throw httpError(400, 'CNPJ deve ter 14 números.')
    out.cnpj = d
  }
  if ('uf' in out && out.uf) out.uf = out.uf.toUpperCase().slice(0, 2)
  return out
}

// Situação de um negócio pelas datas que o banco preenche sozinho.
const dealKind = (d) => (d.won_at ? 'won' : d.lost_at ? 'lost' : 'open')

// Resumo por empresa: contatos, negócios abertos (qtd/valor), receita ganha, última atividade.
function summarizeCompanies(companies = [], deals = [], clients = []) {
  const by = new Map(companies.map(c => [c.id, { ...c, contacts: 0, openDeals: 0, openValue: 0, wonDeals: 0, wonValue: 0, lostDeals: 0, lastActivity: c.updated_at || c.created_at || null }]))
  const touch = (s, at) => { if (at && (!s.lastActivity || at > s.lastActivity)) s.lastActivity = at }
  for (const cl of clients) { const s = by.get(cl.company_id); if (s) { s.contacts++; touch(s, cl.updated_at || cl.created_at) } }
  for (const d of deals) {
    const s = by.get(d.company_id)
    if (!s) continue
    const k = dealKind(d)
    if (k === 'open') { s.openDeals++; s.openValue += Number(d.value) || 0 }
    else if (k === 'won') { s.wonDeals++; s.wonValue += Number(d.revenue ?? d.won_value ?? d.value) || 0 }
    else s.lostDeals++
    touch(s, d.updated_at || d.created_at)
  }
  return [...by.values()].sort((a, b) => (b.openValue + b.wonValue) - (a.openValue + a.wonValue) || String(b.lastActivity || '').localeCompare(String(a.lastActivity || '')))
}

// ── Banco ───────────────────────────────────────────────────────────────────
async function listDeals(userId, { clientId, companyId } = {}) {
  let q = supabase.from('deals').select('*, client:clients(id, name, phone, company, tags, assigned_to)').eq('user_id', userId).order('created_at', { ascending: false }).limit(2000)
  if (clientId) q = q.eq('client_id', clientId)
  if (companyId) q = q.eq('company_id', companyId)
  const { data, error } = await q
  if (error) throw dbError(error)
  return data || []
}

async function createDeal(userId, body) {
  const row = { ...cleanDeal(body, { creating: true }), user_id: userId }
  const { data, error } = await supabase.from('deals').insert(row).select('*, client:clients(id, name, phone, company, tags, assigned_to)').single()
  if (error) {
    if (/não pertence/.test(error.message || '')) throw httpError(404, 'Cliente não encontrado.')
    throw dbError(error)
  }
  return data
}

async function updateDeal(userId, id, body) {
  const fields = cleanDeal(body)
  if (!Object.keys(fields).length) throw httpError(400, 'Nada para salvar.')
  const { data, error } = await supabase.from('deals').update(fields).eq('id', id).eq('user_id', userId).select('*, client:clients(id, name, phone, company, tags, assigned_to)').maybeSingle()
  if (error) throw dbError(error)
  if (!data) throw httpError(404, 'Negócio não encontrado.')
  return data
}

async function deleteDeal(userId, id) {
  const { data, error } = await supabase.from('deals').delete().eq('id', id).eq('user_id', userId).select('id')
  if (error) throw dbError(error)
  if (!data?.length) throw httpError(404, 'Negócio não encontrado.')
  return { ok: true }
}

async function listCompanies(userId) {
  const [co, deals, clients] = await Promise.all([
    supabase.from('companies').select('*').eq('user_id', userId).limit(5000),
    supabase.from('all_deals').select('company_id, value, revenue, won_at, lost_at, created_at, updated_at').eq('user_id', userId).not('company_id', 'is', null).limit(20000),
    supabase.from('clients').select('company_id, created_at, updated_at').eq('user_id', userId).not('company_id', 'is', null).limit(20000),
  ])
  for (const r of [co, deals, clients]) if (r.error) throw dbError(r.error)
  return summarizeCompanies(co.data || [], deals.data || [], clients.data || [])
}

async function getCompany(userId, id) {
  const { data: company, error } = await supabase.from('companies').select('*').eq('id', id).eq('user_id', userId).maybeSingle()
  if (error) throw dbError(error)
  if (!company) throw httpError(404, 'Empresa não encontrada.')
  const [contacts, deals] = await Promise.all([
    supabase.from('clients').select('id, name, phone, email, stage, value, assigned_to, tags, created_at, updated_at').eq('user_id', userId).eq('company_id', id).order('name').limit(500),
    supabase.from('all_deals').select('*').eq('user_id', userId).eq('company_id', id).order('updated_at', { ascending: false }).limit(500),
  ])
  if (contacts.error) throw dbError(contacts.error)
  if (deals.error) throw dbError(deals.error)
  const [summary] = summarizeCompanies([company], deals.data || [], contacts.data || [])
  return { company: summary, contacts: contacts.data || [], deals: deals.data || [] }
}

async function findCompany(userId, { name, cnpj }) {
  const key = companyKey(name)
  const d = String(cnpj || '').replace(/\D/g, '')
  const { data, error } = await supabase.from('companies').select('id, name, cnpj, name_key').eq('user_id', userId).limit(5000)
  if (error) throw dbError(error)
  return (data || []).find(c => (d.length === 14 && c.cnpj === d) || (key && c.name_key === key)) || null
}

async function createCompany(userId, body) {
  const row = { ...cleanCompany(body, { creating: true }), user_id: userId }
  const existing = await findCompany(userId, row)
  if (existing) throw httpError(409, `Já existe: ${existing.name}.`, { existing })
  const { data, error } = await supabase.from('companies').insert({ ...row, name_key: companyKey(row.name) || row.name.toLowerCase() }).select('*').single()
  if (error) {
    if (String(error.code) === '23505') throw httpError(409, 'Já existe uma empresa com esse nome ou CNPJ.')
    throw dbError(error)
  }
  return data
}

async function updateCompany(userId, id, body) {
  const fields = cleanCompany(body)
  if (!Object.keys(fields).length) throw httpError(400, 'Nada para salvar.')
  const { data, error } = await supabase.from('companies').update(fields).eq('id', id).eq('user_id', userId).select('*').maybeSingle()
  if (error) {
    if (String(error.code) === '23505') throw httpError(409, 'Já existe outra empresa com esse nome ou CNPJ.')
    throw dbError(error)
  }
  if (!data) throw httpError(404, 'Empresa não encontrada.')
  return data
}

// Apagar a empresa mantém os contatos e negócios, só sem vínculo. O texto "Empresa"
// dos contatos é limpo junto — senão o gatilho recriaria a empresa pelo nome.
async function deleteCompany(userId, id) {
  const { data: co, error } = await supabase.from('companies').select('id').eq('id', id).eq('user_id', userId).maybeSingle()
  if (error) throw dbError(error)
  if (!co) throw httpError(404, 'Empresa não encontrada.')
  const un = await supabase.from('clients').update({ company: null, company_id: null }).eq('user_id', userId).eq('company_id', id)
  if (un.error) throw dbError(un.error)
  const del = await supabase.from('companies').delete().eq('id', id).eq('user_id', userId)
  if (del.error) throw dbError(del.error)
  return { ok: true }
}

module.exports = {
  companyKey, cleanDeal, cleanCompany, dealKind, summarizeCompanies,
  listDeals, createDeal, updateDeal, deleteDeal, listCompanies, getCompany, createCompany, updateCompany, deleteCompany, NOT_READY,
}
