// CRM 3.2 — Gatilhos: "quando um negócio entra na etapa X → criar tarefa, avisar,
// mandar WhatsApp, etiquetar, atribuir". Quem executa é o servidor (fila no banco).
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Plus, Zap, Trash2, Pencil, History, X, Loader2, CheckSquare, Bell, MessageCircle, Tag, UserCheck, Clock } from 'lucide-react'
import api from '@services/api'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@context/AuthContext'
import { useStages } from '@hooks/useStages'

const C = { bg: 'var(--bg)', card: 'var(--card)', bd: 'var(--border)', tx: 'var(--ink-1)', mut: 'var(--ink-3)', faint: 'var(--ink-4)', pur: '#7C3AED', org: '#FF6B35' }
const input = { width: '100%', boxSizing: 'border-box', padding: '8px 10px', border: `1px solid ${C.bd}`, borderRadius: 8, fontSize: 13, outline: 'none', color: C.tx, background: C.bg, fontFamily: 'inherit' }
const btn = (bg, color = '#fff') => ({ background: bg, color, border: bg === 'transparent' ? `1px solid ${C.bd}` : 'none', borderRadius: 8, padding: '7px 12px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 6 })
const label = { fontSize: 11.5, fontWeight: 700, color: C.mut, display: 'block', marginBottom: 4 }

export const ACTIONS = {
  task: { label: 'Criar tarefa', Icon: CheckSquare, color: '#2563EB', blank: { title: '', due_in_days: 0 } },
  notify: { label: 'Avisar a equipe', Icon: Bell, color: '#D97706', blank: { text: '' } },
  whatsapp: { label: 'Mandar WhatsApp', Icon: MessageCircle, color: '#059669', blank: { text: '' } },
  tag: { label: 'Pôr etiqueta', Icon: Tag, color: '#7C3AED', blank: { tag: '' } },
  assign: { label: 'Atribuir responsável', Icon: UserCheck, color: '#0891B2', blank: { to: '' } },
}
const VARS = ['{primeiro_nome}', '{nome}', '{empresa}', '{negocio}', '{etapa}', '{valor}', '{responsavel}']
const UNITS = [{ k: 'min', label: 'minutos', m: 1 }, { k: 'h', label: 'horas', m: 60 }, { k: 'd', label: 'dias', m: 1440 }]

export function splitDelay(min = 0) {
  if (!min) return { n: 0, unit: 'h' }
  if (min % 1440 === 0) return { n: min / 1440, unit: 'd' }
  if (min % 60 === 0) return { n: min / 60, unit: 'h' }
  return { n: min, unit: 'min' }
}
export function delayText(min = 0) {
  if (!min) return ''
  const { n, unit } = splitDelay(min)
  const u = { min: ['minuto', 'minutos'], h: ['hora', 'horas'], d: ['dia', 'dias'] }[unit]
  return `${n} ${n === 1 ? u[0] : u[1]}`
}
export function stageText(stages, key) {
  if (!key) return 'qualquer etapa'
  if (key === '@won') return 'uma etapa de ganho'
  if (key === '@lost') return 'uma etapa de perda'
  return stages.find(s => s.key === key)?.label || key
}
// Frase de uma linha: "Quando entra em Proposta · espera 2 dias → Criar tarefa, Avisar a equipe"
export function describe(a, stages = []) {
  const scope = a.scope === 'extra' ? ' (só negócios adicionais)' : a.scope === 'principal' ? ' (só o negócio principal)' : ''
  const when = a.event === 'created'
    ? `Quando chega um lead ou negócio novo${a.stage ? ` em ${stageText(stages, a.stage)}` : ''}`
    : `Quando entra em ${stageText(stages, a.stage)}`
  const wait = a.delay_minutes ? ` · espera ${delayText(a.delay_minutes)}${a.only_if_still !== false ? ' (se ainda estiver lá)' : ''}` : ''
  return `${when}${scope}${wait}`
}

const findStage = (stages, re, kind) => stages.find(s => re.test(`${s.key} ${s.label}`))?.key || stages.find(s => s.kind === kind)?.key || null
export function templates(stages = []) {
  const prop = findStage(stages, /prop/i, 'open')
  return [
    { name: 'Ganhou → onboarding', event: 'enter_stage', stage: '@won', scope: 'any', delay_minutes: 0,
      actions: [{ type: 'task', title: 'Onboarding de {nome}', due_in_days: 1 }, { type: 'notify', text: '🎉 {nome} fechou {negocio} {valor}!' }] },
    { name: 'Proposta parada → follow-up', event: 'enter_stage', stage: prop, scope: 'any', delay_minutes: 2 * 1440, only_if_still: true,
      actions: [{ type: 'task', title: 'Follow-up da proposta com {primeiro_nome}', due_in_days: 0 }, { type: 'notify', text: '{nome} está há 2 dias em {etapa} sem avançar.' }] },
    { name: 'Perdido → reativar em 60 dias', event: 'enter_stage', stage: '@lost', scope: 'any', delay_minutes: 60 * 1440, only_if_still: true,
      actions: [{ type: 'task', title: 'Tentar reativar {nome}', due_in_days: 0 }, { type: 'tag', tag: 'reativar' }] },
    { name: 'Lead novo → boas-vindas', event: 'created', stage: null, scope: 'principal', delay_minutes: 0,
      actions: [{ type: 'whatsapp', text: 'Oi, {primeiro_nome}! Recebemos seu contato e já já alguém da equipe fala com você. 😊' }, { type: 'notify', text: 'Lead novo: {nome}' }] },
  ]
}

const DEMO = [
  { id: 'd1', name: 'Ganhou → onboarding', active: true, event: 'enter_stage', stage: '@won', scope: 'any', delay_minutes: 0, only_if_still: true, runs_count: 14, last_run_at: new Date(Date.now() - 3 * 3600e3).toISOString(),
    actions: [{ type: 'task', title: 'Onboarding de {nome}', due_in_days: 1 }, { type: 'notify', text: '🎉 {nome} fechou {valor}!' }] },
  { id: 'd2', name: 'Proposta parada → follow-up', active: true, event: 'enter_stage', stage: 'prop', scope: 'any', delay_minutes: 2880, only_if_still: true, runs_count: 31, last_run_at: new Date(Date.now() - 86400e3).toISOString(),
    actions: [{ type: 'task', title: 'Follow-up da proposta com {primeiro_nome}', due_in_days: 0 }] },
]
const DEMO_RUNS = [
  { id: 'r1', automation_id: 'd1', status: 'done', stage: 'closed', created_at: new Date(Date.now() - 3 * 3600e3).toISOString(), client: { name: 'Clínica Sorriso' }, result: [{ type: 'task', ok: true, info: 'Tarefa: Onboarding de Clínica Sorriso' }, { type: 'notify', ok: true, info: 'Aviso enviado' }] },
  { id: 'r2', automation_id: 'd2', status: 'skipped', stage: 'prop', created_at: new Date(Date.now() - 2 * 86400e3).toISOString(), client: { name: 'Auto Peças Z' }, error: 'Saiu da etapa antes do prazo — nada a fazer.', result: [] },
  { id: 'r3', automation_id: 'd2', status: 'pending', stage: 'prop', run_at: new Date(Date.now() + 86400e3).toISOString(), created_at: new Date().toISOString(), client: { name: 'Pet Shop Amigo' }, result: [] },
]

const ago = (iso) => {
  if (!iso) return ''
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 0) return `em ${new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`
  if (s < 60) return 'agora'
  if (s < 3600) return `há ${Math.floor(s / 60)} min`
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`
  return `há ${Math.floor(s / 86400)} d`
}
const errText = (e, dflt) => e?.response?.data?.error || e?.message || dflt

export function CrmAutomations() {
  const { isDemoMode, ownerUserId } = useAuth()
  const { stages } = useStages()
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null)   // regra (nova ou existente)
  const [history, setHistory] = useState(null)    // null | 'all' | id
  const [members, setMembers] = useState([])

  const load = useCallback(async () => {
    if (isDemoMode) { setItems(DEMO); return }
    try { const { data } = await api.get('/crm-automations'); setItems(Array.isArray(data) ? data : []); setError('') }
    catch (e) { setItems([]); setError(errText(e, 'Não foi possível carregar os gatilhos.')) }
  }, [isDemoMode])
  useEffect(() => { load() }, [load])
  useEffect(() => {
    if (isDemoMode || !ownerUserId) return
    supabase.from('team_members').select('name').eq('user_id', ownerUserId)
      .then(({ data }) => setMembers((data || []).map(m => m.name).filter(Boolean)), () => {})
  }, [isDemoMode, ownerUserId])

  const patch = async (a, body) => {
    if (isDemoMode) { setItems(list => list.map(x => (x.id === a.id ? { ...x, ...body } : x))); return }
    setItems(list => list.map(x => (x.id === a.id ? { ...x, ...body } : x)))
    try { await api.patch(`/crm-automations/${a.id}`, body) } catch (e) { setError(errText(e, 'Não salvou.')); load() }
  }
  const remove = async (a) => {
    if (!window.confirm(`Apagar o gatilho "${a.name}"? O histórico dele também some.`)) return
    if (isDemoMode) { setItems(list => list.filter(x => x.id !== a.id)); return }
    try { await api.delete(`/crm-automations/${a.id}`); setItems(list => list.filter(x => x.id !== a.id)) }
    catch (e) { setError(errText(e, 'Não foi possível apagar.')) }
  }
  const save = async (draft) => {
    if (isDemoMode) return 'Indisponível no modo demo.'
    try {
      const body = { ...draft }; delete body.id
      const { data } = draft.id ? await api.patch(`/crm-automations/${draft.id}`, body) : await api.post('/crm-automations', body)
      setItems(list => (draft.id ? list.map(x => (x.id === data.id ? data : x)) : [...(list || []), data]))
      setEditing(null)
      return null
    } catch (e) { return errText(e, 'Não foi possível salvar.') }
  }

  const tpls = useMemo(() => templates(stages), [stages])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: C.tx, display: 'flex', alignItems: 'center', gap: 8 }}><Zap size={17} color={C.org} /> Gatilhos do CRM</h2>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: C.mut, maxWidth: 560 }}>
            Quando um contato ou negócio entra numa etapa do funil, o RiseFlow faz o resto: cria a tarefa, avisa a equipe, manda a mensagem.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button style={btn('transparent', C.tx)} onClick={() => setHistory('all')}><History size={14} /> Histórico</button>
          <button style={btn(C.org)} onClick={() => setEditing({ name: '', active: true, event: 'enter_stage', stage: stages[0]?.key || null, scope: 'any', delay_minutes: 0, only_if_still: true, actions: [{ type: 'task', title: '', due_in_days: 0 }] })}>
            <Plus size={14} /> Novo gatilho
          </button>
        </div>
      </div>

      {error && <div role="alert" style={{ padding: '9px 12px', borderRadius: 10, background: 'rgba(239,68,68,.1)', color: '#EF4444', fontSize: 12.5 }}>{error}</div>}

      {items === null ? (
        <div style={{ padding: 30, textAlign: 'center' }}><Loader2 size={20} className="animate-spin" color={C.org} /></div>
      ) : items.map(a => (
        <div key={a.id} style={{ border: `1px solid ${C.bd}`, background: C.card, borderRadius: 14, padding: 14, opacity: a.active ? 1 : 0.6 }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
            <button role="switch" aria-checked={a.active} aria-label={`${a.active ? 'Desativar' : 'Ativar'} ${a.name}`} onClick={() => patch(a, { active: !a.active })}
              style={{ flexShrink: 0, marginTop: 2, width: 36, height: 20, borderRadius: 20, border: 'none', cursor: 'pointer', background: a.active ? '#059669' : 'var(--ink-4)', position: 'relative' }}>
              <span style={{ position: 'absolute', top: 2, left: a.active ? 18 : 2, width: 16, height: 16, borderRadius: '50%', background: '#fff', transition: 'left .15s' }} />
            </button>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 800, fontSize: 14, color: C.tx }}>{a.name}</div>
              <div style={{ fontSize: 12.5, color: C.mut, marginTop: 2 }}>{describe(a, stages)}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                {(a.actions || []).map((x, i) => {
                  const def = ACTIONS[x.type] || { label: x.type, Icon: Zap, color: C.mut }
                  return <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, fontWeight: 700, color: def.color, background: `${def.color}14`, borderRadius: 999, padding: '3px 9px' }}><def.Icon size={12} />{def.label}</span>
                })}
              </div>
              <div style={{ fontSize: 11.5, color: C.faint, marginTop: 8 }}>
                {a.runs_count ? `Rodou ${a.runs_count}× · última ${ago(a.last_run_at)}` : 'Ainda não rodou'}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 4 }}>
              <button title="Histórico" aria-label={`Histórico de ${a.name}`} style={btn('transparent', C.mut)} onClick={() => setHistory(a.id)}><History size={13} /></button>
              <button title="Editar" aria-label={`Editar ${a.name}`} style={btn('transparent', C.mut)} onClick={() => setEditing({ ...a, actions: (a.actions || []).map(x => ({ ...x })) })}><Pencil size={13} /></button>
              <button title="Apagar" aria-label={`Apagar ${a.name}`} style={btn('transparent', '#EF4444')} onClick={() => remove(a)}><Trash2 size={13} /></button>
            </div>
          </div>
        </div>
      ))}

      {items && (
        <div>
          <div style={{ fontSize: 12, fontWeight: 800, color: C.mut, textTransform: 'uppercase', letterSpacing: '.04em', margin: '6px 0 8px' }}>
            {items.length ? 'Modelos prontos' : 'Comece por um modelo'}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10 }}>
            {tpls.map(t => (
              <button key={t.name} onClick={() => setEditing({ ...t, active: true, only_if_still: t.only_if_still ?? true, actions: t.actions.map(x => ({ ...x })) })}
                style={{ textAlign: 'left', border: `1px dashed ${C.bd}`, background: 'transparent', borderRadius: 12, padding: 12, cursor: 'pointer', fontFamily: 'inherit' }}>
                <div style={{ fontWeight: 800, fontSize: 13, color: C.tx }}>{t.name}</div>
                <div style={{ fontSize: 11.5, color: C.mut, marginTop: 3 }}>{describe(t, stages)}</div>
              </button>
            ))}
          </div>
        </div>
      )}

      {editing && <AutomationEditor draft={editing} stages={stages} members={members} demo={isDemoMode} onSave={save} onClose={() => setEditing(null)} />}
      {history && <RunsHistory automationId={history === 'all' ? null : history} items={items || []} stages={stages} demo={isDemoMode} onClose={() => setHistory(null)} />}
    </div>
  )
}

function Modal({ title, onClose, children, width = 620 }) {
  return (
    <div role="dialog" aria-label={title} onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.55)', zIndex: 80, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: width, maxHeight: '90vh', overflowY: 'auto', background: C.card, border: `1px solid ${C.bd}`, borderRadius: 16, padding: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: C.tx }}>{title}</h3>
          <button aria-label="Fechar" onClick={onClose} style={{ ...btn('transparent', C.mut), padding: 6 }}><X size={14} /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function AutomationEditor({ draft, stages, members = [], demo, onSave, onClose }) {
  const [f, setF] = useState(() => ({ ...draft }))
  const d0 = splitDelay(draft.delay_minutes)
  const [delay, setDelay] = useState({ n: d0.n, unit: d0.unit })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  const setAction = (i, patch) => setF(x => ({ ...x, actions: x.actions.map((a, j) => (j === i ? { ...a, ...patch } : a)) }))
  const addAction = (type) => setF(x => ({ ...x, actions: [...x.actions, { type, ...ACTIONS[type].blank }] }))
  const delAction = (i) => setF(x => ({ ...x, actions: x.actions.filter((_, j) => j !== i) }))
  const minutes = Math.max(0, Math.round(Number(delay.n) || 0)) * (UNITS.find(u => u.k === delay.unit)?.m || 60)
  const hasWa = f.actions.some(a => a.type === 'whatsapp')

  const submit = async () => {
    setErr('')
    if (!f.name.trim()) return setErr('Dê um nome ao gatilho.')
    if (!f.actions.length) return setErr('Adicione pelo menos uma ação.')
    setBusy(true)
    const e = await onSave({ ...f, name: f.name.trim(), delay_minutes: minutes })
    setBusy(false)
    if (e) setErr(e)
  }

  return (
    <Modal title={draft.id ? 'Editar gatilho' : 'Novo gatilho'} onClose={onClose}>
      <div style={{ display: 'grid', gap: 12 }}>
        <div>
          <label style={label} htmlFor="ga-name">Nome</label>
          <input id="ga-name" style={input} value={f.name} maxLength={120} placeholder="Ex.: Proposta parada → follow-up" onChange={e => set('name', e.target.value)} />
        </div>

        <div style={{ border: `1px solid ${C.bd}`, borderRadius: 12, padding: 12, display: 'grid', gap: 10 }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: C.tx }}>Quando</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
            <div>
              <label style={label} htmlFor="ga-event">Acontecer</label>
              <select id="ga-event" style={input} value={f.event} onChange={e => set('event', e.target.value)}>
                <option value="enter_stage">Entrar na etapa</option>
                <option value="created">Chegar lead/negócio novo</option>
              </select>
            </div>
            <div>
              <label style={label} htmlFor="ga-stage">Etapa</label>
              <select id="ga-stage" style={input} value={f.stage || ''} onChange={e => set('stage', e.target.value || null)}>
                <option value="">Qualquer etapa</option>
                <option value="@won">Qualquer etapa de ganho</option>
                <option value="@lost">Qualquer etapa de perda</option>
                {stages.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </div>
            <div>
              <label style={label} htmlFor="ga-scope">Vale para</label>
              <select id="ga-scope" style={input} value={f.scope} onChange={e => set('scope', e.target.value)}>
                <option value="any">Todos os negócios</option>
                <option value="principal">Só o negócio principal do contato</option>
                <option value="extra">Só negócios adicionais (recompra, upsell)</option>
              </select>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12.5, color: C.mut }}>
            <Clock size={14} /> Esperar
            <input aria-label="Tempo de espera" type="number" min={0} style={{ ...input, width: 80 }} value={delay.n} onChange={e => setDelay(d => ({ ...d, n: e.target.value }))} />
            <select aria-label="Unidade da espera" style={{ ...input, width: 110 }} value={delay.unit} onChange={e => setDelay(d => ({ ...d, unit: e.target.value }))}>
              {UNITS.map(u => <option key={u.k} value={u.k}>{u.label}</option>)}
            </select>
            antes de agir {minutes === 0 && '(0 = na hora)'}
          </div>
          {minutes > 0 && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: C.tx, cursor: 'pointer' }}>
              <input type="checkbox" checked={f.only_if_still !== false} onChange={e => set('only_if_still', e.target.checked)} />
              Só agir se ainda estiver na mesma etapa depois da espera
            </label>
          )}
        </div>

        <div style={{ border: `1px solid ${C.bd}`, borderRadius: 12, padding: 12, display: 'grid', gap: 10 }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: C.tx }}>Então</div>
          {f.actions.map((a, i) => {
            const def = ACTIONS[a.type]
            return (
              <div key={i} style={{ borderLeft: `3px solid ${def.color}`, paddingLeft: 10, display: 'grid', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 800, color: def.color }}><def.Icon size={13} /> {def.label}</span>
                  <button aria-label={`Remover ação ${i + 1}`} onClick={() => delAction(i)} style={{ ...btn('transparent', C.mut), padding: 4, border: 'none' }}><X size={13} /></button>
                </div>
                {a.type === 'task' && (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <input aria-label="Título da tarefa" style={{ ...input, flex: '1 1 220px' }} value={a.title} maxLength={200} placeholder="Ex.: Ligar para {primeiro_nome}" onChange={e => setAction(i, { title: e.target.value })} />
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: C.mut }}>
                      prazo em <input aria-label="Prazo em dias" type="number" min={0} max={365} style={{ ...input, width: 64 }} value={a.due_in_days} onChange={e => setAction(i, { due_in_days: e.target.value })} /> dias
                    </label>
                  </div>
                )}
                {a.type === 'notify' && (
                  <input aria-label="Texto do aviso" style={input} value={a.text} maxLength={300} placeholder="Opcional — padrão: {nome} entrou em {etapa}. O responsável é citado." onChange={e => setAction(i, { text: e.target.value })} />
                )}
                {a.type === 'whatsapp' && (
                  <textarea aria-label="Mensagem do WhatsApp" rows={3} style={{ ...input, resize: 'vertical' }} value={a.text} maxLength={1000} placeholder="Oi, {primeiro_nome}! …" onChange={e => setAction(i, { text: e.target.value })} />
                )}
                {a.type === 'tag' && (
                  <input aria-label="Etiqueta" style={input} value={a.tag} maxLength={40} placeholder="Ex.: reativar" onChange={e => setAction(i, { tag: e.target.value })} />
                )}
                {a.type === 'assign' && (
                  <>
                    <input aria-label="Responsável" list="ga-members" style={input} value={a.to} maxLength={80} placeholder="Nome do membro da equipe" onChange={e => setAction(i, { to: e.target.value })} />
                    <datalist id="ga-members">{members.map(m => <option key={m} value={m} />)}</datalist>
                  </>
                )}
              </div>
            )
          })}
          {f.actions.length < 6 && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {Object.entries(ACTIONS).map(([k, d]) => (
                <button key={k} onClick={() => addAction(k)} style={{ ...btn('transparent', d.color), padding: '5px 9px', fontSize: 11.5 }}><Plus size={12} /> {d.label}</button>
              ))}
            </div>
          )}
          <div style={{ fontSize: 11.5, color: C.faint }}>Variáveis: {VARS.join(' ')}</div>
          {hasWa && (
            <div style={{ fontSize: 11.5, color: '#D97706', background: 'rgba(217,119,6,.08)', borderRadius: 8, padding: '7px 9px' }}>
              A mensagem só sai com o WhatsApp conectado. Limites de segurança: até 30 mensagens automáticas por hora, nada com mais de 24 h de atraso,
              e contatos com a etiqueta <b>nao-contatar</b> são pulados.
            </div>
          )}
        </div>

        {err && <div role="alert" style={{ color: '#EF4444', fontSize: 12.5 }}>{err}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button style={btn('transparent', C.tx)} onClick={onClose}>Cancelar</button>
          <button style={{ ...btn(C.org), opacity: demo ? 0.5 : 1 }} disabled={busy} onClick={submit} title={demo ? 'Indisponível no modo demo' : ''}>
            {busy && <Loader2 size={13} className="animate-spin" />} Salvar gatilho
          </button>
        </div>
      </div>
    </Modal>
  )
}

const STATUS = {
  pending: { label: 'Agendado', color: '#2563EB' }, running: { label: 'Rodando', color: '#2563EB' },
  done: { label: 'Feito', color: '#059669' }, partial: { label: 'Em parte', color: '#D97706' },
  skipped: { label: 'Pulado', color: '#64748B' }, error: { label: 'Erro', color: '#EF4444' },
}

function RunsHistory({ automationId, items, stages, demo, onClose }) {
  const [runs, setRuns] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    if (demo) { setRuns(DEMO_RUNS.filter(r => !automationId || r.automation_id === automationId)); return }
    api.get('/crm-automations/runs', { params: { automation_id: automationId || undefined, limit: 60 } })
      .then(({ data }) => setRuns(Array.isArray(data) ? data : []))
      .catch(e => { setRuns([]); setErr(errText(e, 'Não foi possível carregar o histórico.')) })
  }, [automationId, demo])
  const name = (id) => items.find(a => a.id === id)?.name || 'Gatilho'
  const title = automationId ? `Histórico · ${name(automationId)}` : 'Histórico dos gatilhos'
  return (
    <Modal title={title} onClose={onClose} width={680}>
      {err && <div role="alert" style={{ color: '#EF4444', fontSize: 12.5, marginBottom: 8 }}>{err}</div>}
      {runs === null ? <div style={{ textAlign: 'center', padding: 20 }}><Loader2 size={18} className="animate-spin" color={C.org} /></div>
        : !runs.length ? <div style={{ color: C.mut, fontSize: 13, padding: '10px 0' }}>Nada por aqui ainda. Assim que um negócio entrar na etapa, a execução aparece aqui.</div>
          : (
            <div style={{ display: 'grid', gap: 8 }}>
              {runs.map(r => {
                const st = STATUS[r.status] || STATUS.pending
                return (
                  <div key={r.id} style={{ border: `1px solid ${C.bd}`, borderRadius: 10, padding: '9px 11px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 11, fontWeight: 800, color: st.color, background: `${st.color}18`, borderRadius: 999, padding: '2px 8px' }}>{st.label}</span>
                      <b style={{ fontSize: 13, color: C.tx }}>{r.client?.name || 'Contato'}{r.deal?.title ? ` · ${r.deal.title}` : ''}</b>
                      <span style={{ fontSize: 12, color: C.mut }}>{stageText(stages, r.stage)}</span>
                      <span style={{ marginLeft: 'auto', fontSize: 11.5, color: C.faint }}>{r.status === 'pending' ? ago(r.run_at) : ago(r.finished_at || r.created_at)}</span>
                    </div>
                    {!automationId && <div style={{ fontSize: 11.5, color: C.faint, marginTop: 2 }}>{name(r.automation_id)}</div>}
                    {(r.result || []).map((x, i) => (
                      <div key={i} style={{ fontSize: 12, color: x.ok ? C.mut : x.skipped ? C.faint : '#EF4444', marginTop: 3 }}>
                        {x.ok ? '✓' : x.skipped ? '–' : '✗'} {x.ok ? x.info : `${ACTIONS[x.type]?.label || x.type}: ${x.error}`}
                      </div>
                    ))}
                    {!r.result?.length && r.error && <div style={{ fontSize: 12, color: C.faint, marginTop: 3 }}>{r.error}</div>}
                  </div>
                )
              })}
            </div>
          )}
    </Modal>
  )
}

export default CrmAutomations
