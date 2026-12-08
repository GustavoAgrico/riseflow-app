import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const { api, state } = vi.hoisted(() => {
  const state = { calls: [], status: { connected: true, username: 'minhaconta', used: 2, limit: 30 } }
  const reply = (method, url, body) => {
    state.calls.push({ method, url, body })
    if (url === '/prospecting/instagram/status') return Promise.resolve({ data: state.status })
    if (url === '/prospecting/instagram/hashtag') {
      return Promise.resolve({ data: { hashtag: 'estetica', posts: [{ id: 'm1', caption: 'com @clinica.bella', likes: 10, comments: 1, permalink: 'https://instagram.com/p/1', mentions: ['clinica.bella'] }], candidates: [{ username: 'clinica.bella', mentions: 1 }], usage: { used: 3, limit: 30 } } })
    }
    if (url === '/prospecting/instagram/profile') {
      return Promise.resolve({ data: { leads: [
        { key: 'ig:clinica.bella', igUsername: 'clinica.bella', name: 'Clínica Bella', instagram: 'https://www.instagram.com/clinica.bella/', phone: '+5543999990000', tier: 'A', icpScore: 80, icpReasons: [], igProfile: { followers: 5000, engagement: 3.1 } },
        { key: 'ig:fraca', igUsername: 'fraca', name: '@fraca', instagram: 'https://www.instagram.com/fraca/', phone: '', tier: 'C', icpScore: 10, icpReasons: [], igProfile: { followers: 120, engagement: 0.2 } },
      ], failures: [{ username: 'sumiu', error: 'Perfil não encontrado' }] } })
    }
    if (url === '/prospecting/saved') return Promise.resolve({ data: { added: body.leads.length, updated: 0 } })
    return Promise.resolve({ data: {} })
  }
  return { state, api: { get: (url, cfg) => reply('GET', url, cfg?.params), post: (url, body) => reply('POST', url, body) } }
})
vi.mock('@services/api', () => ({ default: api, api }))

import { InstagramSearch, parseUsernames } from './InstagramSearch'

const wrap = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>)

describe('Prospecção → Instagram', () => {
  beforeEach(() => { state.calls = []; state.status = { connected: true, username: 'minhaconta', used: 2, limit: 30 } })

  it('lê @, links e listas misturadas', () => {
    expect(parseUsernames('@Clinica.Bella, instagram.com/estetica_sp/\n@clinica.bella  %%% ')).toEqual(['clinica.bella', 'estetica_sp'])
  })

  it('sem Instagram conectado, manda para Integrações', async () => {
    state.status = { connected: false }
    wrap(<InstagramSearch />)
    expect(await screen.findByText('Conecte o Instagram para buscar leads')).toBeTruthy()
    expect(screen.getByRole('link', { name: /Conectar em Integrações/ }).getAttribute('href')).toBe('/integrations')
  })

  it('hashtag → perfis citados → analisa → salva só os escolhidos em Meus leads', async () => {
    const onSaved = vi.fn()
    wrap(<InstagramSearch onSaved={onSaved} />)
    expect(await screen.findByText('2 de 30 hashtags nesta semana')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Hashtag'), { target: { value: '#estetica' } })
    fireEvent.click(screen.getByRole('button', { name: /Buscar hashtag/ }))
    expect(await screen.findByText('1 perfis citados em #estetica')).toBeTruthy()
    expect(screen.getByText('3 de 30 hashtags nesta semana')).toBeTruthy()
    expect(state.calls.find(c => c.url === '/prospecting/instagram/hashtag').body).toEqual({ hashtag: 'estetica', kind: 'recent' })

    fireEvent.click(screen.getByRole('button', { name: /Analisar 1 perfis/ }))
    expect(await screen.findByText('Perfis qualificados')).toBeTruthy()
    expect(state.calls.find(c => c.url === '/prospecting/instagram/profile').body).toEqual({ usernames: ['clinica.bella'], foundVia: '#estetica' })
    // Tier C começa desmarcado; a falha aparece à parte.
    expect(screen.getByRole('checkbox', { name: 'Selecionar @clinica.bella' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('checkbox', { name: 'Selecionar @fraca' }).getAttribute('aria-checked')).toBe('false')
    expect(screen.getByText('1 perfil(s) não consultado(s)')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Salvar em Meus leads/ }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    const save = state.calls.find(c => c.url === '/prospecting/saved')
    expect(save.body.source).toBe('instagram')
    expect(save.body.searchLabel).toBe('#estetica')
    expect(save.body.leads.map(l => l.igUsername)).toEqual(['clinica.bella'])
    expect(screen.getByText(/1 novo\(s\) em "Meus leads"/)).toBeTruthy()
  })

  it('modo demo: mostra exemplos e não chama o servidor', async () => {
    wrap(<InstagramSearch demo />)
    fireEvent.change(screen.getByLabelText('Hashtag'), { target: { value: 'clinicaestetica' } })
    fireEvent.click(screen.getByRole('button', { name: /Buscar hashtag/ }))
    fireEvent.click(await screen.findByRole('button', { name: /Analisar 3 perfis/ }))
    expect(await screen.findByRole('checkbox', { name: 'Selecionar @clinica.bellavita' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Salvar em Meus leads/ }))
    expect(await screen.findByText(/salvos em "Meus leads" \(demonstração\)/)).toBeTruthy()
    expect(state.calls).toHaveLength(0)
  })
})
