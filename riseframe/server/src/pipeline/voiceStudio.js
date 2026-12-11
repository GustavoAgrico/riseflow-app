// Narração com IA pelo VoiceStudio (github.com/debpalash/VoiceStudio): o app de vozes que roda
// no computador da pessoa (ou numa máquina com placa de vídeo) e expõe uma API local na porta
// 3900. O Riseframe só CONVERSA com ele por HTTP — não embute o código nem os modelos.
//   GET  /health        → situação (motor, dispositivo, versão)
//   GET  /profiles      → vozes salvas (clonadas ou desenhadas) no VoiceStudio
//   POST /generate      → multipart (text, language, profile_id | ref_audio + ref_text, speed…)
//                          → áudio WAV (audio/wav)
// Configuração: VOICESTUDIO_URL (padrão http://127.0.0.1:3900) e, para uma máquina remota,
// VOICESTUDIO_KEY (Authorization: Bearer). No mesmo computador não precisa de chave.
// Licenças: o app é AGPL-3.0 e os pesos do motor padrão (OmniVoice) são NÃO comerciais
// (CC-BY-NC) — para vídeos comerciais escolha no VoiceStudio um motor com licença comercial.
import fs from 'node:fs/promises';
import path from 'node:path';

export const voiceStudioUrl = () => String(process.env.VOICESTUDIO_URL || 'http://127.0.0.1:3900').replace(/\/+$/, '');
const key = () => process.env.VOICESTUDIO_KEY || '';
const headers = () => (key() ? { Authorization: `Bearer ${key()}` } : {});

export class VoiceStudioError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

/** Mensagem clara para cada falha comum. Puro. */
export function explainFailure(err, res = null) {
  if (res?.status === 401 || res?.status === 403) return new VoiceStudioError('O VoiceStudio pediu chave: configure VOICESTUDIO_KEY no servidor do Riseframe (a mesma OMNIVOICE_API_KEY do VoiceStudio).', 401);
  if (res?.status === 503) return new VoiceStudioError('O VoiceStudio ainda está carregando o modelo de voz — tente de novo em uns 30 segundos.', 503);
  if (res) return new VoiceStudioError(`O VoiceStudio respondeu ${res.status}.`, 502);
  const code = err?.cause?.code || err?.code || '';
  if (/ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|ECONNRESET/.test(code) || /fetch failed/i.test(String(err?.message))) {
    return new VoiceStudioError(`O VoiceStudio não está aberto (${voiceStudioUrl()}). Abra o app VoiceStudio neste computador (ou ajuste VOICESTUDIO_URL) e tente de novo.`, 503);
  }
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError') return new VoiceStudioError('O VoiceStudio demorou demais para responder (sem placa de vídeo a voz sai mais devagar — tente um texto menor).', 504);
  return new VoiceStudioError(err?.message || 'falha ao falar com o VoiceStudio', 502);
}

/** Situação do VoiceStudio. → { ok, url, engine?, device?, version?, error? } */
export async function voiceStudioStatus({ fetchFn = fetch } = {}) {
  const url = voiceStudioUrl();
  try {
    const r = await fetchFn(`${url}/health`, { headers: headers(), signal: AbortSignal.timeout(4000) });
    if (!r.ok) return { ok: false, url, error: explainFailure(null, r).message };
    const d = await r.json().catch(() => ({}));
    return { ok: true, url, engine: String(d.engine || ''), device: String(d.device || ''), version: String(d.version || '') };
  } catch (err) {
    return { ok: false, url, error: explainFailure(err).message };
  }
}

/** Vozes salvas no VoiceStudio. → [{ id, name, language, kind }] */
export async function listVoiceProfiles({ fetchFn = fetch } = {}) {
  let r;
  try {
    r = await fetchFn(`${voiceStudioUrl()}/profiles`, { headers: headers(), signal: AbortSignal.timeout(8000) });
  } catch (err) {
    throw explainFailure(err);
  }
  if (!r.ok) throw explainFailure(null, r);
  const d = await r.json().catch(() => []);
  const list = Array.isArray(d) ? d : Array.isArray(d?.profiles) ? d.profiles : [];
  return list
    .map((p) => ({ id: String(p?.id ?? '').slice(0, 64), name: String(p?.name || 'Voz').slice(0, 60), language: String(p?.language || ''), kind: String(p?.kind || '') }))
    .filter((p) => /^[\w-]{1,64}$/.test(p.id))
    .slice(0, 100);
}

/** Texto da narração limpo (até 3000 caracteres). Puro. */
export function cleanNarration(text) {
  return String(text || '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 3000);
}

/**
 * Gera a narração. Com `profileId` usa uma voz salva no VoiceStudio; com `refFile` clona a voz
 * do trecho (5–15 s de fala limpa; só com permissão do dono da voz).
 * → Buffer com o WAV
 */
export async function generateVoice({ text, language = 'pt-BR', profileId = '', refFile = '', refText = '', speed = 1, instruct = '', fetchFn = fetch, timeoutMs = 300_000 } = {}) {
  const t = cleanNarration(text);
  if (!t) throw new VoiceStudioError('Escreva o texto da narração.', 400);
  const form = new FormData();
  form.set('text', t);
  form.set('language', language || 'pt-BR');
  form.set('speed', String(Math.max(0.5, Math.min(2, Number(speed) || 1))));
  if (instruct) form.set('instruct', String(instruct).slice(0, 300));
  if (profileId) form.set('profile_id', String(profileId));
  if (refFile) {
    const buf = await fs.readFile(refFile);
    form.set('ref_audio', new Blob([buf]), path.basename(refFile));
    if (refText) form.set('ref_text', String(refText).slice(0, 1000));
  }
  let r;
  try {
    r = await fetchFn(`${voiceStudioUrl()}/generate`, { method: 'POST', headers: headers(), body: form, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    throw explainFailure(err);
  }
  if (!r.ok) throw explainFailure(null, r);
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new VoiceStudioError('O VoiceStudio não devolveu um áudio WAV.', 502);
  }
  return buf;
}

/** Duração (s) de um WAV PCM pelo cabeçalho. Puro. */
export function wavDuration(buf) {
  try {
    let off = 12;
    let byteRate = 0;
    while (off + 8 <= buf.length) {
      const id = buf.toString('ascii', off, off + 4);
      const size = buf.readUInt32LE(off + 4);
      if (id === 'fmt ') byteRate = buf.readUInt32LE(off + 16);
      if (id === 'data') {
        const len = size > 0 && size < 0xffffffff && off + 8 + size <= buf.length ? size : buf.length - off - 8;
        return byteRate ? +(len / byteRate).toFixed(2) : null;
      }
      off += 8 + size + (size % 2);
    }
  } catch { /* cabeçalho estranho */ }
  return null;
}
