// Catálogo de ferramentas dos agentes (docs/PLANO_AGENTES_FASES_1_2.md, fase 2).
// Cada ferramenta: name, description, risk ('baixo' | 'medio' | 'alto'), schema (JSON Schema
// enviado ao modelo), run(ctx, input) e, nas de risco alto, describe(ctx, input) — o texto
// do cartão "PEDE APROVAÇÃO".
// Toda query filtra ctx.userId: o modelo nunca escolhe a conta (não há user_id nos esquemas).
// ctx.db é o cliente Supabase (service role) e ctx.deps os serviços; os testes trocam os dois.

const { pipelineQuery, revenueOf } = require('../../crm/pipeline')

const LIMIT = 20

const str = (description, extra = {}) => ({ type: 'string', description, ...extra })
const int = (description, extra = {}) => ({ type: 'integer', description, ...extra })
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false })

// Hora no fuso de Brasília (o servidor roda em UTC).
const brTime = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })
// Frase pronta sobre o andamento de uma busca em segundo plano (caçada/varredura), para o agente
// repassar sem inventar: na pausa da Meta ela volta SOZINHA; não é para reativar nem começar outra.
function explainJob(job, done) {
  const of = `${done} de ${job.target}`
  if (job.status === 'rodando' && job.igPauseUntil) {
    return `Rodando: ${of} salvos. A Meta limitou as consultas ao Instagram até ${brTime(job.igPauseUntil)} (horário de Brasília); ` +
      `enquanto isso sigo lendo o LinkedIn e ${job.igQueue || 0} perfil(is) esperam na fila para procurar o WhatsApp no Instagram. Não precisa fazer nada.`
  }
  if (job.status === 'rodando') return `Rodando agora: ${of} salvos. Não precisa fazer nada; peça o status de novo mais tarde.`
  if (job.status === 'pausado') {
    return `Pausada temporariamente: ${job.pauseReason || 'a Meta limitou as consultas ao Instagram (limite por hora).'} ` +
      `Volta sozinha${job.pauseUntil ? ` às ${brTime(job.pauseUntil)} (horário de Brasília)` : ' em alguns minutos'}, com ${of} salvos até agora. ` +
      'Não precisa reativar nem começar outra: começar outra agora daria erro, porque esta ainda está em andamento.'
  }
  if (job.status === 'concluido') {
    const why = (job.notes || []).slice(-1)[0]
    return done >= job.target ? `Concluída: ${of} salvos.` : `Concluída antes do alvo: ${of} salvos.${why ? ` Motivo: ${why}` : ''}`
  }
  if (job.status === 'cancelado') return `Parada pelo usuário: ${of} salvos.`
  if (job.status === 'erro') return `Parou com erro: ${job.error || 'erro desconhecido'}. ${of} salvos.`
  return `${job.status}: ${of}.`
}

function notFound(what = 'Lead') { return Object.assign(new Error(`${what} não encontrado nesta conta.`), { expected: true }) }

// Texto do usuário dentro de um filtro .or() do PostgREST: tira o que quebra a sintaxe.
const safeLike = (q) => String(q || '').replace(/[,()%*\\]/g, ' ').trim().slice(0, 60)

async function getClient(ctx, clientId, fields = 'id, name, company, phone, stage, value') {
  const { data, error } = await ctx.db.from('clients').select(fields).eq('id', clientId).eq('user_id', ctx.userId).maybeSingle()
  if (error) throw error
  if (!data) throw notFound()
  return data
}

async function getStages(ctx) {
  const { data } = await ctx.db.from('pipeline_stages').select('key, label, kind, position').eq('user_id', ctx.userId).order('position', { ascending: true })
  return data && data.length ? data : ctx.deps.crm.DEFAULT_STAGES
}

const todayBrt = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10)
const addDays = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10)

const TOOLS = {
  // ── CRM: leitura (baixo) ────────────────────────────────────────────────
  search_contacts: {
    risk: 'baixo',
    description: 'Busca leads/clientes do CRM por nome, empresa ou telefone. Sem termo, traz os mais recentes. Use antes de agir sobre um lead para obter o id.',
    schema: obj({ query: str('Nome, empresa ou telefone (opcional)'), limit: int('Máximo de resultados (até 20)', { minimum: 1, maximum: LIMIT }) }),
    async run(ctx, { query, limit }) {
      let q = ctx.db.from('clients').select('id, name, company, phone, stage, value, tags, updated_at')
        .eq('user_id', ctx.userId).order('updated_at', { ascending: false }).limit(Math.min(Number(limit) || 10, LIMIT))
      const term = safeLike(query)
      if (term) q = q.or(`name.ilike.%${term}%,company.ilike.%${term}%,phone.ilike.%${term.replace(/\D/g, '') || term}%`)
      const { data, error } = await q
      if (error) throw error
      return { contacts: data || [] }
    },
  },

  list_tasks: {
    risk: 'baixo',
    description: 'Lista tarefas abertas do CRM: todas, só as atrasadas ou só as de hoje. Pode filtrar por lead.',
    schema: obj({ filter: str('abertas, atrasadas ou hoje', { enum: ['abertas', 'atrasadas', 'hoje'] }), client_id: str('Id do lead (opcional)') }),
    async run(ctx, { filter = 'abertas', client_id }) {
      let q = ctx.db.from('crm_tasks').select('id, title, due_date, client_id').eq('user_id', ctx.userId).eq('done', false)
        .order('due_date', { ascending: true, nullsFirst: false }).limit(30)
      const today = todayBrt()
      if (filter === 'atrasadas') q = q.lt('due_date', today)
      if (filter === 'hoje') q = q.eq('due_date', today)
      if (client_id) q = q.eq('client_id', client_id)
      const { data, error } = await q
      if (error) throw error
      return { today, tasks: data || [] }
    },
  },

  list_pipeline: {
    risk: 'baixo',
    description: 'Resumo do funil de vendas: quantos leads e quanto valor há em cada etapa.',
    schema: obj({}),
    async run(ctx) {
      const stages = await getStages(ctx)
      // Principal + negócios adicionais (all_deals); sem a migração, só clientes.
      const { data, error } = await pipelineQuery(ctx.db, (t) => t.select('stage, value').eq('user_id', ctx.userId))
      if (error) throw error
      const rows = stages.map(s => {
        const inStage = (data || []).filter(c => (c.stage || stages[0].key) === s.key)
        return { stage: s.label, key: s.key, kind: s.kind, leads: inStage.length, value: inStage.reduce((t, c) => t + (Number(c.value) || 0), 0) }
      })
      return { stages: rows, total_leads: (data || []).length }
    },
  },

  get_calendar: {
    risk: 'baixo',
    description: 'Reuniões da agenda a partir de hoje (padrão: próximos 7 dias).',
    schema: obj({ days: int('Quantos dias à frente (1 a 30)', { minimum: 1, maximum: 30 }) }),
    async run(ctx, { days = 7 }) {
      const from = todayBrt()
      const { data, error } = await ctx.db.from('meetings').select('id, title, date, time, duration, client_name, location')
        .eq('user_id', ctx.userId).gte('date', from).lte('date', addDays(from, Math.min(Number(days) || 7, 30)))
        .order('date', { ascending: true }).order('time', { ascending: true }).limit(30)
      if (error) throw error
      return { from, meetings: data || [] }
    },
  },

  get_goal_progress: {
    risk: 'baixo',
    description: 'Meta de vendas do mês atual: valor da meta, quanto já foi vendido e quanto falta.',
    schema: obj({}),
    async run(ctx) {
      const today = todayBrt()
      const month = today.slice(0, 7) + '-01'
      const next = new Date(Date.parse(month + 'T12:00:00Z')); next.setUTCMonth(next.getUTCMonth() + 1)
      const nextMonth = next.toISOString().slice(0, 10)
      const [{ data: goal }, { data: won, error }] = await Promise.all([
        ctx.db.from('sales_goals').select('target').eq('user_id', ctx.userId).eq('month', month).maybeSingle(),
        pipelineQuery(ctx.db, (t) => t.select('value, won_value').eq('user_id', ctx.userId).gte('won_at', month).lt('won_at', nextMonth)),
      ])
      if (error) throw error
      const sold = (won || []).reduce((t, c) => t + revenueOf(c), 0)
      const target = Number(goal?.target) || 0
      return { month, target, sold, sales: (won || []).length, remaining: Math.max(0, target - sold), has_goal: Boolean(goal) }
    },
  },

  // ── Memória (baixo) ─────────────────────────────────────────────────────
  remember: {
    risk: 'baixo',
    description: 'Guarda um fato útil para lembrar depois (ex.: preferência do dono, combinado com um cliente).',
    schema: obj({ text: str('O fato, em uma frase', { maxLength: 500 }), tags: { type: 'array', items: { type: 'string' }, maxItems: 5 } }, ['text']),
    async run(ctx, { text, tags = [] }) {
      const { data, error } = await ctx.db.from('agent_memories').insert({
        user_id: ctx.userId, agent_id: ctx.agent.id, text: String(text).slice(0, 500), tags: (tags || []).slice(0, 5).map(String),
      }).select('id').single()
      if (error) throw error
      return { saved: true, id: data.id }
    },
  },

  search_memories: {
    risk: 'baixo',
    description: 'Procura nos fatos que este agente guardou.',
    schema: obj({ query: str('Palavra ou assunto') }, ['query']),
    async run(ctx, { query }) {
      const term = safeLike(query)
      let q = ctx.db.from('agent_memories').select('text, tags, created_at').eq('user_id', ctx.userId).eq('agent_id', ctx.agent.id)
        .order('created_at', { ascending: false }).limit(10)
      if (term) q = q.ilike('text', `%${term}%`)
      const { data, error } = await q
      if (error) throw error
      return { memories: data || [] }
    },
  },

  // ── CRM: escrita (médio) ────────────────────────────────────────────────
  create_task: {
    risk: 'medio',
    description: 'Cria uma tarefa no CRM, opcionalmente ligada a um lead (use search_contacts para achar o id).',
    schema: obj({
      title: str('O que fazer', { maxLength: 300 }),
      due: str('Prazo: hoje, amanhã, AAAA-MM-DD ou +N dias (opcional)'),
      client_id: str('Id do lead (opcional)'),
    }, ['title']),
    async run(ctx, { title, due, client_id }) {
      const client = client_id ? await getClient(ctx, client_id, 'id, name') : null
      const due_date = due ? ctx.deps.crm.resolveDueDate(due) : null
      if (due && !due_date) throw Object.assign(new Error('Prazo inválido (use hoje, amanhã, AAAA-MM-DD ou +N dias).'), { expected: true })
      const { data, error } = await ctx.db.from('crm_tasks').insert({
        user_id: ctx.userId, client_id: client?.id || null, title: String(title).trim().slice(0, 300), due_date, done: false,
      }).select('id, title, due_date').single()
      if (error) throw error
      return { created: true, task: data, client: client?.name || null }
    },
  },

  move_pipeline_stage: {
    risk: 'medio',
    description: 'Move um lead para outra etapa do funil (pelo nome ou chave da etapa).',
    schema: obj({ client_id: str('Id do lead'), stage: str('Etapa de destino, ex.: Qualificado, Proposta, Fechado') }, ['client_id', 'stage']),
    async run(ctx, { client_id, stage }) {
      const client = await getClient(ctx, client_id, 'id, name, stage')
      const stages = await getStages(ctx)
      const target = ctx.deps.crm.resolveStage(stages, stage)
      if (!target) throw Object.assign(new Error(`Etapa "${stage}" não existe. Etapas: ${stages.map(s => s.label).join(', ')}.`), { expected: true })
      if (client.stage === target.key) return { changed: false, client: client.name, stage: target.label }
      const { error } = await ctx.db.from('clients').update({ stage: target.key }).eq('id', client.id).eq('user_id', ctx.userId)
      if (error) throw error
      ctx.deps.emitSalesUpdate(ctx.userId, 'clients')
      return { changed: true, client: client.name, stage: target.label }
    },
  },

  create_note: {
    risk: 'medio',
    description: 'Registra uma nota no lead (aparece nas notas do CRM).',
    schema: obj({ client_id: str('Id do lead'), text: str('Conteúdo da nota', { maxLength: 2000 }) }, ['client_id', 'text']),
    async run(ctx, { client_id, text }) {
      const client = await getClient(ctx, client_id, 'id, name')
      const { data, error } = await ctx.db.from('notes').insert({
        user_id: ctx.userId, contact_id: client.id, content: String(text).slice(0, 2000), type: 'note',
      }).select('id').single()
      if (error) throw error
      return { created: true, note_id: data.id, client: client.name }
    },
  },

  schedule_meeting: {
    risk: 'medio',
    description: 'Marca uma reunião na agenda (aparece também no Google Agenda pelo feed).',
    schema: obj({
      title: str('Título da reunião', { maxLength: 200 }),
      date: str('Data: hoje, amanhã, AAAA-MM-DD ou +N dias'),
      time: str('Horário HH:MM (opcional)'),
      duration: int('Duração em minutos (padrão 60)', { minimum: 15, maximum: 480 }),
      client_id: str('Id do lead (opcional)'),
    }, ['title', 'date']),
    async run(ctx, { title, date, time, duration, client_id }) {
      const day = ctx.deps.crm.resolveDueDate(date)
      if (!day) throw Object.assign(new Error('Data inválida (use hoje, amanhã, AAAA-MM-DD ou +N dias).'), { expected: true })
      if (time && !/^\d{1,2}:\d{2}$/.test(String(time))) throw Object.assign(new Error('Horário inválido (use HH:MM).'), { expected: true })
      const client = client_id ? await getClient(ctx, client_id, 'id, name') : null
      const { data, error } = await ctx.db.from('meetings').insert({
        user_id: ctx.userId, title: String(title).slice(0, 200), date: day,
        time: time ? String(time).padStart(5, '0') : null, duration: Number(duration) || 60,
        client_id: client?.id || null, client_name: client?.name || null,
      }).select('id, title, date, time').single()
      if (error) throw error
      return { created: true, meeting: data }
    },
  },

  // ── Prospecção (médio) ──────────────────────────────────────────────────
  search_leads: {
    risk: 'medio',
    description: 'Busca empresas no Google Maps por nicho e cidade (sem custo: usa só o crédito grátis do mês). Não cadastra nada; para cadastrar use import_leads.',
    schema: obj({
      query: str('Nicho ou tipo de empresa, ex.: clínica odontológica'),
      location: str('Cidade e país, ex.: São Paulo, Brasil'),
      max: int('Quantas empresas (5 a 20)', { minimum: 5, maximum: 20 }),
    }, ['query', 'location']),
    async run(ctx, { query, location, max = 10 }) {
      const r = await ctx.deps.prospecting.searchFreeLeads(ctx.userId, {
        query: String(query).slice(0, 120), location: String(location).slice(0, 120), max: Math.min(Math.max(Number(max) || 10, 5), 20),
      })
      return {
        found: r.results.length,
        free_credit_left_usd: r.credit?.remainingUsd,
        leads: r.results.map(p => ({
          name: p.name, phone: p.phone, category: p.category, city: p.city, state: p.state,
          rating: p.rating, reviews: p.reviews, website: p.website, already_in_crm: p.inCrm,
          mapsUrl: p.mapsUrl, placeId: p.placeId, address: p.address,
        })),
      }
    },
  },

  search_instagram_leads: {
    risk: 'medio',
    description: 'Pesquisa perfis no Instagram inteiro por palavra-chave (nicho + cidade, ex.: "clínica de estética são paulo"), sem depender de hashtag nem de seguidores. Cada perfil volta com nota A/B/C, seguidores, engajamento, site e WhatsApp do link da bio. Usa só o crédito grátis do mês (~US$ 0,003 por perfil). Com save=true, guarda os Tier A e B que ainda não estão no CRM em "Meus leads" (Prospecção).',
    schema: obj({
      query: str('O que procurar no Instagram, ex.: clínica de estética são paulo'),
      max: int('Quantos perfis (5 a 30)', { minimum: 5, maximum: 30 }),
      save: { type: 'boolean', description: 'true para salvar os melhores em "Meus leads"' },
    }, ['query']),
    async run(ctx, { query, max = 20, save = false }) {
      const out = await require('../../prospecting/instagramDiscover').discover(ctx.userId, { query, limit: max })
      const screen = await require('../../prospecting/quality').screenFor(ctx.userId, out.leads).catch(() => null)
      const leads = out.leads.map((l, i) => ({ ...l, inCrm: screen?.[i]?.status === 'no_crm', excluded: screen?.[i]?.status === 'excluido' }))
      let saved = null
      if (save) {
        const best = leads.filter(l => l.tier !== 'C' && !l.inCrm && !l.excluded)
        saved = best.length
          ? await require('../../prospecting/saved').saveLeads(ctx.userId, best, { source: 'instagram', status: 'novo', searchLabel: `Instagram · ${out.query}`.slice(0, 200) })
          : { added: 0, updated: 0 }
      }
      return {
        query: out.query, found: leads.length, cost_usd: out.costUsd, free_credit_left_usd: out.creditLeftUsd,
        saved_to_my_leads: saved ? { added: saved.added || 0, updated: saved.updated || 0 } : undefined,
        leads: leads.slice(0, 30).map(l => ({
          instagram: `@${l.igUsername}`, name: l.name, tier: l.tier, score: l.icpScore, followers: l.igProfile?.followers,
          engagement_pct: l.igProfile?.engagement, phone: l.phone || null, website: l.website || null, email: l.email || null,
          category: l.igProfile?.category || null, bio: (l.igProfile?.biography || '').slice(0, 140),
          already_in_crm: l.inCrm, excluded: l.excluded, why: (l.icpReasons || []).slice(0, 3),
        })),
      }
    },
  },

  search_linkedin_leads: {
    risk: 'medio',
    description: 'Busca RÁPIDA (responde na hora, até 40 perfis) de pessoas com perfil PÚBLICO no LinkedIn pelo cargo/oferta (ex.: "mentora de carreira", "consultor financeiro"), sem login e sem custo (crédito grátis mensal do Brave Search). Traz nome, cargo, cidade e, quando acha, o WhatsApp pelo Instagram da pessoa. Serve para OLHAR perfis agora. NÃO use quando o usuário pedir uma quantidade de leads ou para salvar: para isso use hunt_linkedin_leads (qualquer quantidade, salva até completar).',
    schema: obj({
      terms: { type: 'array', maxItems: 6, items: str('Cargo ou oferta, ex.: mentora de carreira'), description: 'Cargos/ofertas a procurar' },
      city: str('Cidade (opcional)'),
      max: int('Quantos perfis (10 a 40)', { minimum: 10, maximum: 40 }),
      save: { type: 'boolean', description: 'true para salvar os melhores em "Meus leads"' },
    }, ['terms']),
    async run(ctx, { terms, city = '', max = 30, save = false }) {
      const out = await require('../../prospecting/linkedinFind').find(ctx.userId, { terms, city, limit: Math.min(40, Number(max) || 30) })
      const screen = await require('../../prospecting/quality').screenFor(ctx.userId, out.leads).catch(() => null)
      const leads = out.leads.map((l, i) => ({ ...l, inCrm: screen?.[i]?.status === 'no_crm', excluded: screen?.[i]?.status === 'excluido' }))
      let saved = null
      if (save) {
        const best = leads.filter(l => l.tier !== 'C' && !l.inCrm && !l.excluded)
        saved = best.length
          ? await require('../../prospecting/saved').saveLeads(ctx.userId, best, { source: 'linkedin', status: 'novo', searchLabel: `LinkedIn · ${out.terms.join(', ')}`.slice(0, 200) })
          : { added: 0, updated: 0 }
      }
      return {
        found: leads.length, with_whatsapp: leads.filter(l => l.phone).length, free_searches_left: out.usage?.left,
        saved_to_my_leads: saved ? { added: saved.added || 0, updated: saved.updated || 0 } : undefined,
        leads: leads.slice(0, 30).map(l => ({ name: l.name, headline: l.liProfile?.headline, city: l.city || null, followers: l.liProfile?.followers ?? null, tier: l.tier, score: l.icpScore,
          phone: l.phone || null, instagram: l.igUsername ? `@${l.igUsername}` : null, linkedin: l.linkedin, already_in_crm: l.inCrm, excluded: l.excluded })),
      }
    },
  },

  hunt_linkedin_leads: {
    risk: 'medio',
    description: 'Use SEMPRE que o usuário pedir para buscar/achar N leads de pessoas (mentores, consultores, especialistas) ou para salvá-los. Começa uma CAÇADA de leads no LinkedIn em segundo plano (grátis, sem login): junta a quantidade pedida (1 a 300), salvando cada lote em "Meus leads". Basta o nicho (ex.: "vendas", "finanças", "carreira") que ela monta as variações de cargo (mentor/mentora/mentoria/consultor/especialista); ou passe os cargos exatos em terms. Continua de onde a última caçada parou (não repete gente já salva), pula funcionários (vendedor, analista) e procura o WhatsApp no Instagram da pessoa. Use status=true para ver o andamento e stop=true para parar.',
    schema: obj({
      niche: { type: 'array', maxItems: 6, items: str('Nicho, ex.: vendas'), description: 'Nichos; viram as variações de cargo automaticamente' },
      terms: { type: 'array', maxItems: 10, items: str('Cargo exato, ex.: mentora de carreira'), description: 'Cargos exatos (opcional, além dos nichos)' },
      city: str('Cidade (opcional)'),
      target: int('Quantos leads salvar (1 a 300)', { minimum: 1, maximum: 300 }),
      only: { type: 'string', enum: ['bons', 'whatsapp', 'todos'], description: 'bons = Tier A/B (padrão); whatsapp = só com WhatsApp; todos = todos que citam a oferta' },
      status: { type: 'boolean', description: 'true só para consultar o andamento da caçada atual' },
      stop: { type: 'boolean', description: 'true para parar a caçada atual' },
    }, []),
    async run(ctx, { niche = [], terms = [], city = '', target = 50, only = 'bons', status = false, stop = false }) {
      const hunt = require('../../prospecting/linkedinHunt')
      const job = stop ? hunt.cancel(ctx.userId) : status ? hunt.get(ctx.userId) : await hunt.start(ctx.userId, { niche, terms, city, target, only })
      if (!job) return { status: 'nenhuma caçada ainda' }
      const usage = require('../../prospecting/webSearch').usage()
      return {
        status: job.status, status_explained: explainJob(job, job.stats?.salvos || 0), pause_until: job.pauseUntil ? brTime(job.pauseUntil) : undefined,
        saved: job.stats?.salvos || 0, target: job.target, filter: job.onlyLabel, terms: job.terms,
        profiles_read: job.stats?.perfis || 0, with_whatsapp: (job.found || []).filter(f => f.phone).length,
        instagram_queue: job.igQueue || 0,
        skipped: { ja_salvos: job.stats?.ja_salvos, sem_oferta: job.stats?.sem_oferta, fora_do_brasil: job.stats?.fora_do_brasil, empresa: job.stats?.empresa, funcionario: job.stats?.funcionario, homonimos: job.stats?.homonimos, fora_do_filtro: job.stats?.fora_do_filtro, no_crm: job.stats?.no_crm },
        searches_used: job.searches, search_budget: job.maxSearches, free_searches_left_month: usage.left,
        notes: (job.notes || []).slice(-3), error: job.error || undefined,
        last_saved: (job.found || []).slice(-10).map(f => ({ name: f.name, headline: f.headline, city: f.city || null, tier: f.tier, whatsapp: f.phone, instagram: f.instagram ? `@${f.instagram}` : null })),
        where: 'Prospecção → Meus leads (filtro origem LinkedIn)',
      }
    },
  },

  start_instagram_crawl: {
    risk: 'medio',
    description: 'Começa uma varredura GRÁTIS no Instagram (API oficial, conta conectada): parte de @perfis de referência e/ou hashtags do nicho, lê cada perfil, aplica as regras (seguidores, oferta na bio, WhatsApp) e segue as @menções dos posts. Roda em segundo plano e salva os aprovados em "Meus leads". Use status=true para ver o andamento.',
    schema: obj({
      seeds: { type: 'array', maxItems: 50, items: str('@perfil de referência'), description: '@perfis grandes do nicho' },
      hashtags: { type: 'array', maxItems: 10, items: str('hashtag sem #'), description: 'Hashtags do nicho (contam no limite de 30/semana da Meta)' },
      target: int('Quantos leads aprovados (1 a 300)', { minimum: 1, maximum: 300 }),
      min_followers: int('Mínimo de seguidores'),
      max_followers: int('Máximo de seguidores'),
      offer: str('Palavras que a bio precisa citar, separadas por vírgula (padrão: mentoria, curso, consultoria…)'),
      status: { type: 'boolean', description: 'true só para consultar o andamento da varredura atual' },
    }, []),
    async run(ctx, { seeds = [], hashtags = [], target = 50, min_followers, max_followers, offer, status = false }) {
      const crawl = require('../../prospecting/instagramCrawl')
      const job = status ? crawl.get(ctx.userId) : await crawl.start(ctx.userId, { seeds, hashtags, target, rules: { minFollowers: min_followers, maxFollowers: max_followers, offer } })
      if (!job) return { status: 'nenhuma varredura ainda' }
      return { status: job.status, status_explained: explainJob(job, job.stats?.qualificados || 0), pause_until: job.pauseUntil ? brTime(job.pauseUntil) : undefined, approved: job.stats?.qualificados || 0, gold: job.stats?.ouro || 0, target: job.target, profiles_read: job.lookups, queued: job.queued,
        saved_to_my_leads: job.saved?.added || 0, notes: (job.notes || []).slice(-3), last_approved: (job.qualified || []).slice(-10).map(q => ({ instagram: `@${q.username}`, followers: q.followers, gold: q.gold, offer: q.offer })) }
    },
  },

  enrich_leads: {
    risk: 'baixo',
    description: 'Enriquece leads por fontes públicas (sem custo): visita o site, consulta o CNPJ e, se faltar, procura o Instagram, Facebook, LinkedIn e site pelo nome da empresa. Devolve e-mail, redes, WhatsApp, situação do CNPJ e sócios, e diz se TEM ou NÃO TEM Instagram e site. Use SEMPRE depois de search_leads para contar ao usuário tudo sobre cada lead (inclusive quem não tem Instagram ou site).',
    schema: obj({
      leads: { type: 'array', maxItems: 10, items: obj({ name: str('Nome da empresa'), website: str('Site'), cnpj: str('CNPJ (opcional)'), city: str('Cidade (opcional)') }, ['name']) },
    }, ['leads']),
    async run(ctx, { leads }) {
      const list = leads.filter(l => l.name || l.website || l.cnpj)
      const items = list.map((l, i) => ({ key: String(i), website: l.website || '', cnpj: l.cnpj || '', name: l.name || '', city: l.city || '', social: true }))
      if (!items.length) return { error: 'Nenhum lead para enriquecer.' }
      const out = await require('../../prospecting/enrich').enrichMany(items, 3)
      const yesNo = (v, checked) => (v ? 'sim' : checked ? 'não' : 'não conferido')
      return {
        enriched: out.map(r => {
          const l = list[Number(r.key)]
          const site = l?.website || r.site || r.foundSite || null
          const igChecked = Boolean(r.instagram || r.socialSearched)
          return { name: l?.name, tem_instagram: yesNo(r.instagram, igChecked), tem_site: yesNo(site, igChecked), site, emails: r.emails || [],
            instagram: r.instagram || null, facebook: r.facebook || null, linkedin: r.linkedin || null, whatsapp: r.whatsapp || null,
            cnpj: r.cnpj || r.company?.cnpj || null, situacao: r.company?.situacao || null, porte: r.company?.porte || null,
            socios: (r.company?.socios || []).map(s => s.nome), error: r.error || null }
        }),
      }
    },
  },

  list_my_leads: {
    risk: 'baixo',
    description: 'Lista os leads salvos em "Meus leads" (Prospecção), dos mais novos para os mais antigos, com WhatsApp, Instagram, site, Tier e origem. Diz se cada um TEM ou NÃO TEM Instagram (ou se ainda não foi conferido). Use quando o usuário perguntar sobre os leads que a busca/caçada trouxe ("esses leads têm Instagram?", "quais têm WhatsApp?").',
    schema: obj({
      source: { type: 'string', enum: ['linkedin', 'instagram', 'cnpj', 'google_maps', 'lista'], description: 'Origem (opcional). Caçada do LinkedIn = linkedin' },
      search: str('Texto para filtrar por nome, nicho ou nome da busca (opcional)'),
      limit: int('Quantos (até 30)', { minimum: 1, maximum: 30 }),
    }, []),
    async run(ctx, { source, search, limit = 20 }) {
      const { rows, counts, unavailable } = await require('../../prospecting/saved').listLeads(ctx.userId, { source, q: search, limit: Math.min(Number(limit) || 20, 30) })
      if (unavailable) return { error: 'Lista "Meus leads" indisponível (falta a migração prospect_leads.sql).' }
      const igOf = (r) => (r.instagram ? 'sim' : r.data?.socialCheckedAt ? 'não' : 'não conferido')
      return {
        total_saved: counts?.total, shown: rows.length,
        with_instagram: rows.filter(r => r.instagram).length, not_checked: rows.filter(r => igOf(r) === 'não conferido').length,
        leads: rows.map(r => ({ name: r.name, origem: r.source, busca: r.search_label, tier: r.tier, status: r.status, whatsapp: r.phone || null,
          tem_instagram: igOf(r), instagram: r.instagram || null, site: r.website || null, cidade: r.city || null, nicho: r.category || null })),
        tip: 'Para conferir os "não conferido", use find_my_leads_instagram.',
      }
    },
  },

  find_my_leads_instagram: {
    risk: 'baixo',
    description: 'Confere AGORA o Instagram (e site/redes) dos leads já salvos em "Meus leads" que ainda não foram conferidos, e grava o resultado na lista. Pessoas do LinkedIn: só aceita o perfil com o mesmo nome que fala da oferta (precisa do Instagram conectado). Empresas: site, CNPJ e busca pelo nome. Grátis (gasta 1 busca na web do mês por lead). Use SEMPRE que o usuário perguntar se os leads salvos têm Instagram — não precisa fazer uma busca nova.',
    schema: obj({
      source: { type: 'string', enum: ['linkedin', 'instagram', 'cnpj', 'google_maps', 'lista'], description: 'Origem (opcional). Caçada do LinkedIn = linkedin' },
      search: str('Texto para filtrar por nome, nicho ou nome da busca (opcional)'),
      limit: int('Quantos conferir agora (até 20; padrão 10)', { minimum: 1, maximum: 20 }),
    }, []),
    async run(ctx, { source, search, limit = 10 }) {
      const out = await require('../../prospecting/savedSocials').findSavedSocials(ctx.userId, { source, search, limit })
      if (!out.checked) return { checked: 0, note: 'Todos esses leads já tiveram o Instagram conferido. Use list_my_leads para ver o resultado.' }
      return { ...out, where: 'Prospecção → Meus leads (Instagram gravado em cada lead)' }
    },
  },

  import_leads: {
    risk: 'medio',
    description: 'Cadastra no CRM leads vindos de search_leads (só os que têm telefone e ainda não existem).',
    schema: obj({
      leads: {
        type: 'array', maxItems: 50,
        items: obj({
          name: str('Nome da empresa'), phone: str('Telefone'), category: str('Categoria'), city: str('Cidade'), state: str('Estado'),
          website: str('Site'), rating: { type: 'number' }, reviews: { type: 'integer' }, mapsUrl: str('Link do Maps'),
          placeId: str('Id do Maps'), address: str('Endereço'),
        }, ['name', 'phone']),
      },
    }, ['leads']),
    async run(ctx, { leads }) {
      const { clientIds, ...out } = await ctx.deps.prospecting.importLeads(ctx.userId, leads, { call: false })
      return { ...out, client_ids: clientIds }
    },
  },

  // ── Piloto de Vendas, cobranças, projetos e equipe ──────────────────────
  list_hot_leads: {
    risk: 'baixo',
    description: 'Lista as oportunidades do Piloto de Vendas (quem demonstrou intenção de compra nas conversas), da maior nota para a menor, com a frase do cliente e o status.',
    schema: obj({ status: str('abertas (padrão), ganhas ou todas', { enum: ['abertas', 'ganhas', 'todas'] }), limit: int('Máximo (até 20)', { minimum: 1, maximum: LIMIT }) }),
    async run(ctx, { status = 'abertas', limit }) {
      const map = { abertas: 'open', ganhas: 'won', todas: 'all' }
      const list = await ctx.deps.salesPilot.listOpportunities(ctx.userId, { status: map[status] || 'open', limit: Math.min(Number(limit) || 10, LIMIT) })
      return {
        opportunities: list.map(o => ({
          opportunity_id: o.id, client_id: o.client_id, name: o.contact_name, phone: o.contact_phone, score: o.score, level: o.level,
          status: o.status, product: o.product, said: o.last_message, signals: o.signals, last_message_at: o.last_inbound_at,
        })),
      }
    },
  },

  update_opportunity: {
    risk: 'medio',
    description: 'Avança uma oportunidade do Piloto de Vendas: contacted (contatado), proposal (proposta), negotiation (negociação), won (venda fechada, pode informar valor), lost (perdida) ou dismissed (tirar da fila). A etapa do lead no CRM acompanha.',
    schema: obj({
      opportunity_id: str('Id da oportunidade (de list_hot_leads)'),
      status: str('Novo status', { enum: ['contacted', 'proposal', 'negotiation', 'won', 'lost', 'dismissed'] }),
      value: { type: 'number', description: 'Valor da venda em reais (só para won, opcional)' },
    }, ['opportunity_id', 'status']),
    async run(ctx, { opportunity_id, status, value }) {
      const o = await ctx.deps.salesPilot.updateOpportunity(ctx.userId, opportunity_id, { status, value })
      return { updated: true, name: o.contact_name, status: o.status }
    },
  },

  scan_conversations_for_leads: {
    risk: 'medio',
    description: 'Lê as mensagens recebidas nos últimos dias e acha quem demonstrou intenção de compra (cria oportunidades no Piloto de Vendas). Não envia nada a ninguém.',
    schema: obj({ days: int('Quantos dias para trás (1 a 30, padrão 14)', { minimum: 1, maximum: 30 }) }),
    async run(ctx, { days = 14 }) {
      return ctx.deps.salesPilot.backfill(ctx.userId, { days: Math.min(Math.max(Number(days) || 14, 1), 30) })
    },
  },

  list_invoices: {
    risk: 'baixo',
    description: 'Lista cobranças em aberto: atrasadas (padrão) ou vencendo nos próximos 7 dias, com cliente, valor e dias de atraso.',
    schema: obj({ filter: str('atrasadas ou a_vencer', { enum: ['atrasadas', 'a_vencer'] }) }),
    async run(ctx, { filter = 'atrasadas' }) {
      const today = todayBrt()
      let q = ctx.db.from('invoices').select('id, client_id, client_name, description, amount, due_date').eq('user_id', ctx.userId).neq('status', 'paid').order('due_date', { ascending: true }).limit(30)
      q = filter === 'a_vencer' ? q.gte('due_date', today).lte('due_date', addDays(today, 7)) : q.lt('due_date', today)
      const { data, error } = await q
      if (error) throw error
      const rows = (data || []).map(i => ({ ...i, amount: Number(i.amount) || 0, days_late: i.due_date < today ? Math.round((Date.parse(today) - Date.parse(i.due_date)) / 86_400_000) : 0 }))
      return { today, total: rows.reduce((a, i) => a + i.amount, 0), invoices: rows }
    },
  },

  list_projects: {
    risk: 'baixo',
    description: 'Lista projetos de implantação em aberto com progresso do checklist, próximo passo e se estão atrasados.',
    schema: obj({ only_late: { type: 'boolean', description: 'Só os atrasados' } }),
    async run(ctx, { only_late }) {
      const today = todayBrt()
      const { data, error } = await ctx.db.from('projects').select('id, name, client_name, status, due_date, lead_name, steps').eq('user_id', ctx.userId).neq('status', 'done').order('due_date', { ascending: true }).limit(30)
      if (error) throw error
      const rows = (data || []).map(p => {
        const steps = Array.isArray(p.steps) ? p.steps : []
        const done = steps.filter(x => x.done).length
        return { id: p.id, name: p.name, client: p.client_name, status: p.status, due_date: p.due_date, lead: p.lead_name, progress: `${done}/${steps.length}`, next_step: steps.find(x => !x.done)?.title || null, late: Boolean(p.due_date && p.due_date < today) }
      })
      return { projects: only_late ? rows.filter(r => r.late) : rows }
    },
  },

  team_overview: {
    risk: 'baixo',
    description: 'Situação da equipe agora: quem está online, conversas abertas, clientes esperando resposta e a maior espera de cada pessoa.',
    schema: obj({}),
    async run(ctx) { return ctx.deps.team.teamOverview(ctx.userId) },
  },

  nudge_team_member: {
    risk: 'alto',
    description: 'Manda um recado curto para alguém da equipe (aparece na tela da pessoa). Use para pedir que atenda cliente esperando ou para elogiar. Precisa de aprovação do dono.',
    schema: obj({ name: str('Nome da pessoa da equipe'), message: str('Recado (curto e respeitoso)', { maxLength: 400 }) }, ['name', 'message']),
    async describe(ctx, { name, message }) {
      const m = await ctx.deps.team.findMember(ctx.userId, { name })
      return `Chamar ${m.name}: "${String(message).slice(0, 160)}"`
    },
    async run(ctx, { name, message }) {
      return ctx.deps.team.sendNudge(ctx.userId, { name, message, from: ctx.agent?.name || 'Agente' })
    },
  },

  // ── Mundo externo (alto: só roda depois de aprovado) ────────────────────
  queue_ai_call: {
    risk: 'alto',
    description: 'Coloca um lead na fila de ligação da assistente de voz (liga em horário comercial e qualifica). Precisa de aprovação do dono.',
    schema: obj({ client_id: str('Id do lead') }, ['client_id']),
    async describe(ctx, { client_id }) {
      const c = await getClient(ctx, client_id, 'id, name, phone')
      return `Ligar com IA para ${c.name}${c.phone ? ` (${c.phone})` : ''}.`
    },
    async run(ctx, { client_id }) {
      return ctx.deps.prospecting.queueCall(ctx.userId, client_id)
    },
  },

  send_whatsapp: {
    risk: 'alto',
    description: 'Envia uma mensagem de WhatsApp para um lead. Precisa de aprovação do dono antes de sair.',
    schema: obj({ client_id: str('Id do lead'), text: str('Mensagem a enviar', { maxLength: 1000 }) }, ['client_id', 'text']),
    async describe(ctx, { client_id, text }) {
      const c = await getClient(ctx, client_id, 'id, name, phone')
      const t = String(text)
      return `Enviar WhatsApp para ${c.name}: "${t.length > 160 ? t.slice(0, 157) + '…' : t}"`
    },
    async run(ctx, { client_id, text }) {
      const c = await getClient(ctx, client_id, 'id, name, phone')
      const digits = String(c.phone || '').replace(/\D/g, '')
      if (digits.length < 10) throw Object.assign(new Error('O lead não tem um telefone válido.'), { expected: true })
      await ctx.deps.sendText({ jid: digits, userId: ctx.userId, pushName: c.name, contact: { name: c.name } }, String(text).slice(0, 1000))
      return { sent: true, client: c.name }
    },
  },
}

// Ferramentas de cada agente padrão (agents.tools vazio = usa esta lista).
const TOOLS_BY_KIND = {
  comercial: ['search_contacts', 'list_tasks', 'list_pipeline', 'list_hot_leads', 'update_opportunity', 'get_calendar', 'get_goal_progress', 'create_task', 'move_pipeline_stage', 'create_note', 'schedule_meeting', 'queue_ai_call', 'send_whatsapp', 'remember', 'search_memories'],
  atendente: ['search_contacts', 'list_tasks', 'list_hot_leads', 'team_overview', 'create_task', 'create_note', 'send_whatsapp', 'nudge_team_member', 'remember', 'search_memories'],
  prospector: ['search_leads', 'search_instagram_leads', 'search_linkedin_leads', 'hunt_linkedin_leads', 'start_instagram_crawl', 'enrich_leads', 'list_my_leads', 'find_my_leads_instagram', 'import_leads', 'scan_conversations_for_leads', 'list_hot_leads', 'search_contacts', 'queue_ai_call', 'remember', 'search_memories'],
  agenda: ['get_calendar', 'list_tasks', 'list_projects', 'create_task', 'schedule_meeting', 'search_contacts', 'remember', 'search_memories'],
  metas: ['get_goal_progress', 'list_pipeline', 'team_overview', 'nudge_team_member', 'search_contacts', 'remember', 'search_memories'],
  analista: ['list_pipeline', 'get_goal_progress', 'list_tasks', 'list_invoices', 'list_projects', 'team_overview', 'search_contacts', 'send_whatsapp', 'remember', 'search_memories'],
}

function toolsForAgent(agent) {
  const names = Array.isArray(agent?.tools) && agent.tools.length ? agent.tools : (TOOLS_BY_KIND[agent?.kind] || [])
  return names.filter(n => TOOLS[n]).map(n => ({ name: n, ...TOOLS[n] }))
}

module.exports = { TOOLS, TOOLS_BY_KIND, toolsForAgent, safeLike }
