// Central de atendimento pelo WhatsApp do responsável.
//
// O aviso "cliente precisa de você" chega com um número (#12). Do próprio WhatsApp, o responsável:
//   1 / assumir / assumir 12 / #12   → assume (a IA para) e passa a conversar com o cliente por aqui
//   (texto livre, com conversa assumida) → vai para o cliente pelo número da empresa
//   #12 texto                         → manda o texto para o cliente #12 (e passa a falar com ele)
//   ia / devolver / 2                 → devolve o cliente para a IA
//   sair                              → para de receber as mensagens aqui (a IA continua pausada)
//   lista                             → clientes esperando uma pessoa
//   ajuda                             → os comandos
// As mensagens novas do cliente assumido chegam ao responsável como "💬 #12 Nome: …".
//
// Estado por conta (numeração e quem está falando com quem) fica em integrations
// (type 'atendimento_humano_painel'), para sobreviver a reinício do servidor.
const { supabase, isConfigured } = require('../supabaseClient')

const TYPE = 'atendimento_humano_painel'
const MAX_TICKETS = 60
const digits = (s) => String(s || '').replace(/\D/g, '')
const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
const samePhone = (a, b) => {
  const x = digits(a), y = digits(b)
  if (!x || !y) return false
  const strip = (n) => (n.length === 13 && n.startsWith('55') ? n.slice(0, 4) + n.slice(5) : n)
  return x === y || strip(x) === strip(y)
}

// ── Estado ────────────────────────────────────────────────────────────────────
const states = new Map() // userId -> { seq, tickets: [{ n, phone, name, at }], focus: { admin: clientPhone }, last: { admin: n } }
const blank = () => ({ seq: 0, tickets: [], focus: {}, last: {} })

async function load(userId, deps = {}) {
  if (states.has(userId)) return states.get(userId)
  let st = blank()
  if (!deps.memoryOnly && isConfigured) {
    try {
      const { data } = await supabase.from('integrations').select('config').eq('user_id', userId).eq('type', TYPE).maybeSingle()
      if (data?.config) st = { ...blank(), ...data.config }
    } catch { /* começa vazio */ }
  }
  states.set(userId, st)
  return st
}

async function persist(userId, deps = {}) {
  if (deps.memoryOnly || !isConfigured) return
  const st = states.get(userId)
  try {
    await supabase.from('integrations').upsert({ user_id: userId, type: TYPE, status: 'active', config: st }, { onConflict: 'user_id,type' })
  } catch (e) { console.warn('[humano] painel não salvo:', e?.message || e) }
}

/** Número curto do atendimento deste cliente (reaproveita o mesmo enquanto estiver na lista). */
async function ticketFor(userId, phone, name, deps = {}) {
  const st = await load(userId, deps)
  let t = st.tickets.find(x => samePhone(x.phone, phone) || x.phone === phone)
  if (!t) {
    st.seq = (st.seq % 999) + 1
    t = { n: st.seq, phone, name: name || '', at: Date.now() }
    st.tickets.push(t)
    if (st.tickets.length > MAX_TICKETS) st.tickets.splice(0, st.tickets.length - MAX_TICKETS)
  } else {
    t.at = Date.now()
    if (name) t.name = name
  }
  await persist(userId, deps)
  return t.n
}

/** Último aviso enviado a este responsável (para o "1" sem número). */
async function markAlert(userId, admin, n, deps = {}) {
  const st = await load(userId, deps)
  st.last[digits(admin)] = n
  await persist(userId, deps)
}

const label = (t) => `#${t.n} ${t.name || `+${digits(t.phone)}`}`

async function isBridged(userId, phone, deps = {}) {
  const st = await load(userId, deps)
  return Object.values(st.focus).some(p => samePhone(p, phone) || p === phone)
}

async function dropBridge(userId, phone, deps = {}) {
  const st = await load(userId, deps)
  let changed = false
  for (const [a, p] of Object.entries(st.focus)) if (samePhone(p, phone) || p === phone) { delete st.focus[a]; changed = true }
  if (changed) await persist(userId, deps)
  return changed
}

// ── Comandos ──────────────────────────────────────────────────────────────────
const HELP = `🧭 *Comandos do atendimento*
*1* ou *assumir* — assume o último cliente avisado
*assumir 12* ou *#12* — assume o cliente #12
*#12 sua mensagem* — manda direto para o cliente #12
*ia* ou *devolver* — devolve o cliente para a IA
*sair* — para de receber as mensagens dele aqui
*lista* — quem está esperando uma pessoa
Com um cliente assumido, tudo o que você escrever aqui vai para ele.`

function parse(text) {
  const raw = String(text || '').trim()
  const t = fold(raw).replace(/^\//, '')
  let m
  if ((m = raw.match(/^#\s*(\d{1,3})\s*[:\-–]?\s*([\s\S]*)$/))) return { cmd: m[2].trim() ? 'send' : 'take', n: Number(m[1]), body: m[2].trim() }
  if ((m = t.match(/^(assumir|assume|pegar|atender)\s*#?\s*(\d{1,3})?$/))) return { cmd: 'take', n: m[2] ? Number(m[2]) : null }
  if (/^(ia|devolver|devolve|devolver para a ia|liberar|voltar para a ia)$/.test(t)) return { cmd: 'release' }
  if ((m = t.match(/^(ia|devolver|devolve)\s*#?\s*(\d{1,3})$/))) return { cmd: 'release', n: Number(m[2]) }
  if (/^(sair|parar|fechar|encerrar)$/.test(t)) return { cmd: 'leave' }
  if (/^(lista|fila|clientes|esperando)$/.test(t)) return { cmd: 'list' }
  if (/^(ajuda|comandos|menu|help|\?)$/.test(t)) return { cmd: 'help' }
  if (t === '1') return { cmd: 'take', n: null, short: true }
  if (t === '2') return { cmd: 'release', short: true }
  return { cmd: 'text', body: raw }
}

/**
 * Mensagem do responsável para o número da empresa (ou na conversa "Você").
 * deps: { reply(text), sendToClient(phone, name, text), takeOver(phone), release(phone), waiting() }
 */
async function handleAdmin({ userId, admin, text }, deps) {
  const st = await load(userId, deps)
  const a = digits(admin)
  const reply = deps.reply
  const focusPhone = st.focus[a]
  const focusT = focusPhone ? st.tickets.find(t => t.phone === focusPhone) : null
  const byN = (n) => st.tickets.find(t => t.n === n)
  let p = parse(text)
  // Com cliente assumido, "1"/"2" soltos são conversa, não comando.
  if (focusPhone && p.short) p = { cmd: 'text', body: String(text).trim() }

  if (p.cmd === 'help') { await reply(HELP); return true }

  if (p.cmd === 'list') {
    const rows = await deps.waiting()
    if (!rows.length) { await reply('✅ Ninguém esperando uma pessoa agora.'); return true }
    const lines = []
    for (const r of rows.slice(0, 10)) {
      const n = await ticketFor(userId, r.phone, r.name, deps)
      lines.push(`*#${n}* ${r.name || `+${digits(r.phone)}`}${r.preview ? ` — "${String(r.preview).slice(0, 60)}"` : ''}`)
    }
    await reply(`👥 *Esperando uma pessoa:*\n${lines.join('\n')}\n\nResponda *assumir N* para atender por aqui.`)
    return true
  }

  if (p.cmd === 'take' || p.cmd === 'send') {
    const n = p.n ?? st.last[a]
    const t = n ? byN(n) : null
    if (!t) { await reply(n ? `Não achei o atendimento #${n}. Mande *lista* para ver os clientes esperando.` : 'Nenhum aviso recente para assumir. Mande *lista* para ver quem está esperando.'); return true }
    await deps.takeOver(t.phone)
    st.focus[a] = t.phone
    await persist(userId, deps)
    if (p.cmd === 'send') {
      await deps.sendToClient(t.phone, t.name, p.body)
      await reply(`✅ Enviado para ${label(t)}. Agora o que você escrever aqui vai para ele(a).`)
    } else {
      await reply(`✅ Você assumiu ${label(t)}. A IA parou.\nO que você escrever aqui vai para o cliente pelo número da empresa, e as respostas dele chegam aqui.\n*ia* devolve para a IA · *sair* para de encaminhar · *ajuda*`)
    }
    return true
  }

  if (p.cmd === 'release') {
    const t = p.n ? byN(p.n) : focusT || (st.last[a] ? byN(st.last[a]) : null)
    if (!t) { await reply('Nenhum cliente com você agora. Mande *lista* para ver quem está esperando.'); return true }
    await deps.release(t.phone)
    await dropBridge(userId, t.phone, deps)
    await reply(`🤖 ${label(t)} voltou para a IA.`)
    return true
  }

  if (p.cmd === 'leave') {
    if (!focusT) { await reply('Você não está encaminhando nenhum cliente agora.'); return true }
    delete st.focus[a]
    await persist(userId, deps)
    await reply(`👋 Parei de encaminhar ${label(focusT)}. A IA continua pausada com ele(a) — responda pelo Chat do CRM ou mande *ia* + número para devolver (ex.: *ia ${focusT.n}*).`)
    return true
  }

  // Texto livre
  if (!focusT) {
    await reply(`Você não está com nenhum cliente agora.\n${HELP}`)
    return true
  }
  await deps.sendToClient(focusT.phone, focusT.name, p.body)
  return true
}

/** Mensagem do cliente assumido pelo WhatsApp: repassa para o(s) responsável(is) com ele. */
async function forwardFromClient({ userId, phone, name, text, mediaUrl }, deps) {
  const st = await load(userId, deps)
  const admins = Object.entries(st.focus).filter(([, p]) => samePhone(p, phone) || p === phone).map(([a]) => a)
  if (!admins.length) return 0
  const t = st.tickets.find(x => x.phone === phone) || { n: await ticketFor(userId, phone, name, deps), name, phone }
  const body = text || (mediaUrl ? '[mandou um arquivo/áudio]' : '')
  const msg = `💬 *${label(t)}:* ${body}${mediaUrl ? `\n${mediaUrl}` : ''}`
  let n = 0
  for (const a of admins) { try { await deps.send(a, msg); n++ } catch (e) { console.warn('[humano] repasse falhou:', e?.message || e) } }
  return n
}

const _reset = () => states.clear()

module.exports = { parse, ticketFor, markAlert, handleAdmin, forwardFromClient, isBridged, dropBridge, HELP, _reset, load }
