// Sons reais nos efeitos sonoros (Buscar no Openverse → Encaixar no pico → Escutar).
// As contas ficam em shared/realSfx.js; aqui o servidor busca, baixa, decodifica, confere e
// corta cada gravação, e troca os sons sintetizados dos eventos pelos reais.
// Opcional: com o Earshot instalado (CLI, github.com/Leonxlnx/earshot, MIT) o servidor também
// gera sons por ele quando o Openverse não dá nada (sem internet, limite de buscas).
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { makeLogger } from '../logger.js';
import { runFfmpeg } from './ffmpeg.js';
import { searchOpenverse, onlineSfxFile } from './sfxOnline.js';
import { REAL_KINDS, realKindOf, analyzeClip, listenCheck, fitWindow, rankReal } from '../../../shared/realSfx.js';

const log = makeLogger('sfx-real');
const SR = 22050;
const realDir = (cacheDir) => path.join(cacheDir, 'sfx-real');

/** Decodifica um som para PCM mono float (para medir). → Float32Array */
export async function decodePcm(file, dir, sr = SR, maxSec = 30) {
  const raw = path.join(dir, `pcm-${crypto.randomBytes(5).toString('hex')}.f32`);
  try {
    await runFfmpeg(['-y', '-i', file, '-t', String(maxSec), '-vn', '-ac', '1', '-ar', String(sr), '-f', 'f32le', raw], { quiet: true });
    const buf = await fs.readFile(raw);
    return new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4));
  } finally {
    await fs.rm(raw, { force: true });
  }
}

/** Corta o trecho encaixado, com fades e o pico em −1 dBFS. → arquivo wav */
async function cutFitted(src, out, win, peakDb) {
  const len = Math.max(0.02, win.to - win.from);
  const gain = Math.max(-6, Math.min(24, -1 - peakDb));
  const af = [
    `afade=t=in:st=0:d=${win.fadeIn || 0.003}`,
    `afade=t=out:st=${Math.max(0, len - win.fadeOut).toFixed(3)}:d=${win.fadeOut}`,
    `volume=${gain.toFixed(1)}dB`,
    'alimiter=limit=0.95',
    'aformat=sample_rates=44100:channel_layouts=stereo',
  ];
  await runFfmpeg(['-y', '-ss', String(win.from), '-t', len.toFixed(3), '-i', src, '-vn', '-af', af.join(','), out], { quiet: true });
}

// Earshot (opcional, github.com/Leonxlnx/earshot, MIT): quando o Openverse não dá nada (sem
// internet, limite de buscas), o Earshot faz o som a partir de um pedido em palavras. Achado
// sozinho no PATH ou em ~/.local/bin (onde o `uv tool install` põe); EARSHOT_BIN aponta outro
// executável e EARSHOT_BIN=off desliga. EARSHOT_IDS='{"whoosh":"whoosh_fast/crisp"}' usa um som
// do banco pelo id em vez do pedido.
export const EARSHOT_WANT = {
  whoosh: 'a fast whoosh transition', swipe: 'a quick swipe whoosh', impact: 'a punchy cinematic impact hit',
  thud: 'a soft low thump', pop: 'a soft pop', click: 'a mouse click', ding: 'a soft notification ding',
  riser: 'a tension riser, 2 seconds', sparkle: 'a magic sparkle shimmer',
};
let earshotFound;
export function earshotBin(env = process.env) {
  const v = String(env.EARSHOT_BIN || '').trim();
  if (v.toLowerCase() === 'off') return '';
  if (v) return v;
  if (earshotFound !== undefined && env === process.env) return earshotFound;
  const names = process.platform === 'win32' ? ['earshot.exe', 'earshot.cmd', 'earshot'] : ['earshot'];
  const dirs = [...String(env.PATH || '').split(path.delimiter), path.join(os.homedir(), '.local', 'bin')].filter(Boolean);
  let hit = '';
  for (const d of dirs) {
    for (const n of names) {
      const f = path.join(d, n);
      try { if (fsSync.statSync(f).isFile()) { hit = f; break; } } catch { /* não está aqui */ }
    }
    if (hit) break;
  }
  if (env === process.env) earshotFound = hit;
  return hit;
}
function earshotId(kind) {
  try {
    const custom = JSON.parse(process.env.EARSHOT_IDS || '{}');
    if (typeof custom[kind] === 'string') return custom[kind];
  } catch { /* JSON inválido: usa o pedido em palavras */ }
  return null;
}

/** Linha de comando do Earshot para um tipo: o som do banco (EARSHOT_IDS) ou o pedido em palavras. */
export function earshotArgs(kind, out) {
  const k = REAL_KINDS[kind];
  if (!k) return null;
  const id = earshotId(kind);
  if (id) {
    const dur = Math.min(4, Math.max(0.3, k.pre + k.post));
    const apex = Math.min(dur - 0.05, k.pre);
    return ['sfx', 'render', id, '-o', out, '--dur', dur.toFixed(2), '--apex', (apex / dur).toFixed(2)];
  }
  const want = EARSHOT_WANT[kind];
  return want ? ['make', want, '-o', out] : null;
}

/** Gera um som pelo Earshot (se ele estiver instalado). → arquivo ou null */
async function earshotRender(kind, out) {
  const bin = earshotBin();
  const args = earshotArgs(kind, out);
  if (!bin || !args) return null;
  await new Promise((resolve, reject) => {
    // a 1ª chamada compila as rotinas de síntese (numba) uma vez: pode levar mais
    execFile(bin, args, { timeout: 180_000, windowsHide: true }, (err) => (err ? reject(err) : resolve()));
  });
  return out;
}

/**
 * Busca (Openverse), escuta e encaixa até `max` gravações de um tipo. Fica no cache
 * (cacheDir/sfx-real/<tipo>.json) — a busca só roda uma vez por tipo.
 * → [{ file, lead, dur, name, credit, src, score }]
 */
export async function realPool(kind, cacheDir, deps = {}) {
  const k = REAL_KINDS[kind];
  if (!k) return [];
  const dir = realDir(cacheDir);
  await fs.mkdir(dir, { recursive: true });
  const index = path.join(dir, `${kind}.json`);
  try {
    const saved = JSON.parse(await fs.readFile(index, 'utf8'));
    const ok = [];
    for (const it of saved) if (await fs.access(it.file).then(() => true, () => false)) ok.push(it);
    if (ok.length) return ok;
  } catch { /* sem cache ainda */ }
  const search = deps.search || searchOpenverse;
  const download = deps.download || ((u) => onlineSfxFile(u, cacheDir));
  const decode = deps.decode || ((f) => decodePcm(f, dir));
  const max = deps.max || 3;
  const tries = deps.tries || 8;
  const pool = [];
  const rejected = [];
  // 01 Buscar
  let cands = [];
  for (const q of k.q) {
    try {
      cands.push(...await search(q));
    } catch (err) {
      log.warn(`busca "${q}": ${err.message}`);
      if (err.status === 429) break;
    }
    if (cands.length >= 30) break;
  }
  const seen = new Set();
  cands = rankReal(cands, kind).filter((c) => (seen.has(c.preview) ? false : seen.add(c.preview)));
  for (const c of cands.slice(0, tries)) {
    if (pool.length >= max) break;
    try {
      const src = await download(c.preview);
      if (!src) continue;
      const pcm = await decode(src);
      const feat = analyzeClip(pcm, SR);
      // 03 Escutar
      const heard = listenCheck(feat, kind);
      if (!heard.ok) { rejected.push(`${c.name}: ${heard.why.join(', ')}`); continue; }
      // 02 Encaixar
      const win = fitWindow(feat, kind);
      const out = path.join(dir, `${kind}-${crypto.createHash('sha1').update(c.preview).digest('hex').slice(0, 12)}.wav`);
      await (deps.cut || cutFitted)(src, out, win, feat.peakDb);
      pool.push({ file: out, lead: win.lead, dur: +(win.to - win.from).toFixed(3), name: c.name, credit: c.credit || '', src: c.src || 'openverse', score: heard.score });
    } catch (err) {
      rejected.push(`${c.name}: ${err.message}`);
    }
  }
  if (!pool.length && earshotBin()) {
    try {
      const out = path.join(dir, `${kind}-earshot.wav`);
      if (await earshotRender(kind, out)) {
        const feat = analyzeClip(await decode(out), SR);
        if (listenCheck(feat, kind).ok || feat.peakDb > -35) pool.push({ file: out, lead: feat.apex, dur: feat.dur, name: `Earshot ${earshotId(kind) || EARSHOT_WANT[kind]}`, credit: '', src: 'earshot', score: 0.7 });
      }
    } catch (err) {
      log.warn(`earshot ${kind}: ${err.message}`);
    }
  }
  if (rejected.length) log.info(`${kind}: ${rejected.length} gravação(ões) recusada(s) na escuta (${rejected.slice(0, 3).join(' | ')})`);
  pool.sort((a, b) => b.score - a.score);
  if (pool.length) await fs.writeFile(index, JSON.stringify(pool));
  return pool;
}

/**
 * Troca os sons do catálogo dos eventos por gravações reais (quando acha e passam na escuta).
 * Teclas, sons já em arquivo e tipos sem equivalente ficam como estão.
 * @param {Array<{t:number,type:string,file?:string}>} events
 * @param {Record<string,{base:string,file?:string}>} library SFX_LIBRARY
 * → { events, used, byKind, credits, missing }
 */
export async function realizeSfxEvents(events, library, cacheDir, deps = {}) {
  const pools = {};
  const turn = {};
  const byKind = {};
  const credits = new Map();
  const missing = new Set();
  const out = [];
  for (const e of events || []) {
    const lib = !e.file && library[e.type];
    const kind = lib && !lib.file ? realKindOf(e.type) : null;
    const base = lib?.base;
    if (!kind) { out.push(e); continue; }
    if (!(kind in pools)) pools[kind] = await realPool(kind, cacheDir, deps).catch((err) => { log.warn(`${kind}: ${err.message}`); return []; });
    const pool = pools[kind];
    if (!pool.length) { missing.add(kind); out.push(e); continue; }
    const n = turn[kind] = (turn[kind] || 0) + 1;
    const pick = pool[(n - 1) % pool.length];
    out.push({ ...e, file: pick.file, lead: pick.lead, base, real: kind, src: pick.src || 'openverse', ...(pick.credit ? { credit: pick.credit } : {}) });
    byKind[kind] = (byKind[kind] || 0) + 1;
    if (pick.credit) credits.set(pick.name, pick.credit);
  }
  return {
    events: out,
    used: Object.values(byKind).reduce((a, b) => a + b, 0),
    byKind,
    credits: [...credits].map(([name, credit]) => `${name} — ${credit}`).slice(0, 20),
    missing: [...missing],
  };
}
