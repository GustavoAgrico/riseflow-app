// Prospecção → LinkedIn → Caçada (segundo plano).
// Diga o nicho e quantos leads quer: o servidor monta as variações de cargo, continua de onde a
// última caçada parou (não repete gente já salva), procura o WhatsApp no Instagram da pessoa e
// salva cada lote em "Meus leads". Pode fechar a tela. Grátis (crédito mensal do Brave Search).
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Crosshair, Loader2, Square as StopIcon, Play, Phone, Instagram, Pause } from 'lucide-react'
import api from '@services/api'
import { Segmented } from '@components/motion'
import { TIER_COLORS } from '@lib/icp'

const LI = '#0A66C2'
const input = { width: '100%', boxSizing: 'border-box', padding: '9px 12px', border: '1px solid var(--border)', borderRadius: 10, fontSize: 13, outline: 'none', color: 'var(--ink-1)', background: 'var(--card)', fontFamily: 'inherit' }
const label = { display: 'block', fontSize: 11, color: 'var(--ink-3)', marginBottom: 5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em' }
const btn = (bg, color = '#fff') => ({ background: bg, color, border: 'none', borderRadius: 10, padding: '9px 14px', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 7 })
const chip = (color) => ({ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700, color, background: color + '1A', borderRadius: 999, padding: '2px 9px', whiteSpace: 'nowrap' })
const fmtN = (n) => (n == null ? '—' : n >= 1e4 ? `${Math.round(n / 1e3)} mil` : Number(n).toLocaleString('pt-BR'))
const errText = (e, fb) => e?.response?.data?.error || e?.message || fb
const time = (d) => (d ? new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '')
const list = (t) => String(t || '').split(/[,;\n]/).map(s => s.trim()).filter(s => s.length >= 3)
const ACTIVE = ['rodando', 'pausado']
const STATUS = { rodando: ['Caçando', '#10B981'], pausado: ['Pausada (limite da Meta)', '#F59E0B'], concluido: ['Concluída', '#38BDF8'], cancelado: ['Parada', '#94A3B8'], erro: ['Erro', '#EF4444'] }
const WHY = { ja_salvos: 'já estavam salvos', sem_oferta: 'não citam a oferta', fora_do_brasil: 'fora do Brasil', empresa: 'páginas de empresa', funcionario: 'funcionários (vendedor, analista…)', homonimos: 'Instagram de homônimo', fora_do_filtro: 'fora do filtro', no_crm: 'já no CRM', excluido: 'na lista de exclusão' }
const ONLY_OPTS = [['bons', 'Tier A e B'], ['whatsapp', 'Só com WhatsApp'], ['todos', 'Todos']]

const DEMO_JOB = {
  id: 'demo', status: 'rodando', label: 'LinkedIn · caçada mentor de vendas, mentora de vendas…', target: 100, only: 'bons', onlyLabel: 'Tier A e B',
  terms: ['mentor de vendas', 'mentora de vendas', 'mentoria de vendas', 'consultor de vendas', 'consultora de vendas', 'especialista em vendas'],
  searches: 64, maxSearches: 800, pauses: 0, notes: [],
  stats: { perfis: 412, ja_salvos: 18, sem_oferta: 96, funcionario: 71, cruzados_instagram: 40, whatsapp_instagram: 17, homonimos: 33, fora_do_filtro: 150, no_crm: 2, excluido: 0, salvos: 23 },
  saved: { added: 23, updated: 0 },
  found: [
    { key: 'li:ana', name: 'Ana Mentora', headline: 'Mentora de Vendas B2B', city: 'São Paulo', tier: 'A', score: 85, phone: true, instagram: 'ana.vendas', igFollowers: 52000, linkedin: 'https://www.linkedin.com/in/ana' },
    { key: 'li:bruno', name: 'Bruno Lima', headline: 'Consultor de vendas para PMEs', city: 'Curitiba', tier: 'B', score: 50, phone: false, instagram: 'brunolima', igFollowers: 8000, linkedin: 'https://www.linkedin.com/in/bruno' },
  ],
}

export function LinkedInHunt({ demo = false, onSaved }) {
  const [job, setJob] = useState(demo ? DEMO_JOB : null)
  const [usage, setUsage] = useState(demo ? { left: 736, limit: 900 } : null)
  const [niche, setNiche] = useState('')
  const [terms, setTerms] = useState('')
  const [city, setCity] = useState('')
  const [target, setTarget] = useState('50')
  const [only, setOnly] = useState('bons')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const lastSaved = useRef(0)

  const load = useCallback(async () => {
    if (demo) return
    try {
      const { data } = await api.get('/prospecting/linkedin/hunt')
      setJob(data.job); setUsage(data.usage || null)
      const added = data.job?.saved?.added || 0
      if (added > lastSaved.current) { lastSaved.current = added; onSaved?.() }
    } catch (e) { setErr(errText(e, 'Erro ao carregar a caçada.')) }
  }, [demo, onSaved])

  useEffect(() => { load() }, [load])
  useEffect(() => {
    if (demo || !job || !ACTIVE.includes(job.status)) return undefined
    const t = setInterval(load, 5000)
    return () => clearInterval(t)
  }, [demo, job, load])

  const start = async (e) => {
    e?.preventDefault()
    setErr('')
    if (!list(niche).length && !list(terms).length) { setErr('Diga o nicho (ex.: vendas, finanças) ou os cargos exatos.'); return }
    if (demo) { setJob({ ...DEMO_JOB, status: 'rodando' }); return }
    setBusy(true)
    try {
      lastSaved.current = 0
      const { data } = await api.post('/prospecting/linkedin/hunt', { niche: list(niche), terms: list(terms), city, target: Number(target), only })
      setJob(data.job)
    } catch (e2) { setErr(errText(e2, 'Erro ao começar a caçada.')) } finally { setBusy(false) }
  }

  const stop = async () => {
    if (demo) { setJob(j => ({ ...j, status: 'cancelado' })); return }
    try { const { data } = await api.delete('/prospecting/linkedin/hunt'); setJob(data.job) } catch (e) { setErr(errText(e, 'Erro ao parar.')) }
  }

  const running = job && ACTIVE.includes(job.status)
  const st = job ? STATUS[job.status] || [job.status, '#94A3B8'] : null
  const saved = job?.stats?.salvos || 0
  const pct = job ? Math.min(100, Math.round((saved / Math.max(1, job.target)) * 100)) : 0

  return (
    <div>
      {!running && (
        <form onSubmit={start}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 12 }}>
            <div>
              <label style={label} htmlFor="hunt-niche">Nicho (separe por vírgula)</label>
              <input id="hunt-niche" value={niche} onChange={e => setNiche(e.target.value)} placeholder="vendas, finanças, carreira" style={input} />
            </div>
            <div>
              <label style={label} htmlFor="hunt-terms">Cargos exatos (opcional)</label>
              <input id="hunt-terms" value={terms} onChange={e => setTerms(e.target.value)} placeholder="mentora de negócios, coach de liderança" style={input} />
            </div>
            <div>
              <label style={label} htmlFor="hunt-city">Cidade (opcional)</label>
              <input id="hunt-city" value={city} onChange={e => setCity(e.target.value)} placeholder="São Paulo" style={input} />
            </div>
          </div>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginTop: 12 }}>
            <span style={label}>Leads</span>
            <Segmented label="Quantos leads salvar" size="sm" accent={LI} options={[['25', '25'], ['50', '50'], ['100', '100'], ['200', '200']]} value={target} onChange={setTarget} />
            <span style={label}>Salvar</span>
            <Segmented label="Quais leads salvar" size="sm" accent={LI} options={ONLY_OPTS} value={only} onChange={setOnly} />
            <button type="submit" disabled={busy} style={{ ...btn(LI), marginLeft: 'auto', opacity: busy ? 0.55 : 1 }}>
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />} Começar caçada
            </button>
          </div>
          <p style={{ margin: '10px 0 0', fontSize: 11.5, color: 'var(--ink-4)', lineHeight: 1.5 }}>
            Roda no servidor (pode fechar a tela) e salva cada lote em “Meus leads”. Do nicho, monta os cargos que as pessoas usam (mentor, mentora, mentoria, consultor, especialista).
            Continua de onde a última caçada parou, pula quem já está salvo e funcionários, e procura o WhatsApp no Instagram da pessoa.
            Grátis{usage ? `: ${usage.left} buscas restantes no mês` : ''}. “Tier A e B” gasta até 15 buscas por lead e “Só com WhatsApp” até 20; “Todos” gasta bem menos, mas inclui perfis sem contato.
          </p>
        </form>
      )}

      {err && <p role="alert" style={{ margin: '12px 0 0', padding: '10px 14px', borderRadius: 10, background: '#EF444418', border: '1px solid #EF444455', color: '#F87171', fontSize: 13 }}>{err}</p>}

      {job && (
        <div style={{ marginTop: 14, background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 12, padding: 14 }} aria-label="Andamento da caçada">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Crosshair size={15} color={LI} />
            <b style={{ fontSize: 13 }}>{job.label}</b>
            <span style={chip(st[1])}>{job.status === 'pausado' ? <Pause size={10} /> : null}{st[0]}{job.status === 'pausado' && job.pauseUntil ? ` · volta ${time(job.pauseUntil)}` : ''}</span>
            {job.status === 'rodando' && job.igPauseUntil && (
              <span style={chip('#F59E0B')} title="A Meta limitou as consultas ao Instagram; a caçada segue lendo o LinkedIn e procura o WhatsApp dessas pessoas quando liberar.">
                Instagram em espera até {time(job.igPauseUntil)}{job.igQueue ? ` · ${job.igQueue} na fila` : ''}
              </span>
            )}
            {running && <button type="button" onClick={stop} style={{ ...btn('#94A3B822', 'var(--ink-2)'), marginLeft: 'auto', padding: '6px 12px', fontSize: 12 }}><StopIcon size={12} /> Parar</button>}
          </div>
          <div style={{ marginTop: 10, height: 8, borderRadius: 99, background: 'var(--border)', overflow: 'hidden' }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Leads salvos">
            <div style={{ width: `${pct}%`, height: '100%', background: LI, transition: 'width .4s' }} />
          </div>
          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 8, fontSize: 12.5, color: 'var(--ink-3)' }}>
            <span><b style={{ color: 'var(--ink-1)' }}>{saved}</b> de {job.target} salvos em Meus leads</span>
            <span>{(job.found || []).filter(f => f.phone).length} com WhatsApp</span>
            <span>{job.stats?.perfis || 0} perfis lidos</span>
            <span>{job.searches || 0} de {job.maxSearches} buscas</span>
            {job.onlyLabel && <span>filtro: {job.onlyLabel}</span>}
          </div>
          {(job.terms || []).length > 0 && <div style={{ marginTop: 6, fontSize: 11.5, color: 'var(--ink-4)' }}>Cargos: {job.terms.join(' · ')}</div>}
          {job.stats && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
              {Object.entries(WHY).filter(([k]) => job.stats[k]).map(([k, t]) => <span key={k} style={chip('#94A3B8')}>{job.stats[k]} {t}</span>)}
            </div>
          )}
          {(job.notes || []).length > 0 && <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 12, color: 'var(--ink-3)' }}>{job.notes.slice(-5).map((n, i) => <li key={i}>{n}</li>)}</ul>}
          {job.error && <p role="alert" style={{ margin: '8px 0 0', fontSize: 12.5, color: '#F87171' }}>{job.error}</p>}
          {(job.found || []).length > 0 && (
            <div style={{ display: 'grid', gap: 6, marginTop: 12, maxHeight: 320, overflowY: 'auto' }}>
              {[...job.found].reverse().map(f => (
                <div key={f.key} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12.5, padding: '6px 8px', border: '1px solid var(--border)', borderRadius: 10 }}>
                  <a href={f.linkedin} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--ink-1)', fontWeight: 700, textDecoration: 'none' }}>{f.name}</a>
                  {f.city && <span style={{ color: 'var(--ink-3)' }}>{f.city}</span>}
                  <span style={chip(TIER_COLORS[f.tier] || '#94A3B8')}>Tier {f.tier}</span>
                  {f.phone && <span style={chip('#25D366')}><Phone size={10} /> WhatsApp</span>}
                  {f.instagram && <a href={`https://www.instagram.com/${f.instagram}/`} target="_blank" rel="noopener noreferrer" style={{ ...chip('#E1306C'), textDecoration: 'none' }}><Instagram size={10} /> {fmtN(f.igFollowers)}</a>}
                  {f.headline && <span style={{ marginLeft: 'auto', color: 'var(--ink-4)', fontSize: 11.5, maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={f.headline}>{f.headline}</span>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default LinkedInHunt
