// Os visuais de palco do "Alta performance" (v1.159): cada modelo de motion com a sua folha, luz, letra e o jeito de pôr
// a PESSOA dentro da arte (retrato na moldura com a cabeça saltando para fora, disco, arco, papel recortado…). Refeitos
// das referências do dono: letra enorme e encaixada, textura e luz no fundo, gente ou objeto de verdade. Canvas 2D puro:
// a prévia e o vídeo final chamam as mesmas funções.

export const STAGE_FONTS = { mont: 'RF Montserrat 900', pop: 'RF Poppins 900i', popb: 'RF Poppins 900', barlow: 'RF Barlow 900i', garb: 'RF Garamond 800', anton: 'RF Anton', playi: 'RF Playfair 900i', didb: 'RF Playfair 900', mont7: 'RF Montserrat 700', oswald: 'RF Oswald 600' };
export const STAGE_FONT_FILES = [['RF Montserrat 900', 'S-montserrat-900.ttf'], ['RF Poppins 900', 'S-poppins-900.ttf'], ['RF Garamond 800', 'S-garamond-800.ttf'], ['RF Playfair 900', 'PlayfairDisplay-Black.ttf'], ['RF Oswald 600', 'S-oswald-600.ttf']];

const BW_TONE = { gray: 1, contrast: 1.18, bright: 1.02 };
/**
 * hot/mid/small: letras; upper: caixa alta; tag: o que marca a palavra forte (pill, marker, under, box, bar);
 * shape: moldura da pessoa (card, disc, arch, blob, fade); tone: cor da imagem dela; layout: a frase em tela cheia;
 * enter: como a palavra chega (letra a letra, slide, focus, stamp).
 * inks: [cor do texto, da palavra forte] por fundo (o palco alterna entre eles).
 */
export const STAGE_LOOKS = {
  'st-estrategia': { label: 'Estratégia', stage: 'creme', accent: '#E3161F', hot: 'heavy', small: 'sans', inks: [['#141414', '#E3161F'], ['#F7F3EC', '#FF2A33']], shape: 'card', card: { r: 0, disc: '#E3161F', bottom: 0.905 }, tone: BW_TONE, enter: 'slide', layout: 'left' },
  'st-minimalista': { label: 'Minimalista', stage: 'limpo', accent: '#2F6BFF', hot: 'heavy', small: 'sans', inks: [['#0E1B3D', '#FFFFFF'], ['#EAF0FF', '#FFFFFF']], tag: 'pill', shape: 'card', card: { r: 64 }, tone: null, enter: 'focus', layout: 'center' },
  'st-cinetico': { label: 'Câmera e letras', stage: 'faixas', accent: '#FFD400', hot: 'heavy', mid: 'heavy', small: 'heavy', inks: [['#0C0C0C', '#0C0C0C'], ['#FFFFFF', '#FFD400']], shape: 'card', card: { r: 0 }, tone: BW_TONE, enter: 'slide', layout: 'fill' },
  'st-bloco': { label: 'Blocos e repetição', stage: 'parede', accent: '#FF4B1F', hot: 'mont', mid: 'mont', small: 'mont7', upper: true, inks: [['#FFFFFF', '#101010'], ['#FFFFFF', '#101010']], tag: 'bar', shape: 'card', card: { r: 0 }, tone: BW_TONE, enter: 'slide', layout: 'center' },
  'st-marca': { label: 'Marca', stage: 'cartao', accent: '#5B4BE1', onVideo: '#B3A6FF', hot: 'mont', mid: 'mont', small: 'mont7', inks: [['#231B63', '#5B4BE1'], ['#E9E6FF', '#FFFFFF']], shape: 'card', card: { r: 90, border: 26, borderColor: '#5B4BE1' }, tone: null, enter: 'focus', layout: 'card' },
  'st-rolagem': { label: 'Contador em grade', stage: 'grade', accent: '#E4002B', hot: 'heavy', small: 'sans', inks: [['#111111', '#E4002B'], ['#111111', '#E4002B']], shape: 'card', card: { r: 0 }, tone: BW_TONE, layout: 'left' },
  'st-azul': { label: 'Destaque azul', stage: 'ceu', accent: '#1F5BFF', onVideo: '#7FB0FF', hot: 'barlow', mid: 'heavy', small: 'serif', inks: [['#0B1E4D', '#1F5BFF'], ['#FFFFFF', '#FFFFFF']], tag: 'under', shape: 'card', card: { r: 44, border: 20, borderColor: '#FFFFFF', rot: 2 }, tone: null, enter: 'slide', layout: 'center' },
  'st-colagem': { label: 'Colagem editorial', stage: 'papel', accent: '#FF3D7F', hot: 'didb', mid: 'heavy', small: 'serif', inks: [['#1A1917', '#1A1917'], ['#1A1917', '#1A1917']], tag: 'box', shape: 'card', card: { r: 0, border: 22, borderColor: '#FBF9F4', rot: -3, tape: 'rgba(255,61,127,0.75)' }, tone: BW_TONE, enter: 'stamp', layout: 'center' },
  'st-premium': { label: 'Premium', stage: 'vidro', accent: '#23E0A1', hot: 'heavy', small: 'sans', inks: [['#E9FFF7', 'metal'], ['#E9FFF7', 'metal']], glow: 0.35, shape: 'card', card: { r: 56, border: 3, borderColor: 'rgba(160,255,222,0.55)', shine: true }, tone: { gray: 0.15, contrast: 1.1, bright: 0.98 }, enter: 'focus', layout: 'center' },
  'st-monocromo': { label: 'Monocromo editorial', stage: 'cinza', accent: '#111111', onVideo: '#FFFFFF', hot: 'heavy', mid: 'heavy', small: 'serif', inks: [['#1A1A1A', '#0D0D0D'], ['#1A1A1A', '#0D0D0D']], shape: 'disc', tone: BW_TONE, enter: 'focus', layout: 'center' },
  'st-neon': { label: 'Neon escuro', stage: 'neon', accent: '#9B6BFF', hot: 'mont', mid: 'mont', small: 'mont7', inks: [['#F1ECFF', '#FFFFFF'], ['#F1ECFF', '#FFFFFF']], glow: 1, shape: 'fade', rim: '#8B5CFF', tone: { gray: 0.35, contrast: 1.15, bright: 0.92 }, layout: 'center' },
  'st-fantasma': { label: 'Editorial claro', stage: 'janela', accent: '#2B2A28', onVideo: '#F6EFD9', hot: 'popb', mid: 'popb', small: 'didone', inks: [['#3A3835', '#23221F'], ['#F2ECDF', '#FFFFFF']], shape: 'arch', tone: { gray: 0.55, contrast: 1.06, bright: 1.03 }, layout: 'center' },
  'st-retro': { label: 'Colagem retrô', stage: 'retro', accent: '#F0E3C4', hot: 'garb', mid: 'garb', small: 'garb', upper: true, inks: [['#E9D9B4', '#FFF4D6'], ['#E9D9B4', '#FFF4D6']], shape: 'blob', dots: true, tone: { gray: 1, contrast: 1.45, bright: 1.05 }, enter: 'stamp', layout: 'tilt' },
  // o ÚNICO modelo com a pessoa recortada e a palavra atrás dela (pedido do dono, v1.161)
  'st-editorial': { label: 'Editorial P&B', person: true, stage: 'capa', accent: '#D4141C', hot: 'didb', mid: 'didb', small: 'serif', upper: true, inks: [['#0F0F0F', '#0F0F0F'], ['#FFFFFF', '#FFFFFF']], shape: 'card', card: { r: 0, bottom: 0.905 }, tone: BW_TONE, layout: 'left' },
  'st-bordo': { label: 'Itálico bordô', stage: 'bordo', accent: '#8A1027', onVideo: '#FF4A62', hot: 'pop', mid: 'pop', small: 'serif', inks: [['#3A0A14', '#8A1027'], ['#F7E9E4', '#FFFFFF']], shape: 'card', card: { r: 0, skew: true }, tone: { gray: 1, contrast: 1.2, bright: 1.05 }, duo: '#8A1027', enter: 'slide', layout: 'tilt' },
  'st-cinema': { label: 'Cinema escuro', stage: 'sala', accent: '#FFFFFF', hot: 'anton', mid: 'anton', small: 'oswald', upper: true, inks: [['#C9D2DC', '#FFFFFF'], ['#C9D2DC', '#FFFFFF']], split: true, shape: 'fade', tone: { gray: 0.9, contrast: 1.25, bright: 0.88 }, enter: 'focus', layout: 'center' },
  'st-vox': { label: 'VOX', stage: 'kraft', accent: '#F9D949', hot: 'anton', mid: 'anton', small: 'garb', inks: [['#1B1B1B', '#1B1B1B'], ['#1B1B1B', '#1B1B1B']], tag: 'marker', shape: 'card', card: { r: 0, border: 24, borderColor: '#FFFFFF', rot: -2.5, tape: 'rgba(214,69,58,0.8)' }, rim: '#FFFFFF', rimHard: true, tone: BW_TONE, enter: 'stamp', layout: 'center' },
  // regras do pacote "Motion Design" do dono: toda troca de cena é uma forma que cresce e vira a cena seguinte
  'st-design': { label: 'Motion Design', stage: 'forma', accent: '#B9A6FF', hot: 'heavy', small: 'sans', inks: [['#EDE8FF', 'lilac'], ['#1A1330', '#1A1330']], shape: 'card', card: { r: 88 }, tone: null, morph: true, enter: 'focus', layout: 'center' },
  'st-reel': { label: 'Reel editado', stage: 'ambar', accent: '#F5C451', hot: 'playi', mid: 'anton', small: 'sans', inks: [['#FFF3DC', 'gold'], ['#FFF3DC', 'gold']], glow: 0.35, shape: 'fade', tone: { gray: 0.1, contrast: 1.1, bright: 0.95 }, layout: 'center' },
};
/** Tema do seletor → visual de palco. */
export const STAGE_OF = { design: 'st-design', estrategia: 'st-estrategia', minimalista: 'st-minimalista', cinetico: 'st-cinetico', bloco: 'st-bloco', marca: 'st-marca', rolagem: 'st-rolagem', azul: 'st-azul', colagem: 'st-colagem', premium: 'st-premium', monocromo: 'st-monocromo', neon: 'st-neon', fantasma: 'st-fantasma', retro: 'st-retro', editorial: 'st-editorial', bordo: 'st-bordo', 'cinema-escuro': 'st-cinema', vox: 'st-vox', reel: 'st-reel' };

/** A cor da imagem da pessoa em filtro de CSS/canvas e em filtro do FFmpeg (o mesmo efeito nos dois). */
export const toneCss = (t) => (t ? `grayscale(${t.gray}) contrast(${t.contrast}) brightness(${t.bright})` : 'none');
export const toneVf = (t) => (t ? `hue=s=${(1 - t.gray).toFixed(2)},eq=contrast=${t.contrast}:brightness=${((t.bright - 1) * 0.5).toFixed(3)}` : '');

const TAU = Math.PI * 2;
const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const outExpo = (p) => (p >= 1 ? 1 : 1 - 2 ** (-9 * clamp(p)));

function fill(ctx, w, h, c) { ctx.fillStyle = c; ctx.fillRect(-4, -4, w + 8, h + 8); }
function linear(ctx, x0, y0, x1, y1, stops) { const g = ctx.createLinearGradient(x0, y0, x1, y1); stops.forEach(([p, c]) => g.addColorStop(p, c)); return g; }
function radial(ctx, x, y, r, stops) { const g = ctx.createRadialGradient(x, y, 0, x, y, r); stops.forEach(([p, c]) => g.addColorStop(p, c)); return g; }
/** Grão: pontinhos que mudam 12 vezes por segundo (papel e filme, não vetor liso). */
function grain(ctx, w, h, lt, a, dark = true, n = 900) {
  const seed = Math.floor(lt * 12) * 977;
  ctx.fillStyle = dark ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a})`;
  ctx.beginPath();
  for (let i = 0; i < n; i += 1) { const s = 1 + rnd(seed + i * 3 + 2) * 2.4; ctx.rect(rnd(seed + i * 3) * w, rnd(seed + i * 3 + 1) * h, s, s); }
  ctx.fill();
}
function edge(ctx, w, h, a, c = '0,0,0') { fill(ctx, w, h, radial(ctx, w / 2, h / 2, Math.hypot(w, h) * 0.56, [[0, `rgba(${c},0)`], [0.6, `rgba(${c},0)`], [1, `rgba(${c},${a})`]])); }
/** Fibras e manchas do papel (paradas). */
function fibers(ctx, w, h, a, n = 140) {
  ctx.strokeStyle = `rgba(90,70,40,${a})`;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (let i = 0; i < n; i += 1) { const x = rnd(i * 5) * w; const y = rnd(i * 5 + 1) * h; const r = 14 + rnd(i * 5 + 2) * 40; const t = rnd(i * 5 + 3) * TAU; ctx.moveTo(x, y); ctx.quadraticCurveTo(x + Math.cos(t) * r * 0.5 + 6, y + Math.sin(t) * r * 0.5, x + Math.cos(t) * r, y + Math.sin(t) * r); }
  ctx.stroke();
}
function dots(ctx, cx, cy, R, c, step = 30) {
  ctx.fillStyle = c;
  ctx.beginPath();
  for (let y = -R; y <= R; y += step) for (let x = -R; x <= R; x += step) {
    const d = Math.hypot(x, y) / R;
    if (d < 1) { const r = step * 0.42 * (1 - d); ctx.moveTo(cx + x + r, cy + y); ctx.arc(cx + x, cy + y, r, 0, TAU); }
  }
  ctx.fill();
}
/** Estrela de 4 pontas de lados curvos (cantos das referências). */
function star(ctx, x, y, r, rot, c, thin = 0.16) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.fillStyle = c;
  ctx.beginPath();
  for (let i = 0; i < 4; i += 1) {
    const a = (i * TAU) / 4;
    const b = a + TAU / 8;
    if (!i) ctx.moveTo(r, 0);
    ctx.quadraticCurveTo(Math.cos(b) * r * thin, Math.sin(b) * r * thin, Math.cos(a + TAU / 4) * r, Math.sin(a + TAU / 4) * r);
  }
  ctx.fill();
  ctx.restore();
}
function barcode(ctx, x, y, w, h, c) {
  ctx.fillStyle = c;
  let u = 0;
  for (let i = 0; u < w; i += 1) { const b = 3 + rnd(i + 5) * 8; ctx.fillRect(x + u, y, b, h); u += b + 3 + rnd(i + 90) * 7; }
}
function grid(ctx, w, h, step, c, lw = 1.5) {
  ctx.strokeStyle = c;
  ctx.lineWidth = lw;
  ctx.beginPath();
  for (let x = step; x < w; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
  for (let y = step; y < h; y += step) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
  ctx.stroke();
}
function setType(ctx, fam, size, ls = 0) { ctx.font = `${size}px "${fam}"`; ctx.letterSpacing = `${ls}px`; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; }

// ─── Os palcos. `v`: 0 ou 1 (fundos alternados); `word`: a palavra forte; `person`: há retrato por cima ───
const STAGE = {
  creme(ctx, w, h, lt, { v, person }) {
    fill(ctx, w, h, v ? '#0B0B0C' : '#F3EDE2');
    fill(ctx, w, h, radial(ctx, w * 0.5, h * 0.4, h * 0.6, v ? [[0, 'rgba(255,255,255,0.10)'], [1, 'rgba(255,255,255,0)']] : [[0, 'rgba(255,255,255,0.75)'], [1, 'rgba(255,255,255,0)']]));
    if (!person) { // disco vermelho e arco: a peça gráfica da referência
      const e = outExpo(lt / 0.5);
      ctx.fillStyle = '#E3161F';
      ctx.beginPath(); ctx.arc(w * 0.86, h * 0.2, 250 * e, 0, TAU); ctx.fill();
      ctx.strokeStyle = v ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.13)';
      ctx.lineWidth = 60;
      ctx.beginPath(); ctx.arc(w * 0.02, h * 0.98, 520, -Math.PI / 2, -Math.PI / 2 + (Math.PI / 2) * e); ctx.stroke();
    }
    barcode(ctx, 70, h - 128, 190, 54, v ? '#F3EDE2' : '#141414');
    grain(ctx, w, h, lt, v ? 0.06 : 0.07, !v);
  },
  limpo(ctx, w, h, lt, { v }) {
    fill(ctx, w, h, v ? linear(ctx, 0, 0, w, h, [[0, '#0A1A44'], [1, '#050B1F']]) : linear(ctx, 0, 0, w, h, [[0, '#FFFFFF'], [1, '#E4EBFA']]));
    const m = Math.sin(lt * 0.9) * 60;
    fill(ctx, w, h, radial(ctx, w * 0.82 + m, h * 0.2, 620, [[0, v ? 'rgba(47,107,255,0.55)' : 'rgba(47,107,255,0.28)'], [1, 'rgba(47,107,255,0)']]));
    fill(ctx, w, h, radial(ctx, w * 0.1 - m, h * 0.86, 560, [[0, v ? 'rgba(120,80,255,0.35)' : 'rgba(110,190,255,0.35)'], [1, 'rgba(110,190,255,0)']]));
    grid(ctx, w, h, 108, v ? 'rgba(255,255,255,0.045)' : 'rgba(14,27,61,0.05)');
  },
  faixas(ctx, w, h, lt, { v, word }) {
    fill(ctx, w, h, v ? '#0B0B0B' : '#FFD400');
    // a palavra passa correndo em faixas nas pontas da tela
    const s = 190;
    setType(ctx, 'RF Inter 900', s, -s * 0.05);
    ctx.fillStyle = v ? 'rgba(255,212,0,0.16)' : 'rgba(0,0,0,0.12)';
    const t = `${String(word || '').toUpperCase()}   `;
    const tw = Math.max(200, ctx.measureText(t).width);
    [[h * 0.075, 1], [h * 0.165, -1], [h * 0.9, 1], [h * 0.99, -1]].forEach(([y, dir]) => { const off = ((lt * 260 * dir) % tw + tw) % tw; for (let x = -off; x < w; x += tw) ctx.fillText(t, x, y); });
    ctx.letterSpacing = '0px';
    grain(ctx, w, h, lt, 0.06, !v);
  },
  parede(ctx, w, h, lt, { v, word }) {
    fill(ctx, w, h, v ? '#101010' : '#FF4B1F');
    const t = `${String(word || '').toUpperCase()} `;
    const s = 210;
    setType(ctx, 'RF Montserrat 900', s, -s * 0.045);
    const tw = Math.max(160, ctx.measureText(t).width);
    for (let r = 0, y = 150; y < h + 200; r += 1, y += s * 0.86) { // parede da palavra, uma linha para cada lado
      const on = clamp((lt - r * 0.03) / 0.18);
      const off = ((lt * (r % 2 ? 110 : -110) + r * 230) % tw + tw) % tw;
      ctx.fillStyle = v ? `rgba(255,75,31,${(r % 3 === 1 ? 0.34 : 0.15) * on})` : `rgba(120,20,0,${(r % 3 === 1 ? 0.36 : 0.18) * on})`;
      for (let x = -off; x < w; x += tw) ctx.fillText(t, x, y);
    }
    ctx.letterSpacing = '0px';
    edge(ctx, w, h, 0.4);
    grain(ctx, w, h, lt, 0.07);
  },
  cartao(ctx, w, h, lt, { v }) {
    fill(ctx, w, h, v ? linear(ctx, 0, 0, w, h, [[0, '#5B4BE1'], [1, '#33249E']]) : linear(ctx, 0, 0, w, h, [[0, '#F4F2FF'], [1, '#DAD5FF']]));
    ctx.lineWidth = 3;
    for (let i = 0; i < 7; i += 1) { // ondas de cartão que se abrem
      const k = ((lt * 0.16 + i / 7) % 1);
      ctx.strokeStyle = v ? `rgba(255,255,255,${0.22 * (1 - k)})` : `rgba(91,75,225,${0.3 * (1 - k)})`;
      const W = w * (0.4 + k * 1.1); const H = h * (0.3 + k * 0.95);
      ctx.beginPath(); ctx.roundRect((w - W) / 2, (h - H) / 2, W, H, 120 + 60 * k); ctx.stroke();
    }
  },
  grade(ctx, w, h, lt, { index }) {
    fill(ctx, w, h, '#F4F3F0');
    const c = w / 6;
    grid(ctx, w, h, c, 'rgba(0,0,0,0.09)', 2);
    ctx.fillStyle = '#E4002B';
    ctx.fillRect(0, 0, w * outExpo(lt / 0.5), 16);
    // o número da cena rolando na coluna, como placar
    const n = String((index % 99) + 1).padStart(2, '0');
    const s = c * 2.05;
    setType(ctx, 'RF Inter 900', s, -s * 0.06);
    ctx.save();
    ctx.beginPath(); ctx.rect(w - c * 2.35, h - s * 0.98, c * 2.35, s * 0.9); ctx.clip();
    [...n].forEach((d, i) => { const p = outExpo((lt - i * 0.08) / 0.6); const run = 6 * (1 - p); for (let k = -1; k <= 6; k += 1) { ctx.fillStyle = 'rgba(0,0,0,0.10)'; ctx.fillText(String((Number(d) + 10 - k) % 10), w - c * 2.28 + i * s * 0.57, h - s * 0.2 + (run - k) * s * 0.9); } });
    ctx.restore();
    ctx.letterSpacing = '0px';
    grain(ctx, w, h, lt, 0.05);
  },
  ceu(ctx, w, h, lt, { v }) {
    fill(ctx, w, h, v ? linear(ctx, 0, 0, 0, h, [[0, '#2F6BFF'], [1, '#0B2FB3']]) : linear(ctx, 0, 0, 0, h, [[0, '#BFD9FF'], [0.55, '#EAF3FF'], [1, '#FFFFFF']]));
    for (let i = 0; i < 6; i += 1) { // nuvens de luz passando devagar
      const x = ((rnd(i + 3) + lt * 0.02 * (1 + rnd(i))) % 1.3 - 0.15) * w;
      const r = 260 + rnd(i + 9) * 260;
      fill(ctx, w, h, radial(ctx, x, h * (0.08 + rnd(i + 20) * 0.9), r, [[0, `rgba(255,255,255,${v ? 0.13 : 0.55})`], [1, 'rgba(255,255,255,0)']]));
    }
  },
  papel(ctx, w, h, lt, { person }) {
    fill(ctx, w, h, '#E9E3D8');
    fill(ctx, w, h, radial(ctx, w * 0.45, h * 0.35, h * 0.6, [[0, 'rgba(255,255,255,0.65)'], [1, 'rgba(255,255,255,0)']]));
    fibers(ctx, w, h, 0.1);
    const e = outExpo(lt / 0.5) * (person ? 0.55 : 1);
    ctx.fillStyle = '#171614'; // recortes de papel preto entrando pelos cantos
    ctx.beginPath(); ctx.moveTo(-10, -10); ctx.lineTo(420 * e, -10); ctx.lineTo(300 * e, 120 * e); ctx.lineTo(210 * e, 96 * e); ctx.lineTo(120 * e, 330 * e); ctx.lineTo(-10, 400 * e); ctx.fill();
    ctx.beginPath(); ctx.moveTo(w + 10, h + 10); ctx.lineTo(w - 520 * e, h + 10); ctx.lineTo(w - 330 * e, h - 170 * e); ctx.lineTo(w - 190 * e, h - 130 * e); ctx.lineTo(w - 90 * e, h - 380 * e); ctx.lineTo(w + 10, h - 430 * e); ctx.fill();
    ctx.strokeStyle = 'rgba(26,25,23,0.35)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([12, 12]);
    ctx.beginPath(); ctx.moveTo(w * 0.72, -10); ctx.bezierCurveTo(w * 1.05, h * 0.3, w * 0.1, h * 0.55, w * 0.3, h + 10); ctx.stroke();
    ctx.setLineDash([]);
    edge(ctx, w, h, 0.16, '70,50,20');
    grain(ctx, w, h, lt, 0.07);
  },
  vidro(ctx, w, h, lt) {
    fill(ctx, w, h, linear(ctx, 0, 0, w, h, [[0, '#04110D'], [0.5, '#020605'], [1, '#04140F']]));
    fill(ctx, w, h, radial(ctx, w * (0.8 + 0.08 * Math.sin(lt)), h * 0.1, h * 0.5, [[0, 'rgba(35,224,161,0.42)'], [1, 'rgba(35,224,161,0)']]));
    fill(ctx, w, h, radial(ctx, w * 0.08, h * 0.92, h * 0.42, [[0, 'rgba(20,130,255,0.26)'], [1, 'rgba(20,130,255,0)']]));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.rotate(-0.42); // lâminas de vidro
    for (let i = 0; i < 5; i += 1) { const x = -w * 0.6 + i * w * 0.42 + ((lt * 40) % (w * 0.42)); ctx.fillStyle = linear(ctx, x, 0, x + 190, 0, [[0, 'rgba(180,255,230,0)'], [0.5, 'rgba(180,255,230,0.05)'], [1, 'rgba(180,255,230,0)']]); ctx.fillRect(x, -h, 190, h * 3.2); }
    ctx.restore();
    grain(ctx, w, h, lt, 0.05, false);
  },
  cinza(ctx, w, h, lt, { person, object }) {
    fill(ctx, w, h, radial(ctx, w / 2, h * 0.42, h * 0.72, [[0, '#F4F4F4'], [0.55, '#DADADA'], [1, '#A9A9A9']]));
    ctx.strokeStyle = 'rgba(20,20,20,0.55)';
    ctx.lineWidth = 3;
    const e = outExpo(lt / 0.8);
    ctx.setLineDash([2600 * e, 9999]);
    ctx.beginPath(); ctx.moveTo(-20, h * 0.82); ctx.bezierCurveTo(w * 0.5, h * 0.98, w * 0.45, h * 0.72, w + 20, h * 0.76); ctx.stroke();
    ctx.setLineDash([]);
    star(ctx, w * 0.96, h * 0.03, 230, 0.3 + lt * 0.12, '#141414');
    star(ctx, w * 0.02, h * 0.97, 260, 0.1 - lt * 0.1, '#141414');
    if (!person && !object) barcode(ctx, w / 2 - 90, h * 0.09, 180, 60, 'rgba(20,20,20,0.75)');
    grain(ctx, w, h, lt, 0.06);
  },
  neon(ctx, w, h, lt) {
    fill(ctx, w, h, '#05040B');
    fill(ctx, w, h, radial(ctx, w * 0.95, h * 0.02, h * 0.48, [[0, 'rgba(120,70,255,0.62)'], [0.5, 'rgba(90,40,220,0.2)'], [1, 'rgba(90,40,220,0)']]));
    fill(ctx, w, h, radial(ctx, 0, h, h * 0.42, [[0, 'rgba(210,60,255,0.38)'], [1, 'rgba(210,60,255,0)']]));
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(w * 1.02, -40);
    for (let i = 0; i < 7; i += 1) { // feixes de luz do canto
      ctx.save(); ctx.rotate(1.75 + i * 0.13 + Math.sin(lt * 0.6 + i) * 0.02);
      ctx.fillStyle = linear(ctx, 0, 0, h, 0, [[0, `rgba(150,110,255,${0.1 + 0.05 * rnd(i)})`], [1, 'rgba(150,110,255,0)']]);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(h, -40 - 50 * rnd(i + 4)); ctx.lineTo(h, 40 + 50 * rnd(i + 8)); ctx.fill(); ctx.restore();
    }
    ctx.restore();
    ctx.lineWidth = 3;
    for (let i = 0; i < 8; i += 1) { ctx.strokeStyle = `rgba(200,180,255,${0.12 + 0.2 * rnd(i)})`; ctx.beginPath(); ctx.arc(rnd(i + 30) * w, (((rnd(i + 60) - lt * 0.03) % 1) + 1) % 1 * h, 16 + rnd(i + 11) * 46, 0, TAU); ctx.stroke(); }
    grain(ctx, w, h, lt, 0.05, false);
  },
  janela(ctx, w, h, lt, { v, word }) {
    fill(ctx, w, h, v ? '#141210' : '#EFEAE0');
    // luz de janela na parede: faixas largas e macias
    ctx.save();
    ctx.translate(w / 2 + lt * 14, h / 2);
    ctx.rotate(-0.62);
    for (let i = -5; i <= 5; i += 1) { const y = i * 330; ctx.fillStyle = linear(ctx, 0, y - 95, 0, y + 95, [[0, 'rgba(0,0,0,0)'], [0.3, v ? 'rgba(255,240,210,0.07)' : 'rgba(95,82,60,0.2)'], [0.7, v ? 'rgba(255,240,210,0.07)' : 'rgba(95,82,60,0.2)'], [1, 'rgba(0,0,0,0)']]); ctx.fillRect(-h, y - 95, h * 2, 190); }
    ctx.restore();
    // a palavra-fantasma, altíssima, atrás de tudo
    const t = String(word || '').toUpperCase();
    setType(ctx, 'RF Anton', 100);
    const tw = ctx.measureText(t).width || 1;
    ctx.save();
    ctx.globalAlpha *= clamp(lt / 0.4);
    ctx.translate(w / 2, h * 0.47);
    const sx = (w * 1.06) / tw;
    ctx.scale(sx, Math.min(sx * 2.2, (h * 0.44) / 74));
    ctx.fillStyle = v ? 'rgba(255,245,225,0.07)' : 'rgba(60,50,35,0.12)';
    ctx.fillText(t, -tw / 2 + lt * 0.6, 0);
    ctx.restore();
    const ink = v ? 'rgba(255,245,225,0.5)' : 'rgba(50,45,38,0.55)';
    ctx.strokeStyle = ink; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(w * 0.84, h * 0.16, 130, 0, TAU * outExpo(lt / 0.8)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(w * 0.66, -10); ctx.lineTo(w * 1.02, h * 0.3); ctx.stroke();
    [0, 1, 2].forEach((i) => star(ctx, 92 + i * 52, 96, 20, 0, ink, 0.1));
    star(ctx, w * 0.93, h * 0.9, 84 * (1 + 0.08 * Math.sin(lt * 3)), 0, ink, 0.05);
    for (let i = 0; i < 40; i += 1) { ctx.fillStyle = `rgba(255,252,240,${0.35 + 0.5 * rnd(i)})`; ctx.beginPath(); ctx.arc((rnd(i + 200) * w + lt * 18 * rnd(i)) % w, (rnd(i + 300) * h - lt * 26 * (0.3 + rnd(i + 7)) + h) % h, 1.5 + 2.5 * rnd(i + 50), 0, TAU); ctx.fill(); } // poeira na luz
    grain(ctx, w, h, lt, 0.05, !v);
  },
  retro(ctx, w, h, lt, { word }) {
    fill(ctx, w, h, radial(ctx, w * 0.5, h * 0.42, h * 0.72, [[0, '#A8171B'], [0.6, '#7C0D11'], [1, '#360406']]));
    dots(ctx, w * 0.9, h * 0.1, 330, 'rgba(20,0,0,0.35)');
    dots(ctx, w * 0.06, h * 0.86, 380, 'rgba(20,0,0,0.32)');
    const e = outExpo(lt / 0.5);
    star(ctx, w * 0.94, h * 0.93, 210 * e, 0.35 + lt * 0.08, '#EADCB8', 0.3);
    ctx.strokeStyle = '#E8D9B0'; ctx.lineWidth = 9; ctx.lineCap = 'round';
    [[0.1, 0.07], [0.88, 0.3], [0.09, 0.64]].forEach(([x, y], i) => { const r = 26; ctx.save(); ctx.translate(w * x, h * y); ctx.rotate(0.2 * Math.sin(lt * 2 + i)); ctx.globalAlpha *= 0.75 * e; ctx.beginPath(); ctx.moveTo(-r, -r); ctx.lineTo(r, r); ctx.moveTo(r, -r); ctx.lineTo(-r, r); ctx.stroke(); ctx.restore(); });
    const L = String(word || '').toUpperCase().replace(/[^\p{L}\p{N}]/gu, ''); // letras soltas ao fundo
    [...L].slice(0, 7).forEach((ch, i) => { setType(ctx, 'RF Garamond 800', 120 + 90 * rnd(i + 3)); ctx.save(); ctx.translate(rnd(i + 40) * w, rnd(i + 70) * h - lt * 16); ctx.rotate((rnd(i + 90) - 0.5) * 1.3); ctx.fillStyle = 'rgba(240,220,180,0.10)'; ctx.fillText(ch, 0, 0); ctx.restore(); });
    grain(ctx, w, h, lt, 0.16, true, 1400);
    grain(ctx, w, h, lt + 9, 0.06, false, 500);
  },
  capa(ctx, w, h, lt, { v, index }) {
    fill(ctx, w, h, v ? '#0C0C0C' : '#F6F5F2');
    const c = v ? '#FFFFFF' : '#0F0F0F';
    ctx.fillStyle = c; // a moldura da revista: fio, número da edição, código de barras
    ctx.fillRect(60, 60, (w - 120) * outExpo(lt / 0.5), 5);
    ctx.fillRect(60, h - 66, (w - 120) * outExpo(lt / 0.5), 5);
    setType(ctx, 'RF Inter 700', 26, 5);
    ctx.fillText(`EDIÇÃO ${String((index % 99) + 1).padStart(2, '0')}`, 60, h - 88);
    ctx.letterSpacing = '0px';
    barcode(ctx, w - 230, h - 140, 170, 54, c);
    grain(ctx, w, h, lt, 0.05, !v);
  },
  bordo(ctx, w, h, lt, { v }) {
    fill(ctx, w, h, v ? linear(ctx, 0, 0, w, h, [[0, '#8A1027'], [1, '#43040F']]) : linear(ctx, 0, 0, w, h, [[0, '#FBF6F3'], [1, '#EBDCD6']]));
    const e = outExpo(lt / 0.45);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(-0.19);
    ctx.fillStyle = v ? 'rgba(255,255,255,0.07)' : '#8A1027';
    ctx.fillRect(-w * 1.2, h * 0.4, w * 2.4 * e, 210);
    ctx.fillStyle = v ? 'rgba(0,0,0,0.25)' : 'rgba(138,16,39,0.14)';
    ctx.fillRect(w * 1.2 - w * 2.4 * e, -h * 0.47, w * 2.4 * e, 150);
    ctx.restore();
    dots(ctx, w * 0.92, h * 0.34, 260, v ? 'rgba(255,255,255,0.08)' : 'rgba(138,16,39,0.16)');
    grain(ctx, w, h, lt, 0.06, !v);
  },
  sala(ctx, w, h, lt) {
    fill(ctx, w, h, '#040506');
    ctx.save(); // facho de luz com névoa, de cima
    ctx.globalCompositeOperation = 'lighter';
    const sway = Math.sin(lt * 0.7) * 40;
    for (const [d, a] of [[0.16, 0.26], [0.3, 0.13], [0.5, 0.07]]) { ctx.fillStyle = linear(ctx, 0, -60, 0, h * 0.95, [[0, `rgba(205,222,240,${a})`], [1, 'rgba(205,222,240,0)']]); ctx.beginPath(); ctx.moveTo(w * 0.5 - 60, -60); ctx.lineTo(w * 0.5 + 60, -60); ctx.lineTo(w * (0.5 + d) + sway, h); ctx.lineTo(w * (0.5 - d) + sway, h); ctx.fill(); }
    for (let i = 0; i < 5; i += 1) fill(ctx, w, h, radial(ctx, ((rnd(i + 2) + lt * 0.03) % 1.2 - 0.1) * w, h * (0.35 + 0.5 * rnd(i + 6)), 420, [[0, 'rgba(170,190,210,0.07)'], [1, 'rgba(170,190,210,0)']]));
    for (let i = 0; i < 46; i += 1) { ctx.fillStyle = `rgba(255,${150 + 80 * rnd(i)},${70 * rnd(i + 3)},${(0.3 + 0.6 * rnd(i + 5)) * (0.6 + 0.4 * Math.sin(lt * 5 + i))})`; ctx.beginPath(); ctx.arc((rnd(i + 100) * w + Math.sin(lt + i) * 30 + w) % w, ((rnd(i + 130) * h - lt * (60 + 120 * rnd(i + 9))) % h + h) % h, 1.5 + 2.6 * rnd(i + 17), 0, TAU); ctx.fill(); }
    ctx.restore();
    edge(ctx, w, h, 0.7);
    grain(ctx, w, h, lt, 0.07, false, 1100);
  },
  kraft(ctx, w, h, lt) {
    fill(ctx, w, h, '#E6D9BE');
    fill(ctx, w, h, radial(ctx, w * 0.5, h * 0.4, h * 0.62, [[0, 'rgba(255,250,235,0.6)'], [1, 'rgba(255,250,235,0)']]));
    grid(ctx, w, h, 60, 'rgba(120,95,50,0.12)', 1.5);
    fibers(ctx, w, h, 0.14, 180);
    const e = outExpo(lt / 0.45);
    const strip = (x, y, a, W, H, c) => { ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.shadowColor = 'rgba(60,40,10,0.3)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 8; ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(0, 0); const n = 12; for (let i = 0; i <= n; i += 1) ctx.lineTo((i / n) * W, -H / 2 + (rnd(i + W) - 0.5) * 12); for (let i = n; i >= 0; i -= 1) ctx.lineTo((i / n) * W, H / 2 + (rnd(i + W + 40) - 0.5) * 12); ctx.closePath(); ctx.fill(); ctx.restore(); };
    strip(w - 330 * e, 120, 0.12, 420, 120, '#D6453A'); // tiras de papel rasgado
    strip(-90, h - 150, -0.14, 420 * e, 130, '#2F6F73');
    strip(w - 260 * e, h - 90, 0.08, 380, 110, '#F1C84B');
    edge(ctx, w, h, 0.2, '80,55,20');
    grain(ctx, w, h, lt, 0.08);
  },
  forma(ctx, w, h, lt, { v }) {
    fill(ctx, w, h, v ? linear(ctx, 0, 0, w, h, [[0, '#CBBDFF'], [1, '#A28BFF']]) : linear(ctx, 0, 0, w, h, [[0, '#17122B'], [1, '#0A0812']]));
    // a forma-mãe: um disco em camadas que vira quadrado arredondado, sempre crescendo devagar
    const q = clamp(lt / 2.4);
    const W = Math.min(w, h) * (0.98 + 0.1 * outExpo(lt / 1.6) + 0.03 * lt);
    for (let i = 3; i >= 0; i -= 1) {
      const s = W * (0.55 + i * 0.27);
      const r = (s / 2) * (1 - 0.55 * q * q * (3 - 2 * q));
      ctx.save();
      ctx.translate(w / 2, h * 0.46);
      ctx.rotate(0.12 * lt * (i % 2 ? 1 : -1) * 0.5);
      ctx.fillStyle = v ? `rgba(255,255,255,${0.12 + 0.05 * (3 - i)})` : `rgba(150,125,255,${0.05 + 0.045 * (3 - i)})`;
      ctx.beginPath(); ctx.roundRect(-s / 2, -s / 2, s, s, r); ctx.fill();
      ctx.restore();
    }
    grain(ctx, w, h, lt, 0.04, Boolean(v));
  },
  ambar(ctx, w, h, lt, { ask }) {
    fill(ctx, w, h, linear(ctx, 0, 0, w, h, [[0, '#2A1306'], [0.55, '#120805'], [1, '#321507']]));
    fill(ctx, w, h, radial(ctx, w * (0.78 + 0.06 * Math.sin(lt)), h * 0.18, h * 0.5, [[0, 'rgba(255,150,50,0.5)'], [0.45, 'rgba(210,90,20,0.2)'], [1, 'rgba(210,90,20,0)']]));
    fill(ctx, w, h, radial(ctx, w * 0.1, h * 0.88, h * 0.4, [[0, 'rgba(255,120,40,0.32)'], [1, 'rgba(255,120,40,0)']]));
    if (ask) { setType(ctx, 'RF Playfair 900i', 1250); ctx.fillStyle = 'rgba(255,205,130,0.13)'; ctx.fillText('?', w * 0.5 - 330, h * 0.72 - lt * 14); }
    for (let i = 0; i < 26; i += 1) { ctx.fillStyle = `rgba(255,215,150,${0.12 + 0.35 * rnd(i)})`; ctx.beginPath(); ctx.arc(rnd(i + 14) * w, ((rnd(i + 44) * h - lt * 40 * (0.4 + rnd(i + 2))) % h + h) % h, 2 + 7 * rnd(i + 8) ** 3, 0, TAU); ctx.fill(); }
    grain(ctx, w, h, lt, 0.05, false);
  },
};
/** Pinta o fundo do modelo. → qual das duas versões (clara/escura) foi usada. */
export function paintStage(ctx, w, h, look, lt, { index = 0, word = '', person = false, ask = false, object = false } = {}) {
  const v = index % 2;
  ctx.save();
  STAGE[look.stage](ctx, w, h, lt, { v, word, person, ask, index, object });
  ctx.restore();
  return v;
}

/** O contorno da moldura da pessoa: `box` { x, y, w, h } (já na posição do instante). `grow`: quanto alargar. */
export function framePath(ctx, look, box, grow = 0) {
  const x = box.x - grow; const y = box.y - grow; const w = box.w + grow * 2; const h = box.h + grow * 2;
  ctx.beginPath();
  if (look.shape === 'disc') ctx.arc(box.x + box.w / 2, box.y + box.h / 2, Math.min(box.w, box.h) / 2 + grow, 0, TAU);
  else if (look.shape === 'arch') { const r = w / 2; ctx.moveTo(x, y + h); ctx.lineTo(x, y + r); ctx.arc(x + r, y + r, r, Math.PI, TAU); ctx.lineTo(x + w, y + h); ctx.closePath(); }
  else if (look.shape === 'blob') { const n = 30; for (let i = 0; i < n; i += 1) { const a = (i / n) * TAU; const k = 0.95 + 0.07 * rnd(i + 3); const px = x + w / 2 + Math.cos(a) * (w / 2) * k; const py = y + h / 2 + Math.sin(a) * (h / 2) * k; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); } ctx.closePath(); }
  else if (look.card?.skew) { const s = w * 0.06; ctx.moveTo(x + s, y); ctx.lineTo(x + w + s, y); ctx.lineTo(x + w - s, y + h); ctx.lineTo(x - s, y + h); ctx.closePath(); }
  else ctx.roundRect(x, y, w, h, look.card?.r || 0);
}
/** Fita adesiva no alto da foto. */
export function tape(ctx, x, y, c) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(-0.07); ctx.fillStyle = c; ctx.fillRect(-120, -32, 240, 64); ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(-120, -32, 240, 14); ctx.restore();
}
/** Pontos de retícula por cima da pessoa (jornal). */
export function printDots(ctx, box, step = 11) {
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.beginPath();
  for (let r = 0, y = box.y; y < box.y + box.h; r += 1, y += step) for (let x = box.x + (r % 2) * step / 2; x < box.x + box.w; x += step) ctx.rect(x, y, step * 0.42, step * 0.42);
  ctx.fill();
}
