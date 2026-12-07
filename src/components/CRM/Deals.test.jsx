import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const { api, state } = vi.hoisted(() => {
  const state = { calls: [], get: {}, post: null }
  return {
    state,
    api: {
      get: vi.fn(async (url) => { state.calls.push(['GET', url]); const d = state.get[url]; if (d instanceof Error) throw d; return { data: d } }),
      post: vi.fn(async (url, body) => { state.calls.push(['POST', url, body]); if (state.post) throw state.post; return { data: { id: 'n1', ...body } } }),
      patch: vi.fn(async (url, body) => { state.calls.push(['PATCH', url, body]); return { data: {} } }),
      delete: vi.fn(async (url) => { state.calls.push(['DELETE', url]); return { data: {} } }),
    },
  }
})
vi.mock('@services/api', () => ({ default: api, api }))
vi.mock('@context/AuthContext', () => ({ useAuth: () => ({ isDemoMode: false }) }))
vi.mock('@hooks/useStages', () => ({ useStages: () => ({ stages: STAGES }) }))
vi.mock('@components/Layout/Layout', () => ({ Layout: ({ children, subtitle }) => <div><p>{subtitle}</p>{children}</div> }))
import { DealsPanel, suggestTitle } from './Deals'
import { Companies } from '@pages/Companies'
import { pipelineQuery, revenueOf, asRevenue, dealLabel, onlyPrincipal } from '@lib/pipeline'

const STAGES = [
  { key: 'lead', label: 'Novo Lead', color: '#999', kind: 'open' },
  { key: 'neg', label: 'Negociação', color: '#00f', kind: 'open' },
  { key: 'closed', label: 'Fechado', color: '#0f0', kind: 'won' },
  { key: 'lost', label: 'Perdido', color: '#f00', kind: 'lost' },
]
const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)) })
beforeEach(() => { state.calls.length = 0; state.get = {}; state.post = null })

describe('lib/pipeline', () => {
  it('lê all_deals e cai para clients sem a migração', async () => {
    const seen = []
    const sb = { from: (t) => { seen.push(t); return t } }
    const r = await pipelineQuery(sb, async (t) => (t === 'all_deals' ? { error: { code: 'PGRST205' } } : { data: [1] }))
    expect(r).toEqual({ data: [1] })
    expect(seen).toEqual(['all_deals', 'clients'])
  })
  it('receita, rótulo e só contatos', () => {
    expect(revenueOf({ value: 1000, won_value: 700 })).toBe(700)
    expect(asRevenue([{ value: 5 }])[0].value).toBe(5)
    expect(dealLabel({ name: 'Ana', title: 'Recompra' })).toBe('Ana · Recompra')
    expect(onlyPrincipal([{ kind: 'principal' }, { kind: 'extra' }, {}])).toHaveLength(2)
  })
})

describe('DealsPanel', () => {
  it('cliente que já comprou: sugere recompra e cria com o produto escolhido', async () => {
    expect(suggestTitle('won', [], 0)).toBe('Recompra')
    expect(suggestTitle('won', [], 2)).toBe('Recompra 3')
    const onCreate = vi.fn(async () => null)
    render(<DealsPanel contact={{ id: 'c1', stage: 'closed', value: 900 }} deals={[]} stages={STAGES}
      products={[{ id: 'p1', name: 'Plano Pro', price: 197 }]} onCreate={onCreate} onMove={vi.fn()} onPatch={vi.fn()} onDelete={vi.fn()} />)
    fireEvent.click(screen.getByText(/abrir recompra/))
    expect(screen.getByLabelText('Nome do negócio').value).toBe('Recompra')
    expect(screen.getByLabelText('Valor do negócio').value).toBe('197')
    fireEvent.change(screen.getByLabelText('Previsão de fechamento'), { target: { value: '2027-01-10' } })
    await act(async () => { fireEvent.click(screen.getByText('Criar negócio')) })
    expect(onCreate).toHaveBeenCalledWith({ client_id: 'c1', title: 'Recompra', value: 197, stage: 'lead', expected_close: '2027-01-10', product: 'Plano Pro' })
  })
  it('erro do servidor aparece; negócio existente muda de etapa e valor', async () => {
    const onCreate = vi.fn(async () => 'Rode a migração')
    const onMove = vi.fn(), onPatch = vi.fn()
    render(<DealsPanel contact={{ id: 'c1', stage: 'lead', value: 0 }} stages={STAGES} onCreate={onCreate} onMove={onMove} onPatch={onPatch} onDelete={vi.fn()}
      deals={[{ id: 'd1', title: 'Implante', stage: 'neg', value: 5000, expected_close: '2020-01-01' }]} />)
    expect(screen.getByText('Negócios (2)')).toBeTruthy()
    expect(screen.getByText(/atrasado/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Etapa de Implante'), { target: { value: 'closed' } })
    expect(onMove).toHaveBeenCalledWith('d1', 'closed')
    fireEvent.click(screen.getByTitle('Editar valor'))
    const v = screen.getByLabelText('Valor de Implante')
    fireEvent.change(v, { target: { value: '4.500' } }); fireEvent.blur(v)
    expect(onPatch).toHaveBeenCalledWith('d1', { value: 4500 })
    fireEvent.click(screen.getByText('Novo negócio'))
    await act(async () => { fireEvent.click(screen.getByText('Criar negócio')) })
    expect(screen.getByRole('alert').textContent).toBe('Rode a migração')
  })
})

describe('Empresas', () => {
  const LIST = [
    { id: 'a', name: 'Clínica Sorriso', city: 'Londrina', uf: 'PR', contacts: 2, openDeals: 1, openValue: 1000, wonDeals: 1, wonValue: 500, lostDeals: 0, lastActivity: new Date().toISOString() },
    { id: 'b', name: 'Auto Peças Z', contacts: 5, openDeals: 0, openValue: 0, wonDeals: 0, wonValue: 0, lostDeals: 0 },
  ]
  it('lista, busca e abre a empresa com contatos e negócios', async () => {
    state.get['/companies'] = LIST
    state.get['/companies/a'] = { company: LIST[0], contacts: [{ id: 'c1', name: 'Ana', stage: 'lead' }], deals: [{ id: 'd1', client_id: 'c1', name: 'Ana', title: 'Clareamento', stage: 'neg', value: 1000 }] }
    render(<MemoryRouter><Companies /></MemoryRouter>)
    await flush()
    expect(screen.getByText(/2 empresas · 1 negócio em aberto/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Buscar empresa'), { target: { value: 'londrina' } })
    expect(screen.queryByText('Auto Peças Z')).toBeNull()
    fireEvent.click(screen.getByText('Clínica Sorriso'))
    await flush()
    expect(screen.getByText('Contatos (1)')).toBeTruthy()
    expect(screen.getByText('Clareamento')).toBeTruthy()
  })
  it('empresa repetida: mostra a existente para abrir', async () => {
    state.get['/companies'] = LIST
    state.post = Object.assign(new Error('x'), { response: { status: 409, data: { error: 'Já existe: Clínica Sorriso.', existing: { id: 'a', name: 'Clínica Sorriso' } } } })
    render(<MemoryRouter><Companies /></MemoryRouter>)
    await flush()
    fireEvent.click(screen.getByText('Nova empresa'))
    fireEvent.change(screen.getByLabelText('Nome *'), { target: { value: 'CLINICA SORRISO LTDA' } })
    await act(async () => { fireEvent.click(screen.getByText('Criar')) })
    expect(screen.getByRole('alert').textContent).toMatch(/Já existe: Clínica Sorriso/)
  })
})
