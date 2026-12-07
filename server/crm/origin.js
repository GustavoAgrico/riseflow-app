// Origem do lead (clients.source): todo lead novo nasce com origem, e os antigos sem
// origem podem ser preenchidos pela conversa. Alimenta Relatórios → Crescimento.
//
// Valores gravados: 'whatsapp' | 'instagram' | 'facebook' | 'telegram' (o contato chamou
// por esse canal), 'manual' (cadastrado à mão), 'planilha <arquivo>' / 'contatos do whatsapp'
// (importação) e os que outras partes já gravam (google_maps, cnpj, lista, meta_lead_ad…).
const { supabase } = require('../supabaseClient')
const { phoneKey } = require('./core')

const CHANNELS = ['whatsapp', 'instagram', 'facebook', 'telegram']
const blank = (v) => v == null || String(v).trim() === ''

// "WhatsApp" / "wa" / "ig" / "Messenger" → canal padronizado (ou null).
function normChannel(v) {
  const s = String(v || '').trim().toLowerCase()
  if (!s) return null
  if (s === 'wa' || s.includes('whatsapp')) return 'whatsapp'
  if (s === 'ig' || s.includes('instagram')) return 'instagram'
  if (s === 'fb' || s.includes('facebook') || s.includes('messenger')) return 'facebook'
  if (s === 'tg' || s.includes('telegram')) return 'telegram'
  return null
}

// Canal pelo identificador do contato: ig/…, fb/…, tg/… ou número (WhatsApp).
function channelOfPhone(phone) {
  const s = String(phone || '').trim().toLowerCase()
  if (!s) return null
  if (s.startsWith('ig/')) return 'instagram'
  if (s.startsWith('fb/')) return 'facebook'
  if (s.startsWith('tg/')) return 'telegram'
  return s.replace(/\D/g, '').length >= 8 ? 'whatsapp' : null
}

// Completa a origem de um lead novo. Quem já mandou `source` manda.
//   mode 'manual'  → cadastro feito por alguém na tela (CRM, Clientes, Agenda…)
//   mode 'contact' → criado a partir de uma conversa: canal do contato, senão 'manual'
function withOrigin(row = {}, mode = 'manual') {
  if (!blank(row.source)) return row
  if (mode === 'contact') {
    const ch = normChannel(row.channel) || channelOfPhone(row.phone)
    return { ...row, source: ch || 'manual' }
  }
  return { ...row, source: 'manual' }
}

// Para os antigos sem origem: só preenche quando há evidência (canal gravado, prefixo do
// contato ou conversa com esse telefone). Sem evidência, fica como está.
function planBackfill(rows = [], conversationKeys = new Set()) {
  const plan = new Map() // source → [ids]
  let unknown = 0
  for (const r of rows) {
    if (!blank(r.source)) continue
    const prefix = /^(ig|fb|tg)\//i.test(String(r.phone || '')) ? channelOfPhone(r.phone) : null
    const k = phoneKey(r.phone)
    const src = prefix || normChannel(r.channel) || (k && conversationKeys.has(k) ? 'whatsapp' : null)
    if (!src) { unknown++; continue }
    if (!plan.has(src)) plan.set(src, [])
    plan.get(src).push(r.id)
  }
  const byChannel = Object.fromEntries([...plan.entries()].map(([s, ids]) => [s, ids.length]))
  const total = [...plan.values()].reduce((a, ids) => a + ids.length, 0)
  return { plan, byChannel, total, unknown }
}

async function loadPlan(userId, db = supabase) {
  const { data: rows, error } = await db.from('clients').select('id, source, channel, phone').eq('user_id', userId).or('source.is.null,source.eq.').limit(20000)
  if (error) throw error
  const keys = new Set()
  if ((rows || []).length) {
    const { data: convs } = await db.from('conversations').select('contact_phone').eq('user_id', userId).limit(20000)
    for (const c of convs || []) { const k = phoneKey(c.contact_phone); if (k) keys.add(k) }
  }
  return planBackfill(rows || [], keys)
}

async function previewBackfill(userId, db = supabase) {
  const { byChannel, total, unknown } = await loadPlan(userId, db)
  return { total, unknown, byChannel }
}

async function applyBackfill(userId, db = supabase) {
  const { plan, unknown } = await loadPlan(userId, db)
  let updated = 0
  for (const [source, ids] of plan) {
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200)
      // .or(...) de novo: não sobrescreve se alguém preencheu a origem nesse meio-tempo.
      const { error } = await db.from('clients').update({ source }).eq('user_id', userId).in('id', chunk).or('source.is.null,source.eq.')
      if (error) throw error
      updated += chunk.length
    }
  }
  return { updated, unknown }
}

module.exports = { CHANNELS, normChannel, channelOfPhone, withOrigin, planBackfill, previewBackfill, applyBackfill }
