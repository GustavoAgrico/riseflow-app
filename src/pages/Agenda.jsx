import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '@context/AuthContext'
import { useApp } from '@context/AppContext'
import { Layout } from '@components/Layout/Layout'
import { ChevronLeft, ChevronRight, Calendar, Clock, CheckSquare, FileText, MessageSquare, Download, Link2, Bell, BellOff, Copy, Check, RefreshCw, ExternalLink, Plus, Video, MapPin, X, Search, UserPlus, Trash2, Undo2, CalendarClock, Lock } from 'lucide-react'
import { SkeletonCards } from '@components/ui/Skeleton'
import { downloadICS } from '@utils/icalUtils'
import { usePushNotifications } from '@hooks/usePushNotifications'
import api, { API_ORIGIN } from '@services/api'
import { useQueryAction } from '@hooks/useQueryAction'
import { useIsMobile } from '@hooks/useIsMobile'
import { WeekView } from '@components/Agenda/WeekView'
import { GoogleCalendarCard } from '@components/Agenda/GoogleCalendarCard'
import { weekDays, weekLabel, addDays, fromKey, canMove, moveResult, moveRequest, applyMove, sameSlot, movedText, LOCK_REASON } from '@lib/agendaGrid'

const C = { bg: 'var(--bg)', card: 'var(--card)', bd: 'var(--border)', tx: 'var(--ink-1)', mut: 'var(--ink-4)', pur: '#7C3AED', org: '#FF6B35' }

const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

const pad = n => String(n).padStart(2, '0')
const dkey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const isToday = d => dkey(d) === dkey(new Date())

const TYPE_COLORS = {
  schedule: { bg: '#3B82F6', label: 'Agendamento', icon: MessageSquare },
  task: { bg: '#22C55E', label: 'Tarefa', icon: CheckSquare },
  proposal: { bg: '#7C3AED', label: 'Proposta', icon: FileText },
  meeting: { bg: '#F59E0B', label: 'Reunião', icon: Video },
}

const btnStyle = { display: 'flex', alignItems: 'center', gap: 5, padding: '7px 12px', borderRadius: 8, border: `1px solid var(--border)`, background: 'transparent', color: 'var(--ink-1)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }
const inputStyle = { width: '100%', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 12px', color: 'var(--ink-1)', fontSize: 13, outline: 'none', fontFamily: 'inherit' }

const DEMO_EVENTS = (() => {
  const today = new Date()
  const d = (off) => { const x = new Date(today); x.setDate(x.getDate() + off); return dkey(x) }
  return [
    { id: 's1', type: 'schedule', title: 'Mensagem para Ana', date: d(0), time: '09:00' },
    { id: 't2', type: 'task', title: 'Follow-up Carlos', date: d(0), time: '14:00' },
    { id: 'p3', type: 'proposal', title: 'Proposta website', date: d(1), time: null },
    { id: 'm4', type: 'meeting', title: 'Reunião com Marina', date: d(0), time: '10:00', duration: 60, location: 'Google Meet' },
    { id: 's5', type: 'schedule', title: 'Lembrete pagamento', date: d(3), time: '10:30' },
    { id: 't6', type: 'task', title: 'Ligar para Marina', date: d(-1), time: '16:00' },
    { id: 'm7', type: 'meeting', title: 'Apresentação de proposta', date: d(2), time: '15:00', duration: 90, location: 'Escritório' },
    { id: 't8', type: 'task', title: 'Relatório mensal', date: d(7), time: '15:00' },
  ]
})()

const MiniClientPicker = ({ clients, value, onChange, onNewClient }) => {
  const [query, setQuery] = useState(value || '')
  const [open, setOpen] = useState(false)
  const ref = useRef(null)

  useEffect(() => { setQuery(value || '') }, [value])
  useEffect(() => {
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const filtered = clients.filter(c => c.name.toLowerCase().includes(query.toLowerCase()) || (c.phone || '').includes(query)).slice(0, 6)

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <div style={{ position: 'relative' }}>
        <Search size={12} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: C.mut, pointerEvents: 'none' }} />
        <input style={{ ...inputStyle, paddingLeft: 28, fontSize: 12 }} value={query}
          onChange={e => { setQuery(e.target.value); onChange({ client_name: e.target.value, client_id: null }); setOpen(true) }}
          onFocus={() => setOpen(true)} placeholder="Buscar cliente..." />
      </div>
      {open && query.length > 0 && (
        <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 50, marginTop: 2, background: C.card, border: `1px solid ${C.bd}`, borderRadius: 8, boxShadow: '0 6px 18px rgba(0,0,0,0.3)', maxHeight: 160, overflowY: 'auto' }}>
          {filtered.map(c => (
            <div key={c.id} onClick={() => { onChange({ client_name: c.name, client_id: c.id }); setQuery(c.name); setOpen(false) }}
              style={{ padding: '6px 10px', cursor: 'pointer', fontSize: 12, borderBottom: `1px solid ${C.bd}` }}
              onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,107,53,0.08)'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
              <span style={{ fontWeight: 600 }}>{c.name}</span>
              {c.phone && <span style={{ marginLeft: 6, fontSize: 10, color: C.mut }}>{c.phone}</span>}
            </div>
          ))}
          {filtered.length === 0 && query.trim() && (
            <div onClick={() => { onNewClient(query.trim()); setOpen(false) }}
              style={{ padding: '8px 10px', cursor: 'pointer', fontSize: 12, color: C.org, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}
              onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,107,53,0.08)'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
              <UserPlus size={12} /> Cadastrar "{query.trim()}"
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export const Agenda = () => {
  const mobile = useIsMobile()
  const { ownerUserId, isDemoMode } = useAuth()
  const { addNotification } = useApp()
  const notify = (title, message) => addNotification('system', title, message)
  const [events, setEvents] = useState([])
  const [clients, setClients] = useState([])
  const [loading, setLoading] = useState(true)
  const [month, setMonth] = useState(() => new Date().getMonth())
  const [year, setYear] = useState(() => new Date().getFullYear())
  const [selectedDay, setSelectedDay] = useState(null)
  const [showSyncPanel, setShowSyncPanel] = useState(() => new URLSearchParams(window.location.search).get('sync') === '1')
  const [showMeetingForm, setShowMeetingForm] = useState(false)
  const [meetingForm, setMeetingForm] = useState({ title: '', date: '', time: '', duration: '60', client_name: '', client_id: null, location: '', description: '' })
  const [saving, setSaving] = useState(false)
  const [meetingError, setMeetingError] = useState(null)
  const [calToken, setCalToken] = useState(null)
  const [copied, setCopied] = useState(false)
  const [tokenLoading, setTokenLoading] = useState(false)
  const push = usePushNotifications()
  // Visão: mês (padrão) ou semana (?visao=semana). Na semana, a âncora é qualquer dia dela.
  const [params, setParams] = useSearchParams()
  const view = params.get('visao') === 'semana' ? 'semana' : 'mes'
  const setView = (v) => setParams(prev => { const n = new URLSearchParams(prev); if (v === 'mes') n.delete('visao'); else n.set('visao', v); return n }, { replace: true })
  const [anchor, setAnchor] = useState(() => new Date())
  const week = useMemo(() => weekDays(anchor), [anchor])
  const [dragId, setDragId] = useState(null)
  const [moveNote, setMoveNote] = useState(null) // { text, undo?, error? }
  const [reschedule, setReschedule] = useState(null) // { id, date, time } — remarcar pelo painel (celular/teclado)

  const fetchEvents = useCallback(async () => {
    if (isDemoMode) { setEvents(DEMO_EVENTS); setLoading(false); return }
    if (!ownerUserId) return
    setLoading(true)
    try {
      const [{ data: evts }, { data: cls }] = await Promise.all([
        api.get('/meetings/agenda-events'),
        api.get('/clients'),
      ])
      setEvents(evts ?? [])
      setClients(cls ?? [])
    } catch (e) { console.warn('[Agenda] fetch error:', e?.message) }
    setLoading(false)
  }, [ownerUserId, isDemoMode])

  useEffect(() => { fetchEvents() }, [fetchEvents])

  const fetchCalToken = useCallback(async () => {
    if (isDemoMode) return
    setTokenLoading(true)
    try {
      const { data } = await api.post('/calendar/token')
      setCalToken(data.token)
    } catch { /* ignore */ }
    setTokenLoading(false)
  }, [isDemoMode])

  const regenerateToken = useCallback(async () => {
    if (isDemoMode) return
    setTokenLoading(true)
    try {
      const { data } = await api.post('/calendar/token/regenerate')
      setCalToken(data.token)
      notify('URL renovada')
    } catch { /* ignore */ }
    setTokenLoading(false)
  }, [isDemoMode])

  const calFeedUrl = calToken ? `${API_ORIGIN}/api/calendar/feed/${calToken}.ics` : null

  const copyFeedUrl = useCallback(() => {
    if (!calFeedUrl) return
    navigator.clipboard.writeText(calFeedUrl)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }, [calFeedUrl])

  const handleTogglePush = useCallback(async () => {
    if (push.subscribed) {
      await push.unsubscribe()
      notify('Notificações desativadas')
    } else {
      const ok = await push.subscribe()
      if (ok) notify('Notificações ativadas!', 'Você receberá lembretes 15min antes dos eventos.')
    }
  }, [push])

  const handleNewClient = useCallback(async (name) => {
    if (isDemoMode) return
    try {
      const { data } = await api.post('/clients', { name, status: 'active', onDuplicate: 'return' })
      setClients(prev => (prev.some(c => c.id === data.id) ? prev : [...prev, data]))
      setMeetingForm(f => ({ ...f, client_name: data.name, client_id: data.id }))
    } catch { setMeetingForm(f => ({ ...f, client_name: name, client_id: null })) }
  }, [isDemoMode])

  const handleSaveMeeting = async () => {
    if (isDemoMode || !meetingForm.title.trim() || !meetingForm.date) return
    setSaving(true)
    setMeetingError(null)
    try {
      await api.post('/meetings', {
        title: meetingForm.title.trim(),
        date: meetingForm.date,
        time: meetingForm.time || null,
        duration: Number(meetingForm.duration) || 60,
        client_name: meetingForm.client_name.trim() || null,
        client_id: meetingForm.client_id,
        location: meetingForm.location.trim() || null,
        description: meetingForm.description.trim() || null,
      })
      const [y, m] = meetingForm.date.split('-').map(Number)
      setYear(y); setMonth(m - 1); setSelectedDay(meetingForm.date)
      setMeetingForm({ title: '', date: '', time: '', duration: '60', client_name: '', client_id: null, location: '', description: '' })
      setShowMeetingForm(false)
      fetchEvents()
      notify('Reunião criada!', 'Aparecerá no calendário e no feed do Google Calendar.')
    } catch (e) {
      setMeetingError(e?.response?.data?.error ?? e?.message ?? 'Erro ao salvar reunião')
    }
    setSaving(false)
  }

  const handleDeleteMeeting = async (eventId) => {
    if (isDemoMode) return
    const realId = eventId.replace(/^m/, '')
    try {
      const { data } = await api.delete(`/meetings/${realId}`)
      setEvents(prev => prev.filter(e => e.id !== eventId))
      const n = data?.client_notice
      if (n?.notified) setMoveNote({ text: 'Reunião cancelada. Cliente avisado no WhatsApp.' })
      else if (n?.reason && !/já passou|já estava|teste/.test(n.reason)) setMoveNote({ text: `Reunião cancelada. Cliente não foi avisado: ${n.reason}.` })
    } catch (e) { console.warn('[Agenda] delete error:', e?.message) }
  }

  const openMeetingForDay = (day, time = '') => {
    setMeetingForm(f => ({ ...f, date: day || '', time: time || f.time }))
    setShowMeetingForm(true)
  }

  // Arrastar/remarcar: muda na tela na hora e salva; se o servidor recusar, volta.
  const moveEvent = useCallback(async (e, to, { undoing = false } = {}) => {
    if (!e || !to || !canMove(e) || sameSlot(e, to)) return
    const from = { date: e.date, time: e.time ?? null }
    setEvents(list => applyMove(list, e.id, to))
    setSelectedDay(to.date)
    setReschedule(null)
    const undo = undoing ? null : () => moveEvent({ ...e, ...to }, from, { undoing: true })
    if (isDemoMode) { setMoveNote({ text: undoing ? 'Desfeito.' : movedText(e, to), undo }); return }
    const req = moveRequest(e, to)
    try {
      const { data } = await api.patch(req.url, req.body)
      const n = data?.client_notice
      const aviso = n?.notified ? ' Cliente avisado no WhatsApp.' : n?.reason && n.reason !== 'sem mudança de horário' ? ` Cliente não foi avisado: ${n.reason}.` : ''
      setMoveNote({ text: (undoing ? 'Desfeito.' : movedText(e, to)) + aviso, undo })
    } catch (err) {
      setEvents(list => applyMove(list, e.id, from))
      setMoveNote({ error: true, text: err?.response?.data?.error || 'Não foi possível remarcar. Tente de novo.' })
    }
  }, [isDemoMode])
  useEffect(() => { if (!moveNote || moveNote.error) return; const t = setTimeout(() => setMoveNote(null), 8000); return () => clearTimeout(t) }, [moveNote])

  // Menu "Criar" da busca global: /agenda?novo=1 abre a nova reunião para hoje.
  useQueryAction('novo', () => {
    const n = new Date()
    openMeetingForDay(`${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`)
  })

  const prevMonth = () => { if (month === 0) { setMonth(11); setYear(y => y - 1) } else setMonth(m => m - 1) }
  const nextMonth = () => { if (month === 11) { setMonth(0); setYear(y => y + 1) } else setMonth(m => m + 1) }
  const shiftWeek = (n) => { const d = addDays(anchor, 7 * n); setAnchor(d); setMonth(d.getMonth()); setYear(d.getFullYear()) }
  const prev = () => (view === 'semana' ? shiftWeek(-1) : prevMonth())
  const next = () => (view === 'semana' ? shiftWeek(1) : nextMonth())
  const goToday = () => { const n = new Date(); setMonth(n.getMonth()); setYear(n.getFullYear()); setAnchor(n); setSelectedDay(dkey(n)) }
  const switchView = (v) => {
    // Semana abre na semana do dia escolhido (ou do mês que está na tela).
    const now = new Date()
    if (v === 'semana') setAnchor(selectedDay ? fromKey(selectedDay) : (month === now.getMonth() && year === now.getFullYear() ? now : new Date(year, month, 1)))
    else { const d = selectedDay ? fromKey(selectedDay) : anchor; setMonth(d.getMonth()); setYear(d.getFullYear()) }
    setView(v)
  }
  const findEvent = (id) => events.find(e => e.id === id)

  const grid = useMemo(() => {
    const first = new Date(year, month, 1)
    const startDow = first.getDay()
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const cells = []
    for (let i = 0; i < startDow; i++) cells.push(null)
    for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d))
    return cells
  }, [month, year])

  const byDate = useMemo(() => {
    const map = {}
    events.forEach(e => { if (!e.date) return; (map[e.date] ??= []).push(e) })
    return map
  }, [events])

  const dayEvents = selectedDay ? (byDate[selectedDay] ?? []) : []

  return (
    <Layout title="Agenda" subtitle="Calendário unificado">
      {/* Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button onClick={() => openMeetingForDay(selectedDay || dkey(new Date()))} style={{ ...btnStyle, background: C.org, color: '#fff', border: 'none', fontWeight: 700 }}>
            <Plus size={14} /> Nova reunião
          </button>
          <button onClick={() => downloadICS(events)} style={btnStyle}>
            <Download size={13} /> Exportar .ics
          </button>
          <button onClick={() => { setShowSyncPanel(p => !p); if (!calToken && !isDemoMode) fetchCalToken() }} style={{ ...btnStyle, background: showSyncPanel ? C.org + '18' : 'transparent', borderColor: showSyncPanel ? C.org : C.bd }}>
            <Link2 size={13} color={showSyncPanel ? C.org : undefined} /> Sincronizar
          </button>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <div className="rf-seg" role="group" aria-label="Visão da agenda">
            {[['mes', 'Mês'], ['semana', 'Semana']].map(([k, l]) => <button key={k} type="button" aria-pressed={view === k} onClick={() => switchView(k)}>{l}</button>)}
          </div>
          <button onClick={goToday} style={{ background: C.org, border: 'none', borderRadius: 8, padding: '6px 14px', color: '#fff', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>Hoje</button>
        </div>
      </div>

      {moveNote && (
        <div role={moveNote.error ? 'alert' : 'status'} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 14px', borderRadius: 10, marginBottom: 14, fontSize: 13, background: moveNote.error ? '#EF444418' : '#10B98118', border: `1px solid ${moveNote.error ? '#EF444455' : '#10B98155'}`, color: moveNote.error ? '#F87171' : '#34D399' }}>
          <CalendarClock size={15} style={{ flexShrink: 0 }} />
          <span style={{ flex: 1 }}>{moveNote.text}</span>
          {moveNote.undo && <button type="button" onClick={() => { const u = moveNote.undo; setMoveNote(null); u() }} style={{ ...btnStyle, padding: '4px 10px', color: 'inherit', borderColor: 'currentColor' }}><Undo2 size={12} /> Desfazer</button>}
          <button type="button" onClick={() => setMoveNote(null)} aria-label="Fechar aviso" style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: 2, display: 'flex' }}><X size={14} /></button>
        </div>
      )}

      {/* Formulário de nova reunião */}
      {showMeetingForm && (
        <div style={{ background: C.card, border: `1px solid ${C.bd}`, borderRadius: 14, padding: 20, marginBottom: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <p className="rf-section-title" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Video size={16} color="#F59E0B" /> Nova reunião
            </p>
            <button onClick={() => { setShowMeetingForm(false); setMeetingError(null) }} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.mut, padding: 4 }}><X size={16} /></button>
          </div>
          {meetingError && <p style={{ margin: '0 0 12px', padding: '8px 12px', borderRadius: 8, background: '#EF444418', color: '#EF4444', fontSize: 12, fontWeight: 600 }}>{meetingError}</p>}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 12, marginBottom: 12 }}>
            <div>
              <label style={{ fontSize: 11, color: C.mut, marginBottom: 4, display: 'block' }}>Título *</label>
              <input style={inputStyle} value={meetingForm.title} onChange={e => setMeetingForm(f => ({ ...f, title: e.target.value }))} placeholder="Reunião de alinhamento" />
            </div>
            <div>
              <label style={{ fontSize: 11, color: C.mut, marginBottom: 4, display: 'block' }}>Data *</label>
              <input type="date" style={inputStyle} value={meetingForm.date} onChange={e => setMeetingForm(f => ({ ...f, date: e.target.value }))} />
            </div>
            <div>
              <label style={{ fontSize: 11, color: C.mut, marginBottom: 4, display: 'block' }}>Horário</label>
              <input type="time" style={inputStyle} value={meetingForm.time} onChange={e => setMeetingForm(f => ({ ...f, time: e.target.value }))} />
            </div>
            <div>
              <label style={{ fontSize: 11, color: C.mut, marginBottom: 4, display: 'block' }}>Duração (min)</label>
              <select style={inputStyle} value={meetingForm.duration} onChange={e => setMeetingForm(f => ({ ...f, duration: e.target.value }))}>
                <option value="15">15 min</option>
                <option value="30">30 min</option>
                <option value="45">45 min</option>
                <option value="60">1 hora</option>
                <option value="90">1h30</option>
                <option value="120">2 horas</option>
              </select>
            </div>
            <div>
              <label style={{ fontSize: 11, color: C.mut, marginBottom: 4, display: 'block' }}>Cliente</label>
              <MiniClientPicker clients={clients} value={meetingForm.client_name}
                onChange={({ client_name, client_id }) => setMeetingForm(f => ({ ...f, client_name, client_id }))}
                onNewClient={handleNewClient} />
            </div>
            <div>
              <label style={{ fontSize: 11, color: C.mut, marginBottom: 4, display: 'block' }}>Local / Link</label>
              <input style={inputStyle} value={meetingForm.location} onChange={e => setMeetingForm(f => ({ ...f, location: e.target.value }))} placeholder="Google Meet, Escritório..." />
            </div>
          </div>
          <div style={{ marginBottom: 12 }}>
            <label style={{ fontSize: 11, color: C.mut, marginBottom: 4, display: 'block' }}>Descrição</label>
            <textarea style={{ ...inputStyle, minHeight: 50, resize: 'vertical' }} value={meetingForm.description} onChange={e => setMeetingForm(f => ({ ...f, description: e.target.value }))} placeholder="Pauta, observações..." />
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button onClick={handleSaveMeeting} disabled={!meetingForm.title.trim() || !meetingForm.date || saving}
              style={{ padding: '8px 20px', borderRadius: 8, border: 'none', background: '#F59E0B', color: '#000', fontWeight: 700, fontSize: 13, cursor: 'pointer', opacity: meetingForm.title.trim() && meetingForm.date && !saving ? 1 : 0.5 }}>
              {saving ? 'Salvando…' : 'Salvar reunião'}
            </button>
            <span style={{ fontSize: 11, color: C.mut }}>Com o Google Agenda conectado (em Sincronizar), vai para lá na hora</span>
          </div>
        </div>
      )}

      {/* Painel de sincronização expandido */}
      {showSyncPanel && (
        <div style={{ background: C.card, border: `1px solid ${C.bd}`, borderRadius: 14, padding: 20, marginBottom: 20 }}>
          <p className="rf-section-title" style={{ marginBottom: 16 }}>Sincronização e Notificações</p>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
            <GoogleCalendarCard />
            {/* iCal subscription */}
            <div style={{ background: C.bg, border: `1px solid ${C.bd}`, borderRadius: 12, padding: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                <div style={{ width: 32, height: 32, borderRadius: 10, background: '#3B82F618', display: 'grid', placeItems: 'center' }}>
                  <Calendar size={16} color="#3B82F6" />
                </div>
                <div>
                  <p style={{ margin: 0, fontSize: 13, fontWeight: 700 }}>Assinar calendário</p>
                  <p style={{ margin: 0, fontSize: 11, color: C.mut }}>Google Calendar, Apple, Outlook</p>
                </div>
              </div>
              {isDemoMode ? (
                <p style={{ fontSize: 12, color: C.mut }}>Disponível com conta ativa. Faça login para gerar o link.</p>
              ) : calToken ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <div style={{ flex: 1, background: 'var(--surface-1)', border: '1px solid var(--hairline-1)', borderRadius: 8, padding: '7px 10px', fontSize: 11, color: C.mut, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {calFeedUrl}
                    </div>
                    <button onClick={copyFeedUrl} style={{ ...btnStyle, padding: '6px 10px', minWidth: 0 }}>
                      {copied ? <Check size={13} color="#22C55E" /> : <Copy size={13} />}
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <a href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(calFeedUrl.replace(/^https?:/, 'webcal:'))}`} target="_blank" rel="noopener noreferrer" style={{ ...btnStyle, textDecoration: 'none', fontSize: 11 }}>
                      <ExternalLink size={11} /> Google Calendar
                    </a>
                    <button onClick={regenerateToken} disabled={tokenLoading} style={{ ...btnStyle, fontSize: 11, opacity: tokenLoading ? 0.5 : 1 }}>
                      <RefreshCw size={11} /> Renovar URL
                    </button>
                  </div>
                  <p style={{ fontSize: 10, color: C.mut, margin: 0 }}>Cole essa URL no seu app de calendário para receber eventos automaticamente (incluindo reuniões). O Google Calendar busca novidades a cada poucas horas — eventos novos não aparecem na hora.</p>
                </div>
              ) : (
                <button onClick={fetchCalToken} disabled={tokenLoading} style={{ ...btnStyle, opacity: tokenLoading ? 0.5 : 1 }}>
                  {tokenLoading ? 'Gerando...' : 'Gerar link de assinatura'}
                </button>
              )}
            </div>

            {/* Push notifications */}
            <div style={{ background: C.bg, border: `1px solid ${C.bd}`, borderRadius: 12, padding: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                <div style={{ width: 32, height: 32, borderRadius: 10, background: C.org + '18', display: 'grid', placeItems: 'center' }}>
                  <Bell size={16} color={C.org} />
                </div>
                <div>
                  <p style={{ margin: 0, fontSize: 13, fontWeight: 700 }}>Notificações push</p>
                  <p style={{ margin: 0, fontSize: 11, color: C.mut }}>Lembretes no navegador e celular</p>
                </div>
              </div>
              {!push.supported ? (
                <p style={{ fontSize: 12, color: C.mut }}>Navegador não suporta notificações push{!import.meta.env.VITE_VAPID_PUBLIC_KEY && ' (VAPID não configurado)'}.</p>
              ) : push.permission === 'denied' ? (
                <p style={{ fontSize: 12, color: '#EF4444' }}>Notificações bloqueadas. Altere nas configurações do navegador.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <button onClick={handleTogglePush} disabled={push.loading} style={{
                    display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 8, border: 'none',
                    background: push.subscribed ? 'var(--surface-1)' : `linear-gradient(135deg, ${C.org}, ${C.pur})`,
                    color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', opacity: push.loading ? 0.5 : 1,
                  }}>
                    {push.subscribed ? <><BellOff size={13} /> Desativar notificações</> : <><Bell size={13} /> Ativar notificações</>}
                  </button>
                  {push.subscribed && (
                    <p style={{ fontSize: 11, color: '#22C55E', margin: 0, display: 'flex', alignItems: 'center', gap: 4 }}>
                      <Check size={11} /> Ativo — você receberá lembretes 15min antes dos eventos
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Download .ics */}
            <div style={{ background: C.bg, border: `1px solid ${C.bd}`, borderRadius: 12, padding: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                <div style={{ width: 32, height: 32, borderRadius: 10, background: '#22C55E18', display: 'grid', placeItems: 'center' }}>
                  <Download size={16} color="#22C55E" />
                </div>
                <div>
                  <p style={{ margin: 0, fontSize: 13, fontWeight: 700 }}>Exportar arquivo .ics</p>
                  <p style={{ margin: 0, fontSize: 11, color: C.mut }}>Importar manualmente no calendário</p>
                </div>
              </div>
              <button onClick={() => downloadICS(events)} style={btnStyle}>
                <Download size={13} /> Baixar {events.length} evento{events.length !== 1 && 's'}
              </button>
              <p style={{ fontSize: 10, color: C.mut, margin: '8px 0 0' }}>Inclui agendamentos, tarefas, propostas e reuniões.</p>
            </div>
          </div>
        </div>
      )}

      {loading ? (
        <SkeletonCards count={6} />
      ) : (
        <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
          {/* Calendário */}
          <div style={{ flex: 2, minWidth: 'min(100%, 340px)' }}>
            <div style={{ background: C.card, border: `1px solid ${C.bd}`, borderRadius: 14, padding: mobile ? 10 : 20 }}>
              {/* Header */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16, gap: 8 }}>
                <button onClick={prev} aria-label={view === 'semana' ? 'Semana anterior' : 'Mês anterior'} style={{ background: 'none', border: `1px solid ${C.bd}`, borderRadius: 8, padding: '6px 8px', cursor: 'pointer', color: C.tx, display: 'flex' }}><ChevronLeft size={16} /></button>
                <span style={{ fontSize: view === 'semana' ? 14 : 16, fontWeight: 800, minWidth: mobile ? 130 : 160, textAlign: 'center' }}>{view === 'semana' ? weekLabel(week) : `${MONTHS[month]} ${year}`}</span>
                <button onClick={next} aria-label={view === 'semana' ? 'Próxima semana' : 'Próximo mês'} style={{ background: 'none', border: `1px solid ${C.bd}`, borderRadius: 8, padding: '6px 8px', cursor: 'pointer', color: C.tx, display: 'flex' }}><ChevronRight size={16} /></button>
              </div>

              {view === 'semana' ? (
                <WeekView days={week} byDate={byDate} selectedDay={selectedDay} onSelectDay={setSelectedDay} mobile={mobile}
                  colors={TYPE_COLORS} dragId={dragId} setDragId={setDragId} onMove={moveEvent}
                  onNewAt={(day, time) => { setSelectedDay(day); openMeetingForDay(day, time) }} />
              ) : <>
              {/* Weekday headers */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 2, marginBottom: 4 }}>
                {WEEKDAYS.map(w => <div key={w} style={{ textAlign: 'center', fontSize: 11, color: C.mut, fontWeight: 700, padding: mobile ? '6px 0' : 6 }}>{mobile ? w.slice(0, 1) : w}</div>)}
              </div>

              {/* Day cells */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 2 }}>
                {grid.map((day, i) => {
                  if (!day) return <div key={`e${i}`} style={{ minHeight: mobile ? 48 : 72 }} />
                  const key = dkey(day)
                  const evts = byDate[key] ?? []
                  const today = isToday(day)
                  const selected = selectedDay === key
                  const dragged = dragId ? findEvent(dragId) : null
                  return (
                    <div
                      key={key}
                      onClick={() => setSelectedDay(key)}
                      onDragOver={ev => { if (dragged && canMove(dragged)) { ev.preventDefault(); ev.dataTransfer.dropEffect = 'move' } }}
                      onDrop={ev => { ev.preventDefault(); const e = findEvent(ev.dataTransfer.getData('text/plain') || dragId); setDragId(null); if (e) moveEvent(e, moveResult(e, key)) }}
                      style={{
                        minHeight: mobile ? 48 : 72, borderRadius: 8, padding: mobile ? 4 : 6, cursor: 'pointer', minWidth: 0,
                        border: selected ? `2px solid ${C.org}` : `1px solid ${C.bd}`,
                        background: today ? C.org + '12' : selected ? C.card : 'transparent',
                        transition: 'all .15s',
                      }}
                    >
                      <div style={{ fontSize: 12, fontWeight: today ? 800 : 500, color: today ? C.org : C.tx, marginBottom: 4, textAlign: mobile ? 'center' : 'left' }}>{day.getDate()}</div>
                      {/* Celular: bolinhas coloridas (o nome do evento aparece no painel do dia). */}
                      {mobile && evts.length > 0 && (
                        <div aria-label={`${evts.length} evento${evts.length !== 1 ? 's' : ''}`} style={{ display: 'flex', gap: 2, flexWrap: 'wrap', justifyContent: 'center' }}>
                          {evts.slice(0, 4).map(e => <span key={e.id} style={{ width: 6, height: 6, borderRadius: 3, background: (TYPE_COLORS[e.type] || TYPE_COLORS.task).bg }} />)}
                          {evts.length > 4 && <span style={{ fontSize: 9, color: C.mut, fontWeight: 700, lineHeight: '6px' }}>+</span>}
                        </div>
                      )}
                      {!mobile && evts.slice(0, 3).map(e => {
                        const tc = TYPE_COLORS[e.type] || TYPE_COLORS.task
                        const movable = canMove(e)
                        return (
                          <div key={e.id} draggable={movable} title={movable ? `${e.title} — arraste para outro dia` : LOCK_REASON[e.type] || e.title}
                            onDragStart={ev => { ev.dataTransfer.setData('text/plain', e.id); ev.dataTransfer.effectAllowed = 'move'; setDragId(e.id) }}
                            onDragEnd={() => setDragId(null)}
                            style={{ fontSize: 10, fontWeight: 600, color: '#fff', background: tc.bg, borderRadius: 4, padding: '1px 5px', marginBottom: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', cursor: movable ? 'grab' : 'pointer', opacity: dragId === e.id ? 0.45 : 1 }}>
                            {e.title}
                          </div>
                        )
                      })}
                      {!mobile && evts.length > 3 && <div style={{ fontSize: 9, color: C.mut, fontWeight: 600 }}>+{evts.length - 3}</div>}
                    </div>
                  )
                })}
              </div>
              {!mobile && <p style={{ margin: '10px 0 0', fontSize: 11, color: C.mut }}>Dica: arraste reuniões e tarefas para outro dia para remarcar.</p>}
              </>}
            </div>
          </div>

          {/* Painel lateral — eventos do dia */}
          <div style={{ flex: 1, minWidth: 'min(100%, 260px)' }}>
            <div style={{ background: C.card, border: `1px solid ${C.bd}`, borderRadius: 14, padding: mobile ? 14 : 20, position: mobile ? 'static' : 'sticky', top: 80 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <p className="rf-section-title" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Calendar size={16} color={C.org} />
                  {selectedDay ? new Date(selectedDay + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }) : 'Selecione um dia'}
                </p>
                {selectedDay && (
                  <button onClick={() => openMeetingForDay(selectedDay)} title="Nova reunião neste dia"
                    style={{ background: '#F59E0B', border: 'none', borderRadius: 6, padding: '4px 8px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 3, color: '#000', fontSize: 11, fontWeight: 700 }}>
                    <Plus size={12} /> Reunião
                  </button>
                )}
              </div>

              {!selectedDay ? (
                <p style={{ fontSize: 13, color: C.mut }}>Clique em um dia do calendário para ver os eventos.</p>
              ) : dayEvents.length === 0 ? (
                <div>
                  <p style={{ fontSize: 13, color: C.mut, marginBottom: 10 }}>Nenhum evento neste dia.</p>
                  <button onClick={() => openMeetingForDay(selectedDay)} style={{ ...btnStyle, fontSize: 12 }}>
                    <Plus size={13} /> Marcar reunião
                  </button>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {dayEvents.sort((a, b) => (a.time ?? '23:59').localeCompare(b.time ?? '23:59')).map(e => {
                    const tc = TYPE_COLORS[e.type] || TYPE_COLORS.task
                    const Icon = tc.icon
                    return (
                      <div key={e.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: 10, borderRadius: 10, background: C.bg, border: `1px solid ${C.bd}` }}>
                        <div style={{ width: 28, height: 28, borderRadius: 8, background: tc.bg + '22', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          <Icon size={14} color={tc.bg} />
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <p style={{ margin: 0, fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.title}</p>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 3, flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 10, fontWeight: 700, color: tc.bg, textTransform: 'uppercase' }}>{tc.label}</span>
                            {e.time && <span style={{ fontSize: 11, color: C.mut, display: 'flex', alignItems: 'center', gap: 3 }}><Clock size={10} /> {e.time}</span>}
                            {e.duration && e.type === 'meeting' && <span style={{ fontSize: 10, color: C.mut }}>{e.duration}min</span>}
                            {e.location && <span style={{ fontSize: 10, color: C.mut, display: 'flex', alignItems: 'center', gap: 2 }}><MapPin size={9} /> {e.location}</span>}
                          </div>
                          {e.client_name && <p style={{ margin: '3px 0 0', fontSize: 11, color: C.mut }}>Cliente: {e.client_name}</p>}
                          {e.description && <p style={{ margin: '3px 0 0', fontSize: 11, color: C.mut, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.description}</p>}
                          {reschedule?.id === e.id ? (
                            <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                              <input type="date" aria-label="Nova data" value={reschedule.date} onChange={ev => setReschedule(r => ({ ...r, date: ev.target.value }))} style={{ ...inputStyle, width: 140, padding: '5px 8px', fontSize: 12 }} />
                              {e.type === 'meeting' && <input type="time" aria-label="Novo horário" value={reschedule.time} onChange={ev => setReschedule(r => ({ ...r, time: ev.target.value }))} style={{ ...inputStyle, width: 100, padding: '5px 8px', fontSize: 12 }} />}
                              <button type="button" disabled={!reschedule.date} onClick={() => moveEvent(e, moveResult(e, reschedule.date, e.type === 'meeting' ? (reschedule.time || null) : undefined))} style={{ ...btnStyle, padding: '5px 10px', background: C.org, color: '#fff', border: 'none' }}>Salvar</button>
                              <button type="button" onClick={() => setReschedule(null)} style={{ ...btnStyle, padding: '5px 10px' }}>Cancelar</button>
                            </div>
                          ) : canMove(e) ? (
                            <button type="button" onClick={() => setReschedule({ id: e.id, date: e.date, time: e.time || '' })} style={{ background: 'none', border: 'none', padding: 0, marginTop: 5, color: C.org, fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, fontFamily: 'inherit' }}>
                              <CalendarClock size={11} /> Remarcar
                            </button>
                          ) : LOCK_REASON[e.type] ? (
                            <p style={{ margin: '5px 0 0', fontSize: 10.5, color: C.mut, display: 'flex', alignItems: 'center', gap: 4 }}><Lock size={9} /> {LOCK_REASON[e.type]}</p>
                          ) : null}
                        </div>
                        {e.type === 'meeting' && (
                          <button onClick={() => handleDeleteMeeting(e.id)} title="Excluir reunião"
                            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#EF4444', padding: 4, flexShrink: 0, opacity: 0.6 }}
                            onMouseEnter={ev => ev.currentTarget.style.opacity = '1'}
                            onMouseLeave={ev => ev.currentTarget.style.opacity = '0.6'}>
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </Layout>
  )
}
