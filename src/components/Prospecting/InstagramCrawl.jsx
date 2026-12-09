// Prospecção → Instagram → Varredura grátis.
// Parte de @perfis de referência e hashtags do nicho, lê cada perfil pela API oficial da Meta,
// filtra pelas regras e segue as @menções das legendas. Roda no servidor em segundo plano e
// salva os aprovados direto em "Meus leads". Custo zero (só o limite de consultas da Meta).
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Radar, Loader2, Square as StopIcon, Play, Phone, Crown, Pause } from 'lucide-react'
import api from '@services/api'
import { Segmented } from '@components/motion'

const IG = '#E1306C'
const input = { width: '100%', boxSizing: 'border-box', padding: '9px 12px', border: '1px solid var(--border)', borderRadius: 10, fontSize: 13, outline: 'none', color: 'var(--ink-1)', background: 'var(--card)', fontFamily: 'inherit' }
const label = { display: 'block', fontSize: 11, color: 'var(--ink-3)', marginBottom: 5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em' }
const btn = (bg, color = '#fff') => ({ background: bg, color, border: 'none', borderRadius: 10, padding: '9px 14px', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 7 })
const chip = (color) => ({ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700, color, background: color + '1A', borderRadius: 999, padding: '2px 9px', whiteSpace: 'nowrap' })
const fmtN = (n) => (n == null ? '—' : n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} mi` : n >= 1e4 ? `${Math.round(n / 1e3)} mil` : Number(n).toLocaleString('pt-BR'))
const errText = (e, fb) => e?.response?.data?.error || e?.message || fb
const time = (d) => (d ? new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '')
const ACTIVE = ['rodando', 'pausado']
const STATUS = { rodando: ['Rodando', '#10B981'], pausado: ['Pausada (limite da Meta)', '#F59E0B'], concluido: ['Concluída', '#38BDF8'], cancelado: ['Parada', '#94A3B8'], erro: ['Erro', '#EF4444'] }
const WHY = { nao_comercial: 'não é conta comercial', seguidores_fora: 'fora da faixa de seguidores', parado: 'sem post recente', sem_oferta: 'não cita a oferta na bio', sem_whatsapp: 'sem WhatsApp', no_crm: 'já no CRM', excluido: 'na lista de exclusão' }
const VIA = { bio: 'bio', link: 'link da bio', pagina: 'página do link' }
const words = (t) => [...new Set(String(t || '').split(/[\s,;]+/).map(s => (s.match(/instagram\.com\/([A-Za-z0-9._]+)/i)?.[1] || s).replace(/^[@#]+/, '').replace(/\/+$/, '').toLowerCase()).filter(Boolean))]

const DEMO_JOB = {
  id: 'demo', status: 'rodando', label: 'Instagram · varredura @mentor.exemplo', target: 50, maxLookups: 400, lookups: 132, queued: 214, pauses: 0,
  stats: { lidos: 120, nao_comercial: 12, seguidores_fora: 61, parado: 7, sem_oferta: 25, sem_whatsapp: 14, no_crm: 1, excluido: 0, qualificados: 12, ouro: 4 },
  saved: { added: 12, updated: 0 }, notes: [],
  qualified: [
    { username: 'mentora.exemplo', name: 'Ana Mentora', followers: 84000, gold: true, phone: '+5511900000000', whatsappVia: 'pagina', offer: 'mentoria', foundVia: '@mentor.exemplo' },
    { username: 'consultor.vendas', name: 'Carlos Vendas', followers: 23000, gold: false, phone: '+5521900000000', whatsappVia: 'bio', offer: 'consultoria', foundVia: '#mentoriadevendas' },
  ],
}

export function InstagramCrawl({ demo = false, onSaved }) {
  const [job, setJob] = useState(demo ? DEMO_JOB : null)
  const [seeds, setSeeds] = useState('')
  const [tags, setTags] = useState('')
  const [target, setTarget] = useState('50')
  const [minF, setMinF] = useState('10000')
  const [maxF, setMaxF] = useState('500000')
  const [offer, setOffer] = useState('mentoria, mentor, mentora, curso, consultoria, consultor, método, imersão, treinamento, formação, masterclass')
  const [needWa, setNeedWa] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const lastSaved = useRef(0)

  const load = useCallback(async () => {
    if (demo) return
    try {
      const { data } = await api.get('/prospecting/instagram/crawl')
      setJob(data.job)
      const added = data.job?.saved?.added || 0
      if (added > lastSaved.current) { lastSaved.current = added; onSaved?.() }
    } catch (e) { setErr(errText(e, 'Erro ao carregar a varredura.')) }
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
    const s = words(seeds), h = words(tags)
    if (!s.length && !h.length) { setErr('Coloque pelo menos um @perfil de referência ou uma hashtag.'); return }
    if (demo) { setJob({ ...DEMO_JOB, status: 'rodando' }); return }
    setBusy(true)
    try {
      lastSaved.current = 0
      const { data } = await api.post('/prospecting/instagram/crawl', {
        seeds: s, hashtags: h, target: Number(target),
        rules: { minFollowers: Number(minF) || 0, maxFollowers: Number(maxF) || 0, offer, requireWhatsapp: needWa },
      })
      setJob(data.job)
    } catch (e2) { setErr(errText(e2, 'Erro ao começar a varredura.')) } finally { setBusy(false) }
  }

  const stop = async () => {
    if (demo) { setJob(j => ({ ...j, status: 'cancelado' })); return }
    try { const { data } = await api.delete('/prospecting/instagram/crawl'); setJob(data.job) } catch (e) { setErr(errText(e, 'Erro ao parar.')) }
  }

  const running = job && ACTIVE.includes(job.status)
  const st = job ? STATUS[job.status] || [job.status, '#94A3B8'] : null
  const pct = job ? Math.min(100, Math.round(((job.stats?.qualificados || 0) / Math.max(1, job.target)) * 100)) : 0

  return (
    <div>
      {!running && (
        <form onSubmit={start}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: 12 }}>
            <div>
              <label style={label} htmlFor="crawl-seeds">@perfis de referência do nicho</label>
              <textarea id="crawl-seeds" rows={3} value={seeds} onChange={e => setSeeds(e.target.value)} placeholder={'@um.mentor.que.voce.conhece\n@outra.referencia'} style={{ ...input, resize: 'vertical' }} />
            </div>
            <div>
              <label style={label} htmlFor="crawl-tags">Hashtags (opcional, até 10)</label>
              <textarea id="crawl-tags" rows={3} value={tags} onChange={e => setTags(e.target.value)} placeholder="mentoriaempresarial, mentoriadevendas" style={{ ...input, resize: 'vertical' }} />
            </div>
          </div>
          <details style={{ marginTop: 10 }}>
            <summary style={{ cursor: 'pointer', fontSize: 12.5, color: 'var(--ink-2)', fontWeight: 700 }}>Regras do lead (seguidores, oferta, WhatsApp)</summary>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))', gap: 12, marginTop: 10 }}>
              <div><label style={label} htmlFor="crawl-min">Mínimo de seguidores</label><input id="crawl-min" inputMode="numeric" value={minF} onChange={e => setMinF(e.target.value.replace(/\D/g, ''))} style={input} /></div>
              <div><label style={label} htmlFor="crawl-max">Máximo de seguidores</label><input id="crawl-max" inputMode="numeric" value={maxF} onChange={e => setMaxF(e.target.value.replace(/\D/g, ''))} style={input} /></div>
              <div style={{ gridColumn: '1 / -1' }}><label style={label} htmlFor="crawl-offer">A bio precisa citar (separado por vírgula)</label><input id="crawl-offer" value={offer} onChange={e => setOffer(e.target.value)} style={input} /></div>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: 'var(--ink-2)' }}>
                <input type="checkbox" checked={needWa} onChange={e => setNeedWa(e.target.checked)} /> Só com WhatsApp (bio, link ou página do link)
              </label>
            </div>
          </details>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginTop: 12 }}>
            <span style={label}>Leads</span>
            <Segmented label="Quantos leads aprovados" size="sm" accent={IG} options={[['25', '25'], ['50', '50'], ['100', '100']]} value={target} onChange={setTarget} />
            <button type="submit" disabled={busy} style={{ ...btn(IG), marginLeft: 'auto', opacity: busy ? 0.55 : 1 }}>
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />} Começar varredura
            </button>
          </div>
          <p style={{ margin: '10px 0 0', fontSize: 11.5, color: 'var(--ink-4)', lineHeight: 1.5 }}>
            Grátis: usa só a API oficial da Meta com a sua conta conectada. Roda no servidor (pode fechar a tela) e salva cada aprovado em “Meus leads”.
            Comece com perfis grandes do seu nicho: as pessoas que eles citam nos posts viram os próximos da fila. Se a Meta avisar limite, a varredura pausa e volta sozinha.
          </p>
        </form>
      )}

      {err && <p role="alert" style={{ margin: '12px 0 0', padding: '10px 14px', borderRadius: 10, background: '#EF444418', border: '1px solid #EF444455', color: '#F87171', fontSize: 13 }}>{err}</p>}

      {job && (
        <div style={{ marginTop: 14, background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 12, padding: 14 }} aria-label="Andamento da varredura">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Radar size={15} color={IG} />
            <b style={{ fontSize: 13 }}>{job.label}</b>
            <span style={chip(st[1])}>{job.status === 'pausado' ? <Pause size={10} /> : null}{st[0]}{job.status === 'pausado' && job.pauseUntil ? ` · volta ${time(job.pauseUntil)}` : ''}</span>
            {running && <button type="button" onClick={stop} style={{ ...btn('#94A3B822', 'var(--ink-2)'), marginLeft: 'auto', padding: '6px 12px', fontSize: 12 }}><StopIcon size={12} /> Parar</button>}
          </div>
          <div style={{ marginTop: 10, height: 8, borderRadius: 99, background: 'var(--border)', overflow: 'hidden' }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Leads aprovados">
            <div style={{ width: `${pct}%`, height: '100%', background: IG, transition: 'width .4s' }} />
          </div>
          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 8, fontSize: 12.5, color: 'var(--ink-3)' }}>
            <span><b style={{ color: 'var(--ink-1)' }}>{job.stats?.qualificados || 0}</b> de {job.target} aprovados</span>
            <span><b style={{ color: 'var(--ink-1)' }}>{job.stats?.ouro || 0}</b> ouro</span>
            <span>{job.lookups} perfis lidos · {job.queued} na fila</span>
            <span>{job.saved?.added || 0} salvos em Meus leads</span>
          </div>
          {job.stats && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
              {Object.entries(WHY).filter(([k]) => job.stats[k]).map(([k, t]) => <span key={k} style={chip('#94A3B8')}>{job.stats[k]} {t}</span>)}
            </div>
          )}
          {(job.notes || []).length > 0 && <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 12, color: 'var(--ink-3)' }}>{job.notes.slice(-5).map((n, i) => <li key={i}>{n}</li>)}</ul>}
          {job.error && <p role="alert" style={{ margin: '8px 0 0', fontSize: 12.5, color: '#F87171' }}>{job.error}</p>}
          {(job.qualified || []).length > 0 && (
            <div style={{ display: 'grid', gap: 6, marginTop: 12, maxHeight: 300, overflowY: 'auto' }}>
              {[...job.qualified].reverse().map(q => (
                <div key={q.username} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12.5, padding: '6px 8px', border: '1px solid var(--border)', borderRadius: 10 }}>
                  <a href={`https://www.instagram.com/${q.username}/`} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--ink-1)', fontWeight: 700, textDecoration: 'none' }}>@{q.username}</a>
                  {q.name && <span style={{ color: 'var(--ink-3)' }}>{q.name}</span>}
                  {q.gold && <span style={chip('#F59E0B')}><Crown size={10} /> ouro</span>}
                  <span style={chip(IG)}>{fmtN(q.followers)} seguidores</span>
                  {q.phone && <span style={chip('#25D366')} title={q.phone}><Phone size={10} /> {VIA[q.whatsappVia] || 'WhatsApp'}</span>}
                  <span style={{ marginLeft: 'auto', color: 'var(--ink-4)', fontSize: 11.5 }}>“{q.offer}” · via {q.foundVia}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default InstagramCrawl
