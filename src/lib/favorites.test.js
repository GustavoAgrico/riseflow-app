import { describe, it, expect } from 'vitest'
import { toggleFav, moveFav, isFav, pageFav, clientFav, companyFav, favIcon, visibleFavs, FAV_MAX } from './favorites'
import { buildSections } from './commandSearch'

describe('favoritos (regras puras)', () => {
  it('liga e desliga pelo tipo + id', () => {
    const a = toggleFav([], pageFav({ path: '/chat', label: 'Chat' }))
    expect(a).toEqual([{ type: 'page', id: '/chat', label: 'Chat', path: '/chat' }])
    expect(isFav(a, 'page', '/chat')).toBe(true)
    const b = toggleFav(a, clientFav({ id: 7, name: 'Ana' }))
    expect(b[1]).toEqual({ type: 'client', id: '7', label: 'Ana', path: '/crm?abrir=7' })
    expect(toggleFav(b, { type: 'page', id: '/chat' })).toHaveLength(1)
  })

  it('não passa do limite e reordena', () => {
    const full = Array.from({ length: FAV_MAX }, (_, i) => ({ type: 'client', id: String(i), label: `${i}`, path: `/crm?abrir=${i}` }))
    expect(toggleFav(full, companyFav({ id: 'x', name: 'X' }))).toBe(full)
    const l = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
    expect(moveFav(l, 0, 1).map(x => x.id)).toEqual(['b', 'a', 'c'])
    expect(moveFav(l, 0, -1)).toBe(l)
  })

  it('ícone da página vem do menu; páginas sem acesso somem', () => {
    const nav = [{ path: '/chat', icon: 'MessageSquare' }]
    expect(favIcon({ type: 'page', path: '/chat' }, nav)).toBe('MessageSquare')
    expect(favIcon({ type: 'company' }, nav)).toBe('Building2')
    const favs = [{ type: 'page', path: '/billing' }, { type: 'client', path: '/crm?abrir=1' }]
    expect(visibleFavs(favs, (p) => p !== '/billing')).toEqual([favs[1]])
  })

  it('Ctrl+K mostra favoritos primeiro e filtra pela busca', () => {
    const favorites = [{ kind: 'favorite', id: 'fav:1', label: 'Clínica Sorriso', hint: 'Cliente', path: '/crm?abrir=1' }, { kind: 'favorite', id: 'fav:2', label: 'Chat', hint: 'Página', path: '/chat' }]
    const empty = buildSections({ query: '', mode: 'search', pages: [], creates: [], contacts: [], favorites })
    expect(empty[0]).toMatchObject({ id: 'favorites', title: 'Favoritos' })
    expect(empty[0].items).toHaveLength(2)
    const q = buildSections({ query: 'sorriso', mode: 'search', pages: [], creates: [], contacts: [], favorites })
    expect(q[0].items.map(i => i.label)).toEqual(['Clínica Sorriso'])
  })
})
