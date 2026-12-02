import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const { api, state } = vi.hoisted(() => {
  const state = { calls: [], rows: [], mobile: false }
  const reply = (method, url, body) => {
    state.calls.push({ method, url, body })
    if (method === 'GET' && url === '/prospecting/saved' && state.failNext) { state.failNext = false; return Promise.reject(new Error('Não foi possível falar com o servidor agora.')) }
    if (method === 'GET' && url === '/prospecting/saved') return Promise.resolve({ data: { rows: state.rows, hasMore: false, counts: { total: state.rows.length, novo: 1, contatado: 0, importado: 1, descartado: 0 } } })
    if (url === '/prospecting/diagnoses') return Promise.resolve({ data: { results: state.diagnoses || [] } })
    if (url === '/prospecting/diagnose') return Promise.resolve({ data: { results: body.leads.map(l => ({ key: l.key, score: 40, fit: 'baixo', source: 'regras', opportunities: [], risks: ['MEI'], opening: null, signals: {} })) } })
    if (url === '/prospecting/saved/import') return Promise.resolve({ data: { imported: 1, skipped: 0, excluded: 0 } })
    if (url === '/prospecting/watches') return Promise.resolve({ data: { watches: state.watches || [] } })
    if (url.endsWith('/run')) return Promise.resolve({ data: { found: 3, tierA: 1 } })
    return Promise.resolve({ data: { ok: true } })
  }
  return {
    state,
    api: {
      get: (url, cfg) => reply('GET', url, cfg?.params),
      post: (url, body) => reply('POST', url, body),
      patch: (url, body) => reply('PATCH', url, body),
      delete: (url, cfg) => reply('DELETE', url, cfg?.data),
    },
  }
})
vi.mock('@services/api', () => ({ default: api, api }))
vi.mock('@hooks/useIsMobile', () => ({ useIsMobile: () => state.mobile }))
vi.mock('@components/Agents/RiserAvatar', () => ({ RiserAvatar: () => <span data-testid="pino" /> }))

import { SavedLeads, toCsv } from './SavedLeads'
import { PinoWatches, PinoWatchForm } from './PinoWatches'

const ROWS = [
  { id: 'L1', name: 'Clínica Sorriso', phone: '5543999990000', city: 'Londrina', state: 'PR', category: 'Odontologia', source: 'cnpj', status: 'novo', tier: 'A', icp_score: 88, has_whatsapp: true, search_label: 'Pino · Dentistas', created_at: '2026-11-30T10:00:00Z', data: {} },
  { id: 'L2', name: 'Contábil X', phone: '', city: 'São Paulo', state: 'SP', source: 'google_maps', status: 'importado', client_id: 'C9', tier: 'B', created_at: '2026-11-29T10:00:00Z', data: {} },
]
const wrap = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>)

beforeEach(() => { state.calls.length = 0; state.rows = ROWS; state.mobile = false; state.watches = []; state.diagnoses = [] })

describe('Meus leads', () => {
  it('sem conexão: mostra o aviso e "Tentar de novo" recarrega e limpa o erro', async () => {
    state.failNext = true
    wrap(<SavedLeads />)
    expect((await screen.findByRole('alert')).textContent).toMatch(/falar com o servidor/)
    await act(async () => { fireEvent.click(screen.getByText('Tentar de novo')) })
    expect(await screen.findByText('Clínica Sorriso')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('lista com situação, origem, WhatsApp e link para o CRM', async () => {
    wrap(<SavedLeads />)
    expect(await screen.findByText('Clínica Sorriso')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Todos 2/ })).toBeInTheDocument()
    expect(screen.getByText('(43) 99999-0000')).toBeInTheDocument()
    expect(screen.getByText(/busca: Pino · Dentistas/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /No CRM/ })).toHaveAttribute('href', '/crm?abrir=C9')
    expect(screen.getByLabelText('Situação de Clínica Sorriso')).toHaveValue('novo')
  })

  it('muda a situação de um lead', async () => {
    wrap(<SavedLeads />)
    fireEvent.change(await screen.findByLabelText('Situação de Clínica Sorriso'), { target: { value: 'contatado' } })
    await act(async () => {})
    expect(state.calls.find(c => c.method === 'PATCH')).toMatchObject({ url: '/prospecting/saved', body: { ids: ['L1'], status: 'contatado' } })
  })

  it('em lote: importa para o CRM; excluir pede confirmação', async () => {
    wrap(<SavedLeads />)
    fireEvent.click(await screen.findByLabelText('Selecionar Clínica Sorriso'))
    expect(screen.getByText('1 selecionado')).toBeInTheDocument()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Importar para o CRM/ })) })
    expect(state.calls.find(c => c.url === '/prospecting/saved/import').body).toEqual({ ids: ['L1'] })
    expect(await screen.findByText(/1 importado para o CRM/)).toBeInTheDocument()

    fireEvent.click(screen.getByLabelText('Selecionar Clínica Sorriso'))
    fireEvent.click(screen.getByRole('button', { name: /Excluir/ }))
    expect(screen.getByText(/o CRM não muda/)).toBeInTheDocument()
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'Excluir' }).at(-1)) })
    expect(state.calls.find(c => c.method === 'DELETE')).toMatchObject({ url: '/prospecting/saved', body: { ids: ['L1'] } })
  })

  it('mostra diagnósticos já feitos e diagnostica os selecionados', async () => {
    state.rows = ROWS.map((r, i) => ({ ...r, key: `k${i}` }))
    state.diagnoses = [{ key: 'L1', score: 77, fit: 'alto', source: 'ia', summary: 'Bom encaixe', opportunities: ['Sem agendamento online'], risks: [], opening: 'Oi, tudo bem?', signals: {} }]
    wrap(<SavedLeads />)
    fireEvent.click(await screen.findByRole('button', { name: /Diagnóstico: nota 77/ }))
    expect(screen.getByRole('region', { name: 'Diagnóstico de Clínica Sorriso' })).toHaveTextContent('Oi, tudo bem?')
    expect(state.calls.find(c => c.url === '/prospecting/diagnoses').body.leads[0]).toMatchObject({ key: 'L1', leadKey: 'k0', name: 'Clínica Sorriso' })

    fireEvent.click(screen.getByLabelText('Selecionar Contábil X'))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Diagnóstico IA/ })) })
    expect(state.calls.find(c => c.url === '/prospecting/diagnose').body.leads).toEqual([expect.objectContaining({ key: 'L2', leadKey: 'k1' })])
    expect(await screen.findByRole('button', { name: /Diagnóstico: nota 40, encaixe baixo/ })).toBeInTheDocument()
  })

  it('no celular vira cartões', async () => {
    state.mobile = true
    wrap(<SavedLeads />)
    expect(await screen.findByText('Clínica Sorriso')).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByRole('button', { name: /Selecionar todos/ })).toBeInTheDocument()
  })

  it('CSV com ponto e vírgula, BOM e situação legível', () => {
    const csv = toCsv([{ ...ROWS[0], name: 'A; "B"' }])
    expect(csv.startsWith('﻿Nome;Telefone')).toBe(true)
    expect(csv).toContain('"A; ""B"""')
    expect(csv).toContain(';Novo;Base CNPJ;')
  })
})

describe('Pino automático', () => {
  it('cria a busca automática a partir da busca atual', async () => {
    const onCreated = vi.fn()
    render(<PinoWatchForm params={{ cnaes: [8630504], uf: 'PR', cidade: 7667 }} label="Atividade odontológica" locationLabel="Londrina, PR" onCreated={onCreated} onCancel={() => {}} />)
    expect(screen.getByLabelText('Nome da busca automática')).toHaveValue('Atividade odontológica · Londrina, PR')
    fireEvent.change(screen.getByLabelText('Tier mínimo'), { target: { value: 'B' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Ativar busca automática/ })) })
    expect(state.calls.find(c => c.url === '/prospecting/watches').body).toMatchObject({ params: { cnaes: [8630504], uf: 'PR', cidade: 7667 }, frequency: 'weekdays', hour: 8, maxPerRun: 20, minTier: 'B', locationLabel: 'Londrina, PR' })
  })

  it('lista, roda agora e pausa', async () => {
    state.watches = [{ id: 'W1', name: 'Dentistas Londrina', location_label: 'Londrina, PR', frequency: 'weekdays', hour: 8, max_per_run: 20, active: true, next_run_at: '2026-12-01T11:00:00Z', last_run_at: '2026-11-30T11:00:00Z', last_found: 4, total_found: 9 }]
    const onSeeLeads = vi.fn()
    render(<PinoWatches onSeeLeads={onSeeLeads} />)
    expect(await screen.findByText('Dentistas Londrina')).toBeInTheDocument()
    expect(screen.getByText(/total 9/)).toBeInTheDocument()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Rodar agora/ })) })
    expect(await screen.findByText(/Pino achou 3 leads novos \(1 Tier A\)/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Ver agora' }))
    expect(onSeeLeads).toHaveBeenCalled()
    await act(async () => { fireEvent.click(screen.getByLabelText('Ativar Dentistas Londrina')) })
    expect(state.calls.find(c => c.method === 'PATCH')).toMatchObject({ url: '/prospecting/watches/W1', body: { active: false } })
  })
})
