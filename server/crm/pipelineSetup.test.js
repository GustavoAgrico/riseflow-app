import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const P = require('./pipelineSetup')

const ST = [{ key: 'novo', label: ' Novo ', kind: 'open', probability: 150, color: 'red' }, { key: 'ok', label: 'Fechou', kind: 'won', probability: 100, color: '#059669' }]

describe('trocar etapas do funil', () => {
  it('valida e normaliza as etapas', () => {
    expect(P.cleanStages(ST)).toEqual([
      { key: 'novo', label: 'Novo', kind: 'open', color: '#7C3AED', probability: 100 },
      { key: 'ok', label: 'Fechou', kind: 'won', color: '#059669', probability: 100 },
    ])
    expect(() => P.cleanStages([])).toThrow(/ao menos uma/)
    expect(() => P.cleanStages([{ key: 'a b', label: 'X' }])).toThrow(/Chave inválida/)
    expect(() => P.cleanStages([{ key: 'a', label: ' ' }])).toThrow(/sem nome/)
    expect(() => P.cleanStages([{ key: 'a', label: 'A' }, { key: 'a', label: 'B' }])).toThrow(/repetida/)
    expect(() => P.cleanStages([{ key: 'a', label: 'A', kind: 'won' }])).toThrow(/em aberto/)
    expect(P.cleanStages([{ key: 'Etapa-Antiga_1', label: 'A' }])[0].key).toBe('Etapa-Antiga_1')
  })
  it('mapa só aponta para etapas que existem', () => {
    const st = P.cleanStages(ST)
    expect(P.cleanMap({ lead: 'novo', closed: 'ok' }, st)).toEqual({ lead: 'novo', closed: 'ok' })
    expect(() => P.cleanMap({ lead: 'xyz' }, st)).toThrow(/não existe/)
  })
  it('chama a função do banco; sem a migração responde 503 com instrução', async () => {
    const calls = []
    const db = { rpc: async (fn, args) => { calls.push([fn, args]); return { data: { clients: 7, deals: 1 }, error: null } } }
    const out = await P.apply('u1', { stages: ST, map: { lead: 'novo' }, user_id: 'outra' }, db)
    expect(calls[0][0]).toBe('rf_apply_pipeline')
    expect(calls[0][1]).toMatchObject({ p_user: 'u1', p_map: { lead: 'novo' } })
    expect(out).toMatchObject({ clients: 7, deals: 1 })
    const old = { rpc: async () => ({ error: { code: 'PGRST202', message: 'Could not find the function' } }) }
    await expect(P.apply('u1', { stages: ST }, old)).rejects.toMatchObject({ status: 503, message: P.NOT_READY })
    const bad = { rpc: async () => ({ error: { code: 'P0001', message: 'o funil precisa de ao menos uma etapa em aberto' } }) }
    await expect(P.apply('u1', { stages: ST }, bad)).rejects.toMatchObject({ status: 400 })
  })
})
