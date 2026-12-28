import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const calls = []
let routes = {}
const reply = (method, url, body) => {
  calls.push({ method, url, body })
  const h = routes[`${method} ${url}`]
  if (h instanceof Error) return Promise.reject(h)
  if (!h) return Promise.resolve({ data: {} })
  return Promise.resolve({ data: typeof h === 'function' ? h(body) : h })
}
vi.mock('@services/api', () => ({
  default: {
    get: (url) => reply('GET', url),
    post: (url, body) => reply('POST', url, body),
    put: (url, body) => reply('PUT', url, body),
    delete: (url) => reply('DELETE', url),
  },
}))
vi.mock('@services/socket', () => ({ default: { on: vi.fn(), off: vi.fn() }, authenticateSocket: vi.fn() }))
vi.mock('@components/Layout/Layout', () => ({ Layout: ({ children }) => <div>{children}</div> }))
vi.mock('@context/AuthContext', () => ({ useAuth: () => ({ isDemoMode: false }) }))

import { CommentDm } from './CommentDm'

const T = { id: 't1', name: 'Reels clareamento', channel: 'instagram', keywords: ['QUERO'], match_mode: 'contains', media_id: null, dm_text: 'Oi {nome}! Link: https://x.co', public_reply: null, enabled: true, stats: { comments: 10, sent: 8, replied: 4, failed: 1, skipped: 1, replyRate: 50 } }
const SUMMARY = {
  days: 30,
  flowReady: true,
  channels: { instagram: { connected: true, pageName: 'Sorriso' }, facebook: { connected: false } },
  total: { comments: 10, sent: 8, replied: 4, failed: 1, skipped: 1, replyRate: 50 },
  triggers: [T],
  recent: [{ id: 'e1', channel: 'instagram', from_name: 'ana.souza', comment_text: 'QUERO', status: 'sent', created_at: new Date().toISOString(), replied_at: new Date().toISOString() }],
}

beforeEach(() => {
  calls.length = 0
  routes = {
    'GET /comment-dm/summary': SUMMARY,
    'GET /comment-dm/media?channel=instagram': [{ id: 'M1', caption: 'Post do clareamento', image: null }],
  }
})
const renderPage = () => render(<MemoryRouter><CommentDm /></MemoryRouter>)

describe('Comente e receba', () => {
  it('mostra o funil comentários → Directs → responderam e os canais', async () => {
    renderPage()
    expect(await screen.findByText('Comentários captados')).toBeInTheDocument()
    expect(screen.getByText(/50%/, { selector: 'b' })).toBeInTheDocument()
    expect(screen.getByText(/Instagram: conectado \(Sorriso\)/)).toBeInTheDocument()
    expect(screen.getByText(/Facebook: não conectado/)).toBeInTheDocument()
    expect(screen.getByText('Oi Ana! Link: https://x.co', { exact: false })).toBeTruthy()
    expect(screen.getByText('@ana.souza')).toBeInTheDocument()
  })

  it('cria gatilho para um post específico com a prévia da mensagem', async () => {
    routes['POST /comment-dm/triggers'] = { id: 't2' }
    renderPage()
    fireEvent.click((await screen.findAllByRole('button', { name: /Novo gatilho/ }))[0])
    fireEvent.change(screen.getByLabelText('Palavras-chave'), { target: { value: 'EU QUERO, cupom' } })
    fireEvent.change(screen.getByLabelText('Mensagem no Direct'), { target: { value: 'Oi {nome}, seu cupom: X10' } })
    expect(screen.getByText('Oi Ana, seu cupom: X10')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Escolher post' }))
    fireEvent.click(await screen.findByRole('button', { name: /Post do clareamento/ }))
    fireEvent.click(screen.getByRole('button', { name: /Salvar gatilho/ }))
    expect(screen.getByRole('alert')).toHaveTextContent(/Coloque o link/)
    expect(calls.find(c => c.method === 'POST')).toBeFalsy()
    fireEvent.change(screen.getByLabelText('Link'), { target: { value: 'https://x.co/guia' } })
    fireEvent.click(screen.getByRole('button', { name: /Salvar gatilho/ }))
    await waitFor(() => expect(calls.find(c => c.method === 'POST')).toBeTruthy())
    expect(calls.find(c => c.method === 'POST').body).toMatchObject({ keywords: 'EU QUERO, cupom', channel: 'instagram', media_id: 'M1', media_caption: 'Post do clareamento', dm_text: 'Oi {nome}, seu cupom: X10', name: 'Comente EU QUERO', flow: { open_button: 'Quero o link', link_url: 'https://x.co/guia', follow_on: false, ask_phone: false } })
  })

  it('modelo "Captar WhatsApp" mostra a conversa inteira e salva todos os passos', async () => {
    renderPage()
    fireEvent.click((await screen.findAllByRole('button', { name: /Novo gatilho/ }))[0])
    fireEvent.click(screen.getByRole('button', { name: 'Captar WhatsApp' }))
    expect(screen.getByText('se ainda não segue o perfil:')).toBeInTheDocument()
    expect(screen.getByText(/o WhatsApp entra na ficha do lead/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Link'), { target: { value: 'https://x.co' } })
    fireEvent.click(screen.getByRole('button', { name: /Salvar gatilho/ }))
    await waitFor(() => expect(calls.find(c => c.method === 'POST')).toBeTruthy())
    expect(calls.find(c => c.method === 'POST').body.flow).toMatchObject({ follow_on: true, ask_phone: true, link_url: 'https://x.co', follow_button: 'Já estou seguindo' })
  })

  it('banco sem os passos: avisa o SQL e salva como mensagem simples', async () => {
    routes['GET /comment-dm/summary'] = { ...SUMMARY, flowReady: false }
    renderPage()
    expect(await screen.findByText(/comment_dm_fluxo.sql/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Editar/ }))
    expect(screen.queryByLabelText('Primeira mensagem com botão')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Salvar gatilho/ }))
    await waitFor(() => expect(calls.find(c => c.method === 'PUT')).toBeTruthy())
    expect(calls.find(c => c.method === 'PUT').body.flow).toBeUndefined()
  })

  it('avisa quando a Meta ainda bloqueia e envia para quem já comentou só com confirmação', async () => {
    routes['GET /comment-dm/access'] = { state: 'blocked' }
    renderPage()
    expect(await screen.findByText(/só a primeira mensagem funciona/)).toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('button', { name: /Novo gatilho/ })[0])
    expect(screen.getByRole('note')).toHaveTextContent(/toca no botão e não recebe o resto/)
    fireEvent.click(screen.getByLabelText('Primeira mensagem com botão'))
    expect(screen.queryByRole('note')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
    fireEvent.click(screen.getByRole('button', { name: /Enviar para quem já comentou/ }))
    expect(calls.find(c => c.method === 'POST')).toBeFalsy()
    ask.mockReturnValue(true)
    fireEvent.click(screen.getByRole('button', { name: /Enviar para quem já comentou/ }))
    await waitFor(() => expect(calls.find(c => c.method === 'POST')).toMatchObject({ url: '/comment-dm/triggers/t1/past' }))
    ask.mockRestore()
  })

  it('liga/desliga o gatilho', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('switch', { name: /Gatilho Reels clareamento ligado/ }))
    await waitFor(() => expect(calls.find(c => c.method === 'PUT')).toMatchObject({ url: '/comment-dm/triggers/t1', body: { enabled: false } }))
  })

  it('sem a migração mostra como ativar', async () => {
    routes['GET /comment-dm/summary'] = Object.assign(new Error('409'), { response: { data: { code: 'migration_missing' } } })
    renderPage()
    expect(await screen.findByText(/supabase\/comment_dm.sql/)).toBeInTheDocument()
  })
})
