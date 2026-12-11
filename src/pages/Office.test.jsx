import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const calls = []
let fail = null
vi.mock('@services/api', () => ({
  default: { post: (u) => { calls.push(u); return fail ? Promise.reject(fail) : Promise.resolve({ data: { ok: true } }) } },
}))
vi.mock('@components/Layout/Layout', () => ({ Layout: ({ children }) => <div>{children}</div> }))
vi.mock('@context/AuthContext', () => ({ useAuth: () => ({ isDemoMode: false }) }))

import { Office } from './Office'

const view = (url) => render(<MemoryRouter initialEntries={[url]}><Office /></MemoryRouter>)
beforeEach(() => { calls.length = 0; fail = null })

describe('Escritório virtual', () => {
  it('com código: mostra o código, aprova e confirma', async () => {
    view('/escritorio?code=abcd2345')
    expect(screen.getByText('ABCD2345')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Conectar' }))
    await waitFor(() => expect(screen.getByText(/Conectado\./)).toBeTruthy())
    expect(calls).toEqual(['/office/pair/ABCD2345/approve'])
  })
  it('código vencido: mostra o erro do servidor', async () => {
    fail = { response: { data: { error: 'Código vencido ou inválido.' } } }
    view('/escritorio?code=ZZZZZZZZ')
    fireEvent.click(screen.getByRole('button', { name: 'Conectar' }))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByText('Código vencido ou inválido.')).toBeTruthy()
  })
  it('sem código: só as instruções, sem botão de conectar', () => {
    view('/escritorio')
    expect(screen.getByText('node scripts/habblaud-ponte.mjs')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Conectar' })).toBeNull()
  })
})
