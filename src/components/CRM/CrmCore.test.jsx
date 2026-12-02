import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'

const { api, state } = vi.hoisted(() => {
  const state = { calls: [], get: {} }
  return {
    state,
    api: {
      get: vi.fn(async (url) => { state.calls.push(['GET', url]); const d = state.get[url]; if (d instanceof Error) throw d; return { data: d ?? {} } }),
      post: vi.fn(async (url, body) => { state.calls.push(['POST', url, body]); return { data: { ok: true } } }),
    },
  }
})
vi.mock('@services/api', () => ({ default: api, api }))
import { StageCloseModal, DealValues, ClientTimeline, DuplicateModal, MergeModal } from './CrmCore'
import { lossBreakdown, closeStatus, closedVsEstimated, formatDuration } from '@lib/crmCore'

const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)) })
beforeEach(() => { state.calls.length = 0; state.get = {} })

describe('lib/crmCore', () => {
  it('perdidos por motivo, sem motivo vira categoria própria', () => {
    const r = lossBreakdown([
      { stage: 'lost', lost_reason: 'preco', value: 100 }, { stage: 'lost', lost_reason: 'preco', value: 50 },
      { stage: 'lost', value: 10 }, { stage: 'lead', lost_reason: 'preco' },
    ])
    expect(r.map(x => [x.key, x.count, x.value])).toEqual([['preco', 2, 150], ['sem_motivo', 1, 10]])
    expect(r[0].share).toBeCloseTo(2 / 3)
  })
  it('previsão de fechamento: atrasado, hoje, em breve, data', () => {
    expect(closeStatus('2026-11-28', '2026-12-01')).toEqual({ tone: 'late', text: 'atrasado 3 dias' })
    expect(closeStatus('2026-12-01', '2026-12-01').text).toBe('fecha hoje')
    expect(closeStatus('2026-12-02', '2026-12-01').text).toBe('em 1 dia')
    expect(closeStatus('2027-01-15', '2026-12-01')).toEqual({ tone: 'ok', text: '15/01/2027' })
    expect(closeStatus(null)).toBeNull()
  })
  it('fechado × estimado', () => {
    expect(closedVsEstimated(800, 1000)).toMatchObject({ up: false, text: expect.stringContaining('abaixo do estimado (-20%)') })
    expect(closedVsEstimated(1000, 1000)).toBeNull()
    expect(formatDuration(7200)).toBe('2 h')
  })
})

describe('StageCloseModal', () => {
  it('perdido: pré-seleciona o motivo sugerido pela conversa e envia motivo + detalhe', async () => {
    state.get['/clients/c1/loss-suggestion'] = { suggestions: [{ key: 'preco', label: 'Preço', why: 'achou caro' }] }
    const onConfirm = vi.fn(async () => {})
    render(<StageCloseModal mode="lost" contact={{ id: 'c1', name: 'Ana', value: 500 }} stageLabel="Perdido" onConfirm={onConfirm} onCancel={() => {}} />)
    await flush()
    expect(screen.getByText(/Sugerido pela conversa: achou caro/)).toBeTruthy()
    expect(screen.getByRole('radio', { name: /Preço/ }).getAttribute('aria-checked')).toBe('true')
    fireEvent.change(screen.getByLabelText('Detalhe do motivo'), { target: { value: ' sistema atual mais barato ' } })
    await act(async () => { fireEvent.click(screen.getByText('Marcar como perdido')) })
    expect(onConfirm).toHaveBeenCalledWith({ lost_reason: 'preco', lost_note: 'sistema atual mais barato' })
  })
  it('"Outro" exige contar o motivo', async () => {
    state.get['/clients/c1/loss-suggestion'] = { suggestions: [] }
    render(<StageCloseModal mode="lost" contact={{ id: 'c1', name: 'Ana' }} stageLabel="Perdido" onConfirm={vi.fn()} onCancel={() => {}} />)
    await flush()
    fireEvent.click(screen.getByRole('radio', { name: /Outro/ }))
    expect(screen.getByText('Marcar como perdido').closest('button').disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Detalhe do motivo'), { target: { value: 'mudou de ramo' } })
    expect(screen.getByText('Marcar como perdido').closest('button').disabled).toBe(false)
  })
  it('ganho: valor fechado vem da proposta aceita e mostra a diferença do estimado', async () => {
    state.get['/clients/c1/close-suggestion'] = { value: 800, why: 'proposta aceita "Plano Pro"' }
    const onConfirm = vi.fn(async () => {})
    render(<StageCloseModal mode="won" contact={{ id: 'c1', name: 'Ana', value: 1000 }} stageLabel="Fechado" onConfirm={onConfirm} onCancel={() => {}} />)
    await flush()
    expect(screen.getByLabelText('Valor fechado').value).toBe('800')
    expect(screen.getByText(/abaixo do estimado/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Valor fechado'), { target: { value: '1.250,50' } })
    await act(async () => { fireEvent.click(screen.getByText('Marcar como ganho')) })
    expect(onConfirm).toHaveBeenCalledWith({ won_value: 1250.5 })
  })
})

describe('DealValues', () => {
  it('previsão atrasada aparece e editar salva só o campo', async () => {
    const onSave = vi.fn(async () => {})
    render(<DealValues contact={{ value: 1000, expected_close: '2020-01-01' }} stageKind="open" onSave={onSave} />)
    expect(screen.getByText(/atrasado/)).toBeTruthy()
    fireEvent.click(screen.getByText(/R\$\s*1\.000/))
    const inp = screen.getByLabelText('Estimado')
    fireEvent.change(inp, { target: { value: '2.500' } })
    await act(async () => { fireEvent.blur(inp) })
    expect(onSave).toHaveBeenCalledWith({ value: 2500 })
  })
  it('perdido mostra o motivo', () => {
    render(<DealValues contact={{ value: 0, lost_reason: 'concorrente', lost_note: 'foi pra X' }} stageKind="lost" onSave={vi.fn()} />)
    expect(screen.getByText('Fechou com concorrente')).toBeTruthy()
    expect(screen.getByText(/foi pra X/)).toBeTruthy()
  })
})

describe('ClientTimeline', () => {
  it('mostra tempo por etapa e filtra por tipo', async () => {
    state.get['/clients/c1/timeline'] = {
      stageTime: { lead: 86400 * 3, qual: 7200 },
      items: [
        { type: 'stage', title: 'Novo Lead → Qualificado', detail: 'ficou 3 dias em Novo Lead', at: '2026-11-04T10:00:00Z' },
        { type: 'invoice', title: 'Cobrança paga', at: '2026-11-03T10:00:00Z' },
      ],
    }
    render(<ClientTimeline clientId="c1" stages={[{ key: 'lead', label: 'Novo Lead', color: '#f00' }, { key: 'qual', label: 'Qualificado', color: '#0f0' }]} />)
    await flush()
    expect(screen.getByText('3 dias')).toBeTruthy()
    expect(screen.getByText('2 h')).toBeTruthy()
    expect(screen.getByText('Cobrança paga')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Etapas' }))
    expect(screen.queryByText('Cobrança paga')).toBeNull()
    expect(screen.getByText('Novo Lead → Qualificado')).toBeTruthy()
  })
})

describe('duplicados', () => {
  it('aviso ao criar: abrir o existente ou criar mesmo assim', async () => {
    const onOpen = vi.fn(), onCreateAnyway = vi.fn(async () => {})
    const d = { id: 'c1', name: 'Ana Souza', phone: '5511988887777', why: ['mesmo telefone'] }
    render(<DuplicateModal duplicates={[d]} name="Ana" onOpen={onOpen} onCreateAnyway={onCreateAnyway} onCancel={() => {}} />)
    expect(screen.getByText('mesmo telefone')).toBeTruthy()
    fireEvent.click(screen.getByText('Abrir'))
    expect(onOpen).toHaveBeenCalledWith(d)
    await act(async () => { fireEvent.click(screen.getByText('Criar mesmo assim')) })
    expect(onCreateAnyway).toHaveBeenCalled()
  })
  it('mesclar: escolhe quem fica e manda os outros', async () => {
    state.get['/clients/duplicates'] = { groups: [{ keep: 'b', why: ['mesmo telefone'], clients: [{ id: 'a', name: 'Ana' }, { id: 'b', name: 'Ana Souza' }, { id: 'c', name: 'Ana S.' }] }] }
    const onMerged = vi.fn()
    render(<MergeModal onClose={() => {}} onMerged={onMerged} />)
    await flush()
    fireEvent.click(screen.getAllByRole('radio')[0])
    await act(async () => { fireEvent.click(screen.getByText(/Mesclar 3 contatos/)) })
    expect(state.calls.find(c => c[0] === 'POST')).toEqual(['POST', '/clients/merge', { keepId: 'a', mergeIds: ['b', 'c'] }])
    expect(onMerged).toHaveBeenCalled()
    expect(screen.getByText('1 grupo mesclado.')).toBeTruthy()
    expect(screen.getByText(/Nenhum duplicado encontrado/)).toBeTruthy()
  })
})
