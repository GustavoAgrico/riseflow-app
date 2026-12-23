// UM VÍDEO DA PESSOA como fonte de B-roll (v1.154): acha as cenas (cortes de câmera), tira preto e quadro
// vazio, escolhe qual cena mostra o que é dito em cada momento (clipModel.js) e corta só aquele pedaço no render.
import fs from 'node:fs';
import { probeSummary, runFfmpeg, x264Fast } from './ffmpeg.js';
import { barsCrop, ffRun, inspectScene } from './youtubeScenes.js';
import { askText, llmAvailable, parseJsonLoose } from './llm.js';
import { clipSims } from './clipModel.js';
import { phrasesOf, placeScenes } from '../../../shared/brollPlace.js';
import { storyMoments, storyOf } from '../../../shared/bibleStories.js';
import { lookOf } from '../../../shared/bibleLook.js';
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

/** Imagem enviada junto dos vídeos: uma "cena" parada. */
export async function imageScene(file, tmp) {
  const f = `${tmp}-img.jpg`;
  try {
    await runFfmpeg(['-i', file, '-frames:v', '1', '-vf', 'scale=320:-2', '-q:v', '4', '-y', f], { label: 'miniatura', quiet: true });
    return [{ start: 0, end: 5, image: true, thumb: `data:image/jpeg;base64,${(await fs.promises.readFile(f)).toString('base64')}` }];
  } finally { fs.rmSync(f, { force: true }); }
}

const LOOK = `Você descreve o que se VÊ em cada trecho de um vídeo falado, para achar a imagem de apoio certa.
Recebe as frases numeradas. Para cada uma escreva em INGLÊS uma descrição curta (6 a 14 palavras) da cena concreta que a mostra: quem aparece (sem nome próprio: "a young man", "a king in armor"), fazendo o quê e onde. Nada abstrato.
Se a frase é só opinião, chamada ("me siga") ou não dá para filmar, use "".
Responda só com JSON: {"looks":["...", ...]} na mesma ordem e quantidade.`;

/**
 * Os momentos possíveis: na história da Bíblia, os dela (cada um com o que se vê); no resto, as frases da
 * fala, descritas pela IA de texto quando existe. → [{ start, end, said, look:[textos], extra? }]
 */
export async function slotsFor(segments, { duration, cfg = null, nScenes = 0, ask = askText } = {}) {
  const phrases = phrasesOf(segments).filter((p) => p.start < duration);
  const story = storyOf(phrases.map((p) => p.text).join(' '));
  const main = story ? storyMoments(segments, story, { duration, max: 14 }).map((m) => ({
    start: m.start, end: m.end, term: m.queryPt, bible: m.bible, said: phrases.filter((p) => p.end > m.start && p.start < m.end).map((p) => p.text).join(' '), look: [lookOf(m.bible) || m.query],
  })) : [];
  if (main.length >= Math.max(3, nScenes)) return main;
  let rest = phrases.filter((p) => !main.some((m) => p.start < m.end - 0.3 && p.end > m.start + 0.3)).map((p) => ({ start: p.start, end: p.end, term: p.text.replace(/[.,;:…]+$/, '').slice(0, 60), said: p.text, look: [p.text], ...(main.length ? { extra: true } : {}) }));
  if (cfg && llmAvailable(cfg) && rest.length) {
    try {
      const part = rest.slice(0, 80);
      const out = parseJsonLoose((await ask(LOOK, part.map((p, i) => `${i + 1}. ${p.said}`).join('\n'), cfg, { maxTokens: 4000, task: 'analyze', timeoutMs: 60_000 })).text);
      if (Array.isArray(out?.looks) && out.looks.length === part.length) {
        rest = rest.map((p, i) => (typeof out.looks[i] === 'string' && out.looks[i].trim() ? { ...p, look: [out.looks[i].slice(0, 200), p.said] } : i < part.length ? { ...p, extra: true } : p));
      }
    } catch (e) { log.info(`descrição das frases pela IA: ${e.message}; uso as próprias frases`); }
  }
  return [...main, ...rest].sort((a, b) => a.start - b.start);
}

/**
 * Os vídeos e fotos da pessoa viram o B-roll do vídeo: acha as cenas, compara cada uma com o que é dito e
 * põe na hora certa. `media`: [{ id, path, kind, name }]. → { scenes, moments, by: 'imagem' | 'ordem' }
 * `moments`: [{ start, end, term, scene, mediaId, kind, at, said }] na ordem do tempo.
 */
export async function placeOwnMedia({ media, segments, duration, cfg = null, blocked = [], tmp, onProgress, sims = clipSims, scenesOf = null }) {
  // muitos vídeos: menos cenas de cada um, para caber no tempo
  const each = Math.max(2, Math.min(48, Math.round(90 / Math.max(1, media.length))));
  const scenes = [];
  const bad = [];
  for (let k = 0; k < media.length; k++) {
    const m = media[k];
    try {
      const list = await (scenesOf || ((x, opt) => (x.kind === 'image' ? imageScene(x.path, opt.tmp) : findScenes(x.path, opt))))(m, { max: each, tmp: `${tmp}-${k}`, onProgress: (p) => onProgress?.(((k + p) / media.length) * 0.45, 'cenas') });
      for (const s of list) scenes.push({ ...s, file: m.id, mediaId: m.id, kind: m.kind, name: m.name || '' });
    } catch (e) { bad.push(m.name || m.id); log.warn(`${m.name || m.id}: ${e.message}`); }
    onProgress?.(((k + 1) / media.length) * 0.45, 'cenas');
  }
  if (!scenes.length) throw new Error(bad.length ? `não deu para ler ${bad.length === 1 ? 'este arquivo' : 'estes arquivos'}: ${bad.slice(0, 3).join(', ')}` : 'nenhuma cena encontrada');
  const slots = await slotsFor(segments, { duration, cfg, nScenes: new Set(scenes.map((s) => s.file)).size });
  if (!slots.length) return { scenes, moments: [], by: 'ordem', bad };
  let sim = null;
  try { sim = await sims(slots.map((s) => s.look), scenes.map((s) => s.thumb), { onProgress: (p, what) => onProgress?.(0.45 + p * 0.53, what) }); } catch (e) {
    log.warn(`não deu para olhar as cenas (${e.message}): entram na ordem em que vieram`);
  }
  const placed = placeScenes(slots, scenes, sim, { duration, blocked });
  const moments = placed.map((p) => { const c = scenes[p.scene]; const s = slots[p.slot]; return { start: p.start, end: p.end, term: s.term, said: s.said, ...(s.bible ? { bible: s.bible } : {}), scene: p.scene, mediaId: c.mediaId, kind: c.kind, at: p.at }; });
  log.ok(`${moments.length} cena(s) da pessoa colocada(s) na fala (${sim ? 'comparando imagem e frase' : 'na ordem'})`);
  return { scenes, moments, by: sim ? 'imagem' : 'ordem', bad };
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
