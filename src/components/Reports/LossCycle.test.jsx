import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act, renderHook } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const { api, state } = vi.hoisted(() => {
  const state = { calls: [], reply: null }
  return {
    state,
    api: { get: vi.fn(async (url, cfg) => { state.calls.push([url, cfg?.params]); const r = state.reply; if (r instanceof Error) throw r; return { data: r } }) },
  }
})
vi.mock('@services/api', () => ({ default: api, api }))
vi.mock('@utils/exportUtils', () => ({ exportCSV: vi.fn() }))
import { LossReport, CycleReport, useCrmReport, reasonName, days } from './LossCycle'

const D = 86400
const STAGES = [{ key: 'lead', label: 'Novo Lead' }, { key: 'prop', label: 'Proposta' }]
const REPORT = {
  history: true,
  losses: {
    count: 3, value: 4500, rate: 0.6, withoutReason: 1, avgDaysToLose: 9.5,
    byReason: [{ key: 'preco', count: 2, value: 3000, share: 2 / 3 }, { key: 'sem_motivo', count: 1, value: 1500, share: 1 / 3 }],
    lostFromStage: [{ stage: 'prop', count: 2, share: 2 / 3 }, { stage: null, count: 1, share: 1 / 3 }],
    bySeller: [{ seller: 'Ana', won: 2, lost: 3, lostValue: 4500, rate: 0.6, reasons: { preco: 2, sem_motivo: 1 }, topReason: 'preco' }],
  },
  cycle: {
    won: 2, wonValue: 9000, avgDays: 12.5, medianDays: 12, bottleneck: 'prop',
    stages: [
      { stage: 'lead', label: 'Novo Lead', avgSec: 2 * D, medianSec: 2 * D, exits: 5, lostShare: 0, openNow: 1, openValue: 100, avgAgeSec: D, stuck: 0 },
      { stage: 'prop', label: 'Proposta', avgSec: 9 * D, medianSec: 8 * D, exits: 4, lostShare: 0.5, openNow: 2, openValue: 5000, avgAgeSec: 20 * D, stuck: 1 },
    ],
    stuck: [{ client_id: 'c3', deal_id: null, name: 'Clínica Sorriso', title: null, stage: 'prop', ageSec: 31 * D, value: 2000, seller: 'Caio' }],
    bySeller: [{ seller: 'Ana', won: 2, wonValue: 9000, avgDays: 12.5, medianDays: 12 }],
  },
}
const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)) })
const loaded = (data = REPORT) => ({ data, loading: false, error: '', reload: vi.fn() })
beforeEach(() => { state.calls.length = 0; state.reply = REPORT })

describe('relatório de perdas', () => {
  it('KPIs, motivos, etapa e vendedor', () => {
    render(<LossReport report={loaded()} stages={STAGES} />)
    expect(screen.getAllByText('R$ 4.500')).toHaveLength(2)   // KPI + tabela do vendedor
    expect(screen.getAllByText('60.0%')).toHaveLength(2)
    expect(screen.getAllByText('Preço').length).toBeGreaterThan(0)
    expect(screen.getByText(/2 · 66.7% · R\$ 3.000/)).toBeTruthy()
    expect(screen.getByText('Etapa não registrada')).toBeTruthy()
    expect(screen.getByText(/1 perda sem motivo/)).toBeTruthy()
    expect(screen.getByText('Mais comum: Preço')).toBeTruthy()
    expect(reasonName('sem_motivo')).toBe('Sem motivo informado')
    expect(days(9.5)).toBe('9,5 dias')
  })
  it('sem perdas e erro com "Tentar de novo"', () => {
    const { rerender } = render(<LossReport report={loaded({ ...REPORT, losses: { ...REPORT.losses, count: 0 } })} />)
    expect(screen.getByText(/Nenhuma perda neste período/)).toBeTruthy()
    const reload = vi.fn()
    rerender(<LossReport report={{ data: null, loading: false, error: 'Não foi possível falar com o servidor agora.', reload }} />)
    fireEvent.click(screen.getByText('Tentar de novo'))
    expect(reload).toHaveBeenCalled()
  })
})

describe('ciclo de venda', () => {
  it('etapas com gargalo, parados com link para o CRM e ciclo por vendedor', () => {
    render(<MemoryRouter><CycleReport report={loaded()} /></MemoryRouter>)
    expect(screen.getByText('12,5 dias', { selector: 'p' })).toBeTruthy()
    expect(screen.getByText('GARGALO')).toBeTruthy()
    expect(screen.getByText(/50.0% saíram para perdido/)).toBeTruthy()
    expect(screen.getByText('1 parado')).toBeTruthy()
    expect(screen.getByRole('link', { name: /Clínica Sorriso/ })).toHaveAttribute('href', '/crm?abrir=c3')
    expect(screen.getByText('há 31 dias')).toBeTruthy()
  })
  it('avisa quando o histórico de etapas não está ativo', () => {
    render(<MemoryRouter><CycleReport report={loaded({ ...REPORT, history: false })} /></MemoryRouter>)
    expect(screen.getByText(/crm_core\.sql/)).toBeTruthy()
  })
})

describe('carregamento', () => {
  it('busca pelo período só quando a aba está aberta', async () => {
    const { result, rerender } = renderHook(({ on }) => useCrmReport(90, false, on), { initialProps: { on: false } })
    await flush()
    expect(state.calls).toHaveLength(0)
    rerender({ on: true })
    await flush()
    expect(state.calls).toEqual([['/crm-reports', { days: 90 }]])
    expect(result.current.data.losses.count).toBe(3)
  })
})
