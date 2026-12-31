// O Chrome grava voz em WebM/Opus e o WhatsApp só toca Ogg/Opus. O som é o mesmo (Opus): aqui só
// se troca a "caixa" do arquivo, sem recodificar e sem perder qualidade.

const INSIDE = new Set([0x18538067, 0x1654AE6B, 0xAE, 0x1F43B675, 0xA0]) // Segment, Tracks, TrackEntry, Cluster, BlockGroup
const CODEC_PRIVATE = 0x63A2, SIMPLE_BLOCK = 0xA3, BLOCK = 0xA1

function readWebm(b) {
  const packets = []
  let head = null, p = 0
  while (p < b.length) {
    let len = 1
    while (len <= 4 && !(b[p] & (0x80 >> (len - 1)))) len++
    if (len > 4) break
    let id = 0
    for (let i = 0; i < len; i++) id = id * 256 + b[p + i]
    p += len
    let n = 1
    while (n <= 8 && !(b[p] & (0x80 >> (n - 1)))) n++
    if (n > 8 || p + n > b.length) break
    let size = b[p] & (0xFF >> n), unknown = size === (0xFF >> n)
    for (let i = 1; i < n; i++) { size = size * 256 + b[p + i]; unknown = unknown && b[p + i] === 0xFF }
    p += n
    if (INSIDE.has(id)) continue // entra no bloco; o tamanho pode ser "desconhecido" na gravação ao vivo
    if (unknown) break
    const body = b.subarray(p, p + size)
    if (id === CODEC_PRIVATE) head = body
    // Bloco: trilha (1 byte), tempo (2), opções (1) e o som.
    if ((id === SIMPLE_BLOCK || id === BLOCK) && body.length > 4) packets.push(body.subarray(4))
    p += size
  }
  return { head, packets }
}

// Quantas amostras (a 48 kHz) há num pacote Opus: RFC 6716, seção 3.1.
export function opusSamples(pkt) {
  const cfg = pkt[0] >> 3, code = pkt[0] & 3
  const frame = cfg < 12 ? [480, 960, 1920, 2880][cfg & 3] : cfg < 16 ? [480, 960][cfg & 1] : [120, 240, 480, 960][cfg & 3]
  return frame * (code === 0 ? 1 : code < 3 ? 2 : (pkt[1] || 1) & 63)
}

const CRC = new Uint32Array(256)
for (let i = 0; i < 256; i++) { let r = i << 24; for (let j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04C11DB7 : r << 1; CRC[i] = r >>> 0 }

function page(packets, { granule, serial, seq, flags }) {
  const lacing = packets.flatMap((k) => [...Array(Math.floor(k.length / 255)).fill(255), k.length % 255])
  const out = new Uint8Array(27 + lacing.length + packets.reduce((a, k) => a + k.length, 0)), v = new DataView(out.buffer)
  out.set([0x4F, 0x67, 0x67, 0x53, 0, flags]) // "OggS"
  v.setUint32(6, granule >>> 0, true); v.setUint32(10, Math.floor(granule / 2 ** 32), true)
  v.setUint32(14, serial, true); v.setUint32(18, seq, true)
  out[26] = lacing.length; out.set(lacing, 27)
  let at = 27 + lacing.length
  for (const k of packets) { out.set(k, at); at += k.length }
  let crc = 0
  for (const byte of out) crc = ((crc << 8) ^ CRC[((crc >>> 24) ^ byte) & 255]) >>> 0
  v.setUint32(22, crc, true)
  return out
}

export function webmToOgg(input) {
  const { head, packets } = readWebm(new Uint8Array(input))
  if (!packets.length || !head || String.fromCharCode(...head.subarray(0, 8)) !== 'OpusHead') throw new Error('Não foi possível preparar o áudio gravado.')
  const skip = head[10] | (head[11] << 8), serial = 0x52465631
  const tags = new Uint8Array(8 + 4 + 8 + 4), tv = new DataView(tags.buffer)
  tags.set(new TextEncoder().encode('OpusTags')); tv.setUint32(8, 8, true); tags.set(new TextEncoder().encode('RiseFlow'), 12)
  const pages = [page([head], { granule: 0, serial, seq: 0, flags: 2 }), page([tags], { granule: 0, serial, seq: 1, flags: 0 })]
  let granule = skip, group = [], lace = 0
  const flush = (last) => { pages.push(page(group, { granule, serial, seq: pages.length, flags: last ? 4 : 0 })); group = []; lace = 0 }
  packets.forEach((k, i) => {
    const need = Math.floor(k.length / 255) + 1
    if (group.length && (lace + need > 255 || group.length >= 50)) flush(false)
    group.push(k); lace += need; granule += opusSamples(k)
    if (i === packets.length - 1) flush(true)
  })
  return new Blob(pages, { type: 'audio/ogg' })
}

// Formato de gravação deste navegador: Ogg direto (Firefox), WebM (Chrome e Edge) ou MP4 (Safari antigo).
export const recorderType = () => ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/mp4'].find((t) => globalThis.MediaRecorder?.isTypeSupported?.(t)) || ''

// Gravação pronta para o WhatsApp.
export async function toVoice(blob) {
  return /webm/.test(blob.type) ? webmToOgg(await blob.arrayBuffer()) : new Blob([blob], { type: blob.type.split(';')[0] })
}
