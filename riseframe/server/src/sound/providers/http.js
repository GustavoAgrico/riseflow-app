// HTTP dos provedores de áudio: tempo-limite, limite de ritmo por provedor (intervalo mínimo entre
// pedidos), nova tentativa em 5xx/429 respeitando o Retry-After (até um teto) e erros tipados.
// Nunca registra chaves nem cabeçalhos de autenticação.

/** Erro de provedor: code = 'auth' | 'rate_limit' | 'unavailable' | 'not_found' | 'bad_response' | 'config'. */
export class ProviderError extends Error {
  constructor(provider, code, message, { retryAfter = null, status = null } = {}) {
    super(message);
    this.provider = provider;
    this.code = code;
    this.retryAfter = retryAfter;
    this.status = status;
  }
  /** Vale a pena tentar de novo mais tarde (fila de jobs)? */
  get retryable() { return this.code === 'rate_limit' || this.code === 'unavailable'; }
}

const gates = new Map(); // provedor → { next: ms }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Espera a vez do provedor (intervalo mínimo entre pedidos). */
async function gate(provider, minIntervalMs) {
  const g = gates.get(provider) || { next: 0 };
  const wait = g.next - Date.now();
  g.next = Math.max(Date.now(), g.next) + minIntervalMs;
  gates.set(provider, g);
  if (wait > 0) await sleep(wait);
}

/**
 * GET/POST com as regras acima. `fetchFn` injetável (testes com respostas gravadas).
 * → { status, json?, buf? }
 */
export async function request(provider, url, { method = 'GET', headers = {}, body, json = true, timeoutMs = 20_000, retries = 2, minIntervalMs = 700, maxRetryWaitSec = 20, fetchFn = fetch } = {}) {
  let last = null;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    await gate(provider, minIntervalMs);
    let r;
    try {
      r = await fetchFn(url, { method, headers: { 'User-Agent': 'Riseframe/1.0 (sound design)', ...(json ? { Accept: 'application/json' } : {}), ...headers }, body, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      last = new ProviderError(provider, 'unavailable', `${provider} não respondeu (${e.name === 'TimeoutError' ? 'tempo esgotado' : e.message})`);
      if (attempt < retries) { await sleep(800 * (attempt + 1)); continue; }
      throw last;
    }
    if (r.status === 401 || r.status === 403) throw new ProviderError(provider, 'auth', `${provider} recusou o acesso (${r.status}) — confira a chave/credencial`, { status: r.status });
    if (r.status === 404) throw new ProviderError(provider, 'not_found', `${provider}: não encontrado`, { status: 404 });
    if (r.status === 429 || r.status >= 500) {
      const ra = Number(r.headers?.get?.('retry-after'));
      const waitSec = Number.isFinite(ra) && ra >= 0 ? ra : 2 * (attempt + 1);
      last = new ProviderError(provider, r.status === 429 ? 'rate_limit' : 'unavailable', r.status === 429 ? `${provider}: limite de pedidos atingido` : `${provider} respondeu ${r.status}`, { retryAfter: waitSec, status: r.status });
      if (attempt < retries && waitSec <= maxRetryWaitSec) { await sleep(waitSec * 1000); continue; }
      throw last;
    }
    if (!r.ok) throw new ProviderError(provider, 'bad_response', `${provider} respondeu ${r.status}`, { status: r.status });
    if (!json) return { status: r.status, buf: Buffer.from(await r.arrayBuffer()) };
    try {
      return { status: r.status, json: await r.json() };
    } catch {
      throw new ProviderError(provider, 'bad_response', `${provider} mandou uma resposta que não é JSON`);
    }
  }
  throw last;
}
