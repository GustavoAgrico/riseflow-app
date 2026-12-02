// Editor de etapas do funil + modelos por nicho (CRM 3.4).
// Salvar passa pelo servidor (rf_apply_pipeline): contatos e negócios das etapas
// removidas vão para onde o usuário escolher, sem perder datas de ganho/perda,
// histórico ou gatilhos. Sem a migração, cai no salvamento antigo quando é seguro.
import React, { useEffect, useMemo, useState } from 'react'
import { X, Plus, Trash2, ChevronUp, ChevronDown, ArrowRight, Sparkles, AlertTriangle } from 'lucide-react'
import api from '@services/api'
import { supabase } from '@/lib/supabase'
import { saveStages, newStageKey } from '@hooks/useStages'
import { NICHE_TEMPLATES, templateStages, suggestTemplate, autoMap, mapWarnings } from '@lib/pipelineTemplates'

const C = { bg: 'var(--bg)', card: 'var(--card)', bd: 'var(--border)', tx: 'var(--ink-1)', mut: 'var(--ink-3)', faint: 'var(--ink-4)', pur: '#7C3AED' }
const input = { width: '100%', boxSizing: 'border-box', padding: '7px 10px', border: `1px solid ${C.bd}`, borderRadius: 8, fontSize: 13, outline: 'none', color: C.tx, background: C.card, fontFamily: 'inherit' }
const btn = (bg, color = '#fff') => ({ background: bg, color, border: bg === 'transparent' ? `1px solid ${C.bd}` : 'none', borderRadius: 8, padding: '8px 14px', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 6 })
const KIND_OPT = [['open', 'Aberta'], ['won', 'Ganho'], ['lost', 'Perdido']]
const errOf = (e) => e?.response?.data?.error || e?.message || 'Erro ao salvar.'

export function StageEditor({ stages, counts = {}, ownerUserId, isDemoMode, onClose, onSaved }) {
  const [tab, setTab] = useState('edit')
  const [list, setList] = useState(() => stages.map(s => ({ ...s })))
  const [picked, setPicked] = useState(null)       // id do modelo aplicado na lista
  const [overrides, setOverrides] = useState({})   // etapa antiga → escolha manual
  const [niche, setNiche] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    if (isDemoMode || !ownerUserId) return
    supabase.from('niche_config').select('niche').eq('user_id', ownerUserId).maybeSingle()
      .then(({ data }) => setNiche(data?.niche || ''), () => {})
  }, [isDemoMode, ownerUserId])
  const suggested = useMemo(() => suggestTemplate(niche), [niche])

  const upd = (i, k, v) => setList(l => l.map((s, j) => (j === i ? { ...s, [k]: v } : s)))
  const move = (i, d) => setList(l => { const j = i + d; if (j < 0 || j >= l.length) return l; const c = [...l]; [c[i], c[j]] = [c[j], c[i]]; return c })
  const add = () => setList(l => [...l, { key: newStageKey(), label: 'Nova etapa', color: '#7C3AED', kind: 'open', probability: 20 }])
  const remove = (i) => setList(l => (l.length > 1 ? l.filter((_, j) => j !== i) : l))
  const useTemplate = (tpl) => { setList(templateStages(tpl)); setPicked(tpl.id); setOverrides({}); setTab('edit'); setErr('') }

  const clean = list.filter(s => (s.label || '').trim())
  const newKeys = new Set(clean.map(s => s.key))
  // Etapas antigas que somem e têm contatos/negócios: precisam de destino.
  const orphans = stages.filter(s => !newKeys.has(s.key) && (counts[s.key] || 0) > 0)
  const auto = autoMap(stages, clean)
  const map = Object.fromEntries(stages.filter(s => !newKeys.has(s.key)).map(s => [s.key, newKeys.has(overrides[s.key]) ? overrides[s.key] : auto[s.key]]))
  const warnings = mapWarnings(stages, clean, map, counts)
  const moving = orphans.reduce((a, s) => a + (counts[s.key] || 0), 0)

  const save = async () => {
    if (isDemoMode) { setErr('Modo demo: crie uma conta para editar as etapas.'); return }
    if (!clean.length) { setErr('Defina ao menos uma etapa.'); return }
    if (!clean.some(s => (s.kind || 'open') === 'open')) { setErr('O funil precisa de ao menos uma etapa em aberto.'); return }
    setBusy(true); setErr('')
    try {
      await api.post('/pipeline/apply', { stages: clean.map(({ key, label, kind, color, probability }) => ({ key, label, kind, color, probability })), map })
    } catch (e) {
      // Migração ainda não rodou: o salvamento antigo só é seguro se ninguém precisa mudar de etapa.
      if (e?.response?.status === 503 && !orphans.length) {
        try { await saveStages(ownerUserId, clean, stages.map(s => s.key)) } catch (e2) { setErr(errOf(e2)); setBusy(false); return }
      } else { setErr(errOf(e)); setBusy(false); return }
    }
    try { if (onSaved) await onSaved() } catch { /* recarrega depois */ }
    onClose()
  }

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 300, padding: 20 }}>
      <div role="dialog" aria-label="Etapas do funil" onClick={e => e.stopPropagation()} style={{ background: C.card, border: `1px solid ${C.bd}`, borderRadius: 16, padding: 22, width: 680, maxWidth: '100%', maxHeight: '90vh', overflowY: 'auto', fontFamily: 'DM Sans,sans-serif' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <p style={{ margin: 0, fontSize: 17, fontWeight: 700, color: C.tx }}>Etapas do funil</p>
          <button aria-label="Fechar" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.mut }}><X size={18} /></button>
        </div>
        <div className="rf-seg" style={{ display: 'inline-flex', marginBottom: 14 }}>
          <button aria-pressed={tab === 'edit'} onClick={() => setTab('edit')}>Editar etapas</button>
          <button aria-pressed={tab === 'templates'} onClick={() => setTab('templates')}>Modelos por nicho</button>
        </div>

        {tab === 'templates' ? (
          <>
            <p style={{ margin: '0 0 12px', fontSize: 12.5, color: C.mut }}>
              Escolha um funil pronto para o seu tipo de negócio. Você revisa as etapas e decide para onde vão os contatos atuais antes de salvar.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 10 }}>
              {[...NICHE_TEMPLATES].sort((a, b) => (b.id === suggested?.id) - (a.id === suggested?.id)).map(tpl => (
                <button key={tpl.id} onClick={() => useTemplate(tpl)} aria-label={`Usar modelo ${tpl.name}`}
                  style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-start', alignItems: 'stretch', textAlign: 'left', border: `1px solid ${tpl.id === suggested?.id ? C.pur : C.bd}`, background: tpl.id === suggested?.id ? 'rgba(124,58,237,.08)' : C.bg, borderRadius: 12, padding: 12, cursor: 'pointer', fontFamily: 'inherit' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13.5, fontWeight: 800, color: C.tx }}>
                    <span aria-hidden="true">{tpl.emoji}</span>{tpl.name}
                  </div>
                  {tpl.id === suggested?.id && <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10.5, fontWeight: 800, color: '#A78BFA', marginTop: 4 }}><Sparkles size={11} /> SUGERIDO PARA O SEU NICHO</div>}
                  <div style={{ fontSize: 11.5, color: C.mut, margin: '4px 0 8px' }}>{tpl.desc}</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {templateStages(tpl).map(s => <span key={s.key} style={{ fontSize: 10.5, fontWeight: 700, color: s.color, background: `${s.color}1a`, borderRadius: 999, padding: '2px 7px' }}>{s.label}</span>)}
                  </div>
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            {picked && (
              <div style={{ fontSize: 12.5, color: '#A78BFA', background: 'rgba(124,58,237,.08)', borderRadius: 10, padding: '8px 10px', marginBottom: 10 }}>
                Modelo <b>{NICHE_TEMPLATES.find(t => t.id === picked)?.name}</b> carregado — ajuste o que quiser e salve.
              </div>
            )}
            <p style={{ margin: '0 0 12px', fontSize: 12, color: C.mut }}>Renomeie, reordene, mude a cor e a probabilidade (usada na previsão). Marque a etapa de <b style={{ color: C.tx }}>Ganho</b> e a de <b style={{ color: C.tx }}>Perdido</b>.</p>
            <div style={{ display: 'grid', gap: 8 }}>
              {list.map((s, i) => (
                <div key={s.key + i} style={{ display: 'grid', gridTemplateColumns: '22px 1fr 40px 110px 70px 30px', gap: 8, alignItems: 'center', background: C.bg, borderRadius: 10, padding: '8px 10px' }}>
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    <button aria-label={`Subir ${s.label}`} onClick={() => move(i, -1)} disabled={i === 0} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.mut, opacity: i === 0 ? 0.3 : 1, padding: 0, display: 'flex' }}><ChevronUp size={14} /></button>
                    <button aria-label={`Descer ${s.label}`} onClick={() => move(i, 1)} disabled={i === list.length - 1} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.mut, opacity: i === list.length - 1 ? 0.3 : 1, padding: 0, display: 'flex' }}><ChevronDown size={14} /></button>
                  </div>
                  <input aria-label={`Nome da etapa ${i + 1}`} value={s.label} onChange={e => upd(i, 'label', e.target.value)} placeholder="Nome da etapa" style={input} />
                  <input type="color" value={s.color} onChange={e => upd(i, 'color', e.target.value)} title="Cor" style={{ width: 40, height: 34, padding: 2, background: C.card, border: `1px solid ${C.bd}`, borderRadius: 8, cursor: 'pointer' }} />
                  <select aria-label={`Tipo da etapa ${i + 1}`} value={s.kind} onChange={e => upd(i, 'kind', e.target.value)} style={input}>
                    {KIND_OPT.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                  <input aria-label={`Probabilidade da etapa ${i + 1}`} type="number" min="0" max="100" value={s.probability} onChange={e => upd(i, 'probability', e.target.value)} title="Probabilidade %" style={input} />
                  <button aria-label={`Remover ${s.label}`} onClick={() => remove(i)} disabled={list.length <= 1} title="Remover" style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#F87171', opacity: list.length <= 1 ? 0.3 : 1, padding: 0, display: 'flex', justifyContent: 'center' }}><Trash2 size={15} /></button>
                </div>
              ))}
            </div>
            <button onClick={add} style={{ ...btn('transparent', C.tx), border: `1px dashed ${C.bd}`, marginTop: 10 }}><Plus size={15} /> Adicionar etapa</button>

            {orphans.length > 0 && (
              <div style={{ marginTop: 16, border: `1px solid ${C.bd}`, borderRadius: 12, padding: 12 }}>
                <p style={{ margin: '0 0 4px', fontSize: 13, fontWeight: 800, color: C.tx }}>Para onde vão os contatos</p>
                <p style={{ margin: '0 0 10px', fontSize: 12, color: C.mut }}>
                  {moving} contato{moving === 1 ? '' : 's'}/negócio{moving === 1 ? '' : 's'} estão em etapas que deixam de existir. Histórico, datas de ganho/perda e gatilhos acompanham a mudança.
                </p>
                <div style={{ display: 'grid', gap: 6 }}>
                  {orphans.map(s => (
                    <div key={s.key} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ flex: '1 1 160px', fontSize: 13, color: C.tx }}><b>{s.label}</b> <span style={{ color: C.faint }}>({counts[s.key]})</span></span>
                      <ArrowRight size={14} color={C.faint} />
                      <select aria-label={`Destino de ${s.label}`} value={map[s.key] || ''} onChange={e => setOverrides(o => ({ ...o, [s.key]: e.target.value }))} style={{ ...input, flex: '1 1 200px', width: 'auto' }}>
                        {clean.map(n => <option key={n.key} value={n.key}>{n.label}{n.kind !== 'open' ? (n.kind === 'won' ? ' (ganho)' : ' (perdido)') : ''}</option>)}
                      </select>
                    </div>
                  ))}
                </div>
                {warnings.map(w => <p key={w} style={{ display: 'flex', gap: 6, alignItems: 'flex-start', margin: '8px 0 0', fontSize: 12, color: '#EAB308' }}><AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} />{w}</p>)}
              </div>
            )}
          </>
        )}

        {err && <p role="alert" style={{ fontSize: 12.5, color: '#F87171', marginTop: 12 }}>{err}</p>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
          <button onClick={onClose} style={btn('transparent', C.tx)}>Cancelar</button>
          {tab === 'edit' && <button onClick={save} disabled={busy} style={{ ...btn(C.pur), opacity: busy ? 0.5 : 1 }}>{busy ? 'Salvando…' : 'Salvar etapas'}</button>}
        </div>
      </div>
    </div>
  )
}

export default StageEditor
