// Prospecção → Abordagem → Resultados: o que faz o lead responder.
// Dados de GET /api/prospecting/outreach/report (server/prospecting/outreachReport.js).
import React, { useEffect, useState } from 'react'
import { Loader2, Send, MessageCircle, Users, Clock, Lightbulb, Trophy, Download } from 'lucide-react'
import api from '@services/api'
import { exportCSV } from '@utils/exportUtils'

const ORIGIN = { diagnostico: 'Diagnóstico IA', ia: 'IA', modelo: 'Modelo da conta', manual: 'Escrita/editada por você' }
const PERIODS = [[30, '30 dias'], [90, '90 dias'], [180, '6 meses']]
const box = { background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 12, padding: '12px 14px' }
const h4 = { margin: '0 0 10px', fontSize: 12, fontWeight: 800, color: 'var(--ink-2)', textTransform: 'uppercase', letterSpacing: '.04em' }
const hours = (h) => (h == null ? '—' : h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${String(h).replace('.', ',')} h` : `${Math.round(h / 24)} dias`)
const rateTxt = (r) => (r == null ? '—' : `${String(r).replace('.', ',')}%`)
const errMsg = (e) => e?.response?.data?.error || e?.message || 'Não foi possível carregar os resultados.'

function RateRow({ label, row, min, color = '#22C55E' }) {
  const few = row.sent < min
  return (
    <div style={{ marginBottom: 8 }} title={few ? `Poucos envios (menos de ${min}) — ainda não dá para comparar` : undefined}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12.5, marginBottom: 3 }}>
        <span style={{ color: 'var(--ink-1)', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
        <span style={{ color: 'var(--ink-3)', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
          <b style={{ color: few ? 'var(--ink-4)' : 'var(--ink-1)' }}>{rateTxt(row.rate)}</b> · {row.replied}/{row.sent}
        </span>
      </div>
      <div style={{ height: 6, borderRadius: 6, background: 'var(--border)', overflow: 'hidden' }}>
        <div style={{ width: `${Math.min(100, row.rate || 0)}%`, height: '100%', background: few ? 'var(--ink-4)' : color, opacity: few ? 0.5 : 0.9, transition: 'width .4s' }} />
      </div>
    </div>
  )
}

function Section({ title, rows, labelOf, min, color }) {
  if (!rows?.length) return null
  return (
    <div style={box}>
      <p style={h4}>{title}</p>
      {rows.map((r, i) => <RateRow key={i} label={labelOf(r)} row={r} min={min} color={color} />)}
    </div>
  )
}

export function insightsOf(rep) {
  const b = rep?.best || {}
  const out = []
  if (b.origin) out.push(`Mensagens do tipo "${ORIGIN[b.origin] || b.origin}" têm a melhor taxa de resposta.`)
  if (b.hour != null) out.push(`Melhor horário para enviar: por volta das ${String(b.hour).padStart(2, '0')}h.`)
  if (b.weekday) out.push(`Melhor dia: ${b.weekday}.`)
  if (b.segment) out.push(`O segmento que mais responde é ${b.segment}.`)
  const [q1, q2] = [rep?.question?.find((q) => q.key === 'sim'), rep?.question?.find((q) => q.key === 'nao')]
  if (q1 && q2 && q1.sent >= rep.minSent && q2.sent >= rep.minSent && q1.rate > q2.rate) out.push('Terminar com uma pergunta aumenta as respostas.')
  const [s1, s2] = rep?.steps || []
  if (s2?.sent >= rep?.minSent && s2.replied > 0) out.push(`O follow-up recupera ${rateTxt(s2.rate)} de quem não respondeu à primeira mensagem.`)
  return out
}

export function OutreachReport({ demo = false }) {
  const [days, setDays] = useState(90)
  const [state, setState] = useState({ data: null, loading: true, error: '' })

  useEffect(() => {
    if (demo) { setState({ data: DEMO_REPORT, loading: false, error: '' }); return }
    let alive = true
    setState((s) => ({ ...s, loading: true, error: '' }))
    api.get('/prospecting/outreach/report', { params: { days } })
      .then(({ data }) => alive && setState({ data, loading: false, error: '' }))
      .catch((e) => alive && setState({ data: null, loading: false, error: errMsg(e) }))
    return () => { alive = false }
  }, [days, demo])

  const rep = state.data
  const min = rep?.minSent || 5
  const tips = insightsOf(rep)

  return (
    <section aria-label="Resultados da abordagem" className="rf-fade-up" style={{ border: '1px solid var(--border)', borderRadius: 14, padding: 16, marginBottom: 14, background: 'var(--card)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        <h4 style={{ margin: 0, fontSize: 14, fontWeight: 800, color: 'var(--ink-1)' }}>Resultados da abordagem</h4>
        <div className="rf-seg" role="group" aria-label="Período do relatório" style={{ marginLeft: 'auto' }}>
          {PERIODS.map(([d, l]) => <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)}>{l}</button>)}
        </div>
        {rep?.winners?.length > 0 && (
          <button type="button" onClick={() => exportCSV(rep.winners.map((w) => ({ Empresa: w.name, Segmento: w.segment, Tipo: ORIGIN[w.origin] || w.origin, Mensagem: w.message, 'Respondeu em (h)': w.replyHours, Resposta: w.reply || '' })), 'aberturas_que_funcionaram')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border)', background: 'transparent', color: 'var(--ink-1)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
            <Download size={13} /> CSV
          </button>
        )}
      </div>

      {state.loading ? <Loader2 size={18} className="animate-spin" /> : state.error ? (
        <p role="alert" style={{ margin: 0, fontSize: 13, color: '#F87171' }}>{state.error}</p>
      ) : !rep?.total?.sent ? (
        <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-3)' }}>Nenhuma mensagem enviada neste período ainda. Os resultados aparecem quando as primeiras abordagens saírem.</p>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: 10, marginBottom: 12 }}>
            {[
              [Send, 'Mensagens enviadas', rep.total.sent, '#A78BFA', null],
              [MessageCircle, 'Taxa de resposta', rateTxt(rep.total.rate), '#22C55E', `${rep.total.replied} respostas`],
              [Users, 'Leads que responderam', rateTxt(rep.total.leadRate), '#38BDF8', `${rep.total.leadsReplied} de ${rep.total.leadsContacted}`],
              [Clock, 'Tempo até responder', hours(rep.total.medianReplyHours), '#FF6B35', 'mediana'],
            ].map(([Ic, l, v, c, hint]) => (
              <div key={l} style={box}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--ink-3)' }}><Ic size={13} color={c} /> {l}</div>
                <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--ink-1)', fontVariantNumeric: 'tabular-nums' }}>{v}</div>
                {hint && <div style={{ fontSize: 11, color: 'var(--ink-4)' }}>{hint}</div>}
              </div>
            ))}
          </div>

          <div style={{ ...box, marginBottom: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {tips.length ? tips.map((t) => (
              <p key={t} style={{ margin: 0, display: 'flex', gap: 8, fontSize: 13, color: 'var(--ink-1)' }}><Lightbulb size={14} color="#FF6B35" style={{ flexShrink: 0, marginTop: 2 }} /><span>{t}</span></p>
            )) : (
              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-3)' }}>Ainda são poucos envios para comparar (cada grupo precisa de pelo menos {min}). Continue enviando — as dicas aparecem aqui.</p>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: 10, marginBottom: 12 }}>
            <Section title="Por tipo de mensagem" rows={rep.origins} labelOf={(r) => ORIGIN[r.origin] || r.origin} min={min} color="#7C3AED" />
            <Section title="Abertura x follow-up" rows={rep.steps.filter((s) => s.sent)} labelOf={(r) => r.label} min={min} color="#FF6B35" />
            <Section title="Tamanho da abertura" rows={[...(rep.length || []), ...(rep.question || [])]} labelOf={(r) => r.label} min={min} color="#0891B2" />
            <Section title="Dia da semana" rows={rep.weekdays} labelOf={(r) => r.label} min={min} />
            <Section title="Horário do envio (Brasília)" rows={rep.hours} labelOf={(r) => `${String(r.hour).padStart(2, '0')}h`} min={min} />
            <Section title="Segmento" rows={rep.segments} labelOf={(r) => r.segment} min={min} color="#EC4899" />
          </div>

          {rep.winners?.length > 0 && (
            <div style={box}>
              <p style={{ ...h4, display: 'flex', alignItems: 'center', gap: 6 }}><Trophy size={13} color="#EAB308" /> Aberturas que tiveram resposta</p>
              <div style={{ display: 'grid', gap: 8 }}>
                {rep.winners.map((w) => (
                  <div key={w.id} style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'baseline', fontSize: 12, color: 'var(--ink-3)' }}>
                      <b style={{ color: 'var(--ink-1)', fontSize: 13 }}>{w.name || 'Lead'}</b>
                      <span>{w.segment}</span><span>· {ORIGIN[w.origin] || w.origin}</span><span>· respondeu em {hours(w.replyHours)}</span>
                    </div>
                    <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--ink-2)', lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>{w.message}</p>
                    {w.reply && <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#22C55E' }}>↳ “{w.reply}”</p>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  )
}

const r = (sent, replied, extra = {}) => ({ sent, replied, rate: sent ? Math.round((replied / sent) * 1000) / 10 : null, medianReplyHours: replied ? 3.5 : null, ...extra })
export const DEMO_REPORT = {
  days: 90, minSent: 5,
  total: { ...r(142, 31), leadsContacted: 96, leadsReplied: 31, leadRate: 32.3, medianReplyHours: 2.4 },
  funnel: { respondeu: 31, enviado: 111, rascunho: 6, bloqueado: 3 },
  origins: [{ origin: 'diagnostico', ...r(48, 16) }, { origin: 'ia', ...r(30, 6) }, { origin: 'modelo', ...r(14, 2) }, { origin: 'manual', ...r(4, 1) }],
  steps: [{ step: 1, label: 'Abertura', ...r(96, 25) }, { step: 2, label: 'Follow-up', ...r(46, 6) }],
  length: [{ key: 'curta', label: 'Curta (até 160)', ...r(40, 13) }, { key: 'media', label: 'Média (160–280)', ...r(46, 11) }, { key: 'longa', label: 'Longa (280+)', ...r(10, 1) }],
  question: [{ key: 'sim', label: 'Termina com pergunta', ...r(70, 21) }, { key: 'nao', label: 'Sem pergunta no fim', ...r(26, 4) }],
  weekdays: [['Seg', 30, 6], ['Ter', 34, 10], ['Qua', 28, 7], ['Qui', 26, 5], ['Sex', 24, 3]].map(([label, s, rp], i) => ({ weekday: i + 1, label, ...r(s, rp) })),
  hours: [[9, 22, 5], [10, 30, 10], [11, 24, 6], [14, 26, 5], [15, 22, 3], [16, 18, 2]].map(([hour, s, rp]) => ({ hour, ...r(s, rp) })),
  segments: [{ segment: 'Odontologia', ...r(52, 17) }, { segment: 'Estética', ...r(28, 6) }, { segment: 'Contabilidade', ...r(12, 2) }, { segment: 'Academia', ...r(4, 0) }],
  best: { origin: 'diagnostico', hour: 10, weekday: 'Ter', segment: 'Odontologia' },
  winners: [
    { id: 'w1', name: 'Clínica Vida', segment: 'Odontologia', origin: 'diagnostico', replyHours: 0.3, message: 'Oi! Vi que a Clínica Vida tem 4,9 no Google, mas o site não tem botão de WhatsApp. Vocês recebem muito pedido de orçamento por lá?', reply: 'Recebemos sim, e às vezes demora pra responder…' },
    { id: 'w2', name: 'Bella Estética', segment: 'Estética', origin: 'ia', replyHours: 1.2, message: 'Oi, tudo bem? Vi a Bella Estética no Instagram — os agendamentos de vocês chegam mais pelo Direct ou pelo WhatsApp?', reply: 'Mais pelo WhatsApp' },
  ],
}

export default OutreachReport
