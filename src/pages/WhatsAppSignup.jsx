import React, { useEffect, useRef, useState } from 'react'
import { CheckCircle2, Loader2, Smartphone } from 'lucide-react'
import { finishWhatsAppSignup, getWhatsAppCloudStatus, whatsappCloudErrorMessage } from '@services/whatsappCloudService'

// Conexão do WhatsApp oficial com o mesmo número do celular (Embedded Signup da Meta).
// Página separada de propósito: só aqui a política de segurança do site aceita o script da Meta
// (public/_headers). Por isso ela é aberta com carregamento completo, não por navegação interna.
const isMeta = (origin) => { try { const { protocol, hostname } = new URL(origin); return protocol === 'https:' && /(^|\.)facebook\.com$/.test(hostname) } catch { return false } }

export function readSignupEvent(event) {
  if (!isMeta(event.origin)) return null
  let m
  try { m = typeof event.data === 'string' ? JSON.parse(event.data) : event.data } catch { return null }
  if (m?.type !== 'WA_EMBEDDED_SIGNUP') return null
  const d = m.data || {}
  if (/^FINISH/.test(m.event || '')) return { done: { phoneNumberId: d.phone_number_id, wabaId: d.waba_id || d.messaging_account_ids?.[0], coexist: m.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING' || d.is_on_biz_app === true } }
  if (m.event === 'ERROR') return { error: d.error_message || 'A Meta interrompeu a conexão. Tente de novo.' }
  return { cancelled: true }
}

export const WhatsAppSignup = () => {
  const [step, setStep] = useState('loading') // loading | ready | busy | done | off
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const config = useRef(null), session = useRef(null)

  useEffect(() => {
    let alive = true
    const onMessage = (e) => { const r = readSignupEvent(e); if (r) session.current = r }
    window.addEventListener('message', onMessage)
    getWhatsAppCloudStatus().then((s) => {
      if (!alive) return
      if (!s.signup) { setStep('off'); return }
      config.current = s.signup
      window.fbAsyncInit = () => { window.FB.init({ appId: s.signup.appId, version: 'v27.0', xfbml: false, cookie: false }); setStep('ready') }
      const el = document.createElement('script')
      el.src = 'https://connect.facebook.net/pt_BR/sdk.js'; el.async = true; el.crossOrigin = 'anonymous'
      el.onerror = () => { setError('Não consegui abrir a janela da Meta. Desligue o bloqueador de anúncios nesta página e recarregue.'); setStep('off') }
      document.body.appendChild(el)
    }).catch((e) => { if (alive) { setError(whatsappCloudErrorMessage(e)); setStep('off') } })
    return () => { alive = false; window.removeEventListener('message', onMessage) }
  }, [])

  const finish = async (code) => {
    // O aviso com o número e o código chegam por caminhos diferentes: espera um pouco pelo aviso.
    for (let i = 0; i < 20 && !session.current; i++) await new Promise((r) => setTimeout(r, 150))
    const s = session.current
    if (s?.error) throw new Error(s.error)
    if (!code) return null
    return finishWhatsAppSignup({ code, ...(s?.done || {}) })
  }
  const start = () => {
    setError(''); session.current = null; setStep('busy')
    window.FB.login((r) => {
      finish(r?.authResponse?.code).then((res) => { if (res) { setResult(res); setStep('done') } else setStep('ready') })
        .catch((e) => { setError(whatsappCloudErrorMessage(e)); setStep('ready') })
    }, { config_id: config.current.configId, response_type: 'code', override_default_response_type: true, extras: { version: 'v5' } })
  }

  const button = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, width: '100%', boxSizing: 'border-box', background: '#25D366', color: '#06281A', border: 'none', borderRadius: 10, padding: 13, fontSize: 15, fontWeight: 700, fontFamily: 'inherit', cursor: 'pointer', textDecoration: 'none' }
  return (
    <main style={{ minHeight: '100vh', background: 'var(--bg)', color: 'var(--ink-1)', fontFamily: 'DM Sans,sans-serif', display: 'grid', placeItems: 'center', padding: 16, boxSizing: 'border-box' }}>
      <section style={{ width: 480, maxWidth: '100%', boxSizing: 'border-box', background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 16, padding: 24 }}>
        <h1 style={{ margin: 0, fontSize: 19, display: 'flex', alignItems: 'center', gap: 10 }}><Smartphone size={20} color="#25D366" /> Mesmo número no celular e no CRM</h1>
        {step === 'done' ? (
          <>
            <p style={{ fontSize: 14, lineHeight: 1.6 }}><CheckCircle2 size={16} color="#22C55E" style={{ display: 'inline', verticalAlign: -3 }} /> {result.displayNumber || 'Número'} conectado. {result.coexist ? 'Continue usando o WhatsApp no celular normalmente: o que você mandar por lá aparece aqui.' : ''}</p>
            {result.coexist && <p style={{ fontSize: 13.5, lineHeight: 1.6, color: 'var(--ink-3)' }}>{result.history ? 'As conversas antigas vão aparecendo no Chat aos poucos.' : 'A Meta não liberou as conversas antigas. As novas chegam normalmente.'} Abra o WhatsApp no celular pelo menos uma vez a cada 13 dias para não desconectar.</p>}
            <a href="/chat" style={button}>Abrir o Chat</a>
          </>
        ) : step === 'off' ? (
          <>
            <p role="alert" style={{ fontSize: 14, lineHeight: 1.6 }}>{error || 'Esta forma de conexão ainda não está liberada. Ela depende de a Meta aprovar o RiseFlow. Por enquanto, conecte por QR Code ou pelos dados do painel da Meta.'}</p>
            <a href="/integrations" style={button}>Voltar para Integrações</a>
          </>
        ) : (
          <>
            <ul style={{ fontSize: 13.5, lineHeight: 1.7, color: 'var(--ink-2)', paddingLeft: 18 }}>
              <li>Use o WhatsApp Business atualizado no celular. O WhatsApp comum não serve.</li>
              <li>Na janela da Meta, escolha conectar o aplicativo que você já usa e leia o QR Code com o celular.</li>
              <li>Aceite compartilhar o histórico para trazer as conversas antigas.</li>
              <li>Os aparelhos conectados (WhatsApp Web) saem e podem ser ligados de novo depois. Grupos ficam só no celular.</li>
              <li>A Meta cobra pelas mensagens do CRM no cartão da sua conta do WhatsApp. O que você manda pelo celular continua grátis.</li>
            </ul>
            {error && <p role="alert" style={{ color: '#F87171', fontSize: 13.5 }}>{error}</p>}
            <button onClick={start} disabled={step !== 'ready'} style={{ ...button, opacity: step === 'ready' ? 1 : .6 }}>{step !== 'ready' && <Loader2 size={16} className="animate-spin" />}{step === 'busy' ? 'Aguardando a janela da Meta…' : 'Conectar com a Meta'}</button>
            <a href="/integrations" style={{ display: 'block', textAlign: 'center', marginTop: 14, fontSize: 13, color: 'var(--ink-3)' }}>Voltar</a>
          </>
        )}
      </section>
    </main>
  )
}
