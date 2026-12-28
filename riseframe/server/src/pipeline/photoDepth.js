// Foto do B-roll com profundidade (v1.157): Depth Anything V2 Small (Apache-2.0, 27 MB) diz o que está na
// frente, neste computador, e a câmera de shared/photoMove.js anda pela foto. Sem o modelo, a mesma câmera
// anda com a foto plana.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { ffmpegPath, probeSummary, x264Fast } from './ffmpeg.js';
import { modelDir, modelStore } from './modelStore.js';
import { clipFits } from './clipModel.js';
import { trackChild } from '../jobContext.js';
import { makeLogger } from '../logger.js';
import { photoSize } from '../../../shared/photoMove.js';

const log = makeLogger('foto-viva');
const MODEL = { file: 'depth-anything-v2-small.onnx', url: 'https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/main/onnx/model_quantized.onnx', size: 27258801, sha256: 'fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d' };
const store = modelStore([MODEL], 'o modelo de profundidade');
/** Dá para calcular a profundidade agora (ou em até `ms`)? */
export const depthSoon = async (ms = 0) => clipFits() && store.soon(ms);

/** A foto em RGBA no tamanho pedido, do jeito que o FFmpeg a lê (já com a orientação da câmera). */
export function readRgba(file, w, h) {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath, ['-v', 'error', '-i', file, '-frames:v', '1', '-vf', `scale=${w}:${h}:flags=lanczos,format=rgba`, '-f', 'rawvideo', '-'], { stdio: ['ignore', 'pipe', 'pipe'] });
    const parts = [];
    let err = '';
    p.stdout.on('data', (b) => parts.push(b));
    p.stderr.on('data', (b) => { err += b; });
    p.on('error', reject);
    p.on('close', () => { const b = Buffer.concat(parts); if (b.length >= w * h * 4) resolve(new Uint8Array(b.buffer, b.byteOffset, w * h * 4).slice()); else reject(new Error(err.trim().slice(0, 200) || 'a foto não abriu')); });
  });
}

const worker = (data) => new Worker(new URL('./photoWorker.js', import.meta.url), { workerData: data });
/** Lado do modelo: a proporção da foto, em múltiplos de 14, com a área de 518×518. Puro. */
export function depthSize(w, h) {
  const r = Math.min(3, Math.max(1 / 3, w / h));
  const m = (v) => Math.max(14, Math.round(v / 14) * 14);
  return { w: m(518 * Math.sqrt(r)), h: m(518 / Math.sqrt(r)) };
}

/** Profundidade de cada arquivo de foto. → [{ w, h, data } | null] (null = sem mapa: anda plana). */
export async function depthOf(files, { waitMs = 0 } = {}) {
  const out = files.map(() => null);
  if (!files.length || !(await depthSoon(waitMs))) return out;
  const pics = [];
  for (let i = 0; i < files.length; i++) {
    try { const m = await probeSummary(files[i]); const s = depthSize(m.width, m.height); pics.push({ i, ...s, rgba: await readRgba(files[i], s.w, s.h) }); } catch (e) { log.info(`foto ${path.basename(files[i])}: ${e.message}`); }
  }
  if (!pics.length) return out;
  const t0 = Date.now();
  await new Promise((resolve) => {
    const w = worker({ mode: 'depth', model: path.join(modelDir(), MODEL.file), pics: pics.map(({ i, ...p }) => p) });
    const end = (why) => { clearTimeout(timer); w.terminate(); if (why) log.warn(`profundidade: ${why}`); resolve(); };
    const timer = setTimeout(() => end('demorou demais'), 30_000 + pics.length * 15_000);
    w.on('message', (m) => { if (m.error) end(m.error); else if (m.done) end(); else out[pics[m.k].i] = { w: m.w, h: m.h, data: m.data }; });
    w.on('error', (e) => end(e.message));
  });
  log.info(`profundidade de ${out.filter(Boolean).length} foto(s) em ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  return out;
}

/** Grava o trecho: a câmera `move` andando pela foto por `seconds`, no tamanho W×H (até 1920 no lado maior). */
export async function photoClip({ file, dest, W, H, seconds, move, fx = 0.5, fy = 0.5, zoom = 1, depth = null, fps = 30 }) {
  const m = await probeSummary(file);
  const k = Math.min(1, (clipFits() ? 1920 : 1280) / Math.max(W, H)); // servidor pequeno: metade da conta
  const ev = (n) => Math.max(2, Math.round((n * k) / 2) * 2);
  const [w, h] = [ev(W), ev(H)];
  const s = photoSize(m.width, m.height, w, h, zoom);
  const src = { ...s, data: await readRgba(file, s.w, s.h) };
  const frames = Math.max(2, Math.ceil(seconds * fps) + 1);
  const t = worker({ mode: 'clip', src, map: depth, W: w, H: h, frames, cam: { move, fx, fy, zoom } });
  const ff = spawn(ffmpegPath, ['-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${w}x${h}`, '-r', String(fps), '-i', '-', '-an', '-vf', 'format=yuv420p', ...x264Fast(), '-y', dest], { stdio: ['pipe', 'ignore', 'pipe'] });
  trackChild?.(ff);
  let err = '';
  ff.stderr.on('data', (b) => { err += b; });
  try {
    await new Promise((resolve, reject) => {
      let i = 0;
      const next = () => { if (i < frames) t.postMessage(i++); else ff.stdin.end(); };
      t.on('message', (f) => {
        if (f === 'pronto') return next();
        if (ff.stdin.write(f)) next(); else ff.stdin.once('drain', next);
        return undefined;
      });
      t.on('error', reject);
      ff.on('error', reject);
      ff.stdin.on('error', () => {}); // o motivo vem no fechamento
      ff.on('close', (c) => (c === 0 ? resolve() : reject(new Error(`foto em movimento falhou (${c}): ${err.slice(-200)}`))));
    });
    return dest;
  } finally { t.terminate(); if (ff.exitCode === null) ff.kill('SIGKILL'); }
}
/** Quantos trechos ao mesmo tempo neste computador. */
export const photoLanes = () => Math.max(1, Math.min(4, os.cpus().length - 1));

const seen = new Map(); // foto da prévia → resposta
/** A foto pequena e a profundidade dela, para a prévia. `url` (baixa) ou `file`. */
export async function previewPhoto({ file, url, key, download, waitMs = 1500 }) {
  const hit = seen.get(key);
  if (hit?.depth || (hit && !(await depthSoon(0)))) return hit;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rf-foto-'));
  try {
    const src = file || path.join(dir, 'foto');
    if (!file) await download(url, src, { maxBytes: 12e6, timeoutMs: 15_000 });
    const m = await probeSummary(src);
    const k = Math.min(1, 720 / Math.max(m.width, m.height));
    const [w, h] = [Math.max(2, Math.round(m.width * k)), Math.max(2, Math.round(m.height * k))];
    const { createCanvas } = await import('@napi-rs/canvas');
    const put = (rgba, a, b, type) => { const c = createCanvas(a, b); const x = c.getContext('2d'); const im = x.createImageData(a, b); im.data.set(rgba); x.putImageData(im, 0, 0); return c.toDataURL(type, 90); };
    const img = put(await readRgba(src, w, h), w, h, 'image/jpeg');
    const [d] = await depthOf([src], { waitMs });
    const g = d && new Uint8Array(d.w * d.h * 4);
    if (g) for (let i = 0; i < d.w * d.h; i++) { g[i * 4] = d.data[i]; g[i * 4 + 1] = d.data[i]; g[i * 4 + 2] = d.data[i]; g[i * 4 + 3] = 255; }
    const r = { w, h, img, depth: g ? { w: d.w, h: d.h, png: put(g, d.w, d.h, 'image/png') } : null, ...(!g && clipFits() ? { wait: true } : {}) };
    seen.set(key, r);
    if (seen.size > 60) seen.delete(seen.keys().next().value);
    return r;
  } finally { fs.rm(dir, { recursive: true, force: true }).catch(() => {}); }
}
