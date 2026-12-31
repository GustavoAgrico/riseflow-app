import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Search, Loader2, MapPin, Star, PhoneCall, Download, ExternalLink, CheckSquare, Square, AlertTriangle,
  Mail, Instagram, Globe, MessageCircle, Linkedin, Facebook, Sparkles, Target, ChevronDown, ChevronUp, Upload, FileText, Building2,
  Ban, History, ShieldCheck, Trash2, EyeOff, Eye, Inbox, Wand2, Send,
} from 'lucide-react'
import { Layout } from '@components/Layout/Layout'
import { CountUp, Segmented } from '@components/motion'
import api from '@services/api'
import { useAuth } from '@context/AuthContext'
import { DEFAULT_PROFILE, scoreLead, TIER_COLORS } from '@lib/icp'
import { guessSite, siteStatus, matchSiteFilter, SITE_FILTERS } from '@lib/site'
import { parseLeadList } from '@lib/leadList'
import { CnpjSearch } from '@components/Prospecting/CnpjSearch'
import { InstagramSearch } from '@components/Prospecting/InstagramSearch'
import { LinkedInSearch } from '@components/Prospecting/LinkedInSearch'
import { SavedLeads } from '@components/Prospecting/SavedLeads'
import { PinoWatches, PinoWatchForm } from '@components/Prospecting/PinoWatches'
import { RiserAvatar } from '@components/Agents/RiserAvatar'
import { DiagnosisBadge, DiagnosisPanel, demoDiagnosis } from '@components/Prospecting/LeadDiagnosis'
import { Outreach } from '@components/Prospecting/Outreach'
import { SenderDialog } from '@components/Prospecting/SenderDialog'
import { skippedText } from '@lib/outreach'

// Aquisição de leads:
//   - busca de empresas por segmento e cidade no Google Maps (servidor → Apify, só crédito grátis);
//   - importação de listas (planilha CSV ou texto colado);
//   - enriquecimento por fontes públicas (site da empresa + CNPJ na BrasilAPI): e-mail, Instagram,
//     redes, WhatsApp, situação do CNPJ e sócios — sem custo;
//   - classificação pelo perfil de cliente ideal (nota 0–100, Tier A/B/C com motivos);
//   - importa para o CRM e, se pedido, coloca na fila de ligações da IA.
const ACTIVE = ['queued', 'dialing', 'initiated', 'in-progress', 'processing']
const STATUS = { queued: 'Na fila', dialing: 'Discando…', initiated: 'Chamando…', 'in-progress': 'Em ligação', processing: 'Processando', done: 'Concluída', failed: 'Falhou', canceled: 'Cancelada' }
const RESULT = { answered: 'atendeu', voicemail: 'caixa postal', busy: 'ocupado', no_answer: 'não atendeu', failed: 'falhou' }
const TEMP = { hot: ['Quente', '#FF6B35'], warm: ['Morno', '#EAB308'], cold: ['Frio', '#38BDF8'] }
const PROFILE_KEY = 'rf.icp.profile'

const errMsg = e => e?.response?.data?.error || (e?.code === 'ECONNABORTED' ? 'A busca demorou demais. Tente com menos resultados.' : e?.message) || 'Erro inesperado'
const usd = v => 'US$ ' + v.toFixed(2).replace('.', ',')
const when = t => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
const day = t => new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
const fmtNum = n => Number(n || 0).toLocaleString('pt-BR')
// Situação do lead em relação à conta (servidor): novo | no_crm | excluido | repetido.
const SCREEN = {
  no_crm: ['Já no CRM', '#10B981'],
  excluido: ['Excluído', '#EF4444'],
  repetido: ['Repetido', '#94A3B8'],
}
const EXCL_REASON = { descartado: 'descartado', opt_out: 'pediu para sair', cliente: 'já é cliente', manual: 'manual' }
const KIND = { phone: 'Telefone', cnpj_root: 'CNPJ (raiz)', domain: 'Site/domínio' }
const blocked = p => Boolean(p.inCrm) || ['excluido', 'repetido', 'no_crm'].includes(p.screen?.status)
const selectable = p => Boolean(p.phone || p.whatsapp) && !blocked(p)
const leadForApi = p => ({ key: p.key, name: p.name, phone: p.phone || p.whatsapp || '', whatsapp: p.whatsapp || '', website: p.website || '', email: p.email || '', cnpj: p.cnpj || p.company?.cnpj || '' })
// O que o Diagnóstico IA precisa saber do lead (o servidor lê o site e junta com o perfil da conta).
const leadForDiag = p => ({
  key: p.key, name: p.name, website: p.website || '', rating: p.rating ?? null, reviews: p.reviews ?? null,
  category: p.category || '', city: p.city || '', state: p.state || '', instagram: p.instagram || '',
  hasWhatsapp: typeof p.hasWhatsapp === 'boolean' ? p.hasWhatsapp : null, cnpj: p.cnpj || p.company?.cnpj || '',
  placeId: p.placeId || null, phone: p.phone || p.whatsapp || '',
  company: p.company ? { porte: p.company.porte, abertura: p.company.abertura, capital: p.company.capital, atividade: p.company.atividade } : null,
})
const DIAG_BATCH = 5
const DIAG_MAX = 20
const AUTO_SOCIAL = 20 // Instagram procurado pelo nome sozinho, por busca (1 busca na web cada)
// Mesmo formato do servidor (5511…): sem "+", número de 10/11 dígitos ganha o 55.
const phoneDigits = v => { const d = String(v || '').replace(/\D/g, ''); return (d.length === 10 || d.length === 11) && !String(v).trim().startsWith('+') ? '55' + d : d }
const loadProfile = () => { try { return { ...DEFAULT_PROFILE, ...JSON.parse(localStorage.getItem(PROFILE_KEY) || '{}') } } catch { return DEFAULT_PROFILE } }

const input = { width: '100%', boxSizing: 'border-box', padding: '9px 12px', border: '1px solid var(--border)', borderRadius: 10, fontSize: 13, outline: 'none', color: 'var(--ink-1)', background: 'var(--card)', fontFamily: 'inherit' }
const label = { display: 'block', fontSize: 11, color: 'var(--ink-3)', marginBottom: 5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em' }
const btn = (bg, color = '#fff') => ({ background: bg, color, border: 'none', borderRadius: 10, padding: '9px 14px', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 7 })
const chip = (color) => ({ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700, color, background: color + '1A', borderRadius: 999, padding: '2px 9px', whiteSpace: 'nowrap' })
const th = { padding: '0 10px 10px', fontSize: 11, color: 'var(--ink-4)', textAlign: 'left', textTransform: 'uppercase', letterSpacing: '.04em', whiteSpace: 'nowrap' }
const td = { padding: '10px', borderTop: '1px solid var(--border)', fontSize: 13, verticalAlign: 'middle' }

const ContactIcon = ({ href, Icon, label: l, color, text }) => {
  const style = { width: 26, height: 26, borderRadius: 8, display: 'grid', placeItems: 'center', background: href || text ? color + '1f' : 'transparent', border: `1px solid ${href || text ? color + '55' : 'var(--border)'}`, color: href || text ? color : 'var(--ink-4)', opacity: href || text ? 1 : 0.4 }
  if (href) return <a href={href} target="_blank" rel="noopener noreferrer" title={l} aria-label={l} style={style}><Icon size={13} /></a>
  return <span title={text ? `${l}: ${text}` : `Sem ${l.toLowerCase()}`} aria-label={text ? l : `Sem ${l.toLowerCase()}`} style={style}><Icon size={13} /></span>
}

// Situação do lead: CRM / excluído / repetido; senão, o resultado da validação de WhatsApp.
const StatusChip = ({ p }) => {
  const st = p.inCrm ? 'no_crm' : p.screen?.status
  if (SCREEN[st]) {
    const [l, c] = SCREEN[st]
    const why = st === 'excluido' ? EXCL_REASON[p.screen?.reason] : st === 'repetido' ? 'mesmo telefone, CNPJ ou site de outro lead da lista' : ''
    return <span style={chip(c)} title={why}>{l}{st === 'excluido' && why ? ` · ${why}` : ''}</span>
  }
  if (!(p.phone || p.whatsapp)) return <span style={chip('#94A3B8')}>Sem telefone</span>
  if (p.hasWhatsapp === true) return <span style={chip('#25D366')}><ShieldCheck size={11} /> WhatsApp</span>
  if (p.hasWhatsapp === false) return <span style={chip('#EAB308')}>Sem WhatsApp</span>
  return null
}

export const Prospecting = () => {
  const { isDemoMode } = useAuth()
  const [source, setSource] = useState('cnpj') // cnpj | maps | lista | instagram | linkedin
  const [query, setQuery] = useState('')
  const [location, setLocation] = useState('São Paulo, Brasil')
  const [max, setMax] = useState(20)
  const [searching, setSearching] = useState(false)
  const [results, setResults] = useState(null) // [{ key, ...lead }]
  const [resultSource, setResultSource] = useState('maps')
  const [enriched, setEnriched] = useState({}) // key → dados do site/CNPJ
  const [enriching, setEnriching] = useState(null) // { done, total }
  const [sel, setSel] = useState(() => new Set())
  const [tierFilter, setTierFilter] = useState('all')
  const [siteFilter, setSiteFilter] = useState('all') // all | com | sem
  const [igFilter, setIgFilter] = useState('all') // all | com | sem
  const enrichBusy = useRef(false)
  const [err, setErr] = useState('')
  const [notice, setNotice] = useState('')
  const [importing, setImporting] = useState(false)
  const [confirmCall, setConfirmCall] = useState(false)
  const [queue, setQueue] = useState([])
  const [credit, setCredit] = useState(null)
  const [profile, setProfile] = useState(loadProfile)
  const [showProfile, setShowProfile] = useState(false)
  const [listText, setListText] = useState('')
  const [listName, setListName] = useState('Lista colada')
  const [screens, setScreens] = useState({}) // key → { status, reason, … } (servidor)
  const [wa, setWa] = useState({})           // key → true | false | null (WhatsApp validado)
  const [checking, setChecking] = useState(null) // { done, total }
  const [hideNoise, setHideNoise] = useState(true)
  const [profileSync, setProfileSync] = useState('local') // local | account
  const [showLog, setShowLog] = useState(false)
  const [logTab, setLogTab] = useState('searches')
  const [searchLog, setSearchLog] = useState(null)
  const [exclusions, setExclusions] = useState(null)
  const [cnpjQuery, setCnpjQuery] = useState(null) // { params, meta, nextOffset, total, capped }
  const [params, setParams] = useSearchParams()
  const tab = ['leads', 'pino', 'abordagem'].includes(params.get('aba')) ? params.get('aba') : 'buscar'
  const [outreachFlash, setOutreachFlash] = useState('')
  const [preparing, setPreparing] = useState(false)
  const setTab = (t) => setParams(prev => { const n = new URLSearchParams(prev); if (t === 'buscar') n.delete('aba'); else n.set('aba', t); return n }, { replace: true })
  const [pinoForm, setPinoForm] = useState(false)
  const [pinoRefresh, setPinoRefresh] = useState(0)
  const [savedRefresh, setSavedRefresh] = useState(0)
  const [saving, setSaving] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [diag, setDiag] = useState({})              // key → diagnóstico por IA
  const [diagnosing, setDiagnosing] = useState(null) // { done, total, keys }
  const [openDiag, setOpenDiag] = useState(null)
  const fileRef = useRef(null)
  const profileLoaded = useRef(false)

  useEffect(() => { try { localStorage.setItem(PROFILE_KEY, JSON.stringify(profile)) } catch { /* sem storage */ } }, [profile])
  const setP = (k, v) => setProfile(p => ({ ...p, [k]: v }))

  // Perfil de cliente ideal: vem da conta (vale em qualquer aparelho e para os agentes).
  useEffect(() => {
    if (isDemoMode) return
    let alive = true
    api.get('/prospecting/profile').then(({ data }) => {
      if (!alive || data?.unavailable) return
      setProfileSync('account')
      if (data?.profile && Object.keys(data.profile).length) setProfile(p => ({ ...p, ...data.profile }))
    }).catch(() => {}).finally(() => { profileLoaded.current = true })
    return () => { alive = false }
  }, [isDemoMode])
  useEffect(() => {
    if (isDemoMode || !profileLoaded.current || profileSync !== 'account') return
    const t = setTimeout(() => { api.put('/prospecting/profile', { profile }).catch(() => {}) }, 800)
    return () => clearTimeout(t)
  }, [profile, profileSync, isDemoMode])

  const loadQueue = useCallback(async () => {
    if (isDemoMode) return
    try { const { data } = await api.get('/prospecting/queue'); setQueue(data || []) } catch { /* tabela ainda não criada */ }
  }, [isDemoMode])
  const loadCredit = useCallback(async () => {
    if (isDemoMode) return
    try { const { data } = await api.get('/prospecting/credit'); setCredit(data) } catch { setCredit(null) }
  }, [isDemoMode])
  useEffect(() => { loadQueue(); loadCredit() }, [loadQueue, loadCredit])

  const queueActive = queue.some(c => ACTIVE.includes(c.status) || (c.status === 'done' && c.score == null && !c.error))
  useEffect(() => {
    if (!queueActive) return
    const t = setInterval(loadQueue, 10000)
    return () => clearInterval(t)
  }, [queueActive, loadQueue])

  // Lista final: dados da busca/lista + enriquecimento + nota de cliente ideal, da melhor para a pior.
  const rows = useMemo(() => (results || []).map(p => {
    const e = enriched[p.key] || {}
    const lead = {
      ...p,
      screen: screens[p.key] || p.screen || null,
      hasWhatsapp: wa[p.key] ?? undefined,
      email: p.email || e.emails?.[0] || '',
      instagram: p.instagram || e.instagram || '', facebook: p.facebook || e.facebook || '', linkedin: p.linkedin || e.linkedin || '',
      whatsapp: p.whatsapp || e.whatsapp || '', cnpj: p.cnpj || e.cnpj || '', company: e.company ? { ...(p.company || {}), ...e.company } : p.company || null,
      enrichedAt: enriched[p.key] ? true : false, enrichError: e.error || null,
      website: p.website || e.foundSite || '', // site achado pela busca das redes
    }
    // Instagram "conferido": veio da busca/site ou a busca pelo nome rodou e não achou.
    lead.socialChecked = Boolean(lead.instagram || e.socialSearched)
    // Site: o da busca, o confirmado pelo enriquecimento ou um palpite pelo domínio do e-mail.
    const guess = guessSite(lead)
    if (guess) {
      lead.siteGuess = guess
      lead.siteChecked = e.tried === guess
      if (lead.siteChecked) {
        if (e.site) lead.website = e.site
        lead.enrichError = null // domínio só de e-mail não é erro: é "sem site"
      }
    }
    lead.site = siteStatus(lead)
    const icp = scoreLead(lead, profile)
    return { ...lead, icpScore: icp.score, tier: icp.tier, icpReasons: icp.reasons }
  }).sort((a, b) => (blocked(a) - blocked(b)) || b.icpScore - a.icpScore), [results, enriched, profile, screens, wa])
  // Ainda não enriquecido, ou ganhou um domínio provável (e-mail do CNPJ) que não foi visitado.
  // Também quem ainda não teve o Instagram procurado pelo nome (1 busca na web cada).
  const wantsSocial = r => !r.instagram && !enriched[r.key]?.socialTried && !blocked(r) && Boolean(r.name)
  const needsEnrich = r => (!enriched[r.key] && Boolean(r.website || r.siteGuess || r.cnpj)) || (Boolean(r.siteGuess) && !r.siteChecked) || wantsSocial(r)
  const noise = rows.filter(r => ['excluido', 'repetido'].includes(r.screen?.status)).length
  const igOk = r => igFilter === 'all' || (igFilter === 'com' ? Boolean(r.instagram) : !r.instagram)
  const visible = rows.filter(r => (tierFilter === 'all' || r.tier === tierFilter) && matchSiteFilter(r, siteFilter) && igOk(r) && !(hideNoise && ['excluido', 'repetido'].includes(r.screen?.status)))

  const resetResults = (list, src) => {
    setResults(list); setResultSource(src); setEnriched({}); setTierFilter('all'); setSiteFilter('all'); setIgFilter('all'); setConfirmCall(false)
    setScreens({}); setWa({}); setDiag({}); setOpenDiag(null)
    setSel(new Set(list.filter(selectable).map(p => p.key)))
  }

  // Diagnósticos já feitos (30 dias) aparecem sozinhos ao abrir uma busca.
  useEffect(() => {
    if (isDemoMode || !results?.length) return
    let alive = true
    api.post('/prospecting/diagnoses', { leads: results.slice(0, 500).map(leadForDiag) }).then(({ data }) => {
      if (!alive || !data?.results?.length) return
      setDiag(m => { const n = { ...m }; for (const d of data.results) if (!n[d.key]) n[d.key] = d; return n })
    }).catch(() => {})
    return () => { alive = false }
  }, [results, isDemoMode])

  // Diagnóstico por IA: lê o site, junta com a nota do Google e o perfil, e sugere a abertura.
  const runDiagnosis = async (list, { force = false, open = false } = {}) => {
    const todo = list.slice(0, DIAG_MAX)
    if (!todo.length || diagnosing) return
    setErr(''); setNotice('')
    if (isDemoMode) {
      setDiag(m => { const n = { ...m }; for (const p of todo) n[p.key] = demoDiagnosis(p); return n })
      if (open || todo.length === 1) setOpenDiag(todo[0].key)
      setNotice('Modo demo: diagnóstico de exemplo. Na sua conta a IA lê o site de verdade.')
      return
    }
    setDiagnosing({ done: 0, total: todo.length, keys: new Set(todo.map(p => p.key)) })
    let made = 0, limited = 0, noOffer = false, failed = null
    for (let i = 0; i < todo.length; i += DIAG_BATCH) {
      try {
        const { data } = await api.post('/prospecting/diagnose', { leads: todo.slice(i, i + DIAG_BATCH).map(leadForDiag), force }, { timeout: 150000 })
        setDiag(m => { const n = { ...m }; for (const d of data.results || []) n[d.key] = d; return n })
        made += (data.results || []).length; limited += data.limited || 0; noOffer = noOffer || data.noOffer
        if (data.limited) break
      } catch (e) {
        failed = e?.response?.data?.code === 'migration_missing' ? 'Para usar o Diagnóstico IA, rode a migração supabase/lead_diagnoses.sql no Supabase.' : errMsg(e)
        break
      }
      setDiagnosing(s => s && { ...s, done: Math.min(i + DIAG_BATCH, todo.length) })
    }
    setDiagnosing(null)
    if (failed) { setErr(failed); return }
    if (open || todo.length === 1) setOpenDiag(todo[0].key)
    const parts = [`${made} lead${made !== 1 ? 's' : ''} diagnosticado${made !== 1 ? 's' : ''}`]
    if (limited) parts.push(`limite de 60 por hora atingido (${limited} ficaram para depois)`)
    if (noOffer) parts.push('dica: preencha "O que você vende" no Perfil de cliente ideal para a nota ficar mais precisa')
    setNotice(parts.join(' · ') + '.')
  }

  // Confere a lista no servidor: CRM, lista de exclusão e repetidos (telefone, CNPJ raiz, domínio).
  const rescreen = async (list) => {
    if (isDemoMode || !list?.length) return null
    try {
      const { data } = await api.post('/prospecting/screen', { leads: list.map(leadForApi) })
      const map = {}
      for (const r of data.results || []) map[r.key] = r
      setScreens(map)
      setSel(s => new Set([...s].filter(k => !['excluido', 'repetido', 'no_crm'].includes(map[k]?.status))))
      return data.summary
    } catch { return null }
  }

  const search = async (e) => {
    e?.preventDefault()
    if (!query.trim() || !location.trim() || searching) return
    setSearching(true); setErr(''); setNotice(''); setResults(null)
    try {
      const { data } = await api.post('/prospecting/search', { query, location, max }, { timeout: 300000 })
      resetResults((data?.results || []).map((p, i) => ({ ...p, key: p.placeId || `maps-${i}-${p.name}` })), 'maps')
      if (data?.credit) setCredit(data.credit)
      const notes = []
      if (data?.allowed < data?.requested) notes.push(`A busca foi limitada a ${data.allowed} empresas para caber no crédito grátis do mês.`)
      const sm = data?.summary
      if (sm && sm.found) notes.push(`${sm.new_count} nova${sm.new_count !== 1 ? 's' : ''} de ${sm.found}${sm.in_crm ? ` · ${sm.in_crm} já no CRM` : ''}${sm.excluded ? ` · ${sm.excluded} na lista de exclusão` : ''}.`)
      if (notes.length) setNotice(notes.join(' '))
      if (showLog && logTab === 'searches') loadLog('searches')
    } catch (e2) {
      setErr(errMsg(e2))
      if (e2?.response?.data?.credit) setCredit(e2.response.data.credit)
    }
    setSearching(false)
  }

  // Base do CNPJ (Receita, na VM): grátis, paginada. append = "Carregar mais".
  const searchCnpj = async (params, meta, append = false) => {
    if (isDemoMode) { setNotice('Modo demo: a busca roda na sua conta.'); return }
    const offset = append ? cnpjQuery?.nextOffset || 0 : 0
    if (append) setLoadingMore(true); else { setSearching(true); setResults(null) }
    setErr(''); if (!append) setNotice('')
    try {
      const { data } = await api.post('/prospecting/cnpj/search', { ...params, offset, label: meta.label, locationLabel: meta.locationLabel }, { timeout: 60000 })
      const list = (data.results || []).map(l => ({ ...l, sourceLabel: 'cnpj' }))
      if (append) {
        setResults(prev => { const have = new Set((prev || []).map(x => x.key)); return [...(prev || []), ...list.filter(x => !have.has(x.key))] })
        setSel(s => new Set([...s, ...list.filter(selectable).map(x => x.key)]))
      } else {
        resetResults(list, 'cnpj')
        const sm = data.summary
        const base = data.baseTotal ? `${fmtNum(data.baseTotal)}${data.baseCapped ? '+' : ''} empresas ativas no setor e região` : ''
        const rk = data.ranked ? ` · ${fmtNum(data.ranked.evaluated)}${data.ranked.poolCapped ? ' mais recentes' : ''} avaliadas, ${params.minTier ? `${fmtNum(data.ranked.qualified)} qualificadas (A/B)` : 'melhores primeiro'}` : ''
        setNotice(list.length
          ? `${base ? `${base}${rk} · ` : ''}mostrando ${list.length}${data.hasMore ? ' (tem mais)' : ''}${sm?.in_crm ? ` · ${sm.in_crm} já no CRM` : ''}${sm?.excluded ? ` · ${sm.excluded} na lista de exclusão` : ''}.`
          : `Nenhuma empresa com esses filtros${base ? ` (${base}, mas nenhuma passou nos filtros de contato/porte)` : ''}. Tente "Com telefone" em vez de "Só com celular", outro porte ou uma região maior.`)
        if (showLog && logTab === 'searches') loadLog('searches')
      }
      setCnpjQuery({ params, meta, nextOffset: offset + list.length, hasMore: Boolean(data.hasMore), baseTotal: data.baseTotal, capped: data.baseCapped })
    } catch (e2) { setErr(errMsg(e2)) }
    if (append) setLoadingMore(false); else setSearching(false)
  }

  const loadList = (text) => {
    setErr(''); setNotice('')
    const { leads, skipped } = parseLeadList(text)
    if (!leads.length) { setErr('Não encontrei leads nessa lista. Use uma coluna de nome e outra de telefone (ou cole uma empresa por linha).'); return }
    const list = leads.map((l, i) => ({ ...l, key: `lista-${i}-${l.name}` }))
    resetResults(list, 'lista')
    const base = `${leads.length} lead${leads.length !== 1 ? 's' : ''} lido${leads.length !== 1 ? 's' : ''} da lista${skipped ? ` · ${skipped} linha(s) ignorada(s)` : ''}`
    setNotice(`${base}. Clique em "Enriquecer" para achar e-mail, Instagram e dados do CNPJ.`)
    rescreen(list).then(sum => {
      if (!sum) return
      const parts = [`${sum.new_count} novo${sum.new_count !== 1 ? 's' : ''}`]
      if (sum.in_crm) parts.push(`${sum.in_crm} já no CRM`)
      if (sum.excluded) parts.push(`${sum.excluded} na lista de exclusão`)
      const dup = sum.found - sum.new_count - sum.in_crm - sum.excluded
      if (dup) parts.push(`${dup} repetido${dup !== 1 ? 's' : ''}`)
      setNotice(`${base}: ${parts.join(' · ')}. Clique em "Enriquecer" para achar e-mail, Instagram e dados do CNPJ.`)
    })
  }
  const onFile = async (ev) => {
    const f = ev.target.files?.[0]
    ev.target.value = ''
    if (!f) return
    if (f.size > 2_000_000) { setErr('Arquivo grande demais (máx. 2 MB). Divida a lista.'); return }
    const text = await f.text()
    setListText(text.slice(0, 20000))
    setListName(f.name.slice(0, 120))
    loadList(text)
  }

  // Enriquecimento: só quem tem site ou CNPJ e ainda não foi visitado; 20 por vez.
  // auto=true: roda sozinho ao chegar a busca; procura o Instagram pelo nome só dos AUTO_SOCIAL melhores
  // (cada um gasta 1 busca na web do mês). O botão procura o dos demais.
  const enrichAll = async ({ auto = false } = {}) => {
    if (isDemoMode) { if (!auto) setNotice('Modo demo: o enriquecimento roda na sua conta.'); return }
    if (enrichBusy.current) return
    let budget = auto ? AUTO_SOCIAL : Infinity
    const todo = rows.filter(needsEnrich).map(r => {
      const social = wantsSocial(r) && budget-- > 0
      const pending = (!enriched[r.key] && Boolean(r.website || r.siteGuess || r.cnpj)) || (Boolean(r.siteGuess) && !r.siteChecked)
      // Sem site conhecido, visita o domínio do e-mail comercial para confirmar se há site.
      return (social || pending) && { key: r.key, website: r.website || r.siteGuess || '', cnpj: r.cnpj, name: r.name, city: r.city || r.company?.cidade || '', social }
    }).filter(Boolean)
    if (!todo.length) { if (!auto) setNotice('Esses leads já foram enriquecidos.'); return }
    const sent = new Map(todo.map(t => [t.key, t]))
    enrichBusy.current = true
    if (!auto) setErr('') // sozinho, não apaga o aviso de algo que a pessoa acabou de pedir
    setEnriching({ done: 0, total: todo.length })
    for (let i = 0; i < todo.length; i += 20) {
      try {
        const { data } = await api.post('/prospecting/enrich', { leads: todo.slice(i, i + 20) }, { timeout: 180000 })
        setEnriched(m => {
          const n = { ...m }
          for (const r of data.results || []) {
            const prev = n[r.key] || {}
            const merged = { ...prev }
            for (const [k, v] of Object.entries(r)) if (v != null && v !== '' && !(Array.isArray(v) && !v.length)) merged[k] = v
            n[r.key] = { ...merged, error: r.error || null, tried: sent.get(r.key)?.website || '', socialTried: Boolean(prev.socialTried || sent.get(r.key)?.social) }
          }
          return n
        })
        if (data.webSearchesLeft != null && data.webSearchesLeft <= 50 && todo.slice(i, i + 20).some(t => t.social)) {
          setNotice(`As buscas grátis de redes sociais deste mês estão no fim (${data.webSearchesLeft} restantes, reservadas para o LinkedIn). Site e CNPJ continuam sendo lidos.`)
        }
      } catch (e) { setErr(cur => (auto && cur) || errMsg(e)); break }
      setEnriching({ done: Math.min(i + 20, todo.length), total: todo.length })
    }
    enrichBusy.current = false
    setEnriching(null)
  }
  // Chegou resultado novo (busca, lista ou "carregar mais"): enriquece sozinho.
  const resultsLen = results?.length || 0
  useEffect(() => {
    if (!resultsLen || isDemoMode || source === 'instagram' || source === 'linkedin') return
    const t = setTimeout(() => enrichAll({ auto: true }), 400)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results, resultsLen])
  // Depois do enriquecimento surgem CNPJ e domínio: confere de novo contra CRM/exclusões.
  const enrichedCount = Object.keys(enriched).length
  useEffect(() => {
    if (!enrichedCount || enriching) return
    rescreen(rows)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enrichedCount, enriching])

  // Validação de WhatsApp pelo número conectado: selecionados (ou visíveis) com telefone, 25 por vez.
  const checkWhatsapp = async () => {
    if (isDemoMode) { setNotice('Modo demo: a validação roda com o seu WhatsApp conectado.'); return }
    const base = chosen.length ? chosen : visible.filter(selectable)
    const todo = base.filter(p => wa[p.key] === undefined && (p.phone || p.whatsapp))
    if (!todo.length) { setNotice('Esses leads já foram validados.'); return }
    setErr(''); setNotice(''); setChecking({ done: 0, total: todo.length })
    const found = {}
    for (let i = 0; i < todo.length; i += 25) {
      const part = todo.slice(i, i + 25)
      try {
        const { data } = await api.post('/prospecting/check-whatsapp', { phones: part.map(p => p.phone || p.whatsapp) }, { timeout: 180000 })
        const byPhone = new Map((data.results || []).map(r => [r.phone, r.whatsapp]))
        for (const p of part) found[p.key] = byPhone.get(phoneDigits(p.phone || p.whatsapp)) ?? null
        setWa(m => ({ ...m, ...found }))
      } catch (e) { setErr(errMsg(e)); break }
      setChecking({ done: Math.min(i + 25, todo.length), total: todo.length })
    }
    setChecking(null)
    const vals = Object.values(found)
    if (vals.length) setNotice(`WhatsApp validado: ${vals.filter(v => v === true).length} com WhatsApp, ${vals.filter(v => v === false).length} sem${vals.some(v => v === null) ? `, ${vals.filter(v => v === null).length} sem resposta` : ''}.`)
  }

  // Descartar: entra na lista de exclusão da conta e não volta em buscas futuras.
  const discard = async (leads) => {
    if (!leads.length) return
    if (isDemoMode) { setNotice('Modo demo: a lista de exclusão fica na sua conta.'); return }
    try {
      await api.post('/prospecting/exclusions', { leads: leads.map(leadForApi), reason: 'descartado' })
      const keys = new Set(leads.map(l => l.key))
      setScreens(m => { const n = { ...m }; keys.forEach(k => { n[k] = { status: 'excluido', reason: 'descartado' } }); return n })
      setSel(s => new Set([...s].filter(k => !keys.has(k))))
      setNotice(`${leads.length} lead${leads.length !== 1 ? 's' : ''} descartado${leads.length !== 1 ? 's' : ''}: não aparece${leads.length !== 1 ? 'm' : ''} mais em novas buscas.`)
      if (showLog && logTab === 'exclusions') loadLog('exclusions')
    } catch (e) { setErr(errMsg(e)) }
  }

  const loadLog = useCallback(async (tab) => {
    if (isDemoMode) { if (tab === 'searches') setSearchLog([]); else setExclusions([]); return }
    try {
      if (tab === 'searches') { const { data } = await api.get('/prospecting/searches'); setSearchLog(data || []) }
      else { const { data } = await api.get('/prospecting/exclusions'); setExclusions(data || []) }
    } catch { if (tab === 'searches') setSearchLog([]); else setExclusions([]) }
  }, [isDemoMode])
  useEffect(() => { if (showLog) loadLog(logTab) }, [showLog, logTab, loadLog])
  const unexclude = async (id) => {
    try { await api.delete(`/prospecting/exclusions/${id}`); setExclusions(list => (list || []).filter(x => x.id !== id)) } catch (e) { setErr(errMsg(e)) }
  }

  const toggle = (k) => setSel(s => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n })
  const valid = visible.filter(selectable)
  const allOn = valid.length > 0 && valid.every(p => sel.has(p.key))
  const toggleAll = () => setSel(s => { const n = new Set(s); valid.forEach(p => (allOn ? n.delete(p.key) : n.add(p.key))); return n })
  const selectTierA = () => setSel(new Set(rows.filter(r => r.tier === 'A' && selectable(r)).map(r => r.key)))
  const chosen = rows.filter(p => sel.has(p.key) && selectable(p))

  // De qual busca veio (fica gravado em "Meus leads").
  const searchLabel = () => (resultSource === 'cnpj' && cnpjQuery?.meta ? `${cnpjQuery.meta.label} · ${cnpjQuery.meta.locationLabel}`
    : resultSource === 'lista' ? listName : [query, location].filter(Boolean).join(' · '))
  const srcOf = () => (resultSource === 'lista' ? 'lista' : resultSource === 'cnpj' ? 'cnpj' : 'google_maps')
  const payloadOf = (list) => list.map(p => ({ ...p, phone: p.phone || p.whatsapp, icpReasons: p.icpReasons.map(r => r.text) }))

  // Guarda os selecionados em "Meus leads" sem importar para o CRM.
  const saveToList = async () => {
    const list = chosen.length ? chosen : visible.filter(p => !['excluido', 'repetido'].includes(p.screen?.status))
    if (!list.length || saving) return
    if (isDemoMode) { setNotice('Modo demo: a lista fica na sua conta.'); return }
    setSaving(true); setErr(''); setNotice('')
    try {
      const { data } = await api.post('/prospecting/saved', { leads: payloadOf(list), source: srcOf(), searchLabel: searchLabel() }, { timeout: 60000 })
      setNotice(`${data.added} lead${data.added !== 1 ? 's' : ''} salvo${data.added !== 1 ? 's' : ''} em Meus leads${data.updated ? ` · ${data.updated} já estava${data.updated !== 1 ? 'm' : ''} e ${data.updated !== 1 ? 'foram atualizados' : 'foi atualizado'}` : ''}.`)
      setSavedRefresh(n => n + 1)
    } catch (e) { setErr(errMsg(e)) }
    setSaving(false)
  }

  // Abordagem (Fase 4): salva os selecionados em Meus leads e cria os rascunhos para aprovar.
  const [askSender, setAskSender] = useState(false)
  const prepareOutreach = async (identity) => {
    if (!chosen.length || preparing) return
    if (isDemoMode) { setOutreachFlash('Modo demo: estes são rascunhos de exemplo.'); setTab('abordagem'); return }
    if (!identity?.company) { setAskSender(true); return } // antes, em nome de qual empresa
    setAskSender(false)
    setPreparing(true); setErr(''); setNotice('')
    try {
      const { data } = await api.post('/prospecting/outreach/prepare', { leads: payloadOf(chosen), source: srcOf(), searchLabel: searchLabel(), identity }, { timeout: 120000 })
      const out = data.skipped?.length ? ` · ${data.skipped.length} ficaram de fora: ${skippedText(data.skipped)}` : ''
      if (!data.created) { setNotice(`Nenhuma mensagem criada${out}.`); setPreparing(false); return }
      setSavedRefresh(n => n + 1)
      setOutreachFlash(`${data.created} mensage${data.created !== 1 ? 'ns' : 'm'} pronta${data.created !== 1 ? 's' : ''} para você revisar e aprovar${out}.`)
      setTab('abordagem')
    } catch (e) {
      setErr(e?.response?.data?.code === 'migration_missing' ? 'Para usar a abordagem, rode a migração supabase/prospect_outreach.sql no Supabase.' : errMsg(e))
    }
    setPreparing(false)
  }

  const importLeads = async (call) => {
    if (!chosen.length || importing) return
    setImporting(true); setErr(''); setNotice('')
    try {
      const payload = payloadOf(chosen)
      const record = resultSource === 'lista' ? { name: listName, found: rows.length } : undefined
      const { data } = await api.post('/prospecting/import', { leads: payload, call, source: srcOf(), record, searchLabel: searchLabel() }, { timeout: 60000 })
      const parts = [`${data.imported} importado${data.imported !== 1 ? 's' : ''} para o CRM`]
      if (data.excluded) parts.push(`${data.excluded} na lista de exclusão`)
      if (data.skipped) parts.push(`${data.skipped} já existia${data.skipped !== 1 ? 'm' : ''} ou sem telefone`)
      if (call) parts.push(`${data.queued} na fila de ligações`)
      if (data.notQueued) parts.push(`${data.notQueued} fora da fila (modo teste)`)
      setNotice(parts.join(' · ') + '.')
      const done = new Set(chosen.map(p => p.key))
      setResults(list => list.map(p => (done.has(p.key) ? { ...p, inCrm: true } : p)))
      setSavedRefresh(n => n + 1)
      setSel(new Set())
      setConfirmCall(false)
      loadQueue()
    } catch (e) { setErr(errMsg(e)) }
    setImporting(false)
  }

  const cancel = async (id) => {
    try { await api.post(`/prospecting/queue/${id}/cancel`); loadQueue() } catch (e) { setErr(errMsg(e)) }
  }

  const noCredit = Boolean(credit) && credit.maxPlaces < 5
  const stats = {
    total: rows.length,
    phone: rows.filter(r => r.phone || r.whatsapp).length,
    email: rows.filter(r => r.email).length,
    instagram: rows.filter(r => r.instagram).length,
    noSite: rows.filter(r => r.site === 'nao').length,
    tierA: rows.filter(r => r.tier === 'A').length,
    fresh: rows.filter(r => !blocked(r)).length,
    wa: rows.filter(r => r.hasWhatsapp === true).length,
  }
  const canCheck = !checking && (chosen.length ? chosen : visible.filter(selectable)).some(p => wa[p.key] === undefined)
  const canEnrich = rows.some(needsEnrich)
  // Diagnóstico: os selecionados, ou os melhores da lista que ainda não foram analisados.
  const diagTargets = (chosen.length ? chosen : visible.filter(p => !blocked(p))).filter(p => !diag[p.key]).slice(0, DIAG_MAX)

  return (
    <Layout title="Prospecção com IA" subtitle="Encontre, enriqueça e classifique leads; traga os melhores para o CRM">
      {askSender && <SenderDialog count={Math.min(chosen.length, 50)} onConfirm={prepareOutreach} onClose={() => setAskSender(false)} />}
      {isDemoMode && (
        <p style={{ margin: '0 0 16px', padding: '10px 14px', background: '#7C3AED22', border: '1px solid #7C3AED55', borderRadius: 10, color: '#C4B5FD', fontSize: 13 }}>
          Indisponível no modo demo.
        </p>
      )}

      {/* ── Abas: buscar | meus leads ── */}
      <div style={{ marginBottom: 16 }}>
        <Segmented label="Prospecção" accent="#FF6B35" options={[['buscar', 'Buscar'], ['leads', 'Meus leads'], ['abordagem', 'Abordagem'], ['pino', 'Pino automático']]} value={tab} onChange={setTab} />
      </div>

      {tab === 'leads' ? <SavedLeads demo={isDemoMode} refreshKey={savedRefresh} onPrepared={(msg) => { setOutreachFlash(msg); setTab('abordagem') }} />
        : tab === 'abordagem' ? <Outreach demo={isDemoMode} flash={outreachFlash} onGoLeads={() => setTab('leads')} />
        : tab === 'pino' ? <PinoWatches demo={isDemoMode} refreshKey={pinoRefresh} onSeeLeads={() => setTab('leads')} /> : (<>
      {/* ── Origem dos leads ── */}
      <div className="rf-panel" style={{ padding: 20, marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
          <h3 className="rf-section-title">Encontrar leads</h3>
          <span style={{ marginLeft: 'auto' }}>
            <Segmented label="De onde vêm os leads" size="sm" accent="#FF6B35" options={[['cnpj', 'Base CNPJ'], ['maps', 'Google Maps'], ['instagram', 'Instagram'], ['linkedin', 'LinkedIn'], ['lista', 'Importar lista']]} value={source} onChange={setSource} />
          </span>
        </div>

        {source === 'linkedin' ? (
          <LinkedInSearch demo={isDemoMode} onSaved={() => setSavedRefresh(n => n + 1)} />
        ) : source === 'instagram' ? (
          <InstagramSearch demo={isDemoMode} onSaved={() => setSavedRefresh(n => n + 1)} />
        ) : source === 'cnpj' ? (
          <CnpjSearch onSearch={(params, meta) => searchCnpj(params, meta)} searching={searching} disabled={isDemoMode} />
        ) : source === 'maps' ? (
          <form onSubmit={search}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 12, alignItems: 'end' }}>
              <div>
                <label style={label} htmlFor="q-seg">Segmento</label>
                <input id="q-seg" value={query} onChange={e => setQuery(e.target.value)} placeholder="clínica odontológica, contabilidade…" style={input} />
              </div>
              <div>
                <label style={label} htmlFor="q-loc">Localização</label>
                <input id="q-loc" value={location} onChange={e => setLocation(e.target.value)} placeholder="São Paulo, Brasil" style={input} />
              </div>
              <div>
                <label style={label} htmlFor="q-max">Quantidade</label>
                <select id="q-max" value={max} onChange={e => setMax(Number(e.target.value))} style={{ ...input, cursor: 'pointer' }}>
                  {[10, 20, 50].map(n => <option key={n} value={n}>{n} empresas</option>)}
                </select>
              </div>
              <button type="submit" disabled={searching || isDemoMode || noCredit || !query.trim() || !location.trim()}
                style={{ ...btn('#FF6B35'), justifyContent: 'center', opacity: (searching || isDemoMode || noCredit || !query.trim() || !location.trim()) ? 0.55 : 1 }}>
                {searching ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />}
                {searching ? 'Buscando…' : 'Buscar grátis'}
              </button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
              {credit && (
                <span style={chip(noCredit ? '#EF4444' : '#10B981')}>
                  Crédito grátis: {usd(credit.remainingUsd)} de {usd(credit.limitUsd)} · ≈ {credit.maxPlaces} empresas
                  {credit.renewsAt ? ` · renova ${day(credit.renewsAt)}` : ''}
                </span>
              )}
              <span style={{ fontSize: 12, color: 'var(--ink-4)' }}>
                {searching ? 'Procurando no Google Maps. Isso leva de 10 segundos a 3 minutos.'
                  : noCredit ? 'O crédito grátis do mês acabou. A busca volta quando ele renovar.'
                  : 'Busque pelo tipo de negócio (ex.: "escritório de contabilidade"), não por pessoas.'}
              </span>
            </div>
          </form>
        ) : (
          <div>
            <p style={{ margin: '0 0 10px', fontSize: 13, color: 'var(--ink-3)', lineHeight: 1.5 }}>
              Envie uma planilha <b>CSV</b> (Excel → "Salvar como CSV") ou cole a lista. Colunas reconhecidas: nome/empresa, telefone/WhatsApp, e-mail, site, Instagram, cidade, UF, segmento e CNPJ.
            </p>
            <textarea value={listText} onChange={e => setListText(e.target.value)} rows={5} placeholder={'Nome;Telefone;Site;Cidade\nClínica Sorriso;(11) 98765-4321;sorriso.com.br;São Paulo'}
              aria-label="Lista de leads" style={{ ...input, resize: 'vertical', fontFamily: 'ui-monospace, monospace', fontSize: 12 }} />
            <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              <button type="button" onClick={() => loadList(listText)} disabled={!listText.trim()} style={{ ...btn('#FF6B35'), opacity: !listText.trim() ? 0.55 : 1 }}>
                <FileText size={15} /> Ler lista
              </button>
              <button type="button" onClick={() => fileRef.current?.click()} style={{ ...btn('transparent', 'var(--ink-1)'), border: '1px solid var(--border)' }}>
                <Upload size={15} /> Enviar arquivo CSV
              </button>
              <input ref={fileRef} type="file" accept=".csv,.txt,text/csv,text/plain" onChange={onFile} style={{ display: 'none' }} />
            </div>
          </div>
        )}
      </div>

      {/* ── Perfil de cliente ideal ── */}
      <div className="rf-panel" style={{ padding: '14px 20px', marginBottom: 16 }}>
        <button type="button" onClick={() => setShowProfile(s => !s)} aria-expanded={showProfile}
          style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--ink-1)', fontFamily: 'inherit', textAlign: 'left' }}>
          <Target size={17} color="#22C55E" />
          <span style={{ flex: 1 }}>
            <span style={{ display: 'block', fontSize: 14, fontWeight: 800 }}>Perfil de cliente ideal</span>
            <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>
              {profile.segments ? `Segmentos: ${profile.segments}` : 'Qualquer segmento'}{profile.cities ? ` · Região: ${profile.cities}` : ''} · nota mín. {profile.minRating || '—'} · {profile.minReviews}+ avaliações
            </span>
          </span>
          {showProfile ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>
        {showProfile && (
          <div className="rf-pop" style={{ marginTop: 14, display: 'grid', gap: 12 }}>
            <div>
              <label style={label} htmlFor="icp-offer">O que você vende</label>
              <textarea id="icp-offer" value={profile.offer || ''} onChange={e => setP('offer', e.target.value.slice(0, 300))} rows={2} maxLength={300}
                placeholder="Ex.: gestão de tráfego pago e atendimento automático no WhatsApp para clínicas, a partir de R$ 1.500/mês"
                style={{ ...input, resize: 'vertical' }} />
              <div style={{ fontSize: 11, color: 'var(--ink-4)', marginTop: 4 }}>O Diagnóstico IA usa isto para dar a nota de encaixe e escrever a primeira mensagem.</div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 12 }}>
              <div>
                <label style={label} htmlFor="icp-seg">Segmentos-alvo</label>
                <input id="icp-seg" value={profile.segments} onChange={e => setP('segments', e.target.value)} placeholder="odontologia, estética, clínica" style={input} />
              </div>
              <div>
                <label style={label} htmlFor="icp-city">Cidades / UF</label>
                <input id="icp-city" value={profile.cities} onChange={e => setP('cities', e.target.value)} placeholder="São Paulo, Campinas, SP" style={input} />
              </div>
              <div>
                <label style={label} htmlFor="icp-rating">Nota mínima no Google</label>
                <select id="icp-rating" value={profile.minRating} onChange={e => setP('minRating', Number(e.target.value))} style={{ ...input, cursor: 'pointer' }}>
                  {[0, 3.5, 4, 4.3, 4.5].map(n => <option key={n} value={n}>{n ? `${String(n).replace('.', ',')}+` : 'Não considerar'}</option>)}
                </select>
              </div>
              <div>
                <label style={label} htmlFor="icp-rev">Avaliações mínimas</label>
                <select id="icp-rev" value={profile.minReviews} onChange={e => setP('minReviews', Number(e.target.value))} style={{ ...input, cursor: 'pointer' }}>
                  {[0, 10, 30, 100].map(n => <option key={n} value={n}>{n ? `${n}+` : 'Não considerar'}</option>)}
                </select>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ ...label, margin: 0 }}>Obrigatório:</span>
              {[['needPhone', 'Telefone'], ['needWhatsapp', 'WhatsApp'], ['needEmail', 'E-mail'], ['needInstagram', 'Instagram'], ['needSite', 'Site']].map(([k, l]) => (
                <button key={k} type="button" role="switch" aria-checked={profile[k]} onClick={() => setP(k, !profile[k])} className="rf-press"
                  style={{ ...chip(profile[k] ? '#22C55E' : '#94A3B8'), border: `1px solid ${profile[k] ? '#22C55E66' : 'var(--border)'}`, cursor: 'pointer', fontFamily: 'inherit', padding: '5px 12px' }}>
                  {profile[k] ? '✓ ' : ''}{l}
                </button>
              ))}
            </div>
            <p style={{ margin: 0, fontSize: 11.5, color: 'var(--ink-4)' }}>A nota vai de 0 a 100: Tier A (70+) é prioridade, B (45–69) vale testar, C fica por último. {profileSync === 'account' ? 'Fica salvo na sua conta (vale em qualquer aparelho e para os agentes).' : 'Fica salvo neste navegador.'}</p>
          </div>
        )}
      </div>

      {err && <p style={{ margin: '0 0 16px', padding: '10px 14px', borderRadius: 10, background: '#EF444418', border: '1px solid #EF444455', color: '#F87171', fontSize: 13 }}>{err}</p>}
      {notice && <p style={{ margin: '0 0 16px', padding: '10px 14px', borderRadius: 10, background: '#10B98118', border: '1px solid #10B98155', color: '#34D399', fontSize: 13 }}>{notice}</p>}

      {/* ── Resultados ── (o Instagram mostra os próprios resultados acima) */}
      {results && source !== 'instagram' && source !== 'linkedin' && (
        <div className="rf-panel" style={{ padding: 20, marginBottom: 20 }}>
          <div className="rf-cards" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 120px), 1fr))', gap: 10, marginBottom: 16 }}>
            {[
              ['Encontrados', stats.total, '#94A3B8', Building2], ['Novos', stats.fresh, '#FF6B35', Sparkles], ['Com telefone', stats.phone, '#22C55E', PhoneCall],
              ['WhatsApp ok', stats.wa, '#25D366', ShieldCheck], ['Com e-mail', stats.email, '#38BDF8', Mail], ['Com Instagram', stats.instagram, '#E1306C', Instagram], ['Sem site', stats.noSite, '#F59E0B', Globe], ['Tier A', stats.tierA, TIER_COLORS.A, Target],
            ].map(([l, v, c, Icon]) => (
              <div key={l} style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 12, padding: '10px 12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--ink-3)' }}><Icon size={12} color={c} /> {l}</div>
                <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--ink-1)', fontVariantNumeric: 'tabular-nums' }}><CountUp value={v} /></div>
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
            <h3 className="rf-section-title">{resultSource === 'lista' ? 'Leads da lista' : resultSource === 'cnpj' ? 'Empresas da base CNPJ' : 'Empresas encontradas'}</h3>
            <Segmented label="Filtrar por Tier" size="sm" accent="#22C55E" options={[['all', 'Todos'], ['A', `Tier A`], ['B', 'Tier B'], ['C', 'Tier C']]} value={tierFilter} onChange={setTierFilter} />
            <Segmented label="Filtrar por site" size="sm" accent="#F59E0B" options={SITE_FILTERS} value={siteFilter} onChange={setSiteFilter} />
            <Segmented label="Filtrar por Instagram" size="sm" accent="#E1306C" options={[['all', 'Todos'], ['com', 'Com Instagram'], ['sem', 'Sem Instagram']]} value={igFilter} onChange={setIgFilter} />
            <span style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" onClick={() => enrichAll()} disabled={!!enriching || !canEnrich}
                title="Roda sozinho a cada busca. Visita o site, consulta o CNPJ e procura o Instagram, Facebook e LinkedIn pelo nome da empresa (os 20 melhores na hora; o botão procura os demais)"
                style={{ ...btn('linear-gradient(135deg, #38BDF8, #7C3AED)'), opacity: enriching || !canEnrich ? 0.55 : 1 }}>
                {enriching ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
                {enriching ? `Enriquecendo ${enriching.done}/${enriching.total}…` : canEnrich ? 'Enriquecer contatos (grátis)' : Object.keys(enriched).length ? 'Contatos enriquecidos' : 'Nenhum site para enriquecer'}
              </button>
              <button type="button" onClick={checkWhatsapp} disabled={!canCheck}
                title="Confere, pelo seu WhatsApp conectado, quais números têm WhatsApp. Devagar de propósito (até 200 por hora) para proteger o seu número."
                style={{ ...btn('transparent', '#25D366'), border: '1px solid #25D36666', opacity: canCheck ? 1 : 0.55 }}>
                {checking ? <Loader2 size={15} className="animate-spin" /> : <ShieldCheck size={15} />}
                {checking ? `Validando ${checking.done}/${checking.total}…` : `Validar WhatsApp${chosen.length ? ` (${chosen.length})` : ''}`}
              </button>
              <button type="button" onClick={() => runDiagnosis(diagTargets)} disabled={!!diagnosing || !diagTargets.length}
                title="A IA lê o site de cada empresa, junta com a nota do Google e com o que você vende, dá uma nota de encaixe 0–100 e sugere a primeira mensagem. Até 20 por vez (60 por hora)."
                style={{ ...btn('linear-gradient(135deg, #FF6B35, #7C3AED)'), opacity: diagnosing || !diagTargets.length ? 0.55 : 1 }}>
                {diagnosing ? <Loader2 size={15} className="animate-spin" /> : <Wand2 size={15} />}
                {diagnosing ? `Analisando ${diagnosing.done}/${diagnosing.total}…` : diagTargets.length ? `Diagnóstico IA (${diagTargets.length})` : 'Diagnóstico IA feito'}
              </button>
              {stats.tierA > 0 && <button type="button" onClick={selectTierA} style={{ ...btn('transparent', TIER_COLORS.A), border: `1px solid ${TIER_COLORS.A}66` }}><Target size={14} /> Selecionar Tier A</button>}
            </span>
          </div>
          {noise > 0 && (
            <button type="button" onClick={() => setHideNoise(h => !h)} aria-pressed={!hideNoise}
              style={{ ...btn('transparent', 'var(--ink-3)'), border: '1px dashed var(--border)', padding: '6px 12px', fontSize: 12, marginBottom: 12 }}>
              {hideNoise ? <Eye size={13} /> : <EyeOff size={13} />}
              {hideNoise ? `Mostrar ${noise} excluído${noise !== 1 ? 's' : ''}/repetido${noise !== 1 ? 's' : ''}` : 'Esconder excluídos e repetidos'}
            </button>
          )}

          {rows.length === 0 ? (
            <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-4)' }}>Nenhuma empresa encontrada. Tente outro termo ou uma região maior.</p>
          ) : (
            <>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 860 }}>
                  <thead>
                    <tr>
                      <th style={{ ...th, width: 32 }}>
                        <button type="button" onClick={toggleAll} title="Selecionar todos" aria-label="Selecionar todos" style={{ background: 'none', border: 'none', color: 'var(--ink-3)', cursor: 'pointer', padding: 0, display: 'flex' }}>
                          {allOn ? <CheckSquare size={16} /> : <Square size={16} />}
                        </button>
                      </th>
                      {['Cliente ideal', 'Empresa', 'Contatos', 'Telefone', 'Cidade', 'Avaliação', ''].map(h => <th key={h} style={th}>{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((p) => {
                      const can = selectable(p)
                      const tc = TIER_COLORS[p.tier]
                      const plus = p.icpReasons.filter(r => r.ok).slice(0, 2)
                      const minus = p.icpReasons.filter(r => !r.ok).slice(0, 1)
                      const d = diag[p.key]
                      const busy = Boolean(diagnosing?.keys?.has(p.key))
                      return (
                        <React.Fragment key={p.key}>
                        <tr style={{ opacity: can ? 1 : 0.55 }}>
                          <td style={td}>
                            <button type="button" disabled={!can} onClick={() => toggle(p.key)} aria-label={`Selecionar ${p.name}`} style={{ background: 'none', border: 'none', color: sel.has(p.key) ? '#FF6B35' : 'var(--ink-4)', cursor: can ? 'pointer' : 'default', padding: 0, display: 'flex' }}>
                              {sel.has(p.key) ? <CheckSquare size={16} /> : <Square size={16} />}
                            </button>
                          </td>
                          <td style={{ ...td, whiteSpace: 'nowrap' }} title={p.icpReasons.map(r => `${r.ok ? '+' : '−'} ${r.text}`).join('\n')}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                              <span style={{ width: 34, height: 34, borderRadius: 10, display: 'grid', placeItems: 'center', fontWeight: 900, fontSize: 15, color: '#fff', background: `linear-gradient(135deg, ${tc}, ${tc}99)`, boxShadow: `0 4px 14px ${tc}55` }}>{p.tier}</span>
                              <b style={{ fontSize: 15, fontVariantNumeric: 'tabular-nums' }}>{p.icpScore}</b>
                            </span>
                            <div>
                              {d ? <DiagnosisBadge d={d} open={openDiag === p.key} onClick={() => setOpenDiag(k => (k === p.key ? null : p.key))} />
                                : busy ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 6, fontSize: 11, color: 'var(--ink-4)' }}><Loader2 size={11} className="animate-spin" /> analisando…</span>
                                : (
                                  <button type="button" onClick={() => runDiagnosis([p], { open: true })} disabled={!!diagnosing} aria-label={`Diagnosticar ${p.name}`}
                                    style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 6, fontSize: 11, fontWeight: 700, color: '#A78BFA', background: 'none', border: '1px dashed #A78BFA66', borderRadius: 999, padding: '2px 9px', cursor: diagnosing ? 'default' : 'pointer', fontFamily: 'inherit', opacity: diagnosing ? 0.5 : 1 }}>
                                    <Wand2 size={11} /> Diagnosticar
                                  </button>
                                )}
                            </div>
                          </td>
                          <td style={{ ...td, color: 'var(--ink-1)', minWidth: 220 }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                              {p.name}
                              {p.mapsUrl && <a href={p.mapsUrl} target="_blank" rel="noreferrer" title="Abrir no Google Maps" style={{ color: 'var(--ink-4)', display: 'flex' }}><ExternalLink size={13} /></a>}
                            </span>
                            <div style={{ fontSize: 11.5, color: 'var(--ink-4)' }}>{p.category || p.company?.atividade || '—'}</div>
                            {p.sourceLabel === 'cnpj' && p.company && (
                              <div style={{ fontSize: 11, color: 'var(--ink-4)', marginTop: 2 }}>
                                {[p.company.porte, p.company.abertura ? `desde ${p.company.abertura.slice(0, 4)}` : null, p.company.matriz ? null : 'filial', p.company.capital ? `capital R$ ${fmtNum(Math.round(p.company.capital))}` : null].filter(Boolean).join(' · ')}
                              </div>
                            )}
                            {p.company?.socios?.length > 0 && <div style={{ fontSize: 11.5, color: '#A78BFA', marginTop: 2 }}>Dono: {p.company.socios[0].nome}{p.company.socios.length > 1 ? ` +${p.company.socios.length - 1}` : ''}</div>}
                            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
                              {plus.map(r => <span key={r.text} style={{ fontSize: 10.5, color: '#22C55E' }}>+ {r.text}</span>)}
                              {minus.map(r => <span key={r.text} style={{ fontSize: 10.5, color: '#F87171' }}>− {r.text}</span>)}
                            </div>
                          </td>
                          <td style={td}>
                            <div style={{ display: 'flex', gap: 4 }}>
                              <ContactIcon Icon={Globe} label={p.site === 'provavel' ? `Site provável (domínio do e-mail): ${p.siteGuess}` : 'Site'} color={p.site === 'provavel' ? '#F59E0B' : '#94A3B8'}
                                href={p.website ? (p.website.startsWith('http') ? p.website : `https://${p.website}`) : p.site === 'provavel' ? `https://${p.siteGuess}` : null} />
                              <ContactIcon Icon={Mail} label="E-mail" color="#38BDF8" text={p.email} href={p.email ? `mailto:${p.email}` : null} />
                              <ContactIcon Icon={Instagram} label="Instagram" color="#E1306C" href={p.instagram || null} />
                              <ContactIcon Icon={MessageCircle} label="WhatsApp" color="#22C55E" href={p.whatsapp ? `https://wa.me/${p.whatsapp}` : null} />
                              {(p.linkedin || p.facebook) && <ContactIcon Icon={p.linkedin ? Linkedin : Facebook} label={p.linkedin ? 'LinkedIn' : 'Facebook'} color="#3B82F6" href={p.linkedin || p.facebook} />}
                            </div>
                            {(p.site === 'nao' || (p.socialChecked && !p.instagram)) && (
                              <div style={{ fontSize: 10.5, color: '#F59E0B', marginTop: 3 }}>{[p.site === 'nao' && 'sem site', p.socialChecked && !p.instagram && 'sem Instagram'].filter(Boolean).join(' · ')}</div>
                            )}
                            {!p.instagram && !p.socialChecked && p.enrichedAt === false && enriching && <div style={{ fontSize: 10.5, color: 'var(--ink-4)', marginTop: 3 }}>procurando redes…</div>}
                            {p.site === 'provavel' && <div style={{ fontSize: 10.5, color: '#F59E0B', marginTop: 3 }} title="Domínio do e-mail comercial; clique em Enriquecer para confirmar">site provável · {p.siteGuess}</div>}
                            {p.enrichError && <div style={{ fontSize: 10.5, color: 'var(--ink-4)', marginTop: 3 }}>site: {p.enrichError}</div>}
                          </td>
                          <td style={{ ...td, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{p.phoneDisplay || p.phone || (p.whatsapp ? `+${p.whatsapp}` : '—')}</td>
                          <td style={{ ...td, color: 'var(--ink-3)', whiteSpace: 'nowrap' }}>
                            {p.city ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><MapPin size={12} />{p.city}{p.state ? `, ${p.state}` : ''}</span> : '—'}
                          </td>
                          <td style={{ ...td, whiteSpace: 'nowrap', color: 'var(--ink-3)' }}>
                            {p.rating != null ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Star size={12} color="#EAB308" fill="#EAB308" />{p.rating.toFixed(1)} · {p.reviews}</span> : '—'}
                          </td>
                          <td style={{ ...td, whiteSpace: 'nowrap' }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                              <StatusChip p={p} />
                              {p.screen?.status !== 'excluido' && !p.inCrm && p.screen?.status !== 'no_crm' && (
                                <button type="button" onClick={() => discard([p])} title="Descartar: não aparece mais em novas buscas" aria-label={`Descartar ${p.name}`}
                                  style={{ background: 'none', border: 'none', color: 'var(--ink-4)', cursor: 'pointer', padding: 2, display: 'flex' }}>
                                  <Ban size={14} />
                                </button>
                              )}
                            </span>
                          </td>
                        </tr>
                        {d && openDiag === p.key && (
                          <tr>
                            <td colSpan={8} style={{ padding: '0 10px 12px' }}>
                              <DiagnosisPanel d={d} name={p.name} redoing={busy} onRedo={() => runDiagnosis([p], { force: true, open: true })} />
                            </td>
                          </tr>
                        )}
                        </React.Fragment>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              {resultSource === 'cnpj' && cnpjQuery?.meta && !isDemoMode && (
                pinoForm ? (
                  <PinoWatchForm params={cnpjQuery.params} label={cnpjQuery.meta.label} locationLabel={cnpjQuery.meta.locationLabel}
                    onCancel={() => setPinoForm(false)}
                    onCreated={(w) => { setPinoForm(false); setPinoRefresh(n => n + 1); setNotice(`Busca automática "${w.name}" ativada. O Pino avisa quando achar empresas novas (veja na aba Pino automático).`) }} />
                ) : (
                  <button type="button" onClick={() => setPinoForm(true)} style={{ ...btn('transparent', '#FF6B35'), border: '1px dashed #FF6B3577', marginTop: 12 }}>
                    <RiserAvatar kind="prospector" size={20} shadow={false} /> Pino, buscar isso automaticamente
                  </button>
                )
              )}

              {resultSource === 'cnpj' && cnpjQuery?.hasMore && (
                <div style={{ textAlign: 'center', marginTop: 12 }}>
                  <button type="button" onClick={() => searchCnpj(cnpjQuery.params, cnpjQuery.meta, true)} disabled={loadingMore}
                    style={{ ...btn('transparent', 'var(--ink-1)'), border: '1px solid var(--border)' }}>
                    {loadingMore ? <Loader2 size={14} className="animate-spin" /> : <ChevronDown size={14} />}
                    Carregar mais (mostrando {fmtNum(cnpjQuery.nextOffset)})
                  </button>
                </div>
              )}

              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 16 }}>
                <span style={{ fontSize: 13, color: 'var(--ink-3)' }}>{chosen.length} selecionado{chosen.length !== 1 ? 's' : ''}</span>
                <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" onClick={saveToList} disabled={saving || importing || !visible.length}
                    title="Guarda na aba Meus leads sem importar para o CRM (selecionados, ou todos os visíveis se nada estiver selecionado)"
                    style={{ ...btn('transparent', '#38BDF8'), border: '1px solid #38BDF866', opacity: (saving || importing || !visible.length) ? 0.5 : 1 }}>
                    {saving ? <Loader2 size={15} className="animate-spin" /> : <Inbox size={15} />} Salvar em Meus leads{chosen.length ? ` (${chosen.length})` : ''}
                  </button>
                  <button type="button" onClick={() => prepareOutreach()} disabled={!chosen.length || importing || preparing}
                    title="Prepara a 1ª mensagem de WhatsApp de cada selecionado (abertura do Diagnóstico IA, ou a IA escreve). Você revisa e aprova na aba Abordagem antes de qualquer envio."
                    style={{ ...btn('transparent', '#22C55E'), border: '1px solid #22C55E66', opacity: (!chosen.length || importing || preparing) ? 0.5 : 1 }}>
                    {preparing ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} Preparar abordagem{chosen.length ? ` (${Math.min(chosen.length, 50)})` : ''}
                  </button>
                  <button type="button" onClick={() => discard(chosen)} disabled={!chosen.length || importing}
                    title="Os selecionados vão para a lista de exclusão e não voltam em novas buscas"
                    style={{ ...btn('transparent', '#F87171'), border: '1px solid #EF444455', opacity: (!chosen.length || importing) ? 0.5 : 1 }}>
                    <Ban size={15} /> Descartar
                  </button>
                  <button type="button" onClick={() => importLeads(false)} disabled={!chosen.length || importing}
                    style={{ ...btn('transparent', 'var(--ink-1)'), border: '1px solid var(--border)', opacity: (!chosen.length || importing) ? 0.5 : 1 }}>
                    {importing ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />} Importar para o CRM
                  </button>
                  <button type="button" onClick={() => setConfirmCall(true)} disabled={!chosen.length || importing}
                    style={{ ...btn('linear-gradient(135deg, #FF6B35, #7C3AED)'), opacity: (!chosen.length || importing) ? 0.5 : 1 }}>
                    <PhoneCall size={15} /> Importar e ligar com IA
                  </button>
                </div>
              </div>
              <p style={{ margin: '10px 0 0', fontSize: 11.5, color: 'var(--ink-4)' }}>
                Na importação, e-mail, Instagram, redes, CNPJ, sócios e o Tier ficam salvos na ficha do lead (com etiqueta "Tier A/B/C").
              </p>

              {confirmCall && (
                <div style={{ marginTop: 14, padding: '12px 14px', borderRadius: 10, background: '#7C3AED14', border: '1px solid #7C3AED55' }}>
                  <p style={{ margin: '0 0 6px', fontSize: 13, color: 'var(--ink-1)', lineHeight: 1.5 }}>
                    A IA vai ligar para <b>{chosen.length} empresa{chosen.length !== 1 ? 's' : ''}</b>, uma por vez, em dias úteis das 9h às 18h (Brasília). Cada ligação é qualificada e o resultado aparece no lead.
                  </p>
                  <p style={{ margin: '0 0 10px', fontSize: 12, color: 'var(--ink-3)', display: 'flex', gap: 6, alignItems: 'flex-start', lineHeight: 1.45 }}>
                    <AlertTriangle size={13} color="#EAB308" style={{ flexShrink: 0, marginTop: 2 }} />
                    Ligação ativa de oferta no Brasil exige prefixo 0303, respeito à lista Não Me Perturbe e base legal na LGPD.
                  </p>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button" onClick={() => importLeads(true)} disabled={importing} style={btn('#7C3AED')}>
                      {importing ? <Loader2 size={14} className="animate-spin" /> : <PhoneCall size={14} />} Confirmar
                    </button>
                    <button type="button" onClick={() => setConfirmCall(false)} disabled={importing} style={{ ...btn('transparent', 'var(--ink-3)'), border: '1px solid var(--border)' }}>Cancelar</button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ── Histórico de buscas e lista de exclusão ── */}
      <div className="rf-panel" style={{ padding: '14px 20px', marginBottom: 16 }}>
        <button type="button" onClick={() => setShowLog(s => !s)} aria-expanded={showLog}
          style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--ink-1)', fontFamily: 'inherit', textAlign: 'left' }}>
          <History size={17} color="#38BDF8" />
          <span style={{ flex: 1 }}>
            <span style={{ display: 'block', fontSize: 14, fontWeight: 800 }}>Histórico e lista de exclusão</span>
            <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>O que já foi buscado e quem nunca mais deve aparecer (descartados e quem pediu para sair)</span>
          </span>
          {showLog ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>
        {showLog && (
          <div className="rf-pop" style={{ marginTop: 14 }}>
            <Segmented label="Ver" size="sm" accent="#38BDF8" options={[['searches', 'Buscas'], ['exclusions', 'Exclusões']]} value={logTab} onChange={setLogTab} />
            <div style={{ marginTop: 12 }}>
              {logTab === 'searches' ? (
                searchLog === null ? <Loader2 size={16} className="animate-spin" /> : searchLog.length === 0 ? (
                  <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-4)' }}>Nenhuma busca registrada ainda.</p>
                ) : (
                  <div style={{ display: 'grid', gap: 6 }}>
                    {searchLog.map(s => (
                      <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '8px 12px', borderRadius: 10, background: 'var(--surface-1)', border: '1px solid var(--border)', fontSize: 13 }}>
                        <span style={chip(s.source === 'lista' ? '#A78BFA' : s.source === 'cnpj' ? '#38BDF8' : '#FF6B35')}>{s.source === 'lista' ? 'Lista' : s.source === 'cnpj' ? 'CNPJ' : 'Maps'}</span>
                        <b style={{ color: 'var(--ink-1)' }}>{s.query || '—'}</b>
                        {s.location && <span style={{ color: 'var(--ink-3)' }}>em {s.location}</span>}
                        <span style={{ marginLeft: 'auto', color: 'var(--ink-3)', fontVariantNumeric: 'tabular-nums' }}>
                          {s.found} encontrados · {s.new_count} {s.source === 'lista' ? 'importados' : 'novos'}{s.excluded ? ` · ${s.excluded} excluídos` : ''}{Number(s.cost_usd) > 0 ? ` · ${usd(Number(s.cost_usd))}` : ''}
                        </span>
                        <span style={{ fontSize: 11, color: 'var(--ink-4)' }}>{when(s.created_at)}</span>
                      </div>
                    ))}
                  </div>
                )
              ) : (
                exclusions === null ? <Loader2 size={16} className="animate-spin" /> : exclusions.length === 0 ? (
                  <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-4)' }}>Lista vazia. Use "Descartar" nos resultados; quem responder "SAIR" no WhatsApp entra aqui sozinho.</p>
                ) : (
                  <div style={{ display: 'grid', gap: 6 }}>
                    {exclusions.map(x => (
                      <div key={x.id} style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '8px 12px', borderRadius: 10, background: 'var(--surface-1)', border: '1px solid var(--border)', fontSize: 13 }}>
                        <span style={chip(x.reason === 'opt_out' ? '#EF4444' : '#94A3B8')}>{EXCL_REASON[x.reason] || x.reason}</span>
                        <b style={{ color: 'var(--ink-1)' }}>{x.label || '—'}</b>
                        <span style={{ color: 'var(--ink-3)' }}>{KIND[x.kind] || x.kind}: {x.kind === 'phone' ? `+${x.value}` : x.value}</span>
                        <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--ink-4)' }}>{when(x.created_at)}</span>
                        <button type="button" onClick={() => unexclude(x.id)} title="Tirar da lista de exclusão" aria-label={`Tirar ${x.label || x.value} da lista de exclusão`}
                          style={{ background: 'none', border: 'none', color: 'var(--ink-4)', cursor: 'pointer', padding: 2, display: 'flex' }}>
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )
              )}
            </div>
          </div>
        )}
      </div>

      {/* ── Fila de ligações ── */}
      <div className="rf-panel" style={{ padding: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
          <h3 className="rf-section-title">Fila de ligações</h3>
          {queueActive && <span style={chip('#7C3AED')}><Loader2 size={11} className="animate-spin" /> atualizando</span>}
          <Link to="/settings?secao=calls" style={{ marginLeft: 'auto', fontSize: 12, fontWeight: 600, color: '#FF6B35', textDecoration: 'none' }}>Configurar ligações →</Link>
        </div>
        {queue.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-4)' }}>Nenhuma ligação ainda. Busque leads e escolha "Importar e ligar com IA".</p>
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            {queue.map(c => {
              const tp = TEMP[c.temperature]
              const active = ACTIVE.includes(c.status)
              return (
                <div key={c.id} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', padding: '10px 12px', borderRadius: 10, background: 'var(--surface-1)', border: '1px solid var(--border)' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink-1)' }}>{c.clients?.name || c.to_number}</span>
                      <span style={chip(c.status === 'failed' ? '#EF4444' : c.status === 'canceled' ? '#94A3B8' : active ? '#7C3AED' : '#10B981')}>
                        {active && <Loader2 size={10} className="animate-spin" />}{STATUS[c.status] || c.status}
                      </span>
                      {c.call_result && <span style={{ fontSize: 11, color: 'var(--ink-4)' }}>{RESULT[c.call_result] || c.call_result}</span>}
                      <span style={{ fontSize: 11, color: 'var(--ink-4)' }}>{when(c.created_at)}</span>
                    </div>
                    {c.summary && <p style={{ margin: '5px 0 0', fontSize: 12, color: 'var(--ink-2)', lineHeight: 1.45 }}>{c.summary}</p>}
                    {c.error && <p style={{ margin: '5px 0 0', fontSize: 12, color: '#EAB308' }}>{c.error}</p>}
                  </div>
                  {c.score != null && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                      {tp && <span style={chip(tp[1])}>{tp[0]}</span>}
                      <span style={{ fontSize: 18, fontWeight: 800, color: 'var(--ink-1)', fontVariantNumeric: 'tabular-nums' }}>{c.score}</span>
                    </div>
                  )}
                  {c.status === 'queued' && (
                    <button type="button" onClick={() => cancel(c.id)} style={{ ...btn('transparent', 'var(--ink-3)'), border: '1px solid var(--border)', padding: '5px 10px', fontSize: 12, flexShrink: 0 }}>Cancelar</button>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
      </>)}
    </Layout>
  )
}

export default Prospecting
