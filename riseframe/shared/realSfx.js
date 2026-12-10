// Sons reais (gravações de verdade) para os efeitos sonoros — em 3 passos:
//   01 Buscar   → acha gravações livres (CC0 / domínio público) no Openverse para cada
//                 tipo de som (whoosh, impacto, pop, clique, ding, subida…).
//   02 Encaixar → mede onde fica o PICO de cada gravação e corta o som em volta dele, para
//                 que a batida caia exatamente no instante do evento (corte, zoom, palavra).
//   03 Escutar  → confere cada gravação pelo som (envelope, ataque, duração, cauda) antes de
//                 usar: impacto tem de bater seco, whoosh tem de crescer e passar, subida tem
//                 de crescer até o fim. O que não passa é descartado (fica o sintetizado).
// Módulo PURO (contas só sobre as amostras) — usado pelo servidor e pelos testes.

/**
 * Tipos de som real. q = buscas (inglês, o acervo é quase todo em inglês); dur = duração
 * aceitável da gravação inteira; shape = como o som tem de soar; pre/post = quanto do som
 * fica antes e depois do pico depois do encaixe (s).
 */
export const REAL_KINDS = {
  whoosh: { label: 'Whoosh (passagem)', q: ['whoosh', 'swoosh', 'whoosh transition'], dur: [0.25, 4], shape: 'swell', pre: 0.9, post: 0.7 },
  swipe: { label: 'Swipe (deslizar)', q: ['swipe', 'swish', 'whoosh short'], dur: [0.12, 2.5], shape: 'swell', pre: 0.35, post: 0.35 },
  impact: { label: 'Impacto', q: ['cinematic impact', 'impact hit', 'boom hit'], dur: [0.15, 6], shape: 'hit', pre: 0.03, post: 2.2 },
  thud: { label: 'Batida grave', q: ['thud', 'thump', 'low hit'], dur: [0.08, 3], shape: 'hit', pre: 0.02, post: 0.9 },
  pop: { label: 'Pop', q: ['pop', 'bubble pop', 'cork pop'], dur: [0.03, 1.5], shape: 'hit', pre: 0.01, post: 0.35 },
  click: { label: 'Clique', q: ['mouse click', 'click', 'button click'], dur: [0.02, 1.2], shape: 'hit', pre: 0.005, post: 0.2 },
  ding: { label: 'Ding (sucesso)', q: ['ding', 'bell ding', 'notification ding'], dur: [0.15, 4], shape: 'hit', pre: 0.01, post: 1.6 },
  riser: { label: 'Subida (riser)', q: ['riser', 'whoosh rise', 'tension rise'], dur: [0.8, 8], shape: 'rise', pre: 3, post: 0.15 },
  sparkle: { label: 'Brilho', q: ['sparkle', 'magic shimmer', 'chime sparkle'], dur: [0.2, 4], shape: 'any', pre: 0.4, post: 1.2 },
};

// Som do catálogo (id) → tipo de som real. Teclas (tick/typing/cn-key) e sons engraçados ou
// muito específicos (moeda, laser, buzzer…) ficam como estão; os do pacote em arquivo (p-…)
// já são gravações reais.
const KIND_IDS = {
  whoosh: ['whoosh', 'swoosh', 'whip', 'whooshdown', 'pr-air', 'pr-out', 'mi-air', 'cn-whoosh', 'cg-whoosh', 'mk-card'],
  swipe: ['swipe', 'bk-swipe', 'az-stroke', 'cn-swipe', 'cg-pen'],
  impact: ['impact', 'boom', 'cn-impact', 'punch', 'bassdrop'],
  thud: ['thud', 'bk-hit', 'kick', 'pr-hit'],
  pop: ['pop', 'cn-pop', 'mi-pop', 'az-pop', 'cg-pop', 'bubble'],
  click: ['click', 'cg-click', 'mi-tick', 'rl-tick', 'bk-slice'],
  ding: ['ding', 'notify', 'mi-ding', 'az-ding', 'cg-ding', 'mk-chime', 'chime', 'success'],
  riser: ['riser', 'pr-rise', 'mi-rise', 'sweepup'],
  sparkle: ['sparkle', 'bling', 'pr-shine', 'mi-shine', 'az-end', 'magic'],
};
const TYPE_TO_KIND = Object.fromEntries(Object.entries(KIND_IDS).flatMap(([k, ids]) => ids.map((id) => [id, k])));

/** Tipo de som real para um som do catálogo (ou null = mantém o som do catálogo). */
export function realKindOf(type) {
  return TYPE_TO_KIND[type] || null;
}

const db = (x) => 20 * Math.log10(Math.max(1e-9, x));

/** Envelope RMS em quadros de `hop` segundos. → Float32Array */
export function envelope(samples, sr, hop = 0.01) {
  const n = Math.max(1, Math.round(sr * hop));
  const frames = Math.max(1, Math.ceil(samples.length / n));
  const env = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let s = 0;
    const a = f * n;
    const b = Math.min(samples.length, a + n);
    for (let i = a; i < b; i++) s += samples[i] * samples[i];
    env[f] = Math.sqrt(s / Math.max(1, b - a));
  }
  return env;
}

/**
 * Mede uma gravação (mono, -1..1).
 * → { dur, apex (s, onde está o pico do envelope), start (s, onde o som começa de fato),
 *     end (s, onde a cauda some), peakDb, attack (s, de 10% ao pico), riseRatio (energia da
 *     2ª metade ÷ 1ª metade até o pico), tailDrop (dB entre o pico e o fim), zcr (brilho) }
 */
export function analyzeClip(samples, sr, hop = 0.01) {
  const dur = samples.length / sr;
  const env = envelope(samples, sr, hop);
  let peak = 0;
  let pi = 0;
  for (let i = 0; i < env.length; i++) if (env[i] > peak) { peak = env[i]; pi = i; }
  let maxAbs = 0;
  for (let i = 0; i < samples.length; i++) { const v = Math.abs(samples[i]); if (v > maxAbs) maxAbs = v; }
  const floor = peak * 10 ** (-40 / 20); // −40 dB do pico = silêncio
  let si = 0;
  while (si < pi && env[si] < floor) si++;
  let ei = env.length - 1;
  while (ei > pi && env[ei] < floor) ei--;
  // ataque: do primeiro quadro acima de 10% do pico até o pico
  const p10 = peak * 0.1;
  let ai = pi;
  while (ai > si && env[ai - 1] >= p10) ai--;
  // crescimento antes do pico: energia da 2ª metade ÷ 1ª metade (subida > 1)
  const mid = Math.floor((si + pi) / 2);
  let e1 = 0;
  let e2 = 0;
  for (let i = si; i < mid; i++) e1 += env[i] * env[i];
  for (let i = mid; i <= pi; i++) e2 += env[i] * env[i];
  const last = env[env.length - 1];
  // brilho (taxa de cruzamentos por zero em volta do pico)
  const c0 = Math.max(0, Math.round((pi * hop - 0.05) * sr));
  const c1 = Math.min(samples.length, Math.round((pi * hop + 0.05) * sr));
  let z = 0;
  for (let i = c0 + 1; i < c1; i++) if ((samples[i] >= 0) !== (samples[i - 1] >= 0)) z++;
  return {
    dur: +dur.toFixed(3),
    apex: +((pi + 0.5) * hop).toFixed(3),
    start: +(si * hop).toFixed(3),
    end: +Math.min(dur, (ei + 1) * hop).toFixed(3),
    peakDb: +db(maxAbs).toFixed(1),
    attack: +((pi - ai) * hop).toFixed(3),
    riseRatio: +(e1 > 0 ? e2 / e1 : (e2 > 0 ? 99 : 1)).toFixed(2),
    tailDrop: +(db(peak) - db(last)).toFixed(1),
    zcr: +(z / Math.max(1e-3, (c1 - c0) / sr)).toFixed(0),
  };
}

/**
 * 03 Escutar — confere se a gravação soa como o tipo pedido.
 * → { ok, score (0–1), why: [motivos de recusa] }
 */
export function listenCheck(feat, kind) {
  const k = REAL_KINDS[kind];
  const why = [];
  if (!k || !feat) return { ok: false, score: 0, why: ['tipo desconhecido'] };
  if (feat.peakDb < -35) why.push('baixo demais (quase silêncio)');
  if (feat.dur < k.dur[0]) why.push('curto demais');
  if (feat.dur > k.dur[1] * 3) why.push('longo demais (parece ambiente/música)');
  // o som tem de acabar: sem cair pelo menos 12 dB do pico até o fim é um loop/ambiente
  if (feat.tailDrop < 12 && feat.end >= feat.dur - 0.02) why.push('não termina (loop ou ambiente)');
  const soundLen = Math.max(0.01, feat.end - feat.start);
  const at = (feat.apex - feat.start) / soundLen; // onde o pico fica dentro do som (0–1)
  let score = 1;
  if (k.shape === 'hit') {
    if (feat.attack > 0.08) why.push('ataque mole (não bate seco)');
    if (at > 0.45) why.push('o pico vem tarde demais para um impacto');
    score -= Math.min(0.5, feat.attack * 4);
  } else if (k.shape === 'swell') {
    if (feat.attack < 0.03) why.push('começa de uma vez (não é passagem)');
    if (at < 0.12 || at > 0.9) why.push('o som não cresce e passa');
    score -= Math.abs(at - 0.55) * 0.6;
  } else if (k.shape === 'rise') {
    if (at < 0.5) why.push('não cresce até o fim (não é subida)');
    if (feat.riseRatio < 1.4) why.push('crescimento fraco');
    score -= Math.max(0, 0.8 - at) * 0.8;
  }
  // duração dentro da faixa ideal vale ponto
  if (feat.dur > k.dur[1]) score -= 0.15;
  return { ok: why.length === 0, score: +Math.max(0, Math.min(1, score)).toFixed(2), why };
}

/**
 * 02 Encaixar — o trecho da gravação que entra no vídeo e o adiantamento (lead):
 * o som começa `lead` segundos antes do evento para o pico cair exatamente nele.
 * → { from, to, lead, fadeIn, fadeOut }
 */
export function fitWindow(feat, kind) {
  const k = REAL_KINDS[kind] || REAL_KINDS.whoosh;
  const from = Math.max(feat.start, feat.apex - k.pre, 0);
  const to = Math.min(feat.end + 0.05, feat.apex + k.post, feat.dur);
  const lead = Math.max(0, feat.apex - from);
  return {
    from: +from.toFixed(3),
    to: +Math.max(from + 0.02, to).toFixed(3),
    lead: +lead.toFixed(3),
    fadeIn: +Math.min(0.006, lead / 2).toFixed(3),
    fadeOut: +Math.min(0.12, Math.max(0.01, (to - feat.apex) * 0.4)).toFixed(3),
  };
}

const words = (s) => String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const BAD = /\b(loop|ambien|ambience|music|song|voice|speech|talk|field|recording|atmos|drone|bgm|beat)\b/;

/** 01 Buscar — ordena os resultados da busca para o tipo (nome/tags + duração). */
export function rankReal(cands, kind) {
  const k = REAL_KINDS[kind];
  if (!k) return [];
  const want = new Set(k.q.flatMap(words));
  const scored = [];
  for (const c of cands || []) {
    if (!c?.preview || !(c.dur > 0)) continue;
    if (c.dur < k.dur[0] * 0.8 || c.dur > k.dur[1] * 3) continue;
    const text = `${c.name || ''} ${(c.tags || []).join(' ')}`.toLowerCase();
    if (BAD.test(text)) continue;
    let s = 0;
    for (const w of words(text)) if (want.has(w)) s += 1;
    if (c.dur >= k.dur[0] && c.dur <= k.dur[1]) s += 1;
    scored.push({ c, s });
  }
  return scored.sort((a, b) => b.s - a.s || a.c.dur - b.c.dur).map((x) => x.c);
}
