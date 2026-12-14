// Batida de uma música (arquivo de áudio ou vídeo): decodifica mono 11 kHz (até 3 min) e acha o
// andamento e as batidas (shared/beatSync.js) — para o editor encaixar o motion na batida.
import { spawn } from 'node:child_process';
import { ffmpegPath } from './ffmpeg.js';
import { onsetEnvelope, estimateBeats } from '../../../shared/beatSync.js';

const SR = 11025;

export function decodeMono(file, { seconds = 180, sr = SR } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath, ['-v', 'error', '-nostdin', '-i', file, '-t', String(seconds), '-vn', '-ac', '1', '-ar', String(sr), '-f', 'f32le', '-']);
    const chunks = [];
    let err = '';
    p.stdout.on('data', (d) => chunks.push(d));
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => {
      if (code !== 0) return reject(new Error(`não deu para ler o áudio: ${err.slice(0, 160)}`));
      const buf = Buffer.concat(chunks);
      resolve(new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4)));
    });
  });
}

/** → { bpm, beats, confidence, duration } */
export async function musicBeats(file) {
  const pcm = await decodeMono(file);
  const duration = pcm.length / SR;
  if (duration < 2) return { bpm: 0, beats: [], confidence: 0, duration };
  const e = onsetEnvelope(pcm, SR);
  const r = estimateBeats(e.env, e.hopSec, { duration, delay: e.delay });
  return { bpm: r.bpm, beats: r.beats, confidence: r.confidence, duration: +duration.toFixed(2) };
}
