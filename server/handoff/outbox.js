// Registro do que o SISTEMA mandou pelo WhatsApp (IA, funis, lembretes, campanhas, avisos).
// O WhatsApp devolve cada envio como uma mensagem "fromMe"; com este registro dá para
// separar o eco do sistema de uma mensagem que a PESSOA digitou no celular — e só essa
// conta como "humano assumiu a conversa".
// Sem dependências: o baileysClient grava aqui em todo POST /send/*.

const TTL_MS = 3 * 60 * 1000
const sent = new Map() // userId -> [{ text, at }]

const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 300)

function prune(list, now) {
  while (list.length && now - list[0].at > TTL_MS) list.shift()
}

function markSystemSend(userId, text, now = Date.now()) {
  if (!userId) return
  const list = sent.get(userId) || []
  prune(list, now)
  list.push({ text: norm(text), at: now })
  if (list.length > 500) list.splice(0, list.length - 500)
  sent.set(userId, list)
}

// Eco de um envio do sistema? Compara pelo texto (o número pode vir como LID no eco).
// Mídia sem legenda: qualquer envio do sistema no último minuto conta como eco.
function isSystemEcho(userId, text, now = Date.now()) {
  const list = sent.get(userId)
  if (!list || !list.length) return false
  prune(list, now)
  const t = norm(text)
  if (!t) return list.some(e => now - e.at < 60_000)
  const i = list.findIndex(e => e.text === t)
  if (i === -1) return false
  list.splice(i, 1) // cada envio casa com um eco só
  return true
}

const _reset = () => sent.clear()

module.exports = { markSystemSend, isSystemEcho, _reset }
