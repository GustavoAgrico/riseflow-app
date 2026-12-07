// Relatórios → Crescimento: de onde vêm os leads e quais canais/segmentos vendem.
import React, { useEffect, useMemo, useState } from 'react'
import { Users, TrendingUp, DollarSign, Receipt, Timer, Lightbulb, AlertTriangle, Download, Sprout, Wand2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import api from '@services/api'
import { brl, pct } from '@lib/metrics'
import { growthReport, channelLabel, channelColor, monthLabel, CHANNELS, NO_SEGMENT } from '@lib/growth'
import { exportCSV, exportPremiumPDF } from '@utils/exportUtils'
import { SkeletonKPI, SkeletonTable } from '@components/ui/Skeleton'
import { EmptyState } from '@components/ui/EmptyState'

const C = { card: 'var(--card)', bd: 'var(--border)', tx: 'var(--ink-1)', mut: 'var(--ink-4)', sub: 'var(--ink-3)', pur: '#7C3AED', org: '#FF6B35', grn: '#22C55E' }
const card = { background: C.card, border: `1px solid ${C.bd}`, borderRadius: 14, padding: 20, marginBottom: 20 }
const th = { padding: '8px 10px', fontSize: 11, color: C.mut, textAlign: 'left', textTransform: 'uppercase', letterSpacing: '.04em', whiteSpace: 'nowrap' }
const td = { padding: '11px 10px', borderTop: `1px solid ${C.bd}`, textAlign: 'left', fontSize: 13, whiteSpace: 'nowrap' }
const btn = { display: 'flex', alignItems: 'center', gap: 5, padding: '7px 12px', borderRadius: 8, border: `1px solid ${C.bd}`, background: 'transparent', color: C.tx, fontSize: 12, fontWeight: 600, cursor: 'pointer' }
const SEG_COLORS = ['#7C3AED', '#2563EB', '#059669', '#D97706', '#EC4899', '#0891B2', '#8B5CF6', '#EF4444', '#FF6B35', '#14B8A6']
const SEG_LIMIT = 10

export const daysTxt = (n) => (n == null ? '—' : `${String(n).replace('.', ',')} d`)

// Carrega leads (clients) + segmento das empresas. Negócios adicionais vêm prontos de Reports.
export function useGrowthData(ownerUserId, demo, enabled = true) {
  const [state, setState] = useState({ rows: [], companies: null, loading: true, error: '' })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!enabled) return
    if (demo) { setState({ rows: demoRows(), companies: null, loading: false, error: '' }); return }
    if (!ownerUserId) return
    let alive = true
    setState((s) => ({ ...s, loading: true, error: '' }))
    ;(async () => {
      const [cl, co] = await Promise.all([
        supabase.from('clients').select('*').eq('user_id', ownerUserId).limit(20000),
        supabase.from('companies').select('id, segment').eq('user_id', ownerUserId).limit(20000),
      ])
      if (!alive) return
      if (cl.error) { setState({ rows: [], companies: null, loading: false, error: 'Não foi possível carregar os leads.' }); return }
      const companies = co.error ? null : new Map((co.data || []).map((c) => [c.id, c]))
      setState({ rows: cl.data || [], companies, loading: false, error: '' })
    })()
    return () => { alive = false }
  }, [ownerUserId, demo, enabled, tick])
  return { ...state, reload: () => setTick((t) => t + 1) }
}

const blankSource = (r) => r.source == null || String(r.source).trim() === ''

// Leads antigos sem origem gravada: preenche pelo canal/conversa (só onde há evidência).
export function OriginBackfill({ rows, demo, onDone }) {
  const blanks = useMemo(() => (rows || []).filter(blankSource).length, [rows])
  const [step, setStep] = useState({ kind: 'idle' })
  if (demo || (!blanks && step.kind !== 'done')) return null

  const check = async () => {
    setStep({ kind: 'busy' })
    try {
      const { data } = await api.get('/clients/origin-backfill')
      setStep({ kind: 'preview', ...data })
    } catch (e) { setStep({ kind: 'error', msg: e?.response?.data?.error || 'Não foi possível verificar agora.' }) }
  }
  const apply = async () => {
    setStep((s) => ({ ...s, kind: 'busy' }))
    try {
      const { data } = await api.post('/clients/origin-backfill')
      setStep({ kind: 'done', ...data })
      onDone?.()
    } catch (e) { setStep({ kind: 'error', msg: e?.response?.data?.error || 'Não foi possível preencher agora.' }) }
  }
  const byCh = Object.entries(step.byChannel || {}).map(([k, n]) => `${channelLabel(k)} ${n}`).join(' · ')

  return (
    <div style={{ ...card, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '14px 18px' }} role="region" aria-label="Origem dos leads antigos">
      <Wand2 size={18} color={C.pur} style={{ flexShrink: 0 }} />
      <div style={{ flex: 1, minWidth: 220, fontSize: 13, color: C.tx }}>
        {step.kind === 'done' ? (
          <span role="status">{step.updated ? `Origem preenchida em ${step.updated} ${step.updated === 1 ? 'lead' : 'leads'}.` : 'Nada para preencher.'}{step.unknown ? ` ${step.unknown} seguem sem origem (sem conversa nem canal para saber).` : ''}</span>
        ) : step.kind === 'preview' ? (
          <span>{step.total ? <>Dá para preencher <b>{step.total}</b> {step.total === 1 ? 'lead' : 'leads'} pela conversa ({byCh}).</> : 'Nenhum lead antigo tem conversa ou canal para descobrir a origem.'}{step.unknown ? ` ${step.unknown} ficam sem origem.` : ''}</span>
        ) : step.kind === 'error' ? (
          <span role="alert" style={{ color: '#EF4444' }}>{step.msg}</span>
        ) : (
          <span><b>{blanks}</b> {blanks === 1 ? 'lead antigo está' : 'leads antigos estão'} sem origem gravada. Os novos já entram com a origem (canal, cadastro manual ou importação).</span>
        )}
      </div>
      {step.kind === 'preview' && step.total > 0 && <button style={{ ...btn, background: C.pur, borderColor: C.pur, color: '#fff' }} onClick={apply}>Preencher {step.total}</button>}
      {(step.kind === 'idle' || step.kind === 'error') && <button style={btn} onClick={check}>Preencher pela conversa</button>}
      {step.kind === 'busy' && <span style={{ fontSize: 12, color: C.sub }}>Verificando…</span>}
    </div>
  )
}

function Kpis({ items }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 14, marginBottom: 20 }}>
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

function Trend({ trend }) {
  const max = Math.max(1, ...trend.map((m) => m.total))
  const used = Object.keys(CHANNELS).filter((k) => trend.some((m) => m.byChannel[k]))
  return (
    <div style={card}>
      <p className="rf-section-title" style={{ marginBottom: 4 }}>Leads novos por mês</p>
      <p style={{ margin: '0 0 16px', fontSize: 12, color: C.sub }}>Últimos {trend.length} meses, por canal de origem.</p>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, height: 170 }} role="img" aria-label={'Leads por mês: ' + trend.map((m) => `${monthLabel(m.key)} ${m.total}`).join(', ')}>
        {trend.map((m) => (
          <div key={m.key} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, height: '100%', justifyContent: 'flex-end' }}>
            <span style={{ fontSize: 11.5, fontWeight: 700, color: C.tx }}>{m.total || ''}</span>
            <div style={{ width: '100%', maxWidth: 56, height: `${(m.total / max) * 120}px`, minHeight: m.total ? 3 : 0, display: 'flex', flexDirection: 'column-reverse', borderRadius: 6, overflow: 'hidden', transition: 'height .4s' }}>
              {used.map((k) => m.byChannel[k] ? <div key={k} title={`${channelLabel(k)}: ${m.byChannel[k]}`} style={{ height: `${(m.byChannel[k] / m.total) * 100}%`, background: channelColor(k) }} /> : null)}
            </div>
            <span style={{ fontSize: 11, color: C.mut }}>{monthLabel(m.key)}</span>
          </div>
        ))}
      </div>
      {used.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px', marginTop: 14 }}>
          {used.map((k) => <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: C.sub }}><i style={{ width: 9, height: 9, borderRadius: 3, background: channelColor(k), display: 'inline-block' }} />{channelLabel(k)}</span>)}
        </div>
      )}
    </div>
  )
}

function Table({ title, hint, first, rows, nameOf, colorOf, footer }) {
  const maxShare = Math.max(0.0001, ...rows.map((r) => r.share))
  return (
    <div style={card}>
      <p className="rf-section-title" style={{ marginBottom: 4 }}>{title}</p>
      {hint && <p style={{ margin: '0 0 12px', fontSize: 12, color: C.sub }}>{hint}</p>}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 720 }}>
          <thead><tr>{[first, 'Leads', 'Ganhos', 'Conversão', 'Receita', 'Ticket médio', 'Dias até ganhar'].map((h, i) => <th key={h} style={{ ...th, ...(i === 0 ? {} : { textAlign: 'right' }) }}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td style={{ ...td, fontWeight: 600, minWidth: 210 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <i style={{ width: 10, height: 10, borderRadius: 3, background: colorOf(r.key), flexShrink: 0, display: 'inline-block' }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{nameOf(r.key)}</span>
                  </div>
                  <div style={{ height: 4, borderRadius: 4, background: C.bd, marginTop: 6, overflow: 'hidden' }}>
                    <div style={{ width: `${(r.share / maxShare) * 100}%`, height: '100%', background: colorOf(r.key), opacity: 0.8 }} />
                  </div>
                </td>
                <td style={{ ...td, textAlign: 'right' }}>{r.leads} <span style={{ color: C.mut, fontSize: 11.5 }}>· {Math.round(r.share * 100)}%</span></td>
                <td style={{ ...td, textAlign: 'right', color: C.grn, fontWeight: 600 }}>{r.won}</td>
                <td style={{ ...td, textAlign: 'right', fontWeight: 700 }}>{r.leads ? pct(r.conv) : '—'}</td>
                <td style={{ ...td, textAlign: 'right', fontWeight: 700, color: C.pur }} title={r.extraRevenue ? `Inclui ${brl(r.extraRevenue)} de negócios adicionais` : undefined}>{brl(r.revenue)}</td>
                <td style={{ ...td, textAlign: 'right' }}>{r.won ? brl(r.ticket) : '—'}</td>
                <td style={{ ...td, textAlign: 'right' }}>{daysTxt(r.daysToWin)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {footer}
    </div>
  )
}

const csvRows = (rows, nameOf, col) => rows.map((r) => ({ [col]: nameOf(r.key), Leads: r.leads, '% dos leads': Math.round(r.share * 100) + '%', Ganhos: r.won, Perdidos: r.lost, 'Em aberto': r.open, Conversão: pct(r.conv), Receita: Math.round(r.revenue), 'Ticket médio': Math.round(r.ticket), 'Dias até ganhar': r.daysToWin ?? '' }))

export function GrowthReport({ data, stages, start, extras, periodLabel, demo = false }) {
  const [allSegs, setAllSegs] = useState(false)
  const report = useMemo(() => growthReport(data.rows, stages, { start, companies: data.companies, extras }), [data.rows, data.companies, stages, start, extras])

  if (data.loading) return <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}><SkeletonKPI count={5} /><SkeletonTable rows={5} cols={7} /></div>
  if (data.error) return <div style={{ ...card, color: '#EF4444', fontSize: 13 }}>{data.error}</div>
  const { total, channels, segments, trend, insights } = report
  const segName = (k) => k
  const segColor = (k) => (k === NO_SEGMENT ? '#CBD5E1' : SEG_COLORS[Math.abs([...k].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7)) % SEG_COLORS.length])
  const segShown = allSegs ? segments : segments.slice(0, SEG_LIMIT)

  const exportPdf = () => exportPremiumPDF({
    filename: 'Relatorio_Crescimento', title: 'Crescimento por canal e segmento', subtitle: `Período: ${periodLabel}`,
    kpis: [{ label: 'Leads', value: total.leads }, { label: 'Conversão', value: pct(total.conv) }, { label: 'Receita', value: brl(total.revenue) }, { label: 'Ticket médio', value: brl(total.ticket) }],
    tables: [
      { title: 'Por canal de origem', columns: ['Canal', 'Leads', 'Ganhos', 'Conversão', 'Receita', 'Ticket', 'Dias até ganhar'], rows: channels.map((r) => [channelLabel(r.key), r.leads, r.won, pct(r.conv), brl(r.revenue), r.won ? brl(r.ticket) : '—', daysTxt(r.daysToWin)]) },
      { title: 'Por segmento', columns: ['Segmento', 'Leads', 'Ganhos', 'Conversão', 'Receita', 'Ticket', 'Dias até ganhar'], rows: segments.map((r) => [r.key, r.leads, r.won, pct(r.conv), brl(r.revenue), r.won ? brl(r.ticket) : '—', daysTxt(r.daysToWin)]) },
    ],
  })

  return (
    <div className="rf-fade-up">
      <div style={{ display: 'flex', gap: 6, marginBottom: 14, flexWrap: 'wrap' }}>
        <button style={btn} onClick={() => exportCSV(csvRows(channels, channelLabel, 'Canal'), 'crescimento_por_canal')}><Download size={13} /> CSV por canal</button>
        <button style={btn} onClick={() => exportCSV(csvRows(segments, segName, 'Segmento'), 'crescimento_por_segmento')}><Download size={13} /> CSV por segmento</button>
        <button style={btn} onClick={exportPdf}><Download size={13} /> PDF</button>
      </div>

      <OriginBackfill rows={data.rows} demo={demo} onDone={data.reload} />

      <Kpis items={[
        [Users, 'Leads novos', total.leads.toLocaleString('pt-BR'), C.pur, `${channels.length} ${channels.length === 1 ? 'origem' : 'origens'}`],
        [TrendingUp, 'Viraram venda', pct(total.conv), C.grn, `${total.won} de ${total.leads}`],
        [DollarSign, 'Receita', brl(total.revenue), C.org, total.extraRevenue ? `com ${brl(total.extraRevenue)} de negócios adicionais` : null],
        [Receipt, 'Ticket médio', total.won ? brl(total.ticket) : '—', '#2563EB'],
        [Timer, 'Dias até ganhar', daysTxt(total.daysToWin), '#0891B2', 'média, da entrada à venda'],
      ]} />

      {total.leads === 0 ? (
        <EmptyState icon={Sprout} title="Nenhum lead novo neste período" message="Troque o período ou cadastre/importe leads para ver de onde eles vêm." />
      ) : (
        <>
          {insights.length > 0 && (
            <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {insights.map((i) => (
                <p key={i.text} style={{ margin: 0, display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 13, color: C.tx }}>
                  {i.kind === 'warn' ? <AlertTriangle size={15} color="#D97706" style={{ flexShrink: 0, marginTop: 2 }} /> : <Lightbulb size={15} color={C.org} style={{ flexShrink: 0, marginTop: 2 }} />}
                  <span>{i.text}</span>
                </p>
              ))}
            </div>
          )}
          <Table first="Canal" title="Por canal de origem" hint="Leads que entraram no período e o que aconteceu com eles." rows={channels} nameOf={channelLabel} colorOf={channelColor} />
          <Table
            first="Segmento" title="Por segmento" hint="Ramo da empresa (cadastro da empresa, ou a categoria trazida pela prospecção)."
            rows={segShown} nameOf={segName} colorOf={segColor}
            footer={segments.length > SEG_LIMIT && <button style={{ ...btn, marginTop: 12 }} onClick={() => setAllSegs((v) => !v)}>{allSegs ? 'Mostrar menos' : `Ver todos os ${segments.length} segmentos`}</button>}
          />
        </>
      )}
      <Trend trend={trend} />
    </div>
  )
}

// Demonstração: ~120 leads espalhados em 6 meses, com canais e segmentos variados.
export function demoRows(now = Date.now()) {
  const plan = [
    ['whatsapp', 'Odontologia', 34, 0.32], ['instagram', 'Estética', 22, 0.18], ['google_maps', 'Odontologia', 18, 0.22],
    ['meta_lead_ad', 'Estética', 16, 0.25], ['planilha clientes', 'Contabilidade', 14, 0.07], ['cnpj', 'Contabilidade', 10, 0.3], ['', '', 8, 0],
  ]
  const rows = []
  let n = 0
  for (const [source, category, count, rate] of plan) {
    for (let i = 0; i < count; i++) {
      n++
      const age = (n * 37) % 175
      const created = now - age * 86_400_000
      const won = i < Math.round(count * rate)
      const lost = !won && i % 4 === 0
      const value = 800 + ((n * 131) % 9) * 350
      rows.push({
        id: `demo-${n}`, source, channel: source === 'instagram' ? 'instagram' : 'whatsapp', source_meta: category ? { category } : {},
        stage: won ? 'closed' : lost ? 'lost' : 'lead', value, won_value: won ? value : null,
        created_at: new Date(created).toISOString(), won_at: won ? new Date(created + (4 + (n % 18)) * 86_400_000).toISOString() : null,
      })
    }
  }
  return rows
}
