// Sound Design — armazenamento no MESMO esquema do resto do Riseframe (data/*.json por usuário,
// com cópia no Storage do Supabase; nada de banco à parte). As "tabelas" do documento viram
// coleções com UUID, datas, dono e referências:
//   data/sound-design/<usuário>/library.json   → sound_assets (+ sound_asset_licenses dentro de
//                                                cada asset) e sound_search_logs
//   data/sound-design/<usuário>/<projeto>.json → sound_projects (cabeçalho), sound_analysis_jobs,
//                                                sound_scenes + sound_visual_events (por análise),
//                                                sound_timeline_tracks/clips, sound_mix_profiles,
//                                                sound_render_jobs
// O projeto é o mesmo id dos projetos do editor (o sourceId do vídeo). Gravação atômica
// (arquivo .tmp + rename) e uma fila por arquivo para não perder escrita concorrente.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { cloudPutObject, cloudGetObject } from '../cloudSync.js';
import { makeLogger } from '../logger.js';

const log = makeLogger('sound-store');
const SAFE = /^[A-Za-z0-9_-]{4,64}$/;
const safeUser = (u) => String(u || 'local').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80);
export const validProject = (id) => typeof id === 'string' && SAFE.test(id);
export const newId = () => crypto.randomUUID();
const now = () => new Date().toISOString();

const root = () => path.join(config.paths.data, 'sound-design');
const userDir = (u) => path.join(root(), safeUser(u));
const libFile = (u) => path.join(userDir(u), 'library.json');
const projFile = (u, p) => path.join(userDir(u), `${p}.json`);
const cloudName = (u, name) => `sound-design/${safeUser(u)}/${name}`;
const MAX_LOGS = 500;
const MAX_BYTES = 8 * 1024 * 1024;

const chains = new Map();
/** Uma alteração por arquivo de cada vez (ler → mudar → gravar). */
function serial(file, fn) {
  const next = (chains.get(file) || Promise.resolve()).then(fn, fn);
  chains.set(file, next.catch(() => {}));
  return next;
}

async function readJson(file, cloudKey, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* não está no disco */ }
  const buf = await cloudGetObject(cloudKey).catch(() => null);
  if (buf) {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, buf);
      return JSON.parse(buf.toString('utf8'));
    } catch { /* cópia ruim na nuvem */ }
  }
  return fallback();
}

function writeJson(file, cloudKey, doc) {
  const buf = Buffer.from(JSON.stringify(doc));
  if (buf.length > MAX_BYTES) throw Object.assign(new Error('dados do sound design grandes demais'), { status: 413 });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, buf);
  fs.renameSync(`${file}.tmp`, file);
  cloudPutObject(cloudKey, buf).catch((e) => log.warn(`não subiu ${cloudKey}: ${e.message}`));
}

// ─────────────── biblioteca da conta (assets + licenças + buscas) ───────────────
const emptyLib = (u) => ({ ownerId: String(u), createdAt: now(), updatedAt: now(), assets: {}, searchLogs: [] });

export async function loadLibrary(userId) {
  return readJson(libFile(userId), cloudName(userId, 'library.json'), () => emptyLib(userId));
}
/** Altera a biblioteca (fn recebe o documento e pode mudar). → o que fn devolver */
export function updateLibrary(userId, fn) {
  const file = libFile(userId);
  return serial(file, async () => {
    const doc = await loadLibrary(userId);
    const out = await fn(doc);
    doc.updatedAt = now();
    if (doc.searchLogs.length > MAX_LOGS) doc.searchLogs = doc.searchLogs.slice(-MAX_LOGS);
    writeJson(file, cloudName(userId, 'library.json'), doc);
    return out;
  });
}
/** Acha um asset da conta pelo (provedor, id no provedor) ou cria. A licença vai junto. */
export function upsertAsset(doc, asset) {
  const found = Object.values(doc.assets).find((a) => a.provider === asset.provider && a.providerId === asset.providerId);
  if (found) {
    Object.assign(found, { ...asset, id: found.id, createdAt: found.createdAt, updatedAt: now(), license: { ...found.license, ...asset.license } });
    return found;
  }
  const rec = { ...asset, id: newId(), ownerId: doc.ownerId, createdAt: now(), updatedAt: now() };
  doc.assets[rec.id] = rec;
  return rec;
}
export const logSearch = (doc, entry) => doc.searchLogs.push({ id: newId(), at: now(), ...entry });

// ─────────────── projeto de sound design (jobs, análises, timeline, mix, renders) ───────────────
const emptyProject = (u, p) => ({
  id: newId(), projectId: p, ownerId: String(u), createdAt: now(), updatedAt: now(),
  jobs: [], analyses: {}, timeline: null, mixProfile: null, renders: [],
});
export async function loadProject(userId, projectId) {
  if (!validProject(projectId)) throw Object.assign(new Error('projeto inválido'), { status: 400 });
  return readJson(projFile(userId, projectId), cloudName(userId, `${projectId}.json`), () => emptyProject(userId, projectId));
}
export function updateProject(userId, projectId, fn) {
  if (!validProject(projectId)) return Promise.reject(Object.assign(new Error('projeto inválido'), { status: 400 }));
  const file = projFile(userId, projectId);
  return serial(file, async () => {
    const doc = await loadProject(userId, projectId);
    const out = await fn(doc);
    doc.updatedAt = now();
    // só as 5 análises e os 30 jobs/renders mais recentes (o resto não serve mais)
    const keepA = Object.values(doc.analyses).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 5).map((a) => a.id);
    doc.analyses = Object.fromEntries(keepA.map((id) => [id, doc.analyses[id]]));
    doc.jobs = doc.jobs.slice(-30);
    doc.renders = doc.renders.slice(-30);
    writeJson(file, cloudName(userId, `${projectId}.json`), doc);
    return out;
  });
}

/** Todos os projetos de sound design no disco (para retomar jobs ao reiniciar). */
export function allProjectFiles() {
  const out = [];
  let users = [];
  try { users = fs.readdirSync(root()); } catch { return out; }
  for (const u of users) {
    let files = [];
    try { files = fs.readdirSync(path.join(root(), u)); } catch { continue; }
    for (const f of files) if (f.endsWith('.json') && f !== 'library.json') out.push({ userDir: u, projectId: f.slice(0, -5), file: path.join(root(), u, f) });
  }
  return out;
}
