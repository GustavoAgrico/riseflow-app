// Seguir um objeto (v1.157): a pessoa clica no que a camada deve acompanhar e o rastreio vira quadros-chave de
// posição, que dá para mexer como qualquer outro. Compara o pedaço clicado quadro a quadro (correlação
// normalizada), sem IA nem download. Puro: os quadros vêm de server/src/pipeline/trackObject.js.

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const GRID = 22; // amostras por lado do pedaço

/** Tira o pedaço centrado em (x, y), com meio-lado `half` px, normalizado (média 0, desvio 1). null = liso. */
function patch(f, W, H, x, y, half) {
  const o = new Float32Array(GRID * GRID);
  const step = (2 * half) / (GRID - 1);
  let m = 0;
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
    const X = clamp(Math.round(x - half + i * step), 0, W - 1);
    const Y = clamp(Math.round(y - half + j * step), 0, H - 1);
    const v = f[Y * W + X];
    o[j * GRID + i] = v; m += v;
  }
  m /= o.length;
  let s = 0;
  for (let i = 0; i < o.length; i++) { o[i] -= m; s += o[i] * o[i]; }
  s = Math.sqrt(s);
  if (s < 3 * GRID) return null;
  for (let i = 0; i < o.length; i++) o[i] /= s;
  return o;
}
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

/**
 * Segue em UMA direção a partir do quadro 0 de `frames` (cinza, W×H). `x`, `y`: 0–1; `size`: lado do pedaço
 * (fração do lado menor). → [{ i, x, y, k, ok }] (`k`: tamanho em relação ao começo; `ok`: achou neste quadro).
 */
export function trackFrames(frames, W, H, { x, y, size = 0.16 }) {
  const half0 = Math.max(6, (size * Math.min(W, H)) / 2);
  const first = patch(frames[0], W, H, x * W, y * H, half0);
  if (!first) return null; // clicou num pedaço liso: não há o que seguir
  let now = first;
  let p = { x: x * W, y: y * H, k: 1 };
  let v = { x: 0, y: 0 };
  let gone = 0;
  const out = [{ i: 0, x, y, k: 1, ok: true }];
  const reach = Math.max(W, H) * 0.075;
  const score = (f, X, Y, k, far) => {
    const q = patch(f, W, H, X, Y, half0 * k);
    return q ? 0.5 * dot(first, q) + 0.5 * dot(now, q) - far * 0.06 : -1;
  };
  for (let i = 1; i < frames.length; i++) {
    const f = frames[i];
    const around = (cx, cy, r, step, scales) => {
      let b = null;
      for (const k of scales) for (let dy = -r; dy <= r; dy += step) for (let dx = -r; dx <= r; dx += step) {
        const X = cx + dx; const Y = cy + dy;
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const s = score(f, X, Y, k, Math.hypot(dx, dy) / reach);
        if (!b || s > b.s) b = { s, x: X, y: Y, k };
      }
      return b;
    };
    const ks = [0.95, 1, 1.05].map((q) => clamp(p.k * q, 0.3, 3.5));
    let b = around(p.x + v.x, p.y + v.y, reach, 3, ks);
    if (b) b = around(b.x, b.y, 2, 1, [b.k]);
    // sumiu ou a imagem cortou (zoom, outra câmera): procura no quadro todo, em vários tamanhos
    if (!b || b.s < 0.55) {
      let g = null;
      const all = [];
      for (const k of [0.5, 0.7, 0.85, 1, 1.2, 1.5, 2].map((q) => clamp(p.k * q, 0.3, 3.5))) {
        for (let Y = 4; Y < H; Y += 6) for (let X = 4; X < W; X += 6) { const s = score(f, X, Y, k, 0); if (s > 0.4) all.push({ s, x: X, y: Y }); if (!g || s > g.s) g = { s, x: X, y: Y, k }; }
      }
      // outro lugar parecido no quadro (testa, parede, livros): não dá para saber qual é, melhor parar que errar
      const twin = g ? Math.max(0, ...all.filter((q) => Math.hypot(q.x - g.x, q.y - g.y) > half0 * g.k * 1.2).map((q) => q.s)) : 0;
      const sure = g && g.s - twin > 0.06;
      if (g && g.s > 0.45) { for (const st of [3, 1]) g = around(g.x, g.y, st * 2, st, [0.93, 1, 1.07].map((q) => clamp(g.k * q, 0.3, 3.5))) || g; }
      if (g && g.s > Math.max(sure ? 0.68 : 0.9, b?.s || 0)) { b = g; v = { x: 0, y: 0 }; }
    }
    if (b && b.s >= 0.5) {
      const jump = Math.hypot(b.x - p.x, b.y - p.y) > reach * 1.5 || gone;
      v = jump ? { x: 0, y: 0 } : { x: 0.5 * v.x + 0.5 * (b.x - p.x), y: 0.5 * v.y + 0.5 * (b.y - p.y) };
      p = b; gone = 0;
      // a aparência muda aos poucos (o rosto vira): acompanha, sem largar o pedaço do começo
      if (b.s > 0.72) { const q = patch(f, W, H, p.x, p.y, half0 * p.k); if (q) { let s = 0; now = now.map((a, j) => { const n = 0.85 * a + 0.15 * q[j]; s += n * n; return n; }); s = Math.sqrt(s); now = now.map((a) => a / s); } }
      out.push({ i, x: p.x / W, y: p.y / H, k: +p.k.toFixed(3), ok: true });
    } else { gone++; v = { x: 0, y: 0 }; out.push({ i, x: p.x / W, y: p.y / H, k: +p.k.toFixed(3), ok: false }); }
  }
  return out;
}

/** Tira o tremido de 1 px sem atrasar (média de 5, com peso no meio), sem misturar os dois lados de um corte. Puro. */
export function smoothTrack(track) {
  const W = [1, 2, 3, 2, 1];
  return track.map((p, i) => {
    let s = 0; let x = 0; let y = 0;
    for (let d = -2; d <= 2; d++) {
      const q = track[i + d];
      if (!q || Math.hypot(q.x - p.x, q.y - p.y) > 0.06) continue;
      s += W[d + 2]; x += q.x * W[d + 2]; y += q.y * W[d + 2];
    }
    return { ...p, x: x / s, y: y / s };
  });
}

/**
 * Rastreio no quadro final → quadros-chave de posição da camada. `pts`: [{ t (na camada), x, y }] onde o objeto
 * está; `from`: a posição da camada em `at` (ela guarda a distância até o objeto). Só os quadros que fazem
 * diferença, no máximo `max`. Puro.
 */
export function followKeys(pts, { at = 0, from = [0.5, 0.5], max = 30, tol = 0.0035 } = {}) {
  const l = (pts || []).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (!l.length) return null;
  const near = l.reduce((b, p) => (Math.abs(p.t - at) < Math.abs(b.t - at) ? p : b));
  const pos = l.map((p) => ({ t: +p.t.toFixed(3), v: [clamp(from[0] + p.x - near.x, -0.5, 1.5), clamp(from[1] + p.y - near.y, -0.5, 1.5)] }));
  // corte de cena: o objeto pula de lugar; a camada pula junto (Manter), sem deslizar pela tela
  const parts = [];
  pos.forEach((p, i) => { if (!i || Math.hypot(p.v[0] - pos[i - 1].v[0], p.v[1] - pos[i - 1].v[1]) > 0.09) parts.push([]); parts[parts.length - 1].push(p); });
  const line = (l_, eps) => {
    const keep = new Set([0, l_.length - 1]);
    const walk = (a, b) => {
      let worst = 0; let at_ = -1;
      for (let i = a + 1; i < b; i++) {
        const q = (l_[i].t - l_[a].t) / Math.max(1e-6, l_[b].t - l_[a].t);
        const d = Math.hypot(l_[i].v[0] - l_[a].v[0] - (l_[b].v[0] - l_[a].v[0]) * q, l_[i].v[1] - l_[a].v[1] - (l_[b].v[1] - l_[a].v[1]) * q);
        if (d > worst) { worst = d; at_ = i; }
      }
      if (worst > eps) { keep.add(at_); walk(a, at_); walk(at_, b); }
    };
    walk(0, l_.length - 1);
    return [...keep].sort((a, b) => a - b).map((i) => l_[i]);
  };
  const simple = (eps) => parts.flatMap((l_, k) => line(l_, eps).map((p, i, all) => ({ t: p.t, v: p.v.map((n) => +n.toFixed(4)), ...(i === all.length - 1 && k < parts.length - 1 ? { hold: true } : {}) })));
  let e = tol;
  let r = simple(e);
  while (r.length > max && e < 1) { e *= 1.4; r = simple(e); }
  return r.slice(0, max);
}

/**
 * Do vídeo original para a tela da prévia/vídeo final e de volta. `geo`: onde o vídeo inteiro cai no quadro
 * { x, y, w, h } (fração do quadro); `K`: Transformar no instante (shared/transform.js keyAt); `m`: zoom do
 * momento { scale, ox, oy (%) }; `ar`: largura/altura do quadro. Puro.
 */
export function videoToFrame(p, geo, K, m, ar) {
  const x = geo.x + p.x * geo.w - m.ox / 100;
  const y = geo.y + p.y * geo.h - m.oy / 100;
  const s = K.scale * m.scale;
  const a = (K.rot * Math.PI) / 180;
  const X = x * s * ar; const Y = y * s;
  return { x: (X * Math.cos(a) - Y * Math.sin(a)) / ar + K.x + m.ox / 100, y: X * Math.sin(a) + Y * Math.cos(a) + K.y + m.oy / 100 };
}
export function frameToVideo(p, geo, K, m, ar) {
  const X = (p.x - K.x - m.ox / 100) * ar; const Y = p.y - K.y - m.oy / 100;
  const a = (-K.rot * Math.PI) / 180;
  const s = K.scale * m.scale;
  const x = (X * Math.cos(a) - Y * Math.sin(a)) / ar / s; const y = (X * Math.sin(a) + Y * Math.cos(a)) / s;
  return { x: (x + m.ox / 100 - geo.x) / geo.w, y: (y + m.oy / 100 - geo.y) / geo.h };
}
