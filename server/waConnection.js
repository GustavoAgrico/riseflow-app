// Estado do WhatsApp (QR/código): atualiza a integração e avisa a pessoa quando a conexão
// precisa dela. Quedas curtas voltam sozinhas no servidor do WhatsApp e não geram aviso.
const { supabase, isConfigured } = require('./supabaseClient')

const ALERTS = {
  logged_out: { title: 'WhatsApp desconectado', message: 'O aparelho foi removido no seu celular. Conecte de novo em Integrações para voltar a receber mensagens.' },
  blocked: { title: 'WhatsApp recusou a conexão', message: 'O WhatsApp restringiu este número. Abra o WhatsApp no celular para ver o aviso e só depois conecte de novo.' },
  offline: { title: 'WhatsApp fora do ar há 3 minutos', message: 'Estamos tentando reconectar sozinhos. Você não precisa ler o QR de novo. Confira se o celular está com internet.' },
}
const lastAlert = new Map() // `${userId}:${reason}` → quando (no máx. 1 por hora)

async function onUpdate({ userId, state, reason }, deps = {}) {
  if (!userId || !isConfigured) return null
  const db = deps.supabase || supabase
  if (state === 'open' || reason === 'logged_out' || reason === 'blocked') {
    const { error } = await db.from('integrations').update({ status: state === 'open' ? 'connected' : 'disconnected' }).eq('user_id', userId).eq('type', 'whatsapp')
    if (error) console.warn('[whatsapp] status da integração:', error.message)
  }
  const alert = state === 'open' ? null : ALERTS[reason]
  if (!alert) return null
  const key = `${userId}:${reason}`
  if (Date.now() - (lastAlert.get(key) || 0) < 3_600_000) return null
  lastAlert.set(key, Date.now())
  const url = '/integrations'
  const { data } = await db.from('notifications').insert({ user_id: userId, type: 'whatsapp', ...alert }).select('id, created_at').maybeSingle()
  try { require('./realtime').emitToUser(userId, 'notification', { id: data?.id, type: 'whatsapp', ...alert, created_at: data?.created_at || new Date().toISOString(), read: false, url }) } catch { /* sem socket */ }
  try { await (deps.sendPush || require('./pushSender').sendPush)(userId, { title: alert.title, body: alert.message, url }) } catch { /* sem push */ }
  return alert
}

module.exports = { onUpdate, ALERTS }
