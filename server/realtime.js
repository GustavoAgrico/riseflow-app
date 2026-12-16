// Avisa o frontend (Socket.io) que dados de vendas mudaram, para o painel de
// metas recalcular na hora. Só leva o userId da conta; o cliente refaz a leitura.
let io = null

const SALES_TABLES = new Set(['clients', 'deals', 'companies', 'sales_goals', 'products', 'pipeline_stages'])

function setIo(instance) { io = instance }

function emitSalesUpdate(userId, table) {
  if (SALES_TABLES.has(table)) emitToUser(userId, 'sales_update', { userId, table })
}

// Nota interna nova numa conversa: só para a sala da conta, e só com ids (o texto é
// relido pelo proxy). Antes ia para todos os navegadores, com o id da conta junto.
function emitConversationNote(userId, rows) {
  if (!io || !userId) return
  for (const r of Array.isArray(rows) ? rows : [rows]) {
    if (!r?.conversation_id) continue
    emitToUser(userId, 'conversation_note', {
      userId,
      conversationId: r.conversation_id,
      noteId: r.id || null,
      mentionIds: Array.isArray(r.mentions) ? r.mentions.map(m => m?.id).filter(Boolean) : [],
    })
  }
}

// Sala da conta: só os navegadores autenticados dessa conta (evento 'authenticate'
// em server/index.js) entram. Use para eventos com conteúdo, como os dos agentes.
const userRoom = (userId) => `user:${userId}`

function emitToUser(userId, event, payload) {
  if (io && userId) io.to(userRoom(userId)).emit(event, payload)
}

// Alguém saiu da equipe (ou mudou): derruba a conexão ao vivo de quem não é mais membro.
async function recheckMembers(userId) {
  if (!io?.in || !userId) return
  const { memberOf } = require('./team/session')
  for (const s of await io.in(userRoom(userId)).fetchSockets()) {
    const p = s.data?.auth
    if (!p?.member_id) continue
    const still = await memberOf(p).catch(() => null)
    if (!still) { s.emit('team_ended', {}); s.disconnect(true) }
  }
}

module.exports = { setIo, emitSalesUpdate, emitConversationNote, emitToUser, userRoom, recheckMembers }
