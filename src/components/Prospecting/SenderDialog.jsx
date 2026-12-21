// "Em nome de quem?" — aparece antes de a IA escrever as mensagens para os leads.
// Vem preenchido com o último nome usado; trocar aqui já vale para as mensagens que vão ser criadas.
import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Loader2, Send, Building2 } from 'lucide-react'
import api from '@services/api'

const input = { boxSizing: 'border-box', width: '100%', padding: '10px 12px', border: '1px solid var(--border)', borderRadius: 10, fontSize: 14, color: 'var(--ink-1)', background: 'var(--bg)', fontFamily: 'inherit' }
const label = { display: 'block', fontSize: 12, color: 'var(--ink-3)', marginBottom: 5, fontWeight: 700 }
const button = { borderRadius: 10, padding: '10px 14px', fontSize: 13, fontWeight: 700, fontFamily: 'inherit', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 7 }

export function SenderDialog({ count = 0, onConfirm, onClose }) {
  const [me, setMe] = useState(null)
  const [touched, setTouched] = useState(false)
  const first = useRef(null)
  useEffect(() => {
    let alive = true
    api.get('/prospecting/outreach/identity')
      .then(({ data }) => { if (alive) setMe({ company: data?.company || data?.suggested || '', sender: data?.sender || '' }) })
      .catch(() => { if (alive) setMe({ company: '', sender: '' }) })
    return () => { alive = false }
  }, [])
  useEffect(() => { if (me && !touched) first.current?.focus() }, [me, touched])
  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])
  const set = (k) => (e) => { setTouched(true); setMe(m => ({ ...m, [k]: e.target.value })) }
  const company = me?.company.trim() || ''
  const submit = (e) => { e.preventDefault(); if (company) onConfirm({ company, sender: me.sender.trim() }) }

  return createPortal(
    <div onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}
      style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,.6)', display: 'grid', placeItems: 'center', padding: 16 }}>
      <form role="dialog" aria-modal="true" aria-labelledby="sender-title" onSubmit={submit} className="rf-pop"
        style={{ width: '100%', maxWidth: 440, background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 20, display: 'grid', gap: 14 }}>
        <div>
          <h3 id="sender-title" style={{ margin: 0, fontSize: 17, fontWeight: 800, color: 'var(--ink-1)', display: 'flex', alignItems: 'center', gap: 8 }}><Building2 size={18} color="#FF6B35" /> Em nome de qual empresa?</h3>
          <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--ink-3)', lineHeight: 1.5 }}>A IA se apresenta com este nome para os leads. Nada é enviado agora: você revisa e aprova depois.</p>
        </div>
        {!me ? <Loader2 size={18} className="animate-spin" aria-label="Carregando" /> : (<>
          <div><label style={label} htmlFor="sender-company">Nome da sua empresa</label><input ref={first} id="sender-company" value={me.company} onChange={set('company')} maxLength={80} autoComplete="organization" style={input} /></div>
          <div><label style={label} htmlFor="sender-name">Seu nome (opcional)</label><input id="sender-name" value={me.sender} onChange={set('sender')} maxLength={60} autoComplete="given-name" style={input} /></div>
        </>)}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <button type="button" onClick={onClose} style={{ ...button, background: 'transparent', color: 'var(--ink-2)', border: '1px solid var(--border)' }}>Cancelar</button>
          <button type="submit" disabled={!company} style={{ ...button, background: '#FF6B35', color: '#fff', border: 'none', opacity: company ? 1 : 0.5 }}><Send size={14} /> {count > 1 ? `Escrever ${count} mensagens` : 'Escrever mensagem'}</button>
        </div>
      </form>
    </div>, document.body)
}

export default SenderDialog
