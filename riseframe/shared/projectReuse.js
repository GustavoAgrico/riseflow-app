// "Reutilizar com outro vídeo": o projeto salvo vira a base de um vídeo novo. Fica tudo o que
// é do JEITO do vídeo (estilo da legenda, cor, efeitos, textos, imagens, sons, transições,
// motion, câmera, formato); sai o que é do CONTEÚDO do vídeo antigo (a fala, os cortes, as
// pausas, o volume por trecho, o B-roll escolhido para aquela fala). A legenda nova vem da
// transcrição do vídeo novo, no mesmo estilo. Puro (usado pelo editor e pelos testes).

/** O que passa para o vídeo novo (chaves do estado do editor). */
export const REUSE_KEYS = [
  'cap', 'colorLook', 'colorAdj', 'fx', 'voice', 'audioVolume', 'aspectSel', 'quality', 'reframeMode', 'framingMode',
  'focus', 'zoom', 'brollLayoutSel', 'imageSource', 'brollLibrary', 'brollMove', 'brollDepth', 'brollOn', 'cutBreaths', 'cutCoughs', 'pauseAuto', 'audiogram', 'headline',
  'textLayers', 'media', 'sfxMoments', 'fxMoments', 'transitions', 'transformKeys', 'zoomMoments', 'projMediaIds',
];
/** Fica de fora (é da fala/conteúdo do vídeo antigo). */
export const REUSE_SKIP = ['segments', 'cuts', 'keptPauses', 'keptNoises', 'gains', 'blanks', 'speedRanges', 'freezes', 'brollReview', 'vsplits',
  'cropRanges', 'fitRanges', 'volKeys', 'lead', 'v1Gaps', 'avLinked', 'aiCleaned', 'extraCaps', 'markers', 'cover', 'videoCrop', 'audioMute', 'speed', 'splitSwap', 'splitManual', 'laneHide', 'laneLock'];

/** Os dados do projeto que seguem para o vídeo novo. `dur` = duração do vídeo antigo. */
export function reuseData(state, dur) {
  const out = { reuse: true, dur: Number(dur) || 0 };
  for (const k of REUSE_KEYS) if (state && state[k] !== undefined && state[k] !== null) out[k] = state[k];
  // mídias da sequência antiga que não são camadas (o vídeo principal) não entram
  if (Array.isArray(out.media)) out.media = out.media.filter((m) => m && (m.mediaId || m.element || m.motionScene)).map(({ previewUrl, offline, ...m }) => m);
  // cena com fala embutida no motion: a cena acompanha a nova duração pelo início
  return out;
}

const r2 = (v) => +Number(v).toFixed(2);
const r3 = (v) => +Number(v).toFixed(3);

/**
 * Leva um tempo do vídeo antigo para o novo:
 * - o que cobre quase o vídeo todo (≥ 80 %) estica para o vídeo novo inteiro;
 * - o que fica nos últimos segundos (chamada final, logo) acompanha o FIM do vídeo novo;
 * - o resto fica no mesmo instante (e some se o vídeo novo acabar antes).
 * → { start, end } ou null (fica de fora)
 */
export function fitSpan(start, end, oldDur, newDur, { tail = 4 } = {}) {
  const s = Number(start) || 0;
  const e = Math.max(s, Number(end) || s);
  if (!(newDur > 0)) return null;
  if (oldDur > 0 && e - s >= oldDur * 0.8) return { start: 0, end: r3(newDur) };
  if (oldDur > 0 && s >= oldDur - tail && newDur !== oldDur) {
    const shift = newDur - oldDur;
    const ns = Math.max(0, s + shift);
    return { start: r3(ns), end: r3(Math.min(newDur, ns + (e - s))) };
  }
  if (s >= newDur - 0.1) return null;
  return { start: r3(s), end: r3(Math.min(newDur, e)) };
}

/** Os dados reaproveitados, com os tempos ajustados ao vídeo novo. */
export function fitReuse(data, newDur) {
  const d = { ...(data || {}) };
  const oldDur = Number(d.dur) || 0;
  const span = (a, b) => fitSpan(a, b, oldDur, newDur);
  const at = (t) => { const f = span(t, t); return f ? f.start : null; };
  if (Array.isArray(d.textLayers)) {
    d.textLayers = d.textLayers.map((l) => { const f = span(l.start, l.end); return f ? { ...l, start: r2(f.start), end: r2(Math.max(f.start + 0.2, f.end)) } : null; }).filter(Boolean);
  }
  if (Array.isArray(d.media)) {
    d.media = d.media.map((m) => {
      const f = span(m.start, Number(m.start) + Number(m.duration));
      if (!f) return null;
      const n = { ...m, start: r2(f.start), duration: r2(Math.max(0.2, f.end - f.start)) };
      // cena de motion: o desenho anda junto com o clipe
      if (m.motionScene && Number.isFinite(Number(m.motionScene.start))) {
        const shift = n.start - Number(m.start);
        n.motionScene = { ...m.motionScene, start: r3(Number(m.motionScene.start) + shift), end: r3(Number(m.motionScene.end) + shift) };
      }
      return n;
    }).filter(Boolean);
  }
  const pts = (list, key = 't') => (Array.isArray(list) ? list.map((x) => { const t = at(x[key]); return t == null ? null : { ...x, [key]: r3(t) }; }).filter(Boolean) : list);
  d.sfxMoments = pts(d.sfxMoments);
  d.transitions = pts(d.transitions);
  // câmera (quadros-chave do vídeo): ficam no mesmo instante; os do fim acompanham o fim
  d.transformKeys = pts(d.transformKeys);
  const spans = (list) => (Array.isArray(list) ? list.map((x) => { const f = span(x.start, x.end); return f ? { ...x, start: r3(f.start), end: r3(Math.max(f.start + 0.1, f.end)) } : null; }).filter(Boolean) : list);
  d.fxMoments = spans(d.fxMoments);
  d.zoomMoments = spans(d.zoomMoments);
  d.dur = newDur;
  return d;
}
