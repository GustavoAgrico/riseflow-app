// Compara segredos sem revelar pelo tempo de resposta quantos caracteres bateram.
const crypto = require('crypto')
const hash = (s) => crypto.createHash('sha256').update(String(s ?? '')).digest()
module.exports = (a, b) => Boolean(a) && Boolean(b) && crypto.timingSafeEqual(hash(a), hash(b))
