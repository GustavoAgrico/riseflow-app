// Foto do B-roll com vida (v1.157): a câmera anda pela foto e o que está na frente anda mais que o fundo
// (mapa de profundidade, server/src/pipeline/photoDepth.js). O movimento sai do que está sendo dito.
// A prévia (canvas) e o vídeo final usam ESTA conta, pixel a pixel. Puro.

export const PHOTO_MOVES = {
  auto: 'Pela fala', in: 'Aproximar', out: 'Afastar', left: 'Deslizar ←', right: 'Deslizar →', up: 'Subir', down: 'Descer', still: 'Parada',
};
const REAL = ['in', 'out', 'left', 'right', 'up', 'down', 'still'];
export const cleanMove = (v) => (REAL.includes(v) ? v : null);

const fold = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
// ordem = força: a 1ª regra com mais palavras na frase ganha
const RULES = [
  ['down', /\b(cai|caiu|cair|desce|desceu|descer|afund\w*|embaixo|chao|fall\w*|down)\b/g],
  ['up', /\b(ceu|sobe|subiu|subir|cresc\w*|montanha\w*|torre\w*|predio\w*|topo|alto|altura|levant\w*|sky|mountain\w*|tower\w*|rise|rising|grow\w*)\b/g],
  ['out', /\b(revel\w*|descobr\w*|de repente|finalmente|surpres\w*|na verdade|mundo|todos|todas|milhares|milhoes|multidao|cidade\w*|imenso|inteir[oa]|olha so|acontece que|crowd\w*|city|world|aerial|landscape)\b/g],
  ['in', /\b(medo|dor|dores|amor|amo|chor\w*|lagrima\w*|deus|jesus|fe|vida|morte|morr\w*|nunca|segredo|importante|coracao|alma|sozinh\w*|triste\w*|feliz\w*|perd\w*|sonh\w*|atencao|cuidado|sangue|olhar|olhos|rosto|face|eyes|love|fear|pain|heart|portrait)\b/g],
  ['side', /\b(depois|entao|foi|foram|andou|andar|anda|caminh\w*|estrada\w*|viaj\w*|viagem|corr\w*|passou|passar|passa|anos|historia|comec\w*|continu\w*|seguiu|chegou|saiu|enquanto|road\w*|walk\w*|run\w*|travel\w*|journey|driv\w*|rid\w*)\b/g],
];

/** O movimento de cada foto, na ordem do tempo. `items`: [{ said, query, move? }]. Dois iguais seguidos não. */
export function planMoves(items) {
  let prev = '';
  let side = 0;
  return (items || []).map((m, i) => {
    const set = cleanMove(m?.move);
    if (set) { prev = set; return set; }
    const said = fold(m?.said);
    const count = (t) => RULES.map(([id, re]) => [id, (t.match(re) || []).length]);
    const score = count(said).map(([id, n], k) => [id, n + 0.4 * count(fold(m?.query))[k][1]]);
    // pergunta e exclamação pedem chegar perto
    score.find((x) => x[0] === 'in')[1] += /[?!]/.test(String(m?.said || '')) ? 0.6 : 0;
    const order = [...score.filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]).map((x) => x[0]), ...['in', 'side', 'out'].slice(i % 3), ...['in', 'side', 'out']];
    const turn = (id) => (id === 'side' ? (side % 2 ? 'right' : 'left') : id);
    const pick = order.map(turn).find((id) => id !== prev);
    if (pick === 'left' || pick === 'right') side++;
    prev = pick;
    return pick;
  });
}

const PUSH = 0.1; // quanto aproxima/afasta
const SLIDE = 0.07; // quanto anda (fração da área)
/** Força da profundidade: na frente anda (1 + DEPTH/2)×, no fundo (1 − DEPTH/2)×. */
export const DEPTH = 1.3;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
/** Começa e termina macio, sem parar no meio. */
const ease = (p) => { const x = clamp(p, 0, 1); return 0.35 * x + 0.65 * x * x * (3 - 2 * x); };

/** A câmera em `p` (0–1 do momento): ampliação extra e deslocamento (fração da área), no plano do meio. Puro. */
export function photoCam(move, p) {
  const e = ease(p);
  if (move === 'in') return { z: PUSH * e, x: 0, y: 0, base: 1 };
  if (move === 'out') return { z: PUSH * (1 - e), x: 0, y: 0, base: 1 };
  const s = SLIDE * (e - 0.5);
  if (move === 'left') return { z: 0, x: s, y: 0, base: 1 + SLIDE * 1.7 };
  if (move === 'right') return { z: 0, x: -s, y: 0, base: 1 + SLIDE * 1.7 };
  if (move === 'up') return { z: 0, x: 0, y: -s, base: 1 + SLIDE * 1.7 };
  if (move === 'down') return { z: 0, x: 0, y: s, base: 1 + SLIDE * 1.7 };
  return { z: 0, x: 0, y: 0, base: 1 };
}

/** A mesma câmera em CSS (enquanto a profundidade não chega, ou sem ela). `fx`/`fy`: 0–1. */
export function photoCss(move, p, { zoom = 1, fx = 0.5, fy = 0.5 } = {}) {
  const c = photoCam(move, p);
  const k = c.base * (1 + c.z);
  return { transform: `translate(${(-c.x * k * zoom * 100).toFixed(3)}%, ${(-c.y * k * zoom * 100).toFixed(3)}%) scale(${(k * zoom).toFixed(4)})`, transformOrigin: `${fx * 100}% ${fy * 100}%` };
}

/** Tamanho em que a foto cobre a área W×H com a ampliação máxima do movimento (nem borrada, nem serrilhada). */
export function photoSize(iw, ih, W, H, zoom = 1) {
  const s = Math.max(W / iw, H / ih) * Math.max(1, zoom) * (1 + PUSH);
  const k = Math.min(1, s); // nunca aumenta: quem aumenta é a amostragem
  return { w: Math.max(2, Math.round(iw * k)), h: Math.max(2, Math.round(ih * k)) };
}

/**
 * Prepara o mapa de profundidade (0–255, maior = mais perto) para a câmera: engorda a frente ~1% (a emenda
 * estica o fundo, não o rosto) e amacia. → Float32Array de −0,5 a 0,5.
 */
export function softDepth(d, w, h) {
  const sorted = Float32Array.from(d).sort();
  const lo = sorted[Math.floor(sorted.length * 0.02)];
  const hi = sorted[Math.floor(sorted.length * 0.98)];
  const span = Math.max(1, hi - lo);
  let a = Float32Array.from(d, (v) => clamp((v - lo) / span, 0, 1));
  const pass = (src, r, fn) => { // separável: linhas e depois colunas
    const t = new Float32Array(src.length);
    const o = new Float32Array(src.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) t[y * w + x] = fn((k) => src[y * w + clamp(x + k, 0, w - 1)], r);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[y * w + x] = fn((k) => t[clamp(y + k, 0, h - 1) * w + x], r);
    return o;
  };
  const R = Math.max(1, Math.round(Math.max(w, h) / 110));
  a = pass(a, R, (g, r) => { let m = 0; for (let k = -r; k <= r; k++) m = Math.max(m, g(k)); return m; });
  a = pass(a, R, (g, r) => { let s = 0; for (let k = -r; k <= r; k++) s += g(k); return s / (2 * r + 1); });
  return a.map((v) => v - 0.5);
}

/**
 * Um quadro. `out`: RGBA W×H; `src`: { data RGBA, w, h }; `depth`: { data (softDepth), w, h } ou null (a foto
 * inteira anda junta); `cam`: { move, p, fx, fy, zoom }. A posição é calculada numa grade de 4 px e ligada.
 */
export function drawPhoto(out, W, H, src, depth, { move = 'in', p = 0, fx = 0.5, fy = 0.5, zoom = 1 } = {}) {
  const c = photoCam(move, p);
  const { w: sw, h: sh, data: S } = src;
  const cover = Math.max(W / sw, H / sh);
  const k0 = cover * clamp(zoom, 1, 2.5) * c.base; // px da área por px da foto
  const vw = W / k0; // parte da foto que aparece
  const vh = H / k0;
  // o centro da vista: o ponto de foco, sem sair da foto (com a folga da câmera que anda)
  const mx = Math.abs(SLIDE * 0.5 * vw * (c.x ? 1 : 0));
  const my = Math.abs(SLIDE * 0.5 * vh * (c.y ? 1 : 0));
  const cx = clamp((sw - vw) * fx + vw / 2, Math.min(sw / 2, vw / 2 + mx), Math.max(sw / 2, sw - vw / 2 - mx));
  const cy = clamp((sh - vh) * fy + vh / 2, Math.min(sh / 2, vh / 2 + my), Math.max(sh / 2, sh - vh / 2 - my));
  // aproximação: em volta do foco (o rosto não foge do quadro)
  const ax = cx + (fx - 0.5) * vw;
  const ay = cy + (fy - 0.5) * vh;
  const D = depth?.data;
  const dw = depth?.w || 1;
  const dh = depth?.h || 1;
  const at = (X, Y) => {
    const x = clamp((X / sw) * dw - 0.5, 0, dw - 1.001);
    const y = clamp((Y / sh) * dh - 0.5, 0, dh - 1.001);
    const x0 = x | 0; const y0 = y | 0; const u = x - x0; const v = y - y0;
    const i = y0 * dw + x0;
    const r = x0 + 1 < dw ? 1 : 0; const b = y0 + 1 < dh ? dw : 0;
    return (D[i] * (1 - u) + D[i + r] * u) * (1 - v) + (D[i + b] * (1 - u) + D[i + b + r] * u) * v;
  };
  const G = 4;
  const gw = Math.ceil(W / G) + 1;
  const gh = Math.ceil(H / G) + 1;
  const MX = new Float32Array(gw * gh);
  const MY = new Float32Array(gw * gh);
  for (let j = 0; j < gh; j++) {
    const oy = cy + (j * G - H / 2) / k0;
    for (let i = 0; i < gw; i++) {
      const ox = cx + (i * G - W / 2) / k0;
      let X = ox; let Y = oy;
      for (let n = 0; n < (D ? 4 : 1); n++) {
        const g = 1 + (D ? DEPTH * at(X, Y) : 0);
        const z = 1 + c.z * g;
        X = ax + (ox - ax) / z + c.x * vw * g;
        Y = ay + (oy - ay) / z + c.y * vh * g;
      }
      MX[j * gw + i] = X; MY[j * gw + i] = Y;
    }
  }
  const xm = sw - 1.001; const ym = sh - 1.001;
  for (let y = 0; y < H; y++) {
    const j = (y / G) | 0; const v = y / G - j;
    const a = j * gw; const b = a + gw;
    let o = y * W * 4;
    for (let i = 0; i < gw - 1; i++) {
      const lx = MX[a + i] * (1 - v) + MX[b + i] * v; const ly = MY[a + i] * (1 - v) + MY[b + i] * v;
      const sx = (MX[a + i + 1] * (1 - v) + MX[b + i + 1] * v - lx) / G; const sy = (MY[a + i + 1] * (1 - v) + MY[b + i + 1] * v - ly) / G;
      const n = Math.min(G, W - i * G);
      for (let q = 0; q < n; q++, o += 4) {
        let X = lx + sx * q; let Y = ly + sy * q;
        X = X < 0 ? 0 : X > xm ? xm : X; Y = Y < 0 ? 0 : Y > ym ? ym : Y;
        const x0 = X | 0; const y0 = Y | 0; const fu = X - x0; const fv = Y - y0;
        const p0 = (y0 * sw + x0) * 4; const p1 = p0 + 4; const p2 = p0 + sw * 4; const p3 = p2 + 4;
        const w0 = (1 - fu) * (1 - fv); const w1 = fu * (1 - fv); const w2 = (1 - fu) * fv; const w3 = fu * fv;
        out[o] = S[p0] * w0 + S[p1] * w1 + S[p2] * w2 + S[p3] * w3 + 0.5;
        out[o + 1] = S[p0 + 1] * w0 + S[p1 + 1] * w1 + S[p2 + 1] * w2 + S[p3 + 1] * w3 + 0.5;
        out[o + 2] = S[p0 + 2] * w0 + S[p1 + 2] * w1 + S[p2 + 2] * w2 + S[p3 + 2] * w3 + 0.5;
        out[o + 3] = 255;
      }
    }
  }
  return out;
}
