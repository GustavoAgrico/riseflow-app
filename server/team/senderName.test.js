import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const { stampRows, AUTOMATION } = require('./senderName')

describe('sender_name carimbado pelo servidor', () => {
  it('enviadas ganham o nome de quem está logado; recebidas não', () => {
    const rows = stampRows([
      { direction: 'outbound', content: 'oi' },
      { direction: 'sent', content: 'oi 2' },
      { direction: 'inbound', content: 'olá' },
    ], { name: 'Ana Souza', enabled: true })
    expect(rows.map(r => r.sender_name)).toEqual(['Ana Souza', 'Ana Souza', undefined])
  })

  it('o navegador não escolhe o nome: o que vier é trocado ou removido', () => {
    expect(stampRows({ direction: 'outbound', sender_name: 'Chefe' }, { name: 'Ana', enabled: true }).sender_name).toBe('Ana')
    expect('sender_name' in stampRows({ direction: 'inbound', sender_name: 'Chefe' }, { name: 'Ana', enabled: true })).toBe(false)
  })

  it('sem a coluna no banco, o campo nunca vai (o envio não quebra)', () => {
    const r = stampRows({ direction: 'outbound', sender_name: 'X', content: 'oi' }, { name: 'Ana', enabled: false })
    expect(r).toEqual({ direction: 'outbound', content: 'oi' })
  })

  it('corpo vazio passa direto e o rótulo das automáticas é fixo', () => {
    expect(stampRows(undefined, { name: 'Ana', enabled: true })).toBeUndefined()
    expect(AUTOMATION).toBe('Automação')
  })
})
