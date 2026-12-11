// Máscaras e velocidade das camadas de mídia (como no CapCut: Máscara e Velocidade do clipe).
// Puro: a prévia (web) e o render (server) usam as mesmas contas.
//
// Máscara: { shape, cx, cy, w, h, rot, feather, invert, round }
//   shape   linear | espelho | circulo | retangulo | coracao | estrela
//   cx, cy  centro da máscara dentro da camada (0–1)
//   w, h    tamanho (fração da camada) — no linear só a posição/giro importam; no espelho, h = largura da faixa
//   rot     giro em graus
//   feather suavização da borda (0–1)
//   invert  mostra o lado de fora
//   round   arredondamento dos cantos do retângulo (0–1)

export const MASK_SHAPES = {
  none: 'Sem máscara',
  linear: 'Linear',
  espelho: 'Espelho (faixa)',
  circulo: 'Círculo',
  retangulo: 'Retângulo',
  coracao: 'Coração',
  estrela: 'Estrela',
};

const clamp = (v, a, b, d) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(a, Math.min(b, n)) : d;
};

/** Máscara válida ou null (sem máscara). */
export function cleanMask(m) {
  if (!m || typeof m !== 'object' || !Object.hasOwn(MASK_SHAPES, m.shape) || m.shape === 'none') return null;
  return {
    shape: m.shape,
    cx: +clamp(m.cx, -0.5, 1.5, 0.5).toFixed(4),
    cy: +clamp(m.cy, -0.5, 1.5, 0.5).toFixed(4),
    w: +clamp(m.w, 0.02, 2, m.shape === 'espelho' ? 1 : 0.6).toFixed(4),
    h: +clamp(m.h, 0.02, 2, m.shape === 'espelho' ? 0.35 : 0.6).toFixed(4),
    rot: +clamp(m.rot, -180, 180, 0).toFixed(2),
    feather: +clamp(m.feather, 0, 1, 0.08).toFixed(3),
    invert: m.invert === true,
    round: +clamp(m.round, 0, 1, 0.15).toFixed(3),
  };
}

const smooth = (e0, e1, x) => {
  if (e1 <= e0) return x < e0 ? 0 : 1;
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

// Distâncias com sinal (negativo = dentro) em coordenadas normalizadas.
function sdRoundBox(x, y, bx, by, r) {
  const qx = Math.abs(x) - bx + r;
  const qy = Math.abs(y) - by + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
// coração (Inigo Quilez): ponta embaixo; a caixa [-1,1]² ocupa o coração inteiro
function sdHeart(x, y) {
  const px = Math.abs(x) * 0.62;
  const py = (1 - y) * 0.55; // y para baixo → ponta (py = 0) embaixo, lóbulos em cima
  let d;
  if (py + px > 1) d = Math.sqrt((px - 0.25) ** 2 + (py - 0.75) ** 2) - Math.SQRT2 / 4;
  else {
    const m = Math.max(px + py, 0) * 0.5;
    d = Math.sqrt(Math.min(px ** 2 + (py - 1) ** 2, (px - m) ** 2 + (py - m) ** 2)) * (Math.sign(px - py) || 1);
  }
  return d / 0.6; // de volta à escala da caixa
}
// estrela de 5 pontas (Inigo Quilez)
function sdStar(x, y, r = 0.95, rf = 0.42) {
  const n = 5;
  const an = Math.PI / n;
  const en = Math.PI / (2 + (rf * (n - 2)));
  const acsx = Math.cos(an); const acsy = Math.sin(an);
  const ecsx = Math.cos(en); const ecsy = Math.sin(en);
  let px = x;
  let py = -y; // ponta para cima
  const bn = ((Math.atan2(px, py) % (2 * an)) + 2 * an) % (2 * an) - an;
  const len = Math.hypot(px, py);
  px = len * Math.cos(bn);
  py = len * Math.abs(Math.sin(bn));
  px -= r * acsx;
  py -= r * acsy;
  const k = Math.max(0, Math.min(r * acsy / ecsy, -(px * ecsx + py * ecsy)));
  px += ecsx * k;
  py += ecsy * k;
  return Math.hypot(px, py) * Math.sign(px);
}

/**
 * Valor da máscara (0 = some, 1 = aparece) num ponto da camada.
 * @param {object} mask máscara limpa (cleanMask)
 * @param {number} x posição na camada (0–1)
 * @param {number} y posição na camada (0–1)
 * @param {number} ar largura ÷ altura da camada (para círculos redondos e giros sem distorcer)
 */
export function maskValue(mask, x, y, ar = 1) {
  if (!mask) return 1;
  // para o sistema da máscara: em unidades da ALTURA da camada (x × ar), centro na máscara, girado
  const dx = (x - mask.cx) * ar;
  const dy = y - mask.cy;
  const a = (-mask.rot * Math.PI) / 180;
  const u = dx * Math.cos(a) - dy * Math.sin(a);
  const v = dx * Math.sin(a) + dy * Math.cos(a);
  const hw = (mask.w * ar) / 2;
  const hh = mask.h / 2;
  const f = Math.max(1e-4, mask.feather * 0.5); // largura da borda suave (unidades da altura)
  let d; // distância com sinal em unidades da altura
  switch (mask.shape) {
    case 'linear': d = v; break; // aparece acima da linha
    case 'espelho': d = Math.abs(v) - hh; break;
    case 'retangulo': d = sdRoundBox(u, v, hw, hh, Math.min(hw, hh) * mask.round); break;
    case 'circulo': {
      // elipse: distância aproximada pela escala do menor eixo
      const k = Math.min(hw, hh);
      d = (Math.hypot(u / hw, v / hh) - 1) * k;
      break;
    }
    case 'coracao': { const k = Math.min(hw, hh); d = sdHeart(u / hw, v / hh) * k; break; }
    case 'estrela': { const k = Math.min(hw, hh); d = sdStar(u / hw, v / hh) * k; break; }
    default: return 1;
  }
  const val = 1 - smooth(-f, f, d);
  return mask.invert ? 1 - val : val;
}

/** Grade da máscara (0–255), linha a linha, para uma camada de W×H pixels. */
export function maskGrid(mask, W, H) {
  const out = new Uint8Array(W * H);
  const ar = W / H;
  for (let j = 0; j < H; j++) {
    const y = (j + 0.5) / H;
    for (let i = 0; i < W; i++) out[j * W + i] = Math.round(255 * maskValue(mask, (i + 0.5) / W, y, ar));
  }
  return out;
}

// ── Velocidade do clipe ──
export const SPEED_PRESETS = [0.25, 0.5, 1, 1.5, 2, 3, 4];
/** Velocidade válida (0,25–4×; 1 = normal). */
export const cleanSpeed = (v) => +clamp(v, 0.25, 4, 1).toFixed(3);
/** Quanto do arquivo o clipe usa (s): a duração na timeline × velocidade. */
export const sourceSpan = (duration, speed = 1) => +(Math.max(0, Number(duration) || 0) * cleanSpeed(speed)).toFixed(3);
/** Tempo no arquivo para um instante da timeline (prévia e render iguais). */
export function sourceTimeAt(m, t) {
  const sp = cleanSpeed(m?.speed);
  return Math.max(0, (Number(m?.offset) || 0) + (t - (Number(m?.start) || 0)) * sp);
}
/** Cadeia de atempo do FFmpeg para uma velocidade (cada atempo vai de 0,5 a 2). */
export function atempoChain(speed) {
  let s = cleanSpeed(speed);
  if (Math.abs(s - 1) < 0.001) return '';
  const parts = [];
  while (s > 2.0001) { parts.push('atempo=2'); s /= 2; }
  while (s < 0.4999) { parts.push('atempo=0.5'); s /= 0.5; }
  parts.push(`atempo=${+s.toFixed(4)}`);
  return parts.join(',');
}
