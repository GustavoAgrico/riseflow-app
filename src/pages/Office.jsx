// Escritório virtual (Habblaud): conecta a ponte que roda no computador do usuário.
// A ponte abre esta tela com ?code=XXXX; o usuário aprova e os agentes do CRM aparecem no escritório.
import React, { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Building2, CheckCircle2, Copy, Link2 } from 'lucide-react'
import { Layout } from '@components/Layout/Layout'
import api from '@services/api'
import { useAuth } from '@context/AuthContext'

const C = { card: 'var(--card)', bd: 'var(--border)', tx: 'var(--ink-1)', mut: 'var(--ink-3)', org: '#FF6B35', green: '#22C55E', red: '#EF4444' }
const COMMAND = 'node scripts/habblaud-ponte.mjs'

const box = { background: C.card, border: `1px solid ${C.bd}`, borderRadius: 14, padding: 18, display: 'grid', gap: 10 }
const btn = (primary) => ({
  display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 16px', borderRadius: 10, cursor: 'pointer', fontWeight: 700, fontSize: 13.5,
  border: primary ? 'none' : `1px solid ${C.bd}`, background: primary ? C.org : 'transparent', color: primary ? '#fff' : C.tx,
})

export function Office() {
  const [params] = useSearchParams()
  const { isDemoMode } = useAuth()
  const code = String(params.get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
  const [state, setState] = useState('idle') // idle | busy | done | error
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  const approve = async () => {
    if (isDemoMode) { setState('done'); return }
    setState('busy')
    try {
      await api.post(`/office/pair/${code}/approve`)
      setState('done')
    } catch (e) {
      setError(e?.response?.data?.error || 'Não foi possível conectar.')
      setState('error')
    }
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(COMMAND); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { /* sem área de transferência */ }
  }

  return (
    <Layout title="Escritório virtual" subtitle="Seus agentes do CRM trabalhando no Habblaud, ao lado das sessões do Claude Code.">
      <div style={{ display: 'grid', gap: 14, maxWidth: 720 }}>
        {code && (
          <div style={{ ...box, borderColor: state === 'done' ? C.green : C.org }}>
            {state === 'done' ? (
              <p style={{ margin: 0, display: 'flex', gap: 8, alignItems: 'center', fontWeight: 700, color: C.green }}>
                <CheckCircle2 size={18} /> Conectado. Pode fechar esta aba: os agentes já estão entrando no escritório.
              </p>
            ) : (
              <>
                <p style={{ margin: 0, display: 'flex', gap: 8, alignItems: 'center', fontWeight: 700, color: C.tx }}>
                  <Link2 size={18} /> Conectar o Habblaud deste computador à sua conta?
                </p>
                <p style={{ margin: 0, fontSize: 13, color: C.mut }}>
                  Código <b style={{ color: C.tx, letterSpacing: 2 }}>{code}</b> — confira se é o mesmo que apareceu no terminal da ponte.
                  A ponte só lê o que os agentes estão fazendo (nada de conversas completas, senhas ou chaves).
                </p>
                <div><button type="button" style={btn(true)} disabled={state === 'busy'} onClick={approve}>{state === 'busy' ? 'Conectando…' : 'Conectar'}</button></div>
                {state === 'error' && <p role="alert" style={{ margin: 0, fontSize: 13, color: C.red }}>{error}</p>}
              </>
            )}
          </div>
        )}

        <div style={box}>
          <p style={{ margin: 0, display: 'flex', gap: 8, alignItems: 'center', fontWeight: 700, color: C.tx }}><Building2 size={18} /> Como ligar</p>
          <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, color: C.mut, lineHeight: 1.7 }}>
            <li>Deixe o Habblaud aberto neste computador (http://localhost:4747).</li>
            <li>Na pasta do RiseFlow, rode a ponte:
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6 }}>
                <code style={{ padding: '6px 10px', borderRadius: 8, background: 'var(--bg)', border: `1px solid ${C.bd}`, color: C.tx }}>{COMMAND}</code>
                <button type="button" style={btn(false)} onClick={copy}><Copy size={14} /> {copied ? 'Copiado' : 'Copiar'}</button>
              </div>
            </li>
            <li>Na primeira vez ela abre esta tela com um código: clique em <b>Conectar</b>. Depois ela lembra sozinha.</li>
          </ol>
          <p style={{ margin: 0, fontSize: 12.5, color: C.mut }}>
            Aparecem numa sala "RiseFlow CRM": a equipe de IA (Rizo, Bia, Pino…), o Agente de Agendamento, o de Ligação, o de
            Qualificação e o Atendente IA. Quem está atendendo vai para a mesa; quem espera sua aprovação levanta a mão.
          </p>
        </div>
      </div>
    </Layout>
  )
}

export default Office
