// Presets de motion que viram QUADROS-CHAVE de verdade (como os presets do After Effects):
// aplicar "Fade Up", "Slow Zoom In", "Pop In"… grava quadros de posição/escala/rotação/
// opacidade na camada (texto, forma ou mídia), com a curva de cada trecho. Depois disso é
// animação comum: aparece na faixa de quadros, dá para mover, mudar a curva, copiar e salvar.
//
// Cada aplicação fica anotada em `kfFx` na camada (qual preset, onde, duração, direção,
// intensidade e curva) para poder ser REAJUSTADA (tira os quadros daquele trecho e grava de
// novo com os valores novos) ou TIRADA sem estragar o resto da animação. Presets em trechos
// diferentes (entrada no começo, saída no fim) ou em propriedades diferentes se combinam.
//
// Alguns presets não são quadros-chave porque o motor já tem a animação pronta e editável:
// entrada por letra/palavra/linha dos textos (`entry`), movimento contínuo (`motion`) e a
// revelação das formas (`reveal`). Eles mudam esses campos e seguem editáveis nas Propriedades.
//
// Os valores dos quadros seguem o modelo de cada camada (shared/animClip.js › animBase):
// textos/formas — posição x/y do centro (fração da tela), escala 1 = 100 %, graus, 0–1;
// mídias — posição cx/cy, escala = largura (fração da tela; tela cheia = 1). Puro.
import { kfValue, cleanLayerKf, LAYER_KF_PROPS } from './layerKeys.js';
import { animBase } from './animClip.js';

/** Categorias da biblioteca de presets. */
export const KFP_CATS = { texto: 'Texto', midia: 'Imagem e vídeo', grafico: 'Elementos gráficos' };

/** Curvas dos trechos (o gráfico de velocidade do quadro, cubic-bezier como no CSS). */
export const KFP_EASES = {
  suave: { label: 'Suave (chega devagar)', cb: [0.22, 1, 0.36, 1] },
  inout: { label: 'Suave nas duas pontas', cb: [0.45, 0, 0.55, 1] },
  linear: { label: 'Linear', cb: null },
  forte: { label: 'Forte', cb: [0.8, 0, 0.2, 1] },
  mola: { label: 'Passa do ponto (mola)', cb: [0.34, 1.56, 0.64, 1] },
};

/** Direções dos presets que andam. Em fração da tela. */
export const KFP_DIRS = { left: 'Da esquerda', right: 'Da direita', up: 'De baixo', down: 'De cima' };
const DIR_V = { left: [-1, 0], right: [1, 0], up: [0, 1], down: [0, -1] };

const ALL = ['text', 'shape', 'media'];
/**
 * Os presets. `at`: 'in' (começo da camada), 'out' (fim) ou 'whole' (a camada inteira).
 * `type`: 'kf' (quadros-chave), 'entry' (entrada por unidade do texto), 'motion' (contínuo),
 * 'reveal' (forma que se desenha). `dur` = duração padrão (s); `dirs` = direções aceitas.
 */
export const KF_PRESETS = [
  // ── Texto ──
  { id: 'fade-in', label: 'Fade In', cats: ['texto', 'midia', 'grafico'], type: 'kf', at: 'in', dur: 0.5, ease: 'inout', kinds: ALL },
  { id: 'fade-out', label: 'Fade Out', cats: ['texto', 'midia', 'grafico'], type: 'kf', at: 'out', dur: 0.5, ease: 'inout', kinds: ALL },
  { id: 'fade-up', label: 'Fade Up (sobe aparecendo)', cats: ['texto'], type: 'kf', at: 'in', dur: 0.6, ease: 'suave', kinds: ALL },
  { id: 'fade-down', label: 'Fade Down (desce aparecendo)', cats: ['texto'], type: 'kf', at: 'in', dur: 0.6, ease: 'suave', kinds: ALL },
  { id: 'slide-in', label: 'Slide In', cats: ['texto', 'midia'], type: 'kf', at: 'in', dur: 0.6, ease: 'suave', dirs: ['left', 'right', 'up', 'down'], dir: 'left', kinds: ALL },
  { id: 'slide-out', label: 'Slide Out', cats: ['texto', 'midia'], type: 'kf', at: 'out', dur: 0.5, ease: 'forte', dirs: ['left', 'right', 'up', 'down'], dir: 'right', kinds: ALL },
  { id: 'scale-pop', label: 'Scale Pop', cats: ['texto'], type: 'kf', at: 'in', dur: 0.45, ease: 'mola', kinds: ALL },
  { id: 'blur-reveal', label: 'Blur Reveal (do desfoque)', cats: ['texto'], type: 'entry', at: 'in', dur: 0.7, kinds: ['text'], patch: { animIn: 'blur-in' }, durField: 'animInDur' },
  { id: 'char-reveal', label: 'Character Reveal (letra a letra)', cats: ['texto'], type: 'entry', at: 'in', dur: 0.42, kinds: ['text'], patch: { animIn: 'letras-desfoque-subir' }, durField: 'letterDur' },
  { id: 'word-reveal', label: 'Word Reveal (palavra a palavra)', cats: ['texto'], type: 'entry', at: 'in', dur: 0.5, kinds: ['text'], patch: { animIn: 'palavras-desfoque-subir' }, durField: 'wordDur' },
  { id: 'line-reveal', label: 'Line Reveal (linha a linha)', cats: ['texto'], type: 'entry', at: 'in', dur: 0.6, kinds: ['text'], patch: { animIn: 'linhas-foco' }, durField: 'wordDur' },
  // ── Imagem e vídeo (também servem em textos e formas) ──
  { id: 'slow-zoom-in', label: 'Slow Zoom In', cats: ['midia'], type: 'kf', at: 'whole', ease: 'linear', kinds: ALL },
  { id: 'slow-zoom-out', label: 'Slow Zoom Out', cats: ['midia'], type: 'kf', at: 'whole', ease: 'linear', kinds: ALL },
  { id: 'pan-left', label: 'Pan para a esquerda', cats: ['midia'], type: 'kf', at: 'whole', ease: 'inout', kinds: ALL },
  { id: 'pan-right', label: 'Pan para a direita', cats: ['midia'], type: 'kf', at: 'whole', ease: 'inout', kinds: ALL },
  { id: 'push-in', label: 'Push In (aproxima)', cats: ['midia'], type: 'kf', at: 'in', dur: 1.2, ease: 'inout', kinds: ALL },
  { id: 'pull-out', label: 'Pull Out (afasta)', cats: ['midia'], type: 'kf', at: 'in', dur: 1.2, ease: 'inout', kinds: ALL },
  // ── Elementos gráficos ──
  { id: 'pop-in', label: 'Pop In', cats: ['grafico'], type: 'kf', at: 'in', dur: 0.4, ease: 'mola', kinds: ALL },
  { id: 'scale-in', label: 'Scale In', cats: ['grafico'], type: 'kf', at: 'in', dur: 0.5, ease: 'suave', kinds: ALL },
  { id: 'rotate-in', label: 'Rotate In', cats: ['grafico'], type: 'kf', at: 'in', dur: 0.6, ease: 'suave', kinds: ALL },
  { id: 'scale-out', label: 'Scale Out', cats: ['grafico'], type: 'kf', at: 'out', dur: 0.4, ease: 'forte', kinds: ALL },
  { id: 'float', label: 'Float (flutuar)', cats: ['grafico'], type: 'motion', at: 'whole', kinds: ALL, patch: { motion: 'float' } },
  { id: 'draw-on', label: 'Draw On (forma se desenha)', cats: ['grafico'], type: 'reveal', at: 'in', dur: 0.5, kinds: ['shape'], dirs: ['left', 'right', 'up'], dir: 'left' },
];
const BY_ID = Object.fromEntries(KF_PRESETS.map((p) => [p.id, p]));
export const kfPresetById = (id) => BY_ID[id] || null;

const KIND_LABEL = { text: 'textos', shape: 'formas', media: 'imagens e vídeos' };
// entradas "do bloco inteiro" dos textos/formas que um preset de entrada por quadros-chave
// substitui (senão seriam dois fades somados); as por letra/palavra/linha continuam juntas
const BLOCK_IN = ['fade', 'pop', 'zoom', 'slide-up', 'slide-left', 'blur-in', 'slide-down', 'grow', 'spin-in'];
const ID_RE = /^[\w-]{1,40}$/;
/** O preset de quadros-chave toca opacidade/escala/posição na entrada (ou na saída)? */
const touches = (keys) => ['opacity', 'scale', 'pos', 'rot'].some((p) => keys[p]);
const r4 = (v) => +Number(v).toFixed(4);
const num = (v, lo, hi, def) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : def);

/** Tipo da camada para os presets: 'text', 'shape' ou 'media' (áudio não anima). */
export function kfpKindOf(l, isMedia = false) {
  if (isMedia) return l?.kind === 'audio' ? null : 'media';
  return l?.kind === 'shape' ? 'shape' : 'text';
}
/** Duração da camada (s): mídias têm `duration`; textos/formas, start→end. */
const lenOf = (l, kind) => Math.max(0, kind === 'media' ? Number(l?.duration) || 0 : (Number(l?.end) || 0) - (Number(l?.start) || 0));

/**
 * O preset serve para esta camada? → null (serve) ou o motivo em português (não aplica calado).
 */
export function kfPresetBlock(preset, l, kind) {
  if (!preset) return 'Preset desconhecido.';
  if (!kind) return 'Selecione um texto, uma forma ou uma imagem/vídeo (áudio não tem movimento).';
  if (!preset.kinds.includes(kind)) return `"${preset.label}" é só para ${preset.kinds.map((k) => KIND_LABEL[k]).join(' e ')}.`;
  if (lenOf(l, kind) < 0.3) return 'A camada é curta demais para animar (menos de 0,3 s).';
  return null;
}

/** Opções do preset, limpas: duração, direção, intensidade, curva e atraso (escalonar). Puro. */
export function cleanKfpOpts(preset, opts = {}, len = 10) {
  const dirs = preset.dirs || [];
  const dur0 = preset.at === 'whole' ? len : num(opts.dur, 0.1, 5, preset.dur ?? 0.5);
  const delay = preset.at === 'in' ? num(opts.delay, 0, 30, 0) : 0;
  // nunca passa da camada: entrada/saída até 90 % dela (com o atraso)
  const dur = preset.at === 'whole' ? len : Math.max(0.05, Math.min(dur0, Math.max(0.05, len * 0.9 - delay)));
  return {
    dur: +dur.toFixed(3),
    dir: dirs.includes(opts.dir) ? opts.dir : preset.dir || null,
    amount: +num(opts.amount, 0.25, 3, 1).toFixed(2),
    ease: Object.hasOwn(KFP_EASES, opts.ease) ? opts.ease : preset.ease || 'suave',
    delay: +Math.min(delay, Math.max(0, len - 0.1)).toFixed(3),
  };
}

/**
 * Valores de "repouso" da camada no instante tRel (o que a animação já tem ali, ou o valor
 * parado): é para onde a entrada chega e de onde a saída parte. Puro.
 */
function restAt(l, kind, tRel) {
  const b = animBase(l, kind);
  const kf = l?.kf || {};
  const op0 = Number.isFinite(Number(l?.opacity)) ? Number(l.opacity) : 1;
  return {
    pos: kf.pos?.length ? kfValue(kf.pos, tRel) : b.pos,
    scale: kf.scale?.length ? kfValue(kf.scale, tRel) : b.scale,
    rot: kf.rot?.length ? kfValue(kf.rot, tRel) : b.rot,
    opacity: kf.opacity?.length ? kfValue(kf.opacity, tRel) : op0,
  };
}

/**
 * Quadros que o preset grava: { prop: [[tRel, valor], …] } entre t0 e t1 (relativos à camada).
 * `R0`/`R1` = repouso no começo/fim do trecho; `o` = opções limpas. Puro.
 */
function presetKeys(id, { R0, R1, o, kind }) {
  const a = o.amount;
  const big = (s, f) => r4(s * f);
  const dv = DIR_V[o.dir] || [0, 0];
  // distância das entradas que andam: um quarto da tela (mídia em tela cheia anda menos)
  const far = (kind === 'media' ? 0.35 : 0.25) * a;
  switch (id) {
    case 'fade-in': return { opacity: [[0, 0], [1, R1.opacity]] };
    case 'fade-out': return { opacity: [[0, R0.opacity], [1, 0]] };
    case 'fade-up': return { opacity: [[0, 0], [1, R1.opacity]], pos: [[0, [R1.pos[0], r4(R1.pos[1] + 0.06 * a)]], [1, R1.pos]] };
    case 'fade-down': return { opacity: [[0, 0], [1, R1.opacity]], pos: [[0, [R1.pos[0], r4(R1.pos[1] - 0.06 * a)]], [1, R1.pos]] };
    case 'slide-in': return { opacity: [[0, 0], [0.35, R1.opacity]], pos: [[0, [r4(R1.pos[0] + dv[0] * far), r4(R1.pos[1] + dv[1] * far)]], [1, R1.pos]] };
    case 'slide-out': return { opacity: [[0.65, R0.opacity], [1, 0]], pos: [[0, R0.pos], [1, [r4(R0.pos[0] - dv[0] * far), r4(R0.pos[1] - dv[1] * far)]]] };
    case 'scale-pop': return { opacity: [[0, 0], [0.3, R1.opacity]], scale: [[0, big(R1.scale, Math.max(0.05, 1 - 0.7 * a))], [1, R1.scale]] };
    case 'pop-in': return { opacity: [[0, 0], [0.25, R1.opacity]], scale: [[0, big(R1.scale, 0.05)], [1, R1.scale]] };
    case 'scale-in': return { opacity: [[0, 0], [1, R1.opacity]], scale: [[0, big(R1.scale, Math.max(0.1, 1 - 0.4 * a))], [1, R1.scale]] };
    case 'scale-out': return { opacity: [[0.5, R0.opacity], [1, 0]], scale: [[0, R0.scale], [1, big(R0.scale, Math.max(0.05, 1 - 0.7 * a))]] };
    case 'rotate-in': return { opacity: [[0, 0], [0.5, R1.opacity]], rot: [[0, r4(R1.rot - 90 * a)], [1, R1.rot]], scale: [[0, big(R1.scale, Math.max(0.1, 1 - 0.35 * a))], [1, R1.scale]] };
    case 'slow-zoom-in': return { scale: [[0, R0.scale], [1, big(R0.scale, 1 + 0.12 * a)]] };
    case 'slow-zoom-out': return { scale: [[0, big(R1.scale, 1 + 0.12 * a)], [1, R1.scale]] };
    case 'push-in': return { scale: [[0, R1.scale], [1, big(R1.scale, 1 + 0.25 * a)]] };
    case 'pull-out': return { scale: [[0, big(R1.scale, 1 + 0.25 * a)], [1, R1.scale]] };
    case 'pan-left':
    case 'pan-right': {
      // anda de um lado ao outro; mídia em tela cheia ganha um pouco de zoom para a borda não aparecer
      const s = id === 'pan-left' ? -1 : 1;
      const d = 0.05 * a;
      const zoomed = kind === 'media' ? big(R0.scale, 1 + 2 * d + 0.02) : null;
      return { pos: [[0, [r4(R0.pos[0] - s * d), R0.pos[1]]], [1, [r4(R0.pos[0] + s * d), R0.pos[1]]]], ...(zoomed ? { scale: [[0, zoomed], [1, zoomed]] } : {}) };
    }
    default: return {};
  }
}

/** Tira de uma lista os quadros dentro de [t0, t1] (com folga). Puro. */
const dropRange = (tr, t0, t1) => (tr || []).filter((k) => k.t < t0 - 0.015 || k.t > t1 + 0.015);

/**
 * Aplica o preset na camada → { patch } (campos a mudar) ou { error } (motivo, em português).
 * `opts`: { dur, dir, amount, ease, delay }. `isMedia`: a camada é uma mídia (faixa de vídeo).
 * Reaplicar o mesmo preset no mesmo lugar troca o anterior (não empilha). Puro.
 */
export function applyKfPreset(l, presetId, opts = {}, isMedia = false) {
  const preset = kfPresetById(presetId);
  const kind = kfpKindOf(l, isMedia);
  const block = kfPresetBlock(preset, l, kind);
  if (block) return { error: block };
  const len = lenOf(l, kind);
  const o = cleanKfpOpts(preset, opts, len);
  // o mesmo preset (ou outro no mesmo trecho e com as mesmas propriedades) sai antes
  let base = l;
  for (const fx of l.kfFx || []) if (fx.id === presetId && fx.at === preset.at) base = { ...base, ...removeKfFx(base, fx.uid).patch };
  const fxList = (base.kfFx || []).slice();
  const uid = `${presetId}-${Math.round(o.delay * 1000)}-${(fxList.length + 1).toString(36)}`;
  const note = { uid, id: presetId, at: preset.at, ...o };

  if (preset.type === 'entry') {
    const patch = { ...preset.patch, [preset.durField]: +Math.max(0.1, Math.min(preset.durField === 'animInDur' ? 3 : 1.5, o.dur)).toFixed(2) };
    return { patch: { ...patch, kfFx: [...fxList.filter((f) => kfPresetById(f.id)?.type !== 'entry'), { ...note, props: [] }] } };
  }
  if (preset.type === 'motion') {
    return { patch: { ...preset.patch, motionAmp: o.amount, kfFx: [...fxList.filter((f) => f.id !== presetId), { ...note, props: [] }] } };
  }
  if (preset.type === 'reveal') {
    return { patch: { reveal: o.dir || 'left', animInDur: +Math.min(3, o.dur).toFixed(2), kfFx: [...fxList.filter((f) => f.id !== presetId), { ...note, props: [] }] } };
  }

  // quadros-chave: o trecho do preset
  const t0 = preset.at === 'out' ? Math.max(0, len - o.dur) : preset.at === 'in' ? o.delay : 0;
  const t1 = preset.at === 'whole' ? len : Math.min(len, t0 + o.dur);
  const R0 = restAt(base, kind, t0);
  const R1 = restAt(base, kind, t1);
  const keys = presetKeys(presetId, { R0, R1, o, kind });
  const cb = KFP_EASES[o.ease]?.cb || null;
  const kf = { ...(base.kf || {}) };
  for (const [prop, list] of Object.entries(keys)) {
    let tr = dropRange(kf[prop], t0, t1);
    const own = list.map(([q, v], i) => {
      const k = { t: +(t0 + q * (t1 - t0)).toFixed(3), v };
      // a curva vale para o trecho que SAI do quadro (o último não tem trecho)
      if (cb && i < list.length - 1) k.cb = cb;
      return k;
    });
    // o que já havia ANTES do trecho segura o valor até ele (sem rampa por cima da entrada)
    tr = [...tr, ...own].sort((x, y) => x.t - y.t);
    kf[prop] = tr;
  }
  const clean = cleanLayerKf(kf, isMedia ? 30 : 160, { curves: true });
  const patch = { kf: clean || undefined };
  // entrada/saída por quadros-chave substitui a entrada/saída simples (guarda a antiga para o ✕)
  const fxNote = { ...note, t0: +t0.toFixed(3), t1: +t1.toFixed(3), props: Object.keys(keys) };
  if (preset.at === 'in' && touches(keys)) {
    const cur = base.animIn;
    if (cur && cur !== 'none' && (kind === 'media' || BLOCK_IN.includes(cur)) && ID_RE.test(cur)) { patch.animIn = 'none'; fxNote.prevIn = cur; }
  }
  if (preset.at === 'out' && touches(keys)) {
    const cur = base.animOut;
    if (cur && cur !== 'none' && ID_RE.test(cur)) { patch.animOut = 'none'; fxNote.prevOut = cur; }
  }
  return { patch: { ...patch, kfFx: [...fxList, fxNote] } };
}

/**
 * Tira um preset aplicado (pelo `uid` anotado em kfFx): apaga os quadros dele (o trecho
 * t0–t1 nas propriedades que ele gravou) ou volta o campo que ele mudou. O resto da animação
 * fica como estava. → { patch }. Puro.
 */
export function removeKfFx(l, uid) {
  const fx = (l?.kfFx || []).find((f) => f.uid === uid);
  if (!fx) return { patch: {} };
  const rest = (l.kfFx || []).filter((f) => f.uid !== uid);
  const preset = kfPresetById(fx.id);
  const patch = { kfFx: rest.length ? rest : undefined };
  if (!preset || preset.type === 'kf') {
    const kf = { ...(l.kf || {}) };
    for (const p of fx.props || []) {
      if (!LAYER_KF_PROPS.includes(p)) continue;
      const tr = dropRange(kf[p], fx.t0, fx.t1);
      if (tr.length) kf[p] = tr; else delete kf[p];
    }
    patch.kf = Object.keys(kf).length ? kf : undefined;
    // devolve a entrada/saída simples que o preset tinha desligado
    if (fx.prevIn && (l.animIn == null || l.animIn === 'none')) patch.animIn = fx.prevIn;
    if (fx.prevOut && (l.animOut == null || l.animOut === 'none')) patch.animOut = fx.prevOut;
  } else if (preset.type === 'entry') {
    Object.assign(patch, { animIn: 'fade', [preset.durField]: undefined });
  } else if (preset.type === 'motion') {
    Object.assign(patch, { motion: undefined, motionAmp: undefined });
  } else if (preset.type === 'reveal') {
    Object.assign(patch, { reveal: undefined });
  }
  return { patch };
}

/** Reajusta um preset aplicado com opções novas (tira e aplica de novo). Puro. */
export function retuneKfFx(l, uid, opts, isMedia = false) {
  const fx = (l?.kfFx || []).find((f) => f.uid === uid);
  if (!fx) return { error: 'Esse preset não está mais na camada.' };
  const without = { ...l, ...removeKfFx(l, uid).patch };
  return applyKfPreset(without, fx.id, { dur: fx.dur, dir: fx.dir, amount: fx.amount, ease: fx.ease, delay: fx.delay, ...opts }, isMedia);
}

/**
 * Atraso de cada camada ao aplicar o mesmo preset em várias (Staggered Reveal): a 1ª na
 * hora, as outras `gap` segundos depois da anterior, na ordem da tela (de cima para baixo,
 * da esquerda para a direita) ou do tempo. → Map(key → atraso em s). Puro.
 */
export function staggerDelays(layers, gap = 0.12, order = 'screen') {
  const g = num(gap, 0, 2, 0.12);
  const pos = (l) => (l.cx != null ? [Number(l.cx), Number(l.cy)] : [Number(l.x ?? 0.5), Number(l.y ?? 0.5)]);
  const sorted = layers.slice().sort((a, b) => (order === 'time'
    ? (Number(a.start) || 0) - (Number(b.start) || 0)
    : (pos(a)[1] - pos(b)[1]) || (pos(a)[0] - pos(b)[0])));
  return new Map(sorted.map((l, i) => [l.key, +(i * g).toFixed(3)]));
}

/** Anotações de presets limpas (vindas do cliente/projeto salvo). Puro. */
export function cleanKfFx(raw) {
  if (!Array.isArray(raw)) return undefined;
  const out = [];
  for (const f of raw.slice(0, 20)) {
    const p = kfPresetById(f?.id);
    if (!p || typeof f.uid !== 'string' || !/^[\w-]{1,60}$/.test(f.uid)) continue;
    const o = cleanKfpOpts(p, f, 600);
    out.push({ uid: f.uid, id: p.id, at: p.at, ...o, ...(ID_RE.test(f.prevIn) ? { prevIn: f.prevIn } : {}), ...(ID_RE.test(f.prevOut) ? { prevOut: f.prevOut } : {}), ...(p.type === 'kf' ? { t0: num(f.t0, 0, 100000, 0), t1: num(f.t1, 0, 100000, 0), props: (Array.isArray(f.props) ? f.props : []).filter((x) => LAYER_KF_PROPS.includes(x)) } : { props: [] }) });
  }
  return out.length ? out : undefined;
}
