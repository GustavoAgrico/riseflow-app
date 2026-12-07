import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const pad = (n) => String(n).padStart(2, '0')
const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const today = new Date()
const plus = (n) => key(new Date(today.getFullYear(), today.getMonth(), today.getDate() + n))

const { api, state } = vi.hoisted(() => {
  const state = { calls: [], events: [], failPatch: false }
  const api = {
    get: vi.fn(async (url) => { state.calls.push(['GET', url]); return { data: url === '/meetings/agenda-events' ? state.events : [] } }),
    post: vi.fn(async (url, body) => { state.calls.push(['POST', url, body]); return { data: {} } }),
    patch: vi.fn(async (url, body) => { state.calls.push(['PATCH', url, body]); if (state.failPatch) throw Object.assign(new Error('x'), { response: { data: { error: 'Sem permissão' } } }); return { data: {} } }),
    delete: vi.fn(async () => ({ data: {} })),
  }
  return { api, state }
})
vi.mock('@services/api', () => ({ default: api, api, API_ORIGIN: '' }))
vi.mock('@components/Layout/Layout', () => ({ Layout: ({ children, title }) => <div><h1>{title}</h1>{children}</div> }))
let auth
vi.mock('@context/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('@context/AppContext', () => ({ useApp: () => ({ addNotification: vi.fn() }) }))
vi.mock('@hooks/usePushNotifications', () => ({ usePushNotifications: () => ({ supported: false, subscribed: false, permission: 'default' }) }))
vi.mock('@hooks/useIsMobile', () => ({ useIsMobile: () => false }))
import { Agenda } from './Agenda'

const wrap = (path = '/agenda') => render(<MemoryRouter initialEntries={[path]}><Agenda /></MemoryRouter>)
const dt = () => { const data = {}; return { setData: (k, v) => { data[k] = v }, getData: (k) => data[k] || '', effectAllowed: '', dropEffect: '' } }

beforeEach(() => {
  state.calls.length = 0
  state.failPatch = false
  state.events = [
    { id: 'm10', type: 'meeting', title: 'Reunião Ana', date: plus(0), time: '10:00', duration: 60 },
    { id: 't20', type: 'task', title: 'Ligar Carlos', date: plus(0), time: null },
    { id: 's30', type: 'schedule', title: 'Mensagem agendada', date: plus(0), time: '09:00' },
  ]
  auth = { ownerUserId: 'u1', isDemoMode: false }
})

describe('Agenda — semana e remarcar', () => {
  it('troca para semana e mostra o rótulo da semana e a grade', async () => {
    wrap()
    await screen.findAllByText('Reunião Ana')
    fireEvent.click(screen.getByRole('button', { name: 'Semana' }))
    expect(screen.getByRole('grid', { name: 'Agenda da semana' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Próxima semana' })).toBeInTheDocument()
  })

  it('remarca reunião pelo painel do dia, salva e permite desfazer', async () => {
    wrap()
    await screen.findAllByText('Reunião Ana')
    fireEvent.click(screen.getByRole('button', { name: 'Hoje' }))
    fireEvent.click(screen.getAllByRole('button', { name: /Remarcar/ })[0])
    fireEvent.change(screen.getByLabelText('Nova data'), { target: { value: plus(2) } })
    fireEvent.change(screen.getByLabelText('Novo horário'), { target: { value: '15:30' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Salvar' })) })
    expect(state.calls.find((c) => c[0] === 'PATCH')).toEqual(['PATCH', '/meetings/10', { date: plus(2), time: '15:30' }])
    expect(screen.getByRole('status')).toHaveTextContent(/Reunião movida para .* às 15:30\./)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Desfazer/ })) })
    expect(state.calls.filter((c) => c[0] === 'PATCH').at(-1)).toEqual(['PATCH', '/meetings/10', { date: plus(0), time: '10:00' }])
  })

  it('arrasta tarefa para outro dia na visão mês; agendamento de mensagem não arrasta', async () => {
    wrap()
    const chip = (await screen.findAllByText('Ligar Carlos'))[0]
    expect(screen.getAllByText('Mensagem agendada')[0].getAttribute('draggable')).toBe('false')
    const data = dt()
    fireEvent.dragStart(chip, { dataTransfer: data })
    const target = new Date(today.getFullYear(), today.getMonth(), today.getDate() === 1 ? 2 : 1)
    const cell = screen.getAllByText(String(target.getDate())).find((el) => el.parentElement?.getAttribute('style')?.includes('min-height'))?.parentElement
    await act(async () => { fireEvent.dragOver(cell, { dataTransfer: data }); fireEvent.drop(cell, { dataTransfer: data }) })
    expect(state.calls.find((c) => c[0] === 'PATCH')).toEqual(['PATCH', '/clients/tasks/20', { due_date: key(target) }])
  })

  it('se o servidor recusar, volta e avisa', async () => {
    state.failPatch = true
    wrap()
    await screen.findAllByText('Reunião Ana')
    fireEvent.click(screen.getByRole('button', { name: 'Hoje' }))
    fireEvent.click(screen.getAllByRole('button', { name: /Remarcar/ })[0])
    fireEvent.change(screen.getByLabelText('Nova data'), { target: { value: plus(3) } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Salvar' })) })
    expect(screen.getByRole('alert')).toHaveTextContent('Sem permissão')
    expect(within(screen.getByRole('alert')).queryByRole('button', { name: /Desfazer/ })).toBeNull()
  })
})
