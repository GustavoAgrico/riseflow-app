// Repasse das chamadas supabase.from() do frontend para o PostgREST usando a
// service key. O PostgREST rejeita os JWTs de usuário ("issued at future"),
// então o isolamento por tenant é feito AQUI: toda leitura/escrita é presa ao
// user_id do JWT do proxy (req.user.sub).
const { Router } = require('express')
const { supabase, isConfigured } = require('../supabaseClient')
const { emitSalesUpdate, emitConversationNote, recheckMembers } = require('../realtime')
const senderName = require('../team/senderName')
const origin = require('../crm/origin')
const { encryptSecret } = require('../secretCrypto')
const teamSession = require('../team/session')
const { pagedFetch } = require('../restPaging')

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env
const router = Router()

const USER_TABLES = new Set([
  'activity_logs', 'all_deals', 'attendant_config', 'calls', 'campaigns', 'clients', 'companies', 'contacts', 'deals',
  'conversation_notes', 'conversations', 'crm_tasks', 'flows', 'integrations', 'invoices', 'knowledge_base',
  'lead_scores', 'meetings', 'messages', 'niche_config', 'notes', 'notifications',
  'pipeline_stages', 'products', 'projects', 'proposals', 'sales_opportunities', 'push_subscriptions', 'sales_goals', 'schedules', 'settings',
  'team_members', 'team_queues', 'templates', 'usage', 'user_preferences',
])
// Plano/limite só mudam pelo servidor (webhook de pagamento). Chaves de IA só pela
// rota /api/ai-keys (gravadas cifradas; o navegador nunca recebe o valor).
const AI_KEY_FIELDS = ['anthropic_key', 'openai_key', 'groq_key', 'gemini_key']
const PROTECTED_FIELDS = {
  usage: ['plan', 'messages_limit', 'messages_sent', 'created_at', 'trial_started_at'],
  settings: [...AI_KEY_FIELDS, 'calendar_token'],
}
const HIDDEN_ON_READ = { settings: [...AI_KEY_FIELDS, 'wa_access_token', 'wa_verify_token', 'evolution_key', 'calendar_token'] }
// Segredos dentro de integrations.config (token do bot, da página, senha do e-mail, OAuth do Google…).
const SECRET_KEY = /(token|secret|pass|senha|api_?key|private_?key|credential)/i
const SECRET_COLUMNS = { ...HIDDEN_ON_READ, integrations: ['config'] }

const redact = (v) => {
  if (Array.isArray(v)) return v.map(redact)
  if (!v || typeof v !== 'object') return v
  return Object.fromEntries(Object.entries(v).filter(([k]) => !SECRET_KEY.test(k)).map(([k, x]) => [k, redact(x)]))
}

const SCREEN_INTEGRATIONS = ['email', 'whatsapp', 'ai']

// Renomear a coluna no select (a:groq_key, t:config->>page_token) ou filtrar por ela
// contornaria o corte feito na resposta: recusa.
function touchesSecret(table, params) {
  const cols = SECRET_COLUMNS[table]
  if (!cols) return false
  const name = new RegExp(`(^|[^a-z_])(${cols.join('|')})([^a-z_]|$)`, 'i')
  for (const [k, v] of params) {
    if (k === 'select') {
      for (const item of v.split(',')) if (name.test(item) && item.trim().replace(/"/g, '') !== item.trim().match(/[a-z_]+/i)?.[0]) return true
    } else if (k !== 'columns' && (name.test(k) || (/^(not\.)?(or|and)$/i.test(k) && name.test(v)) || (k === 'order' && name.test(v)))) return true
  }
  return false
}

// Remove campos que o navegador não pode ver (ex.: chaves de IA) da resposta.
function hideFields(table, text) {
  const hidden = SECRET_COLUMNS[table]
  if (!hidden || !text) return text
  try {
    const data = JSON.parse(text)
    const strip = (r) => {
      if (r && typeof r === 'object') for (const f of hidden) { if (table === 'integrations') { if (f in r) r[f] = redact(r[f]) } else delete r[f] }
      return r
    }
    return JSON.stringify(Array.isArray(data) ? data.map(strip) : strip(data))
  } catch { return 'null' } // formato inesperado: melhor não devolver nada do que vazar
}

const FORWARD_REQ_HEADERS = ['accept', 'prefer', 'range', 'range-unit', 'accept-profile', 'content-profile']
const FORWARD_RES_HEADERS = ['content-range', 'content-type', 'preference-applied']

function sanitizeRow(table, row, userId) {
  const out = { ...row, user_id: userId }
  delete out.organization_id // o banco deriva do user_id (gatilho rf_set_org)
  for (const f of PROTECTED_FIELDS[table] || []) delete out[f]
  // Senha do e-mail (SMTP) chega da tela em texto: grava cifrada.
  if (table === 'integrations' && out.config && typeof out.config === 'object' && typeof out.config.pass === 'string' && !out.config.pass.startsWith('enc:')) {
    out.config = { ...out.config, pass: encryptSecret(out.config.pass) }
  }
  return out
}

async function campaignIdsOf(userId) {
  const { data } = await supabase.from('campaigns').select('id').eq('user_id', userId)
  return (data || []).map(c => c.id)
}

// Recursos embutidos no select (ex.: "*, clients(name)") são lidos por chave
// estrangeira, SEM o filtro de user_id da tabela principal. Uma linha minha que
// aponte para o id de outra conta exporia essa conta. Por isso: só um nível,
// só tabelas por usuário, e cada embutido recebe <nome>.user_id=eq.<sub>.
function embeddedResources(select) {
  const out = []
  let depth = 0, start = 0
  const items = []
  for (let i = 0; i <= select.length; i++) {
    const ch = select[i]
    if (ch === '(') depth++
    else if (ch === ')') depth--
    if ((ch === ',' && depth === 0) || i === select.length) { items.push(select.slice(start, i).trim()); start = i + 1 }
    if (depth < 0) return { error: 'select inválido' }
  }
  if (depth !== 0) return { error: 'select inválido' }
  for (const item of items) {
    const open = item.indexOf('(')
    if (open < 0) continue
    const head = item.slice(0, open).trim()
    const inner = item.slice(open + 1, item.lastIndexOf(')'))
    if (inner.includes('(')) return { error: 'Relacionamento aninhado não permitido' }
    if (head.startsWith('...')) return { error: 'Relacionamento não permitido' }
    const colon = head.search(/(?<!:):(?!:)/)
    const alias = colon >= 0 ? head.slice(0, colon).trim() : ''
    const target = (colon >= 0 ? head.slice(colon + 1) : head).split('!')[0].trim()
    if (!USER_TABLES.has(target) || SECRET_COLUMNS[target]) return { error: `Relacionamento com '${target}' não permitido` }
    out.push(alias || target)
  }
  return { names: out }
}

// Regras de isolamento por conta (função pura, testada em restProxy.test.js).
// Devolve { status, message } quando a chamada é recusada, ou o que mandar ao PostgREST.
function scopeRequest({ table, method, params, body, headers, userId, campaignIds = [] }) {
  // PUT no PostgREST é upsert pela chave primária, sem filtro de dono: trocaria a
  // linha de outra conta. O supabase-js não usa PUT (upsert vai por POST).
  if (method === 'PUT') return { status: 405, message: 'Método não permitido' }
  // Uso do plano: quem conta é o servidor (server/usage.js). Pela tela só dá para ler e criar a linha inicial.
  if (table === 'usage' && (method === 'PATCH' || method === 'DELETE')) return { status: 403, message: 'O uso do plano é contado pelo servidor.' }
  if (touchesSecret(table, params)) return { status: 403, message: 'Campo protegido.' }
  // Canais com token (Meta, Telegram, WhatsApp oficial, Google) só são gravados pelas rotas
  // /connect, que conferem o token. Gravar o id da página de outra conta aqui desviaria as
  // mensagens dela. Pela tela entram só estes tipos; nos outros, apenas desconectar (config vazia).
  if (table === 'integrations' && body) {
    const rows = Array.isArray(body) ? body : [body]
    const filled = (c) => c != null && (typeof c !== 'object' || Object.keys(c).length > 0)
    if (rows.some(r => (method === 'PATCH' ? ('config' in r || 'type' in r) : filled(r?.config) && !SCREEN_INTEGRATIONS.includes(r?.type)))) {
      return { status: 403, message: 'Conecte este canal pela tela de Integrações.' }
    }
  }

  const select = params.get('select')
  if (select && select.includes('(')) {
    const emb = embeddedResources(select)
    if (emb.error) return { status: 403, message: emb.error }
    for (const name of emb.names) {
      params.delete(`${name}.user_id`)
      params.append(`${name}.user_id`, `eq.${userId}`)
    }
  }

  if (USER_TABLES.has(table)) {
    // O cliente às vezes filtra por user.id (membro) e às vezes por ownerUserId;
    // o escopo real é sempre o sub do JWT. Outros operadores (ex.: neq) ficam.
    for (const v of params.getAll('user_id')) if (v.startsWith('eq.')) params.delete('user_id', v)
    if (method !== 'POST') params.append('user_id', `eq.${userId}`)
    if (body !== undefined) {
      const clean = r => sanitizeRow(table, r, userId)
      body = Array.isArray(body) ? body.map(clean) : clean(body)
      if (method === 'PATCH') delete body.user_id
    }
    // Upsert cujo conflito não é por user_id poderia sobrescrever linha de outro tenant.
    const prefer = headers.prefer || ''
    const onConflict = params.get('on_conflict') || ''
    if (method === 'POST' && prefer.includes('resolution=merge-duplicates') && (table === 'usage' || !onConflict.split(',').map(s => s.trim()).includes('user_id'))) {
      headers.prefer = prefer.replace('resolution=merge-duplicates', 'resolution=ignore-duplicates')
    }
  } else if (table === 'profiles') {
    const isRead = method === 'GET' || method === 'HEAD'
    if (!isRead && method !== 'PATCH') return { status: 403, message: 'Operação não permitida' }
    params.delete('id')
    params.append('id', `eq.${userId}`)
    if (body) { body = { ...body }; delete body.id; delete body.plan }
  } else if (table === 'campaign_messages') {
    if (method === 'POST') {
      const rows = Array.isArray(body) ? body : [body]
      if (rows.some(r => !r || !campaignIds.includes(r.campaign_id))) return { status: 403, message: 'Campanha não pertence ao usuário' }
    } else {
      params.append('campaign_id', `in.(${campaignIds.length ? campaignIds.join(',') : '00000000-0000-0000-0000-000000000000'})`)
      if (method === 'PATCH' && body && !Array.isArray(body)) { body = { ...body }; delete body.campaign_id }
    }
  } else {
    return { status: 403, message: `Tabela '${table}' não permitida` }
  }
  return { params, body, headers }
}

router.all('/:table', async (req, res) => {
  if (!isConfigured) return res.status(503).json({ message: 'Supabase não configurado' })
  const { table } = req.params
  const userId = req.user?.sub
  if (!userId) return res.status(401).json({ message: 'Não autenticado' })

  const method = req.method.toUpperCase()
  const isRead = method === 'GET' || method === 'HEAD'
  const rawParams = new URLSearchParams(req.originalUrl.split('?')[1] || '')

  const rawBody = ['POST', 'PATCH', 'PUT'].includes(method) ? req.body : undefined
  const rawHeaders = {
    apikey: SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
  }
  for (const h of FORWARD_REQ_HEADERS) if (req.headers[h]) rawHeaders[h] = req.headers[h]
  if (rawBody !== undefined) rawHeaders['content-type'] = 'application/json'
  // Só JSON: em CSV/texto o corte dos campos secretos não funcionaria.
  if (rawHeaders.accept && !/json/i.test(rawHeaders.accept)) rawHeaders.accept = 'application/json'

  const campaignIds = table === 'campaign_messages' ? await campaignIdsOf(userId) : []
  const scoped = scopeRequest({ table, method, params: rawParams, body: rawBody, headers: rawHeaders, userId, campaignIds })
  if (scoped.status) return res.status(scoped.status).json({ message: scoped.message })
  const { params, headers } = scoped
  let { body } = scoped

  try {
    // Quem enviou (Painel da Equipe): o servidor carimba o nome do atendente logado.
    if (table === 'messages' && body !== undefined && (method === 'POST' || method === 'PATCH')) {
      body = await senderName.stampForUser(body, req.user, method)
    }
    // Lead criado pela tela (ex.: Chat → salvar contato): nasce com origem (canal do contato).
    // Upsert (merge-duplicates) fica de fora: poderia sobrescrever a origem de quem já existe.
    if (table === 'clients' && method === 'POST' && body && typeof body === 'object' && !String(headers?.prefer || headers?.Prefer || '').includes('merge-duplicates')) {
      body = Array.isArray(body) ? body.map(r => origin.withOrigin(r, 'contact')) : origin.withOrigin(body, 'contact')
    }
    const qs = params.toString()
    const upstream = await pagedFetch(`${SUPABASE_URL}/rest/v1/${encodeURIComponent(table)}${qs ? `?${qs}` : ''}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
    res.status(upstream.status)
    for (const h of FORWARD_RES_HEADERS) {
      const v = upstream.headers.get(h)
      if (v) res.set(h, v)
    }
    const text = hideFields(table, await upstream.text())
    if (upstream.status >= 400) console.warn(`[rest-proxy] ${method} ${table} → ${upstream.status}: ${text.slice(0, 200)}`)
    else if (!isRead) {
      emitSalesUpdate(userId, table)
      if (table === 'team_members') { teamSession.forget(); recheckMembers(userId).catch(() => {}) }
      if (table === 'conversation_notes' && method === 'POST') {
        // Com Prefer: return=representation a resposta traz as linhas (com id).
        let rows = body
        try { const parsed = JSON.parse(text); if (parsed) rows = parsed } catch { /* corpo vazio */ }
        emitConversationNote(userId, rows)
      }
    }
    res.send(text)
  } catch (e) {
    console.error(`[rest-proxy] ${method} ${table}:`, e.message)
    res.status(502).json({ message: 'Banco de dados indisponível agora. Tente de novo.' })
  }
})

module.exports = router
module.exports.scopeRequest = scopeRequest
module.exports.hideFields = hideFields
module.exports.touchesSecret = touchesSecret
module.exports.sanitizeRow = sanitizeRow
module.exports.embeddedResources = embeddedResources
module.exports.USER_TABLES = USER_TABLES
