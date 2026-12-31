import React, { Suspense } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { lazyPage, recoverChunk } from './lazyPage'

beforeEach(() => { sessionStorage.clear(); vi.stubGlobal('fetch', vi.fn(async () => new Response(''))) })
afterEach(() => vi.unstubAllGlobals())

describe('telas sob demanda', () => {
  it('só baixa a tela quando ela é aberta', async () => {
    const load = vi.fn(async () => ({ Chat: () => <p>tela do chat</p> }))
    const Chat = lazyPage(load, 'Chat')
    expect(load).not.toHaveBeenCalled()
    render(<Suspense fallback="carregando"><Chat /></Suspense>)
    expect(screen.getByText('carregando')).toBeInTheDocument()
    expect(await screen.findByText('tela do chat')).toBeInTheDocument()
  })
  it('arquivo antigo depois de publicar: recarrega uma vez, sem entrar em laço', async () => {
    const reload = vi.fn(), err = new TypeError('Failed to fetch dynamically imported module: https://a.test/assets/Chat-1.js')
    expect(await recoverChunk(err, { reload, now: 100_000 })).toBe(true)
    expect(fetch).toHaveBeenCalledWith('https://a.test/assets/Chat-1.js', { cache: 'reload' })
    expect(await recoverChunk(err, { reload, now: 110_000 })).toBe(false)
    expect(reload).toHaveBeenCalledTimes(1)
  })
})
