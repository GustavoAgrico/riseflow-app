import React, { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { listOfficialTemplates, whatsappCloudErrorMessage } from '@services/whatsappCloudService'
import { AUTO, CATEGORY, missing, preview } from '@lib/waTemplates'

const field = { width: '100%', boxSizing: 'border-box', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 8, padding: '9px 12px', color: 'var(--ink-1)', fontSize: 13, outline: 'none', fontFamily: 'inherit' }
const label = { display: 'block', fontSize: 12, color: 'var(--ink-3)', fontWeight: 600, margin: '12px 0 5px' }

// Como a mensagem aparece no celular.
export const TemplateBubble = ({ tpl, values, contact }) => (
  <div style={{ background: 'var(--bg)', borderRadius: 12, padding: 12 }}>
    <div style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: '4px 14px 14px 14px', padding: '10px 12px', fontSize: 13, lineHeight: 1.5, color: 'var(--ink-1)' }}>
      {tpl.header && <p style={{ margin: '0 0 4px', fontWeight: 700 }}>{preview(tpl.header, values, contact)}</p>}
      <p style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{preview(tpl.body, values, contact) || 'Sua mensagem aparece aqui.'}</p>
      {tpl.footer && <p style={{ margin: '6px 0 0', fontSize: 11.5, color: 'var(--ink-3)' }}>{tpl.footer}</p>}
    </div>
    {(tpl.buttons || []).map((b, i) => <div key={i} style={{ marginTop: 4, background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 10, padding: '7px 10px', textAlign: 'center', fontSize: 12.5, fontWeight: 600, color: '#53BDEB' }}>{b.text || b}</div>)}
  </div>
)

// Escolhe um modelo aprovado e preenche os campos que não vêm do cadastro.
// value: { name, language, values }. onChange recebe também tpl e ready (pode enviar?).
export const OfficialTemplatePicker = ({ value, onChange, contact = null }) => {
  const [list, setList] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    listOfficialTemplates().then((l) => setList(l.filter((t) => t.usable))).catch((e) => { setError(whatsappCloudErrorMessage(e)); setList([]) })
  }, [])
  const tpl = list?.find((t) => t.name === value?.name && t.language === value?.language) || null
  const pick = (t, values) => onChange(t ? { name: t.name, language: t.language, values, tpl: t, ready: missing(t, values).length === 0 } : null)

  if (!list) return <p style={{ fontSize: 13, color: 'var(--ink-3)' }}><Loader2 size={14} className="animate-spin" style={{ display: 'inline', verticalAlign: -2 }} /> Buscando seus modelos na Meta…</p>
  if (error) return <p role="alert" style={{ fontSize: 13, color: '#F87171' }}>{error}</p>
  if (!list.length) return <p style={{ fontSize: 13, color: 'var(--ink-3)' }}>Nenhum modelo aprovado ainda. Crie um em Templates → Aprovados pela Meta.</p>
  const values = value?.values || {}
  return (
    <div>
      <label style={{ ...label, marginTop: 0 }} htmlFor="tpl-pick">Modelo aprovado</label>
      <select id="tpl-pick" style={field} value={tpl ? `${tpl.name}|${tpl.language}` : ''} onChange={(e) => pick(list.find((t) => `${t.name}|${t.language}` === e.target.value) || null, {})}>
        <option value="">Escolha…</option>
        {list.map((t) => <option key={`${t.name}|${t.language}`} value={`${t.name}|${t.language}`}>{t.name} ({CATEGORY[t.category] || t.category}{t.language !== 'pt_BR' ? `, ${t.language}` : ''})</option>)}
      </select>
      {tpl?.vars.map((v) => (
        <div key={v}>
          <label style={label} htmlFor={`tpl-${v}`}>Campo {`{{${v}}}`}</label>
          <input id={`tpl-${v}`} style={field} value={values[v] || ''} placeholder={v === '1' ? `Vazio = ${AUTO.nome}` : AUTO[v] ? `Vazio = ${AUTO[v]}` : 'Obrigatório'} onChange={(e) => pick(tpl, { ...values, [v]: e.target.value })} />
        </div>
      ))}
      {tpl && <div style={{ marginTop: 12 }}><TemplateBubble tpl={tpl} values={values} contact={contact} /></div>}
    </div>
  )
}
