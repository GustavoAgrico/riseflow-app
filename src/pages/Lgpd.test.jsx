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
vi.mock('@services/api', () => {
  const api = {
    get: (url) => reply('GET', url),
    post: (url, body) => reply('POST', url, body),
    put: (url, body) => reply('PUT', url, body),
    delete: (url) => reply('DELETE', url),
  }
  return { default: api, api }
})
vi.mock('@components/Layout/Layout', () => ({ Layout: ({ children }) => <div>{children}</div> }))
vi.mock('@context/AuthContext', () => ({ useAuth: () => ({ isDemoMode: false }) }))

import { Lgpd } from './Lgpd'
import { ConsentPanel } from '@components/CRM/Consent'

const SUMMARY = {
  settings: { optout_footer: true, footer_text: null, confirm_optout: true, confirm_text: null, strict_campaigns: false },
  counts: { granted: 12, revoked: 3 },
  recent: [{ id: 'r1', kind: 'phone', contact_key: '5543999112233', status: 'revoked', basis: 'consentimento', source: 'mensagem', evidence: 'Mensagem do contato: "sair"', actor: 'contato', created_at: new Date().toISOString() }],
}

beforeEach(() => {
  calls.length = 0
  routes = { 'GET /lgpd/summary': SUMMARY }
})
const renderPage = () => render(<MemoryRouter><Lgpd /></MemoryRouter>)

describe('Privacidade (LGPD)', () => {
  it('mostra contadores, modo das campanhas e o histórico', async () => {
    renderPage()
    expect(await screen.findByText('Pediram para não receber')).toBeInTheDocument()
    expect(screen.getByText('Todos, menos quem saiu')).toBeInTheDocument()
    expect(screen.getByText('+55 (43) 99911-2233')).toBeInTheDocument()
    expect(screen.getByText(/Mensagem do contato: "sair"/)).toBeInTheDocument()
  })

  it('liga o modo estrito e salva as regras', async () => {
    routes['PUT /lgpd/settings'] = (b) => ({ ...SUMMARY.settings, ...b })
    renderPage()
    fireEvent.click(await screen.findByRole('switch', { name: 'Modo estrito' }))
    fireEvent.click(screen.getByRole('button', { name: /Salvar regras/ }))
    await waitFor(() => expect(calls.find(c => c.method === 'PUT')).toMatchObject({ url: '/lgpd/settings', body: { strict_campaigns: true, optout_footer: true, confirm_optout: true } }))
    expect(await screen.findByText('Só quem autorizou')).toBeInTheDocument()
  })

  it('pedido do titular busca por telefone ou e-mail', async () => {
    routes['GET /lgpd/titular?email=ana%40x.com'] = { clients: [], messages: [], consents: [] }
    renderPage()
    fireEvent.change(await screen.findByLabelText('Telefone ou e-mail do titular'), { target: { value: 'ana@x.com' } })
    fireEvent.click(screen.getByRole('button', { name: /Gerar arquivo/ }))
    expect(await screen.findByText('Nenhum dado encontrado para este contato.')).toBeInTheDocument()
  })

  it('sem a migração mostra como ativar', async () => {
    routes['GET /lgpd/summary'] = Object.assign(new Error('409'), { response: { data: { code: 'migration_missing' } } })
    renderPage()
    expect(await screen.findByText(/supabase\/lgpd_consent.sql/)).toBeInTheDocument()
  })
})

describe('Consentimento na ficha do cliente', () => {
  it('mostra a situação e registra uma autorização com base legal e evidência', async () => {
    routes['GET /lgpd/clients/c1'] = { status: null, current: null, history: [], hasKeys: true }
    routes['POST /lgpd/record'] = { status: 'granted', current: { basis: 'contrato', source: 'manual' }, history: [{ id: 'h1', status: 'granted', basis: 'contrato', source: 'manual', evidence: 'Contrato nº 9', actor: 'eu@x.com', created_at: new Date().toISOString() }], hasKeys: true }
    render(<ConsentPanel clientId="c1" />)
    expect(await screen.findByText('Sem registro de consentimento')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Registrar' }))
    fireEvent.change(screen.getByLabelText('Base legal'), { target: { value: 'contrato' } })
    fireEvent.change(screen.getByLabelText('Evidência'), { target: { value: 'Contrato nº 9' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar registro' }))
    await waitFor(() => expect(calls.find(c => c.method === 'POST')?.body).toEqual({ clientId: 'c1', status: 'granted', basis: 'contrato', evidence: 'Contrato nº 9' }))
    expect(await screen.findByText('Autorizou receber mensagens')).toBeInTheDocument()
    expect(screen.getByText(/Contrato nº 9 · por eu@x.com/)).toBeInTheDocument()
  })
})
