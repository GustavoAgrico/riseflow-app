import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';
import { cloudSave, onCloudReload } from './cloudSync.js';
import { cleanAnimClip, cleanMotionAnim, cleanLibName, cleanTags, LIB_MAX_ANIMS, LIB_MAX_MOTIONS } from '../../shared/motionLibrary.js';

/**
 * Biblioteca da EQUIPE: animações e movimentos compartilhados entre várias contas. Quem cria
 * recebe um código de convite; quem entra com o código vê, usa e adiciona. Cada pessoa está
 * em uma equipe por vez. Apaga um item quem o adicionou ou quem criou a equipe.
 * data/teamlibs.json = { teams: { [id]: { id, name, code, owner, members: [{ id, name }],
 *   anims: [{ id, name, clip, by, byName, at }], motions: [...], updatedAt } } }
 */
const FILE = path.join(config.paths.data, 'teamlibs.json');
const MAX_MEMBERS = 50;
const MAX_BYTES = 1024 * 1024;
let db = null;
onCloudReload('teamlibs.json', () => { db = null; });

function load() {
  if (db) return db;
  try {
    db = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (!db || typeof db !== 'object' || !db.teams || typeof db.teams !== 'object') db = { teams: {} };
  } catch {
    db = { teams: {} };
  }
  return db;
}
function persist() {
  fs.mkdirSync(config.paths.data, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(db), { mode: 0o600 });
  cloudSave('teamlibs.json');
}
const err = (status, message) => Object.assign(new Error(message), { status });
// código de convite: 10 letras/números sem os que confundem (0/O, 1/I/L), mostrado como XXXXX-XXXXX
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newCode() {
  const b = crypto.randomBytes(10);
  return Array.from(b, (x) => ALPHA[x % ALPHA.length]).join('');
}
const normCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const firstName = (n) => cleanLibName(n).split(' ')[0] || 'Alguém';

function teamOf(userId) {
  return Object.values(load().teams).find((t) => t.members.some((m) => m.id === userId)) || null;
}

/** O que a pessoa vê: a equipe (com o código para convidar) e os itens, marcando os que ela pode apagar. */
export function getTeamLibrary(userId) {
  const t = teamOf(userId);
  if (!t) return { team: null, anims: [], motions: [], updatedAt: 0 };
  // mine = pode apagar/etiquetar (quem adicionou ou quem criou a equipe); byMe = foi esta pessoa
  const mark = (x) => ({ id: x.id, name: x.name, ...(x.clip ? { clip: x.clip } : { anim: x.anim }), ...(x.tags?.length ? { tags: x.tags } : {}), byName: x.byName, at: x.at, mine: x.by === userId || t.owner === userId, byMe: x.by === userId });
  return {
    team: { id: t.id, name: t.name, code: `${t.code.slice(0, 5)}-${t.code.slice(5)}`, members: t.members.length, memberNames: t.members.map((m) => m.name), isOwner: t.owner === userId },
    anims: t.anims.map(mark),
    motions: t.motions.map(mark),
    updatedAt: t.updatedAt,
  };
}

function leaveCurrent(userId) {
  const t = teamOf(userId);
  if (!t) return;
  t.members = t.members.filter((m) => m.id !== userId);
  if (!t.members.length) delete load().teams[t.id];
  else if (t.owner === userId) t.owner = t.members[0].id; // passa para quem entrou primeiro
}

/** Cria uma equipe (sai da atual, se estava em uma). */
export function createTeam(user, name) {
  const nm = cleanLibName(name);
  if (!nm) throw err(400, 'dê um nome para a equipe');
  load();
  leaveCurrent(user.id);
  const id = `tm${crypto.randomBytes(6).toString('hex')}`;
  db.teams[id] = { id, name: nm, code: newCode(), owner: user.id, members: [{ id: user.id, name: firstName(user.name || user.email) }], anims: [], motions: [], updatedAt: Date.now() };
  persist();
  return getTeamLibrary(user.id);
}

/** Entra numa equipe pelo código (sai da atual). */
export function joinTeam(user, code) {
  const c = normCode(code);
  const t = c.length === 10 ? Object.values(load().teams).find((x) => x.code === c) : null;
  if (!t) throw err(404, 'código de equipe não encontrado — confira com quem convidou');
  if (t.members.some((m) => m.id === user.id)) return getTeamLibrary(user.id);
  if (t.members.length >= MAX_MEMBERS) throw err(400, `a equipe já tem ${MAX_MEMBERS} pessoas`);
  leaveCurrent(user.id);
  t.members.push({ id: user.id, name: firstName(user.name || user.email) });
  persist();
  return getTeamLibrary(user.id);
}

export function leaveTeam(userId) {
  load();
  leaveCurrent(userId);
  persist();
  return getTeamLibrary(userId);
}

/** Código novo (só quem criou): o antigo para de funcionar. */
export function resetTeamCode(userId) {
  const t = teamOf(userId);
  if (!t) throw err(404, 'você não está em uma equipe');
  if (t.owner !== userId) throw err(403, 'só quem criou a equipe troca o código');
  t.code = newCode();
  persist();
  return getTeamLibrary(userId);
}

/** Adiciona uma animação ('anim') ou um movimento ('motion') à biblioteca da equipe. */
export function addTeamItem(user, kind, raw) {
  const t = teamOf(user.id);
  if (!t) throw err(404, 'você não está em uma equipe');
  const name = cleanLibName(raw?.name);
  if (!name) throw err(400, 'o item precisa de um nome');
  const isAnim = kind === 'anim';
  const v = isAnim ? cleanAnimClip(raw?.clip) : cleanMotionAnim(raw?.anim);
  if (!v) throw err(400, 'nada para compartilhar (sem animação válida)');
  const list = isAnim ? t.anims : t.motions;
  const body = isAnim ? { clip: { ...v, label: name } } : { anim: v };
  const sig = JSON.stringify({ name, ...body });
  if (list.some((x) => JSON.stringify({ name: x.name, ...(isAnim ? { clip: x.clip } : { anim: x.anim }) }) === sig)) return getTeamLibrary(user.id); // já está lá igual
  if (list.length >= (isAnim ? LIB_MAX_ANIMS : LIB_MAX_MOTIONS)) throw err(400, 'a biblioteca da equipe está cheia — apague algum item');
  const now = Date.now();
  const tags = cleanTags(raw?.tags);
  list.unshift({ id: `${isAnim ? 'ta' : 'tv'}${now}${crypto.randomBytes(2).toString('hex')}`, name, ...body, ...(tags.length ? { tags } : {}), by: user.id, byName: firstName(user.name || user.email), at: now });
  if (JSON.stringify(t).length > MAX_BYTES) { list.shift(); throw err(400, 'a biblioteca da equipe ficou grande demais — apague algum item'); }
  t.updatedAt = now;
  persist();
  return getTeamLibrary(user.id);
}

/** Troca as etiquetas de um item (quem adicionou ou quem criou a equipe). */
export function setTeamItemTags(userId, itemId, raw) {
  const t = teamOf(userId);
  if (!t) throw err(404, 'você não está em uma equipe');
  const it = [...t.anims, ...t.motions].find((x) => x.id === itemId);
  if (!it) throw err(404, 'item não encontrado');
  if (it.by !== userId && t.owner !== userId) throw err(403, 'só quem adicionou (ou quem criou a equipe) muda as etiquetas');
  const tags = cleanTags(raw);
  if (tags.length) it.tags = tags; else delete it.tags;
  persist(); // etiqueta não conta como novidade (updatedAt fica)
  return getTeamLibrary(userId);
}

/** Apaga um item (quem adicionou ou quem criou a equipe). */
export function removeTeamItem(userId, itemId) {
  const t = teamOf(userId);
  if (!t) throw err(404, 'você não está em uma equipe');
  for (const key of ['anims', 'motions']) {
    const it = t[key].find((x) => x.id === itemId);
    if (!it) continue;
    if (it.by !== userId && t.owner !== userId) throw err(403, 'só quem adicionou (ou quem criou a equipe) pode apagar');
    t[key] = t[key].filter((x) => x.id !== itemId);
    t.updatedAt = Date.now();
    persist();
    return getTeamLibrary(userId);
  }
  throw err(404, 'item não encontrado');
}
