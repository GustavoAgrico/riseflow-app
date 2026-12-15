import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const fetchConversations = vi.fn()
vi.mock('@services/chatService', () => ({
  fetchConversations: (...a) => fetchConversations(...a),
  fetchMessages: vi.fn(async () => []), loadConversationMessages: vi.fn(async () => []),
  sendChatMessage: vi.fn(), markConversationRead: vi.fn(async () => {}), deleteConversation: vi.fn(), createConversation: vi.fn(),
}))
const auth = { user: { id: 'u1' }, isMember: false, memberRecord: null, ownerUserId: 'u1', loading: false, isDemoMode: false }
vi.mock('@context/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }))
// Dois canais conectados: era o caso em que a sincronização antiga falhava.
vi.mock('@/lib/supabase', () => {
  const q = new Proxy(() => {}, { get: (_, k) => (k === 'then' ? (ok) => ok({ data: [{ type: 'whatsapp' }, { type: 'instagram' }], error: null }) : k === 'maybeSingle' || k === 'single' ? async () => ({ data: null, error: { message: 'multiple rows' } }) : () => q), apply: () => q })
  const ch = { on: () => ch, subscribe: () => ch }
  return { supabase: { from: () => q, channel: () => ch, removeChannel: () => {}, auth: { getSession: async () => ({ data: { session: null } }) } } }
})
vi.mock('@services/socket', () => ({ socket: { on: vi.fn(), off: vi.fn(), emit: vi.fn() } }))

import { Chat } from './Chat'

const conv = { id: 'c1', contact_name: 'Ana Souza', contact_phone: '5511900000001', last_message: 'Quero um orçamento', last_message_at: new Date().toISOString(), unread_count: 1, status: 'active' }
const open = () => render(<MemoryRouter><Chat /></MemoryRouter>)

describe('Chat — lista de conversas', () => {
  beforeEach(() => { fetchConversations.mockReset(); Element.prototype.scrollIntoView = vi.fn() })

  it('mostra as conversas salvas ao abrir, sem clicar em nada', async () => {
    fetchConversations.mockResolvedValue([conv])
    open()
    expect((await screen.findAllByText('Ana Souza')).length).toBeGreaterThan(0)
  })

  it('avisa quando o carregamento falha e "Atualizar" traz a lista', async () => {
    fetchConversations.mockRejectedValueOnce(new Error('rede'))
    open()
    await screen.findByText(/Clique em Atualizar conversas/)
    fetchConversations.mockResolvedValue([conv])
    fireEvent.click(screen.getByRole('button', { name: /Atualizar conversas/ }))
    await waitFor(() => expect(screen.getAllByText('Ana Souza').length).toBeGreaterThan(0))
    expect(screen.getByText('1 conversa na lista')).toBeTruthy()
  })
})
