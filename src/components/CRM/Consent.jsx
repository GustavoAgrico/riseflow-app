// 3.5 — Consentimento LGPD na ficha do cliente: situação, registrar autorização/revogação e histórico.
import React, { useCallback, useEffect, useState } from 'react'
import { ShieldCheck, ShieldOff, ShieldQuestion, Loader2 } from 'lucide-react'
import api from '@services/api'

export const BASIS_LABEL = {
  consentimento: 'Consentimento',
  legitimo_interesse: 'Legítimo interesse',
  contrato: 'Execução de contrato',
  obrigacao_legal: 'Obrigação legal',
}
export const SOURCE_LABEL = {
  manual: 'Registrado pela equipe',
  mensagem: 'Mensagem do contato',
  lead_ads: 'Formulário do anúncio',
  formulario: 'Formulário',
  importacao: 'Importação',
  campanha: 'Campanha',
}
export const STATUS = {
  granted: { label: 'Autorizou receber mensagens', short: 'Autorizou', color: '#22C55E', Icon: ShieldCheck },
  revoked: { label: 'Pediu para não receber', short: 'Não receber', color: '#EF4444', Icon: ShieldOff },
  none: { label: 'Sem registro de consentimento', short: 'Sem registro', color: '#94A3B8', Icon: ShieldQuestion },
}

const errMsg = (e) => e?.response?.data?.error || e?.message || 'Erro inesperado.'
const fmt = (iso) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
const field = { width: '100%', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 8, padding: '7px 9px', color: 'var(--ink-1)', fontSize: 12, fontFamily: 'inherit', boxSizing: 'border-box' }
const DEMO = {
  status: 'granted',
  current: { basis: 'consentimento', source: 'lead_ads', evidence: 'Formulário do Lead Ads · anúncio Clareamento' },
  history: [{ id: 'd1', status: 'granted', basis: 'consentimento', source: 'lead_ads', evidence: 'Formulário do Lead Ads · anúncio Clareamento', actor: 'contato', created_at: new Date(Date.now() - 6 * 864e5).toISOString() }],
  hasKeys: true,
}

export function ConsentBadge({ status }) {
  const s = STATUS[status] || STATUS.none
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 999, background: s.color + '1F', color: s.color, border: `1px solid ${s.color}55` }}>
      <s.Icon size={12} /> {s.label}
    </span>
  )
}

export function ConsentPanel({ clientId, demo = false }) {
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [missing, setMissing] = useState(false)
  const [form, setForm] = useState(null) // { status, basis, evidence }
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    if (demo) { setData(DEMO); return }
    try { const { data: d } = await api.get(`/lgpd/clients/${clientId}`); setData(d); setErr('') }
    catch (e) {
      if (e?.response?.data?.code === 'migration_missing') setMissing(true)
      else setErr(errMsg(e))
      setData({ status: null, history: [], hasKeys: true })
    }
  }, [clientId, demo])
  useEffect(() => { setData(null); setForm(null); load() }, [load])

  const save = async () => {
    if (demo) { setData(d => ({ ...d, status: form.status, current: { basis: form.basis, source: 'manual', evidence: form.evidence }, history:[{ id: String(Date.now()), ...form, source: 'manual', actor: 'você', created_at: new Date().toISOString() }, ...d.history] })); setForm(null); return }
    setSaving(true); setErr('')
    try { const { data: d } = await api.post('/lgpd/record', { clientId, ...form }); setData(d); setForm(null) }
    catch (e) { setErr(errMsg(e)) }
    finally { setSaving(false) }
  }

  if (missing) {
    return (
      <section aria-label="Consentimento LGPD" style={{ marginBottom: 14 }}>
        <p style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-1)', margin: '0 0 6px', display: 'flex', alignItems: 'center', gap: 6 }}><ShieldCheck size={13} /> Consentimento (LGPD)</p>
        <p style={{ fontSize: 11.5, color: 'var(--ink-4)', margin: 0 }}>Rode <code>supabase/lgpd_consent.sql</code> no Supabase para registrar consentimentos.</p>
      </section>
    )
  }

  return (
    <section aria-label="Consentimento LGPD" style={{ marginBottom: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
        <p style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-1)', margin: 0, display: 'flex', alignItems: 'center', gap: 6 }}><ShieldCheck size={13} /> Consentimento (LGPD)</p>
        {data && !form && data.hasKeys && (
          <button type="button" onClick={() => setForm({ status: data.status === 'granted' ? 'revoked' : 'granted', basis: data.current?.basis || 'consentimento', evidence: '' })}
            style={{ fontSize: 11, fontWeight: 600, cursor: 'pointer', padding: '4px 9px', borderRadius: 6, background: 'transparent', color: '#A78BFA', border: '1px solid #7C3AED66', fontFamily: 'inherit' }}>
            Registrar
          </button>
        )}
      </div>
      {data === null ? <Loader2 size={16} className="animate-spin" /> : (
        <>
          {!data.hasKeys
            ? <p style={{ fontSize: 11.5, color: 'var(--ink-4)', margin: 0 }}>Cadastre um telefone ou e-mail para registrar o consentimento.</p>
            : <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <ConsentBadge status={data.status} />
                {data.current && <p style={{ fontSize: 11, color: 'var(--ink-3)', margin: 0 }}>{BASIS_LABEL[data.current.basis] || data.current.basis} · {SOURCE_LABEL[data.current.source] || data.current.source}</p>}
              </div>}

          {form && (
            <div style={{ marginTop: 10, padding: 10, borderRadius: 8, background: 'var(--bg)', border: '1px solid var(--border)', display: 'grid', gap: 8 }}>
              <label style={{ fontSize: 11, color: 'var(--ink-3)' }}>Situação
                <select aria-label="Situação" value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value }))} style={{ ...field, marginTop: 4 }}>
                  <option value="granted">Autorizou receber mensagens</option>
                  <option value="revoked">Pediu para não receber</option>
                </select>
              </label>
              <label style={{ fontSize: 11, color: 'var(--ink-3)' }}>Base legal
                <select aria-label="Base legal" value={form.basis} onChange={e => setForm(f => ({ ...f, basis: e.target.value }))} style={{ ...field, marginTop: 4 }}>
                  {Object.entries(BASIS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label style={{ fontSize: 11, color: 'var(--ink-3)' }}>Evidência
                <textarea aria-label="Evidência" rows={2} value={form.evidence} maxLength={500} placeholder="Ex.: aceitou no balcão em 02/12, ficha assinada nº 381"
                  onChange={e => setForm(f => ({ ...f, evidence: e.target.value }))} style={{ ...field, marginTop: 4, resize: 'vertical' }} />
              </label>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" onClick={save} disabled={saving} style={{ flex: 1, fontSize: 12, fontWeight: 700, cursor: 'pointer', padding: '7px 10px', borderRadius: 8, border: 'none', color: '#fff', background: '#7C3AED', opacity: saving ? 0.6 : 1, fontFamily: 'inherit' }}>{saving ? 'Salvando…' : 'Salvar registro'}</button>
                <button type="button" onClick={() => setForm(null)} disabled={saving} style={{ fontSize: 12, cursor: 'pointer', padding: '7px 10px', borderRadius: 8, border: '1px solid var(--border)', color: 'var(--ink-3)', background: 'transparent', fontFamily: 'inherit' }}>Cancelar</button>
              </div>
            </div>
          )}

          {err && <p role="alert" style={{ fontSize: 11.5, color: '#F87171', margin: '6px 0 0' }}>{err}</p>}

          {data.history?.length > 0 && (
            <ul aria-label="Histórico de consentimento" style={{ listStyle: 'none', margin: '10px 0 0', padding: 0, display: 'grid', gap: 6 }}>
              {data.history.slice(0, 6).map(h => {
                const s = STATUS[h.status] || STATUS.none
                return (
                  <li key={h.id} style={{ display: 'flex', gap: 8, fontSize: 11.5 }}>
                    <span style={{ width: 8, height: 8, borderRadius: 999, background: s.color, marginTop: 5, flexShrink: 0 }} />
                    <div style={{ minWidth: 0 }}>
                      <p style={{ margin: 0, color: 'var(--ink-1)', fontWeight: 600 }}>{s.short} · <span style={{ fontWeight: 400, color: 'var(--ink-4)' }}>{fmt(h.created_at)}</span></p>
                      <p style={{ margin: 0, color: 'var(--ink-3)', overflowWrap: 'anywhere' }}>{SOURCE_LABEL[h.source] || h.source}{h.evidence ? ` — ${h.evidence}` : ''}{h.actor ? ` · por ${h.actor}` : ''}</p>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}
    </section>
  )
}
