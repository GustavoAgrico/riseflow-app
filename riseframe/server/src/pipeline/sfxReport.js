// Conferência do sound design (v1.146): cortes de cena da imagem, onde cada efeito realmente
// bateu no WAV dos efeitos e se o áudio original (voz, diálogos e música) passou intacto.
// As contas de relatório ficam em shared/sfxSync.js.
import { spawn } from 'node:child_process';
import { ffmpegPath } from './ffmpeg.js';
import { decodePcm } from './realSfx.js';

const SR = 22050;
const MAX_SEC = 900; // mede até 15 min (vídeos mais longos: o começo)
const PRES_SR = 8000; // comparação do original: taxa baixa basta (e poupa memória)

/** Cortes secos da imagem (detecção de cena do FFmpeg). → [s] */
export function detectSceneCuts(video, { threshold = 0.35, timeoutMs = 180_000 } = {}) {
  return new Promise((resolve) => {
    const p = spawn(ffmpegPath, ['-hide_banner', '-i', video, '-an', '-vf', `select='gt(scene,${threshold})',showinfo`, '-f', 'null', '-'], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    const t = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.stderr.on('data', (d) => { err += d; if (err.length > 4e6) err = err.slice(-2e6); });
    p.on('error', () => { clearTimeout(t); resolve([]); });
    p.on('close', () => {
      clearTimeout(t);
      resolve([...err.matchAll(/pts_time:([\d.]+)/g)].map((m) => +Number(m[1]).toFixed(3)));
    });
  });
}

/** Envelope (média de |x| em ~5 ms). */
function envelope(x, win = Math.round(SR * 0.005)) {
  const out = new Float32Array(x.length);
  let acc = 0;
  for (let i = 0; i < x.length; i++) {
    acc += Math.abs(x[i]);
    if (i >= win) acc -= Math.abs(x[i - win]);
    out[i] = acc / win;
  }
  return out;
}

/** Onde fica o pico dentro de um arquivo de som (s). */
async function peakInFile(file, dir, cache) {
  if (!file) return null;
  if (!cache.has(file)) {
    const env = envelope(await decodePcm(file, dir, SR, 12));
    let best = 0;
    for (let i = 1; i < env.length; i++) if (env[i] > env[best]) best = i;
    cache.set(file, best / SR);
  }
  return cache.get(file);
}

/**
 * Onde cada efeito bate no WAV dos efeitos, comparado com onde ele DEVIA bater: o início do som
 * (`at`) mais o pico dentro do arquivo (dividido pelo tom). Um whoosh que chega um pouco antes do
 * corte não é erro — é o desenho do som; erro é o pico cair fora de onde o som foi posto.
 * → [{ expected, measured } | null] na ordem dos eventos (sem as teclas)
 */
export async function measureSfxPeaks(stemFile, events, dir) {
  const env = envelope(await decodePcm(stemFile, dir, SR, MAX_SEC));
  const cache = new Map();
  const out = [];
  for (const e of (events || []).filter((x) => x.type !== 'tick')) {
    const inFile = await peakInFile(e.audio, dir, cache).catch(() => null);
    const p = Number(e.pitch) > 0 ? Number(e.pitch) : 1;
    const expected = Number.isFinite(e.at) && inFile != null ? e.at + inFile / p : e.t;
    const a = Math.max(0, Math.floor((expected - 0.12) * SR));
    const b = Math.min(env.length, Math.ceil((expected + 0.12) * SR));
    if (b - a < 8) { out.push(null); continue; }
    let best = a;
    for (let i = a; i < b; i++) if (env[i] > env[best]) best = i;
    out.push(env[best] > 1e-4 ? { expected: +expected.toFixed(4), measured: +(best / SR).toFixed(4) } : null);
  }
  return out;
}

/**
 * O original passou intacto? Compara o áudio de antes dos efeitos com (depois − WAV dos efeitos).
 * → { corr, levelDiffDb } (corr ~1: idêntico, só a compressão do MP4) | null
 */
export async function measurePreservation(beforeFile, afterFile, stemFile, dir) {
  const [o, f, s] = await Promise.all([decodePcm(beforeFile, dir, PRES_SR, MAX_SEC), decodePcm(afterFile, dir, PRES_SR, MAX_SEC), decodePcm(stemFile, dir, PRES_SR, MAX_SEC)]);
  const n = Math.min(o.length, f.length, s.length);
  if (n < PRES_SR) return null;
  let so = 0; let sr = 0; let sor = 0; let mo = 0; let mr = 0;
  for (let i = 0; i < n; i++) { mo += o[i]; mr += f[i] - s[i]; }
  mo /= n; mr /= n;
  let eo = 0; let er = 0;
  for (let i = 0; i < n; i++) {
    const a = o[i] - mo;
    const b = f[i] - s[i] - mr;
    so += a * a; sr += b * b; sor += a * b;
    eo += o[i] * o[i]; er += (f[i] - s[i]) ** 2;
  }
  if (!so || !sr) return null;
  return {
    corr: +(sor / Math.sqrt(so * sr)).toFixed(5),
    levelDiffDb: +(10 * Math.log10(er / eo)).toFixed(2),
  };
}
