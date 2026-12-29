// Render das cenas do motion explicativo: cada quadro é desenhado em Canvas 2D (o mesmo
// código da prévia, shared/motionEngine.js) e vai direto para o FFmpeg (RGBA cru → H.264).
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createCanvas, GlobalFonts, ImageData, loadImage, DOMMatrix } from '@napi-rs/canvas';

// a foto dentro dos algarismos (motion "Monocromo") usa padrão com DOMMatrix, como no navegador
if (typeof globalThis.DOMMatrix === 'undefined' && DOMMatrix) globalThis.DOMMatrix = DOMMatrix;
import { drawExplainer, EXPLAINER_FONT_FILES } from '../../../shared/motionEngine.js';
import { growMask, headOf, headTrack } from '../../../shared/performanceDraw.js';
import { STAGE_LOOKS, toneVf } from '../../../shared/performanceStages.js';
import { ffmpegPath } from './ffmpeg.js';
import { trackChild } from '../jobContext.js';
import { elementFile } from './elements.js';
import { personFrames } from './personMask.js';
import { log } from '../logger.js';

const FONTS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'fonts');
let fontsReady = false;
export function registerFonts() {
  if (fontsReady) return;
  for (const [family, file] of EXPLAINER_FONT_FILES) GlobalFonts.registerFromPath(path.join(FONTS_DIR, file), family);
  fontsReady = true;
}

/** Imagens (objetos 3D) usadas pela cena, já carregadas. */
async function sceneImages(scene) {
  const ids = new Set(['brain', 'bulb', 'gear', 'real/cursor']);
  for (const b of scene.beats || []) for (const id of [b.data?.element, b.data?.image]) if (id) ids.add(id);
  const out = new Map();
  for (const id of ids) {
    const file = elementFile(id);
    if (file) out.set(id, await loadImage(file).catch(() => null));
  }
  return out;
}

/** Os quadros do trecho, um de cada vez e no tamanho do vídeo (nada fica guardado). */
function frameReader(video, start, len, { W, H, fps, vf = '' }) {
  const p = spawn(ffmpegPath, ['-v', 'error', '-ss', start.toFixed(3), '-t', len.toFixed(3), '-i', video, '-an', '-vf', `fps=${fps},scale=${W}:${H}${vf ? `,${vf}` : ''},format=rgba`, '-f', 'rawvideo', '-'], { stdio: ['ignore', 'pipe', 'ignore'] });
  p.on('error', () => {});
  const it = p.stdout[Symbol.asyncIterator]();
  const size = W * H * 4;
  const buf = new Uint8ClampedArray(size);
  let rest = null;
  return {
    async next() {
      let n = 0;
      while (n < size) {
        if (!rest?.length) { const r = await it.next(); if (r.done) return null; rest = r.value; } // eslint-disable-line no-await-in-loop
        const k = Math.min(rest.length, size - n);
        buf.set(rest.subarray(0, k), n);
        n += k;
        rest = rest.subarray(k);
      }
      return buf;
    },
    stop() { if (p.exitCode === null) p.kill('SIGKILL'); },
  };
}

/** Para a cena que passa ATRÁS da pessoa: uma tela à parte, o recorte dela e, se a imagem recua, o próprio quadro. */
async function personEnv(scene, { W, H, fps, video }) {
  const beat = (scene.beats || []).find((b) => b.type === 'pf-behind' || b.type === 'pf-art');
  if (scene.style !== 'performance' || !video || !beat) return {};
  const len = scene.end - scene.start + 0.1;
  const shapes = await personFrames(video, scene.start, len, fps).catch((e) => { log.warn(`motion: ${e.message}`); return []; });
  if (!shapes.length) return {};
  const layer = createCanvas(W, H).getContext('2d');
  const mask = createCanvas(256, 256);
  const mc = mask.getContext('2d');
  const im = mc.createImageData(256, 256);
  const look = beat.data?.plain ? null : STAGE_LOOKS[beat.data?.look]; // modelo com palco: precisa sempre da imagem, já na cor dele
  const reader = look || (beat.data?.fit ?? 1) < 0.99 ? frameReader(video, scene.start, len, { W, H, fps, vf: look ? toneVf(look.tone) : '' }) : null;
  const pic = reader && createCanvas(W, H);
  let ok = false;
  return {
    head: headTrack(shapes.map((m) => headOf(m, 256, W / H)), fps, scene.start),
    layer: (k) => { layer.setTransform(1, 0, 0, 1, 0, 0); layer.globalCompositeOperation = 'source-over'; layer.globalAlpha = 1; layer.filter = 'none'; layer.clearRect(0, 0, W, H); layer.scale(k, k); return layer; },
    mask: (t, { grow = 0, color = '#000000' } = {}) => {
      const src = shapes[Math.max(0, Math.min(shapes.length - 1, Math.round((t - scene.start) * fps)))];
      const m = grow ? growMask(src, 256, grow) : src;
      const c = Number.parseInt(color.slice(1), 16);
      for (let i = 0; i < 65536; i++) { im.data[i * 4] = c >> 16; im.data[i * 4 + 1] = (c >> 8) & 255; im.data[i * 4 + 2] = c & 255; im.data[i * 4 + 3] = m[i]; }
      mc.putImageData(im, 0, 0);
      return mask;
    },
    frame: () => (ok ? pic : null),
    step: async () => { const b = reader && await reader.next(); if (b) { pic.getContext('2d').putImageData(new ImageData(b, W, H), 0, 0); ok = true; } },
    stop: () => reader?.stop(),
  };
}

/**
 * Renderiza uma cena num MP4 (sem som) do tamanho do vídeo.
 * @returns {Promise<string>} caminho do arquivo
 */
export async function renderExplainerScene(scene, { W, H, fps = 30, video = null }, outFile, onProgress = () => {}) {
  registerFonts();
  const imgs = await sceneImages(scene);
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const over = scene.over === true;
  const env = { W, H, image: (id) => imgs.get(id) || (String(id).startsWith('biblia/') ? null : imgs.get('brain')) || null, ...(await personEnv(scene, { W, H, fps, video })) };
  const frames = Math.max(1, Math.round((scene.end - scene.start) * fps));
  const ff = spawn(ffmpegPath, ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(fps), '-i', '-',
    // sobre a pessoa: guarda a transparência (sem perda; o arquivo vive só durante o render)
    ...(over ? ['-c:v', 'ffv1', '-level', '3', '-slices', '4', '-pix_fmt', 'bgra'] : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart']), outFile]);
  let err = '';
  ff.stderr.on('data', (d) => { err += d; });
  const done = new Promise((resolve, reject) => {
    ff.on('error', reject);
    ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`motion: ffmpeg saiu com ${code}: ${err.slice(0, 300)}`))));
  });
  for (let f = 0; f < frames; f += 1) {
    await env.step?.();
    drawExplainer(ctx, scene, scene.start + f / fps, env);
    const buf = canvas.data();
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
    if (f % 15 === 0) onProgress(f / frames);
  }
  env.stop?.();
  ff.stdin.end();
  await done;
  const parts = scene.style === 'prompt' ? (scene.spec?.elements || []).map((e) => e.type) : (scene.beats || []).map((b) => b.type);
  log.ok(`motion ${scene.style === 'prompt' ? `por prompt "${scene.spec?.title || ''}"` : scene.style || 'explicativo'}: cena de ${(scene.end - scene.start).toFixed(1)} s (${parts.join(' → ')})`);
  return outFile;
}

/** Uma thread que desenha cenas; `kill`/`close` no formato que o Cancelar do job entende. */
function sceneThread() {
  const w = new Worker(new URL('./motionWorker.js', import.meta.url));
  let job = null;
  const stop = (e) => { const j = job; job = null; j?.no(e); };
  w.on('message', (m) => {
    if (m.p != null) { job?.progress(m.p); return; }
    const j = job;
    job = null;
    if (m.error) j?.no(new Error(m.error)); else j?.ok();
  });
  w.on('error', stop);
  w.on('exit', () => { stop(new Error('motion: a thread parou')); w.emit('close'); });
  w.kill = () => { w.terminate(); };
  trackChild(w);
  return { draw: (msg, progress) => new Promise((ok, no) => { job = { ok, no, progress }; w.postMessage(msg); }), end: () => w.terminate() };
}

/** Renderiza as cenas (várias ao mesmo tempo) e devolve camadas de vídeo (por baixo das legendas) para a etapa de mídias. */
export async function explainerLayers(scenes, meta, work, onProgress = () => {}, video = null) {
  const size = { W: meta.width, H: meta.height, fps: Math.round(meta.fps || 30), video };
  const files = scenes.map((sc, i) => path.join(work, `motion_${i}.${sc.over ? 'mkv' : 'mp4'}`));
  const part = scenes.map(() => 0);
  const tell = (i, p) => { part[i] = p; onProgress(part.reduce((a, b) => a + b, 0) / scenes.length); };
  // cada thread guarda uns quadros do tamanho do vídeo: 4K fica com menos
  const many = Math.min(scenes.length, Math.max(1, Math.min(size.W * size.H > 4e6 ? 2 : 4, os.cpus().length - 1)));
  const queue = scenes.map((_, i) => i);
  const run = async () => {
    const th = many > 1 ? sceneThread() : null;
    try {
      for (let i = queue.shift(); i !== undefined; i = queue.shift()) {
        const k = i;
        if (th) await th.draw({ scene: scenes[k], size, file: files[k] }, (p) => tell(k, p)); // eslint-disable-line no-await-in-loop
        else await renderExplainerScene(scenes[k], size, files[k], (p) => tell(k, p)); // eslint-disable-line no-await-in-loop
        tell(k, 1);
      }
    } catch (e) { queue.length = 0; throw e; } finally { th?.end(); }
  };
  const all = await Promise.allSettled(Array.from({ length: many }, run));
  const bad = all.find((r) => r.status === 'rejected');
  if (bad) throw bad.reason;
  return scenes.map((sc, i) => ({ kind: 'video', file: files[i], start: sc.start, duration: +(sc.end - sc.start).toFixed(2), mode: 'cover', muted: true, volume: 0, layer: 30, animIn: 'none', animOut: 'none', opacity: 1, ...(sc.over ? { alpha: true } : {}) }));
}
