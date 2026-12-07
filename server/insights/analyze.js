// Análise de conversa + memória do cliente (equivalente grátis ao "Conversation
// Intelligence + Memories" da Twilio): a IA lê a conversa nova e a memória que já
// existe e devolve um JSON validado aqui. Funções puras (testadas) + a chamada à IA.
const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)

const SENTIMENTS = ['positivo', 'neutro', 'negativo']
const INTENTS = ['alta', 'media', 'baixa']
const MAX_TRANSCRIPT = 7000
const MAX_FACTS = 12

const isOut = (m) => ['outbound', 'sent'].includes(m.direction)

// Mensagens → "Cliente: …" / "Atendente: …", das mais antigas para as mais novas,
// cortando do começo se passar do limite (fica o mais recente).
function buildTranscript(messages = [], { max = MAX_TRANSCRIPT } = {}) {
  const lines = messages
    .filter(m => m && String(m.content || '').trim())
    .map(m => `${isOut(m) ? 'Atendente' : 'Cliente'}: ${clip(m.content, 600)}`)
  let out = lines.join('\n')
  while (out.length > max && lines.length > 1) { lines.shift(); out = lines.join('\n') }
  return out.slice(-max)
}

function buildPrompt({ memory, transcript, contactName, source = 'whatsapp' }) {
  const facts = (memory?.facts || []).map(f => `- ${typeof f === 'string' ? f : f.text}`).join('\n') || '(nada ainda)'
  const system = [
    'Você analisa conversas de vendas e atendimento de uma empresa brasileira e mantém a memória de cada cliente.',
    'Responda SOMENTE com um objeto JSON válido, sem texto antes ou depois, no formato:',
    '{"resumo":"2 a 3 frases sobre o que aconteceu","sentimento":"positivo|neutro|negativo","intencao":"alta|media|baixa",',
    '"objecoes":["…"],"interesses":["…"],"proximo_passo":"ação concreta para o vendedor","fatos":["…"],"perfil":"1 a 2 frases sobre quem é o cliente"}',
    'Regras: "fatos" é a memória COMPLETA e atualizada do cliente (junte com a memória atual, corrija o que mudou, tire o que ficou velho),',
    `no máximo ${MAX_FACTS} itens curtos e úteis para vender/atender (nome, empresa, cargo, necessidade, orçamento, prazo, quem decide, preferências, problemas, produtos citados).`,
    '"objecoes": tudo que trava ou adia a compra, mesmo dito de leve (ex.: "achou caro", "precisa falar com o sócio", "já usa outro sistema", "sem tempo agora", "vai pensar"). Lista vazia só se não houver nenhuma.',
    '"interesses": o que o cliente quer ou valoriza (produto, benefício, condição).',
    'Não invente: só o que está na conversa ou na memória. Não guarde senhas, documentos, cartões ou dados de saúde.',
    'Intenção = vontade de comprar agora (alta: pediu proposta/preço e não tem trava forte; media: interessado com objeções; baixa: só curiosidade ou recusou). Use português do Brasil.',
  ].join('\n')
  const user = [
    `Cliente: ${contactName || 'sem nome'} · canal: ${source === 'call' ? 'ligação' : 'WhatsApp'}`,
    `Memória atual:\n${facts}`,
    memory?.profile ? `Perfil atual: ${memory.profile}` : '',
    `Conversa nova:\n${transcript}`,
  ].filter(Boolean).join('\n\n')
  return { system, user }
}

// Texto da IA → análise validada (ou null se não der para ler).
function parseInsight(text) {
  const s = String(text || '')
  const start = s.indexOf('{'), end = s.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  let j
  try { j = JSON.parse(s.slice(start, end + 1)) } catch { return null }
  const list = (v, n, each) => (Array.isArray(v) ? v : []).map(x => clip(typeof x === 'string' ? x : x?.text, each)).filter(Boolean).slice(0, n)
  const sentiment = fold(j.sentimento ?? j.sentiment)
  const intent = fold(j.intencao ?? j.intent)
  const summary = clip(j.resumo ?? j.summary, 500)
  if (!summary) return null
  return {
    summary,
    sentiment: SENTIMENTS.includes(sentiment) ? sentiment : 'neutro',
    intent: INTENTS.includes(intent) ? intent : 'baixa',
    objections: list(j.objecoes ?? j.objections, 5, 140),
    interests: list(j.interesses ?? j.interests, 5, 140),
    nextStep: clip(j.proximo_passo ?? j.next_step, 240),
    facts: list(j.fatos ?? j.facts, MAX_FACTS, 160),
    profile: clip(j.perfil ?? j.profile, 320),
  }
}

// Se a IA não devolver fatos, mantém os antigos (a memória nunca some por uma falha).
function mergeMemory(old = {}, insight) {
  const keep = (old.facts || []).map(f => (typeof f === 'string' ? f : f.text)).filter(Boolean)
  const facts = insight.facts.length ? insight.facts : keep
  const seen = new Set()
  return {
    facts: facts.filter(f => { const k = fold(f); if (seen.has(k)) return false; seen.add(k); return true }).slice(0, MAX_FACTS),
    profile: insight.profile || old.profile || '',
  }
}

// Chama a IA da conta (grátis primeiro). deps.chat = chatComplete (injetável nos testes).
async function analyze({ userId, memory, messages, contactName, source }, deps = {}) {
  const transcript = buildTranscript(messages)
  if (!transcript) return { error: 'Conversa sem texto para analisar.' }
  const { system, user } = buildPrompt({ memory, transcript, contactName, source })
  const chat = deps.chat || require('../aiProvider').chatComplete
  const r = await chat({ userId, provider: 'auto', systemPrompt: system, userMessage: user, temperature: 0.2, maxTokens: 900 })
  if (!r?.success) return { error: r?.error || 'IA indisponível.' }
  const insight = parseInsight(r.response)
  if (!insight) return { error: 'A IA respondeu fora do formato. Tente de novo.' }
  return { insight, memory: mergeMemory(memory, insight) }
}

module.exports = { buildTranscript, buildPrompt, parseInsight, mergeMemory, analyze, MAX_FACTS }
