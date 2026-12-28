// Conexão pelo Login do Instagram (server/instagramLogin.js): entra direto no Instagram, sem Página do Facebook.
// Só aparece nas contas liberadas no servidor (IG_LOGIN_USERS).
import React, { useCallback, useEffect, useState } from 'react'
import { Instagram, CheckCircle2, AlertTriangle, Unplug } from 'lucide-react'
import api from '@services/api'

const C = { card: 'var(--card)', bd: 'var(--border)', tx: 'var(--ink-1)', mut: 'var(--ink-3)', pink: '#E1306C', green: '#22C55E', red: '#EF4444', yellow: '#EAB308' }
const btn = (primary) => ({
  display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 10, cursor: 'pointer', fontWeight: 700, fontSize: 13,
  border: primary ? 'none' : `1px solid ${C.bd}`, background: primary ? C.pink : 'transparent', color: primary ? '#fff' : C.tx,
})
const day = (iso) => new Date(iso).toLocaleDateString('pt-BR')

export function InstagramLoginCard({ onChange }) {
  const [st, setSt] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(() => api.get('/instagram-login/status').then(({ data }) => setSt(data)).catch(() => {}), [])
  useEffect(() => { load() }, [load])
  if (!st?.configured) return null

  const connect = async () => {
    setBusy(true); setError('')
    try { window.location.assign((await api.post('/instagram-login/connect')).data.url) }
    catch (e) { setError(e?.response?.data?.error || 'Não deu para abrir o Instagram.'); setBusy(false) }
  }
  const disconnect = async () => {
    if (!window.confirm('Desconectar o Login do Instagram? O "Comente e receba" volta a usar a conexão pela Página do Facebook, se houver.')) return
    setBusy(true); setError('')
    try { await api.post('/instagram-login/disconnect'); await load(); onChange?.() }
    catch (e) { setError(e?.response?.data?.error || 'Não deu para desconectar.') }
    finally { setBusy(false) }
  }

  return (
    <section aria-label="Login do Instagram" style={{ background: C.card, border: `1px solid ${st.connected ? C.green + '55' : C.pink + '55'}`, borderRadius: 18, padding: 14, color: C.tx }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <Instagram size={18} color={C.pink} />
        <b style={{ fontSize: 14 }}>Login do Instagram</b>
        {st.connected && <span style={{ display: 'inline-flex', gap: 5, alignItems: 'center', fontSize: 12.5, fontWeight: 700, color: C.green }}><CheckCircle2 size={14} /> {st.username ? `@${st.username}` : 'conectado'}</span>}
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          {(!st.connected || st.error) && <button type="button" onClick={connect} disabled={busy} style={btn(true)}>{st.connected ? 'Conectar de novo' : 'Conectar com o Instagram'}</button>}
          {st.connected && <button type="button" onClick={disconnect} disabled={busy} style={btn(false)}><Unplug size={13} /> Desconectar</button>}
        </span>
      </div>
      <p style={{ margin: '8px 0 0', fontSize: 13, lineHeight: 1.5, color: C.mut }}>
        {st.connected
          ? <>Direct e comentários passam por aqui. O acesso é renovado sozinho{st.expiresAt ? ` (o atual vale até ${day(st.expiresAt)})` : ''}. {st.notifiedAt ? 'Avisos do Instagram chegando.' : 'Ainda não chegou nenhum aviso do Instagram; enquanto isso, o CRM lê os comentários a cada 2 minutos e as respostas a cada 20 segundos.'}</>
          : 'Entre direto na sua conta profissional do Instagram, sem Página do Facebook.'}
      </p>
      {(error || st.error) && <p role="alert" style={{ margin: '8px 0 0', fontSize: 13, color: C.red }}><AlertTriangle size={14} style={{ verticalAlign: -2 }} /> {error || st.error}</p>}
    </section>
  )
}
