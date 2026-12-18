// Sound Design — ranking dos sons e músicas para cada pedido. Primeiro a ELEGIBILIDADE (licença
// para o uso escolhido: shared/soundLicense.js) — quem não pode ser usado sai, não perde ponto.
// Depois a nota (0–1), com o motivo de cada parte:
//  - tempo: duração dentro da janela da categoria; ataque/pico no lugar certo (impacto bate
//    logo; whoosh tem o pico no meio); música que cobre o vídeo (ou dá para repetir);
//  - timbre: whoosh = ruído largo e agudo (planicidade e centroide altos); impacto = grave com
//    crista alta; ambiente = constante (crista baixa); música = andamento perto do ritmo do vídeo;
//  - qualidade: taxa de amostragem, sem estouro (pico < -0,3 dBTP), volume útil, faixa dinâmica;
//  - relevância: posição na busca do acervo e palavras do título/etiquetas.
import { validateLicense } from './soundLicense.js';
import { CATEGORIES } from './soundPlan.js';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const r3 = (v) => +Number(v).toFixed(3);
/** 1 dentro de [a, b]; cai devagar fora (meia-vida = metade da largura). */
const inWindow = (v, a, b) => {
  if (!Number.isFinite(v)) return 0.3;
  if (v >= a && v <= b) return 1;
  const w = Math.max(0.2, (b - a) / 2);
  return clamp(1 - (v < a ? a - v : v - b) / w);
};

/** Nota de timbre por categoria a partir da análise do áudio. */
function timbreScore(category, an = {}) {
  const c = Number(an.centroidHz);
  const f = Number(an.flatness);
  const crest = Number(an.crestDb);
  switch (category) {
    case 'whoosh':
    case 'transition':
      return r3(0.5 * inWindow(c, 1200, 6500) + 0.5 * inWindow(f, 0.04, 0.6));
    case 'impact':
      return r3(0.5 * inWindow(c, 60, 1800) + 0.5 * inWindow(crest, 14, 40));
    case 'riser':
      return r3(0.6 * inWindow(c, 800, 6000) + 0.4 * inWindow(Number(an.peakAt) / Math.max(0.1, Number(an.duration) || 1), 0.6, 1));
    case 'ambience':
      return r3(0.6 * inWindow(crest, 3, 16) + 0.4 * inWindow(f, 0.01, 0.6));
    case 'logo':
      return r3(inWindow(c, 400, 5000));
    case 'foley_typing':
      return r3(inWindow((an.onsets || []).length / Math.max(0.3, Number(an.duration) || 1), 3, 15));
    case 'foley_click':
      return r3(inWindow(Number(an.attackSec), 0, 0.03));
    default:
      return 0.6;
  }
}

/** Nota de tempo (duração e onde o som "bate"). `need` = { dur (música), cutsPerMin }. */
function timingScore(category, an = {}, asset = {}, need = {}) {
  const d = Number(an.duration || asset.duration);
  const cat = CATEGORIES[category];
  if (category === 'music') {
    const cover = d >= (need.dur || 30) ? 1 : clamp(d / Math.max(10, need.dur || 30)) * 0.7; // curta = repete
    // andamento: vídeo com muito corte pede música mais rápida
    const want = (need.cutsPerMin || 0) >= 12 ? [110, 150] : (need.cutsPerMin || 0) >= 6 ? [90, 130] : [60, 115];
    const tempo = an.bpm ? inWindow(Number(an.bpm), want[0], want[1]) : 0.5;
    return r3(0.6 * cover + 0.4 * tempo);
  }
  const dur = cat ? inWindow(d, cat.dur[0], cat.dur[1]) : 0.5;
  let peak = 0.6;
  if (category === 'impact' || category === 'logo' || category === 'foley_click') peak = inWindow(Number(an.attackSec ?? an.peakAt), 0, 0.12);
  else if (category === 'whoosh' || category === 'transition') peak = inWindow(Number(an.peakAt) / Math.max(0.1, d || 1), 0.25, 0.8);
  return r3(0.6 * dur + 0.4 * peak);
}

/** Qualidade técnica do arquivo (0–1) e os problemas achados. */
export function qualityScore(an = {}) {
  const issues = [];
  let s = 1;
  const sr = Number(an.sampleRate);
  if (sr && sr < 32000) { s -= 0.3; issues.push(`taxa baixa (${sr} Hz)`); }
  const tp = Number(an.truePeak ?? an.peakDb);
  if (Number.isFinite(tp) && tp > -0.3) { s -= 0.25; issues.push('estoura (pico acima de -0,3 dB)'); }
  const lufs = Number(an.lufs);
  if (Number.isFinite(lufs) && lufs < -45) { s -= 0.3; issues.push('baixo demais'); }
  if (Number.isFinite(Number(an.dynamicRangeDb)) && Number(an.dynamicRangeDb) < 2) { s -= 0.15; issues.push('sem dinâmica (achatado)'); }
  return { score: r3(clamp(s)), issues };
}

/** Relevância pelo texto (título/etiquetas) e pela posição na busca do acervo. */
function relevanceScore(asset, query = '') {
  const words = String(query).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  const hay = `${asset.title || ''} ${(asset.tags || []).join(' ')}`.toLowerCase();
  const hit = words.length ? words.filter((w) => hay.includes(w)).length / words.length : 0.5;
  const pos = Number.isFinite(Number(asset.searchRank)) ? clamp(1 - Number(asset.searchRank) / 40) : 0.5;
  return r3(0.6 * hit + 0.4 * pos);
}

const WEIGHTS = { timing: 0.35, timbre: 0.25, quality: 0.2, relevance: 0.2 };

/**
 * Ordena os sons para um pedido. → { ranked: [{ asset, score, parts, issues }], ineligible: [{ asset, reasons }] }
 * `use`: 'commercial' | 'personal'. `flags`: { freesoundCommercial }. Determinístico. Puro.
 */
export function rankAssets(assets, { category, use = 'commercial', flags = {}, need = {}, query = '' } = {}) {
  const ranked = [];
  const ineligible = [];
  for (const asset of assets || []) {
    if (!asset) continue;
    const lic = validateLicense(asset, { use, flags });
    if (!lic.eligible) { ineligible.push({ asset, reasons: lic.reasons }); continue; }
    const an = asset.analysis || {};
    const q = qualityScore(an);
    const parts = { timing: timingScore(category, an, asset, need), timbre: timbreScore(category, an), quality: q.score, relevance: relevanceScore(asset, query) };
    const score = r3(Object.entries(WEIGHTS).reduce((s, [k, w]) => s + w * parts[k], 0));
    ranked.push({ asset, score, parts, issues: q.issues });
  }
  ranked.sort((a, b) => b.score - a.score || String(a.asset.id).localeCompare(String(b.asset.id)));
  return { ranked, ineligible };
}
