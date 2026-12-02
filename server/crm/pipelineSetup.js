// CRM 3.4 — Trocar as etapas do funil (modelo por nicho ou edição manual) sem perder
// contatos, datas de ganho/perda, histórico nem gatilhos. O trabalho pesado é a função
// rf_apply_pipeline (supabase/pipeline_templates.sql); aqui só validamos a entrada.
const { supabase } = require('../supabaseClient')

const NOT_READY = 'Para trocar o funil com segurança, rode supabase/pipeline_templates.sql no Supabase.'
const httpError = (status, message) => Object.assign(new Error(message), { status })
const KEY_RE = /^[\w-]{1,40}$/
const COLOR_RE = /^#[0-9a-f]{6}$/i

function cleanStages(list) {
  if (!Array.isArray(list) || !list.length) throw httpError(400, 'Defina ao menos uma etapa.')
  if (list.length > 20) throw httpError(400, 'No máximo 20 etapas.')
  const seen = new Set()
  const out = list.map((s, i) => {
    const key = String(s?.key || '').trim()
    const label = String(s?.label || '').trim().slice(0, 60)
    if (!KEY_RE.test(key)) throw httpError(400, `Chave inválida na etapa ${i + 1}.`)
    if (!label) throw httpError(400, `A etapa ${i + 1} está sem nome.`)
    if (seen.has(key)) throw httpError(400, `Etapa repetida: ${label}.`)
    seen.add(key)
    const kind = ['won', 'lost'].includes(s?.kind) ? s.kind : 'open'
    const p = Math.round(Number(s?.probability))
    return { key, label, kind, color: COLOR_RE.test(s?.color || '') ? s.color : '#7C3AED', probability: Number.isFinite(p) ? Math.min(100, Math.max(0, p)) : 0 }
  })
  if (!out.some(s => s.kind === 'open')) throw httpError(400, 'O funil precisa de ao menos uma etapa em aberto.')
  return out
}

function cleanMap(map, stages) {
  const keys = new Set(stages.map(s => s.key))
  const out = {}
  for (const [from, to] of Object.entries(map && typeof map === 'object' ? map : {})) {
    if (typeof from !== 'string' || from.length > 60) continue
    if (!keys.has(to)) throw httpError(400, 'Uma etapa antiga aponta para uma etapa que não existe no funil novo.')
    out[from] = to
  }
  return out
}

async function apply(userId, body = {}, db = supabase) {
  const stages = cleanStages(body.stages)
  const map = cleanMap(body.map, stages)
  const { data, error } = await db.rpc('rf_apply_pipeline', { p_user: userId, p_stages: stages, p_map: map })
  if (error) {
    if (['PGRST202', '42883'].includes(String(error.code)) || /could not find the function/i.test(error.message || '')) throw httpError(503, NOT_READY)
    throw httpError(400, error.message || 'Não foi possível salvar as etapas.')
  }
  return { ...(data || {}), stages }
}

module.exports = { cleanStages, cleanMap, apply, NOT_READY }
