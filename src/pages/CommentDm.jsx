// "Comente QUERO e receba no Direct" (server/commentDm.js, /api/comment-dm).
// Quem comenta a palavra-chave num post recebe a mensagem no Direct/Messenger na hora
// (resposta privada oficial da Meta). Com botões: confere se segue, entrega o link e pede o WhatsApp.
import React, { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  MessageCircleHeart, Instagram, Facebook, Plus, Pencil, Trash2, Save, X, Loader2, Image as ImageIcon,
  CheckCircle2, XCircle, MinusCircle, Database, Info, Send, Sparkles, RefreshCw, AlertTriangle, Phone, UserPlus,
} from 'lucide-react'
import { Layout } from '@components/Layout/Layout'
import { CountUp, Segmented } from '@components/motion'
import { useUndoToast } from '@components/UndoToast'
import { InstagramLoginCard } from '@components/CommentDm/InstagramLoginCard'
import api from '@services/api'
import socket, { authenticateSocket } from '@services/socket'
import { useAuth } from '@context/AuthContext'

const F = "'DM Sans', sans-serif"
const C = { card: 'var(--card)', bd: 'var(--border)', tx: 'var(--ink-1)', mut: 'var(--ink-3)', org: '#FF6B35', pur: '#7C3AED', pink: '#E1306C', blue: '#1877F2', green: '#22C55E', red: '#EF4444', yellow: '#EAB308' }
const SPIN = { animation: 'spin 1s linear infinite' }
const CH = { instagram: { label: 'Instagram', icon: Instagram, color: C.pink }, facebook: { label: 'Facebook', icon: Facebook, color: C.blue }, both: { label: 'Instagram + Facebook', icon: MessageCircleHeart, color: C.pur } }
const STATUS = { sent: { label: 'Direct enviado', color: C.green, icon: CheckCircle2 }, failed: { label: 'Falhou', color: C.red, icon: XCircle }, skipped: { label: 'Pulado', color: '#94A3B8', icon: MinusCircle }, processing: { label: 'Enviando', color: C.yellow, icon: Loader2 } }
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0)
const ago = (t) => {
  if (!t) return ''
  const m = Math.round((Date.now() - new Date(t).getTime()) / 60000)
  if (m < 1) return 'agora'; if (m < 60) return `${m} min`; if (m < 1440) return `${Math.round(m / 60)} h`
  return `${Math.round(m / 1440)} d`
}
const errMsg = (e, fb) => e?.response?.data?.error || fb
const firstName = (s) => { const w = String(s || '').replace(/[._]+/g, ' ').trim().split(/\s+/)[0] || ''; return /^[\p{L}]{2,}$/u.test(w) ? w[0].toUpperCase() + w.slice(1).toLowerCase() : '' }
const preview = (text, who = 'ana.souza') => String(text || '').replace(/\{nome\}/g, firstName(who)).replace(/\{usuario\}/g, `@${who}`).replace(/^\s*[,!.]\s*/, '').replace(/\s+([,!.?])/g, '$1').trim()

// Modelos prontos. `flow` são os passos depois da primeira mensagem.
const NO_FLOW = { open_button: '', follow_on: false, follow_text: '', follow_button: '', final_text: '', link_url: '', link_label: '', ask_phone: false, ask_text: '', fallback_reply: '' }
const PUBLIC = 'Te chamei no Direct, {usuario}! 📩\nProntinho, {usuario}! Olha seu Direct 😉\nEnviado, {usuario}! Confere no Direct ✨'
const FALLBACK = 'Oi {usuario}! Me chama aqui no Direct que eu te mando 📩'
const FOLLOW = { follow_on: true, follow_text: 'Falta pouco! ✨ Esse material é só para quem segue o perfil.\n\nSegue lá e toca no botão aqui embaixo que eu te mando 🎉', follow_button: 'Já estou seguindo' }
const ASK = { ask_phone: true, ask_text: 'Quer ajuda para colocar isso em prática? Me manda seu WhatsApp com DDD que a gente te chama 😊' }
const PRESETS = [
  { id: 'link', label: 'Entregar um link', keywords: 'QUERO', dm_text: 'Oi {nome}! 😊\n\nQue bom que você quer. Está tudo pronto, é só tocar aqui 👇', public_reply: PUBLIC, flow: { ...NO_FLOW, open_button: 'Quero o link', final_text: 'Aqui está! ✨', link_label: 'Abrir', fallback_reply: FALLBACK } },
  { id: 'seguidores', label: 'Só para seguidores', keywords: 'QUERO', dm_text: 'Oi {nome}! 😊\n\nSeu material está pronto. Toca no botão que eu te mando 👇', public_reply: PUBLIC, flow: { ...NO_FLOW, open_button: 'Me manda o link', ...FOLLOW, final_text: 'Prontinho! Aqui está ✨', link_label: 'Abrir material', fallback_reply: FALLBACK } },
  { id: 'captar', label: 'Captar WhatsApp', keywords: 'QUERO', dm_text: 'Oi {nome}! 😊\n\nSeu material está pronto. Toca no botão que eu te mando 👇', public_reply: PUBLIC, flow: { ...NO_FLOW, open_button: 'Me manda o link', ...FOLLOW, final_text: 'Prontinho! Aqui está ✨', link_label: 'Abrir material', ...ASK, fallback_reply: FALLBACK } },
  { id: 'preco', label: 'Preço / orçamento', keywords: 'PREÇO, VALOR, QUANTO', dm_text: 'Oi {nome}! Vi que você perguntou o valor 😉 Me conta: é para você mesmo(a) e para quando seria? Assim já te passo o preço certinho.', public_reply: 'Te mandei os valores no Direct, {usuario}!', flow: { ...NO_FLOW, fallback_reply: FALLBACK } },
]
const EMPTY = { name: '', channel: 'instagram', keywords: 'QUERO', match_mode: 'contains', media_id: null, media_caption: null, media_url: null, dm_text: PRESETS[0].dm_text, public_reply: PRESETS[0].public_reply, flow: PRESETS[0].flow, enabled: true }

// ── Demo ──────────────────────────────────────────────────────────────────────
const hAgo = (h) => new Date(Date.now() - h * 3600000).toISOString()
const DEMO = {
  days: 30,
  flowReady: true,
  channels: { instagram: { connected: true, pageName: 'Clínica Sorriso' }, facebook: { connected: false } },
  total: { comments: 214, sent: 198, replied: 87, delivered: 71, phones: 38, failed: 4, skipped: 12, replyRate: 44 },
  triggers: [
    { id: 't1', name: 'Clareamento — Reels', channel: 'instagram', keywords: ['QUERO'], match_mode: 'contains', media_id: 'm1', media_caption: 'Clareamento em 1 sessão ✨ Comente QUERO que te mando os valores', media_url: null, dm_text: 'Oi {nome}! 😊 Aqui estão os valores do clareamento: https://sorriso.app/clareamento\n\nQuer que eu reserve um horário?', public_reply: 'Te chamei no Direct, {usuario}! 📩', flow: { ...PRESETS[2].flow, link_url: 'https://sorriso.app/clareamento', link_label: 'Ver valores' }, enabled: true, stats: { comments: 168, sent: 159, replied: 74, delivered: 71, phones: 38, failed: 2, skipped: 7, replyRate: 47 } },
    { id: 't2', name: 'Qualquer post — preço', channel: 'both', keywords: ['PREÇO', 'VALOR'], match_mode: 'contains', media_id: null, dm_text: 'Oi {nome}! Vi que você perguntou o valor 😉 Me conta qual tratamento te interessa?', public_reply: null, enabled: true, stats: { comments: 46, sent: 39, replied: 13, failed: 2, skipped: 5, replyRate: 33 } },
  ],
  recent: [
    { id: 'e1', channel: 'instagram', from_name: 'ana.souza', comment_text: 'QUERO 🔥', status: 'sent', step: 'delivered', delivered_at: hAgo(0.05), lead_phone: '5511988887777', created_at: hAgo(0.1), replied_at: hAgo(0.05) },
    { id: 'e2', channel: 'instagram', from_name: 'pedro_lima', comment_text: 'quero saber o valor', status: 'sent', created_at: hAgo(0.6) },
    { id: 'e3', channel: 'instagram', from_name: 'julia.r', comment_text: 'Quero!', status: 'skipped', error: 'Já recebeu este Direct nas últimas 24 h.', created_at: hAgo(1.2) },
  ],
}
const DEMO_MEDIA = [
  { id: 'm1', caption: 'Clareamento em 1 sessão ✨ Comente QUERO que te mando os valores', image: null, at: hAgo(30) },
  { id: 'm2', caption: 'Antes e depois — lentes de contato dental', image: null, at: hAgo(80) },
  { id: 'm3', caption: 'Promoção de limpeza em dezembro 🦷', image: null, at: hAgo(150) },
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
function Btn({ children, onClick, tone = 'ghost', disabled, title, type = 'button', ...rest }) {
  const tones = {
    primary: { background: 'linear-gradient(135deg,#FF9A2E,#FF6A1F)', color: '#1A0B02', border: 'none' },
    ghost: { background: 'transparent', color: C.mut, border: `1px solid ${C.bd}` },
    red: { background: 'transparent', color: C.red, border: `1px solid ${C.red}55` },
  }
  return (
    <button type={type} onClick={onClick} disabled={disabled} title={title} className="rf-press" {...rest}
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
function Thumb({ src, size = 44 }) {
  return src
    ? <img src={src} alt="" width={size} height={size} style={{ borderRadius: 10, objectFit: 'cover', flexShrink: 0, border: `1px solid ${C.bd}` }} />
    : <span style={{ width: size, height: size, borderRadius: 10, display: 'grid', placeItems: 'center', background: 'var(--bg)', border: `1px solid ${C.bd}`, flexShrink: 0 }}><ImageIcon size={size / 2.4} color={C.mut} /></span>
}

function Funnel({ total }) {
  const steps = [
    ['Comentários captados', total.comments, C.pur],
    ['Directs enviados', total.sent, C.pink],
    ['Tocaram ou responderam', total.replied, C.org],
    ['Receberam o conteúdo', total.delivered || 0, C.blue],
    ['Deixaram o WhatsApp', total.phones || 0, C.green],
  ]
  const max = Math.max(1, total.comments)
  return (
    <Card glow={C.pink}>
      <p style={{ margin: 0, fontSize: 11, fontWeight: 800, letterSpacing: 0.6, textTransform: 'uppercase', color: C.pink }}>Últimos 30 dias</p>
      <div style={{ display: 'grid', gap: 10, marginTop: 12 }}>
        {steps.map(([label, n, color], i) => (
          <div key={label} style={{ display: 'grid', gridTemplateColumns: 'minmax(110px, 190px) 1fr 60px', gap: 12, alignItems: 'center' }}>
            <span style={{ fontSize: 13, fontWeight: 700 }}>{label}</span>
            <div style={{ height: 12, borderRadius: 8, background: 'var(--border)', overflow: 'hidden' }}>
              <div className="rf-bar-x" style={{ height: '100%', width: `${Math.max(2, (n / max) * 100)}%`, background: color, borderRadius: 8 }} />
            </div>
            <span style={{ fontSize: 20, fontWeight: 900, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}><CountUp value={n} /></span>
            {i === steps.length - 1 && <span style={{ gridColumn: '1 / -1', fontSize: 12.5, color: C.mut }}><b style={{ color: C.green }}>{total.replyRate}%</b> de quem recebeu o Direct tocou no botão ou respondeu{total.failed ? ` · ${total.failed} falharam` : ''}{total.skipped ? ` · ${total.skipped} pulados (repetidos/limite)` : ''}.</span>}
          </div>
        ))}
      </div>
    </Card>
  )
}

function TriggerCard({ t, onToggle, onEdit, onDelete, onPast }) {
  const f = t.flow || {}
  const steps = [f.open_button && `botão “${f.open_button}”`, f.follow_on && 'confere se segue', f.link_url && 'entrega o link', f.ask_phone && 'pede o WhatsApp'].filter(Boolean)
  const ch = CH[t.channel] || CH.instagram
  const Icon = ch.icon
  const s = t.stats || { comments: 0, sent: 0, replied: 0, replyRate: 0 }
  return (
    <Card style={{ padding: 14, opacity: t.enabled ? 1 : 0.65 }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
        <Thumb src={t.media_url} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <b style={{ fontSize: 14.5 }}>{t.name}</b>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10.5, fontWeight: 800, color: ch.color, border: `1px solid ${ch.color}55`, borderRadius: 20, padding: '2px 8px' }}><Icon size={11} /> {ch.label}</span>
            <span style={{ marginLeft: 'auto' }}><Switch label={`Gatilho ${t.name} ligado`} on={t.enabled} onChange={(v) => onToggle(t, v)} /></span>
          </div>
          <p style={{ margin: '4px 0 0', fontSize: 12, color: C.mut, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {t.media_id ? `Post: ${t.media_caption || t.media_id}` : 'Qualquer post'}
          </p>
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 8 }}>
            {(t.keywords || []).map(k => <span key={k} style={{ fontSize: 11.5, fontWeight: 800, color: C.org, background: C.org + '14', border: `1px solid ${C.org}55`, borderRadius: 20, padding: '2px 9px' }}>{k}</span>)}
            <span style={{ fontSize: 11, color: C.mut, alignSelf: 'center' }}>{t.match_mode === 'exact' ? '(comentário exatamente igual)' : '(em qualquer parte do comentário)'}</span>
          </div>
          <p style={{ margin: '10px 0 0', padding: '8px 10px', borderRadius: 12, background: 'var(--bg)', border: `1px solid ${C.bd}`, fontSize: 13, lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>{preview(t.dm_text)}</p>
          {steps.length > 0 && <p style={{ margin: '6px 0 0', fontSize: 12, color: C.mut }}>Depois: {steps.join(' → ')}</p>}
          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 10, fontSize: 12.5, color: C.mut }}>
            <span><b style={{ color: C.tx }}>{s.comments}</b> comentários</span>
            <span><b style={{ color: C.tx }}>{s.sent}</b> Directs</span>
            <span><b style={{ color: C.green }}>{s.replied}</b> responderam ({s.replyRate}%)</span>
            {!!s.phones && <span><b style={{ color: C.green }}>{s.phones}</b> WhatsApps</span>}
            <span style={{ marginLeft: 'auto', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {t.enabled && t.channel !== 'facebook' && <Btn onClick={() => onPast(t)} title="Dispara para quem comentou a palavra nos últimos 7 dias"><Send size={13} /> Enviar para quem já comentou</Btn>}
              <Btn onClick={() => onEdit(t)}><Pencil size={13} /> Editar</Btn>
              <Btn tone="red" onClick={() => onDelete(t)} aria-label={`Apagar ${t.name}`}><Trash2 size={13} /></Btn>
            </span>
          </div>
        </div>
      </div>
    </Card>
  )
}

function MediaPicker({ channel, isDemoMode, value, onPick }) {
  const [items, setItems] = useState(null)
  const [error, setError] = useState(null)
  const load = useCallback(async () => {
    setError(null); setItems(null)
    if (isDemoMode) { setItems(DEMO_MEDIA); return }
    try { const { data } = await api.get(`/comment-dm/media?channel=${channel === 'facebook' ? 'facebook' : 'instagram'}`); setItems(Array.isArray(data) ? data : []) }
    catch (e) { setError(errMsg(e, 'Não foi possível carregar os posts.')); setItems([]) }
  }, [channel, isDemoMode])
  useEffect(() => { load() }, [load])
  return (
    <div>
      {error && <p style={{ margin: '0 0 8px', fontSize: 12.5, color: C.red }}>{error}</p>}
      {!items ? <p style={{ fontSize: 12.5, color: C.mut, display: 'flex', gap: 6, alignItems: 'center' }}><Loader2 size={13} style={SPIN} /> Carregando posts…</p> : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8, maxHeight: 300, overflowY: 'auto' }}>
          <button type="button" aria-pressed={!value} onClick={() => onPick(null)}
            style={{ textAlign: 'left', padding: 10, borderRadius: 12, border: `2px solid ${!value ? C.org : C.bd}`, background: 'var(--bg)', color: C.tx, cursor: 'pointer', fontFamily: F, fontSize: 12.5, fontWeight: 700 }}>
            Qualquer post<br /><span style={{ fontWeight: 500, color: C.mut }}>vale para todos, inclusive os próximos</span>
          </button>
          {items.map(m => (
            <button key={m.id} type="button" aria-pressed={value === m.id} onClick={() => onPick(m)} title={m.caption}
              style={{ textAlign: 'left', padding: 8, borderRadius: 12, border: `2px solid ${value === m.id ? C.org : C.bd}`, background: 'var(--bg)', color: C.tx, cursor: 'pointer', fontFamily: F, display: 'flex', gap: 8, alignItems: 'flex-start' }}>
              <Thumb src={m.image} size={40} />
              <span style={{ fontSize: 11.5, lineHeight: 1.3, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical' }}>{m.caption || 'Sem legenda'}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Prévia: a conversa como a pessoa vê no Direct ─────────────────────────────
function Bubble({ me, children, buttons = [] }) {
  return (
    <div style={{ justifySelf: me ? 'end' : 'start', maxWidth: '86%', borderRadius: 18, padding: '10px 12px', fontSize: 13, lineHeight: 1.4, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', ...(me ? { background: '#4F5BFF', color: '#fff' } : { background: C.card, border: `1px solid ${C.bd}`, color: C.tx }) }}>
      {children}
      {buttons.map(b => <span key={b} style={{ display: 'block', marginTop: 8, padding: '7px 12px', borderRadius: 10, background: 'var(--bg)', border: `1px solid ${C.bd}`, textAlign: 'center', fontWeight: 700, fontSize: 12.5 }}>{b}</span>)}
    </div>
  )
}
const Note = ({ children }) => <span style={{ justifySelf: 'center', textAlign: 'center', fontSize: 11, color: C.mut }}>{children}</span>

function Preview({ d, publicOn }) {
  const f = d.flow
  const pub = publicOn ? String(d.public_reply || '').split('\n').find(l => l.trim()) : ''
  return (
    <div aria-label="Prévia" style={{ borderRadius: 18, border: `1px solid ${C.bd}`, background: 'var(--bg)', padding: 14, alignSelf: 'start' }}>
      <p style={{ margin: '0 0 10px', fontSize: 11, fontWeight: 800, letterSpacing: 0.5, textTransform: 'uppercase', color: C.mut }}>Como chega para @ana.souza</p>
      <div style={{ display: 'grid', gap: 8 }}>
        <Note>💬 comentou <b>{String(d.keywords).split(',')[0].trim() || 'QUERO'}</b> no seu post</Note>
        {pub && <Note>↳ resposta no post: {preview(pub)}</Note>}
        <Bubble buttons={f.open_button ? [f.open_button] : f.link_url ? [f.link_label || 'Abrir link'] : []}>{preview(d.dm_text) || '…'}</Bubble>
        {f.open_button && <Bubble me>{f.open_button}</Bubble>}
        {f.open_button && f.follow_on && d.channel !== 'facebook' && (
          <>
            <Note>se ainda não segue o perfil:</Note>
            <Bubble buttons={[f.follow_button || 'Já estou seguindo']}>{preview(f.follow_text)}</Bubble>
            <Bubble me>{f.follow_button || 'Já estou seguindo'}</Bubble>
          </>
        )}
        {f.open_button && <Bubble buttons={f.link_url || f.link_label ? [f.link_label || 'Abrir link'] : []}>{preview(f.final_text) || 'Prontinho! Aqui está 👇'}</Bubble>}
        {f.open_button && f.ask_phone && (
          <>
            <Bubble>{preview(f.ask_text)}</Bubble>
            <Bubble me>(11) 98888-7777</Bubble>
            <Note>✅ o WhatsApp entra na ficha do lead em Clientes</Note>
          </>
        )}
      </div>
    </div>
  )
}

function Step({ n, title, on, onToggle, children }) {
  return (
    <div style={{ border: `1px solid ${C.bd}`, borderRadius: 14, padding: 12, display: 'grid', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span aria-hidden="true" style={{ width: 22, height: 22, borderRadius: '50%', display: 'grid', placeItems: 'center', fontSize: 11.5, fontWeight: 800, background: C.org + '22', color: C.org, flexShrink: 0 }}>{n}</span>
        <b style={{ fontSize: 13.5, flex: 1 }}>{title}</b>
        {onToggle && <Switch label={title} on={on} onChange={onToggle} />}
      </div>
      {(!onToggle || on) && children}
    </div>
  )
}

function Editor({ initial, isDemoMode, saving, flowReady, blocked, onSave, onCancel }) {
  const [d, setD] = useState(() => {
    const base = { ...EMPTY, ...initial }
    return { ...base, keywords: Array.isArray(base.keywords) ? base.keywords.join(', ') : base.keywords, public_reply: base.public_reply || '',
      flow: initial ? { ...NO_FLOW, ...Object.fromEntries(Object.entries(initial.flow || {}).filter(([, v]) => v != null)) } : { ...EMPTY.flow } }
  })
  const [preset, setPreset] = useState(initial ? null : PRESETS[0].id)
  const [publicOn, setPublicOn] = useState(initial ? !!initial.public_reply : true)
  const [picking, setPicking] = useState(false)
  const [error, setError] = useState(null)
  const set = (k, v) => setD(x => ({ ...x, [k]: v }))
  const setF = (k, v) => setD(x => ({ ...x, flow: { ...x.flow, [k]: v } }))
  const f = d.flow
  const buttons = !!f.open_button
  const usePreset = (p) => { setPreset(p.id); setPublicOn(true); setD(x => ({ ...x, keywords: p.keywords, dm_text: p.dm_text, public_reply: p.public_reply, flow: { ...p.flow, link_url: x.flow.link_url } })) }
  const submit = (e) => {
    e.preventDefault()
    if (buttons && !f.open_button.trim()) { setError('Escreva o texto do botão da primeira mensagem.'); return }
    if (buttons && !f.link_url.trim() && !f.final_text.trim()) { setError('Escreva o que a pessoa recebe depois de tocar no botão, ou coloque o link.'); return }
    // Modelo de link salvo sem trocar nada: a pessoa receberia "Aqui está" sem conteúdo.
    if (buttons && preset && !f.link_url.trim() && f.final_text === PRESETS.find(p => p.id === preset)?.flow.final_text) { setError('Coloque o link que a pessoa vai receber (site, PDF no Drive, WhatsApp…).'); return }
    setError(null)
    onSave({
      name: d.name || `Comente ${String(d.keywords).split(',')[0].trim()}`,
      channel: d.channel, keywords: d.keywords, match_mode: d.match_mode,
      media_id: d.media_id || null, media_caption: d.media_caption || null, media_url: d.media_url || null,
      dm_text: d.dm_text, public_reply: publicOn ? (d.public_reply || '') : '', enabled: d.enabled,
      // Banco ainda sem a coluna dos passos: salva como mensagem simples.
      ...(flowReady ? { flow: buttons ? f : { ...f, follow_on: false, ask_phone: false, final_text: '' } } : {}),
    })
  }
  const area = (label, value, onChange, rows = 3) => <textarea aria-label={label} rows={rows} value={value || ''} onChange={(e) => onChange(e.target.value)} style={{ ...inputStyle, resize: 'vertical' }} />
  const input = (label, value, onChange, props = {}) => <input aria-label={label} value={value || ''} onChange={(e) => onChange(e.target.value)} style={inputStyle} {...props} />
  const linkFields = (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr)', gap: 10 }}>
      <Field label="Link">{input('Link', f.link_url, (v) => setF('link_url', v), { placeholder: 'https://…', inputMode: 'url' })}</Field>
      <Field label="Texto do botão">{input('Texto do botão do link', f.link_label, (v) => setF('link_label', v), { maxLength: 20, placeholder: 'Abrir' })}</Field>
    </div>
  )
  return (
    <Card glow={C.org}>
      <form onSubmit={submit} style={{ display: 'grid', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: 16 }}>{initial?.id ? 'Editar gatilho' : 'Novo gatilho'}</h3>
          <button type="button" aria-label="Fechar" onClick={onCancel} style={{ marginLeft: 'auto', background: 'none', border: 'none', color: C.mut, cursor: 'pointer' }}><X size={18} /></button>
        </div>
        {!initial?.id && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: 12, color: C.mut }}><Sparkles size={12} style={{ verticalAlign: -1 }} /> Modelos:</span>
            {PRESETS.map(p => <Btn key={p.id} aria-pressed={preset === p.id} tone={preset === p.id ? 'primary' : 'ghost'} onClick={() => usePreset(p)}>{p.label}</Btn>)}
          </div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 16 }}>
          <div style={{ display: 'grid', gap: 12, alignContent: 'start', minWidth: 0 }}>
            <Step n={1} title="A pessoa comenta">
              <Field label="Palavras-chave" hint="Separe por vírgula. Maiúscula, acento e emoji não importam.">{input('Palavras-chave', d.keywords, (v) => set('keywords', v))}</Field>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <Segmented label="Canal" size="sm" accent={C.pink} value={d.channel} onChange={(v) => { set('channel', v); set('media_id', null); set('media_caption', null); set('media_url', null) }}
                  options={[['instagram', 'Instagram'], ['facebook', 'Facebook'], ['both', 'Os dois']]} />
                <Segmented label="Como comparar" size="sm" accent={C.org} value={d.match_mode} onChange={(v) => set('match_mode', v)}
                  options={[['contains', 'Contém a palavra'], ['exact', 'Só a palavra']]} />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 700 }}>Post</span>
                <span style={{ fontSize: 12.5, color: C.mut, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>{d.media_id ? (d.media_caption || d.media_id) : 'Qualquer post'}</span>
                {d.channel !== 'both' && <Btn onClick={() => setPicking(p => !p)}>{picking ? 'Fechar' : 'Escolher post'}</Btn>}
              </div>
              {picking && d.channel !== 'both' && (
                <MediaPicker channel={d.channel} isDemoMode={isDemoMode} value={d.media_id}
                  onPick={(m) => { setD(x => ({ ...x, media_id: m?.id || null, media_caption: m?.caption || null, media_url: m?.image || null })); setPicking(false) }} />
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Switch label="Responder também no comentário" on={publicOn} onChange={setPublicOn} />
                <span style={{ fontSize: 13 }}>Responder também no comentário (público)</span>
              </div>
              {publicOn && <Field label="Respostas no comentário" hint="Uma por linha. O CRM sorteia para não repetir sempre a mesma.">{area('Resposta pública', d.public_reply, (v) => set('public_reply', v))}</Field>}
            </Step>

            <Step n={2} title="Recebe a primeira mensagem no Direct">
              <Field label="Mensagem no Direct" hint="Variáveis: {nome} (primeiro nome) e {usuario} (@ da pessoa).">{area('Mensagem no Direct', d.dm_text, (v) => set('dm_text', v), 4)}</Field>
              {flowReady && (
                <>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Switch label="Primeira mensagem com botão" on={buttons} onChange={(v) => setF('open_button', v ? 'Quero o link' : '')} />
                    <span style={{ fontSize: 13 }}>Com botão (o toque abre a conversa e libera os próximos passos)</span>
                  </div>
                  {blocked && buttons && (
                    <p role="note" style={{ margin: 0, fontSize: 12.5, lineHeight: 1.45, color: C.yellow }}>
                      <AlertTriangle size={13} style={{ verticalAlign: -2 }} /> Sem a aprovação da Meta, quem não tem função no app toca no botão e não recebe o resto. Para o público, desligue o botão e coloque o link aqui.
                    </p>
                  )}
                  {buttons ? <Field label="Botão">{input('Botão da primeira mensagem', f.open_button, (v) => setF('open_button', v || ' '), { maxLength: 20 })}</Field> : linkFields}
                </>
              )}
            </Step>

            {flowReady && buttons && (
              <>
                {d.channel !== 'facebook' && (
                  <Step n={3} title="Só para quem segue o perfil" on={f.follow_on} onToggle={(v) => setD(x => ({ ...x, flow: { ...x.flow, ...(v ? { ...FOLLOW, ...(x.flow.follow_text ? { follow_text: x.flow.follow_text, follow_button: x.flow.follow_button } : {}) } : { follow_on: false }) } }))}>
                    <Field label="Mensagem para quem ainda não segue" hint="O CRM confere no Instagram. Quem já segue pula este passo; quem não segue só recebe depois de seguir (o CRM percebe sozinho em até 2 minutos).">{area('Mensagem para seguir', f.follow_text, (v) => setF('follow_text', v))}</Field>
                    <Field label="Botão">{input('Botão de quem seguiu', f.follow_button, (v) => setF('follow_button', v), { maxLength: 20 })}</Field>
                  </Step>
                )}
                <Step n={d.channel === 'facebook' ? 3 : 4} title="Recebe o conteúdo">
                  <Field label="Mensagem">{area('Mensagem final', f.final_text, (v) => setF('final_text', v), 2)}</Field>
                  {linkFields}
                </Step>
                <Step n={d.channel === 'facebook' ? 4 : 5} title="Pedir o WhatsApp da pessoa" on={f.ask_phone} onToggle={(v) => setD(x => ({ ...x, flow: { ...x.flow, ask_phone: v, ask_text: x.flow.ask_text || ASK.ask_text } }))}>
                  <Field label="Mensagem" hint="O número que ela responder entra na ficha dela em Clientes.">{area('Mensagem que pede o WhatsApp', f.ask_text, (v) => setF('ask_text', v), 3)}</Field>
                </Step>
              </>
            )}
            {flowReady && (
              <Field label="Se a Meta recusar o Direct, responder no comentário:" hint="Deixe vazio para não responder nada. O lead é salvo no CRM de qualquer jeito.">
                {input('Resposta quando o Direct falha', f.fallback_reply, (v) => setF('fallback_reply', v))}
              </Field>
            )}
            <Field label="Nome do gatilho" hint="Vira etiqueta no lead, para você saber de onde ele veio.">{input('Nome do gatilho', d.name, (v) => set('name', v), { placeholder: 'Ex.: Guia de Natal — Reels' })}</Field>
          </div>
          <Preview d={d} publicOn={publicOn} />
        </div>
        {error && <p role="alert" style={{ margin: 0, fontSize: 13, fontWeight: 700, color: C.red }}>{error}</p>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <Btn onClick={onCancel}>Cancelar</Btn>
          <Btn type="submit" tone="primary" disabled={saving}>{saving ? <Loader2 size={14} style={SPIN} /> : <Save size={14} />} Salvar gatilho</Btn>
        </div>
      </form>
    </Card>
  )
}

// ── Página ────────────────────────────────────────────────────────────────────
export function CommentDm() {
  const { isDemoMode } = useAuth()
  const { toastEl, showToast } = useUndoToast()
  const [data, setData] = useState(null)
  const [missing, setMissing] = useState(false)
  const [editing, setEditing] = useState(null) // null | {} (novo) | trigger
  const [saving, setSaving] = useState(false)
  const [access, setAccess] = useState('unknown') // a Meta já deixa mandar Direct para qualquer pessoa?

  const load = useCallback(async () => {
    if (isDemoMode) { setData(d => d || DEMO); return }
    try { const { data: s } = await api.get('/comment-dm/summary'); setData(s); setMissing(false) }
    catch (e) {
      if (e?.response?.data?.code === 'migration_missing') setMissing(true)
      else showToast('Não foi possível carregar o "Comente e receba".')
    }
  }, [isDemoMode, showToast])
  useEffect(() => { load() }, [load])
  useEffect(() => {
    if (isDemoMode) return
    api.get('/comment-dm/access').then(({ data: a }) => setAccess(a?.state || 'unknown')).catch(() => {})
  }, [isDemoMode])

  useEffect(() => {
    if (isDemoMode) return undefined
    authenticateSocket()
    const on = (e) => {
      const f = e?.finished
      if (f?.error) showToast(`O envio parou: ${f.error}`)
      else if (f) showToast(f.matched ? `Terminei: ${f.sent} Direct(s) enviado(s)${f.failed ? `, ${f.failed} recusado(s) pela Meta` : ''}.` : 'Nenhum comentário novo com a palavra-chave nos últimos 7 dias.')
      load()
    }
    socket.on('comment_dm', on)
    return () => { socket.off('comment_dm', on) }
  }, [isDemoMode, load, showToast])

  const save = async (body) => {
    if (isDemoMode) {
      const kw = String(body.keywords).split(',').map(s => s.trim()).filter(Boolean)
      setData(d => {
        const row = { ...editing, ...body, keywords: kw, public_reply: body.public_reply || null, id: editing?.id || `t${Date.now()}`, stats: editing?.stats || { comments: 0, sent: 0, replied: 0, replyRate: 0 } }
        return { ...d, triggers: editing?.id ? d.triggers.map(t => (t.id === row.id ? row : t)) : [row, ...d.triggers] }
      })
      setEditing(null); showToast('Gatilho salvo (modo demo).'); return
    }
    setSaving(true)
    try {
      if (editing?.id) await api.put(`/comment-dm/triggers/${editing.id}`, body)
      else await api.post('/comment-dm/triggers', body)
      setEditing(null); showToast('Gatilho salvo. Já está valendo para os próximos comentários.'); load()
    } catch (e) { showToast(errMsg(e, 'Não foi possível salvar.')) }
    finally { setSaving(false) }
  }

  const toggle = async (t, enabled) => {
    setData(d => ({ ...d, triggers: d.triggers.map(x => (x.id === t.id ? { ...x, enabled } : x)) }))
    if (isDemoMode) return
    try { await api.put(`/comment-dm/triggers/${t.id}`, { enabled }) }
    catch (e) { setData(d => ({ ...d, triggers: d.triggers.map(x => (x.id === t.id ? { ...x, enabled: !enabled } : x)) })); showToast(errMsg(e, 'Não foi possível salvar.')) }
  }

  const remove = async (t) => {
    if (!window.confirm(`Apagar o gatilho "${t.name}"? O histórico de comentários continua nos números.`)) return
    setData(d => ({ ...d, triggers: d.triggers.filter(x => x.id !== t.id) }))
    if (isDemoMode) { showToast('Gatilho apagado (modo demo).'); return }
    try { await api.delete(`/comment-dm/triggers/${t.id}`); showToast('Gatilho apagado.') }
    catch (e) { showToast(errMsg(e, 'Não foi possível apagar.')); load() }
  }

  const batch = async (url, question) => {
    if (!window.confirm(question)) return
    if (isDemoMode) { showToast('No modo demo nada é enviado.'); return }
    try { await api.post(url); showToast('Enviando aos poucos. Aviso aqui quando terminar.') }
    catch (e) { showToast(errMsg(e, 'Não foi possível enviar.')) }
  }
  const past = (t) => batch(`/comment-dm/triggers/${t.id}/past`, `Mandar o Direct de "${t.name}" para todo mundo que comentou a palavra-chave nos últimos 7 dias? Quem já recebeu não recebe de novo.`)

  const title = 'Comente e receba'
  const subtitle = 'Quem comenta a palavra-chave no seu post recebe a mensagem no Direct na hora'
  const kf = <style>{'@keyframes spin{to{transform:rotate(360deg)}}'}</style>

  if (missing) {
    return (
      <Layout title={title} subtitle={subtitle}>
        <Card glow={C.yellow} style={{ maxWidth: 640 }}>
          <Database size={22} color={C.yellow} />
          <h2 style={{ margin: '8px 0 6px', fontSize: 18 }}>Falta ativar no banco</h2>
          <p style={{ margin: 0, fontSize: 14, color: C.mut, lineHeight: 1.5 }}>Rode o arquivo <code>supabase/comment_dm.sql</code> no Supabase (SQL Editor → New query → colar → Run) e recarregue esta página.</p>
          <div style={{ marginTop: 14 }}><Btn tone="primary" onClick={load}><RefreshCw size={14} /> Já rodei, recarregar</Btn></div>
        </Card>
        {toastEl}{kf}
      </Layout>
    )
  }
  if (!data) {
    return (
      <Layout title={title} subtitle={subtitle}>
        <p style={{ fontFamily: F, color: C.mut, display: 'flex', gap: 8, alignItems: 'center' }}><Loader2 size={16} style={SPIN} /> Carregando…</p>
        {toastEl}{kf}
      </Layout>
    )
  }

  const ig = data.channels?.instagram?.connected, fb = data.channels?.facebook?.connected
  return (
    <Layout title={title} subtitle={subtitle}>
      <div style={{ display: 'grid', gap: 14, fontFamily: F, color: C.tx }}>
        <Card style={{ padding: 14 }}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            {[['instagram', ig], ['facebook', fb]].map(([k, on]) => {
              const ch = CH[k]; const Icon = ch.icon
              return (
                <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700, padding: '5px 10px', borderRadius: 20, border: `1px solid ${on ? ch.color + '66' : C.bd}`, color: on ? C.tx : C.mut }}>
                  <Icon size={14} color={on ? ch.color : C.mut} /> {ch.label}: {on ? `conectado${data.channels[k].pageName ? ` (${data.channels[k].pageName})` : ''}` : 'não conectado'}
                </span>
              )
            })}
            {(!ig || !fb) && <Link to="/integrations" style={{ fontSize: 12.5, fontWeight: 700, color: C.org }}>Conectar em Integrações →</Link>}
            <span style={{ marginLeft: 'auto' }}>{!editing && <Btn tone="primary" onClick={() => setEditing({})}><Plus size={14} /> Novo gatilho</Btn>}</span>
          </div>
        </Card>

        {!isDemoMode && <InstagramLoginCard onChange={load} />}
        {!data.flowReady && (
          <Card glow={C.yellow} style={{ padding: 14 }}>
            <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5 }}><Database size={15} color={C.yellow} style={{ verticalAlign: -2 }} /> <b>Falta um passo no banco.</b> Rode <code>supabase/comment_dm_fluxo.sql</code> no Supabase (SQL Editor) para liberar botão, checagem de seguidor, link e pedido de WhatsApp.</p>
          </Card>
        )}
        {access === 'blocked' && (
          <Card glow={C.yellow} style={{ padding: 14 }}>
            <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55 }}>
              <AlertTriangle size={15} color={C.yellow} style={{ verticalAlign: -2 }} /> <b>Para o público, por enquanto só a primeira mensagem funciona.</b> Até aprovar o app do RiseFlow, a Meta não avisa o CRM quando a pessoa toca no botão nem informa se ela segue o perfil.
              Até lá, use a primeira mensagem <b>sem botão de resposta e com o link direto</b>. Quem comentar entra em Clientes como lead.
            </p>
          </Card>
        )}

        <Funnel total={data.total} />

        {editing && <Editor key={editing.id || 'new'} initial={editing.id ? editing : null} isDemoMode={isDemoMode} saving={saving} flowReady={!!data.flowReady} blocked={access === 'blocked'} onSave={save} onCancel={() => setEditing(null)} />}

        {data.triggers.length === 0 && !editing ? (
          <Card>
            <MessageCircleHeart size={22} color={C.pink} />
            <h3 style={{ margin: '8px 0 4px', fontSize: 16 }}>Crie seu primeiro gatilho</h3>
            <p style={{ margin: 0, fontSize: 13.5, color: C.mut, lineHeight: 1.5 }}>Escreva na legenda do post algo como <b>"Comente QUERO que eu te mando no Direct"</b>. Cada pessoa que comentar recebe a mensagem na hora — e a conversa continua no Chat.</p>
            <div style={{ marginTop: 12 }}><Btn tone="primary" onClick={() => setEditing({})}><Plus size={14} /> Novo gatilho</Btn></div>
          </Card>
        ) : (
          <div style={{ display: 'grid', gap: 12 }}>
            {data.triggers.map(t => <TriggerCard key={t.id} t={t} onToggle={toggle} onEdit={(x) => setEditing(x)} onDelete={remove} onPast={past} />)}
          </div>
        )}

        <Card>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', margin: '0 0 10px' }}>
            <h3 style={{ margin: 0, fontSize: 15, flex: 1 }}>Últimos comentários</h3>
            {data.recent.some(e => e.status === 'failed' && e.channel === 'instagram') && (
              <Btn onClick={() => batch('/comment-dm/retry-failed', 'Tentar de novo os Directs que falharam nos últimos 7 dias?')}><RefreshCw size={13} /> Tentar de novo os que falharam</Btn>
            )}
          </div>
          {data.recent.length === 0 ? <p style={{ margin: 0, fontSize: 13, color: C.mut }}>Nenhum comentário com palavra-chave ainda.</p> : (
            <div style={{ display: 'grid', gap: 8 }}>
              {data.recent.map(e => {
                const st = STATUS[e.status] || STATUS.processing; const Icon = st.icon
                return (
                  <div key={e.id} style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 13, flexWrap: 'wrap' }}>
                    <Icon size={15} color={st.color} />
                    <b>{!e.from_name ? 'Alguém' : e.channel === 'instagram'
                      ? <a href={`https://www.instagram.com/${encodeURIComponent(String(e.from_name).replace(/^@/, ''))}/`} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>@{String(e.from_name).replace(/^@/, '')}</a>
                      : e.from_name}</b>
                    <span style={{ color: C.mut, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 260 }}>“{e.comment_text}”</span>
                    <span style={{ fontSize: 11.5, color: st.color, fontWeight: 700 }}>{st.label}</span>
                    {e.replied_at && <span style={{ fontSize: 11.5, color: C.green, fontWeight: 700 }}><Send size={11} style={{ verticalAlign: -1 }} /> respondeu</span>}
                    {e.step === 'follow' && <span style={{ fontSize: 11.5, color: C.org, fontWeight: 700 }}><UserPlus size={11} style={{ verticalAlign: -1 }} /> falta seguir</span>}
                    {e.delivered_at && e.step && <span style={{ fontSize: 11.5, color: C.blue, fontWeight: 700 }}><CheckCircle2 size={11} style={{ verticalAlign: -1 }} /> recebeu o conteúdo</span>}
                    {e.lead_phone && <span style={{ fontSize: 11.5, color: C.green, fontWeight: 700 }}><Phone size={11} style={{ verticalAlign: -1 }} /> deixou o WhatsApp</span>}
                    {e.error && <span style={{ fontSize: 11.5, color: C.mut }}>— {e.error}</span>}
                    <span style={{ marginLeft: 'auto', fontSize: 11.5, color: C.mut }}>{ago(e.created_at)}</span>
                  </div>
                )
              })}
            </div>
          )}
        </Card>

        <p style={{ margin: 0, fontSize: 12, color: C.mut, display: 'flex', gap: 6, lineHeight: 1.5 }}>
          <Info size={14} style={{ flexShrink: 0, marginTop: 2 }} />
          Regras da Meta: uma mensagem privada por comentário, até 7 dias depois dele; as próximas só depois que ela tocar no botão ou responder.
          Os comentários são lidos a cada 2 minutos. Perguntas que ela escrever vão para o Chat, com a IA ou o atendente.
        </p>
      </div>
      {toastEl}{kf}
    </Layout>
  )
}

export default CommentDm
