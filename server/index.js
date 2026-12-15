// RiseFlow — proxy seguro da Evolution API.
// A API key da Evolution fica só no servidor; o frontend fala com este proxy via JWT.
const path = require('path')
require('dotenv').config({ path: path.join(__dirname, '.env') })

const http = require('http')
const fs = require('fs')
const express = require('express')
const compression = require('compression')
const cors = require('cors')
const jwt = require('jsonwebtoken')
const { Server } = require('socket.io')

const auth = require('./middleware/auth')
const { supabase, isConfigured } = require('./supabaseClient')
const chatsRoutes = require('./routes/chats')
const messagesRoutes = require('./routes/messages')
const contactsRoutes = require('./routes/contacts')
const instanceRoutes = require('./routes/instance')
const emailRoutes = require('./routes/email')
const telegramRoutes = require('./routes/telegram')
const metaRoutes = require('./routes/meta')
const createWebhookRouter = require('./routes/webhook')
const billingRoutes = require('./routes/billing')
const aiRoutes = require('./routes/ai')
const legalRoutes = require('./routes/legal')
const calendarRoutes = require('./routes/calendar')
const pushRoutes = require('./routes/push')
const clientsRoutes = require('./routes/clients')
const { deals: dealsRoutes, companies: companiesRoutes } = require('./routes/deals')
const crmAutomationsRoutes = require('./routes/crmAutomations')
const crmReportsRoutes = require('./routes/crmReports')
const pipelineRoutes = require('./routes/pipeline')
const proposalsRoutes = require('./routes/proposals')
const meetingsRoutes = require('./routes/meetings')
const aiCallsRoutes = require('./routes/aiCalls')
const prospectingRoutes = require('./routes/prospecting')
const aiCallSettingsRoutes = require('./routes/aiCallSettings')
const aiCallQueue = require('./aiCallQueue')
const agentsRoutes = require('./routes/agents')
const approvalsRoutes = require('./routes/approvals')
const salesPilotRoutes = require('./routes/salesPilot')
const leadAgentRoutes = require('./routes/leadAgent')
const commentDmRoutes = require('./routes/commentDm')
const lgpdRoutes = require('./routes/lgpd')
const routingRoutes = require('./routes/routing')
const teamRoutes = require('./routes/team')
const agentsWorker = require('./agents/worker')
const { userRoom } = require('./realtime')
const restProxy = require('./routes/restProxy')
const orgRoutes = require('./routes/org')
const mfaRoutes = require('./routes/mfa')
const aiKeysRoutes = require('./routes/aiKeys')
const memoryRoutes = require('./routes/memory')
const mfa = require('./mfa')
const orgs = require('./orgs')
const accessRequestsRoutes = require('./routes/accessRequests')
const telegram = require('./telegramClient')
const metaClient = require('./metaClient')
const whatsappCloud = require('./whatsappCloudClient')
const whatsappCloudRoutes = require('./routes/whatsappCloud')
const { handleIncomingMessage, setIo: setFlowEngineIo } = require('./flowEngine')
const { aiRespond } = require('./aiAttendant')
const campaignEngine = require('./campaignEngine')
const scheduleEngine = require('./scheduleEngine')

const {
  PORT = 3333,
  JWT_SECRET,
  CORS_ORIGIN = 'http://localhost:3000',
  NODE_ENV,
  WEBHOOK_TOKEN,
} = process.env

const IS_PROD = NODE_ENV === 'production'

if (!JWT_SECRET) {
  console.error('[fatal] JWT_SECRET ausente no .env. Encerrando.')
  process.exit(1)
}

// B11: em produção o webhook público da Evolution NÃO pode ficar sem token —
// senão qualquer um injeta eventos falsos (dispara funis, gasta créditos de IA,
// forja mensagens no chat). Exige WEBHOOK_TOKEN antes de subir.
if (IS_PROD && !WEBHOOK_TOKEN) {
  console.error('[fatal] WEBHOOK_TOKEN obrigatório em produção (protege POST /api/webhook). Encerrando.')
  process.exit(1)
}

// Express 4 não captura rejeições de handlers async; sem isto o Node 22
// encerra o processo e o Render fica fora até reiniciar.
process.on('unhandledRejection', (err) => {
  console.error('[unhandledRejection]', err?.stack || err)
})

const app = express()
const server = http.createServer(app)

// Render (e outros proxies como Nginx/Heroku) terminam TLS antes do Node.
// Sem isso, req.protocol retorna 'http' mesmo em produção HTTPS, quebrando
// o redirect_uri do OAuth da Meta.
app.set('trust proxy', 1)

// Compressão gzip de TODAS as respostas. Sem isto, o bundle principal (~817 KB)
// e os chunks (charts/reactflow) trafegam crus; no instance free do Render
// (0.1 CPU / 512 MB) o burst de ~1,5 MB no load da página abortava requisições
// intermitentemente (assets voltavam 500 → React não montava → tela branca).
// Com gzip o payload cai ~4x (~400 KB) e o instance dá conta. Comprime só a
// resposta — não toca no req.rawBody usado no HMAC do webhook da Meta.
app.use(compression())

// B19: headers de segurança em TODAS as respostas (o dev server do Vite já os
// enviava, mas a produção — Express servindo dist/ + API — não). Sem helmet para
// não adicionar dependência; os mesmos quatro headers do vite.config.js.
app.use((req, res, next) => {
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-XSS-Protection', '1; mode=block')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  next()
})

// CORS: apenas as origens listadas no .env (localhost:3000 em dev).
const allowedOrigins = CORS_ORIGIN.split(',').map((o) => o.trim())

// WebSocket: empurra eventos da Evolution (via webhook) para o frontend em tempo real.
const io = new Server(server, {
  cors: { origin: allowedOrigins, credentials: true },
})
setFlowEngineIo(io)
require('./realtime').setIo(io)
io.on('connection', (socket) => {
  console.log(`[socket] cliente conectado: ${socket.id}`)
  let presenceMemberId = null

  // Autentica o socket com o JWT do proxy e põe na sala da conta. Eventos com conteúdo
  // (agentes, transferências) vão só para a sala; o broadcast global fica para quem
  // ainda não se autenticou (compatível com abas abertas antes da atualização).
  socket.on('authenticate', ({ token } = {}) => {
    try {
      const payload = jwt.verify(String(token || ''), JWT_SECRET, { clockTolerance: 30 })
      if (!payload?.sub) throw new Error('token sem conta')
      if (socket.data.userId && socket.data.userId !== payload.sub) socket.leave(userRoom(socket.data.userId))
      socket.data.userId = payload.sub
      socket.join(userRoom(payload.sub))
      socket.emit('authenticated', { ok: true })
    } catch {
      socket.emit('authenticated', { ok: false })
    }
  })
  const emitScoped = (event, payload) => (
    socket.data.userId ? io.to(userRoom(socket.data.userId)).emit(event, payload) : io.emit(event, payload)
  )

  // Presença automática: um MEMBRO da equipe anuncia 'online' ao conectar; ao
  // cair a conexão, volta a 'offline'. O dono (tela Equipe) recebe 'team_status'
  // em tempo real. (MVP: não conta múltiplas abas — última desconexão = offline.)
  socket.on('presence_online', async ({ memberId } = {}) => {
    if (!memberId || !isConfigured) return
    presenceMemberId = memberId
    try {
      await supabase.from('team_members').update({ status: 'online' }).eq('id', memberId)
      emitScoped('team_status', { memberId, status: 'online' })
      // Quem estava esperando na fila pode ir para quem acabou de entrar.
      if (socket.data.userId) require('./team/routing').drain(socket.data.userId).catch(() => {})
    } catch (e) { console.warn('[presence] online falhou:', e?.message ?? e) }
  })

  socket.on('disconnect', async () => {
    console.log(`[socket] cliente saiu: ${socket.id}`)
    if (presenceMemberId && isConfigured) {
      try {
        await supabase.from('team_members').update({ status: 'offline' }).eq('id', presenceMemberId)
        emitScoped('team_status', { memberId: presenceMemberId, status: 'offline' })
      } catch (e) { console.warn('[presence] offline falhou:', e?.message ?? e) }
    }
  })

  // Teste do agente de ligação pelo microfone do navegador (voiceAgent/browserTest.js).
  require('./voiceAgent/browserTest').attach(socket)

  // Transferência manual disparada pelo frontend: repassa à equipe da MESMA conta.
  // Socket sem login não repassa (antes ia para todas as contas — e qualquer um
  // podia forjar um aviso de transferência para todo mundo).
  socket.on('transfer_request', (data) => {
    console.log('[socket] transfer_request recebido de', socket.id, '→', data?.agentName)
    if (!socket.data.userId) return
    emitScoped('transfer_notification', {
      ...data,
      source: 'manual',
      timestamp: data.timestamp || new Date().toISOString(),
    })
  })
})
app.use(
  cors({
    origin: (origin, cb) => {
      // Permite ferramentas sem Origin (curl, Postman) e as origens da allowlist.
      if (!origin || allowedOrigins.includes(origin)) return cb(null, true)
      // Origem fora da allowlist: NÃO lança erro. O Vite marca todos os assets
      // como crossorigin (`<script type=module crossorigin>`, `<link crossorigin>`),
      // então o browser pede o próprio frontend em modo CORS, enviando a Origin
      // do app. Se CORS_ORIGIN não incluir essa Origin, um `throw` aqui virava
      // 500 em TODO asset → React não montava → tela branca no Render.
      // `cb(null, false)` segue sem cabeçalho ACAO: requisições same-origin (o
      // próprio app) passam; leitura cross-origin real continua barrada pelo browser.
      cb(null, false)
    },
    credentials: true,
    // O site (pages.dev) fala com a API em outro domínio: sem expor isto, toda contagem vinha 0.
    exposedHeaders: ['Content-Range'],
  })
)

// rawBody: necessário para validar a assinatura X-Hub-Signature-256 da Meta
// (o HMAC é calculado sobre o corpo CRU, antes do parse).
app.use(express.json({ limit: '5mb', verify: (req, res, buf) => { req.rawBody = buf } }))

// Healthcheck (público).
app.get('/health', (req, res) => res.json({ ok: true, ts: Date.now() }))

// Login do proxy: troca um access token do Supabase Auth por um JWT curto do
// proxy. O JWT carrega `sub` = id real do usuário no Supabase; as rotas derivam
// o dono a partir dele, nunca do body (ver B14 na auditoria).
//
// O caminho legado por e-mail (sem senha, sem validação) só continua ativo FORA
// de produção, como conveniência de dev. Em produção ele é recusado.
app.post('/api/auth/login', async (req, res) => {
  const { token: supabaseToken, email } = req.body || {}

  // Caminho seguro: valida o token do Supabase e deriva o usuário dele.
  if (supabaseToken && isConfigured) {
    try {
      const { data, error } = await supabase.auth.getUser(supabaseToken)
      if (error || !data?.user) {
        return res.status(401).json({ error: 'Sessão do Supabase inválida ou expirada.' })
      }

      // Verificação em duas etapas: sem ela, nada de token do proxy (a API fica fechada).
      const second = await mfa.evaluate(data.user, supabaseToken)
      if (!second.satisfied) {
        return res.status(401).json({ error: 'Verificação em duas etapas necessária.', mfa_required: true })
      }

      // Verifica se o usuário é membro de equipe (não o dono da conta).
      // Se for, o JWT carrega sub = user_id do dono para que todas as rotas
      // continuem funcionando com o mesmo escopo de dados.
      let sub = data.user.id
      let extraClaims = {}
      if (isConfigured) {
        const { data: memberRow } = await supabase
          .from('team_members')
          .select('id, user_id')
          .eq('email', data.user.email)
          .neq('user_id', data.user.id)
          .maybeSingle()
        if (memberRow) {
          sub = memberRow.user_id
          extraClaims = { member_id: memberRow.id, member_email: data.user.email }
        }
      }

      // Organização (E2): garante a do dono e o papel de quem entra. Sem a
      // migração rodada, devolve null e o login segue igual.
      const org = await orgs.resolveLogin({ sub, memberId: extraClaims.member_id || null, authUserId: data.user.id })
      if (org) extraClaims = { ...extraClaims, org: org.orgId, org_role: org.role }

      const proxyToken = jwt.sign(
        { sub, email: data.user.email, ...extraClaims },
        JWT_SECRET,
        { expiresIn: '7d' }
      )
      return res.json({ token: proxyToken })
    } catch (err) {
      console.error('[auth] falha ao validar token Supabase:', err?.message ?? err)
      return res.status(401).json({ error: 'Falha ao validar a sessão.' })
    }
  }

  // Sem token válido: em produção, recusa. Em dev, aceita o e-mail (legado).
  if (IS_PROD) {
    return res.status(401).json({ error: 'Autenticação via Supabase obrigatória.' })
  }
  if (!email) return res.status(400).json({ error: 'Campo "token" (Supabase) obrigatório.' })
  const proxyToken = jwt.sign({ email }, JWT_SECRET, { expiresIn: '7d' })
  return res.json({ token: proxyToken })
})

// Webhook da AbacatePay — PÚBLICO (AbacatePay não envia JWT).
app.use('/api/billing/webhook', billingRoutes)

// Webhook da Meta (Messenger/Instagram) — PÚBLICO, mas ANTES do webhook da
// Evolution: o router da Evolution captura POST /:event e engoliria /meta.
// GET = verificação hub.challenge; POST = eventos (assinatura HMAC).
app.use('/api/webhook/meta', metaRoutes.webhookRouter)

// Webhook do WhatsApp Cloud (oficial) — PÚBLICO, antes do catch-all da Evolution.
app.use('/api/webhook/whatsapp', whatsappCloudRoutes.webhookRouter)

// Webhook da Evolution → Socket.io. PÚBLICO (a Evolution não envia JWT),
// por isso é montado ANTES das rotas protegidas.
app.use('/api/webhook', createWebhookRouter(io))

// Webhook do Telegram — PÚBLICO (auth = secret_token oficial da Bot API).
// Montado antes do router autenticado de /api/telegram.
app.use('/api/telegram/webhook', telegramRoutes.webhookRouter)

// OAuth callback da Meta — PÚBLICO (o navegador volta do login sem JWT).
app.use('/api/meta/oauth', metaRoutes.oauthRouter)

// iCal feed público — autenticado por token na URL (assinatura Google Calendar/Apple Calendar).
app.use('/api/calendar', calendarRoutes.feedRouter)

// Aprovar/recusar solicitação de plano — PÚBLICO, autenticado pelo token do link.
app.use('/api/access-requests', accessRequestsRoutes.publicRouter)

// Escritório virtual (Habblaud): pareamento da ponte é público; os eventos usam a chave da ponte (ver routes/office.js).
app.use('/api/office', require('./routes/office'))

// Telegram e Meta: injetam Socket.io + a mesma cadeia IA→funis do WhatsApp.
const incomingHandler = ({ jid, text, pushName, fromMe, userId }) =>
  require('./handoff').gate({ jid, text, pushName, userId })
    .then((held) => (held ? true : require('./schedulingAgent/agent').onIncoming({ jid, text, pushName, fromMe, userId })))
    .then((booked) => (booked ? true : aiRespond({ jid, text, pushName, fromMe, userId })))
    .then((handled) => (handled ? null : handleIncomingMessage({ jid, text, pushName, fromMe, userId })))
telegram.init({ socketIo: io, incomingHandler })
metaClient.init({ socketIo: io, incomingHandler })
whatsappCloud.init({ socketIo: io, incomingHandler })
// Injeta o Socket.io no motor de Lead Ads (emite 'new_lead' para o CRM ao vivo).
require('./metaLeads').setIo(io)

// Rotas de campanhas (pause server-side)
app.post('/api/campaigns/:id/pause', auth, async (req, res) => {
  try {
    await campaignEngine.pauseCampaign(req.params.id)
    res.json({ ok: true })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

app.post('/api/campaigns/:id/send', auth, async (req, res) => {
  try {
    if (!isConfigured) return res.status(503).json({ error: 'Supabase não configurado' })
    const { data: camp } = await supabase.from('campaigns').select('*').eq('id', req.params.id).eq('user_id', req.user.sub).single()
    if (!camp) return res.status(404).json({ error: 'Campanha não encontrada' })
    campaignEngine.runCampaign(camp).catch(() => {})
    res.json({ ok: true, message: 'Campanha iniciada no servidor' })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// Rotas protegidas — auth valida o JWT; dados já são isolados por req.user.sub.
app.use('/api/chats', auth, chatsRoutes)
app.use('/api/messages', auth, messagesRoutes)
app.use('/api/contacts', auth, contactsRoutes)
app.use('/api/instance', auth, instanceRoutes)
app.use('/api/email', auth, emailRoutes)
app.use('/api/telegram', auth, telegramRoutes)
app.use('/api/meta', auth, metaRoutes)
app.use('/api/whatsapp-cloud', auth, whatsappCloudRoutes)
app.use('/api/billing', auth, billingRoutes)
app.use('/api/ai', auth, aiRoutes)
app.use('/api/calendar', auth, calendarRoutes)
app.use('/api/push', auth, pushRoutes)
app.use('/api/clients', auth, clientsRoutes)
app.use('/api/deals', auth, dealsRoutes)
app.use('/api/companies', auth, companiesRoutes)
app.use('/api/crm-automations', auth, crmAutomationsRoutes)
app.use('/api/crm-reports', auth, crmReportsRoutes)
app.use('/api/pipeline', auth, pipelineRoutes)
app.use('/api/proposals', auth, proposalsRoutes)
app.use('/api/meetings', auth, meetingsRoutes)
app.use('/api/google', auth, require('./routes/googleCalendar'))
app.use('/api/ai-calls', auth, aiCallsRoutes)
app.use('/api/prospecting', auth, prospectingRoutes)
app.use('/api/ai-call-settings', auth, aiCallSettingsRoutes)
app.use('/api/agents', auth, agentsRoutes)
app.use('/api/approvals', auth, approvalsRoutes)
app.use('/api/sales-pilot', auth, salesPilotRoutes)
app.use('/api/lead-agent', auth, leadAgentRoutes)
app.use('/api/scheduling-agent', auth, require('./routes/schedulingAgent'))
app.use('/api/handoff', auth, require('./routes/handoff'))
app.use('/api/voice-agent', auth, require('./routes/voiceAgent'))
app.use('/api/comment-dm', auth, commentDmRoutes)
app.use('/api/lgpd', auth, lgpdRoutes)
app.use('/api/routing', auth, routingRoutes)
app.use('/api/team', auth, teamRoutes)
app.use('/api/rest/v1', auth, restProxy)
app.use('/api/org', auth, orgRoutes)
app.use('/api/ai-keys', auth, aiKeysRoutes)
app.use('/api/memory', auth, memoryRoutes)
app.use('/api/me', auth, require('./routes/me'))
app.use('/api/mfa', mfaRoutes) // autentica pelo token do Supabase (ver routes/mfa.js)
app.use('/api/access-requests', auth, accessRequestsRoutes)

// Páginas legais públicas (Política de Privacidade / Exclusão de dados) — exigidas
// pela App Review da Meta. Montadas ANTES do fallback do SPA para terem URL própria.
app.use('/', legalRoutes)

// Produção (Docker/Render): serve o build do frontend (../dist) na mesma porta.
// GET em rota não-/api cai no index.html (SPA fallback) — corrige o "Cannot GET /".
const distDir = path.join(__dirname, '..', 'dist')
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir))
  app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(path.join(distDir, 'index.html')))
  console.log(`[static] servindo frontend de ${distDir}`)
}

// Tratador de erros centralizado: repassa o status/erro do servidor WhatsApp sem vazar a API key.
app.use((err, req, res, next) => {
  if (err.response) {
    // Erro vindo do servidor WhatsApp (Baileys).
    console.error(`[whatsapp ${err.response.status}]`, err.config?.url, err.response.data)
    return res.status(err.response.status).json({
      error: err.response.data?.error || 'Falha no servidor WhatsApp.',
      detail: err.response.data,
    })
  }
  console.error('[server error]', err.message)
  res.status(500).json({ error: 'Erro interno do servidor.' })
})

// Usa server.listen (não app.listen) para o Socket.io compartilhar a porta.
server.listen(PORT, () => {
  console.log(`RiseFlow proxy rodando em http://localhost:${PORT}`)
  console.log(`WebSocket (Socket.io) ativo na mesma porta`)
  console.log(`CORS liberado para: ${allowedOrigins.join(', ')}`)
  // Religa os canais já conectados (integrations).
  telegram.resumeBots()
  metaClient.resumePages()
  whatsappCloud.resumeNumbers()
  // Inicia motor de campanhas: retoma envios interrompidos e verifica agendamentos.
  if (process.env.ENGINES_ENABLED !== 'false') {
    campaignEngine.start()
    require('./team/routing').start()
    scheduleEngine.start()
    require('./prospecting/watcher').start() // busca automática do Pino
    require('./prospecting/outreach').start() // abordagem aprovada: envio devagar, no horário comercial
    require('./insights/memory').start()      // análise de conversas + memória do cliente
    require('./crm/automations').start()      // gatilhos do CRM (fila em crm_automation_runs)
    require('./leadAgent/agent').start()      // agente de qualificação e follow-up (ciclo de 5 min)
    require('./schedulingAgent/agent').start() // agente de agendamento: lembretes da véspera
    require('./googleCalendar').start()        // reuniões → Google Agenda (OAuth direto)
    require('./handoff').start()               // passagem para humano: devolve conversas paradas à IA
    require('./voiceAgent/queue').start() // agente de ligação: telefonia (se instalada) + fila automática
    aiCallQueue.start()
    agentsWorker.start()
  }
})
