const { Router } = require('express')
const { supabase, isConfigured } = require('../supabaseClient')
const { emitSalesUpdate } = require('../realtime')
const crm = require('../crm/core')

const router = Router()

// Membros de equipe já recebem sub = dono da conta no JWT; o "owner" enviado
// pelo frontend é ignorado (aceitá-lo permitiria acessar outra conta).
function resolveOwner(req) {
  return req.user?.sub
}

const guard = (req, res, next) => {
  if (!isConfigured) return res.status(503).json({ error: 'Supabase não configurado' })
  next()
}

// ── Rotas com path fixo ANTES de /:id ──

router.get('/team-members', guard, async (req, res) => {
  try {
    const userId = resolveOwner(req)
    const { data, error } = await supabase
      .from('team_members')
      .select('id,name')
      .eq('user_id', userId)
      .order('name', { ascending: true })
    if (error) throw error
    res.json(data || [])
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

router.get('/tasks', guard, async (req, res) => {
  try {
    const { client_id } = req.query
    if (!client_id) return res.status(400).json({ error: 'client_id obrigatório' })
    const { data, error } = await supabase
      .from('crm_tasks')
      .select('*')
      .eq('user_id', req.user.sub)
      .eq('client_id', client_id)
      .order('done', { ascending: true })
      .order('due_date', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: true })
    if (error) throw error
    res.json(data || [])
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

router.post('/tasks', guard, async (req, res) => {
  try {
    const userId = req.user?.sub
    const { client_id, title, due_date } = req.body
    const { data, error } = await supabase
      .from('crm_tasks')
      .insert({ user_id: userId, client_id, title, due_date: due_date || null })
      .select()
      .single()
    if (error) throw error
    res.json(data)
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

router.patch('/tasks/:id', guard, async (req, res) => {
  try {
    const { owner, user_id, ...fields } = req.body
    const { data, error } = await supabase
      .from('crm_tasks')
      .update(fields)
      .eq('id', req.params.id)
      .eq('user_id', req.user.sub)
      .select()
      .single()
    if (error) throw error
    res.json(data)
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

router.delete('/tasks/:id', guard, async (req, res) => {
  try {
    const { error } = await supabase
      .from('crm_tasks')
      .delete()
      .eq('id', req.params.id)
      .eq('user_id', req.user.sub)
    if (error) throw error
    res.json({ ok: true })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ── CRM detail helpers ──

router.get('/conversations-messages', guard, async (req, res) => {
  try {
    const userId = resolveOwner(req)
    const { phone } = req.query
    if (!phone) return res.json({ messages: [] })
    const cleaned = String(phone).replace(/\D/g, '').slice(-10)
    const { data: convs } = await supabase
      .from('conversations')
      .select('id')
      .eq('user_id', userId)
      .ilike('contact_phone', `%${cleaned}%`)
      .limit(1)
    if (!convs?.length) return res.json({ messages: [] })
    const { data: rows } = await supabase
      .from('messages')
      .select('id, body, text, from_me, created_at, timestamp')
      .eq('conversation_id', convs[0].id)
      .order('created_at', { ascending: false })
      .limit(30)
    res.json({ messages: (rows || []).reverse() })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

router.get('/next-task', guard, async (req, res) => {
  try {
    const { client_id } = req.query
    if (!client_id) return res.json(null)
    const { data } = await supabase
      .from('crm_tasks')
      .select('id, title, due_date')
      .eq('user_id', req.user.sub)
      .eq('client_id', client_id)
      .eq('done', false)
      .not('due_date', 'is', null)
      .order('due_date', { ascending: true })
      .limit(1)
    res.json(data?.[0] || null)
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ── CRUD clients ──

router.get('/', guard, async (req, res) => {
  try {
    const userId = resolveOwner(req)
    const { data, error } = await supabase
      .from('clients')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
    if (error) throw error
    res.json(data || [])
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// Campos que o navegador não escolhe (identidade, dono, datas automáticas).
const LOCKED = ['id', 'user_id', 'organization_id', 'created_at', 'won_at', 'lost_at']
function cleanFields(body = {}) {
  const { owner, allowDuplicate, onDuplicate, ...fields } = body
  for (const k of LOCKED) delete fields[k]
  if ('lost_reason' in fields && fields.lost_reason != null && !crm.LOSS_REASONS[fields.lost_reason]) fields.lost_reason = 'outro'
  if ('lost_note' in fields) fields.lost_note = fields.lost_note ? String(fields.lost_note).slice(0, 500) : null
  if ('won_value' in fields) fields.won_value = fields.won_value === '' || fields.won_value == null ? null : Math.max(0, Number(fields.won_value) || 0)
  if ('expected_close' in fields) fields.expected_close = /^\d{4}-\d{2}-\d{2}$/.test(String(fields.expected_close || '')) ? fields.expected_close : null
  return fields
}

// ── Origem dos leads antigos (Relatórios → Crescimento) ──
// GET mostra quantos dá para preencher pela conversa; POST preenche (só onde está vazio).
router.get('/origin-backfill', guard, async (req, res) => {
  try { res.json(await require('../crm/origin').previewBackfill(resolveOwner(req))) } catch (e) { res.status(500).json({ error: e.message }) }
})
router.post('/origin-backfill', guard, async (req, res) => {
  try {
    const userId = resolveOwner(req)
    const out = await require('../crm/origin').applyBackfill(userId)
    if (out.updated) emitSalesUpdate(userId, 'clients')
    res.json(out)
  } catch (e) { res.status(500).json({ error: e.message }) }
})

// ── Duplicados, mesclar, histórico e sugestões (supabase/crm_core.sql) ──
router.get('/check-duplicate', guard, async (req, res) => {
  try {
    const { phone, email, cnpj, exclude } = req.query
    res.json({ duplicates: await crm.checkDuplicates(resolveOwner(req), { phone, email, cnpj }, exclude || null) })
  } catch (e) { res.status(500).json({ error: e.message }) }
})

router.get('/duplicates', guard, async (req, res) => {
  try { res.json({ groups: await crm.findGroups(resolveOwner(req)) }) } catch (e) { res.status(500).json({ error: e.message }) }
})

router.post('/merge', guard, async (req, res) => {
  try {
    const userId = resolveOwner(req)
    const out = await crm.merge(userId, req.body?.keepId, req.body?.mergeIds)
    emitSalesUpdate(userId, 'clients')
    res.json(out)
  } catch (e) { res.status(e.status || 500).json({ error: e.message }) }
})

async function stageLabeler(userId) {
  const { data } = await supabase.from('pipeline_stages').select('key, label').eq('user_id', userId)
  const map = new Map((data || []).map(s => [s.key, s.label]))
  const def = { lead: 'Novo Lead', qual: 'Qualificado', prop: 'Proposta', neg: 'Negociação', closed: 'Fechado', lost: 'Perdido' }
  return (k) => map.get(k) || def[k] || k || '—'
}

router.get('/:id/timeline', guard, async (req, res) => {
  try {
    const userId = resolveOwner(req)
    res.json(await crm.timeline(userId, req.params.id, await stageLabeler(userId)))
  } catch (e) { res.status(e.status || 500).json({ error: e.message }) }
})

router.get('/:id/loss-suggestion', guard, async (req, res) => {
  try { res.json({ suggestions: await crm.lossSuggestion(resolveOwner(req), req.params.id), reasons: crm.LOSS_REASONS }) }
  catch (e) { res.status(e.status || 500).json({ error: e.message }) }
})

router.get('/:id/close-suggestion', guard, async (req, res) => {
  try { res.json(await crm.closeSuggestion(resolveOwner(req), req.params.id)) } catch (e) { res.status(e.status || 500).json({ error: e.message }) }
})

router.post('/', guard, async (req, res) => {
  try {
    const userId = resolveOwner(req)
    // Sem origem informada = cadastrado à mão (importações e integrações mandam a sua).
    const fields = require('../crm/origin').withOrigin(cleanFields(req.body), 'manual')
    // Duplicado (telefone, e-mail ou CNPJ): a tela decide; importação pula; criação rápida reaproveita.
    if (!req.body?.allowDuplicate) {
      const dups = await crm.checkDuplicates(userId, { phone: fields.phone, email: fields.email, cnpj: fields.source_meta?.cnpj })
      if (dups.length) {
        if (req.body?.onDuplicate === 'return') return res.json({ ...dups[0], duplicateOf: true })
        return res.status(409).json({ error: `Já existe: ${dups[0].name} (${dups[0].why.join(', ')}).`, duplicates: dups })
      }
    }
    const { data, error } = await supabase
      .from('clients')
      .insert({ status: 'active', ...fields, user_id: userId })
      .select()
      .single()
    if (error) throw error
    emitSalesUpdate(userId, 'clients')
    res.json(data)
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

router.patch('/:id', guard, async (req, res) => {
  try {
    const userId = resolveOwner(req)
    const fields = cleanFields(req.body)
    const { data, error } = await supabase
      .from('clients')
      .update(fields)
      .eq('id', req.params.id)
      .eq('user_id', userId)
      .select()
      .single()
    if (error) throw error
    emitSalesUpdate(userId, 'clients')
    res.json(data)
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

router.delete('/:id', guard, async (req, res) => {
  try {
    const userId = resolveOwner(req)
    const { error } = await supabase
      .from('clients')
      .delete()
      .eq('id', req.params.id)
      .eq('user_id', userId)
    if (error) throw error
    emitSalesUpdate(userId, 'clients')
    res.json({ ok: true })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

module.exports = router
