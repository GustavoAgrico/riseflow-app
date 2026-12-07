import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act, within } from '@testing-library/react'

const { api, state } = vi.hoisted(() => {
  const state = { calls: [], status: null, putReply: null }
  const api = {
    get: vi.fn(async (url, cfg) => { state.calls.push(['GET', url, cfg?.params]); return { data: state.status } }),
    put: vi.fn(async (url, body) => { state.calls.push(['PUT', url, body]); const r = state.putReply?.(url, body); if (r?.error) throw r.error; return { data: r } }),
    delete: vi.fn(async (url) => { state.calls.push(['DELETE', url]); return { data: { removed: true } } }),
  }
  return { api, state }
})
vi.mock('@services/api', () => ({ default: api, api }))
import { AiKeysSettings } from './AiKeysSettings'

const STATUS = {
  gemini: { label: 'Gemini', set: false, hint: '' },
  groq: { label: 'Groq', set: true, hint: '••••Ab12' },
  claude: { label: 'Claude', set: true, hint: '••••9xYz', test: { ok: false, message: 'O provedor recusou a chave.' } },
  openai: { label: 'OpenAI', set: true, hint: '••••1TBA', mismatch: 'gemini' },
}
beforeEach(() => { state.calls.length = 0; state.status = STATUS; state.putReply = null })

describe('Chaves de IA na tela', () => {
  it('mostra só a máscara, a recusa e o aviso de campo errado', async () => {
    render(<AiKeysSettings />)
    const groq = await screen.findByTestId('key-groq')
    expect(within(groq).getByText('Configurada ••••Ab12')).toBeInTheDocument()
    expect(within(screen.getByTestId('key-claude')).getByText('Recusada')).toBeInTheDocument()
    expect(within(screen.getByTestId('key-openai')).getByText(/parece ser do Google Gemini/)).toBeInTheDocument()
    expect(within(screen.getByTestId('key-gemini')).getByText('Não configurada')).toBeInTheDocument()
    expect(screen.getByLabelText('Chave Google Gemini')).toHaveValue('') // nunca preenche com o valor
  })

  it('colou no campo errado: oferece salvar no certo', async () => {
    state.putReply = (url, body) => (url === '/ai-keys/openai'
      ? { error: Object.assign(new Error('x'), { response: { data: { error: 'Essa chave parece ser do Gemini (Google), não do OpenAI.', mismatch: 'gemini' } } }) }
      : { saved: true, hint: '••••cccc', test: { ok: true, message: 'Chave aceita.' } })
    render(<AiKeysSettings />)
    fireEvent.change(await screen.findByLabelText('Chave OpenAI'), { target: { value: 'AQ.Ab8RNcccccccccccccccccccccccc' } })
    await act(async () => { fireEvent.click(within(screen.getByTestId('key-openai')).getByRole('button', { name: /Testar e salvar/ })) })
    expect(screen.getByText(/parece ser do Gemini/)).toBeInTheDocument()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Salvar no Google Gemini' })) })
    expect(state.calls.filter(c => c[0] === 'PUT').map(c => c[1])).toEqual(['/ai-keys/openai', '/ai-keys/gemini'])
    expect(within(screen.getByTestId('key-gemini')).getByText('Chave aceita.')).toBeInTheDocument()
  })

  it('testar todas consulta o servidor com test=1', async () => {
    render(<AiKeysSettings />)
    const btn = await screen.findByRole('button', { name: /Testar todas/ })
    await act(async () => { fireEvent.click(btn) })
    expect(state.calls.some(c => c[0] === 'GET' && c[2]?.test === 1)).toBe(true)
  })
})
