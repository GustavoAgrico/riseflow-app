// API do Sound Design (módulo 7), nas mesmas convenções do resto: /api, requireAuth, dono por
// conta (o projeto é o sourceId do vídeo — job da transcrição — ou uma mídia de vídeo da conta).
//   GET   /sound-design/status                    provedores, bibliotecas Python, motor
//   POST  /sound-design/analyze                   { projectId, mediaId?, segments?, editorEvents?, ocr? } → job
//   GET   /sound-design/jobs/:id                  estado do job (só do dono)
//   GET   /sound-design/analysis/:id              relatório (cenas, eventos, fala, áudio original)
//   POST  /sound-design/search                    { query, kind, providers?, page?, use? }
//   POST  /sound-design/compose                   { projectId, analysisId, mode, density, rules, overrides, tracks, music, ambience } → job
//   GET   /sound-design/projects/:id/timeline     timeline + as camadas prontas para o editor
//   PATCH /sound-design/projects/:id/timeline     { version, ops }
//   POST  /sound-design/render                    { projectId, mode } → job (mix, stems, vídeo final)
//   GET   /sound-design/assets/:id/license        licença, crédito e elegibilidade
//   POST  /sound-design/ingest                    importação autorizada (Pixabay/Mixkit): arquivo + página de origem
//   GET   /sound-design/renders/:projectId/:renderId/:file   baixar o resultado
import { Router } from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import multer from 'multer';
import { config } from '../config.js';
import { queue } from '../queue.js';
import { requireAuth, requireVerified } from './auth.js';
import { resolveMedia } from '../mediaStore.js';
import { soundJobs, publicJob } from '../sound/jobs.js';
import { runAnalyze, runCompose, searchProviders, patchTimeline, clipToLayer, assetLicense, ingestAsset, licenseFlags, acquireAsset, assetSummary } from '../sound/engine.js';
import { renderSoundDesign, checkLicenses } from '../sound/render.js';
import { loadProject, loadLibrary, updateProject, validProject, newId } from '../sound/store.js';
import { providerStatus, PROVIDERS } from '../sound/providers/index.js';
import { ingestRecord } from '../sound/providers/ingested.js';
import { workerLibs } from '../sound/analyze.js';
import { compositionCredits } from '../../../shared/soundLicense.js';
import { makeLogger } from '../logger.js';

const log = makeLogger('sound-api');
export const soundRouter = Router();
const owner = (req) => String(req.user?.id || 'local');
const upload = multer({ dest: path.join(os.tmpdir(), 'rf-sound-ingest'), limits: { fileSize: 40 * 1024 * 1024, files: 1 } });
const fail = (res, err, def = 'erro no sound design') => res.status(err?.status || (err?.code === 'auth' ? 502 : err?.code === 'rate_limit' ? 429 : 500)).json({ error: err?.message || def, ...(err?.code ? { code: err.code } : {}), ...(err?.retryAfter ? { retryAfter: err.retryAfter } : {}) });

/**
 * O vídeo do projeto, só se for da conta: o job de origem (sourceId) ou uma mídia de vídeo.
 * → { file, segments, ref } | null
 */
export function resolveSource(req, projectId, mediaId = null) {
  if (mediaId) {
    const m = resolveMedia(String(mediaId));
    if (!m || m.kind !== 'video' || (m.ownerId && m.ownerId !== req.user?.id) || !fs.existsSync(m.path)) return null;
    return { file: m.path, segments: [], ref: { type: 'media', id: m.id } };
  }
  const job = queue.get(String(projectId));
  if (!job || (job.ownerId && job.ownerId !== req.user?.id) || !job.inputPath || !fs.existsSync(job.inputPath)) return null;
  const segments = job.report?.editorTranscript?.segments || job.report?.transcript?.segments || [];
  return { file: job.inputPath, segments, ref: { type: 'job', id: job.id } };
}

/** Segmentos da transcrição vindos do editor (só o necessário para fala/silêncio). */
const cleanSegments = (raw) => (Array.isArray(raw) ? raw.slice(0, 4000) : []).map((s) => ({
  start: Number(s?.start) || 0, end: Number(s?.end) || 0, text: String(s?.text || '').slice(0, 400),
  words: (Array.isArray(s?.words) ? s.words.slice(0, 200) : []).filter((w) => Number.isFinite(Number(w?.start))).map((w) => ({ word: String(w.word || '').slice(0, 40), start: Number(w.start), end: Number(w.end) || Number(w.start), ...(w.hidden ? { hidden: true } : {}) })),
}));

soundRouter.get('/sound-design/status', requireAuth, async (_req, res) => {
  const py = await workerLibs();
  res.json({ providers: providerStatus(), python: py.python ? { version: py.version, libs: py.libs } : null, engine: py.libs?.opencv ? 'opencv' : 'ffmpeg', licenseFlags: licenseFlags() });
});

soundRouter.post('/sound-design/analyze', requireAuth, requireVerified, async (req, res) => {
  try {
    const projectId = String(req.body?.projectId || '');
    if (!validProject(projectId)) return res.status(400).json({ error: 'projeto inválido' });
    const src = resolveSource(req, projectId, req.body?.mediaId);
    if (!src) return res.status(404).json({ error: 'vídeo do projeto não encontrado (ou expirou); reabra o projeto' });
    const segments = Array.isArray(req.body?.segments) && req.body.segments.length ? cleanSegments(req.body.segments) : src.segments;
    const job = await soundJobs.enqueue({ ownerId: owner(req), projectId, kind: 'analyze', input: { file: src.file, sourceRef: src.ref, segments, editor: Array.isArray(req.body?.editorEvents) ? req.body.editorEvents.slice(0, 400) : [], ocr: req.body?.ocr === true } });
    res.status(202).json({ job });
  } catch (err) { fail(res, err); }
});

soundRouter.get('/sound-design/jobs/:id', requireAuth, async (req, res) => {
  const job = await soundJobs.get(String(req.params.id), owner(req));
  if (!job) return res.status(404).json({ error: 'job não encontrado' });
  res.json({ job });
});

soundRouter.get('/sound-design/analysis/:id', requireAuth, async (req, res) => {
  try {
    const projectId = String(req.query.projectId || '');
    const proj = validProject(projectId) ? await loadProject(owner(req), projectId) : null;
    const an = proj?.analyses?.[String(req.params.id)];
    if (!an) return res.status(404).json({ error: 'análise não encontrada' });
    res.json({ analysis: an });
  } catch (err) { fail(res, err); }
});

soundRouter.post('/sound-design/search', requireAuth, async (req, res) => {
  try {
    const query = String(req.body?.query || '').trim().slice(0, 100);
    if (!query) return res.status(400).json({ error: 'digite o que procurar' });
    const kind = ['sfx', 'music', 'ambience'].includes(req.body?.kind) ? req.body.kind : 'sfx';
    const providers = Array.isArray(req.body?.providers) ? req.body.providers.filter((p) => PROVIDERS[p]) : null;
    const { results, errors } = await searchProviders(owner(req), { query, kind, providers, page: Number(req.body?.page) || 1 });
    const use = req.body?.use === 'personal' ? 'personal' : 'commercial';
    const { validateLicense } = await import('../../../shared/soundLicense.js');
    res.json({
      results: results.slice(0, 60).map((a) => ({ ...a, file: undefined, licenseCheck: validateLicense(a, { use, flags: licenseFlags() }) })),
      errors,
    });
  } catch (err) { fail(res, err); }
});

soundRouter.post('/sound-design/compose', requireAuth, requireVerified, async (req, res) => {
  try {
    const projectId = String(req.body?.projectId || '');
    if (!validProject(projectId)) return res.status(400).json({ error: 'projeto inválido' });
    const proj = await loadProject(owner(req), projectId);
    const analysisId = String(req.body?.analysisId || Object.values(proj.analyses).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0]?.id || '');
    if (!proj.analyses[analysisId]) return res.status(404).json({ error: 'analise o vídeo primeiro' });
    const b = req.body || {};
    const input = {
      analysisId, mode: b.mode === 'personal' ? 'personal' : 'commercial', density: ['sutil', 'normal', 'intenso'].includes(b.density) ? b.density : 'normal',
      rules: b.rules && typeof b.rules === 'object' ? b.rules : {}, overrides: b.overrides && typeof b.overrides === 'object' ? b.overrides : {},
      tracks: Array.isArray(b.tracks) ? b.tracks.filter((t) => ['music', 'ambience', 'whoosh', 'impact', 'foley', 'logo'].includes(t)) : null,
      music: { enabled: b.music?.enabled !== false, ...(typeof b.music?.mood === 'string' ? { mood: b.music.mood.slice(0, 20) } : {}) },
      ambience: { enabled: b.ambience?.enabled !== false },
      providers: Array.isArray(b.providers) ? b.providers.filter((p) => PROVIDERS[p]) : null,
    };
    const job = await soundJobs.enqueue({ ownerId: owner(req), projectId, kind: 'compose', input });
    res.status(202).json({ job });
  } catch (err) { fail(res, err); }
});

/** Timeline + camadas prontas para o editor (uma por clipe). */
async function timelinePayload(ownerId, projectId) {
  const proj = await loadProject(ownerId, projectId);
  const tl = proj.timeline;
  if (!tl) return null;
  const tracks = Object.fromEntries(tl.tracks.map((t) => [t.key, t]));
  const layers = tl.clips.filter((c) => c.mediaId && !tracks[c.track]?.muted).map((c) => ({ ...clipToLayer(c, tracks[c.track]), filename: `${tl.assets[c.assetId]?.title || 'som'} (${c.track})`, credit: tl.assets[c.assetId]?.attribution || undefined }));
  return { timeline: tl, layers, mixProfile: proj.mixProfile };
}

soundRouter.get('/sound-design/projects/:id/timeline', requireAuth, async (req, res) => {
  try {
    if (!validProject(req.params.id)) return res.status(400).json({ error: 'projeto inválido' });
    const out = await timelinePayload(owner(req), req.params.id);
    if (!out) return res.status(404).json({ error: 'ainda não há sound design neste projeto' });
    res.json(out);
  } catch (err) { fail(res, err); }
});

soundRouter.patch('/sound-design/projects/:id/timeline', requireAuth, async (req, res) => {
  try {
    if (!validProject(req.params.id)) return res.status(400).json({ error: 'projeto inválido' });
    await patchTimeline(owner(req), req.params.id, req.body || {});
    res.json(await timelinePayload(owner(req), req.params.id));
  } catch (err) {
    if (err.status === 409) return res.status(409).json({ error: err.message, version: err.version });
    fail(res, err);
  }
});

soundRouter.post('/sound-design/render', requireAuth, requireVerified, async (req, res) => {
  try {
    const projectId = String(req.body?.projectId || '');
    if (!validProject(projectId)) return res.status(400).json({ error: 'projeto inválido' });
    const src = resolveSource(req, projectId, req.body?.mediaId);
    if (!src) return res.status(404).json({ error: 'vídeo do projeto não encontrado (ou expirou)' });
    const proj = await loadProject(owner(req), projectId);
    if (!proj.timeline) return res.status(404).json({ error: 'gere o sound design primeiro' });
    const use = req.body?.mode === 'personal' ? 'personal' : 'commercial';
    // licença antes de enfileirar: exportação comercial com som não liberado não sai
    const lib = await loadLibrary(owner(req));
    const chk = checkLicenses(proj.timeline.clips, lib.assets, { use, flags: licenseFlags() });
    if (!chk.ok) return res.status(422).json({ error: use === 'commercial' ? 'há sons sem licença para uso comercial — troque ou remova antes de exportar' : 'há sons sem licença para este uso', problems: chk.problems });
    const job = await soundJobs.enqueue({ ownerId: owner(req), projectId, kind: 'render', input: { file: src.file, use, version: proj.timeline.version } });
    res.status(202).json({ job });
  } catch (err) { fail(res, err); }
});

// POST /sound-design/assets/acquire { provider, providerId, kind, category } → baixa (uma vez),
// analisa e põe na biblioteca da conta (para trocar um som ou acrescentar à mão)
soundRouter.post('/sound-design/assets/acquire', requireAuth, requireVerified, async (req, res) => {
  try {
    const provider = String(req.body?.provider || '');
    if (!['openverse', 'freesound'].includes(provider)) return res.status(400).json({ error: 'só sons do Openverse ou do Freesound são baixados; os do Pixabay/Mixkit são importados' });
    const kind = ['sfx', 'music', 'ambience'].includes(req.body?.kind) ? req.body.kind : 'sfx';
    const a = await acquireAsset(owner(req), { provider, providerId: String(req.body?.providerId || '').slice(0, 64), kind });
    const category = typeof req.body?.category === 'string' ? req.body.category.slice(0, 20) : null;
    res.status(201).json({ asset: assetSummary(a), ...(category ? { category } : {}) });
  } catch (err) { fail(res, err, 'não deu para trazer esse som'); }
});

// PATCH /sound-design/projects/:id/mix { musicDuck, masterLufs } → perfil de mixagem do projeto
soundRouter.patch('/sound-design/projects/:id/mix', requireAuth, async (req, res) => {
  try {
    if (!validProject(req.params.id)) return res.status(400).json({ error: 'projeto inválido' });
    const out = await updateProject(owner(req), req.params.id, (doc) => {
      doc.mixProfile = { id: doc.mixProfile?.id || newId(), ...(doc.mixProfile || {}), updatedAt: new Date().toISOString() };
      if (['off', 'suave', 'medio', 'forte'].includes(req.body?.musicDuck)) doc.mixProfile.musicDuck = req.body.musicDuck;
      if (Number.isFinite(Number(req.body?.masterLufs))) doc.mixProfile.masterLufs = Math.max(-24, Math.min(-9, Number(req.body.masterLufs)));
      return doc.mixProfile;
    });
    res.json({ mixProfile: out });
  } catch (err) { fail(res, err); }
});

soundRouter.get('/sound-design/assets/:id/license', requireAuth, async (req, res) => {
  const out = await assetLicense(owner(req), String(req.params.id));
  if (!out) return res.status(404).json({ error: 'som não encontrado na sua biblioteca' });
  res.json(out);
});

soundRouter.post('/sound-design/ingest', requireAuth, requireVerified, upload.single('file'), async (req, res) => {
  const tmp = req.file?.path;
  try {
    if (!tmp) return res.status(400).json({ error: 'envie o arquivo de áudio' });
    const rec = ingestRecord({ provider: req.body?.provider, sourceUrl: req.body?.sourceUrl, title: req.body?.title || req.file.originalname, creator: req.body?.creator, kind: req.body?.kind, confirmed: req.body?.confirmed === 'true' || req.body?.confirmed === true, tags: req.body?.tags || '' });
    const ext = path.extname(req.file.originalname || '').toLowerCase();
    if (!['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac'].includes(ext)) return res.status(400).json({ error: 'formato de áudio não aceito (mp3, wav, ogg, m4a, aac, flac)' });
    const named = `${tmp}${ext}`;
    fs.renameSync(tmp, named);
    const a = await ingestAsset(owner(req), { ...rec, category: typeof req.body?.category === 'string' ? req.body.category.slice(0, 20) : null }, named);
    fs.rmSync(named, { force: true });
    res.status(201).json({ asset: { ...a, file: undefined } });
  } catch (err) {
    if (tmp) fs.rmSync(tmp, { force: true });
    res.status(err.code === 'config' ? 400 : err.status || 500).json({ error: err.message });
  }
});

const RENDER_FILE = /^(mix\.wav|final\.mp4|manifest\.json|stems\/(voice|music|ambience|whoosh|impact|foley|logo)\.wav)$/;
soundRouter.get('/sound-design/renders/:projectId/:renderId/*', requireAuth, async (req, res) => {
  const name = String(req.params[0] || '');
  if (!validProject(req.params.projectId) || !/^[0-9a-f-]{36}$/.test(req.params.renderId) || !RENDER_FILE.test(name)) return res.status(404).end();
  const proj = await loadProject(owner(req), req.params.projectId);
  const r = proj.renders.find((x) => x.id === req.params.renderId);
  if (!r) return res.status(404).end();
  const file = path.join(r.dir, name);
  if (!file.startsWith(r.dir) || !fs.existsSync(file)) return res.status(404).end();
  res.download(file, `sound-design-${name.replace('/', '-')}`);
});

// ─────────────── executores dos jobs ───────────────
soundJobs.handle('analyze', runAnalyze);
soundJobs.handle('compose', (job, ctx) => runCompose(job, ctx));
soundJobs.handle('render', async (job, { progress }) => {
  const proj = await loadProject(job.ownerId, job.projectId);
  const tl = proj.timeline;
  if (!tl) throw Object.assign(new Error('sem timeline'), { retryable: false });
  if (!job.input?.file || !fs.existsSync(job.input.file)) throw Object.assign(new Error('o vídeo de origem não está mais no servidor'), { retryable: false });
  const lib = await loadLibrary(job.ownerId);
  const chk = checkLicenses(tl.clips, lib.assets, { use: job.input.use, flags: licenseFlags() });
  if (!chk.ok) throw Object.assign(new Error('licença não permite esta exportação'), { retryable: false, details: chk.problems });
  const id = newId();
  const dir = path.join(config.paths.outputs, 'sound-design', job.projectId.replace(/[^\w-]/g, '_'), id);
  const clips = tl.clips.map((c) => ({ ...c, file: lib.assets[c.assetId]?.file || null }));
  const tracks = tl.tracks.some((t) => t.key === 'voice') ? tl.tracks : [{ key: 'voice', gainDb: 0, muted: false }, ...tl.tracks];
  const out = await renderSoundDesign({ source: job.input.file, clips, tracks, duration: proj.analyses[tl.analysisId]?.metadata?.duration, outDir: dir, mix: { ...tl.mix, ...(proj.mixProfile || {}) }, onProgress: progress });
  const used = [...new Set(tl.clips.map((c) => c.assetId))].map((aid) => lib.assets[aid]).filter(Boolean);
  const manifest = {
    renderId: id, projectId: job.projectId, timelineVersion: tl.version, use: job.input.use, createdAt: new Date().toISOString(), lufs: out.lufs,
    clips: tl.clips.map(({ id: cid, track, start, offset, duration, gainDb, fadeIn, fadeOut, assetId }) => ({ id: cid, track, start, offset, duration, gainDb, fadeIn, fadeOut, assetId })),
    assets: used.map((a) => ({ id: a.id, title: a.title, creator: a.creator, provider: a.provider, origin: a.origin, sourceUrl: a.sourceUrl, license: a.license, sha256: a.sha256 })),
    credits: compositionCredits(used),
  };
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  await updateProject(job.ownerId, job.projectId, (doc) => { doc.renders.push({ id, dir, createdAt: manifest.createdAt, use: job.input.use, lufs: out.lufs, timelineVersion: tl.version, stems: Object.keys(out.stems) }); });
  const base = `/api/sound-design/renders/${job.projectId}/${id}`;
  return { renderId: id, files: { video: `${base}/final.mp4`, mix: `${base}/mix.wav`, manifest: `${base}/manifest.json`, stems: Object.fromEntries(Object.keys(out.stems).map((k) => [k, `${base}/stems/${k}.wav`])) }, lufs: out.lufs, credits: manifest.credits };
});

/** Ao subir o servidor: retoma os jobs que ficaram no meio. */
export function startSoundDesign() {
  soundJobs.recover().catch((e) => log.warn(`retomar jobs: ${e.message}`));
}
export { publicJob };
