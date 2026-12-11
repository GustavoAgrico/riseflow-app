import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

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
    get: (url) => reply('GET', url), post: (url, body) => reply('POST', url, body), put: (url, body) => reply('PUT', url, body),
    patch: (url, body) => reply('PATCH', url, body), delete: (url) => reply('DELETE', url),
  },
}))
vi.mock('@components/Layout/Layout', () => ({ Layout: ({ children }) => <div>{children}</div> }))
vi.mock('@context/AuthContext', () => ({ useAuth: () => ({ isDemoMode: false }) }))

import { SchedulingAgent } from './SchedulingAgent'

const CONFIG = {
  enabled: false, business_name: 'Clínica Bella', assistant_name: 'Ana', business_kind: 'estetica',
  services: [{ name: 'Limpeza de pele', duration: 60, price: 'R$ 180', notes: '' }],
  hours: { 1: ['09:00', '19:00'] }, closed_dates: [], buffer_min: 15, step_min: 30, min_notice_hours: 2, days_ahead: 30,
  address: 'Rua A, 1', maps_url: '', extra_info: '', handoff_extra: '', reminder_enabled: true, reminder_hour: 10, reminder_text: '', max_replies: 40,
}
const UPCOMING = [{ id: 'm1', date: '2026-12-15', time: '10:00', service: 'Limpeza de pele', client_name: 'Maria Souza', contact_phone: '5511988887777', status: 'agendado', source: 'agente' }]

beforeEach(() => {
  calls.length = 0
  routes = {
    'GET /scheduling-agent': { config: CONFIG, upcoming: UPCOMING, stats: { booked_7d: 3 }, defaultReminder: 'Oi, {nome}!' },
    'PUT /scheduling-agent': (body) => ({ config: body }),
    'POST /scheduling-agent/test': { replies: ['Tenho terça às 10:00 ou quarta às 15:00.'], actions: [{ tool: 'ver_horarios_livres' }] },
    'PATCH /scheduling-agent/appointments/m1': { id: 'm1', status: 'confirmado' },
  }
})

describe('Agente de Agendamento', () => {
  it('mostra a configuração, adiciona serviço e salva', async () => {
    render(<SchedulingAgent />)
    expect(await screen.findByDisplayValue('Clínica Bella')).toBeTruthy()
    expect(screen.getByText('marcados em 7 dias')).toBeTruthy()
    fireEvent.click(screen.getByText('Adicionar serviço'))
    fireEvent.change(screen.getByLabelText('Nome do serviço 2'), { target: { value: 'Peeling' } })
    fireEvent.click(screen.getByText('Salvar configuração'))
    await waitFor(() => expect(calls.find(c => c.method === 'PUT')).toBeTruthy())
    expect(calls.find(c => c.method === 'PUT').body.services.map(s => s.name)).toEqual(['Limpeza de pele', 'Peeling'])
  })

  it('liga o agente pelo interruptor', async () => {
    render(<SchedulingAgent />)
    fireEvent.click(await screen.findByRole('switch', { name: 'Agente ligado' }))
    await waitFor(() => expect(calls.find(c => c.method === 'PUT')?.body.enabled).toBe(true))
  })

  it('conversa de teste mostra a resposta e o que o agente fez', async () => {
    render(<SchedulingAgent />)
    fireEvent.click(await screen.findByText('Testar'))
    fireEvent.change(screen.getByLabelText('Mensagem de teste'), { target: { value: 'quero marcar limpeza' } })
    fireEvent.click(screen.getByText('Enviar'))
    expect(await screen.findByText('Tenho terça às 10:00 ou quarta às 15:00.')).toBeTruthy()
    expect(screen.getByText(/consultou a agenda/)).toBeTruthy()
  })

  it('agenda: confirma presença', async () => {
    render(<SchedulingAgent />)
    fireEvent.click(await screen.findByText('Agenda (1)'))
    fireEvent.click(screen.getByLabelText('Confirmar Maria Souza'))
    await waitFor(() => expect(calls.find(c => c.method === 'PATCH')?.body).toEqual({ status: 'confirmado' }))
    expect(await screen.findByText('Confirmado')).toBeTruthy()
  })

  it('sem a migração, explica o que rodar', async () => {
    routes['GET /scheduling-agent'] = Object.assign(new Error('x'), { response: { data: { missingMigration: true } } })
    render(<SchedulingAgent />)
    expect(await screen.findByText(/scheduling_agent\.sql/)).toBeTruthy()
  })
})
