import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const A = 'aaaaaaaa-0000-4000-8000-00000000000a'
const B = 'bbbbbbbb-0000-4000-8000-00000000000b'
const BASE = 'https://proj.supabase.co'
const pub = (p) => `${BASE}/storage/v1/object/public/whatsapp-media/${p}`

describe('mídia privada do WhatsApp', () => {
  let media, asked
  const env = process.env.SUPABASE_URL
  beforeAll(() => {
    process.env.SUPABASE_URL = BASE
    asked = []
    const p = require.resolve('./supabaseClient')
    require.cache[p] = { id: p, filename: p, loaded: true, exports: { isConfigured: true, supabase: { storage: { from: () => ({
      createSignedUrls: async (paths, secs) => { asked.push(...paths); return { data: paths.map(x => ({ path: x, signedUrl: `${BASE}/sign/${x}?t=${secs}` })) } },
    }) } } } }
    delete require.cache[require.resolve('./media')]
    media = require('./media')
  })
  afterAll(() => { process.env.SUPABASE_URL = env; for (const r of ['./supabaseClient', './media']) delete require.cache[require.resolve(r)] })

  it('reconhece só arquivos do nosso bucket', () => {
    expect(media.mediaPath(pub(`${A}/x.jpg`))).toBe(`${A}/x.jpg`)
    expect(media.mediaPath(`${BASE}/storage/v1/object/public/outro/${A}/x.jpg`)).toBeNull()
    expect(media.mediaPath(`https://evil.com/storage/v1/object/public/whatsapp-media/${A}/x.jpg`)).toBeNull()
    expect(media.mediaPath(pub(`${A}/../${B}/x.jpg`))).toBe(`${B}/x.jpg`) // o .. some antes; o dono é conferido depois
    expect(media.mediaPath('https://scontent.cdninstagram.com/a.jpg')).toBeNull()
  })

  it('assina só os arquivos da própria conta', async () => {
    const ig = 'https://scontent.cdninstagram.com/a.jpg'
    const out = await media.signMany([pub(`${A}/1.jpg`), pub(`${B}/2.jpg`), ig, pub(`${A}%2F..%2F${B}/3.jpg`)], A)
    expect(out[pub(`${A}/1.jpg`)]).toContain(`/sign/${A}/1.jpg`)
    expect(out[pub(`${B}/2.jpg`)]).toBeNull()
    expect(out[ig]).toBe(ig)
    expect(asked).toEqual([`${A}/1.jpg`])
  })

  it('sem conta não assina nada', async () => {
    expect(await media.signMedia(pub(`${A}/1.jpg`), undefined)).toBeNull()
  })
})
