// Telefonia do motor próprio: Asterisk no mesmo servidor.
//   AMI (127.0.0.1:5038)        → manda o Asterisk discar (Originate) e lê o status do número SIP
//   AudioSocket (127.0.0.1:9093) → o Asterisk entrega o áudio da ligação atendida (8 kHz) e
//                                  toca o que o agente fala
//   pjsip_riseflow.conf          → um tronco SIP por conta, gerado a partir de voice_agent
// Sem ASTERISK_AMI_SECRET no .env a telefonia fica desligada (o teste no navegador funciona).
const net = require('net')
const fs = require('fs')
const crypto = require('crypto')
const { supabase, isConfigured } = require('../supabaseClient')
const { up8to16, down24to8 } = require('./audio')
const agent = require('./agent')

const env = () => ({
  amiHost: process.env.ASTERISK_AMI_HOST || '127.0.0.1',
  amiPort: Number(process.env.ASTERISK_AMI_PORT || 5038),
  amiUser: process.env.ASTERISK_AMI_USER || 'riseflow',
  amiSecret: process.env.ASTERISK_AMI_SECRET || '',
  audioPort: Number(process.env.VOICE_AUDIOSOCKET_PORT || 9093),
  pjsipFile: process.env.ASTERISK_PJSIP_FILE || '/etc/asterisk/pjsip_riseflow.conf',
  publicIp: process.env.VOICE_PUBLIC_IP || '',
})
const enabled = () => Boolean(env().amiSecret)
const FONE_PORT = Number(process.env.VOICE_PHONE_PORT || 5080)

// Celular de teste: o app de ligação pela internet (Linphone/Zoiper) entra como ramal da conta.
// Login = nome do ramal; senha derivada do segredo do servidor (não fica no banco nem no código).
const phoneUserOf = (userId) => `${endpointOf(userId)}_fone`
function phonePassOf(userId) {
  const secret = process.env.TOKEN_ENC_KEY || process.env.JWT_SECRET || ''
  if (!secret) return null
  return crypto.createHmac('sha256', secret).update(`fone:${userId}`).digest('base64').replace(/[^a-zA-Z0-9]/g, '').slice(0, 20)
}
function phoneLogin(userId) {
  const password = phonePassOf(userId)
  return password ? { user: phoneUserOf(userId), password, domain: env().publicIp || '167.234.229.1', port: FONE_PORT, transport: 'UDP' } : null
}
// Twilio (Elastic SIP Trunking): sem registro, número em E.164 com "+" e o número de origem
// precisa ser um número da Twilio. Reconhecida pelo endereço de Termination (…pstn….twilio.com).
const isTwilio = (host) => /\.pstn\.([a-z0-9-]+\.)?twilio\.com$/i.test(String(host || ''))
const endpointOf = (userId) => `rf_${String(userId).replace(/-/g, '').slice(0, 12)}`

// ── AudioSocket: quadros [tipo 1 byte][tamanho 2 bytes BE][dados] ─────────────
const KIND = { hangup: 0x00, uuid: 0x01, audio: 0x10, error: 0xff }
const FRAME_BYTES = 320 // 20 ms a 8 kHz, 16 bits
const SILENCE = Buffer.alloc(FRAME_BYTES)

function frame(kind, payload = Buffer.alloc(0)) {
  const head = Buffer.alloc(3)
  head[0] = kind
  head.writeUInt16BE(payload.length, 1)
  return Buffer.concat([head, payload])
}

// Lê quadros de um fluxo TCP (podem chegar picados ou vários juntos).
function frameReader(onFrame) {
  let buf = Buffer.alloc(0)
  return (chunk) => {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk
    while (buf.length >= 3) {
      const len = buf.readUInt16BE(1)
      if (buf.length < 3 + len) break
      onFrame(buf[0], buf.subarray(3, 3 + len))
      buf = buf.subarray(3 + len)
    }
  }
}

const uuidOf = (b) => {
  const h = Buffer.from(b).toString('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`
}

// Transporte de uma ligação: fila de áudio de saída tocada a cada 20 ms (com silêncio
// quando o agente está calado, o que mantém o áudio fluindo pela rede).
function socketTransport(sock) {
  let queue = []
  let queued = 0
  let carry = Buffer.alloc(0)
  let pending = Buffer.alloc(0)
  let closed = false
  const pacer = setInterval(() => {
    if (closed) return
    while (pending.length < FRAME_BYTES && queue.length) { pending = Buffer.concat([pending, queue.shift()]) }
    let out = SILENCE
    if (pending.length >= FRAME_BYTES) { out = pending.subarray(0, FRAME_BYTES); pending = pending.subarray(FRAME_BYTES) }
    queued = Math.max(0, queued - FRAME_BYTES)
    sock.write(frame(KIND.audio, out))
  }, 20)
  return {
    play(buf24k) { const r = down24to8(buf24k, carry); carry = r.carry; if (r.out.length) { queue.push(r.out); queued += r.out.length } },
    clear() { queue = []; queued = 0; pending = Buffer.alloc(0); carry = Buffer.alloc(0) },
    hangup() { if (closed) return; closed = true; clearInterval(pacer); try { sock.end(frame(KIND.hangup)) } catch { /* já caiu */ } },
    stop() { closed = true; clearInterval(pacer) },
  }
}

// ── Ligações esperando o Asterisk conectar ────────────────────────────────────
const pending = new Map() // uuid → { userId, callId, purpose, target, timer }
const active = new Map()  // userId → nº de ligações em andamento

function startAudioServer(port = env().audioPort) {
  const server = net.createServer((sock) => {
    let call = null
    let transport = null
    const reader = frameReader(async (kind, payload) => {
      if (kind === KIND.uuid && !call && !transport) {
        const id = uuidOf(payload)
        const p = pending.get(id)
        if (!p) { sock.end(frame(KIND.hangup)); return }
        pending.delete(id)
        clearTimeout(p.timer)
        transport = socketTransport(sock)
        await supabase.from('ai_calls').update({ status: 'in-progress', updated_at: new Date().toISOString() }).eq('id', p.callId)
        try {
          call = await agent.startCall({ userId: p.userId, purpose: p.purpose, target: p.target, transport, callId: p.callId, sandbox: !!p.sandbox })
          call.done.finally(() => release(p.userId))
        } catch (e) {
          console.warn('[ligação] não começou:', e.message)
          transport.hangup()
          await failCall(p.userId, p.callId, e.message)
          release(p.userId)
        }
      } else if (kind === KIND.audio && call) {
        call.feed(up8to16(payload))
      } else if (kind === KIND.hangup || kind === KIND.error) {
        call?.end('pessoa')
      }
    })
    sock.on('data', reader)
    sock.on('close', () => { transport?.stop(); call?.end('pessoa') })
    sock.on('error', () => {})
  })
  server.listen(port, '127.0.0.1', () => console.log(`[ligação] áudio do Asterisk em 127.0.0.1:${port}`))
  server.on('error', (e) => console.warn('[ligação] AudioSocket:', e.message))
  return server
}

// ── AMI (Asterisk Manager Interface) ──────────────────────────────────────────
function parseAmi(block) {
  const out = {}
  const lines = []
  for (const line of block.split('\r\n')) {
    const i = line.indexOf(': ')
    if (i > 0) { const k = line.slice(0, i); const v = line.slice(i + 2); if (k === 'Output') lines.push(v); else out[k] = v }
    else if (line && !line.startsWith('Asterisk Call Manager')) lines.push(line)
  }
  if (lines.length) out.Output = lines.join('\n')
  return out
}

// Um campo por linha: quebra de linha no valor criaria outro campo (ex.: Application: System).
const amiBody = (fields) => Object.entries(fields).map(([k, v]) => `${k}: ${String(v ?? '').replace(/[\r\n\0]+/g, ' ')}`).join('\r\n') + '\r\n\r\n'

let ami = null
function amiClient() {
  if (ami) return ami
  const e = env()
  const waiting = new Map() // ActionID → { resolve, reject, timer }
  const listeners = new Set()
  let sock = null
  let buf = ''
  let ready = null
  let seq = 0

  const connect = () => {
    if (ready) return ready
    ready = new Promise((resolve, reject) => {
      sock = net.connect(e.amiPort, e.amiHost)
      sock.setEncoding('utf8')
      sock.on('data', (d) => {
        buf += d
        let i
        while ((i = buf.indexOf('\r\n\r\n')) >= 0) {
          const msg = parseAmi(buf.slice(0, i))
          buf = buf.slice(i + 4)
          if (msg.ActionID && waiting.has(msg.ActionID) && msg.Response) {
            const w = waiting.get(msg.ActionID)
            waiting.delete(msg.ActionID)
            clearTimeout(w.timer)
            w.resolve(msg)
          }
          if (msg.Event) listeners.forEach(fn => fn(msg))
        }
      })
      const reset = (err) => {
        ready = null
        for (const w of waiting.values()) { clearTimeout(w.timer); w.reject(err || new Error('AMI desconectou')) }
        waiting.clear()
      }
      sock.on('error', (err) => { reset(err); reject(err) })
      sock.on('close', () => reset())
      sock.on('connect', async () => {
        try {
          const r = await send({ Action: 'Login', Username: e.amiUser, Secret: e.amiSecret, Events: 'call' })
          if (r.Response !== 'Success') throw new Error(r.Message || 'login recusado')
          resolve(true)
        } catch (err) { reject(err); sock.destroy() }
      })
    })
    return ready
  }

  function send(fields, timeoutMs = 10_000) {
    return new Promise((resolve, reject) => {
      const id = `rf${++seq}`
      const body = amiBody({ ...fields, ActionID: id })
      const timer = setTimeout(() => { waiting.delete(id); reject(new Error('Asterisk não respondeu.')) }, timeoutMs)
      waiting.set(id, { resolve, reject, timer })
      sock.write(body)
    })
  }

  ami = {
    async action(fields, timeoutMs) { await connect(); return send(fields, timeoutMs) },
    onEvent(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    async command(cmd) { const r = await this.action({ Action: 'Command', Command: cmd }); return r.Output || '' },
  }
  return ami
}

// ── Troncos SIP (um por conta) ────────────────────────────────────────────────
function pjsipConfig(rows, { publicIp = '', phones = [], phonePort = FONE_PORT } = {}) {
  const nat = publicIp ? [`external_media_address=${publicIp}`, `external_signaling_address=${publicIp}`, 'local_net=10.0.0.0/8', 'local_net=172.16.0.0/12', 'local_net=192.168.0.0/16'] : []
  const lines = [
    '; Gerado pelo RiseFlow (voiceAgent/telephony.js). Não edite: é reescrito ao salvar a telefonia.',
    '[rf-udp]', 'type=transport', 'protocol=udp', 'bind=0.0.0.0:5060', ...nat, '',
  ]
  if (phones.length) lines.push('[rf-fone]', 'type=transport', 'protocol=udp', `bind=0.0.0.0:${phonePort}`, ...nat, '')
  for (const p of phones) {
    const id = phoneUserOf(p.user_id)
    lines.push(
      `[${id}_auth]`, 'type=auth', 'auth_type=userpass', `username=${id}`, `password=${String(p.password).replace(/[\r\n;]/g, '')}`, '',
      `[${id}]`, 'type=aor', 'max_contacts=1', 'remove_existing=yes', 'qualify_frequency=30', '',
      `[${id}]`, 'type=endpoint', 'transport=rf-fone', 'context=rf-inbound', 'disallow=all', 'allow=ulaw,alaw',
      `auth=${id}_auth`, `aors=${id}`, 'direct_media=no', 'rtp_symmetric=yes', 'force_rport=yes', 'rewrite_contact=yes', '',
    )
  }
  for (const r of rows) {
    const id = endpointOf(r.user_id)
    const clean = (s) => String(s).replace(/[\r\n;]/g, '')
    const host = String(r.sip_host).replace(/[^a-z0-9.-]/gi, '')
    const port = Number(r.sip_port) || 5060
    if (isTwilio(host)) {
      lines.push(
        `[${id}_auth]`, 'type=auth', 'auth_type=userpass', `username=${clean(r.sip_user)}`, `password=${clean(r.sip_pass)}`, '',
        `[${id}]`, 'type=aor', `contact=sip:${host}:${port}`, '',
        `[${id}]`, 'type=endpoint', 'transport=rf-udp', 'context=rf-inbound', 'disallow=all', 'allow=ulaw,alaw',
        `outbound_auth=${id}_auth`, `aors=${id}`, `from_domain=${host}`,
        'direct_media=no', 'rtp_symmetric=yes', 'force_rport=yes', 'rewrite_contact=yes', 'send_rpid=yes', '',
      )
      continue
    }
    lines.push(
      `[${id}_auth]`, 'type=auth', 'auth_type=userpass', `username=${clean(r.sip_user)}`, `password=${clean(r.sip_pass)}`, '',
      `[${id}]`, 'type=aor', `contact=sip:${host}:${port}`, 'qualify_frequency=60', '',
      `[${id}]`, 'type=endpoint', 'transport=rf-udp', 'context=rf-inbound', 'disallow=all', 'allow=alaw,ulaw',
      `outbound_auth=${id}_auth`, `aors=${id}`, `from_user=${clean(r.sip_user)}`, `from_domain=${host}`,
      'direct_media=no', 'rtp_symmetric=yes', 'force_rport=yes', 'rewrite_contact=yes', '',
      `[${id}_reg]`, 'type=registration', 'transport=rf-udp', `outbound_auth=${id}_auth`,
      `server_uri=sip:${host}:${port}`, `client_uri=sip:${clean(r.sip_user)}@${host}:${port}`, 'retry_interval=60', 'forbidden_retry_interval=600', '',
      `[${id}_identify]`, 'type=identify', `endpoint=${id}`, `match=${host}`, '',
    )
  }
  return lines.join('\n')
}

// Reescreve o arquivo do Asterisk com os troncos de todas as contas e recarrega.
async function sync() {
  if (!enabled() || !isConfigured) return { ok: false, reason: 'telefonia desligada' }
  const { data, error } = await supabase.from('voice_agent').select('user_id, sip_host, sip_port, sip_user, sip_pass')
  if (error) throw error
  const rows = (data || []).filter(r => r.sip_host && r.sip_user && r.sip_pass)
    .map(r => ({ ...r, sip_pass: require('../secretCrypto').decryptSecret(r.sip_pass) })).filter(r => r.sip_pass)
  const phones = (data || []).map(r => ({ user_id: r.user_id, password: phonePassOf(r.user_id) })).filter(p => p.password)
  const text = pjsipConfig(rows, { publicIp: env().publicIp, phones })
  const file = env().pjsipFile
  const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
  if (old !== text) {
    fs.writeFileSync(file, text, { mode: 0o640 })
    await amiClient().command('module reload res_pjsip.so')
  }
  return { ok: true, trunks: rows.length }
}

// Situação do número SIP da conta: registrado, recusado, sem configuração…
async function status(userId, cfg = null) {
  if (!enabled()) return { installed: false, registered: false, text: 'O servidor de telefonia ainda não foi instalado.' }
  try {
    if (cfg && isTwilio(cfg.sip_host)) {
      const out = await amiClient().command(`pjsip show endpoint ${endpointOf(userId)}`)
      const ok = out.includes(`Endpoint:  ${endpointOf(userId)}`) || new RegExp(`Endpoint:\\s+${endpointOf(userId)}\\b`).test(out)
      return ok
        ? { installed: true, registered: true, twilio: true, text: 'Twilio configurada. A Twilio não usa registro: a conexão é conferida na primeira ligação.' }
        : { installed: true, registered: false, twilio: true, text: 'Twilio ainda não carregada no servidor de telefonia. Salve a telefonia de novo.' }
    }
    const out = await amiClient().command('pjsip show registrations')
    const line = out.split('\n').find(l => l.includes(`${endpointOf(userId)}_reg`))
    if (!line) return { installed: true, registered: false, text: 'Número SIP não configurado.' }
    const registered = /Registered/i.test(line) && !/Unregistered/i.test(line)
    const state = (line.match(/(Registered|Unregistered|Rejected|Stopped|Rejected)/i) || [])[1] || 'desconhecido'
    return { installed: true, registered, text: registered ? 'Número conectado à operadora.' : `A operadora não aceitou o login (${state}). Confira servidor, usuário e senha.` }
  } catch (e) {
    return { installed: true, registered: false, text: `Servidor de telefonia sem resposta: ${e.message}` }
  }
}

// O app do celular de teste está conectado (registrado) agora?
// Saída do "pjsip show aor": o cabeçalho também tem "Contact:" (<Aor/ContactUri…>); só conta
// a linha de um contato real, que traz a URI sip: depois do nome do AOR.
const hasContact = (out) => /^\s*Contact:\s+[^\s<]\S*\/sips?:/m.test(String(out || '')) && !/Unable to find/i.test(String(out || ''))

async function phoneStatus(userId) {
  if (!enabled()) return { registered: false }
  try {
    const out = await amiClient().command(`pjsip show aor ${phoneUserOf(userId)}`)
    return { registered: hasContact(out) }
  } catch { return { registered: false } }
}

// ── Discar ────────────────────────────────────────────────────────────────────
const REASON = { 0: 'failed', 1: 'no_answer', 3: 'no_answer', 5: 'busy', 8: 'failed' }

function release(userId) {
  const n = (active.get(userId) || 1) - 1
  if (n <= 0) active.delete(userId); else active.set(userId, n)
}
const activeCount = (userId) => active.get(userId) || 0

async function failCall(userId, callId, message, callResult = 'failed') {
  await supabase.from('ai_calls').update({ status: 'failed', error: String(message).slice(0, 300), call_result: callResult, outcome: 'nao_atendeu', updated_at: new Date().toISOString() })
    .eq('id', callId).eq('user_id', userId)
  require('../realtime').emitToUser(userId, 'voice_call_update', { id: callId, status: 'failed' })
}

// Nº do CRM → como a operadora espera (só dígitos, com 55). Teste: só números da lista.
function dialNumber(raw) {
  let d = agent.digits(raw)
  if (d.length === 10 || d.length === 11) d = `55${d}`
  return d.length >= 12 && d.length <= 13 && d.startsWith('55') ? d : null
}

async function placeCall({ userId, purpose, target, source = 'manual' }) {
  const cfg = await agent.getConfig(userId)
  if (!cfg.enabled) throw agent.httpError(409, 'Ligue o agente de ligação antes de discar.')
  if (!enabled()) throw agent.httpError(503, 'O servidor de telefonia ainda não foi instalado.')
  if (!agent.sipReady(cfg)) throw agent.httpError(400, 'Configure o número SIP na aba Telefonia.')
  const twilio = isTwilio(cfg.sip_host)
  const number = dialNumber(target.phone)
  if (!number) throw agent.httpError(400, 'Telefone inválido para ligar.')
  const tests = cfg.test_numbers ? cfg.test_numbers.split(',').map(s => agent.digits(s)).filter(Boolean) : []
  if (tests.length && !tests.some(t => t.slice(-8) === number.slice(-8))) throw agent.httpError(403, 'Modo teste: este número não está na lista de números de teste.')
  if (purpose !== 'confirmar' && !(await require('../lgpd/consent').canMarket(userId, { phone: number }).catch(() => true))) {
    throw agent.httpError(403, 'Este contato pediu para não ser contatado (LGPD).')
  }
  if (activeCount(userId) >= 1) throw agent.httpError(429, 'Já há uma ligação em andamento. Aguarde terminar.')

  const { data: row, error } = await supabase.from('ai_calls').insert({
    user_id: userId, client_id: target.clientId || null, meeting_id: target.meeting?.id || null, to_number: `+${number}`,
    status: 'dialing', engine: 'proprio', purpose,
  }).select().single()
  if (error) throw error

  return dial({
    userId, row, purpose, target, source,
    channel: `PJSIP/${twilio ? '+' : ''}${number}@${endpointOf(userId)}`,
    callerId: `"${cfg.business_name.replace(/["<>\r\n]/g, '')}" <${twilio ? '+' : ''}${cfg.sip_caller_id}>`,
  })
}

async function dial({ userId, row, purpose, target, channel, callerId, sandbox = false, source = 'teste' }) {
  const id = crypto.randomUUID()
  active.set(userId, activeCount(userId) + 1)
  const timer = setTimeout(() => {
    if (!pending.has(id)) return
    pending.delete(id)
    release(userId)
    failCall(userId, row.id, 'Ninguém atendeu.', 'no_answer')
  }, 75_000)
  pending.set(id, { userId, callId: row.id, purpose, target, timer, sandbox })

  const client = amiClient()
  const off = client.onEvent((ev) => {
    if (ev.Event !== 'OriginateResponse' || ev.ActionID !== `orig-${id}`) return
    off()
    if (ev.Response === 'Success') return
    if (!pending.has(id)) return
    pending.delete(id)
    clearTimeout(timer)
    release(userId)
    const result = REASON[ev.Reason] || 'failed'
    failCall(userId, row.id, result === 'busy' ? 'Ocupado.' : result === 'no_answer' ? 'Ninguém atendeu.' : 'A operadora não completou a ligação.', result)
  })
  try {
    const r = await client.action({
      Action: 'Originate', ActionID: `orig-${id}`, Async: 'true', Timeout: 45000,
      Channel: channel, CallerID: callerId,
      Application: 'AudioSocket', Data: `${id},127.0.0.1:${env().audioPort}`,
    })
    if (r.Response !== 'Success') throw new Error(r.Message || 'Asterisk recusou a ligação.')
  } catch (e) {
    off()
    pending.delete(id)
    clearTimeout(timer)
    release(userId)
    await failCall(userId, row.id, e.message)
    throw agent.httpError(502, `Não foi possível discar: ${e.message}`)
  }
  console.log(`[ligação] discando (${purpose}, ${source}) ${row.id}`)
  return row
}

// Liga para o app do celular de teste. Mesma ligação real (Asterisk + áudio + agente), sem
// operadora; os horários marcados saem como [Teste].
async function placeTestCall({ userId, purpose, name }) {
  if (!enabled()) throw agent.httpError(503, 'O servidor de telefonia ainda não foi instalado.')
  if (!(await phoneStatus(userId)).registered) throw agent.httpError(409, 'O app do celular de teste não está conectado. Abra o app e confira o login.')
  if (activeCount(userId) >= 1) throw agent.httpError(429, 'Já há uma ligação em andamento. Aguarde terminar.')
  const target = await require('./browserTest').sandboxTarget(userId, purpose, name)
  const { data: row, error } = await supabase.from('ai_calls').insert({
    user_id: userId, to_number: 'app de teste', status: 'dialing', engine: 'proprio', purpose,
  }).select().single()
  if (error) throw error
  return dial({ userId, row, purpose, target, channel: `PJSIP/${phoneUserOf(userId)}`, callerId: '"Agente de Ligação" <1000>', sandbox: true })
}

let started = false
function start() {
  if (started || !enabled()) return
  started = true
  startAudioServer()
  sync().then((r) => r.ok && console.log(`[ligação] telefonia ativa (${r.trunks} número(s) SIP)`)).catch(e => console.warn('[ligação] Asterisk:', e.message))
}

module.exports = {
  hasContact,
  enabled, endpointOf, isTwilio, phoneLogin, phoneStatus, placeTestCall, FONE_PORT, frame, frameReader, uuidOf, socketTransport, parseAmi, amiBody, pjsipConfig, dialNumber,
  sync, status, placeCall, activeCount, start, KIND, _pending: pending,
}
