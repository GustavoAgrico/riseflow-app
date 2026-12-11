// /api/scheduling-agent — Agente de Agendamento no WhatsApp (página /agente-agendamento).
const { Router } = require('express')
const { supabase, isConfigured } = require('../supabaseClient')
const agent = require('../schedulingAgent/agent')
const slots = require('../schedulingAgent/slots')

const router = Router()
const guard = (req, res, next) => (isConfigured ? next() : res.status(503).json({ error: 'Supabase não configurado' }))

function fail(res, e, fallback) {
  const msg = e?.message || ''
  if (/scheduling_agent|contact_phone|reminder_sent_at/.test(msg) && /exist|find|schema cache|column/i.test(msg)) {
    return res.status(503).json({ error: 'Falta rodar a migração supabase/scheduling_agent.sql no Supabase.', missingMigration: true })
  }
  res.status(e?.status || 500).json({ error: e?.status ? msg : fallback })
  if (!e?.status) console.error('[scheduling-agent]', msg)
}

// Configuração + próximos horários marcados pelo agente + números da semana.
router.get('/', guard, async (req, res) => {
  const userId = req.user.sub
  try {
    const config = (await agent.getConfig(userId)) || { ...agent.normalizeConfig({}), saved: false }
    const today = slots.brtNow().date
    const { data: upcoming, error } = await supabase.from('meetings')
      .select('id, title, date, time, duration, service, client_name, contact_phone, status, source, reminder_sent_at, confirmed_at, created_at')
      .eq('user_id', userId).in('source', ['agente', 'teste']).gte('date', today).order('date').order('time').limit(50)
    if (error) throw error
    const weekAgo = new Date(Date.now() - 7 * 86400_000).toISOString()
    const { count: week } = await supabase.from('meetings').select('id', { count: 'exact', head: true })
      .eq('user_id', userId).eq('source', 'agente').gte('created_at', weekAgo)
    res.json({ config, upcoming: upcoming || [], stats: { booked_7d: week || 0 }, defaultReminder: agent.DEFAULT_REMINDER })
  } catch (e) { fail(res, e, 'Erro ao carregar o agente de agendamento.') }
})

router.put('/', guard, async (req, res) => {
  try { res.json({ config: await agent.saveConfig(req.user.sub, req.body || {}) }) } catch (e) { fail(res, e, 'Erro ao salvar.') }
})

// Conversa de teste na tela (não envia nada no WhatsApp; horários marcados ficam como [Teste]).
router.post('/test', guard, async (req, res) => {
  const text = String(req.body?.text || '').trim().slice(0, 1500)
  if (!text) return res.status(400).json({ error: 'Escreva uma mensagem.' })
  try { res.json(await agent.sandboxTurn(req.user.sub, text)) } catch (e) {
    if (e?.name === 'NoProviderError') return res.status(400).json({ error: 'Nenhuma chave de IA cadastrada. Coloque uma em Configurações → API & Webhooks (a do Groq é grátis).' })
    if (e?.name === 'KeysRejectedError') return res.status(400).json({ error: `${e.message} Atualize em Configurações → API & Webhooks.` })
    fail(res, e, 'O teste falhou. Tente de novo.')
  }
})

router.delete('/test', guard, async (req, res) => {
  const userId = req.user.sub
  agent.resetSandbox(userId)
  // Apaga os horários de teste para não ocuparem a agenda.
  const { error } = await supabase.from('meetings').delete().eq('user_id', userId).eq('source', 'teste')
  if (error) return fail(res, error, 'Erro ao limpar o teste.')
  res.json({ ok: true })
})

// Situação de um horário (confirmado, cancelado, concluído, faltou).
router.patch('/appointments/:id', guard, async (req, res) => {
  const status = String(req.body?.status || '')
  if (!['agendado', 'confirmado', 'cancelado', 'concluido', 'faltou'].includes(status)) return res.status(400).json({ error: 'Situação inválida.' })
  try {
    const patch = { status, ...(status === 'confirmado' ? { confirmed_at: new Date().toISOString() } : {}) }
    const { data: before } = await supabase.from('meetings').select('*').eq('id', req.params.id).eq('user_id', req.user.sub).maybeSingle()
    const { data, error } = await supabase.from('meetings').update(patch).eq('id', req.params.id).eq('user_id', req.user.sub).select('id, status').maybeSingle()
    if (error) throw error
    if (!data) return res.status(404).json({ error: 'Horário não encontrado.' })
    require('../googleCalendar').kick(req.user.sub)
    const client_notice = status === 'cancelado' ? await require('../schedulingAgent/reschedule').notifyCancel(req.user.sub, before).catch(() => null) : null
    res.json({ ...data, client_notice })
  } catch (e) { fail(res, e, 'Erro ao atualizar o horário.') }
})

module.exports = router
