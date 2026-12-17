// Limite de mensagens do plano, contado no SERVIDOR. Antes só a tela conferia e somava: quem
// chamasse a API direto mandava sem limite, e dava para zerar o contador.
const { supabase, isConfigured } = require('./supabaseClient')

const TRIAL_DAYS = 2
const LIMIT_MESSAGE = 'Limite de mensagens do plano atingido. Veja os planos para continuar enviando.'

function allowed(row, now = Date.now()) {
  if (!row || row.messages_limit === -1) return true
  if (row.plan === 'free' && row.created_at && now > new Date(row.created_at).getTime() + TRIAL_DAYS * 86_400_000) return false
  return (row.messages_sent ?? 0) < row.messages_limit
}

async function canSend(userId) {
  if (!isConfigured || !userId) return true
  const { data, error } = await supabase.from('usage').select('messages_sent, messages_limit, plan, created_at').eq('user_id', userId).maybeSingle()
  if (error) { console.warn('[usage] leitura falhou:', error.message); return true } // banco fora não trava o atendimento
  return allowed(data)
}

async function increment(userId) {
  if (!isConfigured || !userId) return
  try {
    const { data } = await supabase.from('usage').select('messages_sent').eq('user_id', userId).maybeSingle()
    if (data) await supabase.from('usage').update({ messages_sent: (data.messages_sent ?? 0) + 1 }).eq('user_id', userId)
  } catch (e) { console.warn('[usage] soma falhou:', e?.message ?? e) }
}

// Envolve um envio feito pela pessoa: confere antes, soma só se saiu.
async function metered(userId, send) {
  if (!(await canSend(userId))) throw Object.assign(new Error(LIMIT_MESSAGE), { status: 402, code: 'PLAN_LIMIT' })
  const out = await send()
  await increment(userId)
  return out
}

module.exports = { allowed, canSend, increment, metered, LIMIT_MESSAGE }
