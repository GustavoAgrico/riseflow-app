import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { config } from '../config.js';
import { ffmpegPath, runFfmpeg, probeSummary, x264Fast } from './ffmpeg.js';
import { trackChild } from '../jobContext.js';
import { makeLogger } from '../logger.js';
import { parseYoutubeUrl, youtubeStart } from '../../../shared/youtubeUrl.js';
import { ytJson, ytFlat, ytSection } from './youtube.js';

const log = makeLogger('cenas-yt');

/**
 * Cenas do YouTube como B-roll (v1.152). A busca automática só traz vídeo com licença CREATIVE
 * COMMONS (o filtro do próprio YouTube, conferido de novo no vídeo antes de baixar), com o canal no
 * crédito. Vídeo sem essa licença só entra pelo link que a pessoa cola, dizendo que pode usar.
 * De cada vídeo baixa só uns 20 s, na parte mais vista ou no capítulo que combina, e usa um plano
 * inteiro dali, sem começo preto e sem as faixas pretas do cinema.
 */

// "sp" da página de busca do YouTube = filtro Recursos → Creative Commons
const CC_FILTER = 'EgIwAQ%3D%3D';
export const isCreativeCommons = (license) => /creative commons/i.test(String(license || ''));
const YT_LICENSE = 'Creative Commons Atribuição (CC BY 3.0), pelo YouTube';

const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
// gente falando para a câmera ou letra na tela: não serve de cena por cima da fala
const TALK = /\b(pregacao|sermao completo|sermon|podcast|react|reacao|reaction|ao vivo|live|letra|lyrics?|karaoke|playback|entrevista|interview|explicacao|explained|estudo biblico|bible study|aula|lesson|audiobook|audio|news|noticia|tutorial|how to|como fazer|unboxing|review|gameplay|trailer|teaser|webinar|meditacao guiada|slideshow)\b/;
const SCENE = /\b(scene|cena|movie|filme|film|footage|b-?roll|cinematic|4k|hd|short film|curta|stock|no copyright|free|visual|background|epic|historical|reenactment|drama|worship background|timelapse)\b/;
const EMPTY = new Set('scene cena movie the and of in on for his her com dos das que uma'.split(' '));

/** Nota de um resultado da busca: título que combina, cara de cena, duração boa. −1 = não serve. Puro. */
export function sceneScore(v, query) {
  const t = fold(v?.title);
  const d = Number(v?.duration) || 0;
  if (!/^[\w-]{11}$/.test(String(v?.id || '')) || !t || v.live_status === 'is_live' || v.live_status === 'is_upcoming') return -1;
  if (d && (d < 4 || d > 3 * 3600)) return -1;
  const q = [...new Set(fold(query).split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !EMPTY.has(w)))];
  const hits = q.filter((w) => t.includes(w.length > 5 ? w.slice(0, 5) : w)).length;
  if (q.length && !hits) return -1;
  return +((q.length ? (hits / q.length) * 3 : 0) + (SCENE.test(t) ? 1 : 0) - (TALK.test(t) ? 2.5 : 0)
    + (d >= 8 && d <= 900 ? 0.6 : d > 3600 ? -0.6 : 0)).toFixed(3);
}

/** Busca cenas com licença Creative Commons. → candidatos de B-roll (não baixa nada). */
export async function youtubeCandidates(query, { limit = 6 } = {}) {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&sp=${CC_FILTER}`;
  const list = await ytFlat(url, Math.max(12, limit * 3));
  return list.map((v) => ({ v, score: sceneScore(v, query) })).filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score).slice(0, limit)
    .map(({ v, score }) => toCandidate(v, { score }));
}

function toCandidate(v, extra = {}) {
  const page = `https://www.youtube.com/watch?v=${v.id}`;
  const channel = String(v.channel || v.uploader || '').replace(/[<>]/g, '').slice(0, 60);
  return {
    id: `y${v.id}`, link: page, thumb: `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`, kind: 'video', source: 'youtube', page,
    desc: String(v.title || '').slice(0, 140), credit: `YouTube${channel ? ` · ${channel}` : ''} (CC BY)`, license: YT_LICENSE,
    ...(Number(v.duration) > 0 ? { duration: Math.round(v.duration) } : {}), ...extra,
  };
}

/** Link colado pela pessoa (ela diz que pode usar) → candidato, sem exigir a licença livre. */
export async function youtubeOwnCandidate(raw) {
  const y = parseYoutubeUrl(raw);
  if (!y) return null;
  const info = await ytJson(y.url);
  const cc = isCreativeCommons(info.license);
  const c = toCandidate({ ...info, id: y.id });
  const at = youtubeStart(raw);
  return { ...c, ...(at > 0 ? { at } : {}), ...(cc ? {} : { own: true, credit: c.credit.replace(' (CC BY)', ''), license: 'Vídeo indicado por você (confirme que pode usar)' }) };
}

/**
 * Onde a cena deve estar no vídeo: o ponto pedido; o capítulo com as palavras da busca; o trecho mais
 * revisto (sem a abertura); senão a 35% do vídeo. → segundo do começo. Puro.
 */
export function scenePoint(info, query = '', at = null) {
  const D = Number(info?.duration) || 0;
  const end = Math.max(0, D - 8);
  if (Number.isFinite(at) && at !== null && at >= 0) return Math.min(at, end || at);
  if (D <= 25) return 0;
  const q = fold(query).split(/[^a-z0-9]+/).filter((w) => w.length > 3 && !EMPTY.has(w) && w !== 'jesus');
  const ch = (info.chapters || []).map((c) => ({ c, n: q.filter((w) => fold(c.title).includes(w.slice(0, 5))).length })).sort((a, b) => b.n - a.n)[0];
  if (ch?.n > 0) return Math.min(end, (Number(ch.c.start_time) || 0) + 2);
  const heat = (info.heatmap || []).filter((h) => h.start_time >= Math.max(8, D * 0.06) && h.end_time <= D * 0.93).sort((a, b) => b.value - a.value)[0];
  if (heat) return Math.min(end, Math.max(0, heat.start_time));
  return Math.min(end, D * 0.35);
}

/**
 * O plano a usar dentro do trecho baixado: o 1º plano sem corte que cabe `need` s; senão, a partir do
 * corte que deixa mais imagem pela frente. `cuts`: segundos dos cortes. Puro.
 */
export function pickShot(cuts, total, need) {
  const edges = [0, ...cuts.filter((c) => c > 0.2 && c < total - 0.2).sort((a, b) => a - b), total];
  for (let i = 0; i < edges.length - 1; i++) {
    const a = i ? edges[i] + 0.06 : 0;
    if (edges[i + 1] - a >= need + 0.05) return +a.toFixed(3);
  }
  const last = edges.slice(0, -1).filter((e) => total - e >= need + 0.1);
  return last.length > 1 ? +(last[1] + 0.06).toFixed(3) : 0;
}

export function ffRun(args) {
  return new Promise((resolve) => {
    const p = trackChild(spawn(ffmpegPath, ['-hide_banner', '-nostats', ...args], { stdio: ['ignore', 'ignore', 'pipe'] }));
    let e = '';
    p.stderr.on('data', (b) => { e = (e + b).slice(-400_000); });
    p.on('error', () => resolve(''));
    p.on('close', () => resolve(e));
  });
}

/** O vídeo tem imagem de verdade? (corte além do fim gera um arquivo sem nenhum quadro) */
export async function hasPicture(file, min = 0.5) {
  try {
    const m = await probeSummary(file);
    if (!m.width || !(m.duration >= min)) return false;
    return /frame=\s*[1-9]/.test(await ffRun(['-stats', '-t', '1', '-i', file, '-an', '-f', 'null', '-']));
  } catch { return false; }
}

/** Cortes de câmera, começo/meio preto e faixas pretas de um trecho. */
export async function inspectScene(file) {
  const txt = await ffRun(['-i', file, '-an', '-vf', "scale=480:-2,cropdetect=24:2:0,blackdetect=d=0.15:pix_th=0.10,select='gt(scene,0.3)',showinfo", '-f', 'null', '-']);
  const cuts = [...txt.matchAll(/showinfo.*?pts_time:([\d.]+)/g)].map((m) => Number(m[1]));
  const black = [...txt.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map((m) => ({ start: Number(m[1]), end: Number(m[2]) }));
  const crops = [...txt.matchAll(/crop=(\d+):(\d+):(\d+):(\d+)/g)].map((m) => m[0]);
  const count = {};
  for (const c of crops) count[c] = (count[c] || 0) + 1;
  const top = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
  return { cuts, black, crop: top && top[1] >= crops.length * 0.4 ? top[0].slice(5).split(':').map(Number) : null };
}

/** Recorte das faixas pretas no tamanho original (só quando há faixa de verdade: 4% a 45%). Puro. */
export function barsCrop(crop, w, h, scaleW = 480) {
  if (!crop || !w || !h) return null;
  const k = w / scaleW;
  const [cw, chh, x, y] = crop.map((v) => v * k);
  const lost = 1 - (cw * chh) / (w * h);
  if (lost < 0.04 || lost > 0.45) return null;
  const even = (n) => Math.max(2, Math.floor(n / 2) * 2);
  return `crop=${even(Math.min(cw, w))}:${even(Math.min(chh, h))}:${even(x) - (x < 2 ? 2 : 0)}:${even(y) - (y < 2 ? 2 : 0)}`;
}

/**
 * Baixa a cena pronta para o B-roll (só imagem) em `dest`: confere a licença, escolhe o trecho e o
 * plano, tira o preto e as faixas. `own`: a pessoa disse que pode usar (não exige a licença livre).
 */
export async function downloadYoutubeScene(link, dest, { need = 4, at = null, query = '', own = false } = {}) {
  const y = parseYoutubeUrl(link);
  if (!y) throw new Error('link do YouTube inválido');
  const key = crypto.createHash('sha1').update(JSON.stringify([y.id, at ?? null, Math.ceil(need), at == null ? query : ''])).digest('hex').slice(0, 16);
  const dir = path.join(config.paths.cache, 'cenas-yt');
  const kept = path.join(dir, `${key}.mp4`);
  if (fs.existsSync(kept)) {
    if (await hasPicture(kept)) { await fs.promises.copyFile(kept, dest); return dest; }
    fs.rmSync(kept, { force: true }); // cena vazia guardada por uma versão antiga
  }
  const info = await ytJson(y.url);
  if (!own && !isCreativeCommons(info.license)) throw new Error('este vídeo do YouTube não tem licença Creative Commons');
  fs.mkdirSync(dir, { recursive: true });
  const span = Math.max(12, need * 2 + 8);
  const from = Math.max(0, scenePoint(info, query, at) - (at == null ? 1 : 0));
  const to = Math.min(Number(info.duration) || from + span, from + span);
  const raw = path.join(dir, `${key}.${process.pid}.${crypto.randomUUID().slice(0, 6)}`);
  const got = await ytSection(y.url, raw, from, to);
  try {
    const m = await probeSummary(got);
    const look = await inspectScene(got);
    // corte preto separa planos: o que é preto não entra
    const cuts = [...look.cuts, ...look.black.map((b) => b.end)];
    const off = at == null ? pickShot(cuts, m.duration, need) : look.black.find((b) => b.start < 0.1)?.end || 0;
    const bars = barsCrop(look.crop, m.width, m.height);
    const tmp = `${raw}.out.mp4`;
    await runFfmpeg(['-ss', off.toFixed(3), '-i', got, '-t', (need + 0.6).toFixed(2), '-an', '-vf', [bars, 'setsar=1', 'format=yuv420p'].filter(Boolean).join(','), ...x264Fast(), '-movflags', '+faststart', '-y', tmp], { label: 'cena' });
    if (!(await hasPicture(tmp))) { fs.rmSync(tmp, { force: true }); throw new Error('a cena veio sem imagem'); }
    fs.renameSync(tmp, kept);
    log.ok(`cena de "${String(info.title || y.id).slice(0, 60)}" (${(from + off).toFixed(1)} s${bars ? ', sem as faixas pretas' : ''})`);
  } finally {
    fs.rmSync(got, { force: true });
  }
  await fs.promises.copyFile(kept, dest);
  return dest;
}
