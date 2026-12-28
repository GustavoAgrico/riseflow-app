// "Comente QUERO e receba no Direct" — resposta privada a comentários (Private Replies da Meta).
//
// Quem comenta a palavra-chave num post do Instagram (webhook `comments`) ou da Página do
// Facebook (webhook `feed`, item=comment) recebe UMA mensagem no Direct/Messenger, enviada com
// recipient.comment_id — o único jeito permitido de puxar conversa por comentário. Regras da Meta:
// uma resposta privada por comentário, até 7 dias depois dele; a próxima mensagem só depois que
// a pessoa responder (aí vale a janela de 24 h normal e o Agente de Qualificação assume).
//
// Com botões (trigger.flow): 1ª mensagem com botão → confere se a pessoa segue o perfil → entrega o
// link → pede o WhatsApp. Cada toque chega como postback "cdm:<evento>" e abre a janela de 24 h.
//
// Opcional: responder também em público no comentário ("Te chamei no Direct! 📩").
// Todo comentário com a palavra-chave vira lead no CRM, mesmo que a Meta recuse o Direct.
// Além do webhook, um ciclo lê os comentários dos posts (scan): sem o acesso avançado do app a Meta não
// avisa comentários de quem não tem função nele, mas deixa ler.
// Métrica: comentários → Directs → tocaram/responderam → receberam o conteúdo → deixaram o WhatsApp.
const axios = require('axios')
const { supabase, isConfigured } = require('./supabaseClient')
const { emitToUser } = require('./realtime')

const { graphOf, isLogin } = require('./metaGraph')

const CACHE_MS = 60_000
const PER_HOUR = 500          // a Meta aceita 750 respostas privadas por hora por conta
const SCAN_MS = 2 * 60_000
const REPLY_MS = 20_000        // leitura das respostas no Direct (conversas recentes)
const SCAN_BATCH = 40         // comentários por conta a cada ciclo
const SAME_PERSON_H = 24      // a mesma pessoa no mesmo gatilho: um Direct por dia
const REPLY_WINDOW_D = 7

const nowIso = () => new Date().toISOString()
const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const MISSING = /comment_dm_|does not exist|schema cache|PGRST20[45]|42P01/i
const isMissing = (e) => MISSING.test(`${e?.code || ''} ${e?.message || ''}`)
const httpError = (status, message) => Object.assign(new Error(message), { status })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ── Regras puras ──────────────────────────────────────────────────────────────
function parseKeywords(input) {
  const list = Array.isArray(input) ? input : String(input || '').split(/[,;\n]/)
  return [...new Set(list.map(k => String(k).trim()).filter(Boolean).map(k => k.slice(0, 40)))].slice(0, 10)
}

// Só letras/números (emoji e pontuação não contam): "QUERO!!! 🔥" = "quero".
const plain = (s) => fold(s).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()

function matches(trigger, text) {
  const t = plain(text)
  if (!t) return false
  return (trigger.keywords || []).some((k) => {
    const kw = plain(k)
    if (!kw) return false
    if (trigger.match_mode === 'exact') return t === kw
    return (` ${t} `).includes(` ${kw} `)
  })
}

// Gatilho que vale para este comentário: o do post específico vence o "qualquer post".
function pickTrigger(triggers, { channel, mediaId, text }) {
  const ok = (triggers || []).filter(tr => tr.enabled && (tr.channel === 'both' || tr.channel === channel) && matches(tr, text))
  return ok.find(tr => tr.media_id && String(tr.media_id) === String(mediaId))
    || ok.find(tr => !tr.media_id)
    || null
}

const firstName = (s) => {
  const w = String(s || '').replace(/[._]+/g, ' ').trim().split(/\s+/)[0] || ''
  return /^[\p{L}]{2,}$/u.test(w) ? w[0].toUpperCase() + w.slice(1).toLowerCase() : ''
}

function render(text, vars) {
  return String(text || '')
    .replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''))
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/^\s*[,!.]\s*/, '')
    .replace(/\s+([,!.?])/g, '$1')
    .trim()
    .replace(/^\p{Ll}/u, c => c.toUpperCase())
}

// Normaliza o change do webhook nos dois canais → { commentId, mediaId, fromId, fromName, text } | null.
// Quem comentou é a própria conta? (inclusive a resposta pública que nós mesmos postamos)
function isOwn(page, c) {
  if (c.fromId && [page.pageId, page.igId, page.scopedId].filter(Boolean).map(String).includes(c.fromId)) return true
  return !!page.username && !!c.fromName && c.fromName.toLowerCase() === page.username.toLowerCase()
}

function parseChange(change, channel) {
  const v = change?.value || {}
  if (channel === 'instagram' && change?.field === 'comments') {
    const id = v.id || v.comment_id
    if (!id || !v.text) return null
    return { commentId: String(id), mediaId: v.media?.id ? String(v.media.id) : null, fromId: v.from?.id ? String(v.from.id) : null, fromName: v.from?.username || null, text: String(v.text) }
  }
  if (channel === 'facebook' && change?.field === 'feed' && v.item === 'comment' && v.verb === 'add') {
    if (!v.comment_id || !v.message) return null
    return { commentId: String(v.comment_id), mediaId: v.post_id ? String(v.post_id) : null, fromId: v.from?.id ? String(v.from.id) : null, fromName: v.from?.name || null, text: String(v.message) }
  }
  return null
}

const FOLLOW_TEXT = 'Falta pouco! ✨ Esse conteúdo é só para quem segue o perfil.\n\nSegue lá e toca no botão aqui embaixo que eu te mando.'
const FOLLOW_AGAIN = 'Ainda não apareceu aqui que você segue o perfil 😅 Segue lá e toca no botão de novo. Assim que você seguir, eu te mando!'
// A Meta só informa se alguém segue depois que a pessoa ESCREVE para a conta; o toque pode não bastar.
const FOLLOW_CONFIRM = 'Não consegui confirmar por aqui 🤔 Me responde "já sigo" nesta conversa que eu confiro de novo e te mando.'
const ASK_TEXT = 'Quer que a gente te ajude com isso? Me manda seu WhatsApp com DDD 😊'
const PHONE_THANKS = 'Anotado! ✅ Obrigado. Em breve a gente te chama por lá.'

function httpUrl(v) {
  const t = String(v || '').trim()
  if (!t) return null
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`)
    if (/^https?:$/.test(u.protocol) && u.hostname.includes('.')) return u.href.slice(0, 1000)
  } catch { /* cai no erro abaixo */ }
  throw httpError(400, 'O link do botão não é válido. Use um endereço completo, como https://seusite.com.')
}

// Passos do gatilho. Limites: texto com botão até 640 caracteres; título do botão, 20.
function cleanFlow(f = {}) {
  const txt = (v, max) => String(v || '').trim().slice(0, max).trim() || null
  const out = {
    open_button: txt(f.open_button, 20), follow_on: f.follow_on === true,
    follow_text: txt(f.follow_text, 640), follow_button: txt(f.follow_button, 20),
    final_text: txt(f.final_text, 640), link_url: httpUrl(f.link_url), link_label: txt(f.link_label, 20),
    ask_phone: f.ask_phone === true, ask_text: txt(f.ask_text, 640), fallback_reply: txt(f.fallback_reply, 900),
  }
  if (!out.open_button) {
    if (out.follow_on || out.ask_phone) throw httpError(400, 'Para conferir se a pessoa segue ou pedir o WhatsApp, a primeira mensagem precisa ter um botão.')
  } else if (!out.link_url && !out.final_text) {
    throw httpError(400, 'Escreva o que a pessoa recebe depois de tocar no botão (mensagem ou link).')
  }
  return out
}

function cleanTrigger(body = {}, { partial = false } = {}) {
  const out = {}
  if (body.name !== undefined) out.name = String(body.name || '').trim().slice(0, 80) || 'Comente e receba'
  if (body.channel !== undefined) {
    if (!['instagram', 'facebook', 'both'].includes(body.channel)) throw httpError(400, 'Canal inválido.')
    out.channel = body.channel
  }
  if (body.keywords !== undefined) {
    out.keywords = parseKeywords(body.keywords)
    if (!out.keywords.length) throw httpError(400, 'Informe ao menos uma palavra-chave (ex.: QUERO).')
  }
  if (body.match_mode !== undefined) out.match_mode = body.match_mode === 'exact' ? 'exact' : 'contains'
  if (body.media_id !== undefined) out.media_id = body.media_id ? String(body.media_id).slice(0, 80) : null
  if (body.media_caption !== undefined) out.media_caption = body.media_caption ? String(body.media_caption).slice(0, 200) : null
  if (body.media_url !== undefined) out.media_url = body.media_url ? String(body.media_url).slice(0, 600) : null
  if (body.dm_text !== undefined) {
    out.dm_text = String(body.dm_text || '').trim().slice(0, 900)
    if (!out.dm_text) throw httpError(400, 'Escreva a mensagem que vai no Direct.')
  }
  if (body.public_reply !== undefined) out.public_reply = String(body.public_reply || '').trim().slice(0, 900) || null
  if (body.flow !== undefined) {
    out.flow = cleanFlow(body.flow || {})
    if ((out.flow.open_button || out.flow.link_url) && (out.dm_text || '').length > 640) throw httpError(400, 'Mensagem com botão aceita até 640 caracteres.')
  }
  if (typeof body.enabled === 'boolean') out.enabled = body.enabled
  if (!partial) {
    if (!out.keywords) throw httpError(400, 'Informe ao menos uma palavra-chave (ex.: QUERO).')
    if (!out.dm_text) throw httpError(400, 'Escreva a mensagem que vai no Direct.')
  }
  return out
}

// ── Banco ─────────────────────────────────────────────────────────────────────
const cache = new Map() // userId → { at, list }
async function triggersOf(userId, db = supabase) {
  const hit = cache.get(userId)
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.list
  const { data, error } = await db.from('comment_dm_triggers').select('*').eq('user_id', userId).eq('enabled', true)
  if (error) { if (!isMissing(error)) console.warn('[comente-receba] gatilhos:', error.message); cache.set(userId, { at: Date.now(), list: [] }); return [] }
  cache.set(userId, { at: Date.now(), list: data || [] })
  return data || []
}
const forget = (userId) => cache.delete(userId)

// ── Envio (Graph) ─────────────────────────────────────────────────────────────
const graphMsg = (e) => e?.response?.data?.error?.message || e?.message || 'erro'
const graphCode = (e) => Number(e?.response?.data?.error?.code) || 0
// A Meta recusa falar com quem não tem função no app enquanto ele não tem o acesso avançado.
const isNoAccess = (e) => Number(e?.response?.data?.error?.error_subcode) === 2534048 || /advanced access|acesso avançado|does not have role/i.test(graphMsg(e))
const NO_ACCESS_ERR = 'A Meta ainda não liberou o app para mandar Direct a clientes (falta a aprovação). O lead foi salvo.'

// buttons: [{ title, url } | { title, payload }]
function buildMessage(text, buttons = []) {
  if (!buttons.length) return { text }
  return { attachment: { type: 'template', payload: {
    template_type: 'button', text: text.slice(0, 640),
    buttons: buttons.map(b => (b.url ? { type: 'web_url', url: b.url, title: b.title } : { type: 'postback', title: b.title, payload: b.payload })),
  } } }
}
// Mesma mensagem sem botão, para quando a Meta não aceitar o modelo.
const plainVersion = (text, buttons) => [text, ...buttons.map(b => (b.url ? b.url : `👉 Responda "${b.title}"`))].filter(Boolean).join('\n\n')

async function post({ token, recipient, text, buttons = [], http = axios }) {
  const send = async (message) => {
    const { data } = await http.post(`${graphOf(token)}/me/messages`, {
      recipient, ...(recipient.id && !isLogin(token) ? { messaging_type: 'RESPONSE' } : {}), message,
    }, { params: { access_token: token }, timeout: 15_000 })
    return { recipientId: data?.recipient_id ? String(data.recipient_id) : null, messageId: data?.message_id || null }
  }
  try { return await send(buildMessage(text, buttons)) }
  catch (e) {
    if (!buttons.length || graphCode(e) !== 100 || isNoAccess(e)) throw e
    console.warn('[comente-receba] botão recusado, enviando em texto:', graphMsg(e))
    return send({ text: plainVersion(text, buttons) })
  }
}

const sendPrivateReply = ({ token, commentId, text, buttons, http }) => post({ token, recipient: { comment_id: commentId }, text, buttons, http })

async function sendPublicReply({ token, commentId, channel, text, http = axios }) {
  const path = channel === 'instagram' ? 'replies' : 'comments'
  await http.post(`${graphOf(token)}/${commentId}/${path}`, null, { params: { message: text, access_token: token }, timeout: 15_000 })
}

// Uma resposta por linha: sorteia, para o post não ficar com o mesmo texto repetido.
const pickLine = (s) => { const l = String(s || '').split('\n').map(x => x.trim()).filter(Boolean); return l[Math.floor(Math.random() * l.length)] || '' }

// true | false | null (a Meta não informou — só o Instagram tem essa consulta).
async function checkFollow({ token, id, http = axios }) {
  for (let i = 0; i < 2; i += 1) {
    try {
      const { data } = await http.get(`${graphOf(token)}/${id}`, { params: { fields: 'is_user_follow_business', access_token: token }, timeout: 10_000 })
      if (typeof data?.is_user_follow_business === 'boolean') return data.is_user_follow_business
    } catch (e) { if (i) console.warn('[comente-receba] não deu para conferir se segue:', graphMsg(e)) }
  }
  return null
}

const varsOf = (name) => ({ nome: firstName(name), usuario: name ? `@${String(name).replace(/^@/, '')}` : '' })
const chatText = (text, buttons = []) => [text, ...buttons.map(b => (b.url ? `🔗 ${b.title}: ${b.url}` : `[${b.title}]`))].join('\n')

// ── Comentário → Direct ───────────────────────────────────────────────────────
// page: { userId, channel, token, pageId, igId }. Nunca lança (o webhook já respondeu 200).
async function handleComment({ page, channel, change, http = axios, db = supabase, configured = isConfigured }) {
  if (!configured || !page?.userId || !page?.token) return { skipped: 'sem_conta' }
  const c = parseChange(change, channel)
  if (!c) return { skipped: 'nao_e_comentario' }
  if (isOwn(page, c)) return { skipped: 'proprio' }
  const trigger = pickTrigger(await triggersOf(page.userId, db), { channel, mediaId: c.mediaId, text: c.text })
  if (!trigger) return { skipped: 'sem_gatilho' }
  return processComment({ page, channel, c, trigger, http, db })
}

// `event`: comentário já registrado que falhou e está sendo tentado de novo.
async function processComment({ page, channel, c, trigger, event = null, http = axios, db = supabase }) {
  const userId = page.userId
  let ev = event
  if (!ev) {
    // Trava por comentário: a Meta só aceita uma resposta privada por comentário.
    const { data, error: insErr } = await db.from('comment_dm_events').insert({
      user_id: userId, trigger_id: trigger.id, channel, comment_id: c.commentId, media_id: c.mediaId,
      from_id: c.fromId, from_name: c.fromName, comment_text: c.text.slice(0, 500), status: 'processing',
    }).select('id').single()
    if (insErr) return { skipped: /duplicate|23505/.test(`${insErr.code} ${insErr.message}`) ? 'repetido' : 'erro_banco' }
    ev = data
  }

  const finish = async (patch) => {
    await db.from('comment_dm_events').update({ ...patch, updated_at: nowIso() }).eq('id', ev.id).eq('user_id', userId)
    emitToUser(userId, 'comment_dm', { trigger_id: trigger.id, status: patch.status })
    return patch
  }

  // Mesma pessoa comentando de novo no mesmo gatilho: não manda outro Direct no mesmo dia.
  if (c.fromId) {
    const since = new Date(Date.now() - SAME_PERSON_H * 3600_000).toISOString()
    const { data: prev } = await db.from('comment_dm_events').select('id').eq('user_id', userId)
      .eq('trigger_id', trigger.id).eq('from_id', c.fromId).eq('status', 'sent').gte('created_at', since).limit(1)
    if (prev?.length) return finish({ status: 'skipped', error: 'Já recebeu este Direct nas últimas 24 h.' })
  }
  if ((await sentLastHour(userId, db)) >= PER_HOUR) return finish({ status: 'skipped', error: `Limite de ${PER_HOUR} Directs por hora atingido.` })

  const migrated = trigger.flow !== undefined // colunas do comment_dm_fluxo.sql existem
  const flow = trigger.flow || {}
  const prefix = channel === 'instagram' ? 'ig' : 'fb'
  const vars = varsOf(c.fromName)
  const text = render(trigger.dm_text, vars)
  const buttons = flow.open_button ? [{ title: flow.open_button, payload: `cdm:${ev.id}` }]
    : flow.link_url ? [{ title: flow.link_label || 'Abrir link', url: flow.link_url }] : []
  const lead = (phone) => ensureLead({ userId, channel, phone, name: c.fromName, trigger, comment: c, db })

  let sent
  try {
    sent = await sendPrivateReply({ token: page.token, commentId: c.commentId, text, buttons, http })
  } catch (e) {
    console.warn(`[comente-receba] Direct falhou (${channel}):`, graphMsg(e))
    const clientId = await lead(c.fromId ? `${prefix}${c.fromId}` : null)
    // Sem o Direct, avisa no próprio comentário (só na primeira tentativa).
    if (flow.fallback_reply && !event) {
      await sendPublicReply({ token: page.token, commentId: c.commentId, channel, text: render(pickLine(flow.fallback_reply), vars), http })
        .catch((x) => console.warn('[comente-receba] resposta alternativa falhou:', graphMsg(x)))
    }
    return finish({ status: 'failed', error: isNoAccess(e) ? NO_ACCESS_ERR : graphMsg(e).slice(0, 300), ...(migrated ? { client_id: clientId } : {}) })
  }

  const phone = sent.recipientId ? `${prefix}${sent.recipientId}` : null
  let publicError = null
  if (trigger.public_reply) {
    try { await sendPublicReply({ token: page.token, commentId: c.commentId, channel, text: render(pickLine(trigger.public_reply), vars), http }) }
    catch (e) { publicError = graphMsg(e).slice(0, 200) }
  }
  if (phone) await mirrorToChat({ userId, phone, name: c.fromName || phone, text: chatText(text, buttons), db })
  const clientId = await lead(phone || (c.fromId ? `${prefix}${c.fromId}` : null))
  console.log(`[comente-receba] → ${phone || c.fromId} (${channel}) "${c.text.slice(0, 30)}"`)
  return finish({
    status: 'sent', contact_phone: phone, dm_text: text, sent_at: nowIso(), error: publicError ? `Resposta pública falhou: ${publicError}` : null,
    ...(migrated ? { client_id: clientId, step: flow.open_button ? 'opened' : 'delivered', delivered_at: flow.open_button ? null : nowIso() } : {}),
  })
}

async function sentLastHour(userId, db = supabase) {
  const { count } = await db.from('comment_dm_events').select('id', { count: 'exact', head: true })
    .eq('user_id', userId).eq('status', 'sent').gte('sent_at', new Date(Date.now() - 3600_000).toISOString())
  return count || 0
}

// ── Lead no CRM ───────────────────────────────────────────────────────────────
const LEAD_TAG = 'comente e receba'
async function ensureLead({ userId, channel, phone, name, trigger, comment, db = supabase }) {
  if (!phone) return null
  try {
    const cols = 'id, tags'
    let { data } = await db.from('clients').select(cols).eq('user_id', userId).eq('phone', phone).limit(1)
    // Quem já deixou o WhatsApp tem o número no lugar do id do Instagram.
    if (!data?.length) ({ data } = await db.from('clients').select(cols).eq('user_id', userId).eq('source_meta->>chat_id', phone).limit(1))
    const tags = [LEAD_TAG, trigger.name].filter(Boolean)
    if (data?.[0]) {
      const merged = [...new Set([...(data[0].tags || []), ...tags])]
      if (merged.length !== (data[0].tags || []).length) await db.from('clients').update({ tags: merged }).eq('id', data[0].id).eq('user_id', userId)
      return data[0].id
    }
    const { data: row, error } = await db.from('clients').insert({
      user_id: userId, name: name || phone, phone, channel, stage: 'lead', status: 'active', tag: 'Lead Quente', tags, source: 'comment_dm',
      source_meta: { via: 'comente_receba', chat_id: phone, username: name || null, trigger: trigger.name || null, media_id: comment?.mediaId || null, comment: (comment?.text || '').slice(0, 300) },
    }).select('id').single()
    if (error) throw error
    if (db === supabase) {
      require('./realtime').emitSalesUpdate(userId, 'clients')
      emitToUser(userId, 'new_lead', { id: row.id, name: name || phone, channel, niche: trigger.name || null, created: true })
      require('./team/routing').routeLead(userId, { clientId: row.id, name, phone, channel, campaign: trigger.name || null })
        .catch((e) => console.warn('[comente-receba] distribuição:', e?.message ?? e))
    }
    return row?.id || null
  } catch (e) { console.warn('[comente-receba] lead não salvo:', e?.message ?? e); return null }
}

// Telefone brasileiro escrito numa resposta: "meu zap é (43) 99999-0000" → 5543999990000.
function findPhone(text) {
  for (const m of String(text || '').match(/\+?\(?\d[\d\s().-]{8,18}\d/g) || []) {
    let d = m.replace(/\D/g, '').replace(/^0+/, '')
    if (d.length >= 12 && d.startsWith('55')) d = d.slice(2)
    if (/^[1-9]\d(9\d{8}|[2-5]\d{7})$/.test(d)) return `55${d}`
  }
  return null
}

async function savePhone({ userId, ev, number, db = supabase }) {
  if (!ev.client_id) return
  try {
    const { data: c } = await db.from('clients').select('id, phone, source_meta').eq('id', ev.client_id).eq('user_id', userId).maybeSingle()
    if (!c) return
    const meta = { ...(c.source_meta || {}), chat_id: ev.contact_phone, whatsapp: number }
    // Número já cadastrado em outra ficha: guarda só a referência, sem criar duplicado.
    const { data: same } = await db.from('clients').select('id').eq('user_id', userId).eq('phone', number).limit(1)
    await db.from('clients').update({ source_meta: meta, ...(same?.length ? {} : { phone: number }) }).eq('id', c.id).eq('user_id', userId)
    if (db === supabase) require('./realtime').emitSalesUpdate(userId, 'clients')
  } catch (e) { console.warn('[comente-receba] WhatsApp do lead não salvo:', e?.message ?? e) }
}

// Conversa com uma pessoa: `say` envia, `mirror` grava no Chat o que saiu.
function talker({ page, phone, name, http, db }) {
  const out = []
  return {
    say: async (msg, buttons = []) => {
      const text = render(msg, varsOf(name))
      await post({ token: page.token, recipient: { id: phone.slice(2) }, text, buttons, http })
      out.push(chatText(text, buttons))
    },
    mirror: async () => { for (const text of out.splice(0)) await mirrorToChat({ userId: page.userId, phone, name: name || phone, text, db }) },
  }
}

// Entrega o conteúdo e, se for o caso, pede o WhatsApp. Devolve o que gravar no evento.
async function deliver({ ev, flow, say }) {
  await say(flow.final_text || 'Prontinho! Aqui está 👇', flow.link_url ? [{ title: flow.link_label || 'Abrir link', url: flow.link_url }] : [])
  const patch = { delivered_at: ev.delivered_at || nowIso(), step: flow.ask_phone && !ev.lead_phone ? 'phone' : 'delivered', error: null }
  if (flow.ask_phone && !ev.delivered_at) {
    try { await say(flow.ask_text || ASK_TEXT) }
    catch (e) { patch.step = 'delivered'; console.warn('[comente-receba] pedido do WhatsApp:', graphMsg(e)) }
  }
  return patch
}

// Um passo por vez: quem conseguir marcar "sending" segue; os outros param.
async function claim({ ev, userId, db }) {
  const { data } = await db.from('comment_dm_events').update({ step: 'sending', updated_at: nowIso() })
    .eq('id', ev.id).eq('user_id', userId).eq('step', ev.step).select('id')
  return !!data?.length
}

// ── Toque no botão / resposta → próximo passo ─────────────────────────────────
const YES = /^(sim|s|ss|quero|eu quero|claro|ok|okay|pode|pode sim|pode mandar|manda|me manda|envia|link|sigo|ja sigo|seguindo|to seguindo|segui|ja segui|pronto|feito|yes|bora)$/
const CLAIM_STALE_MS = 2 * 60_000

// { handled } — true quando a resposta é do gatilho (a IA e os fluxos não respondem por cima).
// `after` grava no Chat o que foi enviado; quem chama roda depois de gravar a mensagem da pessoa.
// at: hora da mensagem. O mesmo toque pode chegar pelo aviso da Meta e pela leitura do Direct; vale uma vez.
async function onReply({ page, phone, text, payload = null, at = null, http = axios, db = supabase, configured = isConfigured }) {
  const no = { handled: false }
  if (!configured || !page?.userId || !page?.token) return no
  const userId = page.userId
  const byButton = /^cdm:([\w-]+)$/.exec(payload || '')
  let q = db.from('comment_dm_events').select('*').eq('user_id', userId).eq('status', 'sent')
  if (byButton) q = q.eq('id', byButton[1])
  else q = q.eq('contact_phone', phone).gte('sent_at', new Date(Date.now() - REPLY_WINDOW_D * 86400_000).toISOString()).order('sent_at', { ascending: false })
  const { data, error } = await q.limit(1)
  const ev = !error && data?.[0]
  if (!ev || !ev.step || (ev.contact_phone && ev.contact_phone !== phone)) return no
  if (at && new Date(at).getTime() <= new Date(ev.updated_at || 0).getTime()) return byButton ? { handled: true } : no

  const { data: trigger } = await db.from('comment_dm_triggers').select('*').eq('id', ev.trigger_id).eq('user_id', userId).maybeSingle()
  if (!trigger) return no
  const flow = trigger.flow || {}
  const name = ev.from_name || null
  const { say, mirror } = talker({ page, phone, name, http, db })
  const done = (info = {}) => ({
    handled: true, name,
    after: async () => {
      await mirror()
      emitToUser(userId, 'comment_dm', info)
    },
  })
  const patchEv = (patch) => db.from('comment_dm_events').update({ ...patch, updated_at: nowIso() }).eq('id', ev.id).eq('user_id', userId)

  // Resposta escrita com o WhatsApp.
  if (!byButton && ev.step === 'phone') {
    const number = findPhone(text)
    if (!number) return no
    await patchEv({ step: 'delivered', lead_phone: number })
    await savePhone({ userId, ev, number, db })
    try { await say(PHONE_THANKS) } catch (e) { console.warn('[comente-receba] confirmação:', graphMsg(e)) }
    return done({ phone: true })
  }
  // Texto no lugar do toque só vale se for um "sim" claro; pergunta segue para a IA/atendente.
  if (!byButton) {
    if (!['opened', 'follow'].includes(ev.step)) return no
    const answer = plain(text)
    const accepted = [flow.open_button, flow.follow_button, ...(trigger.keywords || [])].filter(Boolean).map(plain)
    if (!YES.test(answer) && !accepted.includes(answer)) return no
  }

  // Toque repetido: só um passa. "sending" parado há mais de 2 min (queda no meio) volta a valer.
  const age = Date.now() - new Date(ev.updated_at || 0).getTime()
  if (ev.step === 'sending' && age < CLAIM_STALE_MS) return done()
  if (['delivered', 'phone'].includes(ev.step) && age < 60_000) return done()
  if (!(await claim({ ev, userId, db }))) return done()

  const gate = flow.follow_on && !ev.delivered_at && ev.channel === 'instagram'
  const patch = { replied_at: ev.replied_at || nowIso(), contact_phone: phone }
  try {
    if (gate) patch.follows = await checkFollow({ token: page.token, id: phone.slice(2), http })
    // O conteúdo só sai com a confirmação da Meta de que a pessoa segue. Sem ela, pede de novo.
    if (gate && patch.follows !== true) {
      if (patch.follows === null && ev.step === 'follow') await say(FOLLOW_CONFIRM)
      else await say(ev.step === 'follow' ? FOLLOW_AGAIN : (flow.follow_text || FOLLOW_TEXT), [{ title: flow.follow_button || 'Já estou seguindo', payload: `cdm:${ev.id}` }])
      patch.step = 'follow'
      patch.error = patch.follows === null ? 'A Meta não informou se a pessoa segue o perfil.' : null
    } else {
      Object.assign(patch, await deliver({ ev, flow, say }))
    }
    await patchEv(patch)
  } catch (e) {
    console.warn('[comente-receba] próximo passo falhou:', graphMsg(e))
    // Volta ao passo anterior: um novo toque tenta de novo.
    await patchEv({ step: ev.step === 'sending' ? 'opened' : ev.step, replied_at: patch.replied_at, error: graphMsg(e).slice(0, 300) })
  }
  return done({ step: patch.step || null })
}

// Quem ficou no "segue lá": assim que passar a seguir, recebe sozinho, sem precisar tocar de novo.
// Só dentro da janela de 24 h da última interação (updated_at = último toque ou resposta).
async function releaseFollowers({ page, triggers, http = axios, db = supabase }) {
  const gated = (triggers || []).filter(t => t.flow?.follow_on)
  if (!page?.token || !gated.length) return 0
  const { data, error } = await db.from('comment_dm_events').select('*').eq('user_id', page.userId).eq('channel', 'instagram').eq('step', 'follow')
    .gte('updated_at', new Date(Date.now() - 23 * 3600_000).toISOString()).order('updated_at', { ascending: false }).limit(50)
  if (error) throw error
  let released = 0
  for (const ev of data || []) {
    const trigger = gated.find(t => t.id === ev.trigger_id)
    if (!trigger || !ev.contact_phone) continue
    if ((await checkFollow({ token: page.token, id: ev.contact_phone.slice(2), http })) !== true) continue
    if (!(await claim({ ev, userId: page.userId, db }))) continue
    const save = (patch) => db.from('comment_dm_events').update({ ...patch, updated_at: nowIso() }).eq('id', ev.id).eq('user_id', page.userId)
    const { say, mirror } = talker({ page, phone: ev.contact_phone, name: ev.from_name, http, db })
    try {
      await save({ follows: true, ...(await deliver({ ev, flow: trigger.flow, say })) })
      released += 1
    } catch (e) {
      console.warn('[comente-receba] entrega a quem seguiu:', graphMsg(e))
      // Volta sem renovar a janela de 24 h.
      await db.from('comment_dm_events').update({ step: 'follow', updated_at: ev.updated_at, error: graphMsg(e).slice(0, 300) }).eq('id', ev.id).eq('user_id', page.userId)
    }
    await mirror()
    emitToUser(page.userId, 'comment_dm', { step: 'delivered' })
  }
  return released
}

// ── Leitura das respostas no Direct (sem depender do webhook) ─────────────────
// A Meta nem sempre avisa o toque no botão, mas ele aparece na conversa com o título do botão.
const pausedReads = new Map() // conversa que a Meta recusou → quando tentar de novo
async function readReplies({ pageOf, sinceMs, http = axios, db = supabase, configured = isConfigured, save = null, limit = 50 }) {
  const { data, error } = await db.from('comment_dm_events').select('*').eq('status', 'sent').eq('channel', 'instagram')
    .in('step', ['opened', 'follow', 'phone']).gte('updated_at', new Date(Date.now() - sinceMs).toISOString())
    .order('updated_at', { ascending: false }).limit(limit)
  if (error) throw error
  const seen = new Set()
  let handled = 0
  for (const ev of data || []) {
    const key = `${ev.user_id}:${ev.contact_phone}`
    if (!ev.contact_phone || seen.has(key) || (pausedReads.get(key) || 0) > Date.now()) continue
    seen.add(key)
    const page = pageOf(ev.user_id)
    if (!page?.token || !page.pageId) continue
    const id = ev.contact_phone.slice(2)
    let list = []
    try {
      const r = await http.get(`${graphOf(page.token)}/${page.pageId}/conversations`, { params: { platform: 'instagram', user_id: id, fields: 'messages.limit(10){id,created_time,from,message}', access_token: page.token }, timeout: 15_000 })
      list = r.data?.data?.[0]?.messages?.data || []
      pausedReads.delete(key)
    } catch (e) {
      // Sem acesso a essa pessoa (falta a aprovação): não insiste a cada ciclo.
      pausedReads.set(key, Date.now() + (e?.response?.data?.error?.code === 200 ? 60 : 5) * 60_000)
      console.warn('[comente-receba] leitura do Direct:', graphMsg(e))
      continue
    }
    const fresh = list.filter(m => String(m.from?.id) === id && m.message && new Date(m.created_time) > new Date(ev.updated_at))
      .sort((a, b) => new Date(a.created_time) - new Date(b.created_time))
    for (const m of fresh) {
      const step = await onReply({ page, phone: ev.contact_phone, text: m.message, at: m.created_time, http, db, configured })
      if (!step.handled || !step.after) continue
      handled += 1
      if (save) await save({ userId: page.userId, phone: ev.contact_phone, name: step.name || ev.contact_phone, text: m.message, channel: 'ig', quiet: true })
      await step.after()
    }
  }
  return handled
}
const replyTick = (sinceMs, limit) => readReplies({
  sinceMs, limit, pageOf: (userId) => require('./metaClient').pageOf(userId, 'instagram'), save: require('./inbox').saveIncomingMessage,
})

// ── Leitura dos comentários (sem depender do webhook) ─────────────────────────
// since: só comentários a partir daqui. Sem `since`, vale desde a última mudança de cada gatilho —
// criar ou religar um gatilho não dispara para quem comentou antes (isso é o "Enviar para quem já comentou").
async function scan({ page, triggers, since = null, http = axios, db = supabase, pause = 1200, max = SCAN_BATCH }) {
  const out = { matched: 0, sent: 0, failed: 0 }
  const active = (triggers || []).filter(t => t.enabled && t.channel !== 'facebook')
  if (!page?.token || !page.igId || !active.length) return out
  const cut = Date.now() - REPLY_WINDOW_D * 86400_000 + 3600_000
  const comments = []
  const add = (mediaId, list) => {
    for (const c of list || []) {
      comments.push({ commentId: String(c.id), mediaId: String(mediaId), fromId: c.from?.id ? String(c.from.id) : null, fromName: c.from?.username || c.username || null, text: String(c.text || ''), at: new Date(c.timestamp || 0).getTime() })
    }
  }
  const FIELDS = 'id,text,timestamp,username,from'
  const { data } = await http.get(`${graphOf(page.token)}/${page.igId}/media`, { params: { fields: `id,comments.limit(50){${FIELDS}}`, limit: 20, access_token: page.token }, timeout: 25_000 })
  const seen = new Set()
  for (const m of data?.data || []) { seen.add(String(m.id)); add(m.id, m.comments?.data) }
  // Post escolhido que já saiu da lista dos mais recentes.
  for (const id of new Set(active.map(t => t.media_id).filter(id => id && !seen.has(String(id))))) {
    try { const r = await http.get(`${graphOf(page.token)}/${id}/comments`, { params: { fields: FIELDS, limit: 50, access_token: page.token }, timeout: 20_000 }); add(id, r.data?.data) }
    catch (e) { console.warn('[comente-receba] post do gatilho:', graphMsg(e)) }
  }
  const todo = []
  for (const c of comments.sort((a, b) => a.at - b.at)) {
    if (!c.text || c.at < cut || isOwn(page, c)) continue
    const trigger = pickTrigger(active, { channel: 'instagram', mediaId: c.mediaId, text: c.text })
    if (!trigger || c.at < (since ?? new Date(trigger.updated_at || trigger.created_at || 0).getTime())) continue
    todo.push({ c, trigger })
  }
  if (!todo.length) return out
  const { data: known, error } = await db.from('comment_dm_events').select('comment_id').eq('user_id', page.userId).in('comment_id', todo.map(x => x.c.commentId))
  if (error) throw error
  const have = new Set((known || []).map(k => k.comment_id))
  const fresh = todo.filter(x => !have.has(x.c.commentId))
  out.matched = fresh.length
  let room = fresh.length ? PER_HOUR - (await sentLastHour(page.userId, db)) : 0 // o que passar do limite fica para o próximo ciclo
  for (const { c, trigger } of fresh.slice(0, max)) {
    if (room <= 0) break
    const r = await processComment({ page, channel: 'instagram', c, trigger, http, db })
    if (r.status === 'sent') { out.sent += 1; room -= 1 }
    if (r.status === 'failed') out.failed += 1
    if (pause) await sleep(pause)
  }
  return out
}

const busy = new Set() // contas com leitura ou envio em andamento
async function exclusive(userId, fn) {
  if (busy.has(userId)) throw httpError(409, 'Já estou enviando para os comentários desta conta. Tente de novo em um minuto.')
  busy.add(userId)
  try { return await fn() } finally { busy.delete(userId) }
}
// Envio espaçado passa do tempo de uma requisição: responde na hora e avisa a tela no fim.
function inBackground(userId, fn) {
  if (busy.has(userId)) throw httpError(409, 'Já estou enviando para os comentários desta conta. Tente de novo em um minuto.')
  exclusive(userId, fn)
    .then((result) => emitToUser(userId, 'comment_dm', { finished: result }))
    .catch((e) => { console.warn('[comente-receba] envio em lote:', graphMsg(e)); emitToUser(userId, 'comment_dm', { finished: { error: graphMsg(e).slice(0, 200) } }) })
  return { started: true }
}

const getPage = (userId) => {
  const page = require('./metaClient').pageOf(userId, 'instagram')
  if (!page) throw httpError(409, 'Conecte o Instagram em Integrações primeiro.')
  return page
}

// Quem comentou nos últimos 7 dias, antes de o gatilho existir (pedido explícito na tela).
async function sendToPast(userId, triggerId) {
  const page = getPage(userId)
  const { data: t, error } = await supabase.from('comment_dm_triggers').select('*').eq('id', triggerId).eq('user_id', userId).maybeSingle()
  if (error) throw error
  if (!t) throw httpError(404, 'Gatilho não encontrado.')
  if (!t.enabled) throw httpError(400, 'Ligue o gatilho antes de enviar.')
  if (t.channel === 'facebook') throw httpError(400, 'Disponível só para o Instagram.')
  return inBackground(userId, () => scan({ page, triggers: [t], since: 0, max: 200 }))
}

// Directs que falharam e ainda estão no prazo de 7 dias (ex.: depois da aprovação da Meta).
async function retryFailed({ page, http = axios, db = supabase, pause = 1200 }) {
  const userId = page.userId
  const since = new Date(Date.now() - REPLY_WINDOW_D * 86400_000).toISOString()
  const { data: rows, error } = await db.from('comment_dm_events').select('*').eq('user_id', userId).eq('status', 'failed').eq('channel', 'instagram').gte('created_at', since).limit(200)
  if (error) throw error
  const { data: triggers } = await db.from('comment_dm_triggers').select('*').eq('user_id', userId).eq('enabled', true)
  const out = { matched: 0, sent: 0, failed: 0 }
  for (const ev of rows || []) {
    const trigger = (triggers || []).find(t => t.id === ev.trigger_id)
    if (!trigger) continue
    out.matched += 1
    const c = { commentId: ev.comment_id, mediaId: ev.media_id, fromId: ev.from_id, fromName: ev.from_name, text: ev.comment_text || '' }
    const r = await processComment({ page, channel: 'instagram', c, trigger, event: ev, http, db })
    if (r.status === 'sent') out.sent += 1
    if (r.status === 'failed') out.failed += 1
    // Ainda sem a liberação da Meta: insistir com os outros dá no mesmo.
    if (r.error === NO_ACCESS_ERR) break
    if (pause) await sleep(pause)
  }
  return out
}
const startRetry = (userId) => { const page = getPage(userId); return inBackground(userId, () => retryFailed({ page })) }

async function scanTick() {
  const { data, error } = await supabase.from('comment_dm_triggers').select('*').eq('enabled', true).neq('channel', 'facebook').limit(5000)
  if (error) { if (!isMissing(error)) console.warn('[comente-receba] leitura:', error.message); return }
  const byUser = new Map()
  for (const t of data || []) byUser.set(t.user_id, [...(byUser.get(t.user_id) || []), t])
  for (const [userId, triggers] of byUser) {
    const page = require('./metaClient').pageOf(userId, 'instagram')
    if (!page || busy.has(userId)) continue
    try { await exclusive(userId, async () => { await releaseFollowers({ page, triggers }); await scan({ page, triggers }) }) }
    catch (e) { console.warn('[comente-receba] leitura dos comentários:', graphMsg(e)) }
  }
}

let timer = null
let replyTimer = null
function start() {
  if (timer || !isConfigured) return
  let running = false
  timer = setInterval(async () => {
    if (running) return
    running = true
    try { await scanTick() } catch (e) { console.warn('[comente-receba]', e?.message ?? e) } finally { running = false }
  }, SCAN_MS)
  // Conversa quente (última meia hora) a cada 20 s; as demais, dos últimos 7 dias, a cada 2 min.
  let reading = false
  let n = 0
  replyTimer = setInterval(async () => {
    if (reading) return
    reading = true
    n += 1
    try { await replyTick(n % 6 ? 30 * 60_000 : REPLY_WINDOW_D * 86400_000, n % 6 ? 20 : 100) }
    catch (e) { if (!isMissing(e)) console.warn('[comente-receba] respostas:', e?.message ?? e) }
    finally { reading = false }
  }, REPLY_MS)
}

// O Direct aparece no Chat como mensagem enviada (a conversa continua de lá quando a pessoa responder).
async function mirrorToChat({ userId, phone, name, text, db = supabase }) {
  try {
    const { data: conv } = await db.from('conversations').upsert({
      user_id: userId, contact_phone: phone, contact_name: name, last_message: text, last_message_at: nowIso(), updated_at: nowIso(),
    }, { onConflict: 'user_id,contact_phone' }).select('id').single()
    await db.from('messages').insert({
      user_id: userId, conversation_id: conv?.id, contact_phone: phone, content: text, direction: 'outbound', type: 'text',
      external_id: `cdm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, status: 'sent', read: true, created_at: nowIso(),
      ...(db === supabase ? await require('./team/senderName').automationFields() : {}),
    })
  } catch (e) { console.warn('[comente-receba] não espelhou no Chat:', e?.message ?? e) }
}

// A pessoa respondeu o Direct → conta como conversa iniciada (métrica do gatilho).
async function onInbound({ userId, phone }) {
  if (!isConfigured || !userId || !/^(ig|fb)\d+$/.test(String(phone || ''))) return
  const since = new Date(Date.now() - REPLY_WINDOW_D * 86400_000).toISOString()
  const { data, error } = await supabase.from('comment_dm_events').select('id').eq('user_id', userId).eq('contact_phone', phone)
    .eq('status', 'sent').is('replied_at', null).gte('sent_at', since).order('sent_at', { ascending: false }).limit(1)
  if (error || !data?.length) return
  await supabase.from('comment_dm_events').update({ replied_at: nowIso(), updated_at: nowIso() }).eq('id', data[0].id).eq('user_id', userId)
  emitToUser(userId, 'comment_dm', { replied: true })
}

// ── Tela ──────────────────────────────────────────────────────────────────────
async function listTriggers(userId) {
  const { data, error } = await supabase.from('comment_dm_triggers').select('*').eq('user_id', userId).order('created_at', { ascending: false })
  if (error) throw error
  return data || []
}

// Banco sem a coluna `flow`: diz qual arquivo rodar, em vez do aviso da migração inicial.
const flowError = (e) => (isMissing(e) && /'flow'|\.flow\b|"flow"/i.test(e?.message || '')
  ? httpError(409, 'Rode supabase/comment_dm_fluxo.sql no Supabase para usar botões, seguidor e link.') : e)

async function createTrigger(userId, body) {
  const row = cleanTrigger(body)
  const { data, error } = await supabase.from('comment_dm_triggers').insert({
    user_id: userId, name: 'Comente e receba', channel: 'instagram', match_mode: 'contains', enabled: true, ...row,
  }).select('*').single()
  if (error) throw flowError(error)
  forget(userId)
  return data
}

async function updateTrigger(userId, id, body) {
  const row = cleanTrigger(body, { partial: true })
  const { data, error } = await supabase.from('comment_dm_triggers').update({ ...row, updated_at: nowIso() }).eq('id', id).eq('user_id', userId).select('*').maybeSingle()
  if (error) throw flowError(error)
  if (!data) throw httpError(404, 'Gatilho não encontrado.')
  forget(userId)
  return data
}

async function deleteTrigger(userId, id) {
  const { error } = await supabase.from('comment_dm_triggers').delete().eq('id', id).eq('user_id', userId)
  if (error) throw error
  forget(userId)
  return { ok: true }
}

function statsOf(events) {
  const s = { comments: 0, sent: 0, replied: 0, delivered: 0, phones: 0, failed: 0, skipped: 0 }
  for (const e of events) {
    s.comments += 1
    if (e.status === 'sent') s.sent += 1
    if (e.status === 'failed') s.failed += 1
    if (e.status === 'skipped') s.skipped += 1
    if (e.replied_at) s.replied += 1
    if (e.delivered_at) s.delivered += 1
    if (e.lead_phone) s.phones += 1
  }
  s.replyRate = s.sent ? Math.round((s.replied / s.sent) * 100) : 0
  return s
}

async function summary(userId, { days = 30 } = {}) {
  const since = new Date(Date.now() - days * 86400_000).toISOString()
  const [{ data: triggers, error }, { data: events, error: e2 }] = await Promise.all([
    supabase.from('comment_dm_triggers').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
    supabase.from('comment_dm_events').select('*')
      .eq('user_id', userId).gte('created_at', since).order('created_at', { ascending: false }).limit(2000),
  ])
  if (error) throw error
  if (e2) throw e2
  const ev = events || []
  // Botões, seguidor e link dependem do comment_dm_fluxo.sql.
  const flowReady = triggers?.length ? 'flow' in triggers[0] : !(await supabase.from('comment_dm_triggers').select('flow').limit(1)).error
  return {
    days,
    flowReady,
    total: statsOf(ev),
    triggers: (triggers || []).map(t => ({ ...t, stats: statsOf(ev.filter(e => e.trigger_id === t.id)) })),
    recent: ev.slice(0, 30).map(({ dm_text, user_id, organization_id, from_id, comment_id, contact_phone, ...e }) => e),
  }
}

// Posts recentes para escolher o gatilho de um post específico.
async function recentMedia(page, channel, http = axios) {
  if (!page?.token) return []
  if (channel === 'instagram') {
    if (!page.igId) return []
    const { data } = await http.get(`${graphOf(page.token)}/${page.igId}/media`, {
      params: { fields: 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp', limit: 24, access_token: page.token }, timeout: 15_000,
    })
    return (data?.data || []).map(m => ({ id: String(m.id), caption: (m.caption || '').slice(0, 140), image: m.thumbnail_url || m.media_url || null, permalink: m.permalink || null, at: m.timestamp || null }))
  }
  const { data } = await http.get(`${graphOf(page.token)}/${page.pageId}/posts`, {
    params: { fields: 'id,message,full_picture,permalink_url,created_time', limit: 24, access_token: page.token }, timeout: 15_000,
  })
  return (data?.data || []).map(m => ({ id: String(m.id), caption: (m.message || '').slice(0, 140), image: m.full_picture || null, permalink: m.permalink_url || null, at: m.created_time || null }))
}

module.exports = {
  parseKeywords, matches, pickTrigger, firstName, render, parseChange, cleanTrigger, cleanFlow, statsOf, findPhone, buildMessage,
  handleComment, onReply, onInbound, readReplies, releaseFollowers, scan, sendToPast, retryFailed, startRetry, start,
  listTriggers, createTrigger, updateTrigger, deleteTrigger, summary, recentMedia,
  sendPrivateReply, isMissing, NO_ACCESS_ERR, PER_HOUR, _forget: forget,
}
