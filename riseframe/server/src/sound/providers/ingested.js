// Pixabay e Mixkit — "ingestão autorizada". O Pixabay só documenta API de imagens e vídeos (não
// de áudio) e o Mixkit não tem API: o app NÃO busca nem baixa nada desses sites. A pessoa baixa o
// arquivo no site (com a licença dele) e IMPORTA no Riseframe informando a página de origem e
// confirmando que baixou ali; o app guarda o arquivo na biblioteca da conta com a licença do
// site. A busca é só nesses arquivos importados.
import { ProviderError } from './http.js';
import { validateLicense, attributionText } from '../../../../shared/soundLicense.js';

export const INGEST_SITES = {
  pixabay: { label: 'Pixabay', host: /(^|\.)pixabay\.com$/i, license: { sfx: 'pixabay', music: 'pixabay', ambience: 'pixabay' } },
  mixkit: { label: 'Mixkit', host: /(^|\.)mixkit\.co$/i, license: { sfx: 'mixkit-sfx', ambience: 'mixkit-sfx', music: 'mixkit-music' } },
};

/** Valida os dados da importação. → asset normalizado (sem arquivo) ou erro. Puro. */
export function ingestRecord({ provider, sourceUrl, title, creator = '', kind = 'sfx', confirmed = false, tags = [] }) {
  const site = INGEST_SITES[provider];
  if (!site) throw new ProviderError(provider, 'config', 'importação aceita só Pixabay ou Mixkit');
  let host = '';
  try { const u = new URL(String(sourceUrl)); if (u.protocol === 'https:') host = u.hostname; } catch { /* inválida */ }
  if (!site.host.test(host)) throw new ProviderError(provider, 'config', `informe a página do som no ${site.label} (https://…${provider === 'mixkit' ? 'mixkit.co' : 'pixabay.com'}/…)`);
  if (confirmed !== true) throw new ProviderError(provider, 'config', 'confirme que você baixou o arquivo no site, com a licença dele');
  const k = ['sfx', 'music', 'ambience'].includes(kind) ? kind : 'sfx';
  const code = site.license[k];
  return {
    provider, providerId: `${provider}-${Buffer.from(String(sourceUrl)).toString('base64url').slice(0, 40)}`, kind: k,
    title: String(title || 'Sem título').slice(0, 120), creator: String(creator).slice(0, 80), sourceUrl: String(sourceUrl), origin: provider,
    license: { code, version: '', url: '' }, tags: (Array.isArray(tags) ? tags : String(tags).split(',')).map((t) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 15),
    ingest: { confirmed: true, at: new Date().toISOString() },
  };
}

function makeIngested(id) {
  return {
    id,
    label: INGEST_SITES[id].label,
    status: () => ({ active: true, auth: 'importação de arquivos baixados pela pessoa (sem API)' }),
    /** Busca só no que a pessoa importou (`library` = assets da conta). */
    async search({ query = '', kind = 'sfx', library = [] } = {}) {
      const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
      return library.filter((a) => a.provider === id && (!kind || a.kind === kind || (kind === 'ambience' && a.kind === 'sfx')))
        .map((a) => ({ a, hit: words.filter((w) => `${a.title} ${(a.tags || []).join(' ')}`.toLowerCase().includes(w)).length }))
        .filter((x) => x.hit > 0 || !words.length).sort((x, y) => y.hit - x.hit).map((x, i) => ({ ...x.a, searchRank: i }));
    },
    async getMetadata(assetId, { library = [] } = {}) {
      const a = library.find((x) => x.id === assetId && x.provider === id);
      if (!a) throw new ProviderError(id, 'not_found', 'som importado não encontrado');
      return a;
    },
    async getDownloadUrl() { throw new ProviderError(id, 'config', `${INGEST_SITES[id].label}: o arquivo já está na biblioteca (importado); o app não baixa do site`); },
    validateLicense: (asset, opts) => validateLicense(asset, opts),
    getAttribution: (asset) => attributionText(asset),
  };
}
export const pixabay = makeIngested('pixabay');
export const mixkit = makeIngested('mixkit');
