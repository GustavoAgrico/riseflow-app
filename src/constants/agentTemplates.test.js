import { describe, it, expect } from 'vitest'
import { AGENT_TEMPLATES, templatePatch, templateById, GUIDE_PLACEHOLDER } from './agentTemplates'

const KINDS = ['clinica', 'estetica', 'odonto', 'consultorio', 'salao', 'outro']

describe('modelos dos agentes', () => {
  it('cabem nos limites do servidor e usam tipos válidos', () => {
    expect(AGENT_TEMPLATES.length).toBeGreaterThanOrEqual(10)
    for (const t of AGENT_TEMPLATES) {
      expect(KINDS).toContain(t.kind)
      expect(t.about.length).toBeLessThanOrEqual(1500) // pitch da ligação (o WhatsApp aceita 3000)
      expect(t.questions.length).toBeLessThanOrEqual(1500)
      expect(t.handoff.length).toBeLessThanOrEqual(1000)
      expect(t.services.length).toBeGreaterThan(0)
      for (const s of t.services) { expect(s.price).toBe(''); expect(s.name.length).toBeLessThanOrEqual(80) }
    }
  })
  it('preenche só o que está vazio, sem apagar o que a pessoa escreveu', () => {
    const t = templateById('sites')
    const p = templatePatch(t, 'whatsapp', { business_kind: 'outro', services: [{ name: 'Minha reunião' }], extra_info: '', handoff_extra: 'já tenho', address: '' })
    expect(Object.keys(p).sort()).toEqual(['address', 'extra_info'])
    expect(p.extra_info).toMatch(/^O que fazemos:/)
  })
  it('"substituir tudo" troca os campos da tela certa', () => {
    const t = templateById('estetica')
    expect(Object.keys(templatePatch(t, 'whatsapp', { extra_info: 'x' }, 'all')).sort()).toEqual(['business_kind', 'extra_info', 'handoff_extra', 'services'])
    expect(Object.keys(templatePatch(t, 'ligacao', { pitch: 'x', questions: 'y', extra_info: 'z' }, 'all')).sort()).toEqual(['extra_info', 'pitch', 'questions'])
    expect(templatePatch(t, 'ligacao', { pitch: 'x', questions: 'y', extra_info: 'z' })).toEqual({})
  })
  it('o roteiro vira o exemplo dentro do campo vazio', () => {
    expect(GUIDE_PLACEHOLDER.split('\n')[0]).toBe('O que fazemos: …')
  })
})
