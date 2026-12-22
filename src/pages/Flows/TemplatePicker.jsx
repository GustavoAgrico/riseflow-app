// Janela "Novo funil": modelos prontos por segmento, ou começar do zero.
import React, { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { SEGMENTS, FLOW_TEMPLATES } from './templates'

const segOf = (id) => SEGMENTS.find(s => s.id === id)

export function TemplatePicker({ onPick, onClose }) {
  const [seg, setSeg] = useState('todos')
  useEffect(() => {
    const onKey = (ev) => { if (ev.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const list = seg === 'todos' ? FLOW_TEMPLATES : FLOW_TEMPLATES.filter(t => t.segment === seg)
  const count = (id) => (id === 'todos' ? FLOW_TEMPLATES.length : FLOW_TEMPLATES.filter(t => t.segment === id).length)

  return (
    <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4 sm:p-6 backdrop-blur-sm" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="tpl-title" className="glass rounded-2xl p-5 sm:p-6 w-full max-w-5xl animate-fade-in" onClick={ev => ev.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <h2 id="tpl-title" className="font-display font-bold text-white text-lg">Modelos de funil</h2>
            <p className="text-xs text-slate-400 mt-0.5">{FLOW_TEMPLATES.length} modelos prontos por segmento. Escolha um, ajuste os textos e ative.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" className="p-1.5 hover:bg-white/10 rounded-lg transition-colors">
            <X size={16} className="text-slate-400" />
          </button>
        </div>

        <div className="flex flex-wrap gap-2 mb-4" role="tablist" aria-label="Segmentos">
          {SEGMENTS.map(({ id, label, Icon }) => {
            const on = seg === id
            return (
              <button key={id} type="button" role="tab" aria-selected={on} onClick={() => setSeg(id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-all ${
                  on ? 'bg-brand-orange/15 text-brand-orange border-brand-orange/40' : 'text-slate-300 border-dark-400 hover:text-white'}`}>
                <Icon size={13} /> {label} <span className="opacity-60">{count(id)}</span>
              </button>
            )
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mb-4 max-h-[55vh] overflow-y-auto pr-1">
          {list.map(tpl => {
            const s = segOf(tpl.segment)
            return (
              <button key={tpl.id} type="button" onClick={() => onPick(tpl)}
                className="glass rounded-xl p-4 text-left hover:border-brand-orange/40 transition-all group flex flex-col">
                <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-brand-orange mb-2">
                  {s?.Icon && <s.Icon size={12} />} {s?.label}
                </span>
                <span className="text-sm font-semibold text-white mb-1.5 group-hover:text-brand-orange transition-colors leading-tight">{tpl.label}</span>
                <span className="text-[11px] text-slate-400 leading-relaxed mb-3 flex-1">{tpl.desc}</span>
                <span className="text-[10px] text-slate-500">{tpl.nodes.length} passos</span>
              </button>
            )
          })}
        </div>

        <button type="button" onClick={() => onPick(null)}
          className="w-full py-2.5 glass rounded-xl text-sm text-slate-300 hover:text-white transition-all">
          Começar do zero (canvas vazio)
        </button>
      </div>
    </div>
  )
}
