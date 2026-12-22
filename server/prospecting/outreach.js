// Prospecção Fase 4 — Abordagem com aprovação.
//
// 1. Preparar: para cada lead escolhido em "Meus leads" (ou na busca), monta a 1ª mensagem:
//    a abertura do Diagnóstico IA (se houver) → uma frase gerada pela IA grátis → o modelo da conta.
//    Fica como RASCUNHO. Leads sem WhatsApp, excluídos, que pediram para sair (LGPD), que já
//    conversam com você ou que já foram abordados ficam de fora, com o motivo.
// 2. Aprovar: a pessoa revisa/edita e aprova. Nada sai sem aprovação.
// 3. Enviar: o motor manda UMA mensagem por vez por conta, só no horário comercial (Brasília),
//    respeitando o limite diário e um intervalo com variação (protege o número).
//    Antes de cada envio confere de novo a exclusão e o consentimento.
// 4. Resposta: quando o lead responde, a abordagem vira "respondeu", o follow-up pendente é
//    cancelado, o lead vai para o CRM e a conta recebe um aviso.
// 5. Follow-up: sem resposta em N dias, cria um rascunho de follow-up — que também precisa de aprovação.
const { supabase, isConfigured } = require('../supabaseClient')
const quality = require('./quality')
const identity = require('./identity')

const TZ_OFFSET_H = -3 // America/Sao_Paulo (sem horário de verão desde 2019)
const TICK_MS = 60_000
const PREPARE_MAX = 50
const RECONTACT_DAYS = 30
const OPEN = ['rascunho', 'aprovado', 'enviando']
const STATUSES = ['rascunho', 'aprovado', 'enviando', 'enviado', 'respondeu', 'falhou', 'cancelado', 'bloqueado']
const SETTINGS_DEFAULTS = { daily_limit: 20, start_hour: 9, end_hour: 18, weekdays_only: true, min_gap_minutes: 4, followup_days: 3, template: '', followup_template: '', paused: false }
const DEFAULT_FOLLOWUP = 'Oi{, nome_curto}! Passando só para saber se você chegou a ver minha mensagem. Se não for o momento, sem problema — é só me avisar.'
const MISSING = /prospect_outreach|outreach_settings|does not exist|schema cache|PGRST20[45]|42P01/i
const isMissing = (e) => MISSING.test(`${e?.code || ''} ${e?.message || ''}`)
const httpError = (status, message) => Object.assign(new Error(message), { status })
const clampInt = (v, a, b, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(a, Math.min(b, n)) : d }

// ── Funções puras (testadas) ────────────────────────────────────────────────
function cleanSettings(p = {}) {
  const out = {}
  if ('daily_limit' in p) out.daily_limit = clampInt(p.daily_limit, 1, 60, 20)
  if ('start_hour' in p) out.start_hour = clampInt(p.start_hour, 0, 23, 9)
  if ('end_hour' in p) out.end_hour = clampInt(p.end_hour, 1, 24, 18)
  if ('weekdays_only' in p) out.weekdays_only = Boolean(p.weekdays_only)
  if ('min_gap_minutes' in p) out.min_gap_minutes = clampInt(p.min_gap_minutes, 2, 120, 4)
  if ('followup_days' in p) out.followup_days = clampInt(p.followup_days, 0, 30, 3)
  if ('template' in p) out.template = String(p.template || '').slice(0, 1000)
  if ('followup_template' in p) out.followup_template = String(p.followup_template || '').slice(0, 1000)
  if ('paused' in p) out.paused = Boolean(p.paused)
  if (out.start_hour != null && out.end_hour != null && out.start_hour >= out.end_hour) out.end_hour = Math.min(24, out.start_hour + 1)
  return out
}

const localOf = (now) => new Date(new Date(now).getTime() + TZ_OFFSET_H * 3600_000)
// Dentro da janela de envio? (horário de Brasília; dias úteis se pedido)
function inWindow(now, s = SETTINGS_DEFAULTS) {
  const l = localOf(now)
  const day = l.getUTCDay(), h = l.getUTCHours()
  if (s.weekdays_only && (day === 0 || day === 6)) return false
  return h >= s.start_hour && h < s.end_hour
}
// Meia-noite de hoje em Brasília, em UTC (para contar os envios do dia).
function dayStart(now) {
  const l = localOf(now)
  return new Date(Date.UTC(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate()) - TZ_OFFSET_H * 3600_000)
}

const firstName = (name) => {
  const n = String(name || '').replace(/\b(ltda|me|eireli|epp|s\/?a)\b\.?/gi, '').trim()
  return n.split(/\s+/).slice(0, 3).join(' ')
}
// Nome da empresa do lead como se fala: nome fantasia, sem CNPJ na frente, sem "LTDA"/"ME" e sem tudo em maiúsculas.
const LEGAL = /[\s,.-]+(?:ltda|me|epp|eireli|mei|s\/a|s\.a\.?|limitada)\.?$/i
const LEGAL_MID = /\s+(?:ltda|eireli|s\/a)(?![\p{L}]).*$/iu // "X LTDA - SCP Centro Oeste"
const SMALL = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em'])
const titleCase = (s) => s.toLowerCase().split(' ').map((w, i) => (i && SMALL.has(w) ? w : !/[aeiouáéíóúâêôãõà]/.test(w) ? w.toUpperCase() : w.replace(/^\p{L}/u, c => c.toUpperCase()))).join(' ')
// Lead que é uma pessoa ("ANDRE MOURA", perfil de MEI): devolve o primeiro nome. Erra para o lado de não achar.
const FIRST = new Set(('ana andre andré antonio antônio aline amanda adriana alexandre alex alessandra beatriz bruna bruno camila carla carlos carolina caroline cesar césar claudia cláudia cristiane cristina daniel daniela danilo davi debora débora diego douglas eduardo elaine eliane eneias enéias erica érica fabio fábio fabiana felipe fernanda fernando flavia flávia francisco gabriel gabriela giovana giovanna guilherme gustavo helena henrique igor isabela isabel jessica jéssica joao joão jorge jose josé julia júlia juliana julio júlio larissa laura leandro leonardo leticia letícia lucas luciana luciano luis luís luiz marcela marcelo marcia márcia marcos marcio márcio maria mariana mario mário mateus matheus mauricio maurício michele michelle monica mônica natalia natália nicolas otavio otávio patricia patrícia paula paulo pedro priscila rafael rafaela raquel renata renato ricardo rita roberta roberto rodrigo rogerio rogério rosa sandra sergio sérgio silvia sílvia simone sonia sônia tatiana thais thaís thales thiago tiago vanessa vera vinicius vinícius vitor victor viviane wagner wellington william marta jonas hamilton andreia andréia mirella filipe nanci elena anna karol karine gemma deborah déborah andressa caio rodolfo angelica angélica barbara bárbara elis larissa renan samuel sabrina tamires tânia tania valeria valéria rubens ronaldo reinaldo regina pamela pâmela otto nelson milena lorena leila kelly joana ivan hugo heloisa heloísa gilberto gisele fabricio fabrício everton evandro emerson denise diogo claudio cláudio cintia cíntia cecilia cecília celso augusto arthur artur alice alan adriano sebastiao sebastião carol nathalia ariella janna weslei wesley kesley johnson').split(' '))
const SURNAME = new Set(('silva santos oliveira souza sousa rodrigues ferreira alves pereira lima gomes costa ribeiro martins carvalho almeida lopes soares fernandes vieira barbosa rocha dias nascimento andrade moreira nunes marques machado mendes freitas cardoso ramos gonçalves goncalves santana teixeira moura monteiro gonzalez gonzález araujo araújo pinto cavalcanti correia batista campos castro melo mello reis miranda duarte azevedo cunha farias faria borges prado peixoto leite barros nogueira noronha queiroz corrêa correa galvão galvao mourão mourao bandeira frota antonini junior júnior filho neto sobrinho').split(' '))
const BIZ = /(?<!\p{L})(?:com[eé]rcio|servi[cç]os?|studio|est[uú]dio|cl[ií]nica|loja|escola|engenharia|turismo|consultoria|holding|tech|assessoria|advocacia|advogados|contabilidade|cont[aá]bil|imobili[aá]ria|im[oó]veis|academia|restaurante|bar|caf[eé]|padaria|grupo|instituto|centro|odonto\p{L}*|est[eé]tica|sal[aã]o|beleza|moda|distribuidora|ind[uú]stria|transportes?|log[ií]stica|marketing|ag[eê]ncia|digital|solu[cç][oõ]es|empreendimentos|participa[cç][oõ]es|eventos|fotografia|pet|auto|seguros|corretora|lavanderia|doces|buffet|empreendedoras?|associados|cia)(?!\p{L})/iu
function personFirstName(name) {
  // "Gustavo Salles (Hiring…)", "Ana Lima • Mentora", "Andreia Oliveira, MSc.", "Prof. Rafael Gonçalves"
  const base = String(name || '').replace(/\s*[(•|,–—].*$/, '').replace(/^(?:prof|profa|dr|dra|sr|sra)\.?\s+/i, '').trim()
  const w = base.split(/\s+/)
  if (w.length < 2 || w.length > 5 || !w.every(x => /^\p{L}+$/u.test(x)) || BIZ.test(base)) return ''
  const low = w.map(x => x.toLowerCase())
  return FIRST.has(low[0]) || low.slice(1).some(x => SURNAME.has(x)) ? titleCase(w[0]) : ''
}
function businessName(lead = {}) {
  const fantasia = String(lead.data?.company?.nome_fantasia || '').trim()
  if (!fantasia && personFirstName(lead.name)) return 'sua empresa'
  const raw = String(fantasia || lead.name || '').replace(/\s+/g, ' ').trim()
  let n = raw.replace(/^[\d./-]{8,}\s*/, '')
  for (let i = 0; i < 3 && LEGAL.test(n); i++) n = n.replace(LEGAL, '').trim()
  const cut = n.replace(LEGAL_MID, '').trim()
  if (cut.length >= 3) n = cut
  if (n === n.toUpperCase() && /\p{L}{4,}/u.test(n)) n = titleCase(n)
  return n || String(lead.name || '').trim()
}
// Campos entre colchetes que as pessoas costumam escrever no modelo ("Olá, [Nome]"). [Nome] = pessoa do contato.
const BRACKETS = { nome: 'contato', 'nome do contato': 'contato', contato: 'contato', empresa: 'empresa', 'nome da empresa': 'empresa', cidade: 'cidade', segmento: 'segmento', 'minha empresa': 'minha_empresa', 'sua empresa': 'minha_empresa', 'meu nome': 'meu_nome', 'seu nome': 'meu_nome' }
// Modelo com {nome}, {nome_curto}, {empresa}, {contato}, {cidade}, {segmento}, {oferta}, {minha_empresa}, {meu_nome}, {apresentacao}.
// "{, nome_curto}" → ", Fulano" (ou nada). Campo sem valor some sem deixar vírgula ou linha sobrando.
function fillTemplate(tpl, lead = {}, profile = {}) {
  const vals = {
    nome: String(lead.name || '').trim(), nome_curto: firstName(lead.name), empresa: businessName(lead), contato: String(lead.contact_name || lead.data?.contact_name || '').trim() || (lead.data?.company?.nome_fantasia ? '' : personFirstName(lead.name)),
    cidade: String(lead.city || '').trim(), segmento: String(lead.category || '').trim().toLowerCase(), oferta: String(profile.offer || '').trim(),
    minha_empresa: String(profile.company || '').trim(), meu_nome: String(profile.sender || '').trim(), apresentacao: identity.intro(profile).trim(),
  }
  return String(tpl || '')
    .replace(/\[([^\]\n]{2,30})\]/g, (m, k) => (BRACKETS[k.trim().toLowerCase()] ? `{${BRACKETS[k.trim().toLowerCase()]}}` : m))
    .replace(/\{([,;.!?\s-]*)(nome_curto|nome|empresa|contato|cidade|segmento|oferta|minha_empresa|meu_nome|apresentacao)\}/g, (_, pre, k) => (vals[k] ? `${pre}${vals[k]}` : ''))
    .replace(/,(?:[ \t]*,)+/g, ',').replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+$/gm, '').replace(/\s+([,.!?])/g, '$1').replace(/\n{3,}/g, '\n\n').trim()
}
function defaultOpening(lead = {}, profile = {}) {
  const where = lead.city ? ` aí em ${lead.city}` : ''
  const hi = `Oi, tudo bem? ${identity.intro(profile)}`
  return profile.offer
    ? fillTemplate(`${hi}Vi a {nome}${where} e acho que posso ajudar vocês com ${String(profile.offer).slice(0, 140)}. Posso te explicar em 2 minutos por aqui?`, lead, profile)
    : fillTemplate(`${hi}Vi a {nome}${where} e queria te apresentar um trabalho que pode ajudar vocês a atender e vender mais pelo WhatsApp. Posso te mandar uma explicação rápida?`, lead, profile)
}

// Acerta quem está falando num rascunho. null = o texto não dá para aproveitar (usar a abertura padrão).
// prev: identidade anterior, para trocar o nome antigo pelo novo. strict: texto da IA, confere se ela se passou por outra empresa.
function fixIdentity(message, me = {}, { prev = {}, strict = true } = {}) {
  let text = String(message || '')
  text = identity.swapName(text, prev.company, me.company)
  text = identity.swapName(text, prev.sender, me.sender)
  text = identity.fillPlaceholders(text, me)
  if (identity.hasPlaceholder(text) || (strict && identity.falseIdentity(text, me))) return null
  return strict ? identity.introduce(text, me) : text
}

// Quem pode receber a 1ª mensagem. ctx: { excluded: Map, conversations: Set(phone), contacted: Map(phone → status), optedOut: Set(phone) }
function eligibility(lead, ctx = {}) {
  const phone = quality.phoneKey(lead.phone || lead.whatsapp)
  if (!phone) return { ok: false, reason: lead.source === 'instagram' ? 'sem telefone — aborde pelo Direct do Instagram' : 'sem telefone' }
  if (lead.has_whatsapp === false || lead.hasWhatsapp === false) return { ok: false, reason: 'número sem WhatsApp' }
  if (lead.status === 'descartado') return { ok: false, reason: 'descartado' }
  const ex = ctx.excluded && quality.leadKeys({ ...lead, phone }).find(k => ctx.excluded.has(k))
  if (ex) return { ok: false, reason: ctx.excluded.get(ex) === 'opt_out' ? 'pediu para sair' : 'na lista de exclusão' }
  if (ctx.optedOut?.has(phone)) return { ok: false, reason: 'sem consentimento (LGPD)' }
  const prev = ctx.contacted?.get(phone)
  if (prev && OPEN.includes(prev)) return { ok: false, reason: 'já está na fila de abordagem' }
  if (prev) return { ok: false, reason: 'já foi abordado nos últimos 30 dias' }
  if (ctx.conversations?.has(phone)) return { ok: false, reason: 'já conversa com você no WhatsApp' }
  return { ok: true, phone }
}

const isDisconnected = (e) => {
  const msg = `${e?.response?.data?.error || ''} ${e?.message || ''}`
  return /não conectad|nao conectad|not connected|desconectad|sem sessão|no session/i.test(msg) || [404, 409, 503].includes(e?.response?.status)
}

// Um passo do motor para UMA conta: decide se envia agora e envia no máximo 1 mensagem.
// deps: { now, sentToday(), lastSentAt(), nextAt, claim(row), isBlocked(row) → motivo|null, send(row), finish(row, patch) }
async function processUser(userId, settings, queue, deps) {
  const now = deps.now || new Date()
  if (settings.paused) return { skipped: 'pausado' }
  if (!inWindow(now, settings)) return { skipped: 'fora do horário' }
  if (!queue.length) return { skipped: 'fila vazia' }
  const sent = await deps.sentToday()
  if (sent >= settings.daily_limit) return { skipped: 'limite do dia' }
  const last = await deps.lastSentAt()
  const nextAt = deps.nextAt || (last ? new Date(new Date(last).getTime() + settings.min_gap_minutes * 60_000) : null)
  if (nextAt && now < nextAt) return { skipped: 'intervalo' }
  for (const row of queue) {
    if (!(await deps.claim(row))) continue
    const blocked = await deps.isBlocked(row)
    if (blocked) { await deps.finish(row, { status: 'bloqueado', reason: blocked }); continue }
    try {
      await deps.send(row)
      await deps.finish(row, { status: 'enviado', sent_at: now.toISOString(), reason: null })
      return { sent: row.id }
    } catch (e) {
      if (isDisconnected(e)) { await deps.finish(row, { status: 'aprovado', reason: 'WhatsApp desconectado — envia quando reconectar' }); return { skipped: 'desconectado' } }
      await deps.finish(row, { status: 'falhou', reason: String(e?.response?.data?.error || e?.message || e).slice(0, 200) })
      return { failed: row.id }
    }
  }
  return { skipped: 'nada liberado' }
}

// ── Banco ───────────────────────────────────────────────────────────────────
const settingsCache = new Map()
async function getSettings(userId) {
  const hit = settingsCache.get(userId)
  if (hit && Date.now() - hit.at < 60_000) return hit.value
  const { data, error } = await supabase.from('outreach_settings').select('*').eq('user_id', userId).maybeSingle()
  if (error) { if (isMissing(error)) return { ...SETTINGS_DEFAULTS, missing: true }; throw error }
  const value = { ...SETTINGS_DEFAULTS, ...(data || {}) }
  settingsCache.set(userId, { at: Date.now(), value })
  return value
}
async function saveSettings(userId, patch) {
  const clean = cleanSettings(patch)
  const cur = await getSettings(userId)
  if (cur.missing) throw Object.assign(new Error('prospect_outreach does not exist'), { code: '42P01' })
  const merged = { ...cur, ...clean }
  if (merged.start_hour >= merged.end_hour) throw httpError(400, 'O horário de início precisa ser antes do fim.')
  const row = { user_id: userId, ...Object.fromEntries(Object.keys(SETTINGS_DEFAULTS).map(k => [k, merged[k]])), updated_at: new Date().toISOString() }
  const { error } = await supabase.from('outreach_settings').upsert(row, { onConflict: 'user_id' })
  if (error) throw error
  settingsCache.delete(userId)
  return getSettings(userId)
}

async function profileOf(userId, strict = false) {
  const { data, error } = await supabase.from('prospecting_profiles').select('profile').eq('user_id', userId).maybeSingle().then(r => r, (e) => ({ data: null, error: e }))
  if (strict && error) throw error // vai regravar: não pode confundir falha com "vazio"
  return data?.profile || {}
}

async function optedOutPhones(userId, phones) {
  const out = new Set()
  try {
    const consent = require('../lgpd/consent')
    const state = await consent.stateFor(userId, phones.map(phone => ({ phone })), supabase, { tags: false })
    for (const p of phones) if (!consent.decideRecipient({ phone: p }, { ...state, strict: false }).ok) out.add(p)
  } catch { /* sem LGPD: só a lista de exclusão vale */ }
  return out
}

// IA grátis: uma frase de abertura curta (quando não há diagnóstico).
async function aiOpening(userId, lead, profile, deps = {}) {
  const chat = deps.chatComplete || require('../aiProvider').chatComplete
  const system = 'Você escreve a PRIMEIRA mensagem de WhatsApp de um vendedor para uma empresa que ainda não o conhece. Português do Brasil, tom humano e educado, até 300 caracteres, cite 1 detalhe real da empresa (nome, cidade, segmento ou nota no Google) usando só os dados abaixo — não invente elogios, avaliações nem serviços —, termine com uma pergunta simples. Sem links, sem promessas exageradas, no máximo 1 emoji. ' + identity.promptRule(profile) + ' Responda só com a mensagem.'
  const user = [
    `OFERTA DO VENDEDOR: ${profile.offer || 'não informada (algo útil para atender e vender mais pelo WhatsApp)'}`,
    `EMPRESA: ${lead.name}`, lead.category ? `Segmento: ${lead.category}` : null, lead.city ? `Cidade: ${lead.city}${lead.state ? '/' + lead.state : ''}` : null,
    lead.data?.rating != null ? `Google: nota ${lead.data.rating} com ${lead.data.reviews || 0} avaliações` : null,
  ].filter(Boolean).join('\n')
  try {
    const r = await chat({ userId, provider: 'auto', systemPrompt: system, userMessage: user, temperature: 0.6, maxTokens: 200 })
    const text = r?.success ? String(r.response || '').replace(/^["“']|["”']$/g, '').replace(/https?:\/\/\S+/g, '').trim() : ''
    return text.length >= 20 ? fixIdentity(text.slice(0, 400), profile) : null
  } catch { return null }
}

// Prepara rascunhos para leads de "Meus leads" (ids) ou da busca (leads → salva antes).
async function prepare(userId, { ids = [], leads = [], source, searchLabel, useAi = true, identity: who } = {}, deps = {}) {
  if (!isConfigured) throw httpError(503, 'Supabase não configurado')
  // Em nome de quem: vem da janela "Preparar abordagem"; sem ela, vale o nome já salvo.
  const known = identity.cleanIdentity(await profileOf(userId))
  if (!identity.cleanIdentity(who).company && !known.company) throw Object.assign(httpError(400, 'Informe o nome da sua empresa na aba Abordagem antes de preparar as mensagens.'), { code: 'company_missing' })
  if (identity.cleanIdentity(who).company) await saveIdentity(userId, who, { refresh: !known.company })
  const saved = require('./saved')
  let rows = []
  if (leads.length) {
    await saved.saveLeads(userId, leads.slice(0, PREPARE_MAX), { source, status: 'novo', searchLabel })
    const keys = leads.slice(0, PREPARE_MAX).map(saved.leadKey).filter(Boolean)
    const { data, error } = await supabase.from('prospect_leads').select('*').eq('user_id', userId).in('key', keys)
    if (error) throw error
    rows = data || []
  } else {
    const list = [...new Set(ids.map(String))].slice(0, PREPARE_MAX)
    if (!list.length) throw httpError(400, 'Nenhum lead selecionado.')
    const { data, error } = await supabase.from('prospect_leads').select('*').eq('user_id', userId).in('id', list)
    if (error) throw error
    rows = data || []
  }
  if (!rows.length) throw httpError(400, 'Nenhum lead encontrado.')

  const phones = rows.map(r => quality.phoneKey(r.phone || r.data?.whatsapp)).filter(Boolean)
  const since = new Date(Date.now() - RECONTACT_DAYS * 864e5).toISOString()
  const [excluded, prevRes, convRes, optedOut, profile, settings] = await Promise.all([
    quality.exclusionMap(userId),
    supabase.from('prospect_outreach').select('phone, status, created_at').eq('user_id', userId).in('phone', phones.length ? phones : ['-']).gte('created_at', since),
    supabase.from('conversations').select('contact_phone').eq('user_id', userId).in('contact_phone', phones.length ? phones : ['-']),
    optedOutPhones(userId, phones),
    profileOf(userId),
    getSettings(userId),
  ])
  if (settings.missing) throw Object.assign(new Error('prospect_outreach does not exist'), { code: '42P01' })
  if (prevRes.error) throw prevRes.error
  const contacted = new Map()
  for (const r of prevRes.data || []) if (!contacted.has(r.phone) || OPEN.includes(r.status)) contacted.set(r.phone, r.status)
  // Já existe conversa com esse número no Chat → não é abordagem fria (é contato seu).
  const convPhones = new Set((convRes.data || []).map(c => c.contact_phone))
  const ctx = { excluded, contacted, conversations: convPhones, optedOut }

  const keys = rows.map(r => r.key).filter(Boolean)
  const { data: diags } = await supabase.from('lead_diagnoses').select('lead_key, opening, created_at').eq('user_id', userId).in('lead_key', keys.length ? keys : ['-'])
    .then(r => r, () => ({ data: [] }))
  const openingByKey = new Map((diags || []).filter(d => d.opening).map(d => [d.lead_key, d.opening]))

  const skipped = [], toInsert = []
  const ready = []
  for (const r of rows) {
    const el = eligibility(r, ctx)
    if (!el.ok) { skipped.push({ id: r.id, name: r.name, reason: el.reason }); continue }
    ctx.contacted.set(el.phone, 'rascunho') // evita 2 rascunhos para o mesmo número na mesma leva
    ready.push({ r, phone: el.phone })
  }
  for (let i = 0; i < ready.length; i += 3) {
    const part = await Promise.all(ready.slice(i, i + 3).map(async ({ r, phone }) => {
      // O modelo que a conta escolheu vem antes da abertura do Diagnóstico IA.
      let message = settings.template ? fillTemplate(settings.template, r, profile) : '', origin = 'modelo'
      if (!message) { message = openingByKey.get(r.key); origin = 'diagnostico'; if (message) message = fixIdentity(message, profile) }
      if (!message && useAi) { message = await aiOpening(userId, r, profile, deps); origin = 'ia' }
      if (!message) { message = defaultOpening(r, profile); origin = 'modelo' }
      return { user_id: userId, lead_id: r.id, lead_key: r.key, name: String(r.name || '').slice(0, 200), phone, step: 1, message: message.slice(0, 1000), status: 'rascunho', origin }
    }))
    toInsert.push(...part)
  }
  if (toInsert.length) {
    const { error } = await supabase.from('prospect_outreach').insert(toInsert)
    if (error) throw error
  }
  return { created: toInsert.length, skipped }
}

async function list(userId, { status } = {}) {
  let q = supabase.from('prospect_outreach').select('*').eq('user_id', userId)
  if (status === 'fila') q = q.in('status', ['aprovado', 'enviando'])
  else if (status === 'problemas') q = q.in('status', ['falhou', 'bloqueado', 'cancelado'])
  else if (STATUSES.includes(status)) q = q.eq('status', status)
  const { data, error } = await q.order(status === 'enviado' || status === 'respondeu' ? 'sent_at' : 'created_at', { ascending: status === 'fila' }).limit(300)
  if (error) throw error
  return data || []
}

async function summary(userId, now = new Date()) {
  const settings = await getSettings(userId)
  if (settings.missing) return { missing: true }
  const { data, error } = await supabase.from('prospect_outreach').select('status, sent_at, replied_at').eq('user_id', userId).limit(20000)
  if (error) throw error
  const counts = Object.fromEntries(STATUSES.map(s => [s, 0]))
  const start = dayStart(now).toISOString()
  let sentToday = 0, last = null
  for (const r of data || []) {
    counts[r.status] = (counts[r.status] || 0) + 1
    if (r.sent_at) { if (r.sent_at >= start) sentToday++; if (!last || r.sent_at > last) last = r.sent_at }
  }
  const sentTotal = counts.enviado + counts.respondeu
  return {
    identity: await getIdentity(userId),
    settings, counts, sentToday, lastSentAt: last, inWindow: inWindow(now, settings),
    replyRate: sentTotal ? Math.round((counts.respondeu / sentTotal) * 100) : null,
  }
}

// Quem fala, para a tela. suggested: nome já informado em outro agente, enquanto a conta não escolheu.
async function getIdentity(userId) {
  const me = identity.cleanIdentity(await profileOf(userId))
  if (me.company) return { ...me, suggested: '' }
  for (const t of ['scheduling_agent', 'lead_agent_settings', 'voice_agent']) {
    const { data } = await supabase.from(t).select('business_name').eq('user_id', userId).maybeSingle().then(r => r, () => ({ data: null }))
    const name = identity.cleanIdentity({ company: data?.business_name }).company
    if (name) return { ...me, suggested: name }
  }
  return { ...me, suggested: '' }
}
// Salva o nome da empresa (e da pessoa) e acerta as mensagens que ainda não saíram.
async function saveIdentity(userId, body = {}, { refresh = true } = {}) {
  const me = identity.cleanIdentity(body)
  if (!me.company) throw httpError(400, 'Informe o nome da sua empresa.')
  const cur = await profileOf(userId, true)
  const prev = identity.cleanIdentity(cur)
  const profile = { ...cur, ...me }
  const { error } = await supabase.from('prospecting_profiles').upsert({ user_id: userId, profile, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
  if (error) throw error
  if (!refresh) return { identity: me, updated: 0 } // outra marca: as mensagens antigas ficam com o nome delas

  const { data: rows, error: e2 } = await supabase.from('prospect_outreach').select('id, lead_id, name, message, origin, status, step').eq('user_id', userId).in('status', ['rascunho', 'aprovado']).limit(1000)
  if (e2) throw e2
  const leads = await leadsById(userId, (rows || []).map(r => r.lead_id))
  let updated = 0
  for (const r of rows || []) {
    const next = refreshMessage(r, leads.get(r.lead_id) || { name: r.name }, profile, prev)
    if (!next || next.message === r.message) continue
    // O status na condição evita mexer no que acabou de sair.
    const { data: ok, error: e3 } = await supabase.from('prospect_outreach').update({ ...next, updated_at: new Date().toISOString() }).eq('user_id', userId).eq('id', r.id).eq('status', r.status).select('id')
    if (e3) throw e3
    if (ok?.length) updated++
  }
  if (updated) emit(userId, 'outreach_update', { identity: true })
  return { identity: me, updated }
}
async function leadsById(userId, ids) {
  const list = [...new Set((ids || []).filter(Boolean))], leads = new Map()
  for (let i = 0; i < list.length; i += 100) {
    const { data } = await supabase.from('prospect_leads').select('id, name, city, category, data').eq('user_id', userId).in('id', list.slice(i, i + 100))
    for (const l of data || []) leads.set(l.id, l)
  }
  return leads
}
// Reescreve com o modelo da conta as mensagens que ainda esperam aprovação (1ª mensagem e follow-up).
async function applyTemplate(userId) {
  if (!isConfigured) throw httpError(503, 'Supabase não configurado')
  const [settings, profile] = await Promise.all([getSettings(userId), profileOf(userId)])
  if (settings.missing) throw Object.assign(new Error('prospect_outreach does not exist'), { code: '42P01' })
  if (!settings.template && !settings.followup_template) throw httpError(400, 'Escolha ou escreva um modelo e salve as regras antes.')
  if (!identity.cleanIdentity(profile).company) throw Object.assign(httpError(400, 'Informe o nome da sua empresa na aba Abordagem antes de usar o modelo.'), { code: 'company_missing' })
  const { data: rows, error } = await supabase.from('prospect_outreach').select('id, lead_id, name, step, message').eq('user_id', userId).eq('status', 'rascunho').limit(1000)
  if (error) throw error
  const leads = await leadsById(userId, (rows || []).map(r => r.lead_id))
  let updated = 0
  for (const r of rows || []) {
    const tpl = r.step === 2 ? settings.followup_template : settings.template
    if (!tpl) continue
    const message = fillTemplate(tpl, leads.get(r.lead_id) || { name: r.name }, profile).slice(0, 1000)
    if (message.length < 5 || message === r.message) continue
    const { data: ok, error: e2 } = await supabase.from('prospect_outreach').update({ message, origin: 'modelo', updated_at: new Date().toISOString() }).eq('user_id', userId).eq('id', r.id).eq('status', 'rascunho').select('id')
    if (e2) throw e2
    if (ok?.length) updated++
  }
  if (updated) emit(userId, 'outreach_update', { template: true })
  return { updated }
}
const OUR_OPENING = /^Oi, tudo bem\? .*Vi a .*(queria te apresentar um trabalho que pode ajudar|acho que posso ajudar vocês com)/
// Novo texto de uma mensagem parada, ou null para não mexer. O que a pessoa escreveu ou já aprovou só tem o nome trocado.
function refreshMessage(row, lead, profile, prev) {
  const ours = ['ia', 'diagnostico'].includes(row.origin) || (row.origin === 'modelo' && OUR_OPENING.test(row.message)) // escrito pelo CRM, não pela pessoa
  const strict = row.status === 'rascunho' && ours
  const fixed = fixIdentity(row.message, profile, { prev, strict })
  if (fixed) return { message: fixed.slice(0, 1000) }
  return strict && row.step !== 2 ? { message: defaultOpening(lead, profile).slice(0, 1000), origin: 'modelo' } : null
}

async function editMessage(userId, id, message) {
  const text = String(message || '').trim().slice(0, 1000)
  if (text.length < 5) throw httpError(400, 'A mensagem está curta demais.')
  const { data, error } = await supabase.from('prospect_outreach').update({ message: text, origin: 'manual', updated_at: new Date().toISOString() })
    .eq('user_id', userId).eq('id', id).in('status', ['rascunho', 'aprovado']).select('*')
  if (error) throw error
  if (!data?.length) throw httpError(409, 'Essa mensagem já foi enviada ou cancelada.')
  return data[0]
}

async function approve(userId, ids, by) {
  const list = [...new Set((ids || []).map(String))].slice(0, 300)
  if (!list.length) throw httpError(400, 'Nada para aprovar.')
  // Mensagem com campo por preencher ("[Sua Empresa]") não entra na fila.
  const { data: texts, error: e0 } = await supabase.from('prospect_outreach').select('id, message').eq('user_id', userId).in('id', list).eq('status', 'rascunho')
  if (e0) throw e0
  const ok = (texts || []).filter(r => !identity.hasPlaceholder(r.message)).map(r => r.id)
  const held = (texts || []).length - ok.length
  if (!ok.length) { if (held) throw httpError(400, 'Falta preencher o nome da sua empresa na mensagem. Informe o nome no alto desta aba.'); return { approved: 0, held } }
  const { data, error } = await supabase.from('prospect_outreach').update({ status: 'aprovado', approved_at: new Date().toISOString(), approved_by: String(by || '').slice(0, 120) || null, reason: null, updated_at: new Date().toISOString() })
    .eq('user_id', userId).in('id', ok).eq('status', 'rascunho').select('id')
  if (error) throw error
  return { approved: (data || []).length, held }
}

async function cancel(userId, ids) {
  const list = [...new Set((ids || []).map(String))].slice(0, 300)
  if (!list.length) throw httpError(400, 'Nada para cancelar.')
  const { data, error } = await supabase.from('prospect_outreach').update({ status: 'cancelado', reason: 'cancelado por você', updated_at: new Date().toISOString() })
    .eq('user_id', userId).in('id', list).in('status', ['rascunho', 'aprovado', 'falhou']).select('id')
  if (error) throw error
  return { canceled: (data || []).length }
}

// Volta mensagens que falharam para a fila (depois de reconectar o WhatsApp, por exemplo).
async function retry(userId, ids) {
  const list = [...new Set((ids || []).map(String))].slice(0, 300)
  const { data, error } = await supabase.from('prospect_outreach').update({ status: 'aprovado', reason: null, updated_at: new Date().toISOString() })
    .eq('user_id', userId).in('id', list).eq('status', 'falhou').select('id')
  if (error) throw error
  return { retried: (data || []).length }
}

function emit(userId, event, payload = {}) {
  try { require('../realtime').emitToUser(userId, event, payload) } catch { /* sem socket */ }
}
async function notify(userId, title, message) {
  try {
    const { data } = await supabase.from('notifications').insert({ user_id: userId, type: 'prospecting', title, message }).select('id, created_at').maybeSingle()
    emit(userId, 'notification', { id: data?.id, type: 'prospecting', title, message, created_at: data?.created_at || new Date().toISOString(), read: false, url: '/prospeccao?aba=abordagem' })
  } catch { /* sem notificações */ }
  try { await require('../pushSender').sendPush(userId, { title, body: message, url: '/prospeccao?aba=abordagem' }) } catch { /* sem push */ }
}

// ── Motor ───────────────────────────────────────────────────────────────────
const nextAtByUser = new Map()
let running = false, ticks = 0

async function sendQueued(now = new Date()) {
  const { data, error } = await supabase.from('prospect_outreach').select('*').eq('status', 'aprovado').order('approved_at', { ascending: true }).limit(500)
  if (error) { if (!isMissing(error)) console.warn('[abordagem] fila:', error.message); return }
  const byUser = new Map()
  for (const r of data || []) byUser.set(r.user_id, [...(byUser.get(r.user_id) || []), r])
  for (const [userId, queue] of byUser) {
    try {
      const settings = await getSettings(userId)
      const consent = require('../lgpd/consent')
      const lgpd = await consent.getSettings(userId).catch(() => ({ missing: true }))
      const res = await processUser(userId, settings, queue, {
        now,
        nextAt: nextAtByUser.get(userId),
        sentToday: async () => {
          const { count } = await supabase.from('prospect_outreach').select('id', { count: 'exact', head: true }).eq('user_id', userId).gte('sent_at', dayStart(now).toISOString())
          return count || 0
        },
        lastSentAt: async () => {
          const { data: l } = await supabase.from('prospect_outreach').select('sent_at').eq('user_id', userId).not('sent_at', 'is', null).order('sent_at', { ascending: false }).limit(1)
          return l?.[0]?.sent_at || null
        },
        claim: async (row) => {
          const { data: c } = await supabase.from('prospect_outreach').update({ status: 'enviando', updated_at: now.toISOString() }).eq('id', row.id).eq('status', 'aprovado').select('id')
          return Boolean(c?.length)
        },
        isBlocked: async (row) => {
          if (identity.hasPlaceholder(row.message)) return 'mensagem com campo por preencher'
          const excluded = await quality.exclusionMap(userId)
          const ex = excluded.get(`phone:${row.phone}`)
          if (ex) return ex === 'opt_out' ? 'pediu para sair' : 'na lista de exclusão'
          if (!(await consent.canMarket(userId, { phone: row.phone }))) return 'sem consentimento (LGPD)'
          if (row.step === 2) {
            const { data: rep } = await supabase.from('prospect_outreach').select('id').eq('user_id', userId).eq('phone', row.phone).eq('status', 'respondeu').limit(1)
            if (rep?.length) return 'o lead já respondeu'
          }
          return null
        },
        send: (row) => require('../flowEngine').sendText({ jid: row.phone, userId, contact: { name: row.name } }, consent.withFooter(row.message, lgpd)),
        finish: async (row, patch) => {
          await supabase.from('prospect_outreach').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', row.id)
          if (patch.status === 'enviado' && row.lead_id) {
            await supabase.from('prospect_leads').update({ status: 'contatado', updated_at: new Date().toISOString() }).eq('id', row.lead_id).eq('user_id', userId).eq('status', 'novo')
          }
          emit(userId, 'outreach_update', { id: row.id, status: patch.status })
        },
      })
      if (res.sent) {
        // Próximo envio: intervalo mínimo + até 100% de variação (não parece robô).
        nextAtByUser.set(userId, new Date(now.getTime() + settings.min_gap_minutes * 60_000 * (1 + Math.random())))
        console.log(`[abordagem] mensagem enviada (${userId.slice(0, 8)})`)
      } else if (res.skipped === 'desconectado') {
        nextAtByUser.set(userId, new Date(now.getTime() + 15 * 60_000))
      }
    } catch (e) { console.warn('[abordagem] envio:', e?.message ?? e) }
  }
}

// Sem resposta em N dias → rascunho de follow-up (também precisa de aprovação).
async function createFollowups(now = new Date()) {
  const { data, error } = await supabase.from('prospect_outreach').select('id, user_id, lead_id, lead_key, name, phone, sent_at')
    .eq('status', 'enviado').eq('step', 1).lt('sent_at', new Date(now.getTime() - 864e5).toISOString()).limit(1000)
  if (error) { if (!isMissing(error)) console.warn('[abordagem] follow-up:', error.message); return }
  const byUser = new Map()
  for (const r of data || []) byUser.set(r.user_id, [...(byUser.get(r.user_id) || []), r])
  for (const [userId, rows] of byUser) {
    const settings = await getSettings(userId)
    if (!settings.followup_days || settings.paused) continue
    const profile = settings.followup_template ? await profileOf(userId) : {}
    const due = rows.filter(r => new Date(r.sent_at) <= new Date(now.getTime() - settings.followup_days * 864e5))
    if (!due.length) continue
    const { data: existing } = await supabase.from('prospect_outreach').select('phone, step, status').eq('user_id', userId).in('phone', due.map(r => r.phone))
    const skip = new Set((existing || []).filter(e => e.step === 2 || e.status === 'respondeu').map(e => e.phone))
    const pick = due.filter(r => !skip.has(r.phone)).slice(0, 30)
    const leads = settings.followup_template ? await leadsById(userId, pick.map(r => r.lead_id)) : new Map()
    const fresh = pick.map(r => ({
      user_id: userId, lead_id: r.lead_id, lead_key: r.lead_key, name: r.name, phone: r.phone, step: 2, status: 'rascunho', origin: 'modelo',
      message: fillTemplate(settings.followup_template || DEFAULT_FOLLOWUP, leads.get(r.lead_id) || { name: r.name }, profile).slice(0, 1000),
    }))
    if (!fresh.length) continue
    const { error: e2 } = await supabase.from('prospect_outreach').insert(fresh)
    if (e2) { console.warn('[abordagem] follow-up:', e2.message); continue }
    await notify(userId, `${fresh.length} follow-up${fresh.length !== 1 ? 's' : ''} para aprovar`, `Leads que não responderam em ${settings.followup_days} dia${settings.followup_days !== 1 ? 's' : ''}. Revise e aprove em Prospecção → Abordagem.`)
    emit(userId, 'outreach_update', { followups: fresh.length })
  }
}

async function tick() {
  if (running || !isConfigured) return
  running = true
  try {
    await sendQueued()
    if (ticks++ % 15 === 0) await createFollowups() // a cada ~15 min
  } catch (e) { console.warn('[abordagem]', e?.message ?? e) }
  running = false
}
function start() {
  if (!isConfigured) return
  setTimeout(tick, 20_000).unref?.()
  setInterval(tick, TICK_MS).unref?.()
}

// Resposta do lead (chamado por inbox.saveIncomingMessage).
async function onInbound({ userId, phone, text }) {
  if (!isConfigured || !userId) return false
  const p = quality.phoneKey(phone) || String(phone || '').replace(/\D/g, '')
  if (!p) return false
  const { data, error } = await supabase.from('prospect_outreach').select('id, lead_id, name, step').eq('user_id', userId).eq('phone', p).eq('status', 'enviado')
    .gte('sent_at', new Date(Date.now() - 60 * 864e5).toISOString())
  if (error || !data?.length) return false
  const now = new Date().toISOString()
  await supabase.from('prospect_outreach').update({ status: 'respondeu', replied_at: now, reply_text: String(text || '').slice(0, 300), updated_at: now }).in('id', data.map(r => r.id))
  await supabase.from('prospect_outreach').update({ status: 'cancelado', reason: 'o lead respondeu', updated_at: now }).eq('user_id', userId).eq('phone', p).in('status', ['rascunho', 'aprovado'])
  const name = data[0].name || p
  const optOut = quality.isOptOut(text)
  const leadId = data.find(r => r.lead_id)?.lead_id
  if (leadId) {
    const saved = require('./saved')
    if (optOut) await saved.setStatus(userId, [leadId], 'descartado').catch(() => {})
    else await saved.importSaved(userId, [leadId]).catch(() => {}) // vira lead no CRM (se ainda não for)
  }
  emit(userId, 'outreach_update', { replied: true })
  if (!optOut) await notify(userId, `${name} respondeu sua abordagem`, `"${String(text || '').slice(0, 120)}" — já está no Chat e no CRM.`)
  return true
}

module.exports = {
  SETTINGS_DEFAULTS, STATUSES, DEFAULT_FOLLOWUP, cleanSettings, inWindow, dayStart, fillTemplate, businessName, defaultOpening, fixIdentity, refreshMessage, eligibility, isDisconnected, processUser,
  getSettings, saveSettings, prepare, list, summary, getIdentity, saveIdentity, applyTemplate, editMessage, approve, cancel, retry, onInbound, sendQueued, createFollowups, tick, start, isMissing,
}
