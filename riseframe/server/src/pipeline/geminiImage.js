// Imagens criadas com o GEMINI para o B-roll (v1.154), com a chave da própria pessoa (Google AI Studio).
// Uma chamada por imagem; quem cobra é o Google. A chave nunca vai para o log nem volta para a tela.
import { DEFAULT_GEMINI_MODEL, GEMINI_IMAGE_MODELS } from '../../../shared/imagePrompt.js';
import { makeLogger } from '../logger.js';

const log = makeLogger('gemini');
const HOST = 'https://generativelanguage.googleapis.com/v1beta/models';
// modelo da lista fora do ar para esta chave: tenta este
const FALLBACK = 'gemini-2.5-flash-image';

export const cleanGeminiKey = (k) => { const s = String(k || '').trim(); return /^[A-Za-z0-9_.-]{30,200}$/.test(s) ? s : ''; };
export const cleanGeminiModel = (id) => (GEMINI_IMAGE_MODELS.some((m) => m.id === id) ? id : DEFAULT_GEMINI_MODEL);

const fail = (message, extra = {}) => Object.assign(new Error(message), { gemini: true, ...extra });

/** O erro do Google em português, dizendo o que fazer. Puro. */
export function geminiError(status, body = {}) {
  const msg = String(body?.error?.message || '');
  const why = String(body?.error?.status || '');
  if (/API key not valid|API_KEY_INVALID/i.test(msg) || status === 401) return fail('o Google recusou a chave do Gemini: confira se copiou a chave inteira', { status, badKey: true });
  if (status === 403) return fail('esta chave do Google não tem permissão para o Gemini: crie uma nova em aistudio.google.com/apikey', { status, badKey: true });
  if (status === 429 || /RESOURCE_EXHAUSTED/.test(why)) {
    const free = /limit: 0|free_tier/i.test(msg);
    return fail(free ? 'o plano grátis do Google não cria imagens pela API: ative o faturamento da chave em aistudio.google.com' : 'limite do Gemini atingido agora: espere um minuto ou confira os créditos em aistudio.google.com', { status, quota: true, free });
  }
  if (status === 404) return fail('este modelo de imagem do Gemini não está disponível para a sua chave', { status, noModel: true });
  if (status >= 500) return fail('o Gemini está fora do ar ou sobrecarregado agora', { status, retry: true });
  return fail(`o Gemini não aceitou o pedido${msg ? `: ${msg.slice(0, 160)}` : ` (erro ${status})`}`, { status });
}

/** A imagem dentro da resposta → { data: Buffer, type } ou erro com o motivo. Puro. */
export function readGeminiImage(d) {
  const cand = d?.candidates?.[0];
  const part = (cand?.content?.parts || []).filter((p) => !p.thought).map((p) => p.inlineData || p.inline_data).filter((x) => x?.data).pop();
  if (part) return { data: Buffer.from(part.data, 'base64'), type: part.mimeType || part.mime_type || 'image/png' };
  const why = `${d?.promptFeedback?.blockReason || ''} ${cand?.finishReason || ''}`;
  if (/SAFETY|PROHIBITED|BLOCK|RECITATION/i.test(why)) throw fail('o Gemini não quis criar esta cena (filtro de segurança): escreva a cena de outro jeito', { blocked: true });
  throw fail('o Gemini respondeu sem imagem', { retry: true });
}

/**
 * Cria uma imagem. `ref`: { data: Buffer, type } de uma cena anterior (mesmos personagens).
 * @returns {Promise<{ data: Buffer, type: string, model: string }>}
 */
export async function geminiImage(prompt, { key, model, aspect = '9:16', ref = null, fetchFn = fetch, timeoutMs = 120_000, pause = 2500 } = {}) {
  const k = cleanGeminiKey(key);
  if (!k) throw fail('falta a chave do Gemini', { badKey: true });
  let id = cleanGeminiModel(model);
  const parts = [...(ref?.data ? [{ inlineData: { mimeType: ref.type || 'image/png', data: Buffer.from(ref.data).toString('base64') } }] : []), { text: prompt }];
  const body = JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: aspect } } });
  for (let tries = 0; ; tries++) {
    try {
      const r = await fetchFn(`${HOST}/${id}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': k }, body, signal: AbortSignal.timeout(timeoutMs) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw geminiError(r.status, d);
      const img = readGeminiImage(d);
      if (img.data.length < 1000) throw fail('o Gemini devolveu uma imagem vazia', { retry: true });
      return { ...img, model: id };
    } catch (err) {
      if (err.noModel && id !== FALLBACK) { log.warn(`${id} indisponível para esta chave: usando ${FALLBACK}`); id = FALLBACK; continue; }
      const net = !err.gemini; // rede caiu ou passou do tempo
      if ((err.retry || net) && tries < 2) { await new Promise((ok) => { setTimeout(ok, pause * (tries + 1)); }); continue; }
      throw net ? fail(/abort|timeout/i.test(`${err.name} ${err.message}`) ? 'o Gemini demorou demais para responder' : 'não deu para falar com o Gemini: confira a internet') : err;
    }
  }
}
export const imageExt = (type) => (/jpe?g/.test(type) ? 'jpg' : /webp/.test(type) ? 'webp' : 'png');
