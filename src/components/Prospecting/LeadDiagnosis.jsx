import React, { useState } from 'react'
import { Sparkles, Copy, Check, RefreshCw, Loader2, AlertTriangle, Lightbulb, MessageCircle } from 'lucide-react'

// Diagnóstico por IA de um lead (Prospecção Fase 3): nota 0–100 de encaixe com o que a conta vende,
// oportunidades, riscos e uma frase de abertura pronta para o WhatsApp.
export const FIT = { alto: ['Encaixe alto', '#22C55E'], medio: ['Encaixe médio', '#EAB308'], baixo: ['Encaixe baixo', '#94A3B8'] }
const SIGNALS = [
  ['whatsappButton', 'Botão de WhatsApp'], ['form', 'Formulário'], ['booking', 'Agendamento online'],
  ['adsPixel', 'Pixel de anúncios'], ['google', 'Google Analytics/Tag'], ['chat', 'Chat no site'], ['mobile', 'Adaptado ao celular'],
]

export const DiagnosisBadge = ({ d, onClick, open }) => {
  const [l, c] = FIT[d.fit] || FIT.medio
  return (
    <button type="button" onClick={onClick} aria-expanded={open} title={`${l} · ${d.source === 'ia' ? 'análise por IA' : 'análise por regras'} — clique para ver`}
      aria-label={`Diagnóstico: nota ${d.score}, ${l.toLowerCase()}`}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 5, marginTop: 6, fontSize: 11, fontWeight: 800, color: c, background: c + '1A', border: `1px solid ${c}55`, borderRadius: 999, padding: '2px 9px', cursor: 'pointer', fontFamily: 'inherit' }}>
      <Sparkles size={11} /> IA {d.score}
    </button>
  )
}

export const DiagnosisPanel = ({ d, name, onRedo, redoing }) => {
  const [copied, setCopied] = useState(false)
  const [l, c] = FIT[d.fit] || FIT.medio
  const copy = async () => {
    try { await navigator.clipboard.writeText(d.opening); setCopied(true); setTimeout(() => setCopied(false), 1800) } catch { /* sem permissão */ }
  }
  const sig = d.signals || {}
  const hasSite = Object.keys(sig).length > 0
  return (
    <div className="rf-pop" role="region" aria-label={`Diagnóstico de ${name}`}
      style={{ display: 'grid', gap: 12, padding: 14, borderRadius: 12, background: 'var(--bg)', border: `1px solid ${c}44` }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ width: 44, height: 44, borderRadius: 12, display: 'grid', placeItems: 'center', fontWeight: 900, fontSize: 17, color: '#fff', background: `linear-gradient(135deg, ${c}, ${c}99)` }}>{d.score}</span>
        <span style={{ flex: 1, minWidth: 200 }}>
          <b style={{ color: c, fontSize: 13 }}>{l}</b>
          <span style={{ fontSize: 11, color: 'var(--ink-4)' }}> · {d.source === 'ia' ? 'análise por IA' : 'análise por regras (sem IA disponível)'}{d.at ? ` · ${new Date(d.at).toLocaleDateString('pt-BR')}` : ''}</span>
          {d.summary && <div style={{ fontSize: 13, color: 'var(--ink-2)', marginTop: 2 }}>{d.summary}</div>}
        </span>
        {onRedo && (
          <button type="button" onClick={onRedo} disabled={redoing} title="Analisar de novo (lê o site outra vez)"
            style={{ background: 'none', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--ink-3)', cursor: 'pointer', padding: '5px 9px', display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontFamily: 'inherit' }}>
            {redoing ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} Refazer
          </button>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 800, color: '#22C55E', textTransform: 'uppercase', letterSpacing: '.04em', marginBottom: 4 }}><Lightbulb size={12} /> Oportunidades</div>
          {d.opportunities?.length ? (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: 'var(--ink-2)', lineHeight: 1.55 }}>{d.opportunities.map(o => <li key={o}>{o}</li>)}</ul>
          ) : <span style={{ fontSize: 12, color: 'var(--ink-4)' }}>Nenhuma encontrada.</span>}
        </div>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 800, color: '#F87171', textTransform: 'uppercase', letterSpacing: '.04em', marginBottom: 4 }}><AlertTriangle size={12} /> Riscos</div>
          {d.risks?.length ? (
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: 'var(--ink-2)', lineHeight: 1.55 }}>{d.risks.map(o => <li key={o}>{o}</li>)}</ul>
          ) : <span style={{ fontSize: 12, color: 'var(--ink-4)' }}>Nenhum apontado.</span>}
        </div>
      </div>

      {d.opening && (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 800, color: '#38BDF8', textTransform: 'uppercase', letterSpacing: '.04em', marginBottom: 4 }}><MessageCircle size={12} /> Sugestão de abertura</div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <p style={{ margin: 0, flex: 1, fontSize: 13, color: 'var(--ink-1)', lineHeight: 1.5, background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 10, padding: '9px 12px' }}>{d.opening}</p>
            <button type="button" onClick={copy} aria-label="Copiar abertura" title="Copiar"
              style={{ background: copied ? '#22C55E22' : 'none', border: '1px solid var(--border)', borderRadius: 8, color: copied ? '#22C55E' : 'var(--ink-3)', cursor: 'pointer', padding: 7, display: 'flex' }}>
              {copied ? <Check size={14} /> : <Copy size={14} />}
            </button>
          </div>
          <div style={{ fontSize: 11, color: 'var(--ink-4)', marginTop: 4 }}>Revise antes de enviar: a IA pode errar detalhes.</div>
        </div>
      )}

      {hasSite && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: 11, color: 'var(--ink-4)', fontWeight: 700 }}>No site:</span>
          {sig.error ? <span style={{ fontSize: 11, color: '#F87171' }}>não abriu ({sig.error})</span> : SIGNALS.map(([k, t]) => (
            <span key={k} style={{ fontSize: 10.5, fontWeight: 700, borderRadius: 999, padding: '1px 8px', color: sig[k] ? '#22C55E' : 'var(--ink-4)', border: `1px solid ${sig[k] ? '#22C55E55' : 'var(--border)'}` }}>
              {sig[k] ? '✓' : '✗'} {t}
            </span>
          ))}
          {sig.cms && <span style={{ fontSize: 10.5, color: 'var(--ink-4)' }}>{sig.cms}</span>}
          {sig.year && <span style={{ fontSize: 10.5, color: sig.outdated ? '#EAB308' : 'var(--ink-4)' }}>rodapé {sig.year}</span>}
        </div>
      )}
    </div>
  )
}

// Modo demo: um diagnóstico de exemplo, montado só com o que a tela já sabe do lead.
export function demoDiagnosis(lead = {}) {
  const opp = [], risks = []
  let score = 55
  if (!lead.website) { opp.push('Não tem site — depende só de redes sociais e indicação'); score += 6 }
  if (Number(lead.reviews) >= 100) { opp.push(`${lead.reviews} avaliações no Google: muito movimento para organizar`); score += 10 }
  if (!lead.instagram) opp.push('Sem Instagram encontrado')
  if (!lead.email) { opp.push('Sem e-mail público'); score += 3 }
  if (lead.rating != null && Number(lead.rating) < 4) { opp.push('Nota abaixo de 4 no Google: atendimento pode ser uma dor'); score += 4 }
  if (!(lead.phone || lead.whatsapp)) { risks.push('Sem telefone'); score -= 15 }
  score = Math.max(0, Math.min(100, score + (lead.tier === 'A' ? 10 : lead.tier === 'C' ? -10 : 0)))
  const fit = score >= 70 ? 'alto' : score >= 45 ? 'medio' : 'baixo'
  const where = [lead.category || lead.company?.atividade, lead.city].filter(Boolean).join(', ')
  return {
    key: lead.key, score, fit, source: 'ia', at: new Date().toISOString(),
    summary: `Exemplo do modo demo para ${lead.name || 'a empresa'}${where ? ` (${where})` : ''}. Na sua conta a IA lê o site e cruza com o que você vende.`,
    opportunities: opp.slice(0, 4), risks,
    opening: `Oi, tudo bem? Vi ${lead.rating != null ? `que a ${lead.name || 'empresa'} tem nota ${String(lead.rating).replace('.', ',')} no Google` : `o trabalho da ${lead.name || 'empresa'}`} e queria entender: hoje vocês conseguem responder todo mundo que chama no WhatsApp no mesmo dia?`,
    signals: {},
  }
}
