import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createRequire } from 'module'
const require = createRequire(import.meta.url)
const H = require('./health')
beforeEach(() => { H._reset(); vi.spyOn(console, 'warn').mockImplementation(() => {}) })
const ok = async () => {}

describe('saúde do sistema', () => {
  it('tudo respondendo', async () => {
    expect(await H.check({ use: { banco: ok, whatsapp: ok } })).toEqual({ ok: true, banco: true, whatsapp: true })
  })
  it('banco fora ou travado derruba o resultado, sem expor o erro', async () => {
    expect(await H.check({ use: { banco: async () => { throw new Error('segredo') }, whatsapp: ok } })).toEqual({ ok: false, banco: false, whatsapp: true })
    H._reset()
    expect((await H.check({ use: { banco: () => new Promise(() => {}), whatsapp: ok }, ms: 10 })).banco).toBe(false)
  })
  it('não consulta de novo antes de 20 s', async () => {
    let n = 0; const use = { banco: async () => { n++ } }
    await H.check({ use, now: 1000 }); await H.check({ use, now: 15_000 }); expect(n).toBe(1)
    await H.check({ use, now: 30_000 }); expect(n).toBe(2)
  })
})
