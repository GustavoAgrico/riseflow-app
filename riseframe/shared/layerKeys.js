// Quadros-chave das camadas (Propriedades, como no Premiere): cada propriedade tem a
// própria lista de quadros — posição (cx, cy), escala, rotação e opacidade. O tempo `t`
// de cada quadro é contado a partir do começo da camada (anda junto quando a camada é
// movida). Entre dois quadros a mudança segue a interpolação de cada quadro, como no
// Premiere: linear; `eo` (Ease Out) sai devagar do quadro; `ei` (Ease In) chega devagar
// nele; os dois = Bezier (suave); `hold` segura o valor até o próximo quadro. Antes do 1º
// vale o 1º e depois do último, o último. A prévia e o render usam estas mesmas contas.

/** Interpolações do menu do quadro (Premiere › Interpolação temporal). */
export const KF_INTERPS = { linear: 'Linear', bezier: 'Bezier (suave)', easeIn: 'Ease In (chega devagar)', easeOut: 'Ease Out (sai devagar)', hold: 'Manter (Hold)' };
/** Rótulos com a curva personalizada (gráfico de velocidade), que não entra nos menus simples. */
export const KF_INTERP_LABEL = { ...KF_INTERPS, custom: 'Curva de velocidade personalizada' };
/** Interpolação de um quadro, para o menu. Puro. */
export function kfInterpOf(k) {
  if (k?.hold) return 'hold';
  if (Array.isArray(k?.cb)) return 'custom';
  if (k?.ei && k?.eo) return 'bezier';
  if (k?.ei) return 'easeIn';
  if (k?.eo) return 'easeOut';
  return 'linear';
}
/** O quadro com a interpolação escolhida (sem os campos antigos). Puro. */
export function withInterp(k, id) {
  const { ease, ei, eo, hold, cb, ...rest } = k;
  if (id === 'custom') return { ...rest, cb: cb || [0.42, 0, 0.58, 1] };
  if (id === 'hold') return { ...rest, hold: true };
  if (id === 'bezier') return { ...rest, ei: true, eo: true };
  if (id === 'easeIn') return { ...rest, ei: true };
  if (id === 'easeOut') return { ...rest, eo: true };
  return rest;
}

export const LAYER_KF_PROPS = ['pos', 'scale', 'rot', 'opacity'];
// opacidade pode chegar a 0 (Fade In/Out por quadros-chave começam/terminam invisíveis)
const LIMITS = { scale: [0.05, 3], rot: [-720, 720], opacity: [0, 1], pos: [-1, 2] };
const MAX_KEYS = 30;

const num = (v, [lo, hi]) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : null;
};

/**
 * Curva de velocidade do trecho que SAI do quadro (gráfico de velocidade, como no After
 * Effects): [x1, y1, x2, y2] como o cubic-bezier do CSS — x (tempo) de 0 a 1; y (quanto do
 * caminho) pode passar de 0–1 para passar do ponto e voltar. null se inválida. Puro.
 */
export function cleanSpeedCurve(c) {
  if (!Array.isArray(c) || c.length !== 4) return null;
  const x1 = num(c[0], [0, 1]);
  const y1 = num(c[1], [-1, 2]);
  const x2 = num(c[2], [0, 1]);
  const y2 = num(c[3], [-1, 2]);
  if ([x1, y1, x2, y2].some((v) => v == null)) return null;
  return [x1, y1, x2, y2].map((v) => +v.toFixed(3));
}
/** y da curva de velocidade [x1,y1,x2,y2] no tempo q (0–1): resolve x(s) = q. Puro. */
export function speedCurveAt(c, q) {
  if (q <= 0) return 0;
  if (q >= 1) return 1;
  const [x1, y1, x2, y2] = c;
  const bx = (s) => 3 * (1 - s) * (1 - s) * s * x1 + 3 * (1 - s) * s * s * x2 + s * s * s;
  const by = (s) => 3 * (1 - s) * (1 - s) * s * y1 + 3 * (1 - s) * s * s * y2 + s * s * s;
  // Newton, com bissecção de reserva (x(s) é crescente para x1, x2 em 0–1)
  let s = q;
  for (let i = 0; i < 8; i++) {
    const dx = 3 * (1 - s) * (1 - s) * x1 + 6 * (1 - s) * s * (x2 - x1) + 3 * s * s * (1 - x2);
    const e = bx(s) - q;
    if (Math.abs(e) < 1e-7) return by(s);
    if (Math.abs(dx) < 1e-6) break;
    s = Math.max(0, Math.min(1, s - e / dx));
  }
  let lo = 0;
  let hi = 1;
  s = q;
  for (let i = 0; i < 40; i++) {
    if (bx(s) < q) lo = s; else hi = s;
    s = (lo + hi) / 2;
  }
  return by(s);
}
/** Curvas de velocidade prontas (o editor do gráfico mostra como botões). */
export const SPEED_PRESETS = [
  { id: 'linear', label: 'Constante', cb: [0, 0, 1, 1] },
  { id: 'suave', label: 'Suave', cb: [0.42, 0, 0.58, 1] },
  { id: 'acelera', label: 'Acelera', cb: [0.55, 0, 1, 0.45] },
  { id: 'freia', label: 'Freia', cb: [0, 0.55, 0.45, 1] },
  { id: 'forte', label: 'Forte', cb: [0.8, 0, 0.2, 1] },
  { id: 'passa', label: 'Passa e volta', cb: [0.34, 1.56, 0.64, 1] },
  { id: 'recua', label: 'Recua e vai', cb: [0.36, -0.5, 0.66, 1] },
];

/** Alça de curva válida ([dx, dy], na unidade da tela) ou null. Puro. */
function cleanHandle(h) {
  if (!Array.isArray(h)) return null;
  const a = num(h[0], [-2, 2]);
  const b = num(h[1], [-2, 2]);
  if (a == null || b == null || (Math.abs(a) < 1e-4 && Math.abs(b) < 1e-4)) return null;
  return [+a.toFixed(4), +b.toFixed(4)];
}

/**
 * Limpa os quadros de uma camada: { pos:[{t,v:[cx,cy],ease?}], scale:[{t,v}], … }.
 * `curves`: mantém as alças do caminho da posição (`so` = saída, `si` = chegada). Textos e
 * formas (render em fatias) e mídias (a expressão do FFmpeg faz a mesma Bezier). Puro.
 */
export function cleanLayerKf(raw, maxKeys = MAX_KEYS, { curves = false } = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  for (const p of LAYER_KF_PROPS) {
    if (!Array.isArray(raw[p])) continue;
    const list = [];
    for (const k of raw[p]) {
      const t = Number(k?.t);
      if (!Number.isFinite(t) || t < 0 || t > 100000) continue;
      let v;
      if (p === 'pos') {
        const a = Array.isArray(k.v) ? num(k.v[0], LIMITS.pos) : null;
        const b = Array.isArray(k.v) ? num(k.v[1], LIMITS.pos) : null;
        if (a == null || b == null) continue;
        v = [+a.toFixed(4), +b.toFixed(4)];
      } else {
        const n = num(k.v, LIMITS[p]);
        if (n == null) continue;
        v = +n.toFixed(4);
      }
      const so = curves && p === 'pos' ? cleanHandle(k.so) : null;
      const si = curves && p === 'pos' ? cleanHandle(k.si) : null;
      const cbv = k.hold ? null : cleanSpeedCurve(k.cb);
      list.push({ t: +t.toFixed(3), v, ...(k.ease ? { ease: true } : {}), ...(k.ei ? { ei: true } : {}), ...(k.eo ? { eo: true } : {}), ...(k.hold ? { hold: true } : {}), ...(cbv ? { cb: cbv } : {}), ...(so ? { so } : {}), ...(si ? { si } : {}) });
    }
    list.sort((a, b) => a.t - b.t);
    const dedup = list.filter((k, i) => i === 0 || k.t - list[i - 1].t >= 0.02).slice(0, maxKeys);
    // `ease` antigo (trecho suave até o próximo) = sai devagar deste e chega devagar no próximo
    dedup.forEach((k, i) => {
      if (!k.ease) return;
      delete k.ease;
      k.eo = true;
      if (dedup[i + 1]) dedup[i + 1].ei = true;
    });
    if (dedup.length) out[p] = dedup;
  }
  return Object.keys(out).length ? out : null;
}

/** Curva do trecho a → b (q de 0 a 1): sai devagar de a (eo), chega devagar em b (ei). Puro. */
export function kfCurve(a, b, q) {
  if (Array.isArray(a.cb)) return speedCurveAt(a.cb, q); // gráfico de velocidade do trecho
  const slowStart = !!(a.eo || a.ease);
  const slowEnd = !!(b.ei || a.ease);
  if (slowStart && slowEnd) return q * q * (3 - 2 * q);
  if (slowStart) return q * q;
  if (slowEnd) return q * (2 - q);
  return q;
}

/** Valor de uma lista de quadros no tempo t (relativo à camada). Número ou [a, b]. Puro. */
export function kfValue(track, t) {
  if (!track?.length) return null;
  if (t <= track[0].t) return track[0].v;
  const last = track[track.length - 1];
  if (t >= last.t) return last.v;
  for (let i = 0; i < track.length - 1; i++) {
    const a = track[i];
    const b = track[i + 1];
    if (t >= a.t && t <= b.t) {
      if (a.hold) return a.v;
      const q = kfCurve(a, b, (t - a.t) / Math.max(1e-6, b.t - a.t));
      // caminho curvo (alças do quadro de posição): Bezier cúbica a.v → a.v+so → b.v+si → b.v
      if (Array.isArray(a.v) && (a.so || b.si)) {
        const p1 = [a.v[0] + (a.so?.[0] || 0), a.v[1] + (a.so?.[1] || 0)];
        const p2 = [b.v[0] + (b.si?.[0] || 0), b.v[1] + (b.si?.[1] || 0)];
        const u = 1 - q;
        const bz = (i) => u * u * u * a.v[i] + 3 * u * u * q * p1[i] + 3 * u * q * q * p2[i] + q * q * q * b.v[i];
        return [bz(0), bz(1)];
      }
      return Array.isArray(a.v) ? [a.v[0] + (b.v[0] - a.v[0]) * q, a.v[1] + (b.v[1] - a.v[1]) * q] : a.v + (b.v - a.v) * q;
    }
  }
  return last.v;
}

/** A camada como está no instante tAbs (tempo do vídeo): valores animados aplicados. Puro. */
export function layerAt(m, tAbs) {
  const kf = m?.kf;
  if (!kf) return m;
  const t = Number(tAbs) - (Number(m.start) || 0);
  const out = { ...m };
  // posição/escala animadas deixam a camada livre (igual ao render)
  if ((kf.pos?.length || kf.scale?.length) && m.mode !== 'pip') Object.assign(out, { mode: 'pip', scale: 1, cx: m.cx ?? 0.5, cy: m.cy ?? 0.5 });
  if (kf.pos?.length) { const [cx, cy] = kfValue(kf.pos, t); out.cx = cx; out.cy = cy; out.mode = 'pip'; }
  if (kf.scale?.length) { out.scale = kfValue(kf.scale, t); out.mode = 'pip'; }
  if (kf.rot?.length) out.rot = kfValue(kf.rot, t);
  if (kf.opacity?.length) out.opacity = kfValue(kf.opacity, t);
  return out;
}

const f4 = (n) => (+Number(n).toFixed(4)).toString();

/**
 * Expressão do FFmpeg para uma lista de quadros: o valor no tempo `tv` (variável do
 * filtro: `t` ou `T`) de uma camada que começa em `start`. `idx` escolhe o componente da
 * posição (0 = x, 1 = y). Linear entre quadros (suave com ease). Puro.
 */
export function kfExpr(track, { tv = 't', start = 0, idx = null } = {}) {
  const val = (k) => (idx == null ? k.v : k.v[idx]);
  if (!track?.length) return '0';
  const R = `(${tv}-${f4(start)})`;
  if (track.length === 1) return f4(val(track[0]));
  let expr = f4(val(track[track.length - 1]));
  for (let i = track.length - 2; i >= 0; i--) {
    const a = track[i];
    const b = track[i + 1];
    const d = Math.max(1e-3, b.t - a.t);
    const q = `((${R}-${f4(a.t)})/${f4(d)})`;
    const slowStart = !!(a.eo || a.ease);
    const slowEnd = !!(b.ei || a.ease);
    let qq = slowStart && slowEnd ? `(${q}*${q}*(3-2*${q}))` : slowStart ? `(${q}*${q})` : slowEnd ? `(${q}*(2-${q}))` : q;
    // curva de velocidade personalizada: 16 retas somadas (sem aninhar if) — erro < 0,5 %
    if (Array.isArray(a.cb)) {
      const N = 16;
      const ys = Array.from({ length: N + 1 }, (_, j) => speedCurveAt(a.cb, j / N));
      qq = `(${ys.slice(1).map((y, j) => `(${f4(y - ys[j])})*clip(${q}*${N}-${j},0,1)`).join('+')})`;
    }
    let seg = a.hold ? f4(val(a)) : `${f4(val(a))}+(${f4(val(b) - val(a))})*${qq}`;
    // caminho curvo (alças do quadro de posição): a mesma Bezier cúbica do kfValue, como
    // polinômio em q (Horner) — p0 + q·(c1 + q·(c2 + q·c3))
    if (!a.hold && idx != null && (a.so || b.si)) {
      const p0 = val(a);
      const p3 = val(b);
      const p1 = p0 + (a.so?.[idx] || 0);
      const p2 = p3 + (b.si?.[idx] || 0);
      const c1 = 3 * (p1 - p0);
      const c2 = 3 * (p0 - 2 * p1 + p2);
      const c3 = p3 - p0 + 3 * (p1 - p2);
      seg = `${f4(p0)}+${qq}*((${f4(c1)})+${qq}*((${f4(c2)})+${qq}*(${f4(c3)})))`;
    }
    expr = `if(lt(${R},${f4(b.t)}),${seg},${expr})`;
  }
  return `if(lt(${R},${f4(track[0].t)}),${f4(val(track[0]))},${expr})`;
}

/** O maior valor da lista (escala-base do render: não amplia a imagem e perde nitidez). Puro. */
export function kfMax(track) {
  return track?.length ? Math.max(...track.map((k) => k.v)) : null;
}

/** Põe (ou troca) o quadro no tempo t de uma lista. Puro. */
export function upsertKey(track, t, v) {
  const old = (track || []).find((k) => Math.abs(k.t - t) < 0.04);
  const list = (track || []).filter((k) => Math.abs(k.t - t) >= 0.04);
  // trocar o valor mantém a interpolação escolhida para o quadro (e as alças do caminho)
  list.push({ ...(old ? withInterp({}, kfInterpOf(old)) : {}), ...(old?.cb ? { cb: old.cb } : {}), ...(old?.so ? { so: old.so } : {}), ...(old?.si ? { si: old.si } : {}), t: +Math.max(0, t).toFixed(3), v });
  return list.sort((a, b) => a.t - b.t);
}

/**
 * Quadros quando o começo da camada anda `dt` segundos (aparar a esquerda, dividir): os
 * quadros ficam no mesmo ponto do vídeo; o que ficou antes do novo começo vira um quadro
 * em 0 com o valor daquele instante. Puro.
 */
export function shiftKf(kf, dt) {
  if (!kf || !dt) return kf;
  const out = {};
  for (const p of LAYER_KF_PROPS) {
    const tr = kf[p];
    if (!tr?.length) continue;
    const moved = tr.map((k) => ({ ...k, t: +(k.t - dt).toFixed(3) }));
    const keep = moved.filter((k) => k.t >= 0);
    if (moved.some((k) => k.t < 0) && !keep.some((k) => k.t < 0.02)) keep.unshift({ t: 0, v: kfValue(tr, dt) });
    out[p] = keep;
  }
  return Object.keys(out).length ? out : null;
}


/**
 * Quadros-chave depois de cortar o vídeo: cada quadro vai para o mesmo ponto do vídeo
 * cortado (`mapT` = tempo original → tempo cortado). Sem isso, com pausas cortadas dentro da
 * camada, a animação ficava nos tempos antigos (parava no meio ou pulava). Puro.
 */
export function remapKf(kf, oldStart, newStart, mapT) {
  if (!kf || typeof kf !== 'object') return kf;
  const out = {};
  for (const p of LAYER_KF_PROPS) {
    const tr = kf[p];
    if (!Array.isArray(tr) || !tr.length) continue;
    out[p] = tr.map((k) => ({ ...k, t: +Math.max(0, mapT(Number(oldStart) + Number(k.t)) - newStart).toFixed(3) }));
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Linha de volume do áudio (como a do Premiere na faixa A1): pontos { t, v: dB } no tempo
 * do vídeo original, com a mesma interpolação dos quadros (ei/eo/hold). Puro.
 */
export const VOL_DB_MIN = -40;
export const VOL_DB_MAX = 15;
export function cleanVolKeys(raw, max = 200) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const k of raw) {
    const t = Number(k?.t);
    const v = Number(k?.v);
    if (!Number.isFinite(t) || t < 0 || t > 1e5 || !Number.isFinite(v)) continue;
    out.push({ t: +t.toFixed(3), v: +Math.max(VOL_DB_MIN, Math.min(VOL_DB_MAX, v)).toFixed(2), ...(k.ei ? { ei: true } : {}), ...(k.eo ? { eo: true } : {}), ...(k.hold ? { hold: true } : {}) });
  }
  out.sort((a, b) => a.t - b.t);
  return out.filter((k, i) => i === 0 || k.t - out[i - 1].t >= 0.02).slice(0, max);
}
/** dB da linha de volume no tempo t (0 dB sem pontos). Puro. */
export function volDbAt(keys, t) {
  return keys?.length ? kfValue(keys, t) : 0;
}

/**
 * Quadros-chave de um instante (um por propriedade), para copiar e colar em outro tempo ou em
 * outra camada do mesmo tipo: { prop: quadro }. Puro.
 */
export function keysAt(kf, t, eps = 0.002) {
  const out = {};
  for (const p of LAYER_KF_PROPS) {
    const k = (kf?.[p] || []).find((x) => Math.abs(x.t - t) < eps);
    if (k) out[p] = JSON.parse(JSON.stringify(k));
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Cola os quadros copiados (keysAt) no tempo t (relativo à camada): mantém valor, interpolação,
 * curva de velocidade e alças; um quadro que já estava ali (±0,02 s) é trocado. Puro.
 */
export function pasteKeysAt(kf, keys, t) {
  if (!keys) return kf || null;
  const out = { ...(kf || {}) };
  const tt = +Math.max(0, Number(t) || 0).toFixed(3);
  for (const [p, k] of Object.entries(keys)) {
    if (!LAYER_KF_PROPS.includes(p) || !k) continue;
    out[p] = [...(out[p] || []).filter((x) => Math.abs(x.t - tt) >= 0.02), { ...k, t: tt }].sort((a, b) => a.t - b.t);
  }
  return out;
}
