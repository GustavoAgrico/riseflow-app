import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { cloudSave, onCloudReload } from './cloudSync.js';
import { cleanMotionLibrary } from '../../shared/motionLibrary.js';

/**
 * "Minhas animações" e "Meus movimentos" na conta (para usar em qualquer computador).
 * data/motionlib.json = { [userId]: { anims, motions, updatedAt } } — limpos com as mesmas
 * contas do navegador (shared/motionLibrary.js) e copiados na nuvem como as contas.
 */
const FILE = path.join(config.paths.data, 'motionlib.json');
const MAX_BYTES = 600 * 1024;
let all = null;
onCloudReload('motionlib.json', () => { all = null; });

function load() {
  if (all) return all;
  try {
    all = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (!all || typeof all !== 'object' || Array.isArray(all)) all = {};
  } catch {
    all = {};
  }
  return all;
}
function persist() {
  fs.mkdirSync(config.paths.data, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(all), { mode: 0o600 });
  cloudSave('motionlib.json');
}

/** A biblioteca do usuário ({ anims, motions, updatedAt }; updatedAt 0 = nunca gravou). */
export function getMotionLibrary(userId) {
  const v = load()[userId];
  return v ? { anims: v.anims || [], motions: v.motions || [], pins: v.pins || {}, updatedAt: Number(v.updatedAt) || 0 } : { anims: [], motions: [], pins: {}, updatedAt: 0 };
}

/** Troca a biblioteca inteira do usuário (limpa). Erro 400 se passar do tamanho. */
export function saveMotionLibrary(userId, raw, now = Date.now()) {
  const lib = cleanMotionLibrary(raw);
  if (JSON.stringify(lib).length > MAX_BYTES) throw Object.assign(new Error('biblioteca de animações grande demais — apague algumas'), { status: 400 });
  load();
  all[userId] = { ...lib, updatedAt: now };
  persist();
  return getMotionLibrary(userId);
}
