// Exportar meus dados (Configurações → Dados): tudo o que é da conta, em um JSON.
// Serve de backup e de portabilidade (LGPD art. 18, V). Só o dono da conta baixa.
//
// Ficam de fora tabelas de credenciais (settings, integrations, push_subscriptions…) e,
// por garantia, qualquer coluna com cara de segredo (key, token, secret, password…).
const { supabase } = require('../supabaseClient')

// [tabela, rótulo] — na ordem em que aparecem no arquivo.
const TABLES = [
  ['clients', 'Clientes e leads'], ['deals', 'Negócios adicionais'], ['companies', 'Empresas'], ['contacts', 'Contatos'],
  ['client_events', 'Histórico de etapas'], ['pipeline_stages', 'Etapas do funil'], ['products', 'Produtos'],
  ['conversations', 'Conversas'], ['messages', 'Mensagens'], ['conversation_notes', 'Notas de conversa'], ['notes', 'Notas'],
  ['crm_tasks', 'Tarefas'], ['meetings', 'Agenda'], ['calls', 'Ligações'],
  ['proposals', 'Propostas'], ['invoices', 'Cobranças'], ['sales_goals', 'Metas'], ['projects', 'Projetos'],
  ['campaigns', 'Campanhas'], ['templates', 'Modelos de mensagem'], ['schedules', 'Mensagens agendadas'], ['flows', 'Funis de automação'],
  ['knowledge_base', 'Base de conhecimento'], ['team_members', 'Equipe'], ['team_queues', 'Filas'],
  ['prospect_leads', 'Leads da prospecção'], ['prospect_outreach', 'Abordagens'],
  ['customer_memory', 'Memória do cliente'], ['conversation_insights', 'Análises de conversa'],
  ['contact_consents', 'Consentimentos (LGPD)'], ['contact_consent_log', 'Registro de consentimentos (LGPD)'],
  ['lead_qualifications', 'Qualificação de leads'], ['user_profiles', 'Perfis da equipe'],
]
const SECRET_COL = /(^|_)(api_?key|secret|password|passwd|token|hash|salt|totp|cookie)s?(_|$)|^(anthropic|openai|groq|gemini|elevenlabs|access|private|secret)_key$|^keys_|recovery_codes?/i
const PAGE = 1000
const MAX_ROWS = 100_000 // por tabela
const MISSING = /42P01|PGRST205|does not exist|schema cache/i

const stripSecrets = (row) => {
  const out = {}
  for (const [k, v] of Object.entries(row || {})) if (!SECRET_COL.test(k)) out[k] = v
  return out
}

// Só o dono (login sem member_id). Membros da equipe não levam a base inteira.
const isOwner = (user) => Boolean(user?.sub) && !user?.member_id

async function readTable(userId, table, db = supabase) {
  const rows = []
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await db.from(table).select('*').eq('user_id', userId).order('created_at', { ascending: true, nullsFirst: true }).range(from, from + PAGE - 1)
    if (error) {
      // Tabela sem created_at: tenta sem ordenar (paginação ainda funciona, ordem estável o bastante para exportar).
      if (/created_at/.test(error.message || '') && from === 0) return readUnordered(userId, table, db)
      throw error
    }
    rows.push(...(data || []).map(stripSecrets))
    if (!data || data.length < PAGE) return { rows, truncated: false }
  }
  return { rows, truncated: true }
}
async function readUnordered(userId, table, db) {
  const rows = []
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await db.from(table).select('*').eq('user_id', userId).range(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...(data || []).map(stripSecrets))
    if (!data || data.length < PAGE) return { rows, truncated: false }
  }
  return { rows, truncated: true }
}

async function exportAll(user, { db = supabase, now = new Date() } = {}) {
  const userId = user.sub
  const out = {
    format: 'riseflow-export', version: 1, exported_at: now.toISOString(),
    account: { user_id: userId, email: user.email || null },
    notes: 'Exportação completa dos dados da sua conta no RiseFlow. Chaves, senhas e tokens não são incluídos.',
    tables: {}, counts: {}, skipped: [],
  }
  for (const [table, label] of TABLES) {
    try {
      const { rows, truncated } = await readTable(userId, table, db)
      out.tables[table] = rows
      out.counts[table] = { label, rows: rows.length, ...(truncated ? { truncated: true } : {}) }
    } catch (e) {
      // Tabela que não existe nesta instalação (migração não rodada) ou sem user_id: pula sem derrubar o resto.
      out.skipped.push({ table, label, reason: MISSING.test(`${e?.code || ''} ${e?.message || ''}`) ? 'não existe nesta conta' : 'não foi possível ler' })
    }
  }
  return out
}

// Contagem rápida para a tela (sem baixar tudo): HEAD com count.
async function preview(user, { db = supabase } = {}) {
  const userId = user.sub
  const items = await Promise.all(TABLES.map(async ([table, label]) => {
    const { count, error } = await db.from(table).select('*', { count: 'exact', head: true }).eq('user_id', userId)
    return error ? null : { table, label, rows: count || 0 }
  }))
  return { items: items.filter(Boolean) }
}

const filename = (now = new Date()) => `riseflow-dados-${now.toISOString().slice(0, 10)}.json`

module.exports = { TABLES, SECRET_COL, stripSecrets, isOwner, readTable, exportAll, preview, filename }
