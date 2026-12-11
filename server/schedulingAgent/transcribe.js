// Áudio do WhatsApp → texto em português.
// Groq (Whisper, plano grátis) primeiro; OpenAI como reserva. A mídia chega hospedada
// pelo wa-server (m.mediaUrl), então basta baixar e mandar para a transcrição.
const MAX_BYTES = 20 * 1024 * 1024

const ENDPOINTS = [
  { key: 'groq_key', url: 'https://api.groq.com/openai/v1/audio/transcriptions', model: 'whisper-large-v3-turbo' },
  { key: 'openai_key', url: 'https://api.openai.com/v1/audio/transcriptions', model: 'gpt-4o-mini-transcribe' },
]

async function download(url, fetchFn) {
  const r = await fetchFn(url)
  if (!r.ok) throw new Error(`não consegui baixar o áudio (${r.status})`)
  const buf = Buffer.from(await r.arrayBuffer())
  if (buf.length > MAX_BYTES) throw new Error('áudio grande demais')
  return { buf, type: r.headers?.get?.('content-type') || 'audio/ogg' }
}

/** Devolve o texto transcrito ou null (sem chave, falha ou áudio vazio). */
async function transcribe(mediaUrl, keys = {}, { fetchFn = fetch } = {}) {
  if (!mediaUrl) return null
  const usable = ENDPOINTS.filter(e => keys[e.key])
  if (!usable.length) return null
  let audio
  try { audio = await download(mediaUrl, fetchFn) } catch (e) { console.warn('[agendamento] áudio:', e.message); return null }
  for (const e of usable) {
    try {
      const form = new FormData()
      const ext = /mpeg|mp3/.test(audio.type) ? 'mp3' : /mp4|m4a|aac/.test(audio.type) ? 'm4a' : 'ogg'
      form.append('file', new Blob([audio.buf], { type: audio.type }), `audio.${ext}`)
      form.append('model', e.model)
      form.append('language', 'pt')
      const r = await fetchFn(e.url, { method: 'POST', headers: { Authorization: `Bearer ${keys[e.key]}` }, body: form })
      if (!r.ok) { console.warn(`[agendamento] transcrição ${e.model} falhou (${r.status})`); continue }
      const data = await r.json()
      const text = String(data?.text || '').trim()
      if (text) return text
    } catch (err) { console.warn(`[agendamento] transcrição ${e.model}:`, err.message) }
  }
  return null
}

module.exports = { transcribe }
