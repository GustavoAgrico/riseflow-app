import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const fetchConversations = vi.fn(), sendChatMedia = vi.fn()
const cloud = { status: { connected: false }, window: { official: false, open: true } }
vi.mock('@services/whatsappCloudService', () => ({ getWhatsAppCloudStatus: async () => cloud.status, getWindow: async () => cloud.window, listOfficialTemplates: async () => [], whatsappCloudErrorMessage: (e) => e.message }))
vi.mock('@services/chatService', () => ({
  fetchConversations: (...a) => fetchConversations(...a),
  fetchMessages: vi.fn(async () => []), loadConversationMessages: vi.fn(async () => []),
  sendChatMessage: vi.fn(), sendChatMedia: (...a) => sendChatMedia(...a), markConversationRead: vi.fn(async () => {}), deleteConversation: vi.fn(), createConversation: vi.fn(),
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
vi.mock('@services/metaService', () => ({ getDirectAccess: async () => ({ state: 'blocked', message: 'Falta a Meta aprovar' }) }))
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

  it('separa por plataforma e lembra a aba escolhida', async () => {
    const insta = { ...conv, id: 'c2', contact_name: 'Bia Insta', contact_phone: 'ig17841400000000001', unread_count: 0 }
    fetchConversations.mockResolvedValue([conv, insta])
    open()
    await screen.findAllByText('Bia Insta')
    fireEvent.click(screen.getByRole('tab', { name: /Instagram/ }))
    expect(screen.getAllByTitle('Excluir conversa').length).toBeGreaterThan(0)
    expect(screen.queryByText('Bia Insta')).toBeTruthy()
    expect(document.querySelectorAll('[data-channel="whatsapp"]').length).toBe(0)
    expect(document.querySelectorAll('[data-channel="instagram"]').length).toBe(1)
    expect(localStorage.getItem('rf_chat_channel')).toBe('instagram')
    localStorage.clear()
  })

  it('aba Instagram vazia explica que falta a aprovação da Meta', async () => {
    fetchConversations.mockResolvedValue([conv])
    open()
    await screen.findAllByText('Ana Souza')
    fireEvent.click(screen.getByRole('tab', { name: /Instagram/ }))
    expect(await screen.findByText('Falta a Meta aprovar')).toBeTruthy()
    localStorage.clear()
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

  it('arquivo só aparece como enviado quando sai; se falhar, diz o motivo', async () => {
    URL.createObjectURL = () => 'blob:x'
    fetchConversations.mockResolvedValue([conv])
    const { container } = open()
    fireEvent.click((await screen.findAllByText('Ana Souza'))[0])
    const input = await waitFor(() => { const el = container.querySelector('input[type=file]'); expect(el).toBeTruthy(); return el })
    const pdf = new File(['x'], 'proposta.pdf', { type: 'application/pdf' })
    sendChatMedia.mockRejectedValueOnce(new Error('WhatsApp desconectado'))
    fireEvent.change(input, { target: { files: [pdf] } })
    expect(await screen.findByText('Não enviada: WhatsApp desconectado')).toBeTruthy()
    sendChatMedia.mockResolvedValueOnce({ id: 'm9', content: 'proposta.pdf' })
    fireEvent.change(input, { target: { files: [pdf] } })
    await waitFor(() => expect(sendChatMedia).toHaveBeenCalledTimes(2))
    expect(sendChatMedia.mock.calls[1][1]).toMatchObject({ kind: 'document', filename: 'proposta.pdf' })
    expect(screen.getAllByText(/Não enviada/)).toHaveLength(1)
  })

  it('oficial fora das 24 h: avisa e oferece o modelo aprovado', async () => {
    cloud.status = { connected: true }; cloud.window = { official: true, open: false }
    fetchConversations.mockResolvedValue([conv])
    open()
    fireEvent.click((await screen.findAllByText('Ana Souza'))[0])
    fireEvent.click(await screen.findByRole('button', { name: 'Enviar modelo' }))
    expect(await screen.findByText(/Nenhum modelo aprovado ainda/)).toBeTruthy()
    cloud.status = { connected: false }
  })
})
