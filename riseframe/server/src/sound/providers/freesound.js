// Provedor Freesound (API v2 documentada: https://freesound.org/docs/api/). Autenticação por
// chave (FREESOUND_API_KEY, cabeçalho "Authorization: Token …"). O download do ORIGINAL exige
// OAuth2 por usuário e NÃO está implementado: o app usa a prévia em alta qualidade
// (preview-hq-mp3), que a API entrega com a chave. O uso COMERCIAL da API precisa de aprovação do
// Freesound — até FREESOUND_COMMERCIAL_APPROVED=1, os sons daqui só servem para prévia e vídeo
// pessoal (shared/soundLicense.js).
import { request, ProviderError } from './http.js';
import { validateLicense, attributionText } from '../../../../shared/soundLicense.js';

const API = 'https://freesound.org/apiv2';
const FIELDS = 'id,name,username,duration,license,previews,tags,url,samplerate,channels,avg_rating,num_downloads';
const PREVIEW_RE = /^https:\/\/(cdn\.)?freesound\.org\/(data\/)?previews\/[\w/.-]+\.(mp3|ogg)$/;
const key = () => process.env.FREESOUND_API_KEY || '';
export const freesoundCommercial = () => ['1', 'true', 'yes'].includes(String(process.env.FREESOUND_COMMERCIAL_APPROVED || '').toLowerCase());

/** Resultado do Freesound → asset normalizado do app. */
export function normalize(r, kind = 'sfx', rank = null) {
  if (!r?.id) return null;
  const preview = r.previews?.['preview-hq-mp3'] || r.previews?.['preview-lq-mp3'] || '';
  return {
    provider: 'freesound', providerId: String(r.id), kind,
    title: String(r.name || 'Sem título').slice(0, 120), creator: String(r.username || '').slice(0, 80), creatorUrl: r.username ? `https://freesound.org/people/${encodeURIComponent(r.username)}/` : '',
    sourceUrl: r.url || `https://freesound.org/s/${r.id}/`, origin: 'freesound',
    license: { code: String(r.license || ''), version: '', url: String(r.license || '').startsWith('http') ? r.license : '' },
    duration: Number(r.duration) || null, previewUrl: preview, sampleRate: Number(r.samplerate) || null, channels: Number(r.channels) || null,
    tags: (r.tags || []).map((t) => String(t).toLowerCase()).slice(0, 15), ...(rank != null ? { searchRank: rank } : {}),
  };
}

function headers() {
  if (!key()) throw new ProviderError('freesound', 'config', 'Freesound desligado: falta FREESOUND_API_KEY no servidor');
  return { Authorization: `Token ${key()}` };
}

export const freesound = {
  id: 'freesound',
  label: 'Freesound',
  status() {
    return { active: Boolean(key()), auth: key() ? 'chave da API' : 'sem chave (desligado)', commercialApproved: freesoundCommercial(), download: 'prévia HQ (o original pede OAuth2)' };
  },
  async search({ query, kind = 'sfx', page = 1, fetchFn = fetch } = {}) {
    const dur = kind === 'music' ? '[20 TO 900]' : kind === 'ambience' ? '[6 TO 600]' : '[0.05 TO 8]';
    const u = new URL(`${API}/search/text/`);
    u.searchParams.set('query', String(query || '').slice(0, 100));
    u.searchParams.set('filter', `duration:${dur}`);
    u.searchParams.set('fields', FIELDS);
    u.searchParams.set('page_size', '30');
    u.searchParams.set('page', String(Math.max(1, Math.min(20, Number(page) || 1))));
    const r = await request('freesound', u.toString(), { headers: headers(), fetchFn, minIntervalMs: 1100 });
    return (r.json?.results || []).map((x, i) => normalize(x, kind, i)).filter(Boolean);
  },
  async getMetadata(id, { fetchFn = fetch } = {}) {
    if (!/^\d{1,10}$/.test(String(id))) throw new ProviderError('freesound', 'not_found', 'id do Freesound inválido');
    const r = await request('freesound', `${API}/sounds/${id}/?fields=${FIELDS}`, { headers: headers(), fetchFn, minIntervalMs: 1100 });
    const a = normalize(r.json);
    if (!a) throw new ProviderError('freesound', 'bad_response', 'resposta sem o som');
    return a;
  },
  async getDownloadUrl(id, opts = {}) {
    const a = await this.getMetadata(id, opts);
    if (!PREVIEW_RE.test(a.previewUrl)) throw new ProviderError('freesound', 'unavailable', 'o Freesound não mandou a prévia desse som');
    return a.previewUrl;
  },
  validateLicense: (asset, opts = {}) => validateLicense(asset, { ...opts, flags: { ...(opts.flags || {}), freesoundCommercial: freesoundCommercial() } }),
  getAttribution: (asset) => attributionText(asset),
};
