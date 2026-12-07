import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

const dl = vi.hoisted(() => ({ downloadVCard: vi.fn() }))
vi.mock('@lib/vcard', () => dl)
import { Client360, vcardNote, demoOverview } from './Client360'

const contact = { id: 'c1', name: 'Ana Souza', phone: '43999990000', value: 1500, assigned_to: 'Carlos', stage: 'prop' }
const timeline = {
  err: '',
  data: {
    items: [], stageTime: {},
    summary: {
      status: 'negociando', firstContactAt: '2026-10-01T10:00:00Z', customerSince: null, lastContactAt: '2026-11-20T10:00:00Z', daysSinceContact: 12, daysInStage: 40,
      messages: { total: 25, fromClient: 10 }, calls: 1, proposals: { total: 1, accepted: 0, open: 1 }, lifetimeValue: 0,
      invoices: { paid: 0, paidValue: 0, open: 1, openValue: 900, overdue: 1, overdueValue: 900 }, tasks: { open: 2, late: 1 }, nextStep: 'Ligar para negociar o prazo',
    },
    health: {
      score: 20, level: 'risco',
      factors: [
        { ok: false, delta: -25, text: '1 cobrança vencida (R$ 900)' },
        { ok: false, delta: -15, text: 'Você mandou a última mensagem e ele não responde há 12 dias' },
        { ok: false, delta: -10, text: '1 tarefa atrasada' },
        { ok: false, delta: -10, text: 'Parado na mesma etapa há 40 dias' },
      ],
    },
  },
}

describe('Ficha 360°', () => {
  it('mostra nota, nível, motivos (3 + ver mais), próximo passo e resumo', () => {
    render(<Client360 contact={contact} timeline={timeline} stageLabel="Proposta" />)
    expect(screen.getByRole('img', { name: 'Saúde 20 de 100' })).toBeInTheDocument()
    expect(screen.getByText('Em risco')).toBeInTheDocument()
    expect(screen.getByText('1 cobrança vencida (R$ 900)')).toBeInTheDocument()
    expect(screen.queryByText('Parado na mesma etapa há 40 dias')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Mais 1/ }))
    expect(screen.getByText('Parado na mesma etapa há 40 dias')).toBeInTheDocument()
    expect(screen.getByText('Ligar para negociar o prazo')).toBeInTheDocument()
    expect(screen.getByText('1 vencida')).toBeInTheDocument()
    expect(screen.getByText('há 12 dias')).toBeInTheDocument()
  })

  it('baixa o vCard com a nota do CRM', () => {
    render(<Client360 contact={contact} timeline={timeline} stageLabel="Proposta" />)
    fireEvent.click(screen.getByRole('button', { name: 'Baixar contato (vCard)' }))
    expect(dl.downloadVCard).toHaveBeenCalledWith(contact, { note: 'Etapa: Proposta\nValor: R$ 1.500\nResponsável: Carlos\nExportado do RiseFlow' })
  })

  it('carregando, servidor sem a ficha e demonstração', () => {
    const { rerender } = render(<Client360 contact={contact} timeline={{ data: null, err: '' }} />)
    expect(screen.getByRole('button', { name: 'Baixar contato (vCard)' })).toBeInTheDocument()
    rerender(<Client360 contact={contact} timeline={{ data: { items: [] }, err: '' }} />)
    expect(screen.queryByText('Primeiro contato')).toBeNull()
    expect(screen.getByRole('button', { name: 'Baixar contato (vCard)' })).toBeInTheDocument()
    rerender(<Client360 contact={{ ...contact, stage: 'closed' }} demo />)
    expect(screen.getByText('Cliente')).toBeInTheDocument()
    expect(demoOverview({ id: 'x', stage: 'lead' }).health.score).toBeGreaterThan(0)
    expect(vcardNote({ value: 0 }, '', { customerSince: '2026-11-01T12:00:00Z' })).toBe('Cliente desde 01/11/26\nExportado do RiseFlow')
  })
})
