// O desenho do "Alta performance" (v1.158), nas regras tiradas das referências do dono: bloco de texto apertado
// (a palavra de ligação encosta na palavra grande), UMA cor de destaque, letra acendendo uma a uma em ~0,27 s,
// palavra atrás da cabeça com o fundo escurecido, tela cheia só no golpe. Canvas 2D: a prévia e o vídeo final
// chamam a mesma função. O fundo é transparente: por baixo está o vídeo.

export const PERFORMANCE_FONTS = { heavy: 'RF Inter 900', sans: 'RF Inter 700', serif: 'RF Garamond Italic', script: 'RF Great Vibes', didone: 'RF Playfair 400' };
export const PERFORMANCE_FONT_FILES = [[PERFORMANCE_FONTS.script, 'GreatVibes-Regular.ttf'], [PERFORMANCE_FONTS.didone, 'S-playfair-400.ttf']];

/** Os visuais, um por referência. `hot`: letra da palavra forte; `small`: a das de ligação. */
export const PERFORMANCE_LOOKS = {
  impacto: { label: 'Impacto (branco e amarelo)', accent: '#FFD21F', light: '#FF7A1A', hot: 'heavy', small: 'sans', glow: 0 },
  criador: { label: 'Criador (limão)', accent: '#D8FF3C', hot: 'heavy', small: 'sans', glow: 0.35 },
  cinema: { label: 'Cinema (vermelho manuscrito)', accent: '#E11D2E', hot: 'script', small: 'sans', glow: 0 },
  neon: { label: 'Neon (verde com brilho)', accent: '#2BFF88', hot: 'heavy', small: 'serif', glow: 1 },
  dourado: { label: 'Dourado (serifa e brilho)', accent: '#F2C75C', light: '#C9782A', hot: 'heavy', small: 'didone', glow: 0.6 },
  vermelho: { label: 'Vermelho (serifa fina)', accent: '#FF2B2B', hot: 'heavy', small: 'didone', glow: 0.8 },
};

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
const track = (kind, size) => (kind === 'heavy' ? -0.055 * size : kind === 'sans' ? -0.035 * size : 0);
function setFont(ctx, kind, size) { ctx.font = fontOf(kind, size); ctx.letterSpacing = `${track(kind, size).toFixed(2)}px`; }
function widthOf(ctx, text, kind, size) { setFont(ctx, kind, size); return ctx.measureText(text).width - track(kind, size); }

/**
 * O bloco: `words` [{ w, t, s }] (s: 2 forte, 1 média, 0 ligação) → linhas encostadas. A forte sozinha na linha e
 * do tamanho que cabe; as de ligação pequenas, coladas no canto da vizinha. → { items, w, h } com a 1ª linha em y=0.
 */
function lockup(ctx, words, look, { maxW = 900, maxH = 520, big = 250, center = true } = {}) {
  const lines = [];
  for (const w of words) {
    const last = lines[lines.length - 1];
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
      const kind = hot ? look.hot : ln.s === 1 ? 'heavy' : look.small;
      let size = B * (hot ? (kind === 'script' ? 1.25 : 1) : ln.s === 1 ? 0.6 : 0.34);
      const lim = maxW * (hot || ln.s === 1 ? 1 : 0.9);
      const w0 = widthOf(ctx, text, kind, size);
      if (w0 > lim) size *= lim / w0;
      const w = Math.min(lim, w0);
      const up = kind === 'script' ? 0.62 : TALL.test(text) ? 0.74 : 0.57;
      const prev = out[i - 1];
      const fall = prev ? (DESC.test(prev.text) ? 0.2 : 0.02) * prev.size * (prev.kind === 'script' ? 0.4 : 0.75) : 0;
      y += i ? fall + up * size + 0.055 * Math.min(size, prev.size) : up * size;
      out.push({ text, ws: ln.ws, kind, size, w, y, hot, s: ln.s });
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

/** Uma palavra entrando: letra a letra, de baixo e desfocada; a manuscrita é "escrita" da esquerda para a direita. */
function drawWord(ctx, it, lt, { color, glow = 0, glowColor, x0 = 0, y0 = 0, shadow = 0.55, drop = 0.22 }) {
  if (lt < 0) return;
  setFont(ctx, it.kind, it.size);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = color;
  const x = x0 + it.x;
  const y = y0 + it.y;
  const paint = (str, px, py) => {
    if (shadow) { ctx.shadowColor = `rgba(0,0,0,${shadow})`; ctx.shadowBlur = it.size * 0.16; ctx.shadowOffsetY = it.size * 0.03; ctx.fillText(str, px, py); }
    if (glow) { ctx.shadowColor = glowColor; ctx.shadowBlur = it.size * 0.28 * glow; ctx.shadowOffsetY = 0; ctx.fillText(str, px, py); }
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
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
const colorOf = (it, look) => (it.hot || it.accent ? look.accent : '#FFFFFF');
function drawBlock(ctx, L, t, look, x0, y0, opt = {}) {
  // pequenas por último: ficam por cima da grande onde encostam
  for (const it of [...L.items].sort((a, b) => b.s - a.s)) drawWord(ctx, it, t - it.t, { color: opt.color?.(it) || colorOf(it, look), glow: it.hot ? look.glow : 0, glowColor: look.accent, x0, y0, ...opt.word });
}
function rounded(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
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

const DRAW = {
  // palavra gigante atrás da cabeça. Rosto que enche o quadro: a imagem recua (`fit`) e abre o lugar da palavra
  'pf-behind': (ctx, b, t, { VH, look, env, out, k }) => {
    const lt = t - b.start;
    const words = b.words || [];
    const big = { w: b.data.big, t: b.data.bigAt, s: 2 };
    const pre = words.filter((w) => w.pre).slice(-4);
    const post = words.filter((w) => !w.pre).slice(0, 5);
    const mask = (env.layer && env.mask?.(t)) || null;
    const frame = mask && (b.data.fit ?? 1) < 0.99 ? env.frame?.(t) : null;
    const dim = clamp(lt / 0.2) * out;
    // a imagem inteira recua com o pé preso embaixo, e volta no fim
    const go = frame ? outExpo(lt / 0.42) * (1 - clamp((t - (b.end - 0.16)) / 0.16) ** 2) : 0;
    const f = 1 - (1 - (b.data.fit ?? 1)) * go + (frame ? 0.012 * lt * go : 0);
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
        const w = 150 * go;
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
        const S = ctx.createLinearGradient(x - 190, 0, x + 190, 0);
        S.addColorStop(0, 'rgba(0,0,0,0)');
        S.addColorStop(0.5, `rgba(0,0,0,${0.6 * dim * go})`);
        S.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = S;
        ctx.fillRect(x - 190, -2, 380, VH + 4);
      }
    }
    const top = VH - VH * (1 - (b.data.headTop ?? 0.2)) * (frame ? b.data.fit : 1);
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
  'pf-slam': (ctx, b, t, { VH, look, out, index }) => {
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
    stage(ctx, VH, look, lt, clamp(lt / 0.06 + 0.3) * out, index % 2);
    const NO = lockup(ctx, b.data.no.map((w) => ({ ...w })), { ...look, hot: 'heavy', accent: '#FFFFFF' }, { maxW: 820, maxH: VH * 0.24, big: 230 });
    const cut = clamp((t - b.data.strike) / 0.16);
    const yes0 = b.data.yes[0]?.t ?? b.data.strike;
    const dim = 1 - 0.55 * clamp((t - yes0) / 0.25);
    const y1 = VH * 0.47 - NO.h - 24 - 18 * clamp((t - yes0) / 0.3);
    ctx.save();
    ctx.globalAlpha *= out * dim;
    const nx = (BW - NO.w) / 2;
    drawBlock(ctx, NO, t, look, nx, y1, { color: () => '#FFFFFF', word: { shadow: 0 } });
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
    drawBlock(ctx, YES, t, look, (BW - YES.w) / 2, VH * 0.5, { word: { shadow: 0, drop: 0.35 } });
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
    const L = lockup(ctx, list, { ...look, hot: 'heavy' }, { maxW: 900, maxH: VH * 0.3, big: 380 });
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
    const look = PERFORMANCE_LOOKS[b.data?.look] || PERFORMANCE_LOOKS.impacto;
    const out = 1 - inQuad((t - (b.end - 0.13)) / 0.13);
    DRAW[b.type]?.(ctx, b, t, { VH: H / k, look, env, out, k, index: b.data?.index || 0 });
  }
  ctx.restore();
  ctx.letterSpacing = '0px';
}
export { low };
