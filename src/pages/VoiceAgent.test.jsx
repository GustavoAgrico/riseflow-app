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
  return Promise.resolve({ data: typeof h === 'function' ? h(body) : (h || {}) })
}
vi.mock('@services/api', () => ({
  default: { get: (u) => reply('GET', u), put: (u, b) => reply('PUT', u, b), post: (u, b) => reply('POST', u, b) },
}))
const emitted = []
vi.mock('@services/socket', () => ({ default: { on: vi.fn(), off: vi.fn(), emit: (...a) => emitted.push(a) } }))
vi.mock('@components/Layout/Layout', () => ({ Layout: ({ children }) => <div>{children}</div> }))
vi.mock('@context/AuthContext', () => ({ useAuth: () => ({ isDemoMode: false }) }))

import { VoiceAgent } from './VoiceAgent'

const CONFIG = {
  enabled: false, assistant_name: 'Ana', business_name: 'Clínica Bella', voice: 'Kore', pitch: '', questions: '', extra_info: '',
  auto_qualify: false, auto_confirm: false, auto_reactivate: false, reactivate_after_days: 90, call_days: '1-5', call_start: '09:00', call_end: '18:00',
  max_per_day: 30, max_minutes: 6, test_numbers: '', sip_host: null, sip_port: 5060, sip_user: null, sip_caller_id: null, sip_pass_set: false, sip_pass_hint: '',
}
const DATA = {
  config: CONFIG, telephony: { installed: false, registered: false, text: 'O servidor de telefonia ainda não foi instalado.' },
  schedulingReady: true, voices: { Kore: 'feminina, firme', Puck: 'masculina, animada' }, stats: { calls_7d: 3 },
  calls: [{ id: 'c1', purpose: 'confirmar', outcome: 'confirmado', client_name: 'Maria Souza', to_number: '+5511988887777', duration_secs: 52, status: 'done', summary: 'Confirmou.', created_at: '2026-12-11T12:00:00Z', transcript: [{ role: 'agent', message: 'Oi, Maria!' }] }],
}
const view = () => render(<MemoryRouter><VoiceAgent /></MemoryRouter>)

beforeEach(() => {
  calls.length = 0; emitted.length = 0
  routes = { 'GET /voice-agent': DATA, 'PUT /voice-agent': {} }
})

describe('Agente de Ligação', () => {
  it('liga a confirmação automática e salva', async () => {
    view()
    expect(await screen.findByDisplayValue('Clínica Bella')).toBeTruthy()
    fireEvent.click(screen.getByRole('switch', { name: 'Confirmar agendamentos da véspera' }))
    fireEvent.click(screen.getByText('Salvar'))
    await waitFor(() => expect(calls.find(c => c.method === 'PUT')?.body.auto_confirm).toBe(true))
  })

  it('telefonia: a senha só vai quando preenchida e nunca volta para a tela', async () => {
    view()
    fireEvent.click(await screen.findByText('Telefonia'))
    expect(screen.getByText('O servidor de telefonia ainda não foi instalado.', { selector: 'p' })).toBeTruthy()
    fireEvent.change(screen.getByPlaceholderText('sip.operadora.com.br'), { target: { value: 'sip.op.com.br' } })
    fireEvent.click(screen.getByText('Salvar telefonia'))
    await waitFor(() => expect(calls.find(c => c.method === 'PUT')).toBeTruthy())
    expect(calls.find(c => c.method === 'PUT').body).toMatchObject({ sip_host: 'sip.op.com.br' })
    expect('sip_pass' in calls.find(c => c.method === 'PUT').body).toBe(false)
  })

  it('histórico mostra resultado e transcrição', async () => {
    view()
    fireEvent.click(await screen.findByText('Ligações (1)'))
    expect(screen.getByText('Confirmou')).toBeTruthy()
    fireEvent.click(screen.getByText(/Maria Souza/))
    expect(screen.getByText('Oi, Maria!')).toBeTruthy()
    expect(screen.getByText('Ligar').closest('button').disabled).toBe(true) // sem número SIP conectado
  })

  it('celular de teste: mostra o login (senha oculta) e liga para o app', async () => {
    routes['GET /voice-agent'] = { ...DATA, telephony: { installed: true, registered: false, text: 'Número SIP não configurado.' }, phone: { user: 'rf_abc_fone', password: 'SenhaSecreta123', domain: '1.2.3.4', port: 5080, transport: 'UDP', registered: true } }
    view()
    fireEvent.click(await screen.findByText('Telefonia'))
    expect(screen.getByText('rf_abc_fone')).toBeTruthy()
    expect(screen.queryByText('SenhaSecreta123')).toBeNull()
    fireEvent.click(screen.getByText('Mostrar'))
    expect(screen.getByText('SenhaSecreta123')).toBeTruthy()
    fireEvent.click(screen.getByText('Ligar para o app'))
    await waitFor(() => expect(calls.find(c => c.url === '/voice-agent/test-call')?.body).toEqual({ purpose: 'qualificar', name: 'Maria' }))
  })

  it('sem a migração, explica o que rodar', async () => {
    routes['GET /voice-agent'] = Object.assign(new Error('x'), { response: { data: { missingMigration: true } } })
    view()
    expect(await screen.findByText(/voice_agent\.sql/)).toBeTruthy()
  })
})
