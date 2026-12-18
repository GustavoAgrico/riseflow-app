// Sound Design — planejador DETERMINÍSTICO: dos eventos do vídeo (shared/soundEvents.js) para a
// lista de "pedidos" de som (cues) por trilha, mais a música e os ambientes. Mesma entrada →
// mesmo plano. As regras são configuráveis (o painel manda um `rules` parcial) e a pessoa pode
// desligar um evento, forçar a categoria de outro ou acrescentar um pedido à mão (`overrides`).
//
// Princípios (para não virar "som em tudo"):
//  - cada tipo de evento tem intensidade mínima; abaixo dela, sem som;
//  - distância mínima por trilha e no total, e teto de pedidos por minuto pela densidade;
//  - em cima da fala os efeitos ficam mais baixos (e os de transição, bem mais);
//  - prioridade quando dois disputam o mesmo instante: logo > impacto > transição > subida >
//    whoosh > foley.

export const TRACKS = {
  voice: { label: 'Voz original', order: 0 },
  music: { label: 'Música', order: 1 },
  ambience: { label: 'Ambiente', order: 2 },
  whoosh: { label: 'Whooshes', order: 3 },
  impact: { label: 'Impactos', order: 4 },
  foley: { label: 'Foley', order: 5 },
  logo: { label: 'Logo', order: 6 },
};

/** Categorias de som: trilha, busca nos acervos e janela de duração boa (s). */
export const CATEGORIES = {
  whoosh: { track: 'whoosh', label: 'Whoosh sutil', queries: ['whoosh', 'soft swoosh', 'swish'], dur: [0.25, 1.6], priority: 2 },
  transition: { track: 'whoosh', label: 'Transição (varrida)', queries: ['transition whoosh', 'swoosh transition', 'sweep'], dur: [0.4, 2.5], priority: 4 },
  riser: { track: 'impact', label: 'Subida (riser)', queries: ['riser', 'rising tension', 'uplifter'], dur: [0.8, 5], priority: 3 },
  impact: { track: 'impact', label: 'Impacto cinematográfico', queries: ['cinematic impact', 'boom hit', 'deep impact'], dur: [0.4, 4], priority: 5 },
  foley_typing: { track: 'foley', label: 'Digitação', queries: ['keyboard typing', 'typing'], dur: [0.3, 4], priority: 1 },
  foley_click: { track: 'foley', label: 'Clique', queries: ['mouse click', 'button click'], dur: [0.03, 0.6], priority: 1 },
  logo: { track: 'logo', label: 'Assinatura do logo', queries: ['logo sting', 'logo reveal', 'chime logo'], dur: [0.8, 5], priority: 6 },
  ambience: { track: 'ambience', label: 'Ambiente', queries: ['ambience', 'room tone'], dur: [8, 600], priority: 0 },
  music: { track: 'music', label: 'Música', queries: ['cinematic'], dur: [20, 900], priority: 0 },
};

/** Busca do ambiente pelo clima da cena (shared/soundEvents.js ambienceGuess). */
export const AMBIENCE_QUERIES = {
  nature: ['forest birds ambience', 'nature ambience'], outdoor: ['outdoor wind ambience', 'park ambience'],
  water: ['ocean waves ambience', 'water ambience'], night: ['night crickets ambience', 'night ambience'],
  city: ['city street ambience', 'urban traffic ambience'], room: ['room tone', 'indoor ambience'],
};

/** Regras padrão: evento → categoria (com intensidade mínima e ganho em dB do pedido). */
export const DEFAULT_RULES = {
  text_in: { category: 'whoosh', minIntensity: 0.15, gainDb: -4 },
  graphic_in: { category: 'whoosh', minIntensity: 0.3, gainDb: -4 },
  text_out: { category: null },
  cut: { category: 'transition', minIntensity: 0.75, gainDb: -3 },
  transition: { category: 'transition', minIntensity: 0, gainDb: -2 },
  fade: { category: 'transition', minIntensity: 0.4, gainDb: -3 },
  dissolve: { category: 'transition', minIntensity: 0.5, gainDb: -4 },
  zoom_in: { category: 'riser', minIntensity: 0.45, gainDb: -3, fastCategory: 'impact', fastBelowSec: 0.8 },
  zoom_out: { category: 'whoosh', minIntensity: 0.5, gainDb: -4 },
  pan: { category: 'whoosh', minIntensity: 0.7, gainDb: -6 },
  tilt: { category: 'whoosh', minIntensity: 0.75, gainDb: -6 },
  motion: { category: 'whoosh', minIntensity: 0.55, gainDb: -3 },
  emphasis: { category: 'impact', minIntensity: 0.4, gainDb: 0 },
  logo: { category: 'logo', minIntensity: 0, gainDb: 0 },
  typing: { category: 'foley_typing', minIntensity: 0, gainDb: -6 },
  click: { category: 'foley_click', minIntensity: 0, gainDb: -4 },
  environment: { category: 'ambience', minIntensity: 0, gainDb: 0 },
};

/** Densidade: distância mínima entre efeitos (s) e teto por minuto. */
export const DENSITY = {
  sutil: { gap: 1.6, perMin: 10, trackGap: 2.2 },
  normal: { gap: 1.0, perMin: 18, trackGap: 1.4 },
  intenso: { gap: 0.6, perMin: 30, trackGap: 0.9 },
};

const r3 = (v) => +Number(v).toFixed(3);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const inSpeech = (spans, t) => (spans || []).some(([a, b]) => t >= a - 0.05 && t <= b + 0.05);

/** Regras efetivas = padrão + as da pessoa (só campos conhecidos). Puro. */
export function mergeRules(custom = {}) {
  const out = {};
  for (const [type, r] of Object.entries(DEFAULT_RULES)) {
    const c = custom?.[type] || {};
    const cat = c.category === null || c.category === 'none' ? null : Object.hasOwn(CATEGORIES, c.category) ? c.category : r.category;
    out[type] = { ...r, category: cat, ...(Number.isFinite(Number(c.minIntensity)) ? { minIntensity: clamp(Number(c.minIntensity), 0, 1) } : {}), ...(Number.isFinite(Number(c.gainDb)) ? { gainDb: clamp(Number(c.gainDb), -24, 6) } : {}) };
  }
  return out;
}

/** Clima da música pela fala e pelo ritmo de cortes (para a busca no acervo). Puro. */
export function musicMood({ text = '', cutsPerMin = 0, mood = null } = {}) {
  if (mood) return mood;
  const s = String(text).toLowerCase();
  if (/\b(medo|perig|cuidado|segredo|mist[eé]rio|escuro|crime|fear|danger|dark|secret)\w*/.test(s)) return 'suspense';
  if (/\b(triste|saudade|perd[ae]|chor|emo[cç][aã]o|amor|fam[ií]lia|sad|love|miss)\w*/.test(s)) return 'emocional';
  if (cutsPerMin >= 14) return 'energia';
  if (/\b(empresa|neg[oó]cio|vend|cliente|lucro|marketing|business|sales)\w*/.test(s)) return 'corporativo';
  if (/\b(conquist|sonho|venc|supera|motiv|consegu|dream|win|achieve)\w*/.test(s)) return 'motivacional';
  return cutsPerMin >= 8 ? 'energia' : 'cinematico';
}
export const MUSIC_QUERIES = {
  cinematico: ['cinematic instrumental', 'cinematic'], motivacional: ['inspiring instrumental', 'uplifting'], corporativo: ['corporate instrumental', 'business background'],
  energia: ['energetic instrumental', 'upbeat electronic'], emocional: ['emotional piano', 'ambient piano'], suspense: ['suspense ambient', 'dark tension'], lofi: ['lofi instrumental', 'chillhop'],
};

/**
 * O plano. `events`: buildEventTimeline. `speech`: janelas de fala [[a,b]]. `duration` (s).
 * Opções: `rules` (parciais), `density` ('sutil'|'normal'|'intenso'), `overrides`:
 *   { disabled: [eventId], force: [{ eventId, category }], add: [{ t, category, gainDb? }] },
 * `music`: { enabled, mood }, `ambience`: { enabled }, `tracks`: lista de trilhas a gerar.
 * → { cues: [{ id, t, end?, category, track, eventId, eventType, intensity, gainDb, underSpeech, reason }],
 *     music: { enabled, mood, queries, start, end }, ambience: [{ id, t, end, mood, queries, eventId }],
 *     dropped: [{ eventId, reason }] }
 */
export function planSoundDesign({ events = [], speech = [], duration = 0, text = '' } = {}, opts = {}) {
  const rules = mergeRules(opts.rules);
  const dens = DENSITY[opts.density] || DENSITY.normal;
  const ov = opts.overrides || {};
  const disabled = new Set(Array.isArray(ov.disabled) ? ov.disabled : []);
  const forced = new Map((Array.isArray(ov.force) ? ov.force : []).filter((f) => f && Object.hasOwn(CATEGORIES, f.category)).map((f) => [f.eventId, f.category]));
  const want = new Set(Array.isArray(opts.tracks) && opts.tracks.length ? opts.tracks : Object.keys(TRACKS));
  const dropped = [];
  const candidates = [];
  for (const e of events) {
    if (disabled.has(e.id)) { dropped.push({ eventId: e.id, reason: 'desligado à mão' }); continue; }
    const rule = rules[e.type];
    let category = forced.get(e.id) || rule?.category || null;
    if (!category) continue;
    if (!forced.has(e.id) && (e.intensity ?? 0) < (rule?.minIntensity ?? 0)) { dropped.push({ eventId: e.id, reason: `fraco (${e.type} ${e.intensity})` }); continue; }
    // zoom rápido (curto) vira impacto; o longo, subida que termina no fim do zoom
    if (!forced.has(e.id) && e.type === 'zoom_in' && rule.fastCategory && (e.dur || 0) < rule.fastBelowSec) category = rule.fastCategory;
    const cat = CATEGORIES[category];
    if (category === 'ambience' || category === 'music') continue;
    if (!want.has(cat.track)) continue;
    // o instante do som: a subida termina no auge; o resto bate no começo do evento
    const t = category === 'riser' ? r3(e.t + (e.dur || 0)) : r3(e.meta?.peakAt && e.type !== 'pan' ? Math.min(e.meta.peakAt, e.t + 0.5) : e.t);
    const under = inSpeech(speech, t);
    // em cima da fala: efeitos mais baixos; transição/varrida bem mais (não cobrir a voz)
    const gainDb = (rule?.gainDb ?? 0) + (under ? (category === 'transition' || category === 'whoosh' ? -5 : -3) : 0);
    candidates.push({ t, category, track: cat.track, eventId: e.id, eventType: e.type, intensity: e.intensity ?? 0.5, confidence: e.confidence ?? 0.5, gainDb: r3(gainDb), underSpeech: under, priority: cat.priority, reason: `${e.type} → ${cat.label}` });
  }
  for (const a of Array.isArray(ov.add) ? ov.add : []) {
    if (!a || !Object.hasOwn(CATEGORIES, a.category) || !Number.isFinite(Number(a.t)) || ['music', 'ambience'].includes(a.category)) continue;
    const cat = CATEGORIES[a.category];
    candidates.push({ t: r3(a.t), category: a.category, track: cat.track, eventId: null, eventType: 'manual', intensity: 1, confidence: 1, gainDb: r3(Number(a.gainDb) || 0), underSpeech: inSpeech(speech, Number(a.t)), priority: cat.priority + 10, reason: 'acrescentado à mão', manual: true });
  }
  // seleção: mais importante primeiro; respeita distância por trilha, distância total e teto
  const order = [...candidates].sort((a, b) => b.priority - a.priority || b.intensity * b.confidence - a.intensity * a.confidence || a.t - b.t);
  const cap = Math.max(2, Math.round((dens.perMin * Math.max(duration, 20)) / 60));
  const chosen = [];
  for (const c of order) {
    const sameTrack = chosen.find((x) => x.track === c.track && Math.abs(x.t - c.t) < dens.trackGap);
    const any = chosen.find((x) => Math.abs(x.t - c.t) < dens.gap);
    if (!c.manual && (sameTrack || (any && any.priority >= c.priority))) { if (c.eventId) dropped.push({ eventId: c.eventId, reason: 'perto de outro som mais importante' }); continue; }
    if (!c.manual && chosen.filter((x) => !x.manual).length >= cap) { if (c.eventId) dropped.push({ eventId: c.eventId, reason: 'teto de efeitos por minuto' }); continue; }
    // colisão com um som menos importante: o menos importante sai
    if (any && any.priority < c.priority && !any.manual) {
      chosen.splice(chosen.indexOf(any), 1);
      if (any.eventId) dropped.push({ eventId: any.eventId, reason: 'cedeu para um som mais importante' });
    }
    chosen.push(c);
  }
  chosen.sort((a, b) => a.t - b.t);
  const cues = chosen.map(({ priority, confidence, ...c }, i) => ({ id: `cue_${i + 1}`, ...c }));
  // música: a peça toda (do começo ao fim), clima pela fala e pelo ritmo
  const cuts = events.filter((e) => ['cut', 'transition', 'fade', 'dissolve'].includes(e.type)).length;
  const mood = musicMood({ text, cutsPerMin: (cuts * 60) / Math.max(10, duration), mood: opts.music?.mood });
  const music = { enabled: want.has('music') && opts.music?.enabled !== false && duration >= 3, mood, queries: MUSIC_QUERIES[mood] || MUSIC_QUERIES.cinematico, start: 0, end: r3(duration) };
  const ambience = !want.has('ambience') || opts.ambience?.enabled === false ? [] : events.filter((e) => e.type === 'environment' && !disabled.has(e.id) && (rules.environment?.category)).map((e, i) => ({
    id: `amb_${i + 1}`, t: e.t, end: r3(Math.min(duration, e.t + e.dur)), mood: e.meta?.mood || 'room', queries: AMBIENCE_QUERIES[e.meta?.mood] || AMBIENCE_QUERIES.room, eventId: e.id,
  }));
  return { cues, music, ambience, dropped, rules, density: Object.keys(DENSITY).find((k) => DENSITY[k] === dens) };
}
