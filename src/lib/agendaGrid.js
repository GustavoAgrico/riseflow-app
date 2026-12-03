// Agenda em semana e mês, com arrastar para remarcar. Regras puras (testadas).
export const START_HOUR = 7
export const END_HOUR = 21 // última linha = 21h–22h
export const HOURS = Array.from({ length: END_HOUR - START_HOUR + 1 }, (_, i) => START_HOUR + i)

const pad = (n) => String(n).padStart(2, '0')
export const dkey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const fromKey = (k) => { const [y, m, d] = String(k).split('-').map(Number); return new Date(y, m - 1, d) }

// Domingo a sábado da semana que contém `anchor`.
export function weekDays(anchor) {
  const a = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate())
  a.setDate(a.getDate() - a.getDay())
  return Array.from({ length: 7 }, (_, i) => new Date(a.getFullYear(), a.getMonth(), a.getDate() + i))
}
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)

const MON = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
export function weekLabel(days) {
  const a = days[0], b = days[6]
  if (a.getMonth() === b.getMonth()) return `${a.getDate()} – ${b.getDate()} de ${MON[a.getMonth()]}. ${a.getFullYear()}`
  if (a.getFullYear() === b.getFullYear()) return `${a.getDate()} de ${MON[a.getMonth()]}. – ${b.getDate()} de ${MON[b.getMonth()]}. ${b.getFullYear()}`
  return `${a.getDate()}/${pad(a.getMonth() + 1)}/${a.getFullYear()} – ${b.getDate()}/${pad(b.getMonth() + 1)}/${b.getFullYear()}`
}

// O que dá para arrastar: reuniões (data e hora) e tarefas (só a data).
// Agendamentos de mensagem e validade de proposta ficam travados (mexer muda envio/contrato).
export const canMove = (e) => e?.type === 'meeting' || e?.type === 'task'
export const LOCK_REASON = { schedule: 'Mensagem agendada: altere em Agendamentos.', proposal: 'Validade da proposta: altere na proposta.' }

const minutes = (t) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(t || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null }
export const hhmm = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`

// Nova data/hora ao soltar. time === undefined: mantém a hora (visão mês); null: sem horário.
export function moveResult(e, date, time) {
  if (!canMove(e)) return null
  if (e.type === 'task') return { date, time: e.time ?? null } // tarefa só tem data
  return { date, time: time === undefined ? (e.time ?? null) : time }
}

// Pedido para o servidor (ids da agenda têm prefixo: m = reunião, t = tarefa).
export function moveRequest(e, to) {
  const id = String(e.id).slice(1)
  if (e.type === 'meeting') return { url: `/meetings/${id}`, body: { date: to.date, time: to.time } }
  if (e.type === 'task') return { url: `/clients/tasks/${id}`, body: { due_date: to.date } }
  return null
}

export const applyMove = (events, id, to) => events.map((e) => (e.id === id ? { ...e, date: to.date, time: to.time } : e))
export const sameSlot = (e, to) => e.date === to.date && (e.time ?? null) === (to.time ?? null)

// Posição na grade da semana. Cada hora = 1 unidade; eventos fora de 7h–22h encostam na borda.
// Sobrepostos ganham "faixas" lado a lado (lane / lanes).
export function layoutDay(events, { defaultDuration = 60 } = {}) {
  const timed = []
  const allDay = []
  for (const e of events) {
    const start = minutes(e.time)
    if (start == null) { allDay.push(e); continue }
    const dur = Math.max(15, Number(e.duration) || (e.type === 'meeting' ? defaultDuration : 30))
    const s = Math.min(Math.max(start, START_HOUR * 60), (END_HOUR + 1) * 60 - 15)
    const end = Math.min(s + dur, (END_HOUR + 1) * 60)
    timed.push({ e, s, end, top: (s - START_HOUR * 60) / 60, height: Math.max(0.35, (end - s) / 60) })
  }
  timed.sort((a, b) => a.s - b.s || b.end - a.end)
  // Agrupa quem se sobrepõe e distribui em faixas.
  let group = [], groupEnd = -1
  const flush = () => {
    const lanes = []
    for (const t of group) {
      let i = lanes.findIndex((end) => end <= t.s)
      if (i === -1) { i = lanes.length; lanes.push(0) }
      lanes[i] = t.end
      t.lane = i
    }
    for (const t of group) t.lanes = lanes.length
    group = []
  }
  for (const t of timed) {
    if (group.length && t.s >= groupEnd) flush()
    group.push(t)
    groupEnd = Math.max(groupEnd, t.end)
  }
  if (group.length) flush()
  return { allDay, timed }
}

// Texto curto para o aviso de "movido".
const WD = ['dom.', 'seg.', 'ter.', 'qua.', 'qui.', 'sex.', 'sáb.']
export function movedText(e, to) {
  const d = fromKey(to.date)
  const what = e.type === 'task' ? 'Tarefa' : 'Reunião'
  return `${what} movida para ${WD[d.getDay()]} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}${to.time ? ` às ${to.time}` : ''}.`
}
