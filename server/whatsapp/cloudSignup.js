// Conexão do WhatsApp oficial: gravação, assinatura dos avisos e o fluxo "mesmo número no
// celular e no CRM" (Embedded Signup da Meta).
//
// Esse fluxo só aparece quando WHATSAPP_CONFIG_ID existe no servidor. Ele depende de a Meta
// aprovar o app do RiseFlow como Tech Provider (empresa verificada + análise do app).
const crypto = require('crypto')
const { supabase, isConfigured } = require('../supabaseClient')
const { encryptSecret } = require('../secretCrypto')
const cloud = require('../whatsappCloudClient')
const { qrState, forgetQr, digits } = require('./send')

const appId = () => process.env.WHATSAPP_APP_ID || process.env.META_APP_ID || ''
const appSecret = () => process.env.WHATSAPP_APP_SECRET || process.env.META_APP_SECRET || ''
const configId = () => process.env.WHATSAPP_CONFIG_ID || ''
const signupConfig = () => (configId() && appId() && appSecret() ? { appId: appId(), configId: configId() } : null)
const fail = (message, status = 400) => Object.assign(new Error(message), { status })

// A que app o token pertence e quais contas ele alcança (melhor esforço).
async function inspect(token) {
  if (!appId() || !appSecret()) return null
  try {
    const { data } = await cloud.graph('get', 'debug_token', { params: { input_token: token, access_token: `${appId()}|${appSecret()}` } })
    const wabas = (data?.granular_scopes || []).filter((s) => s.scope === 'whatsapp_business_management').flatMap((s) => s.target_ids || [])
    return { ours: String(data?.app_id) === appId(), wabas: wabas.map(String), expiresAt: data?.expires_at ? new Date(data.expires_at * 1000) : null }
  } catch { return null } // token de outro app: a Meta recusa a consulta
}

async function findWaba(phoneNumberId, token, info) {
  if (info?.wabas.length === 1) return info.wabas[0]
  try {
    const d = await cloud.graph('get', phoneNumberId, { token, params: { fields: 'health_status' } })
    return d.health_status?.entities?.find((e) => e.entity_type === 'WABA')?.id || null
  } catch { return null }
}

async function phonesOf(wabaId, token) {
  const d = await cloud.graph('get', `${wabaId}/phone_numbers`, { token, params: { fields: 'id,display_phone_number,verified_name', limit: 100 } })
  return d.data || []
}

// Sem esta assinatura a Meta não manda nenhum aviso deste número para o CRM.
const subscribe = (wabaId, token) => cloud.graph('post', `${wabaId}/subscribed_apps`, { token })

async function save({ userId, phoneNumberId, token, wabaId, info, coexist = false, extra = {} }) {
  const owner = cloud.ownerOfPhoneId(phoneNumberId)
  if (owner && owner !== String(userId)) throw fail('Este número já está conectado em outra conta do RiseFlow. Desconecte lá primeiro.', 409)
  const { error } = await supabase.from('integrations').upsert({
    user_id: userId, type: 'whatsapp_cloud', status: 'connected', connected_at: new Date().toISOString(),
    config: { phone_number_id: String(phoneNumberId), token: encryptSecret(token), waba_id: wabaId || null, display_number: info.displayNumber, verified_name: info.verifiedName, coexist, ...extra },
  }, { onConflict: 'user_id,type' })
  if (error) throw error
  cloud.registerNumber({ userId, phoneNumberId, token, wabaId, displayNumber: info.displayNumber, coexist })

  // O mesmo número também está no QR? Cada mensagem chegaria duas vezes e a IA responderia em
  // dobro: o oficial assume e o QR sai.
  const phone = digits(info.displayNumber)
  const qr = await qrState(userId)
  if (qr.connected && qr.phone === phone) await leaveQr(userId)
  // Sem QR, o oficial é o número da conta: conversas do número anterior saem do Chat.
  if (!qr.connected || qr.phone === phone) await require('../waLine').onConnected({ userId, phone }).catch(() => {})
  cloud.emitIntegrationConnected(userId)
}

async function leaveQr(userId) {
  try {
    await require('../baileysClient').baileys.post('/logout', { userId }, { timeout: 15_000 })
    await supabase.from('integrations').update({ status: 'disconnected' }).eq('user_id', userId).eq('type', 'whatsapp')
  } catch (e) { console.warn('[wa-cloud] QR do mesmo número não saiu:', e?.message ?? e) }
  forgetQr(userId)
}

/** Conexão manual: ID do número + token criados no painel da Meta. */
async function connectManual({ userId, phoneNumberId, token, wabaId }) {
  if (!/^\d{5,25}$/.test(phoneNumberId)) throw fail('O ID do número tem só números. Ele não é o telefone: copie "Identificação do número de telefone" no painel da Meta.')
  if (wabaId && !/^\d{5,25}$/.test(wabaId)) throw fail('O ID da conta do WhatsApp (WABA) tem só números.')
  const info = await cloud.verifyCredentials({ phoneNumberId, token })
  const about = await inspect(token)
  const waba = wabaId || await findWaba(phoneNumberId, token, about)
  const warnings = []
  if (waba) {
    const phones = await phonesOf(waba, token).catch(() => null)
    if (wabaId && phones && !phones.some((p) => String(p.id) === phoneNumberId)) throw fail('Este número não pertence à conta do WhatsApp (WABA) informada.')
    await subscribe(waba, token).catch((e) => warnings.push(`Os avisos da Meta não foram ligados: ${e.message}`))
  } else warnings.push('Não achei o ID da conta do WhatsApp (WABA). Sem ele, os modelos aprovados não aparecem: preencha o campo e conecte de novo.')
  if (about && !about.ours) warnings.push('O token é de outro app da Meta. O envio funciona, mas as mensagens recebidas não chegam aqui.')
  if (about?.expiresAt && about.expiresAt - Date.now() < 7 * 86400_000) warnings.push(`O token vence em ${about.expiresAt.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}. Para não cair, crie um token permanente (usuário do sistema).`)
  await save({ userId, phoneNumberId, token, wabaId: waba, info })
  return { ...info, wabaId: waba, warnings }
}

/** Fim do fluxo da Meta: troca o código pelo token e liga o número. */
async function finishSignup({ userId, code, phoneNumberId, wabaId, coexist }) {
  if (!signupConfig()) throw fail('A conexão pelo celular ainda não está liberada.', 503)
  if (!code) throw fail('A Meta não devolveu o código de autorização. Tente de novo.')
  const { access_token: token } = await cloud.graph('get', 'oauth/access_token', { params: { client_id: appId(), client_secret: appSecret(), code } })
  if (!token) throw fail('A Meta não liberou o acesso. Tente de novo.')
  // Os IDs vêm do navegador: só valem se o token recebido alcança essa conta e esse número.
  const waba = wabaId || (await inspect(token))?.wabas[0]
  if (!waba) throw fail('A Meta não informou qual conta do WhatsApp foi conectada. Tente de novo.')
  const phones = await phonesOf(waba, token)
  const phone = phoneNumberId ? phones.find((p) => String(p.id) === String(phoneNumberId)) : phones.length === 1 ? phones[0] : null
  if (!phone) throw fail('Não encontrei o número escolhido nessa conta do WhatsApp.')
  await subscribe(waba, token)

  const extra = {}
  if (!coexist) {
    // Número novo na API: precisa ser registrado com um PIN. No número do celular isso não se faz.
    const pin = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0')
    await cloud.graph('post', `${phone.id}/register`, { token, data: { messaging_product: 'whatsapp', pin } })
    extra.pin_secret = encryptSecret(pin)
  }
  const info = { displayNumber: phone.display_phone_number || null, verifiedName: phone.verified_name || null }
  await save({ userId, phoneNumberId: phone.id, token, wabaId: waba, info, coexist, extra })

  // Nomes e conversas do celular: a Meta só aceita o pedido nas primeiras 24 h e uma vez.
  let history = null
  if (coexist) {
    history = true
    for (const sync_type of ['smb_app_state_sync', 'history']) {
      await cloud.graph('post', `${phone.id}/smb_app_data`, { token, data: { messaging_product: 'whatsapp', sync_type } })
        .catch((e) => { if (sync_type === 'history') history = false; console.warn(`[wa-cloud] ${sync_type}:`, e.message) })
    }
  }
  return { ...info, coexist: Boolean(coexist), history }
}

async function disconnect(userId) {
  const e = cloud.entryFor(userId)
  cloud.unregisterFor(userId)
  if (isConfigured) await supabase.from('integrations').update({ status: 'disconnected', config: {} }).eq('user_id', userId).eq('type', 'whatsapp_cloud')
  // Para de receber avisos desta conta, se nenhuma outra conta do RiseFlow usa a mesma WABA.
  if (e?.wabaId && !cloud.ownersOfWaba(e.wabaId).length) await cloud.graph('delete', `${e.wabaId}/subscribed_apps`, { token: e.token }).catch(() => {})
}

module.exports = { signupConfig, connectManual, finishSignup, disconnect, inspect, leaveQr }
