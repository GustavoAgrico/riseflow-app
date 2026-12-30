// O desenho do "Alta performance" (v1.158), nas regras tiradas das referências do dono: bloco de texto apertado
// (a palavra de ligação encosta na palavra grande), UMA cor de destaque, letra acendendo uma a uma em ~0,27 s,
// palavra atrás da cabeça com o fundo escurecido, tela cheia só no golpe. Canvas 2D: a prévia e o vídeo final
// chamam a mesma função. O fundo é transparente: por baixo está o vídeo.

import { isSoftBeat } from './performancePlan.js';
import { framePath, paintStage, printDots, STAGE_FONTS, STAGE_FONT_FILES, STAGE_LOOKS, tape, toneCss } from './performanceStages.js';

export const PERFORMANCE_FONTS = { ...STAGE_FONTS, heavy: 'RF Inter 900', sans: 'RF Inter 700', serif: 'RF Garamond Italic', script: 'RF Great Vibes', didone: 'RF Playfair 400' };
export const PERFORMANCE_FONT_FILES = [[PERFORMANCE_FONTS.script, 'GreatVibes-Regular.ttf'], [PERFORMANCE_FONTS.didone, 'S-playfair-400.ttf'], ...STAGE_FONT_FILES];

/** Os visuais, um por referência. `hot`: letra da palavra forte; `small`: a das de ligação. */
export const PERFORMANCE_LOOKS = {
  impacto: { label: 'Impacto (branco e amarelo)', accent: '#FFD21F', light: '#FF7A1A', hot: 'heavy', small: 'sans', glow: 0 },
  criador: { label: 'Criador (limão)', accent: '#D8FF3C', hot: 'heavy', small: 'sans', glow: 0.35 },
  cinema: { label: 'Cinema (vermelho manuscrito)', accent: '#E11D2E', hot: 'script', small: 'sans', glow: 0 },
  neon: { label: 'Neon (verde com brilho)', accent: '#2BFF88', hot: 'heavy', small: 'serif', glow: 1 },
  dourado: { label: 'Dourado (serifa e brilho)', accent: '#F2C75C', light: '#C9782A', hot: 'heavy', small: 'didone', glow: 0.6 },
  vermelho: { label: 'Vermelho (serifa fina)', accent: '#FF2B2B', hot: 'heavy', small: 'didone', glow: 0.8 },
};

/** Todos os visuais: os que ficam sobre o vídeo e os de palco (um por modelo de motion). */
export const ALL_LOOKS = { ...PERFORMANCE_LOOKS, ...STAGE_LOOKS };

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const outExpo = (p) => (p >= 1 ? 1 : 1 - 2 ** (-9 * clamp(p)));
const inQuad = (p) => clamp(p) ** 2;
const outBack = (p) => { const x = clamp(p) - 1; return 1 + 2.4 * x ** 3 + 1.4 * x ** 2; };
let BW = 1080; // largura virtual: 1080 na vertical; na horizontal, a altura é que vale 1080
const ENTER = 0.27;
const low = (s) => String(s || '').toLowerCase();
const DESC = /[gjpqyç,]/;
const TALL = /[A-ZÀ-Þbdfhijklt0-9!?íìîóòôõáàâãéêúü]/;

function fontOf(kind, size) { return `${size}px "${PERFORMANCE_FONTS[kind]}"`; }
/** Espaço entre letras: a grotesca pesada bem fechada, como nas referências. */
const TRACK = { heavy: -0.055, sans: -0.035, mont: -0.045, mont7: -0.03, popb: -0.05, pop: -0.04, barlow: -0.015, didb: -0.02, garb: -0.02, oswald: 0.02 };
const track = (kind, size) => (TRACK[kind] || 0) * size;
function setFont(ctx, kind, size) { ctx.font = fontOf(kind, size); ctx.letterSpacing = `${track(kind, size).toFixed(2)}px`; }
function widthOf(ctx, text, kind, size) { setFont(ctx, kind, size); return ctx.measureText(text).width - track(kind, size); }

/**
 * O bloco: `words` [{ w, t, s }] (s: 2 forte, 1 média, 0 ligação) → linhas encostadas. A forte sozinha na linha e
 * do tamanho que cabe; as de ligação pequenas, coladas no canto da vizinha. → { items, w, h } com a 1ª linha em y=0.
 */
function lockup(ctx, words, look, { maxW = 900, maxH = 520, big = 250, center = true } = {}) {
  const lines = [];
  for (let w of words) {
    const last = lines[lines.length - 1];
    if (look.upper) w = { ...w, w: String(w.w).toUpperCase() };
    if (w.s === 2) lines.push({ s: 2, ws: [w] });
    else if (last && last.s === w.s && last.ws.length < 4) last.ws.push(w);
    else if (last && last.s === 1 && w.s === 0 && last.ws.length < 3) last.ws.push(w);
    else lines.push({ s: w.s, ws: [w] });
  }
  const build = (B) => {
    let y = 0;
    let W = 0;
    const out = [];
    lines.forEach((ln, i) => {
      const text = ln.ws.map((w) => w.w).join(' ');
      const hot = ln.s === 2;
      const kind = hot ? look.hot : ln.s === 1 ? look.mid || 'heavy' : look.small;
      let size = B * (hot ? (kind === 'script' ? 1.25 : 1) : ln.s === 1 ? 0.6 : 0.34);
      const lim = maxW * (hot || ln.s === 1 ? 1 : 0.9);
      const w0 = widthOf(ctx, text, kind, size);
      if (w0 > lim) size *= lim / w0;
      const w = Math.min(lim, w0);
      // altura de verdade da letra nesta fonte (Anton e Oswald são bem mais altas que a Inter)
      setFont(ctx, kind, 100);
      const box = ctx.measureText(text);
      const up = kind === 'script' ? 0.62 : clamp((box.actualBoundingBoxAscent || 74) / 100, 0.45, 1.05) + 0.01;
      const dn = kind === 'script' ? 0.08 : clamp((box.actualBoundingBoxDescent || 0) / 100, 0, 0.35) * 0.78 + 0.01;
      const prev = out[i - 1];
      const fall = prev ? prev.dn * prev.size : 0;
      const air = prev?.hot && look.tag === 'under' ? 0.2 * prev.size : (hot || prev?.hot) && look.tag && look.tag !== 'under' ? 0.13 * (hot ? size : prev.size) : 0; // a tarja da palavra forte pede respiro
      y += i ? fall + up * size + 0.055 * Math.min(size, prev.size) + air : up * size;
      out.push({ text, ws: ln.ws, kind, size, w, y, hot, s: ln.s, dn });
      W = Math.max(W, w);
    });
    return { rows: out, w: W, h: y + 0.12 * (out[out.length - 1]?.size || 0) };
  };
  let B = big;
  let r = build(B);
  while ((r.h > maxH || r.w > maxW) && B > 60) { B *= 0.93; r = build(B); }
  const items = [];
  r.rows.forEach((ln, i) => {
    // pequena antes da grande: no canto esquerdo dela; depois: no direito
    const nb = r.rows[i + 1]?.s > ln.s ? r.rows[i + 1] : r.rows[i - 1]?.s > ln.s ? r.rows[i - 1] : null;
    let x = center ? (r.w - ln.w) / 2 : 0;
    if (nb && ln.w < nb.w * 0.8) x = (r.w - nb.w) / 2 + (nb === r.rows[i + 1] ? nb.w * 0.05 : nb.w * 0.95 - ln.w);
    ln.ws.forEach((w) => {
      items.push({ str: w.w, t: w.t, x, y: ln.y, size: ln.size, kind: ln.kind, hot: ln.hot, s: ln.s, accent: w.accent });
      setFont(ctx, ln.kind, ln.size);
      x += ctx.measureText(`${w.w} `).width;
    });
  });
  return { items, w: r.w, h: r.h };
}

/** Cor lisa, metal ou ouro (degradê na altura da letra). */
const METALS = { metal: [[0, '#FFFFFF'], [0.42, '#B9F5DF'], [0.5, '#8FE0C3'], [0.58, '#E9FFF7'], [1, '#6FE3BD']], lilac: [[0, '#FFFFFF'], [0.55, '#FFFFFF'], [1, '#A99BE0']], gold: [[0, '#FFF1C2'], [0.45, '#F2C04E'], [0.52, '#D09A38'], [0.62, '#FFE29A'], [1, '#D9962B']] };
function paintOf(ctx, c, y, size) {
  if (!METALS[c]) return c;
  const g = ctx.createLinearGradient(0, y - size * 0.76, 0, y + size * 0.14);
  METALS[c].forEach(([p, v]) => g.addColorStop(p, v));
  return g;
}
/** A marca da palavra forte (tarja, marca-texto, risco, caixa de seleção), que se abre com a palavra. */
function drawTag(ctx, it, lt, look, x0, y0, { v = 0, video = false } = {}) {
  const p = outExpo((lt - 0.03) / 0.3);
  if (lt < 0 || p <= 0) return;
  const w = widthOf(ctx, it.str, it.kind, it.size);
  // a altura de verdade da palavra nesta letra (a Anton é bem mais alta que a Inter)
  const up = Math.max((look.upper || TALL.test(it.str) ? 0.72 : 0.55) * it.size, (ctx.measureText(it.str).actualBoundingBoxAscent || 0) + it.size * 0.03);
  const down = (DESC.test(it.str) && !look.upper ? 0.24 : 0.06) * it.size;
  const x = x0 + it.x;
  const y = y0 + it.y;
  const pad = it.size * 0.14;
  ctx.save();
  if (look.tag === 'pill' || look.tag === 'bar') {
    ctx.fillStyle = look.tag === 'bar' && !v && !video ? '#FFFFFF' : look.accent;
    const H = up + down + pad * 1.3;
    ctx.beginPath();
    ctx.roundRect(x - pad * 1.5, y - up - pad * 0.65, (w + pad * 3) * p, H, look.tag === 'pill' ? H / 2 : 0);
    ctx.fill();
  } else if (look.tag === 'marker') { // marca-texto: duas passadas tortas
    ctx.fillStyle = look.accent;
    ctx.translate(x - pad, y);
    ctx.rotate(-0.012);
    ctx.beginPath();
    const W = (w + pad * 2) * p;
    ctx.moveTo(0, -up * 0.9); ctx.lineTo(W, -up * 0.98); ctx.lineTo(W + 14, -up * 0.4); ctx.lineTo(W - 6, down + pad * 0.5); ctx.lineTo(8, down + pad * 0.7); ctx.lineTo(-10, -up * 0.35);
    ctx.fill();
  } else if (look.tag === 'under') {
    ctx.strokeStyle = v && !video ? '#FFFFFF' : look.accent;
    ctx.lineWidth = it.size * 0.075;
    ctx.lineCap = 'round';
    const Y = y + down + it.size * 0.13;
    ctx.beginPath();
    for (let i = 0; i <= 24 * p; i += 1) { const q = i / 24; const px = x + q * w; const py = Y + Math.sin(q * 3.1) * it.size * -0.055 + q * 6; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
    ctx.stroke();
  } else if (look.tag === 'box') {
    const c = video ? '#FFFFFF' : look.inks[v][0];
    const bx = x - pad * 1.3; const by = y - up - pad; const bw = (w + pad * 2.6) * p; const bh = up + down + pad * 2;
    ctx.strokeStyle = c;
    ctx.lineWidth = 4;
    ctx.setLineDash([16, 12]);
    ctx.strokeRect(bx, by, bw, bh);
    ctx.setLineDash([]);
    ctx.fillStyle = look.accent;
    [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(([i, j]) => { ctx.beginPath(); ctx.arc(bx + bw * i, by + bh * j, 15, 0, Math.PI * 2); ctx.fill(); });
  }
  ctx.restore();
}
/** Letra da palavra forte por cima da marca dela, no vídeo. */
const TAG_INK = { pill: '#FFFFFF', bar: '#101010', marker: '#1B1B1B' };

/** Uma palavra entrando: letra a letra, de baixo e desfocada; a manuscrita é "escrita" da esquerda para a direita. */
function drawWord(ctx, it, lt, { color, glow = 0, glowColor, x0 = 0, y0 = 0, shadow = 0.55, drop = 0.22, split = 0, enter = null }) {
  if (lt < 0) return;
  setFont(ctx, it.kind, it.size);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const x = x0 + it.x;
  const y = y0 + it.y;
  ctx.fillStyle = paintOf(ctx, color, y, it.size);
  const paint = (str, px, py) => {
    if (shadow) { ctx.shadowColor = `rgba(0,0,0,${shadow})`; ctx.shadowBlur = it.size * 0.16; ctx.shadowOffsetY = it.size * 0.03; ctx.fillText(str, px, py); }
    if (glow) { ctx.shadowColor = glowColor; ctx.shadowBlur = it.size * 0.28 * glow; ctx.shadowOffsetY = 0; ctx.fillText(str, px, py); }
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    if (split) { const f = ctx.fillStyle; const a = ctx.globalAlpha; ctx.globalAlpha = a * 0.75; ctx.fillStyle = '#FF2A3C'; ctx.fillText(str, px - split, py); ctx.fillStyle = '#1FD8FF'; ctx.fillText(str, px + split, py); ctx.globalAlpha = a; ctx.fillStyle = f; }
    ctx.fillText(str, px, py);
  };
  if (it.kind === 'script') {
    const p = clamp(lt / 0.42);
    const w = ctx.measureText(it.str).width;
    ctx.save();
    ctx.globalAlpha *= clamp(lt / 0.08);
    ctx.beginPath();
    ctx.rect(x - it.size, y - it.size * 1.4, it.size + (w + it.size * 0.4) * (1 - (1 - p) ** 2) + 2, it.size * 2.4);
    ctx.clip();
    paint(it.str, x, y);
    ctx.restore();
    return;
  }
  if (enter && lt < 0.34 && it.s > 0) { // a palavra inteira: desliza, entra em foco ou bate como carimbo
    const e = outExpo(lt / 0.34);
    const w = ctx.measureText(it.str).width;
    ctx.save();
    ctx.globalAlpha *= clamp(lt / 0.09);
    ctx.translate(x + w / 2, y - it.size * 0.35);
    if (enter === 'slide') { ctx.translate((1 - e) * -it.size * 1.1, 0); if (e < 0.9) ctx.filter = `blur(${((1 - e) * it.size * 0.045).toFixed(1)}px)`; }
    else if (enter === 'focus') { ctx.scale(1.12 - 0.12 * e, 1.12 - 0.12 * e); if (e < 0.94) ctx.filter = `blur(${((1 - e) * it.size * 0.1).toFixed(1)}px)`; }
    else { ctx.scale(1.7 - 0.7 * e, 1.7 - 0.7 * e); ctx.rotate((1 - e) * -0.1); }
    ctx.translate(-x - w / 2, -y + it.size * 0.35);
    paint(it.str, x, y);
    ctx.restore();
    return;
  }
  if (lt >= ENTER + 0.03 * it.str.length || it.s === 0) { // assentada (ou pequena: entra inteira)
    const e = outExpo(lt / ENTER);
    ctx.save();
    ctx.globalAlpha *= clamp(lt / 0.12);
    paint(it.str, x, y + (1 - e) * it.size * 0.4);
    ctx.restore();
    return;
  }
  const gap = Math.min(0.022, 0.16 / it.str.length);
  for (let i = 0; i < it.str.length; i++) {
    const l = lt - i * gap;
    if (l <= 0) break;
    const e = outExpo(l / ENTER);
    const dx = ctx.measureText(it.str.slice(0, i)).width;
    ctx.save();
    ctx.globalAlpha *= clamp(l / 0.1);
    if (e < 0.93) ctx.filter = `blur(${((1 - e) * it.size * 0.05).toFixed(1)}px)`;
    paint(it.str[i], x + dx, y + (1 - e) * it.size * drop);
    ctx.restore();
  }
}

/** Sombra de baixo para cima (o texto do terço de baixo se lê sobre qualquer roupa). */
function floor(ctx, VH, top, a) {
  const g = ctx.createLinearGradient(0, VH * top, 0, VH);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.45, `rgba(0,0,0,${0.5 * a})`);
  g.addColorStop(1, `rgba(0,0,0,${0.82 * a})`);
  ctx.fillStyle = g;
  ctx.fillRect(-2, VH * top, BW + 4, VH * (1 - top) + 2);
}
const colorOf = (it, look) => (it.hot || it.accent ? (it.hot && TAG_INK[look.tag]) || look.onVideo || look.accent : '#FFFFFF');
function drawBlock(ctx, L, t, look, x0, y0, opt = {}) {
  if (look.tag) for (const it of L.items) if (it.hot) drawTag(ctx, it, t - it.t, look, x0, y0, { v: opt.v, video: opt.v === undefined });
  // pequenas por último: ficam por cima da grande onde encostam
  for (const it of [...L.items].sort((a, b) => b.s - a.s)) drawWord(ctx, it, t - it.t, { color: opt.color?.(it) || colorOf(it, look), glow: it.hot ? look.glow : 0, glowColor: look.accent, split: it.hot && look.split ? it.size * 0.018 : 0, enter: look.enter, x0, y0, ...opt.word });
}
const up = (s, look) => (look.upper ? String(s).toUpperCase() : String(s));
/** Claridade de uma cor #rrggbb (0–1). */
const lum = (c) => { const n = Number.parseInt(String(c).slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
function rounded(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
/** Cores do texto sobre o palco do modelo. */
const inkOf = (look, v) => { const [ink, hot] = look.inks[v]; return (it) => (it.hot || it.accent ? hot : ink); };

/** Cada palavra (ou ligação + palavra) enchendo a largura: o texto É a tela. */
function lockupFill(ctx, words, look, { maxW, maxH }) {
  const rows = [];
  for (const w of words) { const last = rows[rows.length - 1]; if (last && last.every((x) => x.s === 0) && last.length < 3) last.push(w); else rows.push([w]); }
  const kind = 'heavy';
  const size = (B) => rows.map((r) => { const str = r.map((w) => w.w.toUpperCase()).join(' '); return { r, str, size: Math.min(B, (maxW / widthOf(ctx, str, kind, 100)) * 100) }; });
  let B = 620;
  let rs = size(B);
  const tall = (l) => l.reduce((a, x) => a + x.size * 0.78, 0);
  while (tall(rs) > maxH && B > 60) { B *= 0.94; rs = size(B); }
  const items = [];
  let y = 0;
  for (const row of rs) {
    y += row.size * 0.73;
    let x = (maxW - widthOf(ctx, row.str, kind, row.size)) / 2;
    for (const w of row.r) { const str = w.w.toUpperCase(); items.push({ str, t: w.t, x, y, size: row.size, kind, hot: w.s === 2, s: Math.max(1, w.s) }); setFont(ctx, kind, row.size); x += ctx.measureText(`${str} `).width; }
    y += row.size * 0.05;
  }
  return { items, w: maxW, h: y };
}

const mix = (a, b, p) => a + (b - a) * p;
/** A pessoa dentro da arte do modelo: a moldura se fecha em volta dela e a cabeça salta para fora, na frente da palavra. */
function stagePerson(ctx, b, t, { VH, look, env, out, k, index }) {
  const lt = t - b.start;
  const words = b.words || [];
  const frame = env.frame?.(t);
  const has = Boolean(env.layer && env.hasMask !== false && env.mask);
  const back = clamp((t - (b.end - 0.16)) / 0.16) ** 2;
  const go = outExpo(lt / 0.5) * (1 - back);
  const v = paintStage(ctx, BW, VH, look, lt, { index, word: b.data.big, person: true });
  const head = env.head?.(t) || { top: b.data.headTop ?? 0.2, cx: b.data.cx ?? 0.5, h: (b.data.chin ?? 0.62) - (b.data.headTop ?? 0.2) };
  const cx = clamp(head.cx, 0.1, 0.9);
  const spot = headPlace(head);
  const f = mix(1, spot.f, go) * (1 + 0.014 * lt * go);
  const F = { w: BW * f, h: VH * f };
  F.x = (BW - F.w) / 2 + (0.5 - cx) * F.w * 0.9 * go;
  F.y = spot.y * VH * go;
  const hy = F.y + head.top * F.h;
  const fh = Math.max(120, head.h * F.h);
  const fx = F.x + cx * F.w;
  const wide = BW > VH;
  // onde a moldura termina
  const lim = (x, w) => { const l = Math.max(x, F.x + 2); return { x: l, w: Math.min(x + w, F.x + F.w - 2) - l }; };
  let box;
  if (look.shape === 'disc' || look.shape === 'blob') {
    // nunca mais larga que a imagem: senão aparece o corte reto do ombro
    const D = Math.min(F.w * 0.985, VH * 0.6, fh * 2.2);
    box = { ...lim(fx - D / 2, D), y: hy + fh * 0.22 };
    box.h = look.shape === 'blob' ? box.w * 1.2 : box.w;
  } else if (look.shape === 'arch') { const w = Math.min(BW * 0.76, fh * 1.9); box = { ...lim(fx - w / 2, w), y: hy + fh * 0.12 }; box.h = VH + 20 - box.y; }
  else { const w = wide ? Math.min(BW * 0.5, fh * 2.6) : BW * 0.8; box = { ...lim(fx - w / 2, w), y: hy + fh * 0.27 }; if (look.card?.skew) { box.x += box.w * 0.07; box.w *= 0.86; } box.h = VH * (look.card?.bottom || 0.935) - box.y; }
  const M = { x: mix(0, box.x, go), y: mix(0, box.y, go), w: mix(BW, box.w, go), h: mix(VH, box.h, go) };
  const rot = ((look.card?.rot || 0) * Math.PI) / 180 * go;
  const turn = (fn) => { ctx.save(); if (rot) { ctx.translate(M.x + M.w / 2, M.y + M.h / 2); ctx.rotate(rot); ctx.translate(-M.x - M.w / 2, -M.y - M.h / 2); } fn(); ctx.restore(); };
  const inner = go < 0.02 ? { ...look, shape: 'card', card: {} } : look;
  if (frame && look.shape !== 'fade') {
    turn(() => {
      const bd = (look.card?.border || 0) * go;
      ctx.save();
      ctx.shadowColor = `rgba(0,0,0,${0.42 * go})`;
      ctx.shadowBlur = 60;
      ctx.shadowOffsetY = 24;
      ctx.fillStyle = look.shape === 'blob' ? '#EADCB8' : look.card?.borderColor || '#111';
      framePath(ctx, inner, M, bd + (look.shape === 'blob' ? 16 * go : 0));
      ctx.fill();
      ctx.restore();
      ctx.save();
      framePath(ctx, inner, M);
      ctx.clip();
      if (look.shape === 'blob') { ctx.fillStyle = '#E4D3A8'; ctx.fillRect(M.x, M.y, M.w, M.h); ctx.globalAlpha = 1 - go; ctx.drawImage(frame, F.x, F.y, F.w, F.h); ctx.globalAlpha = 1; } else ctx.drawImage(frame, F.x, F.y, F.w, F.h);
      if (look.duo) { ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = 0.9 * go; ctx.fillStyle = look.duo; ctx.fillRect(M.x, M.y, M.w, M.h); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; } else { ctx.fillStyle = `rgba(0,0,0,${0.2 * go})`; ctx.fillRect(M.x, M.y, M.w, M.h); }
      if (look.card?.disc) { ctx.globalAlpha = go; ctx.fillStyle = look.card.disc; ctx.beginPath(); ctx.arc(fx, hy + fh * 0.62, fh * 0.98 * go, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1; }
      ctx.restore();
    });
  }
  // a palavra, atrás da cabeça e na frente da moldura
  const tagged = look.tag && look.tag !== 'under';
  const pre = words.filter((w) => w.pre).slice(-4);
  const post = words.filter((w) => !w.pre).slice(0, 5);
  const big = { w: b.data.big, t: b.data.bigAt, s: 2 };
  const L = lockup(ctx, [...pre.map((w) => ({ ...w, s: 0 })), big], look, { maxW: BW * (tagged ? 0.79 : 0.93), maxH: Math.max(210, Math.min(620, hy * 1.12)), big: 520 });
  const row = L.items.find((x) => x.s === 2);
  const y0 = clamp(hy + row.size * (tagged ? -0.06 : 0.14) - row.y, VH * 0.045, VH * 0.55);
  ctx.save();
  ctx.globalAlpha *= out;
  drawBlock(ctx, L, t, look, (BW - L.w) / 2, y0 + (1 - out) * 60 - lt * 5, { v, color: inkOf(look, v), word: { drop: 0.5, shadow: 0 } });
  ctx.restore();
  // as bordas da imagem se desfazem no escuro (senão o ombro acaba num corte reto)
  const melt = (g) => {
    g.globalCompositeOperation = 'destination-in';
    const H1 = g.createLinearGradient(F.x, 0, F.x + F.w, 0);
    const e = 0.16 * go + 0.0001;
    [[0, 1 - go], [e, 1], [1 - e, 1], [1, 1 - go]].forEach(([p, a]) => H1.addColorStop(p, `rgba(0,0,0,${a})`));
    g.fillStyle = H1;
    g.fillRect(-2, -2, BW + 4, VH + 4);
    const V1 = g.createLinearGradient(0, VH * 0.7, 0, VH);
    V1.addColorStop(0, 'rgba(0,0,0,1)');
    V1.addColorStop(1, `rgba(0,0,0,${1 - 0.75 * go})`);
    g.fillStyle = V1;
    g.fillRect(-2, -2, BW + 4, VH + 4);
    g.globalCompositeOperation = 'source-over';
  };
  if (frame && has && look.rim && look.shape === 'fade' && go > 0.2) { // luz de néon em volta dela
    const g = env.layer(k);
    for (const [n, a] of [[9, 0.16], [5, 0.3], [2, 0.75]]) { g.globalAlpha = a * go; g.drawImage(env.mask(t, { grow: n, color: look.rim }), F.x, F.y, F.w, F.h); }
    g.globalAlpha = 1;
    melt(g);
    ctx.drawImage(g.canvas, 0, 0, BW, VH);
  }
  // ela, recortada, por cima
  if (frame && has) {
    const g = env.layer(k);
    g.drawImage(frame, F.x, F.y, F.w, F.h);
    if (look.duo) { g.globalCompositeOperation = 'soft-light'; g.globalAlpha = 0.55 * go; g.fillStyle = look.duo; g.fillRect(0, 0, BW, VH); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; }
    if (look.dots) printDots(g, { x: Math.max(0, M.x), y: Math.max(0, hy - 20), w: Math.min(BW, M.w), h: VH - Math.max(0, hy - 20) });
    if (look.shape === 'fade') melt(g);
    g.globalCompositeOperation = 'destination-in';
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'low';
    g.setTransform(1, 0, 0, 1, 0, 0); // em pixels de verdade (ver acima)
    g.drawImage(env.mask(t), F.x * k, F.y * k, F.w * k, F.h * k);
    turn(() => {
      const cap = hy - fh * 0.1; // nada do recorte vale acima da cabeça (sobras do fundo)
      const col = (x, w, y) => ctx.rect(x, cap, w, y - cap);
      ctx.beginPath(); // dentro da moldura, ou acima dela
      if (look.shape === 'fade') col(-50, BW + 100, VH + 50);
      else if ((look.shape === 'disc' || look.shape === 'blob') && go > 0.02) { col(M.x + M.w * 0.03, M.w * 0.94, M.y + M.h * 0.46); ctx.ellipse(M.x + M.w / 2, M.y + M.h / 2, M.w * 0.49, M.h * 0.49, 0, 0, Math.PI * 2); }
      else if (look.card?.skew) { const s = M.w * 0.06; ctx.moveTo(M.x + s * 2, cap); ctx.lineTo(M.x + M.w + s, cap); ctx.lineTo(M.x + M.w + s, M.y); ctx.lineTo(M.x + M.w - s, M.y + M.h); ctx.lineTo(M.x - s, M.y + M.h); ctx.closePath(); }
      else col(M.x, M.w, M.y + M.h);
      ctx.clip();
      if (look.rim && look.shape !== 'fade' && go > 0.2) {
        ctx.globalAlpha = go;
        ctx.drawImage(env.mask(t, { grow: 4, color: look.rim }), F.x, F.y, F.w, F.h);
        ctx.globalAlpha = 1;
      }
      ctx.setTransform(k, 0, 0, k, 0, 0);
      if (rot) { ctx.translate(M.x + M.w / 2, M.y + M.h / 2); ctx.rotate(rot); ctx.translate(-M.x - M.w / 2, -M.y - M.h / 2); }
      ctx.drawImage(g.canvas, 0, 0, BW, VH);
    });
  }
  if (look.card?.tape && go > 0.3) turn(() => tape(ctx, M.x + M.w * 0.86, M.y + 14, look.card.tape));
  if (look.card?.shine) { const q = (lt * 0.55) % 1.6; ctx.save(); framePath(ctx, look, M); ctx.clip(); ctx.globalCompositeOperation = 'lighter'; const X = M.x + M.w * (q * 1.5 - 0.4); const S = ctx.createLinearGradient(X, 0, X + 260, 90); S.addColorStop(0, 'rgba(200,255,236,0)'); S.addColorStop(0.5, 'rgba(200,255,236,0.14)'); S.addColorStop(1, 'rgba(200,255,236,0)'); ctx.fillStyle = S; ctx.fillRect(M.x, M.y, M.w, M.h); ctx.restore(); }
  if (post.some((w) => w.s === 1)) {
    ctx.save();
    if (look.shape !== 'fade' && frame) { framePath(ctx, inner, M); ctx.clip(); }
    floor(ctx, VH, 0.6, clamp(lt / 0.2) * out);
    ctx.restore();
    const P = lockup(ctx, post, look, { maxW: Math.min(BW * 0.8, M.w * 0.92), maxH: Math.min(240, VH * 0.24), big: 230 });
    ctx.save();
    ctx.globalAlpha *= out;
    drawBlock(ctx, P, t, look, M.x + M.w / 2 - P.w / 2, Math.min(VH * 0.875, look.shape === 'disc' || look.shape === 'blob' ? M.y + M.h * 0.9 : VH) - P.h);
    ctx.restore();
  }
}
/** A frase em tela cheia no palco do modelo (com o objeto de verdade, quando a frase fala dele). */
function stageSlam(ctx, b, t, { VH, look, env, out, index }) {
  const lt = t - b.start;
  const v = paintStage(ctx, BW, VH, look, lt, { index, word: b.data.keyword || b.data.big, ask: /\?/.test(b.data.text || ''), object: Boolean(b.data.element) });
  const img = b.data.element ? env.image?.(b.data.element) : null;
  const wide = BW > VH;
  const list = b.type === 'pf-behind' || b.type === 'pf-art' ? [...b.words.filter((w) => w.pre), { w: b.data.big, t: b.data.bigAt, s: 2 }, ...b.words.filter((w) => !w.pre)] : b.words;
  const box = { maxW: wide && img ? BW * 0.52 : BW * (look.tag && look.tag !== 'under' ? 0.78 : look.layout === 'card' ? 0.74 : look.layout === 'tilt' ? 0.8 : 0.88), maxH: VH * (img && !wide ? 0.36 : 0.6), big: 430, center: look.layout !== 'left' };
  const L = look.layout === 'fill' ? lockupFill(ctx, list, look, { maxW: box.maxW + (wide ? 0 : BW * 0.05), maxH: box.maxH }) : lockup(ctx, list, look, box);
  const since = Math.min(...list.map((w) => (t >= w.t ? t - w.t : 9)));
  const kick = 1 + 0.035 * Math.exp(-since * 13) + 0.012 * lt;
  const X = look.layout === 'left' && !wide ? BW * 0.065 + L.w / 2 : wide && img ? BW * 0.34 : BW / 2;
  const Y = img && !wide ? VH * 0.7 : VH * 0.5;
  if (img) { // o objeto entra girando de leve e flutua
    const e = outBack((lt - 0.02) / 0.4);
    const S = (wide ? VH * 0.72 : Math.min(BW * 0.82, VH * 0.42)) * Math.max(0.01, e) * (1 + 0.02 * lt);
    const q = Math.min(1, S / Math.max(img.width, img.height));
    const iw = img.width * q * (S / (Math.max(img.width, img.height) * q)); const ih = (img.height / img.width) * iw;
    ctx.save();
    ctx.globalAlpha *= out * clamp(lt / 0.12);
    ctx.translate(wide ? BW * 0.79 : BW / 2, (wide ? VH * 0.52 : VH * 0.31) + Math.sin(lt * 1.8) * 10);
    ctx.rotate(-0.12 * (1 - e) + Math.sin(lt * 1.1) * 0.025);
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 50;
    ctx.shadowOffsetY = 34;
    if (look.tone?.gray > 0.5) ctx.filter = toneCss({ ...look.tone, gray: 1 });
    ctx.drawImage(img, -iw / 2, -ih / 2, iw, ih);
    ctx.restore();
  }
  ctx.save();
  ctx.translate(X, Y);
  if (look.layout === 'tilt') ctx.rotate(-0.09);
  ctx.scale(kick, kick);
  ctx.globalAlpha *= out;
  if (look.layout === 'card') { // o cartão da marca segura a frase
    const e = outBack((lt - 0.02) / 0.4);
    ctx.save();
    ctx.scale(Math.max(0.01, e), Math.max(0.01, e));
    ctx.shadowColor = 'rgba(30,15,110,0.4)'; ctx.shadowBlur = 80; ctx.shadowOffsetY = 34;
    ctx.fillStyle = v ? '#FFFFFF' : '#5B4BE1';
    ctx.beginPath(); ctx.roundRect(-L.w / 2 - 70, -L.h / 2 - 80, L.w + 140, L.h + 160, 72); ctx.fill();
    ctx.restore();
  }
  const ink = look.layout === 'card' ? (it) => (v ? (it.hot ? '#5B4BE1' : '#231B63') : it.hot ? '#FFFFFF' : '#DAD5FF') : inkOf(look, v);
  drawBlock(ctx, L, t, look, -L.w / 2, -L.h / 2, { v, color: ink, word: { shadow: 0, drop: 0.35 } });
  ctx.restore();
}

/**
 * O golpe em tela cheia, composto como peça gráfica (duas montagens que se alternam com a do modelo):
 *  "eco": a palavra forte no centro, repetida em contorno para cima e para baixo, cada linha andando para um lado;
 *  "canto": a frase no alto e a palavra enorme no pé, saindo da tela, com uma régua que se desenha.
 */
function stagePoster(ctx, b, t, { VH, look, out, index }, kind) {
  const lt = t - b.start;
  const v = paintStage(ctx, BW, VH, look, lt, { index, word: '', person: true });
  const [ink, hot] = look.inks[v];
  const hotW = b.words.find((w) => w.s === 2) || b.words[b.words.length - 1];
  const rest = b.words.filter((w) => w !== hotW).map((w) => ({ ...w, s: Math.min(1, w.s) }));
  const before = rest.filter((w) => w.t <= hotW.t); const after = rest.filter((w) => w.t > hotW.t);
  const str = up(hotW.w, look);
  const tagged = look.tag && look.tag !== 'under';
  const max = tagged ? BW * 0.76 : BW * 0.9;
  const face = look.hot === 'script' ? 'heavy' : look.hot;
  const size = Math.min(kind === 'canto' ? 560 : 430, VH * 0.3, (max / widthOf(ctx, str, face, 100)) * 100);
  const w = widthOf(ctx, str, face, size);
  const since = t - hotW.t;
  const kick = 1 + 0.03 * Math.exp(-Math.max(0, since) * 12) + 0.01 * lt;
  const small = { ...look, tag: null };
  ctx.save();
  ctx.globalAlpha *= out;
  if (kind === 'eco') {
    const cy = VH * 0.5 + size * 0.36;
    const step = size * 0.98;
    ctx.save();
    ctx.strokeStyle = solid(ink, look); ctx.lineWidth = Math.max(3, size * 0.014); ctx.lineJoin = 'round';
    setFont(ctx, face, size); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    for (const d of [-3, -2, -1, 1, 2, 3]) {
      const p = outExpo((since - 0.05 * Math.abs(d)) / 0.42);
      if (p <= 0) continue;
      ctx.globalAlpha = out * (0.72 - 0.17 * Math.abs(d)) * p;
      ctx.strokeText(str, (BW - w) / 2 + (d % 2 ? 1 : -1) * (26 + lt * 26) * p, cy + d * step * (0.55 + 0.45 * p) + (d < 0 ? -1 : 1) * (tagged ? size * 0.16 : 0));
    }
    ctx.restore();
    ctx.translate(BW / 2, VH / 2); ctx.scale(kick, kick); ctx.translate(-BW / 2, -VH / 2);
    const one = { items: [{ str, t: hotW.t, x: 0, y: 0, size, kind: face, hot: true, s: 2 }] };
    drawBlock(ctx, one, t, look, (BW - w) / 2, cy, { v, color: () => hot, word: { shadow: 0, drop: 0.35 } });
    const lines = [[before, VH * 0.105, 0], [after, VH * 0.895, 1]];
    for (const [ws, y, foot] of lines) if (ws.length) { const L = lockup(ctx, ws, small, { maxW: BW * 0.8, maxH: VH * 0.13, big: 200 }); drawBlock(ctx, L, t, small, (BW - L.w) / 2, foot ? y - L.h : y, { v, color: () => ink, word: { shadow: 0 } }); }
  } else {
    const x = BW * 0.065;
    // a palavra em contorno, deitada na lateral, subindo devagar
    ctx.save();
    const g = Math.min(BW * 0.52, 520);
    ctx.translate(BW * 0.97, VH * 0.66 - lt * 34 + (1 - outExpo(lt / 0.6)) * 200);
    ctx.rotate(-Math.PI / 2);
    setFont(ctx, face, g); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.strokeStyle = solid(ink, look); ctx.lineWidth = 4; ctx.lineJoin = 'round';
    ctx.globalAlpha *= 0.3 * outExpo(lt / 0.5);
    ctx.strokeText(str, 0, 0);
    ctx.restore();
    const ruler = VH * 0.9 - size * 0.82 - (tagged ? size * 0.2 : 0) - 44;
    if (before.length) { const L = lockup(ctx, before.map((q) => ({ ...q, s: 1 })), { ...small, mid: look.small }, { maxW: BW * 0.8, maxH: VH * 0.3, big: 300, center: false }); drawBlock(ctx, L, t, small, x, ruler - 40 - L.h, { v, color: () => ink, word: { shadow: 0, drop: 0.35 } }); }
    ctx.fillStyle = solid(hot, look); // a régua que se desenha
    ctx.globalAlpha *= 0.9;
    ctx.fillRect(x, ruler, (BW - x * 2) * outExpo((lt - 0.05) / 0.6), 7);
    ctx.globalAlpha = out;
    ctx.translate(x, VH * 0.9); ctx.scale(kick, kick); ctx.translate(-x, -VH * 0.9);
    const one = { items: [{ str, t: hotW.t, x: tagged ? size * 0.2 : 0, y: 0, size, kind: face, hot: true, s: 2 }] };
    drawBlock(ctx, one, t, look, x, VH * 0.9 - size * 0.12, { v, color: () => hot, word: { shadow: 0, drop: 0.45 } });
    if (after.length) { const L = lockup(ctx, after, small, { maxW: BW * 0.7, maxH: VH * 0.1, big: 150, center: false }); drawBlock(ctx, L, t, small, x, VH * 0.9 + 14, { v, color: () => ink, word: { shadow: 0 } }); }
  }
  ctx.restore();
}

/** Fundo do golpe: preto com luz da cor de destaque em dois cantos. */
function stage(ctx, VH, look, lt, a, flip) {
  ctx.fillStyle = `rgba(4,4,6,${a})`;
  ctx.fillRect(-2, -2, BW + 4, VH + 4);
  const spots = [[flip ? BW : 0, VH * 0.06], [flip ? 0 : BW, VH * 0.96]];
  for (const [x, y] of spots) {
    const r = VH * (0.42 + 0.05 * Math.sin(lt * 1.7));
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const c = look.light || look.accent;
    g.addColorStop(0, `${c}5A`);
    g.addColorStop(0.5, `${c}1C`);
    g.addColorStop(1, `${c}00`);
    ctx.fillStyle = g;
    ctx.fillRect(-2, -2, BW + 4, VH + 4);
  }
}

/** O fundo da cena cheia: o palco do modelo ou o escuro com luz. → [cor do texto, da palavra forte, versão do palco] */
function backdrop(ctx, b, lt, { VH, look, out, index }, opt = {}) {
  if (look.stage) { const v = paintStage(ctx, BW, VH, look, lt, { index, word: b.data.keyword || b.data.big, ...opt }); return [...look.inks[v], v]; }
  stage(ctx, VH, look, lt, clamp(lt / 0.05 + 0.4) * out, index % 2);
  return ['#FFFFFF', look.accent, undefined];
}
/** Cor sólida para peças gráficas (o metal e o ouro só existem em letra). */
const solid = (c, look) => (METALS[c] ? look.accent : c);
/** A seta do mouse, com a ponta em 0,0. */
function cursor(ctx, x, y, s = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 6;
  ctx.fillStyle = '#0A0A0C'; ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 7; ctx.lineJoin = 'round';
  ctx.beginPath();
  [[0, 0], [0, 84], [22, 64], [38, 98], [56, 90], [40, 57], [68, 55]].forEach(([a, c], i) => (i ? ctx.lineTo(a, c) : ctx.moveTo(a, c)));
  ctx.closePath();
  ctx.stroke();
  ctx.shadowColor = 'transparent';
  ctx.fill();
  ctx.restore();
}
/** A imagem cobrindo a caixa (corta o que sobra), com zoom lento. `fy`: que altura da foto fica no meio. */
function cover(ctx, img, x, y, w, h, z = 1, fy = 0.42) {
  const q = Math.max(w / img.width, h / img.height) * z;
  const iw = img.width * q; const ih = img.height * q;
  ctx.drawImage(img, x + (w - iw) / 2, Math.min(y, Math.max(y + h - ih, y + h / 2 - ih * fy)), iw, ih);
}
const wordsWithBig = (b) => [...b.words.filter((w) => w.pre).slice(-4), { w: b.data.big, t: b.data.bigAt, s: 2 }, ...b.words.filter((w) => !w.pre).slice(0, 4)];

const DRAW = {
  // a pessoa recortada dentro da arte do modelo (rara: uma ou duas por vídeo)
  'pf-art': (ctx, b, t, o) => { if (o.look.stage) (o.env.frame ? stagePerson : stageSlam)(ctx, b, t, o); else DRAW['pf-behind'](ctx, b, t, o); },
  // a imagem da cena que a fala conta: em quadro com o título encaixado no alto, ou enchendo a tela
  'pf-photo': (ctx, b, t, o) => {
    const { VH, look, env, out, index } = o;
    const img = b.data.image ? env.image?.(b.data.image) : null;
    if (!img) { (look.stage ? stageSlam : DRAW['pf-slam'])(ctx, { ...b, words: look.stage ? b.words : wordsWithBig(b) }, t, o); return; }
    const lt = t - b.start;
    const wide = BW > VH;
    // na moldura, P&B claro (cena de caverna não vira breu); enchendo a tela, a cor da cena
    const tone = look.tone?.gray > 0.5 ? toneCss({ gray: look.tone.gray, contrast: 1.04, bright: 1.18 }) : 'none';
    const full = index % 2 === 0 || look.shape === 'fade' || !look.stage;
    const list = wordsWithBig(b);
    if (full) {
      ctx.save();
      ctx.globalAlpha *= clamp(lt / 0.08) * out;
      ctx.beginPath(); ctx.rect(-2, -2, BW + 4, VH + 4); ctx.clip();
      cover(ctx, img, -2, -2, BW + 4, VH + 4, 1.14 - 0.1 * outExpo(lt / 0.55) + 0.022 * lt);
      ctx.restore();
      floor(ctx, VH, 0.42, clamp(lt / 0.2) * out);
      const L = lockup(ctx, list, look, { maxW: wide ? BW * 0.6 : 940, maxH: VH * 0.3, big: 330 });
      ctx.save();
      ctx.globalAlpha *= out;
      drawBlock(ctx, L, t, look, (BW - L.w) / 2, VH * 0.86 - L.h - lt * 6);
      ctx.restore();
      return;
    }
    const [ink, hot, v] = backdrop(ctx, b, lt, o, { person: true });
    const e = outExpo((lt - 0.02) / 0.5);
    const frameLook = look.shape === 'disc' ? { shape: 'disc' } : look;
    const L = lockup(ctx, list, look, { maxW: wide ? BW * 0.42 : BW * (look.tag && look.tag !== 'under' ? 0.79 : 0.9), maxH: VH * (wide ? 0.6 : 0.27), big: 400 });
    const box = wide ? { w: VH * 0.7, h: VH * 0.78 } : { w: BW * 0.76, h: VH * 0.5 };
    if (look.shape === 'disc') { box.w = Math.min(box.w, box.h); box.h = box.w; }
    box.x = wide ? BW * 0.56 : (BW - box.w) / 2;
    const y1 = VH * 0.075;
    box.y = (wide ? (VH - box.h) / 2 : Math.max(VH * 0.33, y1 + L.h * 0.86)) + (1 - e) * VH * 0.4;
    ctx.save();
    ctx.globalAlpha *= out;
    ctx.translate(box.x + box.w / 2, box.y + box.h / 2);
    ctx.rotate((((look.card?.rot || 0) + (1 - e) * 5) * Math.PI) / 180);
    ctx.translate(-box.x - box.w / 2, -box.y - box.h / 2);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 60; ctx.shadowOffsetY = 26;
    ctx.fillStyle = look.shape === 'blob' ? '#EADCB8' : look.card?.borderColor || '#111';
    framePath(ctx, frameLook, box, (look.card?.border || 0) + (look.shape === 'blob' ? 16 : 0));
    ctx.fill();
    ctx.restore();
    ctx.save();
    framePath(ctx, frameLook, box);
    ctx.clip();
    ctx.filter = tone;
    cover(ctx, img, box.x, box.y, box.w, box.h, 1.05 + 0.03 * lt);
    ctx.filter = 'none';
    if (look.dots) printDots(ctx, box);
    ctx.restore();
    if (look.card?.tape) tape(ctx, box.x + box.w * 0.86, box.y + 14, look.card.tape);
    ctx.restore();
    ctx.save();
    ctx.globalAlpha *= out;
    drawBlock(ctx, L, t, look, wide ? BW * 0.07 : (BW - L.w) / 2, wide ? (VH - L.h) / 2 : Math.max(y1, box.y - (1 - e) * VH * 0.4 - L.h * 0.86), { v, color: (it) => (it.hot ? hot : ink), word: { shadow: 0, drop: 0.35 } });
    ctx.restore();
  },
  // objeto de verdade saltando de um disco com anel pontilhado, a frase embaixo
  'pf-object': (ctx, b, t, o) => {
    const { VH, look, env, out } = o;
    const img = b.data.element ? env.image?.(b.data.element) : null;
    if (!img) { DRAW['pf-slam'](ctx, b, t, o); return; }
    const lt = t - b.start;
    const wide = BW > VH;
    const [ink, hot, v] = backdrop(ctx, b, lt, o, { object: true });
    const R = wide ? VH * 0.3 : BW * 0.29;
    const cx = wide ? BW * 0.27 : BW / 2;
    const cy = wide ? VH * 0.5 : VH * 0.36;
    const e = outBack((lt - 0.02) / 0.42);
    const c = solid(ink, look);
    const disc = solid(hot, look) === c ? c : solid(hot, look);
    ctx.save();
    ctx.globalAlpha *= out;
    ctx.fillStyle = disc;
    ctx.beginPath(); ctx.arc(cx, cy, Math.max(0.1, R * e), 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = c;
    ctx.lineWidth = 5;
    ctx.setLineDash([4, 18]);
    ctx.lineCap = 'round';
    ctx.lineDashOffset = -lt * 46;
    ctx.beginPath(); ctx.arc(cx, cy, Math.max(0.1, (R + 42) * outExpo((lt - 0.08) / 0.5)), 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    const a = -0.9 + lt * 0.9; // o ponto que orbita
    ctx.fillStyle = disc;
    ctx.beginPath(); ctx.arc(cx + Math.cos(a) * (R + 42), cy + Math.sin(a) * (R + 42), 17 * clamp((lt - 0.3) / 0.2), 0, Math.PI * 2); ctx.fill();
    const S = R * 1.95 * Math.max(0.01, outBack((lt - 0.1) / 0.42)) * (1 + 0.018 * lt);
    const q = S / Math.max(img.width, img.height);
    ctx.translate(cx, cy + Math.sin(lt * 1.8) * 8);
    ctx.rotate(-0.16 * (1 - e) + Math.sin(lt * 1.1) * 0.03);
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 46; ctx.shadowOffsetY = 32;
    if (look.tone?.gray > 0.5) ctx.filter = toneCss({ ...look.tone, gray: 1 });
    ctx.drawImage(img, (-img.width * q) / 2, (-img.height * q) / 2, img.width * q, img.height * q);
    ctx.restore();
    const L = lockup(ctx, b.words, look, { maxW: wide ? BW * 0.42 : BW * (look.tag && look.tag !== 'under' ? 0.78 : 0.88), maxH: VH * (wide ? 0.6 : 0.27), big: 330 });
    ctx.save();
    ctx.globalAlpha *= out;
    drawBlock(ctx, L, t, look, wide ? BW * 0.52 : (BW - L.w) / 2, (wide ? VH * 0.5 - L.h / 2 : VH * 0.61), { v, color: (it) => (it.hot ? hot : ink), word: { shadow: 0, drop: 0.35 } });
    ctx.restore();
  },
  // a frase sendo escrita numa caixa de seleção que o cursor vai abrindo
  'pf-box': (ctx, b, t, o) => {
    const { VH, look, out } = o;
    const lt = t - b.start;
    const [ink, hot, v] = backdrop(ctx, b, lt, o);
    const L = lockup(ctx, b.words, { ...look, tag: null }, { maxW: BW * 0.72, maxH: VH * 0.36, big: 300 });
    const pad = 58;
    // a caixa abre até cobrir as palavras já ditas
    const open = L.items.reduce((m, it) => { const p = outExpo((t - it.t + 0.06) / 0.3); const w = widthOf(ctx, it.str, it.kind, it.size); return [Math.max(m[0], (it.x + w) * p), Math.max(m[1], (it.y + it.size * 0.1) * p)]; }, [0, 0]);
    const W = Math.max(60, Math.min(L.w, open[0])) + pad * 2;
    const H = Math.max(60, Math.min(L.h, open[1])) + pad * 2;
    const x = (BW - L.w) / 2 - pad; const y = VH * 0.48 - L.h / 2 - pad;
    const c = solid(ink, look);
    ctx.save();
    ctx.globalAlpha *= out;
    ctx.strokeStyle = c; ctx.globalAlpha *= 0.16; ctx.lineWidth = 2; // guias que passam pela caixa
    for (const gx of [x, x + W]) { ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, VH); ctx.stroke(); }
    for (const gy of [y, y + H]) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(BW, gy); ctx.stroke(); }
    ctx.restore();
    ctx.save();
    ctx.globalAlpha *= out;
    drawBlock(ctx, L, t, { ...look, tag: null }, (BW - L.w) / 2, y + pad, { v, color: (it) => (it.hot ? (look.tag === 'pill' || look.tag === 'bar' || look.tag === 'marker' ? (look.tag === 'marker' ? ink : solid(look.onVideo || look.accent, look)) : hot) : ink), word: { shadow: 0, drop: 0.35 } });
    ctx.strokeStyle = c; ctx.lineWidth = 5; ctx.setLineDash([18, 13]);
    ctx.strokeRect(x, y, W, H);
    ctx.setLineDash([]);
    for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0], [0.5, 1]]) { ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = c; ctx.lineWidth = 6; ctx.beginPath(); ctx.rect(x + W * i - 13, y + H * j - 13, 26, 26); ctx.fill(); ctx.stroke(); }
    cursor(ctx, x + W + 6, y + H + 6, 1.15);
    ctx.restore();
  },
  // os itens entram um a um, empilhados sobre a pessoa
  'pf-list': (ctx, b, t, { VH, look, out }) => {
    const items = b.data.items || [];
    floor(ctx, VH, 0.42, clamp((t - b.start) / 0.2) * out);
    const kind = look.mid && !['garb', 'didb'].includes(look.mid) ? look.mid : 'sans';
    const wide = BW > VH;
    const maxW = wide ? BW * 0.6 : 960;
    const H = Math.min(132, (VH * 0.4) / Math.max(3, items.length));
    const size = Math.min(H * 0.44, ...items.map((it) => ((maxW - H - 70) / widthOf(ctx, up(it.w, look), kind, 100)) * 100));
    const gap = H * 0.17;
    const y0 = VH * 0.85 - items.length * (H + gap) + gap;
    const hot = solid(look.onVideo || look.accent, look);
    const dark = lum(hot) > 0.5 ? '#0C0C0E' : '#FFFFFF';
    ctx.save();
    ctx.globalAlpha *= out;
    if (b.data.title) {
      const T0 = lockup(ctx, [{ w: b.data.title, t: b.start + 0.02, s: 1 }], look, { maxW: 700, maxH: 130, big: 190 });
      drawBlock(ctx, T0, t, look, (BW - maxW) / 2 + 8, y0 - T0.h - 26);
    }
    items.forEach((it, i) => {
      const lt = t - it.t;
      if (lt < 0) return;
      const e = outBack(lt / 0.36);
      const now = i === items.length - 1 || t < items[i + 1].t; // o que está sendo dito fica aceso
      const w = widthOf(ctx, up(it.w, look), kind, size) + H + 62;
      const x = (BW - maxW) / 2; const y = y0 + i * (H + gap);
      ctx.save();
      ctx.globalAlpha *= clamp(lt / 0.1);
      ctx.translate(x - (1 - e) * 240, y);
      ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 30; ctx.shadowOffsetY = 12;
      ctx.fillStyle = now ? hot : 'rgba(14,14,17,0.82)';
      rounded(ctx, 0, 0, w, H, look.card?.r === 0 ? 6 : H / 2);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = now ? dark : hot;
      ctx.beginPath(); ctx.arc(H / 2, H / 2, H * 0.3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = now ? hot : (dark === '#FFFFFF' ? '#FFFFFF' : '#0C0C0E');
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      setFont(ctx, 'heavy', H * 0.36); ctx.letterSpacing = '0px';
      ctx.fillText(String(i + 1), H / 2, H / 2 + H * 0.02);
      ctx.textAlign = 'left';
      setFont(ctx, kind, size);
      ctx.fillStyle = now ? dark : '#FFFFFF';
      ctx.fillText(up(it.w, look), H * 0.98, H / 2 + size * 0.04);
      ctx.restore();
    });
    ctx.restore();
  },
  // um anel se fecha em volta do rosto e o resto escurece
  'pf-ring': (ctx, b, t, { VH, look, out }) => {
    const lt = t - b.start;
    const top = b.data.headTop ?? 0.2; const chin = Math.max(top + 0.12, b.data.chin ?? 0.62);
    const cx = BW * clamp(b.data.cx ?? 0.5, 0.2, 0.8);
    const R = Math.min(BW * (BW > VH ? 0.28 : 0.47), Math.max(150, (chin - top) * VH * 0.6));
    const cy = Math.max(R * 0.86, ((top + chin) / 2) * VH);
    const e = outExpo(lt / 0.5);
    const c = solid(look.onVideo || look.accent, look);
    const r = R * (1.5 - 0.5 * e) * (1 + 0.008 * lt);
    ctx.save();
    ctx.globalAlpha *= out * e;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath(); ctx.rect(-2, -2, BW + 4, VH + 4); ctx.arc(cx, cy, r, 0, Math.PI * 2, true); ctx.fill('evenodd');
    ctx.strokeStyle = c; ctx.lineCap = 'round';
    ctx.shadowColor = c; ctx.shadowBlur = 34;
    ctx.lineWidth = 11;
    ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2 + lt * 0.35, -Math.PI / 2 + lt * 0.35 + Math.PI * 2 * Math.max(0.01, e) * 0.97); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.globalAlpha *= 0.75;
    ctx.lineWidth = 4;
    ctx.setLineDash([3, 20]);
    ctx.lineDashOffset = lt * 60;
    ctx.beginPath(); ctx.arc(cx, cy, r + 34, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    const L = lockup(ctx, b.words, look, { maxW: 920, maxH: VH * 0.2, big: 230 });
    floor(ctx, VH, 0.58, clamp(lt / 0.18) * out);
    ctx.save();
    ctx.globalAlpha *= out;
    drawBlock(ctx, L, t, look, (BW - L.w) / 2, VH * 0.86 - L.h);
    ctx.restore();
  },
  // palavra gigante atrás da cabeça. Rosto que enche o quadro: a imagem recua (`fit`) e abre o lugar da palavra
  'pf-behind': (ctx, b, t, o) => {
    if (o.look.stage && !b.data.plain) { (o.env.frame ? stagePerson : stageSlam)(ctx, b, t, o); return; } // cenas salvas na 1.159
    const { VH, look, env, out, k } = o;
    const seen = env.head?.(t) || null; // medido na própria cena, quando dá
    const headTop = seen ? seen.top : b.data.headTop ?? 0.2;
    const fit = seen && (b.data.fit ?? 1) < 0.99 ? clamp(0.74 / (1 - headTop), 0.7, 1) : b.data.fit ?? 1;
    const lt = t - b.start;
    const words = b.words || [];
    const big = { w: b.data.big, t: b.data.bigAt, s: 2 };
    const pre = words.filter((w) => w.pre).slice(-4);
    const post = words.filter((w) => !w.pre).slice(0, 5);
    const mask = (env.layer && env.mask?.(t)) || null;
    const frame = mask && fit < 0.99 ? env.frame?.(t) : null;
    const dim = clamp(lt / 0.2) * out;
    // a imagem inteira recua com o pé preso embaixo, e volta no fim
    const go = frame ? outExpo(lt / 0.42) * (1 - clamp((t - (b.end - 0.16)) / 0.16) ** 2) : 0;
    const f = 1 - (1 - fit) * go + (frame ? 0.012 * lt * go : 0);
    const place = (g, img) => g.drawImage(img, (BW - BW * f) / 2, VH - VH * f, BW * f, VH * f);
    if (frame) {
      let g = env.layer(k);
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      // miniatura esticada em dois passos = desfoque barato
      g.drawImage(frame, 0, 0, 27, 27 * VH / BW);
      ctx.fillStyle = '#000';
      ctx.fillRect(-2, -2, BW + 4, VH + 4);
      const q = g.canvas.width / BW;
      ctx.drawImage(g.canvas, 0, 0, 27 * q, 27 * VH / BW * q, 0, 0, 160, 160 * VH / BW);
      ctx.imageSmoothingQuality = 'low'; // 'high' em tela cheia custa 4× mais
      ctx.drawImage(ctx.canvas, 0, 0, 160 * q, 160 * VH / BW * q, -60, -60, BW + 120, VH + 120);
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(-2, -2, BW + 4, VH + 4);
      g = env.layer(k);
      g.imageSmoothingQuality = 'low';
      place(g, frame);
      if (f < 0.995) { // as bordas se desfazem no fundo
        g.globalCompositeOperation = 'destination-in';
        const l = (BW - BW * f) / 2;
        const w = 90 * go;
        const H1 = g.createLinearGradient(l, 0, BW - l, 0);
        const e = Math.min(0.3, (w + 1) / (BW * f));
        [[0, 0], [e, 1], [1 - e, 1], [1, 0]].forEach(([p, v]) => H1.addColorStop(p, `rgba(0,0,0,${v})`));
        g.fillStyle = H1;
        g.fillRect(-2, -2, BW + 4, VH + 4);
        const y = VH - VH * f;
        const V1 = g.createLinearGradient(0, y, 0, y + 160);
        V1.addColorStop(0, 'rgba(0,0,0,0)');
        V1.addColorStop(1, 'rgba(0,0,0,1)');
        g.fillStyle = V1;
        g.fillRect(-2, -2, BW + 4, VH + 4);
        g.globalCompositeOperation = 'source-over';
      }
      ctx.drawImage(g.canvas, 0, 0, BW, VH);
      // o recorte da pessoa termina na borda da imagem: escurece até ela (por baixo da palavra), senão aparece um risco
      const l = (BW - BW * f) / 2;
      for (const x of [l, BW - l]) {
        const S = ctx.createLinearGradient(x - 90, 0, x + 90, 0);
        S.addColorStop(0, 'rgba(0,0,0,0)');
        S.addColorStop(0.5, `rgba(0,0,0,${0.6 * dim * go})`);
        S.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = S;
        ctx.fillRect(x - 90, -2, 180, VH + 4);
      }
    }
    const top = VH - VH * (1 - headTop) * (frame ? fit : 1);
    const kind = look.hot === 'script' ? { ...look, hot: 'heavy' } : look; // atrás da cabeça, a manuscrita não se lê
    const L = lockup(ctx, [...pre.map((w) => ({ ...w, s: 0 })), big], kind, { maxW: 1020, maxH: Math.max(230, Math.min(560, top * 1.25)), big: 460 });
    // a cabeça cobre o pé da palavra: ~1/4 dela
    const row = L.items.find((x) => x.s === 2);
    const y0 = clamp(top + row.size * 0.17 - row.y, VH * 0.04, VH * 0.5);
    const g = mask ? env.layer(k) : ctx;
    if (mask) {
      const G = g.createLinearGradient(0, 0, 0, VH);
      G.addColorStop(0, `rgba(0,0,0,${0.74 * dim})`);
      G.addColorStop(0.55, `rgba(0,0,0,${0.5 * dim})`);
      G.addColorStop(1, `rgba(0,0,0,${0.3 * dim})`);
      g.fillStyle = G;
      g.fillRect(-2, -2, BW + 4, VH + 4);
      const c = look.light || look.accent; // luz atrás da cabeça
      const Q = g.createRadialGradient(BW / 2, top + 120, 0, BW / 2, top + 120, 760);
      const hex = (v) => Math.round(clamp(v) * 255).toString(16).padStart(2, '0');
      Q.addColorStop(0, `${c}${hex(0.42 * dim)}`);
      Q.addColorStop(1, `${c}00`);
      g.fillStyle = Q;
      g.fillRect(-2, -2, BW + 4, VH + 4);
    }
    g.save();
    g.globalAlpha *= out;
    drawBlock(g, L, t, kind, (BW - L.w) / 2, y0 + (1 - out) * 60 - lt * 5, { word: { drop: 0.55, shadow: 0.35 } });
    g.restore();
    if (mask) {
      g.globalCompositeOperation = 'destination-out';
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'low';
      // em pixels de verdade: apagar com imagem numa tela com escala sai no tamanho errado no @napi-rs/canvas
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(mask, (BW - BW * f) / 2 * k, (VH - VH * f) * k, BW * f * k, VH * f * k);
      ctx.drawImage(g.canvas, 0, 0, BW, VH);
    }
    if (post.some((w) => w.s === 1)) {
      floor(ctx, VH, 0.6, dim);
      const P = lockup(ctx, post, look, { maxW: 860, maxH: 230, big: 240 });
      ctx.save();
      ctx.globalAlpha *= out;
      drawBlock(ctx, P, t, look, (BW - P.w) / 2, VH * 0.84 - P.h);
      ctx.restore();
    }
  },
  // o bloco na frente, no terço de baixo
  'pf-stack': (ctx, b, t, { VH, look, out }) => {
    const top = Math.max(0.6, Math.min(0.72, (b.data.chin ?? 0.62) + 0.01));
    const L = lockup(ctx, b.words, look, { maxW: 920, maxH: VH * (0.86 - top), big: 230 });
    floor(ctx, VH, top - 0.14, clamp((t - b.start) / 0.18) * out);
    ctx.save();
    ctx.globalAlpha *= out;
    drawBlock(ctx, L, t, look, (BW - L.w) / 2, VH * 0.86 - L.h + (1 - out) * -26);
    ctx.restore();
  },
  // tela cheia: cada palavra bate no tempo dela
  'pf-slam': (ctx, b, t, o) => {
    if (o.look.stage) {
      // a montagem do próprio modelo e as duas peças gráficas se alternam: duas telas cheias nunca são iguais
      const pick = b.data.element || BW > o.VH || o.look.layout === 'card' || (b.words || []).length > 7 ? 0 : (b.data.poster ?? o.index) % 3;
      if (pick) stagePoster(ctx, b, t, o, pick === 1 ? 'eco' : 'canto'); else stageSlam(ctx, b, t, o);
      return;
    }
    const { VH, look, out, index } = o;
    const lt = t - b.start;
    stage(ctx, VH, look, lt, clamp(lt / 0.05 + 0.4) * out, index % 2);
    const L = lockup(ctx, b.words, look, { maxW: 960, maxH: VH * 0.62, big: 400 });
    // cada batida empurra o quadro e ele volta
    const since = Math.min(...b.words.map((w) => (t >= w.t ? t - w.t : 9)));
    const kick = 1 + 0.045 * Math.exp(-since * 13) + 0.012 * lt;
    ctx.save();
    ctx.translate(BW / 2, VH * 0.47);
    ctx.scale(kick, kick);
    ctx.globalAlpha *= out;
    drawBlock(ctx, L, t, look, -L.w / 2, -L.h / 2, { word: { shadow: 0, drop: 0.35 } });
    ctx.restore();
  },
  // "isto" riscado → "aquilo" na tarja
  'pf-versus': (ctx, b, t, { VH, look, out, index }) => {
    const lt = t - b.start;
    const v = look.stage ? paintStage(ctx, BW, VH, look, lt, { index, word: b.data.yesKey || b.data.keyword }) : -1;
    if (v < 0) stage(ctx, VH, look, lt, clamp(lt / 0.06 + 0.3) * out, index % 2);
    const ink = v < 0 ? '#FFFFFF' : look.inks[v][0];
    const NO = lockup(ctx, b.data.no.map((w) => ({ ...w })), { ...look, tag: null, hot: look.stage ? look.hot : 'heavy', accent: ink }, { maxW: 820, maxH: VH * 0.24, big: 230 });
    const cut = clamp((t - b.data.strike) / 0.16);
    const yes0 = b.data.yes[0]?.t ?? b.data.strike;
    const dim = 1 - 0.55 * clamp((t - yes0) / 0.25);
    const y1 = VH * 0.47 - NO.h - 24 - 18 * clamp((t - yes0) / 0.3);
    ctx.save();
    ctx.globalAlpha *= out * dim;
    const nx = (BW - NO.w) / 2;
    drawBlock(ctx, NO, t, { ...look, tag: null, split: false }, nx, y1, { color: () => ink, word: { shadow: 0, glow: 0 } });
    if (cut > 0) {
      const last = NO.items.filter((x) => x.s > 0);
      const it = last[last.length - 1] || NO.items[NO.items.length - 1];
      setFont(ctx, it.kind, it.size);
      const w = ctx.measureText(it.str).width;
      ctx.strokeStyle = '#FF3040';
      ctx.lineWidth = it.size * 0.1;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(nx + it.x - 18, y1 + it.y - it.size * 0.24);
      ctx.lineTo(nx + it.x - 18 + (w + 36) * outExpo(cut), y1 + it.y - it.size * 0.31);
      ctx.stroke();
    }
    ctx.restore();
    if (t < yes0 - 0.02) return;
    const YES = lockup(ctx, b.data.yes, look, { maxW: 900, maxH: VH * 0.3, big: 300 });
    ctx.save();
    ctx.globalAlpha *= out;
    drawBlock(ctx, YES, t, look, (BW - YES.w) / 2, VH * 0.5 + (look.tag ? 20 : 0), { ...(v < 0 ? {} : { v, color: inkOf(look, v) }), word: { shadow: 0, drop: 0.35 } });
    ctx.restore();
  },
  // número contando até o valor falado
  'pf-count': (ctx, b, t, { VH, look, out }) => {
    const raw = String(b.data.num || '');
    const m = /^(\D*)([\d.,]+)(.*)$/.exec(raw);
    const goal = m ? Number(m[2].replace(/\./g, '').replace(',', '.')) : NaN;
    const p = clamp((t - (b.data.numAt - 0.45)) / 0.5);
    const now = Number.isFinite(goal) && p < 1 ? Math.round(goal * (1 - (1 - p) ** 3)) : null;
    const str = now == null ? raw : `${m[1]}${now.toLocaleString('pt-BR')}${m[3]}`;
    const list = b.words.map((w) => (w.w === raw ? { ...w, w: raw, s: 2, t: Math.max(b.start, b.data.numAt - 0.45) } : { ...w, s: Math.min(1, w.s) }));
    const L = lockup(ctx, list, { ...look, hot: look.stage ? look.hot : 'heavy' }, { maxW: 900, maxH: VH * 0.3, big: 380 });
    floor(ctx, VH, 0.5, clamp((t - b.start) / 0.18) * out);
    ctx.save();
    ctx.globalAlpha *= out;
    L.items.forEach((it) => { if (it.s === 2 && now != null) { it.str = str; } });
    drawBlock(ctx, L, t, look, (BW - L.w) / 2, VH * 0.86 - L.h);
    ctx.restore();
  },
  // chamada: a frase e o botão que é tocado
  'pf-cta': (ctx, b, t, { VH, look, out }) => {
    const L = lockup(ctx, b.words, look, { maxW: 860, maxH: VH * 0.15, big: 170 });
    floor(ctx, VH, 0.5, clamp((t - b.start) / 0.18) * out);
    const by = VH * 0.79;
    ctx.save();
    ctx.globalAlpha *= out;
    drawBlock(ctx, L, t, look, (BW - L.w) / 2, by - 46 - L.h);
    const tap = b.data.tap ?? b.start + 0.8;
    const e = outBack((t - b.start - 0.12) / 0.34);
    if (e > 0) {
      const done = t >= tap + 0.08;
      const press = 1 - 0.07 * Math.max(0, 1 - Math.abs(t - tap - 0.04) / 0.1);
      const label = done ? b.data.done : b.data.label;
      setFont(ctx, 'sans', 62);
      const w = ctx.measureText(label).width + 150;
      ctx.translate(BW / 2, by + 62);
      ctx.scale(e * press, e * press);
      if (done) { ctx.shadowColor = look.accent; ctx.shadowBlur = 50 * Math.exp(-(t - tap) * 2.2); }
      ctx.fillStyle = done ? look.accent : '#FFFFFF';
      rounded(ctx, -w / 2, -62, w, 124, 62);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#0A0A0C';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 0, 4);
      // o dedo que toca
      const c = clamp((t - tap + 0.5) / 0.45);
      const leave = clamp((t - tap - 0.25) / 0.3);
      if (c > 0 && leave < 1) {
        ctx.globalAlpha *= clamp(c * 2) * (1 - leave);
        const q = 1 - (1 - c) ** 3;
        ctx.translate(w * 0.3 + (1 - q) * 260, 20 + (1 - q) * 300);
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#0A0A0C';
        ctx.lineWidth = 6;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        [[0, 0], [0, 84], [22, 64], [38, 98], [56, 90], [40, 57], [68, 55]].forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
        ctx.stroke();
        ctx.fill();
      }
    }
    ctx.restore();
  },
};

const FULL_IN = new Set(['pf-slam', 'pf-versus', 'pf-photo', 'pf-object', 'pf-box']);
/** A forma por onde a tela cheia entra (`p` 0→1) e sai (`q` 0→1): faixa inclinada, janela que abre ou folha que sobe. */
function wipe(ctx, look, W, H, p, q) {
  if (!look.stage || (p >= 1 && q <= 0)) return;
  const kind = look.enter || 'sobe';
  ctx.beginPath();
  if (kind === 'slide') {
    const k = H * 0.16; const X = (W + k * 2) * p - k; const X0 = (W + k * 2) * q - k;
    ctx.moveTo(q > 0 ? X0 + k : -k, -4); ctx.lineTo(X + k, -4); ctx.lineTo(X - k, H + 4); ctx.lineTo(q > 0 ? X0 - k : -k, H + 4);
  } else if (kind === 'focus') {
    const w = W * (0.12 + 0.9 * p) * (1 - q); const h = H * (0.12 + 0.9 * p) * (1 - q);
    ctx.roundRect((W - w) / 2, (H - h) / 2, Math.max(1, w), Math.max(1, h), 90 * (1 - p * (1 - q)));
  } else {
    const y = H * (1 - p); const y1 = H * (1 - q);
    ctx.rect(-4, y, W + 8, Math.max(1, y1 - y) + 4);
  }
  ctx.closePath();
  ctx.clip();
}

/** Desenha a cena no instante `t` (s do vídeo) sobre fundo transparente. `env.mask(t)` (recorte da pessoa), `env.frame(t)`
 * (o quadro do vídeo) e `env.layer(k)` (tela à parte, limpa e na escala k) põem a pessoa na frente da palavra. */
export function drawPerformance(ctx, scene, t, env) {
  const { W, H } = env;
  BW = W > H ? 1080 * W / H : 1080;
  const k = W / BW;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.globalAlpha = 1;
  ctx.filter = 'none';
  ctx.scale(k, k);
  for (const b of scene.beats || []) {
    if (t < b.start || t > b.end) continue;
    const look = ALL_LOOKS[b.data?.look] || PERFORMANCE_LOOKS.impacto;
    const swept = !isSoftBeat(b.type) && look.stage && !look.morph && b.type !== 'pf-behind' && b.type !== 'pf-art';
    const out = swept ? 1 : 1 - inQuad((t - (b.end - 0.13)) / 0.13); // quem sai varrendo não desbota
    const lt = t - b.start;
    const morph = look.morph && !isSoftBeat(b.type) && !(b.type === 'pf-behind' && b.data.plain);
    const VH = H / k;
    const R0 = Math.hypot(BW, VH) * 0.56;
    ctx.save();
    if (morph && lt < 0.42) { // o disco aparece, encolhe um pouco (antecipação) e cresce até virar a cena
      const r = lt < 0.09 ? 105 * outExpo(lt / 0.06) * (1 - 0.1 * Math.sin((lt / 0.09) * Math.PI)) : mix(95, R0, outExpo((lt - 0.09) / 0.33) ** 1.6);
      ctx.beginPath();
      ctx.arc(BW / 2, VH * 0.46, Math.max(0.1, r), 0, Math.PI * 2);
      ctx.clip();
    }
    const sweep = !morph && FULL_IN.has(b.type) && !(b.type === 'pf-behind' && b.data.plain);
    if (sweep) wipe(ctx, look, BW, VH, outExpo(lt / 0.3), inQuad((t - (b.end - 0.18)) / 0.18));
    DRAW[b.type]?.(ctx, b, t, { VH: H / k, look, env, out, k, index: b.data?.index || 0 });
    ctx.restore();
    if (morph && b.type !== 'pf-behind' && b.type !== 'pf-art' && t > b.end - 0.24) { // e no fim é o vídeo que cresce de dentro dela
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0); // em pixels de verdade: apagar numa tela com escala sai no tamanho errado
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.arc((BW / 2) * k, VH * 0.46 * k, R0 * k * inQuad((t - (b.end - 0.24)) / 0.24), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  ctx.restore();
  ctx.letterSpacing = '0px';
}
export { low };

/** A máscara alargada `g` pontos para todos os lados (contorno de adesivo, luz de borda). Puro. `a`: alfa n×n. */
export function growMask(a, n, g) {
  let src = a;
  for (const step of [1, n]) {
    const out = new Uint8ClampedArray(n * n);
    for (let i = 0; i < n * n; i += 1) {
      const at = step === 1 ? i % n : Math.floor(i / n);
      let m = 0;
      for (let d = -g; d <= g; d += 1) if (at + d >= 0 && at + d < n) { const v = src[i + d * step]; if (v > m) m = v; }
      out[i] = m;
    }
    src = out;
  }
  return src;
}

/**
 * Onde está a cabeça num recorte n×n (a pessoa maior da imagem). `ar`: largura ÷ altura do quadro.
 * → { top, cx, h } em frações do quadro (h: do topo do cabelo ao queixo) ou null. Puro.
 */
export function headOf(a, n, ar) {
  const m = 64;
  const q = n / m;
  const on = new Uint8Array(m * m);
  for (let y = 0; y < m; y += 1) for (let x = 0; x < m; x += 1) on[y * m + x] = a[Math.floor((y + 0.5) * q) * n + Math.floor((x + 0.5) * q)] > 128 ? 1 : 0;
  let best = [];
  for (let i = 0; i < m * m; i += 1) {
    if (on[i] !== 1) continue;
    const comp = [i];
    on[i] = 2;
    for (let k = 0; k < comp.length; k += 1) {
      const p = comp[k];
      const x = p % m;
      for (const [d, ok] of [[-1, x > 0], [1, x < m - 1], [-m, p >= m], [m, p < m * m - m]]) if (ok && on[p + d] === 1) { on[p + d] = 2; comp.push(p + d); }
    }
    if (comp.length > best.length) best = comp;
  }
  if (best.length < m * m * 0.02) return null;
  const rows = Array.from({ length: m }, () => ({ n: 0, sx: 0 }));
  for (const p of best) { const r = rows[Math.floor(p / m)]; r.n += 1; r.sx += p % m; }
  // o topo é onde a forma já tem corpo de cabeça: uma sobra fina do fundo em cima dela não conta
  const top = rows.findIndex((r, i) => r.n >= 2 && r.n >= 0.35 * Math.max(...rows.slice(i, i + 7).map((x) => x.n)));
  if (top < 0) return null;
  // desce enquanto couber uma cabeça da largura MÉDIA vista até ali (a maior largura já seria o ombro)
  let w = 0;
  let c = 0;
  let sx = 0;
  for (let y = top; y < m && (y - top < 3 || (y - top) / m <= (w / m) * ar * 1.25); y += 1) { c += rows[y].n; sx += rows[y].sx; w = c / (y - top + 1) / 0.82; }
  return { top: top / m, cx: (sx / c + 0.5) / m, h: Math.min(0.9, (w / m) * ar * 1.3) };
}
/** A cabeça típica do trecho: a mediana de cada medida. Puro. */
export function typicalHead(list) {
  const l = list.filter(Boolean);
  if (!l.length) return null;
  const mid = (k) => l.map((x) => x[k]).sort((x, y) => x - y)[Math.floor(l.length / 2)];
  return { top: mid('top'), cx: mid('cx'), h: mid('h') };
}
/**
 * A cabeça ao longo da cena: uma medida por PLANO (o vídeo pode ter um corte no meio dela). `heads`: uma por quadro,
 * a partir de `t0`, a `fps`. → (t) => { top, cx, h } | null. Puro.
 */
export function headTrack(heads, fps, t0 = 0) {
  // mediana de 5 quadros: um recorte falho sozinho não vira corte
  const top = heads.map((_, i) => typicalHead(heads.slice(Math.max(0, i - 2), i + 3))?.top ?? null);
  const parts = [];
  let from = 0;
  for (let i = 1; i <= heads.length; i += 1) if (i === heads.length || (top[i] !== null && top[i - 1] !== null && Math.abs(top[i] - top[i - 1]) > 0.12)) { parts.push({ to: i, head: typicalHead(heads.slice(from, i)) }); from = i; }
  const all = typicalHead(heads);
  return (t) => (parts.find((p) => (t - t0) * fps < p.to - 0.5) || parts[parts.length - 1])?.head || all;
}
/** Quanto escalar a imagem e onde pôr o topo dela para a cabeça ficar no lugar da arte (frações da altura). Puro. */
export function headPlace({ top, h }, { want = 0.4, at = 0.31 } = {}) {
  // o segundo termo: cabeça baixa no quadro sobe até a altura da arte sem descobrir o pé da imagem
  const f = clamp(Math.max(want / Math.max(0.05, h), (0.95 - at) / Math.max(0.05, 1 - top)), 0.6, 1.9);
  return { f, y: Math.max(1 - f, at - top * f) };
}
