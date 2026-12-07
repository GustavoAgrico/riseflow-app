// CRM 3.3 — Relatórios de perda e de ciclo de venda (dados de /api/crm-reports).
import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { TrendingDown, DollarSign, Percent, AlertTriangle, Clock, Timer, Trophy, Hourglass, Download, Loader2 } from 'lucide-react'
import api from '@services/api'
import { LOSS_COLORS, lossLabel, formatDuration } from '@lib/crmCore'
import { brl, pct } from '@lib/metrics'
import { exportCSV } from '@utils/exportUtils'

const C = { card: 'var(--card)', bd: 'var(--border)', tx: 'var(--ink-1)', mut: 'var(--ink-4)', sub: 'var(--ink-3)', pur: '#7C3AED', org: '#FF6B35', red: '#EF4444' }
const card = { background: C.card, border: `1px solid ${C.bd}`, borderRadius: 14, padding: 20, marginBottom: 20 }
const th = { padding: '8px 10px', fontSize: 11, color: C.mut, textAlign: 'left', textTransform: 'uppercase', letterSpacing: '.04em', whiteSpace: 'nowrap' }
const td = { padding: '11px 10px', borderTop: `1px solid ${C.bd}`, textAlign: 'left', fontSize: 13 }
const btnCsv = { display: 'flex', alignItems: 'center', gap: 5, padding: '7px 12px', borderRadius: 8, border: `1px solid ${C.bd}`, background: 'transparent', color: C.tx, fontSize: 12, fontWeight: 600, cursor: 'pointer' }

export const reasonName = (k) => (k === 'sem_motivo' ? 'Sem motivo informado' : lossLabel(k))
const reasonColor = (k) => LOSS_COLORS[k] || '#64748B'
export const days = (n) => (n == null ? '—' : `${String(n).replace('.', ',')} dia${n === 1 ? '' : 's'}`)
const dur = (s) => (s == null ? '—' : formatDuration(s))
const pctOrDash = (x) => (x == null ? '—' : pct(x * 100))

export function useCrmReport(periodDays, demo, enabled = true) {
  const [state, setState] = useState({ data: null, error: '', loading: true })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!enabled) return
    if (demo) { setState({ data: DEMO_REPORT, error: '', loading: false }); return }
    let alive = true
    setState(s => ({ ...s, loading: true, error: '' }))
    api.get('/crm-reports', { params: { days: periodDays } })
      .then(({ data }) => alive && setState({ data, error: '', loading: false }))
      .catch(e => alive && setState({ data: null, loading: false, error: e?.response?.data?.error || e?.message || 'Não foi possível montar o relatório.' }))
    return () => { alive = false }
  }, [periodDays, demo, tick, enabled])
  return { ...state, reload: () => setTick(t => t + 1) }
}

function Kpis({ items }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 14, marginBottom: 20 }}>
      {items.map(([Ic, label, value, color, hint]) => (
        <div key={label} style={{ background: C.card, border: `1px solid ${C.bd}`, borderRadius: 14, padding: '16px 18px' }}>
          <Ic size={20} color={color} />
          <p style={{ margin: '8px 0 2px', fontSize: 12, color: C.mut }}>{label}</p>
          <p style={{ margin: 0, fontSize: 21, fontWeight: 800, color: C.tx }}>{value}</p>
          {hint && <p style={{ margin: '3px 0 0', fontSize: 11.5, color: C.sub }}>{hint}</p>}
        </div>
      ))}
    </div>
  )
}

function Bar({ label, share, color, right, title }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 10 }} title={title}>
      <span style={{ width: 170, flexShrink: 0, fontSize: 13, fontWeight: 600, color: C.tx, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
      <div style={{ flex: 1, height: 24, background: C.bd, borderRadius: 6, overflow: 'hidden', position: 'relative', minWidth: 80 }}>
        <div style={{ width: `${Math.max(2, Math.min(100, share * 100))}%`, height: '100%', background: color, opacity: 0.85, borderRadius: 6, transition: 'width .4s' }} />
        <span style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', fontSize: 12, fontWeight: 700, color: C.tx }}>{right}</span>
      </div>
    </div>
  )
}

function State({ loading, error, reload, empty, children }) {
  if (loading) return <div style={{ ...card, textAlign: 'center' }}><Loader2 size={20} className="animate-spin" color={C.org} /></div>
  if (error) return (
    <div role="alert" style={{ ...card, color: '#F87171', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
      <span style={{ flex: 1 }}>{error}</span>
      <button style={btnCsv} onClick={reload}>Tentar de novo</button>
    </div>
  )
  if (empty) return <div style={{ ...card, color: C.sub, fontSize: 13 }}>{empty}</div>
  return children
}

export function LossReport({ report, stages = [] }) {
  const { data, loading, error, reload } = report
  const L = data?.losses
  const stageName = (k) => (k ? stages.find(s => s.key === k)?.label || k : 'Etapa não registrada')
  const top = L?.byReason?.[0]
  return (
    <State loading={loading} error={error} reload={reload} empty={L && !L.count && 'Nenhuma perda neste período. 🎉'}>
      {L && <>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
          <button style={btnCsv} onClick={() => exportCSV(L.bySeller.map(s => ({ Vendedor: s.seller, Ganhos: s.won, Perdidos: s.lost, 'Taxa de perda': pctOrDash(s.rate), 'Valor perdido': s.lostValue, 'Principal motivo': s.topReason ? reasonName(s.topReason) : '' })), 'perdas_por_vendedor')}><Download size={13} /> CSV</button>
        </div>
        <Kpis items={[
          [TrendingDown, 'Negócios perdidos', L.count.toLocaleString('pt-BR'), C.red],
          [DollarSign, 'Valor perdido', brl(L.value), C.org],
          [Percent, 'Taxa de perda', pctOrDash(L.rate), '#EAB308', 'perdidos ÷ (ganhos + perdidos)'],
          [AlertTriangle, 'Principal motivo', top ? reasonName(top.key) : '—', top ? reasonColor(top.key) : C.mut, top ? `${pct(top.share * 100)} das perdas` : ''],
          [Clock, 'Tempo até perder', days(L.avgDaysToLose), '#38BDF8', 'média desde a entrada'],
        ]} />

        <div style={card}>
          <p className="rf-section-title" style={{ marginBottom: 14 }}>Por que perdemos</p>
          {L.byReason.map(r => <Bar key={r.key} label={reasonName(r.key)} share={r.share} color={reasonColor(r.key)} right={`${r.count} · ${pct(r.share * 100)} · ${brl(r.value)}`} />)}
          {L.withoutReason > 0 && (
            <p style={{ margin: '10px 0 0', fontSize: 12, color: C.sub }}>
              {L.withoutReason} perda{L.withoutReason === 1 ? '' : 's'} sem motivo. Ao mover um negócio para Perdido, o CRM pede o motivo — quanto mais preenchido, mais útil este relatório.
            </p>
          )}
        </div>

        <div style={card}>
          <p className="rf-section-title" style={{ marginBottom: 14 }}>Em que etapa perdemos</p>
          {L.lostFromStage.map(r => <Bar key={r.stage || 'x'} label={stageName(r.stage)} share={r.share} color={C.pur} right={`${r.count} · ${pct(r.share * 100)}`} />)}
        </div>

        <div style={card}>
          <p className="rf-section-title" style={{ marginBottom: 14 }}>Perdas por vendedor</p>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 640 }}>
              <thead><tr><th style={th}>Vendedor</th><th style={th}>Ganhos</th><th style={th}>Perdidos</th><th style={th}>Taxa de perda</th><th style={th}>Valor perdido</th><th style={th}>Motivos</th></tr></thead>
              <tbody>
                {L.bySeller.map(s => (
                  <tr key={s.seller}>
                    <td style={{ ...td, fontWeight: 700 }}>{s.seller}</td>
                    <td style={{ ...td, color: '#22C55E' }}>{s.won}</td>
                    <td style={{ ...td, color: C.red }}>{s.lost}</td>
                    <td style={td}>{pctOrDash(s.rate)}</td>
                    <td style={td}>{brl(s.lostValue)}</td>
                    <td style={{ ...td, minWidth: 180 }}>
                      {s.lost ? (
                        <>
                          <div aria-label={`Motivos de ${s.seller}`} style={{ display: 'flex', height: 8, borderRadius: 4, overflow: 'hidden', background: C.bd }}>
                            {Object.entries(s.reasons).sort((a, b) => b[1] - a[1]).map(([k, n]) => <span key={k} title={`${reasonName(k)}: ${n}`} style={{ width: `${(n / s.lost) * 100}%`, background: reasonColor(k) }} />)}
                          </div>
                          <span style={{ fontSize: 11.5, color: C.sub }}>Mais comum: {reasonName(s.topReason)}</span>
                        </>
                      ) : <span style={{ color: C.mut }}>—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </>}
    </State>
  )
}

export function CycleReport({ report }) {
  const { data, loading, error, reload } = report
  const Y = data?.cycle
  const maxAvg = Math.max(1, ...(Y?.stages || []).map(s => s.avgSec || 0))
  const stuckTotal = (Y?.stages || []).reduce((a, s) => a + s.stuck, 0)
  return (
    <State loading={loading} error={error} reload={reload}>
      {Y && <>
        {data.history === false && (
          <div style={{ ...card, borderColor: '#EAB30855', color: '#EAB308', fontSize: 13 }}>
            O histórico de etapas ainda não está ativo — rode <code>supabase/crm_core.sql</code> no Supabase para ver o tempo em cada etapa.
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
          <button style={btnCsv} onClick={() => exportCSV(Y.stages.map(s => ({ Etapa: s.label, 'Tempo médio': dur(s.avgSec), Mediana: dur(s.medianSec), Saídas: s.exits, 'Perde aqui': pctOrDash(s.lostShare), 'Abertos agora': s.openNow, Parados: s.stuck })), 'ciclo_por_etapa')}><Download size={13} /> CSV</button>
        </div>
        <Kpis items={[
          [Timer, 'Ciclo médio', days(Y.avgDays), C.pur, 'da entrada até ganhar'],
          [Clock, 'Mediana do ciclo', days(Y.medianDays), '#2563EB', 'metade fecha mais rápido que isso'],
          [Trophy, 'Ganhos no período', Y.won.toLocaleString('pt-BR'), '#22C55E', brl(Y.wonValue)],
          [Hourglass, 'Parados agora', stuckTotal.toLocaleString('pt-BR'), C.org, 'acima do tempo normal da etapa'],
        ]} />

        <div style={card}>
          <p className="rf-section-title" style={{ marginBottom: 14 }}>Tempo em cada etapa</p>
          {Y.stages.map(s => (
            <div key={s.stage} style={{ padding: '10px 0', borderTop: `1px solid ${C.bd}` }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                <b style={{ fontSize: 13.5, color: C.tx }}>{s.label}</b>
                {Y.bottleneck === s.stage && <span style={{ fontSize: 10.5, fontWeight: 800, color: C.org, background: `${C.org}1f`, borderRadius: 999, padding: '2px 8px' }}>GARGALO</span>}
                <span style={{ marginLeft: 'auto', fontSize: 12, color: C.sub }}>
                  {s.openNow} aberto{s.openNow === 1 ? '' : 's'} agora{s.openNow ? ` · ${brl(s.openValue)}` : ''}{s.stuck ? ` · ` : ''}
                  {s.stuck > 0 && <b style={{ color: C.org }}>{s.stuck} parado{s.stuck === 1 ? '' : 's'}</b>}
                </span>
              </div>
              <div style={{ height: 10, background: C.bd, borderRadius: 5, overflow: 'hidden' }}>
                <div style={{ width: `${s.avgSec ? Math.max(2, (s.avgSec / maxAvg) * 100) : 0}%`, height: '100%', background: Y.bottleneck === s.stage ? C.org : C.pur, borderRadius: 5 }} />
              </div>
              <div style={{ fontSize: 12, color: C.sub, marginTop: 5 }}>
                {s.exits
                  ? <>média <b style={{ color: C.tx }}>{dur(s.avgSec)}</b> · mediana {dur(s.medianSec)} · {s.exits} saída{s.exits === 1 ? '' : 's'} no período{s.lostShare ? <> · <span style={{ color: C.red }}>{pct(s.lostShare * 100)} saíram para perdido</span></> : null}</>
                  : 'Sem movimentação nesta etapa no período.'}
              </div>
            </div>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 20 }}>
          <div style={{ ...card, marginBottom: 0 }}>
            <p className="rf-section-title" style={{ marginBottom: 14 }}>Ciclo por vendedor</p>
            {!Y.bySeller.length ? <p style={{ fontSize: 13, color: C.sub, margin: 0 }}>Nenhum ganho no período.</p> : (
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead><tr><th style={th}>Vendedor</th><th style={th}>Ganhos</th><th style={th}>Receita</th><th style={th}>Ciclo médio</th></tr></thead>
                <tbody>
                  {Y.bySeller.map(s => (
                    <tr key={s.seller}>
                      <td style={{ ...td, fontWeight: 700 }}>{s.seller}</td><td style={td}>{s.won}</td><td style={td}>{brl(s.wonValue)}</td>
                      <td style={td} title={`mediana ${days(s.medianDays)}`}>{days(s.avgDays)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <div style={{ ...card, marginBottom: 0 }}>
            <p className="rf-section-title" style={{ marginBottom: 14 }}>Negócios parados</p>
            {!Y.stuck.length ? <p style={{ fontSize: 13, color: C.sub, margin: 0 }}>Nenhum negócio parado além do normal. 👌</p> : Y.stuck.map(s => (
              <Link key={`${s.client_id}-${s.deal_id || ''}`} to={`/crm?abrir=${s.client_id}`} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: `1px solid ${C.bd}`, textDecoration: 'none', color: C.tx }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.name}{s.title ? ` · ${s.title}` : ''}</div>
                  <div style={{ fontSize: 11.5, color: C.sub }}>{(Y.stages.find(x => x.stage === s.stage) || {}).label || s.stage} · {s.seller}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: 12.5, fontWeight: 800, color: C.org }}>há {formatDuration(s.ageSec)}</div>
                  {s.value > 0 && <div style={{ fontSize: 11.5, color: C.sub }}>{brl(s.value)}</div>}
                </div>
              </Link>
            ))}
          </div>
        </div>
      </>}
    </State>
  )
}

const D = 86400
const DEMO_REPORT = {
  history: true,
  losses: {
    count: 14, value: 41800, rate: 0.37, withoutReason: 2, avgDaysToLose: 11.5,
    byReason: [
      { key: 'preco', count: 5, value: 17500, share: 5 / 14 }, { key: 'sem_resposta', count: 4, value: 9800, share: 4 / 14 },
      { key: 'concorrente', count: 2, value: 8000, share: 2 / 14 }, { key: 'timing', count: 1, value: 2500, share: 1 / 14 }, { key: 'sem_motivo', count: 2, value: 4000, share: 2 / 14 },
    ],
    lostFromStage: [{ stage: 'prop', count: 7, share: 0.5 }, { stage: 'lead', count: 4, share: 4 / 14 }, { stage: 'neg', count: 3, share: 3 / 14 }],
    bySeller: [
      { seller: 'Carlos', won: 8, lost: 6, lostValue: 19800, rate: 6 / 14, reasons: { preco: 3, sem_resposta: 2, sem_motivo: 1 }, topReason: 'preco' },
      { seller: 'João Pedro', won: 3, lost: 5, lostValue: 14000, rate: 5 / 8, reasons: { sem_resposta: 2, concorrente: 2, timing: 1 }, topReason: 'sem_resposta' },
      { seller: 'Ana Paula', won: 12, lost: 3, lostValue: 8000, rate: 0.2, reasons: { preco: 2, sem_motivo: 1 }, topReason: 'preco' },
    ],
  },
  cycle: {
    won: 23, wonValue: 78200, avgDays: 18.4, medianDays: 14,
    bottleneck: 'prop',
    stages: [
      { stage: 'lead', label: 'Novo Lead', avgSec: 1.6 * D, medianSec: 1 * D, exits: 41, lostShare: 0.1, openNow: 12, openValue: 18000, avgAgeSec: 2 * D, stuck: 1 },
      { stage: 'qual', label: 'Qualificado', avgSec: 3.2 * D, medianSec: 2.5 * D, exits: 30, lostShare: 0.07, openNow: 6, openValue: 15400, avgAgeSec: 3 * D, stuck: 0 },
      { stage: 'prop', label: 'Proposta', avgSec: 8.7 * D, medianSec: 6 * D, exits: 26, lostShare: 0.27, openNow: 9, openValue: 31500, avgAgeSec: 9 * D, stuck: 3 },
      { stage: 'neg', label: 'Negociação', avgSec: 4.1 * D, medianSec: 3 * D, exits: 19, lostShare: 0.16, openNow: 4, openValue: 22000, avgAgeSec: 4 * D, stuck: 0 },
    ],
    stuck: [
      { client_id: 'demo1', deal_id: null, name: 'Clínica Bem Estar', title: null, stage: 'prop', ageSec: 21 * D, value: 4800, seller: 'Carlos' },
      { client_id: 'demo2', deal_id: 'x', name: 'Auto Peças Silva', title: 'Recompra', stage: 'prop', ageSec: 15 * D, value: 2200, seller: 'João Pedro' },
      { client_id: 'demo3', deal_id: null, name: 'Pet Shop Amigo', title: null, stage: 'prop', ageSec: 13 * D, value: 1500, seller: 'Ana Paula' },
      { client_id: 'demo4', deal_id: null, name: 'Studio Fit', title: null, stage: 'lead', ageSec: 9 * D, value: 900, seller: 'Sem responsável' },
    ],
    bySeller: [
      { seller: 'Ana Paula', won: 12, wonValue: 41000, avgDays: 12.5, medianDays: 10 },
      { seller: 'Carlos', won: 8, wonValue: 27700, avgDays: 21, medianDays: 17 },
      { seller: 'João Pedro', won: 3, wonValue: 9500, avgDays: 31, medianDays: 28 },
    ],
  },
}
