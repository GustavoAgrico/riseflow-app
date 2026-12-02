// Escolhe o modelo Gemini "flash" estável mais novo que a chave enxerga (API do Google AI
// Studio, plano gratuito). Evita fixar um nome que o Google aposenta — como o Groq fez com o
// llama-3.3-70b-versatile. Resultado guardado por 6 h por chave.
const axios = require('axios')
const crypto = require('crypto')

const FALLBACK_MODEL = 'gemini-2.5-flash'
const TTL_MS = 6 * 3600_000
const cache = new Map() // hash da chave → { at, model }

function versionOf(name) {
  const m = /^models\/gemini-(\d+(?:\.\d+)?)-flash$/.exec(name)
  return m ? Number(m[1]) : null
}

async function pickGeminiModel(key, http = axios) {
  const id = crypto.createHash('sha1').update(String(key)).digest('hex')
  const hit = cache.get(id)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.model
  let model = FALLBACK_MODEL
  try {
    const { data } = await http.get('https://generativelanguage.googleapis.com/v1beta/models', {
      params: { key, pageSize: 200 }, timeout: 15_000,
    })
    const best = (data?.models || [])
      .filter(m => (m.supportedGenerationMethods || []).includes('generateContent') && versionOf(m.name) != null)
      .sort((a, b) => versionOf(b.name) - versionOf(a.name))[0]
    if (best) model = best.name.replace(/^models\//, '')
  } catch { /* sem lista: usa o padrão */ }
  cache.set(id, { at: Date.now(), model })
  return model
}

function forgetGeminiModel(key) {
  cache.delete(crypto.createHash('sha1').update(String(key)).digest('hex'))
}

// Pausa do Gemini por chave. No plano gratuito o Google limita a poucas chamadas por minuto
// (429, "retry in 52s") e às vezes fica sobrecarregado (503). Insistir a cada mensagem só
// soma espera antes do Groq responder: durante a pausa a chave é pulada direto.
const cooling = new Map() // hash da chave → até quando pular
const idOf = (key) => crypto.createHash('sha1').update(String(key)).digest('hex')

function pauseMsFor(status, message = '', details = []) {
  if (status === 429) {
    const info = (details || []).find(d => /RetryInfo/.test(d?.['@type'] || ''))
    const s = Number(String(info?.retryDelay || '').replace(/s$/, '')) || Number((/retry in ([\d.]+)s/i.exec(message) || [])[1])
    return Math.min(10 * 60_000, Math.max(15_000, Math.ceil((s || 60) * 1000)))
  }
  if (status === 503 || status === 500) return 30_000
  return 0
}

// Recebe o erro do axios; devolve quantos ms a chave ficará pausada (0 = sem pausa).
function noteGeminiFailure(key, err, now = Date.now()) {
  const ms = pauseMsFor(err?.response?.status, err?.response?.data?.error?.message, err?.response?.data?.error?.details)
  if (key && ms) cooling.set(idOf(key), now + ms)
  return ms
}

function geminiPausedFor(key, now = Date.now()) {
  const until = cooling.get(idOf(key)) || 0
  if (until <= now) { cooling.delete(idOf(key)); return 0 }
  return until - now
}

module.exports = { pickGeminiModel, forgetGeminiModel, FALLBACK_MODEL, noteGeminiFailure, geminiPausedFor, pauseMsFor }
