// Música do acervo livre (Openverse): busca, download e ponto de entrada da faixa.
// Sem chave: 100 pedidos/min e 1000/dia por conexão — as buscas ficam guardadas 1 h. Com uma
// chave grátis do Openverse (OPENVERSE_CLIENT_ID / OPENVERSE_CLIENT_SECRET), o limite sobe.
import path from 'node:path';
import fs from 'node:fs';
import { makeLogger } from '../logger.js';
import { download } from './broll.js';
import { readPcm } from './cutRefine.js';
import { MUSIC_MOODS, cleanTrack, rankTracks, musicEntryOffset } from '../../../shared/freeMusic.js';

const log = makeLogger('music');
const API = 'https://api.openverse.org/v1';
const cache = new Map(); // chave da busca → { at, tracks }
const CACHE_MS = 60 * 60 * 1000;
let token = null; // { value, until }

async function authHeader(fetchFn) {
  const id = process.env.OPENVERSE_CLIENT_ID;
  const secret = process.env.OPENVERSE_CLIENT_SECRET;
  if (!id || !secret) return {};
  if (token && token.until > Date.now() + 60_000) return { Authorization: `Bearer ${token.value}` };
  try {
    const r = await fetchFn(`${API}/auth_tokens/token/`, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret }).toString(),
      signal: AbortSignal.timeout(15_000),
    });
    const d = await r.json();
    if (r.ok && d.access_token) {
      token = { value: d.access_token, until: Date.now() + (Number(d.expires_in) || 3600) * 1000 };
      return { Authorization: `Bearer ${token.value}` };
    }
  } catch (e) { log.warn(`chave do Openverse: ${e.message}`); }
  return {};
}

/** Erro com mensagem para a tela (limite, rede…). */
class MusicError extends Error {}

async function getJson(url, fetchFn) {
  const r = await fetchFn(url, { headers: { Accept: 'application/json', ...(await authHeader(fetchFn)) }, signal: AbortSignal.timeout(20_000) });
  if (r.status === 429) throw new MusicError('o acervo de músicas está com muitos pedidos agora — tente em alguns minutos (ou use a trilha gerada)');
  if (!r.ok) throw new MusicError(`o acervo de músicas respondeu ${r.status}`);
  return r.json();
}

/**
 * Busca músicas livres para uso comercial. `q` = texto da pessoa; `mood` = clima (MUSIC_MOODS).
 * @returns {Promise<Array>} faixas já ordenadas para o vídeo (rankTracks)
 */
export async function searchFreeMusic({ q = '', mood = '', dur = 30, page = 1, fetchFn = fetch } = {}) {
  const queries = q ? [String(q).slice(0, 80)] : (MUSIC_MOODS[mood]?.q || MUSIC_MOODS.cinematico.q).slice(0, 2);
  const all = [];
  const seen = new Set();
  for (const query of queries) {
    const key = `${query}|${page}`;
    let tracks = cache.get(key)?.at > Date.now() - CACHE_MS ? cache.get(key).tracks : null;
    if (!tracks) {
      const params = new URLSearchParams({ q: query, category: 'music', license_type: 'commercial,modification', page_size: '20', page: String(page), mature: 'false' });
      const d = await getJson(`${API}/audio/?${params}`, fetchFn);
      tracks = (d.results || []).map(cleanTrack).filter((t) => t && (t.duration == null || t.duration >= 20));
      cache.set(key, { at: Date.now(), tracks });
    }
    for (const t of tracks) if (!seen.has(t.id)) { seen.add(t.id); all.push(t); }
  }
  return rankTracks(all, { dur });
}

/** A faixa pelo id do Openverse (o servidor busca a URL de novo: o cliente nunca manda URL). */
export async function freeTrack(id, { fetchFn = fetch } = {}) {
  if (!/^[\w-]{8,64}$/.test(String(id || ''))) throw new MusicError('faixa inválida');
  const d = await getJson(`${API}/audio/${encodeURIComponent(id)}/`, fetchFn);
  const t = cleanTrack(d);
  if (!t) throw new MusicError('essa faixa não tem licença livre para uso comercial');
  return t;
}

/** Energia (RMS) do começo da faixa em janelas de 0,5 s — para pular a introdução parada. */
export async function musicEnvelope(file, seconds = 45) {
  const x = await readPcm(file, 0, seconds, 8000);
  if (!x) return [];
  const step = 4000; // 0,5 s a 8 kHz
  const out = [];
  for (let i = 0; i + step <= x.length; i += step) {
    let s = 0;
    for (let k = i; k < i + step; k++) s += x[k] * x[k];
    out.push(+Math.sqrt(s / step).toFixed(5));
  }
  return out;
}

/**
 * Baixa a faixa para `dir` e calcula onde ela entra no vídeo.
 * @returns {Promise<{file:string, track:object, offset:number}>}
 */
export async function fetchFreeMusic(track, dir, { dur = 30, fetchOnce = download } = {}) {
  const ext = /format=mp3|\.mp3(\?|$)/i.test(track.url) || track.source === 'jamendo' ? 'mp3' : (path.extname(new URL(track.url).pathname).slice(1).toLowerCase() || 'mp3');
  const file = path.join(dir, `musica_${track.id.slice(0, 12)}.${/^(mp3|ogg|wav|flac|m4a|aac)$/.test(ext) ? ext : 'mp3'}`);
  await fetchOnce(track.url, file, { timeoutMs: 90_000, maxBytes: 40e6 });
  if (!fs.existsSync(file) || fs.statSync(file).size < 20_000) throw new MusicError('não deu para baixar essa música');
  const env = await musicEnvelope(file).catch(() => []);
  const offset = musicEntryOffset(env, { trackDur: track.duration, dur });
  log.info(`música "${track.title}" — ${track.creator} (${track.license}${track.licenseVersion ? ` ${track.licenseVersion}` : ''}, ${track.source}); entra em ${offset}s`);
  return { file, track, offset };
}

/** Para o automático: busca pelo clima e baixa a melhor faixa (a 1ª que baixar). */
export async function autoFreeMusic(mood, dir, { dur = 30, fetchFn = fetch, fetchOnce = download } = {}) {
  const list = await searchFreeMusic({ mood, dur, fetchFn });
  let lastErr = null;
  for (const t of list.slice(0, 3)) {
    try {
      return await fetchFreeMusic(t, dir, { dur, fetchOnce });
    } catch (e) { lastErr = e; log.warn(`música "${t.title}" não baixou: ${e.message}`); }
  }
  throw lastErr || new MusicError('nenhuma música do acervo serviu para esse clima');
}

export { MusicError };
