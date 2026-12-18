// Sound Design — análise do vídeo e dos sons (módulos 1 e 4).
// Vídeo: o worker Python (sound_worker.py: PySceneDetect, OpenCV, MediaPipe/PaddleOCR opcionais)
// quando as bibliotecas estão instaladas; sem elas (app de PC sem Python), o FFmpeg — cortes pela
// detecção de cena e mudança de imagem pelo signalstats (sem pan/zoom: o relatório diz o motor).
// Áudio: FFmpeg sempre (duração, taxa, canais, loudness EBU R128, pico real, estatísticas) +
// Librosa/Essentia pelo worker (BPM, batidas, onsets, espectro); sem Python, o essencial em JS.
// Só LÊ os arquivos: a mídia de origem nunca é alterada.
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolvePython } from '../pipeline/python.js';
import { ffmpegPath, ffprobePath, probeSummary } from '../pipeline/ffmpeg.js';
import { detectSceneCuts } from '../pipeline/sfxReport.js';
import { decodePcm } from '../pipeline/realSfx.js';
import { visualEvents, describeScenes, editorEvents, buildEventTimeline, speechSpans } from '../../../shared/soundEvents.js';
import { makeLogger } from '../logger.js';

const log = makeLogger('sound-analyze');
const WORKER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'sound_worker.py');

/** Roda um processo e devolve { code, out, err } (com tempo-limite). */
export function run(bin, args, { timeoutMs = 600_000, maxOut = 64e6 } = {}) {
  return new Promise((resolve) => {
    let p;
    try { p = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { resolve({ code: -1, out: '', err: String(e.message) }); return; }
    let out = '';
    let err = '';
    const timer = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.stdout.on('data', (d) => { if (out.length < maxOut) out += d; });
    p.stderr.on('data', (d) => { err += d; if (err.length > 8e6) err = err.slice(-4e6); });
    p.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, out, err: `${err}${e.message}` }); });
    p.on('close', (code) => { clearTimeout(timer); resolve({ code, out, err }); });
  });
}

let libsCache = null;
/** Bibliotecas Python disponíveis (memorizado): { python, libs: { opencv, scenedetect, librosa… } } */
export async function workerLibs({ fresh = false } = {}) {
  if (libsCache && !fresh) return libsCache;
  const py = process.env.SOUND_PYTHON || (await resolvePython());
  if (!py || process.env.SOUND_WORKER === 'off') { libsCache = { python: null, libs: {} }; return libsCache; }
  const r = await run(py, [WORKER, 'check'], { timeoutMs: 60_000 });
  try {
    const j = JSON.parse(r.out.trim().split('\n').pop());
    libsCache = { python: py, libs: j.libs || {}, version: j.python };
  } catch {
    libsCache = { python: py, libs: {} };
  }
  return libsCache;
}

async function worker(cmd, file, extra = [], timeoutMs = 900_000) {
  const { python } = await workerLibs();
  if (!python) return null;
  const r = await run(python, [WORKER, cmd, file, ...extra], { timeoutMs });
  try {
    const j = JSON.parse(r.out.trim().split('\n').pop());
    if (!j.ok) { log.warn(`worker ${cmd}: ${j.error}`); return null; }
    return j;
  } catch {
    log.warn(`worker ${cmd} sem resposta (${r.code}): ${r.err.slice(-200)}`);
    return null;
  }
}

/** Amostras de imagem pelo FFmpeg (sem Python): brilho e mudança entre quadros. */
async function ffmpegSamples(file, { fps = 6, maxSec = 900 } = {}) {
  const r = await run(ffmpegPath, ['-hide_banner', '-v', 'error', '-t', String(maxSec), '-i', file, '-an', '-vf', `fps=${fps},scale=96:-2,signalstats,metadata=print:file=-`, '-f', 'null', '-'], { timeoutMs: 600_000 });
  const samples = [];
  let cur = null;
  for (const lineRaw of r.out.split('\n')) {
    const line = lineRaw.trim();
    const m = line.match(/pts_time:([\d.]+)/);
    if (m) { cur = { t: +Number(m[1]).toFixed(3) }; samples.push(cur); continue; }
    if (!cur) continue;
    const y = line.match(/lavfi\.signalstats\.YAVG=([\d.]+)/);
    if (y) cur.luma = +(Number(y[1]) / 255).toFixed(3);
    const d = line.match(/lavfi\.signalstats\.YDIF=([\d.]+)/);
    if (d) {
      const ydif = Number(d[1]);
      cur.diff = +Math.min(1, ydif / 45).toFixed(3);
      cur.mag = +Math.min(1, ydif / 80).toFixed(3);
      cur.chg = +Math.min(1, ydif / 120).toFixed(3);
    }
  }
  return samples;
}

/**
 * Relatório do vídeo: metadados, cenas, eventos (visão + editor + fala/silêncio) e o motor usado.
 * `segments` = transcrição (para fala/silêncio); `editor` = eventos que o editor sabe; `ocr`.
 */
export async function analyzeVideo(file, { segments = [], editor = [], ocr = false, maxSec = 900, onProgress = () => {} } = {}) {
  const meta = await probeSummary(file);
  const duration = Math.min(Number(meta.duration) || 0, maxSec);
  onProgress(0.05);
  let raw = meta.hasVideo === false ? null : await worker('video', file, ['--fps', '6', '--width', '192', '--max-sec', String(maxSec), ...(ocr ? ['--ocr'] : [])]);
  let engine;
  if (raw) {
    engine = { ...raw.engine, sampler: 'python' };
  } else if (meta.hasVideo !== false) {
    const [samples, cuts] = await Promise.all([ffmpegSamples(file, { maxSec }), detectSceneCuts(file)]);
    const scenes = [0, ...cuts.filter((t) => t > 0.2 && t < duration - 0.2), duration].reduce((acc, t, i, all) => (i ? [...acc, { start: all[i - 1], end: t }] : acc), []);
    raw = { samples, scenes, ocr: [], sampleFps: 6, duration };
    engine = { scenes: 'ffmpeg-scene', motion: 'ffmpeg-signalstats (sem pan/zoom)', faces: 'none', ocr: 'none', sampler: 'ffmpeg' };
  } else {
    raw = { samples: [], scenes: [], ocr: [], sampleFps: 6, duration };
    engine = { scenes: 'none', motion: 'none', faces: 'none', ocr: 'none', sampler: 'none' };
  }
  onProgress(0.75);
  const visual = visualEvents({ samples: raw.samples, scenes: raw.scenes, ocr: raw.ocr, duration, sampleFps: raw.sampleFps || 6 });
  const cuts = visual.filter((e) => e.type === 'cut').map((e) => e.t);
  const scenes = describeScenes({ samples: raw.samples, scenes: raw.scenes, duration, cuts });
  const events = buildEventTimeline({ visual, editor: editorEvents(editor), segments, scenes, duration });
  const original = meta.hasAudio ? await loudness(file, { maxSec }) : null;
  onProgress(1);
  return {
    metadata: { duration: +duration.toFixed(3), fullDuration: meta.duration, width: meta.width, height: meta.height, fps: meta.fps, hasAudio: meta.hasAudio, hasVideo: meta.hasVideo !== false },
    engine, scenes, events, speech: speechSpans(segments),
    originalAudio: original ? { ...original, speechShare: shareOf(speechSpans(segments), duration) } : null,
    counts: events.reduce((m, e) => ({ ...m, [e.type]: (m[e.type] || 0) + 1 }), {}),
  };
}
const shareOf = (spans, dur) => +(spans.reduce((s, [a, b]) => s + (b - a), 0) / Math.max(1e-6, dur)).toFixed(3);

/** Loudness EBU R128 (integrado, faixa, pico real) e estatísticas do FFmpeg. */
export async function loudness(file, { maxSec = 900 } = {}) {
  const r = await run(ffmpegPath, ['-hide_banner', '-nostats', '-t', String(maxSec), '-i', file, '-vn', '-af', 'ebur128=peak=true,astats=metadata=0', '-f', 'null', '-'], { timeoutMs: 600_000 });
  const e = r.err;
  const num = (re) => { const m = e.match(re); return m ? Number(m[1]) : null; };
  const summary = e.slice(e.lastIndexOf('Summary:'));
  const pick = (re) => { const m = summary.match(re); return m ? Number(m[1]) : null; };
  const overall = e.slice(e.lastIndexOf('Overall'));
  const ov = (re) => { const m = overall.match(re); return m ? Number(m[1]) : null; };
  return {
    lufs: pick(/I:\s+(-?[\d.]+) LUFS/), lra: pick(/LRA:\s+(-?[\d.]+) LU/), truePeak: pick(/Peak:\s+(-?[\d.inf]+) dBFS/),
    peakDb: ov(/Peak level dB:\s*(-?[\d.inf]+)/), rmsDb: ov(/RMS level dB:\s*(-?[\d.inf]+)/), noiseFloorDb: ov(/Noise floor dB:\s*(-?[\d.inf]+)/),
    ...(num(/Dynamic range:\s*(-?[\d.]+)/) != null ? { dynamicRangeFfmpeg: num(/Dynamic range:\s*(-?[\d.]+)/) } : {}),
  };
}

/** Formato do arquivo (ffprobe): duração, taxa, canais, codec. */
async function audioFormat(file) {
  const r = await run(ffprobePath, ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=sample_rate,channels,codec_name,bit_rate:format=duration,bit_rate', '-of', 'json', file], { timeoutMs: 60_000 });
  try {
    const j = JSON.parse(r.out);
    const s = j.streams?.[0] || {};
    return { duration: Number(j.format?.duration) || 0, sampleRate: Number(s.sample_rate) || null, channels: Number(s.channels) || null, codec: s.codec_name || null, bitRate: Number(s.bit_rate || j.format?.bit_rate) || null };
  } catch {
    return { duration: 0 };
  }
}

/** Análise em JS (sem Python): pico, ataque, crista, faixa dinâmica e onsets pela energia. */
export function pcmFeatures(x, sr = 22050) {
  const hop = 256;
  const n = Math.floor(x.length / hop);
  if (n < 2) return {};
  const rms = new Float32Array(n);
  let peak = 0;
  let sum = 0;
  for (let i = 0; i < n; i += 1) {
    let s = 0;
    for (let j = i * hop; j < (i + 1) * hop; j += 1) { s += x[j] * x[j]; const a = Math.abs(x[j]); if (a > peak) peak = a; }
    sum += s;
    rms[i] = Math.sqrt(s / hop);
  }
  let pi = 0;
  for (let i = 1; i < n; i += 1) if (rms[i] > rms[pi]) pi = i;
  const first = rms.findIndex((v) => v >= 0.9 * rms[pi]);
  const db = Array.from(rms).map((v) => 20 * Math.log10(v + 1e-9)).filter((v) => v > -70).sort((a, b) => a - b);
  const pct = (p) => db[Math.min(db.length - 1, Math.floor(p * db.length))];
  const onsets = [];
  for (let i = 2; i < n - 1; i += 1) {
    const flux = rms[i] - rms[i - 2];
    if (flux > 0.04 && rms[i] >= rms[i + 1] && (!onsets.length || i * hop / sr - onsets[onsets.length - 1] > 0.08)) onsets.push(+(i * hop / sr).toFixed(3));
  }
  const mean = Math.sqrt(sum / (n * hop));
  return {
    peakAt: +(pi * hop / sr).toFixed(3), attackSec: +(Math.max(0, first) * hop / sr).toFixed(3), onsets: onsets.slice(0, 400),
    ...(db.length ? { dynamicRangeDb: +(pct(0.95) - pct(0.1)).toFixed(2) } : {}),
    crestDb: +(20 * Math.log10((peak + 1e-9) / (mean + 1e-9))).toFixed(2),
  };
}

/** Análise completa de um som/música: formato, loudness, pico, BPM, onsets, espectro, qualidade. */
export async function analyzeAudio(file, { kind = 'sfx' } = {}) {
  const fmt = await audioFormat(file);
  const loud = await loudness(file, { maxSec: 600 });
  let feat = await worker('audio', file, ['--max-sec', kind === 'music' ? '600' : '60'], 300_000);
  let engine = feat?.engine || null;
  if (!feat) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-snd-'));
    try {
      const x = await decodePcm(file, dir, 22050, kind === 'music' ? 120 : 60);
      feat = pcmFeatures(x, 22050);
      engine = { features: 'js' };
    } catch {
      feat = {};
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  const { ok, kind: _k, duration: _d, engine: _e, ...rest } = feat;
  return { ...fmt, ...loud, ...rest, engine };
}
