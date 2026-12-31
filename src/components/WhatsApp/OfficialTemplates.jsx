import React, { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Loader2, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { createOfficialTemplate, deleteOfficialTemplate, getWhatsAppCloudStatus, listOfficialTemplates, whatsappCloudErrorMessage } from '@services/whatsappCloudService'
import { AUTO, CATEGORY, STATUS_COLOR, varsOf } from '@lib/waTemplates'
import { socket } from '@services/socket'
import { TemplateBubble } from './OfficialTemplatePicker'

const field = { width: '100%', boxSizing: 'border-box', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 8, padding: '9px 12px', color: 'var(--ink-1)', fontSize: 13, outline: 'none', fontFamily: 'inherit' }
const label = { display: 'block', fontSize: 12, color: 'var(--ink-3)', fontWeight: 600, margin: '14px 0 6px' }
const btn = (primary) => ({ display: 'inline-flex', alignItems: 'center', gap: 6, background: primary ? '#7C3AED' : 'none', color: primary ? '#fff' : 'var(--ink-1)', border: primary ? 'none' : '1px solid var(--border)', borderRadius: 8, padding: '9px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' })
const EMPTY = { name: '', category: 'MARKETING', header: '', body: '', footer: 'Responda SAIR para não receber', replies: ['', ''], linkText: '', linkUrl: '', samples: {} }
const DEMO = [
  { id: 'd1', name: 'volta_de_cliente', category: 'MARKETING', language: 'pt_BR', status: 'APPROVED', statusLabel: 'Aprovado', body: 'Olá, {{nome}}! Temos uma condição nova para a {{empresa}} nesta semana. Quer saber como funciona?', footer: 'Responda SAIR para não receber', buttons: [{ text: 'Quero saber' }], vars: ['nome', 'empresa'], usable: true },
  { id: 'd2', name: 'lembrete_reuniao', category: 'UTILITY', language: 'pt_BR', status: 'PENDING', statusLabel: 'Em análise', body: 'Oi, {{nome}}. Passando para lembrar da nossa reunião marcada para {{dia}}. Posso confirmar?', buttons: [], vars: ['nome', 'dia'], usable: false },
]

const CreateModal = ({ demo, onClose, onCreated }) => {
  const [f, setF] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }))
  const custom = varsOf(f.body).filter((v) => !(v in AUTO))
  const buttons = [...f.replies.filter((r) => r.trim()), ...(f.linkText.trim() ? [f.linkText] : [])]
  const save = async () => {
    if (demo) { setError('Modo demo: crie uma conta para enviar à Meta.'); return }
    setBusy(true); setError('')
    try { onCreated(await createOfficialTemplate(f)) } catch (e) { setError(whatsappCloudErrorMessage(e)); setBusy(false) }
  }
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1100, padding: 12 }} onClick={onClose}>
      <div role="dialog" aria-label="Novo modelo para aprovação" onClick={(e) => e.stopPropagation()} style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 22, width: 780, maxWidth: '100%', maxHeight: '92vh', overflowY: 'auto', boxSizing: 'border-box', display: 'flex', flexWrap: 'wrap', gap: 24 }}>
        <div style={{ flex: '1 1 340px', minWidth: 0 }}>
          <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>Novo modelo para aprovação</h3>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--ink-3)' }}>A Meta analisa o texto. Costuma levar de minutos a 24 horas, e o CRM avisa quando sair.</p>
          <label style={label} htmlFor="t-name">Nome</label>
          <input id="t-name" style={field} value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="Ex: volta de cliente" />
          <label style={label} htmlFor="t-cat">Para que serve</label>
          <select id="t-cat" style={field} value={f.category} onChange={(e) => set('category', e.target.value)}>
            <option value="MARKETING">Marketing: oferta, novidade, retomar contato</option>
            <option value="UTILITY">Utilidade: pedido, agendamento, cobrança já combinada</option>
          </select>
          <label style={label} htmlFor="t-head">Título (opcional)</label>
          <input id="t-head" style={field} value={f.header} maxLength={60} onChange={(e) => set('header', e.target.value)} />
          <label style={label} htmlFor="t-body">Mensagem ({f.body.length}/1024)</label>
          <textarea id="t-body" rows={5} maxLength={1024} style={{ ...field, resize: 'vertical' }} value={f.body} onChange={(e) => set('body', e.target.value)} placeholder="Olá, {{nome}}! Temos uma condição nova para a {{empresa}} nesta semana. Quer saber como funciona?" />
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
            {Object.keys(AUTO).map((v) => <button key={v} type="button" onClick={() => set('body', `${f.body}{{${v}}}`)} style={{ ...btn(false), fontSize: 11.5, padding: '4px 8px', color: '#A78BFA' }}>{`{{${v}}}`}</button>)}
          </div>
          {custom.map((v) => (
            <div key={v}><label style={label} htmlFor={`t-s-${v}`}>Exemplo de {`{{${v}}}`} (a Meta exige)</label>
              <input id={`t-s-${v}`} style={field} value={f.samples[v] || ''} onChange={(e) => set('samples', { ...f.samples, [v]: e.target.value })} /></div>
          ))}
          <label style={label} htmlFor="t-foot">Rodapé</label>
          <input id="t-foot" style={field} value={f.footer} maxLength={60} onChange={(e) => set('footer', e.target.value)} />
          <label style={label}>Botões de resposta (opcional)</label>
          <div style={{ display: 'flex', gap: 8 }}>
            {f.replies.map((r, i) => <input key={i} aria-label={`Botão ${i + 1}`} style={field} value={r} maxLength={25} placeholder={i ? 'Agora não' : 'Quero saber mais'} onChange={(e) => set('replies', f.replies.map((x, k) => (k === i ? e.target.value : x)))} />)}
          </div>
          <label style={label}>Botão com link (opcional)</label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input aria-label="Texto do link" style={field} value={f.linkText} maxLength={25} placeholder="Ver site" onChange={(e) => set('linkText', e.target.value)} />
            <input aria-label="Endereço do link" style={field} value={f.linkUrl} placeholder="https://…" onChange={(e) => set('linkUrl', e.target.value)} />
          </div>
          {error && <p role="alert" style={{ color: '#F87171', fontSize: 13, margin: '14px 0 0' }}>{error}</p>}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
            <button style={btn(false)} onClick={onClose}>Cancelar</button>
            <button style={{ ...btn(true), opacity: busy ? .6 : 1 }} disabled={busy} onClick={save}>{busy && <Loader2 size={14} className="animate-spin" />}Enviar para aprovação</button>
          </div>
        </div>
        <div style={{ flex: '0 1 270px', minWidth: 230 }}>
          <label style={label}>Como chega no celular</label>
          <TemplateBubble tpl={{ ...f, buttons }} values={{ nome: 'Maria', empresa: 'Padaria Central', telefone: '43 99999-0000', ...f.samples }} />
        </div>
      </div>
    </div>
  )
}

// Aba "Aprovados pela Meta" da tela Templates.
export const OfficialTemplates = ({ demo = false }) => {
  const nav = useNavigate()
  const [state, setState] = useState({ loading: true, connected: false, items: [], error: '' })
  const [creating, setCreating] = useState(false)
  const [notice, setNotice] = useState('')

  const load = useCallback(async (fresh = false) => {
    if (demo) { setState({ loading: false, connected: true, items: DEMO, error: '' }); return }
    setState((s) => ({ ...s, loading: true, error: '' }))
    try {
      const st = await getWhatsAppCloudStatus()
      if (!st.connected) { setState({ loading: false, connected: false, items: [], error: '' }); return }
      setState({ loading: false, connected: true, items: await listOfficialTemplates(fresh), error: '' })
    } catch (e) { setState({ loading: false, connected: true, items: [], error: whatsappCloudErrorMessage(e) }) }
  }, [demo])
  useEffect(() => {
    load()
    const changed = () => load(true)
    socket.on('wa_templates_changed', changed)
    return () => socket.off('wa_templates_changed', changed)
  }, [load])

  const remove = async (t) => {
    if (demo) { setNotice('Modo demo: crie uma conta para usar.'); return }
    if (!window.confirm(`Excluir "${t.name}" da sua conta da Meta?\n\nSe ele já foi aprovado, o mesmo nome só pode ser usado de novo depois de 30 dias.`)) return
    try { await deleteOfficialTemplate(t.name); await load(true) } catch (e) { setNotice(whatsappCloudErrorMessage(e)) }
  }

  if (state.loading) return <p style={{ padding: 40, textAlign: 'center', color: 'var(--ink-3)' }}><Loader2 size={18} className="animate-spin" style={{ display: 'inline' }} /> Buscando seus modelos na Meta…</p>
  if (!state.connected) return (
    <div style={{ margin: 24, padding: 24, border: '1px solid var(--border)', borderRadius: 14, background: 'var(--card)', maxWidth: 620 }}>
      <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Precisa do WhatsApp oficial</h2>
      <p style={{ fontSize: 13.5, lineHeight: 1.6, color: 'var(--ink-2)' }}>Modelos aprovados são mensagens que a Meta libera para você iniciar a conversa ou voltar a falar depois de 24 horas, com muito menos risco de bloqueio. Eles só existem no WhatsApp oficial. No WhatsApp por QR, use a aba “Meus textos”.</p>
      <button style={btn(true)} onClick={() => nav('/integrations')}>Conectar o WhatsApp oficial</button>
    </div>
  )
  return (
    <div style={{ padding: '16px 24px 24px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 14 }}>
        <p style={{ margin: 0, flex: '1 1 260px', fontSize: 13, color: 'var(--ink-3)' }}>Use em Campanhas e no Chat, quando já passaram 24 horas da última mensagem do cliente.</p>
        <button style={btn(false)} onClick={() => load(true)}><RefreshCw size={14} /> Atualizar</button>
        <button style={btn(true)} onClick={() => setCreating(true)}><Plus size={15} /> Novo modelo</button>
      </div>
      {(notice || state.error) && <p role="status" style={{ fontSize: 13, color: state.error ? '#F87171' : '#A78BFA' }}>{state.error || notice}</p>}
      {!state.items.length && !state.error && <p style={{ padding: 30, textAlign: 'center', color: 'var(--ink-3)' }}>Nenhum modelo ainda. Crie o primeiro e envie para a Meta aprovar.</p>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))', gap: 12 }}>
        {state.items.map((t) => {
          const color = STATUS_COLOR[t.status] || '#94A3B8'
          return (
            <article key={t.id} style={{ background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 12, padding: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                <strong style={{ flex: 1, minWidth: 0, fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.name}</strong>
                <span style={{ background: `${color}22`, color, borderRadius: 6, padding: '3px 8px', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>{t.statusLabel}</span>
              </div>
              <TemplateBubble tpl={t} />
              {t.reason && <p style={{ margin: '10px 0 0', fontSize: 12, color: '#F87171' }}>Motivo: {t.reason}</p>}
              {t.status === 'APPROVED' && t.unsupported && <p style={{ margin: '10px 0 0', fontSize: 12, color: '#EAB308' }}>Ainda não sai pelo CRM: {t.unsupported}.</p>}
              <div style={{ display: 'flex', alignItems: 'center', marginTop: 10, fontSize: 12, color: 'var(--ink-3)' }}>
                <span style={{ flex: 1 }}>{CATEGORY[t.category] || t.category} · {t.language}</span>
                <button onClick={() => remove(t)} title="Excluir" aria-label={`Excluir ${t.name}`} style={{ ...btn(false), padding: '5px 8px', color: '#F87171' }}><Trash2 size={13} /></button>
              </div>
            </article>
          )
        })}
      </div>
      {creating && <CreateModal demo={demo} onClose={() => setCreating(false)} onCreated={(r) => { setCreating(false); setNotice(r.status === 'APPROVED' ? `"${r.name}" já foi aprovado.` : `"${r.name}" foi para análise da Meta. O CRM avisa quando sair.`); load(true) }} />}
    </div>
  )
}
