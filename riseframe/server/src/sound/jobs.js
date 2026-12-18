// Sound Design — jobs de análise, composição e render. Usa o mesmo modelo da fila do Riseframe
// (um worker, em memória, eventos de progresso), mas o ESTADO de cada job fica gravado no projeto
// de sound design (store.js): reiniciar o servidor retoma o que estava na fila ou rodando.
// Erro passageiro (limite de pedidos, acervo fora do ar) → nova tentativa com espera crescente
// (respeitando o Retry-After do acervo, até 10 min); erro definitivo → status 'error' com a causa.
import { EventEmitter } from 'node:events';
import { newId, loadProject, updateProject, allProjectFiles } from './store.js';
import { makeLogger } from '../logger.js';

const log = makeLogger('sound-jobs');
const KINDS = ['analyze', 'compose', 'render'];
const now = () => new Date().toISOString();

/** O erro vale nova tentativa? (acervo com limite/fora do ar, rede, FFmpeg morto por sinal) */
export function isRetryable(err) {
  if (!err) return false;
  if (typeof err.retryable === 'boolean') return err.retryable;
  return /ETIMEDOUT|ECONNRESET|EAI_AGAIN|ENOTFOUND|socket hang up|SIGKILL/i.test(String(err.message || err));
}
/** Espera antes da tentativa n (1, 2, 3…): 5 s, 20 s, 80 s… ou o que o acervo pediu (até 10 min). */
export function retryDelayMs(attempt, err) {
  const ra = Number(err?.retryAfter);
  if (Number.isFinite(ra) && ra > 0) return Math.min(600, ra) * 1000;
  return Math.min(600_000, 5000 * 4 ** Math.max(0, attempt - 1));
}

export class SoundJobs extends EventEmitter {
  constructor({ concurrency = 1, maxAttempts = 3, retryDelay = retryDelayMs } = {}) {
    super();
    this.setMaxListeners(0);
    this.handlers = {};
    this.index = new Map(); // jobId → { ownerId, projectId }
    this.pending = [];
    this.running = 0;
    this.concurrency = concurrency;
    this.maxAttempts = maxAttempts;
    this.timers = new Set();
    this.retryDelay = retryDelay;
  }

  handle(kind, fn) { this.handlers[kind] = fn; }

  /** Cria o job (gravado no projeto) e põe na fila. → registro público */
  async enqueue({ ownerId, projectId, kind, input = {} }) {
    if (!KINDS.includes(kind)) throw Object.assign(new Error('tipo de job inválido'), { status: 400 });
    const job = { id: newId(), kind, status: 'queued', progress: 0, attempts: 0, maxAttempts: this.maxAttempts, input, result: null, error: null, createdAt: now(), updatedAt: now() };
    await updateProject(ownerId, projectId, (doc) => { doc.jobs.push(job); });
    this.index.set(job.id, { ownerId: String(ownerId), projectId });
    this.pending.push(job.id);
    this._pump();
    return publicJob(job);
  }

  /** O job, só para o dono. → null se não existe ou é de outra conta */
  async get(jobId, ownerId) {
    const ref = this.index.get(jobId);
    if (!ref || ref.ownerId !== String(ownerId)) return null;
    const doc = await loadProject(ref.ownerId, ref.projectId);
    const job = doc.jobs.find((j) => j.id === jobId);
    return job ? { ...publicJob(job), projectId: ref.projectId } : null;
  }

  async _patch(jobId, patch) {
    const ref = this.index.get(jobId);
    if (!ref) return null;
    return updateProject(ref.ownerId, ref.projectId, (doc) => {
      const j = doc.jobs.find((x) => x.id === jobId);
      if (j) Object.assign(j, patch, { updatedAt: now() });
      return j ? { ...j } : null;
    });
  }

  _pump() {
    while (this.running < this.concurrency && this.pending.length) {
      const id = this.pending.shift();
      this.running += 1;
      this._run(id).finally(() => { this.running -= 1; this._pump(); });
    }
  }

  async _run(jobId) {
    const ref = this.index.get(jobId);
    if (!ref) return;
    let job = await this._patch(jobId, { status: 'running', startedAt: now() });
    if (!job) return;
    job = await this._patch(jobId, { attempts: (job.attempts || 0) + 1 });
    const fn = this.handlers[job.kind];
    let lastP = 0;
    const progress = (p) => {
      const v = Math.max(0, Math.min(1, Number(p) || 0));
      if (v - lastP < 0.05 && v < 1) return;
      lastP = v;
      this._patch(jobId, { progress: +v.toFixed(2) }).catch(() => {});
      this.emit('update', { id: jobId, progress: v });
    };
    try {
      if (!fn) throw new Error(`sem executor para ${job.kind}`);
      const result = await fn({ ...job, ownerId: ref.ownerId, projectId: ref.projectId }, { progress });
      await this._patch(jobId, { status: 'done', progress: 1, result: result ?? null, error: null, finishedAt: now() });
      this.emit('update', { id: jobId, status: 'done' });
    } catch (err) {
      const retry = isRetryable(err) && job.attempts < job.maxAttempts;
      const message = String(err?.message || err).slice(0, 400);
      if (retry) {
        const wait = this.retryDelay(job.attempts, err);
        log.warn(`job ${job.kind} ${jobId}: ${message} — nova tentativa em ${Math.round(wait / 1000)} s`);
        await this._patch(jobId, { status: 'retrying', error: message, retryAt: new Date(Date.now() + wait).toISOString() });
        const t = setTimeout(() => { this.timers.delete(t); this.pending.push(jobId); this._pump(); }, wait);
        t.unref?.();
        this.timers.add(t);
      } else {
        log.error(`job ${job.kind} ${jobId}: ${message}`);
        await this._patch(jobId, { status: 'error', error: message, ...(err?.details ? { details: err.details } : {}), finishedAt: now() });
      }
      this.emit('update', { id: jobId, status: retry ? 'retrying' : 'error' });
    }
  }

  /** Depois de reiniciar: o que estava na fila, rodando ou esperando nova tentativa volta à fila. */
  async recover() {
    let n = 0;
    for (const f of allProjectFiles()) {
      let doc;
      try { doc = JSON.parse((await import('node:fs')).readFileSync(f.file, 'utf8')); } catch { continue; }
      for (const j of doc.jobs || []) {
        this.index.set(j.id, { ownerId: String(doc.ownerId), projectId: doc.projectId });
        if (['queued', 'running', 'retrying'].includes(j.status)) {
          if (j.attempts >= (j.maxAttempts || this.maxAttempts) && j.status === 'running') {
            await updateProject(doc.ownerId, doc.projectId, (d) => { const x = d.jobs.find((y) => y.id === j.id); if (x) Object.assign(x, { status: 'error', error: 'interrompido (servidor reiniciou) depois da última tentativa', updatedAt: now() }); });
            continue;
          }
          await updateProject(doc.ownerId, doc.projectId, (d) => { const x = d.jobs.find((y) => y.id === j.id); if (x) Object.assign(x, { status: 'queued', recovered: true, updatedAt: now() }); });
          this.pending.push(j.id);
          n += 1;
        }
      }
    }
    if (n) log.info(`${n} job(s) de sound design retomado(s) depois de reiniciar`);
    this._pump();
    return n;
  }

  stop() { for (const t of this.timers) clearTimeout(t); this.timers.clear(); }
}

/** O que o navegador vê do job (sem caminhos de arquivo do servidor). */
export function publicJob(j) {
  const { input, ...rest } = j;
  const safeInput = input ? Object.fromEntries(Object.entries(input).filter(([k]) => !/file|path/i.test(k))) : {};
  return { ...rest, input: safeInput };
}

export const soundJobs = new SoundJobs({ concurrency: Math.max(1, Number(process.env.SOUND_JOB_CONCURRENCY) || 1) });
