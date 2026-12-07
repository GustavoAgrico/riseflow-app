// "Comente QUERO e receba no Direct" (server/commentDm.js, /api/comment-dm).
// Quem comenta a palavra-chave num post recebe a mensagem no Direct/Messenger na hora
// (resposta privada oficial da Meta). Métrica: comentários → Directs → conversas iniciadas.
import React, { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  MessageCircleHeart, Instagram, Facebook, Plus, Pencil, Trash2, Save, X, Loader2, Image as ImageIcon,
  CheckCircle2, XCircle, MinusCircle, Database, Info, Send, Sparkles, RefreshCw,
} from 'lucide-react'
import { Layout } from '@components/Layout/Layout'
import { CountUp, Segmented } from '@components/motion'
import { useUndoToast } from '@components/UndoToast'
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

// Modelos prontos para começar rápido.
const PRESETS = [
  { id: 'link', label: 'Link no Direct', keywords: 'QUERO', dm_text: 'Oi {nome}! 😊 Que bom que você quer saber mais. Aqui está o link: https://\n\nQualquer dúvida, é só responder esta mensagem.', public_reply: 'Te chamei no Direct, {usuario}! 📩' },
  { id: 'preco', label: 'Preço / orçamento', keywords: 'PREÇO, VALOR, QUANTO', dm_text: 'Oi {nome}! Vi que você perguntou o valor 😉 Me conta: é para você mesmo(a) e para quando seria? Assim já te passo o preço certinho.', public_reply: 'Te mandei os valores no Direct, {usuario}!' },
  { id: 'cupom', label: 'Cupom de desconto', keywords: 'EU QUERO, CUPOM', dm_text: 'Oi {nome}! 🎁 Seu cupom é: BEMVINDO10 (10% de desconto, válido por 7 dias). Quer que eu já reserve um horário para você?', public_reply: 'Cupom enviado no seu Direct, {usuario}! 🎁' },
]
const EMPTY = { name: '', channel: 'instagram', keywords: 'QUERO', match_mode: 'contains', media_id: null, media_caption: null, media_url: null, dm_text: PRESETS[0].dm_text, public_reply: PRESETS[0].public_reply, enabled: true }

// ── Demo ──────────────────────────────────────────────────────────────────────
const hAgo = (h) => new Date(Date.now() - h * 3600000).toISOString()
const DEMO = {
  days: 30,
  channels: { instagram: { connected: true, pageName: 'Clínica Sorriso' }, facebook: { connected: false } },
  total: { comments: 214, sent: 198, replied: 87, failed: 4, skipped: 12, replyRate: 44 },
  triggers: [
    { id: 't1', name: 'Clareamento — Reels', channel: 'instagram', keywords: ['QUERO'], match_mode: 'contains', media_id: 'm1', media_caption: 'Clareamento em 1 sessão ✨ Comente QUERO que te mando os valores', media_url: null, dm_text: 'Oi {nome}! 😊 Aqui estão os valores do clareamento: https://sorriso.app/clareamento\n\nQuer que eu reserve um horário?', public_reply: 'Te chamei no Direct, {usuario}! 📩', enabled: true, stats: { comments: 168, sent: 159, replied: 74, failed: 2, skipped: 7, replyRate: 47 } },
    { id: 't2', name: 'Qualquer post — preço', channel: 'both', keywords: ['PREÇO', 'VALOR'], match_mode: 'contains', media_id: null, dm_text: 'Oi {nome}! Vi que você perguntou o valor 😉 Me conta qual tratamento te interessa?', public_reply: null, enabled: true, stats: { comments: 46, sent: 39, replied: 13, failed: 2, skipped: 5, replyRate: 33 } },
  ],
  recent: [
    { id: 'e1', channel: 'instagram', from_name: 'ana.souza', comment_text: 'QUERO 🔥', status: 'sent', created_at: hAgo(0.1), replied_at: hAgo(0.05) },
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
    ['Responderam o Direct', total.replied, C.green],
  ]
  const max = Math.max(1, total.comments)
  return (
    <Card glow={C.pink}>
      <p style={{ margin: 0, fontSize: 11, fontWeight: 800, letterSpacing: 0.6, textTransform: 'uppercase', color: C.pink }}>Últimos 30 dias</p>
      <div style={{ display: 'grid', gap: 10, marginTop: 12 }}>
        {steps.map(([label, n, color], i) => (
          <div key={label} style={{ display: 'grid', gridTemplateColumns: '190px 1fr 70px', gap: 12, alignItems: 'center' }}>
            <span style={{ fontSize: 13, fontWeight: 700 }}>{label}</span>
            <div style={{ height: 12, borderRadius: 8, background: 'var(--border)', overflow: 'hidden' }}>
              <div className="rf-bar-x" style={{ height: '100%', width: `${Math.max(2, (n / max) * 100)}%`, background: color, borderRadius: 8 }} />
            </div>
            <span style={{ fontSize: 20, fontWeight: 900, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}><CountUp value={n} /></span>
            {i === 2 && <span style={{ gridColumn: '1 / -1', fontSize: 12.5, color: C.mut }}><b style={{ color: C.green }}>{total.replyRate}%</b> de quem recebeu o Direct começou uma conversa{total.failed ? ` · ${total.failed} falharam` : ''}{total.skipped ? ` · ${total.skipped} pulados (repetidos/limite)` : ''}.</span>}
          </div>
        ))}
      </div>
    </Card>
  )
}

function TriggerCard({ t, onToggle, onEdit, onDelete }) {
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
          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 10, fontSize: 12.5, color: C.mut }}>
            <span><b style={{ color: C.tx }}>{s.comments}</b> comentários</span>
            <span><b style={{ color: C.tx }}>{s.sent}</b> Directs</span>
            <span><b style={{ color: C.green }}>{s.replied}</b> responderam ({s.replyRate}%)</span>
            <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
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

function Editor({ initial, isDemoMode, saving, onSave, onCancel }) {
  const [d, setD] = useState(() => ({ ...EMPTY, ...initial, keywords: Array.isArray(initial?.keywords) ? initial.keywords.join(', ') : (initial?.keywords ?? EMPTY.keywords) }))
  const [publicOn, setPublicOn] = useState(initial ? !!initial.public_reply : true)
  const [picking, setPicking] = useState(false)
  const set = (k, v) => setD(x => ({ ...x, [k]: v }))
  const usePreset = (p) => setD(x => ({ ...x, keywords: p.keywords, dm_text: p.dm_text, public_reply: p.public_reply, name: x.name || p.label }))
  const submit = (e) => {
    e.preventDefault()
    onSave({
      name: d.name || `Comente ${String(d.keywords).split(',')[0].trim()}`,
      channel: d.channel, keywords: d.keywords, match_mode: d.match_mode,
      media_id: d.media_id || null, media_caption: d.media_caption || null, media_url: d.media_url || null,
      dm_text: d.dm_text, public_reply: publicOn ? (d.public_reply || '') : '', enabled: d.enabled,
    })
  }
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
            {PRESETS.map(p => <Btn key={p.id} onClick={() => usePreset(p)}>{p.label}</Btn>)}
          </div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          <Field label="Nome do gatilho"><input aria-label="Nome do gatilho" value={d.name} onChange={(e) => set('name', e.target.value)} placeholder="Ex.: Clareamento — Reels" style={inputStyle} /></Field>
          <Field label="Palavras-chave" hint="Separe por vírgula. Maiúscula, acento e emoji não importam.">
            <input aria-label="Palavras-chave" value={d.keywords} onChange={(e) => set('keywords', e.target.value)} style={inputStyle} />
          </Field>
        </div>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <Segmented label="Canal" size="sm" accent={C.pink} value={d.channel} onChange={(v) => { set('channel', v); set('media_id', null); set('media_caption', null); set('media_url', null) }}
            options={[['instagram', 'Instagram'], ['facebook', 'Facebook'], ['both', 'Os dois']]} />
          <Segmented label="Como comparar" size="sm" accent={C.org} value={d.match_mode} onChange={(v) => set('match_mode', v)}
            options={[['contains', 'Contém a palavra'], ['exact', 'Só a palavra']]} />
        </div>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 700 }}>Post</span>
            <span style={{ fontSize: 12.5, color: C.mut, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>{d.media_id ? (d.media_caption || d.media_id) : 'Qualquer post'}</span>
            {d.channel !== 'both' && <Btn onClick={() => setPicking(p => !p)}>{picking ? 'Fechar' : 'Escolher post'}</Btn>}
          </div>
          {picking && d.channel !== 'both' && (
            <MediaPicker channel={d.channel} isDemoMode={isDemoMode} value={d.media_id}
              onPick={(m) => { setD(x => ({ ...x, media_id: m?.id || null, media_caption: m?.caption || null, media_url: m?.image || null })); setPicking(false) }} />
          )}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
          <div style={{ display: 'grid', gap: 12 }}>
            <Field label="Mensagem no Direct" hint="Variáveis: {nome} (primeiro nome) e {usuario} (@ da pessoa). Vai uma única vez por comentário.">
              <textarea aria-label="Mensagem no Direct" rows={5} value={d.dm_text} onChange={(e) => set('dm_text', e.target.value)} style={{ ...inputStyle, resize: 'vertical' }} />
            </Field>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                <Switch label="Responder também no comentário" on={publicOn} onChange={setPublicOn} />
                <span style={{ fontSize: 13 }}>Responder também no comentário (público)</span>
              </div>
              {publicOn && <input aria-label="Resposta pública" value={d.public_reply || ''} onChange={(e) => set('public_reply', e.target.value)} style={inputStyle} />}
            </div>
          </div>
          <div aria-label="Prévia" style={{ borderRadius: 18, border: `1px solid ${C.bd}`, background: 'var(--bg)', padding: 14 }}>
            <p style={{ margin: '0 0 10px', fontSize: 11, fontWeight: 800, letterSpacing: 0.5, textTransform: 'uppercase', color: C.mut }}>Como chega para @ana.souza</p>
            <div style={{ display: 'grid', gap: 8 }}>
              <span style={{ justifySelf: 'start', maxWidth: '85%', fontSize: 12.5, padding: '6px 10px', borderRadius: 14, background: C.card, border: `1px solid ${C.bd}` }}>💬 comentou: <b>{String(d.keywords).split(',')[0].trim() || 'QUERO'}</b></span>
              <span style={{ justifySelf: 'end', maxWidth: '85%', fontSize: 13, padding: '8px 12px', borderRadius: 16, background: `linear-gradient(135deg, ${C.pur}, ${C.pink})`, color: '#fff', whiteSpace: 'pre-wrap', lineHeight: 1.4 }}>{preview(d.dm_text) || '…'}</span>
              {publicOn && d.public_reply && <span style={{ justifySelf: 'start', fontSize: 12, color: C.mut }}>↳ resposta no post: {preview(d.public_reply)}</span>}
            </div>
          </div>
        </div>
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
    if (isDemoMode) return undefined
    authenticateSocket()
    const on = () => load()
    socket.on('comment_dm', on)
    return () => { socket.off('comment_dm', on) }
  }, [isDemoMode, load])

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

        <Funnel total={data.total} />

        {editing && <Editor key={editing.id || 'new'} initial={editing.id ? editing : null} isDemoMode={isDemoMode} saving={saving} onSave={save} onCancel={() => setEditing(null)} />}

        {data.triggers.length === 0 && !editing ? (
          <Card>
            <MessageCircleHeart size={22} color={C.pink} />
            <h3 style={{ margin: '8px 0 4px', fontSize: 16 }}>Crie seu primeiro gatilho</h3>
            <p style={{ margin: 0, fontSize: 13.5, color: C.mut, lineHeight: 1.5 }}>Escreva na legenda do post algo como <b>"Comente QUERO que eu te mando no Direct"</b>. Cada pessoa que comentar recebe a mensagem na hora — e a conversa continua no Chat.</p>
            <div style={{ marginTop: 12 }}><Btn tone="primary" onClick={() => setEditing({})}><Plus size={14} /> Novo gatilho</Btn></div>
          </Card>
        ) : (
          <div style={{ display: 'grid', gap: 12 }}>
            {data.triggers.map(t => <TriggerCard key={t.id} t={t} onToggle={toggle} onEdit={(x) => setEditing(x)} onDelete={remove} />)}
          </div>
        )}

        <Card>
          <h3 style={{ margin: '0 0 10px', fontSize: 15 }}>Últimos comentários</h3>
          {data.recent.length === 0 ? <p style={{ margin: 0, fontSize: 13, color: C.mut }}>Nenhum comentário com palavra-chave ainda.</p> : (
            <div style={{ display: 'grid', gap: 8 }}>
              {data.recent.map(e => {
                const st = STATUS[e.status] || STATUS.processing; const Icon = st.icon
                return (
                  <div key={e.id} style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 13, flexWrap: 'wrap' }}>
                    <Icon size={15} color={st.color} />
                    <b>{e.from_name ? `@${String(e.from_name).replace(/^@/, '')}` : 'Alguém'}</b>
                    <span style={{ color: C.mut, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 260 }}>“{e.comment_text}”</span>
                    <span style={{ fontSize: 11.5, color: st.color, fontWeight: 700 }}>{st.label}</span>
                    {e.replied_at && <span style={{ fontSize: 11.5, color: C.green, fontWeight: 700 }}><Send size={11} style={{ verticalAlign: -1 }} /> respondeu</span>}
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
          Regras da Meta: uma mensagem privada por comentário, até 7 dias depois dele; a próxima mensagem só depois que a pessoa responder.
          Quando ela responde, a conversa entra no Chat e o Agente de Qualificação assume.
        </p>
      </div>
      {toastEl}{kf}
    </Layout>
  )
}

export default CommentDm
