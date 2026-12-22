// Troca de número do WhatsApp: quando a conta conecta um número DIFERENTE do anterior, as
// conversas do número anterior saem do Chat (ficam guardadas em conversations.wa_line).
// Se o número antigo for conectado de novo, as conversas dele voltam e as do outro saem.
// O número conectado fica em integrations (type 'whatsapp_line'), sem tabela nova.
// Requer supabase/wa_line.sql; sem a coluna, nada muda e a troca é refeita depois de rodar.
const { supabase, isConfigured } = require('./supabaseClient')

const TYPE = 'whatsapp_line'
const digits = (v) => String(v || '').split('@')[0].split(':')[0].replace(/\D/g, '')
// Conversas do WhatsApp têm só o número; Telegram/Meta/Instagram vêm com prefixo ("tg/…").
const onlyWhatsApp = (q) => q.not('contact_phone', 'like', '%/%')

async function onConnected({ userId, phone }, deps = {}) {
  const db = deps.supabase || supabase
  const now = digits(phone)
  if (!userId || !now || (!deps.supabase && !isConfigured)) return null
  const { data } = await db.from('integrations').select('config').eq('user_id', userId).eq('type', TYPE).maybeSingle()
  const before = digits(data?.config?.phone)
  if (before === now) return { changed: false, phone: now }

  if (before) {
    // 1) As conversas que estão no Chat são do número anterior: saem do Chat.
    const hide = await onlyWhatsApp(db.from('conversations').update({ wa_line: before }).eq('user_id', userId).is('wa_line', null))
    if (hide.error) {
      // Sem a coluna (migração não rodada): não grava o número novo, para refazer a troca depois.
      console.warn('[whatsapp] troca de número sem efeito (rode supabase/wa_line.sql):', hide.error.message)
      return { changed: false, error: hide.error.message }
    }
    // 2) Voltou um número usado antes: as conversas dele reaparecem.
    await db.from('conversations').update({ wa_line: null }).eq('user_id', userId).eq('wa_line', now)
    console.log(`[whatsapp] conta ${String(userId).slice(0, 8)} trocou de número (…${before.slice(-4)} → …${now.slice(-4)}): conversas do anterior saíram do Chat`)
  }
  const { error } = await db.from('integrations')
    .upsert({ user_id: userId, type: TYPE, status: 'active', config: { phone: now, since: new Date().toISOString(), previous: before || null } }, { onConflict: 'user_id,type' })
  if (error) console.warn('[whatsapp] não guardou o número conectado:', error.message)
  return { changed: Boolean(before), before: before || null, phone: now }
}

// Mensagem nova (ou histórico do pareamento) de um contato que estava escondido: ele falou com o
// número atual, então a conversa volta para o Chat. Melhor esforço: sem a coluna, não faz nada.
async function revive({ userId, phones }, deps = {}) {
  const db = deps.supabase || supabase
  const list = [...new Set((phones || []).map(String).filter((p) => p && !p.includes('/')))]
  if (!userId || !list.length || (!deps.supabase && !isConfigured)) return
  try {
    await db.from('conversations').update({ wa_line: null }).eq('user_id', userId).in('contact_phone', list).not('wa_line', 'is', null)
  } catch { /* sem a coluna */ }
}

module.exports = { onConnected, revive, TYPE }
