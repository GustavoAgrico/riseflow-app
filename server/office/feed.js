// Escritório virtual (Habblaud): o que cada agente do CRM está fazendo, por conta.
//
// Os agentes chamam track() quando começam, agem, esperam aprovação ou terminam. Os eventos ficam em memória (os
// últimos MAX por conta) e a ponte que roda no computador do usuário (scripts/habblaud-ponte.mjs) busca por
// GET /api/office/events e repassa ao Habblaud local. Nada aqui grava no banco nem fala com fora.
const MAX = 300
const MAX_TEXT = 140

// Agentes fixos do CRM (os agentes de equipe — Rizo, Bia, Pino… — entram como `equipe:<id>`).
const FIXED = {
  agendamento: { title: 'Agente de Agendamento (WhatsApp)', model: 'WhatsApp' },
  ligacao: { title: 'Agente de Ligação', model: 'Gemini Live' },
  qualificacao: { title: 'Agente de Qualificação', model: 'WhatsApp' },
  atendente: { title: 'Atendente IA (WhatsApp)', model: 'WhatsApp' },
}
const EVENTS = new Set(['prompt', 'activity', 'waiting', 'idle'])
const KINDS = new Set(['think', 'respond', 'read', 'search', 'edit', 'write', 'run', 'web', 'plan', 'communicate', 'ask', 'wait', 'error', 'done', 'other'])

const BOOT = require('crypto').randomBytes(6).toString('hex') // muda quando o servidor reinicia (zera o seq)
const buffers = new Map() // userId → [{ id, at, agent, title?, event, text?, kind?, detail? }]
let seq = 0

const clip = (s, n = MAX_TEXT) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}
// Só o primeiro nome do contato aparece no escritório.
const firstName = (s) => clip(String(s || '').trim().split(/\s+/)[0] || '', 30)

function track(userId, agent, event, { text, kind, detail, title } = {}) {
  if (!userId || !agent || !EVENTS.has(event)) return
  const item = { id: ++seq, at: Date.now(), agent: String(agent), event }
  const t = clip(text)
  if (t) item.text = t
  if (event === 'activity') item.kind = KINDS.has(kind) ? kind : 'other'
  const d = clip(detail, 300)
  if (d) item.detail = d
  const ti = clip(title, 120)
  if (ti) item.title = ti
  let list = buffers.get(userId)
  if (!list) buffers.set(userId, (list = []))
  list.push(item)
  if (list.length > MAX) list.splice(0, list.length - MAX)
}

// Nunca deixa o rastreio derrubar o agente.
function safeTrack(...args) {
  try { track(...args) } catch { /* ignora */ }
}

function since(userId, after = 0) {
  const list = buffers.get(userId) || []
  return list.filter(i => i.id > after)
}

const lastId = () => seq

function _reset() { buffers.clear(); seq = 0 }

module.exports = { FIXED, BOOT, track: safeTrack, since, lastId, firstName, _reset }
