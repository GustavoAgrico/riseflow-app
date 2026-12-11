// Agente de Ligação com motor próprio (server/voiceAgent, /api/voice-agent).
// Voz em tempo real (Gemini Live com a chave Google da conta) + telefonia pelo servidor
// (Asterisk + número SIP da operadora). Teste pelo microfone do navegador via Socket.io.
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { PhoneCall, Mic, MicOff, Save, Loader2, Wrench, Bot, Radio, Settings2, ListChecks, ChevronDown, ChevronRight, Phone } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Layout } from '@components/Layout/Layout'
import { Segmented } from '@components/motion'
import { useUndoToast } from '@components/UndoToast'
import api from '@services/api'
import socket from '@services/socket'
import { useAuth } from '@context/AuthContext'
import AgentTemplates from '@components/Agents/AgentTemplates'
import { GUIDE_PLACEHOLDER } from '@constants/agentTemplates'

const F = "'DM Sans', sans-serif"
const C = { card: 'var(--card)', bd: 'var(--border)', tx: 'var(--ink-1)', mut: 'var(--ink-3)', org: '#FF6B35', pur: '#7C3AED', green: '#22C55E', red: '#EF4444', yellow: '#EAB308', cyan: '#22D3EE' }
const inputStyle = { width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: 10, border: `1px solid ${C.bd}`, background: 'var(--bg)', color: C.tx, fontFamily: F, fontSize: 13.5 }
const label = { fontSize: 12, fontWeight: 700, color: C.mut, display: 'block', marginBottom: 4 }
const errMsg = (e, fb) => e?.response?.data?.error || fb

const PURPOSES = [['qualificar', 'Qualificar e agendar'], ['confirmar', 'Confirmar agendamento'], ['reativar', 'Reativar cliente']]
const PURPOSE_LABEL = Object.fromEntries(PURPOSES)
const OUTCOME = {
  agendado: ['Agendou', C.green], remarcado: ['Remarcou', C.green], confirmado: ['Confirmou', C.green], cancelado: ['Cancelou', '#94A3B8'],
  interessado: ['Interessado', C.cyan], retornar: ['Retornar', C.yellow], sem_interesse: ['Sem interesse', '#94A3B8'], nao_ligar: ['Não ligar', C.red],
  caixa_postal: ['Caixa postal', '#94A3B8'], numero_errado: ['Nº errado', '#94A3B8'], nao_atendeu: ['Não atendeu', '#94A3B8'],
}
const TOOL_LABEL = {
  ver_horarios_livres: 'consultou a agenda', marcar_horario: 'marcou o horário', confirmar_presenca: 'confirmou a presença', remarcar_horario: 'remarcou',
  cancelar_horario: 'cancelou o horário', chamar_atendente: 'pediu retorno da equipe', registrar_resultado: 'registrou o resultado', encerrar_ligacao: 'desligou',
}
const DAYS = [['1-5', 'Segunda a sexta'], ['1-6', 'Segunda a sábado'], ['0-6', 'Todos os dias']]
const fmtDur = (s) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '—')

const DEMO = {
  config: { enabled: true, assistant_name: 'Ana', business_name: 'Clínica Bella', voice: 'Kore', pitch: 'Estética facial e corporal.', questions: '', extra_info: '', auto_qualify: true, auto_confirm: true, auto_reactivate: false, reactivate_after_days: 90, call_days: '1-5', call_start: '09:00', call_end: '18:00', max_per_day: 30, max_minutes: 6, test_numbers: '', sip_host: 'sip.operadora.com.br', sip_port: 5060, sip_user: '1133334444', sip_caller_id: '551133334444', sip_pass_set: true, sip_pass_hint: '••••42' },
  telephony: { installed: true, registered: true, text: 'Número conectado à operadora.' },
  schedulingReady: true,
  voices: { Kore: 'feminina, firme', Aoede: 'feminina, leve', Puck: 'masculina, animada' },
  stats: { calls_7d: 48, answered_7d: 31, booked_7d: 9, confirmed_7d: 14 },
  calls: [
    { id: 'd1', purpose: 'confirmar', outcome: 'confirmado', client_name: 'Maria Souza', to_number: '+5511988887777', duration_secs: 52, status: 'done', summary: 'Confirmou a limpeza de pele de amanhã às 10h.', created_at: new Date().toISOString(), transcript: [{ role: 'agent', message: 'Oi, Maria! Aqui é a Ana, assistente virtual da Clínica Bella.' }, { role: 'user', message: 'Oi, tudo bem?' }] },
    { id: 'd2', purpose: 'qualificar', outcome: 'agendado', client_name: 'Joana Lima', to_number: '+5511977776666', duration_secs: 184, score: 82, status: 'done', summary: 'Quer tratar manchas; marcou avaliação na quinta.', created_at: new Date().toISOString(), transcript: [] },
  ],
}

// ── Peças ─────────────────────────────────────────────────────────────────────
function Card({ children, style, glow }) {
  return <section style={{ background: C.card, border: `1px solid ${glow ? `${glow}66` : C.bd}`, borderRadius: 16, padding: 16, ...style }}>{children}</section>
}
function Title({ icon: Icon, children, hint }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 7 }}>{Icon && <Icon size={15} color={C.org} />}{children}</h3>
      {hint && <p style={{ margin: '3px 0 0', fontSize: 12, color: C.mut }}>{hint}</p>}
    </div>
  )
}
function Btn({ children, primary, danger, ...p }) {
  return (
    <button type="button" {...p} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 10, border: primary || danger ? 'none' : `1px solid ${C.bd}`, background: primary ? C.org : danger ? C.red : 'var(--bg)', color: primary || danger ? '#fff' : C.tx, fontFamily: F, fontSize: 13, fontWeight: 700, cursor: p.disabled ? 'default' : 'pointer', opacity: p.disabled ? 0.6 : 1, ...p.style }}>
      {children}
    </button>
  )
}
function Switch({ on, onChange, label: l }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={l} onClick={() => onChange(!on)}
      style={{ width: 46, height: 26, borderRadius: 99, border: 'none', background: on ? C.green : 'var(--border)', position: 'relative', cursor: 'pointer', flexShrink: 0 }}>
      <span style={{ position: 'absolute', top: 3, left: on ? 23 : 3, width: 20, height: 20, borderRadius: 99, background: '#fff', transition: 'left .2s' }} />
    </button>
  )
}
const Field = ({ l, children, style }) => <label style={{ display: 'block', ...style }}><span style={label}>{l}</span>{children}</label>
const Toggle = ({ on, onChange, title, hint }) => (
  <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', padding: '8px 0' }}>
    <Switch on={on} onChange={onChange} label={title} />
    <div><p style={{ margin: 0, fontSize: 13.5, fontWeight: 700 }}>{title}</p><p style={{ margin: '2px 0 0', fontSize: 12, color: C.mut }}>{hint}</p></div>
  </div>
)

// ── Áudio do navegador ────────────────────────────────────────────────────────
// Microfone → PCM 16 kHz (o que o motor espera). Voz do agente: PCM 24 kHz tocado em fila.
async function openMic(onChunk) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
  const ctx = new AudioContext()
  const src = ctx.createMediaStreamSource(stream)
  const proc = ctx.createScriptProcessor(4096, 1, 1)
  const ratio = ctx.sampleRate / 16000
  proc.onaudioprocess = (e) => {
    const input = e.inputBuffer.getChannelData(0)
    const n = Math.floor(input.length / ratio)
    const out = new Int16Array(n)
    for (let i = 0; i < n; i++) out[i] = Math.max(-1, Math.min(1, input[Math.floor(i * ratio)])) * 0x7fff
    onChunk(out.buffer)
  }
  src.connect(proc)
  proc.connect(ctx.destination) // necessário para o navegador processar; a saída fica muda
  return { stop() { proc.disconnect(); src.disconnect(); stream.getTracks().forEach(t => t.stop()); ctx.close() } }
}
function makePlayer() {
  const ctx = new AudioContext()
  let next = 0
  const live = new Set()
  return {
    play(data) {
      const bytes = data instanceof ArrayBuffer ? data : data?.buffer
      if (!bytes) return
      const i16 = new Int16Array(bytes.slice(0, bytes.byteLength - (bytes.byteLength % 2)))
      const f = new Float32Array(i16.length)
      for (let i = 0; i < i16.length; i++) f[i] = i16[i] / 32768
      const buf = ctx.createBuffer(1, f.length, 24000)
      buf.copyToChannel(f, 0)
      const s = ctx.createBufferSource()
      s.buffer = buf
      s.connect(ctx.destination)
      const at = Math.max(ctx.currentTime + 0.04, next)
      s.start(at)
      next = at + buf.duration
      live.add(s)
      s.onended = () => live.delete(s)
    },
    clear() { live.forEach(s => { try { s.stop() } catch { /* já parou */ } }); live.clear(); next = 0 },
    close() { this.clear(); ctx.close() },
  }
}

// ── Configuração ──────────────────────────────────────────────────────────────
function ConfigForm({ cfg, set, voices, schedulingReady, onSave, saving }) {
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <AgentTemplates target="ligacao" cfg={cfg} onApply={set} />
      <Card>
        <Title icon={Bot} hint="Como o agente se apresenta. Ele sempre diz que é uma assistente virtual.">Quem liga</Title>
        <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
          <Field l="Nome da empresa"><input style={inputStyle} value={cfg.business_name} onChange={e => set({ business_name: e.target.value })} placeholder="Clínica Bella" /></Field>
          <Field l="Nome da assistente"><input style={inputStyle} value={cfg.assistant_name} onChange={e => set({ assistant_name: e.target.value })} /></Field>
          <Field l="Voz">
            <select style={inputStyle} value={cfg.voice} onChange={e => set({ voice: e.target.value })}>
              {Object.entries(voices).map(([v, d]) => <option key={v} value={v}>{v} ({d})</option>)}
            </select>
          </Field>
        </div>
        <Field l="Sobre a empresa e a oferta (o que o agente pode contar na ligação)" style={{ marginTop: 10 }}>
          <textarea style={{ ...inputStyle, minHeight: 150, resize: 'vertical' }} value={cfg.pitch} onChange={e => set({ pitch: e.target.value })} placeholder={GUIDE_PLACEHOLDER} />
        </Field>
        <Field l="O que descobrir ao qualificar (uma pergunta por linha; vazio = perguntas do seu nicho)" style={{ marginTop: 10 }}>
          <textarea style={{ ...inputStyle, minHeight: 70, resize: 'vertical' }} value={cfg.questions} onChange={e => set({ questions: e.target.value })} placeholder={'Qual tratamento procura?\nPara quando?'} />
        </Field>
        <Field l="Outras informações (pagamento, estacionamento…)" style={{ marginTop: 10 }}>
          <textarea style={{ ...inputStyle, minHeight: 50, resize: 'vertical' }} value={cfg.extra_info} onChange={e => set({ extra_info: e.target.value })} />
        </Field>
        <p style={{ margin: '10px 0 0', fontSize: 12, color: schedulingReady ? C.mut : C.yellow }}>
          {schedulingReady
            ? <>Serviços, horários e endereço vêm do <Link to="/agente-agendamento" style={{ color: C.org }}>Agente de Agendamento</Link>: o agente marca direto na agenda durante a ligação.</>
            : <>Sem serviços no <Link to="/agente-agendamento" style={{ color: C.org }}>Agente de Agendamento</Link>, o agente não marca horário: ele combina um retorno e cria uma tarefa.</>}
        </p>
      </Card>

      <Card>
        <Title icon={ListChecks} hint="O agente liga sozinho, uma ligação por vez, dentro do horário abaixo.">Ligações automáticas</Title>
        <Toggle on={cfg.auto_confirm} onChange={v => set({ auto_confirm: v })} title="Confirmar agendamentos da véspera" hint="Liga para quem tem horário amanhã e ainda não confirmou. Se a pessoa não puder, remarca ou cancela." />
        <Toggle on={cfg.auto_qualify} onChange={v => set({ auto_qualify: v })} title="Qualificar leads novos" hint="Liga para leads dos últimos 7 dias, entende a necessidade, dá a nota e marca horário se houver interesse." />
        <Toggle on={cfg.auto_reactivate} onChange={v => set({ auto_reactivate: v })} title="Reativar clientes antigos" hint="Liga para quem comprou e sumiu, oferece um retorno e agenda." />
        {cfg.auto_reactivate && (
          <Field l="Considerar sumido depois de (dias)" style={{ maxWidth: 240, marginTop: 4 }}>
            <input style={inputStyle} type="number" min={15} value={cfg.reactivate_after_days} onChange={e => set({ reactivate_after_days: e.target.value })} />
          </Field>
        )}
        <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', marginTop: 12 }}>
          <Field l="Dias"><select style={inputStyle} value={cfg.call_days} onChange={e => set({ call_days: e.target.value })}>{DAYS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
          <Field l="Das"><input type="time" style={inputStyle} value={cfg.call_start} onChange={e => set({ call_start: e.target.value })} /></Field>
          <Field l="Até"><input type="time" style={inputStyle} value={cfg.call_end} onChange={e => set({ call_end: e.target.value })} /></Field>
          <Field l="Máximo por dia"><input type="number" min={1} style={inputStyle} value={cfg.max_per_day} onChange={e => set({ max_per_day: e.target.value })} /></Field>
          <Field l="Duração máxima (min)"><input type="number" min={2} max={15} style={inputStyle} value={cfg.max_minutes} onChange={e => set({ max_minutes: e.target.value })} /></Field>
        </div>
        <Field l="Modo teste: só ligar para estes números (separados por vírgula; vazio = todos)" style={{ marginTop: 10 }}>
          <input style={inputStyle} value={cfg.test_numbers} onChange={e => set({ test_numbers: e.target.value })} placeholder="11 98888-7777" />
        </Field>
        <p style={{ margin: '8px 0 0', fontSize: 12, color: C.mut }}>Quem pedir na ligação para não ser mais contatado sai da lista (LGPD) e não recebe novas ligações de venda.</p>
      </Card>

      <div style={{ position: 'sticky', bottom: 12, display: 'flex', justifyContent: 'flex-end' }}>
        <Btn primary onClick={onSave} disabled={saving}>{saving ? <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <Save size={14} />} Salvar</Btn>
      </div>
    </div>
  )
}

// ── Celular de teste (app grátis de ligação pela internet) ────────────────────
function TestPhone({ phone, installed, onActivate, onCall, isDemoMode }) {
  const [show, setShow] = useState(false)
  const [form, setForm] = useState({ purpose: 'qualificar', name: 'Maria' })
  const [busy, setBusy] = useState(false)
  const row = (k, v, secret) => (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
      <span style={{ width: 120, color: C.mut }}>{k}</span>
      <code style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{secret && !show ? '••••••••••••' : v}</code>
      {secret && <Btn onClick={() => setShow(s => !s)} style={{ padding: '4px 10px' }}>{show ? 'Ocultar' : 'Mostrar'}</Btn>}
    </div>
  )
  return (
    <Card glow={phone?.registered ? C.green : null}>
      <Title icon={Phone} hint="Ligação de verdade, de graça: o agente liga para um app no seu celular pela internet, passando pela mesma central de telefonia. Só não passa por operadora.">Celular de teste (app grátis)</Title>
      {!installed ? <p style={{ margin: 0, fontSize: 13, color: C.mut }}>Disponível quando o servidor de telefonia estiver instalado.</p>
        : !phone ? <Btn primary onClick={onActivate}>Ativar celular de teste</Btn>
          : (
            <div style={{ display: 'grid', gap: 10 }}>
              <p style={{ margin: 0, fontSize: 13.5, fontWeight: 700, color: phone.registered ? C.green : C.yellow }}>
                {phone.registered ? '● App conectado. Pode ligar.' : '○ App ainda não conectado.'}
              </p>
              <ol style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: C.mut, lineHeight: 1.6 }}>
                <li>Instale o <b>Linphone</b> ou o <b>Zoiper</b> (grátis) no celular.</li>
                <li>Adicione uma conta SIP com os dados abaixo (no Linphone: "Usar conta SIP"; transporte UDP).</li>
                <li>Quando aparecer "conectado" aqui, escolha o objetivo e toque em Ligar para o app.</li>
              </ol>
              <div style={{ display: 'grid', gap: 6, padding: 10, borderRadius: 10, background: 'var(--bg)', border: `1px solid ${C.bd}` }}>
                {row('Usuário', phone.user)}
                {row('Senha', phone.password, true)}
                {row('Domínio', `${phone.domain}:${phone.port}`)}
                {row('Transporte', phone.transport)}
              </div>
              <form onSubmit={async e => { e.preventDefault(); setBusy(true); await onCall(form); setBusy(false) }} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <Field l="Objetivo" style={{ minWidth: 190 }}>
                  <select style={inputStyle} value={form.purpose} onChange={e => setForm(f => ({ ...f, purpose: e.target.value }))}>{PURPOSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                </Field>
                <Field l="Nome de quem atende" style={{ minWidth: 150 }}>
                  <input style={inputStyle} value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
                </Field>
                <Btn primary type="submit" disabled={busy || (!phone.registered && !isDemoMode)}><PhoneCall size={14} /> Ligar para o app</Btn>
              </form>
            </div>
          )}
    </Card>
  )
}

// ── Telefonia ─────────────────────────────────────────────────────────────────
function Telephony({ cfg, set, tel, onSave, saving, pass, setPass, phoneCard }) {
  const color = tel.registered ? C.green : tel.installed ? C.yellow : C.mut
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {phoneCard}
      <Card glow={color}>
        <Title icon={Radio}>Situação</Title>
        <p style={{ margin: 0, fontSize: 13.5, fontWeight: 700, color }}>{tel.text}</p>
        {!tel.installed && <p style={{ margin: '6px 0 0', fontSize: 12, color: C.mut }}>O teste pelo microfone (aba Testar) já funciona. Para ligar para telefones, o servidor de telefonia precisa ser instalado no servidor do CRM.</p>}
      </Card>
      <Card>
        <Title icon={Settings2} hint="Contrate um número VoIP (SIP) em uma operadora brasileira. Ela envia servidor, usuário e senha. O custo costuma ser uma mensalidade baixa mais centavos por minuto.">Número SIP da operadora</Title>
        <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
          <Field l="Servidor SIP"><input style={inputStyle} value={cfg.sip_host || ''} onChange={e => set({ sip_host: e.target.value })} placeholder="sip.operadora.com.br" /></Field>
          <Field l="Porta"><input style={inputStyle} type="number" value={cfg.sip_port} onChange={e => set({ sip_port: e.target.value })} /></Field>
          <Field l="Usuário"><input style={inputStyle} value={cfg.sip_user || ''} onChange={e => set({ sip_user: e.target.value })} autoComplete="off" /></Field>
          <Field l={cfg.sip_pass_set ? `Senha (salva ${cfg.sip_pass_hint}; preencha só para trocar)` : 'Senha'}>
            <input style={inputStyle} type="password" value={pass} onChange={e => setPass(e.target.value)} autoComplete="new-password" />
          </Field>
          <Field l="Número que aparece para o cliente"><input style={inputStyle} value={cfg.sip_caller_id || ''} onChange={e => set({ sip_caller_id: e.target.value })} placeholder="11 3333-4444" /></Field>
        </div>
        <p style={{ margin: '10px 0 0', fontSize: 12, color: C.mut }}>A senha fica cifrada no banco e só é usada pelo servidor de telefonia. Ela nunca volta para esta tela.</p>
        <details style={{ marginTop: 12, fontSize: 12.5, lineHeight: 1.55 }} open={/twilio\.com$/i.test(cfg.sip_host || '')}>
          <summary style={{ cursor: 'pointer', fontWeight: 700 }}>Usando a Twilio? Passo a passo</summary>
          <ol style={{ margin: '8px 0 0', paddingLeft: 18, color: C.mut }}>
            <li>No console da Twilio, em <b>Voice → Settings → Geo permissions</b>, libere ligações para o <b>Brasil</b>.</li>
            <li>Tenha um número da Twilio (na conta de teste vem um grátis; número brasileiro exige cadastro de documentos na Twilio).</li>
            <li>Em <b>Elastic SIP Trunking → Trunks</b>, crie um trunk. Em <b>Termination</b>, escolha o endereço (fica algo como <code>meutrunk.pstn.twilio.com</code>) e, em <b>Authentication → Credential Lists</b>, crie usuário e senha.</li>
            <li>Aqui: <b>Servidor</b> = o endereço de Termination; <b>Porta</b> 5060; <b>Usuário</b> e <b>Senha</b> = os da Credential List; <b>Número</b> = o número da Twilio com o código do país (ex.: 1 415 555 0100).</li>
            <li>Conta de teste da Twilio só liga para números verificados nela, e antes da conversa toca um aviso pedindo para apertar uma tecla. Com saldo adicionado, o aviso some.</li>
          </ol>
        </details>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
          <Btn primary onClick={onSave} disabled={saving}>{saving ? <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <Save size={14} />} Salvar telefonia</Btn>
        </div>
      </Card>
    </div>
  )
}

// ── Teste pelo microfone ──────────────────────────────────────────────────────
function TestCall({ isDemoMode, showToast }) {
  const [purpose, setPurpose] = useState('qualificar')
  const [name, setName] = useState('Maria')
  const [live, setLive] = useState(false)
  const [busy, setBusy] = useState(false)
  const [lines, setLines] = useState([])
  const [result, setResult] = useState(null)
  const mic = useRef(null)
  const player = useRef(null)
  const end = useRef(null)
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'nearest' }) }, [lines])

  const cleanup = useCallback(() => {
    mic.current?.stop(); mic.current = null
    player.current?.close(); player.current = null
    setLive(false)
  }, [])

  useEffect(() => {
    const onAudio = (d) => player.current?.play(d)
    const onClear = () => player.current?.clear()
    const onLine = (l) => setLines(x => [...x, l])
    const onAction = (a) => setLines(x => [...x, { role: 'sistema', message: `${TOOL_LABEL[a.tool] || a.tool}${a.ok ? '' : ' (falhou)'}` }])
    const onEnded = () => setTimeout(cleanup, 300)
    const onResult = (r) => setResult(r.result)
    socket.on('voice:audio', onAudio); socket.on('voice:clear', onClear); socket.on('voice:line', onLine)
    socket.on('voice:action', onAction); socket.on('voice:ended', onEnded); socket.on('voice:result', onResult)
    return () => {
      socket.off('voice:audio', onAudio); socket.off('voice:clear', onClear); socket.off('voice:line', onLine)
      socket.off('voice:action', onAction); socket.off('voice:ended', onEnded); socket.off('voice:result', onResult)
      socket.emit('voice:stop'); cleanup()
    }
  }, [cleanup])

  const start = async () => {
    if (isDemoMode) { showToast('No modo demo o teste de voz fica desligado.'); return }
    setBusy(true); setLines([]); setResult(null)
    try {
      player.current = makePlayer()
      mic.current = await openMic((buf) => socket.emit('voice:audio', buf))
    } catch {
      cleanup(); setBusy(false)
      showToast('Não consegui usar o microfone. Libere o acesso no navegador.')
      return
    }
    socket.emit('voice:start', { purpose, name }, (res) => {
      setBusy(false)
      if (!res?.ok) { cleanup(); showToast(res?.error || 'O teste não começou.'); return }
      setLive(true)
    })
  }
  const stop = () => { socket.emit('voice:stop'); cleanup() }

  return (
    <Card>
      <Title icon={Mic} hint="Converse pelo microfone como se fosse o cliente atendendo. Nada é ligado nem gravado; horários marcados aqui saem como [Teste]. Use fone de ouvido para o agente não ouvir a própria voz.">Testar uma ligação</Title>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 12 }}>
        <Field l="Objetivo" style={{ minWidth: 200 }}>
          <select style={inputStyle} value={purpose} onChange={e => setPurpose(e.target.value)} disabled={live || busy}>{PURPOSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </Field>
        <Field l="Nome de quem atende" style={{ minWidth: 160 }}>
          <input style={inputStyle} value={name} onChange={e => setName(e.target.value)} disabled={live || busy} />
        </Field>
        {live
          ? <Btn danger onClick={stop}><MicOff size={14} /> Desligar</Btn>
          : <Btn primary onClick={start} disabled={busy}>{busy ? <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <PhoneCall size={14} />} Começar ligação de teste</Btn>}
      </div>
      {live && <p style={{ margin: '0 0 8px', fontSize: 12.5, color: C.green, fontWeight: 700 }}>● Em ligação. Pode falar.</p>}
      <div style={{ height: 300, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, padding: 10, borderRadius: 12, background: 'var(--bg)', border: `1px solid ${C.bd}` }} aria-live="polite">
        {!lines.length && <p style={{ margin: 'auto', fontSize: 13, color: C.mut, textAlign: 'center' }}>A transcrição aparece aqui durante a conversa.</p>}
        {lines.map((l, i) => l.role === 'sistema' ? (
          <p key={i} style={{ margin: 0, alignSelf: 'center', fontSize: 11.5, color: C.mut, display: 'flex', alignItems: 'center', gap: 5 }}><Wrench size={11} /> {l.message}</p>
        ) : (
          <div key={i} style={{ alignSelf: l.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '78%', padding: '8px 12px', borderRadius: 14, fontSize: 13.5, lineHeight: 1.45, background: l.role === 'user' ? `${C.green}22` : C.card, border: `1px solid ${C.bd}` }}>{l.message}</div>
        ))}
        <div ref={end} />
      </div>
      {result && (
        <p style={{ margin: '10px 0 0', fontSize: 13 }}>
          <b>Resultado:</b> {OUTCOME[result.resultado]?.[0] || result.resultado}{result.nota != null ? ` · nota ${result.nota}` : ''}{result.resumo ? ` · ${result.resumo}` : ''}
        </p>
      )}
    </Card>
  )
}

// ── Histórico ─────────────────────────────────────────────────────────────────
function Calls({ calls, onCall, canDial, onTestPhone }) {
  const [open, setOpen] = useState(null)
  const [form, setForm] = useState({ purpose: 'qualificar', phone: '', name: '' })
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <Card>
        <Title icon={Phone} hint={canDial ? 'Liga agora para um número (fica salvo como cliente no CRM).' : 'Para números de verdade: disponível depois de conectar o número SIP da operadora na aba Telefonia.'}>Ligar agora</Title>
        {!canDial && (
          <p style={{ margin: '0 0 12px', fontSize: 12.5, color: C.tx, background: `${C.cyan}14`, border: `1px solid ${C.cyan}44`, borderRadius: 10, padding: '8px 10px' }}>
            Quer testar agora, sem número? A ligação de teste vai para o app no seu celular ou computador (MicroSIP, Linphone, Zoiper).{' '}
            <button type="button" onClick={onTestPhone} style={{ border: 'none', background: 'none', color: C.cyan, fontWeight: 700, cursor: 'pointer', padding: 0, fontFamily: F, fontSize: 12.5 }}>Abrir “Ligar para o app” →</button>
          </p>
        )}
        <form onSubmit={e => { e.preventDefault(); onCall(form) }} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <Field l="Objetivo" style={{ minWidth: 180 }}>
            <select style={inputStyle} value={form.purpose} onChange={e => setForm(f => ({ ...f, purpose: e.target.value }))}>
              {PURPOSES.filter(([v]) => v !== 'confirmar').map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
          <Field l="Telefone" style={{ minWidth: 160 }}><input style={inputStyle} value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} placeholder="11 98888-7777" /></Field>
          <Field l="Nome" style={{ minWidth: 160 }}><input style={inputStyle} value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></Field>
          <Btn primary type="submit" disabled={!canDial || form.phone.replace(/\D/g, '').length < 10}><PhoneCall size={14} /> Ligar</Btn>
        </form>
      </Card>
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        {!calls.length && <p style={{ margin: 0, padding: 16, fontSize: 13, color: C.mut }}>Nenhuma ligação ainda.</p>}
        {calls.map((c, i) => {
          const [lbl, color] = OUTCOME[c.outcome] || (c.status === 'failed' ? ['Falhou', C.red] : [c.status === 'done' ? 'Concluída' : 'Em andamento', C.cyan])
          const isOpen = open === c.id
          return (
            <div key={c.id} style={{ borderTop: i ? `1px solid ${C.bd}` : 'none' }}>
              <button type="button" onClick={() => setOpen(isOpen ? null : c.id)} aria-expanded={isOpen}
                style={{ width: '100%', display: 'flex', gap: 12, alignItems: 'center', padding: '12px 16px', background: 'none', border: 'none', color: C.tx, fontFamily: F, textAlign: 'left', cursor: 'pointer', flexWrap: 'wrap' }}>
                {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                <div style={{ flex: 1, minWidth: 180 }}>
                  <p style={{ margin: 0, fontSize: 13.5, fontWeight: 700 }}>{c.client_name || c.to_number} <span style={{ color: C.mut, fontWeight: 500 }}>· {PURPOSE_LABEL[c.purpose] || c.purpose}</span></p>
                  <p style={{ margin: '2px 0 0', fontSize: 12, color: C.mut }}>{new Date(c.created_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} · {fmtDur(c.duration_secs)}{c.score != null ? ` · nota ${c.score}` : ''}{c.summary ? ` · ${c.summary}` : c.error ? ` · ${c.error}` : ''}</p>
                </div>
                <span style={{ fontSize: 11.5, fontWeight: 800, color, background: `${color}1f`, padding: '3px 9px', borderRadius: 99 }}>{lbl}</span>
              </button>
              {isOpen && (
                <div style={{ padding: '0 16px 14px 42px', display: 'grid', gap: 6 }}>
                  {c.next_step && <p style={{ margin: 0, fontSize: 12.5 }}><b>Próximo passo:</b> {c.next_step}</p>}
                  {(c.transcript || []).length ? c.transcript.map((l, j) => (
                    <p key={j} style={{ margin: 0, fontSize: 12.5 }}><b style={{ color: l.role === 'agent' ? C.org : C.cyan }}>{l.role === 'agent' ? 'Agente' : 'Cliente'}:</b> {l.message}</p>
                  )) : <p style={{ margin: 0, fontSize: 12.5, color: C.mut }}>Sem transcrição.</p>}
                </div>
              )}
            </div>
          )
        })}
      </Card>
    </div>
  )
}

// ── Página ────────────────────────────────────────────────────────────────────
export function VoiceAgent() {
  const { isDemoMode } = useAuth()
  const { toastEl, showToast } = useUndoToast()
  const [data, setData] = useState(null)
  const [cfg, setCfg] = useState(null)
  const [pass, setPass] = useState('')
  const [missing, setMissing] = useState(false)
  const [tab, setTab] = useState('config')
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    if (isDemoMode) { setData(DEMO); setCfg(DEMO.config); return }
    try {
      const { data: d } = await api.get('/voice-agent')
      setData(d); setCfg(d.config); setMissing(false)
    } catch (e) {
      if (e?.response?.data?.missingMigration) setMissing(true)
      else showToast(errMsg(e, 'Erro ao carregar o agente de ligação.'))
    }
  }, [isDemoMode, showToast])
  useEffect(() => { load() }, [load])
  useEffect(() => {
    if (isDemoMode) return undefined
    const onUpdate = () => load()
    socket.on('voice_call_update', onUpdate)
    return () => socket.off('voice_call_update', onUpdate)
  }, [isDemoMode, load])

  const set = (patch) => setCfg(c => ({ ...c, ...patch }))
  const save = async (patch = {}, ok = 'Salvo.') => {
    const next = { ...cfg, ...patch, ...(pass ? { sip_pass: pass } : {}) }
    if (isDemoMode) { setCfg(next); showToast(`${ok} (modo demo)`); return }
    setSaving(true)
    try {
      await api.put('/voice-agent', next)
      setPass('')
      await load()
      showToast(ok)
    } catch (e) { showToast(errMsg(e, 'Erro ao salvar.')) } finally { setSaving(false) }
  }
  const call = async (form) => {
    if (isDemoMode) { showToast('Ligação simulada (modo demo).'); return }
    try {
      await api.post('/voice-agent/call', form)
      showToast('Discando… o resultado aparece aqui quando a ligação terminar.')
      load()
    } catch (e) { showToast(errMsg(e, 'Não foi possível ligar.')) }
  }

  const activatePhone = async () => {
    if (isDemoMode) { showToast('Modo demo: celular de teste simulado.'); return }
    try { await api.post('/voice-agent/phone'); await load(); showToast('Celular de teste ativado. Configure o app com os dados abaixo.') } catch (e) { showToast(errMsg(e, 'Não foi possível ativar.')) }
  }
  const testCall = async (form) => {
    if (isDemoMode) { showToast('Ligação simulada (modo demo).'); return }
    try { await api.post('/voice-agent/test-call', form); showToast('Ligando para o app… atenda no celular.') } catch (e) { showToast(errMsg(e, 'Não foi possível ligar para o app.')) }
  }

  const subtitle = 'Liga para confirmar horários, qualificar leads e reativar clientes, com voz em tempo real'
  if (missing) {
    return (
      <Layout title="Agente de Ligação" subtitle={subtitle}>
        <Card glow={C.yellow} style={{ fontFamily: F, color: C.tx }}>
          <p style={{ margin: 0, fontWeight: 800 }}>Falta preparar o banco</p>
          <p style={{ margin: '6px 0 0', fontSize: 13, color: C.mut }}>Rode o arquivo <code>supabase/voice_agent.sql</code> no Supabase (SQL Editor) e recarregue esta página.</p>
        </Card>
      </Layout>
    )
  }
  if (!cfg) return <Layout title="Agente de Ligação" subtitle={subtitle}><Loader2 size={18} style={{ animation: 'spin 1s linear infinite' }} aria-label="Carregando" /></Layout>

  const tel = data?.telephony || { installed: false, registered: false, text: '' }
  const s = data?.stats || {}
  return (
    <Layout title="Agente de Ligação" subtitle={subtitle}>
      <div style={{ display: 'grid', gap: 14, fontFamily: F, color: C.tx }}>
        <Card glow={cfg.enabled ? C.green : null} style={{ padding: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
            <Switch label="Agente de ligação ligado" on={!!cfg.enabled} onChange={(v) => save({ enabled: v }, v ? 'Agente de ligação ligado.' : 'Agente de ligação desligado.')} />
            <div style={{ flex: 1, minWidth: 200 }}>
              <p style={{ margin: 0, fontSize: 14, fontWeight: 800 }}>{cfg.enabled ? `${cfg.assistant_name} está pronta para ligar` : 'Agente desligado'}</p>
              <p style={{ margin: '2px 0 0', fontSize: 12, color: tel.registered ? C.mut : C.yellow }}>{tel.registered ? 'Número conectado. As ligações automáticas seguem o horário configurado.' : `${tel.text} Teste pelo microfone na aba Testar.`}</p>
            </div>
            <div style={{ display: 'flex', gap: 18 }}>
              {[['calls_7d', 'ligações (7 dias)'], ['answered_7d', 'atendidas'], ['booked_7d', 'agendou'], ['confirmed_7d', 'confirmou']].map(([k, l]) => (
                <div key={k}><p style={{ margin: 0, fontSize: 22, fontWeight: 900 }}>{s[k] ?? 0}</p><p style={{ margin: 0, fontSize: 11.5, color: C.mut }}>{l}</p></div>
              ))}
            </div>
          </div>
        </Card>

        <Segmented label="Seções do agente de ligação" accent={C.org} value={tab} onChange={setTab}
          options={[['config', 'Configurar'], ['test', 'Testar'], ['phone', 'Telefonia'], ['calls', `Ligações (${data?.calls?.length || 0})`]]} />

        {tab === 'config' && <ConfigForm cfg={cfg} set={set} voices={data?.voices || {}} schedulingReady={!!data?.schedulingReady} onSave={() => save()} saving={saving} />}
        {tab === 'test' && <TestCall isDemoMode={isDemoMode} showToast={showToast} />}
        {tab === 'phone' && (
          <Telephony cfg={cfg} set={set} tel={tel} onSave={() => save({}, 'Telefonia salva.')} saving={saving} pass={pass} setPass={setPass}
            phoneCard={<TestPhone phone={data?.phone} installed={tel.installed} onActivate={activatePhone} onCall={testCall} isDemoMode={isDemoMode} />} />
        )}
        {tab === 'calls' && <Calls calls={data?.calls || []} onCall={call} canDial={!!cfg.enabled && tel.registered} onTestPhone={() => setTab('phone')} />}
      </div>
      {toastEl}
    </Layout>
  )
}

export default VoiceAgent
