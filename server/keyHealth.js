// Chaves de IA recusadas (401/403) ficam de fora por um tempo, em vez de serem tentadas
// (e logadas) em toda chamada. Vale por chave: salvar uma chave nova volta a tentar na hora.
// Só em memória; reiniciar o servidor limpa.
const crypto = require('crypto')

const REJECT_TTL_MS = 6 * 60 * 60 * 1000
const rejected = new Map() // `${kind}:${fp}` → expira em (ms)

const fp = (key) => crypto.createHash('sha256').update(String(key || '')).digest('hex').slice(0, 16)
const id = (kind, key) => `${kind}:${fp(key)}`

const isAuthError = (status) => status === 401 || status === 403

function isRejected(kind, key, now = Date.now()) {
  if (!key) return false
  const until = rejected.get(id(kind, key))
  if (!until) return false
  if (until <= now) { rejected.delete(id(kind, key)); return false }
  return true
}

// Devolve true na primeira vez (para logar uma vez só).
function noteRejected(kind, key, now = Date.now(), ttl = REJECT_TTL_MS) {
  if (!key) return false
  const fresh = !isRejected(kind, key, now)
  rejected.set(id(kind, key), now + ttl)
  return fresh
}

const _reset = () => rejected.clear()

module.exports = { isRejected, noteRejected, isAuthError, REJECT_TTL_MS, _reset }
