import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const { api, state } = vi.hoisted(() => {
  const state = { calls: [], items: [], summary: null, missing: false }
  const reply = (method, url, body) => {
    state.calls.push({ method, url, body })
    if (state.missing) return Promise.reject(Object.assign(new Error('409'), { response: { data: { code: 'migration_missing' } } }))
    if (method === 'GET' && url === '/prospecting/outreach/summary') return Promise.resolve({ data: state.summary })
    if (method === 'GET' && url === '/prospecting/outreach') return Promise.resolve({ data: state.items.filter(i => (body?.status === 'fila' ? ['aprovado', 'enviando'].includes(i.status) : i.status === body?.status)) })
    if (method === 'GET' && url === '/prospecting/outreach/identity') return Promise.resolve({ data: state.identity })
    if (method === 'PUT' && url === '/prospecting/outreach/identity') { state.summary.identity = body; return Promise.resolve({ data: { identity: body, updated: 11 } }) }
    if (url === '/prospecting/outreach/approve') return Promise.resolve({ data: { approved: body.ids.length } })
    return Promise.resolve({ data: { ok: true } })
  }
  return { state, api: { get: (u, c) => reply('GET', u, c?.params), post: (u, b) => reply('POST', u, b), put: (u, b) => reply('PUT', u, b), patch: (u, b) => reply('PATCH', u, b) } }
})
vi.mock('@services/api', () => ({ default: api, api }))
vi.mock('@services/socket', () => { const s = { on: () => {}, off: () => {} }; return { default: s, socket: s } })

import { Outreach, DEMO_OUTREACH, MODELS } from './Outreach'
import { SenderDialog } from './SenderDialog'
import { skippedText } from '@lib/outreach'

const SETTINGS = { daily_limit: 20, start_hour: 9, end_hour: 18, weekdays_only: true, min_gap_minutes: 4, followup_days: 3, template: '', followup_template: '', paused: false }
const wrap = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>)

beforeEach(() => {
  state.calls.length = 0
  state.missing = false
  state.identity = { company: '', sender: '', suggested: 'Studio Sol' }
  state.items = JSON.parse(JSON.stringify(DEMO_OUTREACH))
  state.summary = { settings: SETTINGS, counts: { rascunho: 3, aprovado: 1, enviando: 0, enviado: 1, respondeu: 1, falhou: 0, cancelado: 0, bloqueado: 1 }, sentToday: 3, inWindow: true, replyRate: 50 }
})

describe('Abordagem com aprovação', () => {
  it('mostra situação, contadores e rascunhos com a origem', async () => {
    wrap(<Outreach />)
    expect(await screen.findByText('Clínica Sorriso Londrina')).toBeInTheDocument()
    expect(screen.getByText('Enviando')).toBeInTheDocument()
    expect(screen.getByText('50%')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Para aprovar 3/ })).toBeInTheDocument()
    expect(screen.getByText('Diagnóstico IA')).toBeInTheDocument()
    expect(screen.getByText('Follow-up')).toBeInTheDocument()
  })

  it('edita a mensagem e aprova uma; "Aprovar todas" aprova o resto', async () => {
    wrap(<Outreach />)
    const box = await screen.findByLabelText('Mensagem para Odonto Prime')
    fireEvent.change(box, { target: { value: 'Oi! Mensagem nova para a Odonto Prime.' } })
    await act(async () => { fireEvent.blur(box) })
    expect(state.calls.find(c => c.method === 'PATCH')).toMatchObject({ url: '/prospecting/outreach/o2', body: { message: 'Oi! Mensagem nova para a Odonto Prime.' } })

    await act(async () => { fireEvent.click(screen.getByLabelText('Aprovar mensagem para Clínica Sorriso Londrina')) })
    expect(state.calls.find(c => c.url === '/prospecting/outreach/approve').body).toEqual({ ids: ['o1'] })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Aprovar todas \(3\)/ })) })
    expect(state.calls.filter(c => c.url === '/prospecting/outreach/approve').at(-1).body).toEqual({ ids: ['o1', 'o2', 'o3'] })
    expect(await screen.findByText(/3 aprovadas: saem devagar/)).toBeInTheDocument()
  })

  it('pausa o envio e salva as regras', async () => {
    wrap(<Outreach />)
    const pause = await screen.findByRole('button', { name: /Pausar envio/ })
    await act(async () => { fireEvent.click(pause) })
    expect(state.calls.find(c => c.method === 'PUT').body).toEqual({ paused: true })
    fireEvent.click(screen.getByRole('button', { name: /Regras de envio/ }))
    fireEvent.change(screen.getByLabelText('Por dia (máx.)'), { target: { value: '10' } })
    fireEvent.change(screen.getByLabelText('Follow-up'), { target: { value: '0' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Salvar regras/ })) })
    expect(state.calls.filter(c => c.method === 'PUT').at(-1).body).toMatchObject({ daily_limit: 10, followup_days: 0, start_hour: 9 })
  })

  it('modelo Empresarial preenche os campos e reescreve os rascunhos', async () => {
    wrap(<Outreach />)
    fireEvent.click(await screen.findByRole('button', { name: /Regras de envio/ }))
    fireEvent.click(screen.getByRole('button', { name: /Empresarial/ }))
    expect(screen.getByLabelText('Modelo da 1ª mensagem (opcional)').value).toBe(MODELS[0].template)
    expect(screen.getByLabelText('Modelo do follow-up (opcional)').value).toMatch(/pode me indicar/)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Salvar e reescrever rascunhos/ })) })
    expect(state.calls.filter(c => c.method === 'PUT').at(-1).body).toMatchObject({ template: MODELS[0].template })
    expect(state.calls.some(c => c.method === 'POST' && c.url === '/prospecting/outreach/apply-template')).toBe(true)
  })

  it('aba Responderam mostra a resposta do lead', async () => {
    wrap(<Outreach />)
    fireEvent.click(await screen.findByRole('button', { name: /Responderam 1/ }))
    expect(await screen.findByText(/Temos interesse sim/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Abrir conversa/ })).toBeInTheDocument()
  })

  it('pede o nome da empresa, salva e deixa trocar depois', async () => {
    state.summary.identity = { company: '', sender: '', suggested: '' }
    state.items[0].message = 'Oi! Sou da [Sua Empresa]. Podemos conversar?'
    wrap(<Outreach />)
    expect(await screen.findByText('Falta preencher')).toBeInTheDocument()
    const save = screen.getByRole('button', { name: /Salvar e corrigir mensagens/ })
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Nome da sua empresa'), { target: { value: ' Studio Sol ' } })
    await act(async () => { fireEvent.click(save) })
    expect(state.calls.find(c => c.method === 'PUT')).toMatchObject({ url: '/prospecting/outreach/identity', body: { company: 'Studio Sol', sender: '' } })
    expect(await screen.findByText(/11 mensagens corrigidas/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Trocar nome/ }))
    expect(screen.getByLabelText('Nome da sua empresa')).toHaveValue('Studio Sol')
  })

  it('janela "em nome de quem" vem com o nome sugerido e devolve o escolhido', async () => {
    const onConfirm = vi.fn()
    render(<SenderDialog count={3} onConfirm={onConfirm} onClose={() => {}} />)
    const box = await screen.findByLabelText('Nome da sua empresa')
    expect(box).toHaveValue('Studio Sol')
    fireEvent.change(box, { target: { value: 'Outra Marca' } })
    fireEvent.click(screen.getByRole('button', { name: /Escrever 3 mensagens/ }))
    expect(onConfirm).toHaveBeenCalledWith({ company: 'Outra Marca', sender: '' })
  })

  it('sem a migração explica como ativar', async () => {
    state.missing = true
    wrap(<Outreach />)
    expect(await screen.findByText(/supabase\/prospect_outreach.sql/)).toBeInTheDocument()
  })

  it('modo demo funciona sem servidor', async () => {
    wrap(<Outreach demo />)
    fireEvent.click(screen.getByLabelText('Aprovar mensagem para Odonto Prime'))
    expect(screen.queryByLabelText('Aprovar mensagem para Odonto Prime')).toBeNull()
    expect(state.calls).toHaveLength(0)
  })

  it('resume quem ficou de fora', () => {
    expect(skippedText([{ reason: 'número sem WhatsApp' }, { reason: 'número sem WhatsApp' }, { reason: 'já conversa com você no WhatsApp' }])).toBe('2 número sem WhatsApp · 1 já conversa com você no WhatsApp')
  })
})
