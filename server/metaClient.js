// Canais Meta (Facebook Messenger + Instagram DM) via Graph API / Messenger
// Platform. Segue o padrão do Telegram: recebimento entra no MESMO pipeline
// (Socket.io → Chat, IA → funis) e o envio é roteado pelo prefixo do contato.
//
// Identidade do contato:
//   Messenger: phone = "fb<PSID>",  jid = "fb<PSID>@messenger"
//   Instagram: phone = "ig<IGSID>", jid = "ig<IGSID>@instagram"
//
// Envio: POST graph.facebook.com/<ver>/me/messages com o PAGE ACCESS TOKEN.
// Janela de 24h (política da Meta): só é permitido responder até 24h após a
// última mensagem RECEBIDA do contato — o envio fora da janela é bloqueado
// aqui com erro claro (messaging_type: RESPONSE).
const axios = require('axios')
const { supabase, isConfigured } = require('./supabaseClient')
const { saveIncomingMessage } = require('./inbox')
const metaLeads = require('./metaLeads')
const commentDm = require('./commentDm')
const { decryptSecret } = require('./secretCrypto')
const { emitToUser } = require('./realtime')
const { graphOf, isLogin, markLogin, unmarkLogin } = require('./metaGraph')

const GRAPH = 'https://graph.facebook.com/v21.0'
const WINDOW_24H_MS = 24 * 60 * 60 * 1000

// pageId (e, no Instagram, também o id da conta IG) -> { userId, channel, token, pageName, pageId, igId }
// Os webhooks do Instagram chegam com o id da CONTA IG em entry.id, não o da Página.
const pages = new Map()
// "fb<id>"/"ig<id>" -> { pageId, lastIncomingAt } (dono do chat + janela de 24h)
const chats = new Map()

let io = null
let onIncoming = null

const isMetaNumber = (n) => /^(fb|ig)\d+$/.test(String(n || ''))
const channelOf = (n) => (String(n).startsWith('ig') ? 'instagram' : 'facebook')
const toPsid = (n) => String(n).slice(2)

function init({ socketIo, incomingHandler }) {
  io = socketIo
  onIncoming = incomingHandler
}

// Só a conta dona recebe (o socket global vazaria o evento para todas as contas).
function emitIntegrationConnected(channel, userId) {
  emitToUser(userId, 'integration_connected', { channel })
}

/* Registra uma página conectada (boot ou connect). No Instagram, registra
   também pelo id da conta IG — é ele que vem nos webhooks. */
function registerPage({ pageId, userId, channel, token, pageName, igId = null }) {
  const p = { userId, channel, token, pageName, pageId: String(pageId), igId: igId ? String(igId) : null }
  pages.set(String(pageId), p)
  if (p.igId) pages.set(p.igId, p)
}

/* Conta conectada pelo Login do Instagram (server/instagramLogin.js). Convive com a da Página:
   a chave é outra e ela tem preferência para Direct e comentários.
   alive: os avisos deste app já chegam (até lá, os do app antigo continuam valendo). */
const loginKey = (igId) => `login:${igId}`
function registerLogin({ userId, token, igId, scopedId = null, username = null, alive = false }) {
  markLogin(token)
  pages.set(loginKey(igId), { userId, channel: 'instagram', token, pageName: username ? `@${username}` : null, pageId: String(igId), igId: String(igId), scopedId, username, login: true, alive })
}
function unregisterLogin(userId) {
  for (const [k, p] of pages) if (p.login && p.userId === userId) { pages.delete(k); unmarkLogin(p.token) }
}

/* Conta do Instagram profissional vinculada à Página ({ id, username } ou null). */
async function fetchInstagramAccount(pageId, token) {
  const { data } = await axios.get(`${GRAPH}/${pageId}`, {
    params: { fields: 'instagram_business_account{id,username}', access_token: token }, timeout: 12_000,
  })
  const ig = data?.instagram_business_account
  return ig?.id ? { id: String(ig.id), username: ig.username || null } : null
}

/* Dono de um evento do webhook. Sem registro exato, o Instagram só cai na
   única conta IG conectada — com duas ou mais, descarta (antes ia para a
   primeira que aparecesse, que podia ser de outra conta). */
function resolveEntry(entryId, channel) {
  const exact = pages.get(String(entryId))
  if (exact) return exact
  if (channel !== 'instagram') return null
  const igPages = [...new Set([...pages.values()].filter((p) => p.channel === 'instagram' && !p.login))]
  return igPages.length === 1 ? igPages[0] : null
}

function unregisterPagesOf(userId, channel) {
  for (const [pid, p] of pages) {
    if (p.userId === userId && p.channel === channel && !p.login) pages.delete(pid)
  }
}

function getStatus(userId, channel) {
  for (const p of pages.values()) {
    if (p.userId === userId && p.channel === channel) {
      return { connected: true, pageName: p.pageName }
    }
  }
  return { connected: false }
}

/* Valida um Page Access Token e devolve { id, name } da página.
   Tenta /me primeiro; se falhar por permissão (código 100), usa debug_token.
   Se debug_token também falhar mas /me confirmou que o token chegou à Graph,
   aceita o token com id vazio (o page_id virá do request body ou ficará vazio). */
async function verifyPageToken(token) {
  let meErrorCode = null

  let meData = null
  try {
    const { data } = await axios.get(`${GRAPH}/me`, {
      params: { fields: 'id,name,category', access_token: token }, timeout: 15_000,
    })
    meData = data
    if (data?.error) meErrorCode = data.error.code
  } catch (err) {
    const code = err.response?.data?.error?.code
    meErrorCode = code ?? null
    // Código 190 = token inválido/expirado — rejeita diretamente
    if (code === 190) throw new Error('Token inválido ou expirado.')
  }
  if (meData?.id) {
    // Só Páginas têm 'category'. Um token de USUÁRIO passaria aqui e só falharia
    // depois, no sync, com (#298) read_mailbox — rejeita já com mensagem clara.
    if (!meData.category) {
      throw new Error('Esse token é de um USUÁRIO, não de uma Página. No Graph API Explorer use "Get Page Access Token" e selecione a página (ex.: gugah.agrico).')
    }
    return meData
  }

  const { META_APP_ID, META_APP_SECRET } = process.env
  if (META_APP_ID && META_APP_SECRET) {
    // Obtém app access token real via client_credentials (mais confiável que APP_ID|APP_SECRET)
    let appToken = `${META_APP_ID}|${META_APP_SECRET}`
    try {
      const { data: atData } = await axios.get('https://graph.facebook.com/oauth/access_token', {
        params: { client_id: META_APP_ID, client_secret: META_APP_SECRET, grant_type: 'client_credentials' },
        timeout: 10_000,
      })
      if (atData?.access_token) appToken = atData.access_token
    } catch { /* usa shorthand como fallback */ }

    try {
      const { data: { data: info } } = await axios.get('https://graph.facebook.com/debug_token', {
        params: { input_token: token, access_token: appToken }, timeout: 15_000,
      })
      if (info?.is_valid) return { id: String(info.profile_id || info.user_id || ''), name: null }
      throw new Error('Token inválido ou expirado.')
    } catch (debugErr) {
      const msg = debugErr.response?.data?.error?.message ?? debugErr.message
      console.warn('[meta] debug_token falhou:', msg)
      // Se debug_token falhou mas /me chegou à Graph com erro de permissão (#100),
      // o token é provavelmente válido — aceita sem validação completa.
      if (meErrorCode === 100) {
        console.warn('[meta] aceitando token sem validação completa (pages_read_engagement ausente)')
        return { id: '', name: null }
      }
      throw debugErr
    }
  }

  if (meErrorCode === 100) {
    console.warn('[meta] aceitando token sem validação (META_APP_ID/SECRET ausentes, pages_read_engagement)')
    return { id: '', name: null }
  }
  throw new Error('Token inválido ou expirado.')
}

/* Assina o app nos eventos da página (necessário p/ webhook).
   Tenta incluir `leadgen` (Lead Ads do tráfego pago); se a permissão
   leads_retrieval não estiver liberada, cai p/ só mensagens — o canal de
   conversa continua funcionando mesmo sem a captação de leads. */
// Devolve os campos que ficaram assinados. Exige pages_manage_metadata; leadgen
// exige também leads_retrieval + pages_manage_ads; feed (comentários da Página, usado pelo
// "Comente e receba") exige pages_read_engagement.
const PAGE_FIELDS = [
  'messages,messaging_postbacks,messaging_referrals,leadgen,feed',
  'messages,messaging_postbacks,messaging_referrals,feed',
  'messages,messaging_postbacks,messaging_referrals,leadgen',
  'messages,messaging_postbacks,messaging_referrals',
  'messages,messaging_postbacks',
]
async function subscribePage(pageId, token, post = axios.post) {
  let lastErr = null
  for (const fields of PAGE_FIELDS) {
    try {
      await post(`${GRAPH}/${pageId}/subscribed_apps`, null, {
        params: { subscribed_fields: fields, access_token: token },
        timeout: 15_000,
      })
      return fields
    } catch (e) {
      lastErr = e
      console.warn(`[meta] assinatura da página (${fields}) falhou:`, e.response?.data?.error?.message ?? e.message)
    }
  }
  throw lastErr
}

/* ─── Recebimento (chamado pelo webhook após validar a assinatura) ─────── */
// body.object: 'page' (Messenger) | 'instagram' (DM) — mesmo shape messaging[].
// login: aviso do app do Login do Instagram.
async function handleWebhookEvent(body, { login = false } = {}) {
  const channel = body?.object === 'instagram' ? 'instagram' : body?.object === 'page' ? 'facebook' : null
  if (!channel) return
  const prefix = channel === 'instagram' ? 'ig' : 'fb'
  const domain = channel === 'instagram' ? 'instagram' : 'messenger'

  for (const entry of body.entry || []) {
    const page = login ? pages.get(loginKey(entry.id)) : resolveEntry(entry.id, channel)
    // A mesma conta nos dois apps: com o Login do Instagram avisando, o app antigo não repete.
    const viaLogin = !login && channel === 'instagram' && page?.igId ? pages.get(loginKey(page.igId)) : null
    if (viaLogin?.alive) continue
    if (login && page && !page.alive) { page.alive = true; require('./instagramLogin').markAlive(page.userId) }
    if (!page?.userId) {
      console.warn(`[meta] evento de ${channel} ${entry.id} sem conta conectada correspondente — descartado`)
      continue
    }

    // Lead Ads (formulário do tráfego pago) chegam em entry.changes[] com
    // field='leadgen'. Busca os dados e salva no CRM (fire-and-forget).
    for (const change of entry.changes || []) {
      // Comentários (Instagram: comments; Facebook: feed/comment) → "Comente e receba no Direct".
      if (change.field === 'comments' || change.field === 'feed') {
        commentDm.handleComment({ page: viaLogin || page, channel, change })
          .catch((e) => console.error('[comente-receba]', e?.message ?? e))
        continue
      }
      if (change.field !== 'leadgen') continue
      const v = change.value || {}
      if (page.token) {
        metaLeads.ingestLead({
          leadgenId: v.leadgen_id,
          pageToken: page.token,
          userId: page.userId,
          adId: v.ad_id,
          formId: v.form_id,
          createdTime: v.created_time,
          channel: page.channel, // 'facebook' | 'instagram' (atribui o canal do lead)
        }).catch((e) => console.error('[meta-leads] ingest:', e?.message ?? e))
      } else {
        console.warn('[meta-leads] leadgen recebido de página não registrada:', entry.id)
      }
    }
    for (const ev of entry.messaging || []) {
      // Toque num botão do "Comente e receba" chega como postback, com o título do botão.
      const tap = /^cdm:/.test(ev.postback?.payload || '') ? ev.postback : null
      const msg = tap ? { mid: tap.mid, text: tap.title || 'Toque no botão' } : ev.message
      if (!msg || msg.is_echo) continue // ecos são as nossas próprias mensagens
      const text = msg.text ?? (msg.attachments?.length ? '📎 Anexo' : '')
      if (!text) continue

      const psid = String(ev.sender?.id || '')
      if (!psid) continue
      const phone = `${prefix}${psid}`
      const jid = `${phone}@${domain}`

      // Janela de 24h + dono do chat.
      chats.set(phone, { pageId: login ? loginKey(entry.id) : String(entry.id), lastIncomingAt: Date.now() })

      // Nome do contato: a Graph exige chamada extra por PSID; usa o id como
      // fallback e tenta resolver o nome best-effort (não bloqueia o pipeline).
      let pushName = phone
      if (page?.token) {
        try {
          // Usuário do Instagram NÃO tem first_name/last_name — pedir esses campos
          // faz a Graph falhar (#100) e o nome cair no id. Campos por canal.
          const nameFields = channel === 'instagram' ? 'name,username' : 'name,first_name,last_name,username'
          const { data } = await axios.get(`${graphOf(page.token, GRAPH)}/${psid}`, {
            params: { fields: nameFields, access_token: page.token },
            timeout: 8_000,
          })
          pushName = data.name
            || [data.first_name, data.last_name].filter(Boolean).join(' ')
            || data.username || phone
        } catch { /* sem permissão de perfil — segue com o id */ }
      }

      // Resposta de um gatilho "Comente e receba": ele manda o próximo passo e a IA não entra.
      const step = await commentDm.onReply({ page, phone, text, payload: tap?.payload || null, at: ev.timestamp || null })
        .catch((e) => { console.error('[comente-receba]', e?.message ?? e); return null })
      const handled = !!step?.handled || !!tap
      if (step?.name && pushName === phone) pushName = step.name

      console.log(`[meta] ← ${phone} (${pushName}): ${text.slice(0, 50)}`)

      // 1) Tempo real para o Chat — só para a conta dona da página.
      emitToUser(page.userId, 'new_message', {
        jid,
        userId: page.userId,
        message: { id: msg.mid ?? null, fromMe: false, text, pushName, timestamp: ev.timestamp ?? null },
      })

      // 2) Persistência (Chat carrega histórico de conversations/messages).
      await saveIncomingMessage({ userId: page.userId, phone, name: pushName, text, channel: prefix, quiet: handled })
      if (step?.after) await step.after()
      if (handled) continue

      // 3) IA → funis (mesma cadeia do WhatsApp), fire-and-forget.
      if (onIncoming) {
        Promise.resolve(onIncoming({ jid, text, pushName, fromMe: false, userId: page.userId }))
          .catch((err) => console.error('[meta] IA/flowEngine:', err?.message ?? err))
      }
    }
  }
}

/* ─── Envio ────────────────────────────────────────────────────────────── */
/* Resolve o token da página para um contato: dono conhecido do chat → única
   página conectada do canal → PAGE_ACCESS_TOKEN do .env (fallback global). */
// Com dono informado, só vale página DESSE dono — senão a conta A responderia
// pelo Facebook/Instagram da conta B só por saber o id do contato.
function resolvePage(number, userId = null) {
  const mine = (p) => userId == null || String(p.userId) === String(userId)
  const known = chats.get(String(number))
  if (known && pages.has(known.pageId) && mine(pages.get(known.pageId))) return pages.get(known.pageId)
  const channel = channelOf(number)
  // A página do Instagram fica registrada em duas chaves: conta uma vez só.
  const all = [...new Set([...pages.values()].filter((p) => p.channel === channel && mine(p)))]
  const byLogin = all.filter((p) => p.login)
  const ofChannel = byLogin.length ? byLogin : all
  if (ofChannel.length === 1) return ofChannel[0]
  if (userId == null && process.env.PAGE_ACCESS_TOKEN) return { token: process.env.PAGE_ACCESS_TOKEN }
  return null
}

/* Janela de 24h: usa o registro em memória; sem registro (restart), consulta a
   última recebida no banco. Sem nenhum registro → bloqueia (conservador). */
async function within24h(number, userId) {
  const known = chats.get(String(number))
  if (known?.lastIncomingAt) return Date.now() - known.lastIncomingAt < WINDOW_24H_MS
  if (!isConfigured) return false
  let q = supabase.from('messages')
    .select('created_at').eq('contact_phone', String(number))
    .in('direction', ['inbound', 'received']) // aceita vocabulário novo e antigo
  if (userId) q = q.eq('user_id', userId)
  const { data } = await q.order('created_at', { ascending: false }).limit(1)
  const last = data?.[0]?.created_at
  return last ? Date.now() - new Date(last).getTime() < WINDOW_24H_MS : false
}

async function sendTextTo(number, text, userId = null) {
  if (!isMetaNumber(number)) throw new Error(`Contato Meta inválido: ${number}`)
  const page = resolvePage(number, userId)
  if (!page) throw new Error(`Nenhuma página ${channelOf(number) === 'instagram' ? 'do Instagram' : 'do Facebook'} conectada para este contato.`)
  if (!(await within24h(number, userId))) {
    throw new Error('Fora da janela de 24h da Meta: só é possível responder até 24h após a última mensagem do contato.')
  }
  try {
    const { data } = await axios.post(`${graphOf(page.token, GRAPH)}/me/messages`, {
      recipient: { id: toPsid(number) },
      ...(isLogin(page.token) ? {} : { messaging_type: 'RESPONSE' }),
      message: { text },
    }, { params: { access_token: page.token }, timeout: 15_000 })
    return { success: true, key: { id: data.message_id ?? null } }
  } catch (err) {
    const g = err.response?.data?.error
    throw new Error(g ? `Meta: ${g.message}` : err.message)
  }
}

/* ─── Boot: recarrega páginas conectadas (integrations facebook/instagram) ─ */
async function resumePages() {
  if (!isConfigured) return
  try {
    const { data } = await supabase.from('integrations')
      .select('user_id, type, config').in('type', ['facebook', 'instagram']).eq('status', 'connected')
    for (const row of data || []) {
      const token = decryptSecret(row.config?.page_token)
      const pageId = row.config?.page_id
      if (!token || !pageId) continue
      let igId = row.config?.ig_id || null
      // Conexões antigas não guardaram o id da conta IG: descobre e salva.
      if (row.type === 'instagram' && !igId) {
        try {
          const ig = await fetchInstagramAccount(pageId, token)
          if (ig) {
            igId = ig.id
            await supabase.from('integrations')
              .update({ config: { ...row.config, ig_id: ig.id, ig_username: ig.username } })
              .eq('user_id', row.user_id).eq('type', 'instagram')
          }
        } catch (e) {
          console.warn('[meta] não achou a conta IG da página', pageId, e.response?.data?.error?.message ?? e.message)
        }
      }
      registerPage({
        pageId, userId: row.user_id, channel: row.type,
        token, pageName: row.config?.page_name || null, igId,
      })
      console.log(`[meta] página ${pageId} (${row.type}${igId ? `, IG ${igId}` : ''}) religada p/ user ${row.user_id}`)
    }
  } catch (e) {
    console.warn('[meta] resumePages falhou:', e?.message ?? e)
  }
  await require('./instagramLogin').resume().catch((e) => console.warn('[instagram-login] religar:', e?.message ?? e))
}

/* ─── Seguidores do perfil ────────────────────────────────────────────────
   A Graph NÃO expõe a LISTA de seguidores (privacidade) — só o total.
   Facebook: followers_count/fan_count da própria página.
   Instagram: followers_count da conta profissional vinculada à página. */
async function getFollowerCount({ pageId, token, channel }) {
  if (!pageId || !token) throw new Error('página não conectada')
  if (channel === 'instagram') {
    const { data } = await axios.get(`${GRAPH}/${pageId}`, {
      params: { fields: 'instagram_business_account{followers_count,follows_count,media_count,username}', access_token: token },
      timeout: 12_000,
    })
    const ig = data.instagram_business_account
    if (!ig) throw new Error('Nenhuma conta do Instagram vinculada a esta página.')
    return { channel, count: ig.followers_count ?? null, username: ig.username ?? null, mediaCount: ig.media_count ?? null }
  }
  const { data } = await axios.get(`${GRAPH}/${pageId}`, {
    params: { fields: 'followers_count,fan_count,name', access_token: token },
    timeout: 12_000,
  })
  return { channel, count: data.followers_count ?? data.fan_count ?? null, username: data.name ?? null }
}

// Conversa importada do histórico (metaSync): lembra a página dona e a janela de 24h.
function rememberChat(phone, { pageId, lastIncomingAt }) {
  const known = chats.get(phone)
  chats.set(phone, { pageId: String(pageId), lastIncomingAt: Math.max(lastIncomingAt || 0, known?.lastIncomingAt || 0) })
}

// Página conectada de uma conta (para listar posts no "Comente e receba").
function pageOf(userId, channel) {
  const mine = [...pages.values()].filter((p) => String(p.userId) === String(userId) && p.channel === channel)
  return mine.find((p) => p.login) || mine[0] || null
}

module.exports = {
  pageOf, registerLogin, unregisterLogin, resolvePage, init, registerPage, unregisterPagesOf, getStatus, verifyPageToken, subscribePage,
  handleWebhookEvent, sendTextTo, resumePages, isMetaNumber, emitIntegrationConnected,
  getFollowerCount, rememberChat, fetchInstagramAccount, resolveEntry, PAGE_FIELDS,
}
