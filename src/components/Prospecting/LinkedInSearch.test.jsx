import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const { api, state } = vi.hoisted(() => {
  const state = { calls: [], status: { available: true, usage: { used: 3, limit: 900, left: 897 } }, job: null }
  const reply = (method, url, body) => {
    state.calls.push({ method, url, body })
    if (url === '/prospecting/linkedin/status') return Promise.resolve({ data: state.status })
    if (url === '/prospecting/linkedin/search') {
      return Promise.resolve({ data: { terms: body.terms, usage: { used: 5, limit: 900, left: 895 }, stats: { buscas: 2 }, leads: [
        { key: 'li:ana', name: 'Ana Mentora', linkedin: 'https://www.linkedin.com/in/ana', phone: '+5511900000000', igUsername: 'ana.m', instagram: 'https://www.instagram.com/ana.m/', tier: 'A', icpScore: 90, icpReasons: [], liProfile: { headline: 'Mentora de Carreira', followers: 30000, phoneVia: 'instagram' } },
        { key: 'li:beto', name: 'Beto', linkedin: 'https://www.linkedin.com/in/beto', phone: '', tier: 'C', icpScore: 30, icpReasons: [], liProfile: { headline: 'Consultor', followers: 900 } },
      ] } })
    }
    if (url === '/prospecting/instagram/crawl') {
      if (method === 'POST') { state.job = { id: 'j1', status: 'rodando', label: 'Instagram · varredura @ref', target: Number(body.target), lookups: 0, queued: 1, stats: { qualificados: 0, ouro: 0 }, saved: { added: 0 }, qualified: [], notes: [] }; return Promise.resolve({ data: { job: state.job } }) }
      return Promise.resolve({ data: { job: state.job } })
    }
    if (url === '/prospecting/saved') return Promise.resolve({ data: { added: body.leads.length, updated: 0 } })
    return Promise.resolve({ data: {} })
  }
  return { state, api: { get: (url, cfg) => reply('GET', url, cfg?.params), post: (url, body) => reply('POST', url, body), delete: (url) => reply('DELETE', url) } }
})
vi.mock('@services/api', () => ({ default: api, api }))

import { LinkedInSearch } from './LinkedInSearch'
import { InstagramCrawl } from './InstagramCrawl'

describe('Prospecção → LinkedIn', () => {
  beforeEach(() => { state.calls = []; state.job = null; state.status = { available: true, usage: { used: 3, limit: 900, left: 897 } } })

  it('sem chave do buscador explica como ligar', async () => {
    state.status = { available: false }
    render(<LinkedInSearch />)
    expect(await screen.findByRole('region', { name: 'LinkedIn não configurado' })).toBeTruthy()
    expect(screen.getByText(/BRAVE_SEARCH_KEY/)).toBeTruthy()
  })

  it('busca, pré-seleciona os bons e salva com origem linkedin', async () => {
    const onSaved = vi.fn()
    render(<LinkedInSearch onSaved={onSaved} />)
    await screen.findByText(/897 buscas grátis/)
    fireEvent.change(screen.getByLabelText(/Cargo ou oferta/), { target: { value: 'mentora de carreira, consultor financeiro' } })
    fireEvent.click(screen.getByRole('button', { name: /Buscar no LinkedIn/ }))
    expect(await screen.findByText('Ana Mentora')).toBeTruthy()
    const call = state.calls.find(c => c.url === '/prospecting/linkedin/search')
    expect(call.body.terms).toEqual(['mentora de carreira', 'consultor financeiro'])
    expect(screen.getByText(/via Instagram/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Salvar em Meus leads/ }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    const save = state.calls.find(c => c.url === '/prospecting/saved')
    expect(save.body.source).toBe('linkedin')
    expect(save.body.leads.map(l => l.key)).toEqual(['li:ana']) // Tier C fica de fora
  })
})

describe('Prospecção → Instagram → Varredura grátis', () => {
  beforeEach(() => { state.calls = []; state.job = null })

  it('começa a varredura com sementes, hashtags e regras', async () => {
    render(<InstagramCrawl />)
    fireEvent.change(screen.getByLabelText(/@perfis de referência/), { target: { value: '@ref.um, instagram.com/ref.dois' } })
    fireEvent.change(screen.getByLabelText(/Hashtags/), { target: { value: '#mentoriadevendas' } })
    fireEvent.click(screen.getByRole('button', { name: /Começar varredura/ }))
    expect(await screen.findByLabelText('Andamento da varredura')).toBeTruthy()
    const call = state.calls.find(c => c.method === 'POST' && c.url === '/prospecting/instagram/crawl')
    expect(call.body).toMatchObject({ seeds: ['ref.um', 'ref.dois'], hashtags: ['mentoriadevendas'], target: 50, rules: { minFollowers: 10000, maxFollowers: 500000, requireWhatsapp: true } })
    expect(screen.getByRole('button', { name: /Parar/ })).toBeTruthy()
  })

  it('não começa sem semente nem hashtag', async () => {
    render(<InstagramCrawl />)
    fireEvent.click(screen.getByRole('button', { name: /Começar varredura/ }))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(state.calls.some(c => c.method === 'POST')).toBe(false)
  })
})
