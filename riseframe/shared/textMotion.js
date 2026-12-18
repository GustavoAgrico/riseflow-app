// Motion dos textos e formas da timeline, como já existe nas mídias (camadas):
//  - quadros-chave de Posição, Escala, Rotação e Opacidade (mesmas interpolações do Premiere:
//    Linear, Bezier, Ease In/Out, Manter), com o valor ABSOLUTO da propriedade (x/y em fração
//    da tela, escala do texto, graus, 0–1), contados a partir do começo da camada;
//  - movimento contínuo (flutuar, pulsar, balançar, girar…), o mesmo das mídias, com
//    velocidade e intensidade;
//  - duração da entrada e da saída (antes fixa em 0,35 s).
// A prévia (editor) e o render (texts.js) usam estas mesmas contas. Puro.
import { cleanLayerKf, kfValue, upsertKey } from './layerKeys.js';
import { ELEMENT_MOTIONS, elemMotionAt } from './elementMotion.js';
import { cleanKfFx } from './kfPresets.js';

export const TEXT_MOTIONS = ELEMENT_MOTIONS;
export const TEXT_ANIM_S = 0.35;
export const TEXT_MAX_KEYS = 160;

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
  // textos: até 160 quadros por propriedade (o render é em fatias, sem expressão do FFmpeg;
  // pulsar nas palavras/na batida gera muitos quadros)
  const kf = cleanLayerKf(l?.kf, TEXT_MAX_KEYS, { curves: true });
  if (kf) out.kf = kf;
  if (l?.motion && l.motion !== 'none' && Object.hasOwn(ELEMENT_MOTIONS, l.motion)) {
    out.motion = l.motion;
    if (l.motionSpeed != null) out.motionSpeed = +num(l.motionSpeed, 0.25, 3, 1).toFixed(2);
    if (l.motionAmp != null) out.motionAmp = +num(l.motionAmp, 0.2, 2, 1).toFixed(2);
  }
  if (Number(l?.animInDur) > 0) out.animInDur = +num(l.animInDur, 0.1, 3, TEXT_ANIM_S).toFixed(2);
  if (Number(l?.animOutDur) > 0) out.animOutDur = +num(l.animOutDur, 0.1, 3, TEXT_ANIM_S).toFixed(2);
  if (typeof l?.group === 'string' && /^[\w-]{1,40}$/.test(l.group)) out.group = l.group;
  // presets de motion aplicados (para reajustar/tirar depois — shared/kfPresets.js)
  const fx = cleanKfFx(l?.kfFx);
  if (fx) out.kfFx = fx;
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

// ── Animações completas num clique (entrada + movimento + saída) ─────────────────────────

/** Campos que formam a "animação" de um texto/forma (o que é salvo em "Meus movimentos"). */
export const ANIM_FIELDS = ['animIn', 'animInDur', 'animOut', 'animOutDur', 'motion', 'motionSpeed', 'motionAmp'];

/** Animações prontas: entrada, movimento contínuo e saída combinados. */
export const ANIM_PRESETS = [
  { id: 'ap-entra-flutua', label: 'Entra e flutua', patch: { animIn: 'slide-up', animInDur: 0.5, motion: 'float', animOut: 'fade', animOutDur: 0.4 } },
  { id: 'ap-pop-pulsa', label: 'Pop e pulsa', patch: { animIn: 'pop', animInDur: 0.4, motion: 'pulse', animOut: 'pop', animOutDur: 0.3 } },
  { id: 'ap-desliza-sobe', label: 'Desliza e sai subindo', patch: { animIn: 'slide-left', animInDur: 0.45, motion: 'drift', motionAmp: 0.6, animOut: 'slide-up', animOutDur: 0.4 } },
  { id: 'ap-zoom-respira', label: 'Zoom e respira', patch: { animIn: 'zoom', animInDur: 0.6, motion: 'breathe', animOut: 'zoom', animOutDur: 0.4 } },
  { id: 'ap-desfoque-elegante', label: 'Desfoque elegante', patch: { animIn: 'blur-in', animInDur: 0.8, motion: 'zoomloop', motionAmp: 0.5, animOut: 'blur', animOutDur: 0.6 } },
  { id: 'ap-gira-entra', label: 'Gira e balança', patch: { animIn: 'spin-in', animInDur: 0.5, motion: 'sway', motionAmp: 0.6, animOut: 'spin', animOutDur: 0.4 } },
  { id: 'ap-chama-atencao', label: 'Chama atenção', patch: { animIn: 'pop', animInDur: 0.35, motion: 'tada', animOut: 'fade', animOutDur: 0.3 } },
  { id: 'ap-impacto-treme', label: 'Impacto e treme', patch: { animIn: 'zoom', animInDur: 0.25, motion: 'shake', motionAmp: 0.4, animOut: 'grow', animOutDur: 0.3 } },
  { id: 'ap-quica', label: 'Entra quicando', patch: { animIn: 'slide-down', animInDur: 0.45, motion: 'hop', animOut: 'slide-down', animOutDur: 0.35 } },
  { id: 'ap-suave', label: 'Suave e discreto', patch: { animIn: 'fade', animInDur: 0.7, motion: 'drift-up', motionAmp: 0.5, animOut: 'fade', animOutDur: 0.7 } },
];

/** A animação atual de um texto/forma (para salvar como "Meu movimento"). Puro. */
export function animOf(l) {
  const out = {};
  for (const k of ANIM_FIELDS) if (l?.[k] != null && l[k] !== '') out[k] = l[k];
  return out;
}
/** Patch que aplica a animação (limpa o que ela não define: começa do zero). Puro. */
export function animPatch(a) {
  const out = {};
  for (const k of ANIM_FIELDS) out[k] = a?.[k] ?? (k === 'animIn' || k === 'animOut' ? 'none' : undefined);
  return out;
}

// ── Motion no ritmo: palavras faladas e batidas do áudio ─────────────────────────────────

/**
 * Batidas (ataques) do áudio a partir dos picos da forma de onda (`peaks` 0–1 espalhados por
 * `dur` segundos): onde o volume sobe de repente acima da média logo antes. Entre `from` e
 * `to`, com pelo menos `gap` s entre uma e outra. Puro.
 */
export function beatTimes(peaks, dur, { from = 0, to = Infinity, gap = 0.25, rise = 0.22, floor = 0.3 } = {}) {
  const n = peaks?.length || 0;
  if (!n || !(dur > 0)) return [];
  const dt = dur / n;
  const out = [];
  for (let i = 3; i < n; i++) {
    const t = i * dt;
    if (t < from || t > to) continue;
    const prev = (peaks[i - 1] + peaks[i - 2] + peaks[i - 3]) / 3;
    if (peaks[i] >= floor && peaks[i] - prev >= rise && (!out.length || t - out[out.length - 1] >= gap)) out.push(+t.toFixed(3));
  }
  return out;
}

/**
 * Quadros-chave de escala que "batem" nos instantes `times` (tempo do vídeo): sobe para
 * base×`amount` no instante e volta à base em `back` s (Ease Out), dentro da camada. Puro.
 */
export function pulseScaleKeys(l, times, { amount = 1.12, back = 0.18, base = null } = {}) {
  const b = Number(base ?? l?.scale) > 0 ? Number(base ?? l.scale) : 1;
  const len = Math.max(0, (Number(l.end) || 0) - (Number(l.start) || 0));
  let tr = [{ t: 0, v: b }];
  let last = -1;
  for (const T of [...times].sort((x, y) => x - y)) {
    const t = T - (Number(l.start) || 0);
    if (t < 0.02 || t > len - 0.05 || t - last < back + 0.04) continue;
    tr = upsertKey(tr, t - 0.02, b);
    tr = upsertKey(tr, t, +(b * amount).toFixed(4));
    tr[tr.length - 1] = { ...tr[tr.length - 1], eo: true };
    tr = upsertKey(tr, Math.min(len, t + back), b);
    last = t;
    if (tr.length >= TEXT_MAX_KEYS - 3) break;
  }
  return tr;
}

// ── Várias camadas: alinhar e distribuir (pelo centro de cada uma) ───────────────────────

/** Modos de alinhamento da seleção múltipla. */
export const ALIGN_MODES = {
  'h-center': 'Alinhar na mesma coluna (centros)',
  'v-center': 'Alinhar na mesma linha (centros)',
  'screen': 'Centralizar o conjunto na tela',
  'dist-h': 'Distribuir na horizontal',
  'dist-v': 'Distribuir na vertical',
};
/** Novas posições { key: { x, y } } das camadas `items` ([{ key, x, y }]). Puro. */
export function alignLayers(items, mode) {
  const list = (items || []).filter((l) => Number.isFinite(Number(l.x)) && Number.isFinite(Number(l.y)));
  const out = {};
  if (list.length < 2 && mode !== 'screen') return out;
  const xs = list.map((l) => Number(l.x));
  const ys = list.map((l) => Number(l.y));
  const r4 = (v) => +v.toFixed(4);
  if (mode === 'h-center') { const m = xs.reduce((a, b) => a + b, 0) / xs.length; for (const l of list) out[l.key] = { x: r4(m), y: Number(l.y) }; }
  if (mode === 'v-center') { const m = ys.reduce((a, b) => a + b, 0) / ys.length; for (const l of list) out[l.key] = { x: Number(l.x), y: r4(m) }; }
  if (mode === 'screen') {
    const dx = 0.5 - (Math.min(...xs) + Math.max(...xs)) / 2;
    const dy = 0.5 - (Math.min(...ys) + Math.max(...ys)) / 2;
    for (const l of list) out[l.key] = { x: r4(Number(l.x) + dx), y: r4(Number(l.y) + dy) };
  }
  if (mode === 'dist-h' || mode === 'dist-v') {
    const ax = mode === 'dist-h' ? 'x' : 'y';
    const sorted = [...list].sort((a, b) => Number(a[ax]) - Number(b[ax]));
    const a = Number(sorted[0][ax]);
    const b = Number(sorted[sorted.length - 1][ax]);
    sorted.forEach((l, i) => { out[l.key] = { x: Number(l.x), y: Number(l.y), [ax]: r4(a + ((b - a) * i) / (sorted.length - 1)) }; });
  }
  return out;
}

// ── Caminho do movimento (trajetória da posição animada) ────────────────────────────────

/**
 * Pontos do caminho da posição animada: `n` amostras entre o 1º e o último quadro de
 * posição (com as curvas de cada trecho) e os próprios quadros. null sem 2+ quadros. Puro.
 */
export function motionPath(l, n = 48) {
  const tr = l?.kf?.pos;
  if (!tr || tr.length < 2) return null;
  const a = tr[0].t;
  const b = tr[tr.length - 1].t;
  const pts = [];
  for (let k = 0; k <= n; k++) pts.push(kfValue(tr, a + ((b - a) * k) / n));
  return { pts, keys: tr.map((k, i) => ({ i, t: k.t, x: k.v[0], y: k.v[1], so: k.so || null, si: k.si || null })) };
}

/**
 * Liga/desliga a curva no quadro i do caminho (duplo clique no ponto). Com vizinhos dos dois
 * lados, alças suaves na direção anterior → próximo (Catmull-Rom); na ponta, uma alça
 * inclinada 35° para o caminho sair do reto. Puro.
 */
export function toggleCurveKey(track, i) {
  const k = track?.[i];
  if (!k || !Array.isArray(k.v)) return track;
  if (k.so || k.si) { const { so, si, ...rest } = k; return track.map((x, j) => (j === i ? rest : x)); }
  const r4 = (v) => +v.toFixed(4);
  const prev = track[i - 1]?.v;
  const next = track[i + 1]?.v;
  let so = null;
  let si = null;
  if (prev && next) {
    const d = [(next[0] - prev[0]) / 6, (next[1] - prev[1]) / 6];
    so = d; si = [-d[0], -d[1]];
  } else if (prev || next) {
    const o = prev || next;
    const c = Math.cos((35 * Math.PI) / 180);
    const sn = Math.sin((35 * Math.PI) / 180);
    const d = [(o[0] - k.v[0]) / 3, (o[1] - k.v[1]) / 3];
    const rotd = [d[0] * c - d[1] * sn, d[0] * sn + d[1] * c];
    if (next) so = rotd; else si = rotd;
  }
  const h = (v) => (v && (Math.abs(v[0]) > 1e-4 || Math.abs(v[1]) > 1e-4) ? [r4(v[0]), r4(v[1])] : null);
  so = h(so); si = h(si);
  if (!so && !si) return track;
  return track.map((x, j) => (j === i ? { ...x, ...(so ? { so } : {}), ...(si ? { si } : {}) } : x));
}

/**
 * Arrastar a alça `side` ('so' | 'si') do quadro i para o deslocamento [dx, dy]. Sem `free`,
 * a alça do outro lado espelha (curva suave, sem quina). Puro.
 */
export function setCurveHandle(track, i, side, d, free = false) {
  const k = track?.[i];
  if (!k) return track;
  const other = side === 'so' ? 'si' : 'so';
  const v = [+d[0].toFixed(4), +d[1].toFixed(4)];
  const n = { ...k, [side]: v };
  if (!free && k[other]) n[other] = [+(-d[0]).toFixed(4), +(-d[1]).toFixed(4)];
  return track.map((x, j) => (j === i ? n : x));
}

/** Patch de estilo que vale para várias camadas (sem posição, texto, tempo e quadros). Puro. */
export const MULTI_SKIP = ['x', 'y', 'text', 'kf', 'group', 'start', 'end', 'key', 'kind', 'count'];
export function sharedPatch(patch) {
  const out = {};
  for (const [k, v] of Object.entries(patch || {})) if (!MULTI_SKIP.includes(k)) out[k] = v;
  return out;
}
