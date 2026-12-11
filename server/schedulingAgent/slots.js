// Horários livres da agenda (funções puras, testáveis sem banco).
// Tudo no horário de Brasília (UTC-3, sem horário de verão desde 2019); o servidor roda em UTC.
const BRT_OFFSET_MS = 3 * 3600_000
const WEEKDAY = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']
const PERIODS = { manha: [0, 12 * 60], tarde: [12 * 60, 18 * 60], noite: [18 * 60, 24 * 60] }

const pad = (n) => String(n).padStart(2, '0')
const toMin = (hhmm) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim()); return m ? Number(m[1]) * 60 + Number(m[2]) : null }
const fromMin = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`

// "Agora" em Brasília: { date: 'AAAA-MM-DD', min: minutos desde 00:00, weekday }
function brtNow(now = new Date()) {
  const d = new Date(now.getTime() - BRT_OFFSET_MS)
  return { date: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes(), weekday: d.getUTCDay() }
}
function addDays(date, n) {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const weekdayOf = (date) => new Date(`${date}T12:00:00Z`).getUTCDay()
function labelOf(date, time) {
  const [, m, d] = date.split('-')
  return `${WEEKDAY[weekdayOf(date)]}, ${d}/${m} às ${time}`
}

// Expediente do dia: [abre, fecha] em minutos, ou null (fechado).
function openHours(config, date) {
  if ((config.closed_dates || []).includes(date)) return null
  const h = (config.hours || {})[String(weekdayOf(date))]
  if (!Array.isArray(h) || h.length < 2) return null
  const a = toMin(h[0]), b = toMin(h[1])
  return a != null && b != null && b > a ? [a, b] : null
}

// Ocupados do dia (sem os cancelados e sem compromissos sem hora), em minutos.
function busyOn(busy, date) {
  return (busy || [])
    .filter(b => b.date === date && b.time && b.status !== 'cancelado')
    .map(b => { const s = toMin(b.time); return s == null ? null : [s, s + (Number(b.duration) || 60)] })
    .filter(Boolean)
}

// O atendimento [start, start + duração) cabe? Entre um e outro fica o intervalo (buffer).
function fits(config, busy, date, start, duration) {
  const open = openHours(config, date)
  if (!open || start < open[0] || start + duration > open[1]) return false
  const buf = Number(config.buffer_min) || 0
  return busyOn(busy, date).every(([s, e]) => start + duration + buf <= s || start >= e + buf)
}

// Respeita a antecedência mínima e o limite de dias para frente.
function inWindow(config, date, start, now = new Date()) {
  const t = brtNow(now)
  const last = addDays(t.date, Number(config.days_ahead) || 30)
  if (date < t.date || date > last) return false
  if (date > t.date) return start >= 0
  return start >= t.min + (Number(config.min_notice_hours) || 0) * 60
}

/**
 * Horários livres para um atendimento de `duration` minutos.
 * Espalha as opções: no máximo `perDay` por dia, até `limit` no total.
 * `date` limita a um dia; `period` (manha/tarde/noite) limita o turno.
 */
function freeSlots(config, busy, { duration = 60, date = null, period = null, limit = 6, perDay = 2, now = new Date() } = {}) {
  const step = Math.max(5, Number(config.step_min) || 30)
  const t = brtNow(now)
  const days = date ? [date] : Array.from({ length: (Number(config.days_ahead) || 30) + 1 }, (_, i) => addDays(t.date, i))
  const band = PERIODS[period] || null
  const out = []
  // Sem dia nem turno pedidos: por dia, o primeiro livre de manhã e o primeiro à tarde/noite,
  // para as opções saírem espalhadas (e não 08:00 e 08:30 do mesmo dia).
  const spread = !date && !band
  for (const d of days) {
    const open = openHours(config, d)
    if (!open) continue
    const day = []
    for (let s = open[0]; s + duration <= open[1]; s += step) {
      if (band && (s < band[0] || s >= band[1])) continue
      if (!inWindow(config, d, s, now) || !fits(config, busy, d, s, duration)) continue
      day.push(s)
      if (!spread && day.length >= (date ? limit : perDay)) break
    }
    let pick = day
    if (spread) {
      const am = day.find(s => s < 12 * 60)
      const pm = day.find(s => s >= 12 * 60)
      pick = [am, pm].filter(s => s != null)
      if (pick.length < perDay) pick = [...new Set([...pick, ...day])].sort((a, b) => a - b)
      pick = pick.slice(0, perDay)
    }
    for (const s of pick) out.push({ date: d, time: fromMin(s), label: labelOf(d, fromMin(s)) })
    if (out.length >= limit) break
  }
  return out.slice(0, limit)
}

// Um horário exato está livre? Devolve o motivo quando não está.
function checkSlot(config, busy, { date, time, duration = 60, now = new Date() }) {
  const start = toMin(time)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) || start == null) return { ok: false, reason: 'Data ou hora inválida (use AAAA-MM-DD e HH:MM).' }
  if (!openHours(config, date)) return { ok: false, reason: `Não atendemos em ${labelOf(date, time).split(' às ')[0]}.` }
  if (!inWindow(config, date, start, now)) return { ok: false, reason: 'Esse horário já passou ou está fora do prazo de agendamento.' }
  if (!fits(config, busy, date, start, duration)) {
    const open = openHours(config, date)
    if (start < open[0] || start + duration > open[1]) return { ok: false, reason: `Fora do expediente desse dia (${fromMin(open[0])} às ${fromMin(open[1])}).` }
    return { ok: false, reason: 'Esse horário já está ocupado.' }
  }
  return { ok: true, label: labelOf(date, fromMin(start)), time: fromMin(start) }
}

// Expediente em texto para o prompt: "segunda a sexta 09:00–19:00; sábado 09:00–13:00; domingo fechado".
function hoursText(config) {
  const order = [1, 2, 3, 4, 5, 6, 0]
  const parts = order.map(w => {
    const h = (config.hours || {})[String(w)]
    return `${WEEKDAY[w]} ${Array.isArray(h) && h.length >= 2 ? `${h[0]}–${h[1]}` : 'fechado'}`
  })
  return parts.join('; ')
}

module.exports = { brtNow, addDays, weekdayOf, labelOf, toMin, fromMin, openHours, freeSlots, checkSlot, hoursText, WEEKDAY }
