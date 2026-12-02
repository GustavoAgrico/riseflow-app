// Provedores de IA com tier gratuito (Gemini e Groq). Usados pelo atendente automático
// (aiAttendant.js) e pelo /api/ai/chat (aiProvider.js). Nunca lançam: falha → null.
const axios = require('axios')
const { pickGeminiModel, forgetGeminiModel, noteGeminiFailure, geminiPausedFor } = require('./geminiModels')

// Google Gemini — tier gratuito (chave do Google AI Studio). O modelo é o "flash" estável mais
// novo que a chave enxerga (geminiModels.js): nomes fixos quebram quando o Google aposenta um.
// Os modelos novos raciocinam antes de responder: +1024 tokens de folga para o raciocínio.
async function askGemini(key, systemPrompt, userMessage, maxTokens = 300) {
  if (!key || geminiPausedFor(key)) return null // em pausa (limite/sobrecarga): vai direto ao Groq
  try {
    const model = await pickGeminiModel(key)
    const { data } = await axios.post(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userMessage }] }],
        generationConfig: { maxOutputTokens: maxTokens + 1024, temperature: 0.7 },
      },
      { params: { key }, headers: { 'Content-Type': 'application/json' }, timeout: 30_000 }
    )
    const text = (data.candidates?.[0]?.content?.parts || []).filter(p => p.text && !p.thought).map(p => p.text).join('').trim()
    return text || null
  } catch (e) {
    if (e.response?.status === 404) forgetGeminiModel(key)
    const paused = noteGeminiFailure(key, e)
    const msg = String(e.response?.data?.error?.message ?? e.message).split('\n')[0].slice(0, 160)
    console.warn(`[IA] Gemini falhou (${e.response?.status || 'rede'}): ${msg}${paused ? ` — pausado ${Math.round(paused / 1000)} s` : ''}`)
    return null
  }
}

// Groq — tier gratuito (API compatível com OpenAI). O limite grátis é por modelo, então tenta
// três em sequência. O llama-3.3-70b-versatile saiu do Groq. Os gpt-oss raciocinam antes de
// responder: +300 tokens de folga para o raciocínio não comer a resposta.
const GROQ_MODELS = [
  { model: 'openai/gpt-oss-120b', reasoning_effort: 'low' },
  { model: 'qwen/qwen3.8-27b' },
  { model: 'openai/gpt-oss-20b', reasoning_effort: 'low' },
]
async function askGroq(key, systemPrompt, userMessage, maxTokens = 300) {
  if (!key) return null
  for (const opt of GROQ_MODELS) {
    try {
      const { data } = await axios.post('https://api.groq.com/openai/v1/chat/completions', {
        ...opt,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userMessage },
        ],
        max_tokens: maxTokens + 300,
        temperature: 0.7,
      }, { headers: { Authorization: `Bearer ${key}` }, timeout: 30_000 })
      const text = data.choices?.[0]?.message?.content?.trim()
      if (text) return text
    } catch (e) {
      console.warn(`[IA] Groq ${opt.model} falhou:`, e.response?.data?.error?.message ?? e.message)
      if (e.response?.status === 401) return null // chave inválida: os outros modelos também falhariam
    }
  }
  return null
}

module.exports = { askGemini, askGroq, GROQ_MODELS }
