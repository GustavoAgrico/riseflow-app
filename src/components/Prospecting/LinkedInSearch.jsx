// Prospecção → LinkedIn (sem login e sem custo).
// Perfis PÚBLICOS achados pela API do Brave Search (crédito grátis do mês, ~900 buscas):
// nome, cargo, cidade e seguidores vêm do resultado da busca; o WhatsApp vem do resumo ou
// do Instagram da pessoa (API oficial da Meta). Os escolhidos vão para "Meus leads".
import React, { useEffect, useMemo, useState } from 'react'
import { Linkedin, Search, Loader2, Phone, Instagram, Save, CheckSquare, Square, Globe, KeyRound } from 'lucide-react'
import api from '@services/api'
import { Segmented } from '@components/motion'
import { TIER_COLORS } from '@lib/icp'
import { LinkedInHunt } from './LinkedInHunt'

const LI = '#0A66C2'
const input = { width: '100%', boxSizing: 'border-box', padding: '9px 12px', border: '1px solid var(--border)', borderRadius: 10, fontSize: 13, outline: 'none', color: 'var(--ink-1)', background: 'var(--card)', fontFamily: 'inherit' }
const label = { display: 'block', fontSize: 11, color: 'var(--ink-3)', marginBottom: 5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em' }
const btn = (bg, color = '#fff') => ({ background: bg, color, border: 'none', borderRadius: 10, padding: '9px 14px', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 7 })
const chip = (color) => ({ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700, color, background: color + '1A', borderRadius: 999, padding: '2px 9px', whiteSpace: 'nowrap' })
const fmtN = (n) => (n == null ? '—' : n >= 1e4 ? `${Math.round(n / 1e3)} mil` : Number(n).toLocaleString('pt-BR'))
const errText = (e, fb) => e?.response?.data?.error || e?.message || fb

const DEMO = [
  { key: 'li:ana-mentora', name: 'Ana Mentora', linkedin: 'https://www.linkedin.com/in/ana-mentora', phone: '+5511900000000', instagram: 'https://www.instagram.com/ana.mentora/', igUsername: 'ana.mentora', city: 'São Paulo', category: 'mentoria', icpScore: 95, tier: 'A',
    icpReasons: ['oferece "mentoria"', 'WhatsApp achado no Instagram', '20 mil+ seguidores no LinkedIn'], liProfile: { headline: 'Mentora de Carreira | Posicionamento no LinkedIn', followers: 48000, phoneVia: 'instagram' } },
  { key: 'li:carlos-cfo', name: 'Carlos Finanças', linkedin: 'https://www.linkedin.com/in/carlos-cfo', phone: '', instagram: '', igUsername: '', city: 'Curitiba', category: 'consultor', icpScore: 45, tier: 'B',
    icpReasons: ['oferece "consultor"', '5 mil+ seguidores no LinkedIn'], liProfile: { headline: 'Consultor Financeiro para PMEs', followers: 7200 } },
]

export function LinkedInSearch({ demo = false, onSaved }) {
  const [status, setStatus] = useState(demo ? { available: true, usage: { used: 12, limit: 900, left: 888 } } : null)
  const [terms, setTerms] = useState('')
  const [city, setCity] = useState('')
  const [limit, setLimit] = useState('30')
  const [cross, setCross] = useState(true)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [notice, setNotice] = useState('')
  const [leads, setLeads] = useState([])
  const [sel, setSel] = useState(new Set())
  const [labelText, setLabelText] = useState('')
  const [mode, setMode] = useState('cacada')

  useEffect(() => {
    if (demo) return
    api.get('/prospecting/linkedin/status').then(({ data }) => setStatus(data)).catch(e => setStatus({ available: false, error: errText(e, '') }))
  }, [demo])

  const blocked = (l) => l.screen?.status === 'excluido'
  const chosen = useMemo(() => leads.filter(l => sel.has(l.key) && !blocked(l)), [leads, sel])

  const search = async (e) => {
    e?.preventDefault()
    if (terms.trim().length < 3) return
    setErr(''); setNotice('')
    const lbl = `LinkedIn · ${terms.trim()}${city.trim() ? ` · ${city.trim()}` : ''}`.slice(0, 200)
    if (demo) { setLeads(DEMO); setSel(new Set(DEMO.filter(l => l.tier !== 'C').map(l => l.key))); setLabelText(lbl); return }
    setBusy('buscar')
    try {
      const { data } = await api.post('/prospecting/linkedin/search', { terms: terms.split(/[,;\n]/).map(t => t.trim()).filter(Boolean), city, limit: Number(limit), crossInstagram: cross }, { timeout: 240000 })
      const found = data.leads || []
      setLeads(found); setLabelText(lbl)
      setSel(new Set(found.filter(l => l.tier !== 'C' && !blocked(l) && !l.inCrm).map(l => l.key)))
      if (data.usage) setStatus(s => ({ ...s, usage: data.usage }))
      const withPhone = found.filter(l => l.phone).length
      setNotice(found.length
        ? `${found.length} perfil(s) do LinkedIn · ${withPhone} com WhatsApp · ${data.stats?.buscas || 0} busca(s) usada(s) (${data.usage?.left ?? '?'} grátis restantes no mês).${data.stats?.parou ? ` Parei antes: ${data.stats.parou}` : ''}`
        : 'Nenhum perfil público com essa oferta. Tente o cargo como as pessoas escrevem (ex.: "mentora de carreira", "consultor financeiro").')
    } catch (e2) { setErr(errText(e2, 'Erro na busca do LinkedIn.')) } finally { setBusy('') }
  }

  const save = async () => {
    if (!chosen.length) return
    if (demo) { setNotice(`${chosen.length} perfis salvos em "Meus leads" (demonstração).`); return }
    setBusy('salvar'); setErr('')
    try {
      const { data } = await api.post('/prospecting/saved', { leads: chosen, source: 'linkedin', searchLabel: labelText || 'LinkedIn' })
      setNotice(`${data.added || 0} novo(s) em "Meus leads"${data.updated ? ` · ${data.updated} atualizado(s)` : ''}.`)
      onSaved?.()
    } catch (e2) { setErr(errText(e2, 'Erro ao salvar os leads.')) } finally { setBusy('') }
  }

  if (status && !status.available) {
    return (
      <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', flexWrap: 'wrap' }} role="region" aria-label="LinkedIn não configurado">
        <KeyRound size={26} color={LI} />
        <div style={{ flex: 1, minWidth: 240, fontSize: 13, color: 'var(--ink-3)', lineHeight: 1.55 }}>
          <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--ink-1)', marginBottom: 4 }}>Falta ligar a busca na web (grátis)</div>
          A busca no LinkedIn usa a API do Brave Search, que dá crédito grátis todo mês (~900 buscas; o sistema para antes de passar disso).
          Quem administra o servidor cria a chave em <b>api-dashboard.search.brave.com</b> e coloca <code>BRAVE_SEARCH_KEY</code> no <code>server/.env</code>, depois reinicia o servidor.
        </div>
      </div>
    )
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, fontSize: 12.5, color: 'var(--ink-3)', flexWrap: 'wrap' }}>
        <Linkedin size={14} color={LI} />
        {status === null ? 'Verificando…' : <>Perfis públicos do LinkedIn · sem login · <span style={chip(LI)}>{status.usage?.left ?? '—'} buscas grátis restantes no mês</span></>}
        <span style={{ marginLeft: 'auto' }}>
          <Segmented label="Modo da busca no LinkedIn" size="sm" accent={LI} options={[['cacada', 'Caçada (segundo plano)'], ['rapida', 'Busca rápida']]} value={mode} onChange={setMode} />
        </span>
      </div>
      {mode === 'cacada' ? <LinkedInHunt demo={demo} onSaved={onSaved} /> : <>
      <form onSubmit={search} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 12, alignItems: 'end' }}>
        <div style={{ minWidth: 0 }}>
          <label style={label} htmlFor="li-terms">Cargo ou oferta (separe por vírgula)</label>
          <div style={{ position: 'relative' }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--ink-4)' }} />
            <input id="li-terms" value={terms} onChange={e => setTerms(e.target.value)} placeholder="mentora de carreira, consultor financeiro, mentor de vendas" style={{ ...input, paddingLeft: 30 }} />
          </div>
        </div>
        <div>
          <label style={label} htmlFor="li-city">Cidade (opcional)</label>
          <input id="li-city" value={city} onChange={e => setCity(e.target.value)} placeholder="São Paulo" style={input} />
        </div>
        <div>
          <span style={label}>Perfis</span>
          <Segmented label="Quantos perfis buscar" size="sm" accent={LI} options={[['30', '30'], ['60', '60'], ['100', '100']]} value={limit} onChange={setLimit} />
        </div>
        <button type="submit" disabled={terms.trim().length < 3 || !!busy || status === null} style={{ ...btn(LI), justifyContent: 'center', opacity: (terms.trim().length < 3 || busy || status === null) ? 0.55 : 1 }}>
          {busy === 'buscar' ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />} {busy === 'buscar' ? 'Buscando (até 3 min)…' : 'Buscar no LinkedIn'}
        </button>
      </form>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5, color: 'var(--ink-2)', marginTop: 10 }}>
        <input type="checkbox" checked={cross} onChange={e => setCross(e.target.checked)} /> Procurar o WhatsApp no Instagram da pessoa (precisa do Instagram conectado; usa 1 busca por pessoa)
      </label>

      {err && <p role="alert" style={{ margin: '12px 0 0', padding: '10px 14px', borderRadius: 10, background: '#EF444418', border: '1px solid #EF444455', color: '#F87171', fontSize: 13 }}>{err}</p>}
      {notice && <p style={{ margin: '12px 0 0', padding: '10px 14px', borderRadius: 10, background: '#10B98118', border: '1px solid #10B98155', color: '#34D399', fontSize: 13 }}>{notice}</p>}

      {leads.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <h3 className="rf-section-title" style={{ margin: 0 }}>Perfis encontrados</h3>
            <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>{leads.length} perfil(s) · {chosen.length} selecionado(s)</span>
            <button type="button" onClick={save} disabled={!chosen.length || !!busy} style={{ ...btn('#FF6B35'), marginLeft: 'auto', opacity: (!chosen.length || busy) ? 0.55 : 1 }}>
              {busy === 'salvar' ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} Salvar em Meus leads
            </button>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
              <thead>
                <tr style={{ textAlign: 'left', color: 'var(--ink-4)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '.04em' }}>
                  <th style={{ padding: 6 }}><span className="sr-only">Selecionar</span></th><th style={{ padding: 6 }}>Pessoa</th><th style={{ padding: 6 }}>Seguidores</th><th style={{ padding: 6 }}>Nota</th><th style={{ padding: 6 }}>Contato</th>
                </tr>
              </thead>
              <tbody>
                {leads.map(l => {
                  const on = sel.has(l.key), off = blocked(l), p = l.liProfile || {}
                  return (
                    <tr key={l.key} style={{ borderTop: '1px solid var(--border)', opacity: off ? 0.5 : 1 }}>
                      <td style={{ padding: 6 }}>
                        <button type="button" role="checkbox" aria-checked={on} aria-label={`Selecionar ${l.name}`} disabled={off}
                          onClick={() => setSel(s => { const n = new Set(s); if (n.has(l.key)) n.delete(l.key); else n.add(l.key); return n })}
                          style={{ background: 'none', border: 'none', cursor: off ? 'default' : 'pointer', color: on ? LI : 'var(--ink-4)', padding: 0 }}>
                          {on ? <CheckSquare size={16} /> : <Square size={16} />}
                        </button>
                      </td>
                      <td style={{ padding: 6, maxWidth: 380 }}>
                        <a href={l.linkedin} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--ink-1)', fontWeight: 700, textDecoration: 'none' }}>{l.name}</a>
                        {l.city && <span style={{ color: 'var(--ink-3)' }}> · {l.city}</span>}
                        {l.inCrm && <span style={{ ...chip('#38BDF8'), marginLeft: 6 }}>já no CRM</span>}
                        {off && <span style={{ ...chip('#EF4444'), marginLeft: 6 }}>excluído</span>}
                        {p.headline && <div style={{ color: 'var(--ink-4)', fontSize: 11.5, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={p.headline}>{p.headline}</div>}
                      </td>
                      <td style={{ padding: 6, fontVariantNumeric: 'tabular-nums' }}>{fmtN(p.followers)}</td>
                      <td style={{ padding: 6 }} title={(l.icpReasons || []).join(' · ')}><span style={chip(TIER_COLORS[l.tier] || '#94A3B8')}>Tier {l.tier} · {l.icpScore}</span></td>
                      <td style={{ padding: 6 }}>
                        <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                          {l.phone ? <span title={l.phone} style={chip('#25D366')}><Phone size={10} /> {p.phoneVia === 'instagram' ? 'via Instagram' : 'WhatsApp'}</span> : <span style={chip('#94A3B8')}>sem telefone</span>}
                          {l.instagram && <a href={l.instagram} target="_blank" rel="noopener noreferrer" aria-label="Instagram" style={{ color: '#E1306C' }}><Instagram size={13} /></a>}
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
      <p style={{ margin: '10px 0 0', fontSize: 11.5, color: 'var(--ink-4)', lineHeight: 1.5 }}>
        Só usa o que aparece publicamente na busca (nome, cargo, cidade). Nada de entrar no LinkedIn com conta. O LinkedIn raramente mostra telefone; por isso o WhatsApp vem do Instagram ou do site da pessoa.
        Para juntar muitos leads de uma vez, use a Caçada.
      </p>
      </>}
    </div>
  )
}

export default LinkedInSearch
