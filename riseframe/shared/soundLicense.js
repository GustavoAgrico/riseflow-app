// Sound Design — licenças dos sons e das músicas. Licença é ELEGIBILIDADE, não bônus de
// pontuação: um som que não pode ser usado num vídeo comercial nem entra na disputa de uma
// exportação comercial. Puro (o servidor valida antes de usar e antes do render; o editor mostra).
//
// Regras (conservadoras para vídeo publicado/monetizado):
//  - CC0 e Marca de Domínio Público: uso comercial, sem crédito.
//  - CC BY (3.0/4.0): uso comercial COM crédito (autor, título, licença e link).
//  - CC BY-SA: fica de fora do comercial — sincronizar som num vídeo pode ser "obra derivada", e
//    o compartilha-igual obrigaria o vídeo inteiro a sair em CC BY-SA.
//  - NC (não comercial): só exportação pessoal. ND (sem derivados): fora — cortar, mixar e
//    sincronizar já são alterações. Sampling+: fora.
//  - Pixabay Content License e as licenças gratuitas do Mixkit: uso comercial sem crédito, desde
//    que o arquivo tenha sido baixado no site por quem importa (o app só aceita importação com a
//    origem e a confirmação da pessoa — nada é raspado do site).
//  - Freesound pela API: o uso COMERCIAL da API precisa de aprovação do Freesound. Sem a
//    aprovação ligada no servidor, os sons do Freesound servem para prévia e vídeo pessoal.

export const LICENSES = {
  cc0: { label: 'CC0 (domínio público)', commercial: true, attribution: false, modify: true, url: 'https://creativecommons.org/publicdomain/zero/1.0/' },
  pdm: { label: 'Marca de Domínio Público', commercial: true, attribution: false, modify: true, url: 'https://creativecommons.org/publicdomain/mark/1.0/' },
  by: { label: 'CC BY', commercial: true, attribution: true, modify: true, url: 'https://creativecommons.org/licenses/by/4.0/' },
  'by-sa': { label: 'CC BY-SA', commercial: false, attribution: true, modify: true, shareAlike: true, url: 'https://creativecommons.org/licenses/by-sa/4.0/' },
  'by-nc': { label: 'CC BY-NC', commercial: false, attribution: true, modify: true, url: 'https://creativecommons.org/licenses/by-nc/4.0/' },
  'by-nc-sa': { label: 'CC BY-NC-SA', commercial: false, attribution: true, modify: true, shareAlike: true, url: 'https://creativecommons.org/licenses/by-nc-sa/4.0/' },
  'by-nd': { label: 'CC BY-ND', commercial: false, attribution: true, modify: false, url: 'https://creativecommons.org/licenses/by-nd/4.0/' },
  'by-nc-nd': { label: 'CC BY-NC-ND', commercial: false, attribution: true, modify: false, url: 'https://creativecommons.org/licenses/by-nc-nd/4.0/' },
  'sampling+': { label: 'Sampling+', commercial: false, attribution: true, modify: true, url: 'https://creativecommons.org/licenses/sampling+/1.0/' },
  'pixabay': { label: 'Pixabay Content License', commercial: true, attribution: false, modify: true, url: 'https://pixabay.com/service/license-summary/' },
  'mixkit-sfx': { label: 'Mixkit Sound Effects Free License', commercial: true, attribution: false, modify: true, url: 'https://mixkit.co/license/#sfxFree' },
  'mixkit-music': { label: 'Mixkit Stock Music Free License', commercial: true, attribution: false, modify: true, url: 'https://mixkit.co/license/#musicFree' },
};

/**
 * Código da licença a partir do que o acervo manda: código do Openverse ("by", "cc0"…), nome do
 * Freesound ("Attribution", "Creative Commons 0", "Attribution NonCommercial") ou a URL dela.
 * Desconhecida → null (e o som não entra). Puro.
 */
export function licenseCode(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  if (Object.hasOwn(LICENSES, s)) return s;
  if (/publicdomain\/zero|creative commons 0|^cc0\b/.test(s)) return 'cc0';
  if (/publicdomain\/mark|public domain mark|^pdm$/.test(s)) return 'pdm';
  if (/sampling\+|sampling plus/.test(s)) return 'sampling+';
  const url = s.match(/licenses\/([a-z-]+)\//);
  if (url && Object.hasOwn(LICENSES, url[1])) return url[1];
  const nc = /noncommercial|non-commercial|\bnc\b/.test(s);
  const nd = /noderivs|no derivatives|noderivatives|\bnd\b/.test(s);
  const sa = /sharealike|share alike|\bsa\b/.test(s);
  if (/attribution|\bby\b/.test(s)) return `by${nc ? '-nc' : ''}${sa ? '-sa' : ''}${nd ? '-nd' : ''}`.replace('by-nc-sa-nd', 'by-nc-nd');
  return null;
}

/**
 * Pode usar este som neste uso? `use`: 'commercial' | 'personal' | 'preview'.
 * `flags.freesoundCommercial`: o Freesound aprovou o uso comercial da API.
 * → { eligible, code, reasons[], attributionRequired, label, url }. Puro.
 */
export function validateLicense(asset, { use = 'commercial', flags = {} } = {}) {
  const code = licenseCode(asset?.license?.code || asset?.license);
  const L = code ? LICENSES[code] : null;
  const reasons = [];
  if (!L) reasons.push('licença desconhecida ou ausente');
  if (L && use !== 'preview') {
    if (L.modify === false) reasons.push(`${L.label} não permite alterar o som (cortar e mixar já é alteração)`);
    if (use === 'commercial' && !L.commercial) reasons.push(`${L.label} não permite uso comercial${L.shareAlike ? ' (ou obrigaria o vídeo a sair na mesma licença)' : ''}`);
  }
  if (asset?.provider === 'freesound' && use === 'commercial' && !flags.freesoundCommercial) reasons.push('uso comercial da API do Freesound ainda não aprovado (ligue FREESOUND_COMMERCIAL_APPROVED quando tiver a aprovação)');
  if ((asset?.provider === 'pixabay' || asset?.provider === 'mixkit') && !asset?.ingest?.confirmed) reasons.push('importação sem a confirmação de que o arquivo foi baixado no site com a licença dele');
  if (L && L.attribution && !(asset?.creator && asset?.title)) reasons.push('licença pede crédito, mas faltam autor/título');
  return {
    eligible: reasons.length === 0, code, reasons,
    attributionRequired: Boolean(L?.attribution), label: L?.label || 'desconhecida', url: asset?.license?.url || L?.url || '',
  };
}

/** Texto do crédito (descrição do vídeo). Vazio quando a licença não pede. Puro. */
export function attributionText(asset) {
  const code = licenseCode(asset?.license?.code || asset?.license);
  const L = code ? LICENSES[code] : null;
  if (!L?.attribution) return '';
  const ver = asset?.license?.version ? ` ${asset.license.version}` : '';
  const where = asset?.sourceUrl ? ` — ${asset.sourceUrl}` : '';
  return `"${asset.title}" por ${asset.creator} (${L.label}${ver})${where}`;
}

/** Créditos de uma composição (um por som que pede crédito, sem repetir). Puro. */
export function compositionCredits(assets) {
  const seen = new Set();
  const out = [];
  for (const a of assets || []) {
    const t = attributionText(a);
    if (t && !seen.has(t)) { seen.add(t); out.push(t); }
  }
  return out;
}
