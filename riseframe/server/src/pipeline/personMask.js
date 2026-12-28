// Recorte da pessoa sem Python (v1.157): MediaPipe Selfie Segmentation (Google, Apache-2.0, 0,5 MB, vai dentro do
// app) em WebAssembly, ~11 ms por quadro. Grava um vídeo cinza (branco = pessoa) com a duração do vídeo; fora
// das janelas pedidas ele é preto.
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { ffmpegPath } from './ffmpeg.js';
import { trackChild } from '../jobContext.js';

const N = 256;
const MARGIN = 0.15; // s antes/depois de cada janela (o texto entra com fade)
const MODEL = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../assets/models/selfie-segmentation.onnx');

/**
 * Passa o vídeo pelo modelo quadro a quadro. `inside(t)`: recorta neste instante? `onFrame(mask|null, t)`: a
 * máscara (0–255, 256×256) ou null fora das janelas. → quantos quadros.
 */
async function maskRun(input, { ss = 0, len, fps, inside, onFrame }) {
  const net = new Worker(new URL('./personWorker.js', import.meta.url), { workerData: { model: MODEL } });
  let wait = null;
  const answer = () => new Promise((ok, no) => { wait = { ok, no }; });
  net.on('message', (m) => { if (m?.error) wait?.no(new Error(m.error)); else wait?.ok(m); });
  net.on('error', (e) => wait?.no(e));
  const ready = answer();
  // só abre o vídeo com o modelo pronto: o Node joga fora o que ninguém leu quando o FFmpeg termina (trecho curto)
  try { await ready; } catch (e) { net.terminate(); throw e; }
  const dec = trackChild(spawn(ffmpegPath, ['-v', 'error', ...(ss > 0 ? ['-ss', ss.toFixed(3)] : []), '-t', len.toFixed(3), '-i', input, '-an', '-vf', `fps=${fps},scale=${N}:${N}:flags=area,format=rgb24`, '-f', 'rawvideo', '-'], { stdio: ['ignore', 'pipe', 'pipe'] }));
  let err = '';
  dec.stderr.on('data', (b) => { err += b; });
  dec.on('error', (e) => { err += e.message; });
  const size = N * N * 3;
  let i = 0;
  try {
    let rest = Buffer.alloc(0);
    let on = false;
    for await (const chunk of dec.stdout) {
      rest = rest.length ? Buffer.concat([rest, chunk]) : chunk;
      let at = 0;
      for (; rest.length - at >= size; at += size, i++) {
        const t = i / fps;
        if (!inside(t)) { on = false; await onFrame(null, t); continue; } // eslint-disable-line no-await-in-loop
        if (!on) net.postMessage(null);
        on = true;
        net.postMessage(new Uint8Array(rest.subarray(at, at + size)));
        await onFrame(await answer(), t); // eslint-disable-line no-await-in-loop
      }
      rest = rest.subarray(at);
    }
    if (!i) throw new Error(`recorte da pessoa: o vídeo não abriu ${err.slice(-160)}`);
    return i;
  } finally {
    net.terminate();
    if (dec.exitCode === null) dec.kill('SIGKILL');
  }
}

/** A silhueta de cada quadro de um trecho (0–255, 256×256). → [Uint8Array] */
export async function personFrames(input, start, len, fps) {
  const out = [];
  await maskRun(input, { ss: start, len, fps, inside: () => true, onFrame: (m) => { out.push(m); } });
  return out;
}

/** `windows`: [[início, fim]] em segundos. → { file, shapes }: o vídeo da máscara e a silhueta média (0–1, 256×256) de cada janela. */
export async function personMask(input, dest, windows, { fps = 30, duration = 0, onProgress } = {}) {
  const wins = windows.map(([a, b]) => [a - MARGIN, b + MARGIN]);
  const last = Math.max(...wins.map((w) => w[1]));
  const sums = wins.map(() => ({ n: 0, a: new Float32Array(N * N) }));
  const black = Buffer.alloc(N * N);
  // termina com a última janela; o último quadro (preto) vale até o fim do vídeo
  const enc = trackChild(spawn(ffmpegPath, ['-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${N}x${N}`, '-r', String(fps), '-i', '-', '-c:v', 'ffv1', '-y', dest], { stdio: ['pipe', 'ignore', 'pipe'] }));
  let err = '';
  enc.stderr.on('data', (b) => { err += b; });
  enc.stdin.on('error', () => {});
  const done = new Promise((ok) => { enc.on('close', ok); enc.on('error', () => ok(-1)); });
  const put = async (b) => { if (!enc.stdin.write(b)) await new Promise((ok) => { enc.stdin.once('drain', ok); enc.once('close', ok); }); };
  let n = 0;
  try {
    await maskRun(input, {
      len: last, fps, inside: (t) => wins.some(([a, b]) => t >= a && t <= b),
      onFrame: async (m, t) => {
        if (m) wins.forEach(([a, b], k) => { if (t >= a && t <= b) { sums[k].n++; for (let q = 0; q < m.length; q++) sums[k].a[q] += m[q] / 255; } });
        await put(m ? Buffer.from(m) : black);
        if (n++ % 30 === 0) onProgress?.(Math.min(1, t / (duration ? Math.min(last, duration) : last)));
      },
    });
    await put(black);
    enc.stdin.end();
    if (await done) throw new Error(`recorte da pessoa: ${err.slice(-200)}`);
    return { file: dest, size: N, shapes: sums.map(({ n: c, a }) => a.map((v) => v / Math.max(1, c))) };
  } finally { if (enc.exitCode === null) enc.kill('SIGKILL'); }
}

/** Para a prévia: as máscaras do trecho em 128×128, uma atrás da outra (bytes 0–255). → Buffer */
export async function matteStrip(input, start, len, fps) {
  const frames = await personFrames(input, start, len, fps);
  const S = N / 2;
  const out = Buffer.alloc(frames.length * S * S);
  frames.forEach((f, k) => { for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = (y * N + x) * 2; out[k * S * S + y * S + x] = (f[i] + f[i + 1] + f[i + N] + f[i + N + 1]) >> 2; } });
  return out;
}
