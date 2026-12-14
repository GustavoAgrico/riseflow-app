// "Quando chamar você": como a IA passa a conversa para uma pessoa (server/handoff).
import React, { useEffect, useState } from 'react'
import { BellRing, Send, Check, Loader2 } from 'lucide-react'
import api from '@services/api'

const F = "'DM Sans', sans-serif"
const C = { card: 'var(--card)', bd: 'var(--border)', tx: 'var(--ink-1)', mut: 'var(--ink-3)', org: '#FF6B35', green: '#22C55E', red: '#EF4444' }
const input = { width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: 10, border: `1px solid ${C.bd}`, background: 'var(--bg)', color: C.tx, fontFamily: F, fontSize: 13.5 }
const DEMO = { notify_whatsapp: true, admin_phones: [], alert_sales: true, alert_bookings: true, takeover_on_reply: true, resume_hours: 0, own_number: '5511999990000' }
const RESUME = [[0, 'Só quando eu clicar em "Devolver para a IA"'], [2, 'Sozinha, depois de 2 h sem conversa'], [4, 'Sozinha, depois de 4 h'], [12, 'Sozinha, depois de 12 h'], [24, 'Sozinha, depois de 24 h']]

const fmt = (p) => {
  const d = String(p || '').replace(/\D/g, '')
  return d.length === 13 && d.startsWith('55') ? `(${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}` : d
}

function Row({ on, onChange, title, hint }) {
  return (
    <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', padding: '6px 0' }}>
      <input type="checkbox" checked={on} onChange={e => onChange(e.target.checked)} style={{ marginTop: 3, accentColor: C.org, width: 16, height: 16, flexShrink: 0 }} />
      <span>
        <span style={{ fontSize: 13.5, fontWeight: 700, color: C.tx }}>{title}</span>
        {hint && <span style={{ display: 'block', fontSize: 12, color: C.mut, marginTop: 2 }}>{hint}</span>}
      </span>
    </label>
  )
}

export default function HandoffSettings({ isDemoMode, showToast }) {
  const [s, setS] = useState(null)
  const [phones, setPhones] = useState('')
  const [busy, setBusy] = useState('')
  const toast = (m, kind) => (showToast ? showToast(m, kind) : window.alert(m))

  useEffect(() => {
    if (isDemoMode) { setS(DEMO); return }
    api.get('/handoff/settings').then(r => { setS(r.data); setPhones((r.data.admin_phones || []).map(fmt).join(', ')) })
      .catch(() => setS({ ...DEMO, own_number: '' }))
  }, [isDemoMode])

  if (!s) return null
  const set = (patch) => setS(v => ({ ...v, ...patch }))

  const save = async () => {
    if (isDemoMode) return toast('Modo demo: nada foi salvo.')
    setBusy('save')
    try {
      const { data } = await api.put('/handoff/settings', { ...s, admin_phones: phones })
      setS(v => ({ ...v, ...data })); setPhones((data.admin_phones || []).map(fmt).join(', '))
      toast('Pronto! A IA vai te chamar assim.', 'success')
    } catch (e) { toast(e?.response?.data?.error || 'Não deu para salvar.', 'error') }
    setBusy('')
  }
  const test = async () => {
    if (isDemoMode) return toast('Modo demo: nenhum aviso enviado.')
    setBusy('test')
    try {
      await api.put('/handoff/settings', { ...s, admin_phones: phones })
      const { data } = await api.post('/handoff/test')
      toast(data.whatsapp ? 'Aviso de teste enviado para o seu WhatsApp.' : 'Não consegui mandar no WhatsApp: confira o número e se o WhatsApp está conectado.', data.whatsapp ? 'success' : 'error')
    } catch (e) { toast(e?.response?.data?.error || 'Não deu para enviar o teste.', 'error') }
    setBusy('')
  }

  return (
    <section style={{ background: C.card, border: `1px solid ${C.org}55`, borderRadius: 16, padding: 16, fontFamily: F }}>
      <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 7, color: C.tx }}><BellRing size={15} color={C.org} />Quando chamar você</h3>
      <p style={{ margin: '3px 0 12px', fontSize: 12, color: C.mut }}>
        A IA para de responder e te avisa na hora quando o cliente pede uma pessoa, fica irritado, a IA não entende ou o assunto é dos que vão para a equipe.
        Para assumir, é só responder o cliente — pelo celular ou pelo Chat do CRM.
      </p>

      <Row on={s.notify_whatsapp} onChange={v => set({ notify_whatsapp: v })} title="Me avisar no WhatsApp"
        hint="Chega com o nome do cliente, o motivo, as últimas mensagens e o link da conversa. O aviso no sino e no celular (push) do CRM chega sempre." />
      {s.notify_whatsapp && (
        <div style={{ margin: '2px 0 8px 26px', padding: '10px 12px', borderRadius: 10, background: 'rgba(255,107,53,.07)', border: `1px solid ${C.org}33`, fontSize: 12.5, color: C.tx, lineHeight: 1.55 }}>
          <b>Atenda pelo próprio WhatsApp:</b> responda <b>1</b> ao aviso e pronto — o que você escrever lá vai para o cliente pelo número da empresa, e o que ele responder chega para você.
          <span style={{ display: 'block', color: C.mut, marginTop: 4 }}>
            <b>ia</b> devolve para a IA · <b>#12 texto</b> fala com o cliente #12 · <b>lista</b> quem está esperando · <b>sair</b> para de encaminhar · <b>ajuda</b> todos os comandos
          </span>
        </div>
      )}
      {s.notify_whatsapp && (
        <div style={{ margin: '4px 0 8px 26px' }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: C.mut, display: 'block', marginBottom: 4 }}>Número(s) que recebem o aviso</span>
          <input style={input} value={phones} onChange={e => setPhones(e.target.value)}
            placeholder="Seu celular pessoal, ex.: (11) 99999-8888 — separe vários por vírgula" />
          <span style={{ display: 'block', fontSize: 11.5, color: C.mut, marginTop: 4 }}>
            {s.own_number && !phones.trim()
              ? <>Sem número aqui, o aviso vai para o próprio WhatsApp da empresa, {fmt(s.own_number)}, na conversa "Você", que <b>não toca notificação</b>. Coloque um número diferente para o aviso tocar.</>
              : 'Use um número diferente do WhatsApp da empresa, para o aviso tocar como mensagem nova.'}
          </span>
        </div>
      )}
      <Row on={s.alert_sales} onChange={v => set({ alert_sales: v })} title="Avisar no momento de venda"
        hint="Cliente quer fechar, pede proposta, Pix ou contrato: você recebe o aviso e a IA continua atendendo até você entrar." />
      <Row on={s.alert_bookings} onChange={v => set({ alert_bookings: v })} title="Avisar quando a IA marcar um horário" />
      <Row on={s.takeover_on_reply} onChange={v => set({ takeover_on_reply: v })} title="Minha resposta assume a conversa"
        hint="Mandou mensagem para o cliente (celular ou CRM)? A IA sai daquela conversa sozinha, sem você precisar clicar em nada." />

      <div style={{ marginTop: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: C.mut, display: 'block', marginBottom: 4 }}>A conversa volta para a IA</span>
        <select style={input} value={s.resume_hours} onChange={e => set({ resume_hours: Number(e.target.value) })}>
          {RESUME.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>

      <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
        <button type="button" onClick={save} disabled={!!busy}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 10, border: 'none', background: C.org, color: '#fff', fontFamily: F, fontSize: 13, fontWeight: 700, cursor: 'pointer', opacity: busy ? 0.6 : 1 }}>
          {busy === 'save' ? <Loader2 size={14} className="spin" /> : <Check size={14} />} Salvar
        </button>
        {s.notify_whatsapp && (
          <button type="button" onClick={test} disabled={!!busy}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 10, border: `1px solid ${C.bd}`, background: 'var(--bg)', color: C.tx, fontFamily: F, fontSize: 13, fontWeight: 700, cursor: 'pointer', opacity: busy ? 0.6 : 1 }}>
            {busy === 'test' ? <Loader2 size={14} className="spin" /> : <Send size={14} />} Mandar aviso de teste
          </button>
        )}
      </div>
    </section>
  )
}
