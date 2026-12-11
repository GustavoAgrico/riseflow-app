// /api/voice-agent — Agente de Ligação com motor próprio (server/voiceAgent).
const express = require('express')
const { supabase } = require('../supabaseClient')
const agent = require('../voiceAgent/agent')
const telephony = require('../voiceAgent/telephony')
const { VOICES } = require('../voiceAgent/live')

const router = express.Router()

const fail = (res, e, fallback) => {
  if (agent.isMissing(e)) return res.status(503).json({ error: 'Rode supabase/voice_agent.sql no Supabase.', missingMigration: true })
  res.status(e.status || 500).json({ error: e.status ? e.message : fallback })
  if (!e.status) console.warn('[ligação] rota:', e.message)
}

router.get('/', async (req, res) => {
  const userId = req.user.sub
  try {
    const cfg = await agent.getConfig(userId)
    const since7 = new Date(Date.now() - 7 * 86_400_000).toISOString()
    const [{ data: calls, error }, sched, tel, phoneSt] = await Promise.all([
      supabase.from('ai_calls').select('id, client_id, meeting_id, to_number, status, purpose, outcome, summary, score, next_step, duration_secs, error, created_at, transcript')
        .eq('user_id', userId).eq('engine', 'proprio').order('created_at', { ascending: false }).limit(40),
      require('../schedulingAgent/agent').getConfig(userId).catch(() => null),
      telephony.status(userId, cfg),
      cfg.saved ? telephony.phoneStatus(userId) : { registered: false },
    ])
    if (error) throw error
    const ids = [...new Set((calls || []).map(c => c.client_id).filter(Boolean))]
    const { data: clients } = ids.length ? await supabase.from('clients').select('id, name').in('id', ids).eq('user_id', userId) : { data: [] }
    const names = Object.fromEntries((clients || []).map(c => [c.id, c.name]))
    const recent = (calls || []).filter(c => c.created_at >= since7)
    res.json({
      config: agent.publicConfig(cfg),
      telephony: tel,
      phone: cfg.saved && telephony.enabled() ? { ...telephony.phoneLogin(userId), ...phoneSt } : null,
      schedulingReady: !!sched?.services?.length,
      voices: VOICES,
      calls: (calls || []).map(c => ({ ...c, client_name: names[c.client_id] || null })),
      stats: {
        calls_7d: recent.length,
        answered_7d: recent.filter(c => c.status === 'done' && !['nao_atendeu', 'caixa_postal'].includes(c.outcome)).length,
        booked_7d: recent.filter(c => ['agendado', 'remarcado'].includes(c.outcome)).length,
        confirmed_7d: recent.filter(c => c.outcome === 'confirmado').length,
      },
    })
  } catch (e) { fail(res, e, 'Erro ao carregar o agente de ligação.') }
})

router.put('/', async (req, res) => {
  try {
    const cfg = await agent.saveConfig(req.user.sub, req.body || {})
    let sync = null
    try { sync = await telephony.sync() } catch (e) { sync = { ok: false, reason: e.message } }
    res.json({ config: agent.publicConfig(cfg), sync })
  } catch (e) { fail(res, e, 'Erro ao salvar.') }
})

// Celular de teste: garante a configuração da conta e carrega o ramal do app no Asterisk.
router.post('/phone', async (req, res) => {
  const userId = req.user.sub
  try {
    if (!telephony.enabled()) throw agent.httpError(503, 'O servidor de telefonia ainda não foi instalado.')
    const cfg = await agent.getConfig(userId)
    if (!cfg.saved) {
      const { error } = await supabase.from('voice_agent').upsert({ user_id: userId }, { onConflict: 'user_id' })
      if (error) throw error
    }
    await telephony.sync()
    res.json({ phone: { ...telephony.phoneLogin(userId), ...(await telephony.phoneStatus(userId)) } })
  } catch (e) { fail(res, e, 'Erro ao ativar o celular de teste.') }
})

// Liga para o app do celular de teste: { purpose, name }
router.post('/test-call', async (req, res) => {
  const { purpose, name } = req.body || {}
  try {
    if (!agent.PURPOSES.includes(purpose)) throw agent.httpError(400, 'Escolha o objetivo da ligação.')
    const row = await telephony.placeTestCall({ userId: req.user.sub, purpose, name })
    res.status(201).json({ call: row })
  } catch (e) { fail(res, e, 'Erro ao ligar para o app.') }
})

// Ligar agora: { purpose, client_id } | { purpose: 'confirmar', meeting_id } | { purpose, phone, name }
router.post('/call', async (req, res) => {
  const userId = req.user.sub
  const { purpose, client_id: clientId, meeting_id: meetingId, phone, name } = req.body || {}
  try {
    if (!agent.PURPOSES.includes(purpose)) throw agent.httpError(400, 'Escolha o objetivo da ligação.')
    let target
    if (meetingId) target = await agent.targetFromMeeting(userId, meetingId)
    else if (clientId) target = await agent.targetFromClient(userId, clientId)
    else {
      if (agent.digits(phone).length < 10) throw agent.httpError(400, 'Informe um telefone com DDD.')
      const client = await require('../crmActions').ensureClient(userId, { phone, name })
      target = await agent.targetFromClient(userId, client.id)
    }
    if (purpose === 'confirmar' && !target.meeting) throw agent.httpError(400, 'Para confirmar, escolha um agendamento.')
    const row = await telephony.placeCall({ userId, purpose, target })
    res.status(201).json({ call: row })
  } catch (e) { fail(res, e, 'Erro ao ligar.') }
})

module.exports = router
