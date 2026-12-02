import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const calls = []
let routes = {}
const reply = (method, url, body) => {
  calls.push({ method, url, body })
  const h = routes[`${method} ${url}`]
  if (h instanceof Error) return Promise.reject(h)
  if (!h) return Promise.resolve({ data: {} })
  return Promise.resolve({ data: typeof h === 'function' ? h(body) : h })
}
vi.mock('@services/api', () => {
  const api = { get: (u) => reply('GET', u), post: (u, b) => reply('POST', u, b), put: (u, b) => reply('PUT', u, b) }
  return { default: api, api }
})

import { SkillRouting, DEMO_ROUTING } from './SkillRouting'
import { LeadAssigned } from '@components/TeamNudge'

const SUMMARY = JSON.parse(JSON.stringify(DEMO_ROUTING))
beforeEach(() => {
  calls.length = 0
  routes = { 'GET /routing/summary': JSON.parse(JSON.stringify(SUMMARY)) }
})

describe('Distribuição por habilidade', () => {
  it('mostra situação, habilidades, regras, espera e histórico', async () => {
    render(<SkillRouting />)
    expect(await screen.findByText('Distribuição automática ligada')).toBeInTheDocument()
    expect(screen.getAllByText('espanhol').length).toBeGreaterThan(0)
    expect(screen.getByLabelText('Palavras-chave da fila Vendas')).toHaveValue('preço, valor, orçamento, implante')
    expect(screen.getByText('Esperando responsável')).toBeInTheDocument()
    expect(screen.getByText(/habilidade: espanhol · menos ocupado/)).toBeInTheDocument()
  })

  it('desliga a distribuição', async () => {
    routes['PUT /routing/settings'] = (b) => ({ ...SUMMARY.settings, ...b })
    render(<SkillRouting />)
    fireEvent.click(await screen.findByRole('switch', { name: 'Distribuição automática' }))
    await waitFor(() => expect(calls.find(c => c.method === 'PUT')).toMatchObject({ url: '/routing/settings', body: { enabled: false } }))
    expect(await screen.findByText('Distribuição automática desligada')).toBeInTheDocument()
  })

  it('adiciona habilidade a uma pessoa', async () => {
    render(<SkillRouting />)
    const input = await screen.findByLabelText('Nova habilidade de Mariana Oliveira')
    fireEvent.change(input, { target: { value: 'Libras' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(calls.find(c => c.method === 'PUT')).toMatchObject({ url: '/routing/members/d3/skills', body: { skills: ['clareamento', 'Libras'] } }))
  })

  it('exige habilidade e canal numa fila e salva', async () => {
    routes['PUT /routing/queues/dq1'] = (b) => ({ ...SUMMARY.queues[1], ...b, keywords: [] })
    render(<SkillRouting />)
    const rules = await screen.findByLabelText('Regras da fila Suporte Geral')
    fireEvent.click(rules.querySelector('button[aria-pressed]')) // 1ª habilidade do catálogo (clareamento)
    fireEvent.click(screen.getAllByRole('button', { name: /Instagram/ })[1])
    fireEvent.click(screen.getByRole('button', { name: /Salvar regras de Suporte Geral/ }))
    await waitFor(() => expect(calls.find(c => c.method === 'PUT')).toMatchObject({ url: '/routing/queues/dq1', body: { skills: ['clareamento'], channels: ['instagram'], keywords: '' } }))
  })

  it('testa para quem iria o lead e atribui quem está esperando', async () => {
    routes['POST /routing/simulate'] = { status: 'assigned', queue: { name: 'Vendas' }, member: { name: 'Ana Paula Silva' }, reason: 'Fila Vendas (implante) · habilidade: espanhol' }
    routes['POST /routing/assign'] = { ok: true }
    render(<SkillRouting />)
    fireEvent.click(await screen.findByRole('button', { name: /Testar/ }))
    expect(await screen.findByText('→ Ana Paula Silva')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Atribuir Roberto Lima'), { target: { value: 'd2' } })
    await waitFor(() => expect(calls.find(c => c.url === '/routing/assign')?.body).toEqual({ conversationId: 'w1', memberId: 'd2' }))
  })

  it('somente leitura não mostra edição', async () => {
    render(<SkillRouting readOnly />)
    await screen.findByText('Distribuição automática ligada')
    expect(screen.queryByLabelText(/Nova habilidade/)).toBeNull()
    expect(screen.queryByLabelText(/Atribuir/)).toBeNull()
  })

  it('sem a migração mostra como ativar', async () => {
    routes['GET /routing/summary'] = Object.assign(new Error('409'), { response: { data: { code: 'migration_missing' } } })
    render(<SkillRouting />)
    expect(await screen.findByText(/supabase\/lead_routing.sql/)).toBeInTheDocument()
  })
})

describe('Aviso de lead para a pessoa', () => {
  it('mostra o contato e abre o atendimento', () => {
    const onOpen = vi.fn()
    render(<LeadAssigned lead={{ contactName: 'Juliana', queueName: 'Vendas', text: 'quanto custa?' }} onOpen={onOpen} onClose={() => {}} />)
    expect(screen.getByText('Novo lead para você · Vendas')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Atender agora/ }))
    expect(onOpen).toHaveBeenCalled()
  })
})
