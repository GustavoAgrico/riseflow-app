import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { SEGMENTS, FLOW_TEMPLATES, instantiate } from './templates'
import { TemplatePicker } from './TemplatePicker'
import { canActivate } from '@hooks/useFlow'

// Tipos que o motor (server/flowEngine.js) executa e as saídas de cada um.
const RUNS = ['triggerKeyword', 'triggerFirstContact', 'actionSendText', 'actionWaitReply', 'actionApplyTag', 'actionTransfer', 'actionCondition', 'actionAIReply', 'actionCreateTask']
const HANDLES = { actionWaitReply: ['replied', 'timeout'], actionCondition: ['yes', 'no'] }

describe('modelos de funil', () => {
  it('há modelos em todos os segmentos, vários para empresários', () => {
    for (const s of SEGMENTS.filter(s => s.id !== 'todos')) expect(FLOW_TEMPLATES.some(t => t.segment === s.id), s.id).toBe(true)
    expect(FLOW_TEMPLATES.filter(t => t.segment === 'empresarios').length).toBeGreaterThanOrEqual(3)
    expect(new Set(FLOW_TEMPLATES.map(t => t.id)).size).toBe(FLOW_TEMPLATES.length)
  })

  it.each(FLOW_TEMPLATES.map(t => [t.id, t]))('%s roda no servidor do jeito que está', (_, tpl) => {
    const ids = new Set(tpl.nodes.map(n => n.id))
    expect(ids.size).toBe(tpl.nodes.length)
    for (const n of tpl.nodes) expect(RUNS, `${n.id}: ${n.type}`).toContain(n.type)
    expect(tpl.nodes.filter(n => n.type.startsWith('trigger'))).toHaveLength(1)
    for (const e of tpl.edges) {
      expect(ids.has(e.source) && ids.has(e.target), e.id).toBe(true)
      const src = tpl.nodes.find(n => n.id === e.source)
      if (HANDLES[src.type]) expect(HANDLES[src.type], e.id).toContain(e.sourceHandle)
      else expect(e.sourceHandle, e.id).toBeUndefined()
    }
    // Cada nó (menos o gatilho) tem quem chegue nele, e o funil pode ser ativado.
    for (const n of tpl.nodes.filter(n => !n.type.startsWith('trigger'))) expect(tpl.edges.some(e => e.target === n.id), n.id).toBe(true)
    expect(canActivate(tpl.nodes, tpl.edges)).toBe(true)
    // Variáveis usadas nos textos são salvas por um "aguardar resposta".
    const saved = new Set(['nome', 'primeiro_nome', 'telefone', 'data',...tpl.nodes.filter(n => n.type === 'actionWaitReply').map(n => n.data.saveAs)])
    const used = JSON.stringify(tpl.nodes.map(n => n.data)).match(/\{\{\s*(\w+)\s*\}\}/g) || []
    for (const u of used) expect(saved.has(u.replace(/[{}\s]/g, '')), u).toBe(true)
    for (const c of tpl.nodes.filter(n => n.type === 'actionCondition')) expect(saved.has(c.data.varName), c.id).toBe(true)
    // Nada de campo para preencher que sairia cru para o cliente.
    for (const n of tpl.nodes) expect(String(n.data.text || n.data.notice || n.data.title || '')).not.toMatch(/\[[^\]\n]{2,40}\]/)
  })

  it('diagnóstico: resposta fora do assunto pede de novo, resposta válida segue', () => {
    const tpl = FLOW_TEMPLATES.find(t => t.id === 'diagnostico-empresarial')
    const cond = tpl.nodes.find(n => n.type === 'actionCondition')
    // mesma regra do varMatches('varContains') do servidor
    const ok = (txt) => cond.data.varValue.split(',').some(v => txt.toLowerCase().includes(v.trim()))
    for (const t of ['ola', 'Olá', 'tudo bem', 'bom dia', 'ok', 'sim']) expect(ok(t), t).toBe(false)
    for (const t of ['Vendas', 'gestão', 'minha equipe', 'falta de caixa', 'financeiro', 'captar clientes', 'Marketing']) expect(ok(t), t).toBe(true)
    const to = (src, h) => tpl.edges.find(e => e.source === src && e.sourceHandle === h)?.target
    expect(to(cond.id, 'no')).toBe('r')
    expect(tpl.edges.find(e => e.source === 'r').target).toBe('b2') // volta a aguardar
    expect(to('v2', 'no')).toBe('r2') // da 2ª vez, outra frase
    expect(tpl.edges.find(e => e.source === 'r2').target).toBe('b2')
    expect(to(cond.id, 'yes')).toBe('c')
    expect(to('v2', 'yes')).toBe('c')
    expect(tpl.edges.find(e => e.source === 'c').target).toBe('d') // espera o nº de pessoas antes de seguir
    // Soa como uma pessoa: sem "especialista"/"atendente"/"robô" no que o contato lê.
    for (const n of tpl.nodes) expect(String(n.data.text || n.data.notice || '')).not.toMatch(/especialista|atendente|robô|assistente virtual/i)
  })

  it('cada uso é uma cópia nova', () => {
    const a = instantiate(FLOW_TEMPLATES[0])
    a.nodes[0].data.keywords = 'mudou'
    expect(FLOW_TEMPLATES[0].nodes[0].data.keywords).not.toBe('mudou')
    expect(a.name).toBe(FLOW_TEMPLATES[0].label)
  })

  it('janela filtra por segmento e devolve o modelo escolhido', () => {
    const onPick = vi.fn()
    render(<TemplatePicker onPick={onPick} onClose={() => {}} />)
    fireEvent.click(screen.getByRole('tab', { name: /Empresários e consultoria/ }))
    expect(screen.queryByText('Busca de imóvel')).toBeNull()
    fireEvent.click(screen.getByText('Diagnóstico empresarial gratuito'))
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ id: 'diagnostico-empresarial' }))
    fireEvent.click(screen.getByText(/Começar do zero/))
    expect(onPick).toHaveBeenLastCalledWith(null)
  })
})
