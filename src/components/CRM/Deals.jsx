// CRM 3.1 — negócios do cliente na ficha: o principal (o próprio card) + adicionais
// (recompra, outro produto, upsell). Cada adicional anda no funil sozinho.
import React, { useState } from 'react'
import { Plus, Trash2, Briefcase, Repeat, Loader2 } from 'lucide-react'
import { closeStatus, lossLabel } from '@lib/crmCore'

const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
const input = { width: '100%', boxSizing: 'border-box', padding: '7px 10px', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12.5, outline: 'none', color: 'var(--ink-1)', background: 'var(--bg)', fontFamily: 'inherit' }
const btn = (bg, color = '#fff') => ({ background: bg, color, border: bg === 'transparent' ? '1px solid var(--border)' : 'none', borderRadius: 8, padding: '6px 10px', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 5 })
const stageOf = (stages, key) => stages.find(s => s.key === key) || stages[0] || { key, label: key, color: '#94A3B8', kind: 'open' }
const firstOpen = (stages) => (stages.find(s => (s.kind || 'open') === 'open') || stages[0] || { key: 'lead' }).key

// Sugestão de nome: cliente que já comprou → recompra/renovação; senão, novo produto.
export function suggestTitle(principalKind, products = [], count = 0) {
  if (principalKind === 'won') return count ? `Recompra ${count + 1}` : 'Recompra'
  return products[0]?.name ? `${products[0].name}` : 'Novo negócio'
}

export function DealsPanel({ contact, deals = [], stages = [], products = [], onCreate, onMove, onPatch, onDelete, demo = false }) {
  const principal = stageOf(stages, contact.stage)
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [editVal, setEditVal] = useState(null)
  const open = deals.filter(d => !['won', 'lost'].includes(stageOf(stages, d.stage).kind))
  const total = deals.reduce((a, d) => a + (Number(d.value) || 0), 0)

  const startNew = () => {
    const p = products.find(x => x.price) || null
    setErr('')
    setForm({ title: suggestTitle(principal.kind, products, deals.length), value: p?.price ? String(p.price) : '', stage: firstOpen(stages), expected_close: '', product: p?.name || '' })
  }
  const save = async () => {
    if (!form.title.trim() || busy) return
    setBusy(true); setErr('')
    const e = await onCreate({ client_id: contact.id, title: form.title.trim(), value: Number(String(form.value).replace(/\./g, '').replace(',', '.')) || 0, stage: form.stage, expected_close: form.expected_close || null, product: form.product || null })
    setBusy(false)
    if (e) setErr(e); else setForm(null)
  }

  return (
    <section aria-label="Negócios do cliente" style={{ margin: '10px 0 14px', padding: '10px 12px', borderRadius: 10, border: '1px solid var(--border)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
        <Briefcase size={13} color="var(--ink-3)" />
        <b style={{ fontSize: 12.5, color: 'var(--ink-1)', flex: 1 }}>Negócios ({1 + deals.length})</b>
        {deals.length > 0 && <span style={{ fontSize: 11, color: 'var(--ink-3)' }}>adicionais: {brl(total)}</span>}
        {!form && !demo && <button type="button" onClick={startNew} style={btn('#7C3AED')}><Plus size={12} /> Novo negócio</button>}
      </div>

      <Row label={<><span style={{ fontSize: 10, fontWeight: 800, color: '#A78BFA', background: '#7C3AED22', borderRadius: 4, padding: '1px 5px', marginRight: 6 }}>PRINCIPAL</span>este card</>}
        stage={principal} value={contact.won_value ?? contact.value} />

      {deals.map(d => {
        const st = stageOf(stages, d.stage)
        const status = st.kind === 'open' ? closeStatus(d.expected_close) : null
        return (
          <div key={d.id} style={{ padding: '7px 0', borderTop: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink-1)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={d.product || d.title}>{d.title}</span>
              {editVal === d.id ? (
                <input autoFocus defaultValue={d.value || ''} aria-label={`Valor de ${d.title}`} inputMode="decimal" style={{ ...input, width: 90, padding: '3px 6px' }}
                  onBlur={e => { setEditVal(null); const v = Number(String(e.target.value).replace(/\./g, '').replace(',', '.')) || 0; if (v !== Number(d.value)) onPatch(d.id, { value: v }) }}
                  onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setEditVal(null) }} />
              ) : (
                <button type="button" onClick={() => setEditVal(d.id)} title="Editar valor" style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 700, color: 'var(--ink-1)', fontFamily: 'inherit', padding: 0 }}>
                  {brl(d.won_value ?? d.value)}
                </button>
              )}
              <button type="button" aria-label={`Excluir ${d.title}`} onClick={() => { if (window.confirm(`Excluir o negócio "${d.title}"? O histórico fica registrado.`)) onDelete(d.id) }}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#F87171', padding: 2, display: 'flex' }}><Trash2 size={13} /></button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
              <select value={d.stage} aria-label={`Etapa de ${d.title}`} onChange={e => onMove(d.id, e.target.value)}
                style={{ ...input, width: 'auto', padding: '3px 6px', fontSize: 11.5, color: st.color, borderColor: st.color + '66' }}>
                {stages.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
              {status && <span style={{ fontSize: 11, fontWeight: 700, color: status.tone === 'late' ? '#EF4444' : status.tone === 'soon' ? '#EAB308' : 'var(--ink-3)' }}>{status.text}</span>}
              {st.kind === 'lost' && d.lost_reason && <span style={{ fontSize: 11, color: '#F87171' }}>{lossLabel(d.lost_reason)}</span>}
            </div>
          </div>
        )
      })}

      {principal.kind === 'won' && open.length === 0 && !form && !demo && (
        <button type="button" onClick={startNew} style={{ ...btn('transparent', '#22C55E'), width: '100%', justifyContent: 'center', marginTop: 8, borderColor: '#22C55E55' }}>
          <Repeat size={12} /> Já é cliente — abrir recompra / upsell
        </button>
      )}

      {form && (
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 8, marginTop: 6, display: 'grid', gap: 6 }}>
          <input value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} placeholder="Nome do negócio (ex.: Renovação 2027)" aria-label="Nome do negócio" style={input} />
          {products.length > 0 && (
            <select aria-label="Produto" value={form.product} style={input}
              onChange={e => { const p = products.find(x => x.name === e.target.value); setForm(f => ({ ...f, product: e.target.value, ...(p ? { title: f.title === suggestTitle(principal.kind, products, deals.length) || !f.title ? p.name : f.title, value: p.price ? String(p.price) : f.value } : {}) })) }}>
              <option value="">Sem produto</option>
              {products.map(p => <option key={p.id || p.name} value={p.name}>{p.name}{p.price ? ` · ${brl(p.price)}` : ''}</option>)}
            </select>
          )}
          <div style={{ display: 'flex', gap: 6 }}>
            <input value={form.value} onChange={e => setForm(f => ({ ...f, value: e.target.value }))} placeholder="Valor (R$)" aria-label="Valor do negócio" inputMode="decimal" style={input} />
            <select value={form.stage} onChange={e => setForm(f => ({ ...f, stage: e.target.value }))} aria-label="Etapa do negócio" style={input}>
              {stages.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </div>
          <label style={{ fontSize: 11, color: 'var(--ink-3)' }}>Previsão de fechamento
            <input type="date" value={form.expected_close} onChange={e => setForm(f => ({ ...f, expected_close: e.target.value }))} aria-label="Previsão de fechamento" style={{ ...input, marginTop: 3 }} />
          </label>
          {err && <p role="alert" style={{ margin: 0, fontSize: 12, color: '#F87171' }}>{err}</p>}
          <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
            <button type="button" onClick={() => setForm(null)} style={btn('transparent', 'var(--ink-3)')}>Cancelar</button>
            <button type="button" onClick={save} disabled={busy || !form.title.trim()} style={{ ...btn('#7C3AED'), opacity: busy || !form.title.trim() ? 0.55 : 1 }}>
              {busy ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />} Criar negócio
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

function Row({ label, stage, value }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--ink-3)', paddingBottom: 6 }}>
      <span style={{ flex: 1 }}>{label}</span>
      <span style={{ color: stage.color, fontWeight: 700, fontSize: 11.5 }}>{stage.label}</span>
      <b style={{ color: 'var(--ink-1)' }}>{brl(value)}</b>
    </div>
  )
}
