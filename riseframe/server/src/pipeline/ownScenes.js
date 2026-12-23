// UM VÍDEO DA PESSOA como fonte de B-roll (v1.154): acha as cenas (cortes de câmera), tira preto e quadro
// vazio, escolhe qual cena mostra o que é dito em cada momento e corta só aquele pedaço no render.
import fs from 'node:fs';
import { probeSummary, runFfmpeg, x264Fast } from './ffmpeg.js';
import { barsCrop, ffRun, inspectScene } from './youtubeScenes.js';
import { askClaude, llmAvailable, parseJsonLoose } from './llm.js';
import { makeLogger } from '../logger.js';

const log = makeLogger('cenas');
const MIN_SHOT = 1.4; // cena mais curta que isto pisca
const LONG = 9; // plano comprido vira mais de uma opção
const FULL = 15 * 60; // até aqui o vídeo é lido inteiro; mais longo, em janelas espalhadas

/** Cortes (s) → cenas usáveis: sem preto, sem piscada, plano comprido dividido. Puro. */
export function shotsFrom(cuts, from, to, black = []) {
  const edges = [from, ...[...cuts].filter((c) => c > from + 0.15 && c < to - 0.15).sort((a, b) => a - b), to];
  const out = [];
  for (let i = 0; i < edges.length - 1; i++) {
    let a = edges[i] + (i ? 0.08 : 0);
    let b = edges[i + 1] - 0.08;
    for (const k of black) {
      if (k.end <= a || k.start >= b) continue;
      if (k.start - a >= b - k.end) b = Math.min(b, k.start - 0.05); else a = Math.max(a, k.end + 0.05);
    }
    if (b - a < MIN_SHOT) continue;
    const n = Math.min(4, Math.max(1, Math.round((b - a) / LONG)));
    for (let p = 0; p < n; p++) out.push({ start: +(a + ((b - a) * p) / n).toFixed(2), end: +(a + ((b - a) * (p + 1)) / n).toFixed(2) });
  }
  return out;
}

/** No máximo `max`, espalhadas pelo vídeo inteiro (não só o começo). Puro. */
export function spread(list, max) {
  if (list.length <= max) return list;
  return Array.from({ length: max }, (_, i) => list[Math.floor(((i + 0.5) * list.length) / max)]);
}

async function pool(items, n, fn) {
  const out = [];
  let k = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (k < items.length) { const i = k++; out[i] = await fn(items[i], i); } }));
  return out;
}

async function look(file, from, len) {
  const txt = await ffRun([...(from > 0 ? ['-ss', from.toFixed(2)] : []), ...(len ? ['-t', len.toFixed(2)] : []), '-i', file, '-an', '-sn', '-vf', "scale=320:-2,blackdetect=d=0.12:pix_th=0.10,select='gt(scene,0.27)',showinfo", '-f', 'null', '-']);
  return {
    cuts: [...txt.matchAll(/showinfo.*?pts_time:([\d.]+)/g)].map((m) => from + Number(m[1])),
    black: [...txt.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map((m) => ({ start: from + Number(m[1]), end: from + Number(m[2]) })),
  };
}

const thumbArgs = (file, t, crop) => ['-ss', t.toFixed(2), '-i', file, '-frames:v', '1', '-vf', [crop, 'scale=320:-2'].filter(Boolean).join(','), '-q:v', '5'];

/**
 * As cenas do vídeo, com miniatura. → [{ start, end, thumb: data-url }]
 */
export async function findScenes(file, { max = 48, tmp, onProgress } = {}) {
  const m = await probeSummary(file);
  const D = Number(m.duration) || 0;
  if (!(D > 0) || !m.width) throw new Error('não deu para ler este vídeo');
  let shots;
  if (D <= FULL) {
    const l = await look(file, 0, 0);
    shots = shotsFrom(l.cuts, 0, D, l.black);
  } else {
    const n = 48;
    const len = 12;
    let done = 0;
    const wins = Array.from({ length: n }, (_, i) => D * 0.03 + ((D * 0.92 - len) * i) / (n - 1));
    const parts = await pool(wins, 3, async (a) => { const l = await look(file, a, len); onProgress?.((++done / n) * 0.7); return shotsFrom(l.cuts, a, a + len, l.black); });
    shots = parts.flat();
  }
  onProgress?.(0.7);
  if (!shots.length && D >= 1) shots = [{ start: 0, end: +D.toFixed(2) }];
  shots = spread(shots, max);
  // faixas pretas do cinema: conferidas no meio do vídeo, fora da miniatura (no render, em cada cena)
  const mid = shots[Math.floor(shots.length / 2)];
  const crop = await sceneBars(file, mid.start, Math.min(4, mid.end - mid.start), m);
  let k = 0;
  const out = await pool(shots, 4, async (s, i) => {
    const f = `${tmp}-${i}.jpg`;
    try {
      await runFfmpeg([...thumbArgs(file, (s.start + s.end) / 2, crop), '-y', f], { label: 'miniatura', quiet: true });
      const buf = await fs.promises.readFile(f);
      return buf.length > 1800 ? { ...s, thumb: `data:image/jpeg;base64,${buf.toString('base64')}` } : null; // quadro liso/preto
    } catch { return null; } finally {
      fs.rmSync(f, { force: true });
      onProgress?.(0.7 + 0.3 * (++k / shots.length));
    }
  });
  return out.filter(Boolean);
}

async function sceneBars(file, at, len, m) {
  const txt = await ffRun(['-ss', at.toFixed(2), '-t', Math.max(1, len).toFixed(2), '-i', file, '-an', '-vf', 'scale=480:-2,cropdetect=24:2:0', '-f', 'null', '-']);
  const crops = [...txt.matchAll(/crop=(\d+):(\d+):(\d+):(\d+)/g)].map((x) => x.slice(1).map(Number));
  return crops.length ? barsCrop(crops[crops.length - 1], m.width, m.height) : null;
}

/** Sem IA para olhar: as cenas entram na ordem do vídeo, espalhadas. → índice por momento. Puro. */
export function inOrder(nMoments, nScenes) {
  if (!nScenes) return Array(nMoments).fill(-1);
  if (nScenes >= nMoments) return Array.from({ length: nMoments }, (_, i) => Math.floor(((i + 0.5) * nScenes) / nMoments));
  return Array.from({ length: nMoments }, (_, i) => (i < nScenes ? i : -1)); // não repete cena
}

const PICK = `Você monta o B-roll de um vídeo falado usando SÓ as cenas de um outro vídeo que a pessoa enviou.
Recebe os MOMENTOS (o que é dito em cada um e a cena desejada) e as CENAS numeradas (um quadro de cada).
Para cada momento escolha a cena que mostra melhor o que está sendo dito ali, no contexto da história. Não repita cena.
Use 0 quando nenhuma serve: texto grande na tela, alguém pregando ou falando para a câmera, desenho quando as outras são reais, ou nada a ver.
Responda só com JSON: {"picks":[{"m":número do momento,"s":número da cena ou 0}]}`;

/** Qual cena vai em cada momento. → { picks: [índice da cena ou −1], by: 'ia' | 'ordem' } */
export async function matchScenes(moments, scenes, { cfg, ask = askClaude } = {}) {
  const fallback = { picks: inOrder(moments.length, scenes.length), by: 'ordem' };
  if (!moments.length || !scenes.length || !(cfg?.anthropicKey || (cfg?.remoteServer && cfg?.remoteToken)) || !llmAvailable(cfg)) return fallback;
  const idx = spread(scenes.map((_, i) => i), 24); // o servidor da conta aceita até 24 imagens
  const content = [{ type: 'text', text: `MOMENTOS:\n${moments.map((m, i) => `${i + 1}. diz: "${String(m.said || '').slice(0, 200)}" | cena desejada: ${String(m.queryPt || m.query || '').slice(0, 120)}`).join('\n')}\n\nCENAS: ${idx.length}` }];
  idx.forEach((s, i) => content.push({ type: 'text', text: `Cena ${i + 1}:` }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: scenes[s].thumb.split(',')[1] } }));
  try {
    const out = parseJsonLoose(await ask(PICK, content, cfg, { maxTokens: 1500, task: 'analyze', timeoutMs: 90_000 }));
    if (!Array.isArray(out?.picks)) return fallback;
    const used = new Set();
    const picks = moments.map((_, i) => {
      const s = Math.round(Number(out.picks.find((p) => Number(p.m) === i + 1)?.s)) - 1;
      if (!(s >= 0) || idx[s] === undefined || used.has(s)) return -1;
      used.add(s);
      return idx[s];
    });
    return { picks, by: 'ia' };
  } catch (e) {
    log.warn(`escolha das cenas pela IA: ${e.message}`);
    return fallback;
  }
}

/** Corta a cena para o B-roll: a partir de `at`, `need` segundos, sem som e sem as faixas pretas. */
export async function cutScene(src, dest, { at = 0, need = 3 } = {}) {
  const m = await probeSummary(src);
  const start = Math.max(0, Math.min(Number(at) || 0, Math.max(0, m.duration - Math.min(need, m.duration))));
  const probe = `${dest}.t.mp4`;
  await runFfmpeg(['-ss', start.toFixed(3), '-i', src, '-t', (need + 0.3).toFixed(2), '-an', '-sn', '-vf', 'setsar=1,format=yuv420p', ...x264Fast(), '-y', probe], { label: 'cena' });
  try {
    const p = await probeSummary(probe);
    const bars = barsCrop((await inspectScene(probe)).crop, p.width, p.height);
    if (!bars) { fs.renameSync(probe, dest); return dest; }
    await runFfmpeg(['-i', probe, '-an', '-vf', `${bars},setsar=1`, ...x264Fast(), '-y', dest], { label: 'cena' });
    return dest;
  } finally {
    fs.rmSync(probe, { force: true });
  }
}
