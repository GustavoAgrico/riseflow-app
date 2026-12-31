// Prospecção Fase 4 — Abordagem com aprovação.
// Rascunhos (abertura do Diagnóstico IA, da IA ou do modelo) → você revisa/edita e aprova →
// o servidor envia devagar pelo WhatsApp conectado, no horário comercial, com limite diário.
// Quem responde vai para o CRM; sem resposta em N dias vira rascunho de follow-up (também aprovado por você).
import React, { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Send, Check, X, Loader2, Pause, Play, Settings2, Building2, Pencil, ChevronDown, ChevronUp, MessageCircle, RotateCcw, AlertTriangle, Inbox, BarChart3 } from 'lucide-react'
import api from '@services/api'
import socket from '@services/socket'
import { Segmented } from '@components/motion'
import { OutreachReport } from './OutreachReport'

export const OUT_STATUS = {
  rascunho: ['Para aprovar', '#EAB308'], aprovado: ['Na fila', '#38BDF8'], enviando: ['Enviando…', '#38BDF8'], enviado: ['Enviada', '#A78BFA'],
  respondeu: ['Respondeu', '#22C55E'], falhou: ['Falhou', '#EF4444'], cancelado: ['Cancelada', '#94A3B8'], bloqueado: ['Bloqueada', '#F87171'],
}
const ORIGIN = { diagnostico: 'Diagnóstico IA', ia: 'IA', modelo: 'Modelo', manual: 'Editada' }
const FILTERS = [['rascunho', 'Para aprovar', ['rascunho']], ['fila', 'Na fila', ['aprovado', 'enviando']], ['enviado', 'Enviadas', ['enviado']], ['respondeu', 'Responderam', ['respondeu']], ['problemas', 'Problemas', ['falhou', 'bloqueado', 'cancelado']]]

const chip = (c) => ({ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700, color: c, background: c + '1A', borderRadius: 999, padding: '2px 9px', whiteSpace: 'nowrap' })
const btn = (bg, color = '#fff', off = false) => ({ background: bg, color, border: bg === 'transparent' ? '1px solid var(--border)' : 'none', borderRadius: 10, padding: '8px 12px', fontSize: 12.5, fontWeight: 700, cursor: off ? 'default' : 'pointer', opacity: off ? 0.5 : 1, fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' })
const input = { boxSizing: 'border-box', padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 10, fontSize: 13, outline: 'none', color: 'var(--ink-1)', background: 'var(--card)', fontFamily: 'inherit' }
const label = { display: 'block', fontSize: 11, color: 'var(--ink-3)', marginBottom: 4, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em' }
const errMsg = e => e?.response?.data?.error || e?.message || 'Erro inesperado'
const phoneText = p => { const d = String(p || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, ''); return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : p || '' }
const when = t => (t ? new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '')
// Campo que a IA deixou por preencher: [Sua Empresa], {{nome}}…
export const hasBlank = t => /\[[^\]\n]{2,60}\]|\{+[^}\n]{2,60}\}+|<[^>\n]{2,60}>/.test(String(t || ''))
const hh = h => `${String(h).padStart(2, '0')}h`

// Modelos prontos: preenchem os dois campos de modelo; a pessoa ajusta e salva.
// Empresarial: quem fala e de onde · o que oferece de graça e para quê · pergunta de sim, não ou indicação.
export const MODELS = [
  {
    id: 'empresarial', label: 'Empresarial', hint: 'Diagnóstico empresarial gratuito',
    template: 'Olá{, contato}, tudo bem?\n\n{apresentacao}\n\nEstamos disponibilizando um diagnóstico empresarial gratuito para identificar oportunidades de melhoria na gestão, no direcionamento e nos resultados das empresas.\n\nGostaria de disponibilizar essa análise para a {empresa}.\n\nFaz sentido para você?',
    followup: 'Olá{, contato}, tudo bem?\n\nPassando para saber se o diagnóstico empresarial gratuito faz sentido para a {empresa}.\n\nSe não for com você, pode me indicar quem cuida da gestão da empresa?',
  },
]

const DEMO_SETTINGS = { daily_limit: 20, start_hour: 9, end_hour: 18, weekdays_only: true, min_gap_minutes: 4, followup_days: 3, template: '', followup_template: '', paused: false }
const ago = (h) => new Date(Date.now() - h * 3600_000).toISOString()
export const DEMO_OUTREACH = [
  { id: 'o1', name: 'Clínica Sorriso Londrina', phone: '5543999990000', step: 1, status: 'rascunho', origin: 'diagnostico', message: 'Oi, tudo bem? Vi que a Clínica Sorriso tem 4,8 no Google com mais de 200 avaliações — parabéns! Hoje vocês conseguem responder todo mundo que chama no WhatsApp no mesmo dia?', created_at: ago(1) },
  { id: 'o2', name: 'Odonto Prime', phone: '5543988887777', step: 1, status: 'rascunho', origin: 'ia', message: 'Oi! Vi a Odonto Prime aí em Londrina e fiquei curioso: os agendamentos de vocês chegam mais pelo WhatsApp ou pelo telefone?', created_at: ago(1) },
  { id: 'o3', name: 'Estética Bella', phone: '5543977776666', step: 2, status: 'rascunho', origin: 'modelo', message: 'Oi, Estética Bella! Passando só para saber se você chegou a ver minha mensagem. Se não for o momento, sem problema — é só me avisar.', created_at: ago(2) },
  { id: 'o4', name: 'Dental Center', phone: '5543966665555', step: 1, status: 'aprovado', origin: 'diagnostico', message: 'Oi! Vi o site da Dental Center e notei que não tem botão de WhatsApp. Vocês recebem muitos pedidos de orçamento por lá?', approved_at: ago(0.5), created_at: ago(3) },
  { id: 'o5', name: 'Clínica Vida', phone: '5543955554444', step: 1, status: 'respondeu', origin: 'ia', message: 'Oi, tudo bem? Vi a Clínica Vida em Londrina…', sent_at: ago(26), replied_at: ago(20), reply_text: 'Oi! Temos interesse sim, pode me explicar melhor?', created_at: ago(30) },
  { id: 'o6', name: 'Implantes Norte', phone: '5543944443333', step: 1, status: 'enviado', origin: 'diagnostico', message: 'Oi! Vi que a Implantes Norte…', sent_at: ago(5), created_at: ago(8) },
  { id: 'o7', name: 'Sorria Mais', phone: '5543933332222', step: 1, status: 'bloqueado', origin: 'modelo', reason: 'pediu para sair', message: 'Oi…', created_at: ago(40) },
]

function demoSummary(items, settings) {
  const counts = Object.fromEntries(Object.keys(OUT_STATUS).map(s => [s, items.filter(i => i.status === s).length]))
  const sent = counts.enviado + counts.respondeu
  return { settings, counts, sentToday: 3, inWindow: true, replyRate: sent ? Math.round(counts.respondeu / sent * 100) : null }
}

function Rules({ settings, onSave, saving }) {
  const [s, setS] = useState(settings)
  useEffect(() => setS(settings), [settings])
  const set = (k, v) => setS(x => ({ ...x, [k]: v }))
  const sel = (id, k, opts, fmt = v => v) => (
    <select id={id} value={s[k]} onChange={e => set(k, Number(e.target.value))} style={{ ...input, width: '100%', cursor: 'pointer' }}>
      {opts.map(v => <option key={v} value={v}>{fmt(v)}</option>)}
    </select>
  )
  return (
    <div className="rf-pop" style={{ display: 'grid', gap: 12, marginTop: 12 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: 10 }}>
        <div><label style={label} htmlFor="out-limit">Por dia (máx.)</label>{sel('out-limit', 'daily_limit', [5, 10, 15, 20, 30, 40, 60], v => `${v} mensagens`)}</div>
        <div><label style={label} htmlFor="out-start">Das</label>{sel('out-start', 'start_hour', Array.from({ length: 16 }, (_, i) => i + 6), hh)}</div>
        <div><label style={label} htmlFor="out-end">Até</label>{sel('out-end', 'end_hour', Array.from({ length: 16 }, (_, i) => i + 9), hh)}</div>
        <div><label style={label} htmlFor="out-gap">Intervalo mínimo</label>{sel('out-gap', 'min_gap_minutes', [2, 4, 6, 10, 15, 30], v => `${v} min (+ variação)`)}</div>
        <div><label style={label} htmlFor="out-fu">Follow-up</label>{sel('out-fu', 'followup_days', [0, 2, 3, 5, 7], v => (v ? `após ${v} dias sem resposta` : 'Sem follow-up'))}</div>
      </div>
      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--ink-2)', cursor: 'pointer' }}>
        <input type="checkbox" checked={s.weekdays_only} onChange={e => set('weekdays_only', e.target.checked)} /> Só de segunda a sexta
      </label>
      <div>
        <span style={label}>Modelos prontos</span>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {MODELS.map(m => {
            const on = s.template === m.template
            return (
              <button key={m.id} type="button" aria-pressed={on} onClick={() => setS(x => ({ ...x, template: m.template, followup_template: m.followup }))}
                style={{ ...btn(on ? '#FF6B351A' : 'transparent', on ? '#FF6B35' : 'var(--ink-1)'), border: `1px solid ${on ? '#FF6B35' : 'var(--border)'}`, flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
                <span>{m.label}</span><span style={{ fontSize: 11, fontWeight: 500, color: 'var(--ink-3)' }}>{m.hint}</span>
              </button>
            )
          })}
        </div>
        <div style={{ fontSize: 11, color: 'var(--ink-4)', marginTop: 4 }}>O modelo preenche os campos abaixo. Ajuste o texto se quiser e salve.</div>
      </div>
      <div>
        <label style={label} htmlFor="out-tpl">Modelo da 1ª mensagem (opcional)</label>
        <textarea id="out-tpl" rows={s.template?.includes('\n') ? 8 : 2} value={s.template || ''} onChange={e => set('template', e.target.value)} maxLength={1000} style={{ ...input, width: '100%', resize: 'vertical' }}
          placeholder="Vazio = usa a abertura do Diagnóstico IA ou a IA escreve uma por lead. Ex.: Oi{, nome_curto}! Vi vocês em {cidade}…" />
      </div>
      <div>
        <label style={label} htmlFor="out-fu-tpl">Modelo do follow-up (opcional)</label>
        <textarea id="out-fu-tpl" rows={s.followup_template?.includes('\n') ? 6 : 2} value={s.followup_template || ''} onChange={e => set('followup_template', e.target.value)} maxLength={1000} style={{ ...input, width: '100%', resize: 'vertical' }}
          placeholder="Oi{, nome_curto}! Passando só para saber se você chegou a ver minha mensagem…" />
        <div style={{ fontSize: 11, color: 'var(--ink-4)', marginTop: 4, lineHeight: 1.5 }}>
          Variáveis: {'{empresa}'} (empresa do lead, sem "LTDA"), {'{contato}'} (nome da pessoa, quando houver), {'{apresentacao}'} ("Aqui é Ana, da sua empresa."), {'{minha_empresa}'}, {'{meu_nome}'}, {'{cidade}'}, {'{segmento}'}, {'{oferta}'}, {'{nome}'}.
          Também vale [Nome] e [Empresa]. Escreva {'{, contato}'} para a vírgula sumir quando não houver o nome.
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" onClick={() => onSave(s)} disabled={saving} style={btn('#FF6B35', '#fff', saving)}>{saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Salvar regras</button>
        {(s.template || s.followup_template) && (
          <button type="button" onClick={() => onSave(s, { apply: true })} disabled={saving} title="Troca o texto das mensagens que ainda esperam aprovação" style={btn('transparent', 'var(--ink-1)', saving)}><RotateCcw size={13} /> Salvar e reescrever rascunhos</button>
        )}
      </div>
    </div>
  )
}

// Em nome de quem as mensagens saem. Salvar também acerta as mensagens que ainda não foram enviadas.
function Identity({ value, onSave, saving }) {
  const [open, setOpen] = useState(false)
  const [company, setCompany] = useState(value?.company || value?.suggested || '')
  const [sender, setSender] = useState(value?.sender || '')
  useEffect(() => { setCompany(value?.company || value?.suggested || ''); setSender(value?.sender || '') }, [value?.company, value?.suggested, value?.sender])
  const box = { border: `1px solid ${value?.company ? 'var(--border)' : '#EAB30866'}`, background: value?.company ? 'var(--bg)' : '#EAB30812', borderRadius: 12, padding: '10px 12px', marginBottom: 12 }
  if (value?.company && !open) {
    return (
      <div style={{ ...box, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <Building2 size={15} color="#FF6B35" />
        <span style={{ fontSize: 13, color: 'var(--ink-2)' }}>Suas mensagens saem em nome de <b style={{ color: 'var(--ink-1)' }}>{value.company}</b>{value.sender ? ` (${value.sender})` : ''}</span>
        <button type="button" onClick={() => setOpen(true)} style={{ ...btn('transparent', 'var(--ink-1)'), marginLeft: 'auto' }}><Pencil size={13} /> Trocar nome</button>
      </div>
    )
  }
  const submit = async (e) => { e.preventDefault(); if (await onSave({ company: company.trim(), sender: sender.trim() })) setOpen(false) }
  return (
    <form onSubmit={submit} style={{ ...box, display: 'grid', gap: 10 }}>
      <span style={{ fontSize: 13, color: 'var(--ink-2)', lineHeight: 1.5 }}>
        {value?.company ? 'O nome novo entra também nas mensagens que ainda não foram enviadas.' : 'Informe o nome da sua empresa. Sem ele, a IA pode deixar "[Sua Empresa]" no texto.'}
      </span>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 10 }}>
        <div><label style={label} htmlFor="out-company">Nome da sua empresa</label><input id="out-company" value={company} onChange={e => setCompany(e.target.value)} maxLength={80} autoComplete="organization" style={{ ...input, width: '100%' }} /></div>
        <div><label style={label} htmlFor="out-sender">Seu nome (opcional)</label><input id="out-sender" value={sender} onChange={e => setSender(e.target.value)} maxLength={60} autoComplete="given-name" style={{ ...input, width: '100%' }} /></div>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="submit" disabled={saving || !company.trim()} style={btn('#FF6B35', '#fff', saving || !company.trim())}>{saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Salvar e corrigir mensagens</button>
        {value?.company && <button type="button" onClick={() => setOpen(false)} style={btn('transparent', 'var(--ink-3)')}>Cancelar</button>}
      </div>
    </form>
  )
}

function Item({ it, busy, onSaveText, onApprove, onCancel, onRetry, onOpenChat }) {
  const [text, setText] = useState(it.message)
  // Só troca o texto quando a mensagem salva muda (num efeito, apagaria o que foi digitado logo ao abrir).
  const [saved, setSaved] = useState(it.message)
  if (saved !== it.message) { setSaved(it.message); setText(it.message) }
  const [l, c] = OUT_STATUS[it.status] || [it.status, '#94A3B8']
  const editable = it.status === 'rascunho' || it.status === 'aprovado'
  return (
    <div style={{ padding: 12, borderRadius: 12, border: '1px solid var(--border)', background: 'var(--bg)', display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <b style={{ fontSize: 14, color: 'var(--ink-1)' }}>{it.name || phoneText(it.phone)}</b>
        <span style={{ fontSize: 12, color: 'var(--ink-4)', fontVariantNumeric: 'tabular-nums' }}>{phoneText(it.phone)}</span>
        <span style={chip(c)}>{l}</span>
        {it.step === 2 && <span style={chip('#FF6B35')}>Follow-up</span>}
        {editable && hasBlank(text) && <span style={chip('#EAB308')}><AlertTriangle size={11} /> Falta preencher</span>}
        <span style={{ fontSize: 11, color: 'var(--ink-4)' }}>{ORIGIN[it.origin] || ''}</span>
        <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--ink-4)' }}>
          {it.status === 'respondeu' ? `respondeu ${when(it.replied_at)}` : it.sent_at ? `enviada ${when(it.sent_at)}` : it.approved_at ? `aprovada ${when(it.approved_at)}` : `criada ${when(it.created_at)}`}
        </span>
      </div>
      {editable ? (
        <textarea aria-label={`Mensagem para ${it.name}`} value={text} rows={3} maxLength={1000} onChange={e => setText(e.target.value)}
          onBlur={() => { if (text.trim() !== it.message) onSaveText(it, text) }}
          style={{ ...input, width: '100%', resize: 'vertical', lineHeight: 1.5 }} />
      ) : (
        <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-2)', lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{it.message}</p>
      )}
      {it.reply_text && <div style={{ fontSize: 13, color: '#22C55E', background: '#22C55E12', border: '1px solid #22C55E44', borderRadius: 10, padding: '8px 10px' }}><MessageCircle size={12} style={{ verticalAlign: -1 }} /> “{it.reply_text}”</div>}
      {it.reason && <div style={{ fontSize: 12, color: it.status === 'aprovado' ? '#EAB308' : '#F87171' }}>{it.reason}</div>}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {it.status === 'rascunho' && <button type="button" onClick={() => onApprove(it)} disabled={busy} aria-label={`Aprovar mensagem para ${it.name}`} style={btn('#22C55E', '#fff', busy)}><Check size={13} /> Aprovar</button>}
        {['rascunho', 'aprovado', 'falhou'].includes(it.status) && <button type="button" onClick={() => onCancel(it)} disabled={busy} aria-label={`Cancelar mensagem para ${it.name}`} style={btn('transparent', 'var(--ink-3)', busy)}><X size={13} /> {it.status === 'rascunho' ? 'Descartar' : 'Cancelar'}</button>}
        {it.status === 'falhou' && <button type="button" onClick={() => onRetry(it)} disabled={busy} style={btn('transparent', '#38BDF8', busy)}><RotateCcw size={13} /> Tentar de novo</button>}
        {['respondeu', 'enviado'].includes(it.status) && <button type="button" onClick={() => onOpenChat(it)} style={btn('transparent', '#22C55E')}><MessageCircle size={13} /> Abrir conversa</button>}
      </div>
    </div>
  )
}

export function Outreach({ demo = false, refreshKey = 0, flash = '', onGoLeads }) {
  const navigate = useNavigate()
  const [filter, setFilter] = useState('rascunho')
  const [summary, setSummary] = useState(null)
  const [items, setItems] = useState(null)
  const [missing, setMissing] = useState(false)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [notice, setNotice] = useState(flash)
  const [showRules, setShowRules] = useState(false)
  const [showReport, setShowReport] = useState(false)
  const [demoItems, setDemoItems] = useState(DEMO_OUTREACH)
  const [demoSettings, setDemoSettings] = useState(DEMO_SETTINGS)
  const [demoMe, setDemoMe] = useState({ company: 'Agência Exemplo', sender: '' })
  useEffect(() => { if (flash) setNotice(flash) }, [flash])

  const load = useCallback(async () => {
    if (demo) return
    try {
      const [{ data: s }, { data: list }] = await Promise.all([api.get('/prospecting/outreach/summary'), api.get('/prospecting/outreach', { params: { status: filter } })])
      setSummary(s); setItems(list || []); setMissing(false)
    } catch (e) {
      if (e?.response?.data?.code === 'migration_missing') { setMissing(true); setItems([]) } else { setErr(errMsg(e)); setItems(i => i || []) }
    }
  }, [demo, filter])
  useEffect(() => { load() }, [load, refreshKey])
  useEffect(() => {
    if (demo) return
    const on = () => load()
    socket.on('outreach_update', on)
    return () => { socket.off('outreach_update', on) }
  }, [demo, load])

  const shown = demo ? demoItems.filter(i => FILTERS.find(f => f[0] === filter)[2].includes(i.status)) : items
  const sum = demo ? demoSummary(demoItems, demoSettings) : summary
  const st = sum?.settings
  const count = (k) => (sum?.counts ? FILTERS.find(f => f[0] === k)[2].reduce((a, s) => a + (sum.counts[s] || 0), 0) : null)
  const drafts = (shown || []).filter(i => i.status === 'rascunho')

  const act = async (name, fn, msg) => {
    setBusy(name); setErr(''); setNotice('')
    let ok = false
    try { const r = await fn(); if (msg) setNotice(typeof msg === 'function' ? msg(r) : msg); ok = true; await load() } catch (e) { setErr(errMsg(e)) }
    setBusy('')
    return ok
  }
  const demoSet = (ids, patch) => setDemoItems(list => list.map(i => (ids.includes(i.id) ? { ...i, ...patch } : i)))
  const approve = (list) => (demo ? (demoSet(list.map(i => i.id), { status: 'aprovado', approved_at: new Date().toISOString() }), setNotice(`${list.length} aprovada${list.length !== 1 ? 's' : ''}.`))
    : act('approve', async () => (await api.post('/prospecting/outreach/approve', { ids: list.map(i => i.id) })).data, r => `${r.approved} aprovada${r.approved !== 1 ? 's' : ''}: saem devagar, no horário de envio.${r.held ? ` ${r.held} ficaram de fora porque falta preencher um campo no texto.` : ''}`))
  const cancel = (it) => (demo ? demoSet([it.id], { status: 'cancelado', reason: 'cancelado por você' })
    : act('cancel', () => api.post('/prospecting/outreach/cancel', { ids: [it.id] })))
  const retry = (it) => (demo ? demoSet([it.id], { status: 'aprovado', reason: null }) : act('retry', () => api.post('/prospecting/outreach/retry', { ids: [it.id] }), 'De volta para a fila.'))
  const saveText = (it, text) => (demo ? demoSet([it.id], { message: text, origin: 'manual' })
    : act('edit', () => api.patch(`/prospecting/outreach/${it.id}`, { message: text }), 'Mensagem salva.'))
  const saveRules = (s, { apply = false } = {}) => (demo ? (setDemoSettings(s), setNotice(apply ? 'Regras salvas e rascunhos reescritos.' : 'Regras salvas.'), setShowRules(false))
    : act('rules', async () => {
      await api.put('/prospecting/outreach/settings', s)
      return apply ? (await api.post('/prospecting/outreach/apply-template')).data : null
    }, r => (!r ? 'Regras de envio salvas.' : r.updated ? `Regras salvas. ${r.updated} rascunho${r.updated !== 1 ? 's reescritos' : ' reescrito'} com o modelo: confira antes de aprovar.` : 'Regras salvas. Nenhum rascunho precisou mudar.'))
      .then(ok => { if (ok) setShowRules(false) }))
  const saveMe = async (me) => (demo ? (setDemoMe(me), setNotice('Nome salvo.'), true)
    : act('identity', async () => (await api.put('/prospecting/outreach/identity', me)).data, r => (r.updated ? `Nome salvo. ${r.updated} mensage${r.updated !== 1 ? 'ns corrigidas' : 'm corrigida'}: confira antes de aprovar.` : 'Nome salvo. As próximas mensagens já saem com ele.')))
  const togglePause = () => (demo ? setDemoSettings(s => ({ ...s, paused: !s.paused }))
    : act('pause', () => api.put('/prospecting/outreach/settings', { paused: !st?.paused }), st?.paused ? 'Envio retomado.' : 'Envio pausado: nada sai até você retomar.'))
  const openChat = (it) => navigate('/chat', { state: { contact: { phone: it.phone, name: it.name || it.phone } } })

  if (missing) {
    return (
      <div className="rf-panel" style={{ padding: 20 }}>
        <p style={{ margin: 0, padding: '10px 14px', borderRadius: 10, background: '#EAB30818', border: '1px solid #EAB30855', color: '#EAB308', fontSize: 13 }}>
          A abordagem ainda não está ativa: rode a migração <code>supabase/prospect_outreach.sql</code> no Supabase.
        </p>
      </div>
    )
  }

  const queue = count('fila') || 0
  const state = !st ? null : st.paused ? ['Pausado', '#94A3B8', 'Nada é enviado até você retomar.']
    : !sum.inWindow ? ['Fora do horário', '#EAB308', `Envia das ${hh(st.start_hour)} às ${hh(st.end_hour)}${st.weekdays_only ? ', de segunda a sexta' : ''} (Brasília).`]
    : sum.sentToday >= st.daily_limit ? ['Limite do dia atingido', '#EAB308', 'Volta a enviar amanhã.']
    : queue ? ['Enviando', '#22C55E', `Uma mensagem a cada ${st.min_gap_minutes}–${st.min_gap_minutes * 2} min.`] : ['Pronto', '#38BDF8', 'Aprove mensagens para começar.']

  return (
    <div className="rf-panel" style={{ padding: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        <h3 className="rf-section-title" style={{ margin: 0 }}>Abordagem com aprovação</h3>
        <span style={{ fontSize: 12, color: 'var(--ink-4)' }}>Nada sai sem você aprovar.</span>
      </div>

      {st && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: 10, marginBottom: 12 }}>
          <div style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 12, padding: '10px 12px' }}>
            <div style={{ fontSize: 11, color: 'var(--ink-3)' }}>Situação</div>
            <div style={{ fontSize: 15, fontWeight: 800, color: state[1] }}>{state[0]}</div>
            <div style={{ fontSize: 11, color: 'var(--ink-4)' }}>{state[2]}</div>
          </div>
          <div style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 12, padding: '10px 12px' }}>
            <div style={{ fontSize: 11, color: 'var(--ink-3)' }}>Enviadas hoje</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--ink-1)', fontVariantNumeric: 'tabular-nums' }}>{sum.sentToday} <span style={{ fontSize: 13, color: 'var(--ink-4)' }}>de {st.daily_limit}</span></div>
          </div>
          <div style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 12, padding: '10px 12px' }}>
            <div style={{ fontSize: 11, color: 'var(--ink-3)' }}>Taxa de resposta</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: '#22C55E', fontVariantNumeric: 'tabular-nums' }}>{sum.replyRate == null ? '—' : `${sum.replyRate}%`}</div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, justifyContent: 'center' }}>
            <button type="button" onClick={togglePause} disabled={busy === 'pause'} style={btn(st.paused ? '#22C55E' : 'transparent', st.paused ? '#fff' : 'var(--ink-1)')}>
              {st.paused ? <Play size={13} /> : <Pause size={13} />} {st.paused ? 'Retomar envio' : 'Pausar envio'}
            </button>
            <button type="button" onClick={() => setShowRules(v => !v)} aria-expanded={showRules} style={btn('transparent', 'var(--ink-3)')}>
              <Settings2 size={13} /> Regras de envio {showRules ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
            <button type="button" onClick={() => setShowReport(v => !v)} aria-expanded={showReport} style={btn('transparent', 'var(--ink-3)')}>
              <BarChart3 size={13} /> Resultados {showReport ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
          </div>
        </div>
      )}
      {st && <Identity value={demo ? demoMe : sum.identity} onSave={saveMe} saving={busy === 'identity'} />}
      {showRules && st && <Rules settings={st} onSave={saveRules} saving={busy === 'rules'} />}
      {showReport && <OutreachReport demo={demo} />}

      <p style={{ margin: '12px 0', fontSize: 12, color: 'var(--ink-3)', lineHeight: 1.5, display: 'flex', gap: 8 }}>
        <AlertTriangle size={14} color="#EAB308" style={{ flexShrink: 0, marginTop: 2 }} />
        <span>As mensagens saem pelo seu WhatsApp conectado. Mensagem fria em volume pode fazer o WhatsApp bloquear o número: comece com 10–20 por dia, só para leads bem qualificados, e personalize. Quem responder SAIR não recebe mais nada.</span>
      </p>

      {err && <p role="alert" style={{ margin: '0 0 12px', padding: '10px 14px', borderRadius: 10, background: '#EF444418', border: '1px solid #EF444455', color: '#F87171', fontSize: 13 }}>{err}</p>}
      {notice && <p style={{ margin: '0 0 12px', padding: '10px 14px', borderRadius: 10, background: '#10B98118', border: '1px solid #10B98155', color: '#34D399', fontSize: 13 }}>{notice}</p>}

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
        <div style={{ overflowX: 'auto' }}>
          <Segmented label="Abordagens" size="sm" accent="#FF6B35" value={filter} onChange={setFilter}
            options={FILTERS.map(([k, l]) => [k, `${l}${count(k) != null ? ` ${count(k)}` : ''}`])} />
        </div>
        {filter === 'rascunho' && drafts.length > 1 && (
          <button type="button" onClick={() => approve(drafts)} disabled={!!busy} style={{ ...btn('#22C55E', '#fff', !!busy), marginLeft: 'auto' }}>
            {busy === 'approve' ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} Aprovar todas ({drafts.length})
          </button>
        )}
      </div>

      {shown === null ? <Loader2 size={18} className="animate-spin" /> : shown.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '26px 10px', color: 'var(--ink-4)' }}>
          <Inbox size={26} style={{ marginBottom: 8 }} />
          <p style={{ margin: 0, fontSize: 13 }}>
            {filter === 'rascunho' ? 'Nenhuma mensagem para aprovar. Em "Meus leads" (ou na busca), selecione leads e clique em "Preparar abordagem".' : 'Nada por aqui.'}
          </p>
          {filter === 'rascunho' && onGoLeads && <button type="button" onClick={onGoLeads} style={{ ...btn('transparent', '#FF6B35'), marginTop: 10 }}>Ir para Meus leads</button>}
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          {shown.map(it => <Item key={it.id} it={it} busy={!!busy} onSaveText={saveText} onApprove={i => approve([i])} onCancel={cancel} onRetry={retry} onOpenChat={openChat} />)}
        </div>
      )}
    </div>
  )
}

export default Outreach
