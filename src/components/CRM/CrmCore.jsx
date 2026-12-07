// CRM — peças do bloco "motivo de perda, valor fechado, histórico e duplicados".
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Loader2, X, Sparkles, Trophy, XCircle, ArrowRight, CheckSquare, StickyNote, Phone, FileText, Receipt, Brain, MessageCircle,
  UserCog, GitMerge, DollarSign, CalendarClock, Users, AlertTriangle, History,
} from 'lucide-react'
import api from '@services/api'
import { LOSS_REASONS, lossLabel, formatDuration, closeStatus, closedVsEstimated } from '@lib/crmCore'

const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
const errMsg = (e) => e?.response?.data?.error || e?.message || 'Erro inesperado'
// Aceita "1.250,50", "2.500" (milhar com ponto), "1250.5" e "R$ 900".
const parseMoney = (s) => {
  const t = String(s ?? '').replace(/[R$\s]/g, '')
  if (!t) return null
  const norm = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t
  const n = Number(norm)
  return Number.isFinite(n) ? Math.max(0, n) : null
}
const chip = (c, on = true) => ({ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 700, padding: '6px 10px', borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit', color: on ? c : 'var(--ink-3)', background: on ? c + '1F' : 'transparent', border: `1px solid ${on ? c + '77' : 'var(--border)'}` })
const btn = (bg, color = '#fff', off = false) => ({ background: bg, color, border: bg === 'transparent' ? '1px solid var(--border)' : 'none', borderRadius: 10, padding: '9px 14px', fontSize: 13, fontWeight: 700, cursor: off ? 'default' : 'pointer', opacity: off ? 0.55 : 1, fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 6 })
const input = { width: '100%', boxSizing: 'border-box', padding: '9px 12px', border: '1px solid var(--border)', borderRadius: 10, fontSize: 13, outline: 'none', color: 'var(--ink-1)', background: 'var(--bg)', fontFamily: 'inherit' }

function Modal({ title, icon, children, onClose, width = 460 }) {
  return (
    <div className="rf-scrim" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 80, background: 'rgba(0,0,0,.55)', display: 'grid', placeItems: 'center', padding: 16 }}>
      <div className="rf-pop" onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: width, maxHeight: '90vh', overflowY: 'auto', background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 20, boxShadow: '0 24px 60px rgba(0,0,0,.4)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
          {icon}
          <h3 style={{ margin: 0, fontSize: 16, color: 'var(--ink-1)', flex: 1 }}>{title}</h3>
          <button type="button" onClick={onClose} aria-label="Fechar" style={{ background: 'none', border: 'none', color: 'var(--ink-3)', cursor: 'pointer', display: 'flex' }}><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

// ── 1 e 2: fechar como perdido (motivo sugerido) ou ganho (valor fechado sugerido) ──
// suggestClose=false (negócio adicional): não busca a proposta do cliente; usa o valor do negócio.
export function StageCloseModal({ mode, contact, stageLabel, onConfirm, onCancel, demo = false, suggestClose = true }) {
  const lost = mode === 'lost'
  const [loading, setLoading] = useState(!demo && (lost || suggestClose))
  const [suggest, setSuggest] = useState([])
  const [reason, setReason] = useState(null)
  const [note, setNote] = useState('')
  const [value, setValue] = useState(contact.won_value != null ? String(contact.won_value) : contact.value ? String(contact.value) : '')
  const [why, setWhy] = useState(contact.value ? 'valor estimado do negócio' : '')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (demo || (!lost && !suggestClose)) return
    let alive = true
    ;(async () => {
      try {
        if (lost) {
          const { data } = await api.get(`/clients/${contact.id}/loss-suggestion`)
          if (!alive) return
          setSuggest(data.suggestions || [])
          if (data.suggestions?.[0]) setReason(data.suggestions[0].key)
        } else {
          const { data } = await api.get(`/clients/${contact.id}/close-suggestion`)
          if (!alive) return
          if (data.value != null && contact.won_value == null) setValue(String(data.value))
          if (data.why) setWhy(data.why)
        }
      } catch { /* sem sugestão: o usuário escolhe */ }
      if (alive) setLoading(false)
    })()
    return () => { alive = false }
  }, [contact.id, lost, demo, suggestClose])

  const suggested = new Map(suggest.map(s => [s.key, s]))
  const closed = parseMoney(value)
  const diff = !lost ? closedVsEstimated(closed, contact.value) : null
  const ok = lost ? Boolean(reason) && (reason !== 'outro' || note.trim()) : closed != null

  const confirm = async () => {
    if (!ok || saving) return
    setSaving(true)
    await onConfirm(lost ? { lost_reason: reason, lost_note: note.trim() || null } : { won_value: closed })
    setSaving(false)
  }

  return (
    <Modal onClose={onCancel} title={lost ? `Perdido: ${contact.name}` : `Ganho: ${contact.name}`}
      icon={lost ? <XCircle size={18} color="#EF4444" /> : <Trophy size={18} color="#22C55E" />}>
      <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--ink-3)' }}>Indo para <b style={{ color: 'var(--ink-1)' }}>{stageLabel}</b>. {lost ? 'Por que o negócio foi perdido?' : 'Por quanto fechou?'}</p>
      {loading ? <Loader2 size={18} className="animate-spin" /> : lost ? (
        <>
          {suggest.length > 0 && (
            <p style={{ margin: '0 0 8px', fontSize: 12, color: '#A78BFA', display: 'flex', gap: 6, alignItems: 'flex-start' }}>
              <Sparkles size={13} style={{ flexShrink: 0, marginTop: 1 }} /> Sugerido pela conversa: {suggest[0].why}
            </p>
          )}
          <div role="radiogroup" aria-label="Motivo da perda" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
            {Object.entries(LOSS_REASONS).map(([k, label]) => (
              <button key={k} type="button" role="radio" aria-checked={reason === k} onClick={() => setReason(k)} style={chip(reason === k ? '#EF4444' : suggested.has(k) ? '#A78BFA' : '#94A3B8', reason === k || suggested.has(k))}
                title={suggested.get(k)?.why}>
                {suggested.has(k) && reason !== k && <Sparkles size={11} />} {label}
              </button>
            ))}
          </div>
          <label style={{ display: 'block', fontSize: 12, color: 'var(--ink-3)', marginBottom: 5 }}>{reason === 'outro' ? 'Conte o motivo *' : 'Detalhe (opcional)'}</label>
          <textarea value={note} onChange={e => setNote(e.target.value)} rows={2} maxLength={500} placeholder="Ex.: achou caro frente ao sistema atual" aria-label="Detalhe do motivo" style={{ ...input, resize: 'vertical' }} />
        </>
      ) : (
        <>
          <label style={{ display: 'block', fontSize: 12, color: 'var(--ink-3)', marginBottom: 5 }}>Valor fechado (R$)</label>
          <input value={value} onChange={e => setValue(e.target.value)} inputMode="decimal" aria-label="Valor fechado" style={input} />
          <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--ink-4)' }}>
            {why ? <>Sugerido: {why}. </> : null}Estimado: {brl(contact.value)}
            {diff && <span style={{ color: diff.up ? '#22C55E' : '#EAB308', fontWeight: 700 }}> · {diff.text}</span>}
          </p>
        </>
      )}
      <div style={{ display: 'flex', gap: 8, marginTop: 16, justifyContent: 'flex-end' }}>
        <button type="button" onClick={onCancel} style={btn('transparent', 'var(--ink-3)')}>Cancelar</button>
        <button type="button" onClick={confirm} disabled={!ok || saving} style={btn(lost ? '#EF4444' : '#22C55E', '#fff', !ok || saving)}>
          {saving ? <Loader2 size={14} className="animate-spin" /> : lost ? <XCircle size={14} /> : <Trophy size={14} />}
          {lost ? 'Marcar como perdido' : 'Marcar como ganho'}
        </button>
      </div>
    </Modal>
  )
}

// ── 2: valores do negócio na ficha ──
export function DealValues({ contact, stageKind, onSave }) {
  const [edit, setEdit] = useState(null)
  const status = stageKind === 'open' ? closeStatus(contact.expected_close) : null
  const diff = stageKind === 'won' ? closedVsEstimated(contact.won_value, contact.value) : null
  const tone = { late: '#EF4444', soon: '#EAB308', ok: 'var(--ink-3)' }
  const save = async (field, raw) => { setEdit(null); await onSave({ [field]: field === 'expected_close' ? (raw || null) : field === 'value' ? (parseMoney(raw) ?? 0) : parseMoney(raw) }) }
  const Row = ({ icon: Icon, label, field, value, display, type = 'text', extra }) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, marginBottom: 6, minHeight: 26 }}>
      <Icon size={14} color="var(--ink-4)" />
      <span style={{ color: 'var(--ink-3)', width: 92, flexShrink: 0 }}>{label}</span>
      {edit === field ? (
        <input autoFocus type={type} defaultValue={value ?? ''} aria-label={label} inputMode={type === 'text' ? 'decimal' : undefined}
          onBlur={e => save(field, e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setEdit(null) }}
          style={{ ...input, padding: '4px 8px', fontSize: 12.5 }} />
      ) : (
        <button type="button" onClick={() => setEdit(field)} title="Clique para editar" style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--ink-1)', fontFamily: 'inherit', fontSize: 12.5, textAlign: 'left' }}>
          {display || <span style={{ color: 'var(--ink-4)' }}>definir</span>}
        </button>
      )}
      {extra}
    </div>
  )
  return (
    <div style={{ padding: '10px 12px', borderRadius: 10, border: '1px solid var(--border)', margin: '10px 0' }} aria-label="Valores do negócio">
      <Row icon={DollarSign} label="Estimado" field="value" value={contact.value || ''} display={brl(contact.value)} />
      {stageKind === 'won' && <Row icon={Trophy} label="Fechado" field="won_value" value={contact.won_value ?? ''} display={contact.won_value != null ? brl(contact.won_value) : null}
        extra={diff && <span style={{ fontSize: 11, fontWeight: 700, color: diff.up ? '#22C55E' : '#EAB308' }}>{diff.up ? '▲' : '▼'}</span>} />}
      {stageKind === 'open' && <Row icon={CalendarClock} label="Previsão" field="expected_close" type="date" value={contact.expected_close || ''} display={contact.expected_close ? contact.expected_close.split('-').reverse().join('/') : null}
        extra={status && <span style={{ fontSize: 11, fontWeight: 700, color: tone[status.tone] }}>{status.text}</span>} />}
      {stageKind === 'lost' && (
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 12.5 }}>
          <XCircle size={14} color="#EF4444" style={{ marginTop: 2 }} />
          <span style={{ color: 'var(--ink-3)', width: 92, flexShrink: 0 }}>Motivo</span>
          <span style={{ color: 'var(--ink-1)' }}>{lossLabel(contact.lost_reason)}{contact.lost_note ? <span style={{ color: 'var(--ink-3)' }}> — {contact.lost_note}</span> : null}</span>
        </div>
      )}
    </div>
  )
}

// ── 3: histórico do lead ──
const TYPES = {
  stage: [ArrowRight, '#7C3AED', 'Etapas'], value: [DollarSign, '#22C55E', 'Etapas'], assigned: [UserCog, '#38BDF8', 'Etapas'], merged: [GitMerge, '#94A3B8', 'Etapas'],
  message: [MessageCircle, '#25D366', 'Conversas'], insight: [Brain, '#A78BFA', 'Conversas'], call: [Phone, '#FF6B35', 'Conversas'],
  task: [CheckSquare, '#EAB308', 'Tarefas'], note: [StickyNote, '#EAB308', 'Tarefas'],
  proposal: [FileText, '#0EA5E9', 'Financeiro'], invoice: [Receipt, '#10B981', 'Financeiro'],
}
const FILTERS = ['Tudo', 'Etapas', 'Conversas', 'Tarefas', 'Financeiro']

// Histórico + ficha 360° vêm do mesmo GET /clients/:id/timeline (uma chamada só para os dois painéis).
export function useClientTimeline(clientId, { refreshKey = 0, demo = false } = {}) {
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const load = useCallback(async () => {
    setErr('')
    if (demo) { setData({ items: [], stageTime: {} }); return }
    try { const { data: d } = await api.get(`/clients/${clientId}/timeline`); setData(d) } catch (e) { setErr(errMsg(e)); setData({ items: [], stageTime: {} }) }
  }, [clientId, demo])
  useEffect(() => { setData(null); load() }, [load, refreshKey])
  return { data, err }
}

export function ClientTimeline({ clientId, stages = [], refreshKey = 0, demo = false, timeline }) {
  const own = useClientTimeline(clientId, { refreshKey, demo: demo || !!timeline })
  const { data, err } = timeline || own
  const [filter, setFilter] = useState('Tudo')

  const items = useMemo(() => (data?.items || []).filter(i => filter === 'Tudo' || TYPES[i.type]?.[2] === filter), [data, filter])
  const stageTime = useMemo(() => {
    const st = data?.stageTime || {}
    const max = Math.max(1, ...Object.values(st))
    return stages.filter(s => st[s.key]).map(s => ({ ...s, sec: st[s.key], pct: st[s.key] / max }))
  }, [data, stages])

  return (
    <section aria-label="Histórico do lead" style={{ marginBottom: 14 }}>
      <p style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-1)', margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: 6 }}><History size={13} /> Histórico</p>
      {stageTime.length > 0 && (
        <div style={{ marginBottom: 10 }} aria-label="Tempo em cada etapa">
          {stageTime.map(s => (
            <div key={s.key} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--ink-3)', marginBottom: 3 }}>
              <span style={{ width: 84, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.label}</span>
              <span style={{ flex: 1, height: 6, borderRadius: 3, background: 'var(--border)', overflow: 'hidden' }}><span style={{ display: 'block', height: '100%', width: `${Math.max(4, s.pct * 100)}%`, background: s.color }} /></span>
              <span style={{ width: 50, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{formatDuration(s.sec)}</span>
            </div>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 8 }}>
        {FILTERS.map(f => (
          <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} style={{ ...chip('#7C3AED', filter === f), fontSize: 11, padding: '3px 9px' }}>{f}</button>
        ))}
      </div>
      <div style={{ background: 'var(--bg)', borderRadius: 8, padding: 10, maxHeight: 320, overflowY: 'auto' }}>
        {data === null ? <Loader2 size={16} className="animate-spin" />
          : items.length === 0 ? <p style={{ fontSize: 12, color: 'var(--ink-4)', textAlign: 'center', margin: '8px 0' }}>{err || 'Nada registrado ainda.'}</p>
          : items.map((it, i) => {
            const [Icon, color] = TYPES[it.type] || [History, '#94A3B8']
            const day = new Date(it.at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' })
            const prevDay = i > 0 ? new Date(items[i - 1].at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : null
            return (
              <React.Fragment key={i}>
                {day !== prevDay && <p style={{ fontSize: 10, color: 'var(--ink-4)', margin: '8px 0 4px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.06em' }}>{day}</p>}
                <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                  <span style={{ width: 22, height: 22, borderRadius: 7, background: color + '22', color, display: 'grid', placeItems: 'center', flexShrink: 0 }}><Icon size={12} /></span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: 'var(--ink-1)' }}>{it.title} <span style={{ fontWeight: 400, color: 'var(--ink-4)', fontSize: 11 }}>{new Date(it.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span></p>
                    {it.detail && <p style={{ margin: 0, fontSize: 11.5, color: 'var(--ink-3)', overflowWrap: 'anywhere' }}>{it.detail}</p>}
                  </div>
                </div>
              </React.Fragment>
            )
          })}
      </div>
    </section>
  )
}

// ── 4: aviso de duplicado ao criar ──
export function DuplicateModal({ duplicates, name, onOpen, onCreateAnyway, onCancel }) {
  const [busy, setBusy] = useState(false)
  return (
    <Modal onClose={onCancel} title="Esse contato já existe?" icon={<AlertTriangle size={18} color="#EAB308" />}>
      <p style={{ margin: '0 0 10px', fontSize: 13, color: 'var(--ink-3)' }}>Antes de criar <b style={{ color: 'var(--ink-1)' }}>{name}</b>, achamos:</p>
      <div style={{ display: 'grid', gap: 8 }}>
        {duplicates.map(d => (
          <div key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 10, borderRadius: 10, border: '1px solid var(--border)' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <b style={{ fontSize: 13, color: 'var(--ink-1)' }}>{d.name}</b>
              <div style={{ fontSize: 11.5, color: 'var(--ink-4)' }}>{[d.phone, d.email, d.company].filter(Boolean).join(' · ')}</div>
              <div style={{ fontSize: 11.5, color: '#EAB308' }}>{(d.why || []).join(', ')}</div>
            </div>
            <button type="button" onClick={() => onOpen(d)} style={btn('#7C3AED')}>Abrir</button>
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 16, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <button type="button" onClick={onCancel} style={btn('transparent', 'var(--ink-3)')}>Cancelar</button>
        <button type="button" disabled={busy} onClick={async () => { setBusy(true); await onCreateAnyway(); setBusy(false) }} style={btn('transparent', 'var(--ink-1)', busy)}>Criar mesmo assim</button>
      </div>
    </Modal>
  )
}

// ── 4: possíveis duplicados da base + mesclar ──
export function MergeModal({ onClose, onMerged }) {
  const [groups, setGroups] = useState(null)
  const [keep, setKeep] = useState({})
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState('')
  const [done, setDone] = useState(0)
  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/clients/duplicates', { timeout: 30000 })
      setGroups(data.groups || [])
      setKeep(Object.fromEntries((data.groups || []).map((g, i) => [i, g.keep])))
    } catch (e) { setErr(errMsg(e)); setGroups([]) }
  }, [])
  useEffect(() => { load() }, [load])

  const merge = async (g, i) => {
    setBusy(i); setErr('')
    try {
      const keepId = keep[i]
      await api.post('/clients/merge', { keepId, mergeIds: g.clients.map(c => c.id).filter(id => id !== keepId) })
      setDone(n => n + 1)
      setGroups(list => list.filter((_, j) => j !== i))
      setKeep(k => Object.fromEntries(Object.entries(k).filter(([j]) => Number(j) !== i).map(([j, v]) => [Number(j) > i ? Number(j) - 1 : j, v])))
      onMerged?.()
    } catch (e) { setErr(errMsg(e)) }
    setBusy(null)
  }

  return (
    <Modal onClose={onClose} width={620} title="Possíveis duplicados" icon={<Users size={18} color="#EAB308" />}>
      <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--ink-3)' }}>
        Contatos com o mesmo telefone (com ou sem 9/55), e-mail ou CNPJ. Escolha qual fica: o outro é apagado e <b>tarefas, ligações, notas, propostas, cobranças e histórico</b> passam para o que fica.
      </p>
      {done > 0 && <p style={{ margin: '0 0 10px', fontSize: 13, color: '#22C55E' }}>{done} grupo{done !== 1 ? 's' : ''} mesclado{done !== 1 ? 's' : ''}.</p>}
      {err && <p role="alert" style={{ margin: '0 0 10px', fontSize: 13, color: '#F87171' }}>{err}</p>}
      {groups === null ? <Loader2 size={18} className="animate-spin" /> : groups.length === 0 ? (
        <p style={{ fontSize: 13, color: 'var(--ink-4)' }}>Nenhum duplicado encontrado. 🎉</p>
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          {groups.map((g, i) => (
            <div key={g.clients.map(c => c.id).join()} style={{ padding: 12, borderRadius: 12, border: '1px solid var(--border)' }}>
              <div style={{ fontSize: 11.5, color: '#EAB308', marginBottom: 8 }}>{g.why.join(', ')}</div>
              <div role="radiogroup" aria-label="Qual fica" style={{ display: 'grid', gap: 6 }}>
                {g.clients.map(c => (
                  <label key={c.id} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, cursor: 'pointer' }}>
                    <input type="radio" name={`keep-${i}`} checked={keep[i] === c.id} onChange={() => setKeep(k => ({ ...k, [i]: c.id }))} style={{ marginTop: 3 }} />
                    <span style={{ minWidth: 0 }}>
                      <b style={{ color: 'var(--ink-1)' }}>{c.name}</b>{keep[i] === c.id && <span style={{ fontSize: 11, color: '#22C55E', fontWeight: 700 }}> · fica</span>}
                      <span style={{ display: 'block', fontSize: 11.5, color: 'var(--ink-4)' }}>{[c.phone, c.email, c.company, c.value ? brl(c.value) : null].filter(Boolean).join(' · ')}</span>
                    </span>
                  </label>
                ))}
              </div>
              <button type="button" onClick={() => merge(g, i)} disabled={busy !== null} style={{ ...btn('#7C3AED', '#fff', busy !== null), marginTop: 10 }}>
                {busy === i ? <Loader2 size={14} className="animate-spin" /> : <GitMerge size={14} />} Mesclar {g.clients.length} contatos
              </button>
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}
