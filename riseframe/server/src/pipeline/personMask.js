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

/** `windows`: [[início, fim]] em segundos. → { file, shapes }: o vídeo da máscara e a silhueta média (0–1, 256×256) de cada janela. */
export async function personMask(input, dest, windows, { fps = 30, duration = 0, onProgress } = {}) {
  const wins = windows.map(([a, b]) => [a - MARGIN, b + MARGIN]);
  const last = Math.max(...wins.map((w) => w[1]));
  const net = new Worker(new URL('./personWorker.js', import.meta.url), { workerData: { model: MODEL } });
  let wait = null;
  const answer = () => new Promise((ok, no) => { wait = { ok, no }; });
  net.on('message', (m) => { if (m?.error) wait?.no(new Error(m.error)); else wait?.ok(m); });
  net.on('error', (e) => wait?.no(e));
  const dec = trackChild(spawn(ffmpegPath, ['-v', 'error', '-t', last.toFixed(3), '-i', input, '-an', '-vf', `fps=${fps},scale=${N}:${N}:flags=area,format=rgb24`, '-f', 'rawvideo', '-'], { stdio: ['ignore', 'pipe', 'pipe'] }));
  // termina com a última janela; o último quadro (preto) vale até o fim do vídeo
  const enc = trackChild(spawn(ffmpegPath, ['-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${N}x${N}`, '-r', String(fps), '-i', '-', '-c:v', 'ffv1', '-y', dest], { stdio: ['pipe', 'ignore', 'pipe'] }));
  let err = '';
  for (const p of [dec, enc]) p.stderr.on('data', (b) => { err += b; });
  enc.stdin.on('error', () => {});
  const closed = (p) => new Promise((ok) => { p.on('close', ok); p.on('error', () => ok(-1)); });
  const encDone = closed(enc);
  const decDone = closed(dec);
  const put = async (b) => { if (!enc.stdin.write(b)) await new Promise((ok) => { enc.stdin.once('drain', ok); enc.once('close', ok); }); };
  const black = Buffer.alloc(N * N);
  const sums = wins.map(() => ({ n: 0, a: new Float32Array(N * N) }));
  try {
    await answer();
    let rest = Buffer.alloc(0);
    let i = 0;
    let inside = false;
    const size = N * N * 3;
    for await (const chunk of dec.stdout) {
      rest = rest.length ? Buffer.concat([rest, chunk]) : chunk;
      let at = 0;
      for (; rest.length - at >= size; at += size, i++) {
        const t = i / fps;
        if (wins.some(([a, b]) => t >= a && t <= b)) {
          if (!inside) net.postMessage(null);
          inside = true;
          net.postMessage(new Uint8Array(rest.subarray(at, at + size)));
          const m = await answer(); // eslint-disable-line no-await-in-loop
          wins.forEach(([a, b], k) => { if (t >= a && t <= b) { sums[k].n++; for (let q = 0; q < m.length; q++) sums[k].a[q] += m[q] / 255; } });
          await put(Buffer.from(m)); // eslint-disable-line no-await-in-loop
        } else { inside = false; await put(black); } // eslint-disable-line no-await-in-loop
        if (i % 30 === 0) onProgress?.(Math.min(1, t / (duration ? Math.min(last, duration) : last)));
      }
      rest = rest.subarray(at);
    }
    if (!i) throw new Error(`recorte da pessoa: o vídeo não abriu ${err.slice(-160)}`);
    await put(black);
    enc.stdin.end();
    if (await encDone) throw new Error(`recorte da pessoa: ${err.slice(-200)}`);
    await decDone;
    return { file: dest, size: N, shapes: sums.map(({ n, a }) => a.map((v) => v / Math.max(1, n))) };
  } finally {
    net.terminate();
    for (const p of [dec, enc]) if (p.exitCode === null) p.kill('SIGKILL');
  }
}
