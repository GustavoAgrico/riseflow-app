// Convite de equipe: ninguém entra na conta de outra pessoa sem aceitar aqui.
import React, { useEffect, useState } from 'react'
import { Users, Loader2 } from 'lucide-react'
import { useAuth } from '@context/AuthContext'
import { teamInvites } from '@services/teamInvites'

const LATER = 'rf_invite_later'
const btn = (off, extra) => ({ width: '100%', padding: '11px 14px', borderRadius: 12, fontWeight: 700, fontSize: 14, fontFamily: 'inherit', cursor: off ? 'default' : 'pointer', opacity: off ? 0.6 : 1, display: 'inline-flex', justifyContent: 'center', alignItems: 'center', gap: 8, ...extra })

const wasPostponed = (id) => { try { return (sessionStorage.getItem(LATER) || '').split(',').includes(id) } catch { return false } }
const postpone = (id) => { try { sessionStorage.setItem(LATER, [...(sessionStorage.getItem(LATER) || '').split(',').filter(Boolean), id].join(',')) } catch { /* sem storage */ } }

export function TeamInvitePrompt() {
  const { user, isDemoMode, isMember } = useAuth()
  const [invites, setInvites] = useState([])
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')

  useEffect(() => {
    if (!user?.id || isDemoMode || isMember) { setInvites([]); return undefined }
    let on = true
    teamInvites.list().then(l => { if (on) setInvites(l.filter(i => !wasPostponed(i.id))) }).catch(() => { /* servidor fora: tenta no próximo acesso */ })
    return () => { on = false }
  }, [user?.id, isDemoMode, isMember])

  const invite = invites[0]
  if (!invite) return null

  const next = () => { setErr(''); setInvites(l => l.slice(1)) }
  const answer = async (kind) => {
    if (busy) return
    setBusy(kind); setErr('')
    try {
      await teamInvites[kind](invite.id)
      if (kind === 'decline') next()
    } catch (e) { setErr(e.message) }
    setBusy('')
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="invite-title" style={{ position: 'fixed', inset: 0, zIndex: 9990, display: 'grid', placeItems: 'center', padding: 16, background: 'rgba(5,5,12,.65)', fontFamily: "'DM Sans', sans-serif" }}>
      <div className="rf-pop" style={{ width: '100%', maxWidth: 430, background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 18, padding: 26, boxShadow: '0 24px 60px rgba(0,0,0,.35)' }}>
        <div style={{ width: 48, height: 48, borderRadius: 14, display: 'grid', placeItems: 'center', background: 'rgba(124,58,237,.15)', color: '#A78BFA', marginBottom: 14 }}><Users size={24} /></div>
        <h2 id="invite-title" style={{ margin: '0 0 8px', fontSize: 20, color: 'var(--ink-1)' }}>Convite para uma equipe</h2>
        <p style={{ margin: '0 0 12px', fontSize: 14, color: 'var(--ink-1)', lineHeight: 1.55, overflowWrap: 'anywhere' }}>
          <strong>{invite.invited_by || 'Outra conta'}</strong> convidou você para a equipe{invite.company ? <> de <strong>{invite.company}</strong></> : null} como <strong>{invite.role}</strong>.
        </p>
        <p style={{ margin: '0 0 16px', fontSize: 13, color: 'var(--ink-3)', lineHeight: 1.55 }}>
          Se aceitar, você passa a trabalhar com os dados dessa conta. Os dados da sua conta atual ficam guardados e voltam a aparecer se você sair da equipe, em Meu perfil. Aceite só se conhece quem convidou.
        </p>
        {err && <p role="alert" style={{ margin: '0 0 12px', fontSize: 13, color: '#EF4444' }}>{err}</p>}
        <div style={{ display: 'grid', gap: 8 }}>
          <button type="button" disabled={!!busy} onClick={() => answer('accept')} style={btn(busy, { border: 'none', background: '#7C3AED', color: '#fff' })}>
            {busy === 'accept' && <Loader2 size={16} className="animate-spin" />} Aceitar e entrar na equipe
          </button>
          <button type="button" disabled={!!busy} onClick={() => answer('decline')} style={btn(busy, { border: '1px solid var(--border)', background: 'none', color: 'var(--ink-1)' })}>Recusar</button>
          <button type="button" disabled={!!busy} onClick={() => { postpone(invite.id); next() }} style={btn(busy, { border: 'none', background: 'none', color: 'var(--ink-3)', fontWeight: 500, fontSize: 13 })}>Decidir depois</button>
        </div>
      </div>
    </div>
  )
}
