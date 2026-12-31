import React, { useState } from 'react'
import { Loader2, Send, X } from 'lucide-react'
import { sendOfficialTemplate, whatsappCloudErrorMessage } from '@services/whatsappCloudService'
import { OfficialTemplatePicker } from './OfficialTemplatePicker'

// Envia um modelo aprovado para o contato aberto no Chat.
export const SendTemplateModal = ({ contact, onClose, onSent }) => {
  const [pick, setPick] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const send = async () => {
    setBusy(true); setError('')
    try {
      const r = await sendOfficialTemplate({ number: contact.phone, contactName: contact.name, name: pick.name, language: pick.language, values: pick.values })
      onSent(r.text)
    } catch (e) { setError(whatsappCloudErrorMessage(e)); setBusy(false) }
  }
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: 12 }} onClick={onClose}>
      <div role="dialog" aria-label="Enviar modelo aprovado" onClick={(e) => e.stopPropagation()} style={{ background: 'var(--card)', color: 'var(--ink-1)', border: '1px solid var(--border)', borderRadius: 16, padding: 20, width: 440, maxWidth: '100%', maxHeight: '90vh', overflowY: 'auto', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 14 }}>
          <strong style={{ flex: 1, fontSize: 15 }}>Enviar modelo para {contact.name}</strong>
          <button onClick={onClose} aria-label="Fechar" style={{ background: 'none', border: 'none', color: 'var(--ink-3)', cursor: 'pointer' }}><X size={18} /></button>
        </div>
        <OfficialTemplatePicker value={pick} onChange={setPick} contact={contact} />
        {error && <p role="alert" style={{ fontSize: 13, color: '#F87171' }}>{error}</p>}
        <button onClick={send} disabled={!pick?.ready || busy} style={{ width: '100%', marginTop: 16, display: 'inline-flex', justifyContent: 'center', alignItems: 'center', gap: 8, background: '#7C3AED', color: '#fff', border: 'none', borderRadius: 10, padding: 11, fontSize: 14, fontWeight: 700, fontFamily: 'inherit', cursor: pick?.ready && !busy ? 'pointer' : 'default', opacity: pick?.ready && !busy ? 1 : .5 }}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} Enviar
        </button>
      </div>
    </div>
  )
}
