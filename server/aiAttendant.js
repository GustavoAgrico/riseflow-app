// Atendimento Inteligente (IA) — roda LOCALMENTE no proxy, junto do motor de
// funis. A Edge Function da nuvem tinha a mesma lógica, mas não alcança o
// Baileys em localhost; quem responde de verdade é este módulo.
//
// Chamado pelo webhook ANTES dos funis: se a IA responder, os funis não rodam
// para esta mensagem (evita resposta dupla). Exceções em que a IA cede:
//   - contato no meio de um funil aguardando resposta (o funil retoma);
//   - conversa marcada como waiting_human (humano assumiu — IA fica quieta).
//
// Config: tabela attendant_config (página /smart-attendant). FAQ: knowledge_base.
// API keys: tabela settings (gemini_key / groq_key / openai_key / anthropic_key) do dono da config.
const axios = require('axios')
const { supabase, isConfigured } = require('./supabaseClient')
const { sendText, getWaitingExecution, hasMatchingFlow } = require('./flowEngine')
const { askGemini, askGroq } = require('./aiFree')
const { parseActions, actionsPrompt } = require('./aiActionParser')
const aiActions = require('./aiActions')
const crm = require('./crmActions')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const jidToNumber = (jid) => String(jid || '').split('@')[0].split(':')[0]

/* Anti-loop: nº de respostas automáticas por contato (em memória).
   Zera após 6h sem respostas — uma conversa nova no dia seguinte recomeça. */
const autoCount = new Map() // phone -> { count, last }
const COUNT_RESET_MS = 6 * 60 * 60 * 1000

function countFor(phone) {
  const e = autoCount.get(phone)
  return e && Date.now() - e.last < COUNT_RESET_MS ? e.count : 0
}
function bump(phone) {
  autoCount.set(phone, { count: countFor(phone) + 1, last: Date.now() })
}

function buildSystemPrompt(config, faqs, historyText, contactName, memoryText = '') {
  const faqText = (faqs || []).map((f) => `P: ${f.question}\nR: ${f.answer}`).join('\n\n')
  const noAnswer = config.no_answer_action === 'check'
    ? '- Se não souber responder, diga que vai verificar a informação e retorna em breve'
    : '- Se não souber responder, responda exatamente: [TRANSFERIR]'
  return `${config.personality || 'Você é um atendente profissional e simpático.'}

REGRAS:
- Nome da empresa: ${config.company_name || 'nossa empresa'}
- Horário de atendimento: ${config.business_hours || '08:00-18:00 Seg-Sex'}
- ${config.custom_rules || ''}
${noAnswer}
- Se o cliente pedir para falar com humano/atendente, responda exatamente: [TRANSFERIR]
- Respostas curtas e objetivas (máximo 3 frases)
- Use emojis com moderação
- Nunca invente informações, preços ou produtos que não estão na base de conhecimento
${!faqText && !String(config.custom_rules || '').trim() ? `- ATENÇÃO: você ainda não recebeu nenhuma informação sobre o que a empresa oferece. Não sugira nem descreva serviços, produtos, eventos ou opções. Cumprimente, pergunte em que a pessoa precisa de ajuda e diga que um especialista da equipe vai explicar os detalhes. Se ela pedir detalhes do que a empresa faz, responda exatamente: [TRANSFERIR]
` : ''}
BASE DE CONHECIMENTO:
${faqText || 'Nenhuma FAQ cadastrada ainda.'}

${memoryText ? `O QUE JÁ SABEMOS DESTE CLIENTE (memória de conversas anteriores — use para personalizar, sem repetir tudo):
${memoryText}

` : ''}HISTÓRICO DA CONVERSA:
${historyText || '(sem histórico)'}

Cliente se chama: ${contactName || 'Cliente'}`
}

// askGemini / askGroq (tier gratuito) ficam em aiFree.js — também usados pelo /api/ai/chat.

async function askOpenAI(key, systemPrompt, userMessage, maxTokens = 300) {
  if (!key) return null
  try {
    const { data } = await axios.post('https://api.openai.com/v1/chat/completions', {
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userMessage },
      ],
      max_tokens: maxTokens,
      temperature: 0.7,
    }, { headers: { Authorization: `Bearer ${key}` }, timeout: 30_000 })
    return data.choices?.[0]?.message?.content ?? null
  } catch (e) {
    console.warn('[IA] OpenAI falhou:', e.response?.data?.error?.message ?? e.message)
    return null
  }
}

async function askClaude(key, systemPrompt, userMessage, maxTokens = 300) {
  if (!key) return null
  try {
    const { data } = await axios.post('https://api.anthropic.com/v1/messages', {
      model: 'claude-haiku-4-5-20251001',
      system: systemPrompt,
      messages: [{ role: 'user', content: userMessage }],
      max_tokens: maxTokens,
    }, {
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      timeout: 30_000,
    })
    return data.content?.[0]?.text ?? null
  } catch (e) {
    console.warn('[IA] Claude falhou:', e.response?.data?.error?.message ?? e.message)
    return null
  }
}

/* Nenhuma IA respondeu: o limite por minuto das grátis passa rápido, então tenta mais uma vez.
   Continuou sem resposta → avisa uma pessoa, em vez de deixar o cliente no silêncio. */
const RETRY_MS = 20_000
async function answerOrWarn({ ask, stillOurs = async () => true, warn, wait = sleep }) {
  const first = await ask()
  if (first) return first
  await wait(RETRY_MS)
  if (!(await stillOurs())) return null // alguém assumiu nesse meio-tempo
  const second = await ask()
  if (second) return second
  await warn()
  return null
}

const warnNoAnswer = ({ userId, phone, name, summary }) =>
  require('./handoff').escalate({ userId, phone, name, reason: 'ia_indisponivel', summary, stopAI: false, assistant: 'Atendente IA' })
    .catch((e) => console.warn('[IA] aviso de falha não saiu:', e?.message || e))

/* Entrada principal. Retorna true se a IA respondeu (webhook então pula os funis). */
async function aiRespond({ jid, text, pushName, fromMe, userId: ownerId }) {
  if (!isConfigured || fromMe || !jid || !text) return false

  try {
    // Config do atendente do DONO da mensagem (multi-tenant). Sem dono conhecido
    // (webhook legado da Evolution) cai na primeira habilitada (single-tenant).
    let q = supabase.from('attendant_config').select('*').eq('enabled', true)
    if (ownerId) q = q.eq('user_id', ownerId)
    const { data: config } = await q.limit(1).maybeSingle()
    if (!config) return false
    const userId = config.user_id
    const phone = jidToNumber(jid)

    if (jid.endsWith('@g.us') && !config.respond_groups) return false

    // Funil pausado em "Aguardar resposta" tem prioridade sobre a IA (escopado).
    const waiting = await getWaitingExecution(jid, userId)
    if (waiting) return false

    // Se algum funil ativo DESTE usuário dispararia para esta mensagem
    // (palavra-chave, primeiro contato, horário), a IA cede ao motor de funis.
    if (await hasMatchingFlow(jid, text, userId)) return false

    // Humano assumiu a conversa → IA não responde mais.
    const { data: conv } = await supabase.from('conversations')
      .select('id, status').eq('user_id', userId).eq('contact_phone', phone)
      .maybeSingle()
    if (conv?.status === 'waiting_human') return false

    const max = Number(config.max_auto_messages) || 10
    if (countFor(phone) >= max) {
      console.log('[IA] Limite de respostas automáticas atingido p/', phone)
      return false
    }

    // Chaves da conta; sem nenhuma, as grátis da plataforma (fase de teste, com teto diário).
    const settings = await require('./aiKeys').getEffectiveKeys(userId)
    if (!settings?.gemini_key && !settings?.groq_key && !settings?.openai_key && !settings?.anthropic_key) {
      console.log(`[IA] conta ${String(userId).slice(0, 8)}: sem chave de IA${settings?.platformLimited ? ' (limite diário da IA da plataforma)' : ''}`)
      await warnNoAnswer({ userId, phone, name: pushName, summary: text })
      return false
    }

    // Histórico recente + FAQ → prompt.
    // Só mensagens DESTA conta (o mesmo número pode falar com outras contas do RiseFlow).
    const { data: history } = await supabase.from('messages')
      .select('content, direction').eq('user_id', userId).eq('contact_phone', phone)
      .order('created_at', { ascending: false }).limit(10)
    // direction pode vir como 'outbound'/'sent' (dados antigos) — trata os dois.
    const isOut = (d) => d === 'outbound' || d === 'sent'
    const historyText = (history || []).reverse()
      .map((m) => `${isOut(m.direction) ? 'Atendente' : 'Cliente'}: ${m.content}`)
      .join('\n')
    const { data: faqs } = await supabase.from('knowledge_base')
      .select('question, answer').eq('user_id', userId).limit(20)

    const memoryText = await require('./insights/memory').memoryForPrompt(userId, phone)
    let systemPrompt = buildSystemPrompt(config, faqs, historyText, pushName || phone, memoryText)

    // IA que age no CRM (attendant_config.ai_actions_mode): ensina os marcadores de ação.
    const actionsMode = aiActions.modeOf(config)
    let stages = null
    if (actionsMode !== 'off') {
      try { stages = await crm.getStages(userId) } catch { stages = crm.DEFAULT_STAGES }
      systemPrompt += '\n' + actionsPrompt({ stages, today: aiActions.todayBrt(), mode: actionsMode })
    }
    const maxTokens = actionsMode !== 'off' ? 450 : 300

    // Gratuitos primeiro (Groq ~1 s → Gemini), pagos como fallback (OpenAI → Claude).
    let response = await answerOrWarn({
      ask: async () => await askGroq(settings.groq_key, systemPrompt, text, maxTokens)
        || await askGemini(settings.gemini_key, systemPrompt, text, maxTokens)
        || await askOpenAI(settings.openai_key, systemPrompt, text, maxTokens)
        || await askClaude(settings.anthropic_key, systemPrompt, text, maxTokens),
      stillOurs: async () => {
        const { data } = await supabase.from('conversations').select('status').eq('user_id', userId).eq('contact_phone', phone).maybeSingle()
        return data?.status !== 'waiting_human'
      },
      warn: () => warnNoAnswer({ userId, phone, name: pushName, summary: text }),
    })
    if (!response) {
      console.log('[IA] Nenhuma resposta gerada (chave inválida/sem créditos/limite)')
      return false
    }

    // Tira os marcadores de ação SEMPRE (mesmo com ações desligadas) para o
    // contato nunca receber "[[ACAO ...]]".
    const parsed = parseActions(response)
    response = parsed.text

    if (response.includes('[TRANSFERIR]')) {
      response = 'Vou transferir você para um atendente humano. Um momento, por favor! 🙏'
      console.log('[IA] 🔄 Transferindo para humano:', phone)
      // Pausa a IA e chama o responsável (CRM + push + WhatsApp, com resumo e link).
      await require('./handoff').escalate({ userId, phone, name: pushName, reason: 'outro', summary: text, stopAI: true, assistant: 'Atendente IA' })
        .catch(async (e) => {
          console.warn('[IA] aviso ao responsável falhou:', e?.message || e)
          if (conv?.id) await supabase.from('conversations').update({ status: 'waiting_human', updated_at: new Date().toISOString() }).eq('id', conv.id)
        })
    }

    // Delay natural (parecer humano digitando) + envio.
    // sendText (flowEngine) já espelha a mensagem em conversations/messages.
    const delay = Math.min(Number(config.response_delay) || 0, 60)
    if (delay > 0) await sleep(delay * 1000)
    if (response) {
      await sendText({ jid, userId, pushName, contact: { name: pushName } }, response)
      bump(phone)
      console.log('[IA] 🤖 Respondeu:', response.slice(0, 60))
      const office = require('./office/feed')
      const who = office.firstName(pushName) || 'cliente'
      office.track(userId, 'atendente', 'prompt', { text: `Mensagem de ${who} no WhatsApp` })
      office.track(userId, 'atendente', 'activity', { kind: response.startsWith('Vou transferir') ? 'communicate' : 'respond', text: response.startsWith('Vou transferir') ? `Passou ${who} para um humano` : `Respondeu ${who}` })
      office.track(userId, 'atendente', 'idle')
    }

    // Ações no CRM depois da resposta (falhas ficam registradas em ai_actions).
    if (actionsMode !== 'off' && parsed.actions.length) {
      await aiActions.handleAiActions({
        userId, conversationId: conv?.id, who: { phone, name: pushName || null },
        actions: parsed.actions, config, stages,
      })
    }
    return Boolean(response) || parsed.actions.length > 0
  } catch (e) {
    console.error('[IA] Erro:', e?.message ?? e)
    return false
  }
}

/* Gera resposta de IA dentro de um nó de funil (actionAIReply).
   Diferente do aiRespond() que é o interceptador do webhook, esta função é
   chamada diretamente pelo flow engine como ação sequencial. */
async function generateFlowReply(ctx, nodeData = {}, vars = {}) {
  if (!isConfigured) return null
  const userId = ctx.userId
  if (!userId) return null

  try {
    // Chaves da conta; sem nenhuma, as grátis da plataforma.
    const settings = await require('./aiKeys').getEffectiveKeys(userId)
    if (!settings?.gemini_key && !settings?.groq_key && !settings?.openai_key && !settings?.anthropic_key) return null

    let systemPrompt = nodeData.instructions || ''
    if (nodeData.useSavedConfig) {
      const { data: config } = await supabase.from('attendant_config').select('*').eq('user_id', userId).eq('enabled', true).limit(1).maybeSingle()
      if (config) {
        const { data: faqs } = await supabase.from('knowledge_base').select('question, answer').eq('user_id', userId)
        const flowPhone = String(ctx.contact?.phone || ctx.phone || String(ctx.jid || '').split('@')[0] || '').replace(/\D/g, '')
        const flowMemory = flowPhone ? await require('./insights/memory').memoryForPrompt(userId, flowPhone) : ''
        // A configuração do atendente dá o contexto da empresa; as instruções do passo do funil vêm junto.
        systemPrompt = buildSystemPrompt(config, faqs, '', ctx.contact?.name || ctx.pushName || '', flowMemory)
          + (nodeData.instructions ? `\n\nInstruções deste passo do funil:\n${nodeData.instructions}` : '')
      }
    }
    if (!systemPrompt) systemPrompt = 'Você é um assistente prestativo. Responda de forma breve e objetiva.'

    const userMessage = ctx.text || '(contato enviou mensagem vazia)'
    const maxTokens = Math.min(Number(nodeData.maxTokens) || 500, 2000)

    const keys = {
      gemini: settings.gemini_key,
      groq: settings.groq_key,
      openai: settings.openai_key,
      anthropic: settings.anthropic_key,
    }

    let response = null
    if (keys.gemini) response = await askGemini(keys.gemini, systemPrompt, userMessage)
    if (!response && keys.groq) response = await askGroq(keys.groq, systemPrompt, userMessage)
    if (!response && keys.openai) response = await askOpenAI(keys.openai, systemPrompt, userMessage)
    if (!response && keys.anthropic) response = await askClaude(keys.anthropic, systemPrompt, userMessage)

    return response ? response.trim().slice(0, maxTokens * 4) : null
  } catch (e) {
    console.warn('[IA] generateFlowReply falhou:', e?.message ?? e)
    return null
  }
}

module.exports = { aiRespond, generateFlowReply, answerOrWarn, warnNoAnswer }
