import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const api = vi.hoisted(() => ({ list: vi.fn(), accept: vi.fn(), decline: vi.fn() }))
vi.mock('@services/teamInvites', () => ({ teamInvites: api }))
let auth
vi.mock('@context/AuthContext', () => ({ useAuth: () => auth }))
import { TeamInvitePrompt } from './TeamInvitePrompt'

beforeEach(() => {
  vi.clearAllMocks(); sessionStorage.clear()
  auth = { user: { id: 'u1' }, isDemoMode: false, isMember: false }
  api.list.mockResolvedValue([{ id: 'c1', role: 'Atendente', company: 'Clínica', invited_by: 'dono@ex.com' }])
  api.accept.mockResolvedValue(); api.decline.mockResolvedValue()
})

describe('convite de equipe', () => {
  it('mostra quem convidou e só aceita no clique', async () => {
    render(<TeamInvitePrompt />)
    expect(await screen.findByText('dono@ex.com')).toBeInTheDocument()
    expect(api.accept).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText(/Aceitar e entrar/))
    await waitFor(() => expect(api.accept).toHaveBeenCalledWith('c1'))
  })
  it('recusar fecha; erro fica na tela', async () => {
    api.decline.mockRejectedValueOnce(new Error('Sem conexão'))
    render(<TeamInvitePrompt />)
    fireEvent.click(await screen.findByText('Recusar'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Sem conexão')
    fireEvent.click(screen.getByText('Recusar'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
  it('quem já é membro ou está no demo não é perguntado', () => {
    auth = { ...auth, isMember: true }
    render(<TeamInvitePrompt />)
    expect(api.list).not.toHaveBeenCalled()
  })
})
