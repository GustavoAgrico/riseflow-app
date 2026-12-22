import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)

// Conta sem chave própria usa as grátis da plataforma, com teto diário por conta.
describe('IA da plataforma para conta sem chave', () => {
  const env = { ...process.env }
  let K
  beforeAll(() => {
    process.env.GROQ_API_KEY = 'gsk_teste_plataforma_0000000000000000'
    process.env.PLATFORM_AI_DAILY_LIMIT = '2'
    delete process.env.PLATFORM_AI_FROM_USER
    delete require.cache[require.resolve('./aiKeys')]
    K = require('./aiKeys')
  })
  afterAll(() => { process.env = env; delete require.cache[require.resolve('./aiKeys')] })

  it('empresta só a chave grátis e conta o uso', async () => {
    const k = await K.getEffectiveKeys('conta-a')
    expect(k.platform).toBe(true)
    expect(k.groq_key).toMatch(/^gsk_/)
    expect(k.anthropic_key ?? null).toBeNull()
    expect(k.openai_key ?? null).toBeNull()
    expect(K.platformUsage('conta-a')).toEqual({ used: 1, limit: 2 })
  })

  it('para no limite do dia, sem afetar outra conta', async () => {
    await K.getEffectiveKeys('conta-a')
    const k = await K.getEffectiveKeys('conta-a')
    expect(k.platformLimited).toBe(true)
    expect(k.groq_key ?? null).toBeNull()
    expect((await K.getEffectiveKeys('conta-b')).platform).toBe(true)
  })

  it('sem usuário não empresta nada', async () => {
    expect((await K.getEffectiveKeys(null)).platform).toBeUndefined()
  })
})
