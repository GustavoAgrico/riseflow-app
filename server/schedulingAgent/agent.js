// Agente de Agendamento no WhatsApp (página /agente-agendamento, tabela scheduling_agent).
//
// Entra na cadeia de mensagens recebidas ANTES do Atendente IA e dos funis: quando está
// ligado, responde ele (texto ou áudio transcrito), consulta a agenda do CRM (meetings),
// oferece 2 horários, confirma, marca, manda a localização e chama um humano nos casos
// sensíveis (a conversa fica "aguardando humano" e o agente se cala). Também manda o
// lembrete da véspera e entende a confirmação de presença.
//
// Melhorias em relação a um fluxo simples de n8n: junta mensagens seguidas antes de
// responder (não responde 3 vezes a "oi" "tudo bem?" "queria marcar"), cliente e
// agendamento ficam no CRM, e nunca marca duas vezes o mesmo horário quando um provedor
// de IA cai no meio da resposta (ferramentas memorizadas por turno).
const { supabase, isConfigured } = require('../supabaseClient')
const slots = require('./slots')
const { transcribe } = require('./transcribe')

const DEBOUNCE_MS = 7000
const COUNT_RESET_MS = 6 * 3600_000
const HISTORY = 20
const MEDIA_PLACEHOLDER = /^(📷 Imagem|🎬 Vídeo|📄 Documento|🎭 Sticker|🎵 Áudio)$/
const HEALTH_KINDS = ['clinica', 'estetica', 'odonto', 'consultorio']
const KINDS = ['clinica', 'estetica', 'odonto', 'consultorio', 'salao', 'outro']

const DEFAULT_REMINDER = 'Oi, {nome}! Passando para lembrar do seu horário de {servico} amanhã, {data}, às {hora}, na {empresa}. Pode confirmar sua presença? Se precisar remarcar, é só responder aqui. 😊'

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
const digits = (s) => String(s || '').replace(/\D/g, '')
const jidToNumber = (jid) => String(jid || '').split('@')[0].split(':')[0]
const clampInt = (v, lo, hi, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def }
const cut = (s, n) => (s == null ? null : String(s).trim().slice(0, n) || null)

// ── Configuração ──────────────────────────────────────────────────────────────
const DEFAULTS = {
  enabled: false, business_name: '', assistant_name: 'Ana', business_kind: 'clinica', services: [],
  hours: { 1: ['09:00', '19:00'], 2: ['09:00', '19:00'], 3: ['09:00', '19:00'], 4: ['09:00', '19:00'], 5: ['09:00', '19:00'], 6: ['09:00', '13:00'] },
  closed_dates: [], buffer_min: 15, step_min: 30, min_notice_hours: 2, days_ahead: 30,
  address: '', maps_url: '', extra_info: '', handoff_extra: '',
  reminder_enabled: true, reminder_hour: 10, reminder_text: '', max_replies: 40,
}

function normalizeConfig(input = {}, { strict = false } = {}) {
  const c = { ...DEFAULTS, ...input }
  const services = (Array.isArray(c.services) ? c.services : []).slice(0, 60).map(s => ({
    name: cut(s?.name, 80), duration: clampInt(s?.duration, 5, 600, 60), price: cut(s?.price, 40) || '', notes: cut(s?.notes, 300) || '',
  })).filter(s => s.name)
  const hours = {}
  for (const w of ['0', '1', '2', '3', '4', '5', '6']) {
    const h = c.hours?.[w]
    if (Array.isArray(h) && h.length >= 2 && slots.toMin(h[0]) != null && slots.toMin(h[1]) != null && slots.toMin(h[1]) > slots.toMin(h[0])) {
      hours[w] = [slots.fromMin(slots.toMin(h[0])), slots.fromMin(slots.toMin(h[1]))]
    } else if (strict && h && h.length) throw Object.assign(new Error('Horário de funcionamento inválido: use HH:MM e o fim depois do início.'), { status: 400 })
  }
  const closed = (Array.isArray(c.closed_dates) ? c.closed_dates : []).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(String(d))).slice(0, 120)
  return {
    enabled: !!c.enabled,
    business_name: cut(c.business_name, 120) || '', assistant_name: cut(c.assistant_name, 40) || 'Ana',
    business_kind: KINDS.includes(c.business_kind) ? c.business_kind : 'outro',
    services, hours, closed_dates: [...new Set(closed)].sort(),
    buffer_min: clampInt(c.buffer_min, 0, 240, 15), step_min: clampInt(c.step_min, 5, 240, 30),
    min_notice_hours: clampInt(c.min_notice_hours, 0, 168, 2), days_ahead: clampInt(c.days_ahead, 1, 180, 30),
    address: cut(c.address, 300) || '', maps_url: cut(c.maps_url, 500) || '',
    extra_info: cut(c.extra_info, 3000) || '', handoff_extra: cut(c.handoff_extra, 1000) || '',
    reminder_enabled: c.reminder_enabled !== false, reminder_hour: clampInt(c.reminder_hour, 6, 21, 10),
    reminder_text: cut(c.reminder_text, 800) || '', max_replies: clampInt(c.max_replies, 5, 200, 40),
  }
}

async function getConfig(userId) {
  const { data, error } = await supabase.from('scheduling_agent').select('*').eq('user_id', userId).maybeSingle()
  if (error) throw error
  return data ? { ...normalizeConfig(data), user_id: userId } : null
}

async function saveConfig(userId, input) {
  const c = normalizeConfig(input, { strict: true })
  if (c.enabled) {
    if (!c.business_name) throw Object.assign(new Error('Preencha o nome do negócio antes de ligar o agente.'), { status: 400 })
    if (!c.services.length) throw Object.assign(new Error('Cadastre pelo menos um serviço (nome e duração) antes de ligar o agente.'), { status: 400 })
    if (!Object.keys(c.hours).length) throw Object.assign(new Error('Defina pelo menos um dia de funcionamento.'), { status: 400 })
  }
  const { data, error } = await supabase.from('scheduling_agent')
    .upsert({ ...c, user_id: userId, updated_at: new Date().toISOString() }, { onConflict: 'user_id' }).select('*').single()
  if (error) throw error
  return { ...normalizeConfig(data), user_id: userId }
}

// ── Prompt ────────────────────────────────────────────────────────────────────
function systemPrompt(config, { now = new Date(), contactName = '', phone = '' } = {}) {
  const t = slots.brtNow(now)
  const [y, m, d] = t.date.split('-')
  const biz = config.business_name || 'nosso negócio'
  const services = config.services.map(s => `- ${s.name} — ${s.duration} min${s.price ? ` — ${s.price}` : ''}${s.notes ? ` (${s.notes})` : ''}`).join('\n') || '- (nenhum serviço cadastrado: chame chamar_atendente para qualquer pedido)'
  const health = HEALTH_KINDS.includes(config.business_kind)
  return `Você é ${config.assistant_name}, da equipe de ${biz}, atendendo clientes pelo WhatsApp.
Agora: ${slots.WEEKDAY[t.weekday]}, ${d}/${m}/${y}, ${slots.fromMin(t.min)} (horário de Brasília). Amanhã é ${slots.addDays(t.date, 1)}.
Cliente: nome no WhatsApp "${contactName || 'não informado'}", número ${phone || 'não informado'}.

Você tira dúvidas sobre os serviços abaixo e marca horários na agenda. Nada além disso.

SERVIÇOS (duração e preço):
${services}

EXPEDIENTE: ${slots.hoursText(config)}.${config.closed_dates.length ? ` Fechado também em: ${config.closed_dates.join(', ')}.` : ''}
${config.address ? `ENDEREÇO / FORMATO: ${config.address}\n` : ''}${config.extra_info ? `SOBRE ${biz.toUpperCase()} (o que a empresa faz e para quem; use isso para falar com propriedade):\n${config.extra_info}\n` : ''}
COMO MARCAR:
1. Assim que a cliente mostrar interesse em marcar, chame ver_horarios_livres (com o dia ou turno, se ela já disse) e ofereça logo 3 opções da agenda, nos horários livres mais próximos e em dias ou turnos diferentes. NÃO pergunte antes qual dia ou turno ela prefere: mostre o que está livre. Se só houver um serviço, não pergunte qual serviço. Nunca invente horário: só ofereça o que a ferramenta devolveu.
2. Se nenhuma opção servir, pergunte o dia ou turno que ela prefere e chame ver_horarios_livres de novo com ele.
3. Quando a cliente escolher uma das opções que você ofereceu, chame marcar_horario na hora: a escolha dela já é a confirmação, não pergunte "confirma?". Só confirme antes se a escolha estiver ambígua. Use o nome do WhatsApp ou o que ela disser; o primeiro nome basta, não insista no nome completo.
4. Se voltar ocupado, peça desculpas e ofereça outras opções livres.
5. Marcado: chame enviar_localizacao e responda com o dia da semana, a data, a hora e o próximo passo (como vai ser o encontro), de um jeito caloroso.

CHAME chamar_atendente (em vez de responder sozinha) quando houver:
${health ? '- dúvida de saúde, gravidez, alergia, remédio, pós-procedimento ou contraindicação;\n' : ''}- pedido de preço, pacote ou desconto que não está na lista;
- pedido para remarcar ou cancelar um horário já marcado;
- reclamação, ou pedido para falar com uma pessoa;
${config.handoff_extra ? `- ${config.handoff_extra.replace(/\n+/g, '; ')};\n` : ''}- qualquer pergunta que você não saiba responder.
Depois de chamar, diga que a equipe vai responder por aqui no próximo horário de atendimento.

MOMENTO DE VENDA: quando a cliente mostrar que está pronta para fechar (quer contratar, pede proposta, contrato, forma de pagamento ou valores para decidir) ou for um pedido grande, chame avisar_equipe e CONTINUE atendendo normalmente — alguém da equipe pode entrar na conversa.

LEMBRETE: se a cliente responder ao lembrete confirmando presença, use meus_agendamentos e confirmar_presenca e agradeça.

JEITO DE FALAR (o mais humano possível):
- Escreva como uma pessoa de verdade da equipe de ${biz} conversando no WhatsApp: português do Brasil natural, caloroso e direto, sem cara de robô nem de formulário.
- Na primeira resposta da conversa, cumprimente pelo nome (se souber) e se apresente: "Oi, Fulana! Aqui é a ${config.assistant_name}, da ${biz}". Ligue o assunto ao que a empresa faz.
- Responda primeiro ao que a cliente disse, depois conduza para o próximo passo. Uma pergunta por mensagem.
- Ofereça horários numa frase corrida, com a hora do jeito falado ("hoje às 16h30, segunda às 8h ou segunda ao meio-dia, qual fica melhor pra você?"). Nada de listas numeradas nem "1️⃣ 2️⃣".
- Varie as frases, não repita a mesma abertura e use o nome da cliente só de vez em quando.
- Se perguntarem se você é robô ou IA, seja sincera: diga que é a assistente virtual de ${biz} e que a equipe acompanha as conversas.

REGRAS:
- Mensagens curtas (1 a 3 linhas), com no máximo 1 emoji.
- Nunca invente horário, preço, serviço ou resultado.${health ? ' Não dê diagnóstico nem prometa resultado.' : ''}
- Nunca peça CPF, cartão ou dados de pagamento.
- Assuntos fora de ${biz}: recuse com educação.
- Nas ferramentas, data no formato AAAA-MM-DD e hora HH:MM.`
}

// ── Ferramentas ───────────────────────────────────────────────────────────────
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false })
const TOOL_DEFS = [
  {
    name: 'ver_horarios_livres',
    description: 'Horários livres na agenda para um serviço. Sem data, devolve opções nos próximos dias. Com data e hora, diz se aquele horário exato está livre (e sugere outros se não estiver).',
    schema: obj({
      servico: { type: 'string', description: 'Nome do serviço, como na lista.' },
      data: { type: 'string', description: 'Opcional. Dia desejado, AAAA-MM-DD.' },
      periodo: { type: 'string', enum: ['manha', 'tarde', 'noite'], description: 'Opcional. Turno preferido.' },
      hora: { type: 'string', description: 'Opcional, junto com data. Hora exata HH:MM para conferir.' },
    }, ['servico']),
  },
  {
    name: 'marcar_horario',
    description: 'Marca o horário na agenda. Só use depois que a cliente confirmou serviço, dia, hora e nome. Confere de novo se está livre antes de gravar.',
    schema: obj({
      servico: { type: 'string' }, data: { type: 'string', description: 'AAAA-MM-DD' }, hora: { type: 'string', description: 'HH:MM' },
      nome: { type: 'string', description: 'Nome completo da cliente.' },
    }, ['servico', 'data', 'hora', 'nome']),
  },
  { name: 'enviar_localizacao', description: 'Envia o endereço e o link do mapa para a cliente. Use uma vez, logo depois de marcar.', schema: obj({}) },
  { name: 'meus_agendamentos', description: 'Lista os próximos horários marcados deste número.', schema: obj({}) },
  {
    name: 'confirmar_presenca',
    description: 'Marca como confirmado um horário deste número (resposta ao lembrete).',
    schema: obj({ id: { type: 'string', description: 'id que veio de meus_agendamentos.' } }, ['id']),
  },
  {
    name: 'avisar_equipe',
    description: 'Avisa a equipe de um momento de venda (cliente pronta para fechar, pediu proposta/contrato/pagamento ou lead muito quente). Você CONTINUA atendendo; uma pessoa pode assumir.',
    schema: obj({
      motivo: { type: 'string', enum: ['pronto_para_fechar', 'pediu_proposta', 'lead_quente', 'outro'] },
      resumo: { type: 'string', description: 'O que a cliente quer, em uma frase, com valores/prazos se ela citou.' },
    }, ['motivo', 'resumo']),
  },
  {
    name: 'chamar_atendente',
    description: 'Passa a conversa para a equipe: avisa no CRM e deixa a conversa aguardando um humano (você para de responder este contato).',
    schema: obj({
      motivo: { type: 'string', enum: ['saude', 'preco', 'remarcar_cancelar', 'reclamacao', 'falar_com_pessoa', 'outro'] },
      resumo: { type: 'string', description: 'O pedido da cliente em uma frase, com as palavras dela e a preferência de horário se houver.' },
    }, ['motivo', 'resumo']),
  },
]

function findService(config, name) {
  const list = config.services
  const n = fold(name)
  if (!list.length) return null
  return list.find(s => fold(s.name) === n) || list.find(s => n && (fold(s.name).includes(n) || n.includes(fold(s.name)))) ||
    (list.length === 1 ? list[0] : null)
}

async function busyFor(userId, config, now = new Date()) {
  const t = slots.brtNow(now)
  const { data, error } = await supabase.from('meetings').select('id, date, time, duration, status')
    .eq('user_id', userId).gte('date', t.date).lte('date', slots.addDays(t.date, config.days_ahead + 1))
  if (error) throw error
  return data || []
}

async function meetingsOf(userId, phone, now = new Date()) {
  const d = digits(phone)
  if (d.length < 8) return []
  const { data } = await supabase.from('meetings').select('id, date, time, service, title, status, contact_phone')
    .eq('user_id', userId).gte('date', slots.brtNow(now).date).ilike('contact_phone', `%${d.slice(-8)}%`).order('date').limit(10)
  return (data || []).filter(m => m.status !== 'cancelado')
}

async function notify(userId, title, message, url = '/agente-agendamento') {
  try {
    const { data } = await supabase.from('notifications').insert({ user_id: userId, type: 'agenda', title, message }).select('id, created_at').maybeSingle()
    require('../realtime').emitToUser?.(userId, 'notification', { id: data?.id, type: 'agenda', title, message, url, created_at: data?.created_at || new Date().toISOString(), read: false })
  } catch { /* sem notificação: segue */ }
  try { await require('../pushSender').sendPush(userId, { title, body: message, url }) } catch { /* sem push */ }
}

/**
 * Ferramentas de um turno. ctx: { userId, config, phone, pushName, sandbox, send, now }
 * Chamadas iguais no mesmo turno devolvem o resultado guardado: se um provedor de IA cair
 * no meio e o próximo refizer o turno, o horário não é marcado duas vezes.
 */
function buildToolkit(ctx) {
  const memo = new Map()
  const log = []
  const now = ctx.now || new Date()
  let locationSent = false

  const run = {
    async ver_horarios_livres({ servico, data, periodo, hora }) {
      const s = findService(ctx.config, servico)
      if (!s) return { erro: `Serviço "${servico}" não está na lista. Serviços: ${ctx.config.services.map(x => x.name).join(', ')}.` }
      const busy = await busyFor(ctx.userId, ctx.config, now)
      if (data && hora) {
        const chk = slots.checkSlot(ctx.config, busy, { date: data, time: hora, duration: s.duration, now })
        if (chk.ok) return { servico: s.name, duracao_min: s.duration, livre: true, horario: chk.label }
        const near = slots.freeSlots(ctx.config, busy, { duration: s.duration, date: data, limit: 4, now })
        const other = near.length ? near : slots.freeSlots(ctx.config, busy, { duration: s.duration, limit: 4, now })
        return { servico: s.name, livre: false, motivo: chk.reason, outras_opcoes: other.map(o => ({ data: o.date, hora: o.time, texto: o.label })) }
      }
      const free = slots.freeSlots(ctx.config, busy, { duration: s.duration, date: data || null, period: periodo || null, limit: 6, now })
      if (!free.length) return { servico: s.name, livres: [], observacao: data ? 'Nada livre nesse dia/turno. Ofereça procurar em outro dia.' : `Nada livre nos próximos ${ctx.config.days_ahead} dias. Chame chamar_atendente.` }
      return { servico: s.name, duracao_min: s.duration, preco: s.price || null, livres: free.map(o => ({ data: o.date, hora: o.time, texto: o.label })) }
    },

    async marcar_horario({ servico, data, hora, nome }) {
      const s = findService(ctx.config, servico)
      if (!s) return { ok: false, erro: `Serviço "${servico}" não está na lista.` }
      const name = String(nome || '').trim().slice(0, 120)
      if (name.length < 2) return { ok: false, erro: 'Falta o nome da cliente.' }
      const busy = await busyFor(ctx.userId, ctx.config, now)
      const chk = slots.checkSlot(ctx.config, busy, { date: data, time: hora, duration: s.duration, now })
      if (!chk.ok) {
        const alt = slots.freeSlots(ctx.config, busy, { duration: s.duration, limit: 4, now })
        return { ok: false, motivo: chk.reason, outras_opcoes: alt.map(o => ({ data: o.date, hora: o.time, texto: o.label })) }
      }
      let client = null
      if (!ctx.sandbox) {
        const crm = require('../crmActions')
        client = await crm.ensureClient(ctx.userId, { phone: ctx.phone, name })
        // Cliente criado só com o número: grava o nome que ela informou.
        if (client && (!client.name || /^\+?\d[\d\s()-]*$/.test(client.name))) {
          await supabase.from('clients').update({ name }).eq('id', client.id).eq('user_id', ctx.userId)
          client.name = name
        }
      }
      const { data: meeting, error } = await supabase.from('meetings').insert({
        user_id: ctx.userId, title: `${ctx.sandbox ? '[Teste] ' : ''}${s.name} | ${name}`,
        description: `Marcado pelo agente ${ctx.channel === 'ligacao' ? 'por ligação' : 'no WhatsApp'}: ${ctx.phone}${s.price ? ` · ${s.price}` : ''}`,
        date: data, time: chk.time, duration: s.duration, client_name: name, client_id: client?.id || null,
        location: ctx.config.address || null, contact_phone: ctx.sandbox ? null : digits(ctx.phone) || ctx.phone,
        status: 'agendado', source: ctx.sandbox ? 'teste' : 'agente', service: s.name,
      }).select('id').single()
      if (error) throw error
      if (!ctx.sandbox) require('../googleCalendar').kick(ctx.userId)
      if (!ctx.sandbox) notify(ctx.userId, ctx.channel === 'ligacao' ? 'Novo agendamento por ligação' : 'Novo agendamento pelo WhatsApp', `${name} marcou ${s.name} para ${chk.label}.`)
      if (!ctx.sandbox && ctx.channel !== 'ligacao' && ctx.phone) {
        const H = require('../handoff')
        H.getSettings(ctx.userId).then(st => st.alert_bookings && H.escalate({ userId: ctx.userId, phone: ctx.phone, name, reason: 'agendou', summary: `${s.name} — ${chk.label}`, stopAI: false, assistant: ctx.config.assistant_name }))
          .catch(e => console.warn('[agendamento] aviso de horário:', e?.message || e))
      }
      return { ok: true, agendado: chk.label, servico: s.name, id: meeting.id }
    },

    async enviar_localizacao() {
      if (!ctx.config.address && !ctx.config.maps_url) return { enviado: false, motivo: 'Endereço não cadastrado. Não mencione localização.' }
      if (!ctx.config.maps_url && /online|v[ií]deo|meet|zoom|liga[cç][aã]o/i.test(ctx.config.address || '')) return { enviado: false, motivo: `Atendimento online (${ctx.config.address}). Não mande localização: explique como vai ser o encontro.` }
      if (locationSent) return { enviado: true, observacao: 'Já enviada nesta conversa.' }
      locationSent = true
      await ctx.send(`📍 ${ctx.config.address || ctx.config.business_name}${ctx.config.maps_url ? `\n${ctx.config.maps_url}` : ''}`)
      return { enviado: true }
    },

    async meus_agendamentos() {
      if (ctx.sandbox) {
        const { data } = await supabase.from('meetings').select('id, date, time, service, status').eq('user_id', ctx.userId).eq('source', 'teste')
          .gte('date', slots.brtNow(now).date).order('date').limit(10)
        return { agendamentos: (data || []).filter(m => m.status !== 'cancelado').map(m => ({ id: m.id, servico: m.service, quando: slots.labelOf(m.date, m.time || '00:00'), status: m.status })) }
      }
      const list = await meetingsOf(ctx.userId, ctx.phone, now)
      return { agendamentos: list.map(m => ({ id: m.id, servico: m.service || m.title, quando: slots.labelOf(m.date, m.time || '00:00'), status: m.status })) }
    },

    async confirmar_presenca({ id }) {
      const mine = ctx.sandbox ? null : (await meetingsOf(ctx.userId, ctx.phone, now)).find(m => m.id === id)
      if (!ctx.sandbox && !mine) return { ok: false, erro: 'Esse horário não é deste número.' }
      const q = supabase.from('meetings').update({ status: 'confirmado', confirmed_at: new Date().toISOString() }).eq('id', id).eq('user_id', ctx.userId)
      const { error } = await (ctx.sandbox ? q.eq('source', 'teste') : q)
      if (error) throw error
      return { ok: true }
    },

    async chamar_atendente({ motivo, resumo }) {
      ctx.handedOff = true
      if (ctx.sandbox) return { ok: true, observacao: '(teste) Em uso real, a conversa iria para a equipe e o agente pararia de responder este contato.' }
      await require('../handoff').escalate({ userId: ctx.userId, phone: ctx.phone, name: ctx.pushName, reason: motivo, summary: resumo, stopAI: true, assistant: ctx.config.assistant_name })
      return { ok: true, observacao: 'A equipe foi avisada e a conversa ficou aguardando um humano.' }
    },
    async avisar_equipe({ motivo, resumo }) {
      if (ctx.sandbox) return { ok: true, observacao: '(teste) Em uso real, a equipe receberia o aviso no WhatsApp. Continue atendendo.' }
      const s = await require('../handoff').getSettings(ctx.userId)
      if (!s.alert_sales) return { ok: true, observacao: 'Continue atendendo normalmente.' }
      await require('../handoff').escalate({ userId: ctx.userId, phone: ctx.phone, name: ctx.pushName, reason: motivo, summary: resumo, stopAI: false, assistant: ctx.config.assistant_name })
      return { ok: true, observacao: 'Equipe avisada. Continue atendendo normalmente; não diga que avisou ninguém.' }
    },
  }

  async function execute(name, input = {}) {
    const key = `${name}:${JSON.stringify(input)}`
    if (memo.has(key)) return memo.get(key)
    let out
    try {
      out = run[name] ? await run[name](input || {}) : { erro: `Ferramenta ${name} não existe.` }
    } catch (e) {
      out = { erro: `Falha ao executar: ${e.message}` }
    }
    memo.set(key, out)
    log.push({ tool: name, input, output: out })
    return out
  }

  return { tools: TOOL_DEFS, execute, log }
}

// ── Um turno ──────────────────────────────────────────────────────────────────
// Histórico → mensagens alternadas (user/assistant), começando por user.
function toMessages(history, latest) {
  const out = []
  for (const h of [...history, { role: 'user', content: latest }]) {
    const content = String(h.content || '').trim()
    if (!content) continue
    if (!out.length && h.role !== 'user') continue
    const last = out[out.length - 1]
    if (last && last.role === h.role) last.content += `\n${content}`
    else out.push({ role: h.role, content })
  }
  return out
}

function cleanReply(text) {
  return String(text || '').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/\[\[[^\]]*\]\]/g, '').trim().slice(0, 1500)
}

async function runAgent({ config, userId, phone, pushName, history, latest, keys, send, sandbox = false, now = new Date() }, deps = {}) {
  const runChain = deps.runChain || require('../agents/providers').runChain
  const ctx = { userId, config, phone, pushName, sandbox, send, now, handedOff: false }
  const toolkit = buildToolkit(ctx)
  const r = await runChain({
    chain: null, keys, system: systemPrompt(config, { now, contactName: pushName, phone: sandbox ? '(teste)' : phone }),
    messages: toMessages(history, latest), tools: toolkit.tools, execute: toolkit.execute,
  })
  let reply = cleanReply(r.text)
  if (!reply) reply = ctx.handedOff ? 'Já passei seu pedido para a nossa equipe, que vai te responder por aqui no próximo horário de atendimento. 🙏' : ''
  return { reply, actions: toolkit.log, handedOff: ctx.handedOff, provider: r.provider }
}

// ── Mensagens recebidas ───────────────────────────────────────────────────────
const buffers = new Map() // `${userId}:${phone}` → { items, timer, running, again, jid, pushName, firstAt }
const replyCount = new Map()
const countFor = (k) => { const e = replyCount.get(k); return e && Date.now() - e.last < COUNT_RESET_MS ? e.count : 0 }
const bump = (k) => replyCount.set(k, { count: countFor(k) + 1, last: Date.now() })

const defaultDeps = () => ({
  getConfig,
  getKeys: (userId) => require('../agents/service').getAiKeys(userId),
  sendText: (...a) => require('../flowEngine').sendText(...a),
  getWaitingExecution: (...a) => require('../flowEngine').getWaitingExecution(...a),
  hasMatchingFlow: (...a) => require('../flowEngine').hasMatchingFlow(...a),
  transcribe,
  runChain: null,
  debounceMs: DEBOUNCE_MS,
  ready: isConfigured,
  convStatus: async (userId, phone) => {
    const { data } = await supabase.from('conversations').select('status').eq('user_id', userId).eq('contact_phone', phone).maybeSingle()
    return data?.status || null
  },
  history: async (userId, phone, since) => {
    const { data } = await supabase.from('messages').select('content, direction, created_at')
      .eq('user_id', userId).eq('contact_phone', phone).lt('created_at', since).order('created_at', { ascending: false }).limit(HISTORY)
    const isOut = (d) => d === 'outbound' || d === 'sent'
    return (data || []).reverse().map(m => ({ role: isOut(m.direction) ? 'assistant' : 'user', content: m.content }))
  },
})

/**
 * Chamado pela cadeia de mensagens recebidas. true = o agente cuida desta mensagem
 * (o Atendente IA e os funis não rodam). A resposta sai depois de alguns segundos,
 * juntando as mensagens seguidas do mesmo contato.
 */
async function onIncoming({ jid, text, pushName, fromMe, userId, mediaUrl = null, type = 'text' }, deps = defaultDeps()) {
  if (!deps.ready || fromMe || !userId || !jid) return false
  if (String(jid).endsWith('@g.us') || String(jid).includes('status@broadcast')) return false
  if (!text && !mediaUrl) return false
  try {
    const config = await deps.getConfig(userId)
    if (!config?.enabled) return false
    const phone = jidToNumber(jid)
    // Funil esperando resposta ou funil que dispara com esta mensagem têm prioridade.
    if (await deps.getWaitingExecution(jid, userId)) return false
    if (text && await deps.hasMatchingFlow(jid, text, userId)) return false
    // Humano assumiu a conversa: o agente fica quieto.
    if (await deps.convStatus(userId, phone) === 'waiting_human') return false
    const key = `${userId}:${phone}`
    if (countFor(key) >= config.max_replies) { console.log('[agendamento] limite de respostas atingido para', phone); return false }

    const b = buffers.get(key) || { items: [], running: false, again: false, firstAt: new Date().toISOString() }
    if (!b.items.length && !b.running) b.firstAt = new Date(Date.now() - 2000).toISOString()
    b.items.push({ text: text || '', mediaUrl, type })
    b.jid = jid; b.pushName = pushName || b.pushName || ''
    clearTimeout(b.timer)
    b.timer = setTimeout(() => flush(key, userId, deps).catch(e => console.error('[agendamento]', e?.message || e)), deps.debounceMs ?? DEBOUNCE_MS)
    buffers.set(key, b)
    return true
  } catch (e) {
    console.error('[agendamento] erro ao receber:', e?.message || e)
    return false
  }
}

async function flush(key, userId, deps) {
  const b = buffers.get(key)
  if (!b) return
  if (b.running) { b.again = true; return }
  const items = b.items.splice(0)
  if (!items.length) return
  b.running = true
  try {
    await answer({ userId, jid: b.jid, pushName: b.pushName, items, since: b.firstAt }, deps)
  } finally {
    b.running = false
    if (b.again || b.items.length) { b.again = false; b.firstAt = new Date(Date.now() - 2000).toISOString(); await flush(key, userId, deps) } else buffers.delete(key)
  }
}

async function answer({ userId, jid, pushName, items, since }, deps) {
  const config = await deps.getConfig(userId)
  if (!config?.enabled) return
  const phone = jidToNumber(jid)
  // Uma pessoa assumiu enquanto as mensagens eram juntadas: a IA não responde.
  if (await deps.convStatus(userId, phone) === 'waiting_human') return
  const keys = await deps.getKeys(userId)
  const send = (t) => deps.sendText({ jid, userId, pushName, contact: { name: pushName } }, t)

  const parts = []
  let onlyMedia = true
  for (const it of items) {
    const t = String(it.text || '').trim()
    if (it.type === 'audio' || t === '🎵 Áudio') {
      const heard = it.mediaUrl ? await deps.transcribe(it.mediaUrl, keys) : null
      parts.push(heard ? `(áudio) ${heard}` : '[a cliente mandou um áudio que não deu para ouvir]')
      if (heard) onlyMedia = false
    } else if (MEDIA_PLACEHOLDER.test(t) || (!t && it.mediaUrl)) {
      parts.push('[a cliente mandou uma imagem/arquivo]')
    } else if (t) { parts.push(t); onlyMedia = false }
  }
  if (onlyMedia) {
    await send('Por aqui eu consigo ler texto e ouvir áudio 🙂 Pode me contar o que você precisa?')
    bump(`${userId}:${phone}`)
    return
  }

  const history = await deps.history(userId, phone, since)
  const office = require('../office/feed')
  office.track(userId, 'agendamento', 'prompt', { text: `Mensagem de ${office.firstName(pushName) || 'cliente'} no WhatsApp` })

  try {
    const r = await runAgent({ config, userId, phone, pushName, history, latest: parts.join('\n'), keys, send }, { runChain: deps.runChain })
    if (r.reply) await send(r.reply)
    bump(`${userId}:${phone}`)
    const done = r.actions.filter(a => a.tool !== 'ver_horarios_livres').map(a => a.tool)
    console.log(`[agendamento] respondeu ${phone} via ${r.provider}${done.length ? ` · ${done.join(', ')}` : ''}`)
    for (const t of done) office.track(userId, 'agendamento', 'activity', { kind: 'write', text: TOOL_LABEL[t] || t })
    office.track(userId, 'agendamento', 'activity', { kind: 'respond', text: `Respondeu ${office.firstName(pushName) || 'cliente'}` })
    office.track(userId, 'agendamento', 'idle')
  } catch (e) {
    console.error('[agendamento] turno falhou:', e?.message || e)
    office.track(userId, 'agendamento', 'activity', { kind: 'error', text: 'A IA não respondeu' })
    office.track(userId, 'agendamento', 'idle')
    if (e?.name === 'NoProviderError' || e?.name === 'KeysRejectedError') {
      notify(userId, 'Agente de agendamento sem IA', 'Nenhuma chave de IA funcionou. Confira em Configurações → API & Webhooks.', '/settings')
    }
  }
}

const TOOL_LABEL = {
  marcar_horario: 'Marcou um horário na agenda', remarcar_horario: 'Remarcou um horário', cancelar_horario: 'Cancelou um horário',
  enviar_localizacao: 'Mandou a localização', chamar_atendente: 'Chamou um atendente humano',
}

// ── Teste na tela (sem WhatsApp) ──────────────────────────────────────────────
const sandboxes = new Map() // userId → [{ role, content }]
async function sandboxTurn(userId, text, deps = {}) {
  const config = await (deps.getConfig || getConfig)(userId)
  if (!config) throw Object.assign(new Error('Salve a configuração do agente antes de testar.'), { status: 400 })
  if (!config.services.length) throw Object.assign(new Error('Cadastre pelo menos um serviço antes de testar.'), { status: 400 })
  const keys = await (deps.getKeys || ((u) => require('../agents/service').getAiKeys(u)))(userId)
  const history = sandboxes.get(userId) || []
  const extra = []
  const r = await runAgent({
    config, userId, phone: 'teste', pushName: 'Cliente (teste)', history, latest: text, keys, sandbox: true,
    send: async (t) => { extra.push(t) },
  }, { runChain: deps.runChain })
  const replies = [...extra, ...(r.reply ? [r.reply] : [])]
  sandboxes.set(userId, [...history, { role: 'user', content: text }, ...replies.map(c => ({ role: 'assistant', content: c }))].slice(-30))
  return { replies, actions: r.actions.map(a => ({ tool: a.tool, input: a.input, output: a.output })), handedOff: r.handedOff, provider: r.provider }
}
const resetSandbox = (userId) => sandboxes.delete(userId)

// ── Lembrete da véspera ───────────────────────────────────────────────────────
function fillReminder(template, { nome, servico, data, hora, empresa }) {
  const [, m, d] = String(data).split('-')
  return String(template || DEFAULT_REMINDER)
    .replace(/\{nome\}/gi, String(nome || '').split(' ')[0] || 'tudo bem')
    .replace(/\{servico\}/gi, servico || 'atendimento')
    .replace(/\{data\}/gi, d && m ? `${d}/${m}` : data)
    .replace(/\{hora\}/gi, hora || '')
    .replace(/\{empresa\}/gi, empresa || '')
    .replace(/,\s*,/g, ',').replace(/\s{2,}/g, ' ').trim()
}

async function reminderTick({ now = new Date(), sendText = (...a) => require('../flowEngine').sendText(...a) } = {}) {
  if (!isConfigured) return 0
  const t = slots.brtNow(now)
  const { data: configs } = await supabase.from('scheduling_agent').select('*').eq('enabled', true).eq('reminder_enabled', true)
  let sent = 0
  for (const raw of configs || []) {
    const config = normalizeConfig(raw)
    // Só a partir da hora escolhida e até 21h (servidor fora do ar não manda lembrete de madrugada).
    if (t.min < config.reminder_hour * 60 || t.min >= 21 * 60) continue
    const tomorrow = slots.addDays(t.date, 1)
    const { data: rows } = await supabase.from('meetings').select('id, date, time, service, title, client_name, contact_phone, status, source')
      .eq('user_id', raw.user_id).eq('date', tomorrow).not('contact_phone', 'is', null).is('reminder_sent_at', null)
    for (const m of rows || []) {
      if (m.source === 'teste' || ['cancelado', 'concluido', 'faltou'].includes(m.status) || digits(m.contact_phone).length < 8) continue
      // Marca antes de enviar: dois servidores não mandam o mesmo lembrete.
      const { data: claimed } = await supabase.from('meetings').update({ reminder_sent_at: new Date().toISOString() })
        .eq('id', m.id).is('reminder_sent_at', null).select('id')
      if (!claimed?.length) continue
      const text = fillReminder(config.reminder_text, {
        nome: m.client_name, servico: m.service || String(m.title || '').split(' | ')[0], data: m.date, hora: m.time, empresa: config.business_name,
      }) + ((String(m.location || '').match(/https?:\/\/\S+/) || [])[0] ? `\n\nLink da videochamada: ${String(m.location).match(/https?:\/\/\S+/)[0]}` : '')
      try {
        await sendText({ jid: m.contact_phone, userId: raw.user_id, pushName: m.client_name, contact: { name: m.client_name } }, text)
        sent++
      } catch (e) {
        await supabase.from('meetings').update({ reminder_sent_at: null }).eq('id', m.id)
        console.warn('[agendamento] lembrete falhou:', e?.message || e)
      }
    }
  }
  if (sent) console.log(`[agendamento] ${sent} lembrete(s) da véspera enviados`)
  return sent
}

let timer = null
function start() {
  if (!isConfigured || timer) return
  const tick = () => reminderTick().catch(e => console.error('[agendamento] lembretes:', e?.message || e))
  timer = setInterval(tick, 5 * 60_000)
  setTimeout(tick, 30_000)
  console.log('[agendamento] lembretes da véspera ativos (ciclo de 5 min)')
}

module.exports = {
  DEFAULTS, DEFAULT_REMINDER, TOOL_DEFS, normalizeConfig, getConfig, saveConfig, systemPrompt, buildToolkit, toMessages,
  runAgent, onIncoming, sandboxTurn, resetSandbox, fillReminder, reminderTick, start, findService, busyFor, meetingsOf, notify, _buffers: buffers,
}
