import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { usePlan } from '@hooks/usePlan'
import { Layout } from '@components/Layout/Layout'
import {
  MessageCircle, Users, Users2, Zap, TrendingUp, ArrowUpRight, ArrowDownRight,
  CheckCircle, AlertCircle, Wifi, Sparkles, GitBranch, DollarSign, Target, Ticket,
  Instagram, Facebook, Link as LinkIcon, Activity,
  AlertTriangle, Clock, Flame, Calendar, Filter, HeartPulse,
} from 'lucide-react'
import {
  AreaChart, Area, BarChart, Bar, ComposedChart, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, PieChart, Pie, Cell,
} from 'recharts'
import { useDashboardData } from '@hooks/useDashboardData'
import { useTodayData } from '@hooks/useTodayData'
import { useStages } from '@hooks/useStages'
import { usePeriod } from '@hooks/usePeriod'
import { computeSalesMetrics, periodRange } from '@lib/metrics'
import { onlyPrincipal } from '@lib/pipeline'
import { DEMO_DEALS } from '@constants/demoDeals'
import { useOnboarding } from '@hooks/useOnboarding'
import { OnboardingWizard } from '@components/OnboardingWizard'
import { LiveConversations } from '@components/Dashboard/LiveConversations'
import { GoalPanel } from '@components/Goals/GoalPanel'
import { LeadStatusPanel } from '@components/Dashboard/LeadStatusPanel'
import { useApp } from '@context/AppContext'
import { useAuth } from '@context/AuthContext'
import clsx from 'clsx'
import { CountUp, RevealText, Segmented } from '@components/motion'
import { Panel, FunnelBars, Donut, AreaTrend, HealthList } from '@components/Pipeline/Charts'
import { leadsPerDay, stageReach, pipelineHealth } from '@lib/pipelineStats'

const CH_COLOR = {
  whatsapp: '#22C55E',
  instagram: '#EC4899',
  facebook: '#3B82F6',
  telegram: '#38BDF8',
}

const brlShort = (n) => {
  const v = Number(n) || 0
  if (v >= 1000) return 'R$ ' + (v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + 'k'
  return 'R$ ' + v.toLocaleString('pt-BR')
}

// ── Inline sparkline (SVG, no deps) ──────────────────────────────────────────
const Sparkline = ({ data = [], color = '#FF6B35', w = 72, h = 30 }) => {
  if (data.length < 2 || data.every(v => v === 0)) return null
  const max = Math.max(...data, 1)
  const min = Math.min(...data)
  const rng = max - min || 1
  const pts = data.map((v, i) => [
    (i / (data.length - 1)) * w,
    h - 4 - ((v - min) / rng) * (h - 8),
  ])
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')
  const area = `${line} L${w},${h} L0,${h} Z`
  const last = pts[pts.length - 1]
  const uid = `sp${color.replace(/\W/g, '')}`
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ flexShrink: 0 }}>
      <defs>
        <linearGradient id={uid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity=".28" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${uid})`} />
      <path d={line} stroke={color} strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r="2.5" fill={color} />
      <circle cx={last[0]} cy={last[1]} r="5" fill={color} fillOpacity=".18" />
    </svg>
  )
}

// ── Stat card ─────────────────────────────────────────────────────────────────
const statCardSurface = {
  position: 'relative',
  overflow: 'hidden',
  padding: 18,
  borderRadius: 16,
  border: '1px solid var(--border)',
  background: 'linear-gradient(180deg, rgba(255,255,255,.035), rgba(255,255,255,.01)), var(--card)',
  boxShadow: '0 1px 0 rgba(255,255,255,.03) inset, 0 16px 40px -28px rgba(0,0,0,.6)',
}
const StatCard =({ icon: Icon, label, value, change, color, hex = '#FF6B35', sparkData, to, trend }) => {
  // trend definido ('up'/'down') → pílula verde/vermelha com seta coerente (delta real).
  // trend indefinido → mantém a cor do card (compatibilidade).
  const dColor = trend == null ? hex : trend === 'down' ? '#EF4444' : '#10B981'
  const DArrow = trend === 'down' ? ArrowDownRight : ArrowUpRight
  const content = (
    <>
      {/* Radial color glow */}
      <div style={{
        position: 'absolute', inset: 0, pointerEvents: 'none',
        background: `radial-gradient(ellipse at 110% -10%, ${hex}22 0%, transparent 65%)`,
      }} />
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 14 }}>
        <div className={clsx('w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0', color)}
             style={{ boxShadow: `0 4px 18px ${hex}55` }}>
          <Icon size={18} className="text-white" />
        </div>
        <Sparkline data={sparkData} color={hex} />
      </div>
      <p className="font-display font-bold text-white"
         style={{ fontSize: 26, fontVariantNumeric: 'tabular-nums', letterSpacing: '-.03em', lineHeight: 1, marginBottom: 5 }}>
        <CountUp value={value} />
      </p>
      <p style={{ fontSize: 11, color: 'var(--ink-4)', marginBottom: 10 }}>{label}</p>
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: `${dColor}14`, border: `1px solid ${dColor}2b`, color: dColor, borderRadius: 20, padding: '3px 9px' }}>
        <DArrow size={11} />
        <span style={{ fontSize: 11, fontWeight: 600 }}>{change}</span>
      </div>
      {/* Hint "Acessar" no hover (só quando o card é clicável) */}
      {to && (
        <div className="opacity-0 group-hover:opacity-100"
             style={{ position: 'absolute', bottom: 12, right: 14, display: 'flex', alignItems: 'center', gap: 3, fontSize: 11, fontWeight: 700, color: hex, transition: 'opacity .15s' }}>
          Acessar <ArrowUpRight size={12} />
        </div>
      )}
    </>
  )
  const cls = clsx('stat-card group', to && 'cursor-pointer hover:border-white/15 transition-colors')
  if (to) {
    return <Link to={to} className={cls} style={{ ...statCardSurface, display: 'block', textDecoration: 'none' }}>{content}</Link>
  }
  return <div className={cls} style={statCardSurface}>{content}</div>
}

// ── Anel de conversão do hero: o arco cresce até a taxa e brilha ──────────────
const ConvRing = ({ pct = 0, size = 70 }) => {
  const r = (size - 8) / 2, c = 2 * Math.PI * r
  const [shown, setShown] = React.useState(0)
  React.useEffect(() => { const t = requestAnimationFrame(() => setShown(Math.max(0, Math.min(100, pct)))); return () => cancelAnimationFrame(t) }, [pct])
  return (
    <div title="Taxa de conversão no período" style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-label={`Conversão ${pct}%`} role="img" style={{ filter: 'drop-shadow(0 0 10px rgba(16,185,129,.45))' }}>
        <defs>
          <linearGradient id="convRingGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#34D399" /><stop offset="100%" stopColor="#10B981" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--hero-tile-border)" strokeWidth="7" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="url(#convRingGrad)" strokeWidth="7" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - shown / 100)} transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: 'stroke-dashoffset 1.3s cubic-bezier(.2,.8,.2,1)' }} />
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center' }}>
        <div>
          <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--hero-ink-1)', lineHeight: 1 }}><CountUp value={`${pct}%`} /></div>
          <div style={{ fontSize: 8.5, color: 'var(--hero-ink-3)', marginTop: 2, letterSpacing: '.06em', textTransform: 'uppercase' }}>conversão</div>
        </div>
      </div>
    </div>
  )
}

// ── Channel dot (inline style) ────────────────────────────────────────────────
const ChDot = ({ channel }) => (
  <span style={{
    width: 6, height: 6, borderRadius: '50%', flexShrink: 0, display: 'inline-block',
    background: CH_COLOR[channel] || 'var(--ink-4)',
  }} />
)

// ── Status badge ──────────────────────────────────────────────────────────────
const StatusBadge = ({ status }) => {
  const map = {
    active:  { bg: '#10B98118', fg: '#10B981', label: 'Ativo' },
    pending: { bg: '#EAB30818', fg: '#EAB308', label: 'Pendente' },
    closed:  { bg: '#64748B18', fg: 'var(--ink-4)', label: 'Fechado' },
  }
  const s = map[status] || map.closed
  return (
    <span style={{ background: s.bg, color: s.fg, borderRadius: 20, padding: '3px 10px', fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap' }}>
      {s.label}
    </span>
  )
}

// ── Premium tooltip ───────────────────────────────────────────────────────────
const CustomTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null
  return (
    <div style={{
      background: 'rgba(8,12,24,0.96)',
      border: '1px solid rgba(255,107,53,0.2)',
      borderRadius: 12, padding: '10px 14px',
      backdropFilter: 'blur(24px)',
      boxShadow: '0 8px 40px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.04)',
      minWidth: 148,
    }}>
      <p style={{ fontSize: 10, color: '#475569', marginBottom: 9, textTransform: 'uppercase', letterSpacing: '.06em', fontWeight: 600 }}>{label}</p>
      {payload.map((p, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: i ? 6 : 0 }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: p.color, flexShrink: 0 }} />
          <span style={{ fontSize: 12, color: 'var(--ink-3)', flex: 1 }}>{p.name}</span>
          <span style={{ fontSize: 13, fontWeight: 700, color: '#fff', fontVariantNumeric: 'tabular-nums', paddingLeft: 12 }}>{p.value}</span>
        </div>
      ))}
    </div>
  )
}

// ── Custom active dot with outer ring ─────────────────────────────────────────
const ActiveDot = ({ cx, cy, fill }) => (
  <g>
    <circle cx={cx} cy={cy} r={8} fill={fill} fillOpacity={0.12} />
    <circle cx={cx} cy={cy} r={4} fill={fill} />
    <circle cx={cx} cy={cy} r={7.5} stroke={fill} strokeWidth={1.5} fill="none" />
  </g>
)

// ── Loading skeleton ───────────────────────────────────────────────────────────
const LoadingSkeleton = () => (
  <div className="space-y-6 animate-pulse">
    <div className="h-20 rf-panel rounded-2xl" />
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      {[...Array(4)].map((_, i) => <div key={i} className="h-36 rf-panel rounded-2xl" />)}
    </div>
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-2 h-72 rf-panel rounded-2xl" />
      <div className="h-72 rf-panel rounded-2xl" />
    </div>
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {[...Array(2)].map((_, i) => <div key={i} className="h-64 rf-panel rounded-2xl" />)}
    </div>
  </div>
)

// ── Empty state ───────────────────────────────────────────────────────────────
const EmptyState = ({ userName, onCreateFlow }) => (
  <div className="flex flex-col items-center justify-center min-h-[60vh] text-center animate-fade-in">
    <div className="w-24 h-24 rounded-3xl flex items-center justify-center mx-auto mb-6 animate-float glow-orange" style={{ background: 'linear-gradient(135deg, #FF6B35, #E55100)', boxShadow: '0 8px 32px #FF6B3540' }}>
      <span style={{ fontSize: 36, fontWeight: 900, color: '#fff', letterSpacing: '-1px', fontFamily: 'DM Sans, sans-serif' }}>RF</span>
    </div>
    <h2 className="font-display font-bold text-3xl text-white mb-3">
      Bem-vindo ao RiseFlow{userName ? `, ${userName}` : ''}!
    </h2>
    <p className="text-slate-400 max-w-md mb-8 leading-relaxed text-sm">
      Configure suas integrações para começar a automatizar suas mensagens e gerenciar seus clientes.
    </p>
    <div className="flex flex-wrap gap-4 justify-center mb-14">
      <Link to="/integrations" className="btn-primary px-7 py-3 text-base">
        <MessageCircle size={18} />Conectar WhatsApp
      </Link>
      <button onClick={onCreateFlow} className="btn-secondary px-7 py-3 text-base">
        <GitBranch size={18} />Criar primeiro fluxo
      </button>
      <Link to="/clients" className="btn-secondary px-7 py-3 text-base">
        <Users size={18} />Adicionar cliente
      </Link>
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 max-w-2xl w-full">
      {[
        { icon: MessageCircle, title: 'Múltiplos canais', desc: 'WhatsApp, Instagram e Facebook em um só lugar', color: 'text-green-400' },
        { icon: Zap,           title: 'Automações inteligentes', desc: 'Fluxos automáticos que vendem enquanto você dorme', color: 'text-brand-orange' },
        { icon: TrendingUp,   title: 'Analytics em tempo real', desc: 'Acompanhe conversões e métricas do seu negócio', color: 'text-brand-blue' },
      ].map((f, i) => (
        <div key={i} className="rf-panel rounded-2xl p-5 text-center hover:border-brand-orange/20 transition-all">
          <div className="w-10 h-10 rounded-xl bg-dark-500 flex items-center justify-center mx-auto mb-3">
            <f.icon size={18} className={f.color} />
          </div>
          <h4 className="font-display font-semibold text-white text-sm mb-1">{f.title}</h4>
          <p className="text-xs text-slate-500 leading-relaxed">{f.desc}</p>
        </div>
      ))}
    </div>
  </div>
)

// ── Dashboard ─────────────────────────────────────────────────────────────────
export const Dashboard = () => {
  const navigate = useNavigate()
  const { flowsVersion, setNewFlowModalOpen } = useApp()
  const { user, isDemoMode } = useAuth()
  const { stages } = useStages()
  const { period, setPeriod, options: periodOptions } = usePeriod()
  const {
    flows, clients, conversations, deals,
    totalMessages, totalFlows, activeFlows,
    totalClients, activeClients, totalConversations,
    integrations, connectedIntegrations, hasAnyIntegration,
    totalTeam,
    chartData, loading, isEmpty,
  } = useDashboardData(flowsVersion)

  const { plan: usage } = usePlan()
  const { overdueTasks, todayTasks, coldLeads, hotLeads, todaySchedules, recentConversations: unreadConvs } = useTodayData()
  const { showOnboarding, completeOnboarding } = useOnboarding()
  // Dois tipos de gráfico premium no card de Atividade (Área / Barras).
  // A preferência persiste no localStorage entre sessões.
  const [chartType, setChartType] = useState(() => {
    try { return localStorage.getItem('rf_dash_chart') || 'area' } catch { return 'area' }
  })
  const changeChart = (id) => {
    setChartType(id)
    try { localStorage.setItem('rf_dash_chart', id) } catch {}
  }

  const [stageMode, setStageMode] = useState(null) // 'value' | 'count' (null = automático)
  const fullName = user?.user_metadata?.full_name ?? user?.email?.split('@')[0] ?? ''
  const firstName = fullName.split(' ')[0]

  if (loading) return <Layout title="Dashboard" subtitle="Visão geral do seu negócio"><LoadingSkeleton /></Layout>

  if (isEmpty && !isDemoMode) {
    return (
      <>
        {showOnboarding && <OnboardingWizard isOpen={showOnboarding} onComplete={completeOnboarding} />}
        <Layout title="Dashboard" subtitle="Bem-vindo ao RiseFlow">
          <EmptyState userName={firstName} onCreateFlow={() => setNewFlowModalOpen(true)} />
        </Layout>
      </>
    )
  }

  // Sparkline data: 7-day message counts
  const sparkline = chartData.map(d => d.messages)

  const channels = [
    { id: 'whatsapp',  label: 'WhatsApp',  Icon: MessageCircle },
    { id: 'instagram', label: 'Instagram', Icon: Instagram },
    { id: 'facebook',  label: 'Facebook',  Icon: Facebook },
    { id: 'telegram',  label: 'Telegram',  Icon: MessageCircle },
  ].map(ch => {
    const integration = integrations.find(i => i.type === ch.id)
    const connected = integration?.status === 'connected'
    const flowCount = flows.filter(f => f.channel === ch.id).length
    const convCount = conversations.filter(c => c.contact_channel === ch.id).length
    return { ...ch, connected, flowCount, convCount }
  })

  const donutData = channels
    .filter(c => c.connected)
    .map(c => ({ name: c.label, value: c.convCount || 1, color: CH_COLOR[c.id] }))

  // ── Desempenho de vendas — fonte única (src/lib/metrics), mesmas regras do Funil ──
  // Escopado pelo período GLOBAL (usePeriod) → muda hero, KPIs e gráficos juntos.
  // Demo: usa o MESMO dataset do Funil (coerência entre telas) p/ popular KPIs e gráficos.
  // Funil/receita: negócio principal + adicionais (all_deals). Leads novos: só contatos.
  const dealRows = isDemoMode ? DEMO_DEALS : (deals?.length ? deals : clients)
  const m = computeSalesMetrics(dealRows, stages, periodRange(period))
  const stageRows = m.byStage
  const { won, pipeline: pipelineValue, ticket } = m
  const convRate = Math.round(m.convRate)

  // Comparativo REAL com o período anterior (mesma janela, deslocada) — Entregável 2.
  const _range = periodRange(period)
  const _len = Date.now() - _range.start
  const prevM = computeSalesMetrics(dealRows, stages, { start: _range.start - _len, end: _range.start })
  const pctD = (cur, prev) => {
    if (!prev) return { txt: cur ? 'novo' : '—', trend: 'up' }
    const d = ((cur - prev) / prev) * 100
    return { txt: `${d >= 0 ? '+' : ''}${d.toFixed(1)}%`, trend: d >= 0 ? 'up' : 'down' }
  }
  const ppD = (cur, prev) => { const d = cur - prev; return { txt: `${d >= 0 ? '+' : ''}${d.toFixed(1)} p.p.`, trend: d >= 0 ? 'up' : 'down' } }
  const dRev = pctD(m.wonValue, prevM.wonValue)
  const dConv = ppD(m.convRate, prevM.convRate)
  const dPipe = pctD(m.pipeline, prevM.pipeline)
  const dTick = pctD(m.ticket, prevM.ticket)
  const salesCards = [
    { icon: DollarSign, label: 'Receita ganha',     value: brlShort(m.wonValue),    change: dRev.txt,  trend: dRev.trend,  color: 'bg-brand-green',  hex: '#10B981' },
    { icon: TrendingUp, label: 'Taxa de conversão', value: `${convRate}%`,          change: dConv.txt, trend: dConv.trend, color: 'bg-brand-orange', hex: '#FF6B35' },
    { icon: Target,     label: 'Pipeline em aberto', value: brlShort(pipelineValue), change: dPipe.txt, trend: dPipe.trend, color: 'bg-brand-blue',   hex: '#3B82F6' },
    { icon: Ticket,     label: 'Ticket médio',      value: brlShort(ticket),        change: dTick.txt, trend: dTick.trend, color: 'bg-purple-500',   hex: '#A855F7' },
  ]
  const barData = stageRows.map(s => ({ label: s.label, value: s.value, color: s.color }))
  // Série temporal p/ o gráfico grande "Desempenho ao longo do tempo" (valor + nº por bucket).
  const perfSeries = (() => {
    const start = periodRange(period).start
    const now = Date.now()
    const N = 8
    const span = Math.max(1, (now - start) / N)
    const b = Array.from({ length: N }, (_, i) => ({ t0: start + i * span, valor: 0, negocios: 0 }))
    dealRows.forEach(d => {
      const t = new Date(d.created_at).getTime()
      if (Number.isNaN(t) || t < start || t > now) return
      const i = Math.min(N - 1, Math.max(0, Math.floor((t - start) / span)))
      b[i].valor += Number(d.value) || 0
      b[i].negocios += 1
    })
    return b.map(x => ({ ...x, label: new Date(x.t0).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) }))
  })()
  const stagePie = stageRows.filter(s => s.count > 0).map(s => ({ name: s.label, value: s.count, color: s.color }))
  // Pulso do funil (src/lib/pipelineStats): mesmas leituras do CRM e do Painel ao vivo.
  const pulseTrend = leadsPerDay(onlyPrincipal(dealRows), 14)
  const pulseReach = stageReach(dealRows, stages)
  const pulseHealth = pipelineHealth(dealRows, stages)
  const totalStageValue = stageRows.reduce((a, s2) => a + (s2.value || 0), 0)
  const barMode = stageMode || (totalStageValue > 0 ? 'value' : 'count')
  const stageBars = stageRows.map(s2 => ({ label: s2.label, value: barMode === 'value' ? s2.value : s2.count, color: s2.color }))
  const hasCrm = dealRows.length > 0

  // ── Atividade REAL de mensagens (fallback quando o CRM ainda está vazio) ──
  // Enquanto não há negócios no CRM, o topo (cards + gráfico grande) mostra os
  // números reais de WhatsApp em vez de zerar. Assim o dashboard nunca fica morto.
  const msgs7 = chartData.reduce((a, d) => a + (d.messages || 0), 0)
  const sent7 = chartData.reduce((a, d) => a + (d.sent || 0), 0)
  const recv7 = Math.max(0, msgs7 - sent7)
  const sentSpark = chartData.map(d => d.sent)
  const recvSpark = chartData.map(d => Math.max(0, (d.messages || 0) - (d.sent || 0)))
  const activityCards = [
    { icon: MessageCircle, label: 'Mensagens (total)', value: totalMessages.toLocaleString('pt-BR'), change: `${msgs7} em 7 dias`, color: 'bg-brand-orange', hex: '#FF6B35', sparkData: sparkline },
    { icon: Users2,        label: 'Conversas',         value: totalConversations.toLocaleString('pt-BR'), change: `${conversations.length} recentes`, color: 'bg-brand-blue', hex: '#3B82F6', sparkData: sparkline },
    { icon: ArrowUpRight,  label: 'Enviadas (7 dias)', value: sent7.toLocaleString('pt-BR'), change: 'últimos 7 dias', color: 'bg-brand-green', hex: '#10B981', sparkData: sentSpark },
    { icon: ArrowDownRight,label: 'Recebidas (7 dias)',value: recv7.toLocaleString('pt-BR'), change: 'últimos 7 dias', color: 'bg-purple-500', hex: '#A855F7', sparkData: recvSpark },
  ]
  // Cards do topo: KPIs de vendas quando há CRM; atividade real de mensagens caso contrário.
  const topCards = hasCrm ? salesCards : activityCards
  // Gráfico grande do topo tem série de atividade real quando o CRM está vazio.
  const hasActivity = msgs7 > 0 || totalMessages > 0

  return (
    <Layout title="Dashboard" subtitle="Visão geral do seu negócio">
      {showOnboarding && <OnboardingWizard isOpen={showOnboarding} onComplete={completeOnboarding} />}

      {/* ── Barra de ferramentas: período GLOBAL (governa hero + desempenho de vendas) ── */}
      <div className="rf-toolbar">
        <h2 className="rf-section-title">Visão geral</h2>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 'var(--sp-2)' }}>
          <span className="rf-chip">Período</span>
          <div className="rf-seg" role="group" aria-label="Período de análise">
            {periodOptions.map(o => (
              <button key={o.key} aria-pressed={period === o.key} onClick={() => setPeriod(o.key)}>{o.label}</button>
            ))}
          </div>
        </div>
      </div>

    <div className="rf-dash">
      <div className="rf-dash-main">
      {/* ── Meta de vendas do mês (ao vivo) ── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 20, marginBottom: 24 }}>
        <GoalPanel />
        <LeadStatusPanel />
      </div>

      {/* ── Hero premium ── */}
      <div style={{ position: 'relative', overflow: 'hidden', borderRadius: 20, marginBottom: 24,
        border: '1px solid var(--hero-border)',
        background: 'var(--hero-bg)',
        boxShadow: 'var(--hero-shadow)' }}>
        <div style={{ position: 'absolute', right: -60, top: -80, width: 220, height: 220, borderRadius: '50%', background: 'radial-gradient(circle, rgba(124,58,237,0.30), transparent 62%)', pointerEvents: 'none' }} />
        <div style={{ position: 'absolute', left: -50, bottom: -90, width: 200, height: 200, borderRadius: '50%', background: 'radial-gradient(circle, rgba(255,107,53,0.18), transparent 62%)', pointerEvents: 'none' }} />
        <div style={{ position: 'relative', display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'center', justifyContent: 'space-between', padding: '16px 22px' }}>
          <div style={{ minWidth: 220 }}>
            <p style={{ margin: 0, fontSize: 11, fontWeight: 700, letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--hero-eyebrow)' }}><RevealText text={`Olá${firstName ? `, ${firstName}` : ''}`} /> 👋</p>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 9, marginTop: 7, flexWrap: 'wrap' }}>
              <p className="font-display" style={{ margin: 0, fontSize: 30, fontWeight: 800, letterSpacing: '-.02em', lineHeight: 1, color: 'var(--hero-ink-1)', fontVariantNumeric: 'tabular-nums' }}>
                <CountUp value={hasCrm ? ('R$ ' + Math.round(pipelineValue).toLocaleString('pt-BR')) : totalMessages.toLocaleString('pt-BR')} />
              </p>
              <span style={{ fontSize: 12, color: 'var(--hero-ink-2)' }}>{hasCrm ? 'em aberto' : 'mensagens processadas'}</span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 9, fontSize: 12, color: 'var(--hero-ink-3)' }}>
              <span><b style={{ color: '#10B981' }}>{won}</b> ganhos</span>
              <span>conversão <b style={{ color: 'var(--hero-ink-1)' }}>{convRate}%</b></span>
              <span>ticket <b style={{ color: 'var(--hero-ink-1)' }}>{brlShort(ticket)}</b></span>
              {isDemoMode && <span style={{ color: '#EAB308', fontWeight: 600 }}>modo demo</span>}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {hasCrm && <ConvRing pct={convRate} />}
            {hasAnyIntegration ? (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'rgba(16,185,129,0.12)', border: '1px solid rgba(16,185,129,0.30)', borderRadius: 999, padding: '6px 12px' }}>
                <Wifi size={13} className="text-brand-green animate-pulse-slow" />
                <span style={{ fontSize: 12, color: '#10B981', fontWeight: 600 }}>{connectedIntegrations.length} canal{connectedIntegrations.length !== 1 ? 'is' : ''} online</span>
              </div>
            ) : (
              <Link to="/integrations" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--hero-tile-bg)', border: '1px solid var(--hero-tile-border)', borderRadius: 999, padding: '6px 12px', textDecoration: 'none' }}>
                <LinkIcon size={13} style={{ color: 'var(--hero-ink-2)' }} />
                <span style={{ fontSize: 12, color: 'var(--hero-ink-2)' }}>Conectar integração</span>
              </Link>
            )}
            {[{ l: 'Mensagens', v: totalMessages.toLocaleString('pt-BR') }, { l: 'Conversas', v: totalConversations.toLocaleString('pt-BR') }].map(t => (
              <div key={t.l} style={{ minWidth: 96, background: 'var(--hero-tile-bg)', border: '1px solid var(--hero-tile-border)', borderRadius: 12, padding: '9px 14px' }}>
                <p style={{ margin: 0, fontSize: 20, fontWeight: 800, color: 'var(--hero-ink-1)', fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}><CountUp value={t.v} /></p>
                <p style={{ margin: '3px 0 0', fontSize: 11, color: 'var(--hero-ink-3)' }}>{t.l}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── KPIs do topo — vendas (CRM) OU atividade real de WhatsApp quando o CRM está vazio ── */}
      <div className="rf-cards grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {topCards.map((s, i) => <StatCard key={i} sparkData={sparkline} {...s} />)}
      </div>

      {/* ── Pulso do funil: alcance por etapa, ritmo de entrada e saúde (mesmas leituras do CRM) ── */}
      {hasCrm && (
        <div className="rf-cards" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, marginBottom: 24 }}>
          <Panel title="Funil de alcance" icon={Filter} accent="#7C3AED" right={<Link to="/funnel" style={{ fontSize: 11, color: '#A78BFA', textDecoration: 'none' }}>Funil →</Link>}>
            <FunnelBars steps={pulseReach.steps} compact />
          </Panel>
          <Panel title="Entrada de leads · 14 dias" icon={TrendingUp} accent="#FF6B35" right={<span style={{ fontSize: 13, fontWeight: 800 }}><CountUp value={pulseTrend.reduce((a, t) => a + t.count, 0)} /></span>}>
            <AreaTrend points={pulseTrend} id="dash" height={96} />
          </Panel>
          <Panel title="Saúde do funil" icon={HeartPulse} accent="#EF4444" right={<Link to="/crm" style={{ fontSize: 11, color: '#FCA5A5', textDecoration: 'none' }}>Resolver →</Link>}>
            <HealthList health={pulseHealth} onAction={() => navigate('/crm')} />
          </Panel>
        </div>
      )}

      {/* ── Gráfico grande — desempenho ao longo do tempo (destaque no topo, estilo referência) ── */}
      <div className="rf-panel rounded-2xl p-5 mb-6">
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
          <h3 className="rf-section-title">
            {hasCrm ? 'Desempenho ao longo do tempo' : 'Atividade de mensagens (últimos 7 dias)'}
          </h3>
          <div style={{ display: 'flex', gap: 16, fontSize: 11, color: '#475569' }}>
            {hasCrm ? (
              <>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><i style={{ width: 18, height: 2.5, background: '#FF6B35', borderRadius: 2, boxShadow: '0 0 6px #FF6B35' }} />Valor</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><i style={{ width: 18, height: 2.5, background: '#A855F7', borderRadius: 2, boxShadow: '0 0 6px #A855F7' }} />Negócios</span>
              </>
            ) : (
              <>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><i style={{ width: 18, height: 2.5, background: '#FF6B35', borderRadius: 2, boxShadow: '0 0 6px #FF6B35' }} />Total</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><i style={{ width: 18, height: 2.5, background: '#3B82F6', borderRadius: 2, boxShadow: '0 0 6px #3B82F6' }} />Enviadas</span>
              </>
            )}
          </div>
        </div>
        {hasCrm ? (
          <ResponsiveContainer width="100%" height={280}>
            <ComposedChart data={perfSeries} margin={{ top: 6, right: 6, bottom: 0, left: -8 }}>
              <defs>
                <linearGradient id="perfBlue" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#FF6B35" stopOpacity={0.36} />
                  <stop offset="60%" stopColor="#FF6B35" stopOpacity={0.06} />
                  <stop offset="100%" stopColor="#FF6B35" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="2 8" stroke="rgba(255,255,255,0.04)" vertical={false} />
              <XAxis dataKey="label" tick={{ fill: '#475569', fontSize: 10 }} axisLine={false} tickLine={false} dy={6} />
              <YAxis yAxisId="v" tick={{ fill: '#475569', fontSize: 10 }} axisLine={false} tickLine={false} width={46} tickFormatter={v => brlShort(v)} />
              <YAxis yAxisId="n" orientation="right" tick={{ fill: '#475569', fontSize: 10 }} axisLine={false} tickLine={false} width={26} allowDecimals={false} />
              <Tooltip content={<CustomTooltip />} cursor={{ stroke: 'rgba(255,255,255,0.07)', strokeWidth: 1, strokeDasharray: '4 4' }} />
              <Area yAxisId="v" type="monotone" dataKey="valor" name="Valor" stroke="#FF6B35" strokeWidth={2.5} fill="url(#perfBlue)" dot={false} activeDot={<ActiveDot fill="#FF6B35" animationDuration={1400} animationEasing="ease-out" />} />
              <Line yAxisId="n" type="monotone" dataKey="negocios" name="Negócios" stroke="#A855F7" strokeWidth={2} dot={false} activeDot={<ActiveDot fill="#A855F7" animationDuration={1400} animationEasing="ease-out" />} />
            </ComposedChart>
          </ResponsiveContainer>
        ) : hasActivity ? (
          <ResponsiveContainer width="100%" height={280}>
            <AreaChart data={chartData} margin={{ top: 6, right: 6, bottom: 0, left: -12 }}>
              <defs>
                <linearGradient id="actOrange" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#FF6B35" stopOpacity={0.36} />
                  <stop offset="60%" stopColor="#FF6B35" stopOpacity={0.06} />
                  <stop offset="100%" stopColor="#FF6B35" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="actBlue" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#3B82F6" stopOpacity={0.26} />
                  <stop offset="60%" stopColor="#3B82F6" stopOpacity={0.05} />
                  <stop offset="100%" stopColor="#3B82F6" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="2 8" stroke="rgba(255,255,255,0.04)" vertical={false} />
              <XAxis dataKey="day" tick={{ fill: '#475569', fontSize: 10 }} axisLine={false} tickLine={false} dy={6} />
              <YAxis tick={{ fill: '#475569', fontSize: 10 }} axisLine={false} tickLine={false} width={30} allowDecimals={false} />
              <Tooltip content={<CustomTooltip />} cursor={{ stroke: 'rgba(255,255,255,0.07)', strokeWidth: 1, strokeDasharray: '4 4' }} />
              <Area type="monotone" dataKey="messages" name="Total" stroke="#FF6B35" strokeWidth={2.5} fill="url(#actOrange)" dot={false} activeDot={<ActiveDot fill="#FF6B35" animationDuration={1400} animationEasing="ease-out" />} />
              <Area type="monotone" dataKey="sent" name="Enviadas" stroke="#3B82F6" strokeWidth={2} fill="url(#actBlue)" dot={false} activeDot={<ActiveDot fill="#3B82F6" animationDuration={1400} animationEasing="ease-out" />} />
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <div style={{ height: 280, display: 'grid', placeItems: 'center', color: '#2D3A55', fontSize: 13 }}>Sem dados no período</div>
        )}
      </div>

      {/* ── Desempenho de vendas (funil real dos clients) ── */}
      <div className="mb-6">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
          <h3 className="rf-section-title">Desempenho de vendas</h3>
          <span className="rf-chip">{m.total} negócio{m.total !== 1 ? 's' : ''} no período</span>
          <Link to="/crm" style={{ marginLeft: 'auto', fontSize: 12, color: '#FF6B35', textDecoration: 'none' }}>Abrir CRM →</Link>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Barras horizontais — valor por etapa (estilo "campaign performance" do modelo) */}
          <div className="rf-panel rounded-2xl p-5">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
              <h3 className="rf-section-title" style={{ fontSize: 14 }}>{barMode === 'value' ? 'Valor por etapa' : 'Negócios por etapa'}</h3>
              <span style={{ marginLeft: 'auto' }}>
                <Segmented label="Medir etapas por" size="sm" accent="#FF6B35" options={[['count', 'Quantidade'], ['value', 'Valor']]} value={barMode} onChange={setStageMode} />
              </span>
            </div>
            {hasCrm ? (
              <ResponsiveContainer width="100%" height={240}>
                <BarChart key={barMode} data={stageBars} layout="vertical" margin={{ top: 6, right: 58, bottom: 0, left: 0 }} barCategoryGap="28%">
                  <defs>
                    {stageBars.map((d, i) => (
                      <linearGradient key={i} id={`stg${i}`} x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0%" stopColor={d.color} stopOpacity={0.55} />
                        <stop offset="100%" stopColor={d.color} stopOpacity={1} />
                      </linearGradient>
                    ))}
                  </defs>
                  <CartesianGrid horizontal={false} stroke="rgba(255,255,255,0.05)" />
                  <XAxis type="number" tick={{ fill: '#475569', fontSize: 10 }} axisLine={false} tickLine={false} allowDecimals={false} tickFormatter={v => (barMode === 'value' ? brlShort(v) : v)} />
                  <YAxis type="category" dataKey="label" width={92} tick={{ fill: 'var(--ink-3)', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <Tooltip cursor={{ fill: 'rgba(255,255,255,0.04)' }} formatter={v => (barMode === 'value' ? brlShort(v) : `${v} negócio(s)`)} contentStyle={{ background: 'var(--bg)', border: '1px solid #26324A', borderRadius: 10, fontSize: 12 }} labelStyle={{ color: 'var(--ink-1)' }} itemStyle={{ color: 'var(--ink-1)' }} />
                  <Bar dataKey="value" radius={[0, 8, 8, 0]} maxBarSize={22} animationDuration={1200} animationEasing="ease-out"
                    label={{ position: 'right', fill: 'var(--ink-2)', fontSize: 11, fontWeight: 700, formatter: v => (v ? (barMode === 'value' ? brlShort(v) : v) : '') }}>
                    {stageBars.map((d, i) => <Cell key={i} fill={`url(#stg${i})`} style={{ filter: `drop-shadow(0 0 6px ${d.color}66)` }} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div style={{ height: 240, display: 'grid', placeItems: 'center', color: '#2D3A55', fontSize: 13 }}>Sem leads no CRM ainda</div>
            )}
          </div>

          {/* Pizza — distribuição do funil */}
          <div className="rf-panel rounded-2xl p-5">
            <h3 className="rf-section-title" style={{ fontSize: 14, marginBottom: 10 }}>Distribuição do funil</h3>
            {stagePie.length ? (
              <div style={{ paddingTop: 8 }}>
                <Donut data={stageRows.map(s2 => ({ label: s2.label, value: s2.count, color: s2.color }))} size={176} thickness={20} sub="negócios" />
              </div>
            ) : (
              <div style={{ height: 220, display: 'grid', placeItems: 'center', color: '#2D3A55', fontSize: 13 }}>Sem dados de funil ainda</div>
            )}
          </div>
        </div>
      </div>

      {/* ── Activity chart + Channels ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">

        {/* Activity chart (2/3) */}
        <div className="lg:col-span-2 rf-panel rounded-2xl p-5">
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 20 }}>
            <div>
              <h3 className="rf-section-title">Atividade</h3>
              <p style={{ fontSize: 11, color: '#475569', marginTop: 3 }}>
                {hasAnyIntegration ? 'Últimos 7 dias · dados reais' : 'Conecte uma integração para ver dados'}
              </p>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 10 }}>
              {/* Seletor de tipo de gráfico (dois estilos premium) */}
              <Segmented label="Tipo de gráfico" size="sm" accent="#FF6B35" options={[['area', 'Área'], ['bar', 'Barras']]} value={chartType} onChange={changeChart} />
              {/* Legenda */}
              <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
                {[{ color: '#FF6B35', label: 'Total' }, { color: '#3B82F6', label: 'Enviadas' }].map(({ color, label }) => (
                  <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <div style={{ width: 22, height: 2.5, background: color, borderRadius: 2, boxShadow: `0 0 6px ${color}` }} />
                    <span style={{ fontSize: 11, color: '#475569' }}>{label}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {!hasAnyIntegration ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: 220, gap: 10 }}>
              <Activity size={30} style={{ color: '#1E2A3A' }} />
              <p style={{ fontSize: 13, color: '#2D3A55' }}>Nenhuma integração conectada</p>
              <Link to="/integrations" style={{ fontSize: 12, color: '#FF6B35', textDecoration: 'none' }}>Conectar agora →</Link>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={220}>
              {chartType === 'area' ? (
                <AreaChart data={chartData} margin={{ top: 5, right: 4, bottom: 0, left: -22 }}>
                  <defs>
                    <linearGradient id="gOrange" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%"   stopColor="#FF6B35" stopOpacity={.38} />
                      <stop offset="55%"  stopColor="#FF6B35" stopOpacity={.08} />
                      <stop offset="100%" stopColor="#FF6B35" stopOpacity={0}   />
                    </linearGradient>
                    <linearGradient id="gBlue" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%"   stopColor="#3B82F6" stopOpacity={.28} />
                      <stop offset="55%"  stopColor="#3B82F6" stopOpacity={.05} />
                      <stop offset="100%" stopColor="#3B82F6" stopOpacity={0}   />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="2 8" stroke="rgba(255,255,255,0.04)" vertical={false} />
                  <XAxis dataKey="day" tick={{ fill: '#475569', fontSize: 11 }} axisLine={false} tickLine={false} dy={7} />
                  <YAxis tick={{ fill: '#475569', fontSize: 11 }} axisLine={false} tickLine={false} width={28} />
                  <Tooltip
                    content={<CustomTooltip />}
                    cursor={{ stroke: 'rgba(255,255,255,0.07)', strokeWidth: 1, strokeDasharray: '4 4' }}
                  />
                  <Area
                    type="monotone" dataKey="messages" name="Total"
                    stroke="#FF6B35" fill="url(#gOrange)" strokeWidth={2.5}
                    dot={false} activeDot={<ActiveDot fill="#FF6B35" animationDuration={1400} animationEasing="ease-out" />}
                  />
                  <Area
                    type="monotone" dataKey="sent" name="Enviadas"
                    stroke="#3B82F6" fill="url(#gBlue)" strokeWidth={2}
                    dot={false} activeDot={<ActiveDot fill="#3B82F6" animationDuration={1400} animationEasing="ease-out" />}
                  />
                </AreaChart>
              ) : (
                <BarChart data={chartData} margin={{ top: 5, right: 4, bottom: 0, left: -22 }} barGap={4} barCategoryGap="26%">
                  <defs>
                    <linearGradient id="bOrange" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%"   stopColor="#60A5FA" stopOpacity={1}   />
                      <stop offset="100%" stopColor="#FF6B35" stopOpacity={.5}  />
                    </linearGradient>
                    <linearGradient id="bBlue" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%"   stopColor="#60A5FA" stopOpacity={1}   />
                      <stop offset="100%" stopColor="#3B82F6" stopOpacity={.5}  />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="2 8" stroke="rgba(255,255,255,0.04)" vertical={false} />
                  <XAxis dataKey="day" tick={{ fill: '#475569', fontSize: 11 }} axisLine={false} tickLine={false} dy={7} />
                  <YAxis tick={{ fill: '#475569', fontSize: 11 }} axisLine={false} tickLine={false} width={28} />
                  <Tooltip
                    content={<CustomTooltip />}
                    cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                  />
                  <Bar dataKey="messages" name="Total"    fill="url(#bOrange)" radius={[5, 5, 0, 0]} maxBarSize={18} animationDuration={1100} animationEasing="ease-out" />
                  <Bar dataKey="sent"     name="Enviadas" fill="url(#bBlue)"   radius={[5, 5, 0, 0]} maxBarSize={18} animationDuration={1100} animationEasing="ease-out" />
                </BarChart>
              )}
            </ResponsiveContainer>
          )}
        </div>

        {/* Channels (1/3) */}
        <div className="rf-panel rounded-2xl p-5 flex flex-col">
          <h3 className="rf-section-title mb-5">Canais</h3>

          {/* Donut chart */}
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 20 }}>
            {donutData.length > 0 ? (
              <div style={{ position: 'relative' }}>
                <PieChart width={128} height={128}>
                  <Pie
                    data={donutData} cx={60} cy={60}
                    innerRadius={40} outerRadius={56}
                    dataKey="value" startAngle={90} endAngle={-270}
                    strokeWidth={2.5} stroke="#0A0E1A"
                  >
                    {donutData.map((entry, i) => <Cell key={i} fill={entry.color} />)}
                  </Pie>
                </PieChart>
                <div style={{
                  position: 'absolute', inset: 0,
                  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                  pointerEvents: 'none',
                }}>
                  <span style={{ fontSize: 22, fontWeight: 700, color: '#fff', lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>
                    {connectedIntegrations.length}
                  </span>
                  <span style={{ fontSize: 10, color: '#475569', marginTop: 3 }}>ativo{connectedIntegrations.length !== 1 ? 's' : ''}</span>
                </div>
              </div>
            ) : (
              <div style={{
                width: 128, height: 128, borderRadius: '50%',
                border: '2px dashed rgba(255,255,255,0.08)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <span style={{ fontSize: 11, color: '#2D3A55', textAlign: 'center' }}>Sem canais</span>
              </div>
            )}
          </div>

          {/* Channel list */}
          <div className="rf-stagger" style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            {channels.map(({ id, label, Icon, connected, flowCount }) => {
              const chColor = CH_COLOR[id]
              return (
                <div key={id} style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  padding: '9px 12px', borderRadius: 11,
                  background: connected ? `${chColor}0C` : 'rgba(255,255,255,0.015)',
                  border: `1px solid ${connected ? chColor + '28' : 'rgba(255,255,255,0.04)'}`,
                  transition: 'border-color .15s',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Icon size={14} style={{ color: connected ? chColor : 'var(--border)' }} />
                    <span style={{ fontSize: 13, color: connected ? 'var(--ink-2)' : 'var(--border)' }}>{label}</span>
                  </div>
                  {connected ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <span style={{ width: 5, height: 5, borderRadius: '50%', background: '#10B981' }} />
                      <span style={{ fontSize: 11, color: '#10B981', fontWeight: 500 }}>{flowCount} fluxo{flowCount !== 1 ? 's' : ''}</span>
                    </div>
                  ) : (
                    <Link to="/integrations" style={{ fontSize: 11, color: 'var(--border)', textDecoration: 'none' }}>Conectar</Link>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* ── Clients + Flows ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">

        {/* Recent Clients */}
        <div className="rf-panel rounded-2xl p-5">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
            <h3 className="rf-section-title">Clientes Recentes</h3>
            <Link to="/clients" style={{ fontSize: 12, color: '#FF6B35', textDecoration: 'none' }}>Ver todos →</Link>
          </div>
          {dealRows.length === 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '32px 0', textAlign: 'center', gap: 7 }}>
              <Users size={28} style={{ color: '#1E2A3A' }} />
              <p style={{ fontSize: 13, color: '#2D3A55' }}>Nenhum cliente ainda</p>
              <Link to="/clients" style={{ fontSize: 12, color: '#FF6B35', textDecoration: 'none' }}>Adicionar →</Link>
            </div>
          ) : (
            <div className="rf-stagger" style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {dealRows.slice(0, 5).map(c => {
                const initials = c.name.split(' ').map(x => x[0]).slice(0, 2).join('')
                return (
                  <div key={c.id}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '9px 10px', borderRadius: 11, cursor: 'pointer', transition: 'background .15s' }}
                    onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.04)'}
                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <div style={{
                        width: 34, height: 34, borderRadius: '50%', flexShrink: 0,
                        background: 'linear-gradient(135deg, rgba(255,107,53,.28), rgba(59,130,246,.28))',
                        border: '1px solid rgba(255,107,53,.18)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: 12, fontWeight: 700, color: '#fff',
                      }}>{initials}</div>
                      <div style={{ minWidth: 0 }}>
                        <p style={{ fontSize: 13, fontWeight: 500, color: 'var(--ink-2)', lineHeight: 1, marginBottom: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</p>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                          <ChDot channel={c.channel} />
                          <span style={{ fontSize: 11, color: '#475569', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 140 }}>{c.last_message || c.phone || '—'}</span>
                        </div>
                      </div>
                    </div>
                    <StatusBadge status={c.status} />
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Active Flows */}
        <div className="rf-panel rounded-2xl p-5">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
            <h3 className="rf-section-title">Fluxos Ativos</h3>
            <Link to="/automation" style={{ fontSize: 12, color: '#FF6B35', textDecoration: 'none' }}>Gerenciar →</Link>
          </div>
          {flows.length === 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '32px 0', textAlign: 'center', gap: 7 }}>
              <GitBranch size={28} style={{ color: '#1E2A3A' }} />
              <p style={{ fontSize: 13, color: '#2D3A55' }}>Nenhum fluxo criado</p>
              <button onClick={() => setNewFlowModalOpen(true)} style={{ background: 'none', border: 'none', fontSize: 12, color: '#FF6B35', cursor: 'pointer', padding: 0 }}>Criar primeiro fluxo →</button>
            </div>
          ) : (
            <div className="rf-stagger" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {flows.slice(0, 4).map(f => {
                const convRate = f.triggers > 0 ? (f.conversions / f.triggers) * 100 : 0
                const isActive = f.status === 'active'
                const chColor = CH_COLOR[f.channel] || 'var(--ink-4)'
                return (
                  <div key={f.id}
                    style={{
                      padding: '12px 14px', borderRadius: 12,
                      background: 'rgba(255,255,255,0.025)',
                      border: '1px solid rgba(255,255,255,0.06)',
                      cursor: 'pointer', transition: 'border-color .15s',
                    }}
                    onMouseEnter={e => e.currentTarget.style.borderColor = 'rgba(255,107,53,0.22)'}
                    onMouseLeave={e => e.currentTarget.style.borderColor = 'rgba(255,255,255,0.06)'}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                        <span style={{ width: 7, height: 7, borderRadius: '50%', background: chColor, flexShrink: 0, boxShadow: `0 0 6px ${chColor}` }} />
                        <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--ink-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</span>
                      </div>
                      <span style={{
                        display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0,
                        background: isActive ? 'rgba(16,185,129,0.12)' : 'rgba(234,179,8,0.12)',
                        color: isActive ? '#10B981' : '#EAB308',
                        borderRadius: 20, padding: '3px 9px', fontSize: 11, fontWeight: 600,
                      }}>
                        {isActive ? <CheckCircle size={10} /> : <AlertCircle size={10} />}
                        {isActive ? 'Ativo' : 'Pausado'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 9 }}>
                      <span style={{ fontSize: 11, color: '#475569' }}>{(f.triggers ?? 0).toLocaleString('pt-BR')} acionamentos</span>
                      {f.triggers > 0 && (
                        <span style={{ fontSize: 11, color: '#10B981', fontWeight: 600 }}>{convRate.toFixed(1)}% conv.</span>
                      )}
                    </div>
                    {/* Gradient conversion bar with glow */}
                    <div style={{ height: 3, background: 'rgba(255,255,255,0.06)', borderRadius: 3, overflow: 'hidden' }}>
                      <div className="rf-bar-x" style={{
                        height: '100%', borderRadius: 3,
                        width: `${Math.min(convRate, 100)}%`,
                        background: 'linear-gradient(90deg, #FF6B35, #A855F7)',
                        boxShadow: '0 0 8px rgba(255,107,53,0.5)',
                        transition: 'width .7s ease',
                      }} />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
      </div>
      <aside className="rf-rail">
      {/* ── Prioridades do dia — alertas compactos (P0.2) ── */}
      {(() => {
        const items = [
          overdueTasks.length > 0 && { icon: AlertTriangle, color: '#EF4444', label: `${overdueTasks.length} tarefa${overdueTasks.length > 1 ? 's' : ''} atrasada${overdueTasks.length > 1 ? 's' : ''}`, sub: overdueTasks.slice(0, 2).map(t => t.title).join(', '), to: '/hoje' },
          hotLeads.length > 0 && { icon: Flame, color: '#FF6B35', label: `${hotLeads.length} lead${hotLeads.length > 1 ? 's' : ''} quente${hotLeads.length > 1 ? 's' : ''}`, sub: hotLeads.slice(0, 2).map(l => l.name).join(', '), to: '/crm' },
          coldLeads.length > 0 && { icon: Clock, color: '#38BDF8', label: `${coldLeads.length} lead${coldLeads.length > 1 ? 's' : ''} esfriando`, sub: 'Sem interação há +3 dias', to: '/hoje' },
          unreadConvs.length > 0 && { icon: MessageCircle, color: '#3B82F6', label: `${unreadConvs.length} conversa${unreadConvs.length > 1 ? 's' : ''} não lida${unreadConvs.length > 1 ? 's' : ''}`, sub: unreadConvs.slice(0, 2).map(c => c.contact_name || c.contact_phone).join(', '), to: '/chat' },
          todaySchedules.length > 0 && { icon: Calendar, color: '#7C3AED', label: `${todaySchedules.length} envio${todaySchedules.length > 1 ? 's' : ''} agendado${todaySchedules.length > 1 ? 's' : ''} hoje`, sub: todaySchedules.slice(0, 2).map(s => s.name || s.phone).join(', '), to: '/schedules' },
        ].filter(Boolean)
        if (!items.length) return null
        return (
          <div className="rf-panel rounded-2xl p-4 mb-6">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <h3 className="rf-section-title">Prioridades</h3>
              <Link to="/hoje" style={{ fontSize: 12, color: '#FF6B35', textDecoration: 'none' }}>Ver tudo →</Link>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
              {items.map((it, i) => (
                <div
                  key={i}
                  onClick={() => navigate(it.to)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px',
                    background: it.color + '0A', border: `1px solid ${it.color}22`,
                    borderRadius: 12, cursor: 'pointer', transition: 'border-color .15s',
                  }}
                  onMouseEnter={e => e.currentTarget.style.borderColor = it.color + '55'}
                  onMouseLeave={e => e.currentTarget.style.borderColor = it.color + '22'}
                >
                  <div style={{ width: 34, height: 34, borderRadius: 10, background: it.color + '18', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                    <it.icon size={16} color={it.color} />
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <p style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink-1)', margin: 0 }}>{it.label}</p>
                    <p style={{ fontSize: 11, color: 'var(--ink-4)', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.sub}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )
      })()}

      <LiveConversations />

      {/* ── Plan usage ── */}
      {usage && (() => {
        const unlimited = usage.messages_limit === -1
        const pct = unlimited ? 0 : Math.min((usage.messages_sent / usage.messages_limit) * 100, 100)
        const full = pct >= 100
        const barHex = full ? '#EF4444' : pct > 80 ? '#EAB308' : '#FF6B35'
        return (
          <div className="rounded-2xl p-5" style={{ position: 'relative', overflow: 'hidden', border: '1px solid rgba(255,107,53,.28)', background: 'linear-gradient(135deg, rgba(255,107,53,.20), rgba(124,58,237,.24) 70%), var(--card)', boxShadow: '0 16px 40px -24px rgba(255,107,53,.45)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <MessageCircle size={15} style={{ color: '#FF6B35' }} />
                <span className="font-display font-semibold text-white text-sm">Mensagens</span>
                <span style={{ background: 'rgba(168,85,247,0.14)', color: '#C084FC', borderRadius: 20, padding: '2px 10px', fontSize: 11, fontWeight: 600, textTransform: 'capitalize' }}>{usage.plan}</span>
              </div>
              <span style={{ fontSize: 11, color: '#475569' }}>
                {unlimited ? `${usage.messages_sent.toLocaleString()} usadas · ilimitado` : `${usage.messages_sent} / ${usage.messages_limit}`}
              </span>
            </div>
            <div style={{ height: 4, background: 'rgba(255,255,255,0.06)', borderRadius: 4, overflow: 'hidden' }}>
              <div style={{
                height: '100%', borderRadius: 4, width: `${unlimited ? 3 : pct}%`,
                background: `linear-gradient(90deg, ${barHex}, ${barHex}bb)`,
                boxShadow: `0 0 10px ${barHex}80`, transition: 'width .7s ease',
              }} />
            </div>
            {full && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8 }}>
                <AlertCircle size={12} style={{ color: '#EF4444' }} />
                <span style={{ fontSize: 11, color: '#EF4444', fontWeight: 500 }}>Limite atingido</span>
                <Link to="/plans" style={{ fontSize: 11, color: '#FF6B35', marginLeft: 'auto', textDecoration: 'none' }}>Fazer upgrade →</Link>
              </div>
            )}
          </div>
        )
      })()}
      </aside>
    </div>
    </Layout>
  )
}
