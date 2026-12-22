import { describe, it, expect, vi } from 'vitest'

const inserted = []
vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: () => ({
      insert: (row) => { inserted.push(row); return { select: () => ({ single: async () => ({ data: { id: 'f1', ...row }, error: null }) }) } },
    }),
  },
}))

import { flowsService } from './flowsService'

describe('salvar funil novo', () => {
  it('envia o canal (coluna obrigatória no banco)', async () => {
    await flowsService.createFlow({ name: 'Diagnóstico', nodes: [], edges: [] })
    expect(inserted[0]).toMatchObject({ user_id: 'u1', name: 'Diagnóstico', channel: 'whatsapp' })
  })
})
