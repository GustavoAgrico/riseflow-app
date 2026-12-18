// Sound Design — composição automática: dos pedidos do plano (shared/soundPlan.js) e dos sons
// escolhidos (shared/soundRank.js) para CLIPES independentes por trilha (voz, música, ambiente,
// whooshes, impactos, foley, logo). Cada clipe é uma camada de áudio comum do editor: início,
// ponto de entrada no arquivo (offset), duração, ganho em dB, fades e se abaixa na fala.
//  - efeito: o PICO do som (medido na análise) cai no instante do evento; a subida termina nele;
//  - ganho: cada categoria tem um volume-alvo (LUFS) relativo à voz; o ganho = alvo − volume do arquivo;
//  - música: ponto de entrada escolhido para as BATIDAS caírem nos cortes/impactos; se a faixa é
//    curta, repete em trechos com crossfade (cada trecho é um clipe); fade no começo e no fim;
//  - música e ambiente abaixam na fala (ducking pela própria voz no render); efeitos não;
//  - colisão: dois sons na mesma trilha não se sobrepõem — o anterior é encurtado com fade ou sai;
//    no máximo 3 efeitos tocando juntos.
// Puro e determinístico: o servidor compõe, o editor recompõe uma trilha só, os testes conferem.
import { CATEGORIES, TRACKS } from './soundPlan.js';

/** Volume-alvo de cada categoria (LUFS integrado), com a voz em torno de -16. */
export const DEFAULT_MIX = {
  masterLufs: -14, voiceLufs: -16, musicDuck: 'medio', xfade: 1.5,
  targets: { music: -27, ambience: -33, whoosh: -25, transition: -24, riser: -25, impact: -21, logo: -20, foley_typing: -29, foley_click: -27 },
};

const r3 = (v) => +Number(v).toFixed(3);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const dbToGain = (db) => 10 ** (db / 20);
export { dbToGain };

/** Ganho (dB) de um clipe: alvo da categoria − volume medido do arquivo + ajuste da regra. */
export function clipGainDb(category, analysis = {}, ruleGainDb = 0, mix = DEFAULT_MIX) {
  const target = mix.targets?.[category] ?? -24;
  const lufs = Number(analysis.lufs);
  const base = Number.isFinite(lufs) && lufs > -70 ? target - lufs : 0;
  return r3(clamp(base + (Number(ruleGainDb) || 0), -30, 12));
}

/**
 * Ponto de entrada da música que mais coloca batidas em cima dos `hits` (cortes, impactos):
 * testa começar em cada batida para o 1º hit e conta quantos hits caem a ±tol de uma batida.
 * Respeita `minOffset` (pular a introdução) e deixa música suficiente quando possível. Puro.
 */
export function beatAlignOffset({ beats = [], hits = [], trackDur = 0, need = 0, minOffset = 0, tol = 0.07 } = {}) {
  const B = beats.map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  const H = hits.map(Number).filter(Number.isFinite).sort((a, b) => a - b).slice(0, 60);
  if (B.length < 4 || !H.length) return { offset: r3(Math.max(0, minOffset)), onBeat: 0, of: H.length };
  const maxOff = trackDur > need ? trackDur - need : Math.max(0, trackDur - 8);
  const near = (x) => {
    let lo = 0;
    let hi = B.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (B[m] < x) lo = m + 1; else hi = m; }
    return Math.min(Math.abs(B[lo] - x), lo > 0 ? Math.abs(B[lo - 1] - x) : Infinity);
  };
  let best = { offset: Math.max(0, minOffset), onBeat: -1 };
  for (const b of B) {
    const off = b - H[0];
    if (off < minOffset - 1e-6 || off > maxOff + 1e-6) continue;
    let n = 0;
    for (const h of H) if (h + off <= trackDur && near(h + off) <= tol) n += 1;
    if (n > best.onBeat || (n === best.onBeat && Math.abs(off - minOffset) < Math.abs(best.offset - minOffset))) best = { offset: off, onBeat: n };
  }
  return { offset: r3(best.offset), onBeat: Math.max(0, best.onBeat), of: H.length };
}

/**
 * Trechos de uma cama (música/ambiente) de `start` a `end` com um arquivo de `fileDur` s:
 * repete a partir de `loopFrom` com crossfade `xfade`. → [{ start, offset, duration, fadeIn, fadeOut }]
 */
export function bedSegments({ start = 0, end = 0, fileDur = 0, offset = 0, loopFrom = 0, xfade = 1.5, fadeIn = 1, fadeOut = 2.5 } = {}) {
  const segs = [];
  const total = end - start;
  if (!(total > 0) || !(fileDur > 0.5)) return segs;
  let t = start;
  let off = clamp(offset, 0, Math.max(0, fileDur - 0.5));
  for (let guard = 0; guard < 200 && t < end - 0.05; guard += 1) {
    const avail = fileDur - off;
    const first = segs.length === 0;
    const len = Math.min(avail, end - t);
    const last = t + len >= end - 0.05;
    segs.push({ start: r3(t), offset: r3(off), duration: r3(last ? end - t : len), fadeIn: r3(first ? fadeIn : xfade), fadeOut: r3(last ? Math.min(fadeOut, (end - t) / 2) : xfade) });
    if (last) break;
    t += Math.max(len - xfade, len * 0.5); // o próximo trecho entra antes de este acabar (crossfade)
    off = clamp(loopFrom, 0, Math.max(0, fileDur - xfade * 2 - 0.5));
  }
  return segs;
}

/** Onde o som "bate" dentro do arquivo (s): ataque para impactos/cliques, pico para o resto. */
export function hitPoint(category, an = {}) {
  if (['impact', 'logo', 'foley_click'].includes(category)) return Number(an.attackSec ?? an.peakAt) || 0;
  if (category === 'foley_typing') return 0;
  return Number(an.peakAt) || 0;
}

/**
 * A composição. `plan`: planSoundDesign. `picks`: { cues: { cueId: asset }, music: asset|null,
 * ambience: { ambId: asset } } (asset com `id`, `analysis`, `duration`). `ctx`: { duration,
 * speech, mix }. → { tracks, clips, report }
 */
export function composeSoundDesign(plan, picks = {}, ctx = {}) {
  const dur = Number(ctx.duration) || 0;
  const mix = { ...DEFAULT_MIX, ...(ctx.mix || {}), targets: { ...DEFAULT_MIX.targets, ...(ctx.mix?.targets || {}) } };
  const clips = [];
  const warnings = [];
  let n = 0;
  const id = (p) => `clip_${p}_${(n += 1)}`;
  // ── efeitos: o pico no instante do evento
  for (const cue of plan.cues || []) {
    const asset = picks.cues?.[cue.id];
    if (!asset) { warnings.push(`sem som elegível para ${cue.reason} em ${cue.t}s`); continue; }
    const an = asset.analysis || {};
    const fileDur = Number(an.duration || asset.duration) || 1;
    const cat = CATEGORIES[cue.category];
    const hp = hitPoint(cue.category, an);
    let start = cue.t - hp;
    let offset = 0;
    if (start < 0) { offset = Math.min(-start, fileDur - 0.05); start = 0; }
    const maxLen = cue.category === 'logo' ? 5 : cat.dur[1];
    const duration = Math.max(0.05, Math.min(fileDur - offset, maxLen, Math.max(0.05, dur - start)));
    const cut = duration < fileDur - offset - 0.02;
    clips.push({
      id: id(cue.track), track: cue.track, category: cue.category, cueId: cue.id, eventId: cue.eventId, assetId: asset.id,
      start: r3(start), offset: r3(offset), duration: r3(duration), gainDb: clipGainDb(cue.category, an, cue.gainDb, mix),
      fadeIn: 0, fadeOut: cut ? r3(Math.min(0.15, duration * 0.25)) : 0, duck: false,
      sync: { eventT: cue.t, hitAt: r3(hp), lands: r3(start - offset + hp) },
    });
  }
  // ── música: entrada nas batidas; repete com crossfade se a faixa for curta
  const report = { beatAlign: null, collisions: 0, dropped: 0, warnings };
  const music = plan.music?.enabled ? picks.music : null;
  if (plan.music?.enabled && !music) warnings.push('sem música elegível');
  if (music) {
    const an = music.analysis || {};
    const fileDur = Number(an.duration || music.duration) || 0;
    const hits = (plan.cues || []).filter((c) => ['transition', 'impact', 'logo'].includes(c.category)).map((c) => c.t);
    const ba = beatAlignOffset({ beats: an.beats || [], hits, trackDur: fileDur, need: dur, minOffset: Number(music.entryOffset) || 0 });
    report.beatAlign = ba;
    const firstBeat = (an.beats || []).find((b) => b > 0.2) || 0;
    const segs = bedSegments({ start: Number(plan.music.start) || 0, end: Number(plan.music.end) || dur, fileDur, offset: ba.offset, loopFrom: firstBeat, xfade: mix.xfade, fadeIn: 1, fadeOut: 2.5 });
    const g = clipGainDb('music', an, 0, mix);
    segs.forEach((s, i) => clips.push({ id: id('music'), track: 'music', category: 'music', cueId: null, eventId: null, assetId: music.id, ...s, gainDb: g, duck: true, loopIndex: i }));
  }
  // ── ambientes de cada cena calma
  for (const amb of plan.ambience || []) {
    const asset = picks.ambience?.[amb.id];
    if (!asset) { warnings.push(`sem ambiente elegível para a cena em ${amb.t}s`); continue; }
    const an = asset.analysis || {};
    const segs = bedSegments({ start: amb.t, end: amb.end, fileDur: Number(an.duration || asset.duration) || 0, offset: 0, loopFrom: 0, xfade: 1, fadeIn: 0.8, fadeOut: 0.8 });
    const g = clipGainDb('ambience', an, 0, mix);
    segs.forEach((s, i) => clips.push({ id: id('ambience'), track: 'ambience', category: 'ambience', cueId: null, eventId: amb.eventId, assetId: asset.id, ...s, gainDb: g, duck: true, loopIndex: i }));
  }
  const fixed = resolveCollisions(clips);
  report.collisions = fixed.collisions;
  report.dropped = fixed.dropped;
  const used = new Set(fixed.clips.map((c) => c.track));
  const tracks = Object.entries(TRACKS).filter(([k]) => k === 'voice' || used.has(k)).map(([key, t]) => ({ id: `trk_${key}`, key, label: t.label, order: t.order, gainDb: 0, muted: false, solo: false }));
  return { tracks, clips: fixed.clips.sort((a, b) => a.start - b.start || TRACKS[a.track].order - TRACKS[b.track].order), report, mix };
}

const PRIORITY = (c) => CATEGORIES[c.category]?.priority ?? 0;

/**
 * Sem sobreposição na mesma trilha (camas da mesma trilha podem cruzar no crossfade) e no máximo
 * 3 efeitos ao mesmo tempo. O de menor prioridade cede: é encurtado (com fade) se ainda sobra
 * 0,15 s, senão sai. → { clips, collisions, dropped }. Puro.
 */
export function resolveCollisions(input) {
  const clips = input.map((c) => ({ ...c }));
  let collisions = 0;
  let dropped = 0;
  const gone = new Set();
  const byTrack = {};
  for (const c of clips) (byTrack[c.track] ||= []).push(c);
  for (const [track, list] of Object.entries(byTrack)) {
    if (track === 'music' || track === 'ambience') continue; // crossfade entre trechos é de propósito
    list.sort((a, b) => a.start - b.start);
    for (let i = 1; i < list.length; i += 1) {
      const prev = list.slice(0, i).reverse().find((x) => !gone.has(x.id));
      const cur = list[i];
      if (!prev || prev.start + prev.duration <= cur.start + 0.02) continue;
      collisions += 1;
      const loser = PRIORITY(prev) > PRIORITY(cur) ? cur : prev;
      const keep = loser === prev ? cur : prev;
      if (loser === prev && cur.start - prev.start >= 0.15) {
        prev.duration = r3(cur.start - prev.start);
        prev.fadeOut = r3(Math.min(0.08, prev.duration / 3));
      } else {
        gone.add(loser.id);
        dropped += 1;
        if (loser === cur && keep) { /* o de antes fica inteiro */ }
      }
    }
  }
  // no máximo 3 efeitos ao mesmo tempo (os de menor prioridade saem)
  const fx = clips.filter((c) => !gone.has(c.id) && !['music', 'ambience'].includes(c.track)).sort((a, b) => a.start - b.start);
  for (const c of fx) {
    const at = fx.filter((x) => !gone.has(x.id) && x.start <= c.start && x.start + x.duration > c.start);
    if (at.length > 3) {
      const loser = at.sort((a, b) => PRIORITY(a) - PRIORITY(b) || b.start - a.start)[0];
      gone.add(loser.id);
      dropped += 1;
      collisions += 1;
    }
  }
  return { clips: clips.filter((c) => !gone.has(c.id)), collisions, dropped };
}

/** Faixa de busca de uma categoria (o que pedir ao acervo). */
export const queriesFor = (category) => CATEGORIES[category]?.queries || [category];
