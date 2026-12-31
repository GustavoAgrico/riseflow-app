import React, { useEffect, useState } from 'react'
import { Loader2, MessageCircle, Copy, Check, Smartphone } from 'lucide-react'
import { connectWhatsAppCloud, getWhatsAppCloudStatus, whatsappCloudErrorMessage } from '@services/whatsappCloudService'
import { ModalBase, HelpAccordion } from './ModalBase'
import { API_ORIGIN } from '@services/api'

// WhatsApp oficial: pelo fluxo da Meta (mesmo número no celular, quando liberado no servidor)
// ou com os dados copiados do painel da Meta.
export const WhatsAppCloudModal = ({ onClose, onSuccess }) => {
  const [phoneNumberId, setPhoneNumberId] = useState('')
  const [token, setToken] = useState('')
  const [wabaId, setWabaId] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [signup, setSignup] = useState(false)
  const [done, setDone] = useState(null) // conectou com avisos

  useEffect(() => { getWhatsAppCloudStatus().then((s) => setSignup(Boolean(s?.signup))).catch(() => {}) }, [])
  const webhookUrl = `${API_ORIGIN || window.location.origin}/api/webhook/whatsapp`
  const copyWebhook = () => navigator.clipboard?.writeText(webhookUrl).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800) })

  const handleSave = async () => {
    if (!phoneNumberId.trim() || !token.trim()) { setError('Preencha o ID do número e o token.'); return }
    setSaving(true); setError('')
    try {
      const r = await connectWhatsAppCloud(phoneNumberId.trim(), token.trim(), wabaId.trim() || undefined)
      const cfg = { phone_number_id: phoneNumberId.trim(), display_number: r.displayNumber, verified_name: r.verifiedName }
      if (r.warnings?.length) { setDone({ cfg, warnings: r.warnings }); setSaving(false) } else onSuccess(cfg)
    } catch (err) { setError(whatsappCloudErrorMessage(err)); setSaving(false) }
  }

  const base = { onClose: done ? () => onSuccess(done.cfg) : onClose, title: 'WhatsApp oficial', icon: <MessageCircle size={22} color="#25D366" />, iconBg: 'rgba(37,211,102,0.15)' }
  if (done) return (
    <ModalBase {...base}>
      <p className="text-sm text-slate-300 mb-3">{done.cfg.display_number || 'Número'} conectado. Falta ajustar:</p>
      <ul className="list-disc pl-5 space-y-2 mb-5">{done.warnings.map((w) => <li key={w} className="text-xs text-yellow-400 leading-relaxed">{w}</li>)}</ul>
      <button className="btn-primary w-full" onClick={() => onSuccess(done.cfg)}>Entendi</button>
    </ModalBase>
  )

  const input = (id, label, value, set, extra) => (
    <div className="mb-3">
      <label htmlFor={id} className="block text-xs text-slate-400 mb-1.5">{label}</label>
      <input id={id} value={value} onChange={(e) => set(e.target.value)} className="input-field font-mono text-xs" autoComplete="off" {...extra} />
    </div>
  )
  return (
    <ModalBase {...base}>
      <div className="max-h-[68vh] overflow-y-auto pr-1">
        {signup && (
          <div className="mb-5 pb-5 border-b border-white/10">
            <p className="text-xs text-slate-400 leading-relaxed mb-3">Continue usando o WhatsApp Business no celular e atenda também pelo CRM, com o mesmo número.</p>
            <a href="/whatsapp/conectar" className="btn-primary w-full flex items-center justify-center gap-2"><Smartphone size={15} /> Usar o número do meu celular</a>
            <p className="text-[11px] text-slate-500 text-center mt-4">ou use os dados do painel da Meta</p>
          </div>
        )}
        <p className="text-xs text-slate-400 leading-relaxed mb-4">Com o oficial, você dispara com modelos aprovados pela Meta, com muito menos risco de bloqueio. A Meta cobra pelas mensagens no cartão da sua conta. Um número ligado por aqui deixa de funcionar no aplicativo do celular.</p>
        <HelpAccordion
          title="Onde pego esses dados na Meta?"
          steps={[
            'Em developers.facebook.com, abra o app e adicione o produto WhatsApp',
            'Em WhatsApp → Configuração da API, copie a identificação do número e a da conta (WABA)',
            'Crie um token permanente em Configurações da empresa → Usuários do sistema, com as permissões whatsapp_business_messaging e whatsapp_business_management',
            'Em WhatsApp → Configuração, cole o endereço abaixo e o token de verificação do servidor',
            'Assine os campos messages, message_template_status_update e account_update',
            'Cadastre o cartão no WhatsApp Manager para enviar modelos',
          ]}
          links={[{ label: 'Abrir Meta for Developers', url: 'https://developers.facebook.com/apps' }, { label: 'Abrir WhatsApp Manager', url: 'https://business.facebook.com/wa/manage/home/' }]}
        />
        <div className="mb-4">
          <label className="block text-xs text-slate-400 mb-1.5">Endereço dos avisos (webhook)</label>
          <div className="flex items-center gap-2">
            <input value={webhookUrl} readOnly className="input-field font-mono text-xs flex-1" onFocus={(e) => e.target.select()} />
            <button onClick={copyWebhook} className="p-2 glass rounded-xl hover:border-white/20 transition-colors" title="Copiar">{copied ? <Check size={14} className="text-brand-green" /> : <Copy size={14} className="text-slate-400" />}</button>
          </div>
        </div>
        {input('wa-phone-id', 'Identificação do número de telefone', phoneNumberId, setPhoneNumberId, { placeholder: 'Só números. Não é o telefone', inputMode: 'numeric' })}
        {input('wa-token', 'Token de acesso', token, setToken, { type: 'password', placeholder: 'EAA…' })}
        {input('wa-waba', 'Identificação da conta do WhatsApp (WABA)', wabaId, setWabaId, { placeholder: 'Necessária para os modelos aprovados', inputMode: 'numeric' })}
        {error && <p role="alert" className="text-xs text-red-400 mb-3 px-1">{error}</p>}
        <button onClick={handleSave} disabled={saving} className="btn-primary w-full flex items-center justify-center gap-2 disabled:opacity-50">
          {saving && <Loader2 size={14} className="animate-spin" />}{saving ? 'Conferindo na Meta…' : 'Conectar'}
        </button>
      </div>
    </ModalBase>
  )
}
