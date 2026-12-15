import { describe, it, expect } from 'vitest'
import { channelOf, channelTabs } from './channels'

describe('canais do Chat', () => {
  it('reconhece a plataforma pelo contato', () => {
    expect(channelOf('5511900000001')).toBe('whatsapp')
    expect(channelOf('ig17841400000000000')).toBe('instagram')
    expect(channelOf('fb624000')).toBe('facebook')
    expect(channelOf('tg-100200')).toBe('telegram')
    expect(channelOf(null)).toBe('whatsapp')
  })
  it('mostra só plataformas conectadas ou com conversa, com contagem', () => {
    const tabs = channelTabs([{ phone: '5511', unread: 2 }, { phone: '5512', unread: 0 }, { phone: 'tg9', unread: 1 }], ['whatsapp', 'instagram'])
    expect(tabs.map(t => [t.id, t.total, t.unread])).toEqual([['all', 3, 2], ['whatsapp', 2, 1], ['instagram', 0, 0], ['telegram', 1, 1]])
  })
})
