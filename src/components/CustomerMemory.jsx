// "Memória do cliente": o que a IA já sabe deste contato (fatos + perfil) e a última
// análise de conversa (sentimento, intenção, objeções, interesses, próximo passo).
// Usado no painel do Chat e na ficha do CRM. Atualiza sozinho quando o servidor analisa.
import React, { useCallback, useEffect, useState } from 'react'
import { Brain, Loader2, RefreshCw, X, Plus, Trash2, ChevronDown, ChevronUp, Phone, MessageCircle } from 'lucide-react'
import api from '@services/api'
import { socket } from '@services/socket'

const SENT = { positivo: ['Positivo', '#22C55E'], neutro: ['Neutro', '#94A3B8'], negativo: ['Negativo', '#EF4444'] }
const INTENT = { alta: ['Intenção alta', '#FF6B35'], media: ['Intenção média', '#EAB308'], baixa: ['Intenção baixa', '#94A3B8'] }
const chip = (c) => ({ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700, color: c, background: c + '1A', borderRadius: 999, padding: '2px 8px', whiteSpace: 'nowrap' })
const small = { fontSize: 11, color: 'var(--ink-4)', textTransform: 'uppercase', letterSpacing: '.04em', fontWeight: 700, margin: '10px 0 4px' }
const errMsg = e => e?.response?.data?.error || e?.message || 'Erro inesperado'
const when = t => (t ? new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '')
const digits = p => String(p || '').replace(/\D/g, '')

export function CustomerMemory({ phone, name, demo = false }) {
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [adding, setAdding] = useState('')
  const [history, setHistory] = useState(false)
  const [confirmForget, setConfirmForget] = useState(false)

  const load = useCallback(async () => {
    if (demo || !digits(phone)) { setData({ memory: null, insights: [] }); return }
    try { const { data: d } = await api.get('/memory', { params: { phone } }); setData(d) } catch (e) { setErr(errMsg(e)); setData({ memory: null, insights: [] }) }
  }, [phone, demo])
  useEffect(() => { setData(null); setErr(''); setHistory(false); setConfirmForget(false); load() }, [load])
  useEffect(() => {
    const on = (p) => { if (p?.phone && digits(p.phone).endsWith(digits(phone).slice(-10))) load() }
    socket.on('customer_memory', on)
    return () => socket.off('customer_memory', on)
  }, [phone, load])

  const act = async (key, fn) => { setBusy(key); setErr(''); try { await fn() } catch (e) { setErr(errMsg(e)) } setBusy('') }
  const analyzeNow = () => act('analyze', async () => { await api.post('/memory/analyze', { phone, name }, { timeout: 90000 }); await load() })
  const saveFacts = (facts) => act('facts', async () => { await api.patch('/memory', { phone, facts, profile: data?.memory?.profile ?? null }); await load() })
  const forget = () => act('forget', async () => { await api.delete('/memory', { params: { phone } }); setConfirmForget(false); await load() })

  if (demo) return null
  if (!data) return <div style={{ padding: 12 }}><Loader2 size={16} className="animate-spin" /></div>
  if (data.unavailable) return null // migração ainda não rodada

  const mem = data.memory
  const facts = mem?.facts || []
  const last = data.insights?.[0]
  const older = (data.insights || []).slice(1)

  return (
    <section aria-label="Memória do cliente" style={{ padding: 12, borderRadius: 12, border: '1px solid var(--border)', background: 'var(--surface-1, var(--card))', marginBottom: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
        <Brain size={15} color="#A78BFA" />
        <b style={{ fontSize: 13, color: 'var(--ink-1)', flex: 1 }}>Memória do cliente</b>
        <button type="button" onClick={analyzeNow} disabled={!!busy} title="Ler a conversa e atualizar a memória agora"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, fontWeight: 700, color: '#A78BFA', background: 'none', border: '1px solid #A78BFA55', borderRadius: 8, padding: '4px 8px', cursor: busy ? 'default' : 'pointer', fontFamily: 'inherit' }}>
          {busy === 'analyze' ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} Analisar agora
        </button>
      </div>

      {!mem && !last ? (
        <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--ink-3)', lineHeight: 1.45 }}>
          Ainda não há memória. A IA analisa sozinha quando a conversa fica parada (20 min) e depois de cada ligação — ou toque em "Analisar agora".
        </p>
      ) : (
        <>
          {mem?.profile && <p style={{ margin: '2px 0 6px', fontSize: 13, color: 'var(--ink-1)', lineHeight: 1.45 }}>{mem.profile}</p>}

          {last && (
            <div style={{ padding: 10, borderRadius: 10, background: 'var(--bg)', border: '1px solid var(--border)', margin: '6px 0' }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 6 }}>
                <span style={chip(SENT[last.sentiment]?.[1] || '#94A3B8')}>{SENT[last.sentiment]?.[0] || last.sentiment}</span>
                <span style={chip(INTENT[last.intent]?.[1] || '#94A3B8')}>{INTENT[last.intent]?.[0] || last.intent}</span>
                <span style={{ fontSize: 11, color: 'var(--ink-4)', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  {last.source === 'call' ? <Phone size={10} /> : <MessageCircle size={10} />} {when(last.created_at)}
                </span>
              </div>
              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-2)', lineHeight: 1.45 }}>{last.summary}</p>
              {last.next_step && (
                <p style={{ margin: '8px 0 0', fontSize: 12.5, color: 'var(--ink-1)', padding: '6px 8px', borderRadius: 8, background: '#FF6B3514', borderLeft: '3px solid #FF6B35' }}>
                  <b>Próximo passo:</b> {last.next_step}
                </p>
              )}
              {(last.objections?.length > 0 || last.interests?.length > 0) && (
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 8 }}>
                  {(last.objections || []).map(o => <span key={`o-${o}`} style={chip('#EF4444')} title="Objeção">{o}</span>)}
                  {(last.interests || []).map(i => <span key={`i-${i}`} style={chip('#22C55E')} title="Interesse">{i}</span>)}
                </div>
              )}
            </div>
          )}

          <p style={small}>O que já sabemos</p>
          {facts.length === 0 ? <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-4)' }}>Nenhum fato ainda.</p> : (
            <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 4 }}>
              {facts.map((f, i) => (
                <li key={`${i}-${f}`} style={{ display: 'flex', gap: 6, alignItems: 'flex-start', fontSize: 12.5, color: 'var(--ink-2)', lineHeight: 1.4 }}>
                  <span style={{ color: '#A78BFA', flexShrink: 0 }}>•</span>
                  <span style={{ flex: 1, overflowWrap: 'anywhere' }}>{f}</span>
                  <button type="button" onClick={() => saveFacts(facts.filter((_, j) => j !== i))} disabled={!!busy} aria-label={`Apagar fato: ${f}`}
                    style={{ background: 'none', border: 'none', color: 'var(--ink-4)', cursor: 'pointer', padding: 0, display: 'flex', flexShrink: 0 }}><X size={12} /></button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <form onSubmit={e => { e.preventDefault(); if (adding.trim()) { saveFacts([...facts, adding.trim()]); setAdding('') } }} style={{ display: 'flex', gap: 6, marginTop: 8 }}>
        <input value={adding} onChange={e => setAdding(e.target.value)} maxLength={160} placeholder="Anotar um fato (ex.: decide com o sócio)" aria-label="Novo fato"
          style={{ flex: 1, minWidth: 0, fontSize: 12.5, padding: '6px 9px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--ink-1)', fontFamily: 'inherit' }} />
        <button type="submit" disabled={!adding.trim() || !!busy} aria-label="Adicionar fato"
          style={{ background: '#A78BFA', color: '#fff', border: 'none', borderRadius: 8, padding: '0 9px', cursor: 'pointer', opacity: !adding.trim() || busy ? 0.5 : 1, display: 'flex', alignItems: 'center' }}><Plus size={14} /></button>
      </form>

      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 10, flexWrap: 'wrap' }}>
        {older.length > 0 && (
          <button type="button" onClick={() => setHistory(h => !h)} style={{ background: 'none', border: 'none', color: 'var(--ink-3)', fontSize: 11.5, cursor: 'pointer', padding: 0, display: 'inline-flex', alignItems: 'center', gap: 3, fontFamily: 'inherit' }}>
            {history ? <ChevronUp size={12} /> : <ChevronDown size={12} />} Análises anteriores ({older.length})
          </button>
        )}
        {(mem || last) && (!confirmForget ? (
          <button type="button" onClick={() => setConfirmForget(true)} style={{ marginLeft: 'auto', background: 'none', border: 'none', color: 'var(--ink-4)', fontSize: 11.5, cursor: 'pointer', padding: 0, display: 'inline-flex', alignItems: 'center', gap: 3, fontFamily: 'inherit' }}>
            <Trash2 size={11} /> Esquecer cliente
          </button>
        ) : (
          <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 11.5 }}>
            <span style={{ color: '#F87171' }}>Apagar memória e análises?</span>
            <button type="button" onClick={forget} disabled={!!busy} style={{ background: '#EF4444', color: '#fff', border: 'none', borderRadius: 6, padding: '3px 8px', cursor: 'pointer', fontSize: 11.5, fontFamily: 'inherit' }}>Apagar</button>
            <button type="button" onClick={() => setConfirmForget(false)} style={{ background: 'none', border: '1px solid var(--border)', color: 'var(--ink-3)', borderRadius: 6, padding: '3px 8px', cursor: 'pointer', fontSize: 11.5, fontFamily: 'inherit' }}>Cancelar</button>
          </span>
        ))}
      </div>
      {history && (
        <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
          {older.map(i => (
            <div key={i.id} style={{ fontSize: 12, color: 'var(--ink-3)', lineHeight: 1.4, paddingLeft: 8, borderLeft: `2px solid ${INTENT[i.intent]?.[1] || '#94A3B8'}` }}>
              <span style={{ fontSize: 11, color: 'var(--ink-4)' }}>{when(i.created_at)} · {SENT[i.sentiment]?.[0]} · {INTENT[i.intent]?.[0]}</span><br />{i.summary}
            </div>
          ))}
        </div>
      )}
      {err && <p role="alert" style={{ margin: '8px 0 0', fontSize: 12, color: '#F87171' }}>{err}</p>}
    </section>
  )
}

export default CustomerMemory
