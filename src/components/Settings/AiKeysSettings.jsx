// Chaves de IA da conta. O valor nunca volta ao navegador: a tela mostra só
// "configurada ••••1234", o teste no provedor e avisa se a chave foi colada no campo errado.
import React, { useCallback, useEffect, useState } from 'react'
import { Sparkles, Zap, Bot, Brain, ExternalLink, Loader2, CheckCircle, XCircle, AlertTriangle, Trash2, ShieldCheck, RefreshCw } from 'lucide-react'
import api from '@services/api'

const PROVIDERS = [
  { id: 'gemini', name: 'Google Gemini', icon: Sparkles, free: true, url: 'https://aistudio.google.com/apikey', placeholder: 'AIza… ou AQ.…' },
  { id: 'groq', name: 'Groq', icon: Zap, free: true, url: 'https://console.groq.com/keys', placeholder: 'gsk_…' },
  { id: 'claude', name: 'Anthropic Claude', icon: Brain, free: false, url: 'https://console.anthropic.com/settings/keys', placeholder: 'sk-ant-…' },
  { id: 'openai', name: 'OpenAI', icon: Bot, free: false, url: 'https://platform.openai.com/api-keys', placeholder: 'sk-proj-…' },
]
const NAME = Object.fromEntries(PROVIDERS.map(p => [p.id, p.name]))
const errMsg = e => e?.response?.data?.error || e?.message || 'Erro inesperado'
const chip = (color) => ({ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700, color, background: color + '1A', borderRadius: 999, padding: '2px 9px', whiteSpace: 'nowrap' })

export function AiKeysSettings({ disabled = false }) {
  const [st, setSt] = useState(null)
  const [drafts, setDrafts] = useState({})
  const [busy, setBusy] = useState('')
  const [msgs, setMsgs] = useState({}) // provider → { ok, text, mismatch? }

  const load = useCallback(async (test = false) => {
    if (disabled) return
    try { const { data } = await api.get('/ai-keys', { params: test ? { test: 1 } : {}, timeout: 60000 }); setSt(data) }
    catch (e) { setMsgs(m => ({ ...m, _all: { ok: false, text: errMsg(e) } })) }
  }, [disabled])
  useEffect(() => { load(false) }, [load])

  const save = async (id, key, force = false) => {
    setBusy(id); setMsgs(m => ({ ...m, [id]: null }))
    try {
      const { data } = await api.put(`/ai-keys/${id}`, { key, force }, { timeout: 30000 })
      setDrafts(d => ({ ...d, [id]: '' }))
      setMsgs(m => ({ ...m, [id]: { ok: data.test?.ok !== false, text: data.test?.message || 'Chave salva.' } }))
      await load(false)
      setSt(s => (s ? { ...s, [id]: { ...s[id], test: data.test } } : s))
    } catch (e) {
      setMsgs(m => ({ ...m, [id]: { ok: false, text: errMsg(e), mismatch: e?.response?.data?.mismatch, key } }))
    }
    setBusy('')
  }
  const remove = async (id) => {
    setBusy(id)
    try { await api.delete(`/ai-keys/${id}`); setMsgs(m => ({ ...m, [id]: { ok: true, text: 'Chave removida.' } })); await load(false) }
    catch (e) { setMsgs(m => ({ ...m, [id]: { ok: false, text: errMsg(e) } })) }
    setBusy('')
  }
  const testAll = async () => { setBusy('test'); await load(true); setBusy('') }

  if (disabled) return <p className="text-sm text-slate-400">Indisponível no modo demo.</p>
  if (!st) return <Loader2 size={18} className="animate-spin" />

  return (
    <div>
      <div className="flex items-center gap-2 flex-wrap mb-4">
        <p className="text-sm text-slate-400 flex-1 min-w-[220px]">Os agentes usam primeiro as gratuitas (Groq, depois Gemini) e as pagas só como reserva.</p>
        <button type="button" onClick={testAll} disabled={!!busy} className="btn-secondary flex items-center gap-2 text-sm disabled:opacity-50">
          {busy === 'test' ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Testar todas
        </button>
      </div>
      {msgs._all && <p className="text-sm text-brand-red mb-3">{msgs._all.text}</p>}
      {st._platform?.active && (
        <div data-testid="ai-platform" className="mb-4 p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-sm text-emerald-200">
          Sua conta está usando a IA da plataforma (fase de teste): {st._platform.used} de {st._platform.limit} usos hoje.
          Para não depender desse limite, cadastre sua própria chave grátis abaixo.
        </div>
      )}

      {PROVIDERS.map(({ id, name, icon: Icon, free, url, placeholder }) => {
        const s = st[id] || {}
        const m = msgs[id]
        const draft = drafts[id] || ''
        return (
          <div key={id} data-testid={`key-${id}`} className="mb-4 p-4 bg-dark-700 rounded-xl border border-dark-400">
            <div className="flex items-center gap-2 flex-wrap mb-3">
              <Icon size={18} className="text-brand-orange" />
              <p className="text-sm font-semibold text-white">{name}</p>
              <span style={chip(free ? '#22C55E' : '#94A3B8')}>{free ? 'Grátis' : 'Pago'}</span>
              {s.set ? <span style={chip('#38BDF8')}>Configurada {s.hint}</span> : <span style={chip('#94A3B8')}>Não configurada</span>}
              {s.test && (s.test.ok === true ? <span style={chip('#22C55E')}><CheckCircle size={11} /> Aceita</span>
                : s.test.ok === false ? <span style={chip('#EF4444')}><XCircle size={11} /> Recusada</span>
                : <span style={chip('#EAB308')}>Sem resposta</span>)}
              <a href={url} target="_blank" rel="noreferrer" className="ml-auto flex items-center gap-1 text-[11px] text-brand-blue hover:underline">Obter chave <ExternalLink size={10} /></a>
            </div>
            {s.mismatch && (
              <p className="text-xs text-brand-orange mb-2 flex items-start gap-1.5"><AlertTriangle size={13} className="shrink-0 mt-0.5" /> A chave salva aqui parece ser do {NAME[s.mismatch]}. Remova e cole no campo certo.</p>
            )}
            {s.test?.ok === false && <p className="text-xs text-brand-red mb-2">{s.test.message} Gere uma chave nova no painel do provedor.</p>}
            <div className="flex gap-2 flex-wrap">
              <input type="password" autoComplete="off" value={draft} onChange={e => setDrafts(d => ({ ...d, [id]: e.target.value }))}
                placeholder={s.set ? 'Colar chave nova para substituir' : placeholder} aria-label={`Chave ${name}`}
                className="input-field flex-1 min-w-[200px] font-mono text-xs" />
              <button type="button" onClick={() => save(id, draft)} disabled={!draft.trim() || !!busy} className="btn-primary flex items-center gap-2 text-sm disabled:opacity-50">
                {busy === id ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />} Testar e salvar
              </button>
              {s.set && (
                <button type="button" onClick={() => remove(id)} disabled={!!busy} aria-label={`Remover chave ${name}`} className="btn-secondary flex items-center gap-1 text-sm disabled:opacity-50"><Trash2 size={14} /></button>
              )}
            </div>
            {m && (
              <div className={`text-xs mt-2 flex items-center gap-2 flex-wrap ${m.ok ? 'text-brand-green' : 'text-brand-red'}`}>
                {m.ok ? <CheckCircle size={12} /> : <XCircle size={12} />} {m.text}
                {m.mismatch && (
                  <button type="button" className="underline text-brand-blue" onClick={() => { setMsgs(x => ({ ...x, [id]: null })); save(m.mismatch, m.key) }}>
                    Salvar no {NAME[m.mismatch]}
                  </button>
                )}
              </div>
            )}
          </div>
        )
      })}
      <p className="text-xs text-slate-500 mt-2">As chaves ficam cifradas no servidor e não voltam para o navegador — aqui aparecem só os 4 últimos caracteres.</p>
    </div>
  )
}

export default AiKeysSettings
