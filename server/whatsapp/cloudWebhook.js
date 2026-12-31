// Recebimento do WhatsApp oficial (webhook da Meta, já com a assinatura conferida).
//   messages                        mensagens e recibos (enviado, entregue, lido, falhou)
//   smb_message_echoes              o que a pessoa mandou pelo celular (mesmo número no app e no CRM)
//   history / smb_app_state_sync    conversas antigas e nomes, logo depois de conectar o celular
//   message_template_status_update  modelo aprovado, recusado ou pausado
//   account_update                  número desligado do CRM
const { supabase, isConfigured } = require('../supabaseClient')
const { saveIncomingMessage, importHistory } = require('../inbox')
const { emitToUser } = require('../realtime')
const cloud = require('../whatsappCloudClient')
const media = require('../media')
const { fromStatus } = require('./cloudErrors')
const { reasonLabel } = require('./cloudTemplates')

const LABEL = { image: '📷 Imagem', audio: '🎵 Áudio', video: '🎬 Vídeo', document: '📄 Documento', sticker: '🎭 Sticker' }
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/amr': 'amr', 'video/mp4': 'mp4', 'video/3gpp': '3gp', 'application/pdf': 'pdf' }
const { digits, variants } = require('./phone')

// A Meta reenvia o mesmo aviso quando a resposta demora: cada mensagem entra uma vez só.
const seen = new Set()
async function isDuplicate(id) {
  if (!id) return false
  if (seen.has(id)) return true
  seen.add(id)
  if (seen.size > 5000) seen.delete(seen.values().next().value)
  if (!isConfigured) return false
  const { data } = await supabase.from('messages').select('id').eq('external_id', id).limit(1)
  return Boolean(data?.length)
}

// Mensagem da Meta → { text, kind, mediaId }. null = nada para mostrar (reação, aviso de sistema).
function parseMessage(m = {}) {
  const type = m.type || (m.text ? 'text' : '')
  if (type === 'text') return m.text?.body ? { text: m.text.body, kind: 'text' } : null
  if (type === 'button') return { text: m.button?.text || m.button?.payload || '', kind: 'text' }
  if (type === 'interactive') {
    const r = m.interactive?.button_reply || m.interactive?.list_reply
    return r?.title ? { text: r.title, kind: 'text' } : null
  }
  if (LABEL[type]) {
    const node = m[type] || {}
    return { text: node.caption || (type === 'document' && node.filename) || LABEL[type], kind: type === 'sticker' ? 'image' : type, mediaId: node.id || null, filename: node.filename || null }
  }
  if (type === 'location') {
    const l = m.location || {}
    return { text: ['📍 Localização', l.name, l.address, l.latitude != null ? `https://maps.google.com/?q=${l.latitude},${l.longitude}` : ''].filter(Boolean).join('\n'), kind: 'text' }
  }
  if (type === 'contacts') return { text: `👤 Contato: ${(m.contacts || []).map((c) => [c.name?.formatted_name, c.phones?.[0]?.phone].filter(Boolean).join(' ')).join(', ')}`, kind: 'text' }
  if (type === 'unsupported') return { text: 'Mensagem de um tipo que o WhatsApp não entrega aqui. Veja no celular.', kind: 'text' }
  return null
}

// Guarda o arquivo no bucket privado, no mesmo formato do WhatsApp por QR (server/media.js).
async function storeMedia(userId, buffer, mime, filename) {
  const base = String(mime).split(';')[0].trim().toLowerCase()
  const ext = (filename?.includes('.') ? filename.split('.').pop() : EXT[base] || base.split('/')[1] || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'bin'
  const path = `${userId}/cloud-${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`
  const { error } = await supabase.storage.from(media.BUCKET).upload(path, buffer, { contentType: base, upsert: false })
  if (error) throw new Error(error.message)
  return supabase.storage.from(media.BUCKET).getPublicUrl(path).data.publicUrl
}

async function fetchMedia(userId, parsed) {
  if (!parsed.mediaId || !isConfigured) return null
  try {
    const { buffer, mime } = await cloud.downloadMedia(userId, parsed.mediaId)
    return await storeMedia(userId, buffer, mime, parsed.filename)
  } catch (e) { console.warn('[wa-cloud] arquivo recebido não baixou:', e.message); return null }
}

// O cadastro pode ter o telefone com ou sem o 9: usa a conversa que já existe.
async function findConversation(userId, phone) {
  if (!isConfigured) return null
  const { data } = await supabase.from('conversations').select('id, contact_phone, contact_name').eq('user_id', userId).in('contact_phone', variants(phone)).order('last_message_at', { ascending: false }).limit(1)
  return data?.[0] || null
}
async function ensureConversation(userId, phone, name, at) {
  const found = await findConversation(userId, phone)
  if (found) return found
  const { data } = await supabase.from('conversations').upsert({ user_id: userId, contact_phone: phone, contact_name: name || phone, last_message_at: at, updated_at: at }, { onConflict: 'user_id,contact_phone' }).select('id, contact_phone, contact_name').single()
  return data
}

async function notify(userId, title, message, url = '/integrations') {
  if (!isConfigured) return
  const { data } = await supabase.from('notifications').insert({ user_id: userId, type: 'whatsapp', title, message }).select('id, created_at').maybeSingle()
  emitToUser(userId, 'notification', { id: data?.id, type: 'whatsapp', title, message, url, read: false, created_at: data?.created_at || new Date().toISOString() })
  try { await require('../pushSender').sendPush(userId, { title, body: message, url }) } catch { /* sem push */ }
}

/* ─── Mensagens recebidas ──────────────────────────────────────────────────── */
async function onMessage(userId, msg, names) {
  const parsed = parseMessage(msg)
  if (!parsed || !(parsed.text || parsed.mediaId)) return
  if (await isDuplicate(msg.id)) return
  const from = digits(msg.from)
  if (!from) {
    // Quem usa nome de usuário no WhatsApp pode chegar sem telefone. Sem número não dá para
    // abrir conversa nem responder daqui: avisa em vez de perder a mensagem.
    const who = names.get(msg.from_user_id) || 'Um contato'
    await notify(userId, 'Mensagem de contato sem telefone', `${who} escreveu no WhatsApp sem mostrar o número: "${parsed.text.slice(0, 200)}". Responda pelo celular.`, '/chat')
    return
  }
  const known = await findConversation(userId, from)
  const phone = known?.contact_phone || from
  const pushName = names.get(msg.from) || known?.contact_name || phone
  const jid = `${phone}@s.whatsapp.net`
  const mediaUrl = await fetchMedia(userId, parsed)
  await attachCampaign(userId, phone)
  await saveIncomingMessage({ userId, phone, name: pushName, text: parsed.text, channel: 'whatsapp', mediaUrl, type: parsed.kind, externalId: msg.id })
  emitToUser(userId, 'new_message', { jid, userId, message: { id: msg.id ?? null, fromMe: false, text: parsed.text, pushName, timestamp: msg.timestamp ? Number(msg.timestamp) : null } })
  // Atendimento humano → agentes → IA → funis: a mesma cadeia dos outros canais.
  const signed = mediaUrl ? await media.signMedia(mediaUrl, userId, 7 * 86400).catch(() => null) : null
  Promise.resolve(cloud.incoming({ jid, text: parsed.text, pushName, fromMe: false, userId, mediaUrl: signed, type: parsed.kind }))
    .catch((err) => console.error('[wa-cloud] IA/flowEngine:', err?.message ?? err))
}

// O contato respondeu a uma campanha: a mensagem da campanha entra na conversa (a IA e a equipe
// precisam saber do que ele está falando) e a campanha conta mais uma resposta.
async function attachCampaign(userId, phone) {
  if (!isConfigured) return
  try {
    const since = new Date(Date.now() - 7 * 86400_000).toISOString()
    const { data, error } = await supabase.from('campaign_messages').select('external_id, rendered, sent_at, contact_name, campaign_id, campaigns!inner(user_id, replied)')
      .in('phone', variants(phone)).eq('campaigns.user_id', userId).not('external_id', 'is', null).gte('sent_at', since).order('sent_at', { ascending: false }).limit(1)
    const sent = !error && data?.[0]
    if (!sent?.rendered) return
    const conv = await ensureConversation(userId, phone, sent.contact_name, sent.sent_at)
    // external_id é único no banco: a segunda resposta não duplica nem conta de novo.
    const { error: dup } = await supabase.from('messages').insert({
      user_id: userId, conversation_id: conv?.id, contact_phone: phone, content: sent.rendered, direction: 'outbound', type: 'text', status: 'read', read: true, external_id: sent.external_id, created_at: sent.sent_at,
    })
    if (!dup) await supabase.from('campaigns').update({ replied: (sent.campaigns?.replied || 0) + 1 }).eq('id', sent.campaign_id)
  } catch (e) { console.warn('[wa-cloud] resposta de campanha:', e?.message ?? e) }
}

/* ─── Recibos ──────────────────────────────────────────────────────────────── */
// Recibo atrasado não volta o estado (chegar "entregue" depois de "lido").
const BEFORE = { sent: ['sending'], delivered: ['sending', 'sent'], read: ['sending', 'sent', 'delivered'], failed: ['sending', 'sent', 'delivered'] }

async function onStatus(userId, st, retry = true) {
  const before = BEFORE[st.status]
  if (!before || !st.id || !isConfigured) return
  const why = st.status === 'failed' ? fromStatus(st.errors?.[0]) : null
  const { data } = await supabase.from('messages').update({ status: st.status }).eq('external_id', st.id).eq('user_id', userId).in('status', before).select('id, contact_phone')
  const inCampaign = await campaignStatus(userId, st, before, why)
  if (!data?.length && !inCampaign && retry) {
    // O recibo pode chegar antes de o envio terminar de gravar o id da mensagem.
    setTimeout(() => onStatus(userId, st, false).catch(() => {}), 5000).unref?.()
    return
  }
  if (why) {
    console.warn(`[wa-cloud] mensagem não entregue: ${why.message}`)
    if (data?.length) emitToUser(userId, 'message_failed', { id: data[0].id, phone: data[0].contact_phone, reason: why.message, code: why.code })
  }
}

const recount = new Map() // campanha → timer (soma uma vez por leva de recibos)
async function campaignStatus(userId, st, before, why) {
  const { data, error } = await supabase.from('campaign_messages')
    .update({ status: st.status, ...(why ? { error: why.message } : {}) }).eq('external_id', st.id).in('status', before).select('campaign_id')
  if (error || !data?.length) return false
  const id = data[0].campaign_id
  if (!recount.has(id)) {
    const t = setTimeout(() => { recount.delete(id); countCampaign(id).catch(() => {}) }, 4000)
    t.unref?.()
    recount.set(id, t)
  }
  return true
}
async function countCampaign(id) {
  const count = async (list) => (await supabase.from('campaign_messages').select('id', { count: 'exact', head: true }).eq('campaign_id', id).in('status', list)).count || 0
  const [delivered, read] = [await count(['delivered', 'read']), await count(['read'])]
  await supabase.from('campaigns').update({ delivered, read }).eq('id', id)
}

/* ─── Mesmo número no celular e no CRM ─────────────────────────────────────── */
async function onEcho(userId, m) {
  const to = digits(m.to)
  const parsed = parseMessage(m)
  if (!to || !parsed || await isDuplicate(m.id)) return
  const mediaUrl = await fetchMedia(userId, parsed)
  const at = m.timestamp ? new Date(Number(m.timestamp) * 1000).toISOString() : new Date().toISOString()
  let phone = to
  if (isConfigured) {
    const conv = await ensureConversation(userId, to, null, at)
    phone = conv?.contact_phone || to
    if (conv) await supabase.from('conversations').update({ last_message: parsed.text, last_message_at: at, updated_at: at }).eq('id', conv.id)
    await supabase.from('messages').insert({ user_id: userId, conversation_id: conv?.id, contact_phone: phone, content: parsed.text, direction: 'outbound', type: mediaUrl ? parsed.kind : 'text', media_url: mediaUrl, external_id: m.id, status: 'sent', read: true, created_at: at })
  }
  const jid = `${phone}@s.whatsapp.net`
  emitToUser(userId, 'new_message', { jid, userId, message: { id: m.id, fromMe: true, echo: true, text: parsed.text, timestamp: m.timestamp ? Number(m.timestamp) : null } })
  // Você respondeu pelo celular: a IA sai dessa conversa.
  await require('../handoff').onFromMe({ userId, jid, text: parsed.text }, { own: digits(cloud.entryFor(userId)?.displayNumber) })
}

// Conversas antigas da Meta → mesmo formato do histórico do QR (sem IA, funis nem avisos).
function historyMessages(history, ownNumber) {
  const out = []
  for (const h of history || []) for (const th of h.threads || []) {
    const phone = digits(th.id || th.context?.wa_id)
    if (!phone) continue
    for (const m of th.messages || []) {
      const parsed = m.type === 'media_placeholder' ? { text: '📎 Arquivo antigo (veja no celular)', kind: 'text' } : parseMessage(m)
      if (!parsed?.text) continue
      out.push({ id: m.id, jid: phone, fromMe: digits(m.from) === ownNumber, text: parsed.text, messageType: 'text', timestamp: Number(m.timestamp) })
    }
  }
  return out
}

async function onHistory(userId, value) {
  const refused = (value.history || []).flatMap((h) => h.errors || [])[0]
  if (refused) {
    if (refused.code === 2593109) await notify(userId, 'WhatsApp conectado sem as conversas antigas', 'Ao conectar, o compartilhamento do histórico ficou desligado no celular. As conversas novas chegam normalmente.', '/chat')
    return
  }
  const messages = historyMessages(value.history, digits(value.metadata?.display_phone_number))
  if (!messages.length) return
  const r = await importHistory({ userId, messages, idPrefix: 'wah-' }) // não é "wamid": mensagem antiga não abre a janela de 24 h
  console.log(`[wa-cloud] histórico: ${r.messages} mensagens em ${r.conversations} conversas`)
  emitToUser(userId, 'history_synced', r)
}

async function onContacts(userId, list) {
  if (!isConfigured) return
  for (const c of list || []) {
    const phone = digits(c.contact?.phone_number), name = String(c.contact?.full_name || c.contact?.first_name || '').trim()
    if (c.type !== 'contact' || c.action === 'remove' || !phone || !name) continue
    // Só completa conversa que ainda está sem nome: não mexe no que a equipe escreveu.
    await supabase.from('conversations').update({ contact_name: name.slice(0, 120) }).eq('user_id', userId).eq('contact_phone', phone).eq('contact_name', phone)
  }
}

/* ─── Modelos e conta ──────────────────────────────────────────────────────── */
async function onTemplateStatus(userIds, v) {
  const event = String(v.event || '').toUpperCase(), name = v.message_template_name
  const reason = v.rejection_info?.reason || reasonLabel(v.reason)
  const text = {
    APPROVED: ['Modelo aprovado pela Meta', `"${name}" já pode ser usado em campanhas e no Chat.`],
    REJECTED: ['Modelo recusado pela Meta', `"${name}" foi recusado${reason ? `: ${reason}` : ''}. Ajuste o texto e envie de novo com outro nome.`],
    PAUSED: ['Modelo pausado pela Meta', `"${name}" recebeu muitos bloqueios ou denúncias e está pausado.`],
    DISABLED: ['Modelo desativado pela Meta', `"${name}" não pode mais ser usado. Crie outro.`],
  }[event]
  for (const u of userIds) {
    cloud.forgetTemplates(u)
    emitToUser(u, 'wa_templates_changed', { name, status: event })
    if (text) await notify(u, text[0], text[1], '/templates?aba=oficial')
  }
}

async function onAccount(entryId, v) {
  const waba = v.waba_info?.waba_id || entryId
  const event = String(v.event || '').toUpperCase()
  if (!isConfigured) return
  const { data } = await supabase.from('integrations').select('user_id, config, status').eq('type', 'whatsapp_cloud').eq('config->>waba_id', String(waba))
  for (const row of data || []) {
    if (['PARTNER_REMOVED', 'ACCOUNT_OFFBOARDED', 'ACCOUNT_DELETED'].includes(event) && row.status === 'connected') {
      cloud.unregisterFor(row.user_id)
      await supabase.from('integrations').update({ status: 'disconnected' }).eq('user_id', row.user_id).eq('type', 'whatsapp_cloud')
      const idle = v.disconnection_info?.reason === 'PRIMARY_INACTIVITY'
      await notify(row.user_id, 'WhatsApp oficial desconectado', idle ? 'O aplicativo do WhatsApp ficou cerca de 14 dias sem ser aberto no celular e a Meta desligou o CRM. Conecte de novo em Integrações.' : 'O número foi desligado do CRM na Meta ou no celular. Conecte de novo em Integrações.')
    } else if (event === 'ACCOUNT_RECONNECTED' && row.status !== 'connected' && cloud.registerRow(row)) {
      await supabase.from('integrations').update({ status: 'connected' }).eq('user_id', row.user_id).eq('type', 'whatsapp_cloud')
      cloud.emitIntegrationConnected(row.user_id)
    }
  }
}

/* ─── Entrada ──────────────────────────────────────────────────────────────── */
const guard = async (what, fn) => { try { await fn() } catch (e) { console.error(`[wa-cloud] ${what}:`, e?.message ?? e) } }

async function handle(body) {
  if (body?.object !== 'whatsapp_business_account') return
  for (const entry of body.entry || []) for (const change of entry.changes || []) {
    const value = change.value || {}, field = change.field
    if (field === 'message_template_status_update') { await guard('modelo', () => onTemplateStatus(cloud.ownersOfWaba(entry.id), value)); continue }
    if (field === 'account_update') { await guard('conta', () => onAccount(entry.id, value)); continue }

    const userId = cloud.ownerOfPhoneId(value.metadata?.phone_number_id)
    if (!userId) {
      // Número que nenhuma conta conectou: não mostra, não grava, não roda IA.
      if (value.messages?.length) console.warn(`[wa-cloud] mensagem de número não registrado (phone_number_id=${value.metadata?.phone_number_id}) — descartada`)
      continue
    }
    if (field === 'messages') {
      const names = new Map()
      for (const c of value.contacts || []) for (const k of [c.wa_id, c.user_id]) if (k && (c.profile?.name || c.profile?.username)) names.set(k, c.profile.name || c.profile.username)
      for (const m of value.messages || []) await guard('mensagem', () => onMessage(userId, m, names))
      for (const s of value.statuses || []) await guard('recibo', () => onStatus(userId, s))
    } else if (field === 'smb_message_echoes') {
      for (const m of value.message_echoes || []) await guard('celular', () => onEcho(userId, m))
    } else if (field === 'history') await guard('histórico', () => onHistory(userId, value))
    else if (field === 'smb_app_state_sync') await guard('contatos', () => onContacts(userId, value.state_sync))
  }
}

module.exports = { handle, parseMessage, historyMessages, storeMedia, notify, _reset: () => seen.clear() }
