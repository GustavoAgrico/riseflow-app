import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'

const { api, state } = vi.hoisted(() => {
  const state = { calls: [], get: {}, post: null }
  return {
    state,
    api: {
      get: vi.fn(async (url) => { state.calls.push(['GET', url]); const d = state.get[url]; if (d instanceof Error) throw d; return { data: d } }),
      post: vi.fn(async (url, body) => { state.calls.push(['POST', url, body]); if (state.post) throw state.post; return { data: { id: 'n1', runs_count: 0, ...body } } }),
      patch: vi.fn(async (url, body) => { state.calls.push(['PATCH', url, body]); return { data: { id: url.split('/').pop(), ...body } } }),
      delete: vi.fn(async (url) => { state.calls.push(['DELETE', url]); return { data: {} } }),
    },
  }
})
vi.mock('@services/api', () => ({ default: api, api }))
vi.mock('@/lib/supabase', () => ({ supabase: { from: () => ({ select: () => ({ eq: () => Promise.resolve({ data: [{ name: 'Bia' }] }) }) }) } }))
vi.mock('@context/AuthContext', () => ({ useAuth: () => ({ isDemoMode: false, ownerUserId: 'u1' }) }))
vi.mock('@hooks/useStages', () => ({ useStages: () => ({ stages: STAGES }) }))
import { CrmAutomations, describe as describeRule, splitDelay, delayText, templates } from './Automations'

const STAGES = [
  { key: 'lead', label: 'Novo Lead', kind: 'open' },
  { key: 'prop', label: 'Proposta', kind: 'open' },
  { key: 'closed', label: 'Fechado', kind: 'won' },
  { key: 'lost', label: 'Perdido', kind: 'lost' },
]
const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)) })
beforeEach(() => { state.calls.length = 0; state.get = {}; state.post = null })

describe('textos', () => {
  it('frase da regra e espera', () => {
    expect(splitDelay(2880)).toEqual({ n: 2, unit: 'd' })
    expect(splitDelay(90)).toEqual({ n: 90, unit: 'min' })
    expect(delayText(60)).toBe('1 hora')
    expect(describeRule({ event: 'enter_stage', stage: 'prop', delay_minutes: 2880, only_if_still: true }, STAGES))
      .toBe('Quando entra em Proposta · espera 2 dias (se ainda estiver lá)')
    expect(describeRule({ event: 'enter_stage', stage: '@won', scope: 'extra' }, STAGES)).toBe('Quando entra em uma etapa de ganho (só negócios adicionais)')
    expect(describeRule({ event: 'created' }, STAGES)).toBe('Quando chega um lead ou negócio novo')
    expect(templates(STAGES)[1].stage).toBe('prop')
  })
})

describe('Gatilhos do CRM', () => {
  it('sem gatilhos: abre um modelo, ajusta a espera e salva', async () => {
    state.get['/crm-automations'] = []
    render(<CrmAutomations />)
    await flush()
    expect(screen.getByText('Comece por um modelo')).toBeTruthy()
    fireEvent.click(screen.getByText('Proposta parada → follow-up'))
    expect(screen.getByLabelText('Nome').value).toBe('Proposta parada → follow-up')
    expect(screen.getByLabelText('Etapa').value).toBe('prop')
    expect(screen.getByLabelText('Tempo de espera').value).toBe('2')
    fireEvent.change(screen.getByLabelText('Tempo de espera'), { target: { value: '3' } })
    await act(async () => { fireEvent.click(screen.getByText('Salvar gatilho')) })
    const post = state.calls.find(c => c[0] === 'POST')
    expect(post[1]).toBe('/crm-automations')
    expect(post[2]).toMatchObject({ name: 'Proposta parada → follow-up', stage: 'prop', delay_minutes: 3 * 1440, only_if_still: true })
    expect(post[2].actions[0]).toMatchObject({ type: 'task', title: 'Follow-up da proposta com {primeiro_nome}' })
    expect(screen.queryByLabelText('Nome')).toBeNull()
    expect(screen.getByText('Ainda não rodou')).toBeTruthy()
  })
  it('lista, liga/desliga, adiciona ação e mostra erro do servidor', async () => {
    state.get['/crm-automations'] = [{ id: 'a1', name: 'Ganhou', active: true, event: 'enter_stage', stage: '@won', scope: 'any', delay_minutes: 0, actions: [{ type: 'notify', text: '' }], runs_count: 3, last_run_at: new Date().toISOString() }]
    render(<CrmAutomations />)
    await flush()
    expect(screen.getAllByText('Quando entra em uma etapa de ganho')).toHaveLength(2) // regra + modelo
    expect(screen.getByText(/Rodou 3×/)).toBeTruthy()
    await act(async () => { fireEvent.click(screen.getByLabelText('Desativar Ganhou')) })
    expect(state.calls).toContainEqual(['PATCH', '/crm-automations/a1', { active: false }])

    fireEvent.click(screen.getByLabelText('Editar Ganhou'))
    fireEvent.click(screen.getByText('Mandar WhatsApp'))
    expect(screen.getByText(/até 30 mensagens automáticas por hora/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Mensagem do WhatsApp'), { target: { value: 'Parabéns, {primeiro_nome}!' } })
    state.post = null
    api.patch.mockImplementationOnce(async () => { throw Object.assign(new Error('x'), { response: { data: { error: 'Gatilhos ainda não ativados: rode supabase/crm_automations.sql no Supabase.' } } }) })
    await act(async () => { fireEvent.click(screen.getByText('Salvar gatilho')) })
    expect(screen.getByRole('alert').textContent).toMatch(/crm_automations\.sql/)
  })
  it('histórico mostra o que aconteceu em cada execução', async () => {
    state.get['/crm-automations'] = []
    state.get['/crm-automations/runs'] = [
      { id: 'r1', automation_id: 'a1', status: 'partial', stage: 'prop', created_at: new Date().toISOString(), client: { name: 'Ana' }, deal: { title: 'Recompra' },
        result: [{ type: 'task', ok: true, info: 'Tarefa: Ligar' }, { type: 'whatsapp', ok: false, error: 'WhatsApp desconectado' }] },
    ]
    render(<CrmAutomations />)
    await flush()
    fireEvent.click(screen.getByText('Histórico'))
    await flush()
    expect(screen.getByText('Em parte')).toBeTruthy()
    expect(screen.getByText('Ana · Recompra')).toBeTruthy()
    expect(screen.getByText(/Mandar WhatsApp: WhatsApp desconectado/)).toBeTruthy()
  })
})
