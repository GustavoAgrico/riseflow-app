import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'

const { api, state, saveStages } = vi.hoisted(() => {
  const state = { calls: [], post: null, niche: '' }
  return {
    state,
    saveStages: vi.fn(async () => []),
    api: { post: vi.fn(async (url, body) => { state.calls.push([url, body]); if (state.post) throw state.post; return { data: { clients: 3 } } }) },
  }
})
vi.mock('@services/api', () => ({ default: api, api }))
vi.mock('@/lib/supabase', () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { niche: state.niche } }) }) }) }) } }))
vi.mock('@hooks/useStages', () => ({ saveStages, newStageKey: () => 's_novo1' }))
import { StageEditor } from './StageEditor'
import { NICHE_TEMPLATES, templateStages, suggestTemplate, autoMap, mapWarnings } from '@lib/pipelineTemplates'

const OLD = [
  { key: 'lead', label: 'Novo Lead', kind: 'open', color: '#7C3AED', probability: 10 },
  { key: 'qual', label: 'Qualificado', kind: 'open', color: '#2563EB', probability: 30 },
  { key: 'prop', label: 'Proposta', kind: 'open', color: '#D97706', probability: 50 },
  { key: 'neg', label: 'Negociação', kind: 'open', color: '#0891B2', probability: 70 },
  { key: 'closed', label: 'Fechado', kind: 'won', color: '#059669', probability: 100 },
  { key: 'lost', label: 'Perdido', kind: 'lost', color: '#EF4444', probability: 0 },
]
const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)) })
beforeEach(() => { state.calls.length = 0; state.post = null; state.niche = ''; saveStages.mockClear() })

describe('modelos por nicho', () => {
  it('todo modelo tem etapas válidas: chaves únicas, 1 ganho, 1 perdido, 2+ em aberto', () => {
    for (const t of NICHE_TEMPLATES) {
      const st = templateStages(t)
      expect(new Set(st.map(s => s.key)).size).toBe(st.length)
      expect(st.every(s => /^[\w-]{1,40}$/.test(s.key) && s.label && /^#[0-9a-f]{6}$/i.test(s.color))).toBe(true)
      expect(st.filter(s => s.kind === 'won')).toHaveLength(1)
      expect(st.filter(s => s.kind === 'lost')).toHaveLength(1)
      expect(st.filter(s => s.kind === 'open').length).toBeGreaterThanOrEqual(2)
    }
  })
  it('sugere pelo nicho escrito pelo usuário', () => {
    expect(suggestTemplate('Clínica odontológica')?.id).toBe('clinica')
    expect(suggestTemplate('Imobiliária em Londrina')?.id).toBe('imobiliaria')
    expect(suggestTemplate('Studio de Pilates')?.id).toBe('academia')
    expect(suggestTemplate('Agência de marketing digital')?.id).toBe('b2b')
    expect(suggestTemplate('Oficina mecânica')?.id).toBe('automotivo')
    expect(suggestTemplate('')).toBeNull()
    expect(suggestTemplate('algo sem relação')).toBeNull()
  })
  it('mapa automático: mesmo nome, ganho→ganho, perdido→perdido, aberto pela posição', () => {
    const clinica = templateStages(NICHE_TEMPLATES.find(t => t.id === 'clinica'))
    expect(autoMap(OLD, clinica)).toEqual({ lead: 'novo', qual: 'consulta', prop: 'orcamento', neg: 'negociacao', closed: 'tratamento', lost: 'nao_fechou' })
    expect(autoMap(OLD, [{ key: 'x', label: 'proposta', kind: 'open' }, { key: 'y', label: 'Outra', kind: 'open' }]).prop).toBe('x')
    expect(mapWarnings(OLD, clinica, { closed: 'novo' }, { closed: 4 })[0]).toMatch(/4 em "Fechado".*fechamento/)
    expect(mapWarnings(OLD, clinica, { closed: 'tratamento' }, { closed: 4 })).toEqual([])
  })
})

describe('editor de etapas', () => {
  it('aplica o modelo sugerido e mostra para onde vão os contatos', async () => {
    state.niche = 'Clínica odontológica'
    const onSaved = vi.fn(), onClose = vi.fn()
    render(<StageEditor stages={OLD} counts={{ lead: 120, prop: 4, closed: 9 }} ownerUserId="u1" onSaved={onSaved} onClose={onClose} />)
    await flush()
    fireEvent.click(screen.getByText('Modelos por nicho'))
    expect(screen.getByText(/SUGERIDO PARA O SEU NICHO/)).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Usar modelo Clínica / Odontologia'))
    expect(screen.getByLabelText('Nome da etapa 2').value).toBe('Consulta agendada')
    expect(screen.getByText(/133 contatos\/negócios/)).toBeTruthy()
    expect(screen.getByLabelText('Destino de Fechado').value).toBe('tratamento')
    expect(screen.queryByLabelText('Destino de Qualificado')).toBeNull() // sem contatos, não pergunta
    fireEvent.change(screen.getByLabelText('Destino de Novo Lead'), { target: { value: 'consulta' } })
    await act(async () => { fireEvent.click(screen.getByText('Salvar etapas')) })
    const [url, body] = state.calls[0]
    expect(url).toBe('/pipeline/apply')
    expect(body.stages.map(s => s.key)).toEqual(['novo', 'consulta', 'compareceu', 'orcamento', 'negociacao', 'tratamento', 'nao_fechou'])
    expect(body.map).toMatchObject({ lead: 'consulta', prop: 'orcamento', closed: 'tratamento', lost: 'nao_fechou', qual: 'consulta' })
    expect(onSaved).toHaveBeenCalled(); expect(onClose).toHaveBeenCalled()
  })
  it('avisa quando ganho vai para etapa que não é de ganho', async () => {
    render(<StageEditor stages={OLD} counts={{ closed: 2 }} ownerUserId="u1" onClose={vi.fn()} />)
    await flush()
    fireEvent.click(screen.getByLabelText('Remover Fechado'))
    expect(screen.getByLabelText('Destino de Fechado').value).toBe('lead')
    expect(screen.getByText(/datas de fechamento deles serão apagadas/)).toBeTruthy()
  })
  it('sem a migração: só cai no salvamento antigo se ninguém precisa mudar de etapa', async () => {
    state.post = Object.assign(new Error('x'), { response: { status: 503, data: { error: 'Para trocar o funil com segurança, rode supabase/pipeline_templates.sql no Supabase.' } } })
    const { unmount } = render(<StageEditor stages={OLD} counts={{ lead: 5 }} ownerUserId="u1" onClose={vi.fn()} />)
    await flush()
    fireEvent.change(screen.getByLabelText('Nome da etapa 1'), { target: { value: 'Entrada' } })
    await act(async () => { fireEvent.click(screen.getByText('Salvar etapas')) })
    expect(saveStages).toHaveBeenCalled()
    unmount()

    saveStages.mockClear()
    render(<StageEditor stages={OLD} counts={{ lead: 5 }} ownerUserId="u1" onClose={vi.fn()} />)
    await flush()
    fireEvent.click(screen.getByLabelText('Remover Novo Lead'))
    await act(async () => { fireEvent.click(screen.getByText('Salvar etapas')) })
    expect(saveStages).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/pipeline_templates\.sql/)
  })
  it('funil sem etapa em aberto não salva', async () => {
    render(<StageEditor stages={[{ key: 'a', label: 'A', kind: 'open', color: '#111111', probability: 0 }]} ownerUserId="u1" onClose={vi.fn()} />)
    await flush()
    fireEvent.change(screen.getByLabelText('Tipo da etapa 1'), { target: { value: 'won' } })
    await act(async () => { fireEvent.click(screen.getByText('Salvar etapas')) })
    expect(state.calls).toHaveLength(0)
    expect(screen.getByRole('alert').textContent).toMatch(/em aberto/)
  })
})
