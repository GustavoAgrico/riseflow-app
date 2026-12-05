// Motion dos textos e formas da timeline, como já existe nas mídias (camadas):
//  - quadros-chave de Posição, Escala, Rotação e Opacidade (mesmas interpolações do Premiere:
//    Linear, Bezier, Ease In/Out, Manter), com o valor ABSOLUTO da propriedade (x/y em fração
//    da tela, escala do texto, graus, 0–1), contados a partir do começo da camada;
//  - movimento contínuo (flutuar, pulsar, balançar, girar…), o mesmo das mídias, com
//    velocidade e intensidade;
//  - duração da entrada e da saída (antes fixa em 0,35 s).
// A prévia (editor) e o render (texts.js) usam estas mesmas contas. Puro.
import { cleanLayerKf, kfValue } from './layerKeys.js';
import { ELEMENT_MOTIONS, elemMotionAt } from './elementMotion.js';

export const TEXT_MOTIONS = ELEMENT_MOTIONS;
export const TEXT_ANIM_S = 0.35;

const num = (v, lo, hi, def) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : def);
const len = (l) => Math.max(0, (Number(l.end) || 0) - (Number(l.start) || 0));

/**
 * Duração da entrada e da saída (s): a escolhida (0,1–3 s) ou 0,35 s; nunca mais que metade
 * (escolhida) ou um terço (padrão) da duração da camada. Puro.
 */
export function textAnimDur(l) {
  const d = len(l);
  const pick = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.min(num(v, 0.1, 3, TEXT_ANIM_S), d / 2) : Math.min(TEXT_ANIM_S, d / 3));
  return { inS: Math.max(0, pick(l?.animInDur)), outS: Math.max(0, pick(l?.animOutDur)) };
}

/** A camada tem quadros-chave ou movimento contínuo? (no render vira "fatiada" no tempo) */
export function hasTextMotion(l) {
  const kf = l?.kf;
  const hasKf = kf && ['pos', 'scale', 'rot', 'opacity'].some((p) => kf[p]?.length);
  return Boolean(hasKf || (l?.motion && l.motion !== 'none' && Object.hasOwn(ELEMENT_MOTIONS, l.motion)));
}

/** Campos de motion de uma camada de texto/forma (vindos do cliente), normalizados. Puro. */
export function cleanTextMotionFields(l) {
  const out = {};
  const kf = cleanLayerKf(l?.kf);
  if (kf) out.kf = kf;
  if (l?.motion && l.motion !== 'none' && Object.hasOwn(ELEMENT_MOTIONS, l.motion)) {
    out.motion = l.motion;
    if (l.motionSpeed != null) out.motionSpeed = +num(l.motionSpeed, 0.25, 3, 1).toFixed(2);
    if (l.motionAmp != null) out.motionAmp = +num(l.motionAmp, 0.2, 2, 1).toFixed(2);
  }
  if (Number(l?.animInDur) > 0) out.animInDur = +num(l.animInDur, 0.1, 3, TEXT_ANIM_S).toFixed(2);
  if (Number(l?.animOutDur) > 0) out.animOutDur = +num(l.animOutDur, 0.1, 3, TEXT_ANIM_S).toFixed(2);
  if (typeof l?.group === 'string' && /^[\w-]{1,40}$/.test(l.group)) out.group = l.group;
  return out;
}

/**
 * A camada como está no instante tAbs (tempo do vídeo), com os quadros-chave aplicados:
 * x, y, scale, rot e opacity valem o que a animação manda naquele instante. Puro.
 */
export function textLayerAt(l, tAbs) {
  const kf = l?.kf;
  if (!kf) return l;
  const t = Number(tAbs) - (Number(l.start) || 0);
  const out = { ...l };
  if (kf.pos?.length) { const [x, y] = kfValue(kf.pos, t); out.x = x; out.y = y; }
  if (kf.scale?.length) out.scale = kfValue(kf.scale, t);
  if (kf.rot?.length) out.rot = kfValue(kf.rot, t);
  if (kf.opacity?.length) out.opacity = kfValue(kf.opacity, t);
  return out;
}

/**
 * Movimento contínuo da camada no instante tRel (s desde o começo dela).
 * → { dx, dy (fração da largura/altura), scale, rot (graus), alpha }. Puro.
 */
export function textMotionAt(l, tRel) {
  if (!l?.motion || l.motion === 'none') return { dx: 0, dy: 0, scale: 1, rot: 0, alpha: 1 };
  const m = elemMotionAt(l.motion, Math.max(0, tRel), { speed: Number(l.motionSpeed) || 1, amp: Number(l.motionAmp) || 1 });
  return { dx: m.dx || 0, dy: m.dy || 0, scale: (m.scale ?? 1) * (m.scaleX ? (m.scaleX + (m.scaleY ?? m.scaleX)) / 2 : 1), rot: m.rot || 0, alpha: m.alpha ?? 1 };
}

/**
 * Pose do motion em relação à camada parada (o desenho base), no instante tAbs:
 * deslocamento do ponto de ancoragem (fração da tela), escala e rotação multiplicadas/somadas
 * e opacidade relativa. É o que a prévia aplica como transformação do bloco e o render como
 * \move/\fscx/\frz/\fade em cada fatia. Puro.
 */
export function textMotionPose(l, tAbs) {
  const now = textLayerAt(l, tAbs);
  const m = textMotionAt(l, Number(tAbs) - (Number(l.start) || 0));
  const s0 = Number(l.scale) > 0 ? Number(l.scale) : 1;
  const o0 = Number.isFinite(Number(l.opacity)) && Number(l.opacity) > 0 ? Number(l.opacity) : 1;
  return {
    dx: (Number(now.x) - Number(l.x ?? 0.5)) + m.dx,
    dy: (Number(now.y) - Number(l.y ?? 0.5)) + m.dy,
    scale: ((Number(now.scale) > 0 ? Number(now.scale) : s0) / s0) * m.scale,
    rot: ((Number(now.rot) || 0) - (Number(l.rot) || 0)) + m.rot,
    alpha: Math.max(0, Math.min(1, ((Number.isFinite(Number(now.opacity)) ? Number(now.opacity) : o0) / o0) * m.alpha)),
  };
}

/**
 * Instantes das fatias do render para uma camada com motion: a cada 1/15 s (e nas pontas),
 * entre start e end. Cada fatia interpola linearmente a pose entre as suas pontas. Puro.
 */
export function motionSlices(l, step = 1 / 15) {
  const a = Number(l.start) || 0;
  const b = Number(l.end) || a;
  const n = Math.max(1, Math.ceil((b - a) / step - 1e-9));
  const out = [];
  for (let k = 0; k < n; k++) out.push([+(a + ((b - a) * k) / n).toFixed(4), +(a + ((b - a) * (k + 1)) / n).toFixed(4)]);
  return out;
}

/** Itens de "Movimentos" da biblioteca (aplicados no texto/forma/mídia selecionado). */
export const MOTION_PRESETS = Object.entries(ELEMENT_MOTIONS).filter(([id]) => id !== 'none').map(([id, label]) => ({ id, label }));
