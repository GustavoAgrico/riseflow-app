// Sound Design — o motor: análise → plano → busca nos acervos → download e análise dos sons →
// ranking (licença primeiro) → composição em clipes por trilha → timeline salva no projeto.
// Os sons baixados ficam no cache de assets (data/cache/sound-assets, separado das saídas) e
// entram na biblioteca de mídias da conta (registerMedia) para virarem camadas da timeline.
// Nada é gerado por IA: só gravações reais dos acervos ou importadas pela pessoa.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { registerMedia, resolveMedia } from '../mediaStore.js';
import { analyzeVideo, analyzeAudio } from './analyze.js';
import { PROVIDERS, NETWORK_PROVIDERS, ProviderError } from './providers/index.js';
import { freesoundCommercial } from './providers/freesound.js';
import { loadLibrary, updateLibrary, upsertAsset, logSearch, loadProject, updateProject, newId } from './store.js';
import { planSoundDesign, CATEGORIES } from '../../../shared/soundPlan.js';
import { rankAssets } from '../../../shared/soundRank.js';
import { composeSoundDesign, DEFAULT_MIX, dbToGain } from '../../../shared/soundCompose.js';
import { validateLicense, compositionCredits, attributionText } from '../../../shared/soundLicense.js';
import { makeLogger } from '../logger.js';

const log = makeLogger('sound-engine');
const MAX_DOWNLOAD = 40 * 1024 * 1024;
export const licenseFlags = () => ({ freesoundCommercial: freesoundCommercial() });
const kindOf = (category) => (category === 'music' ? 'music' : category === 'ambience' ? 'ambience' : 'sfx');
const cacheDir = () => path.join(config.paths.cache, 'sound-assets');

// ─────────────── análise (módulo 1) ───────────────
export async function runAnalyze(job, { progress }) {
  const { file, segments = [], editor = [], ocr = false, sourceRef = null } = job.input || {};
  if (!file || !fs.existsSync(file)) throw Object.assign(new Error('o vídeo de origem não está mais no servidor; abra o projeto de novo'), { retryable: false });
  const rep = await analyzeVideo(file, { segments, editor, ocr, onProgress: (p) => progress(p * 0.95) });
  const id = newId();
  await updateProject(job.ownerId, job.projectId, (doc) => {
    doc.analyses[id] = { id, createdAt: new Date().toISOString(), sourceRef, ...rep, text: (segments || []).map((s) => s.text || (s.words || []).map((w) => w.word).join(' ')).join(' ').slice(0, 4000) };
  });
  return { analysisId: id, counts: rep.counts, engine: rep.engine, duration: rep.metadata.duration };
}

// ─────────────── busca nos acervos (módulo 3) ───────────────
/**
 * Busca em vários provedores. Provedor fora do ar/sem chave/com limite não derruba a busca: vai
 * para `errors`. A busca fica registrada (sound_search_logs). → { results, errors }
 */
export async function searchProviders(ownerId, { query, kind = 'sfx', providers = null, page = 1, fetchFn } = {}) {
  const lib = await loadLibrary(ownerId);
  const library = Object.values(lib.assets);
  const use = (providers?.length ? providers : Object.keys(PROVIDERS)).filter((p) => PROVIDERS[p] && PROVIDERS[p].status().active);
  const results = [];
  const errors = [];
  for (const id of use) {
    try {
      const list = await PROVIDERS[id].search({ query, kind, page, library, ...(fetchFn ? { fetchFn } : {}) });
      results.push(...list);
    } catch (e) {
      errors.push({ provider: id, code: e.code || 'unavailable', message: e.message, ...(e.retryAfter ? { retryAfter: e.retryAfter } : {}) });
    }
  }
  await updateLibrary(ownerId, (doc) => logSearch(doc, { query: String(query).slice(0, 100), kind, providers: use, results: results.length, errors: errors.map((e) => `${e.provider}:${e.code}`) })).catch(() => {});
  return { results, errors };
}

const extOf = (url, type = '') => {
  const m = String(url).match(/\.(mp3|ogg|oga|opus|wav|flac|m4a|aac)(?:$|\?)/i);
  if (m) return m[1].toLowerCase();
  if (/mpeg/.test(type)) return 'mp3';
  if (/ogg/.test(type)) return 'ogg';
  if (/wav/.test(type)) return 'wav';
  return 'mp3';
};

/**
 * Garante o asset na conta: baixa (uma vez), analisa, registra como mídia e grava com a licença.
 * `found` = asset normalizado do provedor. → registro da biblioteca (com `analysis`, `mediaId`).
 */
export async function acquireAsset(ownerId, found, { fetchFn = fetch } = {}) {
  const lib = await loadLibrary(ownerId);
  const have = Object.values(lib.assets).find((a) => a.provider === found.provider && a.providerId === found.providerId);
  if (have?.file && fs.existsSync(have.file) && have.analysis && have.mediaId && resolveMedia(have.mediaId)) return have;
  const prov = PROVIDERS[found.provider];
  if (!prov) throw new ProviderError(found.provider, 'config', 'provedor desconhecido');
  let file = have?.file && fs.existsSync(have.file) ? have.file : null;
  let meta = found;
  if (!file) {
    if (!NETWORK_PROVIDERS.includes(found.provider)) throw new ProviderError(found.provider, 'not_found', 'arquivo importado sumiu do servidor; importe de novo');
    meta = { ...found, ...(await prov.getMetadata(found.providerId, { fetchFn })) };
    const url = await prov.getDownloadUrl(found.providerId, { fetchFn });
    const r = await fetchFn(url, { headers: { 'User-Agent': 'Riseframe/1.0 (sound design)' }, signal: AbortSignal.timeout(60_000) });
    if (r.status === 429) throw new ProviderError(found.provider, 'rate_limit', 'limite de downloads atingido', { retryAfter: Number(r.headers.get('retry-after')) || 60 });
    if (!r.ok) throw new ProviderError(found.provider, 'unavailable', `download respondeu ${r.status}`);
    const len = Number(r.headers.get('content-length') || 0);
    if (len > MAX_DOWNLOAD) throw new ProviderError(found.provider, 'bad_response', 'arquivo grande demais');
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_DOWNLOAD || buf.length < 512) throw new ProviderError(found.provider, 'bad_response', 'arquivo vazio ou grande demais');
    const dir = path.join(cacheDir(), found.provider);
    fs.mkdirSync(dir, { recursive: true });
    file = path.join(dir, `${String(found.providerId).replace(/[^\w-]/g, '_')}.${extOf(url, r.headers.get('content-type'))}`);
    fs.writeFileSync(file, buf);
  }
  const analysis = have?.analysis && have.file === file ? have.analysis : await analyzeAudio(file, { kind: found.kind });
  if (!(analysis.duration > 0.02)) throw new ProviderError(found.provider, 'bad_response', 'o arquivo não tem áudio legível');
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  let mediaId = have?.mediaId && resolveMedia(have.mediaId) ? have.mediaId : null;
  if (!mediaId) {
    mediaId = `snd${sha256.slice(0, 13)}`;
    if (!resolveMedia(mediaId)) registerMedia({ id: mediaId, filePath: file, kind: 'audio', originalname: `${meta.title} — ${meta.creator || meta.provider}${path.extname(file)}`, durationSec: analysis.duration, ownerId });
  }
  return updateLibrary(ownerId, (doc) => upsertAsset(doc, { ...meta, duration: analysis.duration, file, sha256, mediaId, analysis, analyzedAt: new Date().toISOString() }));
}

/** Pré-filtro antes de baixar: licença do uso e duração plausível (o resto o ranking decide). */
function preferBeforeDownload(list, category, use) {
  const cat = CATEGORIES[category];
  return list.filter((a) => validateLicense(a, { use, flags: licenseFlags() }).eligible)
    .map((a) => {
      const d = Number(a.duration);
      const fit = !d ? 0.5 : d >= cat.dur[0] * 0.8 && d <= cat.dur[1] * 1.5 ? 1 : 0.2;
      return { a, s: fit - (Number(a.searchRank) || 0) * 0.02 };
    }).sort((x, y) => y.s - x.s).map((x) => x.a);
}

/**
 * Candidatos analisados para uma categoria: busca (acervos + importados), baixa os melhores e
 * soma o que a conta já tem dessa categoria (funciona mesmo com o acervo fora do ar).
 */
async function candidatesFor(ownerId, category, queries, { use, providers, perCategory = 4, fetchFn, errors }) {
  const kind = kindOf(category);
  const found = [];
  for (const q of queries.slice(0, 2)) {
    const r = await searchProviders(ownerId, { query: q, kind, providers, fetchFn });
    found.push(...r.results);
    errors.push(...r.errors.map((e) => ({ ...e, category })));
    if (found.length >= 12) break;
  }
  const uniq = [...new Map(found.map((a) => [`${a.provider}:${a.providerId}`, a])).values()];
  const pick = preferBeforeDownload(uniq, category, use).slice(0, perCategory + 2);
  const got = [];
  for (const a of pick) {
    if (got.length >= perCategory) break;
    try { got.push({ ...(await acquireAsset(ownerId, a, { fetchFn })), searchRank: a.searchRank }); } catch (e) { errors.push({ provider: a.provider, code: e.code || 'unavailable', message: e.message, category }); }
  }
  // o que a conta já tem desta categoria (baixado antes ou importado) também concorre
  const lib = await loadLibrary(ownerId);
  for (const a of Object.values(lib.assets)) {
    if (a.analysis && a.mediaId && a.category === category && !got.some((g) => g.id === a.id)) got.push(a);
  }
  if (got.length) await updateLibrary(ownerId, (doc) => { for (const g of got) if (doc.assets[g.id] && !doc.assets[g.id].category) doc.assets[g.id].category = category; });
  return got;
}

// ─────────────── composição (módulos 2, 4 e 5) ───────────────
export async function runCompose(job, { progress, fetchFn = fetch } = {}) {
  const { analysisId, mode = 'commercial', density = 'normal', rules = {}, overrides = {}, tracks = null, music = {}, ambience = {}, providers = null, mix = {} } = job.input || {};
  const proj = await loadProject(job.ownerId, job.projectId);
  const an = proj.analyses[analysisId];
  if (!an) throw Object.assign(new Error('análise não encontrada; analise o vídeo de novo'), { retryable: false });
  const use = mode === 'personal' ? 'personal' : 'commercial';
  const plan = planSoundDesign({ events: an.events, speech: an.speech, duration: an.metadata.duration, text: an.text || '' }, { rules, density, overrides, tracks, music, ambience });
  progress(0.1);
  const errors = [];
  const need = { dur: an.metadata.duration, cutsPerMin: ((an.counts?.cut || 0) * 60) / Math.max(10, an.metadata.duration) };
  const categories = [...new Set(plan.cues.map((c) => c.category))];
  const ranked = {};
  const steps = categories.length + (plan.music.enabled ? 1 : 0) + plan.ambience.length;
  let done = 0;
  for (const cat of categories) {
    const cands = await candidatesFor(job.ownerId, cat, CATEGORIES[cat].queries, { use, providers, fetchFn, errors });
    ranked[cat] = rankAssets(cands, { category: cat, use, flags: licenseFlags(), need, query: CATEGORIES[cat].queries[0] });
    progress(0.1 + (0.75 * (done += 1)) / Math.max(1, steps));
  }
  let musicPick = null;
  if (plan.music.enabled) {
    const cands = await candidatesFor(job.ownerId, 'music', plan.music.queries, { use, providers, perCategory: 3, fetchFn, errors });
    ranked.music = rankAssets(cands, { category: 'music', use, flags: licenseFlags(), need, query: plan.music.queries[0] });
    musicPick = ranked.music.ranked[0]?.asset || null;
    progress(0.1 + (0.75 * (done += 1)) / Math.max(1, steps));
  }
  const ambPicks = {};
  for (const amb of plan.ambience) {
    const key = `ambience:${amb.mood}`;
    if (!ranked[key]) {
      const cands = await candidatesFor(job.ownerId, 'ambience', amb.queries, { use, providers, perCategory: 2, fetchFn, errors });
      ranked[key] = rankAssets(cands, { category: 'ambience', use, flags: licenseFlags(), need, query: amb.queries[0] });
    }
    ambPicks[amb.id] = ranked[key].ranked[0]?.asset || null;
    progress(0.1 + (0.75 * (done += 1)) / Math.max(1, steps));
  }
  // um som por pedido: gira entre os 3 melhores da categoria (não repete o mesmo em sequência)
  const cuePicks = {};
  const turn = {};
  for (const cue of plan.cues) {
    const list = ranked[cue.category]?.ranked || [];
    if (!list.length) continue;
    const k = (turn[cue.category] = (turn[cue.category] ?? -1) + 1);
    cuePicks[cue.id] = list[k % Math.min(3, list.length)].asset;
  }
  const comp = composeSoundDesign(plan, { cues: cuePicks, music: musicPick, ambience: ambPicks }, { duration: an.metadata.duration, speech: an.speech, mix: { ...DEFAULT_MIX, ...mix } });
  // regerar só algumas trilhas: as outras ficam como estavam
  const prev = proj.timeline;
  const regen = Array.isArray(tracks) && tracks.length && prev ? new Set(tracks) : null;
  const assets = Object.fromEntries([...Object.values(cuePicks), musicPick, ...Object.values(ambPicks)].filter(Boolean).map((a) => [a.id, a]));
  const withMedia = (c) => ({ ...c, mediaId: assets[c.assetId]?.mediaId || prev?.assets?.[c.assetId]?.mediaId || null });
  const clips = regen ? [...prev.clips.filter((c) => !regen.has(c.track)), ...comp.clips.filter((c) => regen.has(c.track)).map(withMedia)] : comp.clips.map(withMedia);
  const keptAssets = regen ? { ...(prev.assets || {}) } : {};
  for (const a of Object.values(assets)) keptAssets[a.id] = assetSummary(a);
  const timeline = {
    id: prev?.id || newId(), version: (prev?.version || 0) + 1, analysisId, mode: use, density: plan.density, createdAt: new Date().toISOString(),
    plan: { cues: plan.cues, music: plan.music, ambience: plan.ambience, dropped: plan.dropped.slice(0, 200) },
    tracks: mergeTracks(prev?.tracks, comp.tracks, regen), clips: clips.sort((a, b) => a.start - b.start),
    assets: keptAssets,
    candidates: Object.fromEntries(Object.entries(ranked).map(([k, r]) => [k, r.ranked.slice(0, 8).map((x) => ({ assetId: x.asset.id, score: x.score, parts: x.parts, issues: x.issues }))])),
    ineligible: Object.fromEntries(Object.entries(ranked).map(([k, r]) => [k, r.ineligible.slice(0, 8).map((x) => ({ title: x.asset.title, provider: x.asset.provider, reasons: x.reasons }))])),
    report: { ...comp.report, providerErrors: dedupeErrors(errors) },
    mix: comp.mix,
  };
  timeline.credits = compositionCredits(Object.values(timeline.assets));
  // os sons que entraram na timeline ficam guardados no cache das candidatas (troca rápida)
  for (const [k, r] of Object.entries(ranked)) for (const x of r.ranked.slice(0, 8)) timeline.assets[x.asset.id] ||= assetSummary(x.asset);
  await updateProject(job.ownerId, job.projectId, (doc) => { doc.timeline = timeline; if (!doc.mixProfile) doc.mixProfile = { id: newId(), ...DEFAULT_MIX, createdAt: new Date().toISOString() }; });
  progress(1);
  return { timelineId: timeline.id, version: timeline.version, clips: timeline.clips.length, tracks: timeline.tracks.map((t) => t.key), warnings: comp.report.warnings, providerErrors: timeline.report.providerErrors };
}

const dedupeErrors = (errs) => [...new Map(errs.map((e) => [`${e.provider}:${e.code}`, e])).values()].slice(0, 12);
function mergeTracks(prev, next, regen) {
  if (!regen || !prev) return next;
  const map = new Map(prev.map((t) => [t.key, t]));
  for (const t of next) if (regen.has(t.key) || !map.has(t.key)) map.set(t.key, map.get(t.key) ? { ...map.get(t.key) } : t);
  return [...map.values()].sort((a, b) => a.order - b.order);
}

/** O que a timeline guarda de cada som (licença, origem, análise resumida) — para a tela e o render. */
export function assetSummary(a) {
  const lic = validateLicense(a, { use: 'commercial', flags: licenseFlags() });
  return {
    id: a.id, provider: a.provider, providerId: a.providerId, kind: a.kind, title: a.title, creator: a.creator, creatorUrl: a.creatorUrl || '', sourceUrl: a.sourceUrl || '',
    license: a.license, licenseLabel: lic.label, commercial: lic.eligible, commercialReasons: lic.reasons, attribution: attributionText(a), mediaId: a.mediaId,
    duration: a.analysis?.duration ?? a.duration, analysis: a.analysis ? { lufs: a.analysis.lufs, truePeak: a.analysis.truePeak, bpm: a.analysis.bpm ?? null, peakAt: a.analysis.peakAt, attackSec: a.analysis.attackSec, sampleRate: a.analysis.sampleRate, centroidHz: a.analysis.centroidHz ?? null } : null,
    ingest: a.ingest || null,
  };
}

// ─────────────── edição da timeline (PATCH) ───────────────
const CLIP_FIELDS = { start: [0, 100000], offset: [0, 100000], duration: [0.03, 3600], gainDb: [-60, 12], fadeIn: [0, 30], fadeOut: [0, 30] };

/**
 * Aplica operações na timeline (com controle de versão para não sobrescrever edição concorrente):
 * { version, ops: [{ op: 'update', id, ...campos } | { op: 'remove', id } | { op: 'replace', id, assetId }
 *                 | { op: 'add', track, assetId, start, ... } | { op: 'track', key, gainDb?, muted?, solo? }] }
 */
export async function patchTimeline(ownerId, projectId, { version, ops = [] } = {}) {
  return updateProject(ownerId, projectId, async (doc) => {
    const tl = doc.timeline;
    if (!tl) throw Object.assign(new Error('ainda não há sound design neste projeto'), { status: 404 });
    if (Number(version) !== tl.version) throw Object.assign(new Error('a timeline mudou em outra aba; recarregue'), { status: 409, version: tl.version });
    const lib = await loadLibrary(ownerId);
    for (const o of (Array.isArray(ops) ? ops : []).slice(0, 300)) {
      if (o?.op === 'track') {
        const t = tl.tracks.find((x) => x.key === o.key);
        if (!t) continue;
        if (Number.isFinite(Number(o.gainDb))) t.gainDb = Math.max(-60, Math.min(12, Number(o.gainDb)));
        if (typeof o.muted === 'boolean') t.muted = o.muted;
        if (typeof o.solo === 'boolean') t.solo = o.solo;
        continue;
      }
      if (o?.op === 'add') {
        const a = lib.assets[o.assetId];
        if (!a?.mediaId || !tl.tracks.some((t) => t.key === o.track) && !['music', 'ambience', 'whoosh', 'impact', 'foley', 'logo'].includes(o.track)) continue;
        if (!tl.tracks.some((t) => t.key === o.track)) tl.tracks.push({ id: `trk_${o.track}`, key: o.track, label: o.track, order: 9, gainDb: 0, muted: false, solo: false });
        const c = { id: `clip_${o.track}_${newId().slice(0, 8)}`, track: o.track, category: a.category || o.track, cueId: null, eventId: null, assetId: a.id, mediaId: a.mediaId, start: 0, offset: 0, duration: Math.min(a.analysis?.duration || 1, 30), gainDb: 0, fadeIn: 0, fadeOut: 0, duck: ['music', 'ambience'].includes(o.track), manual: true };
        applyFields(c, o, a);
        tl.clips.push(c);
        tl.assets[a.id] ||= assetSummary(a);
        continue;
      }
      const c = tl.clips.find((x) => x.id === o?.id);
      if (!c) continue;
      if (o.op === 'remove') tl.clips = tl.clips.filter((x) => x !== c);
      else if (o.op === 'replace') {
        const a = lib.assets[o.assetId];
        if (!a?.mediaId) continue;
        const hit = (c.sync?.eventT ?? c.start) - (Number(a.analysis?.peakAt) || 0);
        Object.assign(c, { assetId: a.id, mediaId: a.mediaId, start: Math.max(0, +hit.toFixed(3)), offset: 0, duration: Math.min(c.duration, a.analysis?.duration || c.duration), replaced: true });
        tl.assets[a.id] ||= assetSummary(a);
      } else if (o.op === 'update') applyFields(c, o, lib.assets[c.assetId]);
    }
    tl.clips.sort((a, b) => a.start - b.start);
    tl.version += 1;
    tl.updatedAt = new Date().toISOString();
    tl.credits = compositionCredits(Object.values(tl.assets).filter((a) => tl.clips.some((c) => c.assetId === a.id)));
    return tl;
  });
}
function applyFields(c, o, asset) {
  for (const [k, [lo, hi]] of Object.entries(CLIP_FIELDS)) if (o[k] != null && Number.isFinite(Number(o[k]))) c[k] = +Math.max(lo, Math.min(hi, Number(o[k]))).toFixed(3);
  if (typeof o.duck === 'boolean') c.duck = o.duck;
  const fileDur = Number(asset?.analysis?.duration) || Infinity;
  if (c.offset + c.duration > fileDur + 0.01) c.duration = +Math.max(0.03, fileDur - c.offset).toFixed(3);
  c.fadeIn = Math.min(c.fadeIn, c.duration / 2);
  c.fadeOut = Math.min(c.fadeOut, c.duration / 2);
}

/** Clipe → camada de áudio do editor (o mesmo formato das mídias da timeline). */
export function clipToLayer(c, track = {}) {
  return {
    kind: 'audio', mediaId: c.mediaId, start: c.start, offset: c.offset, duration: c.duration,
    volume: +Math.min(2, dbToGain((c.gainDb || 0) + (track.gainDb || 0))).toFixed(4), fadeIn: c.fadeIn || 0, fadeOut: c.fadeOut || 0,
    duck: c.duck !== false, sd: { clipId: c.id, track: c.track, assetId: c.assetId, category: c.category },
  };
}

/** Licença de um asset da conta (rota GET /sound-design/assets/:id/license). */
export async function assetLicense(ownerId, assetId) {
  const lib = await loadLibrary(ownerId);
  const a = lib.assets[assetId];
  if (!a) return null;
  return {
    asset: { id: a.id, title: a.title, creator: a.creator, provider: a.provider, origin: a.origin, sourceUrl: a.sourceUrl, creatorUrl: a.creatorUrl },
    license: a.license, attribution: attributionText(a),
    commercial: validateLicense(a, { use: 'commercial', flags: licenseFlags() }),
    personal: validateLicense(a, { use: 'personal', flags: licenseFlags() }),
    sha256: a.sha256 || null, ingest: a.ingest || null,
  };
}

/** Importação autorizada (Pixabay/Mixkit): arquivo enviado pela pessoa + página de origem. */
export async function ingestAsset(ownerId, record, file) {
  const analysis = await analyzeAudio(file, { kind: record.kind });
  if (!(analysis.duration > 0.02)) throw Object.assign(new Error('o arquivo não tem áudio legível'), { status: 400 });
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const dir = path.join(cacheDir(), record.provider);
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, `${sha256.slice(0, 20)}${path.extname(file) || '.mp3'}`);
  if (!fs.existsSync(dest)) fs.copyFileSync(file, dest);
  const mediaId = `snd${sha256.slice(0, 13)}`;
  if (!resolveMedia(mediaId)) registerMedia({ id: mediaId, filePath: dest, kind: 'audio', originalname: `${record.title}${path.extname(dest)}`, durationSec: analysis.duration, ownerId });
  return updateLibrary(ownerId, (doc) => upsertAsset(doc, { ...record, providerId: `${record.provider}-${sha256.slice(0, 16)}`, duration: analysis.duration, file: dest, sha256, mediaId, analysis, category: record.category || null }));
}

export { log };
