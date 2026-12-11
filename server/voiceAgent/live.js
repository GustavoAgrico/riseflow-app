// Sessão de voz em tempo real com o Gemini Live (WebSocket bidirecional).
// Entra áudio PCM 16 kHz; sai áudio PCM 24 kHz, transcrições e chamadas de ferramenta.
// O próprio Gemini detecta quando a pessoa começa/para de falar e interrompe a fala
// do agente quando ela fala por cima (evento `interrupted`).
const { toGeminiSchema } = require('../agents/providers/gemini')

const URL = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent'
// Do mais rápido para o mais estável; a conta pode fixar outro em voice_agent.model.
const MODELS = ['gemini-3.1-flash-live-preview', 'gemini-3.8-live', 'gemini-2.5-flash-native-audio-latest']
const VOICES = {
  Kore: 'feminina, firme', Aoede: 'feminina, leve', Leda: 'feminina, jovem', Zephyr: 'feminina, clara',
  Puck: 'masculina, animada', Charon: 'masculina, informativa', Fenrir: 'masculina, empolgada', Orus: 'masculina, firme',
}

function declaration(t) {
  const hasParams = t.schema?.properties && Object.keys(t.schema.properties).length
  return { name: t.name, description: t.description, ...(hasParams ? { parameters: toGeminiSchema(t.schema) } : {}) }
}

/**
 * Abre a sessão. Resolve quando o Gemini confirma a configuração (setupComplete).
 * handlers: onAudio(buf24k), onInterrupted(), onTurnComplete(), onUserText(t), onAgentText(t),
 *           onToolCall([{id,name,args}]), onClose({code, reason})
 */
function openLive({ apiKey, model, voice = 'Kore', system, tools = [], handlers = {}, WebSocketImpl, timeoutMs = 15_000 }) {
  const WS = WebSocketImpl || require('ws')
  return new Promise((resolve, reject) => {
    const ws = new WS(`${URL}?key=${encodeURIComponent(apiKey)}`)
    let ready = false
    let closed = false
    const timer = setTimeout(() => { if (!ready) { try { ws.close() } catch { /* já fechou */ } reject(new Error('O Gemini Live não respondeu a tempo.')) } }, timeoutMs)
    const send = (obj) => { if (!closed && ws.readyState === 1) ws.send(JSON.stringify(obj)) }

    const session = {
      model,
      sendAudio(pcm16k) {
        if (pcm16k?.length) send({ realtimeInput: { audio: { data: Buffer.from(pcm16k).toString('base64'), mimeType: 'audio/pcm;rate=16000' } } })
      },
      // Texto como se fosse a vez da pessoa (ex.: "a ligação foi atendida, comece").
      sendText(text) { send({ clientContent: { turns: [{ role: 'user', parts: [{ text }] }], turnComplete: true } }) },
      respondTools(responses) { send({ toolResponse: { functionResponses: responses } }) },
      close() { if (!closed) { closed = true; try { ws.close() } catch { /* já fechou */ } } },
      get closed() { return closed },
    }

    ws.on('open', () => send({
      setup: {
        model: `models/${model}`,
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICES[voice] ? voice : 'Kore' } }, languageCode: 'pt-BR' },
        },
        systemInstruction: { parts: [{ text: system }] },
        ...(tools.length ? { tools: [{ functionDeclarations: tools.map(declaration) }] } : {}),
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        realtimeInputConfig: { automaticActivityDetection: { silenceDurationMs: 700, prefixPaddingMs: 200 } },
      },
    }))

    ws.on('message', (raw) => {
      let m
      try { m = JSON.parse(raw.toString()) } catch { return }
      if (m.setupComplete && !ready) { ready = true; clearTimeout(timer); resolve(session); return }
      if (m.toolCall?.functionCalls?.length) handlers.onToolCall?.(m.toolCall.functionCalls)
      const sc = m.serverContent
      if (!sc) return
      if (sc.interrupted) handlers.onInterrupted?.()
      for (const p of sc.modelTurn?.parts || []) {
        if (p.inlineData?.data) handlers.onAudio?.(Buffer.from(p.inlineData.data, 'base64'))
      }
      if (sc.inputTranscription?.text) handlers.onUserText?.(sc.inputTranscription.text)
      if (sc.outputTranscription?.text) handlers.onAgentText?.(sc.outputTranscription.text)
      if (sc.turnComplete) handlers.onTurnComplete?.()
    })

    ws.on('close', (code, reason) => {
      clearTimeout(timer)
      closed = true
      if (!ready) reject(new Error(`Gemini Live recusou a sessão (${code}): ${String(reason || '').slice(0, 200) || 'sem motivo'}`))
      else handlers.onClose?.({ code, reason: String(reason || '') })
    })
    ws.on('error', (e) => {
      clearTimeout(timer)
      if (!ready) reject(new Error(`Gemini Live: ${e.message}`))
    })
  })
}

// Tenta o modelo configurado e depois os da lista (um pode sair do ar ou não estar liberado na chave).
async function openLiveWithFallback(opts) {
  const list = [...new Set([opts.model, ...MODELS].filter(Boolean))]
  let last
  for (const model of list) {
    try { return await openLive({ ...opts, model }) } catch (e) { last = e }
  }
  throw last
}

module.exports = { openLive, openLiveWithFallback, MODELS, VOICES }
