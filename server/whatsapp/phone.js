// Telefone brasileiro aparece de quatro jeitos: com e sem 55, com e sem o 9 na frente. A Meta usa
// um deles e o cadastro pode ter outro: aqui os quatro viram o mesmo contato.
const digits = (v) => String(v || '').replace(/\D/g, '')

// Para enviar: completa o 55 quando o número foi salvo só com DDD.
const toSend = (v) => { const d = digits(v).replace(/^0+/, ''); return d.length === 10 || d.length === 11 ? `55${d}` : d }

function variants(v) {
  const full = toSend(v)
  const m = full.match(/^55(\d{2})(9?)(\d{8})$/)
  if (!m) return [full]
  const [, ddd, , rest] = m
  // Fixo (começa com 2 a 5) não tem o 9.
  const locals = /^[2-5]/.test(rest) && !m[2] ? [rest] : [`9${rest}`, rest]
  const all = locals.flatMap((l) => [`55${ddd}${l}`, `${ddd}${l}`])
  return [full, ...all.filter((x) => x !== full)]
}

module.exports = { digits, toSend, variants }
