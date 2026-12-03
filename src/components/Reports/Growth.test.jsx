import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
const exp = vi.hoisted(() => ({ exportCSV: vi.fn(), exportPremiumPDF: vi.fn() }))
vi.mock('@utils/exportUtils', () => exp)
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
})
