// Volta do Instagram depois de autorizar: manda o código para o servidor e leva para o "Comente e receba".
import React, { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { CheckCircle2, AlertTriangle } from 'lucide-react'
import { Layout } from '@components/Layout/Layout'
import api from '@services/api'

export function InstagramLoginReturn() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [state, setState] = useState({ step: 'busy' })
  const sent = useRef(false)

  useEffect(() => {
    if (sent.current) return
    sent.current = true
    const denied = params.get('error')
    if (denied) { setState({ step: 'error', msg: denied === 'access_denied' ? 'Você cancelou a autorização no Instagram.' : `O Instagram recusou: ${params.get('error_description') || denied}` }); return }
    api.post('/instagram-login/callback', { code: params.get('code'), state: params.get('state') })
      .then(({ data }) => {
        setState({ step: 'done', username: data.username })
        setTimeout(() => navigate('/comente-receba', { replace: true }), 2500)
      })
      .catch(e => setState({ step: 'error', msg: e?.response?.data?.error || 'Não deu para concluir a conexão.' }))
  }, [params, navigate])

  return (
    <Layout title="Instagram" subtitle="Conectando sua conta">
      <div style={{ maxWidth: 520, background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 14, padding: 22, display: 'grid', gap: 10 }}>
        {state.step === 'busy' && <p style={{ margin: 0 }}>Concluindo a conexão com o Instagram…</p>}
        {state.step === 'done' && (
          <p style={{ margin: 0, display: 'flex', gap: 8, alignItems: 'center' }}><CheckCircle2 size={18} color="#22C55E" /> Instagram conectado{state.username ? ` (@${state.username})` : ''}. Levando você para o Comente e receba…</p>
        )}
        {state.step === 'error' && (
          <>
            <p role="alert" style={{ margin: 0, color: '#EF4444', display: 'flex', gap: 8, alignItems: 'center' }}><AlertTriangle size={18} /> {state.msg}</p>
            <button type="button" onClick={() => navigate('/comente-receba')} style={{ justifySelf: 'start', padding: '8px 16px', borderRadius: 10, border: 'none', background: '#FF6B35', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>Voltar</button>
          </>
        )}
      </div>
    </Layout>
  )
}
