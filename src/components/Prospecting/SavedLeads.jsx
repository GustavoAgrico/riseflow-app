// "Meus leads": tudo o que foi prospectado, guardado na conta.
// Situação: novo → contatado → importado (ficha no CRM) | descartado (lista de exclusão).
// Computador: tabela; celular: cartões. Ações em lote nos selecionados.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Loader2, Search, CheckSquare, Square, Download, ShieldCheck, Ban, Trash2, PhoneCall, Inbox, ExternalLink, MapPin, Database, Map as MapIcon, FileText, Wand2, Send, Instagram, Linkedin,
} from 'lucide-react'
import api from '@services/api'
import { Segmented } from '@components/motion'
import { useIsMobile } from '@hooks/useIsMobile'
import { TIER_COLORS } from '@lib/icp'
import { DiagnosisBadge, DiagnosisPanel } from './LeadDiagnosis'
import { skippedText } from '@lib/outreach'
import { SenderDialog } from './SenderDialog'

export const STATUS = {
  novo: ['Novo', '#38BDF8'],
  contatado: ['Contatado', '#A78BFA'],
  importado: ['No CRM', '#22C55E'],
  descartado: ['Descartado', '#94A3B8'],
}
const SOURCE = { cnpj: ['Base CNPJ', Database, '#38BDF8'], google_maps: ['Maps', MapIcon, '#FF6B35'], instagram: ['Instagram', Instagram, '#E1306C'], linkedin: ['LinkedIn', Linkedin, '#0A66C2'], lista: ['Lista', FileText, '#A78BFA'] }

const chip = (color) => ({ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700, color, background: color + '1A', borderRadius: 999, padding: '2px 9px', whiteSpace: 'nowrap' })
const btn = (bg, color = '#fff', off = false) => ({ background: bg, color, border: bg === 'transparent' ? '1px solid var(--border)' : 'none', borderRadius: 10, padding: '8px 12px', fontSize: 12.5, fontWeight: 700, cursor: off ? 'default' : 'pointer', opacity: off ? 0.5 : 1, fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' })
const input = { boxSizing: 'border-box', padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 10, fontSize: 13, outline: 'none', color: 'var(--ink-1)', background: 'var(--card)', fontFamily: 'inherit' }
const errMsg = e => e?.response?.data?.error || e?.message || 'Erro inesperado'
const fmtDate = t => new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' })
// Linha de "Meus leads" → formato do Diagnóstico IA (key = id da linha; leadKey = chave salva).
export const savedForDiag = r => ({
  key: r.id, leadKey: r.key, name: r.name, website: r.website || '', rating: r.data?.rating ?? null, reviews: r.data?.reviews ?? null,
  category: r.category || '', city: r.city || '', state: r.state || '', instagram: r.instagram || '',
  hasWhatsapp: typeof r.has_whatsapp === 'boolean' ? r.has_whatsapp : null, cnpj: r.cnpj || '', placeId: r.data?.placeId || null,
  phone: r.phone || '', company: r.data?.company || null,
})
const phoneText = p => { const d = String(p || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, ''); return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : p || '' }

export function toCsv(rows) {
  const cols = [['Nome', r => r.name], ['Telefone', r => r.phone], ['WhatsApp', r => (r.has_whatsapp === true ? 'sim' : r.has_whatsapp === false ? 'não' : '')], ['E-mail', r => r.email], ['Site', r => r.website], ['Instagram', r => r.instagram],
    ['Cidade', r => r.city], ['UF', r => r.state], ['Segmento', r => r.category], ['CNPJ', r => r.cnpj], ['Tier', r => r.tier], ['Nota', r => r.icp_score], ['Situação', r => STATUS[r.status]?.[0] || r.status], ['Origem', r => SOURCE[r.source]?.[0] || r.source], ['Busca', r => r.search_label], ['Salvo em', r => fmtDate(r.created_at)]]
  const esc = v => { const s = v == null ? '' : String(v); return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
  return '﻿' + [cols.map(c => c[0]).join(';'), ...rows.map(r => cols.map(c => esc(c[1](r))).join(';'))].join('\n')
}

export function SavedLeads({ demo = false, refreshKey = 0, onPrepared }) {
  const mobile = useIsMobile()
  const [status, setStatus] = useState('all')
  const [source, setSource] = useState('')
  const [tier, setTier] = useState('')
  const [q, setQ] = useState('')
  const [rows, setRows] = useState(null)
  const [counts, setCounts] = useState(null)
  const [hasMore, setHasMore] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const [sel, setSel] = useState(() => new Set())
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmDel, setConfirmDel] = useState(false)
  const [diag, setDiag] = useState({}) // id da linha → diagnóstico por IA
  const [openDiag, setOpenDiag] = useState(null)
  const seq = useRef(0)

  const load = useCallback(async (append = false) => {
    if (demo) { setRows([]); setCounts({ total: 0, novo: 0, contatado: 0, importado: 0, descartado: 0 }); return }
    const my = ++seq.current
    try {
      const { data } = await api.get('/prospecting/saved', { params: { status: status === 'all' ? undefined : status, source: source || undefined, tier: tier || undefined, q: q || undefined, offset: append ? rows?.length || 0 : 0, limit: 50 } })
      if (my !== seq.current) return
      setErr('')
      setUnavailable(Boolean(data.unavailable))
      setRows(prev => (append ? [...(prev || []), ...data.rows] : data.rows))
      if (data.counts) setCounts(data.counts)
      setHasMore(Boolean(data.hasMore))
      if (!append) setSel(new Set())
    } catch (e) { setErr(errMsg(e)); setRows(r => r || []) }
  }, [demo, status, source, tier, q, rows?.length])

  // Filtros mudam → recarrega (texto com pausa).
  useEffect(() => { const t = setTimeout(() => load(false), q ? 300 : 0); return () => clearTimeout(t) // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, source, tier, q, refreshKey, demo])

  // Diagnósticos já feitos para os leads da lista.
  useEffect(() => {
    if (demo || !rows?.length) return
    let alive = true
    const missing = rows.filter(r => !diag[r.id] && r.key)
    if (!missing.length) return
    api.post('/prospecting/diagnoses', { leads: missing.map(savedForDiag) }).then(({ data }) => {
      if (!alive || !data?.results?.length) return
      setDiag(m => { const n = { ...m }; for (const d of data.results) n[d.key] = d; return n })
    }).catch(() => {})
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, demo])

  const chosen = useMemo(() => (rows || []).filter(r => sel.has(r.id)), [rows, sel])
  const allOn = rows?.length > 0 && rows.every(r => sel.has(r.id))
  const toggle = id => setSel(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  const toggleAll = () => setSel(allOn ? new Set() : new Set((rows || []).map(r => r.id)))

  const act = async (name, fn, msg) => {
    setBusy(name); setErr(''); setNotice('')
    try { const r = await fn(); if (msg) setNotice(typeof msg === 'function' ? msg(r) : msg); await load(false) } catch (e) { setErr(errMsg(e)) }
    setBusy('')
  }
  const ids = chosen.map(r => r.id)
  const setStatusTo = (s, list = ids) => act(`status-${s}`, () => api.patch('/prospecting/saved', { ids: list, status: s }), s === 'descartado' ? 'Descartados: não voltam em novas buscas.' : null)
  const importNow = () => act('import', async () => (await api.post('/prospecting/saved/import', { ids }, { timeout: 60000 })).data,
    r => [`${r.imported} importado${r.imported !== 1 ? 's' : ''} para o CRM`, r.skipped ? `${r.skipped} já existia${r.skipped !== 1 ? 'm' : ''} ou sem telefone` : '', r.excluded ? `${r.excluded} na lista de exclusão` : ''].filter(Boolean).join(' · ') + '.')
  const checkWa = () => act('wa', async () => {
    const withPhone = chosen.filter(r => r.phone)
    let yes = 0, no = 0
    for (let i = 0; i < withPhone.length; i += 25) {
      const { data } = await api.post('/prospecting/saved/check-whatsapp', { ids: withPhone.slice(i, i + 25).map(r => r.id) }, { timeout: 180000 })
      for (const v of Object.values(data.results || {})) { if (v === true) yes++; if (v === false) no++ }
    }
    return { yes, no }
  }, r => `WhatsApp validado: ${r.yes} com WhatsApp, ${r.no} sem.`)
  const diagnose = async (list, force = false) => {
    const todo = list.slice(0, 20)
    if (!todo.length) return
    setBusy(force ? `diag-${todo[0].id}` : 'diag'); setErr(''); setNotice('')
    let made = 0, limited = 0
    try {
      for (let i = 0; i < todo.length; i += 5) {
        const { data } = await api.post('/prospecting/diagnose', { leads: todo.slice(i, i + 5).map(savedForDiag), force }, { timeout: 150000 })
        setDiag(m => { const n = { ...m }; for (const d of data.results || []) n[d.key] = d; return n })
        made += (data.results || []).length; limited += data.limited || 0
        if (data.limited) break
      }
      if (todo.length === 1) setOpenDiag(todo[0].id)
      setNotice(`${made} lead${made !== 1 ? 's' : ''} diagnosticado${made !== 1 ? 's' : ''}${limited ? ` · limite de 60 por hora atingido (${limited} ficaram para depois)` : ''}.`)
    } catch (e) {
      setErr(e?.response?.data?.code === 'migration_missing' ? 'Para usar o Diagnóstico IA, rode a migração supabase/lead_diagnoses.sql no Supabase.' : errMsg(e))
    }
    setBusy('')
  }
  // Abordagem (Fase 4): cria os rascunhos e leva para a aba Abordagem.
  const [askSender, setAskSender] = useState(false)
  const prepareOutreach = async (identity) => {
    setAskSender(false)
    setBusy('outreach'); setErr(''); setNotice('')
    try {
      const { data } = await api.post('/prospecting/outreach/prepare', { ids: ids.slice(0, 50), identity }, { timeout: 120000 })
      const out = data.skipped?.length ? ` · ${data.skipped.length} ficaram de fora: ${skippedText(data.skipped)}` : ''
      if (data.created && onPrepared) onPrepared(`${data.created} mensage${data.created !== 1 ? 'ns' : 'm'} pronta${data.created !== 1 ? 's' : ''} para você revisar e aprovar${out}.`)
      else setNotice(data.created ? `${data.created} mensagens prontas na aba Abordagem${out}.` : `Nenhuma mensagem criada${out}.`)
    } catch (e) {
      setErr(e?.response?.data?.code === 'migration_missing' ? 'Para usar a abordagem, rode a migração supabase/prospect_outreach.sql no Supabase.' : errMsg(e))
    }
    setBusy('')
  }
  const remove = () => act('del', () => api.delete('/prospecting/saved', { data: { ids } }), `${ids.length} lead${ids.length !== 1 ? 's' : ''} excluído${ids.length !== 1 ? 's' : ''} da lista.`).then(() => setConfirmDel(false))
  const exportCsv = () => {
    const list = chosen.length ? chosen : rows || []
    const url = URL.createObjectURL(new Blob([toCsv(list)], { type: 'text/csv;charset=utf-8' }))
    Object.assign(document.createElement('a'), { href: url, download: `meus-leads-${new Date().toISOString().slice(0, 10)}.csv` }).click()
    URL.revokeObjectURL(url)
  }

  const statusOpts = [['all', `Todos${counts ? ` ${counts.total}` : ''}`], ...Object.entries(STATUS).map(([k, [l]]) => [k, `${l}${counts ? ` ${counts[k] || 0}` : ''}`])]
  const off = Boolean(busy)

  const RowStatus = ({ r }) => (r.status === 'importado'
    ? (r.client_id
      ? <Link to={`/crm?abrir=${r.client_id}`} style={{ ...chip(STATUS.importado[1]), textDecoration: 'none' }}>No CRM <ExternalLink size={10} /></Link>
      : <span style={chip(STATUS.importado[1])}>No CRM</span>)
    : (
      <select aria-label={`Situação de ${r.name}`} value={r.status} disabled={off} onChange={e => setStatusTo(e.target.value, [r.id])}
        style={{ ...input, padding: '3px 8px', fontSize: 12, color: STATUS[r.status][1], fontWeight: 700 }}>
        {['novo', 'contatado', 'descartado'].map(s => <option key={s} value={s}>{STATUS[s][0]}</option>)}
      </select>
    ))
  const TierBadge = ({ r }) => r.tier ? (
    <span title={(r.data?.icpReasons || []).join(' · ')} style={{ width: 30, height: 30, borderRadius: 9, display: 'inline-grid', placeItems: 'center', fontWeight: 900, fontSize: 13, color: '#fff', background: TIER_COLORS[r.tier], flexShrink: 0 }}>{r.tier}</span>
  ) : <span style={{ width: 30, height: 30, borderRadius: 9, display: 'inline-grid', placeItems: 'center', fontSize: 11, color: 'var(--ink-4)', border: '1px dashed var(--border)', flexShrink: 0 }}>—</span>
  const Wa = ({ r }) => (r.has_whatsapp === true ? <span style={chip('#25D366')}><ShieldCheck size={10} /> WhatsApp</span> : r.has_whatsapp === false ? <span style={chip('#EAB308')}>Sem WhatsApp</span> : null)
  const Src = ({ r }) => { const [l, Icon, c] = SOURCE[r.source] || [r.source, Database, '#94A3B8']; return <span style={chip(c)}><Icon size={10} /> {l}</span> }
  const Check = ({ r }) => (
    <button type="button" onClick={() => toggle(r.id)} aria-label={`Selecionar ${r.name}`} style={{ background: 'none', border: 'none', color: sel.has(r.id) ? '#FF6B35' : 'var(--ink-4)', cursor: 'pointer', padding: 0, display: 'flex' }}>
      {sel.has(r.id) ? <CheckSquare size={16} /> : <Square size={16} />}
    </button>
  )

  return (
    <div className="rf-panel" style={{ padding: mobile ? 14 : 20 }}>
      {askSender && <SenderDialog count={Math.min(ids.length, 50)} onConfirm={prepareOutreach} onClose={() => setAskSender(false)} />}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        <h3 className="rf-section-title" style={{ margin: 0 }}>Meus leads</h3>
        <span style={{ fontSize: 12, color: 'var(--ink-4)' }}>Tudo o que você prospectou fica aqui, mesmo sem importar.</span>
      </div>
      <div style={{ overflowX: 'auto', marginBottom: 12 }}>
        <Segmented label="Situação" size="sm" accent="#38BDF8" options={statusOpts} value={status} onChange={setStatus} />
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <span style={{ position: 'relative', flex: '1 1 200px' }}>
          <Search size={14} style={{ position: 'absolute', left: 10, top: 10, color: 'var(--ink-4)' }} />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Nome, cidade, segmento, telefone ou CNPJ" aria-label="Buscar nos meus leads" style={{ ...input, width: '100%', paddingLeft: 30 }} />
        </span>
        <select value={source} onChange={e => setSource(e.target.value)} aria-label="Origem" style={input}>
          <option value="">Todas as origens</option>
          {Object.entries(SOURCE).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <select value={tier} onChange={e => setTier(e.target.value)} aria-label="Tier" style={input}>
          <option value="">Todos os Tiers</option>
          {['A', 'B', 'C'].map(t => <option key={t} value={t}>Tier {t}</option>)}
        </select>
      </div>

      {unavailable && <p style={{ margin: '0 0 12px', padding: '10px 14px', borderRadius: 10, background: '#EAB30818', border: '1px solid #EAB30855', color: '#EAB308', fontSize: 13 }}>A lista ainda não está ativa: rode a migração <code>supabase/prospect_leads.sql</code> no Supabase.</p>}
      {err && (
        <div role="alert" style={{ margin: '0 0 12px', padding: '10px 14px', borderRadius: 10, background: '#EF444418', border: '1px solid #EF444455', color: '#F87171', fontSize: 13, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ flex: 1, minWidth: 200 }}>{err}</span>
          <button type="button" onClick={() => { setErr(''); load(false) }} style={{ border: '1px solid #EF444477', background: 'transparent', color: '#F87171', borderRadius: 8, padding: '5px 10px', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Tentar de novo</button>
        </div>
      )}
      {notice && <p style={{ margin: '0 0 12px', padding: '10px 14px', borderRadius: 10, background: '#10B98118', border: '1px solid #10B98155', color: '#34D399', fontSize: 13 }}>{notice}</p>}

      {/* Ações em lote */}
      {chosen.length > 0 && (
        <div className="rf-pop" style={{ position: mobile ? 'sticky' : 'static', top: 8, zIndex: 5, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', padding: 10, marginBottom: 12, borderRadius: 12, background: 'var(--surface-1)', border: '1px solid var(--border)' }}>
          <b style={{ fontSize: 13, color: 'var(--ink-1)', marginRight: 4 }}>{chosen.length} selecionado{chosen.length !== 1 ? 's' : ''}</b>
          <button type="button" onClick={importNow} disabled={off} style={btn('#FF6B35', '#fff', off)}>{busy === 'import' ? <Loader2 size={13} className="animate-spin" /> : <PhoneCall size={13} />} Importar para o CRM</button>
          <button type="button" onClick={checkWa} disabled={off} style={btn('transparent', '#25D366', off)}>{busy === 'wa' ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} />} Validar WhatsApp</button>
          <button type="button" onClick={() => setAskSender(true)} disabled={off} title="Prepara a 1ª mensagem de WhatsApp de cada um (até 50). Você revisa e aprova antes de qualquer envio." style={btn('transparent', '#22C55E', off)}>{busy === 'outreach' ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} Preparar abordagem</button>
          <button type="button" onClick={() => diagnose(chosen.filter(r => !diag[r.id]).length ? chosen.filter(r => !diag[r.id]) : chosen)} disabled={off} title="Nota de encaixe 0–100, oportunidades e sugestão de abertura (até 20 por vez)" style={btn('transparent', '#A78BFA', off)}>{busy === 'diag' ? <Loader2 size={13} className="animate-spin" /> : <Wand2 size={13} />} Diagnóstico IA</button>
          <button type="button" onClick={() => setStatusTo('contatado')} disabled={off} style={btn('transparent', '#A78BFA', off)}>Marcar contatado</button>
          <button type="button" onClick={() => setStatusTo('descartado')} disabled={off} style={btn('transparent', '#F87171', off)}><Ban size={13} /> Descartar</button>
          <button type="button" onClick={exportCsv} style={btn('transparent', 'var(--ink-1)')}><Download size={13} /> CSV</button>
          {!confirmDel ? (
            <button type="button" onClick={() => setConfirmDel(true)} disabled={off} style={btn('transparent', 'var(--ink-3)', off)}><Trash2 size={13} /> Excluir</button>
          ) : (
            <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
              <span style={{ fontSize: 12, color: '#F87171' }}>Tirar da lista (o CRM não muda)?</span>
              <button type="button" onClick={remove} disabled={off} style={btn('#EF4444', '#fff', off)}>Excluir</button>
              <button type="button" onClick={() => setConfirmDel(false)} style={btn('transparent', 'var(--ink-3)')}>Cancelar</button>
            </span>
          )}
        </div>
      )}

      {rows === null ? <Loader2 size={18} className="animate-spin" /> : rows.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '30px 10px', color: 'var(--ink-4)' }}>
          <Inbox size={28} style={{ marginBottom: 8 }} />
          <p style={{ margin: 0, fontSize: 13 }}>{q || source || tier || status !== 'all' ? 'Nenhum lead com esses filtros.' : 'Nenhum lead salvo ainda. Na aba "Buscar", use "Salvar em Meus leads" ou importe para o CRM — os importados aparecem aqui também.'}</p>
        </div>
      ) : mobile ? (
        <div style={{ display: 'grid', gap: 10 }}>
          <button type="button" onClick={toggleAll} style={{ ...btn('transparent', 'var(--ink-3)'), justifySelf: 'start' }}>{allOn ? <CheckSquare size={14} /> : <Square size={14} />} Selecionar todos</button>
          {rows.map(r => (
            <div key={r.id} style={{ padding: 12, borderRadius: 12, border: `1px solid ${sel.has(r.id) ? '#FF6B3566' : 'var(--border)'}`, background: 'var(--bg)' }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                <Check r={r} />
                <TierBadge r={r} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--ink-1)', overflowWrap: 'anywhere' }}>{r.name}</div>
                  <div style={{ fontSize: 12, color: 'var(--ink-4)', overflowWrap: 'anywhere' }}>{[r.category, [r.city, r.state].filter(Boolean).join('/')].filter(Boolean).join(' · ') || '—'}</div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
                {r.phone && <a href={`tel:${r.phone}`} style={{ fontSize: 13, color: 'var(--ink-1)', fontVariantNumeric: 'tabular-nums' }}>{phoneText(r.phone)}</a>}
                <Wa r={r} /><Src r={r} />
                {diag[r.id] && <DiagnosisBadge d={diag[r.id]} open={openDiag === r.id} onClick={() => setOpenDiag(k => (k === r.id ? null : r.id))} />}
                <span style={{ marginLeft: 'auto' }}><RowStatus r={r} /></span>
              </div>
              {diag[r.id] && openDiag === r.id && (
                <div style={{ marginTop: 10 }}><DiagnosisPanel d={diag[r.id]} name={r.name} redoing={busy === `diag-${r.id}`} onRedo={() => diagnose([r], true)} /></div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 820 }}>
            <thead>
              <tr>
                {[<button key="all" type="button" onClick={toggleAll} aria-label="Selecionar todos" style={{ background: 'none', border: 'none', color: 'var(--ink-3)', cursor: 'pointer', padding: 0, display: 'flex' }}>{allOn ? <CheckSquare size={16} /> : <Square size={16} />}</button>,
                  'Tier', 'Empresa', 'Telefone', 'Cidade', 'Origem', 'Salvo em', 'Situação'].map((h, i) => (
                  <th key={i} style={{ padding: '0 10px 10px', fontSize: 11, color: 'var(--ink-4)', textAlign: 'left', textTransform: 'uppercase', letterSpacing: '.04em', whiteSpace: 'nowrap' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <React.Fragment key={r.id}>
                <tr style={{ opacity: r.status === 'descartado' ? 0.6 : 1 }}>
                  <td style={td}><Check r={r} /></td>
                  <td style={td}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><TierBadge r={r} />{r.icp_score != null && <b style={{ fontVariantNumeric: 'tabular-nums' }}>{r.icp_score}</b>}</span>
                    {diag[r.id] && <div><DiagnosisBadge d={diag[r.id]} open={openDiag === r.id} onClick={() => setOpenDiag(k => (k === r.id ? null : r.id))} /></div>}
                  </td>
                  <td style={{ ...td, minWidth: 220 }}>
                    <div style={{ fontWeight: 700, color: 'var(--ink-1)' }}>{r.name}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-4)' }}>{r.category || '—'}{r.search_label ? ` · busca: ${r.search_label}` : ''}</div>
                  </td>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>
                    <div style={{ fontVariantNumeric: 'tabular-nums' }}>{phoneText(r.phone) || '—'}</div>
                    <Wa r={r} />
                  </td>
                  <td style={{ ...td, color: 'var(--ink-3)', whiteSpace: 'nowrap' }}>{r.city ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><MapPin size={12} />{r.city}{r.state ? `/${r.state}` : ''}</span> : '—'}</td>
                  <td style={td}><Src r={r} /></td>
                  <td style={{ ...td, color: 'var(--ink-3)', whiteSpace: 'nowrap' }}>{fmtDate(r.created_at)}</td>
                  <td style={td}><RowStatus r={r} /></td>
                </tr>
                {diag[r.id] && openDiag === r.id && (
                  <tr><td colSpan={8} style={{ padding: '0 10px 12px' }}>
                    <DiagnosisPanel d={diag[r.id]} name={r.name} redoing={busy === `diag-${r.id}`} onRedo={() => diagnose([r], true)} />
                  </td></tr>
                )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {hasMore && (
        <div style={{ textAlign: 'center', marginTop: 12 }}>
          <button type="button" onClick={() => load(true)} style={btn('transparent', 'var(--ink-1)')}>Carregar mais</button>
        </div>
      )}
    </div>
  )
}

const td = { padding: '10px', borderTop: '1px solid var(--border)', fontSize: 13, verticalAlign: 'middle' }

export default SavedLeads
