// Funil/receita: principal + negócios adicionais (visão all_deals, supabase/deals_companies.sql).
// Sem dependências — usado por agentes (ctx.db de teste), Piloto de Vendas e rotas.
const missing = (error) => ['42P01', 'PGRST205', 'PGRST202', '42703'].includes(String(error?.code || '')) || /does not exist|schema cache/i.test(error?.message || '')

// Lê all_deals; se a migração ainda não rodou, cai para clients. Use só colunas que
// existem nos dois (ex.: 'stage, value, won_value, won_at, assigned_to, created_at').
async function pipelineQuery(db, build) {
  const r = await build(db.from('all_deals'))
  if (r?.error && missing(r.error)) return build(db.from('clients'))
  return r
}

// Receita de um negócio ganho: valor fechado quando houver, senão o estimado.
const revenueOf = (d) => Number(d?.won_value != null && d.won_value !== '' ? d.won_value : d?.value) || 0

module.exports = { pipelineQuery, revenueOf, missingRelation: missing }
