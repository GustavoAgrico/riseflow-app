// Texto ATRÁS da pessoa: nas frases fortes, a palavra-chave aparece GIGANTE no fundo e a
// pessoa fica na frente dela (como as edições de VSL/Reels). A pessoa é recortada quadro a
// quadro só nesses trechos (personMask.js, dentro do app) e o FFmpeg junta tudo:
// vídeo com o texto onde não é pessoa, vídeo original onde é (maskedmerge). Entra antes da
// legenda, então a legenda continua por cima de tudo.
import fs from 'node:fs/promises';
import fss from 'node:fs';
import path from 'node:path';
import { runFfmpeg, x264Fast } from './ffmpeg.js';
import { personMask } from './personMask.js';
import { fontsDirArg } from './captions.js';
import { fontMetrics } from './fontMetrics.js';
import { pickKeyword } from '../../../shared/captionKeyword.js';
import { makeLogger } from '../logger.js';

const log = makeLogger('texto-atras');

const clean = (w) => String(w?.word ?? '').replace(/[^\p{L}\p{N}-]/gu, '');
const overlaps = (a, b, list) => list.some((x) => Math.min(b, Number(x.end)) - Math.max(a, Number(x.start)) > 0.05);

/**
 * Onde a palavra entra atrás da pessoa: a palavra-chave de uma frase, no instante em que é
 * falada, por até 2,2 s; uma a cada `gap` s no máximo; fora das janelas de `exclude` (cenas
 * de motion em tela cheia, B-roll). Puro.
 * @returns {Array<{start:number,end:number,text:string}>}
 */
export function behindPlan(segments, duration, { exclude = [], gap = 6, max = 8 } = {}) {
  const out = [];
  const dur = Number(duration) || Infinity;
  for (const seg of segments || []) {
    const words = (seg.words || []).filter((w) => !w.removed && !w.hidden && Number.isFinite(Number(w.start)));
    if (words.length < 2) continue;
    const k = pickKeyword(words);
    if (k < 0) continue;
    const text = clean(words[k]).toUpperCase();
    if (text.length < 4 || /^\d+$/.test(text)) continue;
    const start = Math.max(0, Number(words[k].start) - 0.05);
    const end = Math.min(dur, Math.max(start + 1.2, Math.min(Number(seg.end) + 0.3, start + 2.2)));
    if (end - start < 0.8) continue;
    if (out.length && start < out[out.length - 1].end + gap) continue;
    if (overlaps(start, end, exclude)) continue;
    out.push({ start: +start.toFixed(3), end: +end.toFixed(3), text });
    if (out.length >= max) break;
  }
  return out;
}

const assTime = (t) => {
  const cs = Math.max(0, Math.round(t * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
};

/** Altura do centro da palavra (fração do quadro): um pouco acima da cabeça. */
export const BEHIND_Y = 0.25;
/** Largura que a palavra ocupa (fração do quadro). */
export const BEHIND_FILL = 0.94;

/**
 * Tamanho ASS da palavra para ocupar `BEHIND_FILL` da largura, com a largura MEDIDA das
 * letras da Anton (antes: estimativa de 0,46 em por letra, quase o dobro do real — a
 * palavra saía com ~57% da largura). No ASS, tamanho = em × célula. Puro.
 */
export function behindFontSize(text, { width, height }) {
  const m = fontMetrics('Anton');
  const em = Math.max(0.5, m.width(String(text)));
  return Math.round(Math.min(height * 0.35, (width * BEHIND_FILL * m.cell) / em));
}

// medidas da Anton no ASS: altura da maiúscula e quanto ela fica abaixo do centro da célula (× tamanho)
const CAP = 0.51;
const DROP = 0.065;
/**
 * A altura em que a palavra se lê E passa por trás da pessoa: perto de 3/4 visível. `shape`: a silhueta média
 * do trecho (0–1, n×n). → centro (fração do quadro), ou null se em nenhuma altura metade dela aparece. Puro.
 */
export function behindSpot(shape, n, fontSize, { width, height, text }) {
  const w = Math.min(BEHIND_FILL, (fontMetrics('Anton').width(String(text)) * fontSize) / fontMetrics('Anton').cell / width);
  const h = (fontSize * CAP) / height;
  const drop = (fontSize * DROP) / height;
  const x0 = Math.round(((1 - w) / 2) * n);
  const x1 = Math.round(((1 + w) / 2) * n);
  let best = null;
  for (let y = h / 2 + 0.02; y <= 0.5; y += 0.01) {
    let hid = 0;
    let all = 0;
    for (let j = Math.round((y - h / 2) * n); j < Math.round((y + h / 2) * n); j++) for (let i = x0; i < x1; i++) { hid += shape[j * n + i]; all++; }
    const seen = 1 - hid / Math.max(1, all);
    const cost = Math.abs(seen - 0.76) + (seen < 0.6 ? 0.2 : 0) + Math.abs(y - BEHIND_Y) * 0.1;
    if (seen >= 0.5 && (!best || cost < best.cost)) best = { y: +(y - drop).toFixed(3), cost };
  }
  return best ? best.y : null;
}

/** .ass das palavras gigantes (Anton branco, acima da cabeça, entra crescendo). Puro. */
export function behindAss(plan, { width, height }) {
  const W = Math.round(width);
  const H = Math.round(height);
  const head = [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, 'WrapStyle: 2', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Behind,Anton,${Math.round(H * 0.35)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1`,
    '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  const lines = plan.map((p) => {
    const fs = behindFontSize(p.text, { width: W, height: H });
    const tags = `\\pos(${Math.round(W / 2)},${Math.round(H * (p.y ?? BEHIND_Y))})\\fs${fs}\\fad(120,200)\\fscx80\\fscy80\\t(0,350,\\fscx100\\fscy100)`;
    return `Dialogue: 0,${assTime(p.start)},${assTime(p.end)},Behind,,0,0,0,,{${tags}}${p.text}`;
  });
  return `${[...head, ...lines].join('\n')}\n`;
}

/** Filtro: texto (ASS) onde não é pessoa, vídeo original onde é. Puro. */
export function behindFilter({ width, height, assName = 'behind.ass', fontsRel = 'fonts' }) {
  return [
    '[0:v]split[pre][t]',
    `[t]subtitles=${assName}:fontsdir=${fontsRel},format=gbrp[a]`,
    '[pre]format=gbrp[b]',
    `[1:v]scale=${width}:${height}:flags=bicubic,format=gray,gblur=sigma=${Math.max(1, width / 700).toFixed(1)},format=gbrp[m]`,
    '[a][b][m]maskedmerge,format=yuv420p[v]',
  ].join(';');
}

/**
 * Aplica o texto atrás da pessoa. → { output, items } ou null (nada a fazer).
 */
export async function applyTextBehind(input, work, meta, segments, { exclude = [] } = {}, onProgress) {
  const W = meta.width;
  const H = meta.height;
  const found = behindPlan(segments, meta.duration, { exclude });
  if (!found.length) return null;
  const mask = await personMask(input, path.join(work, 'person_mask.mkv'), found.map((p) => [p.start, p.end]), { fps: Math.min(60, Math.max(10, Number(meta.fps) || 30)), duration: meta.duration, onProgress: (p) => onProgress?.(0.02 + 0.6 * p) });
  // cada palavra na altura em que se lê; rosto que toma o quadro todo: sem palavra
  const plan = found.map((p, i) => ({ ...p, y: behindSpot(mask.shapes[i], mask.size, behindFontSize(p.text, { width: W, height: H }), { width: W, height: H, text: p.text }) })).filter((p) => p.y !== null);
  if (!plan.length) return { output: input, items: [], skipped: 'a pessoa ocupa a tela toda: a palavra ficaria escondida' };
  await fs.writeFile(path.join(work, 'behind.ass'), behindAss(plan, { width: W, height: H }), 'utf8');
  const fontsRel = await fontsDirArg(work);
  const output = path.join(work, 'text_behind.mp4');
  const args = ['-i', input, '-i', mask.file, '-filter_complex', behindFilter({ width: W, height: H, fontsRel }), '-map', '[v]'];
  if (meta.hasAudio) args.push('-map', '0:a?', '-c:a', 'copy');
  args.push(...x264Fast(), '-movflags', '+faststart', '-y', output);
  await runFfmpeg(args, { label: 'texto-atras', totalDuration: meta.duration, onProgress: (p) => onProgress?.(0.62 + 0.38 * p), cwd: work });
  if (!fss.existsSync(output)) throw new Error('texto atrás da pessoa: o vídeo não saiu');
  log.ok(`${plan.length} palavra(s) atrás da pessoa`);
  return { output, items: plan };
}
