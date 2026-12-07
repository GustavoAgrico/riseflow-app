import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const { api, state } = vi.hoisted(() => {
  const state = { calls: [], profile: null, missing: false }
  const fail409 = () => Promise.reject(Object.assign(new Error('409'), { response: { data: { code: 'migration_missing' } } }))
  const api = {
    get: (url) => { state.calls.push({ m: 'GET', url }); return state.missing ? fail409() : Promise.resolve({ data: state.profile }) },
    put: (url, body) => {
      state.calls.push({ m: 'PUT', url, body })
      if (state.missing) return fail409()
      if (url === '/me/favorites') { state.profile = { ...state.profile, favorites: body.favorites }; return Promise.resolve({ data: state.profile }) }
      state.profile = { ...state.profile, ...body }
      return Promise.resolve({ data: state.profile })
    },
  }
  return { api, state }
})
vi.mock('@services/api', () => ({ default: api, api }))
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { updateUser: vi.fn().mockResolvedValue({}) } } }))
vi.mock('@components/Layout/Layout', () => ({ Layout: ({ children, title }) => <div><h1>{title}</h1>{children}</div> }))
let auth
vi.mock('@context/AuthContext', () => ({ useAuth: () => auth }))

import { ProfileProvider } from '@context/ProfileContext'
import { Profile } from './Profile'

const wrap = () => render(<MemoryRouter><ProfileProvider><Profile /></ProfileProvider></MemoryRouter>)

beforeEach(() => {
  state.calls.length = 0
  state.missing = false
  state.profile = {
    person: 'm:1', display_name: null, fallback_name: 'Ana Lima', job_title: null, phone: null, avatar: null, start_page: null,
    favorites: [
      { type: 'page', id: '/chat', label: 'Chat', path: '/chat' },
      { type: 'client', id: 'c1', label: 'Clínica Sorriso', path: '/crm?abrir=c1' },
      { type: 'page', id: '/billing', label: 'Cobranças', path: '/billing' },
    ],
  }
  auth = { user: { id: 'u1', email: 'ana@ex.com', user_metadata: {} }, isDemoMode: false, loading: false, role: 'Atendente', canAccess: (p) => p !== '/billing' && p !== '/settings' }
  try { localStorage.clear() } catch {}
})

describe('Meu perfil', () => {
  it('mostra nome de reserva, cargo do acesso e favoritos (sem acesso aparece apagado)', async () => {
    wrap()
    expect(await screen.findByDisplayValue('Ana Lima')).toBeInTheDocument()
    expect(screen.getAllByText('Atendente').length).toBeGreaterThan(0)
    expect(screen.getByText('Clínica Sorriso')).toBeInTheDocument()
    expect(screen.getByText(/seu cargo não abre esta página/)).toBeInTheDocument()
    expect(screen.getByText(/Esqueci minha senha/)).toBeInTheDocument()
  })

  it('salva nome, cargo e página inicial', async () => {
    wrap()
    const nameBox = await screen.findByDisplayValue('Ana Lima')
    fireEvent.change(nameBox, { target: { value: 'Ana L.' } })
    fireEvent.change(screen.getByLabelText('Cargo ou função'), { target: { value: 'Consultora' } })
    fireEvent.change(screen.getByLabelText(/Página inicial/), { target: { value: '/chat' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Salvar perfil/ })) })
    expect(state.calls.find(c => c.m === 'PUT' && c.url === '/me').body).toEqual({ display_name: 'Ana L.', job_title: 'Consultora', phone: '', start_page: '/chat' })
    expect(await screen.findByText('Perfil salvo.')).toBeInTheDocument()
  })

  it('reordena e remove favoritos', async () => {
    wrap()
    await screen.findByText('Clínica Sorriso')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Subir Clínica Sorriso' })) })
    expect(state.calls.filter(c => c.url === '/me/favorites').at(-1).body.favorites.map(f => f.id)).toEqual(['c1', '/chat', '/billing'])
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Tirar Chat dos favoritos' })) })
    expect(state.calls.filter(c => c.url === '/me/favorites').at(-1).body.favorites.map(f => f.id)).toEqual(['c1', '/billing'])
  })

  it('sem a migração: avisa e guarda favoritos só neste navegador', async () => {
    state.missing = true
    wrap()
    expect(await screen.findByText(/supabase\/user_profiles.sql/)).toBeInTheDocument()
  })
})
