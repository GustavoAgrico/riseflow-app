import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'

const { api, state, socket } = vi.hoisted(() => {
  const state = { calls: [], data: null }
  const handlers = {}
  return {
    state,
    socket: { on: (ev, fn) => { handlers[ev] = fn }, off: () => {}, fire: (ev, p) => handlers[ev]?.(p) },
    api: {
      get: vi.fn(async (url, cfg) => { state.calls.push(['GET', url, cfg?.params]); return { data: state.data } }),
      post: vi.fn(async (url, body) => { state.calls.push(['POST', url, body]); return { data: {} } }),
      patch: vi.fn(async (url, body) => { state.calls.push(['PATCH', url, body]); return { data: {} } }),
      delete: vi.fn(async (url, cfg) => { state.calls.push(['DELETE', url, cfg?.params]); return { data: {} } }),
    },
  }
})
vi.mock('@services/api', () => ({ default: api, api }))
vi.mock('@services/socket', () => ({ socket }))
import { CustomerMemory } from './CustomerMemory'

const DATA = {
  memory: { facts: ['Clínica com 3 dentistas', 'Decide com o sócio'], profile: 'Dona de clínica em Londrina' },
  insights: [
    { id: 'i2', summary: 'Ana pediu o preço do plano Pro.', sentiment: 'positivo', intent: 'alta', objections: ['achou caro'], interests: ['plano Pro'], next_step: 'Enviar proposta hoje', source: 'whatsapp', created_at: '2026-11-30T12:00:00Z' },
    { id: 'i1', summary: 'Primeiro contato.', sentiment: 'neutro', intent: 'baixa', objections: [], interests: [], source: 'call', created_at: '2026-11-28T12:00:00Z' },
  ],
}
beforeEach(() => { state.calls.length = 0; state.data = DATA })

describe('Memória do cliente', () => {
  it('mostra perfil, última análise, próximo passo, objeções e fatos', async () => {
    render(<CustomerMemory phone="5543999990000" name="Ana" />)
    expect(await screen.findByText('Dona de clínica em Londrina')).toBeInTheDocument()
    expect(screen.getByText('Intenção alta')).toBeInTheDocument()
    expect(screen.getByText('Positivo')).toBeInTheDocument()
    expect(screen.getByText('Enviar proposta hoje')).toBeInTheDocument()
    expect(screen.getByText('achou caro')).toBeInTheDocument()
    expect(screen.getByText('Decide com o sócio')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Análises anteriores \(1\)/ }))
    expect(screen.getByText(/Primeiro contato/)).toBeInTheDocument()
  })

  it('apagar e anotar fatos', async () => {
    render(<CustomerMemory phone="5543999990000" name="Ana" />)
    const del = await screen.findByLabelText('Apagar fato: Decide com o sócio')
    await act(async () => { fireEvent.click(del) })
    expect(state.calls.find(c => c[0] === 'PATCH')[2]).toMatchObject({ phone: '5543999990000', facts: ['Clínica com 3 dentistas'] })
    fireEvent.change(screen.getByLabelText('Novo fato'), { target: { value: 'Prefere WhatsApp à tarde' } })
    await act(async () => { fireEvent.click(screen.getByLabelText('Adicionar fato')) })
    expect(state.calls.filter(c => c[0] === 'PATCH').at(-1)[2].facts).toContain('Prefere WhatsApp à tarde')
  })

  it('analisar agora, esquecer (com confirmação) e atualização ao vivo', async () => {
    render(<CustomerMemory phone="(43) 99999-0000" name="Ana" />)
    const analyze = await screen.findByRole('button', { name: /Analisar agora/ })
    await act(async () => { fireEvent.click(analyze) })
    expect(state.calls.find(c => c[0] === 'POST')).toEqual(['POST', '/memory/analyze', { phone: '(43) 99999-0000', name: 'Ana' }])
    fireEvent.click(screen.getByRole('button', { name: /Esquecer cliente/ }))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Apagar' })) })
    expect(state.calls.find(c => c[0] === 'DELETE')).toEqual(['DELETE', '/memory', { phone: '(43) 99999-0000' }])
    const before = state.calls.filter(c => c[0] === 'GET').length
    await act(async () => { socket.fire('customer_memory', { phone: '5543999990000' }) }) // mesmo número com DDI
    expect(state.calls.filter(c => c[0] === 'GET').length).toBe(before + 1)
  })

  it('sem memória: explica quando a IA analisa; migração ausente: não aparece', async () => {
    state.data = { memory: null, insights: [] }
    const { unmount } = render(<CustomerMemory phone="5511" />)
    expect(await screen.findByText(/analisa sozinha quando a conversa fica parada/)).toBeInTheDocument()
    unmount()
    state.data = { memory: null, insights: [], unavailable: true }
    const { container } = render(<CustomerMemory phone="5511" />)
    await act(async () => {})
    expect(container.querySelector('section')).toBeNull()
  })
})
