// @vitest-environment jsdom
import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const api = vi.hoisted(() => ({ connectInstance: vi.fn(), getInstanceStatus: vi.fn(), getInstanceQr: vi.fn(), requestPairCode: vi.fn() }))
vi.mock('@/services/evolutionApi', () => api)
vi.mock('@/services/chatService', () => ({ syncWhatsAppChats: vi.fn(async () => 0) }))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@context/AuthContext', () => ({ useAuth: () => ({ user: null }) }))

import { WhatsAppModal, maskPhone } from './WhatsAppModal'
const status = (state, owner = '') => [{ instance: { state, status: state, owner } }]
const open = () => render(<MemoryRouter><WhatsAppModal onClose={() => {}} /></MemoryRouter>)

beforeEach(() => { vi.clearAllMocks(); api.getInstanceStatus.mockResolvedValue(status('close')); api.getInstanceQr.mockResolvedValue({ base64: 'data:image/png;base64,x' }) })

describe('conectar WhatsApp', () => {
  it('formata o número', () => {
    expect(maskPhone('11912345678')).toBe('(11) 91234-5678')
    expect(maskPhone('+55 11 91234-5678')).toBe('(11) 91234-5678')
    expect(maskPhone('1133334444')).toBe('(11) 3333-4444')
  })
  it('gera o código pelo número e mostra em duas partes', async () => {
    api.requestPairCode.mockResolvedValue({ code: 'MXK78BSN' })
    open()
    fireEvent.change(screen.getByLabelText(/Número do WhatsApp/), { target: { value: '11912345678' } })
    fireEvent.click(screen.getByText('Gerar código'))
    expect(await screen.findByText('MXK7-8BSN')).toBeTruthy()
    expect(api.requestPairCode).toHaveBeenCalledWith('(11) 91234-5678')
  })
  it('mostra o motivo quando o WhatsApp recusa', async () => {
    api.requestPairCode.mockRejectedValue({ response: { data: { error: 'O WhatsApp limitou os pedidos de código.' } } })
    open()
    fireEvent.change(screen.getByLabelText(/Número do WhatsApp/), { target: { value: '11912345678' } })
    fireEvent.click(screen.getByText('Gerar código'))
    expect((await screen.findByRole('alert')).textContent).toMatch(/limitou/)
  })
  it('QR aparece na outra aba', async () => {
    api.connectInstance.mockResolvedValue({ base64: `data:image/png;base64,${'a'.repeat(60)}` })
    open()
    fireEvent.click(screen.getByRole('tab', { name: /QR Code/ }))
    expect(await screen.findByAltText('QR Code do WhatsApp')).toBeTruthy()
  })
  it('caiu mas está pareado: não pede QR', async () => {
    api.getInstanceStatus.mockResolvedValue(status('reconnecting'))
    open()
    expect(await screen.findByText(/já está pareado/)).toBeTruthy()
  })
  it('conectou: conclui sozinho', async () => {
    api.getInstanceStatus.mockResolvedValue(status('open', '5511912345678@s.whatsapp.net'))
    open()
    await waitFor(() => expect(screen.getByText('WhatsApp Conectado!')).toBeTruthy())
  })
})
