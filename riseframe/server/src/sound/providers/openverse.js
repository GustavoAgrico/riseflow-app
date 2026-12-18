// Provedor Openverse (API pública documentada: https://api.openverse.org/v1/). Sem chave funciona
// com limite por IP (100/min, 1000/dia); com OPENVERSE_CLIENT_ID/SECRET (grátis, OAuth2 client
// credentials) o limite sobe. Só busca áudio sob licenças Creative Commons/domínio público; a
// elegibilidade para cada uso é decidida em shared/soundLicense.js. Baixa só de hosts conhecidos
// dos acervos que o Openverse indexa (Freesound, Wikimedia Commons, Jamendo, ccMixter).
import { request, ProviderError } from './http.js';
import { validateLicense, attributionText } from '../../../../shared/soundLicense.js';

const API = 'https://api.openverse.org/v1';
const ID_RE = /^[0-9a-f-]{36}$/i;
const HOSTS = /^(cdn\.freesound\.org|freesound\.org|upload\.wikimedia\.org|prod-1\.storage\.jamendo\.com|mp3l\.jamendo\.com|mp3d\.jamendo\.com|storage\.jamendo\.com|ccmixter\.org|dig\.ccmixter\.org)$/i;
let token = null;

async function authHeaders(fetchFn) {
  const id = process.env.OPENVERSE_CLIENT_ID;
  const secret = process.env.OPENVERSE_CLIENT_SECRET;
  if (!id || !secret) return {};
  if (token && token.until > Date.now() + 60_000) return { Authorization: `Bearer ${token.value}` };
  try {
    const r = await request('openverse', `${API}/auth_tokens/token/`, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, retries: 0, fetchFn,
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret }).toString(),
    });
    if (r.json?.access_token) {
      token = { value: r.json.access_token, until: Date.now() + (Number(r.json.expires_in) || 3600) * 1000 };
      return { Authorization: `Bearer ${token.value}` };
    }
  } catch { /* segue anônimo */ }
  return {};
}

/** Resultado do Openverse → asset normalizado do app. */
export function normalize(r, kind = 'sfx', rank = null) {
  if (!r?.id || !r?.url) return null;
  return {
    provider: 'openverse', providerId: String(r.id), kind,
    title: String(r.title || 'Sem título').slice(0, 120), creator: String(r.creator || '').slice(0, 80), creatorUrl: r.creator_url || '',
    sourceUrl: r.foreign_landing_url || '', origin: r.source || r.provider || '',
    license: { code: String(r.license || '').toLowerCase(), version: r.license_version || '', url: r.license_url || '' },
    duration: Number(r.duration) > 0 ? +(Number(r.duration) / 1000).toFixed(2) : null,
    previewUrl: String(r.url), tags: (r.tags || []).map((t) => String(t?.name || t).toLowerCase()).slice(0, 15),
    attributionProvided: r.attribution || '', ...(rank != null ? { searchRank: rank } : {}),
  };
}

export const openverse = {
  id: 'openverse',
  label: 'Openverse',
  status() {
    return { active: process.env.SOUND_OPENVERSE !== 'off', auth: Boolean(process.env.OPENVERSE_CLIENT_ID && process.env.OPENVERSE_CLIENT_SECRET) ? 'client-credentials' : 'anônimo (limite por IP)' };
  },
  /** search({ query, kind: 'sfx'|'music'|'ambience', page }) → [asset] */
  async search({ query, kind = 'sfx', page = 1, fetchFn = fetch } = {}) {
    const auth = await authHeaders(fetchFn);
    const p = new URLSearchParams({
      q: String(query || '').slice(0, 100), page: String(Math.max(1, Math.min(20, Number(page) || 1))), page_size: auth.Authorization ? '40' : '20', mature: 'false',
      category: kind === 'music' ? 'music' : 'sound_effect',
      // sem ND (cortar/mixar é alteração); NC e SA vêm, mas só passam no uso que permitem
      license: 'cc0,pdm,by,by-sa,by-nc,by-nc-sa',
      length: kind === 'music' ? 'medium,long' : kind === 'ambience' ? 'short,medium,long' : 'shortest,short',
    });
    const r = await request('openverse', `${API}/audio/?${p}`, { headers: auth, fetchFn });
    return (r.json?.results || []).map((x, i) => normalize(x, kind, i)).filter(Boolean);
  },
  async getMetadata(id, { fetchFn = fetch } = {}) {
    if (!ID_RE.test(String(id))) throw new ProviderError('openverse', 'not_found', 'id do Openverse inválido');
    const r = await request('openverse', `${API}/audio/${id}/`, { headers: await authHeaders(fetchFn), fetchFn });
    const a = normalize(r.json);
    if (!a) throw new ProviderError('openverse', 'bad_response', 'o Openverse não mandou o arquivo desse som');
    return a;
  },
  /** URL do arquivo (pega de novo no Openverse: o navegador nunca manda URL). Só hosts conhecidos. */
  async getDownloadUrl(id, opts = {}) {
    const a = await this.getMetadata(id, opts);
    let host = '';
    try { host = new URL(a.previewUrl).hostname; } catch { /* inválida */ }
    if (!HOSTS.test(host)) throw new ProviderError('openverse', 'unavailable', `arquivo num endereço não permitido (${host || 'inválido'})`);
    return a.previewUrl;
  },
  validateLicense: (asset, opts) => validateLicense(asset, opts),
  getAttribution: (asset) => attributionText(asset) || asset.attributionProvided || '',
};
