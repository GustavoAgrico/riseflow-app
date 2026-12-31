// Passagem inteligente para o humano (dono / equipe) no atendimento automático.
//
// 1. QUANDO chamar: pedido explícito de pessoa, irritação/reclamação (regras grátis, antes da IA),
//    momento de venda (detector de intenção do Piloto de Vendas), a própria IA decidindo
//    (ferramentas chamar_atendente / avisar_equipe) e horário marcado.
// 2. AVISO: no CRM (sino + push) e no WhatsApp do responsável, com resumo e últimas mensagens.
// 3. ASSUMIR: a primeira mensagem que a pessoa manda (pelo celular ou pelo CRM) pausa a IA
//    naquela conversa (status 'waiting_human', que o Agente de Agendamento e o Atendente IA respeitam).
// 4. DEVOLVER: botão no Chat ou, se configurado, sozinho depois de X horas sem conversa.
// 5. CENTRAL NO WHATSAPP (whatsappPanel.js): o responsável responde "1" ao aviso e passa a falar com
//    o cliente pelo próprio WhatsApp — o texto dele sai pelo número da empresa e as respostas voltam para ele.
//
// Config por conta em integrations (type 'atendimento_humano'), sem tabela nova.
const { supabase, isConfigured } = require('../supabaseClient')
const outbox = require('./outbox')
const panel = require('./whatsappPanel')
const { scoreMessage, fold } = require('../sales/intent')

const TYPE = 'atendimento_humano'
const DEFAULTS = {
  notify_whatsapp: true,   // manda o aviso no WhatsApp do responsável
  admin_phones: [],        // vazio = o próprio número conectado (conversa "Você" no celular)
  alert_sales: true,       // avisa no momento de venda (a IA continua até você responder)
  alert_bookings: true,    // avisa quando a IA marca um horário
  takeover_on_reply: true, // sua mensagem pausa a IA naquela conversa
  resume_hours: 0,         // 0 = só volta pelo botão; >0 = volta sozinha após X h sem conversa
}
const CACHE_MS = 60_000
const DEDUPE_MS = 6 * 3600_000
const APP_URL = () => (process.env.APP_URL || 'https://riseflow-app.pages.dev').replace(/\/+$/, '')

const digits = (s) => String(s || '').replace(/\D/g, '')
// Contato de outro canal (tg/fb/ig) mantém o prefixo; WhatsApp fica só com dígitos.
const contactKey = (s) => (/^(tg|fb|ig)/i.test(String(s || '').trim()) ? String(s).trim() : digits(s))
const jidToNumber = (jid) => String(jid || '').split('@')[0].split(':')[0]
// Número do responsável: aceita "(11) 99999-8888" e completa o 55 do Brasil.
function normPhone(s) {
  const d = digits(s)
  if (!d) return ''
  if (d.length === 10 || d.length === 11) return `55${d}`
  return d
}
const samePhone = (a, b) => {
  const x = digits(a), y = digits(b)
  if (!x || !y) return false
  // tolera o 9º dígito do celular brasileiro
  const strip = (n) => (n.length === 13 && n.startsWith('55') ? n.slice(0, 4) + n.slice(5) : n)
  return x === y || strip(x) === strip(y)
}

// ── Configuração ──────────────────────────────────────────────────────────────
const cache = new Map()
function cleanSettings(input = {}) {
  const c = { ...DEFAULTS, ...input }
  const phones = (Array.isArray(c.admin_phones) ? c.admin_phones : String(c.admin_phones || '').split(/[,;\n]/))
    .map(normPhone).filter(p => p.length >= 12 && p.length <= 15)
  return {
    notify_whatsapp: c.notify_whatsapp !== false,
    admin_phones: [...new Set(phones)].slice(0, 5),
    alert_sales: c.alert_sales !== false,
    alert_bookings: c.alert_bookings !== false,
    takeover_on_reply: c.takeover_on_reply !== false,
    resume_hours: [0, 1, 2, 4, 8, 12, 24, 48].includes(Number(c.resume_hours)) ? Number(c.resume_hours) : 0,
  }
}

async function getSettings(userId) {
  const hit = cache.get(userId)
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value
  let value = cleanSettings()
  if (isConfigured && userId) {
    const { data } = await supabase.from('integrations').select('config').eq('user_id', userId).eq('type', TYPE).maybeSingle()
    if (data?.config) value = cleanSettings(data.config)
  }
  cache.set(userId, { at: Date.now(), value })
  return value
}

async function saveSettings(userId, input) {
  const value = cleanSettings(input)
  const { error } = await supabase.from('integrations')
    .upsert({ user_id: userId, type: TYPE, status: 'active', config: value }, { onConflict: 'user_id,type' })
  if (error) throw error
  cache.set(userId, { at: Date.now(), value })
  return value
}

// Número do próprio WhatsApp conectado (para não tratar o "Você" como cliente).
const ownCache = new Map()
async function ownNumber(userId) {
  const hit = ownCache.get(userId)
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.value
  let value = ''
  try {
    const { baileys } = require('../baileysClient')
    const { data } = await baileys.get('/status', { params: { userId }, timeout: 5000 })
    value = digits(data?.phone)
  } catch { /* WhatsApp fora: sem número */ }
  ownCache.set(userId, { at: Date.now(), value })
  return value
}

async function adminPhones(userId, s) {
  if (s.admin_phones.length) return s.admin_phones
  const own = await ownNumber(userId)
  return own ? [own] : []
}

// Algum atendimento automático ligado nesta conta?
const aiCache = new Map()
async function aiActive(userId) {
  const hit = aiCache.get(userId)
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value
  let value = false
  try {
    const [a, b] = await Promise.all([
      supabase.from('scheduling_agent').select('enabled').eq('user_id', userId).maybeSingle(),
      supabase.from('attendant_config').select('enabled').eq('user_id', userId).maybeSingle(),
    ])
    value = !!(a.data?.enabled || b.data?.enabled)
  } catch { value = false }
  aiCache.set(userId, { at: Date.now(), value })
  return value
}

// ── Regras (grátis, antes da IA) ──────────────────────────────────────────────
const HUMAN_RE = [
  /\b(falar|conversar|tratar|atendimento) (com |c\/ )?(um |uma |o |a |algum |alguma )?(atendente|humano|humana|pessoa|alguem|responsavel|dono|dona|gerente|vendedor|vendedora|consultor|consultora|especialista|gente de verdade|pessoa de verdade|ser humano)\b/,
  /\b(me (passa|transfere|coloca) (para|pra|com) (um|uma|o|a|algum|alguem))\b/,
  /^(atendente|humano|pessoa|falar com atendente|quero atendente)[\s!.?]*$/,
  /\b(nao quero (falar com )?(robo|bot|maquina|ia))\b/,
]
const ANGER_RE = /\b(absurdo|palhacada|ridiculo|pessimo|horrivel|procon|reclame aqui|vou processar|advogado|enganad[oa]|golpe|ninguem resolve|nao resolve(m)?|cansei|que raiva|vergonha|desrespeito)\b/
const CONFUSED_RE = /\b(nao (entendeu|entende|ta entendendo|esta entendendo|foi isso que (eu )?perguntei)|voce nao (me )?entende)\b/

function classify(text) {
  const t = fold(text).replace(/\s+/g, ' ').trim()
  if (!t) return null
  if (HUMAN_RE.some(r => r.test(t))) return { reason: 'falar_com_pessoa', stopAI: true }
  if (ANGER_RE.test(t)) return { reason: 'reclamacao', stopAI: true }
  if (CONFUSED_RE.test(t)) return { reason: 'ia_nao_entendeu', stopAI: true }
  return null
}

const REASON = {
  falar_com_pessoa: 'pediu para falar com uma pessoa',
  reclamacao: 'reclamação ou cliente irritado',
  ia_nao_entendeu: 'a IA não entendeu o cliente',
  saude: 'dúvida de saúde',
  preco: 'preço/condição fora da lista',
  remarcar_cancelar: 'quer remarcar ou cancelar',
  momento_venda: 'momento de venda: cliente pronto para fechar',
  pronto_para_fechar: 'momento de venda: cliente pronto para fechar',
  pediu_proposta: 'pediu proposta / contrato',
  lead_quente: 'lead muito quente',
  agendou: 'horário marcado pela IA',
  ia_indisponivel: 'a IA não conseguiu responder agora',
  outro: 'precisa de uma pessoa',
}
const reasonLabel = (r) => REASON[r] || REASON.outro

// ── Aviso ─────────────────────────────────────────────────────────────────────
const fmtPhone = (p) => {
  const d = digits(p)
  return d.length === 13 && d.startsWith('55') ? `+55 ${d.slice(2, 4)} ${d.slice(4, 9)}-${d.slice(9)}` : `+${d}`
}

function alertText({ name, phone, reason, summary, stopAI, lines = [], assistant = 'IA', n = null }) {
  const title = stopAI ? '🔔 *Cliente precisa de você agora*' : reason === 'agendou' ? '📅 *Horário marcado pela IA*' : reason === 'ia_indisponivel' ? '⚠️ *Cliente sem resposta: a IA falhou*' : '🔥 *Momento de venda: vale assumir*'
  const hist = lines.length ? `\n\n*Últimas mensagens:*\n${lines.map(l => `› ${l}`).join('\n')}` : ''
  const ia = stopAI
    ? `🤖 ${assistant} *parou* de responder este contato.`
    : reason === 'ia_indisponivel' ? `🤖 ${assistant} não respondeu esta mensagem. Responda você; ela tenta de novo na próxima.`
    : `🤖 ${assistant} continua atendendo até você mandar a primeira mensagem.`
  const how = n
    ? `👉 Responda *1* para assumir por aqui: o que você escrever vai para o cliente e as respostas dele chegam aqui. *ajuda* mostra os comandos.\nOu abra no CRM: `
    : 'Para assumir, responda o cliente direto no WhatsApp ou abra: '
  return `${title}${n ? ` · *#${n}*` : ''}\n${name ? `${name} · ` : ''}${fmtPhone(phone)}\nMotivo: ${reasonLabel(reason)}` +
    `${summary ? `\n"${String(summary).slice(0, 300)}"` : ''}${hist}\n\n${ia}\n${how}${APP_URL()}/chat?phone=${digits(phone)}`
}

async function lastLines(userId, phone, assistant) {
  try {
    const { data } = await supabase.from('messages').select('content, direction')
      .eq('user_id', userId).eq('contact_phone', phone).order('created_at', { ascending: false }).limit(4)
    return (data || []).reverse().filter(m => m.content).map(m => {
      const out = m.direction === 'outbound' || m.direction === 'sent'
      return `${out ? assistant : 'Cliente'}: ${String(m.content).replace(/\s+/g, ' ').slice(0, 140)}`
    })
  } catch { return [] }
}

async function setStatus(userId, phone, status) {
  const { data } = await supabase.from('conversations')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('user_id', userId).eq('contact_phone', phone).neq('status', status).select('id')
  if (data?.length) {
    try { require('../realtime').emitToUser?.(userId, 'handoff', { phone, status }) } catch { /* sem socket */ }
  }
  return !!data?.length
}

const recent = new Map() // `${userId}:${phone}:${reason}` -> at
function dedupe(key, now = Date.now()) {
  const at = recent.get(key)
  if (at && now - at < DEDUPE_MS) return true
  recent.set(key, now)
  return false
}

/**
 * Chama o humano. stopAI=true pausa a IA na conversa; false só avisa (momento de venda / horário).
 * deps (testes): { send(userId, number, text), notify(userId, title, msg, url), task(userId, payload), lines, settings, admins }
 */
async function escalate({ userId, phone, name = '', reason = 'outro', summary = '', stopAI = true, assistant = 'IA' }, deps = {}) {
  if (!userId || !phone) return { ok: false }
  const kind = stopAI ? 'stop' : reason
  if (!deps.force && dedupe(`${userId}:${phone}:${kind}`)) return { ok: true, repeated: true }
  const s = deps.settings || await getSettings(userId)
  if (stopAI) await (deps.setStatus || setStatus)(userId, phone, 'waiting_human')
  const who = name || fmtPhone(phone)
  const title = stopAI ? 'Cliente precisa de você' : reason === 'agendou' ? 'IA marcou um horário' : reason === 'ia_indisponivel' ? 'Cliente sem resposta: a IA falhou' : 'Momento de venda'
  const notify = deps.notify || require('../schedulingAgent/agent').notify
  notify(userId, title, `${who}: ${reasonLabel(reason)}${summary ? ` — ${String(summary).slice(0, 140)}` : ''}`, `/chat?phone=${digits(phone)}`)
  if (stopAI || reason === 'ia_indisponivel') {
    try {
      await (deps.task || ((u, p) => require('../crmActions').createTask(u, p)))(userId, { phone, name, title: `Responder no WhatsApp (${reasonLabel(reason)})${summary ? `: ${String(summary).slice(0, 180)}` : ''}`, due: 'hoje' })
    } catch { /* sem tarefa: o aviso basta */ }
  }
  let whatsapp = 0
  if (s.notify_whatsapp) {
    const admins = deps.admins || await adminPhones(userId, s)
    const lines = deps.lines || await lastLines(userId, phone, assistant)
    const n = deps.noTicket ? null : await panel.ticketFor(userId, phone, name, deps)
    const text = alertText({ name, phone, reason, summary, stopAI, lines, assistant, n })
    const send = deps.send || (async (u, number, t) => {
      const { baileys } = require('../baileysClient')
      await baileys.post('/send/text', { userId: u, number, text: t }, { timeout: 15_000 })
    })
    for (const number of admins) {
      if (samePhone(number, phone)) continue
      try {
        await send(userId, number, text); whatsapp++
        if (n) await panel.markAlert(userId, number, n, deps)
      } catch (e) { console.warn('[humano] aviso no WhatsApp falhou:', e?.message || e) }
    }
  }
  console.log(`[humano] ${stopAI ? 'chamado' : 'avisado'} (${reason}) ${digits(phone).slice(-4)} · WhatsApp: ${whatsapp}`)
  return { ok: true, whatsapp }
}

// ── Central no WhatsApp ───────────────────────────────────────────────────────
const sendWa = async (userId, number, text) => {
  const { baileys } = require('../baileysClient')
  await baileys.post('/send/text', { userId, number: digits(number), text }, { timeout: 15_000 })
}
const clientJid = (phone) => (/^(tg|fb|ig)/i.test(String(phone)) ? String(phone) : `${digits(phone)}@s.whatsapp.net`)

function panelDeps(userId, admin, deps = {}) {
  return {
    memoryOnly: deps.memoryOnly,
    reply: deps.reply || ((text) => sendWa(userId, admin, text)),
    send: deps.send ? ((number, text) => deps.send(userId, number, text)) : ((number, text) => sendWa(userId, number, text)),
    sendToClient: deps.sendToClient || ((phone, name, text) => require('../flowEngine').sendText({ jid: clientJid(phone), userId, pushName: name, contact: { name } }, text)),
    takeOver: deps.takeOverFn || ((phone) => (deps.setStatus || setStatus)(userId, phone, 'waiting_human')),
    release: deps.releaseFn || ((phone) => (deps.setStatus || setStatus)(userId, phone, 'active')),
    waiting: deps.waiting || (async () => {
      const { data } = await supabase.from('conversations').select('contact_phone, contact_name, last_message')
        .eq('user_id', userId).eq('status', 'waiting_human').order('last_message_at', { ascending: false }).limit(10)
      return (data || []).map(r => ({ phone: r.contact_phone, name: r.contact_name, preview: r.last_message }))
    }),
  }
}

// ── Entrada ───────────────────────────────────────────────────────────────────
const ACK = 'Claro! Já chamei uma pessoa da nossa equipe para continuar com você por aqui. Só um instante 😊'

/**
 * Roda antes da IA em toda mensagem recebida. Devolve true quando a mensagem já foi tratada
 * (a IA e os funis não respondem): mensagem do próprio responsável ou cliente pedindo pessoa.
 */
async function gate({ userId, jid, text, pushName, mediaUrl = null }, deps = {}) {
  try {
    if (!userId || !jid || String(jid).endsWith('@g.us') || String(jid).includes('status@broadcast')) return false
    const phone = jidToNumber(jid)
    const s = deps.settings || await getSettings(userId)
    // Mensagem do responsável para o número da empresa: são comandos da central (a IA não responde o dono).
    const admin = s.admin_phones.find(p => samePhone(p, phone))
    if (admin) {
      await panel.handleAdmin({ userId, admin, text }, panelDeps(userId, admin, deps))
      return true
    }
    // Cliente que o responsável assumiu pelo WhatsApp: a mensagem vai para ele (a IA está pausada).
    if (await panel.isBridged(userId, phone, deps)) {
      await panel.forwardFromClient({ userId, phone, name: pushName, text, mediaUrl }, panelDeps(userId, null, deps))
      return true
    }
    if (!(await (deps.aiActive || aiActive)(userId))) return false
    const status = await (deps.convStatus || (async (u, p) => {
      const { data } = await supabase.from('conversations').select('status').eq('user_id', u).eq('contact_phone', p).maybeSingle()
      return data?.status || null
    }))(userId, phone)
    if (status === 'waiting_human') return false // já está com uma pessoa
    const hit = classify(text)
    if (hit) {
      const sendText = deps.sendText || ((...a) => require('../flowEngine').sendText(...a))
      await escalate({ userId, phone, name: pushName, reason: hit.reason, summary: text, stopAI: true }, deps)
      try { await sendText({ jid, userId, pushName, contact: { name: pushName } }, ACK) } catch { /* aviso já foi */ }
      return true
    }
    if (s.alert_sales && text) {
      const sc = scoreMessage(text)
      if (sc.level === 'alta') {
        escalate({ userId, phone, name: pushName, reason: 'momento_venda', summary: text, stopAI: false }, deps)
          .catch(e => console.warn('[humano] aviso de venda:', e?.message || e))
      }
    }
    return false
  } catch (e) {
    console.warn('[humano] gate:', e?.message || e)
    return false
  }
}

/** Mensagem "fromMe" que não é eco do sistema = a pessoa respondeu pelo celular: pausa a IA. */
async function onFromMe({ userId, jid, text }, deps = {}) {
  if (!userId || !jid || String(jid).endsWith('@g.us') || String(jid).includes('status@broadcast')) return false
  if (outbox.isSystemEcho(userId, text)) return false
  const s = deps.settings || await getSettings(userId)
  const phone = jidToNumber(jid)
  if (s.admin_phones.some(p => samePhone(p, phone))) return false
  const own = deps.own ?? await ownNumber(userId)
  if (own && samePhone(own, phone)) {
    // Conversa "Você" (sem número de responsável cadastrado, os avisos chegam aqui): vira a central.
    if (!s.admin_phones.length && text) await panel.handleAdmin({ userId, admin: own, text }, panelDeps(userId, own, deps))
    return false
  }
  if (!s.takeover_on_reply) return false
  const changed = await (deps.setStatus || setStatus)(userId, phone, 'waiting_human')
  if (changed) console.log(`[humano] você assumiu ${digits(phone).slice(-4)} pelo celular: IA pausada`)
  return changed
}

/** Mensagem mandada pelo CRM (tela de Chat). */
async function onCrmSend(userId, number) {
  const s = await getSettings(userId)
  if (!s.takeover_on_reply) return false
  const key = contactKey(number)
  return key ? setStatus(userId, key, 'waiting_human') : false
}

const takeOver = (userId, phone) => setStatus(userId, phone, 'waiting_human')
const release = async (userId, phone) => {
  await panel.dropBridge(userId, phone).catch(() => {})
  return setStatus(userId, phone, 'active')
}

// Devolve para a IA as conversas paradas há X horas (só para quem ligou a opção).
async function resumeTick(now = Date.now()) {
  if (!isConfigured) return 0
  const { data: rows } = await supabase.from('integrations').select('user_id, config').eq('type', TYPE)
  let n = 0
  for (const r of rows || []) {
    const h = cleanSettings(r.config).resume_hours
    if (!h) continue
    const before = new Date(now - h * 3600_000).toISOString()
    const { data } = await supabase.from('conversations').update({ status: 'active', updated_at: new Date(now).toISOString() })
      .eq('user_id', r.user_id).eq('status', 'waiting_human').lt('last_message_at', before).select('contact_phone')
    n += data?.length || 0
  }
  if (n) console.log(`[humano] ${n} conversa(s) devolvida(s) para a IA por inatividade`)
  return n
}

let started = false
function start() {
  if (started || !isConfigured) return
  started = true
  setInterval(() => resumeTick().catch(e => console.warn('[humano] devolver:', e?.message || e)), 10 * 60_000).unref?.()
  console.log('[humano] passagem para humano ativa')
}

const _reset = () => { cache.clear(); recent.clear(); aiCache.clear(); ownCache.clear(); panel._reset() }

module.exports = {
  DEFAULTS, cleanSettings, getSettings, saveSettings, classify, alertText, reasonLabel, normPhone, samePhone,
  contactKey, escalate, gate, onFromMe, onCrmSend, takeOver, release, resumeTick, start, ownNumber, adminPhones, ACK, _reset,
}
