import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const { personOf, cleanProfile, cleanFavorites, safePath, FAV_MAX, AVATAR_MAX } = require('./me')

describe('perfil — quem é a pessoa', () => {
  it('membro vem do member_id do login; dono é "owner"', () => {
    expect(personOf({ sub: 'dono', member_id: 'abc' })).toBe('m:abc')
    expect(personOf({ sub: 'dono' })).toBe('owner')
  })
})

describe('perfil — campos', () => {
  it('limpa espaços, corta tamanho e ignora campos desconhecidos', () => {
    const r = cleanProfile({ display_name: '  Ana   Souza ', job_title: 'x'.repeat(200), user_id: 'outra', person: 'owner', phone: '(11) 9 9999-0000 ramal' })
    expect(r).toEqual({ display_name: 'Ana Souza', job_title: 'x'.repeat(80), phone: '(11) 9 9999-0000' })
  })

  it('campo ausente não mexe; vazio limpa', () => {
    expect(cleanProfile({})).toEqual({})
    expect(cleanProfile({ job_title: '', avatar: null, start_page: '' })).toEqual({ job_title: null, avatar: null, start_page: null })
  })

  it('foto só como imagem em base64 e pequena', () => {
    const ok = 'data:image/jpeg;base64,' + 'A'.repeat(100)
    expect(cleanProfile({ avatar: ok }).avatar).toBe(ok)
    expect(() => cleanProfile({ avatar: 'https://site.com/x.png' })).toThrow('Foto inválida')
    expect(() => cleanProfile({ avatar: 'data:image/svg+xml;base64,AAAA' })).toThrow('Foto inválida')
    expect(() => cleanProfile({ avatar: 'data:image/png;base64,' + 'A'.repeat(AVATAR_MAX) })).toThrow('grande demais')
  })

  it('página inicial precisa ser caminho interno', () => {
    expect(cleanProfile({ start_page: '/chat' }).start_page).toBe('/chat')
    expect(() => cleanProfile({ start_page: 'https://mal.com' })).toThrow('Página inicial inválida')
    expect(() => cleanProfile({ start_page: '//mal.com' })).toThrow('Página inicial inválida')
  })
})

describe('favoritos', () => {
  it('aceita só tipos e caminhos internos, sem repetidos', () => {
    const r = cleanFavorites([
      { type: 'page', id: '/chat', label: 'Chat', path: '/chat' },
      { type: 'client', id: 'c1', label: 'Ana', path: '/crm?abrir=c1' },
      { type: 'client', id: 'c1', label: 'Ana de novo', path: '/crm?abrir=c1' },
      { type: 'hack', id: 'x', path: '/x' },
      { type: 'page', id: 'js', label: 'x', path: 'javascript:alert(1)' },
      { type: 'page', id: 'ext', label: 'x', path: '//mal.com' },
      { type: 'company', id: 'e1', path: '/empresas?abrir=e1' },
    ])
    expect(r).toEqual([
      { type: 'page', id: '/chat', label: 'Chat', path: '/chat' },
      { type: 'client', id: 'c1', label: 'Ana', path: '/crm?abrir=c1' },
      { type: 'company', id: 'e1', label: 'e1', path: '/empresas?abrir=e1' },
    ])
  })

  it(`para em ${FAV_MAX} e recusa o que não é lista`, () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ type: 'client', id: `c${i}`, label: `C${i}`, path: `/crm?abrir=c${i}` }))
    expect(cleanFavorites(many)).toHaveLength(FAV_MAX)
    expect(() => cleanFavorites('x')).toThrow('inválida')
  })

  it('caminho seguro', () => {
    expect(safePath('/crm?abrir=a-b_c')).toBe('/crm?abrir=a-b_c')
    expect(safePath('/x"><script>')).toBeNull()
  })
})
