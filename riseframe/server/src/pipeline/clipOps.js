// Operações de clipe do CapCut que geram uma CÓPIA do vídeo (a prévia e o render usam a
// cópia, então ficam iguais): Inverter (tocar de trás para frente) e Estabilizar.
// O vídeo principal também pode ser estabilizado no render (etapa "stabilize").
import fs from 'node:fs/promises';
import path from 'node:path';
import { runFfmpeg, probeSummary } from './ffmpeg.js';

/** Força da estabilização: suavização (quadros) e quanto corta para esconder as bordas. */
export const STABILIZE_LEVELS = {
  suave: { label: 'Suave', shakiness: 5, smoothing: 12, crop: 1.04 },
  medio: { label: 'Médio', shakiness: 7, smoothing: 22, crop: 1.06 },
  forte: { label: 'Forte', shakiness: 10, smoothing: 40, crop: 1.09 },
};
export const cleanStabilize = (v) => (Object.hasOwn(STABILIZE_LEVELS, v) ? v : '');
/** Clipe mais longo que isto não é invertido (o filtro guarda o vídeo inteiro na memória). */
export const REVERSE_MAX_SEC = 60;

const x264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p'];

/** Filtro da 2ª passada (puro): aplica as transformações e corta um pouco para não ver bordas. */
export function stabilizeVf(trf, level = 'medio', { w = 0, h = 0 } = {}) {
  const L = STABILIZE_LEVELS[level] || STABILIZE_LEVELS.medio;
  const esc = String(trf).replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
  // amplia um pouco e corta de volta no tamanho exato do original (as bordas pretas somem)
  const cw = w > 0 ? Math.round(w / 2) * 2 : `trunc(iw/${L.crop}/2)*2`;
  const ch = h > 0 ? Math.round(h / 2) * 2 : `trunc(ih/${L.crop}/2)*2`;
  return `vidstabtransform=input='${esc}':smoothing=${L.smoothing}:optzoom=0:zoom=0:interpol=bicubic,`
    + `scale=trunc(iw*${L.crop}/2)*2:trunc(ih*${L.crop}/2)*2,crop=${cw}:${ch},unsharp=5:5:0.6:3:3:0.3`;
}

/** Estabiliza um vídeo (vidstab em 2 passadas). O som passa direto. */
export async function stabilizeVideo(input, output, { level = 'medio', work = path.dirname(output), onProgress, totalDuration } = {}) {
  const L = STABILIZE_LEVELS[level] || STABILIZE_LEVELS.medio;
  const trf = path.join(work, `stab-${path.basename(output, path.extname(output))}.trf`);
  const esc = trf.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
  try {
    await runFfmpeg(['-y', '-i', input, '-vf', `vidstabdetect=shakiness=${L.shakiness}:accuracy=12:result='${esc}'`, '-an', '-f', 'null', '-'],
      { label: 'estabilizar (análise)', totalDuration, onProgress: onProgress ? (p) => onProgress(p * 0.5) : undefined });
    const meta = await probeSummary(input).catch(() => ({}));
    await runFfmpeg(['-y', '-i', input, '-vf', stabilizeVf(trf, level, { w: meta.width, h: meta.height }), ...x264, ...(meta.hasAudio === false ? ['-an'] : ['-c:a', 'copy']), '-movflags', '+faststart', output],
      { label: 'estabilizar', totalDuration, onProgress: onProgress ? (p) => onProgress(0.5 + p * 0.5) : undefined });
  } finally {
    await fs.rm(trf, { force: true });
  }
  return output;
}

/** Inverte um vídeo (imagem e som de trás para frente). */
export async function reverseVideo(input, output, { onProgress } = {}) {
  const meta = await probeSummary(input);
  if (!(meta.duration > 0)) throw Object.assign(new Error('vídeo inválido'), { status: 400 });
  if (meta.duration > REVERSE_MAX_SEC) {
    throw Object.assign(new Error(`Clipe longo demais para inverter (${Math.round(meta.duration)} s; até ${REVERSE_MAX_SEC} s). Divida o clipe antes.`), { status: 400 });
  }
  const args = ['-y', '-i', input, '-vf', 'reverse', ...x264];
  args.push(...(meta.hasAudio ? ['-af', 'areverse', '-c:a', 'aac', '-b:a', '160k'] : ['-an']));
  args.push('-movflags', '+faststart', output);
  await runFfmpeg(args, { label: 'inverter', totalDuration: meta.duration, onProgress });
  return output;
}
