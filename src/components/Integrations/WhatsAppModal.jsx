import React, { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { X, Wifi, WifiOff, RefreshCw, CheckCircle, Loader2, MessageCircle, Smartphone, QrCode, Copy, Check } from 'lucide-react'
import { connectInstance, getInstanceStatus, getInstanceQr, requestPairCode } from '@/services/evolutionApi'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@context/AuthContext'
import { syncWhatsAppChats } from '@/services/chatService'
import clsx from 'clsx'

const INSTANCE = 'test'

const formatPhone = (raw = '') => {
  const n = String(raw).split('@')[0].replace(/\D/g, '')
  if (n.length === 13) return `+${n.slice(0,2)} (${n.slice(2,4)}) ${n.slice(4,9)}-${n.slice(9)}`
  if (n.length === 12) return `+${n.slice(0,2)} (${n.slice(2,4)}) ${n.slice(4,8)}-${n.slice(8)}`
  if (n.length >= 8) return `+${n}`
  return raw
}

const extractQR = (data) => {
  const raw =
    data?.base64 ??
    data?.qrcode?.base64 ??
    data?.qrcode?.code ??
    data?.code ??
    null
  if (!raw || typeof raw !== 'string' || raw.length < 50) return null
  return raw.startsWith('data:') ? raw : `data:image/png;base64,${raw}`
}

/* Parses fetchInstances response — handles both old and new Evolution API shapes */
const parseStatus = (data) => {
  const instances = Array.isArray(data) ? data : (data ? [data] : [])
  const inst =
    instances.find(i =>
      i.instance?.instanceName === INSTANCE ||
      i.instanceName           === INSTANCE ||
      i.name                   === INSTANCE
    ) ?? instances[0]

  const state =
    inst?.instance?.state  ??
    inst?.instance?.status ??
    inst?.state            ??
    inst?.status           ??
    ''

  const isOpen = state === 'open'

  const owner =
    inst?.instance?.profileName ??
    inst?.instance?.owner       ??
    inst?.instance?.wuid        ??
    inst?.profileName           ??
    inst?.owner                 ??
    ''

  return { state, isOpen, number: owner ? formatPhone(owner) : '' }
}

const errText = (err) => err?.response?.data?.error || err?.message || 'Não foi possível falar com o servidor do WhatsApp.'

/* (11) 91234-5678 enquanto digita; números de fora do Brasil ficam como vieram. */
export const maskPhone = (raw = '') => {
  if (String(raw).trim().startsWith('+') && !String(raw).replace(/\D/g, '').startsWith('55')) return raw
  let d = String(raw).replace(/\D/g, '')
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2)
  d = d.slice(0, 11)
  if (d.length <= 2) return d
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`
  const cut = d.length === 11 ? 7 : 6
  return `(${d.slice(0, 2)}) ${d.slice(2, cut)}-${d.slice(cut)}`
}

const Steps = ({ items }) => (
  <ol className="space-y-2 w-full">
    {items.map((t, i) => (
      <li key={i} className="flex items-start gap-2.5">
        <span className="w-5 h-5 rounded-full bg-green-500/20 text-green-400 text-[11px] flex items-center justify-center font-bold shrink-0">{i + 1}</span>
        <span className="text-[13px] text-slate-300 leading-snug">{t}</span>
      </li>
    ))}
  </ol>
)

export const WhatsAppModal = ({ onClose, onSuccess }) => {
  const { user } = useAuth()
  const navigate  = useNavigate()

  // pairing | syncing | connected
  const [step, setStep]       = useState('pairing')
  const [method, setMethod]   = useState('code') // 'code' (digita no celular) | 'qr'
  const [busy, setBusy]       = useState(false)
  const [error, setError]     = useState('')
  const [qrCode, setQrCode]   = useState(null)
  const [phone, setPhone]     = useState('')
  const [code, setCode]       = useState(null)
  const [copied, setCopied]   = useState(false)
  const [reconnecting, setReconnecting] = useState(false)
  const [phoneNumber, setPhoneNumber]   = useState('')
  const [syncMessage, setSyncMessage]   = useState('')

  const mountedRef = useRef(true)
  const doneRef    = useRef(false)

  /* ── Conectou: salva e importa as conversas ── */
  const handleConnected = async (number) => {
    if (!mountedRef.current || doneRef.current) return
    doneRef.current = true
    setPhoneNumber(number)
    setStep('syncing')
    setSyncMessage('Importando suas conversas do WhatsApp...')

    if (user) {
      // Mantém as configurações já salvas do canal (horário, resposta automática…).
      const { data: row } = await supabase.from('integrations').select('config').eq('user_id', user.id).eq('type', 'whatsapp').maybeSingle()
      const { error: dbError } = await supabase.from('integrations').upsert({
        user_id: user.id, type: 'whatsapp', status: 'connected',
        config: { ...(row?.config ?? {}), instance: INSTANCE, number },
        connected_at: new Date().toISOString(),
      }, { onConflict: 'user_id,type' })
      if (dbError) console.error('[WhatsApp] integrations error:', dbError.message)

      try {
        const count = await syncWhatsAppChats(user.id, (msg) => { if (mountedRef.current) setSyncMessage(msg) })
        if (mountedRef.current) setSyncMessage(count > 0 ? `${count} conversas importadas!` : 'WhatsApp conectado! Sem conversas anteriores.')
      } catch (err) {
        console.error('[WhatsApp] sync error:', err)
        if (mountedRef.current) setSyncMessage('WhatsApp conectado! Conversas disponíveis no Chat.')
      }
    }
    if (mountedRef.current) setStep('connected')
  }

  /* ── QR Code ── */
  const loadQr = async () => {
    setBusy(true); setError(''); setQrCode(null)
    try {
      const data = await connectInstance()
      if (!mountedRef.current) return
      const qr = extractQR(data)
      if (qr) setQrCode(qr)
      else if (!data?.connected && data?.instance?.state !== 'reconnecting') setError('O WhatsApp demorou para gerar o QR Code. Tente de novo.')
    } catch (err) {
      if (mountedRef.current) setError(errText(err))
    } finally {
      if (mountedRef.current) setBusy(false)
    }
  }

  /* ── Código para digitar no celular ── */
  const askCode = async (e) => {
    e?.preventDefault()
    setBusy(true); setError(''); setCode(null)
    try {
      const data = await requestPairCode(phone)
      if (mountedRef.current && data?.code) setCode(data.code)
    } catch (err) {
      if (mountedRef.current) setError(errText(err))
    } finally {
      if (mountedRef.current) setBusy(false)
    }
  }

  const copyCode = async () => {
    try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { /* sem permissão */ }
  }

  const changeMethod = (m) => {
    setMethod(m); setError('')
    if (m === 'qr' && !qrCode && !busy) loadQr()
  }

  /* ── Acompanha a conexão a cada 3 s; o QR troca sozinho quando o WhatsApp gera outro ── */
  useEffect(() => {
    if (step !== 'pairing') return
    const waiting = Boolean(code || qrCode)
    const tick = async () => {
      try {
        const { state, isOpen, number } = parseStatus(await getInstanceStatus())
        if (!mountedRef.current) return
        setReconnecting(state === 'reconnecting')
        if (isOpen) return handleConnected(number)
        if (!waiting || busy || state === 'reconnecting') return
        const { base64, status } = await getInstanceQr()
        if (!mountedRef.current || status === 'connected') return
        if (base64) { if (qrCode) setQrCode(base64) }
        // Sem QR no servidor: o prazo acabou (cerca de 3 min) ou o celular acabou de aceitar.
        else {
          const again = parseStatus(await getInstanceStatus())
          if (!mountedRef.current || again.isOpen || again.state === 'reconnecting') return
          setQrCode(null)
          if (code) { setCode(null); setError('O código venceu. Gere outro, ele vale por cerca de 3 minutos.') }
          else setError('O QR Code venceu. Gere outro quando estiver com o celular na mão.')
        }
      } catch { /* oscilou: tenta no próximo ciclo */ }
    }
    tick()
    const id = setInterval(tick, 3000)
    return () => clearInterval(id)
  }, [step, busy, Boolean(code), Boolean(qrCode)]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const finish = (path) => {
    onSuccess?.({ instance: INSTANCE, number: phoneNumber })
    onClose()
    if (path) navigate(path)
  }
  const handleConcluir = () => finish()
  const handleGoToChat = () => finish('/chat')

  /* ── Render ── */
  return (
    <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
      <div className="glass rounded-2xl p-6 w-full max-w-md animate-fade-in max-h-[92vh] overflow-y-auto">

        {/* Header */}
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-green-500/20 flex items-center justify-center">
              <MessageCircle size={20} className="text-green-400" />
            </div>
            <div>
              <h3 className="font-display font-bold text-brand-orange">Conectar WhatsApp</h3>
              <p className="text-xs text-slate-400">
                {step === 'syncing'   ? 'Importando conversas...' :
                 step === 'connected' ? 'Conectado com sucesso!'  :
                 'Você faz isso uma vez só. Se cair, volta sozinho.'}
              </p>
            </div>
          </div>
          {step !== 'syncing' && (
            <button onClick={onClose} aria-label="Fechar" className="p-2 hover:bg-white/10 rounded-lg transition-colors">
              <X size={18} className="text-slate-400" />
            </button>
          )}
        </div>

        {step === 'pairing' && reconnecting && (
          <div className="text-center py-10">
            <Loader2 size={40} className="text-brand-orange animate-spin mx-auto mb-4" />
            <p className="text-white font-medium mb-1">Seu WhatsApp já está pareado</p>
            <p className="text-sm text-slate-400">A conexão caiu e está voltando sozinha. Não precisa ler o QR de novo.</p>
          </div>
        )}

        {step === 'pairing' && !reconnecting && (
          <>
            <div role="tablist" aria-label="Como conectar" className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-white/5 border border-white/10 mb-5">
              {[['code', Smartphone, 'Código no celular'], ['qr', QrCode, 'QR Code']].map(([id, Icon, label]) => (
                <button key={id} type="button" role="tab" aria-selected={method === id} onClick={() => changeMethod(id)}
                  className={clsx('py-2 rounded-lg text-sm font-medium flex items-center justify-center gap-2 transition-all',
                    method === id ? 'bg-brand-orange text-white' : 'text-slate-400 hover:text-white')}>
                  <Icon size={14} /> {label}
                </button>
              ))}
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-red-400/25 bg-red-500/10 p-3 mb-4" role="alert">
                <WifiOff size={14} className="text-red-400 shrink-0 mt-0.5" />
                <p className="text-xs text-red-200 leading-relaxed">{error}</p>
              </div>
            )}

            {/* ── Código ── */}
            {method === 'code' && !code && (
              <form onSubmit={askCode}>
                <label htmlFor="wa-phone" className="block text-xs text-slate-400 mb-1.5">Número do WhatsApp que vai atender</label>
                <input id="wa-phone" type="tel" inputMode="tel" autoComplete="tel" autoFocus value={phone}
                  onChange={e => setPhone(maskPhone(e.target.value))} placeholder="(11) 91234-5678" className="input-field mb-3" />
                <button type="submit" disabled={busy || phone.replace(/\D/g, '').length < 10}
                  className="btn-primary w-full flex items-center justify-center gap-2 disabled:opacity-50">
                  {busy ? <><Loader2 size={14} className="animate-spin" /> Pedindo ao WhatsApp...</> : 'Gerar código'}
                </button>
                <p className="text-xs text-slate-500 mt-3 leading-relaxed">Sem câmera: você digita 8 caracteres no seu celular. Funciona mesmo abrindo o CRM pelo próprio celular.</p>
              </form>
            )}
            {method === 'code' && code && (
              <div className="flex flex-col items-center">
                <button type="button" onClick={copyCode} title="Copiar código"
                  className="w-full rounded-2xl border border-green-500/30 bg-green-500/10 py-5 mb-5 flex items-center justify-center gap-3 hover:bg-green-500/15 transition-all">
                  <span className="font-mono text-3xl font-bold tracking-[0.18em] text-white">{code.slice(0, 4)}-{code.slice(4)}</span>
                  {copied ? <Check size={16} className="text-green-400" /> : <Copy size={16} className="text-slate-400" />}
                </button>
                <Steps items={[
                  'No celular, abra o WhatsApp → menu ⋮ (ou Configurações, no iPhone)',
                  'Toque em Aparelhos conectados → Conectar um aparelho',
                  'Toque em Conectar com número de telefone',
                  'Digite o código acima',
                ]} />
                <div className="flex items-center justify-between w-full mt-5">
                  <span className="flex items-center gap-1.5 text-xs text-slate-400"><Loader2 size={12} className="animate-spin text-green-400" /> Esperando o celular...</span>
                  <button type="button" onClick={() => { setCode(null); setError('') }} className="text-xs text-brand-orange hover:text-orange-400">Trocar número</button>
                </div>
              </div>
            )}

            {/* ── QR Code ── */}
            {method === 'qr' && (
              <div className="flex flex-col items-center">
                {qrCode ? (
                  <div className="bg-white p-3 rounded-2xl mb-5"><img src={qrCode} alt="QR Code do WhatsApp" className="w-52 h-52 block" /></div>
                ) : busy ? (
                  <div className="py-16 text-center"><Loader2 size={32} className="text-brand-orange animate-spin mx-auto mb-3" /><p className="text-sm text-slate-400">Gerando QR Code...</p></div>
                ) : (
                  <button type="button" onClick={loadQr} className="btn-primary w-full flex items-center justify-center gap-2 mb-5"><RefreshCw size={14} /> Gerar QR Code</button>
                )}
                {qrCode && (
                  <>
                    <Steps items={[
                      'No celular, abra o WhatsApp → menu ⋮ (ou Configurações, no iPhone)',
                      'Toque em Aparelhos conectados → Conectar um aparelho',
                      'Aponte a câmera para o QR Code. Ele se renova sozinho aqui na tela',
                    ]} />
                    <span className="flex items-center gap-1.5 text-xs text-slate-400 mt-5 self-start"><Loader2 size={12} className="animate-spin text-green-400" /> Esperando o celular...</span>
                  </>
                )}
              </div>
            )}
          </>
        )}

        {/* ── Syncing: importing conversations ── */}
        {step === 'syncing' && (
          <div className="text-center py-8">
            <div className="w-12 h-12 border-2 border-brand-orange border-t-transparent rounded-full animate-spin mx-auto mb-4" />
            <p className="text-white font-medium mb-2">Importando conversas</p>
            <p className="text-slate-400 text-sm leading-relaxed">{syncMessage}</p>
          </div>
        )}

        {/* ── Connected ── */}
        {step === 'connected' && (
          <div className="text-center py-6">
            <CheckCircle size={52} className="text-green-500 mx-auto mb-4" />
            <h4 className="font-display font-bold text-xl text-white mb-2">
              WhatsApp Conectado!
            </h4>
            {syncMessage && (
              <p className={clsx(
                'text-sm mb-3',
                /(importad|conectado|sucesso)/i.test(syncMessage) ? 'text-green-400' : 'text-slate-400'
              )}>
                {syncMessage}
              </p>
            )}
            {phoneNumber && (
              <div className="flex items-center gap-2 justify-center mb-6">
                <Wifi size={14} className="text-green-400" />
                <p className="text-slate-300 font-mono text-sm">{phoneNumber}</p>
              </div>
            )}
            <div className="flex gap-3">
              <button onClick={handleConcluir} className="flex-1 py-2.5 glass rounded-xl text-sm text-slate-300 hover:text-white transition-all">
                Concluir
              </button>
              <button onClick={handleGoToChat} className="btn-primary flex-1 justify-center">
                Ir para o Chat →
              </button>
            </div>
          </div>
        )}

      </div>
    </div>
  )
}
