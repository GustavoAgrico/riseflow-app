// Reunião remarcada (pela Agenda ou pela API): avisa o cliente no WhatsApp com o novo horário.
// Fala em nome da empresa, com o nome da assistente do Agente de Agendamento, e zera o
// lembrete/confirmação para o lembrete da véspera sair de novo no dia certo.
const { supabase } = require('../supabaseClient')
const slots = require('./slots')

const digits = s => String(s || '').replace(/\D/g, '')
const hhmm = t => (t ? String(t).slice(0, 5) : null)

// A data ou a hora mudou (e a reunião segue de pé)?
function changed(before, after) {
  if (!before || !after) return false
  if (/cancel/i.test(String(after.status || ''))) return false
  return before.date !== after.date || hhmm(before.time) !== hhmm(after.time)
}

function spoken(date, time) {
  const label = time ? slots.labelOf(date, hhmm(time)) : slots.labelOf(date, '00:00').split(' às ')[0]
  return label.replace(/ às (\d{2}):00$/, ' às $1h').replace(/ às (\d{2}):(\d{2})$/, ' às $1h$2')
}

function message(before, after, config = {}) {
  const first = String(after.client_name || '').trim().split(/\s+/)[0]
  const who = config.assistant_name && config.business_name ? `Aqui é a ${config.assistant_name}, da ${config.business_name}. `
    : config.business_name ? `Aqui é da ${config.business_name}. ` : ''
  const what = after.service ? `sua ${after.service.charAt(0).toLowerCase()}${after.service.slice(1)}` : 'nossa reunião'
  const link = (String(after.location || '').match(/https?:\/\/\S+/) || [])[0]
  return `Oi${first ? `, ${first}` : ''}! ${who}Passando para avisar que ${what} mudou de ${spoken(before.date, before.time)} para *${spoken(after.date, after.time)}*. ` +
    (link ? `O link da videochamada continua o mesmo: ${link}\n\n` : '') +
    'Se esse novo horário não ficar bom pra você, é só me responder aqui que a gente acerta outro. 😊'
}

function meetMessage(m, link, config = {}) {
  const first = String(m.client_name || '').trim().split(/\s+/)[0]
  const sign = config.assistant_name && config.business_name ? ` (${config.assistant_name}, da ${config.business_name})` : ''
  const what = m.service ? `da ${m.service.charAt(0).toLowerCase()}${m.service.slice(1)}` : 'da nossa reunião'
  return `Prontinho${first ? `, ${first}` : ''}! Aqui está o link da videochamada ${what}, ${spoken(m.date, m.time)}:\n${link}\n\n` +
    `É só clicar no horário marcado, pelo celular ou computador. Até lá! 😊${sign}`
}

async function phoneOf(userId, m, db) {
  if (digits(m.contact_phone).length >= 10) return digits(m.contact_phone)
  if (!m.client_id) return null
  const { data } = await db.from('clients').select('phone').eq('id', m.client_id).eq('user_id', userId).maybeSingle()
  return digits(data?.phone).length >= 10 ? digits(data.phone) : null
}

async function canSend(userId, phone, db, deps) {
  const optedOut = deps.optedOut || (async (u, p) => {
    try {
      const consent = require('../lgpd/consent')
      const state = await consent.stateFor(u, [{ phone: p }], db, { tags: false })
      return !consent.decideRecipient({ phone: p }, { ...state, strict: false }).ok
    } catch { return false }
  })
  return !(await optedOut(userId, phone))
}

async function configOf(userId, db, deps) {
  if (deps.config !== undefined) return deps.config
  const { data } = await db.from('scheduling_agent').select('business_name, assistant_name').eq('user_id', userId).maybeSingle()
  return data || {}
}

function cancelMessage(m, config = {}) {
  const first = String(m.client_name || '').trim().split(/\s+/)[0]
  const who = config.assistant_name && config.business_name ? `Aqui é a ${config.assistant_name}, da ${config.business_name}. `
    : config.business_name ? `Aqui é da ${config.business_name}. ` : ''
  const what = m.service ? `a sua ${m.service.charAt(0).toLowerCase()}${m.service.slice(1)}` : 'a nossa reunião'
  return `Oi${first ? `, ${first}` : ''}! ${who}Infelizmente precisamos cancelar ${what} de ${spoken(m.date, m.time)}. Desculpa pelo transtorno! ` +
    'Se quiser marcar um novo horário, é só me responder aqui que eu te mostro as opções. 😊'
}

const isCancelled = m => /cancel/i.test(String(m?.status || ''))
const todayBrt = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10)

// Reunião cancelada ou apagada (estava de pé e ainda não passou): avisa o cliente.
async function notifyCancel(userId, m, deps = {}) {
  const db = deps.db || supabase
  if (!m || isCancelled(m)) return { notified: false, reason: 'já estava cancelada' }
  if (m.source === 'teste') return { notified: false, reason: 'reunião de teste' }
  if (String(m.date) < (deps.today || todayBrt())) return { notified: false, reason: 'reunião já passou' }
  const phone = await phoneOf(userId, m, db)
  if (!phone) return { notified: false, reason: 'cliente sem WhatsApp na reunião' }
  if (!(await canSend(userId, phone, db, deps))) return { notified: false, reason: 'cliente pediu para não receber mensagens' }
  const send = deps.sendText || ((...a) => require('../flowEngine').sendText(...a))
  try {
    await send({ jid: phone, userId, pushName: m.client_name, contact: { name: m.client_name } }, cancelMessage(m, await configOf(userId, db, deps)))
    console.log(`[agendamento] cancelamento avisado a ${phone.slice(-4)}`)
    return { notified: true }
  } catch (e) {
    console.warn('[agendamento] aviso de cancelamento falhou:', e?.message || e)
    return { notified: false, reason: 'o WhatsApp não enviou (está conectado?)' }
  }
}

// Link do Meet criado: manda para o cliente. Devolve { notified, reason }.
async function notifyMeetLink(userId, m, link, deps = {}) {
  const db = deps.db || supabase
  if (m.source === 'teste' || /cancel/i.test(String(m.status || ''))) return { notified: false, reason: 'teste ou cancelada' }
  const phone = await phoneOf(userId, m, db)
  if (!phone) return { notified: false, reason: 'cliente sem WhatsApp na reunião' }
  if (!(await canSend(userId, phone, db, deps))) return { notified: false, reason: 'cliente pediu para não receber mensagens' }
  const send = deps.sendText || ((...a) => require('../flowEngine').sendText(...a))
  try {
    await send({ jid: phone, userId, pushName: m.client_name, contact: { name: m.client_name } }, meetMessage(m, link, await configOf(userId, db, deps)))
    console.log(`[agendamento] link do Meet enviado a ${phone.slice(-4)}`)
    return { notified: true }
  } catch (e) {
    console.warn('[agendamento] envio do link do Meet falhou:', e?.message || e)
    return { notified: false, reason: 'o WhatsApp não enviou' }
  }
}

// Devolve { notified, reason }. deps: { db, sendText, config, optedOut(userId, phone) }
async function notifyReschedule(userId, before, after, deps = {}) {
  const db = deps.db || supabase
  if (!changed(before, after)) return { notified: false, reason: 'sem mudança de horário' }
  if (after.source === 'teste') return { notified: false, reason: 'reunião de teste' }
  // O lembrete da véspera passa a valer para o novo dia; a confirmação antiga não vale mais.
  await db.from('meetings').update({ reminder_sent_at: null, confirmed_at: null }).eq('id', after.id).eq('user_id', userId)
  const phone = await phoneOf(userId, after, db)
  if (!phone) return { notified: false, reason: 'cliente sem WhatsApp na reunião' }
  const optedOut = deps.optedOut || (async (u, p) => {
    try {
      const consent = require('../lgpd/consent')
      const state = await consent.stateFor(u, [{ phone: p }], db, { tags: false })
      return !consent.decideRecipient({ phone: p }, { ...state, strict: false }).ok
    } catch { return false }
  })
  if (await optedOut(userId, phone)) return { notified: false, reason: 'cliente pediu para não receber mensagens' }
  let config = deps.config
  if (config === undefined) {
    const { data } = await db.from('scheduling_agent').select('business_name, assistant_name').eq('user_id', userId).maybeSingle()
    config = data || {}
  }
  const send = deps.sendText || ((...a) => require('../flowEngine').sendText(...a))
  try {
    await send({ jid: phone, userId, pushName: after.client_name, contact: { name: after.client_name } }, message(before, after, config))
    console.log(`[agendamento] remarcação avisada a ${phone.slice(-4)}`)
    return { notified: true }
  } catch (e) {
    console.warn('[agendamento] aviso de remarcação falhou:', e?.message || e)
    return { notified: false, reason: 'o WhatsApp não enviou (está conectado?)' }
  }
}

module.exports = { notifyReschedule, notifyMeetLink, notifyCancel, message, meetMessage, cancelMessage, changed, spoken }
