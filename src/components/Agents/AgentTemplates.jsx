// Modelos prontos + passo a passo de como escrever sobre a empresa (Agente de Agendamento e de Ligação).
// Aplicar só mexe no formulário: nada é salvo até a pessoa clicar em Salvar.
import React, { useState } from 'react'
import { BookOpen, ChevronDown, ChevronRight, Wand2 } from 'lucide-react'
import { AGENT_TEMPLATES, WRITING_GUIDE, templateById, templatePatch, FIELD_LABELS } from '@constants/agentTemplates'

const F = "'DM Sans', sans-serif"
const C = { card: 'var(--card)', bd: 'var(--border)', tx: 'var(--ink-1)', mut: 'var(--ink-3)', org: '#FF6B35', pur: '#7C3AED', yellow: '#EAB308' }
const inputStyle = { width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: 10, border: `1px solid ${C.bd}`, background: 'var(--bg)', color: C.tx, fontFamily: F, fontSize: 13.5 }
const btn = (primary) => ({ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 10, border: primary ? 'none' : `1px solid ${C.bd}`, background: primary ? C.pur : 'var(--bg)', color: primary ? '#fff' : C.tx, fontFamily: F, fontSize: 13, fontWeight: 700, cursor: 'pointer' })
const pre = { margin: 0, whiteSpace: 'pre-wrap', fontFamily: F, fontSize: 12.5, lineHeight: 1.5, color: C.tx, background: 'var(--bg)', border: `1px solid ${C.bd}`, borderRadius: 10, padding: 10 }

export default function AgentTemplates({ target, cfg, onApply }) {
  const [id, setId] = useState('')
  const [guide, setGuide] = useState(false)
  const [note, setNote] = useState('')
  const t = templateById(id)
  const isWa = target === 'whatsapp'

  const apply = (mode) => {
    const patch = templatePatch(t, target, cfg || {}, mode)
    const keys = Object.keys(patch)
    if (!keys.length) { setNote('Os campos já estão preenchidos. Use "Substituir tudo" para trocar pelo modelo.'); return }
    onApply(patch)
    setNote(`Preenchido: ${keys.map(k => FIELD_LABELS[k] || k).join(', ')}. Revise prazos, pagamento e diferenciais, troque o que não for verdade para o seu negócio e clique em Salvar.`)
  }

  return (
    <section style={{ background: C.card, border: `1px solid ${C.pur}55`, borderRadius: 16, padding: 16 }}>
      <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 7 }}><Wand2 size={15} color={C.pur} />Modelos prontos</h3>
      <p style={{ margin: '3px 0 10px', fontSize: 12, color: C.mut }}>
        Escolha o tipo de negócio para ver um exemplo de como contar à {isWa ? 'atendente' : 'assistente'} o que a empresa faz e oferece. Use como ponto de partida e ajuste.
      </p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <select style={{ ...inputStyle, maxWidth: 320 }} value={id} onChange={e => { setId(e.target.value); setNote('') }} aria-label="Tipo de negócio do modelo">
          <option value="">Escolha um tipo de negócio…</option>
          {AGENT_TEMPLATES.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
        {t && <button type="button" style={btn(true)} onClick={() => apply('empty')}>Preencher campos vazios</button>}
        {t && <button type="button" style={btn(false)} onClick={() => apply('all')}>Substituir tudo</button>}
      </div>

      {t && (
        <div style={{ display: 'grid', gap: 10, marginTop: 12 }}>
          {isWa && (
            <div>
              <p style={{ margin: '0 0 4px', fontSize: 12, fontWeight: 700, color: C.mut }}>Serviços</p>
              <p style={{ margin: 0, fontSize: 12.5 }}>{t.services.map(s => `${s.name} (${s.duration} min${s.notes ? `, ${s.notes}` : ''})`).join(' · ')}</p>
            </div>
          )}
          <div>
            <p style={{ margin: '0 0 4px', fontSize: 12, fontWeight: 700, color: C.mut }}>{isWa ? 'Informações que o agente pode passar' : 'Sobre a empresa e a oferta'}</p>
            <pre style={pre}>{t.about}</pre>
          </div>
          {!isWa && (
            <div>
              <p style={{ margin: '0 0 4px', fontSize: 12, fontWeight: 700, color: C.mut }}>O que descobrir ao qualificar</p>
              <pre style={pre}>{t.questions}</pre>
            </div>
          )}
          {isWa && t.handoff && <p style={{ margin: 0, fontSize: 12.5 }}><b>Vai direto para a equipe:</b> {t.handoff}</p>}
          <p style={{ margin: 0, fontSize: 12, color: C.mut }}>Os preços ficam em branco de propósito: o agente repete o que está escrito. Preencha só os valores que podem ser informados.</p>
        </div>
      )}

      {note && <p role="status" style={{ margin: '10px 0 0', fontSize: 12.5, color: C.yellow, fontWeight: 600 }}>{note}</p>}

      <button type="button" onClick={() => setGuide(g => !g)} aria-expanded={guide}
        style={{ marginTop: 12, display: 'inline-flex', alignItems: 'center', gap: 6, border: 'none', background: 'none', color: C.tx, fontFamily: F, fontSize: 13, fontWeight: 700, cursor: 'pointer', padding: 0 }}>
        {guide ? <ChevronDown size={14} /> : <ChevronRight size={14} />}<BookOpen size={14} color={C.org} />Como escrever sobre a sua empresa (passo a passo)
      </button>
      {guide && (
        <div style={{ marginTop: 8 }}>
          <p style={{ margin: '0 0 8px', fontSize: 12.5, color: C.mut }}>Escreva como se estivesse explicando para uma funcionária nova. Frases curtas, uma ideia por linha. O agente só fala o que estiver escrito: o que não estiver aqui, ele passa para a equipe.</p>
          <ol style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>
            {WRITING_GUIDE.map(([title, how]) => <li key={title} style={{ fontSize: 12.5 }}><b>{title}:</b> {how}</li>)}
          </ol>
        </div>
      )}
    </section>
  )
}
