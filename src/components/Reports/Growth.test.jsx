import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
const exp = vi.hoisted(() => ({ exportCSV: vi.fn(), exportPremiumPDF: vi.fn() }))
vi.mock('@utils/exportUtils', () => exp)
const api = vi.hoisted(() => ({
  get: vi.fn(async () => ({ data: { total: 2, unknown: 1, byChannel: { whatsapp: 1, instagram: 1 } } })),
  post: vi.fn(async () => ({ data: { updated: 2, unknown: 1 } })),
}))
vi.mock('@services/api', () => ({ default: api, api }))
import { GrowthReport, demoRows } from './Growth'

const STAGES = [{ key: 'lead', kind: 'open' }, { key: 'closed', kind: 'won' }, { key: 'lost', kind: 'lost' }]
const NOW = Date.now()
const ago = (d) => new Date(NOW - d * 86_400_000).toISOString()
const rows = [
  ...Array.from({ length: 6 }, (_, i) => ({ id: `w${i}`, source: 'whatsapp', stage: i < 3 ? 'closed' : 'lead', value: 1000, created_at: ago(10), won_at: i < 3 ? ago(5) : null, company_id: 'e1' })),
  ...Array.from({ length: 4 }, (_, i) => ({ id: `g${i}`, source: 'google_maps', stage: 'lead', created_at: ago(3), source_meta: { category: 'Academia' } })),
]
const data = { rows, companies: new Map([['e1', { id: 'e1', segment: 'Odontologia' }]]), loading: false, error: '' }

describe('Relatório de crescimento', () => {
  it('mostra canais, segmentos, conversão e frases', () => {
    render(<GrowthReport data={data} stages={STAGES} start={NOW - 30 * 86_400_000} extras={[]} periodLabel="30 dias" />)
    expect(screen.getAllByText('WhatsApp').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Prospecção').length).toBeGreaterThan(0)
    expect(screen.getByText('Odontologia')).toBeInTheDocument()
    expect(screen.getByText('Academia')).toBeInTheDocument()
    expect(screen.getByText('WhatsApp converte melhor: 50,0% dos leads viram venda.')).toBeInTheDocument()
    expect(screen.getByText('30.0%')).toBeInTheDocument() // conversão total 3/10
  })

  it('exporta CSV por canal', () => {
    render(<GrowthReport data={data} stages={STAGES} start={NOW - 30 * 86_400_000} extras={[]} periodLabel="30 dias" />)
    fireEvent.click(screen.getByRole('button', { name: /CSV por canal/ }))
    const [csv, name] = exp.exportCSV.mock.calls.at(-1)
    expect(name).toBe('crescimento_por_canal')
    expect(csv[0]).toMatchObject({ Canal: 'WhatsApp', Leads: 6, Ganhos: 3, Receita: 3000 })
  })

  it('sem leads no período: estado vazio', () => {
    render(<GrowthReport data={{ ...data, rows: [] }} stages={STAGES} start={0} extras={[]} periodLabel="30 dias" />)
    expect(screen.getByText('Nenhum lead novo neste período')).toBeInTheDocument()
  })

  it('demonstração tem dados em vários canais', () => {
    const r = demoRows(NOW)
    expect(r.length).toBeGreaterThan(100)
    expect(new Set(r.map((x) => x.source)).size).toBeGreaterThan(5)
  })

  it('leads antigos sem origem: verifica, preenche e recarrega', async () => {
    const reload = vi.fn()
    const old = [...rows, { id: 'x1', source: null, phone: '5511988887777', created_at: ago(200) }, { id: 'x2', source: '', created_at: ago(200) }, { id: 'x3', source: null, created_at: ago(200) }]
    render(<GrowthReport data={{ ...data, rows: old, reload }} stages={STAGES} start={NOW - 30 * 86_400_000} extras={[]} periodLabel="30 dias" />)
    expect(screen.getByRole('region', { name: 'Origem dos leads antigos' })).toHaveTextContent('3 leads antigos estão sem origem')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Preencher pela conversa' })) })
    expect(api.get).toHaveBeenCalledWith('/clients/origin-backfill')
    expect(screen.getByRole('region', { name: 'Origem dos leads antigos' })).toHaveTextContent('Dá para preencher 2 leads pela conversa (WhatsApp 1 · Instagram 1). 1 ficam sem origem.')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Preencher 2' })) })
    expect(api.post).toHaveBeenCalledWith('/clients/origin-backfill')
    expect(screen.getByRole('status')).toHaveTextContent('Origem preenchida em 2 leads.')
    expect(reload).toHaveBeenCalled()
  })

  it('sem leads sem origem ou em demonstração: não mostra o aviso', () => {
    const { unmount } = render(<GrowthReport data={data} stages={STAGES} start={0} extras={[]} periodLabel="30 dias" />)
    expect(screen.queryByRole('region', { name: 'Origem dos leads antigos' })).toBeNull()
    unmount()
    render(<GrowthReport data={{ ...data, rows: [...rows, { id: 'z', source: null, created_at: ago(1) }] }} stages={STAGES} start={0} extras={[]} periodLabel="30 dias" demo />)
    expect(screen.queryByRole('region', { name: 'Origem dos leads antigos' })).toBeNull()
  })
})
