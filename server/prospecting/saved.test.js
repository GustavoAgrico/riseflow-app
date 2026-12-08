import { describe, it, expect } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const S = require('./saved')

describe('Meus leads — chave e linha', () => {
  it('chave: CNPJ > lugar do Maps > telefone > nome+cidade', () => {
    expect(S.leadKey({ cnpj: '11.222.333/0001-81', phone: '11999990000' })).toBe('cnpj:11222333000181')
    expect(S.leadKey({ placeId: 'ChIJ123', phone: '11999990000' })).toBe('place:ChIJ123')
    expect(S.leadKey({ igUsername: '@Clinica.Bella', phone: '11999990000' })).toBe('ig:clinica.bella') // Instagram: o @ é a chave estável
    expect(S.toRow({ name: 'x', igUsername: 'x' }, { source: 'instagram' }).source).toBe('instagram')
    expect(S.leadKey({ phone: '(11) 99999-0000' })).toBe('phone:5511999990000')
    expect(S.leadKey({ name: 'Clínica  Sorriso', city: 'São Paulo' })).toBe('name:clinica sorriso|sao paulo')
    expect(S.leadKey({})).toBeNull()
  })

  it('linha guarda empresa, motivos do Tier e WhatsApp validado', () => {
    const r = S.toRow({ name: 'Acme', phone: '+5511999990000', cnpj: '11222333000181', tier: 'A', icpScore: 82.4, hasWhatsapp: true,
      icpReasons: [{ ok: true, text: 'tem WhatsApp' }], company: { porte: 'ME' }, mapsUrl: 'https://maps' }, { source: 'cnpj', searchLabel: 'Dentistas · Londrina' })
    expect(r).toMatchObject({ key: 'cnpj:11222333000181', source: 'cnpj', status: 'novo', tier: 'A', icp_score: 82, has_whatsapp: true, search_label: 'Dentistas · Londrina' })
    expect(r.data).toMatchObject({ company: { porte: 'ME' }, icpReasons: ['tem WhatsApp'], mapsUrl: 'https://maps' })
    expect(S.toRow({ name: 'x' }, { source: 'hack', status: 'hack' })).toMatchObject({ source: 'cnpj', status: 'novo' })
  })

  it('juntar: só preenche o que veio, situação só avança', () => {
    const old = { name: 'Acme', email: 'a@acme.com', status: 'contatado', data: { company: { porte: 'ME' } }, has_whatsapp: null }
    expect(S.mergeRow(old, S.toRow({ name: 'Acme', email: '', instagram: 'https://instagram.com/acme' }))).toEqual({ instagram: 'https://instagram.com/acme' })
    expect(S.mergeRow(old, { ...S.toRow({ name: 'Acme' }), status: 'novo' }).status).toBeUndefined()           // não volta para novo
    expect(S.mergeRow(old, { ...S.toRow({ name: 'Acme' }), status: 'importado', client_id: 'c1' })).toMatchObject({ status: 'importado', client_id: 'c1' })
    expect(S.mergeRow(old, S.toRow({ name: 'Acme', hasWhatsapp: false }))).toEqual({ has_whatsapp: false })
  })

  it('volta para o formato da Prospecção (para importar/validar)', () => {
    const lead = S.toLead({ id: 'L1', name: 'Acme', phone: '+5511999990000', tier: 'B', icp_score: 50, has_whatsapp: null, data: { icpReasons: ['tem telefone'], company: { porte: 'ME' } } })
    expect(lead).toMatchObject({ key: 'L1', savedId: 'L1', name: 'Acme', tier: 'B', icpScore: 50, icpReasons: ['tem telefone'], company: { porte: 'ME' } })
    expect(lead.hasWhatsapp).toBeUndefined()
  })
})
