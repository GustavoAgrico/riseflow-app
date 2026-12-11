// Cartão "Google Agenda": conecta a conta Google (OAuth) e mostra a sincronização.
// Toda reunião da agenda (inclusive as marcadas pelos agentes) vira evento no Google na hora.
import React, { useCallback, useEffect, useState } from 'react'
import { CalendarCheck, RefreshCw, Unplug, AlertTriangle } from 'lucide-react'
import api from '@services/api'
import { useAuth } from '@context/AuthContext'

const C = { bg: 'var(--bg)', bd: 'var(--border)', tx: 'var(--ink-1)', mut: 'var(--ink-4)', org: '#FF6B35', green: '#22C55E', red: '#EF4444', blue: '#4285F4' }
const btn = (primary) => ({
  display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 8, cursor: 'pointer', fontWeight: 700, fontSize: 12,
  border: primary ? 'none' : `1px solid ${C.bd}`, background: primary ? C.blue : 'transparent', color: primary ? '#fff' : C.tx,
})

const when = iso => {
  if (!iso) return 'ainda não'
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 60) return 'agora há pouco'
  if (s < 3600) return `há ${Math.round(s / 60)} min`
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

export function GoogleCalendarCard() {
  const { isDemoMode } = useAuth()
  const [st, setSt] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (isDemoMode) { setSt({ configured: true, connected: false }); return }
    try { setSt((await api.get('/google/status')).data) } catch (e) { setError(e?.response?.data?.error || 'Não deu para ver o estado do Google Agenda.') }
  }, [isDemoMode])
  useEffect(() => { load() }, [load])

  const connect = async () => {
    if (isDemoMode) return
    setBusy(true); setError('')
    try { window.location.assign((await api.post('/google/connect')).data.url) }
    catch (e) { setError(e?.response?.data?.error || 'Não deu para abrir o Google.'); setBusy(false) }
  }
  const disconnect = async () => {
    if (!window.confirm('Desconectar o Google Agenda? As reuniões novas deixam de ir para o Google (as que já estão lá continuam).')) return
    setBusy(true)
    try { await api.post('/google/disconnect'); await load() } finally { setBusy(false) }
  }
  const syncNow = async () => {
    setBusy(true)
    try { await api.post('/google/sync'); setTimeout(() => { load(); setBusy(false) }, 4000) } catch { setBusy(false) }
  }

  return (
    <div style={{ background: C.bg, border: `1px solid ${st?.connected ? C.blue + '66' : C.bd}`, borderRadius: 12, padding: 16, display: 'grid', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ width: 32, height: 32, borderRadius: 10, background: C.blue + '18', display: 'grid', placeItems: 'center' }}>
          <CalendarCheck size={16} color={C.blue} />
        </div>
        <div style={{ flex: 1 }}>
          <p style={{ margin: 0, fontSize: 13, fontWeight: 700 }}>Google Agenda (na hora)</p>
          <p style={{ margin: 0, fontSize: 11, color: C.mut }}>
            {st?.connected ? <>Conectado a <b style={{ color: C.tx }}>{st.email || 'sua conta Google'}</b></> : 'Reuniões e agendamentos dos agentes vão direto para o seu Google Agenda'}
          </p>
        </div>
      </div>

      {st && !st.configured && (
        <p style={{ margin: 0, fontSize: 12, color: C.mut }}>Falta configurar a credencial do Google no servidor (GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET).</p>
      )}

      {st?.needsReconnect && (
        <p role="alert" style={{ margin: 0, fontSize: 12, color: C.red, display: 'flex', gap: 6, alignItems: 'center' }}><AlertTriangle size={13} /> {st.lastError || 'O Google pediu para conectar de novo.'}</p>
      )}

      {st?.connected && (
        <p style={{ margin: 0, fontSize: 11.5, color: C.mut }}>
          Última sincronização: {when(st.lastSync)}{st.synced ? ` · ${st.synced} evento(s) enviados` : ''}
          {st.lastError && <span style={{ color: C.red, display: 'block' }}>Erro: {st.lastError}</span>}
        </p>
      )}

      {error && <p role="alert" style={{ margin: 0, fontSize: 12, color: C.red }}>{error}</p>}

      {st && st.configured && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {st.connected ? (
            <>
              <button type="button" onClick={syncNow} disabled={busy} style={btn(false)}><RefreshCw size={12} /> Sincronizar agora</button>
              <button type="button" onClick={disconnect} disabled={busy} style={{ ...btn(false), color: C.red }}><Unplug size={12} /> Desconectar</button>
            </>
          ) : (
            <button type="button" onClick={connect} disabled={busy || isDemoMode} style={btn(true)}>{busy ? 'Abrindo o Google…' : (st.needsReconnect ? 'Conectar de novo' : 'Conectar Google Agenda')}</button>
          )}
        </div>
      )}
    </div>
  )
}
