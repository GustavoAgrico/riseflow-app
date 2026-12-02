// 3.6 — Distribuição de leads por habilidade (tela Equipe). Servidor: server/team/routing.js.
// Habilidades por pessoa, regras de cada fila, teste "para quem iria", fila de espera e histórico.
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Route, Sparkles, Loader2, Database, RefreshCw, Save, Play, Clock, UserCheck, X, Instagram, Facebook, MessageCircle, Send } from 'lucide-react'
import api from '@services/api'

const F = "'DM Sans', sans-serif"
const C = { bg: 'var(--bg)', card: 'var(--card)', bd: 'var(--border)', tx: 'var(--ink-1)', mut: 'var(--ink-3)', pur: '#7C3AED', org: '#FF6B35', green: '#22C55E', yellow: '#EAB308', red: '#EF4444' }
const SPIN = { animation: 'spin 1s linear infinite' }
const CHANNELS = [['whatsapp', 'WhatsApp', MessageCircle, '#22C55E'], ['instagram', 'Instagram', Instagram, '#E1306C'], ['facebook', 'Facebook', Facebook, '#1877F2'], ['telegram', 'Telegram', Send, '#229ED9']]
const ST = { assigned: ['Distribuído', C.green], sticky: ['Mesmo responsável', '#A78BFA'], waiting: ['Esperando', C.yellow], manual: ['Fila manual', C.mut] }
const errMsg = (e, fb) => e?.response?.data?.error || fb
const ago = (t) => {
  if (!t) return ''
  const m = Math.round((Date.now() - new Date(t).getTime()) / 60000)
  if (m < 1) return 'agora'; if (m < 60) return `${m} min`; if (m < 1440) return `${Math.round(m / 60)} h`
  return `${Math.round(m / 1440)} d`
}
const card = { background: C.card, border: `1px solid ${C.bd}`, borderRadius: 14, padding: 18, fontFamily: F, color: C.tx }
const inp = { background: C.bg, border: `1px solid ${C.bd}`, borderRadius: 8, color: C.tx, fontSize: 13, fontFamily: F, padding: '7px 9px', outline: 'none', boxSizing: 'border-box' }
const chipS = (color, on = true) => ({ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, fontWeight: 700, padding: '3px 9px', borderRadius: 999, background: on ? color + '22' : 'transparent', color: on ? color : C.mut, border: `1px solid ${on ? color + '66' : C.bd}`, fontFamily: F })

// ── Demo ──────────────────────────────────────────────────────────────────────
const hAgo = (h) => new Date(Date.now() - h * 3600000).toISOString()
export const DEMO_ROUTING = {
  settings: { enabled: true, sticky: true, active_hours: 24 },
  members: [
    { id: 'd1', name: 'Ana Paula Silva', status: 'online', conv_limit: 5, skills: ['implante', 'espanhol'], load: 3, week: 14 },
    { id: 'd2', name: 'Carlos Eduardo Souza', status: 'online', conv_limit: 5, skills: ['ortodontia', 'empresas'], load: 1, week: 9 },
    { id: 'd3', name: 'Mariana Oliveira', status: 'ausente', conv_limit: 4, skills: ['clareamento'], load: 0, week: 6 },
  ],
  queues: [
    { id: 'dq2', name: 'Vendas', mode: 'Menos ocupado', member_ids: ['d1', 'd2'], skills: [], keywords: ['preço', 'valor', 'orçamento', 'implante'], channels: [], priority: 10, only_online: true, enabled: true },
    { id: 'dq1', name: 'Suporte Geral', mode: 'Rodízio', member_ids: ['d1', 'd3'], skills: [], keywords: [], channels: [], priority: 100, only_online: true, enabled: true },
  ],
  waiting: [{ id: 'w1', contact_name: 'Roberto Lima', contact_phone: '5511977776666', last_message: 'Boa noite, vocês atendem sábado?', last_message_at: hAgo(0.3), routing_status: 'waiting' }],
  recent: [
    { id: 'r1', contact_name: 'Juliana Reis', channel: 'instagram', queue_name: 'Vendas', member_name: 'Ana Paula Silva', status: 'assigned', reason: 'Fila Vendas (implante) · habilidade: espanhol · menos ocupado (2 conversas)', created_at: hAgo(0.2) },
    { id: 'r2', contact_name: 'Pedro Alves', channel: 'whatsapp', queue_name: null, member_name: 'Carlos Eduardo Souza', status: 'sticky', reason: 'Já é responsável por este cliente.', created_at: hAgo(1.4) },
    { id: 'r3', contact_name: 'Roberto Lima', channel: 'whatsapp', queue_name: 'Suporte Geral', member_name: null, status: 'waiting', reason: 'Fila Suporte Geral · Ninguém da fila está online.', created_at: hAgo(0.3) },
  ],
  totalWeek: 29,
}

// Simulação local (demo) — mesma ideia do servidor, simplificada.
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
function demoSimulate(data, text, channel) {
  const t = norm(text)
  const hit = data.queues.filter(q => q.enabled !== false && (!q.channels.length || q.channels.includes(channel)))
    .map(q => ({ q, m: q.keywords.filter(k => t.includes(norm(k))) })).filter(x => !x.q.keywords.length || x.m.length)
    .sort((a, b) => b.m.length - a.m.length || a.q.priority - b.q.priority)[0]
  if (!hit) return { status: 'waiting', reason: 'Nenhuma fila aceita este lead.' }
  const wanted = [...new Set(data.members.flatMap(m => m.skills))].filter(s => t.includes(norm(s)))
  const ms = data.members.filter(m => hit.q.member_ids.includes(m.id) && hit.q.skills.every(s => m.skills.includes(s)) && (!hit.q.only_online || m.status === 'online') && m.load < m.conv_limit)
    .sort((a, b) => wanted.filter(s => b.skills.includes(s)).length - wanted.filter(s => a.skills.includes(s)).length || a.load - b.load)
  if (!ms[0]) return { status: 'waiting', queue: { name: hit.q.name }, reason: `Fila ${hit.q.name} · ninguém disponível agora.` }
  return { status: 'assigned', queue: { name: hit.q.name }, member: { name: ms[0].name }, matched: [...hit.m, ...wanted], reason: `Fila ${hit.q.name}${hit.m.length ? ` (${hit.m.join(', ')})` : ''}${wanted.length ? ` · habilidade: ${wanted.join(', ')}` : ''}` }
}

// ── Peças ─────────────────────────────────────────────────────────────────────
function Switch({ on, onChange, label, disabled }) {
  return (
    <button type="button" role="switch" aria-checked={!!on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      style={{ width: 44, height: 24, borderRadius: 20, border: 'none', cursor: disabled ? 'default' : 'pointer', padding: 2, background: on ? C.green : 'var(--border)', opacity: disabled ? 0.6 : 1, flexShrink: 0 }}>
      <span style={{ display: 'block', width: 20, height: 20, borderRadius: '50%', background: '#fff', transform: `translateX(${on ? 20 : 0}px)`, transition: 'transform .2s ease' }} />
    </button>
  )
}

function SkillEditor({ member, readOnly, onSave }) {
  const [draft, setDraft] = useState('')
  const add = () => {
    const v = draft.trim().replace(/\s+/g, ' ').slice(0, 40)
    setDraft('')
    if (v && !member.skills.some(s => norm(s) === norm(v))) onSave([...member.skills, v])
  }
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
      {member.skills.length === 0 && readOnly && <span style={{ fontSize: 12, color: C.mut }}>—</span>}
      {member.skills.map(s => (
        <span key={s} style={chipS(C.pur)}>{s}{!readOnly && <button type="button" aria-label={`Tirar ${s} de ${member.name}`} onClick={() => onSave(member.skills.filter(x => x !== s))} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'inherit', display: 'flex' }}><X size={11} /></button>}</span>
      ))}
      {!readOnly && (
        <input aria-label={`Nova habilidade de ${member.name}`} value={draft} placeholder="+ habilidade" onChange={e => setDraft(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add() } }} onBlur={add}
          style={{ ...inp, width: 120, padding: '3px 8px', fontSize: 12 }} />
      )}
    </div>
  )
}

function QueueRules({ q, members, catalog, readOnly, onSave, saving }) {
  const [f, setF] = useState(() => ({ ...q, keywordsText: (q.keywords || []).join(', ') }))
  useEffect(() => setF({ ...q, keywordsText: (q.keywords || []).join(', ') }), [q])
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  const tog = (k, v) => set(k, (f[k] || []).includes(v) ? f[k].filter(x => x !== v) : [...(f[k] || []), v])
  const body = { skills: f.skills || [], keywords: f.keywordsText, channels: f.channels || [], priority: Number(f.priority) || 100, only_online: !!f.only_online, enabled: f.enabled !== false }
  const dirty = JSON.stringify(body) !== JSON.stringify({ skills: q.skills || [], keywords: (q.keywords || []).join(', '), channels: q.channels || [], priority: q.priority ?? 100, only_online: !!q.only_online, enabled: q.enabled !== false })
  const people = members.filter(m => (q.member_ids || []).includes(m.id))
  const able = people.filter(m => (f.skills || []).every(s => m.skills.includes(s)))
  return (
    <div style={{ ...card, padding: 14, display: 'grid', gap: 10, opacity: f.enabled === false ? 0.7 : 1 }} aria-label={`Regras da fila ${q.name}`}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <b style={{ fontSize: 14, flex: 1 }}>{q.name}</b>
        <span style={{ fontSize: 11, color: C.mut }}>{q.mode}</span>
        <Switch on={f.enabled !== false} disabled={readOnly} onChange={v => set('enabled', v)} label={`Fila ${q.name} recebe leads automáticos`} />
      </div>
      <label style={{ fontSize: 11.5, color: C.mut }}>Palavras que puxam o lead para esta fila
        <input aria-label={`Palavras-chave da fila ${q.name}`} value={f.keywordsText} readOnly={readOnly} onChange={e => set('keywordsText', e.target.value)} placeholder="Vazio = fila geral (recebe o resto)" style={{ ...inp, width: '100%', marginTop: 4 }} />
      </label>
      <div>
        <p style={{ margin: '0 0 5px', fontSize: 11.5, color: C.mut }}>Habilidade exigida de quem atende</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {catalog.length === 0 ? <span style={{ fontSize: 12, color: C.mut }}>Cadastre habilidades nas pessoas acima.</span> : catalog.map(s => (
            <button key={s} type="button" disabled={readOnly} aria-pressed={(f.skills || []).includes(s)} onClick={() => tog('skills', s)} style={{ ...chipS(C.pur, (f.skills || []).includes(s)), cursor: readOnly ? 'default' : 'pointer' }}>{s}</button>
          ))}
        </div>
      </div>
      <div>
        <p style={{ margin: '0 0 5px', fontSize: 11.5, color: C.mut }}>Canais {!(f.channels || []).length && '(todos)'}</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {CHANNELS.map(([k, label, Icon, color]) => (
            <button key={k} type="button" disabled={readOnly} aria-pressed={(f.channels || []).includes(k)} onClick={() => tog('channels', k)} style={{ ...chipS(color, (f.channels || []).includes(k)), cursor: readOnly ? 'default' : 'pointer' }}><Icon size={11} /> {label}</button>
          ))}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <label style={{ fontSize: 11.5, color: C.mut, display: 'flex', alignItems: 'center', gap: 6 }}>Prioridade
          <input aria-label={`Prioridade da fila ${q.name}`} type="number" min={1} max={999} value={f.priority ?? 100} readOnly={readOnly} onChange={e => set('priority', e.target.value)} style={{ ...inp, width: 70 }} />
        </label>
        <label style={{ fontSize: 11.5, color: C.mut, display: 'flex', alignItems: 'center', gap: 6 }}>
          <Switch on={!!f.only_online} disabled={readOnly} onChange={v => set('only_online', v)} label={`Fila ${q.name} só para quem está online`} /> Só quem está online
        </label>
      </div>
      <p style={{ margin: 0, fontSize: 12, color: able.length ? C.mut : C.yellow }}>
        {people.length === 0 ? 'Ninguém nesta fila ainda — marque as pessoas no cartão da fila acima.' : `${able.length} de ${people.length} pessoa(s) atendem esta fila${able.length ? `: ${able.map(m => m.name.split(' ')[0]).join(', ')}` : ' — ninguém tem a habilidade exigida'}.`}
      </p>
      {!readOnly && dirty && (
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" onClick={() => onSave(q, body)} disabled={saving} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: C.pur, border: 'none', color: '#fff', borderRadius: 9, padding: '7px 14px', fontWeight: 700, fontSize: 12.5, cursor: 'pointer', fontFamily: F, opacity: saving ? 0.6 : 1 }}>
            {saving ? <Loader2 size={13} style={SPIN} /> : <Save size={13} />} Salvar regras de {q.name}
          </button>
        </div>
      )}
    </div>
  )
}

function Simulator({ run }) {
  const [text, setText] = useState('Oi, quanto custa o implante? Prefiro atendimento em espanhol')
  const [channel, setChannel] = useState('whatsapp')
  const [out, setOut] = useState(null)
  const [busy, setBusy] = useState(false)
  const go = async () => { setBusy(true); try { setOut(await run(text, channel)) } finally { setBusy(false) } }
  const st = out ? (ST[out.status] || ST.waiting) : null
  return (
    <div style={{ ...card, display: 'grid', gap: 10 }}>
      <h3 style={{ margin: 0, fontSize: 15, display: 'flex', alignItems: 'center', gap: 6 }}><Play size={15} color={C.org} /> Testar: para quem iria este lead?</h3>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input aria-label="Mensagem de teste" value={text} onChange={e => setText(e.target.value)} style={{ ...inp, flex: '1 1 260px' }} />
        <select aria-label="Canal do teste" value={channel} onChange={e => setChannel(e.target.value)} style={inp}>{CHANNELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <button type="button" onClick={go} disabled={busy || !text.trim()} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'linear-gradient(135deg,#FF9A2E,#FF6A1F)', color: '#1A0B02', border: 'none', borderRadius: 9, padding: '0 14px', minHeight: 34, fontWeight: 800, fontSize: 12.5, cursor: 'pointer', fontFamily: F }}>
          {busy ? <Loader2 size={13} style={SPIN} /> : <Play size={13} />} Testar
        </button>
      </div>
      {out && (
        <div role="status" style={{ padding: 12, borderRadius: 10, background: st[1] + '14', border: `1px solid ${st[1]}55`, fontSize: 13 }}>
          <b style={{ color: st[1] }}>{out.member ? `→ ${out.member.name}` : st[0]}</b>{out.queue && <span style={{ color: C.mut }}> · fila {out.queue.name}</span>}
          <p style={{ margin: '4px 0 0', color: C.mut, fontSize: 12.5 }}>{out.reason}</p>
        </div>
      )}
    </div>
  )
}

export function SkillRouting({ demo = false, readOnly = false, refreshKey = '' }) {
  const [data, setData] = useState(null)
  const [missing, setMissing] = useState(false)
  const [err, setErr] = useState('')
  const [savingQ, setSavingQ] = useState(null)
  const [toast, setToast] = useState('')
  const flash = (t) => { setToast(t); setTimeout(() => setToast(''), 3500) }

  const load = useCallback(async () => {
    if (demo) { setData(d => d || DEMO_ROUTING); return }
    try { const { data: d } = await api.get('/routing/summary'); setData(d); setMissing(false); setErr('') }
    catch (e) { if (e?.response?.data?.code === 'migration_missing') setMissing(true); else setErr(errMsg(e, 'Não foi possível carregar a distribuição.')) }
  }, [demo])
  useEffect(() => { load() }, [load, refreshKey])

  const catalog = useMemo(() => [...new Set((data?.members || []).flatMap(m => m.skills || []))].sort((a, b) => a.localeCompare(b)), [data])

  const saveSettings = async (patch) => {
    setData(d => ({ ...d, settings: { ...d.settings, ...patch } }))
    if (demo) return
    try { const { data: s } = await api.put('/routing/settings', patch); setData(d => ({ ...d, settings: s })); if (patch.enabled) setTimeout(load, 1500) }
    catch (e) { flash(errMsg(e, 'Não foi possível salvar.')); load() }
  }
  const saveSkills = async (m, skills) => {
    setData(d => ({ ...d, members: d.members.map(x => (x.id === m.id ? { ...x, skills } : x)) }))
    if (demo) return
    try { await api.put(`/routing/members/${m.id}/skills`, { skills }) } catch (e) { flash(errMsg(e, 'Não foi possível salvar.')); load() }
  }
  const saveQueue = async (q, body) => {
    const kw = String(body.keywords).split(',').map(s => s.trim()).filter(Boolean)
    if (demo) { setData(d => ({ ...d, queues: d.queues.map(x => (x.id === q.id ? { ...x, ...body, keywords: kw } : x)) })); flash('Regras salvas (modo demo).'); return }
    setSavingQ(q.id)
    try { const { data: row } = await api.put(`/routing/queues/${q.id}`, body); setData(d => ({ ...d, queues: d.queues.map(x => (x.id === q.id ? row : x)) })); flash(`Regras da fila ${q.name} salvas.`) }
    catch (e) { flash(errMsg(e, 'Não foi possível salvar.')) }
    finally { setSavingQ(null) }
  }
  const simulate = async (text, channel) => {
    if (demo) return demoSimulate(data, text, channel)
    try { const { data: r } = await api.post('/routing/simulate', { text, channel }); return r }
    catch (e) { return { status: 'waiting', reason: errMsg(e, 'Não foi possível testar.') } }
  }
  const assign = async (c, memberId) => {
    if (!memberId) return
    const m = data.members.find(x => x.id === memberId)
    setData(d => ({ ...d, waiting: d.waiting.filter(x => x.id !== c.id) }))
    if (demo) { flash(`${c.contact_name || 'Conversa'} atribuída a ${m?.name} (modo demo).`); return }
    try { await api.post('/routing/assign', { conversationId: c.id, memberId }); flash(`${c.contact_name || 'Conversa'} atribuída a ${m?.name}.`); load() }
    catch (e) { flash(errMsg(e, 'Não foi possível atribuir.')); load() }
  }

  const kf = <style>{'@keyframes spin{to{transform:rotate(360deg)}}'}</style>
  const header = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '28px 0 14px', flexWrap: 'wrap' }}>
      <h2 style={{ fontSize: 17, fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}><Route size={18} color={C.pur} /> Distribuição por habilidade</h2>
      <span style={{ ...chipS(C.org), fontSize: 10.5 }}>NOVO</span>
    </div>
  )

  if (missing) {
    return (
      <section aria-label="Distribuição por habilidade" style={{ fontFamily: F }}>
        {header}
        <div style={{ ...card, borderColor: C.yellow + '55', maxWidth: 640 }}>
          <Database size={20} color={C.yellow} />
          <p style={{ margin: '8px 0 0', fontSize: 13.5, color: C.mut, lineHeight: 1.5 }}>Rode o arquivo <code>supabase/lead_routing.sql</code> no Supabase (SQL Editor → New query → colar → Run) e recarregue.</p>
          <button type="button" onClick={load} style={{ marginTop: 12, display: 'inline-flex', alignItems: 'center', gap: 6, ...inp, cursor: 'pointer', fontWeight: 700 }}><RefreshCw size={13} /> Já rodei, recarregar</button>
        </div>
      </section>
    )
  }
  if (!data) {
    return <section aria-label="Distribuição por habilidade" style={{ fontFamily: F }}>{header}<p style={{ color: C.mut, display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>{err || <><Loader2 size={15} style={SPIN} /> Carregando…</>}</p>{kf}</section>
  }

  const on = !!data.settings?.enabled
  return (
    <section aria-label="Distribuição por habilidade" style={{ fontFamily: F, color: C.tx }}>
      {header}
      <div style={{ display: 'grid', gap: 14 }}>
        <div style={{ ...card, borderColor: on ? C.green + '55' : C.bd, display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
            <Switch on={on} disabled={readOnly} onChange={v => saveSettings({ enabled: v })} label="Distribuição automática" />
            <div style={{ flex: 1 }}>
              <p style={{ margin: 0, fontWeight: 700, fontSize: 14 }}>Distribuição automática {on ? 'ligada' : 'desligada'}</p>
              <p style={{ margin: '2px 0 0', fontSize: 12.5, color: C.mut, lineHeight: 1.45 }}>Toda conversa nova sem responsável (WhatsApp, Instagram, Facebook, Telegram e Lead Ads) vai para a fila certa e para quem sabe atender, está online e tem espaço.</p>
            </div>
            <div style={{ display: 'flex', gap: 16, textAlign: 'right' }}>
              <div><div style={{ fontSize: 22, fontWeight: 800 }}>{data.totalWeek || 0}</div><div style={{ fontSize: 11, color: C.mut }}>distribuídos (7 dias)</div></div>
              <div><div style={{ fontSize: 22, fontWeight: 800, color: data.waiting?.length ? C.yellow : C.tx }}>{data.waiting?.length || 0}</div><div style={{ fontSize: 11, color: C.mut }}>esperando</div></div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', paddingTop: 10, borderTop: `1px solid ${C.bd}` }}>
            <Switch on={!!data.settings?.sticky} disabled={readOnly} onChange={v => saveSettings({ sticky: v })} label="Cliente volta para o mesmo responsável" />
            <span style={{ fontSize: 12.5, color: C.mut }}>Cliente que já tem responsável volta para a mesma pessoa.</span>
          </div>
        </div>

        <div style={card}>
          <h3 style={{ margin: '0 0 4px', fontSize: 15, display: 'flex', alignItems: 'center', gap: 6 }}><Sparkles size={15} color={C.pur} /> Habilidades de cada pessoa</h3>
          <p style={{ margin: '0 0 12px', fontSize: 12.5, color: C.mut }}>Ex.: implante, ortodontia, espanhol, empresas. Quando o lead cita uma habilidade, quem a tem recebe primeiro.</p>
          {data.members.length === 0 ? <p style={{ margin: 0, fontSize: 13, color: C.mut }}>Adicione pessoas à equipe primeiro.</p> : (
            <div style={{ display: 'grid', gap: 10 }}>
              {data.members.map(m => (
                <div key={m.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(140px, 200px) 1fr auto', gap: 10, alignItems: 'center' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.name}</div>
                    <div style={{ fontSize: 11, color: m.status === 'online' ? C.green : C.mut }}>{m.status === 'online' ? 'online' : m.status || 'offline'} · {m.load}/{m.conv_limit || '∞'} conversas</div>
                  </div>
                  <SkillEditor member={m} readOnly={readOnly} onSave={(skills) => saveSkills(m, skills)} />
                  <span style={{ fontSize: 11.5, color: C.mut, whiteSpace: 'nowrap' }} title="Leads recebidos nos últimos 7 dias">{m.week || 0} na semana</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <h3 style={{ margin: '0 0 4px', fontSize: 15 }}>Regras das filas</h3>
          <p style={{ margin: '0 0 10px', fontSize: 12.5, color: C.mut }}>O lead vai para a fila com mais palavras citadas; sem palavra em comum, vai para a fila geral (sem palavras). Empate: menor número de prioridade.</p>
          {data.queues.length === 0 ? <div style={{ ...card, fontSize: 13, color: C.mut }}>Crie uma fila acima para começar.</div> : (
            <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
              {data.queues.map(q => <QueueRules key={q.id} q={{ ...q, skills: q.skills || [], keywords: q.keywords || [], channels: q.channels || [] }} members={data.members} catalog={catalog} readOnly={readOnly} saving={savingQ === q.id} onSave={saveQueue} />)}
            </div>
          )}
        </div>

        <Simulator run={simulate} />

        {data.waiting?.length > 0 && (
          <div style={{ ...card, borderColor: C.yellow + '55' }}>
            <h3 style={{ margin: '0 0 10px', fontSize: 15, display: 'flex', alignItems: 'center', gap: 6 }}><Clock size={15} color={C.yellow} /> Esperando responsável</h3>
            <div style={{ display: 'grid', gap: 8 }}>
              {data.waiting.map(c => (
                <div key={c.id} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontSize: 13 }}>
                  <b>{c.contact_name || c.contact_phone}</b>
                  <span style={{ color: C.mut, flex: 1, minWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>“{c.last_message}”</span>
                  <span style={{ fontSize: 11.5, color: C.mut }}>{ago(c.last_message_at)}</span>
                  {!readOnly && (
                    <select aria-label={`Atribuir ${c.contact_name || c.contact_phone}`} defaultValue="" onChange={e => assign(c, e.target.value)} style={inp}>
                      <option value="" disabled>Atribuir a…</option>
                      {data.members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                    </select>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <div style={card}>
          <h3 style={{ margin: '0 0 10px', fontSize: 15, display: 'flex', alignItems: 'center', gap: 6 }}><UserCheck size={15} color={C.green} /> Últimas distribuições</h3>
          {!data.recent?.length ? <p style={{ margin: 0, fontSize: 13, color: C.mut }}>{on ? 'Nenhum lead novo desde que a distribuição foi ligada.' : 'Ligue a distribuição automática para começar.'}</p> : (
            <ul aria-label="Últimas distribuições" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 9 }}>
              {data.recent.map(r => {
                const [label, color] = ST[r.status] || ST.waiting
                const ch = CHANNELS.find(x => x[0] === r.channel)
                const Icon = ch ? ch[2] : MessageCircle
                return (
                  <li key={r.id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 13 }}>
                    <Icon size={15} color={ch ? ch[3] : C.mut} style={{ flexShrink: 0, marginTop: 2 }} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <p style={{ margin: 0 }}><b>{r.contact_name || r.contact_phone || 'Contato'}</b>{r.member_name ? <> → <b>{r.member_name}</b></> : null} <span style={{ color, fontWeight: 700, fontSize: 11.5 }}>{label}</span> <span style={{ color: C.mut, fontSize: 11.5 }}>· {ago(r.created_at)}</span></p>
                      <p style={{ margin: '1px 0 0', fontSize: 12, color: C.mut, overflowWrap: 'anywhere' }}>{r.reason}</p>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>
      {toast && <div role="status" style={{ position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', zIndex: 1100, background: 'var(--panel)', border: `1px solid ${C.bd}`, borderRadius: 12, padding: '10px 16px', fontSize: 13, boxShadow: '0 12px 30px rgba(0,0,0,.35)' }}>{toast}</div>}
      {kf}
    </section>
  )
}

export default SkillRouting
