// Agente de Qualificação e Follow-up (server/leadAgent, /api/lead-agent).
// Lê cada resposta contra o roteiro do nicho, marca o lead como qualificado quando ele
// responde o que importa e cuida dos follow-ups e reativações — com a métrica que se vende:
// leads qualificados por semana.
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Target, Send, SkipForward, Ban, RefreshCw, Loader2, MessageCircle, CheckCircle2, XCircle, Pause, Play,
  Snowflake, Flame, Clock, Plus, Trash2, Save, Sparkles, Database,
} from 'lucide-react'
import { Layout } from '@components/Layout/Layout'
import { CountUp, Segmented } from '@components/motion'
import { useUndoToast } from '@components/UndoToast'
import api from '@services/api'
import socket, { authenticateSocket } from '@services/socket'
import { useAuth } from '@context/AuthContext'

const F = "'DM Sans', sans-serif"
const C = { card: 'var(--card)', bd: 'var(--border)', tx: 'var(--ink-1)', mut: 'var(--ink-3)', org: '#FF6B35', pur: '#7C3AED', cyan: '#22D3EE', green: '#22C55E', red: '#EF4444', yellow: '#EAB308' }
const STATUS = {
  qualifying: { label: 'Em qualificação', color: C.cyan, icon: Clock },
  qualified: { label: 'Qualificado', color: C.green, icon: CheckCircle2 },
  cold: { label: 'Esfriou', color: '#94A3B8', icon: Snowflake },
  disqualified: { label: 'Fora do perfil', color: C.red, icon: XCircle },
}
const DAYS = [[1, 'Seg'], [2, 'Ter'], [3, 'Qua'], [4, 'Qui'], [5, 'Sex'], [6, 'Sáb'], [0, 'Dom']]
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0)
const ago = (t) => {
  if (!t) return ''
  const m = Math.round((Date.now() - new Date(t).getTime()) / 60000)
  if (m < 1) return 'agora'; if (m < 60) return `${m} min`; if (m < 1440) return `${Math.round(m / 60)} h`
  return `${Math.round(m / 1440)} d`
}
const weekLabel = (iso) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' })
const errMsg = (e, fb) => e?.response?.data?.error || fb

// ── Demo ──────────────────────────────────────────────────────────────────────
const hAgo = (h) => new Date(Date.now() - h * 3600000).toISOString()
const DEMO_CLINICA = {
  id: 'clinica', name: 'Clínica / Odontologia', emoji: '🦷',
  criteria: [
    { key: 'procedimento', label: 'Procedimento', question: 'Qual tratamento você procura? (ex.: limpeza, clareamento, implante, aparelho)', weight: 40, required: true },
    { key: 'prazo', label: 'Quando quer vir', question: 'Qual o melhor dia e período para você vir? (manhã, tarde ou noite)', weight: 30, required: true },
    { key: 'pagamento', label: 'Convênio / pagamento', question: 'Vai ser particular ou por convênio?', weight: 15, required: false },
    { key: 'regiao', label: 'Região', question: 'Você mora perto da clínica? Qual bairro?', weight: 15, required: false },
  ],
  followups: [
    { after_hours: 24, text: 'Oi {nome}! Passando para saber se ficou alguma dúvida. {pergunta}' },
    { after_hours: 48, text: '{nome}, conseguiu ver? Posso reservar um horário para você ainda esta semana. {pergunta}' },
    { after_hours: 96, text: '{nome}, vou encerrar por aqui para não te incomodar. Quando quiser, é só chamar que a gente retoma.' },
  ],
  reengage: 'Oi {nome}! Aqui é da {empresa}. Faz um tempo que conversamos{sobre_interesse}. Ainda tem interesse? Esta semana temos horários disponíveis.',
}
const DEMO_SUMMARY = {
  settings: { enabled: true, niche: 'clinica', mode: 'approve', business_name: 'Clínica Sorriso', min_score: 60, followups: null, reengage: null, reengage_enabled: true, reengage_after_days: 30, reengage_per_day: 15, max_per_hour: 20, hours_start: 8, hours_end: 20, weekdays: [1, 2, 3, 4, 5, 6], weekly_goal: 15, alert_minutes: 30, auto_stage: true, extra_disqualify: '' },
  playbook: DEMO_CLINICA,
  playbooks: [
    { id: 'padrao', name: 'Padrão (serviços locais)', emoji: '🎯' }, DEMO_CLINICA,
    { id: 'estetica', name: 'Estética / Salão / Spa', emoji: '💅' }, { id: 'academia', name: 'Academia / Studio', emoji: '🏋️' },
    { id: 'imobiliaria', name: 'Imobiliária / Corretor', emoji: '🏠' },
  ],
  suggested: 'clinica',
  week: { qualified: 11, goal: 15, avgPrev4: 7.5 },
  weeks: [4, 6, 5, 7, 6, 8, 10, 11].map((q, i) => ({ start: new Date(Date.now() - (7 - i) * 7 * 86400000).toISOString(), qualified: q })),
  followups: { sent: 64, replied: 23 },
  reengage: { sent: 38, replied: 9 },
  pending: 3,
  counts: { qualifying: 27, qualified: 41, cold: 18, disqualified: 6 },
  open: true,
}
const DEMO_ACTIONS = [
  { id: 'a1', kind: 'followup', step: 0, contact_name: 'Ana Paula', contact_phone: '5543999990001', message: 'Oi Ana! Passando para saber se ficou alguma dúvida. Qual o melhor dia e período para você vir? (manhã, tarde ou noite)', created_at: hAgo(0.4) },
  { id: 'a2', kind: 'followup', step: 1, contact_name: 'Carlos Mendes', contact_phone: '5543999990002', message: 'Carlos, conseguiu ver? Posso reservar um horário para você ainda esta semana. Vai ser particular ou por convênio?', created_at: hAgo(1.2) },
  { id: 'a3', kind: 'reengage', step: null, contact_name: 'Juliana Rocha', contact_phone: '5543999990003', message: 'Oi Juliana! Aqui é da Clínica Sorriso. Faz um tempo que conversamos sobre clareamento. Ainda tem interesse? Esta semana temos horários disponíveis.', created_at: hAgo(2) },
]
const DEMO_LEADS = [
  { id: 'l1', contact_name: 'Marina Alves', contact_phone: '5543999990010', status: 'qualified', score: 85, intent: 70, answers: { procedimento: { value: 'implante' }, prazo: { value: 'sábado de manhã' }, pagamento: { value: 'pix' } }, missing: ['regiao'], qualified_at: hAgo(3), updated_at: hAgo(3), followup_step: 0, paused: false },
  { id: 'l2', contact_name: 'Ana Paula', contact_phone: '5543999990001', status: 'qualifying', score: 40, intent: 30, answers: { procedimento: { value: 'limpeza' } }, missing: ['prazo', 'pagamento', 'regiao'], updated_at: hAgo(25), followup_step: 0, paused: false },
  { id: 'l3', contact_name: 'Pedro Lima', contact_phone: '5543999990011', status: 'qualifying', score: 30, intent: 10, answers: { prazo: { value: 'semana que vem' } }, missing: ['procedimento', 'pagamento', 'regiao'], updated_at: hAgo(6), followup_step: 1, paused: true },
]

// ── Peças ─────────────────────────────────────────────────────────────────────
function Card({ children, style, glow }) {
  return (
    <section style={{ position: 'relative', background: C.card, border: `1px solid ${glow ? glow + '55' : C.bd}`, borderRadius: 18, padding: 18, fontFamily: F, color: C.tx, overflow: 'hidden', ...style }}>
      {glow && <span aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', background: `radial-gradient(ellipse at 0% 0%, ${glow}1f, transparent 60%)` }} />}
      <div style={{ position: 'relative' }}>{children}</div>
    </section>
  )
}

function Btn({ children, onClick, tone = 'ghost', disabled, title, type = 'button' }) {
  const tones = {
    primary: { background: 'linear-gradient(135deg,#FF9A2E,#FF6A1F)', color: '#1A0B02', border: 'none' },
    green: { background: C.green + '14', color: C.green, border: `1px solid ${C.green}66` },
    ghost: { background: 'transparent', color: C.mut, border: `1px solid ${C.bd}` },
    red: { background: 'transparent', color: C.red, border: `1px solid ${C.red}55` },
  }
  return (
    <button type={type} onClick={onClick} disabled={disabled} title={title} className="rf-press"
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 34, padding: '0 12px', borderRadius: 10, fontWeight: 700, fontSize: 12.5, cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.6 : 1, fontFamily: F, ...tones[tone] }}>
      {children}
    </button>
  )
}

function Switch({ on, onChange, label }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
      style={{ width: 44, height: 24, borderRadius: 20, border: 'none', cursor: 'pointer', padding: 2, background: on ? C.green : 'var(--border)', transition: 'background .2s ease', flexShrink: 0 }}>
      <span style={{ display: 'block', width: 20, height: 20, borderRadius: '50%', background: '#fff', transform: `translateX(${on ? 20 : 0}px)`, transition: 'transform .2s ease' }} />
    </button>
  )
}

function WeekHero({ week, weeks }) {
  const goal = Math.max(1, week.goal || 1)
  const max = Math.max(goal, ...weeks.map(w => w.qualified), 1)
  const hit = week.qualified >= goal
  const delta = week.avgPrev4 ? Math.round(((week.qualified - week.avgPrev4) / week.avgPrev4) * 100) : null
  return (
    <Card glow={hit ? C.green : C.org}>
      <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div style={{ flex: '1 1 240px', minWidth: 220 }}>
          <p style={{ margin: 0, fontSize: 11, fontWeight: 800, letterSpacing: 0.6, textTransform: 'uppercase', color: hit ? C.green : C.org }}>
            <Target size={12} style={{ verticalAlign: -1 }} /> Leads qualificados esta semana
          </p>
          <p style={{ margin: '6px 0 0', fontSize: 44, fontWeight: 900, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>
            <CountUp value={week.qualified} /><span style={{ fontSize: 20, color: C.mut, fontWeight: 700 }}> / {week.goal}</span>
          </p>
          <div aria-label={`${pct(week.qualified, goal)}% da meta`} style={{ marginTop: 12, height: 8, borderRadius: 8, background: 'var(--border)', overflow: 'hidden' }}>
            <div className="rf-bar-x" style={{ height: '100%', width: `${Math.min(100, pct(week.qualified, goal))}%`, background: hit ? C.green : `linear-gradient(90deg, ${C.org}, #FFB454)`, borderRadius: 8 }} />
          </div>
          <p style={{ margin: '8px 0 0', fontSize: 12.5, color: C.mut }}>
            {hit ? 'Meta da semana batida! 🎉' : `Faltam ${goal - week.qualified} para a meta.`}
            {delta != null && <> · <b style={{ color: delta >= 0 ? C.green : C.red }}>{delta >= 0 ? '+' : ''}{delta}%</b> vs. média das 4 semanas anteriores ({String(week.avgPrev4).replace('.', ',')})</>}
          </p>
        </div>
        <div style={{ flex: '2 1 320px', minWidth: 260 }} role="img" aria-label="Qualificados nas últimas 8 semanas">
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height: 110 }}>
            {weeks.map((w, i) => {
              const last = i === weeks.length - 1
              return (
                <div key={w.start} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, height: '100%', justifyContent: 'flex-end' }}>
                  <span style={{ fontSize: 11, fontWeight: 800, color: last ? C.tx : C.mut, fontVariantNumeric: 'tabular-nums' }}>{w.qualified}</span>
                  <div style={{ width: '100%', maxWidth: 34, height: `${Math.max(4, (w.qualified / max) * 80)}px`, borderRadius: 6, background: last ? (hit ? C.green : C.org) : 'var(--border)', transition: 'height .6s cubic-bezier(.2,.8,.2,1)' }} />
                  <span style={{ fontSize: 10, color: C.mut }}>{weekLabel(w.start)}</span>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </Card>
  )
}

function Stat({ label, value, hint, color = C.tx }) {
  return (
    <Card style={{ padding: 14 }}>
      <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: C.mut, textTransform: 'uppercase', letterSpacing: 0.4 }}>{label}</p>
      <p style={{ margin: '4px 0 0', fontSize: 24, fontWeight: 900, color, fontVariantNumeric: 'tabular-nums' }}>{value}</p>
      {hint && <p style={{ margin: '2px 0 0', fontSize: 11.5, color: C.mut }}>{hint}</p>}
    </Card>
  )
}

function ActionCard({ a, onSend, onSkip, onStop, onOpenChat, busy }) {
  const [text, setText] = useState(a.message)
  const re = a.kind === 'reengage'
  return (
    <Card glow={re ? C.pur : C.cyan} style={{ padding: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: 0.4, textTransform: 'uppercase', color: re ? C.pur : C.cyan, border: `1px solid ${(re ? C.pur : C.cyan)}55`, borderRadius: 20, padding: '2px 9px' }}>
          {re ? 'Reativação' : `Follow-up ${Number(a.step) + 1}`}
        </span>
        <b style={{ fontSize: 14 }}>{a.contact_name || a.contact_phone}</b>
        <span style={{ marginLeft: 'auto', fontSize: 11.5, color: C.mut }}>{ago(a.created_at)}</span>
      </div>
      <textarea aria-label={`Mensagem para ${a.contact_name || a.contact_phone}`} value={text} onChange={(e) => setText(e.target.value)} rows={3}
        style={{ width: '100%', boxSizing: 'border-box', marginTop: 10, padding: 10, borderRadius: 12, border: `1px solid ${C.bd}`, background: 'var(--bg)', color: C.tx, fontFamily: F, fontSize: 13.5, lineHeight: 1.45, resize: 'vertical' }} />
      <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
        <Btn tone="primary" disabled={busy || !text.trim()} onClick={() => onSend(a, text)}><Send size={14} /> Enviar</Btn>
        <Btn onClick={() => onOpenChat(a)}><MessageCircle size={14} /> Ver conversa</Btn>
        <Btn disabled={busy} onClick={() => onSkip(a)} title="Não envia esta mensagem; o agente tenta de novo no próximo passo"><SkipForward size={14} /> Pular</Btn>
        <span style={{ marginLeft: 'auto' }}><Btn tone="red" disabled={busy} onClick={() => onStop(a)} title="Pausa todos os follow-ups deste contato"><Ban size={14} /> Parar follow-ups</Btn></span>
      </div>
    </Card>
  )
}

function LeadRow({ lead, playbook, onPatch, onOpenChat }) {
  const st = STATUS[lead.status] || STATUS.qualifying
  const Icon = st.icon
  const answers = lead.answers || {}
  return (
    <Card style={{ padding: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <Icon size={16} color={st.color} />
        <b style={{ fontSize: 14 }}>{lead.contact_name || lead.contact_phone}</b>
        <span style={{ fontSize: 10.5, fontWeight: 800, color: st.color, border: `1px solid ${st.color}55`, borderRadius: 20, padding: '2px 9px', textTransform: 'uppercase' }}>{st.label}</span>
        {lead.paused && <span style={{ fontSize: 10.5, fontWeight: 800, color: C.yellow, border: `1px solid ${C.yellow}55`, borderRadius: 20, padding: '2px 9px' }}>PAUSADO</span>}
        <span style={{ marginLeft: 'auto', fontSize: 12, color: C.mut }}>nota <b style={{ color: C.tx, fontVariantNumeric: 'tabular-nums' }}>{lead.score}</b> · {ago(lead.updated_at)}</span>
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
        {(playbook?.criteria || []).map(c => {
          const v = answers[c.key]?.value
          return (
            <span key={c.key} title={v ? `Respondeu: ${v}` : c.question}
              style={{ fontSize: 11.5, borderRadius: 20, padding: '3px 10px', border: `1px solid ${v ? C.green + '66' : C.bd}`, color: v ? C.tx : C.mut, background: v ? C.green + '12' : 'transparent' }}>
              {v ? '✓' : '○'} {c.label}{v ? `: ${v}` : ''}{!v && c.required ? ' *' : ''}
            </span>
          )
        })}
      </div>
      {lead.disqualified_reason && <p style={{ margin: '8px 0 0', fontSize: 12, color: C.red }}>{lead.disqualified_reason}</p>}
      <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
        <Btn onClick={() => onOpenChat(lead)}><MessageCircle size={14} /> Conversa</Btn>
        {lead.status !== 'qualified' && <Btn tone="green" onClick={() => onPatch(lead, { status: 'qualified' }, 'Lead marcado como qualificado.')}><CheckCircle2 size={14} /> Qualificado</Btn>}
        {lead.status !== 'disqualified' && <Btn tone="red" onClick={() => onPatch(lead, { status: 'disqualified' }, 'Lead marcado como fora do perfil.')}><XCircle size={14} /> Fora do perfil</Btn>}
        {['disqualified', 'cold'].includes(lead.status) && <Btn onClick={() => onPatch(lead, { status: 'qualifying' }, 'Lead voltou para qualificação.')}><RefreshCw size={14} /> Retomar</Btn>}
        <Btn onClick={() => onPatch(lead, { paused: !lead.paused }, lead.paused ? 'Follow-ups retomados.' : 'Follow-ups pausados para este lead.')}>
          {lead.paused ? <><Play size={14} /> Retomar follow-ups</> : <><Pause size={14} /> Pausar follow-ups</>}
        </Btn>
      </div>
    </Card>
  )
}

const inputStyle = { width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: 10, border: `1px solid ${C.bd}`, background: 'var(--bg)', color: C.tx, fontFamily: F, fontSize: 13.5 }
function Field({ label, hint, children }) {
  return (
    <label style={{ display: 'block', fontFamily: F }}>
      <span style={{ display: 'block', fontSize: 12, fontWeight: 700, color: C.tx, marginBottom: 5 }}>{label}</span>
      {children}
      {hint && <span style={{ display: 'block', fontSize: 11.5, color: C.mut, marginTop: 4 }}>{hint}</span>}
    </label>
  )
}

function SettingsPanel({ summary, onSave, saving }) {
  const s = summary.settings
  const init = useCallback(() => ({
    niche: s.niche, business_name: s.business_name || '', min_score: s.min_score, weekly_goal: s.weekly_goal,
    hours_start: s.hours_start, hours_end: s.hours_end, weekdays: s.weekdays || [], max_per_hour: s.max_per_hour,
    alert_minutes: s.alert_minutes, auto_stage: s.auto_stage, extra_disqualify: s.extra_disqualify || '',
    reengage_enabled: s.reengage_enabled, reengage_after_days: s.reengage_after_days, reengage_per_day: s.reengage_per_day,
    followups: (summary.playbook.followups || []).map(f => ({ ...f })), reengage: summary.playbook.reengage || '',
  }), [s, summary.playbook])
  const [d, setD] = useState(init)
  useEffect(() => { setD(init()) }, [init])
  const set = (k, v) => setD(x => ({ ...x, [k]: v }))
  const setFu = (i, k, v) => setD(x => ({ ...x, followups: x.followups.map((f, j) => (j === i ? { ...f, [k]: v } : f)) }))
  const preview = summary.playbooks.find(p => p.id === d.niche)
  const criteria = d.niche === summary.playbook.id ? summary.playbook.criteria : preview?.criteria

  const save = (e) => {
    e.preventDefault()
    const patch = { ...d }
    // Sequência/mensagem iguais às do roteiro ficam como "padrão" (acompanham o roteiro).
    if (!Array.isArray(s.followups) && JSON.stringify(d.followups) === JSON.stringify(summary.playbook.followups)) delete patch.followups
    if (!s.reengage && d.reengage === summary.playbook.reengage) delete patch.reengage
    onSave(patch)
  }

  return (
    <form onSubmit={save} style={{ display: 'grid', gap: 14 }}>
      <Card>
        <h3 style={{ margin: '0 0 12px', fontSize: 15 }}>Roteiro do nicho</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          <Field label="Nicho" hint={summary.suggested && summary.suggested !== d.niche ? `Sugerido pela sua conta: ${summary.playbooks.find(p => p.id === summary.suggested)?.name}` : null}>
            <select aria-label="Nicho" value={d.niche} onChange={(e) => set('niche', e.target.value)} style={inputStyle}>
              {summary.playbooks.map(p => <option key={p.id} value={p.id}>{p.emoji} {p.name}{p.id === summary.suggested ? ' (sugerido)' : ''}</option>)}
            </select>
          </Field>
          <Field label="Nome do negócio" hint="Usado na mensagem de reativação ({empresa}).">
            <input aria-label="Nome do negócio" value={d.business_name} onChange={(e) => set('business_name', e.target.value)} style={inputStyle} placeholder="Ex.: Clínica Sorriso" />
          </Field>
          <Field label="Nota mínima para qualificar" hint="Além das respostas obrigatórias (*).">
            <input aria-label="Nota mínima" type="number" min={30} max={100} value={d.min_score} onChange={(e) => set('min_score', e.target.value)} style={inputStyle} />
          </Field>
          <Field label="Meta de qualificados por semana">
            <input aria-label="Meta semanal" type="number" min={1} value={d.weekly_goal} onChange={(e) => set('weekly_goal', e.target.value)} style={inputStyle} />
          </Field>
        </div>
        {criteria?.length > 0 && (
          <div style={{ marginTop: 14, display: 'grid', gap: 6 }}>
            <p style={{ margin: 0, fontSize: 12, color: C.mut }}>O que o agente procura nas respostas (peso) — o que faltar entra como {'{pergunta}'} no follow-up:</p>
            {criteria.map(c => (
              <div key={c.key} style={{ display: 'flex', gap: 10, fontSize: 13, alignItems: 'baseline' }}>
                <b style={{ minWidth: 150 }}>{c.label}{c.required ? ' *' : ''} <span style={{ color: C.mut, fontWeight: 600 }}>({c.weight})</span></b>
                <span style={{ color: C.mut }}>{c.question}</span>
              </div>
            ))}
          </div>
        )}
        <div style={{ marginTop: 14 }}>
          <Field label="Desqualificar quando mencionar" hint="Palavras separadas por vírgula (ex.: cidade que você não atende, atacado).">
            <input aria-label="Palavras que desqualificam" value={d.extra_disqualify} onChange={(e) => set('extra_disqualify', e.target.value)} style={inputStyle} />
          </Field>
        </div>
      </Card>

      <Card>
        <h3 style={{ margin: '0 0 4px', fontSize: 15 }}>Sequência de follow-up</h3>
        <p style={{ margin: '0 0 12px', fontSize: 12, color: C.mut }}>
          Só sai quando o lead não respondeu a sua última mensagem. Variáveis: {'{nome}'} {'{pergunta}'} {'{interesse}'} {'{empresa}'}.
        </p>
        <div style={{ display: 'grid', gap: 10 }}>
          {d.followups.map((f, i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: '120px 1fr auto', gap: 8, alignItems: 'start' }}>
              <Field label={`${i + 1}º após (horas)`}>
                <input aria-label={`Horas do follow-up ${i + 1}`} type="number" min={1} value={f.after_hours} onChange={(e) => setFu(i, 'after_hours', e.target.value)} style={inputStyle} />
              </Field>
              <Field label="Mensagem">
                <textarea aria-label={`Mensagem do follow-up ${i + 1}`} rows={2} value={f.text} onChange={(e) => setFu(i, 'text', e.target.value)} style={{ ...inputStyle, resize: 'vertical' }} />
              </Field>
              <button type="button" aria-label={`Remover follow-up ${i + 1}`} onClick={() => set('followups', d.followups.filter((_, j) => j !== i))} disabled={d.followups.length <= 1}
                style={{ marginTop: 24, background: 'none', border: 'none', color: C.mut, cursor: 'pointer' }}><Trash2 size={16} /></button>
            </div>
          ))}
        </div>
        {d.followups.length < 5 && (
          <div style={{ marginTop: 10 }}>
            <Btn onClick={() => set('followups', [...d.followups, { after_hours: (Number(d.followups.at(-1)?.after_hours) || 24) * 2, text: '{nome}, ainda posso te ajudar? {pergunta}' }])}><Plus size={14} /> Adicionar follow-up</Btn>
          </div>
        )}
      </Card>

      <Card>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>Reativação de leads frios</h3>
          <span style={{ marginLeft: 'auto' }}><Switch label="Reativação" on={d.reengage_enabled} onChange={(v) => set('reengage_enabled', v)} /></span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
          <Field label="Reativar depois de (dias)"><input aria-label="Dias para reativar" type="number" min={7} value={d.reengage_after_days} onChange={(e) => set('reengage_after_days', e.target.value)} style={inputStyle} /></Field>
          <Field label="Reativações por dia (máx.)"><input aria-label="Reativações por dia" type="number" min={0} value={d.reengage_per_day} onChange={(e) => set('reengage_per_day', e.target.value)} style={inputStyle} /></Field>
        </div>
        <div style={{ marginTop: 12 }}>
          <Field label="Mensagem de reativação" hint="Uma vez a cada 90 dias por contato. Nunca no Instagram/Facebook (regra das 24 h da Meta).">
            <textarea aria-label="Mensagem de reativação" rows={2} value={d.reengage} onChange={(e) => set('reengage', e.target.value)} style={{ ...inputStyle, resize: 'vertical' }} />
          </Field>
        </div>
      </Card>

      <Card>
        <h3 style={{ margin: '0 0 12px', fontSize: 15 }}>Horário e limites</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 }}>
          <Field label="Das (hora)"><input aria-label="Hora de início" type="number" min={0} max={23} value={d.hours_start} onChange={(e) => set('hours_start', e.target.value)} style={inputStyle} /></Field>
          <Field label="Até (hora)"><input aria-label="Hora de fim" type="number" min={1} max={24} value={d.hours_end} onChange={(e) => set('hours_end', e.target.value)} style={inputStyle} /></Field>
          <Field label="Mensagens por hora (máx.)"><input aria-label="Mensagens por hora" type="number" min={1} max={60} value={d.max_per_hour} onChange={(e) => set('max_per_hour', e.target.value)} style={inputStyle} /></Field>
          <Field label="Avisar lead esperando após (min)"><input aria-label="Minutos para avisar" type="number" min={5} value={d.alert_minutes} onChange={(e) => set('alert_minutes', e.target.value)} style={inputStyle} /></Field>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 12 }} role="group" aria-label="Dias da semana">
          {DAYS.map(([n, l]) => {
            const on = d.weekdays.includes(n)
            return (
              <button key={n} type="button" aria-pressed={on} onClick={() => set('weekdays', on ? d.weekdays.filter(x => x !== n) : [...d.weekdays, n])}
                style={{ minWidth: 46, minHeight: 32, borderRadius: 10, border: `1px solid ${on ? C.org + '88' : C.bd}`, background: on ? C.org + '1a' : 'transparent', color: on ? C.tx : C.mut, fontWeight: 700, fontSize: 12.5, cursor: 'pointer', fontFamily: F }}>{l}</button>
            )
          })}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 14 }}>
          <Switch label="Mover etapa ao qualificar" on={d.auto_stage} onChange={(v) => set('auto_stage', v)} />
          <span style={{ fontSize: 13 }}>Ao qualificar, mover o cliente da 1ª para a 2ª etapa do funil e etiquetar "Qualificado"</span>
        </div>
      </Card>

      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <Btn type="submit" tone="primary" disabled={saving}>{saving ? <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <Save size={14} />} Salvar configurações</Btn>
      </div>
    </form>
  )
}

// ── Página ────────────────────────────────────────────────────────────────────
export function LeadAgent() {
  const { isDemoMode } = useAuth()
  const navigate = useNavigate()
  const { toastEl, showToast } = useUndoToast()
  const [summary, setSummary] = useState(null)
  const [missing, setMissing] = useState(false)
  const [tab, setTab] = useState('approve')
  const [actions, setActions] = useState([])
  const [leads, setLeads] = useState([])
  const [leadFilter, setLeadFilter] = useState('active')
  const [busy, setBusy] = useState(null)
  const [saving, setSaving] = useState(false)
  const [scanning, setScanning] = useState(false)

  const load = useCallback(async () => {
    if (isDemoMode) { setSummary(DEMO_SUMMARY); setActions(DEMO_ACTIONS); return }
    try {
      const [{ data: s }, { data: a }] = await Promise.all([api.get('/lead-agent/summary'), api.get('/lead-agent/actions')])
      setSummary(s); setActions(Array.isArray(a) ? a : []); setMissing(false)
    } catch (e) {
      if (e?.response?.data?.code === 'migration_missing') setMissing(true)
      else showToast('Não foi possível carregar o Agente de Qualificação.')
    }
  }, [isDemoMode, showToast])

  const loadLeads = useCallback(async () => {
    if (isDemoMode) {
      setLeads(leadFilter === 'active' ? DEMO_LEADS.filter(l => ['qualifying', 'qualified'].includes(l.status)) : leadFilter === 'all' ? DEMO_LEADS : DEMO_LEADS.filter(l => l.status === leadFilter))
      return
    }
    try { const { data } = await api.get(`/lead-agent/leads?status=${leadFilter}`); setLeads(Array.isArray(data) ? data : []) }
    catch (e) { if (e?.response?.data?.code === 'migration_missing') setMissing(true); else showToast('Não foi possível carregar os leads.') }
  }, [isDemoMode, leadFilter, showToast])

  useEffect(() => { load() }, [load])
  useEffect(() => { if (tab === 'leads') loadLeads() }, [tab, loadLeads])

  // Tempo real: lead novo/qualificado ou follow-up pendente → recarrega.
  useEffect(() => {
    if (isDemoMode) return undefined
    authenticateSocket()
    const on = () => { load(); if (tab === 'leads') loadLeads() }
    socket.on('lead_agent', on)
    return () => { socket.off('lead_agent', on) }
  }, [isDemoMode, load, loadLeads, tab])

  const saveSettings = async (patch, okText = 'Configurações salvas.') => {
    if (isDemoMode) { setSummary(s => ({ ...s, settings: { ...s.settings, ...patch } })); showToast(`${okText} (modo demo)`); return }
    setSaving(true)
    try { await api.put('/lead-agent/settings', patch); await load(); showToast(okText) }
    catch (e) { showToast(errMsg(e, 'Não foi possível salvar.')) }
    finally { setSaving(false) }
  }

  const decideAction = async (a, kind, body, okText) => {
    if (isDemoMode) { setActions(list => list.filter(x => x.id !== a.id)); showToast(`${okText} (modo demo)`); return }
    setBusy(a.id)
    try {
      await api.post(`/lead-agent/actions/${a.id}/${kind}`, body)
      setActions(list => list.filter(x => x.id !== a.id))
      showToast(okText)
      load()
    } catch (e) { showToast(errMsg(e, 'Não foi possível concluir. Tente de novo.')) }
    finally { setBusy(null) }
  }

  const patchLead = async (lead, patch, okText) => {
    if (isDemoMode) { setLeads(list => list.map(l => (l.id === lead.id ? { ...l, ...patch } : l))); showToast(`${okText} (modo demo)`); return }
    try {
      const { data } = await api.patch(`/lead-agent/leads/${lead.id}`, patch)
      setLeads(list => list.map(l => (l.id === lead.id ? data : l)))
      showToast(okText); load()
    } catch (e) { showToast(errMsg(e, 'Não foi possível salvar.')) }
  }

  const scan = async () => {
    if (isDemoMode) { showToast('Modo demo: crie uma conta para analisar suas conversas.'); return }
    setScanning(true)
    try {
      const { data } = await api.post('/lead-agent/scan', { days: 60 })
      showToast(`Li ${data.scanned} mensagens de ${data.contacts} contatos: ${data.created} lead(s) novo(s), ${data.qualified} já qualificado(s).`)
      load(); if (tab === 'leads') loadLeads()
    } catch (e) { showToast(errMsg(e, 'Não foi possível analisar agora.')) }
    finally { setScanning(false) }
  }

  const openChat = (x) => navigate('/chat', { state: { contact: { phone: x.contact_phone, name: x.contact_name } } })

  const s = summary?.settings
  const tabs = useMemo(() => [['approve', `Aprovar${actions.length ? ` (${actions.length})` : ''}`], ['leads', 'Leads'], ['config', 'Configurar']], [actions.length])

  if (missing) {
    return (
      <Layout title="Agente de Qualificação" subtitle="Qualifica e reengaja leads automaticamente">
        <Card glow={C.yellow} style={{ maxWidth: 640 }}>
          <Database size={22} color={C.yellow} />
          <h2 style={{ margin: '8px 0 6px', fontSize: 18 }}>Falta ativar no banco</h2>
          <p style={{ margin: 0, fontSize: 14, color: C.mut, lineHeight: 1.5 }}>
            Rode o arquivo <code>supabase/lead_agent.sql</code> no Supabase (SQL Editor → New query → colar → Run) e recarregue esta página.
          </p>
          <div style={{ marginTop: 14 }}><Btn tone="primary" onClick={load}><RefreshCw size={14} /> Já rodei, recarregar</Btn></div>
        </Card>
        {toastEl}<style>{'@keyframes spin{to{transform:rotate(360deg)}}'}</style>
      </Layout>
    )
  }

  if (!summary) {
    return (
      <Layout title="Agente de Qualificação" subtitle="Qualifica e reengaja leads automaticamente">
        <p style={{ fontFamily: F, color: C.mut, display: 'flex', gap: 8, alignItems: 'center' }}><Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} /> Carregando…</p>
        {toastEl}<style>{'@keyframes spin{to{transform:rotate(360deg)}}'}</style>
      </Layout>
    )
  }

  const pb = summary.playbook
  return (
    <Layout title="Agente de Qualificação" subtitle="Qualifica cada lead pelo roteiro do seu nicho, faz os follow-ups e reativa quem esfriou">
      <div style={{ display: 'grid', gap: 14, fontFamily: F, color: C.tx }}>
        {/* Liga/desliga + modo */}
        <Card glow={s.enabled ? C.green : null} style={{ padding: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
            <Switch label="Agente ligado" on={!!s.enabled} onChange={(v) => saveSettings({ enabled: v }, v ? 'Agente ligado.' : 'Agente desligado.')} />
            <div style={{ minWidth: 0 }}>
              <p style={{ margin: 0, fontSize: 14, fontWeight: 800 }}>{s.enabled ? 'Agente ligado' : 'Agente desligado'} · {pb.emoji} {pb.name}</p>
              <p style={{ margin: '2px 0 0', fontSize: 12, color: C.mut }}>
                {s.enabled
                  ? (summary.open ? `Trabalhando agora (${s.hours_start}h–${s.hours_end}h).` : `Fora do horário (${s.hours_start}h–${s.hours_end}h): os follow-ups esperam.`)
                  : 'Ligue para começar a ler as respostas e preparar os follow-ups.'}
              </p>
            </div>
            <div style={{ marginLeft: 'auto', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <Segmented label="Modo de envio" size="sm" accent={C.org} options={[['approve', 'Aprovar antes'], ['auto', 'Automático']]} value={s.mode}
                onChange={(v) => saveSettings({ mode: v }, v === 'auto' ? 'Modo automático: os follow-ups saem sozinhos.' : 'Modo aprovar: você revisa antes de enviar.')} />
              <Btn onClick={scan} disabled={scanning} title="Lê as conversas dos últimos 60 dias e cria as fichas de qualificação">
                {scanning ? <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <Sparkles size={14} />} Analisar conversas antigas
              </Btn>
            </div>
          </div>
        </Card>

        <WeekHero week={summary.week} weeks={summary.weeks} />

        <div className="rf-cards" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
          <Stat label="Follow-ups (30 d)" value={summary.followups.sent} hint={`${summary.followups.replied} responderam · ${pct(summary.followups.replied, summary.followups.sent)}%`} color={C.cyan} />
          <Stat label="Reativações (30 d)" value={summary.reengage.sent} hint={`${summary.reengage.replied} voltaram a conversar · ${pct(summary.reengage.replied, summary.reengage.sent)}%`} color={C.pur} />
          <Stat label="Em qualificação" value={summary.counts.qualifying} hint={`${summary.counts.qualified} qualificados no total`} />
          <Stat label="Frios / fora do perfil" value={`${summary.counts.cold} / ${summary.counts.disqualified}`} hint="Frios entram na reativação" />
        </div>

        <div>
          <Segmented label="Seções do agente" accent={C.org} options={tabs} value={tab} onChange={setTab} />
        </div>

        {tab === 'approve' && (
          <div style={{ display: 'grid', gap: 12 }}>
            {s.mode === 'auto' && <p style={{ margin: 0, fontSize: 12.5, color: C.mut }}>Modo automático: as mensagens saem sozinhas dentro do horário e dos limites. Aqui aparecem só as que ficaram para revisão.</p>}
            {actions.length === 0 ? (
              <Card><p style={{ margin: 0, color: C.mut, fontSize: 14 }}><Flame size={14} style={{ verticalAlign: -2 }} /> Nada para aprovar agora. O agente prepara os próximos follow-ups a cada 5 minutos, no horário comercial.</p></Card>
            ) : actions.map(a => (
              <ActionCard key={a.id} a={a} busy={busy === a.id} onOpenChat={openChat}
                onSend={(x, text) => decideAction(x, 'approve', { message: text }, `Mensagem enviada para ${x.contact_name || x.contact_phone}.`)}
                onSkip={(x) => decideAction(x, 'reject', {}, 'Mensagem pulada.')}
                onStop={(x) => decideAction(x, 'reject', { stop: true }, 'Follow-ups parados para este contato.')} />
            ))}
          </div>
        )}

        {tab === 'leads' && (
          <div style={{ display: 'grid', gap: 12 }}>
            <Segmented label="Filtrar leads" size="sm" accent={C.org} value={leadFilter} onChange={setLeadFilter}
              options={[['active', 'Ativos'], ['qualified', 'Qualificados'], ['qualifying', 'Em qualificação'], ['cold', 'Frios'], ['disqualified', 'Fora do perfil'], ['all', 'Todos']]} />
            {leads.length === 0
              ? <Card><p style={{ margin: 0, color: C.mut, fontSize: 14 }}>Nenhum lead aqui ainda. Eles aparecem quando alguém manda mensagem com o agente ligado — ou use "Analisar conversas antigas".</p></Card>
              : leads.map(l => <LeadRow key={l.id} lead={l} playbook={pb} onPatch={patchLead} onOpenChat={openChat} />)}
          </div>
        )}

        {tab === 'config' && <SettingsPanel summary={summary} saving={saving} onSave={(p) => saveSettings(p)} />}
      </div>
      {toastEl}<style>{'@keyframes spin{to{transform:rotate(360deg)}}'}</style>
    </Layout>
  )
}

export default LeadAgent
