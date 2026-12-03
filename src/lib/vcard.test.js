import { describe, it, expect } from 'vitest'
import { buildVCard, vcardPhone, vcardFilename } from './vcard'

describe('vCard', () => {
  it('telefone internacional e canais de fora', () => {
    expect(vcardPhone('(43) 99999-0000')).toBe('+5543999990000')
    expect(vcardPhone('5543999990000')).toBe('+5543999990000')
    expect(vcardPhone('ig/123')).toBe('')
    expect(vcardPhone('')).toBe('')
  })

  it('monta o cartão com nome, empresa, contatos, tags e nota escapados', () => {
    const v = buildVCard({ name: 'Ana Paula Souza', company: 'Clínica Sorriso; Ltda', phone: '43999990000', email: ' ana@ex.com ', tags: ['VIP', 'Quente'], source_meta: { city: 'Londrina', uf: 'PR' } }, { note: 'Etapa: Proposta\nValor: R$ 1.000' })
    const lines = v.split('\r\n')
    expect(lines[0]).toBe('BEGIN:VCARD')
    expect(lines).toContain('N:Souza;Ana Paula;;;')
    expect(lines).toContain('FN:Ana Paula Souza')
    expect(lines).toContain('ORG:Clínica Sorriso\\; Ltda')
    expect(lines).toContain('TEL;TYPE=CELL:+5543999990000')
    expect(lines).toContain('EMAIL;TYPE=INTERNET:ana@ex.com')
    expect(lines).toContain('ADR;TYPE=WORK:;;;Londrina;PR;;Brasil')
    expect(lines).toContain('CATEGORIES:VIP,Quente')
    expect(lines).toContain('NOTE:Etapa: Proposta\\nValor: R$ 1.000')
    expect(v.endsWith('END:VCARD\r\n')).toBe(true)
  })

  it('dobra linha longa e nome de arquivo seguro', () => {
    const v = buildVCard({ name: 'X' }, { note: 'a'.repeat(200) })
    expect(v.split('\r\n').every((l) => l.length <= 75)).toBe(true)
    expect(vcardFilename({ name: 'Clínica São João / Centro' })).toBe('Clinica_Sao_Joao_Centro.vcf')
  })
})
