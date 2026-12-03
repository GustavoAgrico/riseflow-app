import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'

const { api, state } = vi.hoisted(() => {
  const state = { calls: [], reply: null }
  return { state, api: { get: vi.fn(async (url, cfg) => { state.calls.push([url, cfg?.params]); if (state.reply instanceof Error) throw state.reply; return { data: state.reply } }) } }
})
vi.mock('@services/api', () => ({ default: api, api }))
vi.mock('@utils/exportUtils', () => ({ exportCSV: vi.fn() }))
import { OutreachReport, DEMO_REPORT, insightsOf } from './OutreachReport'

beforeEach(() => { state.calls.length = 0; state.reply = DEMO_REPORT })

describe('Resultados da abordagem', () => {
  it('busca o relatório do período e mostra números, dicas e aberturas', async () => {
    render(<OutreachReport />)
    expect(await screen.findByText('Mensagens enviadas')).toBeInTheDocument()
    expect(state.calls[0]).toEqual(['/prospecting/outreach/report', { days: 90 }])
    expect(screen.getByText('142')).toBeInTheDocument()
    expect(screen.getByText('Mensagens do tipo "Diagnóstico IA" têm a melhor taxa de resposta.')).toBeInTheDocument()
    expect(screen.getByText('Melhor horário para enviar: por volta das 10h.')).toBeInTheDocument()
    expect(screen.getByText('Clínica Vida')).toBeInTheDocument()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '30 dias' })) })
    expect(state.calls.at(-1)).toEqual(['/prospecting/outreach/report', { days: 30 }])
  })

  it('sem envios: explica que aparece depois', async () => {
    state.reply = { total: { sent: 0 }, minSent: 5 }
    render(<OutreachReport />)
    expect(await screen.findByText(/Nenhuma mensagem enviada neste período/)).toBeInTheDocument()
  })

  it('erro vira aviso; demo não chama a API', async () => {
    state.reply = Object.assign(new Error('x'), { response: { data: { error: 'Rode a migração supabase/prospect_outreach.sql para ativar a abordagem.' } } })
    const { unmount } = render(<OutreachReport />)
    expect(await screen.findByRole('alert')).toHaveTextContent('prospect_outreach.sql')
    unmount()
    state.calls.length = 0
    render(<OutreachReport demo />)
    expect(await screen.findByText('Aberturas que tiveram resposta')).toBeInTheDocument()
    expect(state.calls).toHaveLength(0)
  })

  it('dicas de pergunta e follow-up só com volume', () => {
    const tips = insightsOf({ ...DEMO_REPORT, best: {} })
    expect(tips).toContain('Terminar com uma pergunta aumenta as respostas.')
    expect(tips.some((t) => t.startsWith('O follow-up recupera'))).toBe(true)
    expect(insightsOf({ ...DEMO_REPORT, best: {}, question: [], steps: [{}, { sent: 2, replied: 1, rate: 50 }] })).toEqual([])
  })
})
