import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const { api, state } = vi.hoisted(() => {
  const state = { calls: [], fail: null }
  const api = {
    get: vi.fn(async (url, cfg) => {
      state.calls.push([url, cfg])
      if (url === '/me/export/preview') return { data: { items: [{ table: 'clients', label: 'Clientes e leads', rows: 240 }, { table: 'messages', label: 'Mensagens', rows: 310 }, { table: 'deals', label: 'Negócios adicionais', rows: 0 }] } }
      if (state.fail) throw state.fail
      return { data: new Blob(['{}'], { type: 'application/json' }), headers: { 'content-disposition': 'attachment; filename="riseflow-dados-2026-12-02.json"' } }
    }),
  }
  return { api, state }
})
vi.mock('@services/api', () => ({ default: api, api }))
let auth
vi.mock('@context/AuthContext', () => ({ useAuth: () => auth }))
import { DataExport } from './DataExport'

const wrap = () => render(<MemoryRouter><DataExport /></MemoryRouter>)
let saved
beforeEach(() => {
  state.calls.length = 0
  state.fail = null
  auth = { isDemoMode: false, isMember: false }
  saved = []
  URL.createObjectURL = vi.fn(() => 'blob:x')
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () { saved.push(this.download) })
})

describe('Configurações → Dados', () => {
  it('mostra o que vai no arquivo e baixa com o nome do servidor', async () => {
    wrap()
    expect(await screen.findByText('Clientes e leads')).toBeInTheDocument()
    expect(screen.queryByText('Negócios adicionais')).toBeNull() // tabela vazia não aparece
    const btn = screen.getByRole('button', { name: /Baixar meus dados \(JSON\) · 550 registros/ })
    await act(async () => { fireEvent.click(btn) })
    expect(state.calls.at(-1)).toEqual(['/me/export', { responseType: 'blob', timeout: 180000 }])
    expect(saved).toEqual(['riseflow-dados-2026-12-02.json'])
    expect(screen.getByText(/Arquivo baixado/)).toBeInTheDocument()
  })

  it('erro do servidor (em Blob) vira mensagem legível', async () => {
    state.fail = Object.assign(new Error('500'), { response: { data: new Blob([JSON.stringify({ error: 'Não foi possível gerar a exportação.' })]) } })
    wrap()
    await screen.findByText('Clientes e leads')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Baixar meus dados/ })) })
    expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível gerar a exportação.')
  })

  it('membro da equipe não exporta; demo baixa exemplo sem chamar a API', async () => {
    auth = { isDemoMode: false, isMember: true }
    const { unmount } = wrap()
    expect(screen.getByText(/Só o dono da conta pode exportar/)).toBeInTheDocument()
    expect(state.calls).toHaveLength(0)
    unmount()
    auth = { isDemoMode: true, isMember: false }
    wrap()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Baixar meus dados/ })) })
    expect(saved).toEqual(['riseflow-dados-demo.json'])
    expect(state.calls).toHaveLength(0)
  })
})
