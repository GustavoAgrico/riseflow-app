// Prospecção → Instagram.
//   Palavra-chave: perfis do Instagram inteiro por nicho/cidade (Apify, crédito grátis do mês; não precisa conectar).
//   Hashtag: posts recentes/populares + perfis citados nas legendas (API oficial; a Meta não informa o autor).
//   Perfis:  consulta de contas comerciais/criador pelo @ (API oficial: seguidores, bio, site, engajamento).
// Cada perfil ganha nota A/B/C e pode ir para "Meus leads" (e de lá para Diagnóstico, Abordagem e CRM).
import React, { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Instagram, Hash, AtSign, Search, Loader2, ExternalLink, Heart, MessageCircle, Users, Globe, Phone, Save, CheckSquare, Square, Sparkles,
} from 'lucide-react'
import api from '@services/api'
import { Segmented } from '@components/motion'
import { TIER_COLORS } from '@lib/icp'
import { InstagramCrawl } from './InstagramCrawl'

const IG = '#E1306C'
const input = { width: '100%', boxSizing: 'border-box', padding: '9px 12px', border: '1px solid var(--border)', borderRadius: 10, fontSize: 13, outline: 'none', color: 'var(--ink-1)', background: 'var(--card)', fontFamily: 'inherit' }
const label = { display: 'block', fontSize: 11, color: 'var(--ink-3)', marginBottom: 5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em' }
const btn = (bg, color = '#fff') => ({ background: bg, color, border: 'none', borderRadius: 10, padding: '9px 14px', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 7 })
const chip = (color) => ({ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700, color, background: color + '1A', borderRadius: 999, padding: '2px 9px', whiteSpace: 'nowrap' })
const fmtN = (n) => (n == null ? '—' : n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} mi` : n >= 1e4 ? `${Math.round(n / 1e3)} mil` : Number(n).toLocaleString('pt-BR'))
const fmtPct = (n) => (n == null ? '—' : `${String(n).replace('.', ',')}%`)
const fmtDay = (d) => (d ? new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }) : '')
const errText = (e, fb) => e?.response?.data?.error || e?.message || fb
export const parseUsernames = (text) => [...new Set(String(text || '').split(/[\s,;]+/).map(s => {
  const m = s.match(/instagram\.com\/([A-Za-z0-9._]+)/i)
  return (m ? m[1] : s).replace(/^@+/, '').replace(/\/+$/, '').toLowerCase()
}).filter(u => /^[a-z0-9._]{1,30}$/.test(u)))]

// Dados de exemplo do modo demo (nada é consultado).
const DEMO_POSTS = [
  { id: 'p1', permalink: '#', caption: 'Harmonização com a Dra. Ana na @clinica.bellavita 💜 agende pelo link da bio #clinicaestetica', likes: 412, comments: 38, at: '2026-12-05T14:00:00Z', mentions: ['clinica.bellavita'] },
  { id: 'p2', permalink: '#', caption: 'Antes e depois do tratamento de pele — @esteticaluz_sp e @dra.marinacosta #clinicaestetica', likes: 230, comments: 12, at: '2026-12-04T10:00:00Z', mentions: ['esteticaluz_sp', 'dra.marinacosta'] },
  { id: 'p3', permalink: '#', caption: 'Novidade no espaço! Parceria com @clinica.bellavita #clinicaestetica #saopaulo', likes: 98, comments: 7, at: '2026-12-03T18:00:00Z', mentions: ['clinica.bellavita'] },
]
const DEMO_LEADS = [
  { key: 'ig:clinica.bellavita', igUsername: 'clinica.bellavita', name: 'Clínica Bella Vita', instagram: 'https://www.instagram.com/clinica.bellavita/', website: 'bellavita.com.br', phone: '+5511987654321', email: '', icpScore: 87, tier: 'A',
    icpReasons: ['perfil de negócio local (1 mil–10 mil seguidores)', 'engajamento alto (4,2%)', 'postou no último mês', 'telefone/WhatsApp na bio'], igProfile: { username: 'clinica.bellavita', followers: 8400, engagement: 4.2, mediaCount: 612, biography: 'Estética avançada em Moema · WhatsApp (11) 98765-4321', lastPostAt: '2026-12-05T14:00:00Z' } },
  { key: 'ig:esteticaluz_sp', igUsername: 'esteticaluz_sp', name: 'Estética Luz', instagram: 'https://www.instagram.com/esteticaluz_sp/', website: '', phone: '', email: 'contato@esteticaluz.com.br', icpScore: 58, tier: 'B',
    icpReasons: ['audiência grande (10 mil–100 mil)', 'engajamento bom (1,4%)', 'e-mail na bio'], igProfile: { username: 'esteticaluz_sp', followers: 23100, engagement: 1.4, mediaCount: 1290, biography: 'Tratamentos faciais e corporais · SP', lastPostAt: '2026-12-04T10:00:00Z' } },
  { key: 'ig:dra.marinacosta', igUsername: 'dra.marinacosta', name: 'Dra. Marina Costa', instagram: 'https://www.instagram.com/dra.marinacosta/', website: '', phone: '', email: '', icpScore: 31, tier: 'C',
    icpReasons: ['perfil pequeno (300–1 mil)', 'engajamento baixo'], igProfile: { username: 'dra.marinacosta', followers: 740, engagement: 0.6, mediaCount: 88, biography: 'Biomédica esteta', lastPostAt: '2026-09-20T10:00:00Z' } },
]

export function InstagramSearch({ demo = false, onSaved }) {
  const [status, setStatus] = useState(demo ? { connected: true, username: 'suaempresa', used: 3, limit: 30 } : null)
  const [mode, setMode] = useState('palavra') // palavra | varredura | hashtag | perfis
  const [words, setWords] = useState('')
  const [howMany, setHowMany] = useState('20')
  const [hashtag, setHashtag] = useState('')
  const [kind, setKind] = useState('recent')
  const [names, setNames] = useState('')
  const [busy, setBusy] = useState('') // '' | 'palavra' | 'hashtag' | 'perfis' | 'salvar'
  const [author, setAuthor] = useState({ id: null, value: '' }) // "Analisar autor" de um post da hashtag
  const [err, setErr] = useState('')
  const [notice, setNotice] = useState('')
  const [tagResult, setTagResult] = useState(null) // { hashtag, posts, candidates }
  const [leads, setLeads] = useState([])
  const [failures, setFailures] = useState([])
  const [sel, setSel] = useState(new Set())
  const [searchLabel, setSearchLabel] = useState('')

  useEffect(() => {
    if (demo) return
    api.get('/prospecting/instagram/status').then(({ data }) => setStatus(data)).catch(e => setStatus({ connected: false, error: errText(e, '') }))
  }, [demo])

  const usageText = status ? `${status.used ?? 0} de ${status.limit ?? 30} hashtags nesta semana` : ''
  const blocked = (l) => l.screen?.status === 'excluido'
  const chosen = useMemo(() => leads.filter(l => sel.has(l.key) && !blocked(l)), [leads, sel])

  const searchTag = async (e) => {
    e?.preventDefault()
    const tag = hashtag.trim().replace(/^#+/, '')
    if (!tag) return
    setErr(''); setNotice('')
    if (demo) { setTagResult({ hashtag: tag, posts: DEMO_POSTS, candidates: [{ username: 'clinica.bellavita', mentions: 2 }, { username: 'esteticaluz_sp', mentions: 1 }, { username: 'dra.marinacosta', mentions: 1 }] }); return }
    setBusy('hashtag')
    try {
      const { data } = await api.post('/prospecting/instagram/hashtag', { hashtag: tag, kind })
      setTagResult(data)
      if (data.usage) setStatus(s => ({ ...s, ...data.usage }))
      if (!data.posts.length) setNotice(`Nenhum post encontrado com #${data.hashtag}.`)
    } catch (e2) { setErr(errText(e2, 'Erro na busca por hashtag.')) } finally { setBusy('') }
  }

  // Perfis do Instagram inteiro por palavra-chave (nicho + cidade).
  const searchWords = async (e) => {
    e?.preventDefault()
    const query = words.trim()
    if (query.length < 3) return
    setErr(''); setNotice('')
    if (demo) {
      setLeads(DEMO_LEADS); setFailures([]); setSel(new Set(DEMO_LEADS.filter(l => l.tier !== 'C').map(l => l.key))); setSearchLabel(`Instagram · ${query}`)
      return
    }
    setBusy('palavra')
    try {
      const { data } = await api.post('/prospecting/instagram/discover', { query, limit: Number(howMany) })
      const found = data.leads || []
      setLeads(found); setFailures([])
      setSel(new Set(found.filter(l => l.tier !== 'C' && !blocked(l) && !l.inCrm).map(l => l.key)))
      setSearchLabel(`Instagram · ${data.query || query}`)
      const credit = data.creditLeftUsd != null ? ` · crédito grátis restante: US$ ${Number(data.creditLeftUsd).toFixed(2).replace('.', ',')}` : ''
      if (!found.length) setNotice(`Nenhum perfil público encontrado para "${data.query || query}". Tente outras palavras (ex.: o serviço + o bairro ou a cidade).`)
      else setNotice(`${found.length} perfil(s) encontrados para "${data.query || query}"${credit}.`)
    } catch (e2) { setErr(errText(e2, 'Erro na busca de perfis.')) } finally { setBusy('') }
  }

  const lookup = async (list, via) => {
    const usernames = list.slice(0, 20)
    if (!usernames.length) return
    setErr(''); setNotice('')
    if (demo) {
      const found = DEMO_LEADS.filter(l => usernames.includes(l.igUsername))
      setLeads(found.length ? found : DEMO_LEADS); setFailures([]); setSel(new Set((found.length ? found : DEMO_LEADS).filter(l => l.tier !== 'C').map(l => l.key))); setSearchLabel(via || 'Instagram')
      return
    }
    setBusy('perfis')
    try {
      const { data } = await api.post('/prospecting/instagram/profile', { usernames, foundVia: via || null })
      setLeads(data.leads || []); setFailures(data.failures || [])
      setSel(new Set((data.leads || []).filter(l => l.tier !== 'C' && !blocked(l) && !l.inCrm).map(l => l.key)))
      setSearchLabel(via || 'Instagram · perfis')
      if (!(data.leads || []).length && (data.failures || []).length) setErr('Nenhum perfil pôde ser consultado. Veja os motivos abaixo.')
    } catch (e2) { setErr(errText(e2, 'Erro ao consultar os perfis.')) } finally { setBusy('') }
  }

  const save = async () => {
    if (!chosen.length) return
    if (demo) { setNotice(`${chosen.length} perfis salvos em "Meus leads" (demonstração).`); return }
    setBusy('salvar'); setErr('')
    try {
      const { data } = await api.post('/prospecting/saved', { leads: chosen, source: 'instagram', searchLabel: searchLabel || 'Instagram' })
      setNotice(`${data.added || 0} novo(s) em "Meus leads"${data.updated ? ` · ${data.updated} atualizado(s)` : ''}. Lá você faz o Diagnóstico IA, a abordagem e importa para o CRM.`)
      onSaved?.()
    } catch (e2) { setErr(errText(e2, 'Erro ao salvar os leads.')) } finally { setBusy('') }
  }

  const connected = Boolean(status?.connected)
  const needsAccount = mode !== 'palavra' && status && !connected

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, fontSize: 12.5, color: 'var(--ink-3)', flexWrap: 'wrap' }}>
        <Instagram size={14} color={IG} />
        {status === null ? 'Verificando o Instagram…'
          : mode === 'palavra' ? <>Pesquisa no Instagram inteiro · perfis públicos · usa o crédito grátis do mês</>
            : connected ? <>Conta <b style={{ color: 'var(--ink-1)' }}>@{status.username || 'conectada'}</b> · API oficial da Meta{mode === 'hashtag' && <> · <span style={chip(status.used >= status.limit ? '#EF4444' : IG)}>{usageText}</span></>}</>
              : <>Instagram não conectado</>}
        <span style={{ marginLeft: 'auto' }}>
          <Segmented label="Tipo de busca no Instagram" size="sm" accent={IG} options={[['palavra', 'Por palavra-chave'], ['varredura', 'Varredura grátis'], ['hashtag', 'Por hashtag'], ['perfis', 'Por @perfil']]} value={mode} onChange={setMode} />
        </span>
      </div>

      {needsAccount ? (
        <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', flexWrap: 'wrap' }} role="region" aria-label="Instagram não conectado">
          <Instagram size={28} color={IG} />
          <div style={{ flex: 1, minWidth: 240 }}>
            <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 4 }}>Conecte o Instagram para esta busca</div>
            <p style={{ margin: '0 0 10px', fontSize: 13, color: 'var(--ink-3)', lineHeight: 1.5 }}>
              A busca por hashtag e a consulta pelo @ usam a API oficial da Meta com a sua conta profissional do Instagram (vinculada a uma Página do Facebook).
              A busca <b>por palavra-chave</b> funciona sem conectar; a <b>varredura grátis</b> também usa a conta conectada.
            </p>
            <Link to="/integrations" style={{ ...btn(IG), textDecoration: 'none' }}><Instagram size={15} /> Conectar em Integrações</Link>
          </div>
        </div>
      ) : mode === 'varredura' ? (
        <InstagramCrawl demo={demo} onSaved={onSaved} />
      ) : mode === 'palavra' ? (
        <form onSubmit={searchWords} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 12, alignItems: 'end' }}>
          <div style={{ minWidth: 0 }}>
            <label style={label} htmlFor="ig-words">O que procurar</label>
            <div style={{ position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--ink-4)' }} />
              <input id="ig-words" value={words} onChange={e => setWords(e.target.value)} placeholder="clínica de estética são paulo, dentista moema…" style={{ ...input, paddingLeft: 30 }} />
            </div>
          </div>
          <div>
            <span style={label}>Perfis</span>
            <Segmented label="Quantos perfis buscar" size="sm" accent={IG} options={[['10', '10'], ['20', '20'], ['30', '30']]} value={howMany} onChange={setHowMany} />
          </div>
          <button type="submit" disabled={words.trim().length < 3 || !!busy || (status && status.discover === false)}
            style={{ ...btn(IG), justifyContent: 'center', opacity: (words.trim().length < 3 || busy || (status && status.discover === false)) ? 0.55 : 1 }}>
            {busy === 'palavra' ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />} {busy === 'palavra' ? 'Buscando (até 1 min)…' : 'Buscar perfis'}
          </button>
        </form>
      ) : mode === 'hashtag' ? (
        <form onSubmit={searchTag} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 12, alignItems: 'end' }}>
          <div>
            <label style={label} htmlFor="ig-tag">Hashtag</label>
            <div style={{ position: 'relative' }}>
              <Hash size={14} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--ink-4)' }} />
              <input id="ig-tag" value={hashtag} onChange={e => setHashtag(e.target.value)} placeholder="clinicaestetica, odontologiasp…" style={{ ...input, paddingLeft: 30 }} />
            </div>
          </div>
          <div>
            <span style={label}>Posts</span>
            <Segmented label="Posts recentes ou populares" size="sm" accent={IG} options={[['recent', 'Recentes'], ['top', 'Populares']]} value={kind} onChange={setKind} />
          </div>
          <button type="submit" disabled={!hashtag.trim() || !!busy || status === null} style={{ ...btn(IG), justifyContent: 'center', opacity: (!hashtag.trim() || busy || status === null) ? 0.55 : 1 }}>
            {busy === 'hashtag' ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />} {busy === 'hashtag' ? 'Buscando…' : 'Buscar hashtag'}
          </button>
        </form>
      ) : (
        <div>
          <label style={label} htmlFor="ig-names">Perfis (@ ou link, um por linha ou separados por vírgula — até 20)</label>
          <textarea id="ig-names" value={names} onChange={e => setNames(e.target.value)} rows={3} placeholder={'@clinicasorriso\ninstagram.com/esteticaluz_sp'} style={{ ...input, resize: 'vertical' }} />
          <button type="button" onClick={() => lookup(parseUsernames(names), 'Instagram · perfis')} disabled={!parseUsernames(names).length || !!busy}
            style={{ ...btn(IG), marginTop: 10, opacity: (!parseUsernames(names).length || busy) ? 0.55 : 1 }}>
            {busy === 'perfis' ? <Loader2 size={15} className="animate-spin" /> : <AtSign size={15} />} {busy === 'perfis' ? 'Consultando…' : `Consultar ${parseUsernames(names).length || ''} perfil(s)`}
          </button>
        </div>
      )}
      {!needsAccount && mode !== 'varredura' && (
        <p style={{ margin: '10px 0 0', fontSize: 11.5, color: 'var(--ink-4)', lineHeight: 1.5 }}>
          {mode === 'palavra'
            ? <>Procura perfis públicos pelo nome, @ e bio (ex.: serviço + cidade ou bairro). Cada perfil custa cerca de US$ 0,003 do crédito grátis do mês. Telefone vem da bio ou do link de WhatsApp do perfil.</>
            : mode === 'hashtag'
              ? <>A Meta não informa quem postou na busca por hashtag: aproveitamos os perfis citados nas legendas e, em cada post, você pode abrir o link e colar o @ do autor em “Analisar autor”.</>
              : <>A consulta pelo @ só funciona com contas comerciais ou de criador. Telefone e e-mail vêm apenas do que o negócio publicou na bio.</>}
        </p>
      )}

      {err && <p role="alert" style={{ margin: '12px 0 0', padding: '10px 14px', borderRadius: 10, background: '#EF444418', border: '1px solid #EF444455', color: '#F87171', fontSize: 13 }}>{err}</p>}
      {notice && <p style={{ margin: '12px 0 0', padding: '10px 14px', borderRadius: 10, background: '#10B98118', border: '1px solid #10B98155', color: '#34D399', fontSize: 13 }}>{notice}</p>}

      {mode === 'hashtag' && tagResult && (
        <div style={{ marginTop: 16 }}>
          {tagResult.candidates?.length > 0 && (
            <div style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 12, padding: 12, marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                <Users size={14} color={IG} />
                <b style={{ fontSize: 13 }}>{tagResult.candidates.length} perfis citados em #{tagResult.hashtag}</b>
                {tagResult.candidates.some(c => c.hint) && <span style={{ fontSize: 11.5, color: 'var(--ink-4)' }}>(tracejados: citados sem @, a consulta confirma)</span>}
                <button type="button" onClick={() => lookup(tagResult.candidates.map(c => c.username), `#${tagResult.hashtag}`)} disabled={!!busy}
                  style={{ ...btn(IG), marginLeft: 'auto', padding: '6px 12px', fontSize: 12, opacity: busy ? 0.55 : 1 }}>
                  {busy === 'perfis' ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />} Analisar {Math.min(20, tagResult.candidates.length)} perfis
                </button>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {tagResult.candidates.slice(0, 20).map(c => (
                  <span key={c.username} title={c.hint ? 'Citado sem @ na legenda' : undefined}
                    style={{ ...chip(IG), ...(c.hint ? { background: 'transparent', border: `1px dashed ${IG}88` } : {}) }}>@{c.username}{c.mentions > 1 ? ` ×${c.mentions}` : ''}</span>
                ))}
              </div>
            </div>
          )}
          <div style={{ display: 'grid', gap: 8, maxHeight: 320, overflowY: 'auto' }} aria-label={`Posts com #${tagResult.hashtag}`}>
            {(tagResult.posts || []).slice(0, 30).map(p => {
              const open = author.id === p.id
              const authorName = parseUsernames(author.value)[0]
              return (
                <div key={p.id} style={{ padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 10, fontSize: 12.5 }}>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                    <span style={{ flex: '1 1 220px', minWidth: 0, color: 'var(--ink-2)', lineHeight: 1.45, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{p.caption || '(sem legenda)'}</span>
                    <span style={{ display: 'flex', gap: 8, color: 'var(--ink-4)', whiteSpace: 'nowrap', alignItems: 'center' }}>
                      <span><Heart size={11} /> {fmtN(p.likes)}</span><span><MessageCircle size={11} /> {fmtN(p.comments)}</span><span>{fmtDay(p.at)}</span>
                      {p.permalink && p.permalink !== '#' && <a href={p.permalink} target="_blank" rel="noopener noreferrer" aria-label="Abrir post no Instagram" style={{ color: IG }}><ExternalLink size={13} /></a>}
                      <button type="button" onClick={() => setAuthor(open ? { id: null, value: '' } : { id: p.id, value: '' })} aria-expanded={open}
                        style={{ background: 'none', border: `1px solid ${IG}55`, color: IG, borderRadius: 8, padding: '2px 8px', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
                        <AtSign size={11} style={{ verticalAlign: -1 }} /> Analisar autor
                      </button>
                    </span>
                  </div>
                  {open && (
                    <form onSubmit={(e) => { e.preventDefault(); if (authorName) { lookup([authorName], `#${tagResult.hashtag} · autor`); setAuthor({ id: null, value: '' }) } }}
                      style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      <input autoFocus aria-label="@ do autor do post" value={author.value} onChange={e => setAuthor({ id: p.id, value: e.target.value })}
                        placeholder="abra o post e cole o @ ou o link do perfil de quem postou" style={{ ...input, flex: '1 1 220px', width: 'auto', padding: '6px 10px' }} />
                      <button type="submit" disabled={!authorName || !!busy} style={{ ...btn(IG), padding: '6px 12px', fontSize: 12, opacity: (!authorName || busy) ? 0.55 : 1 }}>
                        <Sparkles size={13} /> Analisar
                      </button>
                    </form>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {leads.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <h3 className="rf-section-title" style={{ margin: 0 }}>Perfis qualificados</h3>
            <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>{leads.length} perfil(s) · {chosen.length} selecionado(s)</span>
            <button type="button" onClick={save} disabled={!chosen.length || !!busy} style={{ ...btn('#FF6B35'), marginLeft: 'auto', opacity: (!chosen.length || busy) ? 0.55 : 1 }}>
              {busy === 'salvar' ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} Salvar em Meus leads
            </button>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
              <thead>
                <tr style={{ textAlign: 'left', color: 'var(--ink-4)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '.04em' }}>
                  <th style={{ padding: 6 }}><span className="sr-only">Selecionar</span></th><th style={{ padding: 6 }}>Perfil</th><th style={{ padding: 6 }}>Seguidores</th><th style={{ padding: 6 }}>Engajamento</th><th style={{ padding: 6 }}>Nota</th><th style={{ padding: 6 }}>Contato</th>
                </tr>
              </thead>
              <tbody>
                {leads.map(l => {
                  const on = sel.has(l.key), off = blocked(l), p = l.igProfile || {}
                  return (
                    <tr key={l.key} style={{ borderTop: '1px solid var(--border)', opacity: off ? 0.5 : 1 }}>
                      <td style={{ padding: 6 }}>
                        <button type="button" role="checkbox" aria-checked={on} aria-label={`Selecionar @${l.igUsername}`} disabled={off}
                          onClick={() => setSel(s => { const n = new Set(s); if (n.has(l.key)) n.delete(l.key); else n.add(l.key); return n })}
                          style={{ background: 'none', border: 'none', cursor: off ? 'default' : 'pointer', color: on ? IG : 'var(--ink-4)', padding: 0 }}>
                          {on ? <CheckSquare size={16} /> : <Square size={16} />}
                        </button>
                      </td>
                      <td style={{ padding: 6, maxWidth: 320 }}>
                        <a href={l.instagram} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--ink-1)', fontWeight: 700, textDecoration: 'none' }}>@{l.igUsername}</a>
                        {l.name && l.name !== `@${l.igUsername}` && <span style={{ color: 'var(--ink-3)' }}> · {l.name}</span>}
                        {l.inCrm && <span style={{ ...chip('#38BDF8'), marginLeft: 6 }}>já no CRM</span>}
                        {off && <span style={{ ...chip('#EF4444'), marginLeft: 6 }}>excluído</span>}
                        {p.biography && <div style={{ color: 'var(--ink-4)', fontSize: 11.5, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={p.biography}>{p.biography}</div>}
                      </td>
                      <td style={{ padding: 6, fontVariantNumeric: 'tabular-nums' }}>{fmtN(p.followers)}</td>
                      <td style={{ padding: 6, fontVariantNumeric: 'tabular-nums' }}>{fmtPct(p.engagement)}</td>
                      <td style={{ padding: 6 }} title={(l.icpReasons || []).join(' · ')}>
                        <span style={chip(TIER_COLORS[l.tier] || '#94A3B8')}>Tier {l.tier} · {l.icpScore}</span>
                      </td>
                      <td style={{ padding: 6, color: 'var(--ink-3)' }}>
                        <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                          {l.phone ? <span title={l.phone} style={chip('#25D366')}><Phone size={10} /> bio</span> : <span style={chip('#94A3B8')}>Direct</span>}
                          {l.website && <a href={/^https?:/.test(l.website) ? l.website : `https://${l.website}`} target="_blank" rel="noopener noreferrer" aria-label="Site" style={{ color: 'var(--ink-3)' }}><Globe size={13} /></a>}
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {failures.length > 0 && (
        <details style={{ marginTop: 10, fontSize: 12, color: 'var(--ink-3)' }}>
          <summary style={{ cursor: 'pointer' }}>{failures.length} perfil(s) não consultado(s)</summary>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{failures.map(f => <li key={f.username}>@{f.username}: {f.error}</li>)}</ul>
        </details>
      )}
    </div>
  )
}

export default InstagramSearch
