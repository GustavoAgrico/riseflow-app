// Modelos que o editor baixa uma vez e guarda em data/models: conferidos pelo tamanho e pelo SHA-256, um
// download só por vez (quem pede junto espera o mesmo).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { config } from '../config.js';
import { makeLogger } from '../logger.js';

const log = makeLogger('modelos');
export const modelDir = () => path.join(config.paths.data, 'models');

/** `files`: [{ file, url, size, sha256 }]; `what`: nome para o registro. → { ready(), ensure(onProgress), soon(ms) } */
export function modelStore(files, what) {
  const have = (f) => { try { return fs.statSync(path.join(modelDir(), f.file)).size === f.size; } catch { return false; } };
  const ready = () => files.every(have);
  const watchers = new Set();
  let running = null;
  async function run() {
    fs.mkdirSync(modelDir(), { recursive: true });
    const total = files.reduce((s, f) => s + f.size, 0);
    let got = files.filter(have).reduce((s, f) => s + f.size, 0);
    log.info(`baixando ${what} (${Math.round(total / 1e6)} MB, só na 1ª vez)…`);
    for (const f of files) {
      if (have(f)) continue;
      const tmp = path.join(modelDir(), `${f.file}.${process.pid}.tmp`);
      const sum = crypto.createHash('sha256');
      const r = await fetch(f.url, { signal: AbortSignal.timeout(15 * 60_000) });
      if (!r.ok || !r.body) throw new Error(`${what}: HTTP ${r.status}`);
      const src = Readable.fromWeb(r.body);
      src.on('data', (b) => { sum.update(b); got += b.length; for (const cb of watchers) cb(got / total); });
      try {
        await pipeline(src, fs.createWriteStream(tmp));
        if (sum.digest('hex') !== f.sha256) throw new Error(`${what}: o arquivo baixado não confere`);
        fs.renameSync(tmp, path.join(modelDir(), f.file));
      } finally { fs.rmSync(tmp, { force: true }); }
    }
    return modelDir();
  }
  /** Garante os arquivos em disco. `onProgress(0..1)` só anda quando há o que baixar. */
  const ensure = (onProgress) => {
    if (ready()) return Promise.resolve(modelDir());
    running ||= run().finally(() => { running = null; });
    if (onProgress) { watchers.add(onProgress); running.finally(() => watchers.delete(onProgress)).catch(() => {}); }
    return running;
  };
  /** Pronto agora ou em até `ms`? Senão o download segue e o próximo vídeo já usa. */
  const soon = async (ms = 0) => {
    if (ready()) return true;
    if (process.env.NODE_TEST_CONTEXT) return false; // a suíte de testes não baixa modelos
    let timer;
    const got = ensure().then(() => true, (e) => { log.warn(e.message); return false; });
    const late = new Promise((ok) => { timer = setTimeout(() => ok(false), ms); });
    const r = await Promise.race([got, late]);
    clearTimeout(timer);
    return r;
  };
  return { ready, ensure, soon };
}
