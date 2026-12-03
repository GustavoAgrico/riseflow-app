// Empresas (CRM 3.1): cada empresa com seus contatos e todos os negócios
// (principal de cada contato + adicionais). Os contatos são ligados sozinhos
// pelo campo "Empresa" (nome sem Ltda/ME/acentos) ou pelo CNPJ da prospecção.
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Building2, Search, Plus, Loader2, X, Users, Briefcase, Trophy, Trash2, Pencil, Check, AlertCircle, MapPin } from 'lucide-react'
import { Layout } from '@components/Layout/Layout'
import api from '@services/api'
import { useAuth } from '@context/AuthContext'
import { useStages } from '@hooks/useStages'
import { useQueryAction } from '@hooks/useQueryAction'
import { useIsMobile } from '@hooks/useIsMobile'
import { FavStar } from '@components/FavStar'
import { companyFav } from '@lib/favorites'

const C = { bg: 'var(--bg)', card: 'var(--card)', bd: 'var(--border)', tx: 'var(--ink-1)', mut: 'var(--ink-3)', faint: 'var(--ink-4)', pur: '#7C3AED' }
const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
const errMsg = (e) => e?.response?.data?.error || e?.message || 'Erro inesperado'
const fmtCnpj = (d) => (String(d || '').length === 14 ? String(d).replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : d || '')
const ago = (t) => { if (!t) return '—'; const d = Math.floor((Date.now() - new Date(t)) / 86400000); return d <= 0 ? 'hoje' : d === 1 ? 'ontem' : `há ${d} dias` }
const input = { width: '100%', boxSizing: 'border-box', padding: '9px 12px', border: `1px solid ${C.bd}`, borderRadius: 10, fontSize: 13, outline: 'none', color: C.tx, background: C.bg, fontFamily: 'inherit' }
const btn = (bg, color = '#fff') => ({ background: bg, color, border: bg === 'transparent' ? `1px solid ${C.bd}` : 'none', borderRadius: 10, padding: '9px 14px', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 6 })

const DEMO = [
  { id: 'demo1', name: 'Clínica Sorriso', city: 'Londrina', uf: 'PR', segment: 'Odontologia', contacts: 3, openDeals: 2, openValue: 8400, wonDeals: 1, wonValue: 3200, lostDeals: 0, lastActivity: new Date().toISOString() },
  { id: 'demo2', name: 'Imobiliária Horizonte', city: 'Curitiba', uf: 'PR', segment: 'Imóveis', contacts: 2, openDeals: 1, openValue: 5000, wonDeals: 0, wonValue: 0, lostDeals: 1, lastActivity: new Date(Date.now() - 3 * 86400000).toISOString() },
]
const FIELDS = [['name', 'Nome *'], ['cnpj', 'CNPJ'], ['segment', 'Segmento'], ['city', 'Cidade'], ['uf', 'UF'], ['phone', 'Telefone'], ['email', 'E-mail'], ['website', 'Site']]

export function Companies() {
  const { isDemoMode } = useAuth()
  const isMobile = useIsMobile()
  const [list, setList] = useState(null)
  const [err, setErr] = useState('')
  const [q, setQ] = useState('')
  const [sort, setSort] = useState('valor')
  const [openId, setOpenId] = useState(null)
  const [creating, setCreating] = useState(false)

  const load = useCallback(async () => {
    if (isDemoMode) { setList(DEMO); return }
    try { const { data } = await api.get('/companies'); setList(data || []); setErr('') }
    catch (e) { setErr(errMsg(e)); setList([]) }
  }, [isDemoMode])
  useEffect(() => { load() }, [load])
  useQueryAction('abrir', (id) => setOpenId(id))
  useQueryAction('nova', () => setCreating(true))

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    const rows = (list || []).filter(c => !t || [c.name, c.city, c.segment, c.cnpj].some(v => String(v || '').toLowerCase().includes(t)))
    const by = {
      valor: (a, b) => (b.openValue + b.wonValue) - (a.openValue + a.wonValue),
      nome: (a, b) => a.name.localeCompare(b.name, 'pt-BR'),
      recente: (a, b) => String(b.lastActivity || '').localeCompare(String(a.lastActivity || '')),
      contatos: (a, b) => b.contacts - a.contacts,
    }
    return [...rows].sort(by[sort])
  }, [list, q, sort])
  const totals = useMemo(() => (list || []).reduce((t, c) => ({ open: t.open + c.openValue, won: t.won + c.wonValue, deals: t.deals + c.openDeals }), { open: 0, won: 0, deals: 0 }), [list])

  return (
    <Layout title="Empresas" subtitle={list ? `${list.length} empresa${list.length !== 1 ? 's' : ''} · ${totals.deals} negócio${totals.deals !== 1 ? 's' : ''} em aberto (${brl(totals.open)})` : ''}>
      <div style={{ padding: isMobile ? 12 : 20, maxWidth: 1200, margin: '0 auto', color: C.tx }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
          <div style={{ position: 'relative', flex: '1 1 220px' }}>
            <Search size={15} color="var(--ink-4)" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)' }} />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar por nome, cidade, segmento ou CNPJ" aria-label="Buscar empresa" style={{ ...input, paddingLeft: 32 }} />
          </div>
          <select value={sort} onChange={e => setSort(e.target.value)} aria-label="Ordenar" style={{ ...input, width: 'auto' }}>
            <option value="valor">Maior valor</option><option value="recente">Atividade recente</option><option value="contatos">Mais contatos</option><option value="nome">Nome</option>
          </select>
          <button type="button" onClick={() => !isDemoMode && setCreating(true)} disabled={isDemoMode} style={{ ...btn(C.pur), opacity: isDemoMode ? 0.5 : 1 }}><Plus size={15} /> Nova empresa</button>
        </div>
        <p style={{ margin: '0 0 12px', fontSize: 12.5, color: C.mut }}>
          Os contatos entram aqui sozinhos: basta preencher o campo <b>Empresa</b> no CRM ou em Clientes (Ltda, ME, acentos e maiúsculas não importam) — leads da prospecção por CNPJ já chegam ligados.
        </p>
        {err && <p role="alert" style={{ display: 'flex', gap: 6, alignItems: 'center', color: '#F87171', fontSize: 13 }}><AlertCircle size={15} /> {err}</p>}
        {list === null ? <Loader2 size={22} className="animate-spin" color={C.pur} /> : shown.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 40, border: `1px dashed ${C.bd}`, borderRadius: 14, color: C.mut, fontSize: 13 }}>
            <Building2 size={28} style={{ marginBottom: 8, opacity: 0.6 }} /><br />
            {q ? 'Nenhuma empresa com essa busca.' : 'Nenhuma empresa ainda. Preencha "Empresa" nos seus contatos ou crie uma aqui.'}
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
            {shown.map(c => (
              <button key={c.id} type="button" onClick={() => setOpenId(c.id)} className="rf-lift"
                style={{ textAlign: 'left', background: C.card, border: `1px solid ${C.bd}`, borderRadius: 14, padding: 14, cursor: 'pointer', color: C.tx, fontFamily: 'inherit' }}>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 10 }}>
                  <span style={{ width: 36, height: 36, borderRadius: 10, background: '#7C3AED22', color: '#A78BFA', display: 'grid', placeItems: 'center', flexShrink: 0 }}><Building2 size={17} /></span>
                  <div style={{ minWidth: 0 }}>
                    <b style={{ display: 'block', fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</b>
                    <span style={{ fontSize: 11.5, color: C.faint }}>{[c.segment, [c.city, c.uf].filter(Boolean).join('/')].filter(Boolean).join(' · ') || 'sem dados'}</span>
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6, fontSize: 11.5 }}>
                  <Stat icon={Users} label="contatos" value={c.contacts} />
                  <Stat icon={Briefcase} label={`aberto${c.openDeals !== 1 ? 's' : ''} · ${c.openDeals}`} value={brl(c.openValue)} />
                  <Stat icon={Trophy} label="ganho" value={brl(c.wonValue)} color="#22C55E" />
                </div>
                <div style={{ fontSize: 11, color: C.faint, marginTop: 8 }}>Última atividade: {ago(c.lastActivity)}</div>
              </button>
            ))}
          </div>
        )}
      </div>
      {openId && <CompanyDrawer id={openId} demo={isDemoMode} mobile={isMobile} onClose={() => setOpenId(null)} onChanged={load} />}
      {creating && <NewCompanyModal onClose={() => setCreating(false)} onCreated={(c) => { setCreating(false); load(); setOpenId(c.id) }} onOpenExisting={(id) => { setCreating(false); setOpenId(id) }} />}
    </Layout>
  )
}

function Stat({ icon: Icon, label, value, color = 'var(--ink-1)' }) {
  return (
    <div style={{ background: 'var(--bg)', borderRadius: 8, padding: '6px 8px', minWidth: 0 }}>
      <div style={{ fontWeight: 800, color, fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{value}</div>
      <div style={{ color: 'var(--ink-4)', display: 'flex', alignItems: 'center', gap: 3, fontSize: 10.5 }}><Icon size={10} /> {label}</div>
    </div>
  )
}

function NewCompanyModal({ onClose, onCreated, onOpenExisting }) {
  const [f, setF] = useState({ name: '', cnpj: '', segment: '', city: '', uf: '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const save = async () => {
    if (!f.name.trim() || busy) return
    setBusy(true); setErr(null)
    try { const { data } = await api.post('/companies', f); onCreated(data) }
    catch (e) { setErr({ text: errMsg(e), existing: e?.response?.data?.existing || null }) }
    setBusy(false)
  }
  return (
    <div role="dialog" aria-modal="true" aria-label="Nova empresa" onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 80, background: 'rgba(0,0,0,.55)', display: 'grid', placeItems: 'center', padding: 16 }}>
      <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 440, background: C.card, border: `1px solid ${C.bd}`, borderRadius: 16, padding: 20, color: C.tx }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 12 }}><b style={{ flex: 1, fontSize: 16 }}>Nova empresa</b><button type="button" aria-label="Fechar" onClick={onClose} style={{ background: 'none', border: 'none', color: C.mut, cursor: 'pointer' }}><X size={18} /></button></div>
        <div style={{ display: 'grid', gap: 8 }}>
          {[['name', 'Nome *'], ['cnpj', 'CNPJ'], ['segment', 'Segmento']].map(([k, l]) => <input key={k} value={f[k]} onChange={e => setF(x => ({ ...x, [k]: e.target.value }))} placeholder={l} aria-label={l} style={input} />)}
          <div style={{ display: 'flex', gap: 8 }}>
            <input value={f.city} onChange={e => setF(x => ({ ...x, city: e.target.value }))} placeholder="Cidade" aria-label="Cidade" style={input} />
            <input value={f.uf} onChange={e => setF(x => ({ ...x, uf: e.target.value }))} placeholder="UF" aria-label="UF" maxLength={2} style={{ ...input, width: 70 }} />
          </div>
        </div>
        {err && <p role="alert" style={{ margin: '10px 0 0', fontSize: 13, color: '#F87171' }}>{err.text} {err.existing && <button type="button" onClick={() => onOpenExisting(err.existing.id)} style={{ background: 'none', border: 'none', color: '#A78BFA', textDecoration: 'underline', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13 }}>Abrir</button>}</p>}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
          <button type="button" onClick={onClose} style={btn('transparent', C.mut)}>Cancelar</button>
          <button type="button" onClick={save} disabled={busy || !f.name.trim()} style={{ ...btn(C.pur), opacity: busy || !f.name.trim() ? 0.55 : 1 }}>{busy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Criar</button>
        </div>
      </div>
    </div>
  )
}

export function CompanyDrawer({ id, demo, mobile, onClose, onChanged }) {
  const navigate = useNavigate()
  const { stages } = useStages()
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [edit, setEdit] = useState(null)
  const [busy, setBusy] = useState(false)
  const stage = (k) => stages.find(s => s.key === k) || { label: k, color: '#94A3B8' }

  const load = useCallback(async () => {
    if (demo) { const c = DEMO.find(x => x.id === id) || DEMO[0]; setData({ company: c, contacts: [], deals: [] }); return }
    try { const { data: d } = await api.get(`/companies/${id}`); setData(d); setErr('') } catch (e) { setErr(errMsg(e)) }
  }, [id, demo])
  useEffect(() => { load() }, [load])

  const save = async () => {
    setBusy(true); setErr('')
    try { await api.patch(`/companies/${id}`, edit); setEdit(null); await load(); onChanged?.() } catch (e) { setErr(errMsg(e)) }
    setBusy(false)
  }
  const remove = async () => {
    if (!window.confirm(`Excluir a empresa "${data.company.name}"?\n\nOs contatos e negócios continuam no CRM, só deixam de estar ligados a ela (o campo "Empresa" deles fica vazio).`)) return
    try { await api.delete(`/companies/${id}`); onChanged?.(); onClose() } catch (e) { setErr(errMsg(e)) }
  }

  const c = data?.company
  const open = (data?.deals || []).filter(d => !d.won_at && !d.lost_at)
  const closed = (data?.deals || []).filter(d => d.won_at || d.lost_at)
  return (
    <div role="dialog" aria-modal="true" aria-label={c ? `Empresa ${c.name}` : 'Empresa'} onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 70, background: 'rgba(0,0,0,.45)', display: 'flex', justifyContent: 'flex-end' }}>
      <aside onClick={e => e.stopPropagation()} style={{ width: mobile ? '100%' : 460, height: '100%', overflowY: 'auto', background: C.card, borderLeft: `1px solid ${C.bd}`, padding: 20, color: C.tx, boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
          <Building2 size={18} color="#A78BFA" />
          <b style={{ flex: 1, fontSize: 16, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c?.name || '…'}</b>
          {c && <FavStar item={companyFav(c)} size={16} />}
          {c && !demo && !edit && <button type="button" aria-label="Editar empresa" onClick={() => setEdit(Object.fromEntries(FIELDS.map(([k]) => [k, k === 'cnpj' ? fmtCnpj(c[k]) : c[k] || ''])))} style={{ background: 'none', border: 'none', color: C.mut, cursor: 'pointer' }}><Pencil size={16} /></button>}
          <button type="button" aria-label="Fechar" onClick={onClose} style={{ background: 'none', border: 'none', color: C.mut, cursor: 'pointer' }}><X size={18} /></button>
        </div>
        {err && <p role="alert" style={{ color: '#F87171', fontSize: 13 }}>{err}</p>}
        {!data ? <Loader2 size={20} className="animate-spin" /> : (
          <>
            {edit ? (
              <div style={{ display: 'grid', gap: 8, marginBottom: 14 }}>
                {FIELDS.map(([k, l]) => <label key={k} style={{ fontSize: 11.5, color: C.mut }}>{l}<input value={edit[k]} onChange={e => setEdit(x => ({ ...x, [k]: e.target.value }))} aria-label={l} style={{ ...input, marginTop: 3 }} /></label>)}
                <label style={{ fontSize: 11.5, color: C.mut }}>Observações<textarea value={edit.notes ?? c.notes ?? ''} onChange={e => setEdit(x => ({ ...x, notes: e.target.value }))} rows={3} aria-label="Observações" style={{ ...input, marginTop: 3, resize: 'vertical' }} /></label>
                <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between' }}>
                  <button type="button" onClick={remove} style={btn('transparent', '#F87171')}><Trash2 size={14} /> Excluir</button>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button" onClick={() => setEdit(null)} style={btn('transparent', C.mut)}>Cancelar</button>
                    <button type="button" onClick={save} disabled={busy || !String(edit.name || '').trim()} style={btn(C.pur)}>{busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Salvar</button>
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ fontSize: 12.5, color: C.mut, display: 'grid', gap: 4, marginBottom: 14 }}>
                {c.cnpj && <span>CNPJ {fmtCnpj(c.cnpj)}</span>}
                {(c.city || c.uf || c.segment) && <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}><MapPin size={12} /> {[c.segment, [c.city, c.uf].filter(Boolean).join('/')].filter(Boolean).join(' · ')}</span>}
                {[c.phone, c.email, c.website].filter(Boolean).map(v => <span key={v}>{v}</span>)}
                {c.notes && <span style={{ color: C.tx, whiteSpace: 'pre-wrap' }}>{c.notes}</span>}
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6, marginBottom: 16 }}>
              <Stat icon={Briefcase} label={`em aberto · ${c.openDeals}`} value={brl(c.openValue)} />
              <Stat icon={Trophy} label={`ganhos · ${c.wonDeals}`} value={brl(c.wonValue)} color="#22C55E" />
              <Stat icon={X} label="perdidos" value={c.lostDeals} color="#F87171" />
            </div>

            <h4 style={{ margin: '0 0 6px', fontSize: 13 }}>Contatos ({data.contacts.length})</h4>
            {data.contacts.length === 0 ? <p style={{ fontSize: 12, color: C.faint }}>Nenhum contato ligado.</p> : data.contacts.map(p => (
              <button key={p.id} type="button" onClick={() => navigate(`/crm?abrir=${p.id}`)} title="Abrir no CRM"
                style={{ display: 'flex', width: '100%', gap: 8, alignItems: 'center', padding: '8px 10px', borderRadius: 10, border: `1px solid ${C.bd}`, background: 'transparent', color: C.tx, cursor: 'pointer', marginBottom: 6, fontFamily: 'inherit', textAlign: 'left' }}>
                <span style={{ flex: 1, minWidth: 0 }}><b style={{ fontSize: 13 }}>{p.name}</b><span style={{ display: 'block', fontSize: 11.5, color: C.faint }}>{[p.phone, p.email, p.assigned_to && `resp. ${p.assigned_to}`].filter(Boolean).join(' · ')}</span></span>
                <span style={{ fontSize: 11, fontWeight: 700, color: stage(p.stage).color }}>{stage(p.stage).label}</span>
              </button>
            ))}

            <h4 style={{ margin: '14px 0 6px', fontSize: 13 }}>Negócios em aberto ({open.length})</h4>
            <DealList rows={open} stage={stage} onOpen={(d) => navigate(`/crm?abrir=${d.client_id}`)} empty="Nenhum negócio em aberto." />
            {closed.length > 0 && <>
              <h4 style={{ margin: '14px 0 6px', fontSize: 13 }}>Fechados ({closed.length})</h4>
              <DealList rows={closed} stage={stage} onOpen={(d) => navigate(`/crm?abrir=${d.client_id}`)} />
            </>}
          </>
        )}
      </aside>
    </div>
  )
}

function DealList({ rows, stage, onOpen, empty }) {
  if (!rows.length) return <p style={{ fontSize: 12, color: 'var(--ink-4)' }}>{empty}</p>
  return rows.map(d => (
    <button key={d.id} type="button" onClick={() => onOpen(d)} style={{ display: 'flex', width: '100%', gap: 8, alignItems: 'center', padding: '7px 10px', borderRadius: 10, border: '1px solid var(--border)', background: 'transparent', color: 'var(--ink-1)', cursor: 'pointer', marginBottom: 6, fontFamily: 'inherit', textAlign: 'left' }}>
      <span style={{ flex: 1, minWidth: 0, fontSize: 12.5 }}>
        <b>{d.title || 'Negócio principal'}</b> <span style={{ color: 'var(--ink-4)' }}>· {d.name}</span>
      </span>
      <span style={{ fontSize: 11, fontWeight: 700, color: stage(d.stage).color }}>{stage(d.stage).label}</span>
      <b style={{ fontSize: 12.5 }}>{brl(d.won_at ? d.revenue : d.value)}</b>
    </button>
  ))
}
