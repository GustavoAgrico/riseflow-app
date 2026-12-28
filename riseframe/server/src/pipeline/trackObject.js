// Onde está, a cada instante, o que a pessoa clicou no vídeo (v1.157). Conta em shared/objectTrack.js.
import { spawn } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { ffmpegPath, probeSummary } from './ffmpeg.js';

const LONG = 480; // lado maior do quadro analisado
export const TRACK_MAX = 60; // s de camada

function grayFrames(file, start, len, fps, W, H) {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath, ['-v', 'error', '-ss', start.toFixed(3), '-t', len.toFixed(3), '-i', file, '-an', '-vf', `fps=${fps},scale=${W}:${H}:flags=area,format=gray`, '-f', 'rawvideo', '-'], { stdio: ['ignore', 'pipe', 'pipe'] });
    const parts = [];
    let err = '';
    p.stdout.on('data', (b) => parts.push(b));
    p.stderr.on('data', (b) => { err += b; });
    p.on('error', reject);
    p.on('close', (c) => (c === 0 && parts.length ? resolve(Buffer.concat(parts)) : reject(new Error(err.trim().slice(0, 200) || 'o vídeo não abriu'))));
  });
}

/** `t`, `x`, `y`: o clique (s e 0–1 no vídeo original); `start`–`end`: o tempo da camada. → { track: [{ t, x, y, k, ok }], found } */
export async function trackObject(file, { t, x, y, size = 0.16, start, end }) {
  const m = await probeSummary(file);
  const a = Math.max(0, Math.min(start, t));
  const b = Math.min(m.duration || Infinity, Math.max(end, t + 0.1), a + TRACK_MAX);
  const fps = b - a > 20 ? 10 : 15;
  const k = LONG / Math.max(m.width, m.height);
  const W = Math.round((m.width * k) / 2) * 2;
  const H = Math.round((m.height * k) / 2) * 2;
  const raw = await grayFrames(file, a, b - a, fps, W, H);
  const n = Math.floor(raw.length / (W * H));
  const at = Math.max(0, Math.min(n - 1, Math.round((t - a) * fps)));
  const buf = new Uint8Array(new SharedArrayBuffer(n * W * H));
  buf.set(raw.subarray(0, n * W * H));
  const list = await new Promise((resolve, reject) => {
    const w = new Worker(new URL('./trackWorker.js', import.meta.url), { workerData: { buf, W, H, n, at, x, y, size } });
    const timer = setTimeout(() => { w.terminate(); reject(new Error('o rastreio demorou demais: use uma camada mais curta')); }, 90_000);
    w.on('message', (r) => { clearTimeout(timer); w.terminate(); resolve(r); });
    w.on('error', (e) => { clearTimeout(timer); reject(e); });
  });
  if (!list) throw Object.assign(new Error('Esse ponto é liso demais para seguir. Clique em algo com contorno: o rosto, uma mão, um objeto.'), { status: 422 });
  const track = list.map((p) => ({ t: +(a + p.i / fps).toFixed(3), x: +p.x.toFixed(4), y: +p.y.toFixed(4), k: p.k, ok: p.ok }));
  return { track, found: +(track.filter((p) => p.ok).length / track.length).toFixed(3) };
}
