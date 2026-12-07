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
    patch: (url, body) => reply('PATCH', url, body),
  },
}))
vi.mock('@services/socket', () => ({ default: { on: vi.fn(), off: vi.fn() }, authenticateSocket: vi.fn() }))
vi.mock('@components/Layout/Layout', () => ({ Layout: ({ children }) => <div>{children}</div> }))
vi.mock('@context/AuthContext', () => ({ useAuth: () => ({ isDemoMode: false }) }))

import { LeadAgent } from './LeadAgent'

const PB = {
  id: 'clinica', name: 'Clínica / Odontologia', emoji: '🦷',
  criteria: [
    { key: 'procedimento', label: 'Procedimento', question: 'Qual tratamento?', weight: 40, required: true },
    { key: 'prazo', label: 'Quando quer vir', question: 'Qual dia?', weight: 30, required: true },
  ],
  followups: [{ after_hours: 24, text: 'Oi {nome}! {pergunta}' }],
  reengage: 'Oi {nome}, aqui é da {empresa}.',
}
const SUMMARY = {
  settings: { enabled: true, niche: 'clinica', mode: 'approve', business_name: 'Sorriso', min_score: 60, followups: null, reengage: null, reengage_enabled: true, reengage_after_days: 30, reengage_per_day: 15, max_per_hour: 20, hours_start: 8, hours_end: 20, weekdays: [1, 2, 3, 4, 5], weekly_goal: 10, alert_minutes: 30, auto_stage: true, extra_disqualify: '' },
  playbook: PB, playbooks: [{ id: 'padrao', name: 'Padrão', emoji: '🎯', criteria: [] }, PB], suggested: 'clinica',
  week: { qualified: 7, goal: 10, avgPrev4: 5 },
  weeks: Array.from({ length: 8 }, (_, i) => ({ start: `2026-10-${String(5 + i * 7).padStart(2, '0')}T03:00:00Z`, qualified: i })),
  followups: { sent: 20, replied: 5 }, reengage: { sent: 4, replied: 1 }, pending: 1,
  counts: { qualifying: 3, qualified: 9, cold: 2, disqualified: 1 }, open: true,
}
const ACTION = { id: 'a1', kind: 'followup', step: 0, contact_name: 'Ana', contact_phone: '5543999990001', message: 'Oi Ana! Qual dia?', created_at: new Date().toISOString() }

beforeEach(() => {
  calls.length = 0
  routes = {
    'GET /lead-agent/summary': SUMMARY,
    'GET /lead-agent/actions': [ACTION],
    'GET /lead-agent/leads?status=active': [{ id: 'l1', contact_name: 'Marina', contact_phone: '55', status: 'qualifying', score: 40, answers: { procedimento: { value: 'implante' } }, updated_at: new Date().toISOString(), paused: false }],
  }
})

const renderPage = () => render(<MemoryRouter><LeadAgent /></MemoryRouter>)

describe('Agente de Qualificação', () => {
  it('mostra a métrica da semana contra a meta e a comparação', async () => {
    renderPage()
    expect(await screen.findByText(/Leads qualificados esta semana/)).toBeInTheDocument()
    expect(screen.getByText('/ 10', { exact: false })).toBeInTheDocument()
    expect(screen.getByText(/Faltam 3 para a meta/)).toBeInTheDocument()
    expect(screen.getByText('+40%')).toBeInTheDocument()
    expect(screen.getByText(/5 responderam · 25%/)).toBeInTheDocument()
  })

  it('aprova o follow-up com o texto editado', async () => {
    routes['POST /lead-agent/actions/a1/approve'] = () => { routes['GET /lead-agent/actions'] = []; return { ok: true } }
    renderPage()
    const box = await screen.findByLabelText('Mensagem para Ana')
    fireEvent.change(box, { target: { value: 'Oi Ana, sábado serve?' } })
    fireEvent.click(screen.getByRole('button', { name: /Enviar/ }))
    await waitFor(() => expect(calls.find(c => c.url === '/lead-agent/actions/a1/approve')?.body).toEqual({ message: 'Oi Ana, sábado serve?' }))
    await waitFor(() => expect(screen.queryByLabelText('Mensagem para Ana')).not.toBeInTheDocument())
  })

  it('"Parar follow-ups" rejeita com stop', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /Parar follow-ups/ }))
    await waitFor(() => expect(calls.find(c => c.url === '/lead-agent/actions/a1/reject')?.body).toEqual({ stop: true }))
  })

  it('lista os leads com o que já responderam e marca como qualificado', async () => {
    routes['PATCH /lead-agent/leads/l1'] = (b) => ({ id: 'l1', contact_name: 'Marina', contact_phone: '55', score: 40, answers: {}, ...b })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Leads' }))
    expect(await screen.findByText(/Procedimento: implante/)).toBeInTheDocument()
    expect(screen.getByText(/Quando quer vir \*/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Qualificado$/ }))
    await waitFor(() => expect(calls.find(c => c.method === 'PATCH')?.body).toEqual({ status: 'qualified' }))
  })

  it('salva configurações sem gravar a sequência padrão como personalizada', async () => {
    routes['PUT /lead-agent/settings'] = {}
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Configurar' }))
    fireEvent.change(screen.getByLabelText('Meta semanal'), { target: { value: '15' } })
    fireEvent.click(screen.getByRole('button', { name: /Salvar configurações/ }))
    await waitFor(() => expect(calls.find(c => c.method === 'PUT')).toBeTruthy())
    const body = calls.find(c => c.method === 'PUT').body
    expect(body.weekly_goal).toBe('15')
    expect(body).not.toHaveProperty('followups')
    expect(body).not.toHaveProperty('reengage')
  })

  it('sem a migração mostra como ativar', async () => {
    routes['GET /lead-agent/summary'] = Object.assign(new Error('409'), { response: { data: { code: 'migration_missing' } } })
    renderPage()
    expect(await screen.findByText(/supabase\/lead_agent.sql/)).toBeInTheDocument()
  })
})
