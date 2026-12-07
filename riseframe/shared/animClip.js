// Copiar e colar a animação de uma camada para outra (como "Copiar/Colar atributos" do
// Premiere): quadros-chave (com curvas de velocidade e alças do caminho), movimento contínuo e,
// entre camadas do mesmo tipo, entrada/saída. Colar é RELATIVO: o caminho começa onde a
// camada de destino está, a escala vira proporção da escala dela e o giro soma ao dela —
// assim "entra deslizando" serve para qualquer camada, em qualquer lugar da tela.
// Textos/formas: posição x/y, escala 1 = 100 %. Mídias: posição cx/cy, escala = largura.
import { kfValue, LAYER_KF_PROPS } from './layerKeys.js';

const MOTION_FIELDS = ['motion', 'motionSpeed', 'motionAmp'];
const ANIM_FIELDS = {
  text: ['animIn', 'animOut', 'animInDur', 'animOutDur'],
  media: ['animIn', 'animOut', 'animDur', 'animEase'],
};

/**
 * Valores de repouso de uma camada (posição, escala, giro fixos — os de quando o cronômetro foi
 * ligado): a referência para colar relativo. Mídia em tela cheia: centro e largura inteira. Puro.
 */
export function animBase(l, kind) {
  if (kind === 'media') {
    const pip = l?.mode === 'pip';
    return { pos: pip ? [Number(l.cx ?? 0.5), Number(l.cy ?? 0.5)] : [0.5, 0.5], scale: pip ? Number(l.scale ?? 0.4) || 0.4 : 1, rot: Number(l?.rot) || 0 };
  }
  return { pos: [Number(l?.x ?? 0.5), Number(l?.y ?? 0.5)], scale: Number(l?.scale ?? 1) || 1, rot: Number(l?.rot) || 0 };
}

/** A animação de uma camada, para colar em outra. null se ela não tem animação. Puro. */
export function copyAnim(l, kind) {
  if (!l) return null;
  const out = { kind, base: animBase(l, kind), dur: Math.max(0.1, kind === 'media' ? Number(l.duration) || 0 : (Number(l.end) || 0) - (Number(l.start) || 0)) };
  if (l.kf && Object.keys(l.kf).length) out.kf = JSON.parse(JSON.stringify(l.kf));
  for (const f of MOTION_FIELDS) if (l[f] != null) out[f] = l[f];
  for (const f of ANIM_FIELDS[kind]) if (l[f] != null) out[f] = l[f];
  const has = out.kf || (out.motion && out.motion !== 'none') || ANIM_FIELDS[kind].some((f) => f.startsWith('anim') && !f.endsWith('Dur') && !f.endsWith('Ease') && out[f] && out[f] !== 'none');
  return has ? out : null;
}

/**
 * Patch que aplica a animação copiada na camada `l` (do tipo `kind`). Quadros depois do fim da
 * camada são cortados (com um quadro no fim, no valor daquele instante). Puro.
 */
export function pasteAnim(clip, l, kind) {
  if (!clip || !l) return {};
  const patch = {};
  const dur = Math.max(0.1, kind === 'media' ? Number(l.duration) || 0 : (Number(l.end) || 0) - (Number(l.start) || 0));
  const to = animBase(l, kind); // onde a camada de destino fica parada
  const from = clip.base;
  if (clip.kf) {
    const kf = {};
    for (const p of LAYER_KF_PROPS) {
      const tr = clip.kf[p];
      if (!tr?.length) continue;
      const map = (v) => {
        if (p === 'pos') return [+(v[0] - from.pos[0] + to.pos[0]).toFixed(4), +(v[1] - from.pos[1] + to.pos[1]).toFixed(4)];
        if (p === 'scale') return +((v / (from.scale || 1)) * to.scale).toFixed(4);
        if (p === 'rot') return +(v - from.rot + to.rot).toFixed(3);
        return v; // opacidade: absoluta
      };
      let keys = tr.filter((k) => k.t <= dur + 1e-3).map((k) => ({ ...k, v: map(k.v) }));
      if (keys.length < tr.length) {
        const vEnd = map(kfValue(tr, dur));
        if (!keys.length || dur - keys[keys.length - 1].t >= 0.02) keys.push({ t: +dur.toFixed(3), v: vEnd });
      }
      if (keys.length) kf[p] = keys;
    }
    patch.kf = Object.keys(kf).length ? kf : undefined;
  } else patch.kf = undefined;
  for (const f of MOTION_FIELDS) patch[f] = clip[f];
  if (patch.motion == null) patch.motion = 'none';
  // entrada/saída: só entre camadas do mesmo tipo (os nomes das animações são diferentes)
  if (clip.kind === kind) for (const f of ANIM_FIELDS[kind]) patch[f] = clip[f];
  return patch;
}

/** Campos que valem para várias mídias selecionadas (sem posição, tempo e arquivo). Puro. */
export const MEDIA_MULTI_SKIP = ['cx', 'cy', 'px', 'py', 'mode', 'start', 'duration', 'offset', 'kf', 'key', 'kind', 'layer', 'under', 'above', 'filename', 'previewUrl', 'srcDuration', 'id', 'mediaId', 'crop'];
export function sharedMediaPatch(patch) {
  const out = {};
  for (const [k, v] of Object.entries(patch || {})) if (!MEDIA_MULTI_SKIP.includes(k)) out[k] = v;
  return out;
}
