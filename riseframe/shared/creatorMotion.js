// Estilo "Criador": o motion dos Reels de criador profissional (referência enviada pelo dono):
// a pessoa sempre na tela e a fala virando tipografia por cima, no ritmo das palavras:
// - palavra-chave GRANDE em verde-limão com brilho; as de ligação pequenas e brancas encaixadas
//   em volta (o bloco da "Legenda em bloco", shared/kinetic.js clusterCaptionPlan);
// - fala negativa ("está falhando", "erro", "nunca") → traço vermelho riscando a palavra-chave;
// - frases mais fortes → a câmera dá um zoom no rosto (o rosto fica no lugar), com um anel de luz
//   em volta da cabeça, desfoque de movimento na ida e na volta e o som do movimento;
// - perguntas/dúvidas ("o que falar?", "como transformar…") → cartões de alerta vermelhos de vidro
//   empilhados, com o visor de gravação (REC e cantos) enquanto estão na tela;
// - de vez em quando uma seta desenhada apontando a palavra;
// - sons: ar/batida nas entradas, risco, alerta, e os momentos fortes para a trilha bater.
// Tudo vira camadas normais do editor (textos, formas, imagens, quadros-chave do vídeo, efeitos
// de vídeo e sons) — editável e igual na prévia e no render. Puro.
import { clusterCaptionPlan, textWidthEm } from './kinetic.js';
import { premiumSfx } from './autoMoments.js';

export const CREATOR_LOOK = { key: '#D8FF3C', glow: '#C6FF1A', small: '#FFFFFF', strike: '#FF2B3A', alert: '#FF3B4E', alertBg: '#2A090E', ring: '#F6E7C1' };
const NEG = /(?<!\p{L})(n[aã]o|nunca|falh\w*|erro\w*|errad\w*|problema\w*|pior|perd\w*|ruim|pare|parar|fracass\w*|jamais|ningu[eé]m|nada|sem resultado|dif[ií]cil)(?!\p{L})/iu;
const ASK = /(?<!\p{L})(o que|como|por ?que|qual|quais|quando|onde|quem|ser[aá] que)(?!\p{L})/iu;

const r3 = (v) => +Number(v).toFixed(3);
const r4 = (v) => +Number(v).toFixed(4);
const clampN = (v, a, b) => Math.max(a, Math.min(b, v));

/** Escala do zoom no rosto pelo tamanho dele (o rosto vira ~28 % da altura do quadro). Puro. */
export function creatorZoom(faceH) {
  const h = Number(faceH);
  return r3(h > 0.02 ? clampN(0.28 / h, 1.22, 1.6) : 1.35);
}

/**
 * Plano do estilo Criador.
 * @param {object} p
 * @param {Array} p.segments frases com palavras (tempo do vídeo)
 * @param {number} p.dur duração
 * @param {{x:number,y:number,h?:number}|null} [p.face] rosto no quadro (0–1); sem rosto: centro-alto
 * @returns {{scenes, layers, elements, sfx, keys, fx, hits}}
 */
export function creatorPlan({ segments, dur, aspect = 9 / 16, face = null, amount = 'chave', existing = [], available = null } = {}) {
  const total = Number(dur) || 0;
  const base = clusterCaptionPlan({ segments, dur, aspect, existing, amount });
  const C = CREATOR_LOOK;
  const words = (segments || []).flatMap((s) => s.words || []).filter((w) => !w.removed && Number.isFinite(Number(w.start)));
  const layers = [];
  const elements = [];
  const sfx = [];
  const keys = [];
  const fx = [];
  const hits = [];
  const snd = (t, kind, why, vol = 1) => { const s = premiumSfx(kind, available); if (s) sfx.push({ t: r3(Math.max(0, t)), type: s.type, volume: r3(s.volume * vol), why }); };
  const pick = (ids) => ids.find((x) => !available || available.has(x)) || null;
  const fxOf = { x: clampN(face?.x ?? 0.5, 0.2, 0.8), y: clampN(face?.y ?? 0.34, 0.18, 0.6) };
  const Z = creatorZoom(face?.h);
  // força de cada bloco: números e palavras fortes, mais palavras-chave
  const sceneInfo = base.scenes.map((sc, i) => {
    const ls = base.layers.filter((l) => l.scene === i + 1);
    const ks = ls.filter((l) => l.size > 0.03);
    const text = ls.map((l) => l.text).join(' ');
    const ws = words.filter((w) => w.start >= sc.start - 0.05 && w.start < sc.end);
    const neg = NEG.test(text);
    const ask = /\?/.test(text) || ASK.test(ws.slice(0, 3).map((w) => w.word).join(' '));
    const strength = ks.length + (/\d/.test(text) ? 3 : 0) + (neg ? 1 : 0) + ws.length * 0.05;
    return { sc, i, ls, ks, text, ws, neg, ask, strength };
  });
  // zoom no rosto: os blocos mais fortes, espaçados (~1 a cada 7 s), longe das perguntas
  const punchIdx = new Set();
  const every = amount === 'muitos' ? 5 : 7;
  const limit = Math.max(1, Math.round((total || 30) / every));
  for (const s of [...sceneInfo].sort((a, b) => b.strength - a.strength)) {
    if (punchIdx.size >= limit) break;
    if (s.ask || s.sc.end - s.sc.start < 0.9) continue;
    if ([...punchIdx].some((j) => Math.abs(sceneInfo[j].sc.start - s.sc.start) < every * 0.7)) continue;
    punchIdx.add(s.i);
  }
  // perguntas em sequência viram uma pilha de cartões (até 3), com o visor de gravação
  let alertRun = null;
  let arrows = 0;
  for (const s of sceneInfo) {
    const { sc, i, ls, ks } = s;
    if (s.ask) {
      if (!alertRun || sc.start - alertRun.end > 1.2 || alertRun.n >= 3) alertRun = { start: sc.start, end: sc.end, n: 0, items: [] };
      alertRun.items.push(s);
      alertRun.n++;
      alertRun.end = sc.end;
      s.run = alertRun;
      continue;
    }
    // tipografia: chave limão com brilho, pequenas brancas
    for (const l of ls) {
      const key = l.size > 0.03;
      layers.push(key
        ? { ...l, color: C.key, shadow: true, shadowColor: C.glow, shadowOpacity: 0.55, shadowDist: 0, shadowAngle: 90, shadowBlur: 0.016, animIn: 'palavras-escala', animInDur: 0.32 }
        : { ...l, color: C.small, animIn: 'palavras-desfoque' });
    }
    if (ks[0]) snd(ks[0].start, 'strong', 'palavra-chave entrando', 0.7);
    // traço vermelho riscando a palavra-chave na fala negativa
    // (risca o assunto — "conteúdo" em "seu conteúdo está falhando" —, nunca a própria palavra negativa)
    const strikeKey = ks.find((k) => !NEG.test(k.text));
    if (s.neg && strikeKey) {
      const k = strikeKey;
      const negW = s.ws.find((w) => NEG.test(String(w.word))) || null;
      const t0 = r3(Math.min(sc.end - 0.3, Math.max(k.start + 0.25, negW ? negW.start : k.start + 0.35)));
      const wFrac = (textWidthEm(k.text, 'inter-900', -40) * k.size) / aspect;
      layers.push({
        kind: 'shape', shape: 'rect', x: k.x, y: r4(k.y + k.size * 0.04), w: r4(Math.min(0.95, wFrac * 1.1)), h: r4(Math.max(0.006, k.size * 0.12)), rot: -6,
        color: C.strike, radius: 1, start: t0, end: r3(sc.end), animIn: 'none', animOut: 'fade', reveal: 'left', animInDur: 0.24, scene: i + 1,
        shadow: true, shadowColor: '#000000', shadowOpacity: 0.35, shadowDist: 0.002, shadowAngle: 90, shadowBlur: 0.004,
      });
      const sw = pick(['p-transicao-swipe-glass', 'swoosh', 'whoosh']);
      if (sw) sfx.push({ t: t0, type: sw, volume: 0.55, why: 'risco na palavra' });
    }
    // zoom no rosto com anel de luz
    if (punchIdx.has(i)) {
      const a = r3(Math.max(0.05, sc.start));
      const b = r3(Math.min(total - 0.3, Math.max(a + 0.9, sc.end - 0.05)));
      const off = { x: r4((fxOf.x - 0.5) * (1 - Z)), y: r4((fxOf.y - 0.5) * (1 - Z)), rot: 0 };
      keys.push({ t: a, scale: 1, x: 0, y: 0, rot: 0, eo: true }, { t: r3(a + 0.22), scale: Z, ...off, ei: true, hold: true },
        { t: b, scale: Z, ...off, eo: true }, { t: r3(b + 0.28), scale: 1, x: 0, y: 0, rot: 0, ei: true, hold: true });
      fx.push({ start: a, end: r3(a + 0.24), effect: 'motionblur' }, { start: b, end: r3(b + 0.28), effect: 'motionblur' });
      const d = clampN((face?.h ? face.h : 0.15) * Z * 1.85, 0.26, 0.5); // diâmetro (fração da altura)
      // anel nítido + halo largo e transparente (sombra de forma vazada sairia cheia no render)
      const ring = (sw, op, inDur) => ({
        kind: 'shape', shape: 'ellipse', x: r4(fxOf.x), y: r4(fxOf.y), w: r4(d / aspect), h: r4(d), fill: false,
        stroke: true, strokeColor: C.ring, strokeW: sw, color: C.ring, opacity: op, start: r3(a + 0.14), end: b, animIn: 'zoom', animOut: 'fade', animInDur: inDur, scene: i + 1,
      });
      layers.push(ring(0.014, 0.16, 0.34), ring(0.0035, 0.95, 0.3));
      snd(a, 'zoom', 'câmera aproximando', 1);
      snd(a + 0.22, 'hook', 'batida do zoom', 0.75);
      snd(b, 'zoom', 'câmera voltando', 0.6);
      hits.push(a);
      // o bloco de texto sai de cima do rosto: desce para baixo do anel (ou sobe, se não couber)
      const mine = layers.filter((l) => l.scene === i + 1 && !(l.shape === 'ellipse' && l.fill === false));
      const top = Math.min(...mine.map((l) => l.y - (l.size || l.h || 0) / 2));
      const bottom = Math.max(...mine.map((l) => l.y + (l.size || l.h || 0) / 2));
      const ringTop = fxOf.y - d / 2;
      const ringBot = fxOf.y + d / 2;
      if (top < ringBot + 0.015 && bottom > ringTop - 0.015) {
        const down = ringBot + 0.02 - top;
        const up = ringTop - 0.02 - bottom;
        const delta = bottom + down <= 0.94 ? down : top + up >= 0.06 ? up : down;
        for (const l of mine) l.y = r4(l.y + delta);
      }
    } else if (ks.length && arrows < Math.ceil(base.scenes.length / 4) && i % 3 === 1) {
      // seta desenhada apontando a palavra-chave
      const k = ks[ks.length - 1];
      const wFrac = (textWidthEm(k.text, 'inter-900', -40) * k.size) / aspect;
      elements.push({
        kind: 'image', mode: 'pip', above: true, layer: 12, element: 'doodles/arrow-curved', tint: C.key,
        cx: r3(clampN(k.x - wFrac / 2 - 0.04, 0.12, 0.88)), cy: r3(Math.min(0.9, k.y + k.size * 1.1)), scale: 0.18, rot: -20,
        start: r3(Math.min(sc.end - 0.3, k.start + 0.15)), duration: r3(Math.max(0.3, sc.end - k.start - 0.15)),
        animIn: 'grow', animOut: 'fade', animDur: 0.35, motion: 'float', motionSpeed: 1.2, motionAmp: 0.6,
      });
      arrows++;
    }
  }
  // cartões de alerta (perguntas): ⚠ na 1ª, ✕ nas seguintes; ficam até o fim da pilha
  const runs = [...new Set(sceneInfo.filter((s) => s.run).map((s) => s.run))];
  for (const run of runs) {
    const end = r3(Math.min(total, run.end + 0.4));
    run.items.forEach((s, k) => {
      const t0 = r3(Math.max(0, s.sc.start));
      const txt = s.ws.map((w) => String(w.word).trim()).join(' ').toLowerCase().replace(/[.!…]+$/u, '').slice(0, 42).trim();
      const label = /\?$/.test(txt) ? txt : `${txt}?`;
      const size = 0.023;
      const tw = (textWidthEm(label, 'inter-700', 0) * size) / aspect;
      const w = Math.min(0.86, tw + 0.13);
      const y = 0.64 + k * 0.068;
      const cx = 0.5;
      const iconX = cx - w / 2 + 0.05;
      layers.push(
        { kind: 'shape', shape: 'rect', x: cx, y: r4(y), w: r4(w), h: 0.052, radius: 0.35, color: C.alertBg, opacity: 0.82, stroke: true, strokeColor: C.alert, strokeW: 0.0012,
          shadow: true, shadowColor: C.alert, shadowOpacity: 0.35, shadowDist: 0, shadowAngle: 90, shadowBlur: 0.012, start: t0, end, animIn: 'slide-up', animOut: 'fade', animInDur: 0.28, scene: s.i + 1 },
        { kind: 'shape', shape: 'ellipse', x: r4(iconX), y: r4(y), w: r4(0.031 / aspect), h: 0.031, color: C.alert, start: t0, end, animIn: 'pop', animOut: 'fade', scene: s.i + 1 },
        { text: k === 0 ? '!' : '×', x: r4(iconX), y: r4(y), size: 0.024, font: 'inter', fontStyle: '900', tracking: 0, color: '#FFFFFF', align: 'center', box: 'none', stroke: false,
          start: t0, end, animIn: 'pop', animOut: 'fade', scene: s.i + 1 },
        { text: label, x: r4(iconX + 0.04 + tw / 2), y: r4(y), size, font: 'inter', fontStyle: '700', tracking: 0, color: '#FFE3E6', align: 'center', box: 'none', stroke: false,
          start: r3(t0 + 0.08), end, animIn: 'typewriter', animOut: 'fade', scene: s.i + 1 },
      );
      const al = pick(['p-notificacao-notification-glass', 'notify', 'mi-pop', 'pop']);
      if (al) sfx.push({ t: t0, type: al, volume: 0.55, why: 'alerta' });
    });
    // visor de gravação: REC piscando e cantos
    hudLayers(layers, r3(run.start), end, aspect);
    hits.push(r3(run.start));
  }
  // sons colados demais atrapalham: no máximo um a cada 0,12 s (fica o mais forte)
  sfx.sort((a, b) => a.t - b.t || b.volume - a.volume);
  const clean = [];
  for (const s of sfx) { const last = clean[clean.length - 1]; if (last && s.t - last.t < 0.12) { if (s.volume > last.volume) clean[clean.length - 1] = s; continue; } clean.push(s); }
  keys.sort((a, b) => a.t - b.t);
  return {
    scenes: base.scenes.map((sc) => ({ ...sc, theme: 'criador' })), layers, elements, sfx: clean,
    keys: keys.length ? [{ t: 0, scale: 1, x: 0, y: 0, rot: 0, hold: true }, ...keys] : [], fx, hits: hits.sort((a, b) => a - b),
  };
}

/** REC piscando + cantos de visor (o "modo gravação" da referência). */
function hudLayers(layers, start, end, aspect) {
  const m = 0.055;
  const arm = 0.06;
  const t = 0.0035;
  const white = '#FFFFFF';
  const ar = aspect;
  const bar = (x, y, w, h) => ({ kind: 'shape', shape: 'rect', x: r4(x), y: r4(y), w: r4(w), h: r4(h), color: white, opacity: 0.85, start, end, animIn: 'fade', animOut: 'fade' });
  for (const [cx, cy, sx, sy] of [[m, m * ar * 1.6, 1, 1], [1 - m, m * ar * 1.6, -1, 1], [m, 1 - m * ar * 1.6, 1, -1], [1 - m, 1 - m * ar * 1.6, -1, -1]]) {
    layers.push(bar(cx + (sx * arm) / 2, cy, arm, t * ar * 1.2));
    layers.push(bar(cx, cy + (sy * arm * ar) / 2, t, arm * ar));
  }
  layers.push({ kind: 'shape', shape: 'ellipse', x: r4(m + 0.03), y: r4(m * ar * 1.6 + 0.022), w: r4(0.012 / ar), h: 0.012, color: '#FF2B3A', start, end, animIn: 'fade', animOut: 'fade', motion: 'pulse', motionSpeed: 1.6, motionAmp: 1 });
  layers.push({ text: 'REC', x: r4(m + 0.072), y: r4(m * ar * 1.6 + 0.022), size: 0.016, font: 'inter', fontStyle: '700', tracking: 60, color: white, align: 'center', box: 'none', stroke: false, start, end, animIn: 'fade', animOut: 'fade' });
}
