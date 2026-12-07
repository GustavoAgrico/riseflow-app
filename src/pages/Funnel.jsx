import React, { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { pipelineQuery } from '@lib/pipeline'
import { useAuth } from '@context/AuthContext'
import { exportCSV } from '@utils/exportUtils'
import { logger } from '@services/activityLogger'
import { useStages } from '@hooks/useStages'
import { usePeriod } from '@hooks/usePeriod'
import { useIsMobile } from '@hooks/useIsMobile'
import { computeSalesMetrics, periodRange, brl, pct } from '@lib/metrics'
import { DEMO_DEALS } from '@constants/demoDeals'
import { Layout } from '@components/Layout/Layout'
import { Users, TrendingUp, DollarSign, Ticket, Target, Phone, X, Download, Trophy, XCircle, Clock, ArrowDown, Sparkles } from 'lucide-react'

const PERIODS = { '1d': ['0-6h', '6-12h', '12-18h', '18-24h'], '7d': ['Dia 1-2', 'Dia 3-4', 'Dia 5-6', 'Dia 7'], '30d': ['Semana 1', 'Semana 2', 'Semana 3', 'Semana 4'], '90d': ['Mês 1', 'Mês 2', 'Mês 3', 'Mês 4'] }
const daysAgo = t => Math.max(0, Math.round((Date.now() - new Date(t).getTime()) / 864e5))
// "#RRGGBB" + alfa (0–1) → "#RRGGBBAA"; outras notações passam direto.
const alpha = (c, a) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c + Math.round(a * 255).toString(16).padStart(2, '0') : c)
const num = n => Number(n || 0).toLocaleString('pt-BR')

// Funil: etapas abertas + ganho formam o afunilamento; "perdido" sai pelo lado (card de resultado).
// Conversão entre etapas = quantos chegaram à próxima ÷ quantos chegaram a esta (quem está adiante já passou por aqui).
export function funnelShape(stages, countOf) {
  const flow = stages.filter(s => s.kind !== 'lost')
  const n = flow.length
  const widths = flow.map((_, i) => 100 - (n > 1 ? (i / n) * 72 : 0))
  const reached = flow.map((_, i) => flow.slice(i).reduce((a, s) => a + countOf(s.id), 0))
  return flow.map((s, i) => ({
    ...s, top: widths[i], bottom: i < n - 1 ? widths[i + 1] : Math.max(18, widths[i] - 72 / Math.max(n, 1)),
    reached: reached[i], next: i < n - 1 ? (reached[i] ? Math.round((reached[i + 1] / reached[i]) * 100) : null) : null,
  }))
}

const Kpi = ({ icon: Ic, label, value, hint, color, i }) => (
  <div className="rf-panel rf-fade-up rf-stagger" style={{ '--i': i, padding: '16px 14px 14px', overflow: 'hidden', height: '100%', boxSizing: 'border-box' }}>
    <span aria-hidden style={{ position: 'absolute', inset: '0 0 auto 0', height: 2, background: `linear-gradient(90deg, ${color}, transparent)` }} />
    <span style={{ width: 34, height: 34, borderRadius: 10, display: 'grid', placeItems: 'center', background: `linear-gradient(135deg, ${alpha(color, 0.28)}, ${alpha(color, 0.08)})`, border: `1px solid ${alpha(color, 0.35)}` }}>
      <Ic size={17} color={color} />
    </span>
    <p style={{ margin: '10px 0 2px', fontSize: 12, color: 'var(--ink-3)', fontWeight: 600 }}>{label}</p>
    <p style={{ margin: 0, fontSize: 'clamp(17px, 1.7vw, 24px)', whiteSpace: 'nowrap', fontWeight: 800, letterSpacing: '-.02em', fontVariantNumeric: 'tabular-nums', color: 'var(--ink-1)' }}>{value}</p>
    {hint && <p style={{ margin: '3px 0 0', fontSize: 11, color: 'var(--ink-4)' }}>{hint}</p>}
  </div>
)

export const Funnel = () => {
  const { user, ownerUserId, isDemoMode } = useAuth()
  const { stages } = useStages()
  const mobile = useIsMobile()
  const STAGES = stages.map(s => ({ k: s.label, id: s.key, color: s.color, kind: s.kind }))
  const firstId = STAGES[0]?.id || 'lead'
  const { period, setPeriod, options: periodOptions } = usePeriod()
  const [loading, setLoading] = useState(true)
  const [clients, setClients] = useState([])
  const [err, setErr] = useState('')
  const [hover, setHover] = useState(null)
  const [modal, setModal] = useState(null)

  useEffect(() => {
    let on = true
    ;(async () => {
      setLoading(true); setErr('')
      // Modo demo: usa contatos de exemplo (não bate no banco), como CRM/Campanhas.
      if (isDemoMode) { if (on) { setClients(DEMO_DEALS); setLoading(false) } return }
      try {
        if (!ownerUserId) throw new Error('sem usuário')
        // select('*') evita falhar se a migração (stage/value) ainda não foi rodada
        // Principal + negócios adicionais (all_deals); sem a migração, só clientes.
        const { data, error } = await pipelineQuery(supabase, (t) => t.select('*').eq('user_id', ownerUserId))
        if (error) throw error
        if (on) setClients(data ?? [])
      } catch (e) {
        console.warn('[Funnel] erro ao carregar contatos:', e?.message ?? e)
        if (on) { setClients([]); setErr('Não foi possível carregar seus contatos') }
      }
      if (on) setLoading(false)
    })()
    return () => { on = false }
  }, [ownerUserId, isDemoMode])

  const start = periodRange(period).start
  // Indicadores derivam da fonte única (src/lib/metrics) — mesmas regras do Dashboard.
  const m = computeSalesMetrics(clients, stages, { start })
  const byStage = new Map(m.byStage.map(s => [s.key, s]))
  const inPeriod = clients.filter(c => new Date(c.created_at).getTime() >= start)
  const list = id => inPeriod.filter(c => (c.stage || firstId) === id)
  const count = id => byStage.get(id)?.count ?? 0
  const value = id => byStage.get(id)?.value ?? 0
  const share = id => Math.round((byStage.get(id)?.share ?? 0) * 100) + '%'
  const shareN = id => (byStage.get(id)?.share ?? 0) * 100
  const avgT = id => { const l = list(id); return l.length ? Math.round(l.reduce((s, c) => s + daysAgo(c.created_at), 0) / l.length) + 'd' : '—' }

  const total = m.total
  const totalValue = m.byStage.reduce((s, x) => s + x.value, 0)
  const stageProb = new Map(stages.map(s => [s.key, s.probability ?? 0]))
  const weightedPipeline = m.byStage.reduce((s, x) => s + x.value * (stageProb.get(x.key) ?? 0) / 100, 0)
  const wValue = id => value(id) * (stageProb.get(id) ?? 0) / 100

  const buckets = [0, 0, 0, 0]
  const span = Math.max(1, (Date.now() - start) / 4)
  inPeriod.forEach(c => { const i = Math.min(3, Math.max(0, Math.floor((new Date(c.created_at).getTime() - start) / span))); buckets[i]++ })
  const bMax = Math.max(...buckets, 1)

  const shape = funnelShape(STAGES, count)
  const lostStages = STAGES.filter(s => s.kind === 'lost')
  const lostCount = lostStages.reduce((a, s) => a + count(s.id), 0)
  const lostValue = lostStages.reduce((a, s) => a + value(s.id), 0)
  const wonStages = STAGES.filter(s => s.kind === 'won')
  const wonCount = wonStages.reduce((a, s) => a + count(s.id), 0)
  const wonValue = wonStages.reduce((a, s) => a + value(s.id), 0)

  const exportCsv = () => {
    logger.log(user?.id, 'export_csv', { category: 'system', description: 'Exportou o funil de vendas (CSV)' })
    exportCSV(STAGES.map(st => ({
      Etapa: st.k, Quantidade: count(st.id), 'Valor Total': value(st.id),
      'Pct do Total': share(st.id), 'Tempo Medio': avgT(st.id),
    })), 'funil_vendas')
  }

  const td = { padding: '12px 10px', borderTop: '1px solid var(--border)', textAlign: 'left', fontVariantNumeric: 'tabular-nums' }
  const th = { padding: '0 10px 10px', fontSize: 11, color: 'var(--ink-4)', textAlign: 'left', textTransform: 'uppercase', letterSpacing: '.05em', fontWeight: 700, whiteSpace: 'nowrap' }

  return (
    <Layout title="Funil de Vendas" subtitle="Por onde seus negócios passam e onde eles travam">
      <div style={{ maxWidth: 1040, margin: '0 auto' }}>
        {/* Barra de ferramentas */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 18 }}>
          <div className="rf-seg" role="group" aria-label="Período">
            {periodOptions.map(o => <button key={o.key} aria-pressed={period === o.key} onClick={() => setPeriod(o.key)}>{o.label}</button>)}
          </div>
          {isDemoMode && <span className="rf-chip" style={{ color: '#C4B5FD', borderColor: '#7C3AED55' }}><Sparkles size={12} /> Modo demo · contatos de exemplo</span>}
          <button onClick={exportCsv} style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 7, background: 'var(--surface-1)', border: '1px solid var(--border)', borderRadius: 10, color: 'var(--ink-1)', fontSize: 13, fontWeight: 700, padding: '8px 14px', cursor: 'pointer', fontFamily: 'inherit' }}>
            <Download size={14} /> Exportar CSV
          </button>
        </div>

        {loading ? (
          <div className="rf-panel" style={{ padding: 28 }}>
            {[100, 82, 64, 46, 30].map(w => <div key={w} className="rf-skeleton" style={{ width: w + '%', height: 62, margin: '0 auto 8px', borderRadius: 12 }} />)}
          </div>
        ) : err ? (
          <p style={{ textAlign: 'center', color: 'var(--ink-4)', fontSize: 14, marginTop: 40 }}>{err}</p>
        ) : (
          <>
            {/* SEÇÃO 1 — FUNIL */}
            <div className="rf-panel rf-fade-up" style={{ padding: mobile ? '18px 14px' : '24px 26px', overflow: 'hidden' }}>
              <span aria-hidden style={{ position: 'absolute', inset: 0, background: 'radial-gradient(600px 260px at 50% 0%, rgba(124,58,237,.14), transparent 70%)', pointerEvents: 'none' }} />
              <div style={{ position: 'relative', display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', marginBottom: 18 }}>
                <h3 className="rf-section-title" style={{ margin: 0 }}>Funil</h3>
                <span style={{ fontSize: 12, color: 'var(--ink-4)' }}>{num(total)} negócio{total !== 1 ? 's' : ''} no período · clique numa etapa para ver os contatos</span>
              </div>

              <div role="list" aria-label="Etapas do funil" style={{ position: 'relative', display: 'grid', gap: 0 }}>
                {shape.map((st, i) => {
                  const on = hover === st.id
                  const won = st.kind === 'won'
                  return (
                    <React.Fragment key={st.id}>
                      <div role="listitem" style={{ display: 'grid', gridTemplateColumns: mobile ? '1fr' : 'minmax(130px, 170px) 1fr minmax(130px, 170px)', alignItems: 'center', gap: 16 }}>
                        {!mobile && (
                          <div style={{ textAlign: 'right' }}>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 13.5, fontWeight: 800, color: won ? '#34D399' : 'var(--ink-1)' }}>
                              {won && <Trophy size={13} />}{st.k}
                              <span aria-hidden style={{ width: 8, height: 8, borderRadius: 99, background: st.color, boxShadow: `0 0 10px ${st.color}` }} />
                            </div>
                            <div style={{ fontSize: 11, color: 'var(--ink-4)', marginTop: 2, display: 'inline-flex', alignItems: 'center', gap: 4, width: '100%', justifyContent: 'flex-end' }}><Clock size={10} /> {avgT(st.id)} em média</div>
                          </div>
                        )}
                        <button type="button" onClick={() => setModal(st)} onMouseEnter={() => setHover(st.id)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(st.id)} onBlur={() => setHover(null)}
                          aria-label={`${st.k}: ${count(st.id)} negócios, ${brl(value(st.id))}`}
                          style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', filter: `drop-shadow(0 ${on ? 14 : 8}px ${on ? 26 : 18}px ${alpha(st.color, on ? 0.55 : 0.32)})`, transition: 'filter .2s, transform .2s', transform: on ? 'scale(1.015)' : 'none', fontFamily: 'inherit' }}>
                          <div style={{
                            height: mobile ? 64 : 70,
                            clipPath: `polygon(${50 - st.top / 2}% 0, ${50 + st.top / 2}% 0, ${50 + st.bottom / 2}% 100%, ${50 - st.bottom / 2}% 100%)`,
                            background: `linear-gradient(180deg, rgba(255,255,255,.22), rgba(255,255,255,0) 42%), linear-gradient(90deg, ${alpha(st.color, 0.78)}, ${st.color} 50%, ${alpha(st.color, 0.78)})`,
                            display: 'grid', placeItems: 'center', color: '#fff', textShadow: '0 1px 8px rgba(0,0,0,.35)',
                          }}>
                            <div style={{ lineHeight: 1.05, textAlign: 'center' }}>
                              {mobile && <div style={{ fontSize: 11, fontWeight: 700, opacity: 0.92 }}>{st.k}</div>}
                              <div style={{ fontSize: mobile ? 20 : 24, fontWeight: 900, letterSpacing: '-.02em', fontVariantNumeric: 'tabular-nums' }}>{num(count(st.id))}</div>
                              <div style={{ fontSize: 10.5, fontWeight: 700, opacity: 0.85 }}>{share(st.id)} do total</div>
                            </div>
                          </div>
                        </button>
                        {!mobile && (
                          <div>
                            <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--ink-1)', fontVariantNumeric: 'tabular-nums' }}>{brl(value(st.id))}</div>
                            <span style={{ display: 'inline-block', marginTop: 3, fontSize: 10.5, fontWeight: 700, color: st.color, background: alpha(st.color, 0.14), border: `1px solid ${alpha(st.color, 0.35)}`, borderRadius: 99, padding: '1px 8px' }}>
                              {stageProb.get(st.id) ?? 0}% de chance
                            </span>
                          </div>
                        )}
                      </div>
                      {st.next != null && (
                        <div style={{ display: 'flex', justifyContent: 'center', margin: '5px 0' }}>
                          <span title="Dos que chegaram a esta etapa, quantos avançaram" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 700, color: st.next >= 50 ? '#34D399' : st.next >= 25 ? '#FBBF24' : '#F87171', background: 'var(--surface-1)', border: '1px solid var(--hairline-1, var(--border))', borderRadius: 99, padding: '2px 10px' }}>
                            <ArrowDown size={11} /> {st.next}% avançam
                          </span>
                        </div>
                      )}
                    </React.Fragment>
                  )
                })}
              </div>

              {/* Resultado: ganhos × perdidos */}
              <div style={{ position: 'relative', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 12, marginTop: 22 }}>
                {[['Ganhos', Trophy, '#22C55E', wonCount, wonValue, `${pct(m.convRate)} dos encerrados`, wonStages[0]], ['Perdidos', XCircle, '#EF4444', lostCount, lostValue, `${pct(m.lostRate)} dos encerrados`, lostStages[0]]].map(([l, Ic, c, n, v, hint, st]) => (
                  <button key={l} type="button" onClick={() => st && setModal(st)} disabled={!st}
                    style={{ textAlign: 'left', display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', borderRadius: 14, background: `linear-gradient(135deg, ${alpha(c, 0.14)}, ${alpha(c, 0.03)})`, border: `1px solid ${alpha(c, 0.35)}`, cursor: st ? 'pointer' : 'default', color: 'var(--ink-1)', fontFamily: 'inherit' }}>
                    <span style={{ width: 38, height: 38, borderRadius: 12, display: 'grid', placeItems: 'center', background: alpha(c, 0.18), flexShrink: 0 }}><Ic size={19} color={c} /></span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: 'block', fontSize: 12, color: 'var(--ink-3)', fontWeight: 700 }}>{l}</span>
                      <span style={{ display: 'block', fontSize: 20, fontWeight: 900, fontVariantNumeric: 'tabular-nums' }}>{num(n)} <span style={{ fontSize: 13, fontWeight: 700, color: c }}>{brl(v)}</span></span>
                      <span style={{ display: 'block', fontSize: 11, color: 'var(--ink-4)' }}>{hint}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* SEÇÃO 2 — KPIs */}
            <div style={{ display: 'grid', gridTemplateColumns: mobile ? 'repeat(2, minmax(0, 1fr))' : 'repeat(5, minmax(0, 1fr))', gap: 12, marginTop: 16 }}>
              {[
                [Users, 'Negócios no período', num(total), 'contatos e negócios adicionais', '#A78BFA'],
                [TrendingUp, 'Taxa de conversão', pct(m.convRate), 'ganhos ÷ encerrados', '#34D399'],
                [DollarSign, 'Pipeline em aberto', brl(m.pipeline), 'valor dos negócios ativos', '#38BDF8'],
                [Target, 'Pipeline ponderado', brl(weightedPipeline), 'valor × chance de cada etapa', '#FF8A3D'],
                [Ticket, 'Ticket médio', brl(m.ticket), 'receita ganha ÷ ganhos', '#F472B6'],
              ].map(([ic, l, v, h, c], i, all) => (
                <div key={l} style={mobile && i === all.length - 1 ? { gridColumn: '1 / -1' } : undefined}><Kpi icon={ic} label={l} value={v} hint={h} color={c} i={i} /></div>
              ))}
            </div>

            {/* SEÇÃO 3 — NOVOS CONTATOS POR PERÍODO */}
            <div className="rf-panel rf-fade-up" style={{ padding: 20, marginTop: 16 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 14 }}>
                <h3 className="rf-section-title" style={{ margin: 0 }}>Novos contatos por período</h3>
                <span style={{ fontSize: 12, color: 'var(--ink-4)' }}>{num(inPeriod.length)} no total</span>
              </div>
              <div role="img" aria-label={`Novos contatos: ${PERIODS[period].map((lb, i) => `${lb} ${buckets[i]}`).join(', ')}`}
                style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: mobile ? 10 : 22, alignItems: 'end', height: 170, padding: '0 4px', backgroundImage: 'linear-gradient(var(--border) 1px, transparent 1px)', backgroundSize: '100% 42px', backgroundPosition: '0 -1px' }}>
                {PERIODS[period].map((lb, i) => (
                  <div key={lb} style={{ height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--ink-1)', fontVariantNumeric: 'tabular-nums' }}>{buckets[i]}</span>
                    <div style={{ width: '100%', maxWidth: 88, height: `${Math.max(4, (buckets[i] / bMax) * 118)}px`, borderRadius: '10px 10px 4px 4px', background: 'linear-gradient(180deg, #A78BFA, #7C3AED 55%, rgba(124,58,237,.55))', boxShadow: '0 8px 22px rgba(124,58,237,.35), inset 0 1px 0 rgba(255,255,255,.25)', transition: 'height .4s' }} />
                  </div>
                ))}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: mobile ? 10 : 22, padding: '8px 4px 0' }}>
                {PERIODS[period].map(lb => <span key={lb} style={{ textAlign: 'center', fontSize: 11.5, color: 'var(--ink-4)', fontWeight: 600 }}>{lb}</span>)}
              </div>
            </div>

            {/* SEÇÃO 4 — TABELA */}
            <div className="rf-panel rf-fade-up" style={{ padding: 20, marginTop: 16, marginBottom: 8 }}>
              <h3 className="rf-section-title" style={{ margin: '0 0 14px' }}>Detalhamento por etapa</h3>
              <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, minWidth: 620 }}>
                <thead><tr>{['Etapa', 'Qtd', 'Valor total', 'Chance', 'Valor ponderado', '% do total', 'Tempo médio'].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
                <tbody>
                  {STAGES.map(st => {
                    const cl = st.kind === 'won' ? '#34D399' : st.kind === 'lost' ? '#F87171' : 'var(--ink-1)'
                    return (
                      <tr key={st.id} onClick={() => setModal(st)} style={{ cursor: 'pointer' }}>
                        <td style={{ ...td, color: cl, fontWeight: 700 }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><span aria-hidden style={{ width: 9, height: 9, borderRadius: 3, background: st.color }} />{st.k}</span>
                        </td>
                        <td style={{ ...td, fontWeight: 700 }}>{num(count(st.id))}</td>
                        <td style={td}>{brl(value(st.id))}</td>
                        <td style={{ ...td, color: 'var(--ink-3)' }}>{stageProb.get(st.id) ?? 0}%</td>
                        <td style={{ ...td, fontWeight: 700, color: '#A78BFA' }}>{brl(wValue(st.id))}</td>
                        <td style={td}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                            <span style={{ width: 54, height: 6, borderRadius: 99, background: 'var(--surface-1, var(--border))', overflow: 'hidden' }}><span style={{ display: 'block', width: `${shareN(st.id)}%`, height: '100%', background: st.color, borderRadius: 99 }} /></span>
                            {share(st.id)}
                          </span>
                        </td>
                        <td style={{ ...td, color: 'var(--ink-3)' }}>{avgT(st.id)}</td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot><tr style={{ background: 'var(--surface-1, transparent)' }}>
                  <td style={{ ...td, fontWeight: 800 }}>Total</td>
                  <td style={{ ...td, fontWeight: 800 }}>{num(total)}</td>
                  <td style={{ ...td, fontWeight: 800 }}>{brl(totalValue)}</td>
                  <td style={td}>—</td>
                  <td style={{ ...td, fontWeight: 800, color: '#A78BFA' }}>{brl(weightedPipeline)}</td>
                  <td style={td}>—</td><td style={td}>—</td>
                </tr></tfoot>
              </table></div>
            </div>
          </>
        )}
      </div>

      {modal && (
        <div onClick={() => setModal(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(3,6,12,.72)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 20 }}>
          <div role="dialog" aria-label={`Contatos em ${modal.k}`} onClick={e => e.stopPropagation()} className="rf-fade-up"
            style={{ background: 'var(--panel, var(--card))', border: `1px solid ${alpha(modal.color, 0.45)}`, borderRadius: 18, width: 460, maxWidth: '100%', overflow: 'hidden', boxShadow: `0 30px 80px rgba(0,0,0,.5), 0 0 0 4px ${alpha(modal.color, 0.12)}` }}>
            <div style={{ padding: '16px 18px', background: `linear-gradient(135deg, ${alpha(modal.color, 0.3)}, ${alpha(modal.color, 0.06)})`, display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ flex: 1 }}>
                <span style={{ display: 'block', fontSize: 16, fontWeight: 900, color: 'var(--ink-1)' }}>{modal.k}</span>
                <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>{num(count(modal.id))} negócio{count(modal.id) !== 1 ? 's' : ''} · {brl(value(modal.id))}</span>
              </span>
              <button onClick={() => setModal(null)} aria-label="Fechar" style={{ background: 'none', border: 'none', color: 'var(--ink-2)', cursor: 'pointer', display: 'flex', padding: 4 }}><X size={18} /></button>
            </div>
            <div style={{ maxHeight: 380, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, padding: 14 }}>
              {list(modal.id).length === 0 ? <p style={{ color: 'var(--ink-4)', fontSize: 13, textAlign: 'center', margin: '14px 0' }}>Nenhum contato nesta etapa</p>
                : list(modal.id).map(c => (
                  <div key={c.id} style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 12, padding: '10px 12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                      <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--ink-1)' }}>{c.name || '—'}</span>
                      <span style={{ fontSize: 13, fontWeight: 800, color: modal.color, fontVariantNumeric: 'tabular-nums' }}>{brl(Number(c.value) || 0)}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginTop: 3, fontSize: 12, color: 'var(--ink-4)' }}>
                      <span>{(c.tags && c.tags.length) ? c.tags.join(', ') : (c.channel || '—')}</span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Phone size={12} /> {c.phone || '—'}</span>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}
    </Layout>
  )
}
