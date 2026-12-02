// 3.5 — Privacidade (LGPD): consentimento por contato (server/lgpd/consent.js, /api/lgpd).
// Quem autorizou / pediu para sair, regras das campanhas, histórico que serve de prova,
// exportação do histórico e o pedido de acesso do titular.
import React, { useCallback, useEffect, useState } from 'react'
import { ShieldCheck, ShieldOff, Download, Loader2, Database, RefreshCw, Save, FileSearch, Info, Scale } from 'lucide-react'
import { Layout } from '@components/Layout/Layout'
import { CountUp } from '@components/motion'
import { useUndoToast } from '@components/UndoToast'
import { STATUS, SOURCE_LABEL, BASIS_LABEL } from '@components/CRM/Consent'
import api from '@services/api'
import { useAuth } from '@context/AuthContext'

const F = "'DM Sans', sans-serif"
const C = { card: 'var(--card)', bd: 'var(--border)', tx: 'var(--ink-1)', mut: 'var(--ink-3)', org: '#FF6B35', pur: '#7C3AED', green: '#22C55E', red: '#EF4444', yellow: '#EAB308' }
const SPIN = { animation: 'spin 1s linear infinite' }
const DEFAULT_FOOTER = 'Para não receber mais mensagens, responda SAIR.'
const DEFAULT_CONFIRM = 'Pronto! Você não vai mais receber nossas mensagens. Se mudar de ideia, é só responder VOLTAR.'
const errMsg = (e, fb) => e?.response?.data?.error || fb
const fmt = (iso) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
const showKey = (r) => (r.kind === 'phone' && /^\d{12,13}$/.test(r.contact_key)
  ? `+${r.contact_key.slice(0, 2)} (${r.contact_key.slice(2, 4)}) ${r.contact_key.slice(4, -4)}-${r.contact_key.slice(-4)}`
  : r.contact_key)

function download(content, name, type) {
  if (typeof URL.createObjectURL !== 'function') return
  const blob = content instanceof Blob ? content : new Blob([content], { type })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a'); a.href = url; a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// ── Demo ──────────────────────────────────────────────────────────────────────
const dAgo = (d) => new Date(Date.now() - d * 864e5).toISOString()
const DEMO = {
  settings: { optout_footer: true, footer_text: null, confirm_optout: true, confirm_text: null, strict_campaigns: false },
  counts: { granted: 312, revoked: 18 },
  recent: [
    { id: 'r1', kind: 'phone', contact_key: '5543999112233', status: 'revoked', basis: 'consentimento', source: 'mensagem', evidence: 'Mensagem do contato: "sair"', actor: 'contato', created_at: dAgo(0.2) },
    { id: 'r2', kind: 'phone', contact_key: '5511988776655', status: 'granted', basis: 'consentimento', source: 'lead_ads', evidence: 'Formulário do Lead Ads · anúncio Clareamento', actor: 'contato', created_at: dAgo(1) },
    { id: 'r3', kind: 'email', contact_key: 'marina@exemplo.com', status: 'granted', basis: 'contrato', source: 'manual', evidence: 'Contrato assinado em 28/11', actor: 'equipe@clinica.com', created_at: dAgo(4) },
  ],
}

// ── Peças ─────────────────────────────────────────────────────────────────────
function Card({ children, style, glow }) {
  return (
    <section style={{ position: 'relative', background: C.card, border: `1px solid ${glow ? glow + '55' : C.bd}`, borderRadius: 18, padding: 18, fontFamily: F, color: C.tx, overflow: 'hidden', ...style }}>
      {glow && <span aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', background: `radial-gradient(ellipse at 0% 0%, ${glow}1f, transparent 60%)` }} />}
      <div style={{ position: 'relative' }}>{children}</div>
    </section>
  )
}
function Btn({ children, onClick, tone = 'ghost', disabled, type = 'button', ...rest }) {
  const tones = {
    primary: { background: 'linear-gradient(135deg,#FF9A2E,#FF6A1F)', color: '#1A0B02', border: 'none' },
    ghost: { background: 'transparent', color: C.mut, border: `1px solid ${C.bd}` },
  }
  return (
    <button type={type} onClick={onClick} disabled={disabled} className="rf-press" {...rest}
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

function Kpi({ icon: Icon, color, label, value, hint }) {
  return (
    <Card glow={color} style={{ padding: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: C.mut, fontSize: 12.5, fontWeight: 700 }}><Icon size={15} color={color} /> {label}</div>
      <div style={{ fontSize: 30, fontWeight: 800, marginTop: 6, fontVariantNumeric: 'tabular-nums' }}><CountUp value={value} /></div>
      {hint && <p style={{ margin: '2px 0 0', fontSize: 12, color: C.mut }}>{hint}</p>}
    </Card>
  )
}

function Rule({ on, onChange, label, children, desc }) {
  return (
    <div style={{ display: 'grid', gap: 8, padding: '12px 0', borderTop: `1px solid ${C.bd}` }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
        <Switch on={on} onChange={onChange} label={label} />
        <div>
          <p style={{ margin: 0, fontWeight: 700, fontSize: 13.5 }}>{label}</p>
          <p style={{ margin: '2px 0 0', fontSize: 12.5, color: C.mut, lineHeight: 1.45 }}>{desc}</p>
        </div>
      </div>
      {on && children}
    </div>
  )
}

function Settings({ initial, onSave, saving }) {
  const [s, setS] = useState(initial)
  useEffect(() => setS(initial), [initial])
  const set = (k) => (v) => setS(x => ({ ...x, [k]: v }))
  const dirty = JSON.stringify(s) !== JSON.stringify(initial)
  return (
    <Card>
      <h3 style={{ margin: '0 0 4px', fontSize: 15 }}>Regras para mensagens de marketing</h3>
      <p style={{ margin: '0 0 6px', fontSize: 12.5, color: C.mut }}>Valem para campanhas, automações do CRM e follow-ups do agente. Atendimento a quem chamou continua normal.</p>
      <Rule on={!!s.optout_footer} onChange={set('optout_footer')} label="Rodapé de saída nas campanhas" desc="Cada mensagem de campanha termina com a instrução de como parar de receber.">
        <input aria-label="Texto do rodapé" style={inputStyle} value={s.footer_text ?? ''} placeholder={DEFAULT_FOOTER} maxLength={200} onChange={e => set('footer_text')(e.target.value)} />
      </Rule>
      <Rule on={!!s.confirm_optout} onChange={set('confirm_optout')} label="Confirmar quando o contato pedir para sair" desc={'Quem responde SAIR, PARAR, STOP… recebe uma confirmação automática (uma vez). Quem responde VOLTAR volta a receber.'}>
        <textarea aria-label="Texto da confirmação" rows={2} style={{ ...inputStyle, resize: 'vertical' }} value={s.confirm_text ?? ''} placeholder={DEFAULT_CONFIRM} maxLength={300} onChange={e => set('confirm_text')(e.target.value)} />
      </Rule>
      <Rule on={!!s.strict_campaigns} onChange={set('strict_campaigns')} label="Modo estrito" desc="Campanha só vai para quem tem autorização registrada (Lead Ads, formulário ou registro da equipe). Desligado: vai para todos, menos quem pediu para sair." />
      <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 10, borderTop: `1px solid ${C.bd}` }}>
        <Btn tone="primary" disabled={!dirty || saving} onClick={() => onSave(s)}>{saving ? <Loader2 size={14} style={SPIN} /> : <Save size={14} />} Salvar regras</Btn>
      </div>
    </Card>
  )
}

function SubjectRequest({ isDemoMode, showToast }) {
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const run = async () => {
    const v = q.trim(); if (!v) return
    const params = v.includes('@') ? { email: v } : { phone: v }
    if (isDemoMode) { showToast('No modo demo o arquivo não é gerado.'); return }
    setBusy(true)
    try {
      const { data } = await api.get(`/lgpd/titular?${new URLSearchParams(params)}`)
      const n = (data.clients?.length || 0) + (data.messages?.length || 0) + (data.consents?.length || 0)
      download(JSON.stringify(data, null, 2), `dados-titular-${new Date().toISOString().slice(0, 10)}.json`, 'application/json')
      showToast(n ? `Arquivo gerado: ${data.clients.length} ficha(s), ${data.messages.length} mensagem(ns), ${data.consents.length} registro(s) de consentimento.` : 'Nenhum dado encontrado para este contato.')
    } catch (e) { showToast(errMsg(e, 'Não foi possível gerar o arquivo.')) }
    finally { setBusy(false) }
  }
  return (
    <Card>
      <h3 style={{ margin: '0 0 4px', fontSize: 15, display: 'flex', alignItems: 'center', gap: 6 }}><FileSearch size={16} color={C.pur} /> Pedido do titular</h3>
      <p style={{ margin: '0 0 10px', fontSize: 12.5, color: C.mut, lineHeight: 1.45 }}>Quando alguém pedir “quais dados vocês têm de mim?” (LGPD art. 18), gere o arquivo com fichas, conversas e histórico de consentimento desse contato.</p>
      <form onSubmit={(e) => { e.preventDefault(); run() }} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input aria-label="Telefone ou e-mail do titular" style={{ ...inputStyle, flex: '1 1 220px' }} value={q} onChange={e => setQ(e.target.value)} placeholder="Telefone ou e-mail" />
        <Btn tone="primary" type="submit" disabled={busy || !q.trim()}>{busy ? <Loader2 size={14} style={SPIN} /> : <Download size={14} />} Gerar arquivo</Btn>
      </form>
    </Card>
  )
}

export function Lgpd() {
  const { isDemoMode } = useAuth()
  const { toastEl, showToast } = useUndoToast()
  const [data, setData] = useState(null)
  const [missing, setMissing] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    if (isDemoMode) { setData(d => d || DEMO); return }
    try { const { data: s } = await api.get('/lgpd/summary'); setData(s); setMissing(false) }
    catch (e) {
      if (e?.response?.data?.code === 'migration_missing') setMissing(true)
      else showToast('Não foi possível carregar a Privacidade (LGPD).')
    }
  }, [isDemoMode, showToast])
  useEffect(() => { load() }, [load])

  const saveSettings = async (s) => {
    const body = { optout_footer: !!s.optout_footer, confirm_optout: !!s.confirm_optout, strict_campaigns: !!s.strict_campaigns, footer_text: s.footer_text || null, confirm_text: s.confirm_text || null }
    if (isDemoMode) { setData(d => ({ ...d, settings: { ...d.settings, ...body } })); showToast('Regras salvas (modo demo).'); return }
    setSaving(true)
    try { const { data: st } = await api.put('/lgpd/settings', body); setData(d => ({ ...d, settings: st })); showToast('Regras salvas. Já valem para os próximos envios.') }
    catch (e) { showToast(errMsg(e, 'Não foi possível salvar.')) }
    finally { setSaving(false) }
  }

  const exportCsv = async () => {
    if (isDemoMode) { showToast('No modo demo o arquivo não é gerado.'); return }
    try {
      const { data: csv } = await api.get('/lgpd/export.csv', { responseType: 'blob' })
      download(csv, `consentimentos-${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv;charset=utf-8')
    } catch (e) { showToast(errMsg(e, 'Não foi possível exportar.')) }
  }

  const title = 'Privacidade (LGPD)'
  const subtitle = 'Quem autorizou receber mensagens, quem pediu para sair e a prova de cada decisão'
  const kf = <style>{'@keyframes spin{to{transform:rotate(360deg)}}'}</style>

  if (missing) {
    return (
      <Layout title={title} subtitle={subtitle}>
        <Card glow={C.yellow} style={{ maxWidth: 640 }}>
          <Database size={22} color={C.yellow} />
          <h2 style={{ margin: '8px 0 6px', fontSize: 18 }}>Falta ativar no banco</h2>
          <p style={{ margin: 0, fontSize: 14, color: C.mut, lineHeight: 1.5 }}>Rode o arquivo <code>supabase/lgpd_consent.sql</code> no Supabase (SQL Editor → New query → colar → Run) e recarregue esta página. Quem já respondeu SAIR entra automaticamente como “pediu para não receber”.</p>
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

  const strict = !!data.settings?.strict_campaigns
  return (
    <Layout title={title} subtitle={subtitle}>
      <div style={{ display: 'grid', gap: 14, fontFamily: F, color: C.tx }}>
        <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))' }}>
          <Kpi icon={ShieldCheck} color={C.green} label="Autorizaram" value={data.counts?.granted || 0} hint="Recebem campanhas" />
          <Kpi icon={ShieldOff} color={C.red} label="Pediram para não receber" value={data.counts?.revoked || 0} hint="Ficam fora de campanhas e follow-ups" />
          <Card glow={strict ? C.pur : null} style={{ padding: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: C.mut, fontSize: 12.5, fontWeight: 700 }}><Scale size={15} color={C.pur} /> Campanhas</div>
            <div style={{ fontSize: 17, fontWeight: 800, marginTop: 8 }}>{strict ? 'Só quem autorizou' : 'Todos, menos quem saiu'}</div>
            <p style={{ margin: '2px 0 0', fontSize: 12, color: C.mut }}>{strict ? 'Modo estrito ligado' : 'Modo estrito desligado'}</p>
          </Card>
        </div>

        <Card style={{ padding: 14 }}>
          <p style={{ margin: 0, fontSize: 13, color: C.mut, lineHeight: 1.55, display: 'flex', gap: 8 }}>
            <Info size={16} color={C.pur} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>Registro automático: <b style={{ color: C.tx }}>SAIR</b> no chat revoga; <b style={{ color: C.tx }}>VOLTAR</b> autoriza de novo; formulário do Lead Ads autoriza com o formulário como prova. Na ficha do cliente (CRM) a equipe registra autorizações de balcão, contrato ou ficha assinada. Nada no histórico pode ser alterado.</span>
          </p>
        </Card>

        <Settings initial={data.settings} onSave={saveSettings} saving={saving} />

        <Card>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0, fontSize: 15 }}>Histórico (prova de consentimento)</h3>
            <span style={{ marginLeft: 'auto' }}><Btn onClick={exportCsv}><Download size={14} /> Exportar CSV</Btn></span>
          </div>
          {!data.recent?.length ? <p style={{ margin: 0, fontSize: 13, color: C.mut }}>Nenhum registro ainda.</p> : (
            <ul aria-label="Registros de consentimento" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 10 }}>
              {data.recent.map(r => {
                const st = STATUS[r.status] || STATUS.none; const Icon = st.Icon
                return (
                  <li key={r.id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 13 }}>
                    <Icon size={16} color={st.color} style={{ flexShrink: 0, marginTop: 1 }} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <p style={{ margin: 0 }}><b>{showKey(r)}</b> <span style={{ color: st.color, fontWeight: 700, fontSize: 12 }}>{st.short}</span> <span style={{ color: C.mut, fontSize: 12 }}>· {fmt(r.created_at)}</span></p>
                      <p style={{ margin: '1px 0 0', fontSize: 12, color: C.mut, overflowWrap: 'anywhere' }}>{SOURCE_LABEL[r.source] || r.source} · {BASIS_LABEL[r.basis] || r.basis}{r.evidence ? ` — ${r.evidence}` : ''}{r.actor ? ` · por ${r.actor}` : ''}</p>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>

        <SubjectRequest isDemoMode={isDemoMode} showToast={showToast} />
      </div>
      {toastEl}{kf}
    </Layout>
  )
}

export default Lgpd
