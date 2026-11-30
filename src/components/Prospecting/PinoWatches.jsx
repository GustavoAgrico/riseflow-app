// Busca automática do Pino: repete uma busca da Base CNPJ no horário escolhido,
// guarda só as empresas novas em "Meus leads" e avisa (app + push no celular).
import React, { useCallback, useEffect, useState } from 'react'
import { Loader2, Play, Trash2, Bell, Clock, AlertTriangle } from 'lucide-react'
import api from '@services/api'
import { RiserAvatar } from '@components/Agents/RiserAvatar'

export const FREQ = { weekdays: 'Dias úteis', daily: 'Todo dia', weekly: 'Toda segunda' }
const HOURS = Array.from({ length: 24 }, (_, h) => h)
const input = { boxSizing: 'border-box', padding: '7px 10px', border: '1px solid var(--border)', borderRadius: 10, fontSize: 13, outline: 'none', color: 'var(--ink-1)', background: 'var(--card)', fontFamily: 'inherit' }
const btn = (bg, color = '#fff', off = false) => ({ background: bg, color, border: bg === 'transparent' ? '1px solid var(--border)' : 'none', borderRadius: 10, padding: '8px 12px', fontSize: 12.5, fontWeight: 700, cursor: off ? 'default' : 'pointer', opacity: off ? 0.55 : 1, fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' })
const errMsg = e => e?.response?.data?.error || e?.message || 'Erro inesperado'
const when = t => (t ? new Date(t).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—')

// Formulário curto para transformar a busca atual em busca automática.
export function PinoWatchForm({ params, label, locationLabel, onCreated, onCancel }) {
  const [name, setName] = useState(`${label} · ${locationLabel}`.slice(0, 120))
  const [frequency, setFrequency] = useState('weekdays')
  const [hour, setHour] = useState(8)
  const [maxPerRun, setMax] = useState(20)
  const [minTier, setMinTier] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const save = async () => {
    setBusy(true); setErr('')
    try {
      const { data } = await api.post('/prospecting/watches', { name, params, locationLabel, frequency, hour, maxPerRun, minTier: minTier || null })
      onCreated?.(data.watch)
    } catch (e) { setErr(errMsg(e)) }
    setBusy(false)
  }
  return (
    <div className="rf-pop" style={{ marginTop: 12, padding: 14, borderRadius: 12, border: '1px solid #FF6B3555', background: '#FF6B350d' }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 10 }}>
        <RiserAvatar kind="prospector" size={34} motion="talk" />
        <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-1)', lineHeight: 1.45 }}>
          <b>Pino</b> repete esta busca sozinho, guarda só as empresas <b>novas</b> em Meus leads e te avisa.
        </p>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input value={name} onChange={e => setName(e.target.value)} aria-label="Nome da busca automática" style={{ ...input, flex: '1 1 220px' }} />
        <select value={frequency} onChange={e => setFrequency(e.target.value)} aria-label="Frequência" style={input}>
          {Object.entries(FREQ).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <select value={hour} onChange={e => setHour(Number(e.target.value))} aria-label="Horário" style={input}>
          {HOURS.map(h => <option key={h} value={h}>às {String(h).padStart(2, '0')}h</option>)}
        </select>
        <select value={maxPerRun} onChange={e => setMax(Number(e.target.value))} aria-label="Quantidade por vez" style={input}>
          {[10, 20, 50, 100].map(n => <option key={n} value={n}>até {n} por vez</option>)}
        </select>
        <select value={minTier} onChange={e => setMinTier(e.target.value)} aria-label="Tier mínimo" style={input}>
          <option value="">Qualquer Tier</option>
          <option value="B">Só Tier A e B</option>
          <option value="A">Só Tier A</option>
        </select>
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" onClick={save} disabled={busy || !name.trim()} style={btn('#FF6B35', '#fff', busy || !name.trim())}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Bell size={14} />} Ativar busca automática
        </button>
        <button type="button" onClick={onCancel} style={btn('transparent', 'var(--ink-3)')}>Cancelar</button>
        <span style={{ fontSize: 11.5, color: 'var(--ink-4)' }}>Grátis: usa a Base CNPJ. A nota (Tier) segue o seu perfil de cliente ideal.</span>
      </div>
      {err && <p role="alert" style={{ margin: '8px 0 0', fontSize: 12.5, color: '#F87171' }}>{err}</p>}
    </div>
  )
}

export function PinoWatches({ demo = false, refreshKey = 0, onSeeLeads }) {
  const [list, setList] = useState(null)
  const [unavailable, setUnavailable] = useState(false)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    if (demo) { setList([]); return }
    try { const { data } = await api.get('/prospecting/watches'); setList(data.watches || []); setUnavailable(Boolean(data.unavailable)) } catch (e) { setErr(errMsg(e)); setList([]) }
  }, [demo])
  useEffect(() => { load() }, [load, refreshKey])

  const act = async (key, fn, msg) => {
    setBusy(key); setErr(''); setNotice('')
    try { const r = await fn(); if (msg) setNotice(typeof msg === 'function' ? msg(r) : msg); await load() } catch (e) { setErr(errMsg(e)) }
    setBusy('')
  }
  const patch = (w, body) => act(`p-${w.id}`, () => api.patch(`/prospecting/watches/${w.id}`, body))
  const runNow = (w) => act(`r-${w.id}`, async () => (await api.post(`/prospecting/watches/${w.id}/run`, {}, { timeout: 120000 })).data,
    r => (r.found ? `Pino achou ${r.found} lead${r.found !== 1 ? 's' : ''} novo${r.found !== 1 ? 's' : ''}${r.tierA ? ` (${r.tierA} Tier A)` : ''} — já estão em Meus leads.` : 'Nenhuma empresa nova desta vez.'))
  const remove = (w) => act(`d-${w.id}`, () => api.delete(`/prospecting/watches/${w.id}`), 'Busca automática removida.')

  return (
    <div className="rf-panel" style={{ padding: 20 }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 14, flexWrap: 'wrap' }}>
        <RiserAvatar kind="prospector" size={44} motion="idle" />
        <div style={{ flex: 1, minWidth: 200 }}>
          <h3 className="rf-section-title" style={{ margin: 0 }}>Pino · busca automática</h3>
          <p style={{ margin: '2px 0 0', fontSize: 12.5, color: 'var(--ink-3)', lineHeight: 1.45 }}>
            O Pino repete suas buscas da Base CNPJ, guarda só as empresas novas em Meus leads e avisa no app e no celular.
            Para criar: faça uma busca na Base CNPJ e toque em <b>"Pino, buscar isso automaticamente"</b>.
          </p>
        </div>
      </div>

      {unavailable && <p style={{ margin: '0 0 12px', padding: '10px 14px', borderRadius: 10, background: '#EAB30818', border: '1px solid #EAB30855', color: '#EAB308', fontSize: 13 }}>Rode a migração <code>supabase/prospect_leads.sql</code> para ativar a busca automática.</p>}
      {err && <p role="alert" style={{ margin: '0 0 12px', padding: '10px 14px', borderRadius: 10, background: '#EF444418', border: '1px solid #EF444455', color: '#F87171', fontSize: 13 }}>{err}</p>}
      {notice && (
        <p style={{ margin: '0 0 12px', padding: '10px 14px', borderRadius: 10, background: '#10B98118', border: '1px solid #10B98155', color: '#34D399', fontSize: 13 }}>
          {notice} {onSeeLeads && /Meus leads/.test(notice) && <button type="button" onClick={onSeeLeads} style={{ background: 'none', border: 'none', color: '#34D399', textDecoration: 'underline', cursor: 'pointer', padding: 0, fontFamily: 'inherit', fontSize: 13 }}>Ver agora</button>}
        </p>
      )}

      {list === null ? <Loader2 size={18} className="animate-spin" /> : list.length === 0 ? (
        <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-4)' }}>Nenhuma busca automática ainda.</p>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          {list.map(w => (
            <div key={w.id} style={{ padding: 14, borderRadius: 12, border: '1px solid var(--border)', background: 'var(--bg)', opacity: w.active ? 1 : 0.65 }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 200 }}>
                  <div style={{ fontWeight: 700, color: 'var(--ink-1)', fontSize: 14, overflowWrap: 'anywhere' }}>{w.name}</div>
                  <div style={{ fontSize: 12, color: 'var(--ink-4)', marginTop: 2 }}>
                    {w.location_label || 'Brasil'} · até {w.max_per_run} por vez{w.min_tier ? ` · só Tier ${w.min_tier === 'A' ? 'A' : 'A/B'}` : ''}
                  </div>
                </div>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: 'var(--ink-2)', cursor: 'pointer' }}>
                  <input type="checkbox" checked={w.active} disabled={busy === `p-${w.id}`} onChange={e => patch(w, { active: e.target.checked })} aria-label={`Ativar ${w.name}`} />
                  {w.active ? 'Ativa' : 'Pausada'}
                </label>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
                <Clock size={13} color="var(--ink-4)" />
                <select value={w.frequency} onChange={e => patch(w, { frequency: e.target.value })} aria-label={`Frequência de ${w.name}`} style={input}>
                  {Object.entries(FREQ).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
                <select value={w.hour} onChange={e => patch(w, { hour: Number(e.target.value) })} aria-label={`Horário de ${w.name}`} style={input}>
                  {HOURS.map(h => <option key={h} value={h}>às {String(h).padStart(2, '0')}h</option>)}
                </select>
                <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>
                  {w.active ? <>próxima: <b>{when(w.next_run_at)}</b></> : 'pausada'}
                  {w.last_run_at ? ` · última: ${when(w.last_run_at)} (${w.last_found} nova${w.last_found !== 1 ? 's' : ''})` : ''}
                  {w.total_found ? ` · total ${w.total_found}` : ''}
                </span>
                <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 6 }}>
                  <button type="button" onClick={() => runNow(w)} disabled={!!busy} style={btn('transparent', '#FF6B35', !!busy)}>
                    {busy === `r-${w.id}` ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />} Rodar agora
                  </button>
                  <button type="button" onClick={() => remove(w)} disabled={!!busy} aria-label={`Remover ${w.name}`} style={btn('transparent', 'var(--ink-3)', !!busy)}><Trash2 size={13} /></button>
                </span>
              </div>
              {w.last_error && <p style={{ margin: '8px 0 0', fontSize: 12, color: '#EAB308', display: 'flex', gap: 6 }}><AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} /> Última tentativa: {w.last_error}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export default PinoWatches
