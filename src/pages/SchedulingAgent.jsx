// Agente de Agendamento no WhatsApp (server/schedulingAgent, /api/scheduling-agent).
// Atende pelo WhatsApp (texto e áudio), consulta a agenda do CRM, oferece 2 horários, confirma,
// marca, manda a localização, chama a equipe nos casos sensíveis e lembra na véspera.
import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  CalendarClock, Plus, Trash2, Save, Loader2, Send, RotateCcw, CheckCircle2, XCircle, UserX, Check, MapPin, Bell, Wrench, Bot,
} from 'lucide-react'
import { Layout } from '@components/Layout/Layout'
import { Segmented } from '@components/motion'
import { useUndoToast } from '@components/UndoToast'
import api from '@services/api'
import { useAuth } from '@context/AuthContext'
import AgentTemplates from '@components/Agents/AgentTemplates'
import HandoffSettings from '@components/Agents/HandoffSettings'
import { GUIDE_PLACEHOLDER } from '@constants/agentTemplates'

const F = "'DM Sans', sans-serif"
const C = { card: 'var(--card)', bd: 'var(--border)', tx: 'var(--ink-1)', mut: 'var(--ink-3)', org: '#FF6B35', pur: '#7C3AED', green: '#22C55E', red: '#EF4444', yellow: '#EAB308', cyan: '#22D3EE' }
const DAYS = [['1', 'Segunda'], ['2', 'Terça'], ['3', 'Quarta'], ['4', 'Quinta'], ['5', 'Sexta'], ['6', 'Sábado'], ['0', 'Domingo']]
const KINDS = [['clinica', 'Clínica'], ['estetica', 'Estética'], ['odonto', 'Odontologia'], ['consultorio', 'Consultório'], ['salao', 'Salão / barbearia'], ['outro', 'Outro']]
const STATUS = {
  agendado: ['Agendado', C.cyan], confirmado: ['Confirmado', C.green], cancelado: ['Cancelado', '#94A3B8'], concluido: ['Concluído', C.pur], faltou: ['Faltou', C.red],
}
const TOOL_LABEL = {
  ver_horarios_livres: 'consultou a agenda', marcar_horario: 'marcou o horário', enviar_localizacao: 'enviou a localização',
  meus_agendamentos: 'listou os horários da cliente', confirmar_presenca: 'confirmou a presença', chamar_atendente: 'chamou a equipe', avisar_equipe: 'avisou a equipe (momento de venda)',
}
const errMsg = (e, fb) => e?.response?.data?.error || fb
const inputStyle = { width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: 10, border: `1px solid ${C.bd}`, background: 'var(--bg)', color: C.tx, fontFamily: F, fontSize: 13.5 }
const label = { fontSize: 12, fontWeight: 700, color: C.mut, display: 'block', marginBottom: 4 }

const brDate = (d, t) => {
  const [, m, dd] = String(d).split('-')
  const wd = new Date(`${d}T12:00:00Z`).toLocaleDateString('pt-BR', { weekday: 'short', timeZone: 'UTC' }).replace('.', '')
  return `${wd} ${dd}/${m}${t ? ` · ${t}` : ''}`
}

// ── Demo ──────────────────────────────────────────────────────────────────────
const DEMO = {
  config: {
    enabled: true, business_name: 'Clínica Bella', assistant_name: 'Ana', business_kind: 'estetica',
    services: [{ name: 'Limpeza de pele', duration: 60, price: 'R$ 180', notes: '' }, { name: 'Peeling químico', duration: 45, price: 'R$ 250', notes: 'avaliação antes' }, { name: 'Drenagem linfática', duration: 50, price: 'R$ 150', notes: '' }],
    hours: { 1: ['09:00', '19:00'], 2: ['09:00', '19:00'], 3: ['09:00', '19:00'], 4: ['09:00', '19:00'], 5: ['09:00', '19:00'], 6: ['09:00', '13:00'] },
    closed_dates: ['2026-12-25'], buffer_min: 15, step_min: 30, min_notice_hours: 2, days_ahead: 30,
    address: 'Rua das Flores, 100 — Centro', maps_url: 'https://maps.google.com', extra_info: 'Aceitamos Pix e cartão em até 3x. Estacionamento conveniado ao lado.',
    handoff_extra: '', reminder_enabled: true, reminder_hour: 10, reminder_text: '', max_replies: 40,
  },
  upcoming: [
    { id: 'd1', date: '2026-12-15', time: '10:00', service: 'Limpeza de pele', client_name: 'Maria Souza', contact_phone: '5511988887777', status: 'confirmado', source: 'agente', reminder_sent_at: '2026-12-14T13:00:00Z' },
    { id: 'd2', date: '2026-12-16', time: '15:30', service: 'Peeling químico', client_name: 'Joana Lima', contact_phone: '5511977776666', status: 'agendado', source: 'agente' },
  ],
  stats: { booked_7d: 12 },
}

// ── Peças ─────────────────────────────────────────────────────────────────────
function Card({ children, style, glow }) {
  return <section style={{ background: C.card, border: `1px solid ${glow ? `${glow}66` : C.bd}`, borderRadius: 16, padding: 16, boxShadow: glow ? `0 0 0 1px ${glow}22` : 'none', ...style }}>{children}</section>
}
function Title({ icon: Icon, children, hint }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 7 }}>{Icon && <Icon size={15} color={C.org} />}{children}</h3>
      {hint && <p style={{ margin: '3px 0 0', fontSize: 12, color: C.mut }}>{hint}</p>}
    </div>
  )
}
function Btn({ children, primary, danger, ...p }) {
  const bg = primary ? C.org : danger ? `${C.red}18` : 'var(--bg)'
  return (
    <button type="button" {...p} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 10, border: primary ? 'none' : `1px solid ${C.bd}`, background: bg, color: primary ? '#fff' : danger ? C.red : C.tx, fontFamily: F, fontSize: 13, fontWeight: 700, cursor: p.disabled ? 'default' : 'pointer', opacity: p.disabled ? 0.6 : 1, ...p.style }}>
      {children}
    </button>
  )
}
function Switch({ on, onChange, label: l }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={l} onClick={() => onChange(!on)}
      style={{ width: 46, height: 26, borderRadius: 99, border: 'none', background: on ? C.green : 'var(--border)', position: 'relative', cursor: 'pointer', flexShrink: 0 }}>
      <span style={{ position: 'absolute', top: 3, left: on ? 23 : 3, width: 20, height: 20, borderRadius: 99, background: '#fff', transition: 'left .2s' }} />
    </button>
  )
}
const Field = ({ l, children, style }) => <label style={{ display: 'block', ...style }}><span style={label}>{l}</span>{children}</label>

// ── Configuração ──────────────────────────────────────────────────────────────
function ConfigForm({ cfg, setCfg, onSave, saving, defaultReminder }) {
  const set = (patch) => setCfg(c => ({ ...c, ...patch }))
  const setService = (i, patch) => set({ services: cfg.services.map((s, j) => (j === i ? { ...s, ...patch } : s)) })
  const setDay = (w, idx, v) => {
    const h = { ...(cfg.hours || {}) }
    h[w] = [...(h[w] || ['09:00', '18:00'])]; h[w][idx] = v
    set({ hours: h })
  }
  const toggleDay = (w, open) => { const h = { ...(cfg.hours || {}) }; if (open) h[w] = ['09:00', '18:00']; else delete h[w]; set({ hours: h }) }

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <AgentTemplates target="whatsapp" cfg={cfg} onApply={set} />
      <Card>
        <Title icon={Bot} hint="Como o agente se apresenta no WhatsApp.">Negócio</Title>
        <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
          <Field l="Nome do negócio"><input style={inputStyle} value={cfg.business_name} onChange={e => set({ business_name: e.target.value })} placeholder="Clínica Bella" /></Field>
          <Field l="Nome da recepcionista virtual"><input style={inputStyle} value={cfg.assistant_name} onChange={e => set({ assistant_name: e.target.value })} placeholder="Ana" /></Field>
          <Field l="Tipo de negócio">
            <select style={inputStyle} value={cfg.business_kind} onChange={e => set({ business_kind: e.target.value })}>
              {KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
        </div>
      </Card>

      <Card>
        <Title icon={CalendarClock} hint="A duração define quanto tempo cada horário ocupa na agenda. O agente só oferece o que está aqui.">Serviços</Title>
        <div style={{ display: 'grid', gap: 8 }}>
          {cfg.services.map((s, i) => (
            <div key={i} style={{ display: 'grid', gap: 8, gridTemplateColumns: 'minmax(160px, 2fr) 90px minmax(90px, 1fr) minmax(120px, 2fr) auto', alignItems: 'end' }}>
              <Field l={i === 0 ? 'Serviço' : ' '}><input style={inputStyle} value={s.name} onChange={e => setService(i, { name: e.target.value })} placeholder="Limpeza de pele" aria-label={`Nome do serviço ${i + 1}`} /></Field>
              <Field l={i === 0 ? 'Minutos' : ' '}><input style={inputStyle} type="number" min={5} max={600} value={s.duration} onChange={e => setService(i, { duration: e.target.value })} aria-label={`Duração do serviço ${i + 1}`} /></Field>
              <Field l={i === 0 ? 'Preço' : ' '}><input style={inputStyle} value={s.price} onChange={e => setService(i, { price: e.target.value })} placeholder="R$ 180" aria-label={`Preço do serviço ${i + 1}`} /></Field>
              <Field l={i === 0 ? 'Observação' : ' '}><input style={inputStyle} value={s.notes} onChange={e => setService(i, { notes: e.target.value })} placeholder="opcional" aria-label={`Observação do serviço ${i + 1}`} /></Field>
              <Btn danger onClick={() => set({ services: cfg.services.filter((_, j) => j !== i) })} aria-label={`Remover serviço ${i + 1}`}><Trash2 size={14} /></Btn>
            </div>
          ))}
          <div><Btn onClick={() => set({ services: [...cfg.services, { name: '', duration: 60, price: '', notes: '' }] })}><Plus size={14} /> Adicionar serviço</Btn></div>
        </div>
      </Card>

      <Card>
        <Title icon={CalendarClock} hint="Horário de Brasília. Os compromissos que você marcar na Agenda do CRM também contam como ocupados.">Funcionamento e regras da agenda</Title>
        <div style={{ display: 'grid', gap: 6, marginBottom: 12 }}>
          {DAYS.map(([w, name]) => {
            const h = cfg.hours?.[w]
            return (
              <div key={w} style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <label style={{ width: 110, display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600 }}>
                  <input type="checkbox" checked={!!h} onChange={e => toggleDay(w, e.target.checked)} /> {name}
                </label>
                {h ? (
                  <>
                    <input type="time" style={{ ...inputStyle, width: 120 }} value={h[0]} onChange={e => setDay(w, 0, e.target.value)} aria-label={`${name}: abre`} />
                    <span style={{ color: C.mut, fontSize: 12 }}>às</span>
                    <input type="time" style={{ ...inputStyle, width: 120 }} value={h[1]} onChange={e => setDay(w, 1, e.target.value)} aria-label={`${name}: fecha`} />
                  </>
                ) : <span style={{ fontSize: 12, color: C.mut }}>fechado</span>}
              </div>
            )
          })}
        </div>
        <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
          <Field l="Intervalo entre atendimentos (min)"><input style={inputStyle} type="number" min={0} value={cfg.buffer_min} onChange={e => set({ buffer_min: e.target.value })} /></Field>
          <Field l="Horários começam a cada (min)"><input style={inputStyle} type="number" min={5} value={cfg.step_min} onChange={e => set({ step_min: e.target.value })} /></Field>
          <Field l="Antecedência mínima (horas)"><input style={inputStyle} type="number" min={0} value={cfg.min_notice_hours} onChange={e => set({ min_notice_hours: e.target.value })} /></Field>
          <Field l="Agenda aberta até (dias à frente)"><input style={inputStyle} type="number" min={1} value={cfg.days_ahead} onChange={e => set({ days_ahead: e.target.value })} /></Field>
        </div>
        <Field l="Dias fechados (feriados e folgas, AAAA-MM-DD separados por vírgula)" style={{ marginTop: 10 }}>
          <input style={inputStyle} value={(cfg.closed_dates || []).join(', ')} onChange={e => set({ closed_dates: e.target.value.split(/[,\s]+/).filter(Boolean) })} placeholder="2026-12-25, 2027-01-01" />
        </Field>
      </Card>

      <Card>
        <Title icon={MapPin} hint="Enviados logo depois de marcar. Para o link: abra o Google Maps, busque o endereço e toque em Compartilhar.">Localização e informações</Title>
        <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
          <Field l="Endereço"><input style={inputStyle} value={cfg.address} onChange={e => set({ address: e.target.value })} placeholder="Rua das Flores, 100 — Centro" /></Field>
          <Field l="Link do mapa"><input style={inputStyle} value={cfg.maps_url} onChange={e => set({ maps_url: e.target.value })} placeholder="https://maps.app.goo.gl/…" /></Field>
        </div>
        <Field l="Sobre a empresa e informações que o agente pode passar (o que faz, para quem, diferenciais, pagamento…)" style={{ marginTop: 10 }}>
          <textarea style={{ ...inputStyle, minHeight: 150, resize: 'vertical' }} value={cfg.extra_info} onChange={e => set({ extra_info: e.target.value })} placeholder={GUIDE_PLACEHOLDER} />
        </Field>
        <Field l="Assuntos a mais que vão direto para a equipe (além de saúde, preço fora da lista, remarcar/cancelar e reclamação)" style={{ marginTop: 10 }}>
          <textarea style={{ ...inputStyle, minHeight: 50, resize: 'vertical' }} value={cfg.handoff_extra} onChange={e => set({ handoff_extra: e.target.value })} placeholder="ex.: convênio, orçamento de pacote" />
        </Field>
      </Card>

      <Card>
        <Title icon={Bell} hint="Vai para quem marcou pelo WhatsApp. Se a pessoa responder confirmando, o agente marca a presença como confirmada.">Lembrete na véspera</Title>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 10 }}>
          <Switch label="Lembrete ligado" on={cfg.reminder_enabled} onChange={v => set({ reminder_enabled: v })} />
          <span style={{ fontSize: 13, fontWeight: 600 }}>{cfg.reminder_enabled ? 'Enviar lembrete' : 'Sem lembrete'}</span>
          {cfg.reminder_enabled && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
              a partir das
              <select style={{ ...inputStyle, width: 90 }} value={cfg.reminder_hour} onChange={e => set({ reminder_hour: Number(e.target.value) })} aria-label="Hora do lembrete">
                {Array.from({ length: 16 }, (_, i) => i + 6).map(h => <option key={h} value={h}>{h}h</option>)}
              </select>
            </label>
          )}
        </div>
        {cfg.reminder_enabled && (
          <Field l="Texto (use {nome}, {servico}, {data}, {hora}, {empresa}; vazio = texto padrão)">
            <textarea style={{ ...inputStyle, minHeight: 70, resize: 'vertical' }} value={cfg.reminder_text} onChange={e => set({ reminder_text: e.target.value })} placeholder={defaultReminder} />
          </Field>
        )}
      </Card>

      <div style={{ position: 'sticky', bottom: 12, display: 'flex', justifyContent: 'flex-end' }}>
        <Btn primary onClick={onSave} disabled={saving}>{saving ? <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <Save size={14} />} Salvar configuração</Btn>
      </div>
    </div>
  )
}

// ── Teste ─────────────────────────────────────────────────────────────────────
function TestChat({ isDemoMode, showToast }) {
  const [msgs, setMsgs] = useState([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const end = useRef(null)
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'nearest' }) }, [msgs])

  const send = async () => {
    const t = text.trim()
    if (!t || busy) return
    setText('')
    setMsgs(m => [...m, { from: 'cliente', text: t }])
    if (isDemoMode) { setMsgs(m => [...m, { from: 'agente', text: 'Oi! Tenho terça às 10:00 ou quarta às 15:00 para limpeza de pele. Qual fica melhor? (modo demo)' }]); return }
    setBusy(true)
    try {
      const { data } = await api.post('/scheduling-agent/test', { text: t })
      setMsgs(m => [
        ...m,
        ...(data.actions?.length ? [{ from: 'sistema', text: data.actions.map(a => TOOL_LABEL[a.tool] || a.tool).join(' · ') }] : []),
        ...data.replies.map(r => ({ from: 'agente', text: r })),
      ])
    } catch (e) { showToast(errMsg(e, 'O teste falhou.')) } finally { setBusy(false) }
  }
  const reset = async () => {
    setMsgs([])
    if (!isDemoMode) { try { await api.delete('/scheduling-agent/test') } catch { /* segue */ } }
  }

  return (
    <Card>
      <Title icon={Bot} hint="Converse como se fosse uma cliente. Nada vai para o WhatsApp; os horários marcados aqui aparecem como [Teste] e somem ao recomeçar.">Testar o agente</Title>
      <div style={{ height: 360, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, padding: 10, borderRadius: 12, background: 'var(--bg)', border: `1px solid ${C.bd}` }} aria-live="polite">
        {!msgs.length && <p style={{ margin: 'auto', fontSize: 13, color: C.mut, textAlign: 'center' }}>Comece com algo como "oi, queria marcar uma limpeza de pele"</p>}
        {msgs.map((m, i) => m.from === 'sistema' ? (
          <p key={i} style={{ margin: 0, alignSelf: 'center', fontSize: 11.5, color: C.mut, display: 'flex', alignItems: 'center', gap: 5 }}><Wrench size={11} /> {m.text}</p>
        ) : (
          <div key={i} style={{ alignSelf: m.from === 'cliente' ? 'flex-end' : 'flex-start', maxWidth: '78%', padding: '8px 12px', borderRadius: 14, whiteSpace: 'pre-wrap', fontSize: 13.5, lineHeight: 1.45, background: m.from === 'cliente' ? `${C.green}22` : C.card, border: `1px solid ${C.bd}` }}>{m.text}</div>
        ))}
        {busy && <Loader2 size={16} style={{ animation: 'spin 1s linear infinite', color: C.mut }} aria-label="Agente pensando" />}
        <div ref={end} />
      </div>
      <form onSubmit={e => { e.preventDefault(); send() }} style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <input style={inputStyle} value={text} onChange={e => setText(e.target.value)} placeholder="Escreva como cliente…" aria-label="Mensagem de teste" />
        <Btn primary type="submit" disabled={busy || !text.trim()}><Send size={14} /> Enviar</Btn>
        <Btn onClick={reset} title="Apaga a conversa e os horários de teste"><RotateCcw size={14} /> Recomeçar</Btn>
      </form>
    </Card>
  )
}

// ── Agenda ────────────────────────────────────────────────────────────────────
function Upcoming({ list, onStatus }) {
  if (!list.length) return <Card><p style={{ margin: 0, fontSize: 13, color: C.mut }}>Nenhum horário marcado pelo agente ainda.</p></Card>
  return (
    <Card style={{ padding: 0, overflow: 'hidden' }}>
      {list.map((m, i) => {
        const [lbl, color] = STATUS[m.status] || STATUS.agendado
        return (
          <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderTop: i ? `1px solid ${C.bd}` : 'none', flexWrap: 'wrap' }}>
            <div style={{ minWidth: 110, fontWeight: 800, fontSize: 13.5 }}>{brDate(m.date, m.time)}</div>
            <div style={{ flex: 1, minWidth: 160 }}>
              <p style={{ margin: 0, fontSize: 13.5, fontWeight: 700 }}>{m.client_name || 'Cliente'}{m.source === 'teste' ? ' · teste' : ''}</p>
              <p style={{ margin: '2px 0 0', fontSize: 12, color: C.mut }}>{m.service || m.title}{m.contact_phone ? ` · +${m.contact_phone}` : ''}{m.reminder_sent_at ? ' · lembrete enviado' : ''}</p>
            </div>
            <span style={{ fontSize: 11.5, fontWeight: 800, color, background: `${color}1f`, padding: '3px 9px', borderRadius: 99 }}>{lbl}</span>
            <div style={{ display: 'flex', gap: 6 }}>
              {m.status !== 'confirmado' && <Btn onClick={() => onStatus(m, 'confirmado')} title="Confirmar presença" aria-label={`Confirmar ${m.client_name}`}><Check size={13} /></Btn>}
              <Btn onClick={() => onStatus(m, 'concluido')} title="Atendido" aria-label={`Marcar ${m.client_name} como atendida`}><CheckCircle2 size={13} /></Btn>
              <Btn onClick={() => onStatus(m, 'faltou')} title="Faltou" aria-label={`Marcar falta de ${m.client_name}`}><UserX size={13} /></Btn>
              <Btn danger onClick={() => onStatus(m, 'cancelado')} title="Cancelar" aria-label={`Cancelar horário de ${m.client_name}`}><XCircle size={13} /></Btn>
            </div>
          </div>
        )
      })}
    </Card>
  )
}

// ── Página ────────────────────────────────────────────────────────────────────
export function SchedulingAgent() {
  const { isDemoMode } = useAuth()
  const { toastEl, showToast } = useUndoToast()
  const [data, setData] = useState(null)
  const [cfg, setCfg] = useState(null)
  const [missing, setMissing] = useState(false)
  const [tab, setTab] = useState('config')
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    if (isDemoMode) { setData(DEMO); setCfg(DEMO.config); return }
    try {
      const { data: d } = await api.get('/scheduling-agent')
      setData(d); setCfg(d.config); setMissing(false)
    } catch (e) {
      if (e?.response?.data?.missingMigration) setMissing(true)
      else showToast(errMsg(e, 'Erro ao carregar o agente.'))
    }
  }, [isDemoMode, showToast])
  useEffect(() => { load() }, [load])

  const save = async (patch = {}, ok = 'Configuração salva.') => {
    const next = { ...cfg, ...patch }
    if (isDemoMode) { setCfg(next); showToast(`${ok} (modo demo)`); return }
    setSaving(true)
    try {
      const { data: d } = await api.put('/scheduling-agent', next)
      setCfg(d.config); setData(x => ({ ...x, config: d.config })); showToast(ok)
    } catch (e) { showToast(errMsg(e, 'Erro ao salvar.')) } finally { setSaving(false) }
  }
  const setStatus = async (m, status) => {
    if (isDemoMode) { setData(d => ({ ...d, upcoming: d.upcoming.map(x => (x.id === m.id ? { ...x, status } : x)) })); return }
    try {
      await api.patch(`/scheduling-agent/appointments/${m.id}`, { status })
      setData(d => ({ ...d, upcoming: d.upcoming.map(x => (x.id === m.id ? { ...x, status } : x)) }))
      showToast(`${m.client_name || 'Horário'}: ${STATUS[status][0].toLowerCase()}.`)
    } catch (e) { showToast(errMsg(e, 'Erro ao atualizar.')) }
  }

  const header = 'Atende no WhatsApp, marca na agenda do CRM, manda a localização e lembra na véspera'
  if (missing) {
    return (
      <Layout title="Agente de Agendamento" subtitle={header}>
        <Card glow={C.yellow} style={{ fontFamily: F, color: C.tx }}>
          <p style={{ margin: 0, fontWeight: 800 }}>Falta preparar o banco</p>
          <p style={{ margin: '6px 0 0', fontSize: 13, color: C.mut }}>Rode o arquivo <code>supabase/scheduling_agent.sql</code> no Supabase (SQL Editor) e recarregue esta página.</p>
        </Card>
      </Layout>
    )
  }
  if (!cfg) {
    return <Layout title="Agente de Agendamento" subtitle={header}><Loader2 size={18} style={{ animation: 'spin 1s linear infinite' }} aria-label="Carregando" /></Layout>
  }

  const upcoming = data?.upcoming || []
  const nextUp = upcoming.filter(m => m.source === 'agente' && !['cancelado', 'concluido', 'faltou'].includes(m.status))
  return (
    <Layout title="Agente de Agendamento" subtitle={header}>
      <div style={{ display: 'grid', gap: 14, fontFamily: F, color: C.tx }}>
        <Card glow={cfg.enabled ? C.green : null} style={{ padding: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
            <Switch label="Agente ligado" on={!!cfg.enabled} onChange={(v) => save({ enabled: v }, v ? 'Agente ligado: ele responde as próximas mensagens do WhatsApp.' : 'Agente desligado.')} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <p style={{ margin: 0, fontSize: 14, fontWeight: 800 }}>{cfg.enabled ? `${cfg.assistant_name} está atendendo no WhatsApp` : 'Agente desligado'}</p>
              <p style={{ margin: '2px 0 0', fontSize: 12, color: C.mut }}>
                {cfg.enabled
                  ? 'Responde texto e áudio, junta mensagens seguidas e passa para a equipe quando precisa. Conversas que você assumir no Chat ficam com você.'
                  : 'Configure os serviços e o horário, teste na aba Testar e depois ligue.'}
              </p>
            </div>
            <div style={{ display: 'flex', gap: 18 }}>
              <div><p style={{ margin: 0, fontSize: 22, fontWeight: 900 }}>{data?.stats?.booked_7d ?? 0}</p><p style={{ margin: 0, fontSize: 11.5, color: C.mut }}>marcados em 7 dias</p></div>
              <div><p style={{ margin: 0, fontSize: 22, fontWeight: 900 }}>{nextUp.length}</p><p style={{ margin: 0, fontSize: 11.5, color: C.mut }}>próximos horários</p></div>
            </div>
          </div>
        </Card>

        <Segmented label="Seções do agente de agendamento" accent={C.org} value={tab} onChange={setTab}
          options={[['config', 'Configurar'], ['test', 'Testar'], ['agenda', `Agenda (${upcoming.length})`]]} />

        {tab === 'config' && <div style={{ marginBottom: 14 }}><HandoffSettings isDemoMode={isDemoMode} showToast={(m) => showToast(m)} /></div>}
        {tab === 'config' && <ConfigForm cfg={cfg} setCfg={setCfg} onSave={() => save()} saving={saving} defaultReminder={data?.defaultReminder || ''} />}
        {tab === 'test' && <TestChat isDemoMode={isDemoMode} showToast={showToast} />}
        {tab === 'agenda' && <Upcoming list={upcoming} onStatus={setStatus} />}
      </div>
      {toastEl}
    </Layout>
  )
}

export default SchedulingAgent
