// Teste do agente de ligação pelo navegador: o microfone faz o papel do telefone.
// Socket.io: 'voice:start' {purpose, name} → ack; 'voice:audio' (PCM 16 kHz) ↔ 'voice:audio' (PCM 24 kHz);
// 'voice:clear' (a pessoa interrompeu), 'voice:line', 'voice:action', 'voice:ended'; 'voice:stop'.
// Nada é gravado: os horários marcados no teste saem como [Teste].
const agent = require('./agent')
const slots = require('../schedulingAgent/slots')

const MAX_CHUNK = 64 * 1024

async function sandboxTarget(userId, purpose, name) {
  const who = String(name || '').trim().slice(0, 60) || 'Maria'
  const target = { name: who, phone: '', clientId: null, company: '' }
  if (purpose === 'confirmar') {
    const sched = await require('../schedulingAgent/agent').getConfig(userId).catch(() => null)
    const date = slots.addDays(slots.brtNow().date, 1)
    target.meeting = { id: null, date, time: '10:00', duration: sched?.services?.[0]?.duration || 60, service: sched?.services?.[0]?.name || 'atendimento', label: slots.labelOf(date, '10:00') }
  }
  if (purpose === 'reativar') target.wonAt = new Date(Date.now() - 200 * 86_400_000).toISOString()
  return target
}

function attach(socket) {
  let call = null
  const stop = (reason) => { const c = call; call = null; c?.end(reason) }

  socket.on('voice:start', async ({ purpose, name } = {}, ack = () => {}) => {
    const userId = socket.data.userId
    if (!userId) return ack({ ok: false, error: 'Sessão expirada: recarregue a página.' })
    stop('reiniciado')
    try {
      const target = await sandboxTarget(userId, purpose, name)
      const c = await agent.startCall({
        userId, purpose, target, sandbox: true,
        transport: {
          play: (buf) => socket.emit('voice:audio', buf),
          clear: () => socket.emit('voice:clear'),
          hangup: () => socket.emit('voice:ended'),
          onLine: (line) => socket.emit('voice:line', line),
          onAction: (a) => socket.emit('voice:action', a),
        },
      })
      call = c
      c.done.then((state) => { if (call === c) call = null; socket.emit('voice:result', { result: state.result, actions: state.actions, reason: state.endReason }) })
      ack({ ok: true, model: c.model })
    } catch (e) {
      ack({ ok: false, error: e.message })
    }
  })
  socket.on('voice:audio', (data) => {
    if (!call || !data) return
    const buf = Buffer.from(data)
    if (buf.length && buf.length <= MAX_CHUNK) call.feed(buf)
  })
  socket.on('voice:stop', () => stop('usuario'))
  socket.on('disconnect', () => stop('desconectou'))
}

module.exports = { attach, sandboxTarget }
