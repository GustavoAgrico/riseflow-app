import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

let status = {}
const posts = []
let callbackFail = null
vi.mock('@services/api', () => ({
  default: {
    get: () => Promise.resolve({ data: status }),
    post: (u, body) => {
      posts.push([u, body])
      if (u === '/google/connect') return Promise.resolve({ data: { url: 'https://accounts.google.com/o/oauth2/v2/auth?x=1' } })
      if (u === '/google/callback') return callbackFail ? Promise.reject(callbackFail) : Promise.resolve({ data: { ok: true, email: 'eu@gmail.com' } })
      return Promise.resolve({ data: { ok: true } })
    },
  },
}))
vi.mock('@components/Layout/Layout', () => ({ Layout: ({ children }) => <div>{children}</div> }))
vi.mock('@context/AuthContext', () => ({ useAuth: () => ({ isDemoMode: false }) }))

import { GoogleCalendarCard } from './GoogleCalendarCard'
import { GoogleCalendarReturn } from '@pages/GoogleCalendarReturn'

beforeEach(() => { posts.length = 0; callbackFail = null })

describe('Google Agenda', () => {
  it('desconectado: botão abre a autorização do Google', async () => {
    status = { configured: true, connected: false }
    const assign = vi.fn()
    Object.defineProperty(window, 'location', { value: { ...window.location, assign }, writable: true })
    render(<GoogleCalendarCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Conectar Google Agenda' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/v2/auth?x=1'))
  })
  it('conectado: mostra a conta e a última sincronização', async () => {
    status = { configured: true, connected: true, email: 'eu@gmail.com', lastSync: new Date().toISOString(), synced: 3 }
    render(<GoogleCalendarCard />)
    expect(await screen.findByText('eu@gmail.com')).toBeTruthy()
    expect(screen.getByText(/3 evento\(s\) enviados/)).toBeTruthy()
    expect(screen.getByRole('button', { name: /Desconectar/ })).toBeTruthy()
  })
  it('sem credencial no servidor: avisa e não mostra o botão', async () => {
    status = { configured: false, connected: false }
    render(<GoogleCalendarCard />)
    expect(await screen.findByText(/GOOGLE_CLIENT_ID/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Conectar Google Agenda' })).toBeNull()
  })
  it('retorno do Google: envia o código e confirma', async () => {
    render(<MemoryRouter initialEntries={['/google-agenda/retorno?code=abc&state=st']}><GoogleCalendarReturn /></MemoryRouter>)
    expect(await screen.findByText(/Google Agenda conectado \(eu@gmail.com\)/)).toBeTruthy()
    expect(posts).toEqual([['/google/callback', { code: 'abc', state: 'st' }]])
  })
  it('retorno com erro: mostra a mensagem', async () => {
    callbackFail = { response: { data: { error: 'Link de autorização expirado.' } } }
    render(<MemoryRouter initialEntries={['/google-agenda/retorno?code=abc&state=st']}><GoogleCalendarReturn /></MemoryRouter>)
    expect(await screen.findByText(/Link de autorização expirado/)).toBeTruthy()
  })
})
