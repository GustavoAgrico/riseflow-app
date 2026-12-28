// B-roll escolhido pelo que se vê (v1.156): baixa as miniaturas de dezenas de opções, passa pelo modelo local
// (clipModel.js) e devolve as melhores de cada momento, já sem desenho, slide e repetição (shared/brollPick.js).
// A IA com visão, quando existe, dá a palavra final só entre as melhores. Aqui entra também o acervo da pessoa.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { makeLogger } from '../logger.js';
import { clipFits, clipLook, clipReady, ensureClip } from './clipModel.js';
import { KIND_TEXTS, LOOK_SURE, kindsOf, pickByLook } from '../../../shared/brollPick.js';
import { lookOf } from '../../../shared/bibleLook.js';
import { findScenes, imageScene } from './ownScenes.js';

const log = makeLogger('broll-olhar');
/** Quantas opções pedir a cada busca quando o modelo vai olhar (o preço é o mesmo: continua UMA busca). */
export const WIDE = 40;
const MAX_PICS = 170; // ~0,2 s por imagem num computador comum: meio minuto no vídeo todo

/**
 * Dá para olhar agora? Sem o modelo no disco, começa a baixar (226 MB, uma vez) e espera até `waitMs`; se não
 * chegar a tempo, este vídeo segue pela descrição e o próximo já usa.
 */
export async function lookReady({ waitMs = 0 } = {}) {
  if (!clipFits()) return false;
  if (clipReady()) return true;
  if (process.env.NODE_TEST_CONTEXT) return false; // a suíte de testes não baixa 226 MB
  let timer;
  const got = ensureClip().then(() => true, (e) => { log.warn(`modelo de imagem: ${e.message}`); return false; });
  const late = new Promise((ok) => { timer = setTimeout(() => ok(false), waitMs); });
  const r = await Promise.race([got, late]);
  clearTimeout(timer);
  return r;
}

const seen = new Map(); // miniatura → vetor (revisar e depois renderizar olha uma vez só)
const remember = (k, v) => { if (!k || !v) return; seen.delete(k); seen.set(k, v); if (seen.size > 1500) seen.delete(seen.keys().next().value); };

async function pool(items, n, fn) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (next < items.length) { const i = next++; await fn(items[i], i); } }));
}

async function thumb(url, until, fetchFn) {
  const left = until - Date.now();
  if (left < 300 || typeof url !== 'string') return null;
  if (url.startsWith('data:image/')) return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
  if (!/^https?:\/\//.test(url)) return null;
  try {
    const r = await fetchFn(url, { signal: AbortSignal.timeout(Math.min(8000, left)), headers: { Accept: 'image/*', 'User-Agent': 'Riseframe/1.0 (editor de video)' } });
    if (!r.ok || !/^image\/(jpe?g|png|webp)/i.test(r.headers.get('content-type') || '')) return null;
    const b = Buffer.from(await r.arrayBuffer());
    return b.length > 500 && b.length < 3e6 ? b : null;
  } catch { return null; }
}

/** O que a imagem do momento tem de mostrar, em palavras. Puro. */
export function lookTexts(m) {
  const scene = m.bible ? lookOf(m.bible) : '';
  return [...new Set([scene || m.query, ...(scene ? [] : [m.queryPt])].map((t) => String(t || '').trim()).filter(Boolean))].slice(0, 2);
}

/**
 * `moments`: [{ query, queryPt?, bible?, entity?, cands }] na ordem do tempo. → um por momento:
 * { looked, cands (o melhor primeiro), out (recusados, com `why`) }; nome citado (`entity`) passa direto.
 * null = não deu para olhar (sem modelo, sem miniaturas): quem chama segue como antes.
 */
export async function chooseByLook(moments, { library = [], onProgress, look = clipLook, fetchFn = fetch, budgetMs = 35_000 } = {}) {
  const work = moments.map((m) => ({ m, look: lookTexts(m) })).filter((w) => !w.m.entity && w.look.length && (w.m.cands?.length || library.length));
  if (!work.length) return null;
  const each = Math.max(8, Math.min(WIDE, Math.floor(MAX_PICS / work.length)));
  const pics = new Map(); // chave → { vec | buf }
  const keyOf = (c) => (c.source === 'acervo' ? c.id : c.thumb || c.link);
  const until = Date.now() + budgetMs;
  for (const w of work) w.cands = [...w.m.cands.slice(0, each), ...library];
  const need = [...new Map(work.flatMap((w) => w.cands).map((c) => [keyOf(c), c])).entries()];
  let k = 0;
  await pool(need, 10, async ([key, c]) => {
    const vec = c.vec || seen.get(key);
    const buf = vec ? null : await thumb(c.thumb || c.link, until, fetchFn);
    if (vec || buf) pics.set(key, { vec, buf });
    onProgress?.((++k / need.length) * 0.35);
  });
  if (!pics.size) return null;
  const keys = [...pics.keys()];
  let r;
  try {
    r = await look([...KIND_TEXTS.map((t) => [t]), ...work.map((w) => w.look)], keys.map((x) => pics.get(x).vec || pics.get(x).buf), { onProgress: (p) => onProgress?.(0.35 + 0.65 * p) });
  } catch (e) {
    log.warn(`não deu para olhar as imagens do B-roll: ${e.message}`);
    return null;
  }
  const at = new Map(keys.map((x, j) => [x, j]));
  const n = KIND_TEXTS.length;
  keys.forEach((x, j) => remember(x, r.vecs?.[j]));
  for (const c of library) c.vec ||= r.vecs?.[at.get(c.id)] || null;
  const kinds = keys.map((_, j) => (r.sims[0][j] == null ? null : kindsOf(r.sims.slice(0, n).map((row) => row[j]))));
  const picked = pickByLook(work.map((w, i) => ({
    query: `${w.m.query || ''} ${w.m.queryPt || ''}`, bible: w.m.bible,
    cands: w.cands.map((c) => { const j = at.get(keyOf(c)); return { id: c.id, kind: c.kind, source: c.source, unseen: c.unseen, sim: j == null ? null : r.sims[n + i][j], kinds: j == null ? null : kinds[j], vec: j == null ? null : r.vecs?.[j] }; }),
  })));
  const simOf = (i, c) => { const j = at.get(keyOf(c)); return j == null ? null : +r.sims[n + i][j].toFixed(3); };
  const byMoment = new Map(work.map((w, i) => [w.m, { looked: true, cands: picked[i].order.map((j) => ({ ...w.cands[j], sim: simOf(i, w.cands[j]) })), out: picked[i].out.map((o) => ({ ...w.cands[o.i], why: o.why })) }]));
  const refused = picked.flatMap((p) => p.out).reduce((a, o) => ({ ...a, [o.why]: (a[o.why] || 0) + 1 }), {});
  log.ok(`B-roll: ${keys.length} imagens olhadas para ${work.length} momento(s)${Object.keys(refused).length ? ` · fora: ${Object.entries(refused).map(([w, q]) => `${q} ${w}`).join(', ')}` : ''}`);
  return moments.map((m) => byMoment.get(m) || { looked: false, cands: m.cands || [], out: [] });
}

// ── O acervo da pessoa ──────────────────────────────────────────────────────────────────
// Cada vídeo ou foto da biblioteca vira cenas com miniatura e vetor, guardadas em data/broll-acervo: a conta é
// feita uma vez por arquivo.
const libDir = () => path.join(config.paths.data, 'broll-acervo');
const libFile = (m) => path.join(libDir(), `${crypto.createHash('sha1').update(String(m.id)).digest('hex')}.json`);
const stamp = (m) => { const s = fs.statSync(m.path); return `1:${s.size}:${Math.round(s.mtimeMs)}`; };

/**
 * As cenas do acervo, como opções de B-roll. `media`: [{ id, path, kind, name }], as mais novas primeiro.
 * Arquivo novo é lido até `budgetMs`; o que não couber fica para o próximo vídeo.
 */
export async function libraryCands(media, { budgetMs = 40_000, scenesOf = null, maxNew = 60 } = {}) {
  const until = Date.now() + budgetMs;
  const out = [];
  let fresh = 0;
  let later = 0;
  for (const m of (media || []).filter((x) => x.kind === 'image' || x.kind === 'video')) {
    let mark;
    try { mark = stamp(m); } catch { continue; } // arquivo sumiu
    let e = null;
    try { e = JSON.parse(fs.readFileSync(libFile(m), 'utf8')); } catch { /* ainda não lido */ }
    if (e?.mark !== mark) {
      if (Date.now() > until || fresh >= maxNew) { later++; continue; }
      const tmp = path.join(config.paths.uploads, `acervo-${process.pid}-${crypto.randomBytes(4).toString('hex')}`);
      try {
        fs.mkdirSync(config.paths.uploads, { recursive: true });
        const scenes = await (scenesOf || ((x) => (x.kind === 'image' ? imageScene(x.path, tmp) : findScenes(x.path, { max: 6, tmp }))))(m);
        e = { mark, scenes: scenes.map((s) => ({ start: s.start, end: s.end, thumb: s.thumb })) };
        fresh += scenes.length;
      } catch (err) { log.info(`acervo: ${m.name || m.id} não abriu (${err.message})`); e = { mark, scenes: [] }; }
      save(m, e);
    }
    e.scenes.forEach((s, k) => out.push({ id: `lib:${m.id}:${k}`, mediaId: m.id, file: m.path, kind: m.kind, at: m.kind === 'video' ? s.start : null, thumb: s.thumb, link: null, vec: s.vec || null, source: 'acervo', credit: null, desc: String(m.name || '').slice(0, 120) }));
  }
  if (later) log.info(`acervo: ${later} arquivo(s) ficam para o próximo vídeo`);
  return out;
}
function save(m, e) {
  try {
    fs.mkdirSync(libDir(), { recursive: true });
    fs.writeFileSync(`${libFile(m)}.tmp`, JSON.stringify(e));
    fs.renameSync(`${libFile(m)}.tmp`, libFile(m));
  } catch { /* disco cheio: lê de novo na próxima vez */ }
}
/** Depois de olhar: guarda o vetor de cada cena nova. */
export function saveLibraryVecs(media, cands) {
  for (const m of media || []) {
    const mine = cands.filter((c) => c.mediaId === m.id && c.vec);
    if (!mine.length) continue;
    try {
      const e = JSON.parse(fs.readFileSync(libFile(m), 'utf8'));
      let changed = false;
      for (const c of mine) { const s = e.scenes[Number(c.id.split(':').pop())]; if (s && !s.vec) { s.vec = c.vec.map((x) => +x.toFixed(5)); changed = true; } }
      if (changed) save(m, e);
    } catch { /* índice apagado: refaz na próxima vez */ }
  }
}

/** A melhor é só um palpite? (ninguém com visão conferiu e a nota é baixa: não entra sozinha) */
export const onlyGuess = (looked) => Boolean(looked?.looked && (looked.cands[0]?.sim ?? 0) < LOOK_SURE);

/** Busca feita → escolha, com o acervo junto quando a pessoa ligou. */
export async function lookAll(moments, { media = [], onProgress, ...rest } = {}) {
  const library = media.length ? await libraryCands(media).catch((e) => { log.warn(`acervo: ${e.message}`); return []; }) : [];
  const r = await chooseByLook(moments, { ...rest, library, onProgress });
  if (r && library.length) saveLibraryVecs(media, library);
  return r;
}
