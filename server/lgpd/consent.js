// 3.5 — Consentimento LGPD por contato.
//
// Situação atual (contact_consents) + histórico que não se edita (contact_consent_log), por
// telefone (inclui ig…/fb…/tg…) e por e-mail. Vale para mensagens de MARKETING (campanhas,
// disparos, reativações automáticas). Atendimento a quem chamou continua normal.
//
//   "SAIR" (ou parecido) no chat  → revogado, origem "mensagem", evidência = a própria mensagem;
//                                   confirmação automática (configurável).
//   "VOLTAR" depois de ter saído  → autorizado de novo, origem "mensagem".
//   Formulário do Lead Ads        → autorizado, origem "lead_ads", evidência = formulário/anúncio.
//   Equipe na ficha do cliente    → qualquer um dos dois, com base legal e evidência.
//
// Campanhas: quem revogou é pulado sempre; no modo estrito só vai para quem autorizou.
// Telefones revogados também entram na lista de exclusão da prospecção (lead_exclusions).
const { supabase, isConfigured } = require('../supabaseClient')
const { phoneKey, isOptOut } = require('../prospecting/quality')

const BASES = ['consentimento', 'legitimo_interesse', 'contrato', 'obrigacao_legal']
const SOURCES = ['manual', 'mensagem', 'lead_ads', 'formulario', 'importacao', 'campanha', 'ligacao']
const OPT_OUT_TAGS = ['nao-contatar', 'não-contatar', 'nao contatar', 'opt-out', 'optout', 'sair', 'bloqueado']
const OPT_IN = /^(voltar|quero voltar|quero receber|aceito|aceito receber|pode mandar|sim,? (quero|aceito) receber)[.!\s]*$/i
const DEFAULT_FOOTER = 'Para não receber mais mensagens, responda SAIR.'
const DEFAULT_CONFIRM = 'Pronto! Você não vai mais receber nossas mensagens. Se mudar de ideia, é só responder VOLTAR.'
const DEFAULT_OPTIN_CONFIRM = 'Combinado! Você voltou a receber nossas novidades. Para sair de novo, responda SAIR.'
const SETTINGS_DEFAULTS = { optout_footer: true, footer_text: null, confirm_optout: true, confirm_text: null, strict_campaigns: false }

const nowIso = () => new Date().toISOString()
const MISSING = /contact_consent|lgpd_settings|does not exist|schema cache|PGRST20[45]|42P01/i
const isMissing = (e) => MISSING.test(`${e?.code || ''} ${e?.message || ''}`)
const httpError = (status, message) => Object.assign(new Error(message), { status })

// ── Chaves ────────────────────────────────────────────────────────────────────
const isHandle = (v) => /^(ig|fb|tg)\d+$/.test(String(v || '').trim())
function contactKey(kind, value) {
  if (kind === 'email') {
    const e = String(value || '').trim().toLowerCase()
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null
  }
  const v = String(value || '').trim()
  return isHandle(v) ? v : phoneKey(v)
}
// Todas as chaves de um contato (telefone e/ou e-mail).
function keysOf({ phone, email } = {}) {
  const out = []
  const p = contactKey('phone', phone); if (p) out.push({ kind: 'phone', key: p })
  const e = contactKey('email', email); if (e) out.push({ kind: 'email', key: e })
  return out
}
const idOf = (kind, key) => `${kind}:${key}`

// ── Regras puras ──────────────────────────────────────────────────────────────
// Quem pode receber campanha. revoked: Set de "kind:key"; granted: Set; tagged: Set (tags de não contatar).
function decideRecipient(r, { revoked, granted, tagged, strict }) {
  const keys = keysOf(r)
  if (!keys.length) return { ok: !strict, reason: strict ? 'Sem consentimento registrado (modo estrito).' : null }
  if (keys.some(k => revoked.has(idOf(k.kind, k.key)))) return { ok: false, reason: 'Pediu para não receber (LGPD).' }
  if (keys.some(k => tagged.has(idOf(k.kind, k.key)))) return { ok: false, reason: 'Contato marcado para não receber mensagens.' }
  if (strict && !keys.some(k => granted.has(idOf(k.kind, k.key)))) return { ok: false, reason: 'Sem consentimento registrado (modo estrito).' }
  return { ok: true, reason: null }
}

function withFooter(text, settings, channel = 'whatsapp') {
  if (!settings?.optout_footer || settings.missing) return text
  const footer = (settings.footer_text || DEFAULT_FOOTER).trim()
  if (!footer || String(text || '').includes(footer)) return text
  return `${String(text || '').trimEnd()}\n\n${channel === 'email' ? footer.replace(/responda SAIR/i, 'responda este e-mail com SAIR') : footer}`
}

function cleanSettings(body = {}) {
  const out = {}
  for (const k of ['optout_footer', 'confirm_optout', 'strict_campaigns']) if (typeof body[k] === 'boolean') out[k] = body[k]
  if (body.footer_text !== undefined) out.footer_text = String(body.footer_text || '').trim().slice(0, 200) || null
  if (body.confirm_text !== undefined) out.confirm_text = String(body.confirm_text || '').trim().slice(0, 300) || null
  return out
}

// ── Banco ─────────────────────────────────────────────────────────────────────
const settingsCache = new Map()
async function getSettings(userId, db = supabase) {
  const hit = settingsCache.get(userId)
  if (hit && Date.now() - hit.at < 60_000) return hit.value
  const { data, error } = await db.from('lgpd_settings').select('*').eq('user_id', userId).maybeSingle()
  if (error && !isMissing(error)) throw error
  const value = { ...SETTINGS_DEFAULTS, ...(data || {}), missing: !!error }
  settingsCache.set(userId, { at: Date.now(), value })
  return value
}

async function saveSettings(userId, body) {
  const row = cleanSettings(body)
  const { error } = await supabase.from('lgpd_settings').upsert({ user_id: userId, ...row, updated_at: nowIso() }, { onConflict: 'user_id' })
  if (error) throw error
  settingsCache.delete(userId)
  return getSettings(userId)
}

// Registra a decisão do titular para cada chave do contato (telefone e/ou e-mail).
async function record(userId, { phone, email, clientId = null, status, basis = 'consentimento', source = 'manual', evidence = null, actor = null }, db = supabase) {
  if (!['granted', 'revoked'].includes(status)) throw httpError(400, 'Situação inválida.')
  if (!BASES.includes(basis)) throw httpError(400, 'Base legal inválida.')
  if (!SOURCES.includes(source)) throw httpError(400, 'Origem inválida.')
  const keys = keysOf({ phone, email })
  if (!keys.length) throw httpError(400, 'Contato sem telefone ou e-mail válido.')
  const ev = evidence ? String(evidence).slice(0, 500) : null
  const at = nowIso()
  for (const k of keys) {
    const base = { user_id: userId, kind: k.kind, contact_key: k.key, client_id: clientId, status, basis, source, evidence: ev, actor: actor ? String(actor).slice(0, 120) : null }
    const { error } = await db.from('contact_consents').upsert({ ...base, updated_at: at }, { onConflict: 'user_id,kind,contact_key' })
    if (error) throw error
    const { error: logErr } = await db.from('contact_consent_log').insert({ ...base, created_at: at })
    if (logErr) throw logErr
    // A lista de exclusão da prospecção acompanha (só telefones de verdade).
    if (k.kind === 'phone' && !isHandle(k.key)) {
      if (status === 'revoked') await db.from('lead_exclusions').upsert({ user_id: userId, kind: 'phone', value: k.key, reason: 'opt_out' }, { onConflict: 'user_id,kind,value' }).then(() => {}, () => {})
      else await db.from('lead_exclusions').delete().eq('user_id', userId).eq('kind', 'phone').eq('value', k.key).eq('reason', 'opt_out').then(() => {}, () => {})
    }
  }
  return { ok: true, status, keys: keys.length }
}

// Situação atual por chave, para uma lista de contatos. → { revoked:Set, granted:Set, tagged:Set }
async function stateFor(userId, recipients, db = supabase, { tags = true } = {}) {
  const phones = new Set(), emails = new Set()
  for (const r of recipients) for (const k of keysOf(r)) (k.kind === 'phone' ? phones : emails).add(k.key)
  const revoked = new Set(), granted = new Set(), tagged = new Set()
  const chunks = (arr) => { const out = []; for (let i = 0; i < arr.length; i += 300) out.push(arr.slice(i, i + 300)); return out }
  for (const [kind, set] of [['phone', phones], ['email', emails]]) {
    for (const part of chunks([...set])) {
      const { data, error } = await db.from('contact_consents').select('kind, contact_key, status').eq('user_id', userId).eq('kind', kind).in('contact_key', part)
      if (error) { if (isMissing(error)) break; throw error }
      for (const r of data || []) (r.status === 'revoked' ? revoked : granted).add(idOf(r.kind, r.contact_key))
    }
  }
  // Registros anteriores à migração / prospecção: exclusões por "SAIR".
  for (const part of chunks([...phones].filter(p => !isHandle(p)))) {
    const { data } = await db.from('lead_exclusions').select('value').eq('user_id', userId).eq('kind', 'phone').eq('reason', 'opt_out').in('value', part).then(r => r, () => ({ data: [] }))
    for (const r of data || []) revoked.add(idOf('phone', r.value))
  }
  // Tags de "não contatar" na ficha do cliente (quem chama um contato só já olhou a ficha).
  const { data: clients } = !tags ? { data: [] } : await db.from('clients').select('phone, email, tags').eq('user_id', userId).not('tags', 'is', null).limit(20000).then(r => r, () => ({ data: [] }))
  for (const c of clients || []) {
    if (!(c.tags || []).some(t => OPT_OUT_TAGS.includes(String(t).toLowerCase()))) continue
    for (const k of keysOf(c)) tagged.add(idOf(k.kind, k.key))
  }
  return { revoked, granted, tagged }
}

// Separa quem pode receber a campanha. recipients: [{ phone, email, ... }]
async function screen(userId, recipients, db = supabase) {
  const settings = await getSettings(userId, db)
  const state = await stateFor(userId, recipients, db)
  const allowed = [], blocked = []
  for (const r of recipients) {
    const d = decideRecipient(r, { ...state, strict: !!settings.strict_campaigns })
    if (d.ok) allowed.push(r); else blocked.push({ ...r, reason: d.reason })
  }
  return { allowed, blocked, settings }
}

// Um contato só (agentes automáticos): pode receber mensagem de marketing/reativação?
async function canMarket(userId, { phone, email }, db = supabase) {
  const state = await stateFor(userId, [{ phone, email }], db, { tags: false }).catch(() => null)
  if (!state) return true
  return decideRecipient({ phone, email }, { ...state, strict: false }).ok
}

// ── Mensagem recebida: SAIR / VOLTAR ─────────────────────────────────────────
async function onInbound({ userId, phone, text, send }) {
  if (!isConfigured || !userId || !phone || !text) return null
  const t = String(text).trim()
  const optOut = isOptOut(t)
  const optIn = !optOut && OPT_IN.test(t)
  if (!optOut && !optIn) return null
  const key = contactKey('phone', phone)
  if (!key) return null
  const { data: cur, error } = await supabase.from('contact_consents').select('status').eq('user_id', userId).eq('kind', 'phone').eq('contact_key', key).maybeSingle()
  if (error) { if (!isMissing(error)) console.warn('[lgpd]', error.message); return null }
  if (optIn && cur?.status !== 'revoked') return null // "aceito" solto no meio da conversa não é opt-in
  if (optOut && cur?.status === 'revoked') return null // já registrado; não repete a confirmação
  const status = optOut ? 'revoked' : 'granted'
  const { data: client } = await supabase.from('clients').select('id').eq('user_id', userId).eq('phone', phone).limit(1).maybeSingle().then(r => r, () => ({ data: null }))
  await record(userId, { phone, clientId: client?.id || null, status, basis: 'consentimento', source: 'mensagem', evidence: `Mensagem do contato: "${t.slice(0, 120)}"`, actor: 'contato' })
  console.log(`[lgpd] ${status === 'revoked' ? 'pediu para sair' : 'voltou a aceitar'} (${key.slice(0, 4)}…)`)
  const s = await getSettings(userId)
  if (s.confirm_optout && send) {
    const reply = optOut ? (s.confirm_text || DEFAULT_CONFIRM) : DEFAULT_OPTIN_CONFIRM
    await send(reply).catch(e => console.warn('[lgpd] confirmação não enviada:', e?.message ?? e))
  }
  return status
}

// ── Tela ──────────────────────────────────────────────────────────────────────
async function forClient(userId, clientId) {
  const { data: c, error } = await supabase.from('clients').select('id, name, phone, email').eq('id', clientId).eq('user_id', userId).maybeSingle()
  if (error) throw error
  if (!c) throw httpError(404, 'Cliente não encontrado.')
  const keys = keysOf(c)
  const current = [], history = []
  for (const k of keys) {
    const [{ data: cur, error: e1 }, { data: log, error: e2 }] = await Promise.all([
      supabase.from('contact_consents').select('*').eq('user_id', userId).eq('kind', k.kind).eq('contact_key', k.key).maybeSingle(),
      supabase.from('contact_consent_log').select('*').eq('user_id', userId).eq('kind', k.kind).eq('contact_key', k.key).order('created_at', { ascending: false }).limit(50),
    ])
    if (e1) throw e1
    if (e2) throw e2
    if (cur) current.push(cur)
    history.push(...(log || []))
  }
  history.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
  // A decisão mais recente vale para o contato todo (telefone e e-mail).
  const latest = [...current].sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))[0] || null
  return { client: c, status: latest?.status || null, current: latest, history, hasKeys: keys.length > 0 }
}

async function summary(userId) {
  const [settings, { data: rows, error }, { data: log, error: e2 }] = await Promise.all([
    getSettings(userId),
    supabase.from('contact_consents').select('status').eq('user_id', userId).limit(50000),
    supabase.from('contact_consent_log').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(100),
  ])
  if (error) throw error
  if (e2) throw e2
  const counts = { granted: 0, revoked: 0 }
  for (const r of rows || []) counts[r.status] = (counts[r.status] || 0) + 1
  return { settings, counts, recent: log || [] }
}

const csvCell = (v) => { const raw = v == null ? '' : String(v); const s = /^[=@\t\r]|^[+-](?![\d\s().,-]*$)/.test(raw) ? `'${raw}` : raw; return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
async function exportLogCsv(userId) {
  const { data, error } = await supabase.from('contact_consent_log').select('created_at, kind, contact_key, status, basis, source, evidence, actor')
    .eq('user_id', userId).order('created_at', { ascending: false }).limit(50000)
  if (error) throw error
  const head = ['data_hora', 'tipo', 'contato', 'situacao', 'base_legal', 'origem', 'evidencia', 'registrado_por']
  const lines = (data || []).map(r => [r.created_at, r.kind, r.contact_key, r.status === 'granted' ? 'autorizou' : 'pediu para não receber', r.basis, r.source, r.evidence, r.actor].map(csvCell).join(';'))
  return '﻿' + [head.join(';'), ...lines].join('\n')
}

// Pedido de acesso do titular (LGPD art. 18, II): tudo o que a conta guarda sobre o contato.
async function exportSubject(userId, { phone, email }) {
  const keys = keysOf({ phone, email })
  if (!keys.length) throw httpError(400, 'Informe um telefone ou e-mail válido.')
  const phoneK = keys.find(k => k.kind === 'phone')?.key
  const emailK = keys.find(k => k.kind === 'email')?.key
  const clientsQ = []
  if (phone) clientsQ.push(supabase.from('clients').select('*').eq('user_id', userId).eq('phone', String(phone).trim()))
  if (phoneK && phoneK !== String(phone).trim()) clientsQ.push(supabase.from('clients').select('*').eq('user_id', userId).eq('phone', phoneK))
  if (emailK) clientsQ.push(supabase.from('clients').select('*').eq('user_id', userId).ilike('email', emailK))
  const clients = []
  for (const q of clientsQ) { const { data } = await q; for (const c of data || []) if (!clients.some(x => x.id === c.id)) clients.push(c) }
  const phonesForChat = [...new Set([phone && String(phone).trim(), phoneK, ...clients.map(c => c.phone)].filter(Boolean))]
  const [{ data: conversations }, { data: messages }] = phonesForChat.length ? await Promise.all([
    supabase.from('conversations').select('id, contact_phone, contact_name, created_at, last_message_at').eq('user_id', userId).in('contact_phone', phonesForChat),
    supabase.from('messages').select('contact_phone, content, direction, type, created_at').eq('user_id', userId).in('contact_phone', phonesForChat).order('created_at').limit(10000),
  ]) : [{ data: [] }, { data: [] }]
  const consents = []
  for (const k of keys) {
    const { data } = await supabase.from('contact_consent_log').select('created_at, kind, contact_key, status, basis, source, evidence, actor').eq('user_id', userId).eq('kind', k.kind).eq('contact_key', k.key).order('created_at')
    consents.push(...(data || []))
  }
  return { generated_at: nowIso(), subject: { phone: phoneK || null, email: emailK || null }, clients, conversations: conversations || [], messages: messages || [], consents }
}

module.exports = {
  BASES, SOURCES, DEFAULT_FOOTER, DEFAULT_CONFIRM, SETTINGS_DEFAULTS, OPT_IN,
  contactKey, keysOf, decideRecipient, withFooter, cleanSettings,
  getSettings, saveSettings, record, stateFor, screen, canMarket, onInbound,
  forClient, summary, exportLogCsv, exportSubject, isMissing,
}
