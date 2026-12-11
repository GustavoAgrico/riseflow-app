// Agente de Ligação com motor próprio.
// Uma ligação = uma sessão Gemini Live (ouve, pensa e fala em tempo real) ligada a um
// "transporte" de áudio: o telefone (Asterisk, telephony.js) ou o microfone do navegador
// (teste, browserTest.js). Objetivos: qualificar e agendar, confirmar agendamento, reativar.
// A agenda e os serviços vêm do Agente de Agendamento (scheduling_agent + meetings).
const { supabase, isConfigured } = require('../supabaseClient')
const { encryptSecret, decryptSecret } = require('../secretCrypto')
const slots = require('../schedulingAgent/slots')
const { openLiveWithFallback, VOICES } = require('./live')

const PURPOSES = ['qualificar', 'confirmar', 'reativar']
const office = require('../office/feed')
const OFFICE_PURPOSE = { qualificar: 'qualificar', confirmar: 'confirmar horário', reativar: 'reativar' }
const OFFICE_TOOL = {
  ver_horarios_livres: 'Olhando a agenda', marcar_horario: 'Marcando um horário', confirmar_presenca: 'Confirmando presença',
  remarcar_horario: 'Remarcando', cancelar_horario: 'Cancelando um horário', chamar_atendente: 'Chamando um atendente',
  registrar_resultado: 'Anotando o resultado', encerrar_ligacao: 'Se despedindo',
}
const OUTCOMES = ['agendado', 'confirmado', 'remarcado', 'cancelado', 'interessado', 'sem_interesse', 'retornar', 'nao_ligar', 'caixa_postal', 'numero_errado']
const DAYS = ['1-5', '1-6', '0-6']
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const HOST_RE = /^[a-z0-9.-]{3,120}$/i
const digits = (s) => String(s || '').replace(/\D/g, '')
const clampInt = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d }
const str = (v, max) => String(v ?? '').trim().slice(0, max)
const httpError = (status, message) => Object.assign(new Error(message), { status })

const DEFAULTS = {
  enabled: false, assistant_name: 'Ana', business_name: '', voice: 'Kore', model: null,
  pitch: '', questions: '', extra_info: '',
  auto_qualify: false, auto_confirm: false, auto_reactivate: false, reactivate_after_days: 90,
  call_days: '1-5', call_start: '09:00', call_end: '18:00', max_per_day: 30, max_minutes: 6, test_numbers: '',
  sip_host: null, sip_port: 5060, sip_user: null, sip_pass: null, sip_caller_id: null,
}

// ── Configuração ──────────────────────────────────────────────────────────────
function normalizeConfig(input = {}, { strict = false } = {}) {
  const c = { ...DEFAULTS, ...input }
  const fail = (m) => { if (strict) throw httpError(400, m) }
  const out = {
    enabled: !!c.enabled,
    assistant_name: str(c.assistant_name, 40) || 'Ana',
    business_name: str(c.business_name, 80),
    voice: VOICES[c.voice] ? c.voice : 'Kore',
    model: str(c.model, 80) || null,
    pitch: str(c.pitch, 1500),
    questions: str(c.questions, 1500),
    extra_info: str(c.extra_info, 1500),
    auto_qualify: !!c.auto_qualify, auto_confirm: !!c.auto_confirm, auto_reactivate: !!c.auto_reactivate,
    reactivate_after_days: clampInt(c.reactivate_after_days, 15, 730, 90),
    call_days: DAYS.includes(c.call_days) ? c.call_days : (fail('Dias de ligação inválidos.'), '1-5'),
    call_start: TIME_RE.test(c.call_start) ? c.call_start : (fail('Horário inicial inválido.'), '09:00'),
    call_end: TIME_RE.test(c.call_end) ? c.call_end : (fail('Horário final inválido.'), '18:00'),
    max_per_day: clampInt(c.max_per_day, 1, 300, 30),
    max_minutes: clampInt(c.max_minutes, 2, 15, 6),
    test_numbers: String(c.test_numbers || '').split(/[,\n]/).map(digits).filter(d => d.length >= 10).join(', '),
    sip_host: str(c.sip_host, 120) || null,
    sip_port: clampInt(c.sip_port, 1, 65535, 5060),
    sip_user: str(c.sip_user, 80) || null,
    sip_caller_id: digits(c.sip_caller_id).slice(0, 15) || null,
  }
  if (out.call_start >= out.call_end) { fail('O horário inicial precisa ser antes do final.'); out.call_start = '09:00'; out.call_end = '18:00' }
  if (out.sip_host && !HOST_RE.test(out.sip_host)) { fail('Servidor SIP inválido (ex.: sip.operadora.com.br).'); out.sip_host = null }
  if (out.sip_user && !/^[\w.+@-]+$/.test(out.sip_user)) { fail('Usuário SIP inválido.'); out.sip_user = null }
  return out
}

const isMissing = (e) => /voice_agent|engine|purpose|outcome|next_step|meeting_id/.test(e?.message || '') && /does not exist|schema cache|column/.test(e?.message || '')

async function loadRow(userId) {
  const { data, error } = await supabase.from('voice_agent').select('*').eq('user_id', userId).maybeSingle()
  if (error) throw error
  return data
}

// Configuração interna (com a senha SIP decifrada). Nunca mandar para a tela.
async function getConfig(userId) {
  const row = await loadRow(userId)
  const cfg = normalizeConfig(row || {})
  cfg.sip_pass = row?.sip_pass ? decryptSecret(row.sip_pass) : null
  cfg.saved = !!row
  return cfg
}

const sipReady = (cfg) => Boolean(cfg.sip_host && cfg.sip_user && cfg.sip_pass && cfg.sip_caller_id)

function publicConfig(cfg) {
  const { sip_pass: pass, ...rest } = cfg
  return { ...rest, sip_pass_set: !!pass, sip_pass_hint: pass ? `••••${String(pass).slice(-2)}` : '' }
}

async function saveConfig(userId, input = {}) {
  const cfg = normalizeConfig(input, { strict: true })
  const row = await loadRow(userId)
  let pass = row?.sip_pass ?? null
  if (input.clear_sip_pass) pass = null
  else if (typeof input.sip_pass === 'string' && input.sip_pass.trim()) pass = encryptSecret(input.sip_pass.trim())
  if (cfg.enabled && !cfg.business_name) throw httpError(400, 'Preencha o nome da empresa antes de ligar o agente.')
  const { error } = await supabase.from('voice_agent').upsert({ user_id: userId, ...cfg, sip_pass: pass, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
  if (error) throw error
  return getConfig(userId)
}

// ── Quem recebe a ligação ─────────────────────────────────────────────────────
async function targetFromClient(userId, clientId) {
  const { data: c, error } = await supabase.from('clients').select('id, name, phone, company, stage, won_at').eq('id', clientId).eq('user_id', userId).maybeSingle()
  if (error) throw error
  if (!c) throw httpError(404, 'Cliente não encontrado.')
  return { clientId: c.id, name: c.name || '', phone: digits(c.phone), company: c.company || '', wonAt: c.won_at || null }
}

async function targetFromMeeting(userId, meetingId) {
  const { data: m, error } = await supabase.from('meetings').select('id, date, time, duration, service, title, client_name, client_id, contact_phone, status')
    .eq('id', meetingId).eq('user_id', userId).maybeSingle()
  if (error) throw error
  if (!m) throw httpError(404, 'Agendamento não encontrado.')
  return {
    clientId: m.client_id || null, name: m.client_name || '', phone: digits(m.contact_phone),
    meeting: { id: m.id, date: m.date, time: m.time, duration: m.duration, service: m.service || m.title, label: slots.labelOf(m.date, m.time || '00:00') },
  }
}

// ── Roteiro ───────────────────────────────────────────────────────────────────
const DEFAULT_QUESTIONS = ['O que a pessoa está buscando e por quê', 'Para quando ela precisa', 'Se já fez ou usou algo parecido antes']

function systemPrompt(cfg, sched, { purpose, target = {}, now = new Date(), nicheQuestions = [] }) {
  const t = slots.brtNow(now)
  t.label = slots.labelOf(t.date, slots.fromMin(t.min))
  const name = target.name ? String(target.name).split(/\s+/)[0] : ''
  const who = name || 'a pessoa'
  const canBook = !!sched?.services?.length
  const services = canBook
    ? sched.services.map(s => `- ${s.name} (${s.duration} min${s.price ? `, ${s.price}` : ''}${s.notes ? `; ${s.notes}` : ''})`).join('\n')
    : ''
  const questions = (cfg.questions ? cfg.questions.split('\n') : nicheQuestions.length ? nicheQuestions : DEFAULT_QUESTIONS)
    .map(q => q.trim()).filter(Boolean).slice(0, 8)
  const book = canBook
    ? 'Para marcar: use ver_horarios_livres, ofereça EXATAMENTE 2 opções, confirme serviço + dia + hora com a pessoa e só então chame marcar_horario. Depois diga o dia e a hora marcados.'
    : 'Não há agenda configurada: combine o melhor dia e horário para a equipe retornar e anote em proximo_passo.'

  const goal = {
    qualificar: `Você está ligando para ${who}, que demonstrou interesse${target.company ? ` (empresa: ${target.company})` : ''}. Entenda a necessidade conversando, uma pergunta por vez, sem parecer questionário. Pontos a descobrir:\n${questions.map(q => `- ${q}`).join('\n')}\nSe houver interesse, ofereça ${canBook ? 'marcar um horário' : 'um retorno da equipe'}. ${book}\nEm registrar_resultado, "nota" é de 0 a 100: o quanto a pessoa está pronta para comprar.`,
    confirmar: target.meeting
      ? `Você está ligando para confirmar o horário de ${target.meeting.service} marcado para ${target.meeting.label}. Pergunte se ${who} confirma a presença.\n- Confirmou: chame confirmar_presenca.\n- Quer outro horário: use ver_horarios_livres, ofereça EXATAMENTE 2 opções, confirme e chame remarcar_horario.\n- Não vai poder: pergunte se prefere remarcar; se não quiser, chame cancelar_horario.`
      : `Você está ligando para confirmar um horário marcado. Pergunte se ${who} confirma a presença.`,
    reativar: `${who} já foi cliente${target.wonAt ? ` (desde ${String(target.wonAt).slice(0, 10).split('-').reverse().join('/')})` : ''}, mas não volta há algum tempo. Pergunte como foi a última experiência, mostre que a empresa sente falta e ofereça um retorno. ${book}`,
  }[purpose] || ''

  return `Você é ${cfg.assistant_name}, assistente virtual da ${cfg.business_name || 'empresa'}, numa LIGAÇÃO TELEFÔNICA para ${target.name || 'um contato'}. Agora é ${t.label} (horário de Brasília).

COMO FALAR AO TELEFONE
- Português do Brasil, tom simpático e natural, frases curtas (no máximo duas por vez). Faça uma pergunta por vez e espere a resposta.
- Nada de listas ou formatação. Diga datas e horas de forma falada ("terça, dia catorze, às dez da manhã").
- Logo no começo, apresente-se como assistente virtual da ${cfg.business_name || 'empresa'} e diga o motivo da ligação em uma frase. Se perguntarem, confirme que é uma assistente virtual.
- Caixa postal ou secretária eletrônica (mensagem gravada, bip): não deixe recado. Chame registrar_resultado com "caixa_postal" e encerrar_ligacao.
- Não é ${who} ou número errado: peça desculpas, registrar_resultado "numero_errado" e encerrar.
- Pediu para não ligarem mais: diga que o número sai da lista, registrar_resultado "nao_ligar" e encerrar.
- Está ocupada: pergunte o melhor horário para retornar, registrar_resultado "retornar" com o horário em proximo_passo e encerrar.
- Nunca invente preço, horário ou informação. Saúde, preço fora da lista, reclamação ou pedido para falar com uma pessoa: chame chamar_atendente e diga que alguém da equipe vai retornar.
- Antes de desligar, SEMPRE chame registrar_resultado; depois despeça-se em uma frase e chame encerrar_ligacao.

OBJETIVO DESTA LIGAÇÃO
${goal}
${cfg.pitch ? `\nSOBRE A EMPRESA E A OFERTA\n${cfg.pitch}\n` : ''}${canBook ? `\nSERVIÇOS (só estes)\n${services}\nFUNCIONAMENTO: ${slots.hoursText(sched)}\n` : ''}${sched?.address ? `ENDEREÇO: ${sched.address}\n` : ''}${cfg.extra_info || sched?.extra_info ? `\nINFORMAÇÕES ÚTEIS\n${[cfg.extra_info, sched?.extra_info].filter(Boolean).join('\n')}\n` : ''}`
}

// ── Ferramentas ───────────────────────────────────────────────────────────────
const obj = (properties, required = []) => ({ type: 'object', properties, required })
const T = {
  ver_horarios_livres: { name: 'ver_horarios_livres', description: 'Horários livres na agenda para um serviço. Use antes de oferecer opções.', schema: obj({ servico: { type: 'string' }, data: { type: 'string', description: 'AAAA-MM-DD (opcional)' }, periodo: { type: 'string', enum: ['manha', 'tarde', 'noite'] }, hora: { type: 'string', description: 'HH:MM para checar um horário específico' } }, ['servico']) },
  marcar_horario: { name: 'marcar_horario', description: 'Marca o horário confirmado pela pessoa.', schema: obj({ servico: { type: 'string' }, data: { type: 'string', description: 'AAAA-MM-DD' }, hora: { type: 'string', description: 'HH:MM' }, nome: { type: 'string', description: 'Nome da pessoa' } }, ['servico', 'data', 'hora']) },
  confirmar_presenca: { name: 'confirmar_presenca', description: 'A pessoa confirmou que vai ao horário marcado.', schema: obj({}) },
  remarcar_horario: { name: 'remarcar_horario', description: 'Muda o horário marcado para o novo dia e hora que a pessoa escolheu.', schema: obj({ data: { type: 'string', description: 'AAAA-MM-DD' }, hora: { type: 'string', description: 'HH:MM' } }, ['data', 'hora']) },
  cancelar_horario: { name: 'cancelar_horario', description: 'A pessoa não vai e não quer remarcar: cancela o horário.', schema: obj({ motivo: { type: 'string' } }) },
  chamar_atendente: { name: 'chamar_atendente', description: 'Pede para alguém da equipe retornar a ligação (saúde, preço fora da lista, reclamação, pedido de falar com pessoa).', schema: obj({ motivo: { type: 'string' }, resumo: { type: 'string' } }, ['motivo', 'resumo']) },
  registrar_resultado: {
    name: 'registrar_resultado', description: 'Registra como terminou a ligação. Chame antes de encerrar.',
    schema: obj({ resultado: { type: 'string', enum: OUTCOMES }, nota: { type: 'integer', description: '0 a 100' }, resumo: { type: 'string', description: 'Resumo em até 2 frases' }, proximo_passo: { type: 'string' } }, ['resultado', 'resumo']),
  },
  encerrar_ligacao: { name: 'encerrar_ligacao', description: 'Desliga depois da despedida.', schema: obj({}) },
}

function toolsFor(purpose, canBook) {
  const list = [T.registrar_resultado, T.chamar_atendente, T.encerrar_ligacao]
  if (canBook) list.unshift(T.ver_horarios_livres)
  if (purpose === 'confirmar') list.unshift(T.confirmar_presenca, T.remarcar_horario, T.cancelar_horario)
  else if (canBook) list.unshift(T.marcar_horario)
  return list
}

function buildCallToolkit(ctx, deps = {}) {
  const { userId, sched, target = {}, sandbox, state } = ctx
  const now = ctx.now || new Date()
  const sa = require('../schedulingAgent/agent')
  const canBook = !!sched?.services?.length
  const booking = canBook ? sa.buildToolkit({ userId, config: sched, phone: target.phone || '', pushName: target.name, sandbox, send: async () => {}, now, channel: 'ligacao' }) : null
  const meeting = target.meeting
  const setMeeting = async (patch) => {
    if (sandbox || !meeting?.id) return
    const { error } = await supabase.from('meetings').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', meeting.id).eq('user_id', userId)
    if (error) throw error
  }
  const notify = deps.notify || sa.notify

  const run = {
    ver_horarios_livres: (a) => booking.execute('ver_horarios_livres', a),
    async marcar_horario(a) {
      const out = await booking.execute('marcar_horario', { ...a, nome: a.nome || target.name || 'Cliente' })
      if (out.ok) { state.outcomeHint = 'agendado'; state.meetingId = out.id || null }
      return out
    },
    async confirmar_presenca() {
      if (!meeting) return { ok: false, erro: 'Não há horário marcado nesta ligação.' }
      await setMeeting({ status: 'confirmado', confirmed_at: new Date().toISOString() })
      state.outcomeHint = 'confirmado'
      return { ok: true, horario: meeting.label }
    },
    async remarcar_horario({ data, hora }) {
      if (!meeting) return { ok: false, erro: 'Não há horário marcado nesta ligação.' }
      if (!canBook) return { ok: false, erro: 'Agenda não configurada: chame chamar_atendente.' }
      const svc = sa.findService(sched, meeting.service)
      const duration = svc?.duration || meeting.duration || 60
      const busy = (sandbox ? [] : await sa.busyFor(userId, sched, now)).filter(b => b.id !== meeting.id)
      const chk = slots.checkSlot(sched, busy, { date: data, time: hora, duration, now })
      if (!chk.ok) {
        const alt = slots.freeSlots(sched, busy, { duration, limit: 4, now })
        return { ok: false, motivo: chk.reason, outras_opcoes: alt.map(o => ({ data: o.date, hora: o.time, texto: o.label })) }
      }
      await setMeeting({ date: data, time: chk.time, status: 'agendado', reminder_sent_at: null, confirmed_at: null })
      if (!sandbox) notify(userId, 'Horário remarcado por ligação', `${target.name || 'Cliente'}: ${meeting.service} passou para ${chk.label}.`)
      state.outcomeHint = 'remarcado'
      return { ok: true, novo_horario: chk.label }
    },
    async cancelar_horario({ motivo } = {}) {
      if (!meeting) return { ok: false, erro: 'Não há horário marcado nesta ligação.' }
      await setMeeting({ status: 'cancelado' })
      if (!sandbox) notify(userId, 'Horário cancelado por ligação', `${target.name || 'Cliente'} cancelou ${meeting.service} (${meeting.label})${motivo ? `: ${String(motivo).slice(0, 120)}` : ''}.`)
      state.outcomeHint = 'cancelado'
      return { ok: true }
    },
    async chamar_atendente({ motivo, resumo }) {
      state.handoff = { motivo: str(motivo, 60), resumo: str(resumo, 300) }
      if (sandbox) return { ok: true, observacao: '(teste) Em uso real, a equipe receberia uma tarefa para retornar a ligação.' }
      try {
        await require('../crmActions').createTask(userId, { phone: target.phone, name: target.name, title: `Retornar ligação (${state.handoff.motivo}): ${state.handoff.resumo}`, due: 'hoje' })
      } catch { /* sem tarefa: o aviso basta */ }
      notify(userId, 'Pedido de retorno na ligação', `${target.name || target.phone}: ${state.handoff.resumo}`, '/agente-ligacao')
      return { ok: true }
    },
    registrar_resultado(a) {
      const resultado = OUTCOMES.includes(a.resultado) ? a.resultado : 'interessado'
      const nota = a.nota == null || a.nota === '' ? null : clampInt(a.nota, 0, 100, null)
      state.result = { resultado, nota, resumo: str(a.resumo, 600), proximo_passo: str(a.proximo_passo, 300) }
      return { ok: true, observacao: 'Registrado. Agora diga UMA única frase curta de despedida e, logo depois dela, chame encerrar_ligacao. Não repita a despedida.' }
    },
    encerrar_ligacao() { state.ending = true; return { ok: true, observacao: 'Ligação encerrada. Não diga mais nada.' } },
  }

  async function execute(name, args = {}) {
    let out
    try { out = run[name] ? await run[name](args || {}) : { erro: `Ferramenta ${name} não existe.` } } catch (e) { out = { erro: `Falha: ${e.message}` } }
    state.actions.push({ tool: name, args, ok: !out?.erro && out?.ok !== false })
    return out
  }
  return { tools: toolsFor(ctx.purpose, canBook), execute }
}

// ── A ligação ─────────────────────────────────────────────────────────────────
function defaultDeps() {
  return {
    getConfig,
    getSchedConfig: (u) => require('../schedulingAgent/agent').getConfig(u),
    getKeys: (u) => require('../agents/service').getAiKeys(u),
    getNicheQuestions: async (u) => {
      const { data } = await supabase.from('niche_config').select('qualification_questions').eq('user_id', u).maybeSingle()
      return (Array.isArray(data?.qualification_questions) ? data.qualification_questions : []).map(q => (typeof q === 'string' ? q : q?.question || q?.text || '')).filter(Boolean)
    },
    openLive: openLiveWithFallback,
    finish: finishCall,
    now: () => new Date(),
    kickoffMs: 2500,
  }
}

/**
 * Começa a conversa. transport: { play(buf24k), clear(), hangup(), onLine?(line), onAction?(a) }
 * Devolve { feed(pcm16k), end(reason), done: Promise<state>, model }.
 */
async function startCall({ userId, purpose, target = {}, transport, sandbox = false, callId = null }, deps = defaultDeps()) {
  if (!PURPOSES.includes(purpose)) throw httpError(400, 'Objetivo da ligação inválido.')
  const [cfg, sched, keys, nicheQuestions] = await Promise.all([
    deps.getConfig(userId), deps.getSchedConfig(userId).catch(() => null), deps.getKeys(userId), deps.getNicheQuestions(userId).catch(() => []),
  ])
  if (!keys?.gemini_key) throw httpError(400, 'Cadastre a chave do Google Gemini em Configurações → IA: é ela que dá voz ao agente.')
  const now = deps.now()
  const state = { transcript: [], userBuf: '', agentBuf: '', result: null, actions: [], ending: false, ended: false, startedAt: Date.now(), userSpoke: false, audioMsTurn: 0, firstAudioAt: 0, segAudioMs: 0 }
  const toolkit = buildCallToolkit({ userId, sched, purpose, target, sandbox, state, now }, deps)
  const system = systemPrompt(cfg, sched, { purpose, target, now, nicheQuestions })
  const timers = []
  let resolveDone
  const done = new Promise((r) => { resolveDone = r })
  let session = null

  const push = (role, key) => {
    const text = state[key].trim()
    state[key] = ''
    if (!text) return
    const line = { role, message: text, t: Math.round((Date.now() - state.startedAt) / 1000) }
    state.transcript.push(line)
    transport.onLine?.(line)
  }
  const flush = () => { push('user', 'userBuf'); push('agent', 'agentBuf') }

  async function end(reason = 'fim') {
    if (state.ended) return done
    state.ended = true
    state.endReason = reason
    timers.forEach(clearTimeout)
    const r = state.result || {}
    office.track(userId, 'ligacao', 'activity', { kind: 'done', text: `Ligação encerrada${r.resultado ? `: ${String(r.resultado).replace(/_/g, ' ')}` : ''}` })
    office.track(userId, 'ligacao', 'idle')
    flush()
    try { session?.close() } catch { /* já fechou */ }
    try { transport.hangup?.() } catch { /* já desligou */ }
    try { await deps.finish({ userId, callId, purpose, target, state, cfg, sandbox }) } catch (e) { console.warn('[ligação] fechamento falhou:', e.message) }
    resolveDone(state)
    return done
  }

  // Depois da despedida: espera o áudio que ainda está tocando e desliga.
  const hangupAfterSpeech = () => {
    const playing = state.firstAudioAt ? Math.max(0, state.audioMsTurn - (Date.now() - state.firstAudioAt)) : 0
    timers.push(setTimeout(() => end('agente'), playing + 700))
  }
  // Pedido para encerrar sem devolver a resposta: o modelo não gera outra fala (era a despedida repetida).
  // Desliga quando o áudio da despedida parar de chegar; se ele ainda não falou nada, libera a resposta.
  let closeTimer = null
  let pendingEnd = null
  const armClose = (ms) => { clearTimeout(closeTimer); closeTimer = setTimeout(onQuiet, ms); timers.push(closeTimer) }
  function onQuiet() {
    if (state.ended) return
    if (state.segAudioMs > 300) return hangupAfterSpeech()
    if (pendingEnd) { const r = pendingEnd; pendingEnd = null; state.segAudioMs = 0; session.respondTools([r]); armClose(6000); return }
    hangupAfterSpeech()
  }

  office.track(userId, 'ligacao', 'prompt', {
    text: `${sandbox ? 'Ligação de teste' : 'Ligação'} para ${office.firstName(target.name) || 'cliente'} (${OFFICE_PURPOSE[purpose] || purpose})`,
  })
  session = await deps.openLive({
    apiKey: keys.gemini_key, model: cfg.model, voice: cfg.voice, system, tools: toolkit.tools,
    handlers: {
      onAudio(buf) {
        if (state.ended) return
        if (!state.firstAudioAt) state.firstAudioAt = Date.now()
        state.audioMsTurn += buf.length / 48 // 24 kHz × 2 bytes = 48 bytes por ms
        state.segAudioMs += buf.length / 48 // fala desde a última resposta de ferramenta
        if (state.ending) armClose(1200)
        transport.play(buf)
      },
      onInterrupted() { transport.clear?.(); state.firstAudioAt = 0; state.audioMsTurn = 0 },
      onUserText(t) { state.userSpoke = true; if (state.agentBuf.trim()) push('agent', 'agentBuf'); state.userBuf += t },
      onAgentText(t) { if (state.userBuf.trim()) push('user', 'userBuf'); state.agentBuf += t },
      onTurnComplete() {
        flush()
        if (state.ending && !state.ended) hangupAfterSpeech()
        else { state.firstAudioAt = 0; state.audioMsTurn = 0 }
      },
      async onToolCall(calls) {
        const responses = []
        let hangupNow = false
        for (const c of calls) {
          office.track(userId, 'ligacao', 'activity', { kind: c.name === 'ver_horarios_livres' ? 'read' : 'write', text: OFFICE_TOOL[c.name] || c.name })
          const out = await toolkit.execute(c.name, c.args || {})
          transport.onAction?.({ tool: c.name, ok: !out?.erro && out?.ok !== false })
          if (c.name === 'encerrar_ligacao') { hangupNow = true; pendingEnd = { id: c.id, name: c.name, response: out }; continue }
          responses.push({ id: c.id, name: c.name, response: out })
        }
        if (hangupNow) {
          if (responses.length && !state.ended) session.respondTools(responses)
          // Já falou a despedida: desliga quando o áudio acabar. Ainda não: espera a fala que costuma vir junto.
          if (!state.ended) { if (state.segAudioMs > 800) pendingEnd = null; armClose(state.segAudioMs > 800 ? 1200 : 3000) }
          return
        }
        if (!state.ended) session.respondTools(responses)
        state.segAudioMs = 0
        // Segurança: se o modelo pediu para encerrar e não falou mais nada, desliga mesmo assim.
        if (state.ending) timers.push(setTimeout(() => end('agente'), 12_000))
      },
      onClose() { if (!state.ended) end('sessao') },
    },
  })

  // Se a pessoa atender e ficar calada, o agente começa a conversa.
  timers.push(setTimeout(() => {
    if (!state.userSpoke && !state.ended) session.sendText('[A ligação foi atendida e a pessoa está ouvindo. Comece agora: cumprimente e se apresente.]')
  }, deps.kickoffMs))
  timers.push(setTimeout(() => end('tempo'), cfg.max_minutes * 60_000))

  return {
    model: session.model,
    feed(pcm16k) { if (!state.ended) session.sendAudio(pcm16k) },
    end,
    done,
    state,
  }
}

// ── Depois da ligação ─────────────────────────────────────────────────────────
const temperatureOf = (n) => (n == null ? null : n >= 70 ? 'hot' : n >= 40 ? 'warm' : 'cold')

async function finishCall({ userId, callId, purpose, target, state, sandbox }) {
  // Teste no navegador não tem linha em ai_calls; teste pelo app do celular tem (só o registro, sem efeitos no CRM).
  if (!callId || !isConfigured) return
  const r = state.result || {}
  const outcome = r.resultado || state.outcomeHint || (state.userSpoke ? 'interessado' : 'nao_atendeu')
  const score = r.nota ?? null
  const qualified = purpose === 'qualificar' && score != null ? score >= 60 : null
  const patch = {
    status: 'done', updated_at: new Date().toISOString(),
    transcript: state.transcript, summary: r.resumo || null, score, qualified, temperature: temperatureOf(score),
    outcome, next_step: r.proximo_passo || null, meeting_id: state.meetingId || target.meeting?.id || null,
    call_result: outcome === 'caixa_postal' ? 'voicemail' : state.userSpoke ? 'answered' : 'no_answer',
    duration_secs: Math.round((Date.now() - state.startedAt) / 1000),
    error: state.userSpoke || outcome === 'caixa_postal' ? null : 'A pessoa não falou na ligação.',
  }
  const { data: row, error } = await supabase.from('ai_calls').update(patch).eq('id', callId).eq('user_id', userId).select().single()
  if (error) throw error
  if (sandbox) { require('../realtime').emitToUser(userId, 'voice_call_update', { id: callId, status: 'done', outcome }); return }

  if (purpose === 'qualificar' && target.clientId && score != null) {
    await supabase.from('lead_scores').insert({
      contact_id: target.clientId, user_id: userId, score, qualified, temperature: patch.temperature,
      reasons: [], missing_info: [], suggested_action: r.proximo_passo || '', summary: r.resumo || '',
    }).then(() => {}, () => {})
    if (qualified) await supabase.from('clients').update({ stage: 'qual' }).eq('id', target.clientId).eq('user_id', userId).eq('stage', 'lead').then(() => {}, () => {})
  }
  if (['interessado', 'retornar'].includes(outcome) && r.proximo_passo) {
    await require('../crmActions').createTask(userId, { phone: target.phone, name: target.name, title: `Ligação: ${r.proximo_passo}`, due: 'amanha' }).catch(() => {})
  }
  if (outcome === 'nao_ligar' && target.phone) {
    await require('../lgpd/consent').record(userId, { phone: target.phone, clientId: target.clientId || null, status: 'revoked', source: 'ligacao', evidence: 'Pediu na ligação para não ser mais contatado.' }).catch(() => {})
  }
  if (state.transcript.some(l => l.role === 'user')) require('../insights/memory').runForCall(userId, row).catch(() => {})
  require('../realtime').emitToUser(userId, 'voice_call_update', { id: callId, status: 'done', outcome })
}

module.exports = {
  PURPOSES, OUTCOMES, DEFAULTS, normalizeConfig, getConfig, saveConfig, publicConfig, sipReady, isMissing,
  targetFromClient, targetFromMeeting, systemPrompt, toolsFor, buildCallToolkit, startCall, finishCall, defaultDeps, httpError, digits,
}
