import { describe, it, expect } from 'vitest'
import { opusSamples, webmToOgg } from './webmToOgg'

const el = (id, body, unknown) => [...id, ...(unknown ? [0x01, 255, 255, 255, 255, 255, 255, 255] : [0x40 | (body.length >> 8), body.length & 255]), ...body]
const head = [...new TextEncoder().encode('OpusHead'), 1, 1, 0x38, 0x01, 0x80, 0xBB, 0, 0, 0, 0, 0]
const pkt = (n, fill = 7) => [0x78, ...Array(n - 1).fill(fill)] // 20 ms, mono
const block = (p) => el([0xA3], [0x81, 0, 0, 0x80, ...p])
const webm = (packets) => new Uint8Array([
  ...el([0x1A, 0x45, 0xDF, 0xA3], [0x42, 0x86, 0x81, 1]),
  ...el([0x18, 0x53, 0x80, 0x67], [], true), // gravação ao vivo: tamanho desconhecido
  ...el([0x16, 0x54, 0xAE, 0x6B], el([0xAE], [...el([0xD7], [1]), ...el([0x63, 0xA2], head)])),
  ...el([0x1F, 0x43, 0xB6, 0x75], [], true), ...el([0xE7], [0]), ...packets.flatMap(block),
])
const bytes = (blob) => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(new Uint8Array(r.result)); r.readAsArrayBuffer(blob) })
function pages(b) {
  const out = []
  for (let p = 0; p < b.length;) {
    expect(String.fromCharCode(...b.subarray(p, p + 4))).toBe('OggS')
    const lace = b.subarray(p + 27, p + 27 + b[p + 26]), size = lace.reduce((a, x) => a + x, 0), start = p + 27 + b[p + 26]
    out.push({ flags: b[p + 5], granule: new DataView(b.buffer, p + 6, 4).getUint32(0, true), body: b.subarray(start, start + size) })
    p = start + size
  }
  return out
}

describe('áudio gravado no Chrome vira áudio do WhatsApp', () => {
  it('mantém todos os pacotes, na ordem, com o tempo certo', async () => {
    const src = [pkt(80), pkt(255), pkt(300, 9), ...Array.from({ length: 60 }, () => pkt(60))]
    const blob = webmToOgg(webm(src).buffer)
    expect(blob.type).toBe('audio/ogg')
    const p = pages(await bytes(blob))
    expect(p[0].flags).toBe(2)
    expect([...p[0].body]).toEqual(head)
    expect(String.fromCharCode(...p[1].body.subarray(0, 8))).toBe('OpusTags')
    expect(p.at(-1).flags).toBe(4)
    expect(p.at(-1).granule).toBe(312 + 63 * 960)
    expect(p.slice(2).flatMap((x) => [...x.body])).toEqual(src.flat())
  })
  it('duração por pacote e arquivo inválido', () => {
    expect([0x78, 0x79, 0x18].map((t) => opusSamples([t]))).toEqual([480 * 2, 960 * 2, 2880])
    expect(() => webmToOgg(new Uint8Array([1, 2, 3]).buffer)).toThrow(/preparar o áudio/)
  })
})
