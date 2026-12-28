import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

let status, fail
const posts = []
vi.mock('@services/api', () => ({
  default: {
    get: () => Promise.resolve({ data: status }),
    post: (u, body) => {
      posts.push([u, body])
      if (u === '/instagram-login/connect') return Promise.resolve({ data: { url: 'https://www.instagram.com/oauth/authorize?x=1' } })
      return fail ? Promise.reject(fail) : Promise.resolve({ data: { username: 'gugahagrico' } })
    },
  },
}))
vi.mock('@components/Layout/Layout', () => ({ Layout: ({ children }) => <div>{children}</div> }))
import { InstagramLoginCard } from './InstagramLoginCard'
import { InstagramLoginReturn } from '@pages/InstagramLoginReturn'

beforeEach(() => { posts.length = 0; fail = null })
const back = (q) => render(<MemoryRouter initialEntries={[`/instagram/retorno?${q}`]}><InstagramLoginReturn /></MemoryRouter>)

describe('Login do Instagram', () => {
  it('conta não liberada: não mostra nada', async () => {
    status = { configured: false, connected: false }
    const { container } = render(<InstagramLoginCard />)
    await Promise.resolve()
    expect(container).toBeEmptyDOMElement()
  })
  it('conecta abrindo o Instagram', async () => {
    status = { configured: true, connected: false }
    const assign = vi.fn()
    Object.defineProperty(window, 'location', { value: { ...window.location, assign }, writable: true })
    render(<InstagramLoginCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Conectar com o Instagram' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://www.instagram.com/oauth/authorize?x=1'))
  })
  it('conectado: mostra a conta e o problema de renovação', async () => {
    status = { configured: true, connected: true, username: 'gugahagrico', expiresAt: '2027-02-20T12:00:00Z', notifiedAt: null, error: 'Não consegui renovar' }
    render(<InstagramLoginCard />)
    expect(await screen.findByText('@gugahagrico')).toBeInTheDocument()
    expect(screen.getByText(/20\/02\/2027/)).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Não consegui renovar')
    expect(screen.getByRole('button', { name: 'Conectar de novo' })).toBeInTheDocument()
  })
  it('retorno: envia o código, confirma, e mostra cancelamento e erro', async () => {
    const a = back('code=abc&state=st')
    expect(await screen.findByText(/Instagram conectado \(@gugahagrico\)/)).toBeInTheDocument()
    expect(posts).toEqual([['/instagram-login/callback', { code: 'abc', state: 'st' }]])
    a.unmount()
    const b = back('error=access_denied')
    expect(await screen.findByText(/Você cancelou/)).toBeInTheDocument()
    b.unmount()
    fail = { response: { data: { error: 'A autorização expirou.' } } }
    back('code=abc&state=st')
    expect(await screen.findByText(/A autorização expirou/)).toBeInTheDocument()
  })
})
