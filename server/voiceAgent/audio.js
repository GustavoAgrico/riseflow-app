// Conversões de áudio PCM 16 bits little-endian mono.
// Telefone (Asterisk AudioSocket): 8 kHz. Gemini Live: entra 16 kHz, sai 24 kHz.

// 8 kHz → 16 kHz: interpolação linear (um ponto novo entre cada par).
function up8to16(buf) {
  const n = Math.floor(buf.length / 2)
  const out = Buffer.alloc(n * 4)
  for (let i = 0; i < n; i++) {
    const a = buf.readInt16LE(i * 2)
    const b = i + 1 < n ? buf.readInt16LE((i + 1) * 2) : a
    out.writeInt16LE(a, i * 4)
    out.writeInt16LE((a + b) >> 1, i * 4 + 2)
  }
  return out
}

// 24 kHz → 8 kHz: média de 3 amostras (filtro passa-baixa simples, evita chiado).
// `carry` guarda as amostras que sobraram para o próximo pedaço.
function down24to8(buf, carry = Buffer.alloc(0)) {
  const all = carry.length ? Buffer.concat([carry, buf]) : buf
  const n = Math.floor(all.length / 2)
  const groups = Math.floor(n / 3)
  const out = Buffer.alloc(groups * 2)
  for (let g = 0; g < groups; g++) {
    const o = g * 6
    out.writeInt16LE(Math.round((all.readInt16LE(o) + all.readInt16LE(o + 2) + all.readInt16LE(o + 4)) / 3), g * 2)
  }
  return { out, carry: all.subarray(groups * 6) }
}

// Volume médio (0–32767) de um pedaço: usado para saber se a pessoa falou.
function rms(buf) {
  const n = Math.floor(buf.length / 2)
  if (!n) return 0
  let sum = 0
  for (let i = 0; i < n; i++) { const v = buf.readInt16LE(i * 2); sum += v * v }
  return Math.sqrt(sum / n)
}

module.exports = { up8to16, down24to8, rms }
