// Funil/receita: negócio principal de cada cliente + negócios adicionais
// (visão all_deals, supabase/deals_companies.sql). Se a migração ainda não
// rodou, cai para clients — por isso use só colunas que existem nos dois.
const isMissing = (e) => ['42P01', 'PGRST205', 'PGRST202', '42703'].includes(String(e?.code || '')) || /does not exist|schema cache|could not find/i.test(e?.message || '')

export async function pipelineQuery(supabase, build) {
  const r = await build(supabase.from('all_deals'))
  if (r?.error && isMissing(r.error)) return build(supabase.from('clients'))
  return r
}

// Receita de um negócio ganho: valor fechado quando houver, senão o estimado.
export const revenueOf = (d) => Number(d?.won_value != null && d.won_value !== '' ? d.won_value : d?.value) || 0

// Linha "ganha" com value = receita (para quem só soma value).
export const asRevenue = (rows) => (rows || []).map(r => ({ ...r, value: revenueOf(r) }))

// Nome para exibir: "Ana · Renovação 2027" nos negócios adicionais.
export const dealLabel = (d) => (d?.title ? `${d.name} · ${d.title}` : d?.name || '')

// Só contatos (para contar leads): negócios adicionais não são leads novos.
export const onlyPrincipal = (rows) => (rows || []).filter(r => r.kind !== 'extra')
