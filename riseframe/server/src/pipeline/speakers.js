// Quem está falando, pela VOZ (entrevista/podcast): a impressão da voz de cada fala (CAM++ do
// WeSpeaker, Apache-2.0, speaker_embed.py) agrupada em 1 a 3 pessoas. Serve para a cor da legenda
// por pessoa e os cartões de nome do Corte de podcast. Medido nas referências do dono, onde a cor da
// legenda diz quem fala: 95–98% do tempo de fala certo (docs/ANALISE-PODCAST-REF.md). Sem o Python
// ou sem o modelo, devolve uma pessoa só (a edição segue sem cor por pessoa).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';
import { ffmpegPath } from './ffmpeg.js';
import { resolvePython } from './python.js';
import { makeLogger } from '../logger.js';
import { trackChild } from '../jobContext.js';
import { sentencesOf, isQuestion } from '../../../shared/podcastCut.js';

const log = makeLogger('vozes');
const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Modelo da voz (29 MB, baixado na 1ª vez e conferido pelo SHA-256). */
export const VOICE_MODEL = {
  url: 'https://huggingface.co/Wespeaker/wespeaker-voxceleb-campplus/resolve/main/voxceleb_CAM++.onnx',
  file: 'voxceleb_campplus.onnx',
  size: 29292449,
  sha256: 'b50810498b5bcf5773d086f6993d344476bd0c88b566a41e8d801aaf8461efad',
};

/**
 * Semelhança mínima para juntar duas vozes. Nas referências, a mesma pessoa ficou ≥ 0,34 na última
 * junção e pessoas diferentes ≤ 0,20.
 */
export const SAME_VOICE = 0.27;
// s de fala para contar como uma pessoa. Em cortes de 30 s das referências (62 trechos com 2 vozes):
// 2,5 s perdia a 2ª voz em 13; 1,5 s perde poucas e não inventa pessoa.
const MIN_TALK = 1.5;

const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const unit = (v) => { const n = Math.sqrt(dot(v, v)) || 1; return v.map((x) => x / n); };

/**
 * Agrupa as falas por voz (as duas mais parecidas se juntam até ninguém passar de SAME_VOICE; no
 * máximo 3 pessoas). `utts`: [{ start, end, emb|null }] → rótulos 0..n−1 por fala. Puro.
 */
export function clusterVoices(utts, { same = SAME_VOICE, max = 3, minTalk = MIN_TALK, minUtt = 0.9 } = {}) {
  const long = utts.filter((u) => u.emb && u.end - u.start >= minUtt);
  // vídeo longo: agrupa pelas 160 falas mais compridas; as outras vão para a voz mais parecida
  const base = (long.length >= 2 ? long : utts.filter((u) => u.emb)).sort((a, b) => (b.end - b.start) - (a.end - a.start)).slice(0, 160);
  if (!base.length) return utts.map(() => 0);
  let cl = base.map((u) => ({ w: Math.min(3, u.end - u.start), v: unit(u.emb), t: u.end - u.start }));
  // muitas falas: junta em ordem, com a matriz refeita só na linha que mudou
  const sim = cl.map((a, i) => cl.map((b, j) => (j > i ? dot(a.v, b.v) : -2)));
  const alive = new Set(cl.keys());
  for (;;) {
    let b = [-2, 0, 0];
    for (const i of alive) for (const j of alive) if (j > i && sim[i][j] > b[0]) b = [sim[i][j], i, j];
    if (alive.size < 2) break;
    const big = [...alive].filter((i) => cl[i].t >= minTalk);
    if (b[0] < same && big.length <= max) break;
    const [, i, j] = b;
    const A = cl[i];
    const B = cl[j];
    cl[i] = { w: A.w + B.w, t: A.t + B.t, v: unit(A.v.map((x, k) => x * A.w + B.v[k] * B.w)) };
    alive.delete(j);
    for (const k of alive) if (k !== i) sim[Math.min(i, k)][Math.max(i, k)] = dot(cl[i].v, cl[k].v);
  }
  const people = [...alive].map((i) => cl[i]).filter((c) => c.t >= minTalk).sort((a, b) => b.t - a.t).slice(0, max);
  if (people.length < 2) return utts.map(() => 0);
  const labels = utts.map((u) => {
    if (!u.emb) return -1;
    let k = 0;
    people.forEach((p, i) => { if (dot(p.v, u.emb) > dot(people[k].v, u.emb)) k = i; });
    return k;
  });
  // fala curtinha sem impressão ("é", "certo"): fica com a da vizinha mais próxima no tempo
  return labels.map((l, i) => {
    if (l >= 0) return l;
    const p = labels.slice(0, i).reverse().findIndex((v) => v >= 0);
    const n = labels.slice(i + 1).findIndex((v) => v >= 0);
    const a = p >= 0 ? i - 1 - p : -1;
    const b = n >= 0 ? i + 1 + n : -1;
    if (a < 0) return b < 0 ? 0 : labels[b];
    if (b < 0) return labels[a];
    return utts[i].start - utts[a].end <= utts[b].start - utts[i].end ? labels[a] : labels[b];
  });
}

/**
 * Rótulo do apresentador: quem fala menos e pergunta mais. Nas 6 referências de entrevista o
 * apresentador fala ~20% do tempo; as perguntas desempatam. Puro.
 */
export function pickHost(utts, labels) {
  const ids = [...new Set(labels)];
  if (ids.length < 2) return -1;
  const total = utts.reduce((s, u) => s + (u.end - u.start), 0) || 1;
  const asks = utts.filter((u) => isQuestion(u)).length || 1;
  return ids.map((id) => {
    const mine = utts.filter((_, i) => labels[i] === id);
    const share = mine.reduce((s, u) => s + (u.end - u.start), 0) / total;
    return { id, score: 1 - share + 0.5 * (mine.filter((u) => isQuestion(u)).length / asks) };
  }).sort((x, y) => y.score - x.score)[0].id;
}

/**
 * Turnos de fala: { people, turns: [{ start, end, who: 'host'|'guest'|'guest2' }] }. Uma pessoa só →
 * turns vazio. Puro.
 */
export function turnsOf(utts, opts) {
  const labels = clusterVoices(utts, opts);
  const host = pickHost(utts, labels);
  if (host < 0) return { people: 1, turns: [] };
  const names = new Map([[host, 'host']]);
  const turns = [];
  utts.forEach((u, i) => {
    if (!names.has(labels[i])) names.set(labels[i], names.size === 1 ? 'guest' : 'guest2');
    const who = names.get(labels[i]);
    const last = turns[turns.length - 1];
    if (last && last.who === who) last.end = u.end; else turns.push({ start: u.start, end: u.end, who });
  });
  return { people: names.size, turns: turns.map((t) => ({ start: +t.start.toFixed(2), end: +t.end.toFixed(2), who: t.who })) };
}

let downloading = null;
/** Caminho do modelo (baixa e confere na 1ª vez). */
export async function voiceModel() {
  const dir = path.join(config.paths.data, 'models');
  const file = path.join(dir, VOICE_MODEL.file);
  if (fs.existsSync(file) && fs.statSync(file).size === VOICE_MODEL.size) return file;
  if (!downloading) {
    downloading = (async () => {
      fs.mkdirSync(dir, { recursive: true });
      log.info('baixando o modelo de voz (29 MB, só na 1ª vez)…');
      const r = await fetch(VOICE_MODEL.url, { signal: AbortSignal.timeout(180_000) });
      if (!r.ok) throw new Error(`modelo de voz: HTTP ${r.status}`);
      const b = Buffer.from(await r.arrayBuffer());
      if (crypto.createHash('sha256').update(b).digest('hex') !== VOICE_MODEL.sha256) throw new Error('modelo de voz: arquivo não confere');
      fs.writeFileSync(`${file}.tmp`, b);
      fs.renameSync(`${file}.tmp`, file);
      return file;
    })().finally(() => { downloading = null; });
  }
  return downloading;
}

function run(bin, args, input = null, timeoutMs = 600_000) {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: [input == null ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    trackChild(p);
    const out = [];
    let err = '';
    const timer = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.stdout.on('data', (b) => out.push(b));
    p.stderr.on('data', (b) => { err = (err + b).slice(-400); });
    p.on('error', (e) => { clearTimeout(timer); reject(e); });
    p.on('close', (code) => { clearTimeout(timer); if (code === 0) resolve(Buffer.concat(out).toString('utf8')); else reject(new Error(err.trim() || `saiu com ${code}`)); });
    if (input != null) { p.stdin.on('error', () => {}); p.stdin.end(input); }
  });
}

/** Arquivo + transcrição → turnos. Nunca derruba a edição: sem Python/modelo, uma pessoa só. */
export async function detectSpeakers(file, segments, work = null) {
  const utts = sentencesOf(segments, { clauses: true, maxLen: 5 });
  if (utts.length < 3) return { people: 1, turns: [] };
  const dir = work || path.join(config.paths.data, 'work');
  const raw = path.join(dir, `vozes-${crypto.randomUUID()}.s16`);
  try {
    const python = await resolvePython();
    if (!python) throw new Error('sem Python');
    const model = await voiceModel();
    fs.mkdirSync(dir, { recursive: true });
    await run(ffmpegPath, ['-v', 'error', '-y', '-i', file, '-vn', '-ac', '1', '-ar', '16000', '-f', 's16le', raw]);
    const r = JSON.parse(await run(python, [path.join(__dirname, 'speaker_embed.py'), model, raw], JSON.stringify(utts.map((u) => [u.start, u.end]))));
    if (!r.ok) throw new Error(r.error);
    const out = turnsOf(utts.map((u, i) => ({ start: u.start, end: u.end, text: u.text, words: u.words, emb: r.embs[i] })));
    log.info(`${out.people} pessoa(s), ${out.turns.length} turno(s) de fala`);
    return out;
  } catch (e) {
    log.warn(`não deu para separar as vozes (${e.message}); segue sem cor por pessoa`);
    return { people: 1, turns: [], error: String(e.message).slice(0, 200) };
  } finally {
    fs.rmSync(raw, { force: true });
  }
}
