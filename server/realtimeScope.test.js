import { describe, it, expect, beforeEach } from 'vitest'
import { createRequire } from 'module'

// Eventos com conteúdo (mensagens, conversas, status da conexão) só podem ir para a
// sala da conta dona — nunca para todos os navegadores conectados.
const require = createRequire(import.meta.url)
const realtime = require('./realtime')
const createWebhookRouter = require('./routes/webhook')
const telegram = require('./telegramClient')
const waCloud = require('./whatsappCloudClient')

const sent = []
const fakeIo = {
  to: (room) => ({ emit: (event, payload) => sent.push({ room, event, payload }) }),
  emit: (event, payload) => sent.push({ room: '*', event, payload }),
}

// Chama o handler do POST /api/webhook direto (sem subir servidor).
function postWebhook(body) {
  const router = createWebhookRouter(fakeIo)
  const layer = router.stack.find(l => l.route?.methods?.post)
  const res = { json: () => {}, status() { return this } }
  layer.route.stack[0].handle({ body, query: {}, params: {} }, res, () => {})
}

beforeEach(() => { sent.length = 0; realtime.setIo(fakeIo) })

describe('WhatsApp (QR) — webhook do wa-server', () => {
  it('mensagem, conversa e status da conexão vão só para a conta da sessão', () => {
    postWebhook({ event: 'messages.upsert', userId: 'A', data: { key: { remoteJid: '5543999@s.whatsapp.net', fromMe: true, id: 'x' }, message: { conversation: 'oi' } } })
    postWebhook({ event: 'chats.upsert', userId: 'A', data: [{ id: '5543999@s.whatsapp.net' }] })
    postWebhook({ event: 'connection.update', userId: 'B', data: { state: 'open' } })
    expect(sent.map(s => [s.room, s.event])).toEqual([['user:A', 'new_message'], ['user:A', 'new_chat'], ['user:B', 'connection_update']])
  })
  it('sem dono (instância antiga) não repassa para ninguém', () => {
    postWebhook({ event: 'messages.upsert', data: { key: { remoteJid: '5543999@s.whatsapp.net', fromMe: true, id: 'x' }, message: { conversation: 'oi' } } })
    postWebhook({ event: 'connection.update', data: { state: 'close' } })
    expect(sent).toHaveLength(0)
  })
})

describe('Telegram', () => {
  it('mensagem recebida vai para a conta dona do bot', async () => {
    await telegram.handleMessage('A', { chat: { id: 9, type: 'private' }, from: { first_name: 'Ana' }, text: 'olá', message_id: 1 })
    expect(sent).toEqual([expect.objectContaining({ room: 'user:A', event: 'new_message', payload: expect.objectContaining({ jid: 'tg9@telegram', userId: 'A' }) })])
  })
})

describe('WhatsApp Cloud', () => {
  const event = (phoneNumberId) => ({
    object: 'whatsapp_business_account',
    entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: phoneNumberId }, contacts: [{ wa_id: '5511', profile: { name: 'Bia' } }], messages: [{ from: '5511', id: 'w1', text: { body: 'oi' } }] } }] }],
  })
  it('roteia pelo número da conta; número sem dono é descartado', async () => {
    waCloud.registerNumber({ userId: 'B', phoneNumberId: 'pn1', token: 't' })
    await waCloud.handleWebhookEvent(event('pn1'))
    await waCloud.handleWebhookEvent(event('pnDesconhecido'))
    expect(sent.map(s => [s.room, s.event])).toEqual([['user:B', 'new_message']])
    waCloud.emitIntegrationConnected('B')
    expect(sent.at(-1).room).toBe('user:B')
    waCloud.unregisterFor('B')
  })
})
