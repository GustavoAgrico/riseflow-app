import React, { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { Phone, Mail, DollarSign, X as XIcon, Target, ArrowLeft, Trash2, MonitorPlay, User, Plus, Square, CheckSquare, X, ChevronUp, ChevronDown, Layers, Flame, Snowflake, CloudSun, Clock, CalendarCheck, Pencil, Building2, BarChart3, Filter, PieChart as PieChartIcon, TrendingUp, HeartPulse, Percent, Zap } from 'lucide-react'
import api from '@services/api'
import { useAuth } from '@context/AuthContext'
import { LeadScorePanel } from '@components/LeadScorePanel'
import { AiCallPanel } from '@components/AiCallPanel'
import { NotesPanel } from '@components/NotesPanel'
import { logger } from '@services/activityLogger'
import { useIsMobile } from '@hooks/useIsMobile'
import { DEFAULT_STAGES, useStages, saveStages, newStageKey } from '@hooks/useStages'
import { useQueryAction } from '@hooks/useQueryAction'
import { CountUp } from '@components/motion'
import { Panel, FunnelBars, Donut, AreaTrend, Sparkline, HealthList, EmptyColumn } from '@components/Pipeline/Charts'
import { leadsPerDay, stageReach, pipelineHealth, ageTone } from '@lib/pipelineStats'
import { computeSalesMetrics, brl } from '@lib/metrics'
import { CustomerMemory } from '@components/CustomerMemory'
import { StageCloseModal, DealValues, ClientTimeline, DuplicateModal } from '@components/CRM/CrmCore'
import { lossBreakdown } from '@lib/crmCore'
import { DealsPanel } from '@components/CRM/Deals'
import { supabase } from '@/lib/supabase'

// Etapas do funil agora são dinâmicas (por conta) — ver @hooks/useStages.
// stageAt(stages, key) resolve a etapa de um lead com fallback seguro.
const stageAt = (stages, key) => (stages || DEFAULT_STAGES).find(s => s.key === key) || (stages || DEFAULT_STAGES)[0] || DEFAULT_STAGES[0]

/* Paleta padrão (tema escuro) — mesma do Funil para manter consistência entre as páginas */
const C = { bg: 'var(--bg)', card: 'var(--card)', bd: 'var(--border)', tx: 'var(--ink-1)', mut: 'var(--ink-3)', pur: '#7C3AED' }

const S = {
  input: { width: '100%', boxSizing: 'border-box', padding: '7px 10px', border: `1px solid ${C.bd}`, borderRadius: 8, fontSize: 13, outline: 'none', fontFamily: 'DM Sans,sans-serif', color: C.tx, background: C.card },
  label: { display: 'block', fontSize: 11, color: C.mut, marginBottom: 4, fontWeight: 600 },
  select: { width: '100%', boxSizing: 'border-box', padding: '7px 10px', borderRadius: 8, border: `1px solid ${C.bd}`, background: C.card, color: C.tx, fontSize: 13, outline: 'none', appearance: 'none', WebkitAppearance: 'none', cursor: 'pointer', fontFamily: 'DM Sans,sans-serif' },
  opt: { background: C.card, color: C.tx },
  btn: (bg, color = '#fff') => ({ background: bg, color, border: 'none', borderRadius: 8, padding: '7px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'DM Sans,sans-serif' }),
  card: { background: C.card, border: `1px solid ${C.bd}`, borderRadius: 12, padding: '10px 12px', cursor: 'grab', marginBottom: 8 },
}

const initContacts = [
  { id: '1', name: 'Ana Lima',      phone: '5511987654321', email: 'ana@techinova.com',    company: 'TechInova',  value: 8500,  stage: 'lead',   tags: ['VIP'],          lastMsg: 'Oi, tenho interesse!',               time: '2h'  },
  { id: '2', name: 'Bruno Martins', phone: '5511912345678', email: 'bruno@logfast.com',    company: 'LogFast',    value: 3200,  stage: 'qual',   tags: ['Interessado'],  lastMsg: 'Quando podemos conversar?',          time: '1d'  },
  { id: '3', name: 'Carla Souza',   phone: '5511998877665', email: 'carla@bestpay.com',    company: 'BestPay',    value: 15000, stage: 'prop',   tags: ['VIP', 'Hot'],   lastMsg: 'Aguardando proposta',                time: '3h'  },
  { id: '4', name: 'Diego Costa',   phone: '5511955443322', email: 'diego@mktpro.com',     company: 'MktPro',     value: 2500,  stage: 'neg',    tags: ['Interessado'],  lastMsg: 'Preciso de um desconto',             time: '30m' },
  { id: '5', name: 'Elena Rocha',   phone: '5511933221100', email: 'elena@storeprime.com', company: 'StorePrime', value: 6800,  stage: 'closed', tags: ['VIP', 'Pago'],  lastMsg: 'Contrato assinado!',                 time: '2d'  },
  { id: '6', name: 'Felipe Santos', phone: '5511977665544', email: 'f.santos@agtech.com',  company: 'AgTech',     value: 1200,  stage: 'lost',   tags: ['Frio'],         lastMsg: 'Não tenho interesse no momento.',    time: '5d'  },
  { id: '7', name: 'Gia Fernandes', phone: '5511944332211', email: 'gia@criamais.com',     company: 'CriaMais',   value: 4500,  stage: 'lead',   tags: ['Hot'],          lastMsg: 'Vi seu anúncio, quero saber mais!',  time: '1h'  },
  { id: '8', name: 'Hugo Alves',    phone: '5511966554433', email: 'hugo@construmax.com',  company: 'ConstruMax', value: 9900,  stage: 'qual',   tags: ['VIP'],          lastMsg: 'Pode me enviar os detalhes?',        time: '4h'  },
]

const ini = n => n.split(' ').slice(0, 2).map(w => w[0]).join('')

/* tempo relativo curto para o card ("2h", "3d") */
const rel = t => { if (!t) return 'agora'; const m = Math.max(1, Math.round((Date.now() - new Date(t)) / 60000)); return m < 60 ? `${m}min` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d` }
/* Valor digitado em R$: aceita "1.500,50", "50.000", "99.90" e "50000". */
const parseMoney = (v) => {
  let s = String(v ?? '').trim().replace(/[R$\s]/g, '')
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.')
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '')
  return Math.max(0, Number(s) || 0)
}
/* linha da tabela clients -> formato do card do CRM */
const CARDS_PER_COLUMN = 40
const mapRow = r => ({ id: r.id, name: r.name || '', phone: r.phone || '', email: r.email || '', company: r.company || '', value: Number(r.value) || 0, stage: r.stage || 'lead', tags: r.tags || [], lastMsg: r.last_message || '', time: rel(r.created_at), created_at: r.created_at || null, assignedTo: r.assigned_to || '', lost_reason: r.lost_reason || null, lost_note: r.lost_note || null, won_value: r.won_value == null ? null : Number(r.won_value), expected_close: r.expected_close || null, company_id: r.company_id || null })
// Negócio adicional (tabela deals) no mesmo formato do card; clientId aponta para o contato.
const mapDeal = d => ({ id: d.id, isDeal: true, clientId: d.client_id, title: d.title || 'Negócio', name: d.client?.name || '', phone: d.client?.phone || '', email: '', company: d.client?.company || '', value: Number(d.value) || 0, won_value: d.won_value == null ? null : Number(d.won_value), stage: d.stage || 'lead', tags: d.client?.tags || [], lastMsg: d.product || '', time: rel(d.created_at), created_at: d.created_at || null, assignedTo: d.assigned_to || d.client?.assigned_to || '', lost_reason: d.lost_reason || null, lost_note: d.lost_note || null, expected_close: d.expected_close || null, product: d.product || null })

const ContactCard = ({ contact, onDragStart, onClick, onDelete, onEditClick, stages, index = 0, landed = false }) => {
  const [hov, setHov] = useState(false)
  const [dragging, setDragging] = useState(false)
  const st = stageAt(stages, contact.stage)
  // Entrada em sequência dentro da coluna; card recém-movido "pousa" com um brilho.
  const cls = ['rf-crm-card', landed && 'rf-landed', dragging && 'rf-dragging'].filter(Boolean).join(' ')
  return (
    <div draggable className={cls}
      onDragStart={e => { setDragging(true); onDragStart(e, contact.id) }}
      onDragEnd={() => setDragging(false)}
      onClick={() => onClick(contact)}
      onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)}
      style={{ ...S.card, position: 'relative', overflow: 'hidden', '--i': index, '--st': st.color + '88', background: `linear-gradient(160deg, ${st.color}12, transparent 55%), var(--card)` }}>
      <span aria-hidden="true" style={{ position: 'absolute', left: 0, top: 9, bottom: 9, width: 3, borderRadius: 3, background: st.color, boxShadow: `0 0 8px ${st.color}` }} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <div style={{ width: 32, height: 32, borderRadius: 10, background: `linear-gradient(135deg, ${st.color}, ${st.color}77)`, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 800, flexShrink: 0, boxShadow: `0 4px 12px ${st.color}44` }}>{ini(contact.name)}</div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <p style={{ fontSize: 13, fontWeight: 700, color: C.tx, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {contact.isDeal && <span title="Negócio adicional deste cliente" style={{ fontSize: 9, fontWeight: 800, color: '#A78BFA', background: '#7C3AED22', borderRadius: 4, padding: '1px 5px', marginRight: 5, verticalAlign: 'middle' }}>+ NEGÓCIO</span>}
            {contact.isDeal ? contact.title : contact.name}
          </p>
          <p style={{ fontSize: 11, color: C.mut, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{contact.isDeal ? [contact.name, contact.company].filter(Boolean).join(' · ') : contact.company}</p>
        </div>
        {!hov && contact.assignedTo && (
          <div title={'Responsável: ' + contact.assignedTo} style={{ width: 22, height: 22, borderRadius: '50%', background: '#33415A', color: 'var(--ink-2)', display: 'grid', placeItems: 'center', fontSize: 9, fontWeight: 700, flexShrink: 0 }}>{ini(contact.assignedTo)}</div>
        )}
        {hov && onEditClick && (
          <button
            onClick={e => { e.stopPropagation(); onEditClick(contact) }}
            title="Editar lead"
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.mut, padding: 2, display: 'flex', flexShrink: 0 }}
          >
            <Pencil size={14} />
          </button>
        )}
        {hov && (
          <button
            onClick={e => { e.stopPropagation(); onDelete(contact) }}
            title="Excluir lead"
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#F87171', padding: 2, display: 'flex', flexShrink: 0 }}
          >
            <Trash2 size={14} />
          </button>
        )}
      </div>
      <div style={{ display: 'flex', gap: 10, marginBottom: 7, fontSize: 11, color: C.mut }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Phone size={12} /> {contact.phone.slice(-9)}</span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><DollarSign size={12} /> R${contact.value.toLocaleString('pt-BR')}</span>
      </div>
      {contact.tags.length > 0 && <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 7 }}>
        {contact.tags.map(t => <span key={t} style={{ fontSize: 10, background: st.color + '18', color: st.color, borderRadius: 4, padding: '1px 6px', fontWeight: 600 }}>{t}</span>)}
      </div>}
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: C.mut, gap: 8 }}>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{contact.lastMsg}</span>
        {(() => {
          const age = ageTone(contact.created_at)
          return age
            ? <span title={`Entrou há ${age.days} dia(s)`} style={{ flexShrink: 0, fontSize: 10, fontWeight: 700, color: age.color, background: age.color + '18', border: `1px solid ${age.color}40`, borderRadius: 20, padding: '0 7px' }}>{age.label}</span>
            : <span style={{ flexShrink: 0 }}>há {contact.time}</span>
        })()}
      </div>
    </div>
  )
}

// Tarefas/atividades por lead (tabela crm_tasks). Escopo por conta via RLS.
const TasksPanel = ({ clientId, userId }) => {
  const [tasks, setTasks] = useState([])
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')
  const [busy, setBusy] = useState(false)
  const today = new Date().toISOString().slice(0, 10)

  const load = useCallback(async () => {
    if (!clientId || !userId) return
    try {
      const { data } = await api.get('/clients/tasks', { params: { client_id: clientId } })
      setTasks(data || [])
    } catch { setTasks([]) }
  }, [clientId, userId])
  useEffect(() => { load() }, [load])

  const add = async () => {
    if (!title.trim() || busy) return
    setBusy(true)
    try {
      const { data } = await api.post('/clients/tasks', { client_id: clientId, title: title.trim(), due_date: due || null })
      setTasks(t => [...t, data]); setTitle(''); setDue('')
    } catch (e) { alert('Erro ao criar tarefa: ' + (e.response?.data?.error || e.message)) }
    setBusy(false)
  }
  const toggle = async (t) => { setTasks(x => x.map(i => i.id === t.id ? { ...i, done: !i.done } : i)); api.patch(`/clients/tasks/${t.id}`, { done: !t.done }).catch(() => {}) }
  const del = async (t) => { setTasks(x => x.filter(i => i.id !== t.id)); api.delete(`/clients/tasks/${t.id}`).catch(() => {}) }

  const pend = tasks.filter(t => !t.done).length
  return (
    <div style={{ marginBottom: 14 }}>
      <p style={{ fontSize: 12, fontWeight: 700, color: C.tx, marginBottom: 8 }}>Tarefas {pend > 0 && <span style={{ color: C.pur }}>({pend})</span>}</p>
      <div style={{ display: 'grid', gap: 6, marginBottom: 8 }}>
        {tasks.length === 0 && <p style={{ fontSize: 12, color: C.mut, margin: 0 }}>Nenhuma tarefa ainda.</p>}
        {tasks.map(t => {
          const overdue = !t.done && t.due_date && t.due_date < today
          return (
            <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 8, background: C.bg, borderRadius: 8, padding: '7px 9px' }}>
              <button onClick={() => toggle(t)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: t.done ? '#059669' : C.mut, padding: 0, display: 'flex', flexShrink: 0 }}>
                {t.done ? <CheckSquare size={16} /> : <Square size={16} />}
              </button>
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ margin: 0, fontSize: 12, color: t.done ? C.mut : C.tx, textDecoration: t.done ? 'line-through' : 'none', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.title}</p>
                {t.due_date && <p style={{ margin: 0, fontSize: 10, color: overdue ? '#F87171' : C.mut, fontWeight: overdue ? 700 : 400 }}>{overdue ? 'venceu ' : 'vence '}{new Date(t.due_date + 'T00:00').toLocaleDateString('pt-BR')}</p>}
              </div>
              <button onClick={() => del(t)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#F87171', padding: 0, display: 'flex', flexShrink: 0 }}><Trash2 size={13} /></button>
            </div>
          )
        })}
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        <input value={title} onChange={e => setTitle(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} placeholder="Nova tarefa..." style={{ ...S.input, flex: 1 }} />
        <input type="date" value={due} onChange={e => setDue(e.target.value)} style={{ ...S.input, width: 130, flexShrink: 0 }} />
        <button onClick={add} disabled={busy || !title.trim()} style={{ ...S.btn(C.pur), padding: '7px 10px', opacity: (busy || !title.trim()) ? 0.5 : 1, display: 'flex', alignItems: 'center' }}><Plus size={15} /></button>
      </div>
    </div>
  )
}

const deriveTemp = (tags, updatedAt) => {
  const t = (tags || []).map(x => x.toLowerCase())
  if (t.some(x => /hot|quente|urgente/.test(x))) return 'hot'
  if (t.some(x => /frio|cold/.test(x))) return 'cold'
  if (updatedAt) {
    const days = (Date.now() - new Date(updatedAt).getTime()) / 86400000
    if (days > 7) return 'cold'
    if (days > 3) return 'warm'
  }
  return 'warm'
}
const TEMP_MAP = { hot: { Icon: Flame, label: 'Quente', color: '#FF6B35' }, warm: { Icon: CloudSun, label: 'Morno', color: '#EAB308' }, cold: { Icon: Snowflake, label: 'Frio', color: '#38BDF8' } }

const DetailPanel = ({ contact, onClose, onStageChange, onToggleTag, onDelete, onAssign, onEdit, onPatch, startEditing = false, members = [], stages = DEFAULT_STAGES, userId, mobile, demo = false, historyKey = 0, deals = [], products = [], dealActions = null }) => {
  const st = stageAt(stages, contact.stage)
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState(null)
  const [saving, setSaving] = useState(false)
  const [editErr, setEditErr] = useState(null)
  const startEdit = () => {
    setForm({ name: contact.name, company: contact.company, phone: contact.phone, email: contact.email, value: String(contact.value || '') })
    setEditErr(null)
    setEditing(true)
  }
  const saveEdit = async () => {
    if (!form.name.trim()) { setEditErr('O nome é obrigatório.'); return }
    setSaving(true)
    const err = await onEdit(contact.id, {
      name: form.name.trim(),
      company: form.company.trim(),
      phone: form.phone.trim(),
      email: form.email.trim(),
      value: parseMoney(form.value),
    })
    setSaving(false)
    if (err) setEditErr(err)
    else setEditing(false)
  }
  useEffect(() => { if (startEditing) startEdit() }, [])
  const [nextTask, setNextTask] = useState(null)
  // Recarrega o painel de pontuação quando uma ligação por IA termina qualificada.
  const [scoreKey, setScoreKey] = useState(0)
  const onCallQualified = useCallback(() => setScoreKey(k => k + 1), [])

  useEffect(() => {
    if (!userId || !contact.id) return
    const today = new Date().toISOString().slice(0, 10)
    ;(async () => {
      try {
        const { data } = await api.get('/clients/next-task', { params: { client_id: contact.id } })
        setNextTask(data || null)
      } catch { setNextTask(null) }
    })()
  }, [userId, contact.id])

  const temp = deriveTemp(contact.tags, contact.updated_at || contact.time)
  const tp = TEMP_MAP[temp]
  const today = new Date().toISOString().slice(0, 10)

  return (
    <div style={{ width: mobile ? '100%' : 340, flexShrink: 0, borderLeft: `1px solid ${C.bd}`, background: C.card, display: 'flex', flexDirection: 'column', fontFamily: 'DM Sans,sans-serif', overflow: 'hidden', ...(mobile ? { position: 'fixed', inset: 0, zIndex: 60 } : {}) }}>
      <div style={{ padding: '14px 18px', borderBottom: `1px solid ${C.bd}`, display: 'flex', alignItems: 'center', gap: 10 }}>
        <div style={{ width: 42, height: 42, borderRadius: '50%', background: st.color + '22', color: st.color, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 700, flexShrink: 0 }}>{ini(contact.name)}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <p style={{ fontSize: 14, fontWeight: 700, color: C.tx, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{contact.name}</p>
            <span title={`Lead ${tp.label}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, background: tp.color + '18', color: tp.color, borderRadius: 6, padding: '2px 7px', fontSize: 10, fontWeight: 700, flexShrink: 0 }}>
              <tp.Icon size={10} /> {tp.label}
            </span>
          </div>
          <p style={{ fontSize: 12, color: C.mut, margin: 0 }}>{contact.company}</p>
        </div>
        <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 22, color: C.mut, padding: 0, lineHeight: 1 }}>×</button>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: '14px 18px' }}>
        {/* Próxima ação */}
        {nextTask && (() => {
          const overdue = nextTask.due_date < today
          const acColor = overdue ? '#EF4444' : '#7C3AED'
          return (
            <div style={{ background: acColor + '0C', border: `1px solid ${acColor}28`, borderRadius: 10, padding: '10px 12px', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 10 }}>
              <CalendarCheck size={16} color={acColor} style={{ flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ fontSize: 11, fontWeight: 700, color: acColor, margin: 0, textTransform: 'uppercase', letterSpacing: '.04em' }}>
                  {overdue ? 'Ação atrasada' : 'Próxima ação'}
                </p>
                <p style={{ fontSize: 12, color: C.tx, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nextTask.title}</p>
              </div>
              <span style={{ fontSize: 11, fontWeight: 600, color: acColor, display: 'flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
                <Clock size={11} /> {nextTask.due_date.slice(8, 10)}/{nextTask.due_date.slice(5, 7)}
              </span>
            </div>
          )
        })()}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <p style={{ fontSize: 12, fontWeight: 700, color: C.tx, margin: 0 }}>Informações</p>
          {!editing && (
            <button onClick={startEdit} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: 'none', border: `1px solid ${C.bd}`, borderRadius: 7, padding: '4px 10px', color: C.tx, fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
              <Pencil size={12} /> Editar
            </button>
          )}
        </div>
        {editing ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 4 }}>
            {[
              ['name', 'Nome *', 'text', 'Nome do lead'],
              ['company', 'Empresa', 'text', 'Empresa'],
              ['phone', 'Telefone / WhatsApp', 'tel', '5511999999999'],
              ['email', 'E-mail', 'email', 'email@empresa.com'],
              ['value', 'Valor do negócio (R$)', 'number', '0,00'],
            ].map(([key, label, type, ph]) => (
              <div key={key}>
                <label style={S.label}>{label}</label>
                <div style={{ position: 'relative' }}>
                  {key === 'value' && <span style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', fontSize: 13, color: C.mut, pointerEvents: 'none' }}>R$</span>}
                  <input type={type} value={form[key]} placeholder={ph}
                    {...(key === 'value' ? { min: 0, step: '0.01', inputMode: 'decimal' } : {})}
                    {...(key === 'company' ? { list: 'rf-companies', autoComplete: 'off' } : {})}
                    onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))}
                    onKeyDown={e => { if (e.key === 'Enter') saveEdit(); if (e.key === 'Escape') setEditing(false) }}
                    style={key === 'value' ? { ...S.input, paddingLeft: 32 } : S.input} />
                </div>
              </div>
            ))}
            {editErr && <p style={{ margin: 0, fontSize: 12, color: '#F87171' }}>{editErr}</p>}
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={saveEdit} disabled={saving} style={{ ...S.btn('linear-gradient(135deg,#FF6B35,#E55100)'), flex: 1, opacity: saving ? 0.6 : 1 }}>{saving ? 'Salvando…' : 'Salvar'}</button>
              <button onClick={() => setEditing(false)} disabled={saving} style={{ ...S.btn('transparent', C.mut), border: `1px solid ${C.bd}` }}>Cancelar</button>
            </div>
          </div>
        ) : (
          [[Building2, contact.company, contact.company_id && !demo ? `/empresas?abrir=${contact.company_id}` : null], [Phone, contact.phone], [Mail, contact.email]].map(([Ic, val, href], i) => (
            <p key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: val ? C.tx : C.mut, marginBottom: 6 }}><Ic size={14} color={C.mut} />
              {href ? <button type="button" onClick={() => navigate(href)} title="Abrir a empresa" style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: '#A78BFA', fontSize: 12, fontFamily: 'inherit', textDecoration: 'underline' }}>{val}</button> : <span>{val || '—'}</span>}
            </p>
          ))
        )}
        {!editing && <DealValues contact={contact} stageKind={st.kind || 'open'} onSave={(fields) => onPatch(contact.id, fields)} />}
        {!editing && dealActions && <DealsPanel contact={contact} deals={deals} stages={stages} products={products} demo={demo} {...dealActions} />}
        {contact.phone && <CustomerMemory phone={contact.phone} name={contact.name} demo={demo} />}
        <LeadScorePanel key={scoreKey} contactId={contact.id} userId={userId} />
        <AiCallPanel clientId={contact.id} phone={contact.phone} onQualified={onCallQualified} />
        <div style={{ marginBottom: 14, marginTop: 14 }}>
          <label style={S.label}>Etapa</label>
          <select value={contact.stage} onChange={e => onStageChange(contact.id, e.target.value)} style={S.select}>
            {stages.map(s => <option key={s.key} value={s.key} style={S.opt}>{s.label}</option>)}
          </select>
        </div>
        <div style={{ marginBottom: 14 }}>
          <label style={S.label}>Responsável</label>
          <select value={contact.assignedTo || ''} onChange={e => onAssign(contact.id, e.target.value)} style={S.select}>
            <option value="" style={S.opt}>Sem responsável</option>
            {members.map(m => <option key={m.id} value={m.name} style={S.opt}>{m.name}</option>)}
          </select>
        </div>
        <div style={{ marginBottom: 14 }}>
          <label style={S.label}>Tags</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {TAGS_OPT.map(t => { const on = (contact.tags || []).includes(t); return (
              <button key={t} onClick={() => onToggleTag(contact.id, t)} style={{ fontSize: 11, fontWeight: 600, cursor: 'pointer', padding: '4px 9px', borderRadius: 6, background: on ? '#7C3AED25' : C.bg, color: on ? '#A78BFA' : C.mut, border: `1px solid ${on ? '#7C3AED66' : C.bd}`, fontFamily: 'inherit' }}>{on ? '✓ ' : '+ '}{t}</button>
            )})}
          </div>
        </div>

        {/* Histórico: etapas (com tempo em cada uma), conversas, tarefas, ligações, propostas, cobranças */}
        <ClientTimeline clientId={contact.id} stages={stages} refreshKey={historyKey} demo={demo} />

        <TasksPanel clientId={contact.id} userId={userId} />
        <NotesPanel contactId={contact.id} userId={userId} />
        <button onClick={() => navigate('/chat')} style={{ ...S.btn('#7C3AED'), display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, marginTop: 14 }}>Abrir conversa</button>
        <button
          onClick={() => onDelete(contact)}
          style={{ ...S.btn('#EF444420', '#F87171'), width: '100%', marginTop: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, border: '1px solid #EF444440' }}
        >
          <Trash2 size={13} /> Excluir lead
        </button>
      </div>
    </div>
  )
}

const TAGS_OPT = ['VIP', 'Interessado', 'Hot', 'Frio', 'Pago']

// Editor de etapas do funil (por conta). Salva na tabela pipeline_stages.
const KIND_OPT = [['open', 'Aberta'], ['won', 'Ganho'], ['lost', 'Perdido']]
const StageEditor = ({ stages, onClose, onSaved, ownerUserId, isDemoMode }) => {
  const [list, setList] = useState(() => stages.map(s => ({ ...s })))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const prevKeys = stages.map(s => s.key)

  const upd = (i, k, v) => setList(l => l.map((s, j) => j === i ? { ...s, [k]: v } : s))
  const move = (i, d) => setList(l => { const j = i + d; if (j < 0 || j >= l.length) return l; const c = [...l]; [c[i], c[j]] = [c[j], c[i]]; return c })
  const add = () => setList(l => [...l, { key: newStageKey(), label: 'Nova etapa', color: '#7C3AED', kind: 'open', probability: 20 }])
  const remove = (i) => setList(l => l.length > 1 ? l.filter((_, j) => j !== i) : l)

  const save = async () => {
    if (isDemoMode) { setErr('Modo demo: crie uma conta para editar as etapas.'); return }
    if (!list.some(s => (s.label || '').trim())) { setErr('Defina ao menos uma etapa.'); return }
    setBusy(true); setErr('')
    try {
      await saveStages(ownerUserId, list, prevKeys)
      onSaved && await onSaved()
      onClose()
    } catch (e) { setErr('Erro ao salvar: ' + (e?.message || e) + '  (Rode supabase/pipeline_stages.sql se ainda não rodou.)'); setBusy(false) }
  }

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 300, padding: 20 }}>
      <div onClick={e => e.stopPropagation()} style={{ background: C.card, border: `1px solid ${C.bd}`, borderRadius: 16, padding: 22, width: 620, maxWidth: '100%', maxHeight: '90vh', overflowY: 'auto', fontFamily: 'DM Sans,sans-serif' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
          <p style={{ margin: 0, fontSize: 17, fontWeight: 700, color: C.tx }}>Editar etapas do funil</p>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.mut }}><X size={18} /></button>
        </div>
        <p style={{ margin: '0 0 14px', fontSize: 12, color: C.mut }}>Renomeie, reordene, mude a cor e a probabilidade (usada na previsão). Marque a etapa de <b style={{ color: C.tx }}>Ganho</b> e a de <b style={{ color: C.tx }}>Perdido</b>. Ao remover uma etapa com leads, eles vão para a primeira.</p>

        <div style={{ display: 'grid', gap: 8 }}>
          {list.map((s, i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: '22px 1fr 40px 110px 78px 30px', gap: 8, alignItems: 'center', background: C.bg, borderRadius: 10, padding: '8px 10px' }}>
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <button onClick={() => move(i, -1)} disabled={i === 0} style={{ background: 'none', border: 'none', cursor: i === 0 ? 'default' : 'pointer', color: C.mut, opacity: i === 0 ? 0.3 : 1, padding: 0, display: 'flex' }}><ChevronUp size={14} /></button>
                <button onClick={() => move(i, 1)} disabled={i === list.length - 1} style={{ background: 'none', border: 'none', cursor: i === list.length - 1 ? 'default' : 'pointer', color: C.mut, opacity: i === list.length - 1 ? 0.3 : 1, padding: 0, display: 'flex' }}><ChevronDown size={14} /></button>
              </div>
              <input value={s.label} onChange={e => upd(i, 'label', e.target.value)} placeholder="Nome da etapa" style={{ ...S.input }} />
              <input type="color" value={s.color} onChange={e => upd(i, 'color', e.target.value)} title="Cor" style={{ width: 40, height: 34, padding: 2, background: C.card, border: `1px solid ${C.bd}`, borderRadius: 8, cursor: 'pointer' }} />
              <select value={s.kind} onChange={e => upd(i, 'kind', e.target.value)} style={{ ...S.select }}>
                {KIND_OPT.map(([v, l]) => <option key={v} value={v} style={S.opt}>{l}</option>)}
              </select>
              <input type="number" min="0" max="100" value={s.probability} onChange={e => upd(i, 'probability', e.target.value)} title="Probabilidade %" style={{ ...S.input }} />
              <button onClick={() => remove(i)} disabled={list.length <= 1} title="Remover" style={{ background: 'none', border: 'none', cursor: list.length <= 1 ? 'default' : 'pointer', color: '#F87171', opacity: list.length <= 1 ? 0.3 : 1, padding: 0, display: 'flex', justifyContent: 'center' }}><Trash2 size={15} /></button>
            </div>
          ))}
        </div>

        <button onClick={add} style={{ ...S.btn('transparent', C.tx), border: `1px dashed ${C.bd}`, marginTop: 10, display: 'inline-flex', alignItems: 'center', gap: 6 }}><Plus size={15} /> Adicionar etapa</button>

        {err && <p style={{ fontSize: 12.5, color: '#F87171', marginTop: 12 }}>{err}</p>}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
          <button onClick={onClose} style={{ ...S.btn('transparent', C.tx), border: `1px solid ${C.bd}`, padding: '9px 16px' }}>Cancelar</button>
          <button onClick={save} disabled={busy} style={{ ...S.btn(C.pur), padding: '9px 18px', opacity: busy ? 0.5 : 1, display: 'inline-flex', alignItems: 'center', gap: 6 }}>{busy ? 'Salvando…' : 'Salvar etapas'}</button>
        </div>
      </div>
    </div>
  )
}

const NewContactModal = ({ onSave, onClose, stages = DEFAULT_STAGES }) => {
  const [form, setForm] = useState({ name: '', phone: '', email: '', company: '', value: '', stage: stages[0]?.key || 'lead', tags: [] })
  const set = (k, v) => setForm(p => ({ ...p, [k]: v }))
  const toggleTag = t => set('tags', form.tags.includes(t) ? form.tags.filter(x => x !== t) : [...form.tags, t])
  return (
    <div style={{ position: 'fixed', inset: 0, background: '#00000066', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200 }} onClick={onClose}>
      <div style={{ background: C.card, border: `1px solid ${C.bd}`, borderRadius: 16, padding: 24, width: 420, maxWidth: '95vw', maxHeight: '90vh', overflowY: 'auto', fontFamily: 'DM Sans,sans-serif' }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 18 }}>
          <p style={{ fontSize: 15, fontWeight: 700, color: C.tx, margin: 0 }}>Novo Contato</p>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 22, color: C.mut }}>×</button>
        </div>
        {[['name','text','Nome *'],['phone','tel','Telefone'],['email','email','Email'],['company','text','Empresa']].map(([k, type, lbl]) => (
          <div key={k} style={{ marginBottom: 12 }}>
            <label style={S.label}>{lbl}</label>
            <input type={type} value={form[k]} onChange={e => set(k, e.target.value)} style={S.input} {...(k === 'company' ? { list: 'rf-companies', autoComplete: 'off' } : {})} />
          </div>
        ))}
        <div style={{ display: 'flex', gap: 10, marginBottom: 12 }}>
          <div style={{ flex: 1 }}><label style={S.label}>Valor (R$)</label><input type="number" value={form.value} onChange={e => set('value', e.target.value)} style={S.input} /></div>
          <div style={{ flex: 1 }}><label style={S.label}>Etapa</label><select value={form.stage} onChange={e => set('stage', e.target.value)} style={S.select}>{stages.map(s => <option key={s.key} value={s.key} style={S.opt}>{s.label}</option>)}</select></div>
        </div>
        <div style={{ marginBottom: 18 }}>
          <label style={S.label}>Tags</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {TAGS_OPT.map(t => { const on = form.tags.includes(t); return (
              <label key={t} style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, cursor: 'pointer', padding: '4px 8px', borderRadius: 6, background: on ? '#7C3AED25' : C.bg, color: on ? '#A78BFA' : C.mut, border: `1px solid ${on ? '#7C3AED66' : C.bd}` }}>
                <input type="checkbox" checked={on} onChange={() => toggleTag(t)} style={{ accentColor: '#7C3AED', width: 12 }} />{t}
              </label>
            )})}
          </div>
        </div>
        <button onClick={() => { if (!form.name.trim()) return; onSave(form); onClose() }} style={{ ...S.btn('#7C3AED'), width: '100%' }}>Salvar</button>
      </div>
    </div>
  )
}

export function CRM() {
  const navigate = useNavigate()
  const { user, ownerUserId, isDemoMode, canAccess } = useAuth()
  const { stages, reload: reloadStages } = useStages()
  const [stagesOpen, setStagesOpen] = useState(false)
  const [navHov, setNavHov] = useState(false)
  const [contacts, setContacts] = useState([])
  const [contactsLoaded, setContactsLoaded] = useState(false)
  const [deals, setDeals] = useState([])         // negócios adicionais (tabela deals)
  const [products, setProducts] = useState([])   // para sugerir nome/valor do negócio
  const [companies, setCompanies] = useState([]) // sugestões no campo Empresa
  const [selected, setSelected] = useState(null)
  const [openInEdit, setOpenInEdit] = useState(false)
  const [editTick, setEditTick] = useState(0)
  const isMobile = useIsMobile()
  const [modal, setModal] = useState(false)
  const [search, setSearch] = useState('')
  const [filterTag, setFilterTag] = useState('')
  const [filterOwner, setFilterOwner] = useState('')
  const [members, setMembers] = useState([])
  const [dragOver, setDragOver] = useState(null)
  const [landedId, setLandedId] = useState(null) // card que acabou de mudar de etapa (animação de pouso)
  // Gráficos: preferência salva; sem preferência, abertos no computador e recolhidos no celular
  // (no celular a tela é do quadro).
  const [showInsights, setShowInsights] = useState(() => {
    try { const v = localStorage.getItem('rf.crm.insights'); if (v !== null) return v !== '0' } catch { /* sem storage */ }
    return typeof window === 'undefined' || window.innerWidth >= 768
  })
  const toggleInsights = () => setShowInsights(v => { try { localStorage.setItem('rf.crm.insights', v ? '0' : '1') } catch { /* sem storage */ } return !v })
  const [expanded, setExpanded] = useState({}) // coluna → mostrar todos os cards

  /* Membros da equipe (para atribuir responsável e filtrar). */
  useEffect(() => {
    if (isDemoMode || !ownerUserId) return
    ;(async () => {
      const { data } = await api.get('/clients/team-members', { params: { owner: ownerUserId } })
      setMembers(data || [])
    })()
  }, [ownerUserId, isDemoMode])

  /* Carrega contatos reais da tabela clients (no modo demo, usa o mock local). */
  useEffect(() => {
    let on = true
    ;(async () => {
      if (isDemoMode) { setContacts(initContacts.map((c, i) => ({ ...c, created_at: new Date(Date.now() - [0, 1, 2, 4, 6, 9, 12, 13][i % 8] * 86400000).toISOString() }))); setContactsLoaded(true); return }
      if (!ownerUserId) return
      try {
        const { data } = await api.get('/clients', { params: { owner: ownerUserId } })
        if (on) { setContacts((data || []).map(mapRow)); console.log(`[CRM] ${(data || []).length} contatos carregados`) }
      } catch (e) { console.warn('[CRM] erro ao carregar contatos:', e?.response?.data?.error ?? e?.message ?? e); if (on) setContacts([]) }
      if (on) setContactsLoaded(true)
    })()
    return () => { on = false }
  }, [ownerUserId, isDemoMode])

  /* Negócios adicionais, produtos e empresas. Sem a migração deals_companies.sql, fica tudo vazio. */
  useEffect(() => {
    if (isDemoMode || !ownerUserId) return
    let on = true
    ;(async () => {
      const [d, p, co] = await Promise.allSettled([
        api.get('/deals'),
        supabase.from('products').select('id, name, price').eq('user_id', ownerUserId).eq('active', true).order('price', { ascending: false }),
        api.get('/companies'),
      ])
      if (!on) return
      if (d.status === 'fulfilled') setDeals((d.value.data || []).map(mapDeal))
      if (p.status === 'fulfilled' && !p.value.error) setProducts(p.value.data || [])
      if (co.status === 'fulfilled') setCompanies(co.value.data || [])
    })()
    return () => { on = false }
  }, [ownerUserId, isDemoMode])

  // Vindo da busca global: /crm?abrir=<id> abre o contato; /crm?novo=1 abre o cadastro.
  useQueryAction('abrir', (id) => {
    const c = contacts.find(x => String(x.id) === id)
    if (c) { setOpenInEdit(false); setSelected(c) }
  }, contactsLoaded)
  useQueryAction('novo', () => setModal(true))

  const allTags = [...new Set(contacts.flatMap(c => c.tags))]
  const filtered = contacts.filter(c =>
    (c.name + c.company).toLowerCase().includes(search.toLowerCase()) &&
    (!filterTag || c.tags.includes(filterTag)) &&
    (!filterOwner || (filterOwner === '__none__' ? !c.assignedTo : c.assignedTo === filterOwner))
  )
  const filteredDeals = deals.filter(c =>
    (c.name + c.company + c.title).toLowerCase().includes(search.toLowerCase()) &&
    (!filterTag || c.tags.includes(filterTag)) &&
    (!filterOwner || (filterOwner === '__none__' ? !c.assignedTo : c.assignedTo === filterOwner))
  )
  const board = filteredDeals.length ? [...filtered, ...filteredDeals] : filtered

  /* Atribui responsável — otimista + persiste em clients.assigned_to. */
  const assignOwner = async (id, name) => {
    setContacts(p => p.map(c => c.id === id ? { ...c, assignedTo: name } : c))
    if (selected?.id === id) setSelected(p => ({ ...p, assignedTo: name }))
    if (isDemoMode) return
    try { await api.patch(`/clients/${id}`, { owner: ownerUserId, assigned_to: name || null }) }
    catch (e) { console.warn('[CRM] erro ao atribuir responsável:', e?.response?.data?.error ?? e?.message ?? e) }
  }

  /* Move etapa (drag/select) — atualização otimista + persiste em clients. */
  // Perdido/ganho: antes de mover, pergunta o motivo (sugerido pela conversa) ou o valor fechado.
  const [closing, setClosing] = useState(null) // { mode: 'lost'|'won', id, stage }
  const [historyKey, setHistoryKey] = useState(0)
  const moveContact = async (id, stage, extra = null) => {
    const deal = deals.find(d => d.id === id)
    if ((deal || contacts.find(c => c.id === id))?.stage === stage) return
    const kind = stageAt(stages, stage).kind
    if (!extra && (kind === 'lost' || kind === 'won')) { setClosing({ mode: kind, id, stage, isDeal: Boolean(deal) }); return }
    const local = { stage, ...(extra || {}), ...(kind === 'lost' ? {} : { lost_reason: null, lost_note: null }) }
    if (deal) {
      setDeals(p => p.map(d => d.id === id ? { ...d, ...local } : d))
      setLandedId(id); setTimeout(() => setLandedId(l => (l === id ? null : l)), 900)
      logger.log(user?.id, 'stage_changed', { category: 'crm', description: `Negócio "${deal.title}" (${deal.name}) movido para ${stageAt(stages, stage).label || stage}` })
      if (isDemoMode) return
      try { await api.patch(`/deals/${id}`, { stage, ...(extra || {}) }); setHistoryKey(k => k + 1) }
      catch (e) { console.warn('[CRM] erro ao mover negócio:', e?.response?.data?.error ?? e?.message ?? e) }
      return
    }
    setContacts(p => p.map(c => c.id === id ? { ...c, ...local } : c))
    setLandedId(id); setTimeout(() => setLandedId(l => (l === id ? null : l)), 900)
    if (selected?.id === id) setSelected(p => ({ ...p, ...local }))
    logger.log(user?.id, 'stage_changed', { category: 'crm', description: (contacts.find(c => c.id === id)?.name || 'Contato') + ' movido para ' + (stageAt(stages, stage).label || stage) })
    if (isDemoMode) return
    try { await api.patch(`/clients/${id}`, { owner: ownerUserId, stage, ...(extra || {}) }); setHistoryKey(k => k + 1) }
    catch (e) { console.warn('[CRM] erro ao mover contato:', e?.response?.data?.error ?? e?.message ?? e) }
  }

  // Negócios adicionais: criar (devolve a mensagem de erro ou null), editar e excluir.
  const createDeal = async (body) => {
    try {
      const { data } = await api.post('/deals', body)
      setDeals(p => [mapDeal(data), ...p]); setHistoryKey(k => k + 1)
      logger.log(user?.id, 'deal_created', { category: 'crm', description: `Negócio "${data.title}" criado` })
      return null
    } catch (e) { return e?.response?.data?.error || e?.message || 'Não foi possível criar o negócio.' }
  }
  const patchDeal = async (id, fields) => {
    setDeals(p => p.map(d => d.id === id ? { ...d, ...fields } : d))
    if (isDemoMode) return
    try { await api.patch(`/deals/${id}`, fields); setHistoryKey(k => k + 1) }
    catch (e) { console.warn('[CRM] erro ao salvar negócio:', e?.response?.data?.error ?? e?.message ?? e) }
  }
  const removeDeal = async (id) => {
    const before = deals
    setDeals(p => p.filter(d => d.id !== id))
    if (isDemoMode) return
    try { await api.delete(`/deals/${id}`); setHistoryKey(k => k + 1) }
    catch (e) { setDeals(before); alert('Erro ao excluir o negócio: ' + (e?.response?.data?.error ?? e?.message ?? e)) }
  }
  const dealActions = { onCreate: createDeal, onMove: (id, stage) => moveContact(id, stage), onPatch: patchDeal, onDelete: removeDeal }

  // Edição pontual (valor estimado/fechado, previsão de fechamento) pela ficha.
  const patchContact = async (id, fields) => {
    setContacts(p => p.map(c => c.id === id ? { ...c, ...fields } : c))
    if (selected?.id === id) setSelected(p => ({ ...p, ...fields }))
    if (isDemoMode) return
    try { await api.patch(`/clients/${id}`, { owner: ownerUserId, ...fields }); setHistoryKey(k => k + 1) }
    catch (e) { console.warn('[CRM] erro ao salvar:', e?.response?.data?.error ?? e?.message ?? e) }
  }

  /* Adiciona/remove tag de um contato — otimista + persiste + loga. */
  const toggleTag = async (id, tag) => {
    const cur = contacts.find(c => c.id === id)?.tags || []
    const has = cur.includes(tag)
    const tags = has ? cur.filter(t => t !== tag) : [...cur, tag]
    setContacts(p => p.map(c => c.id === id ? { ...c, tags } : c))
    if (selected?.id === id) setSelected(p => ({ ...p, tags }))
    const nm = contacts.find(c => c.id === id)?.name || 'contato'
    logger.log(user?.id, has ? 'tag_removed' : 'tag_added', { category: 'crm', description: `${has ? 'Tag removida' : 'Tag adicionada'} "${tag}" em ${nm}` })
    if (isDemoMode) return
    try { await api.patch(`/clients/${id}`, { owner: ownerUserId, tags }) }
    catch (e) { console.warn('[CRM] erro ao atualizar tags:', e?.response?.data?.error ?? e?.message ?? e) }
  }

  /* Edita dados do lead — otimista; volta ao anterior se o servidor recusar.
     Retorna a mensagem de erro (ou null) para o painel exibir. */
  const updateContact = async (id, fields) => {
    const before = contacts.find(c => c.id === id)
    setContacts(p => p.map(c => c.id === id ? { ...c, ...fields } : c))
    if (selected?.id === id) setSelected(p => ({ ...p, ...fields }))
    if (isDemoMode) return null
    try {
      const { data: saved } = await api.patch(`/clients/${id}`, {
        name: fields.name,
        company: fields.company || null,
        phone: fields.phone || null,
        email: fields.email || null,
        value: fields.value,
      })
      if (saved && 'company_id' in saved) {
        setContacts(p => p.map(c => c.id === id ? { ...c, company_id: saved.company_id || null } : c))
        if (selected?.id === id) setSelected(p => ({ ...p, company_id: saved.company_id || null }))
      }
      logger.log(user?.id, 'contact_updated', { category: 'crm', description: 'Lead editado: ' + fields.name })
      return null
    } catch (e) {
      setContacts(p => p.map(c => c.id === id ? before : c))
      if (selected?.id === id) setSelected(before)
      return 'Não foi possível salvar: ' + (e?.response?.data?.error ?? e?.message ?? 'erro desconhecido')
    }
  }

  /* Exclui contato — remove de clients + estado local + loga. */
  const deleteContact = async (contact) => {
    if (!window.confirm(`Excluir "${contact.name}" do pipeline?\n\nEsta ação não pode ser desfeita.`)) return
    setContacts(p => p.filter(c => c.id !== contact.id))
    setDeals(p => p.filter(d => d.clientId !== contact.id)) // negócios adicionais vão junto (cascata no banco)
    if (selected?.id === contact.id) setSelected(null)
    logger.log(user?.id, 'contact_deleted', { category: 'crm', description: 'Lead excluído: ' + contact.name })
    if (isDemoMode) return
    try {
      await api.delete(`/clients/${contact.id}`, { params: { owner: ownerUserId } })
      console.log('[CRM] Lead excluído:', contact.id)
    } catch (e) {
      console.warn('[CRM] erro ao excluir contato:', e?.response?.data?.error ?? e?.message ?? e)
      setContacts(p => [contact, ...p])
      alert('Erro ao excluir o lead: ' + (e?.response?.data?.error ?? e?.message ?? e))
    }
  }

  /* Cria contato — grava em clients para sincronizar com o Funil. */
  const [dupPrompt, setDupPrompt] = useState(null) // { duplicates, form }
  const addContact = async (form, allowDuplicate = false) => {
    const base = { name: form.name.trim(), phone: form.phone.trim() || null, email: form.email.trim() || null, company: form.company.trim() || null, value: Number(form.value) || 0, stage: form.stage, tags: form.tags }
    logger.log(user?.id, 'contact_created', { category: 'contacts', description: 'Contato criado: ' + base.name })
    if (isDemoMode) { setContacts(p => [{ ...base, id: String(Date.now()), lastMsg: 'Contato criado', time: 'agora' }, ...p]); return }
    try {
      const { data } = await api.post('/clients', { owner: ownerUserId, ...base, ...(allowDuplicate ? { allowDuplicate: true } : {}) })
      setContacts(p => [mapRow(data), ...p])
      setDupPrompt(null)
    } catch (e) {
      if (e?.response?.status === 409 && e.response.data?.duplicates) { setDupPrompt({ duplicates: e.response.data.duplicates, form }); return }
      const msg = e?.response?.data?.error ?? e?.message ?? String(e)
      console.warn('[CRM] erro ao criar contato:', msg)
      if (/column.*does not exist|undefined column/i.test(msg)) {
        alert('Erro ao salvar contato. Rode supabase/clients_crm.sql se ainda não rodou.')
      } else {
        alert('Erro ao salvar contato: ' + msg)
      }
    }
  }

  // ── Métricas do funil — fonte única (src/lib/metrics), mesmas regras do Dashboard/Funil ──
  // Calculadas sobre `filtered` (busca/tag/responsável) — os KPIs refletem a visão atual.
  // Funil = contatos + negócios adicionais; "entrada de leads" = só contatos.
  const m = computeSalesMetrics(board, stages)
  const losses = lossBreakdown(board, (d) => stageAt(stages, d.stage).kind === 'lost')
  const byStage = new Map(m.byStage.map(s => [s.key, s]))
  const stageSum = key => byStage.get(key)?.value ?? 0
  const trend = leadsPerDay(filtered, 14)
  const reach = stageReach(board, stages)
  const health = pipelineHealth(board, stages)
  const kpis = [
    { label: 'No funil', value: brl(m.pipeline), color: C.pur, hint: health.noValue ? `${m.open} em aberto · ${health.noValue} sem valor` : `${m.open} em aberto`, Icon: DollarSign },
    { label: 'Previsão ponderada', value: brl(m.weightedForecast), color: '#059669', hint: 'por probabilidade de etapa', Icon: Target },
    { label: 'Conversão', value: `${Math.round(m.convRate)}%`, color: '#2563EB', hint: `${m.won} ganhos / ${m.lost} perdidos`, Icon: Percent },
    { label: 'Negócios', value: String(m.total), color: '#D97706', hint: `${health.newToday} novos hoje`, Icon: Layers, spark: trend.map(t => t.count) },
  ]

  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', background: C.bg, color: C.tx, fontFamily: 'DM Sans,sans-serif' }}>
      <div style={{ minHeight: 56, background: C.card, borderBottom: `1px solid ${C.bd}`, display: 'flex', alignItems: 'center', flexWrap: 'wrap', padding: '8px 20px', gap: 10, flexShrink: 0 }}>
        <button onClick={() => navigate('/dashboard')} onMouseEnter={() => setNavHov(true)} onMouseLeave={() => setNavHov(false)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: navHov ? C.tx : C.mut, padding: '4px 8px', borderRadius: 6, display: 'inline-flex', alignItems: 'center' }}><ArrowLeft size={18} /></button>
        <span style={{ fontSize: 15, fontWeight: 800, color: C.tx, display: 'inline-flex', alignItems: 'center', gap: 8 }}><Target size={18} color={C.pur} /> CRM Pipeline</span>
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar contato ou empresa..." style={{ ...S.input, flex: 1, minWidth: 140, height: 34 }} />
        <select value={filterTag} onChange={e => setFilterTag(e.target.value)} style={{ ...S.select, width: 130, height: 34 }}>
          <option value="" style={S.opt}>Todas as tags</option>
          {allTags.map(t => <option key={t} value={t} style={S.opt}>{t}</option>)}
        </select>
        {members.length > 0 && (
          <select value={filterOwner} onChange={e => setFilterOwner(e.target.value)} style={{ ...S.select, width: 150, height: 34 }}>
            <option value="" style={S.opt}>Todos responsáveis</option>
            <option value="__none__" style={S.opt}>Sem responsável</option>
            {members.map(m => <option key={m.id} value={m.name} style={S.opt}>{m.name}</option>)}
          </select>
        )}
        <button onClick={() => setStagesOpen(true)} title="Editar etapas do funil"
          style={{ ...S.btn('transparent', C.tx), border: `1px solid ${C.bd}`, marginLeft: 'auto', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Layers size={15} /> Editar etapas
        </button>
        {(!canAccess || canAccess('/automation')) && (
          <button onClick={() => navigate('/automation?aba=gatilhos')} title="Ações automáticas quando um negócio muda de etapa"
            style={{ ...S.btn('transparent', C.tx), border: `1px solid ${C.bd}`, whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Zap size={15} /> Gatilhos
          </button>
        )}
        <button onClick={() => window.open('/crm/board', '_blank', 'noopener')} title="Abrir o pipeline ao vivo em outra aba (modo apresentação)"
          style={{ ...S.btn('transparent', C.tx), border: `1px solid ${C.bd}`, whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <MonitorPlay size={15} /> Painel ao vivo
        </button>
        <button onClick={() => setModal(true)} style={{ ...S.btn('#7C3AED'), whiteSpace: 'nowrap' }}>+ Novo Contato</button>
      </div>
      {isDemoMode && (
        <div style={{ margin: '12px 20px 0', padding: '10px 14px', background: '#EAB30810', border: '1px solid #EAB30844', borderRadius: 10, color: '#EAB308', fontSize: 13, flexShrink: 0 }}>
          Modo demo — os contatos abaixo são apenas exemplo. Crie uma conta para gerenciar seu CRM de verdade.
        </div>
      )}
      <div className="rf-cards" style={{ display: 'flex', gap: 10, padding: '12px 20px 0', flexShrink: 0, overflowX: 'auto' }}>
        {kpis.map(k => (
          <div key={k.label} className="rf-lift" style={{ position: 'relative', overflow: 'hidden', flex: '1 1 0', minWidth: 170, background: C.card, border: `1px solid ${k.color}40`, borderRadius: 14, padding: '10px 14px' }}>
            <span aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', background: `radial-gradient(ellipse at 0% 0%, ${k.color}24, transparent 60%)` }} />
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 7 }}>
              <span style={{ width: 24, height: 24, borderRadius: 8, display: 'grid', placeItems: 'center', background: k.color + '22', boxShadow: `0 0 12px ${k.color}44` }}><k.Icon size={13} color={k.color} /></span>
              <p style={{ margin: 0, fontSize: 11, color: C.mut }}>{k.label}</p>
              {k.spark && <span style={{ marginLeft: 'auto' }}><Sparkline values={k.spark} color={k.color} width={70} height={22} /></span>}
            </div>
            <p style={{ position: 'relative', margin: '5px 0 1px', fontSize: 21, fontWeight: 800, color: C.tx, fontVariantNumeric: 'tabular-nums' }}><CountUp value={k.value} /></p>
            <p style={{ position: 'relative', margin: 0, fontSize: 10.5, color: k.color, fontWeight: 600 }}>{k.hint}</p>
          </div>
        ))}
        <button type="button" onClick={toggleInsights} aria-expanded={showInsights} title={showInsights ? 'Esconder gráficos' : 'Mostrar gráficos'}
          style={{ flexShrink: 0, alignSelf: 'stretch', minWidth: 44, borderRadius: 14, border: `1px solid ${C.bd}`, background: showInsights ? 'rgba(124,58,237,0.14)' : C.card, color: showInsights ? '#A78BFA' : C.mut, cursor: 'pointer', display: 'grid', placeItems: 'center' }}>
          {showInsights ? <ChevronUp size={18} /> : <BarChart3 size={18} />}
        </button>
      </div>
      {showInsights && (
        <div className={isMobile ? 'rf-cards rf-swipe' : 'rf-cards'} style={isMobile
          ? { display: 'flex', gap: 10, padding: '10px 12px 2px', flexShrink: 0, overflowX: 'auto', scrollSnapType: 'x mandatory' }
          : { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))', gap: 10, padding: '10px 20px 0', flexShrink: 0 }}>
          <Panel title="Funil de alcance" icon={Filter} accent="#7C3AED"><FunnelBars steps={reach.steps} compact /></Panel>
          <Panel title="Distribuição por etapa" icon={PieChartIcon} accent="#22D3EE"><Donut data={m.byStage.map(s => ({ label: s.label, value: s.count, color: s.color }))} size={104} thickness={14} sub="negócios" /></Panel>
          <Panel title="Entrada de leads · 14 dias" icon={TrendingUp} accent="#FF6B35" right={<span style={{ fontSize: 12, fontWeight: 800 }}><CountUp value={trend.reduce((a, t) => a + t.count, 0)} /></span>}>
            <AreaTrend points={trend} id="crm" height={78} />
          </Panel>
          <Panel title="Saúde do funil" icon={HeartPulse} accent="#EF4444"><HealthList health={health} /></Panel>
          <Panel title="Motivos de perda" icon={XIcon} accent="#EF4444" right={<span style={{ fontSize: 12, fontWeight: 800 }}>{losses.reduce((a, l) => a + l.count, 0)}</span>}>
            {losses.length === 0 ? <p style={{ margin: 0, fontSize: 12, color: C.mut }}>Nenhum negócio perdido no filtro.</p> : (
              <div style={{ display: 'grid', gap: 6 }}>
                {losses.slice(0, 5).map(l => (
                  <div key={l.key} title={`${l.count} · R$ ${Math.round(l.value).toLocaleString('pt-BR')}`} style={{ fontSize: 11.5, color: C.tx }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}><span>{l.label}</span><b>{Math.round(l.share * 100)}%</b></div>
                    <div style={{ height: 5, borderRadius: 3, background: C.bd, overflow: 'hidden' }}><div style={{ width: `${Math.max(4, l.share * 100)}%`, height: '100%', background: l.color }} /></div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      )}
      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
        <div className="rf-stagger" style={{ flex: 1, display: 'flex', flexDirection: isMobile ? 'column' : 'row', gap: 12, padding: '16px 20px', overflowX: isMobile ? 'hidden' : 'auto', overflowY: isMobile ? 'auto' : 'visible', alignItems: isMobile ? 'stretch' : 'flex-start' }}>
          {stages.map((stage, si) => {
            const cols = board.filter(c => c.stage === stage.key)
            const over = dragOver === stage.key
            const share = board.length ? cols.length / board.length : 0
            // Coluna com muitos cards: mostra os primeiros e o resto sob demanda (rápido mesmo com milhares).
            const limit = expanded[stage.key] ? cols.length : CARDS_PER_COLUMN
            const shown = cols.slice(0, limit)
            return (
              <div key={stage.key}
                onDragOver={e => { e.preventDefault(); setDragOver(stage.key) }}
                onDragLeave={() => setDragOver(null)}
                onDrop={e => { const id = e.dataTransfer.getData('cid'); if (id) moveContact(id, stage.key); setDragOver(null) }}
                style={{ minWidth: isMobile ? 0 : 240, width: isMobile ? '100%' : undefined, flexShrink: 0 }}>
                <div style={{ marginBottom: 10, padding: '10px 12px', borderRadius: 14, background: `linear-gradient(135deg, ${stage.color}1c, transparent 70%), var(--card)`, border: `1px solid ${stage.color}33`, boxShadow: `inset 0 2px 0 ${stage.color}` }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <div style={{ width: 8, height: 8, borderRadius: '50%', background: stage.color, flexShrink: 0, boxShadow: `0 0 8px ${stage.color}` }} />
                    <span style={{ fontSize: 13, fontWeight: 700, color: C.tx, flex: 1 }}>{stage.label}</span>
                    <span key={cols.length} className="rf-check-pop" style={{ fontSize: 11, fontWeight: 700, color: stage.color, background: stage.color + '18', borderRadius: 10, padding: '1px 8px', display: 'inline-block' }}>{cols.length}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', margin: '4px 0 0 16px' }}>
                    <span style={{ fontSize: 11, fontWeight: 700, color: stageSum(stage.key) > 0 ? C.tx : C.mut, fontVariantNumeric: 'tabular-nums' }}><CountUp value={brl(stageSum(stage.key))} /></span>
                    <span style={{ fontSize: 10, color: C.mut }}>{Math.round(share * 100)}%</span>
                  </div>
                  <div style={{ height: 3, borderRadius: 99, background: 'var(--bg)', margin: '7px 0 0 16px', overflow: 'hidden' }}>
                    <div className="rf-bar-x" style={{ '--i': si, height: '100%', width: `${Math.max(share ? 3 : 0, share * 100)}%`, background: stage.color, borderRadius: 99, boxShadow: `0 0 6px ${stage.color}` }} />
                  </div>
                </div>
                <div className="rf-dropzone" style={{ minHeight: 60, borderRadius: 12, border: over ? `2px dashed ${stage.color}aa` : '2px dashed transparent', background: over ? stage.color + '12' : 'transparent', boxShadow: over ? `inset 0 0 24px ${stage.color}22` : 'none', padding: over ? 6 : 0 }}>
                  {cols.length === 0 && (
                    <div style={{ opacity: over ? 0 : 1, transition: 'opacity .2s' }}><EmptyColumn color={stage.color} /></div>
                  )}
                  {shown.map((c, ci) => (
                    <ContactCard key={c.id} contact={c} stages={stages} index={Math.min(ci, 10)} landed={landedId === c.id}
                      onClick={(item) => { setOpenInEdit(false); setSelected(item.isDeal ? (contacts.find(x => x.id === item.clientId) || null) : item) }}
                      onDragStart={(e, id) => e.dataTransfer.setData('cid', id)}
                      onEditClick={c.isDeal ? null : (item) => { setOpenInEdit(true); setEditTick(t => t + 1); setSelected(item) }}
                      onDelete={c.isDeal ? (item) => { if (window.confirm(`Excluir o negócio "${item.title}"? O histórico do cliente fica registrado.`)) removeDeal(item.id) } : deleteContact} />
                  ))}
                  {cols.length > CARDS_PER_COLUMN && (
                    <button type="button" onClick={() => setExpanded(x => ({ ...x, [stage.key]: !x[stage.key] }))} className="rf-press"
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 10, border: `1px dashed ${stage.color}66`, background: stage.color + '0d', color: stage.color, fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'DM Sans,sans-serif' }}>
                      {expanded[stage.key] ? 'Mostrar menos' : `Mostrar mais ${cols.length - CARDS_PER_COLUMN}`}
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
        {selected && <DetailPanel demo={isDemoMode} key={`${selected.id}:${editTick}`} onPatch={patchContact} historyKey={historyKey} deals={deals.filter(d => d.clientId === selected.id)} products={products} dealActions={dealActions} startEditing={openInEdit} contact={selected} onClose={() => setSelected(null)} onStageChange={moveContact} onToggleTag={toggleTag} onDelete={deleteContact} onAssign={assignOwner} onEdit={updateContact} members={members} stages={stages} userId={ownerUserId} mobile={isMobile} />}
      </div>
      {modal && <NewContactModal onSave={addContact} onClose={() => setModal(false)} stages={stages} />}
      <datalist id="rf-companies">{companies.map(co => <option key={co.id} value={co.name} />)}</datalist>
      {closing && (() => {
        const c = closing.isDeal ? deals.find(x => x.id === closing.id) : contacts.find(x => x.id === closing.id)
        if (!c) return null
        // Negócio adicional: motivo sugerido pela conversa do cliente; valor = o do negócio.
        const target = closing.isDeal ? { id: c.clientId, name: `${c.title} · ${c.name}`, value: c.value, won_value: c.won_value } : c
        return <StageCloseModal mode={closing.mode} contact={target} suggestClose={!closing.isDeal} stageLabel={stageAt(stages, closing.stage).label} demo={isDemoMode}
          onCancel={() => setClosing(null)}
          onConfirm={async (extra) => { const { id, stage } = closing; setClosing(null); await moveContact(id, stage, extra) }} />
      })()}
      {dupPrompt && <DuplicateModal duplicates={dupPrompt.duplicates} name={dupPrompt.form.name}
        onCancel={() => setDupPrompt(null)}
        onOpen={(d) => { setDupPrompt(null); setModal(false); const ex = contacts.find(c => c.id === d.id); if (ex) setSelected(ex) }}
        onCreateAnyway={async () => { await addContact(dupPrompt.form, true); setModal(false) }} />}
      {stagesOpen && <StageEditor stages={stages} ownerUserId={ownerUserId} isDemoMode={isDemoMode} onClose={() => setStagesOpen(false)} onSaved={reloadStages} />}
    </div>
  )
}
