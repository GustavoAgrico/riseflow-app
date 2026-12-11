// Volta do Google depois de autorizar a agenda: manda o código para o servidor e leva para a Agenda.
import React, { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { CalendarCheck, AlertTriangle } from 'lucide-react'
import { Layout } from '@components/Layout/Layout'
import api from '@services/api'

export function GoogleCalendarReturn() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [state, setState] = useState({ step: 'busy' })
  const sent = useRef(false)

  useEffect(() => {
    if (sent.current) return
    sent.current = true
    const denied = params.get('error')
    if (denied) { setState({ step: 'error', msg: denied === 'access_denied' ? 'Você cancelou a autorização no Google.' : `O Google recusou: ${denied}` }); return }
    api.post('/google/callback', { code: params.get('code'), state: params.get('state') })
      .then(({ data }) => {
        setState({ step: 'done', email: data.email })
        setTimeout(() => navigate('/agenda?sync=1', { replace: true }), 2500)
      })
      .catch(e => setState({ step: 'error', msg: e?.response?.data?.error || 'Não deu para concluir a conexão.' }))
  }, [params, navigate])

  return (
    <Layout title="Google Agenda" subtitle="Conectando sua conta">
      <div style={{ maxWidth: 520, background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 14, padding: 22, display: 'grid', gap: 10 }}>
        {state.step === 'busy' && <p style={{ margin: 0 }}>Concluindo a conexão com o Google…</p>}
        {state.step === 'done' && (
          <p style={{ margin: 0, display: 'flex', gap: 8, alignItems: 'center' }}>
            <CalendarCheck size={18} color="#22C55E" /> Google Agenda conectado{state.email ? ` (${state.email})` : ''}. Levando você para a Agenda…
          </p>
        )}
        {state.step === 'error' && (
          <>
            <p role="alert" style={{ margin: 0, color: '#EF4444', display: 'flex', gap: 8, alignItems: 'center' }}><AlertTriangle size={18} /> {state.msg}</p>
            <button type="button" onClick={() => navigate('/agenda?sync=1')} style={{ justifySelf: 'start', padding: '8px 16px', borderRadius: 10, border: 'none', background: '#FF6B35', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>Voltar para a Agenda</button>
          </>
        )}
      </div>
    </Layout>
  )
}
