// Sessões: o navegador só conhece a própria sessão (o Supabase não lista as outras),
// então mostramos este aparelho e o botão que encerra de verdade as demais.
import React, { useState } from 'react'
import { Monitor, Smartphone, LogOut, Loader2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'

export function describeDevice(ua = '') {
  const os = /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Sistema desconhecido'
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\/|FxiOS/.test(ua) ? 'Firefox' : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Navegador'
  return { os, browser, mobile: /iPhone|iPad|Android/.test(ua) }
}

export function ActiveSessions({ lastSignIn, disabled }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  const d = describeDevice(navigator.userAgent)
  const Icon = d.mobile ? Smartphone : Monitor

  const endOthers = async () => {
    if (busy || !window.confirm('Encerrar o acesso em todos os outros aparelhos? Este continua conectado.')) return
    setBusy(true); setMsg(null)
    const { error } = await supabase.auth.signOut({ scope: 'others' })
    setBusy(false)
    setMsg(error ? { ok: false, text: 'Não foi possível encerrar: ' + error.message } : { ok: true, text: 'Pronto. Os outros aparelhos podem levar até 1 hora para sair.' })
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '12px 14px', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 10 }}>
        <Icon size={18} color="var(--ink-3)" style={{ flexShrink: 0 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-1)' }}>{d.browser} · {d.os} <span style={{ marginLeft: 6, fontSize: 10, color: '#22C55E', background: 'rgba(34,197,94,0.12)', padding: '2px 8px', borderRadius: 6 }}>ESTE APARELHO</span></p>
          {lastSignIn && <p style={{ fontSize: 11, color: 'var(--ink-3)', marginTop: 2 }}>Último login da conta: {new Date(lastSignIn).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</p>}
        </div>
      </div>
      <button type="button" onClick={endOthers} disabled={busy || disabled}
        style={{ marginTop: 16, padding: '10px 18px', background: '#EF4444', border: 'none', borderRadius: 10, color: '#fff', fontSize: 13, fontWeight: 600, fontFamily: 'inherit', cursor: busy || disabled ? 'not-allowed' : 'pointer', opacity: busy || disabled ? 0.55 : 1, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : <LogOut size={14} />} Encerrar todas as outras sessões
      </button>
      {msg && <p role="status" style={{ marginTop: 10, fontSize: 13, color: msg.ok ? '#22C55E' : '#EF4444' }}>{msg.text}</p>}
    </div>
  )
}
