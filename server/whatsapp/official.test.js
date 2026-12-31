import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest'
import { createRequire } from 'module'

// WhatsApp oficial de ponta a ponta com uma Meta e um banco de mentira.
const require = createRequire(import.meta.url)
const U = 'aaaaaaaa-0000-4000-8000-00000000000a', OTHER = 'bbbbbbbb-0000-4000-8000-00000000000b'

// ── Banco em memória: só o que estes arquivos usam ──
const db = {}
const uniques = { messages: ['external_id'], conversations: ['user_id', 'contact_phone'], integrations: ['user_id', 'type'] }
let seq = 0
function from(table) {
  const rows = (db[table] ||= [])
  const st = { op: 'select', filters: [], limit: null, order: null }
  const get = (r, k) => (k.includes('->>') ? r[k.split('->>')[0]]?.[k.split('->>')[1]] : k.startsWith('campaigns.') ? db.campaigns.find((c) => c.id === r.campaign_id)?.[k.slice(10)] : r[k])
  const q = {
    select(_, o) { st.head = o?.head; return q },
    insert(v) { st.op = 'insert'; st.v = [].concat(v); return q }, update(v) { st.op = 'update'; st.v = v; return q },
    upsert(v) { st.op = 'upsert'; st.v = [].concat(v); return q }, delete() { st.op = 'delete'; return q },
    eq(k, v) { st.filters.push((r) => get(r, k) === v); return q }, in(k, v) { st.filters.push((r) => v.includes(get(r, k))); return q },
    is(k, v) { st.filters.push((r) => (get(r, k) ?? null) === v); return q }, gte(k, v) { st.filters.push((r) => get(r, k) >= v); return q },
    not(k, op, v) { st.filters.push((r) => (op === 'is' ? (get(r, k) ?? null) !== v : true)); return q },
    order(k, o) { st.order = [k, o?.ascending === false ? -1 : 1]; return q }, limit(n) { st.limit = n; return q },
    single() { st.one = true; return q }, maybeSingle() { st.one = true; return q },
    then(ok, no) { return Promise.resolve().then(exec).then(ok, no) },
  }
  const exec = () => {
    const match = (r) => st.filters.every((f) => f(r))
    let out
    if (st.op === 'insert' || st.op === 'upsert') {
      const keys = uniques[table]
      out = []
      for (const v of st.v) {
        const same = keys && keys.every((k) => v[k] != null) && rows.find((r) => keys.every((k) => r[k] === v[k]))
        if (same && st.op === 'insert') return { data: null, error: { code: '23505', message: 'duplicate key' } }
        if (same) { Object.assign(same, v); out.push(same) } else { const n = { id: `${table}${++seq}`, ...v }; rows.push(n); out.push(n) }
      }
    } else {
      out = rows.filter(match)
      if (st.op === 'update') out.forEach((r) => Object.assign(r, st.v))
      if (st.op === 'delete') db[table] = rows.filter((r) => !out.includes(r))
    }
    if (st.order) out = [...out].sort((a, b) => (a[st.order[0]] > b[st.order[0]] ? 1 : -1) * st.order[1])
    if (st.limit) out = out.slice(0, st.limit)
    if (table === 'campaign_messages') out = out.map((r) => ({ ...r, campaigns: db.campaigns?.find((c) => c.id === r.campaign_id) }))
    return st.one ? { data: out[0] || null, error: null } : { data: st.head ? null : out, error: null, count: out.length }
  }
  return q
}
const files = []
const storage = { from: () => ({
  upload: async (path, buf, o) => { files.push({ path, size: buf.length, ...o }); return { error: null } },
  getPublicUrl: (path) => ({ data: { publicUrl: `https://db.test/storage/v1/object/public/whatsapp-media/${path}` } }),
  createSignedUrls: async (paths) => ({ data: paths.map((path) => ({ path, signedUrl: `https://db.test/assinado/${path}` })) }),
  remove: async (paths) => { for (const p of paths) files.splice(files.findIndex((f) => f.path === p), 1); return {} },
}) }

// ── Meta ──
const calls = []
let meta = {}
const axios = Object.assign(async ({ method, url, params, data }) => {
  const path = url.split('/v27.0/')[1]
  calls.push({ method, path, params, data })
  const r = meta[`${method} ${path}`]
  const out = typeof r === 'function' ? r({ params, data }) : r
  if (out === undefined) throw Object.assign(new Error('sem rota ' + method + ' ' + path), { response: { data: { error: { code: 100, message: 'x' } } } })
  if (out?.error) throw Object.assign(new Error('meta'), { response: { data: out } })
  return { data: out }
}, { get: async (url) => { calls.push({ method: 'baixar', path: url }); return { data: Buffer.from('arquivo') } } })

const stubbed = []
const stub = (rel, exp) => { const p = require.resolve(rel); stubbed.push(p); require.cache[p] = { id: p, filename: p, loaded: true, exports: exp } }
process.env.SUPABASE_URL = 'https://db.test'
const qrCalls = [], humans = [], inbound = [], emitted = [], opened = []
let qr = { status: 'disconnected', phone: null }
stub('axios', axios)
stub('../supabaseClient', { supabase: { from, storage }, isConfigured: true })
stub('../baileysClient', { baileys: { get: async () => ({ data: qr }), post: async (url, body) => { qrCalls.push({ url, body }); return { data: { success: true, key: { id: 'QR1' } } } } } })
stub('../realtime', { emitToUser: (room, event, payload) => emitted.push({ room, event, payload }) })
stub('../secretCrypto', { encryptSecret: (v) => `enc:${v}`, decryptSecret: (v) => String(v || '').replace(/^enc:/, '') })
stub('../handoff', { onFromMe: async (m, d) => { humans.push({ ...m, ...d }) }, onCrmSend: async () => { opened.push(1) } })
stub('../pushSender', { sendPush: async () => {} })
stub('../usage', { metered: (_u, fn) => fn(), canSend: async () => true })
stub('../team/senderName', { automationFields: async () => ({}), hasColumn: async () => true, nameFor: async () => 'Ana', stampForUser: async (rows) => rows.map((r) => ({ ...r, sender_name: 'Ana' })) })
stub('../inbox', {
  saveIncomingMessage: async (m) => { inbound.push(m); db.messages.push({ id: `m${++seq}`, user_id: m.userId, contact_phone: m.phone, content: m.text, direction: 'inbound', external_id: m.externalId, created_at: new Date().toISOString() }) },
  importHistory: async (h) => { inbound.push(h); return { messages: h.messages.length, conversations: 1, newConversations: 1 } },
})
for (const k of Object.keys(require.cache)) if (/[\\/]server[\\/](whatsappCloudClient|campaignEngine|flowEngine|media|waLine|whatsapp[\\/]\w+)\.js$/.test(k)) delete require.cache[k]
const cloud = require('../whatsappCloudClient')
const send = require('./send')
const hook = require('./cloudWebhook')
const signup = require('./cloudSignup')
const chatMedia = require('./chatMedia')
afterAll(() => { for (const p of stubbed) delete require.cache[p] })

const TPL = { id: '1', name: 'promo', status: 'APPROVED', category: 'MARKETING', language: 'pt_BR', parameter_format: 'NAMED', components: [{ type: 'BODY', text: 'Olá, {{nome}}! Temos novidades para a {{empresa}} esta semana.' }, { type: 'FOOTER', text: 'Responda SAIR para não receber' }] }
const connect = (userId = U, extra = {}) => cloud.registerNumber({ userId, phoneNumberId: '100', token: 'tk', wabaId: '900', displayNumber: '+55 43 3333-0000', ...extra })
const event = (value, field = 'messages', id = '900') => ({ object: 'whatsapp_business_account', entry: [{ id, changes: [{ field, value: { metadata: { phone_number_id: '100', display_phone_number: '554333330000' }, ...value } }] }] })
const msg = (m) => event({ contacts: [{ wa_id: m.from, profile: { name: 'Bia' } }], messages: [{ timestamp: '1767200000', ...m }] })
let n = 0
const wid = () => `wamid.T${++n}`

beforeEach(() => {
  for (const k of Object.keys(db)) delete db[k]
  Object.assign(db, { messages: [], conversations: [], notifications: [], campaigns: [], campaign_messages: [], integrations: [] })
  for (const l of [calls, qrCalls, humans, inbound, emitted, opened, files]) l.length = 0
  qr = { status: 'disconnected', phone: null }
  meta = { 'post 100/messages': { messages: [{ id: 'wamid.ENVIO' }] }, 'get 900/message_templates': { data: [TPL] } }
  for (const u of [U, OTHER]) { cloud.unregisterFor(u); send.forgetQr(u) }
  hook._reset(); connect()
})

describe('por qual WhatsApp a mensagem sai', () => {
  it('só o oficial, só o QR, ou o número em que o cliente falou por último', async () => {
    const last = (external_id) => ({ isActive: () => true, qr: async () => ({ connected: true }), lastInbound: async () => (external_id ? { external_id, created_at: new Date().toISOString() } : null) })
    expect(await send.providerFor(OTHER, '5543999998888')).toBe('qr')
    expect(await send.providerFor(U, '5543999998888')).toBe('cloud')
    expect(await send.providerFor(U, '1', last('wamid.x'))).toBe('cloud')
    expect(await send.providerFor(U, '1', last('whatsapp-123'))).toBe('qr')
    expect(await send.providerFor(U, '1', last(null))).toBe('qr')
  })
  it('completa o 55 e explica a janela de 24 h em português', async () => {
    await send.sendText(U, '43999998888', 'oi')
    expect(calls.at(-1).data).toMatchObject({ to: '5543999998888', type: 'text', text: { body: 'oi' } })
    meta['post 100/messages'] = { error: { code: 131047, message: 'Re-engagement message' } }
    await expect(send.sendText(U, '43999998888', 'oi')).rejects.toMatchObject({ code: 'WINDOW_CLOSED', fatal: false, message: expect.stringContaining('24 h') })
  })
  it('janela: aberta só com mensagem do cliente que chegou pela Meta, com ou sem o 9', async () => {
    expect(await send.windowFor(U, '5543999998888')).toMatchObject({ official: true, open: false })
    db.messages.push({ user_id: U, contact_phone: '554399998888', direction: 'inbound', external_id: 'wamid.a', created_at: new Date(Date.now() - 3600_000).toISOString() })
    expect(await send.windowFor(U, '5543999998888')).toMatchObject({ official: true, open: true })
    db.messages[0].created_at = new Date(Date.now() - 25 * 3600_000).toISOString()
    expect((await send.windowFor(U, '5543999998888')).open).toBe(false)
  })
})

describe('recebimento', () => {
  it('texto, botão e arquivo entram uma vez só; reação é ignorada', async () => {
    meta['get 55'] = { url: 'https://lookaside.fbsbx.com/x', mime_type: 'audio/ogg; codecs=opus', file_size: 7 }
    const id = wid()
    await hook.handle(msg({ from: '554399998888', id, type: 'text', text: { body: 'oi' } }))
    await hook.handle(msg({ from: '554399998888', id, type: 'text', text: { body: 'oi' } })) // a Meta reenviou
    await hook.handle(msg({ from: '554399998888', id: wid(), type: 'button', button: { text: 'Quero saber mais', payload: 'x' } }))
    await hook.handle(msg({ from: '554399998888', id: wid(), type: 'audio', audio: { id: '55', voice: true } }))
    await hook.handle(msg({ from: '554399998888', id: wid(), type: 'reaction', reaction: { emoji: '👍' } }))
    expect(inbound.map((m) => m.text)).toEqual(['oi', 'Quero saber mais', '🎵 Áudio'])
    expect(inbound[0]).toMatchObject({ phone: '554399998888', name: 'Bia', externalId: id })
    expect(inbound[2].mediaUrl).toMatch(new RegExp(`/whatsapp-media/${U}/cloud-.*\\.ogg$`))
    expect(files[0].contentType).toBe('audio/ogg')
  })
  it('não manda o token para endereço que não é da Meta', async () => {
    meta['get 55'] = { url: 'https://site-estranho.com/x', mime_type: 'image/jpeg' }
    await hook.handle(msg({ from: '554399998888', id: wid(), type: 'image', image: { id: '55' } }))
    expect(calls.some((c) => c.method === 'baixar')).toBe(false)
    expect(inbound[0]).toMatchObject({ text: '📷 Imagem', mediaUrl: null })
  })
  it('usa a conversa que já existe com o 9, e avisa quando o contato não mostra o telefone', async () => {
    db.conversations.push({ id: 'c1', user_id: U, contact_phone: '5543999998888', contact_name: 'Bia Souza' })
    await hook.handle(msg({ from: '554399998888', id: wid(), type: 'text', text: { body: 'oi' } }))
    expect(inbound[0].phone).toBe('5543999998888')
    await hook.handle(event({ contacts: [{ user_id: 'BR.1', profile: { name: 'Léo' } }], messages: [{ from_user_id: 'BR.1', id: wid(), type: 'text', text: { body: 'preço?' } }] }))
    expect(inbound).toHaveLength(1)
    expect(db.notifications[0].message).toContain('Léo')
  })
  it('recibo atrasado não volta de lido para entregue; falha explica o motivo', async () => {
    db.messages.push({ id: 'm1', user_id: U, external_id: 'wamid.E', status: 'sent', contact_phone: '55' })
    const st = (status, extra) => hook.handle(event({ statuses: [{ id: 'wamid.E', status, ...extra }] }))
    await st('read'); await st('delivered')
    expect(db.messages[0].status).toBe('read')
    db.messages[0].status = 'sent'
    await st('failed', { errors: [{ code: 131026, title: 'x' }] })
    expect(db.messages[0].status).toBe('failed')
    expect(emitted.find((e) => e.event === 'message_failed').payload.reason).toContain('não tem WhatsApp')
  })
})

describe('mesmo número no celular e no CRM', () => {
  it('mensagem mandada pelo celular aparece no Chat e tira a IA da conversa', async () => {
    await hook.handle(event({ message_echoes: [{ from: '554333330000', to: '554399998888', id: 'wamid.CEL', timestamp: '1767200000', type: 'text', text: { body: 'já te respondo' } }] }, 'smb_message_echoes'))
    expect(db.messages[0]).toMatchObject({ direction: 'outbound', content: 'já te respondo', external_id: 'wamid.CEL' })
    expect(humans[0]).toMatchObject({ jid: '554399998888@s.whatsapp.net', own: '554333330000' })
  })
  it('histórico entra sem abrir a janela de 24 h; nomes só completam conversa sem nome', async () => {
    await hook.handle(event({ history: [{ metadata: { phase: 0 }, threads: [{ id: '554399998888', messages: [{ from: '554399998888', id: 'wamid.H1', timestamp: '1767100000', type: 'text', text: { body: 'bom dia' } }, { from: '554333330000', id: 'wamid.H2', timestamp: '1767100100', type: 'media_placeholder' }] }] }] }, 'history'))
    expect(inbound[0].idPrefix).toBe('wah-')
    expect(inbound[0].messages.map((m) => m.fromMe)).toEqual([false, true])
    db.conversations.push({ id: 'c1', user_id: U, contact_phone: '551', contact_name: '551' }, { id: 'c2', user_id: U, contact_phone: '552', contact_name: 'Nome da equipe' })
    await hook.handle(event({ state_sync: ['551', '552'].map((phone_number) => ({ type: 'contact', action: 'add', contact: { phone_number, full_name: 'Do celular' } })) }, 'smb_app_state_sync'))
    expect(db.conversations.map((c) => c.contact_name)).toEqual(['Do celular', 'Nome da equipe'])
  })
  it('modelo aprovado avisa; número desligado desconecta e avisa', async () => {
    await hook.handle({ object: 'whatsapp_business_account', entry: [{ id: '900', changes: [{ field: 'message_template_status_update', value: { event: 'REJECTED', message_template_name: 'promo', reason: 'INCORRECT_CATEGORY' } }] }] })
    expect(db.notifications[0].message).toContain('categoria errada')
    db.integrations.push({ user_id: U, type: 'whatsapp_cloud', status: 'connected', config: { waba_id: '900' } })
    await hook.handle({ object: 'whatsapp_business_account', entry: [{ id: '900', changes: [{ field: 'account_update', value: { event: 'PARTNER_REMOVED', disconnection_info: { reason: 'PRIMARY_INACTIVITY' } } }] }] })
    expect(cloud.isActiveFor(U)).toBe(false)
    expect(db.notifications[1].message).toContain('14 dias')
  })
})

describe('conexão', () => {
  beforeEach(() => { cloud.unregisterFor(U); Object.assign(process.env, { META_APP_ID: '1', META_APP_SECRET: 's', WHATSAPP_CONFIG_ID: '7' }) })
  it('fluxo da Meta: troca o código, assina os avisos, pede o histórico e tira o QR do mesmo número', async () => {
    qr = { status: 'connected', phone: '554333330000' }
    Object.assign(meta, {
      'get oauth/access_token': { access_token: 'NOVO' }, 'get 900/phone_numbers': { data: [{ id: '100', display_phone_number: '+55 43 3333-0000', verified_name: 'Rise' }] },
      'post 900/subscribed_apps': { success: true }, 'post 100/smb_app_data': { request_id: 'r' },
    })
    expect(await signup.finishSignup({ userId: U, code: 'c', phoneNumberId: '100', wabaId: '900', coexist: true })).toMatchObject({ coexist: true, history: true })
    expect(calls.filter((c) => c.path === '100/smb_app_data').map((c) => c.data.sync_type)).toEqual(['smb_app_state_sync', 'history'])
    expect(calls.some((c) => c.path === '100/register')).toBe(false)
    expect(qrCalls.map((c) => c.url)).toEqual(['/logout'])
    expect(db.integrations.find((i) => i.type === 'whatsapp_cloud').config.token).toBe('enc:NOVO')
  })
  it('recusa número que não é da conta autorizada ou que já está em outra conta', async () => {
    Object.assign(meta, { 'get oauth/access_token': { access_token: 'N' }, 'get 900/phone_numbers': { data: [{ id: '100', display_phone_number: '1' }] }, 'post 900/subscribed_apps': {} })
    await expect(signup.finishSignup({ userId: U, code: 'c', phoneNumberId: '555', wabaId: '900', coexist: true })).rejects.toThrow(/Não encontrei/)
    connect(OTHER)
    await expect(signup.finishSignup({ userId: U, code: 'c', phoneNumberId: '100', wabaId: '900', coexist: true })).rejects.toThrow(/outra conta/)
  })
  it('manual: acha a conta sozinho e avisa se o token é de outro app', async () => {
    Object.assign(meta, { 'get 100': ({ params }) => (params.fields === 'health_status' ? { health_status: { entities: [{ entity_type: 'WABA', id: '900' }] } } : { display_phone_number: '+55 43', verified_name: 'Rise' }), 'get debug_token': { data: { app_id: '999' } }, 'get 900/phone_numbers': { data: [{ id: '100' }] }, 'post 900/subscribed_apps': {} })
    const r = await signup.connectManual({ userId: U, phoneNumberId: '100000'.slice(0, 3) + '', token: 't' }).catch((e) => e)
    expect(r.message).toMatch(/só números/) // telefone curto demais para ser um ID
    meta['get 100001'] = meta['get 100']; meta['get 900/phone_numbers'] = { data: [{ id: '100001' }] }
    const ok = await signup.connectManual({ userId: U, phoneNumberId: '100001', token: 't' })
    expect(ok.wabaId).toBe('900')
    expect(ok.warnings[0]).toContain('outro app')
  })
})

describe('arquivo pelo Chat', () => {
  const user = { sub: U }, data = Buffer.from('abc').toString('base64')
  it('oficial: sobe para a Meta e grava depois de enviar', async () => {
    meta['post 100/media'] = { id: 'MID' }
    const row = await chatMedia.send(user, { number: '5543999998888', kind: 'audio', data, mime: 'audio/ogg;codecs=opus' })
    expect(calls.at(-1).data).toMatchObject({ type: 'audio', audio: { id: 'MID', voice: true } })
    expect(row).toMatchObject({ type: 'audio', external_id: 'wamid.ENVIO', sender_name: 'Ana', status: 'sent' })
  })
  it('QR: manda por link temporário; se falhar, não grava nada', async () => {
    cloud.unregisterFor(U)
    await chatMedia.send(user, { number: '5543999998888', kind: 'document', data, mime: 'text/html', filename: '../orc.pdf' })
    expect(qrCalls[0]).toMatchObject({ url: '/send/document', body: { filename: '.._orc.pdf', url: expect.stringContaining('/assinado/') } })
    expect(files[0].contentType).toBe('application/octet-stream')
    connect(); db.messages.length = 0; files.length = 0
    await expect(chatMedia.send(user, { number: '5543999998888', kind: 'image', data, mime: 'image/png' })).rejects.toThrow()
    expect(db.messages).toHaveLength(0); expect(files).toHaveLength(0)
  })
  it('recusa formato errado e outros canais', () => {
    expect(() => chatMedia.check({ number: 'ig123456789012', kind: 'image', data })).toThrow(/só saem pelo WhatsApp/)
    expect(() => chatMedia.check({ number: '5543999998888', kind: 'audio', data, mime: 'audio/webm' })).toThrow(/Chrome ou Edge/)
  })
})

describe('campanha com modelo aprovado', () => {
  const engine = require('../campaignEngine')
  const consent = require('../lgpd/consent')
  const run = async (camp) => {
    vi.useFakeTimers()
    try { await engine.runCampaign(camp); for (let k = 0; k < 4; k++) await vi.advanceTimersByTimeAsync(1100) } finally { vi.useRealTimers() }
  }
  const seed = (name = 'promo') => {
    vi.spyOn(consent, 'screen').mockResolvedValue({ blocked: [], settings: {} })
    const camp = { id: 'k1', user_id: U, name: 'Volta', channel: 'whatsapp', message_type: 'template', interval_seconds: 1, total: 2, audience_filter: { template: { name, language: 'pt_BR' } } }
    db.campaigns.push(camp)
    db.campaign_messages.push({ id: 'a', campaign_id: 'k1', phone: '43999998888', contact_name: 'Bia', contact_company: 'Doce Lar', status: 'pending' }, { id: 'b', campaign_id: 'k1', phone: '43988887777', contact_name: '', contact_company: '', status: 'pending' })
    return camp
  }
  it('preenche os campos de cada contato, guarda o recibo e conta a resposta uma vez', async () => {
    let k = 0
    meta['post 100/messages'] = () => ({ messages: [{ id: `wamid.C${++k}` }] })
    await run(seed())
    const sent = calls.filter((c) => c.path === '100/messages').map((c) => c.data.template.components[0].parameters)
    expect(sent[0]).toEqual([{ type: 'text', parameter_name: 'nome', text: 'Bia' }, { type: 'text', parameter_name: 'empresa', text: 'Doce Lar' }])
    expect(sent[1].map((p) => p.text)).toEqual(['cliente', 'sua empresa'])
    expect(db.campaigns[0]).toMatchObject({ status: 'done', sent: 2 })
    expect(db.campaign_messages[0]).toMatchObject({ status: 'sent', external_id: 'wamid.C1' })
    await hook.handle(msg({ from: '554399998888', id: wid(), type: 'text', text: { body: 'quero' } }))
    await hook.handle(msg({ from: '554399998888', id: wid(), type: 'text', text: { body: 'hoje' } }))
    expect(db.campaigns[0].replied).toBe(1)
    expect(db.messages.filter((m) => m.external_id === 'wamid.C1')).toHaveLength(1)
  })
  it('problema da conta pausa e mantém a fila; modelo não aprovado nem começa', async () => {
    meta['post 100/messages'] = { error: { code: 131042, message: 'payment' } }
    await run(seed())
    expect(db.campaigns[0].status).toBe('paused')
    expect(db.campaign_messages.map((m) => m.status)).toEqual(['pending', 'pending'])
    expect(db.notifications[0].message).toContain('pagamento')
    db.campaigns.length = 0; db.campaign_messages.length = 0; calls.length = 0
    meta['get 900/message_templates'] = { data: [{ ...TPL, status: 'PAUSED' }] }; cloud.forgetTemplates(U)
    await run(seed())
    expect(calls.some((c) => c.path === '100/messages')).toBe(false)
    expect(db.campaign_messages[0].error).toContain('Pausado')
  })
  it('no QR, imagem e documento saem com o texto; fora do horário comercial, espera', async () => {
    cloud.unregisterFor(U)
    const camp = seed()
    Object.assign(camp, { message_type: 'document', media_url: 'https://site.com/pasta/Tabela%202027.pdf', message: 'Oi {{nome}}', audience_filter: {} })
    await run(camp)
    expect(qrCalls.slice(0, 2)).toEqual([{ url: '/send/document', body: { userId: U, number: '43999998888', url: camp.media_url, filename: 'Tabela 2027.pdf' } }, { url: '/send/text', body: { userId: U, number: '43999998888', text: expect.stringContaining('Oi Bia') } }])
    db.campaigns.length = 0; db.campaign_messages.length = 0; qrCalls.length = 0
    const night = seed()
    Object.assign(night, { message_type: 'text', message: 'Oi', audience_filter: { businessHours: true } })
    vi.useFakeTimers({ now: new Date('2027-01-05T02:00:00Z') }) // 23h em Brasília
    try {
      await engine.runCampaign(night); await vi.advanceTimersByTimeAsync(3300)
      expect(qrCalls).toHaveLength(0)
      vi.setSystemTime(new Date('2027-01-05T11:00:00Z')); await vi.advanceTimersByTimeAsync(3300) // 8h
      expect(qrCalls).toHaveLength(2)
    } finally { vi.useRealTimers() }
  })
})
