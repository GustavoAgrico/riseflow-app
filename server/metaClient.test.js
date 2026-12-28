import { describe, it, expect, beforeEach } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const realtime = require('./realtime')
const meta = require('./metaClient')

// Socket falso: registra para qual sala (conta) cada evento foi.
const sent = []
const fakeIo = { to: (room) => ({ emit: (event, payload) => sent.push({ room, event, payload }) }), emit: (event) => sent.push({ room: '*', event }) }

const dm = (object, entryId, sender, text) => ({ object, entry: [{ id: entryId, messaging: [{ sender: { id: sender }, message: { mid: 'm1', text } }] }] })

beforeEach(() => {
  sent.length = 0
  realtime.setIo(fakeIo)
  meta.unregisterPagesOf('A', 'instagram'); meta.unregisterPagesOf('B', 'instagram'); meta.unregisterPagesOf('A', 'facebook')
})

describe('canais Meta — cada mensagem só para a conta dona', () => {
  it('Instagram é roteado pelo id da conta IG, não pela primeira página', async () => {
    meta.registerPage({ pageId: 'pA', userId: 'A', channel: 'instagram', token: null, igId: 'igA' })
    meta.registerPage({ pageId: 'pB', userId: 'B', channel: 'instagram', token: null, igId: 'igB' })
    await meta.handleWebhookEvent(dm('instagram', 'igB', '777', 'oi'))
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ room: 'user:B', event: 'new_message', payload: { jid: 'ig777@instagram', userId: 'B' } })
  })
  it('id desconhecido com duas contas IG: descarta em vez de chutar', async () => {
    meta.registerPage({ pageId: 'pA', userId: 'A', channel: 'instagram', token: null, igId: 'igA' })
    meta.registerPage({ pageId: 'pB', userId: 'B', channel: 'instagram', token: null, igId: 'igB' })
    await meta.handleWebhookEvent(dm('instagram', 'igX', '777', 'oi'))
    expect(sent).toHaveLength(0)
    expect(meta.resolveEntry('igX', 'instagram')).toBeNull()
  })
  it('conexão antiga sem id IG: com uma única conta IG, ela recebe', () => {
    meta.registerPage({ pageId: 'pA', userId: 'A', channel: 'instagram', token: null })
    expect(meta.resolveEntry('igQualquer', 'instagram')?.userId).toBe('A')
    expect(meta.resolveEntry('outraPagina', 'facebook')).toBeNull()
  })
  it('Messenger pela Página; nada é emitido para todos', async () => {
    meta.registerPage({ pageId: 'pF', userId: 'A', channel: 'facebook', token: null })
    await meta.handleWebhookEvent(dm('page', 'pF', '55', 'olá'))
    await meta.handleWebhookEvent(dm('page', 'naoConectada', '55', 'olá'))
    expect(sent.map(s => s.room)).toEqual(['user:A'])
    meta.emitIntegrationConnected('facebook', 'A')
    expect(sent.at(-1)).toMatchObject({ room: 'user:A', event: 'integration_connected' })
  })
})

describe('assinatura da Página', () => {
  it('tenta com Lead Ads e cai para só mensagens se faltar permissão', async () => {
    const tried = []
    const post = async (url, _b, { params }) => {
      tried.push(params.subscribed_fields)
      if (params.subscribed_fields.includes('leadgen')) throw Object.assign(new Error('x'), { response: { data: { error: { message: '(#200) leads_retrieval' } } } })
      return { data: { success: true } }
    }
    expect(await meta.subscribePage('p1', 't', post)).toBe('messages,messaging_postbacks,messaging_referrals,feed')
    expect(tried).toEqual(meta.PAGE_FIELDS.slice(0, 2))
    await expect(meta.subscribePage('p1', 't', async () => { throw new Error('sem pages_manage_metadata') })).rejects.toThrow(/pages_manage_metadata/)
  })
})

describe('toque num botão do "Comente e receba"', () => {
  it('chega no Chat com o título do botão e não aciona a IA', async () => {
    let ia = 0
    meta.init({ socketIo: fakeIo, incomingHandler: async () => { ia += 1 } })
    meta.registerPage({ pageId: 'pA', userId: 'A', channel: 'instagram', token: null, igId: 'igA' })
    await meta.handleWebhookEvent({ object: 'instagram', entry: [{ id: 'igA', messaging: [{ sender: { id: '777' }, postback: { mid: 'm9', title: 'Quero o link', payload: 'cdm:e1' } }] }] })
    expect(sent[0]).toMatchObject({ event: 'new_message', payload: { message: { text: 'Quero o link' } } })
    expect(ia).toBe(0)
    await meta.handleWebhookEvent(dm('instagram', 'igA', '777', 'oi'))
    expect(ia).toBe(1)
    meta.init({ socketIo: fakeIo, incomingHandler: null })
  })
})
