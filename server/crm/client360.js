// Ficha 360° do cliente: saúde do relacionamento + resumo do histórico.
// Puro (testado). Recebe o que crm/core.timeline já carregou — nada de consulta extra.
const DAY = 864e5
const isOut = (d) => ['outbound', 'sent'].includes(d)
const ts = (v) => { const t = v ? new Date(v).getTime() : NaN; return Number.isFinite(t) ? t : null }
const maxTs = (...vals) => vals.reduce((m, v) => (v != null && (m == null || v > m) ? v : m), null)
const iso = (t) => (t == null ? null : new Date(t).toISOString())
const daysSince = (t, now) => (t == null ? null : Math.max(0, Math.floor((now - t) / DAY)))
const brl = (n) => 'R$ ' + Math.round(Number(n) || 0).toLocaleString('pt-BR')

function summarize(src = {}, now = Date.now()) {
  const { client = {}, events = [], tasks = [], calls = [], aiCalls = [], proposals = [], invoices = [], insights = [], messages = [] } = src
  let lastIn = null, lastOut = null, fromClient = 0
  for (const m of messages) {
    const t = ts(m.created_at)
    if (t == null) continue
    if (isOut(m.direction)) lastOut = maxTs(lastOut, t)
    else { fromClient++; lastIn = maxTs(lastIn, t) }
  }
  const lastCall = maxTs(...calls.map((c) => ts(c.created_at)), ...aiCalls.map((c) => ts(c.created_at)))
  const lastContact = maxTs(lastIn, lastOut, lastCall)
  const today = new Date(now).toISOString().slice(0, 10)

  const paid = invoices.filter((i) => i.paid_at)
  const openInv = invoices.filter((i) => !i.paid_at)
  const overdue = openInv.filter((i) => i.due_date && i.due_date < today)
  const openTasks = tasks.filter((t) => !t.done)
  const lateTasks = openTasks.filter((t) => t.due_date && t.due_date < today)

  // Etapa atual: desde o último evento de etapa do negócio principal.
  const stageEvents = events.filter((e) => (e.kind === 'stage' || e.kind === 'created') && !e.deal_id && !e.data?.deal).map((e) => ts(e.created_at)).filter((t) => t != null)
  const stageSince = stageEvents.length ? Math.max(...stageEvents) : ts(client.created_at)
  const wonAt = ts(client.won_at)
  const won = wonAt != null || client.stage === 'closed'
  const lost = !won && (ts(client.lost_at) != null || client.stage === 'lost')
  const wonValue = won ? Number(client.won_value != null && client.won_value !== '' ? client.won_value : client.value) || 0 : 0
  const extraWon = events.filter((e) => e.kind === 'stage' && e.data?.deal && e.data?.won_value != null).reduce((a, e) => a + (Number(e.data.won_value) || 0), 0)
  const seen = [ts(client.created_at), ...messages.map((m) => ts(m.created_at))].filter((t) => t != null)
  const firstSeen = seen.length ? Math.min(...seen) : null
  const latest = [...insights].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0] || null

  return {
    firstContactAt: iso(firstSeen),
    customerSince: won ? iso(wonAt ?? ts(client.updated_at)) : null,
    status: won ? 'cliente' : lost ? 'perdido' : 'negociando',
    lastContactAt: iso(lastContact),
    lastInboundAt: iso(lastIn),
    lastOutboundAt: iso(lastOut),
    daysSinceContact: daysSince(lastContact, now),
    daysInStage: daysSince(stageSince, now),
    messages: { total: messages.length, fromClient },
    calls: calls.length + aiCalls.length,
    proposals: { total: proposals.length, accepted: proposals.filter((p) => p.status === 'accepted').length, open: proposals.filter((p) => p.status === 'sent').length },
    invoices: {
      paid: paid.length, paidValue: paid.reduce((a, i) => a + (Number(i.amount) || 0), 0),
      open: openInv.length, openValue: openInv.reduce((a, i) => a + (Number(i.amount) || 0), 0),
      overdue: overdue.length, overdueValue: overdue.reduce((a, i) => a + (Number(i.amount) || 0), 0),
    },
    tasks: { open: openTasks.length, late: lateTasks.length },
    // Valor da relação: o que já fechou (negócio principal + adicionais) ou o que já pagou — o maior.
    lifetimeValue: Math.max(wonValue + extraWon, paid.reduce((a, i) => a + (Number(i.amount) || 0), 0)),
    sentiment: latest?.sentiment || null,
    intent: latest?.intent || null,
    nextStep: latest?.next_step || null,
  }
}

// Saúde 0–100: começa em 70 e cada sinal soma ou tira. Cada sinal vira uma frase.
function health(s, now = Date.now()) {
  let score = 70
  const factors = []
  const f = (delta, text) => { score += delta; factors.push({ ok: delta >= 0, delta, text }) }

  if (s.status === 'perdido') f(-40, 'Negócio marcado como perdido')
  if (s.daysSinceContact == null) f(-25, 'Nenhuma conversa ou ligação registrada')
  else if (s.daysSinceContact <= 3) f(10, s.daysSinceContact === 0 ? 'Conversaram hoje' : `Último contato há ${s.daysSinceContact} dia${s.daysSinceContact === 1 ? '' : 's'}`)
  else if (s.daysSinceContact <= 14) f(0, `Último contato há ${s.daysSinceContact} dias`)
  else if (s.daysSinceContact <= 30) f(-15, `Sem contato há ${s.daysSinceContact} dias`)
  else f(-30, `Sem contato há ${s.daysSinceContact} dias`)

  const inT = ts(s.lastInboundAt), outT = ts(s.lastOutboundAt)
  if (outT != null && (inT == null || outT > inT) && now - outT > 2 * DAY) {
    const d = daysSince(outT, now)
    f(-15, `Você mandou a última mensagem e ele não responde há ${d} dia${d === 1 ? '' : 's'}`)
  } else if (inT != null && now - inT <= 7 * DAY) f(10, 'Respondeu nos últimos 7 dias')

  if (s.sentiment === 'positivo') f(10, 'Conversa com tom positivo')
  else if (s.sentiment === 'negativo') f(-20, 'Conversa com tom negativo')
  if (s.intent === 'alta') f(10, 'Alta intenção de compra')
  if (s.invoices.overdue) f(-25, `${s.invoices.overdue} cobrança${s.invoices.overdue > 1 ? 's' : ''} vencida${s.invoices.overdue > 1 ? 's' : ''} (${brl(s.invoices.overdueValue)})`)
  else if (s.invoices.paid) f(5, `${s.invoices.paid} cobrança${s.invoices.paid > 1 ? 's' : ''} paga${s.invoices.paid > 1 ? 's' : ''}, nada vencido`)
  if (s.tasks.late) f(-10, `${s.tasks.late} tarefa${s.tasks.late > 1 ? 's' : ''} atrasada${s.tasks.late > 1 ? 's' : ''}`)
  if (s.status === 'negociando' && s.daysInStage != null && s.daysInStage > 30) f(-10, `Parado na mesma etapa há ${s.daysInStage} dias`)
  if (s.status === 'cliente') f(5, 'Já é cliente')

  score = Math.max(0, Math.min(100, Math.round(score)))
  const level = score >= 70 ? 'boa' : score >= 40 ? 'atencao' : 'risco'
  factors.sort((a, b) => a.delta - b.delta) // problemas primeiro
  return { score, level, factors }
}

function overview(src, now = Date.now()) {
  const summary = summarize(src, now)
  return { summary, health: health(summary, now) }
}

module.exports = { summarize, health, overview }
