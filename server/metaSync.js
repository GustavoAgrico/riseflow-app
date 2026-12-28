// Importa as conversas antigas do Direct/Messenger em segundo plano.
// A listagem da Meta é lenta (passa de 25 s) e às vezes recusa o pedido com "reduce the amount
// of data": por isso roda fora da requisição, pede pouco por vez, insiste e, se a Meta não
// responder, tenta de novo sozinha mais tarde. A tela só consulta o andamento.
const axios = require('axios')
const { supabase, isConfigured } = require('./supabaseClient')
const { emitToUser } = require('./realtime')
const { graphOf } = require('./metaGraph')

const GRAPH = 'https://graph.facebook.com/v24.0'
const MAX_CONVS = 80
const PAGE_SIZES = [20, 5, 1]                 // diminui quando a Meta recusa
const RETRY_MIN = [30, 120, 360, 720, 1440]   // novas tentativas automáticas, em minutos
const jobs = new Map()                        // `${userId}:${channel}` → andamento

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const graphError = (e) => e?.response?.data?.error || null

// Falha do lado da Meta (vale insistir) × erro de permissão/token (insistir não adianta).
function isMetaBusy(e) {
  const g = graphError(e)
  if (!g) return !e?.response || e.response.status >= 500
  return [-2, -1, 1, 2, 4, 17, 32, 613].includes(Number(g.code))
}

// Sem o acesso avançado do app, a Meta só entrega Directs de quem tem função nele. A listagem geral
// esconde isso atrás de um "Timeout"; perguntando por uma pessoa (quem comentou nos posts), ela diz o motivo.
const NO_ACCESS = 2534048
const NO_ACCESS_MSG = 'A Meta ainda não aprovou o app do RiseFlow para ler Directs de clientes (falta o acesso avançado a "instagram_manage_messages"). Reconectar não resolve: é preciso pedir a aprovação no painel da Meta.'
const access = new Map() // `${userId}` → { at, state }
const ACCESS_TTL = 10 * 60_000
const forgetAccess = (userId) => access.delete(userId) // conexão trocada: confere de novo

// 'ok' | 'blocked' | 'unknown' (ninguém comentou, ou a Meta falhou por outro motivo).
async function checkAccess({ userId, channel, pageId, igId, token }, { get = axios.get, fresh = false } = {}) {
  if (channel !== 'instagram' || !igId) return 'unknown'
  const hit = access.get(userId)
  if (!fresh && hit && Date.now() - hit.at < ACCESS_TTL) return hit.state
  let state = 'unknown'
  try {
    const { data } = await get(`${graphOf(token)}/${igId}/media`, { params: { fields: 'comments.limit(20){from}', limit: 15, access_token: token }, timeout: 20_000 })
    const people = new Set()
    for (const m of data?.data || []) for (const c of m.comments?.data || []) if (c.from?.id && String(c.from.id) !== String(igId)) people.add(String(c.from.id))
    for (const id of [...people].slice(0, 8)) {
      try {
        const r = await get(`${graphOf(token)}/${pageId}/conversations`, { params: { platform: 'instagram', user_id: id, fields: 'id', access_token: token }, timeout: 20_000 })
        if (r.data?.data?.length) state = 'ok'
      } catch (e) {
        if (Number(graphError(e)?.error_subcode) === NO_ACCESS) { state = 'blocked'; break }
      }
    }
  } catch (e) { console.warn('[meta-sync] verificação de acesso:', graphError(e)?.message || e.message) }
  access.set(userId, { at: Date.now(), state })
  return state
}

// Uma página da listagem, reduzindo o pedido a cada recusa.
async function listPage({ pageId, token, channel, after }, deps) {
  let last
  for (const limit of PAGE_SIZES) {
    try {
      const { data } = await deps.get(`${GRAPH}/${pageId}/conversations`, {
        params: {
          platform: channel === 'instagram' ? 'instagram' : 'messenger',
          fields: 'id,updated_time', limit, access_token: token, ...(after ? { after } : {}),
        },
        timeout: 60_000,
      })
      return data
    } catch (e) {
      last = e
      if (!isMetaBusy(e)) throw e
      await deps.sleep(3000)
    }
  }
  throw last
}

// Conversa da Graph → contato + mensagens em ordem.
function parseThread(thread, { channel, selfIds }) {
  const self = new Set(selfIds.filter(Boolean).map(String))
  const isSelf = (p) => self.has(String(p?.id)) || self.has(String(p?.username))
  const contact = (thread.participants?.data || []).find((p) => !isSelf(p))
  if (!contact) return null
  const phone = `${channel === 'instagram' ? 'ig' : 'fb'}${contact.id}`
  const messages = (thread.messages?.data || []).map((m) => ({
    id: m.id,
    text: m.message || (m.attachments?.data?.length ? '📎 Anexo' : ''),
    direction: isSelf(m.from) ? 'outbound' : 'inbound',
    at: new Date(m.created_time || 0).toISOString(),
  })).filter((m) => m.id && m.text && m.at > '2000').sort((a, b) => a.at.localeCompare(b.at))
  return { phone, name: contact.name || contact.username || phone, messages }
}

// O webhook grava as mensagens ao vivo com outro id: mesma conversa, direção e texto em
// até 3 min é a mesma mensagem.
function onlyNew(messages, existing) {
  const ids = new Set(existing.map((m) => m.external_id))
  return messages.filter((m) => !ids.has(m.id) && !existing.some((x) =>
    (x.direction === 'outbound' || x.direction === 'sent') === (m.direction === 'outbound')
    && x.content === m.text && Math.abs(new Date(x.created_at) - new Date(m.at)) < 180_000))
}

async function storeThread({ userId, channel, thread }) {
  if (!isConfigured || !thread.messages.length) return 0
  const { phone, name, messages } = thread
  const last = messages[messages.length - 1]
  const cols = 'id, contact_name, last_message_at'
  let { data: conv } = await supabase.from('conversations').select(cols).eq('user_id', userId).eq('contact_phone', phone).maybeSingle()
  if (!conv) {
    const r = await supabase.from('conversations').insert({
      user_id: userId, contact_phone: phone, contact_name: name, contact_channel: channel,
      last_message: last.text.slice(0, 500), last_message_at: last.at, updated_at: last.at,
    }).select(cols).single()
    if (r.error) throw new Error(r.error.message)
    conv = r.data
  } else {
    const patch = {}
    if (!conv.last_message_at || new Date(last.at) > new Date(conv.last_message_at)) Object.assign(patch, { last_message: last.text.slice(0, 500), last_message_at: last.at })
    if (!conv.contact_name || conv.contact_name === phone) patch.contact_name = name
    if (Object.keys(patch).length) await supabase.from('conversations').update(patch).eq('id', conv.id).eq('user_id', userId)
  }
  const { data: existing } = await supabase.from('messages').select('external_id, content, direction, created_at')
    .eq('user_id', userId).eq('contact_phone', phone).gte('created_at', new Date(new Date(messages[0].at) - 180_000).toISOString()).limit(1000)
  const rows = onlyNew(messages, existing || []).map((m) => ({
    user_id: userId, conversation_id: conv.id, contact_phone: phone, content: m.text.slice(0, 4000),
    direction: m.direction, type: 'text', channel, external_id: m.id, status: 'delivered', read: true, created_at: m.at,
  }))
  if (!rows.length) return 0
  const { error } = await supabase.from('messages').insert(rows)
  if (error) throw new Error(error.message)
  return rows.length
}

async function run(ctx, job, deps) {
  if (await checkAccess(ctx, { get: deps.get, fresh: true }) === 'blocked') throw Object.assign(new Error(NO_ACCESS_MSG), { blocked: true })
  let after = null
  do {
    const page = await listPage({ ...ctx, after }, deps)
    for (const { id } of page.data || []) {
      try {
        const { data } = await deps.get(`${GRAPH}/${id}`, {
          params: { fields: 'participants,messages.limit(20){id,message,from,created_time,attachments}', access_token: ctx.token }, timeout: 60_000,
        })
        const thread = parseThread(data, ctx)
        if (thread) {
          job.messages += await deps.store({ userId: ctx.userId, channel: ctx.channel, thread })
          job.conversations += 1
          const inbound = thread.messages.filter((m) => m.direction === 'inbound').pop()
          ctx.onChat?.(thread.phone, inbound ? new Date(inbound.at).getTime() : 0)
        }
      } catch (e) {
        job.skipped += 1 // uma conversa com problema não impede as outras
        console.warn('[meta-sync] conversa pulada:', graphError(e)?.message || e.message)
      }
      if (job.conversations + job.skipped >= MAX_CONVS) return
    }
    after = page.paging?.next ? page.paging?.cursors?.after : null
  } while (after)
}

const view = (job) => job && {
  state: job.state, conversations: job.conversations, messages: job.messages, skipped: job.skipped,
  error: job.error, nextAt: job.nextAt, finishedAt: job.finishedAt,
}
const status = (userId, channel) => view(jobs.get(`${userId}:${channel}`)) || { state: 'idle' }

// Começa (ou devolve a que já está em andamento). `attempt` conta as novas tentativas automáticas.
function start(ctx, deps = {}, attempt = 0) {
  const key = `${ctx.userId}:${ctx.channel}`
  const current = jobs.get(key)
  if (current?.state === 'running') return view(current)
  clearTimeout(current?.timer)
  const d = { get: axios.get, store: storeThread, sleep, ...deps }
  const job = { state: 'running', conversations: 0, messages: 0, skipped: 0, error: null, nextAt: null, finishedAt: null }
  jobs.set(key, job)
  job.promise = run(ctx, job, d).then(() => { job.state = 'done' }).catch((e) => {
    const busy = !e.blocked && isMetaBusy(e)
    console.warn(`[meta-sync] ${ctx.channel}:`, graphError(e)?.message || e.message)
    if (busy && RETRY_MIN[attempt]) {
      const ms = RETRY_MIN[attempt] * 60_000
      job.state = 'waiting'
      job.nextAt = new Date(Date.now() + ms).toISOString()
      job.timer = setTimeout(async () => {
        const fresh = await Promise.resolve(ctx.reload ? ctx.reload() : ctx).catch(() => null) // desconectou nesse meio tempo?
        job.state = 'error'
        if (fresh) start(fresh, deps, attempt + 1)
      }, ms)
      job.timer.unref?.()
    } else job.state = e.blocked ? 'blocked' : 'error'
    job.error = busy
      ? 'A Meta não conseguiu entregar a lista de conversas antigas desta conta (o tempo esgota do lado dela).'
      : graphError(e)?.message || e.message
  }).finally(() => {
    job.finishedAt = new Date().toISOString()
    emitToUser(ctx.userId, 'meta_sync', { channel: ctx.channel, ...view(job) })
    if (job.messages) emitToUser(ctx.userId, 'history_synced', { conversations: job.conversations, messages: job.messages })
  })
  return view(job)
}

function cancel(userId, channel) {
  const key = `${userId}:${channel}`
  clearTimeout(jobs.get(key)?.timer)
  jobs.delete(key)
}

module.exports = {
  forgetAccess, checkAccess, NO_ACCESS_MSG, _access: access, start, status, cancel, parseThread, onlyNew, isMetaBusy, _jobs: jobs }
