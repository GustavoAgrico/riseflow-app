// Estilos de motion desenhados em Canvas a partir dos vídeos de referência (além do
// "Explicativo" e do "Estratégia", em motionEngine.js). Mesma regra: cada cena é uma
// função pura do tempo — o mesmo código desenha a prévia (navegador) e o render (servidor).
//
//  - editorial: "Editorial P&B" — cinza-claro com vinheta, Montserrat, objeto em preto e
//    branco no meio, troca de frase com desfoque de foco, estrela cromada nos cantos,
//    alfinete azul, lista com estrelinhas e o fechamento no preto.
//  - bordo: "Itálico bordô" — branco com estrelas pretas curvas nos cantos, a frase pequena
//    digitada letra a letra (a letra nova entra no alto e desce), as palavras grandes em
//    itálico grosso bordô empilhadas, cenas pretas com manchas bordô e código de barras.
//  - cinema-escuro: "Cinema escuro" — fundo escuro, a frase anterior fica desfocada atrás da nova,
//    objetos flutuando fora de foco, brasas, risco azul atravessando a palavra, tarja branca,
//    barras de TV com o cartão do objeto e o letreiro em caixa alta com separação RGB.

import { wordRole } from './kinetic.js';
import { conceptsIn } from './sceneElements.js';

const BW = 1080;
const BH = 1920;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const prog = (lt, at, d) => clamp((lt - at) / d);
const lerp = (a, b, t) => a + (b - a) * t;
const outCubic = (t) => 1 - (1 - t) ** 3;
const inOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const outBack = (t) => { const c1 = 1.70158; const c3 = c1 + 1; return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2; };
const clean = (w) => String(w?.word ?? '').trim();
const tidy = (s) => String(s).replace(/[.,;:!?…]+$/u, '');
const low = (s) => tidy(String(s || '')).toLowerCase();
const r2 = (v) => +Number(v).toFixed(2);
const txt = (ws) => tidy(ws.map(clean).join(' '));
// número pseudoaleatório estável (a prévia e o render desenham igual)
const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

// ─────────────────────────────── shared Klickpin decorative helpers ───────────────────────────────
function halftone(ctx, cx, cy, outerR, color, alpha = 0.12, rings = 6) {
  if (alpha <= 0 || outerR < 10) return;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = color;
  for (let ring = 1; ring <= rings; ring += 1) {
    const r = (ring / rings) * outerR;
    const n = Math.max(6, Math.round(ring * 8));
    const dotR = Math.max(1.5, outerR * 0.018 * (1 + ring * 0.15));
    for (let i = 0; i < n; i += 1) {
      const a = (i / n) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, dotR, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}
function diagBands(ctx, alpha = 0.07, gap = 120, width = 50) {
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = '#FFFFFF';
  ctx.rotate(Math.PI / 4);
  const span = BW + BH;
  for (let i = -span; i < span * 2; i += gap) {
    ctx.fillRect(i, -span, width, span * 3);
  }
  ctx.restore();
}
function hexBadge(ctx, x, y, r, color1, color2, iconChar, lt) {
  if (r <= 0) return;
  ctx.save();
  ctx.translate(x, y);
  const g = ctx.createLinearGradient(-r, -r, r, r);
  g.addColorStop(0, color1);
  g.addColorStop(1, color2);
  ctx.fillStyle = g;
  ctx.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2 - Math.PI / 6;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.shadowColor = 'rgba(0,0,0,0.15)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  ctx.fill();
  if (iconChar) {
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `${r * 0.7}px "${FM7}"`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(iconChar, 0, 2);
  }
  ctx.restore();
}
function klickBg(ctx, tint, lt, idx, { halftoneColor = '#D4727A', accent = '#E03E3E', dark = false } = {}) {
  ctx.save();
  setFilter(ctx);
  if (dark) {
    ctx.fillStyle = '#111114';
    ctx.fillRect(-200, -200, BW + 400, BH + 400);
    const g = ctx.createRadialGradient(540, 900, 60, 540, 960, 1000);
    g.addColorStop(0, `rgba(${parseInt(accent.slice(1,3),16)},${parseInt(accent.slice(3,5),16)},${parseInt(accent.slice(5,7),16)},0.35)`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-200, -200, BW + 400, BH + 400);
    ctx.restore();
    return;
  }
  const g = ctx.createLinearGradient(0, 0, BW * 0.3, BH);
  g.addColorStop(0, tint || '#ECEBE7');
  g.addColorStop(1, '#F8F7F5');
  ctx.fillStyle = g;
  ctx.fillRect(-200, -200, BW + 400, BH + 400);
  const vg = ctx.createRadialGradient(540, 900, 200, 540, 960, 1250);
  vg.addColorStop(0, 'rgba(255,255,255,0.6)');
  vg.addColorStop(0.5, 'rgba(255,255,255,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.08)');
  ctx.fillStyle = vg;
  ctx.fillRect(-200, -200, BW + 400, BH + 400);
  ctx.strokeStyle = 'rgba(0,0,0,0.045)';
  ctx.lineWidth = 1;
  const gs = 80;
  for (let x = gs; x < BW; x += gs) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, BH); ctx.stroke(); }
  for (let y = gs; y < BH; y += gs) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(BW, y); ctx.stroke(); }
  diagBands(ctx, 0.045);
  const htx = 170 + (idx % 3) * 350;
  const hty = 320 + (idx % 2) * 1100;
  halftone(ctx, htx, hty, 280, halftoneColor, 0.10, 7);
  halftone(ctx, BW - htx + 80, BH - hty + 200, 220, halftoneColor, 0.07, 5);
  ctx.restore();
}

/** Fontes destes estilos: [família, arquivo em server/assets/fonts]. */
export const STYLE_FONT_FILES = [
  ['RF Montserrat 700', 'Montserrat-Bold.ttf'],
  ['RF Montserrat 800', 'S-montserrat-800.ttf'],
  ['RF Poppins 400i', 'S-poppins-400i.ttf'],
  ['RF Poppins 900i', 'S-poppins-900i.ttf'],
  ['RF Garamond 400i', 'S-garamond-400i.ttf'],
  ['RF Barlow 900i', 'S-barlow-900i.ttf'],
  ['RF Garamond 700', 'S-garamond-700.ttf'],
  ['RF Playfair 900i', 'S-playfair-900i.ttf'],
  ['RF Playfair 400', 'S-playfair-400.ttf'],
  ['RF Anton', 'Anton-Regular.ttf'],
];
const FM7 = 'RF Montserrat 700';
const FM8 = 'RF Montserrat 800';
const FPI = 'RF Poppins 400i';
const FPB = 'RF Poppins 900i';
const FI7 = 'RF Inter 700';
const FI9 = 'RF Inter 900';

export const STYLE_BEATS = {
  editorial: ['e-split', 'e-head', 'e-list', 'e-pin', 'e-word', 'e-end'],
  bordo: ['b-stack', 'b-object', 'b-under', 'b-dark'],
  'cinema-escuro': ['c-float', 'c-strike', 'c-embers', 'c-object', 'c-strip', 'c-bars', 'c-big'],
  minimalista: ['mi-word', 'mi-card', 'mi-count', 'mi-list', 'mi-cta'],
  cinetico: ['cn-type', 'cn-slide', 'cn-rise', 'cn-box', 'cn-stripe'],
  bloco: ['bl-hit', 'bl-echo', 'bl-stripe', 'bl-slice'],
  marca: ['mk-intro', 'mk-card', 'mk-bars', 'mk-logo'],
  rolagem: ['rl-grid', 'rl-text'],
  azul: ['az-hero', 'az-badge', 'az-end'],
  colagem: ['cg-letter', 'cg-select', 'cg-circle', 'cg-number', 'cg-pair', 'cg-mark'],
  premium: ['pm-count', 'pm-calendar', 'pm-stage', 'pm-search', 'pm-progress', 'pm-icon'],
  reel: ['re-dark', 're-light', 're-question', 're-list', 're-number'],
  vox: ['vx-stamp', 'vx-circle', 'vx-rings', 'vx-doc', 'vx-focus'],
  // v1.148 — referências novas (Drive, dez/2026)
  monocromo: ['mo-spot', 'mo-number', 'mo-select', 'mo-panels', 'mo-pair', 'mo-burst'],
  neon: ['ne-icon', 'ne-orbit', 'ne-list', 'ne-chart', 'ne-orb'],
  fantasma: ['fa-ghost', 'fa-object', 'fa-dark'],
  retro: ['rt-title', 'rt-circle'],
};
const DARK_BEATS = new Set(['e-end', 'b-dark', 'c-float', 'c-embers', 'c-object', 'c-strip', 'c-big', 'mi-word', 'mi-count', 'mi-cta']);

// ─────────────────────────────── planejamento ───────────────────────────────
const keysOf = (c) => c.filter((w, i) => wordRole(w, i, c) !== 'small' && !/\d/.test(clean(w)));

function pickType(style, { i, n, prev, used, keys, concept, k, len, num, text = '', objs = 0 }) {
  const k0 = (_, r) => Math.ceil(len * r);
  const last = i === n - 1 && n >= 3;
  if (style === 'reel') return reelType({ i: k, num, keys, text, prev });
  if (style === 'premium') {
    // dias → calendário; valor dito → contador; dois objetos → palco com câmera; busca, entrega, ícone
    if (dayTarget(text) > 0 && prev !== 'pm-calendar') return 'pm-calendar';
    if ((num || /milh|\bmil\b/i.test(text)) && moneyTarget(text) > 0 && prev !== 'pm-count') return 'pm-count';
    if (objs >= 2 && prev !== 'pm-stage') return 'pm-stage';
    if (PM_SEARCH_RE.test(text) && prev !== 'pm-search') return 'pm-search';
    if (PM_DONE_RE.test(text) && prev !== 'pm-progress' && !used.has('pm-progress')) return 'pm-progress';
    if (objs === 1 && prev !== 'pm-stage' && !used.has('pm-stage1')) { used.add('pm-stage1'); return 'pm-stage'; }
    return 'pm-icon';
  }
  if (style === 'vox') {
    // VOX: a 1ª frase carimba o assunto; número vira documento com marca-texto; objeto do assunto
    // ganha círculo e seta; lugar/alcance vira radar; lista de palavras fortes, foco de rack
    if (i === 0) return 'vx-stamp';
    if (num && prev !== 'vx-doc') return 'vx-doc';
    if (/\b(onde|lugar|cidade|pa[ií]s|mundo|regi[aã]o|mercado|alcance|perto|longe|where|city|country|world|market|place)\b/i.test(text) && prev !== 'vx-rings') return 'vx-rings';
    if (concept && prev !== 'vx-circle') return 'vx-circle';
    if (keys.length >= 3 && prev !== 'vx-focus') return 'vx-focus';
    const rot = ['vx-stamp', 'vx-focus', 'vx-doc', 'vx-circle'];
    const t = rot[k % rot.length];
    return t === prev ? rot[(k + 1) % rot.length] : t;
  }
  if (style === 'monocromo') {
    // holofote no gancho; número vira algarismo com a foto; urgência vira linhas de velocidade;
    // objeto ganha o par (palavras em volta) ou os painéis fatiados; o resto, caixas de seleção
    if (num && !used.has('mo-number')) return 'mo-number';
    if (i === 0) return concept ? 'mo-spot' : 'mo-select';
    if (concept && URGENT_RE.test(text) && prev !== 'mo-burst' && !used.has('mo-burst')) return 'mo-burst';
    if (concept && prev !== 'mo-pair' && prev !== 'mo-panels') return k % 2 ? 'mo-panels' : 'mo-pair';
    const rot = concept ? ['mo-spot', 'mo-select', 'mo-panels'] : ['mo-select', 'mo-spot'];
    const t = rot[k % rot.length];
    return t === prev ? rot[(k + 1) % rot.length] : t;
  }
  if (style === 'neon') {
    // número → cartão com contador e velas; 3+ palavras fortes → lista de ícones; objeto → rede
    if (num && prev !== 'ne-chart') return 'ne-chart';
    if (i === 0) return len <= 5 ? 'ne-orb' : 'ne-icon';
    if (keys.length >= 3 && !used.has('ne-list')) return 'ne-list';
    if (concept && prev !== 'ne-orbit') return 'ne-orbit';
    const rot = ['ne-icon', 'ne-orb', 'ne-orbit'];
    const t = rot[k % rot.length];
    return t === prev ? rot[(k + 1) % rot.length] : t;
  }
  if (style === 'fantasma') {
    if (i === 0) return 'fa-ghost';
    if (concept && prev !== 'fa-object' && !used.has(`obj:${concept.element}`)) return 'fa-object';
    if (i % 3 === 2 && prev !== 'fa-dark') return 'fa-dark';
    return prev === 'fa-ghost' ? (concept ? 'fa-object' : 'fa-dark') : 'fa-ghost';
  }
  if (style === 'retro') return concept && prev !== 'rt-circle' ? 'rt-circle' : prev === 'rt-title' && concept ? 'rt-circle' : 'rt-title';
  if (style === 'bloco') return ['bl-hit', 'bl-echo', 'bl-stripe', 'bl-slice'][i % 4];
  if (style === 'marca') {
    if (i === 0) return 'mk-intro';
    if (last) return 'mk-logo';
    return k % 2 ? 'mk-bars' : 'mk-card';
  }
  if (style === 'rolagem') return num ? 'rl-grid' : 'rl-text';
  if (style === 'colagem') {
    // referência editorial cinza: pequena + GRANDE serifada com o recorte embaixo, palavra com o
    // objeto na letra, caixa de seleção com cursor, círculo tracejado, marcador, número
    if (num && !used.has('cg-number')) return 'cg-number';
    if (concept && prev !== 'cg-pair' && prev !== 'cg-letter' && !used.has(`obj:${concept.element}`)) return k % 2 ? 'cg-letter' : 'cg-pair';
    const rot = ['cg-select', 'cg-mark', 'cg-circle', 'cg-pair'];
    const t = rot[k % rot.length];
    return t === prev ? rot[(k + 1) % rot.length] : t;
  }
  if (style === 'azul') {
    if (last) return 'az-end';
    if (num && !used.has('az-badge')) return 'az-badge';
    return 'az-hero';
  }
  if (style === 'cinetico') {
    if (last) return 'cn-stripe';
    return ['cn-type', 'cn-slide', 'cn-rise', 'cn-box', 'cn-slide'][i % 5];
  }
  if (style === 'minimalista') {
    if (i === 0) return 'mi-word';
    if (last) return 'mi-cta';
    if (keys.length >= 3 && !used.has('mi-list')) return 'mi-list';
    if (num && !used.has('mi-count')) return 'mi-count';
    return k % 2 ? 'mi-card' : 'mi-word';
  }
  if (style === 'editorial') {
    if (i === 0) return concept ? 'e-split' : 'e-word';
    if (last) return 'e-end';
    // lista: frase que é quase só palavras fortes ("posts, orçamento, campanhas")
    if (keys.length >= 3 && keys.length >= k0(keys, 0.75) && !used.has('e-list')) return 'e-list';
    const rot = concept ? ['e-head', 'e-split', 'e-pin'] : ['e-pin', 'e-word'];
    const t = rot[k % rot.length];
    return t === prev ? rot[(k + 1) % rot.length] : t;
  }
  if (style === 'bordo') {
    if (i === 0) return 'b-stack';
    // a cada três frases, uma no preto (como a referência)
    if (i % 3 === 2 && prev !== 'b-dark') return 'b-dark';
    if (concept && prev !== 'b-object' && !used.has(`obj:${concept.element}`)) return 'b-object';
    return prev === 'b-under' ? 'b-stack' : keys.length >= 2 ? 'b-under' : 'b-stack';
  }
  // cinema
  if (i === 0) return 'c-float';
  if (last) return 'c-big';
  const rot = concept ? ['c-object', 'c-bars', 'c-strike', 'c-strip', 'c-embers'] : ['c-strike', 'c-embers', 'c-strip', 'c-float'];
  let t = rot[k % rot.length];
  if (t === prev) t = rot[(k + 1) % rot.length];
  return t;
}

// ─────────────── "Premium — todas as referências": um estilo por cena, escolhido pela fala ───────────────
/** Estilos de cena desenhada que o Premium automático mistura (o Reel tem plano próprio). */
export const MIX_STYLES = ['monocromo', 'neon', 'fantasma', 'colagem', 'premium', 'editorial', 'minimalista', 'vox', 'cinetico', 'azul', 'retro', 'bordo', 'cinema-escuro'];
const ADVICE_RE = /\b(voc[eê] (precisa|deve|tem que)|disciplina|motiva\w*|vida|sonho\w*|desist\w*|acredit\w*|need|life|dream\w*|believe|discipline)\b/i;
const ASK_RE = /\?|^(por que|porque|como|o que|qual|quando|why|how|what|when)\b/i;
/**
 * O estilo que mais combina com um trecho da fala (grupo de frases), entre todos os estilos
 * tirados das referências: valor → contador/número com foto/gráfico; objetos → colagem, holofote,
 * palavra-fantasma; lista → ícones neon/cards; bom × ruim → neon verde/vermelho; conselho →
 * editorial claro; pergunta → VOX/cinético. Os usados nas cenas anteriores perdem pontos (o
 * vídeo não repete o mesmo visual em seguida). Determinístico. Puro.
 */
export function mixStyleFor(chunks, recent = []) {
  const text = chunks.map(txt).join(' ');
  const nums = chunks.some((c) => c.some((w) => /\d/.test(clean(w))));
  const found = chunks.flatMap((c) => conceptsIn(c));
  const real = found.filter((x) => x.real).length;
  const keysMax = Math.max(0, ...chunks.map((c) => keysOf(c).length));
  const mood = phraseMood(text);
  const sc = Object.fromEntries(MIX_STYLES.map((st) => [st, 1]));
  const add = (st, v) => { sc[st] += v; };
  for (const st of ['monocromo', 'neon', 'fantasma']) add(st, 0.6); // as referências mais novas
  if (nums) {
    add('monocromo', 2); add('neon', 2); add('colagem', 1);
    if (moneyTarget(text) > 0 || dayTarget(text) > 0) add('premium', 5); // valor/dias falados: o contador é a cena
  }
  if (real) {
    add('monocromo', 2); add('colagem', 2); add('fantasma', 1.5); add('vox', 1); add('retro', 1);
    if (real >= 2) add('premium', 2);
  } else if (found.length) { add('neon', 1.5); add('premium', 1); }
  if (keysMax >= 3) { add('neon', 1.5); add('minimalista', 2); add('editorial', 1); }
  if (mood !== 'neutro') add('neon', 1.5);
  if (mood === 'neg') { add('retro', 1.2); add('cinema-escuro', 1); }
  if (ADVICE_RE.test(text)) { add('fantasma', 3.5); add('bordo', 1); }
  if (ASK_RE.test(text)) { add('vox', 1.2); add('cinetico', 1); }
  recent.forEach((st, j) => { if (st in sc) sc[st] -= j === recent.length - 1 ? 6 : 2.5; });
  return MIX_STYLES.reduce((a, st) => (sc[st] > sc[a] ? st : a), MIX_STYLES[0]);
}

/** Batidas de um destes estilos (uma por frase). */
export function styleBeatsFor(style, chunks) {
  const out = [];
  const used = new Set();
  let k = 0;
  chunks.forEach((c, i) => {
    const keys = keysOf(c);
    const found = conceptsIn(c);
    const concept = found[0] || null;
    const num = c.some((w) => /\d/.test(clean(w)));
    // objetos com recorte realista (o palco segura até dois)
    const objs = found.filter((x) => x.real).slice(0, 2).map((x) => ({ el: x.real, word: tidy(clean(x.word)) }));
    const type = pickType(style, { i, n: chunks.length, prev: out[out.length - 1]?.type, used, keys, concept, k, len: c.length, num, text: txt(c), objs: objs.length });
    if (i > 0) k += 1;
    used.add(type);
    if (concept) used.add(`obj:${concept.element}`);
    const big = keys.length ? keys[keys.length - 1] : c.reduce((a, b) => (clean(b).length > clean(a).length ? b : a));
    const idx = c.indexOf(big);
    out.push({ type, chunk: c, data: {
      text: txt(c), keyword: tidy(clean(big)), small: txt(c.slice(0, Math.max(0, idx))), after: txt(c.slice(idx + 1)),
      keys: keys.map((w) => tidy(clean(w))).slice(0, 4), element: concept?.real || concept?.element || null,
      objWord: concept ? tidy(clean(concept.word)) : null,
      ...(style === 'premium' ? { objs, icon: pmIconFor(found.map((x) => x.id), i), query: pmQuery(c) } : {}),
      // ícone de traço dos estilos novos (neon, disco do monocromo, círculo da colagem retrô)
      ...(['neon', 'monocromo', 'retro'].includes(style) ? { icon: pmIconFor(found.map((x) => x.id), i) } : {}),
    } });
    // ícones seguidos nunca iguais
    const cur = out[out.length - 1];
    const before = out[out.length - 2];
    if (cur.data.icon && before?.data?.icon === cur.data.icon && (cur.type === 'pm-icon' || style === 'neon')) {
      cur.data.icon = PM_ICONS[(PM_ICONS.indexOf(cur.data.icon) + 1) % PM_ICONS.length];
    }
  });
  return out;
}

/** Sons de cada estilo (enxutos: ar na troca, batida na palavra, cliques na lista/digitação). */
export function styleSfx(style, beats) {
  const out = [];
  const add = (t, type, volume, why) => out.push({ t: r2(t), type, volume, why });
  beats.forEach((b, i) => {
    const kw = (b.words || []).find((w) => low(w.w) === low(b.data.keyword));
    if (style === 'editorial') {
      if (i) add(b.start, 'pr-air', 0.4, 'troca de foco');
      if (b.type === 'e-pin' && kw) add(kw.t + 0.1, 'pop', 0.5, 'alfinete');
      if (b.type === 'e-list') (b.words || []).filter((w) => b.data.keys.map(low).includes(low(w.w))).forEach((w) => add(w.t, 'click', 0.35, 'item'));
      if (b.type === 'e-end') add(b.start, 'pr-out', 0.6, 'fechamento');
    } else if (style === 'bordo') {
      if (i) add(b.start, b.type === 'b-dark' ? 'whoosh' : 'swoosh', 0.4, 'troca');
      if (b.type !== 'b-dark') add(b.start + 0.05, 'typing', 0.3, 'digitando');
      if (kw && kw.t - b.start > 0.2) add(kw.t, 'pr-hit', 0.45, 'palavra grande');
    } else if (style === 'minimalista') {
      // sons do kit minimalista (sfx.js): ar leve na troca de cartão/lista, tique na palavra e na opção,
      // pop de vidro na pílula, subida + tiques + sino no contador
      if (i) add(b.start, b.type === 'mi-card' || b.type === 'mi-list' ? 'mi-air' : 'mi-tick', 0.3, 'troca');
      if (b.type === 'mi-word' && kw) add(kw.t, 'mi-pop', 0.5, 'palavra-chave');
      if (b.type === 'mi-cta' && kw) add(kw.t, 'mi-shine', 0.5, 'botão');
      if (b.type === 'mi-card') add(b.start + 0.05, 'mi-tick', 0.3, 'cartão');
      if (b.type === 'mi-list') (b.data.keys || []).forEach((kk, j) => {
        const w = (b.words || []).find((x) => low(x.w) === low(kk));
        add(w ? w.t : b.start + 0.3 + j * 0.4, 'mi-tick', 0.35, 'opção');
      });
      if (b.type === 'mi-count') {
        add(b.start, 'mi-rise', 0.4, 'contador');
        for (let j = 1; j <= 5; j += 1) add(b.start + 0.15 + j * 0.1, 'mi-tick', 0.3, 'barra');
        add(b.start + 0.9, 'mi-ding', 0.45, 'resultado');
      }
    } else if (style === 'cinetico') {
      // sons do kit cinético: tecla na digitação, ar na panorâmica, pop na palavra, impacto na entrada,
      // varredura na caixa e na faixa de transição
      if (b.type === 'cn-type') (b.words || []).forEach((w) => add(w.t, 'cn-key', 0.3, 'digitação'));
      if (b.type === 'cn-slide') { add(b.start, 'cn-whoosh', 0.5, 'panorâmica'); if (kw) add(kw.t, 'cn-pop', 0.4, 'palavra'); }
      if (b.type === 'cn-rise') { add(b.start, 'cn-impact', 0.4, 'entrada'); if (kw) add(kw.t, 'cn-pop', 0.4, 'palavra'); }
      if (b.type === 'cn-box' && kw) add(kw.t - 0.05, 'cn-swipe', 0.45, 'caixa');
      if (b.type === 'cn-stripe') { add(b.start, 'cn-swipe', 0.5, 'faixa'); add(b.start + 0.3, 'cn-impact', 0.45, 'revelação'); }
    } else if (style === 'bloco') {
      // blocos: impacto ao cair o bloco, tiras no corte, varredura da faixa e do bloco branco
      if (b.type === 'bl-hit') { add(b.start, 'bk-hit', 0.6, 'bloco'); if (kw) add(kw.t, 'bk-swipe', 0.4, 'palavra'); }
      if (b.type === 'bl-echo') { add(b.start, 'bk-slice', 0.4, 'repetição'); (b.words || []).forEach((w) => add(w.t, 'bk-slice', 0.2, 'eco')); }
      if (b.type === 'bl-stripe') add(b.start, 'bk-swipe', 0.5, 'faixa');
      if (b.type === 'bl-slice') for (let j = 0; j < 6; j += 1) add(b.start + j * 0.03, 'bk-slice', 0.35, 'tira');
    } else if (style === 'marca') {
      // cartão e barras: deslize suave e tique; logo: sino ao aparecer a palavra
      if (b.type === 'mk-card' || b.type === 'mk-intro') add(b.start + 0.05, 'mk-card', 0.4, 'cartão');
      if (b.type === 'mk-bars') for (let j = 0; j < 5; j += 1) add(b.start + 0.1 + j * 0.12, 'rl-tick', 0.3, 'barra');
      if (b.type === 'mk-logo' && kw) add(kw.t, 'mk-chime', 0.45, 'logo');
    } else if (style === 'colagem') {
      // colagem: varrida das manchas na troca, pop do objeto, clique do cursor, traço da caneta, número
      if (i) add(b.start, 'cg-whoosh', 0.45, 'manchas');
      if (b.type === 'cg-letter' && kw) add(kw.t + 0.15, 'cg-pop', 0.5, 'objeto na letra');
      if (b.type === 'cg-select' && kw) add(kw.t, 'cg-click', 0.55, 'clique');
      if (b.type === 'cg-circle') { add(b.start + 0.1, 'cg-pop', 0.45, 'círculo'); if (kw) add(kw.t + 0.25, 'cg-pen', 0.4, 'caneta'); }
      if (b.type === 'cg-pair') add(b.start + 0.1, 'cg-pop', 0.4, 'palavra serifada');
      if (b.type === 'cg-mark' && kw) add(kw.t, 'cg-pen', 0.4, 'marcador');
      if (b.type === 'cg-number') {
        const target = rollTarget(b);
        const n = Math.min(16, target);
        for (let k2 = 1; k2 <= n; k2 += 1) { const j = Math.round((k2 * target) / n); add(b.start + 0.1 + rollDur(b) * (1 - (1 - j / target) ** (1 / 3)), 'rl-tick', 0.3, 'contagem'); }
        add(b.start + 0.1 + rollDur(b), 'cg-ding', 0.5, 'número');
      }
    } else if (style === 'vox') {
      // papel deslizando na troca, carimbo na etiqueta, lápis no círculo e na seta, ar no radar
      if (i) add(b.start, 'swoosh', 0.3, 'papel deslizando');
      if (kw && b.type !== 'vx-focus') add(kw.t + (b.type === 'vx-stamp' ? 0 : 0.3), 'thud', 0.42, 'carimbo');
      if (b.type === 'vx-circle' || b.type === 'vx-focus') add((kw ? kw.t : b.start) + 0.05, 'cg-pen', 0.38, 'traço à mão');
      if (b.type === 'vx-rings') add((kw ? kw.t : b.start) - 0.1, 'mi-air', 0.35, 'radar');
      if (b.type === 'vx-doc') add(b.start + 0.05, 'swipe', 0.3, 'documento colado');
    } else if (style === 'reel') {
      // clarão de luz na entrada (passagem) e batida na palavra grande
      add(b.start, 'cn-whoosh', 0.45, 'clarão de entrada');
      if (kw && kw.t - b.start > 0.25) add(kw.t, b.type === 're-number' ? 'bk-hit' : 'pr-hit', 0.4, 'palavra grande');
    } else if (style === 'premium') {
      premiumSfx(b, i, add);
    } else if (style === 'monocromo') {
      // ar na troca, varrida do holofote, número no lugar, clique da seleção, painéis, impacto
      if (i) add(b.start, 'pr-air', 0.4, 'troca');
      if (b.type === 'mo-spot') add(b.start + 0.15, 'cn-whoosh', 0.45, 'holofote');
      if (b.type === 'mo-number') { add(b.start + 0.15, 'cn-impact', 0.45, 'número'); add(b.start + 0.8, 'cg-ding', 0.4, 'número no lugar'); }
      if (b.type === 'mo-select' && kw) add(kw.t, 'cg-click', 0.5, 'seleção');
      if (b.type === 'mo-panels') for (let j = 0; j < 3; j += 1) add(b.start + 0.15 + j * 0.12, 'bk-slice', 0.3, 'painel');
      if (b.type === 'mo-pair') add(b.start + 0.1, 'cg-pop', 0.45, 'objeto');
      if (b.type === 'mo-burst') add(b.start, 'bk-hit', 0.55, 'impacto');
    } else if (style === 'neon') {
      // brilho e tiques de vidro: ar na troca, pop do ícone, tique em cada item da lista, contagem
      if (i) add(b.start, 'mi-air', 0.35, 'troca');
      if (b.type === 'ne-icon' || b.type === 'ne-orbit') add(b.start + 0.05, 'mi-pop', 0.45, 'ícone');
      if (b.type === 'ne-orb' && kw) add(kw.t, 'mi-shine', 0.45, 'palavra');
      if (b.type === 'ne-list') (b.data.keys || []).slice(0, 4).forEach((kk, j) => {
        const w = (b.words || []).find((x) => low(x.w) === low(kk));
        add(w ? w.t - 0.05 : b.start + 0.2 + j * 0.4, 'mi-tick', 0.35, 'item');
      });
      if (b.type === 'ne-chart') {
        add(b.start + 0.2, 'mi-rise', 0.4, 'gráfico');
        if (firstNum(b.data.text)) add(b.start + 1.3, phraseMood(b.data.text) === 'neg' ? 'thud' : 'mi-ding', 0.45, 'valor');
      }
    } else if (style === 'fantasma') {
      if (i) add(b.start, b.type === 'fa-dark' ? 'whoosh' : 'pr-air', 0.4, 'troca');
      if (kw && kw.t - b.start > 0.2) add(kw.t, 'pr-hit', 0.35, 'palavra');
      if (b.type === 'fa-object') add(b.start + 0.1, 'swoosh', 0.35, 'objeto');
    } else if (style === 'retro') {
      if (i) add(b.start, 'swoosh', 0.4, 'papel');
      add(b.start + 0.12, 'cg-pen', 0.35, 'rabisco');
      if (kw) add(kw.t, 'thud', 0.45, 'letreiro');
    } else if (style === 'azul') {
      // destaque azul: tique ao surgir a palavra-chave, traço do sublinhado, sino no selo, sinal final
      if (b.type === 'az-hero' && kw) { add(kw.t, 'az-pop', 0.5, 'destaque'); add(kw.t + 0.12, 'az-stroke', 0.35, 'sublinhado'); }
      if (b.type === 'az-badge') add(b.start + 0.05, 'az-ding', 0.5, 'número');
      if (b.type === 'az-end') add(b.start + 0.05, 'az-end', 0.5, 'final');
    } else if (style === 'rolagem') {
      // odômetro: um tique mecânico a cada passo do número
      // um tique por passo do contador (até 24), mais rápido no começo e freando no fim
      if (b.type === 'rl-grid') {
        const target = rollTarget(b);
        const n = Math.min(24, target);
        for (let k = 1; k <= n; k += 1) {
          const j = Math.round((k * target) / n);
          add(b.start + 0.1 + rollDur(b) * (1 - (1 - j / target) ** (1 / 3)), 'rl-tick', 0.35, 'rolagem');
        }
      }
    } else {
      if (i) add(b.start, 'pr-air', 0.45, 'troca');
      if (b.type === 'c-strike' && kw) add(kw.t + 0.25, 'swipe', 0.45, 'risco');
      if (b.type === 'c-strip') add(b.start + 0.05, 'swoosh', 0.45, 'tarja');
      if (b.type === 'c-bars') add(b.start, 'glitch', 0.4, 'barras de TV');
      if (b.type === 'c-big') add(b.start, 'riser', 0.4, 'letreiro');
      if (kw && b.type !== 'c-bars' && kw.t - b.start > 0.2) add(kw.t, 'pr-hit', 0.4, 'palavra');
    }
  });
  return out;
}

// ─────────────────────────────── desenho comum ───────────────────────────────
let FOCUS = 0; // desfoque da troca de frase, somado ao de cada elemento
function setFilter(ctx, blur = 0, extra = '') {
  const b = FOCUS + blur;
  const f = [b > 0.05 ? `blur(${b.toFixed(2)}px)` : '', extra].filter(Boolean).join(' ');
  ctx.filter = f || 'none';
}

/** Palavras da batida com o instante (relativo) em que cada uma é falada. */
function beatWords(b) {
  const span = Math.max(0.6, (b.end - b.start) * 0.7);
  const ws = (b.words || []).length
    ? b.words.map((w) => ({ text: String(w.w), at: Math.max(0, Number(w.t) - b.start) }))
    : String(b.data.text || '').split(' ').filter(Boolean).map((text, i, all) => ({ text, at: (i / Math.max(1, all.length)) * span }));
  return ws;
}
function splitAtKey(b) {
  const ws = beatWords(b);
  const i = ws.findIndex((w) => low(w.text) === low(b.data.keyword));
  return i < 0 ? [ws.slice(0, -1), ws.slice(-1), []] : [ws.slice(0, i), [ws[i]], ws.slice(i + 1)];
}

function measure(ctx, text, size, font, ls = 0) {
  ctx.font = `${size}px "${font}"`;
  ctx.letterSpacing = `${ls * size}px`;
  const w = ctx.measureText(text).width;
  ctx.letterSpacing = '0px';
  return w;
}

/**
 * Uma linha de palavras centrada em (x, y), cada palavra entrando no instante falado
 * (desfoque + subida). Encolhe para caber em maxW. → { w, size }
 */
function line(ctx, items, lt, { x, y, size, font, color, maxW = 960, ls = -0.02, align = 'center', blurIn = 12, rise = 16, glow = null, rgb = false, alpha = 1, slide = 0 }) {
  if (!items.length) return { w: 0, size };
  const text = items.map((it) => it.text).join(' ');
  let s = size;
  const w0 = measure(ctx, text, s, font, ls);
  if (w0 > maxW) s = size * (maxW / w0);
  const space = measure(ctx, ' ', s, font, 0);
  const ws = items.map((it) => measure(ctx, it.text, s, font, ls));
  const total = ws.reduce((a, v) => a + v, 0) + space * (items.length - 1);
  let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  items.forEach((it, i) => {
    const e = outCubic(prog(lt, it.at - 0.04, 0.35));
    if (e > 0) {
      ctx.save();
      ctx.globalAlpha *= e * alpha;
      ctx.font = `${s}px "${font}"`;
      ctx.letterSpacing = `${ls * s}px`;
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      const px = cx + (1 - e) * slide;
      const py = y + (1 - e) * rise;
      setFilter(ctx, (1 - e) * blurIn);
      if (glow) { ctx.shadowColor = glow; ctx.shadowBlur = 30; }
      if (rgb) {
        // separação RGB (aberração cromática) nos letreiros
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'rgba(255,40,40,0.55)';
        ctx.fillText(it.text, px - 4, py);
        ctx.fillStyle = 'rgba(40,200,255,0.55)';
        ctx.fillText(it.text, px + 4, py);
        ctx.globalCompositeOperation = 'source-over';
      }
      ctx.fillStyle = typeof color === 'function' ? color(it, i) : color;
      ctx.fillText(it.text, px, py);
      ctx.restore();
    }
    cx += ws[i] + space;
  });
  return { w: total, size: s };
}

function objectImg(ctx, env, id, x, y, size, { alpha = 1, rot = 0, blur = 0, filter = '', shadow = 'rgba(0,0,0,0.3)' } = {}) {
  const img = id ? env.image?.(id) : null;
  if (!img || size <= 0 || alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  ctx.rotate(rot);
  setFilter(ctx, blur, filter);
  if (shadow) { ctx.shadowColor = shadow; ctx.shadowBlur = 50; ctx.shadowOffsetY = 34; }
  ctx.drawImage(img, -size / 2, -size / 2, size, size);
  ctx.restore();
}
const GRAY = 'grayscale(1) contrast(1.15) brightness(1.3)';
const STATUE = 'grayscale(1) contrast(1.6) brightness(0.62)';

/** Estrela de 4 pontas com lados curvos (côncavos). */
function starPath(ctx, x, y, s, rot = 0, pinch = 0.12, stretch = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(1, stretch);
  ctx.beginPath();
  ctx.moveTo(0, -s);
  ctx.quadraticCurveTo(s * pinch, -s * pinch, s, 0);
  ctx.quadraticCurveTo(s * pinch, s * pinch, 0, s);
  ctx.quadraticCurveTo(-s * pinch, s * pinch, -s, 0);
  ctx.quadraticCurveTo(-s * pinch, -s * pinch, 0, -s);
  ctx.closePath();
  ctx.restore();
}

function barcode(ctx, x, y, w, h, alpha = 1) {
  if (alpha <= 0) return;
  const bars = [3, 1, 2, 1, 4, 1, 1, 3, 2, 1, 1, 2, 3, 1, 2, 4, 1, 1, 2, 1, 3, 1, 2, 2, 1, 3, 1, 1, 2, 1, 2, 1, 3, 1];
  const total = bars.reduce((a, v) => a + v, 0) * 1.5;
  const u = w / total;
  ctx.save();
  ctx.globalAlpha *= alpha;
  setFilter(ctx, 0.6);
  ctx.fillStyle = '#111';
  let cx = x;
  bars.forEach((v, i) => { if (i % 2 === 0) ctx.fillRect(cx, y, v * u, h); cx += v * u * 1.5; });
  ctx.restore();
}

/**
 * Desenha a cena de um destes estilos no tempo t.
 * Troca de frase: desfoque de foco (sai desfocando, a próxima entra focando).
 */
export function drawStyle(ctx, scene, t, env) {
  const { W, H } = env;
  const k = Math.max(W / BW, H / BH);
  const beats = scene.beats;
  const bi = Math.max(0, beats.findLastIndex ? beats.findLastIndex((b) => t >= b.start) : beats.map((b) => t >= b.start).lastIndexOf(true));
  const beat = beats[bi] || beats[0];
  const lt = t - beat.start;
  const toEnd = beat.end - t;
  const style = scene.style;
  const fIn = 1 - outCubic(prog(lt, 0, style === 'bordo' ? 0.18 : 0.32));
  const fOut = bi < beats.length - 1 ? clamp(1 - toEnd / 0.22) : 0;
  FOCUS = (style === 'bordo' ? 10 : 18) * Math.max(fIn, fOut);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.filter = 'none';
  ctx.globalAlpha = 1;
  ctx.fillStyle = DARK_BEATS.has(beat.type) ? '#000' : '#FFF';
  ctx.fillRect(0, 0, W, H);
  // empurrão lento da câmera em cada frase
  const cam = CAM_STYLES.has(style) ? camFor(CN_CAM[beat.type] || 'drift', lt, beat.end - beat.start) : null;
  if (cam) FOCUS += cam.blur;
  const push = cam ? cam.s : lerp(1, style === 'cinema-escuro' ? 1.06 : 1.035, clamp(lt / Math.max(0.5, beat.end - beat.start)));
  ctx.translate(W / 2 + (cam ? cam.tx * k : 0), H / 2 + (cam ? cam.ty * k : 0));
  if (cam && cam.rot) ctx.rotate(cam.rot);
  ctx.scale(k * push, k * push);
  ctx.translate(-BW / 2, -BH / 2);
  const draw = DRAW[style]?.[beat.type];
  if (draw) draw(ctx, beat, lt, env, bi);
  ctx.restore();
  FOCUS = 0;
}

// ─────────────────────────────── editorial (P&B) ───────────────────────────────
const ED = { bg: '#ECEBE7', ink: '#1E1E1E', grey: '#8B8B8B', soft: '#3A3A3A' };

function edBg(ctx, lt, idx, dark = false) {
  if (dark) {
    ctx.fillStyle = '#111';
    ctx.fillRect(-200, -200, BW + 400, BH + 400);
    const g = ctx.createRadialGradient(540, 960, 0, 540, 960, 1000);
    g.addColorStop(0, 'rgba(70,70,70,0.6)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-200, -200, BW + 400, BH + 400);
    return;
  }
  ctx.fillStyle = ED.bg;
  ctx.fillRect(-200, -200, BW + 400, BH + 400);
  const g = ctx.createRadialGradient(540, 900, 250, 540, 960, 1250);
  g.addColorStop(0, 'rgba(255,255,255,0.75)');
  g.addColorStop(0.55, 'rgba(255,255,255,0)');
  g.addColorStop(1, 'rgba(70,70,70,0.6)');
  ctx.fillStyle = g;
  ctx.fillRect(-200, -200, BW + 400, BH + 400);
  // grid lines (reference: light gray grid visible across the full frame)
  ctx.save();
  setFilter(ctx);
  ctx.strokeStyle = 'rgba(0,0,0,0.065)';
  ctx.lineWidth = 1;
  const gs = 80;
  for (let x = gs; x < BW; x += gs) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, BH); ctx.stroke(); }
  for (let y = gs; y < BH; y += gs) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(BW, y); ctx.stroke(); }
  // dashed crosshair lines through center
  ctx.strokeStyle = 'rgba(0,0,0,0.09)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([10, 8]);
  ctx.beginPath(); ctx.moveTo(540, 200); ctx.lineTo(540, BH - 200); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(100, 960); ctx.lineTo(BW - 100, 960); ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
  // abstract dark star shapes in corners (reference: solid black asterisk shapes)
  chromeStar(ctx, 30, 40, 230, 0.35 + lt * 0.08 + idx * 0.2);
  chromeStar(ctx, 1070, 1890, 260, -0.2 - lt * 0.06 - idx * 0.15);
  chromeStar(ctx, 1040, 120, 140, 0.6 + lt * 0.05 + idx * 0.3);
  chromeStar(ctx, 60, 1820, 160, -0.5 - lt * 0.04 - idx * 0.25);
}

function chromeStar(ctx, x, y, s, rot) {
  ctx.save();
  setFilter(ctx);
  ctx.shadowColor = 'rgba(0,0,0,0.18)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = '#1A1A1A';
  starPath(ctx, x, y, s, rot, 0.10);
  ctx.fill();
  starPath(ctx, x, y, s * 0.55, rot + 0.78, 0.08);
  ctx.fill();
  ctx.restore();
}

/** Bloco "frase pequena em cima + palavra grande" (Montserrat), centrado em y. */
function edBlock(ctx, small, big, lt, y, { bigColor = ED.ink, bigSize = 118, smallSize = 50 } = {}) {
  if (small.length) line(ctx, small, lt, { x: 540, y: y - bigSize * 0.78, size: smallSize, font: FM7, color: ED.soft, maxW: 900, ls: -0.01 });
  if (big.length) line(ctx, big, lt, { x: 540, y, size: bigSize, font: FM8, color: bigColor, maxW: 960, ls: -0.025, blurIn: 18 });
}

function pushpin(ctx, x, y, e) {
  if (e <= 0) return;
  ctx.save();
  ctx.translate(x, y - (1 - e) * 220);
  ctx.globalAlpha *= clamp(e * 2);
  setFilter(ctx);
  ctx.rotate(0.12);
  ctx.strokeStyle = '#9A9A9A';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 50);
  ctx.stroke();
  ctx.shadowColor = 'rgba(0,0,0,0.3)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 8;
  const g = ctx.createLinearGradient(-26, -70, 26, 0);
  g.addColorStop(0, '#6FA2FF');
  g.addColorStop(1, '#1D4FD8');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(0, -8, 30, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(-13, -60, 26, 52);
  ctx.beginPath();
  ctx.ellipse(0, -62, 24, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Dashed selection box around text (Photoshop marquee style, as in Klickpin references). */
function edSelectBox(ctx, x, y, w, h, lt, alpha = 1) {
  if (alpha <= 0) return;
  ctx.save();
  setFilter(ctx);
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = '#1A1A1A';
  ctx.lineWidth = 2.5;
  const dash = lt * 60;
  ctx.setLineDash([14, 10]);
  ctx.lineDashOffset = -dash;
  ctx.strokeRect(x - w / 2 - 30, y - h * 0.85, w + 60, h + 20);
  // corner handles (white squares with dark border)
  ctx.setLineDash([]);
  const hs = 10;
  for (const [cx, cy] of [[x - w / 2 - 30, y - h * 0.85], [x + w / 2 + 30, y - h * 0.85], [x - w / 2 - 30, y - h * 0.85 + h + 20], [x + w / 2 + 30, y - h * 0.85 + h + 20]]) {
    ctx.fillStyle = '#FFF';
    ctx.fillRect(cx - hs, cy - hs, hs * 2, hs * 2);
    ctx.strokeStyle = '#1A1A1A';
    ctx.lineWidth = 2;
    ctx.strokeRect(cx - hs, cy - hs, hs * 2, hs * 2);
  }
  ctx.restore();
}

/** Cursor pointer near text (reference: small arrow cursor on selection). */
function edCursor(ctx, x, y, lt, alpha = 1) {
  if (alpha <= 0) return;
  ctx.save();
  setFilter(ctx);
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.shadowColor = 'rgba(0,0,0,0.25)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = '#1A1A1A';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 52);
  ctx.lineTo(14, 40);
  ctx.lineTo(24, 62);
  ctx.lineTo(34, 56);
  ctx.lineTo(24, 36);
  ctx.lineTo(40, 36);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(4, 6);
  ctx.lineTo(4, 44);
  ctx.lineTo(14, 35);
  ctx.lineTo(22, 53);
  ctx.lineTo(28, 50);
  ctx.lineTo(20, 34);
  ctx.lineTo(34, 34);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

const ED_DRAW = {
  // frase em cima, objeto P&B no meio, o fim da frase embaixo em cinza
  'e-split'(ctx, b, lt, env, idx) {
    edBg(ctx, lt, idx);
    const [pre, key, post] = splitAtKey(b);
    const e = outCubic(prog(lt, 0.05, 0.6));
    objectImg(ctx, env, b.data.element, 540, 1010 - (1 - e) * 60, 640, { alpha: e, filter: GRAY });
    edBlock(ctx, pre, key, lt, 640);
    if (post.length) edBlock(ctx, post.slice(0, -1), post.slice(-1), lt, 1400, { bigColor: ED.grey });
    const ka = key[0]?.at ?? 0.2;
    const sa = outCubic(prog(lt, ka + 0.1, 0.35));
    edSelectBox(ctx, 540, 640, 700, 150, lt, sa * 0.55);
  },
  // frase em cima e o objeto grande embaixo, saindo de uma névoa
  'e-head'(ctx, b, lt, env, idx) {
    edBg(ctx, lt, idx);
    const [pre, key, post] = splitAtKey(b);
    const e = outCubic(prog(lt, 0, 0.7));
    objectImg(ctx, env, b.data.element, 540, 1130 + (1 - e) * 80, 780, { alpha: e, filter: GRAY });
    // névoa na base do objeto
    const g = ctx.createRadialGradient(540, 1460, 30, 540, 1460, 460);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.save();
    ctx.globalAlpha = e;
    ctx.fillStyle = g;
    ctx.fillRect(0, 1000, BW, 900);
    ctx.restore();
    edBlock(ctx, pre, key.concat(post), lt, 600, { bigColor: ED.grey });
    const ka2 = key[0]?.at ?? 0.2;
    const ce = outCubic(prog(lt, ka2 + 0.25, 0.35));
    edCursor(ctx, lerp(BW + 60, 540 + 380, ce), lerp(BH * 0.5, 600 + 50, ce), lt, ce * 0.8);
  },
  // lista com estrelinhas: cada item entra quando é falado; o objeto embaixo
  'e-list'(ctx, b, lt, env, idx) {
    edBg(ctx, lt, idx);
    const ws = beatWords(b);
    const items = (b.data.keys || []).slice(0, 4).map((kk, i) => ({ text: kk, at: ws.find((w) => low(w.text) === low(kk))?.at ?? 0.2 + i * 0.3 }));
    items.forEach((it, i) => {
      const e = outCubic(prog(lt, it.at - 0.04, 0.3));
      if (e <= 0) return;
      const y = 560 + i * 92;
      ctx.save();
      ctx.globalAlpha = e;
      ctx.fillStyle = ED.ink;
      setFilter(ctx, (1 - e) * 8);
      starPath(ctx, 300, y - 18, 20, 0.6, 0.1);
      ctx.fill();
      ctx.restore();
      line(ctx, [{ ...it, at: it.at }], lt, { x: 345, y, size: 54, font: FM7, color: ED.ink, align: 'left', maxW: 620 });
    });
    objectImg(ctx, env, b.data.element, 540, 1290, 640, { alpha: outCubic(prog(lt, 0.1, 0.5)), filter: GRAY });
  },
  // alfinete azul cai sobre a palavra; o resto da frase embaixo, em cinza
  'e-pin'(ctx, b, lt, env, idx) {
    edBg(ctx, lt, idx);
    const [pre, key, post] = splitAtKey(b);
    const ka = key[0]?.at ?? 0.2;
    if (b.data.element) objectImg(ctx, env, b.data.element, 540, 1300, 560, { alpha: outCubic(prog(lt, 0.15, 0.5)), filter: GRAY, blur: 2 });
    pushpin(ctx, 540, 770, outBack(prog(lt, ka + 0.05, 0.4)));
    if (pre.length) line(ctx, pre, lt, { x: 540, y: 700, size: 46, font: FM7, color: ED.soft, maxW: 860 });
    line(ctx, key, lt, { x: 540, y: 900, size: 124, font: FM8, color: ED.ink, maxW: 960, ls: -0.025, blurIn: 18 });
    if (post.length) line(ctx, post, lt, { x: 540, y: 975, size: 46, font: FM7, color: ED.grey, maxW: 860 });
    const sa = outCubic(prog(lt, ka + 0.2, 0.35));
    edSelectBox(ctx, 540, 900, 660, 150, lt, sa * 0.5);
  },
  // uma palavra enorme; as pequenas espalhadas em cima + dashed selection box + cursor
  'e-word'(ctx, b, lt, env, idx) {
    edBg(ctx, lt, idx);
    const [pre, key, post] = splitAtKey(b);
    const small = pre.concat(post);
    small.forEach((it, i) => {
      const x = small.length === 1 ? 540 : lerp(250, 830, i / (small.length - 1));
      line(ctx, [it], lt, { x, y: 880, size: 34, font: FM7, color: ED.soft, maxW: 300 });
    });
    line(ctx, key, lt, { x: 540, y: 1010, size: 190, font: FM8, color: ED.ink, maxW: 980, ls: -0.03, blurIn: 22 });
    const ka = key[0]?.at ?? 0.2;
    const sa = outCubic(prog(lt, ka + 0.15, 0.4));
    edSelectBox(ctx, 540, 1010, 800, 220, lt, sa * 0.7);
    const ca = outCubic(prog(lt, ka + 0.3, 0.35));
    edCursor(ctx, lerp(BW + 60, 540 + 420, ca), lerp(BH * 0.7, 1010 + 80, ca), lt, ca);
  },
  // fechamento no preto: a palavra em branco e o resto da frase embaixo
  'e-end'(ctx, b, lt, env, idx) {
    edBg(ctx, lt, idx, true);
    const [pre, key, post] = splitAtKey(b);
    if (pre.length) line(ctx, pre, lt, { x: 540, y: 860, size: 46, font: FM7, color: '#CFCFCF', maxW: 860 });
    line(ctx, key, lt, { x: 540, y: 1000, size: 140, font: FM8, color: '#FFFFFF', maxW: 960, ls: 0.01, blurIn: 18 });
    if (post.length) line(ctx, post, lt, { x: 540, y: 1080, size: 42, font: FM7, color: '#BDBDBD', maxW: 860 });
  },
};

// ─────────────────────────────── bordô (itálico) ───────────────────────────────
const BO = { maroon: '#A23E3E', ink: '#151515' };

function boBg(ctx, lt, idx, dark = false) {
  if (dark) {
    klickBg(ctx, null, lt, idx, { halftoneColor: '#C06060', accent: '#A23E3E', dark: true });
    return;
  }
  klickBg(ctx, '#F5F0EE', lt, idx, { halftoneColor: '#D4727A', accent: '#A23E3E' });
  const slide = 1 - outCubic(prog(lt, 0, 0.6));
  ctx.save();
  setFilter(ctx);
  ctx.fillStyle = '#1A1A1A';
  starPath(ctx, 60 + slide * 140, 120 - slide * 140, 180, 0.5 + lt * 0.05, 0.05, 1.7);
  ctx.fill();
  starPath(ctx, 1020 - slide * 140, 1820 + slide * 140, 200, -0.6 - lt * 0.04, 0.05, 1.7);
  ctx.fill();
  ctx.restore();
}

/**
 * Frase pequena digitada letra a letra (Poppins itálico): a letra nova aparece no alto,
 * menor, e desce para o lugar — como na referência ("A bra^n").
 */
function typed(ctx, items, lt, { x, y, size = 44, color = BO.ink, maxW = 940 }) {
  if (!items.length) return;
  const text = items.map((it) => it.text).join(' ');
  let s = size;
  const w0 = measure(ctx, text, s, FPI, 0);
  if (w0 > maxW) s = size * (maxW / w0);
  ctx.save();
  ctx.font = `${s}px "${FPI}"`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  const total = ctx.measureText(text).width;
  let cx = x - total / 2;
  items.forEach((it, wi) => {
    const next = items[wi + 1]?.at ?? it.at + 0.45;
    const per = clamp((next - it.at) / Math.max(1, it.text.length + 1), 0.025, 0.07);
    const chars = [...(wi ? ` ${it.text}` : it.text)];
    chars.forEach((ch, j) => {
      const at = it.at + Math.max(0, j - (wi ? 1 : 0)) * per;
      const e = outCubic(prog(lt, at, 0.14));
      const cw = ctx.measureText(ch).width;
      if (e > 0 && ch !== ' ') {
        ctx.save();
        ctx.globalAlpha *= e;
        setFilter(ctx);
        ctx.fillStyle = color;
        ctx.translate(cx, y - (1 - e) * s * 0.42);
        const sc = lerp(0.7, 1, e);
        ctx.scale(sc, sc);
        ctx.fillText(ch, 0, 0);
        ctx.restore();
      }
      cx += cw;
    });
  });
  ctx.restore();
}

/** Palavras grandes em itálico grosso bordô, empilhadas; letras entram uma a uma. */
function stack(ctx, items, lt, { x, y, size = 170, color = BO.maroon, maxW = 900, maxChars = 13 }) {
  if (!items.length) return;
  const lines = [];
  let cur = [];
  for (const it of items) {
    const t = cur.map((c) => c.text).concat(it.text).join(' ');
    if (cur.length && t.length > maxChars) { lines.push(cur); cur = []; }
    cur.push(it);
  }
  if (cur.length) lines.push(cur);
  const widest = Math.max(...lines.map((ln) => measure(ctx, ln.map((c) => c.text).join(' '), size, FPB, -0.045)));
  const s = widest > maxW ? size * (maxW / widest) : size;
  const lh = s * 0.84;
  const top = y - ((lines.length - 1) * lh) / 2;
  const shifts = [-40, 30, -10, 40];
  lines.forEach((ln, li) => {
    const text = ln.map((c) => c.text).join(' ');
    const w = measure(ctx, text, s, FPB, -0.045);
    let cx = x - w / 2 + shifts[li % shifts.length];
    const by = top + li * lh;
    ctx.save();
    ctx.font = `${s}px "${FPB}"`;
    ctx.letterSpacing = `${-0.045 * s}px`;
    ctx.textBaseline = 'alphabetic';
    ln.forEach((it, wi) => {
      const chars = [...(wi ? ` ${it.text}` : it.text)];
      chars.forEach((ch, j) => {
        const at = it.at + Math.max(0, j - (wi ? 1 : 0)) * 0.035;
        const e = outCubic(prog(lt, at - 0.03, 0.3));
        const cw = ctx.measureText(ch).width;
        if (e > 0 && ch !== ' ') {
          ctx.save();
          ctx.globalAlpha *= e;
          setFilter(ctx, (1 - e) * 10);
          ctx.fillStyle = color;
          ctx.fillText(ch, cx + (1 - e) * 14, by);
          ctx.restore();
        }
        cx += cw;
      });
    });
    ctx.restore();
  });
}

/** Divide a frase: o começo pequeno (digitado) e o resto grande. */
function boSplit(b) {
  const ws = beatWords(b);
  if (ws.length <= 2) return [ws.slice(0, 1), ws.slice(1)];
  const k = ws.findIndex((w) => low(w.text) === low(b.data.keyword));
  const cut = clamp(Math.min(k < 1 ? Math.ceil(ws.length * 0.45) : k, Math.ceil(ws.length * 0.6)), 1, ws.length - 1);
  return [ws.slice(0, cut), ws.slice(cut)];
}

const BO_DRAW = {
  // frase digitada em cima, as palavras grandes empilhadas por cima do objeto
  'b-stack'(ctx, b, lt, env, idx) {
    boBg(ctx, lt, idx);
    const [small, big] = boSplit(b);
    objectImg(ctx, env, b.data.element, 600, 1180, 760, { alpha: outCubic(prog(lt, 0, 0.5)), filter: STATUE, shadow: 'rgba(0,0,0,0.35)' });
    typed(ctx, small, lt, { x: 540, y: 420 });
    stack(ctx, big, lt, { x: 520, y: 640 });
  },
  // frase digitada e o objeto no centro, com o código de barras embaixo
  'b-object'(ctx, b, lt, env, idx) {
    boBg(ctx, lt, idx);
    const e = outBack(prog(lt, 0.05, 0.5));
    objectImg(ctx, env, b.data.element, 560, 980, 680 * clamp(e, 0, 1.2), { filter: STATUE, shadow: 'rgba(0,0,0,0.4)' });
    typed(ctx, beatWords(b), lt, { x: 540, y: 420 });
    barcode(ctx, 380, 1640, 320, 80, outCubic(prog(lt, 0.2, 0.4)));
  },
  // frase pequena, as grandes e o fim da frase pequeno embaixo; objeto na base
  'b-under'(ctx, b, lt, env, idx) {
    boBg(ctx, lt, idx);
    const [pre, key, post] = splitAtKey(b);
    objectImg(ctx, env, b.data.element, 540, 1460, 640, { alpha: outCubic(prog(lt, 0, 0.5)), filter: STATUE });
    typed(ctx, pre.length ? pre : key, lt, { x: 540, y: 600 });
    const big = pre.length ? key.concat(post.slice(0, 2)) : post.slice(0, 2);
    stack(ctx, big, lt, { x: 540, y: 820 });
    const rest = pre.length ? post.slice(2) : post.slice(2);
    if (rest.length) typed(ctx, rest, lt, { x: 480, y: 1060, size: 40 });
  },
  // no preto: frase pequena branca e o destaque bordô, com as manchas desfocadas
  'b-dark'(ctx, b, lt, env, idx) {
    boBg(ctx, lt, idx, true);
    const [small, big] = boSplit(b);
    typed(ctx, small, lt, { x: 540, y: 950, size: 46, color: '#FFFFFF' });
    stack(ctx, big, lt, { x: 540, y: 1040, size: 70, color: '#C04848', maxChars: 30 });
  },
};

// ─────────────────────────────── cinema (escuro) ───────────────────────────────
const CI = { white: '#F2F2F2', red: '#D3201F', blue: '#1E5BC8', grey: '#9A9A9A' };

function ciBg(ctx, { light = false, glow = 0.5 } = {}) {
  ctx.save();
  setFilter(ctx);
  if (light) {
    klickBg(ctx, '#EDEDEE', 0, 0, { halftoneColor: '#8888AA', accent: '#4455AA' });
  } else {
    ctx.fillStyle = '#070707';
    ctx.fillRect(-200, -200, BW + 400, BH + 400);
    const g = ctx.createRadialGradient(540, 980, 0, 540, 980, 1050);
    g.addColorStop(0, `rgba(60,60,64,${glow})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-200, -200, BW + 400, BH + 400);
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 1;
    const gs = 90;
    for (let x = gs; x < BW; x += gs) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, BH); ctx.stroke(); }
    for (let y = gs; y < BH; y += gs) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(BW, y); ctx.stroke(); }
  }
  ctx.restore();
}

/** Letreiro gigante só no contorno, passando devagar ao fundo. */
function outlineText(ctx, text, lt, y, { color = 'rgba(255,255,255,0.09)', size = 360 } = {}) {
  if (!text) return;
  ctx.save();
  setFilter(ctx, 1);
  ctx.font = `${size}px "${FI9}"`;
  ctx.letterSpacing = `${-0.04 * size}px`;
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.textBaseline = 'alphabetic';
  ctx.strokeText(String(text).toLowerCase(), 40 - lt * 60, y);
  ctx.restore();
}

/** Brasas subindo (pontos laranja com brilho, posições fixas por índice). */
function embers(ctx, lt, n = 70) {
  ctx.save();
  for (let i = 0; i < n; i += 1) {
    const sp = 80 + rnd(i) * 160;
    const y = ((rnd(i + 7) * 2200 - lt * sp) % 2200 + 2200) % 2200 - 140;
    const x = rnd(i + 3) * BW + Math.sin(lt * 1.5 + i) * 18;
    const r = 1.5 + rnd(i + 11) * 3.5;
    const fl = 0.45 + 0.55 * Math.abs(Math.sin(lt * 6 + i * 1.7));
    ctx.globalAlpha = fl * (0.5 + rnd(i + 5) * 0.5);
    setFilter(ctx, rnd(i + 13) > 0.6 ? 2.5 : 0);
    ctx.shadowColor = '#FF7A1A';
    ctx.shadowBlur = 14;
    ctx.fillStyle = rnd(i + 17) > 0.5 ? '#FF8A2A' : '#FFC062';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Objetos flutuando fora de foco em profundidades diferentes. */
function floaters(ctx, env, ids, lt) {
  const spots = [[150, 330, 220, 7], [880, 560, 170, 9], [180, 1450, 260, 11], [900, 1300, 150, 6], [560, 240, 120, 12]];
  spots.forEach(([x, y, s, bl], i) => {
    const id = ids[i % ids.length];
    objectImg(ctx, env, id, x + Math.sin(lt * 0.8 + i) * 16, y + Math.cos(lt * 0.7 + i) * 20, s, { alpha: 0.55, blur: bl, shadow: null, rot: Math.sin(lt * 0.5 + i) * 0.1 });
  });
}

/** Barras de TV (SMPTE) com um leve tremido. */
function tvBars(ctx, lt) {
  const top = ['#C0C0C0', '#C0C000', '#00C0C0', '#00C000', '#C000C0', '#C00000', '#0000C0'];
  const mid = ['#0000C0', '#131313', '#C000C0', '#131313', '#00C0C0', '#131313', '#C0C0C0'];
  const jit = Math.sin(lt * 40) > 0.92 ? 10 : 0;
  ctx.save();
  setFilter(ctx);
  const w = BW / 7;
  top.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(i * w + jit, -100, w + 1, 1300); });
  mid.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(i * w + jit, 1200, w + 1, 160); });
  const g = ctx.createLinearGradient(0, 0, BW, 0);
  g.addColorStop(0, '#101010');
  g.addColorStop(1, '#E0E0E0');
  ctx.fillStyle = g;
  ctx.fillRect(0, 1360, BW, 700);
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = '#000';
  ctx.fillRect(-100, -100, BW + 200, BH + 200);
  ctx.restore();
}

/** Linhas que trocam de foco: a anterior fica desfocada e apagada acima da nova. */
function focusLines(ctx, ws, lt, y, { size = 78, color = CI.white, red = null }) {
  const groups = [];
  let cur = [];
  for (const w of ws) {
    if (cur.length && cur.map((c) => c.text).concat(w.text).join(' ').length > 16) { groups.push(cur); cur = []; }
    cur.push(w);
  }
  if (cur.length) groups.push(cur);
  const active = Math.max(0, groups.map((g) => lt >= g[0].at - 0.05).lastIndexOf(true));
  groups.forEach((g, gi) => {
    if (gi < active - 1 || gi > active) return;
    const old = gi < active;
    const f = old ? outCubic(prog(lt, groups[active][0].at - 0.05, 0.3)) : 0;
    ctx.save();
    const bl = f * 10;
    const prevF = FOCUS;
    FOCUS += bl;
    line(ctx, g, lt, { x: 540, y: y - f * size * 1.1, size: size * lerp(1, 0.85, f), font: FI7, color: (it) => (red && low(it.text) === low(red) ? CI.red : color), maxW: 940, ls: -0.035, alpha: lerp(1, 0.4, f) });
    FOCUS = prevF;
    ctx.restore();
  });
}

const CI_DRAW = {
  // escuro, objetos flutuando fora de foco, letreiro de contorno; frases trocando de foco
  'c-float'(ctx, b, lt, env) {
    ciBg(ctx);
    outlineText(ctx, b.data.keyword, lt, 1100);
    floaters(ctx, env, [b.data.element || 'brain', 'gear', 'bulb'], lt);
    if (b.data.element) objectImg(ctx, env, b.data.element, 540, 1080, 260, { alpha: outCubic(prog(lt, 0.1, 0.5)), shadow: null });
    focusLines(ctx, beatWords(b), lt, 960, {});
  },
  // fundo claro com vinheta: a palavra é riscada por uma linha azul
  'c-strike'(ctx, b, lt) {
    ciBg(ctx, { light: true });
    const [pre, key, post] = splitAtKey(b);
    const head = pre.concat(post);
    if (head.length) line(ctx, head, lt, { x: 540, y: 880, size: 52, font: FI7, color: '#111', maxW: 860, ls: -0.03 });
    const r = line(ctx, key, lt, { x: 540, y: 1010, size: 140, font: FI9, color: '#111', maxW: 900, ls: -0.04 });
    const ka = key[0]?.at ?? 0.2;
    const e = inOutCubic(prog(lt, ka + 0.3, 0.35));
    if (e > 0) {
      ctx.save();
      setFilter(ctx);
      ctx.strokeStyle = CI.blue;
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      const x0 = 540 - r.w / 2 - 40;
      ctx.moveTo(x0, 1010 - r.size * 0.3);
      ctx.lineTo(x0 + (r.w + 80) * e, 1010 - r.size * 0.3);
      ctx.stroke();
      ctx.restore();
    }
  },
  // preto com brasas: a frase no centro
  'c-embers'(ctx, b, lt) {
    ciBg(ctx, { glow: 0.25 });
    embers(ctx, lt);
    focusLines(ctx, beatWords(b), lt, 980, { size: 92 });
  },
  // objeto em destaque no centro e a frase em vermelho por cima dele
  'c-object'(ctx, b, lt, env) {
    ciBg(ctx, { glow: 0.7 });
    const e = outBack(prog(lt, 0, 0.5));
    // holofote atrás do objeto
    const g = ctx.createRadialGradient(540, 1000, 0, 540, 1000, 520);
    g.addColorStop(0, 'rgba(255,255,255,0.18)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 400, BW, 1200);
    objectImg(ctx, env, b.data.element, 540, 1040, 560 * clamp(e, 0, 1.2), { shadow: 'rgba(0,0,0,0.6)' });
    line(ctx, beatWords(b), lt, { x: 540, y: 1000, size: 80, font: FI9, color: (it) => (low(it.text) === low(b.data.keyword) ? CI.red : CI.white), maxW: 920, ls: -0.04, glow: 'rgba(0,0,0,0.8)' });
  },
  // tarja branca atravessando a tela, com a frase em preto
  'c-strip'(ctx, b, lt, env) {
    ciBg(ctx, { glow: 0.6 });
    if (b.data.element) objectImg(ctx, env, b.data.element, 540, 1060, 460, { alpha: 0.9, shadow: 'rgba(0,0,0,0.6)' });
    const e = inOutCubic(prog(lt, 0, 0.35));
    ctx.save();
    setFilter(ctx);
    ctx.fillStyle = '#F4F4F4';
    ctx.fillRect(0, 900, BW * e, 120);
    ctx.restore();
    if (e > 0.6) line(ctx, beatWords(b), lt, { x: 540, y: 982, size: 64, font: FI7, color: '#111', maxW: 960, ls: -0.03, blurIn: 6, rise: 6 });
  },
  // cartão branco com o objeto sobre fundo escuro texturizado (letreiro de contorno)
  'c-bars'(ctx, b, lt, env) {
    ciBg(ctx, { glow: 0.5 });
    outlineText(ctx, b.data.keyword, lt, 1150, { color: 'rgba(255,255,255,0.35)', size: 400 });
    const e = outBack(prog(lt, 0.05, 0.45));
    ctx.save();
    ctx.translate(540, 940 + (1 - clamp(e)) * 300);
    ctx.rotate(-0.04);
    ctx.scale(clamp(e, 0, 1.1), clamp(e, 0, 1.1));
    setFilter(ctx);
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 40;
    ctx.shadowOffsetY = 20;
    ctx.fillStyle = '#F7F7F5';
    ctx.fillRect(-230, -290, 460, 580);
    ctx.restore();
    if (e > 0.3) objectImg(ctx, env, b.data.element, 540, 940 + (1 - clamp(e)) * 300, 360 * clamp(e, 0, 1.1), { shadow: 'rgba(0,0,0,0.25)' });
    line(ctx, beatWords(b), lt, { x: 540, y: 1420, size: 66, font: FI7, color: CI.white, maxW: 940, ls: -0.03, glow: 'rgba(0,0,0,0.9)' });
  },
  // letreiro: palavra pequena, a chave em CAIXA ALTA com separação RGB e o fim grande embaixo
  'c-big'(ctx, b, lt, env) {
    ciBg(ctx, { glow: 0.8 });
    // destroços flutuando fora de foco
    ctx.save();
    for (let i = 0; i < 26; i += 1) {
      const x = rnd(i) * BW + Math.sin(lt + i) * 20;
      const y = rnd(i + 40) * BH - lt * (20 + rnd(i + 9) * 40);
      ctx.globalAlpha = 0.35;
      setFilter(ctx, 2 + rnd(i + 3) * 6);
      ctx.fillStyle = '#8C8C8C';
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rnd(i + 5) * 6 + lt * 0.5);
      ctx.fillRect(-10, -5, 20 + rnd(i + 2) * 30, 10);
      ctx.restore();
    }
    ctx.restore();
    if (b.data.element) objectImg(ctx, env, b.data.element, 540, 1120, 360, { alpha: outCubic(prog(lt, 0.1, 0.5)), shadow: 'rgba(0,0,0,0.7)' });
    const [pre, key, post] = splitAtKey(b);
    if (pre.length) line(ctx, pre, lt, { x: 80, y: 520, size: 70, font: FI7, color: '#D8D8D8', align: 'left', maxW: 800, ls: -0.04 });
    line(ctx, key.map((w) => ({ ...w, text: w.text.toUpperCase() })), lt, { x: 540, y: 640, size: 130, font: FI9, color: '#E6E6E6', maxW: 1000, ls: -0.05, rgb: true });
    if (post.length) line(ctx, post, lt, { x: 540, y: 1560, size: 150, font: FI7, color: '#CFCFCF', maxW: 960, ls: -0.045, rgb: true });
  },
};

// ─────────────────────────────── minimalista (cards e palavras) ───────────────────────────────
// Estilo das referências "limpas": palavra por palavra no ritmo da fala (~0,27 s), a palavra-chave
// dentro de uma pílula azul que estoura no instante em que é dita, cartão branco que sobe com
// leve inclinação, lista de opções, contador com barras e um fechamento com botão. Fundo navy com
// manchas suaves ou branco; colchetes finos nos cantos. Sons só nos pontos certos (ver styleSfx).
const MI = { navy: '#0A1B3D', navy2: '#050C1F', blue: '#2F6BFF', ink: '#0E1A33', line: '#E3E8F2', white: '#FFFFFF' };
const roundRectPath = (ctx, x, y, w, h, r) => { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); };

function miBg(ctx, dark, lt) {
  ctx.save();
  setFilter(ctx);
  if (dark) {
    const g = ctx.createLinearGradient(0, 0, 0, BH);
    g.addColorStop(0, MI.navy);
    g.addColorStop(1, MI.navy2);
    ctx.fillStyle = g;
    ctx.fillRect(-200, -200, BW + 400, BH + 400);
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 1;
    const gs = 90;
    for (let x = gs; x < BW; x += gs) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, BH); ctx.stroke(); }
    for (let y = gs; y < BH; y += gs) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(BW, y); ctx.stroke(); }
    halftone(ctx, 860, 340, 260, '#4477DD', 0.12, 5);
    halftone(ctx, 180, 1560, 300, '#4477DD', 0.08, 5);
  } else {
    ctx.fillStyle = '#F2F5FA';
    ctx.fillRect(-200, -200, BW + 400, BH + 400);
    const vg = ctx.createRadialGradient(540, 900, 200, 540, 960, 1200);
    vg.addColorStop(0, 'rgba(255,255,255,0.7)');
    vg.addColorStop(0.5, 'rgba(255,255,255,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.05)');
    ctx.fillStyle = vg;
    ctx.fillRect(-200, -200, BW + 400, BH + 400);
    ctx.strokeStyle = 'rgba(0,0,0,0.04)';
    ctx.lineWidth = 1;
    const gs = 80;
    for (let x = gs; x < BW; x += gs) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, BH); ctx.stroke(); }
    for (let y = gs; y < BH; y += gs) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(BW, y); ctx.stroke(); }
    diagBands(ctx, 0.04);
    halftone(ctx, 880, 280, 300, '#6B9FFF', 0.08, 6);
    halftone(ctx, 160, 1600, 260, '#6B9FFF', 0.06, 5);
  }
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.35)' : 'rgba(14,26,51,0.25)';
  ctx.lineWidth = 3;
  const c = 70;
  const m = 60;
  for (const [x, y, sx, sy] of [[m, m, 1, 1], [BW - m, m, -1, 1], [m, BH - m, 1, -1], [BW - m, BH - m, -1, -1]]) {
    ctx.beginPath();
    ctx.moveTo(x, y + sy * c);
    ctx.lineTo(x, y);
    ctx.lineTo(x + sx * c, y);
    ctx.stroke();
  }
  ctx.restore();
}

/** Quebra uma lista de palavras em linhas de até maxChars letras (sem cortar palavra). */
function miLines(items, maxChars) {
  const out = [];
  let cur = [];
  for (const it of items) {
    const len = cur.map((c) => c.text).concat(it.text).join(' ').length;
    if (cur.length && len > maxChars) { out.push(cur); cur = []; }
    cur.push(it);
  }
  if (cur.length) out.push(cur);
  return out;
}

/**
 * Palavra-chave numa pílula que estoura no instante em que é falada (o texto entra palavra a
 * palavra por cima). Devolve o tamanho usado. `pulse` = respiração suave depois de entrar.
 */
function miPill(ctx, items, lt, { y, size = 150, fill = MI.blue, color = MI.white, at = 0.2, pulse = 0, glow = 'rgba(47,107,255,0.45)' }) {
  const text = items.map((x) => x.text).join(' ');
  let s = size;
  let w = measure(ctx, text, s, FI9, -0.03);
  if (w > 860) { s *= 860 / w; w = 860; }
  const ph = s * 1.32;
  const pw = w + s * 0.9;
  const e = clamp(outBack(prog(lt, at - 0.05, 0.32)));
  const k = pulse ? 1 + pulse * Math.sin(lt * 4) * clamp(prog(lt, at + 0.3, 0.3)) : 1;
  ctx.save();
  ctx.translate(540, y);
  ctx.scale(lerp(0.6, 1, e) * k, lerp(0.6, 1, e) * k);
  ctx.globalAlpha = clamp(e * 1.4);
  setFilter(ctx);
  ctx.shadowColor = glow;
  ctx.shadowBlur = 50;
  ctx.shadowOffsetY = 18;
  ctx.fillStyle = fill;
  roundRectPath(ctx, -pw / 2, -ph / 2, pw, ph, ph / 2);
  ctx.fill();
  ctx.restore();
  line(ctx, items, lt, { x: 540, y: y + s * 0.36, size: s, font: FI9, color, maxW: 860, ls: -0.03, blurIn: 14, rise: 12 });
  return s;
}

const miWhiteSoft = 'rgba(255,255,255,0.78)';

const MI_DRAW = {
  // palavra-chave na pílula azul; a frase de apoio em cima e o fim da frase embaixo
  'mi-word'(ctx, b, lt, env) {
    miBg(ctx, true, lt);
    const [pre, key, post] = splitAtKey(b);
    const kt = key[0]?.at ?? 0.2;
    miLines(pre, 22).forEach((ln, i) => line(ctx, ln, lt, { x: 540, y: 620 + i * 92, size: 64, font: FI7, color: miWhiteSoft, maxW: 900, ls: -0.02, blurIn: 10, rise: 14 }));
    if (b.data.element) objectImg(ctx, env, b.data.element, 820, 380, 300, { alpha: outCubic(prog(lt, 0.1, 0.4)), shadow: 'rgba(0,0,0,0.4)' });
    miPill(ctx, key, lt, { y: 1000, size: 150, at: kt });
    miLines(post, 26).forEach((ln, i) => line(ctx, ln, lt, { x: 540, y: 1200 + i * 92, size: 64, font: FI7, color: miWhiteSoft, maxW: 900, ls: -0.02 }));
  },
  // cartão branco que sobe inclinado e assenta; as palavras aparecem dentro dele
  'mi-card'(ctx, b, lt, env) {
    miBg(ctx, false, lt);
    const all = beatWords(b);
    const kw = low(b.data.keyword);
    const e = clamp(outBack(prog(lt, 0, 0.5)));
    const cw = 860;
    const ch = 1000;
    ctx.save();
    ctx.translate(540, 960 + (1 - e) * 420);
    ctx.rotate(lerp(0.08, -0.02, e));
    ctx.scale(lerp(0.92, 1, e), lerp(0.92, 1, e));
    ctx.globalAlpha = clamp(e * 1.5);
    setFilter(ctx);
    ctx.shadowColor = 'rgba(14,26,51,0.22)';
    ctx.shadowBlur = 60;
    ctx.shadowOffsetY = 26;
    ctx.fillStyle = MI.white;
    roundRectPath(ctx, -cw / 2, -ch / 2, cw, ch, 56);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    // cabeçalho do cartão: avatar e duas barras (como um post)
    ctx.fillStyle = MI.blue;
    ctx.beginPath();
    ctx.arc(-cw / 2 + 100, -ch / 2 + 100, 38, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = MI.line;
    roundRectPath(ctx, -cw / 2 + 170, -ch / 2 + 84, 300, 22, 11);
    ctx.fill();
    roundRectPath(ctx, -cw / 2 + 170, -ch / 2 + 122, 200, 18, 9);
    ctx.fill();
    miLines(all, 20).forEach((ln, i) => line(ctx, ln, lt, {
      x: 0, y: -ch / 2 + 290 + i * 118, size: 82, font: FI9, maxW: 740, ls: -0.03,
      color: (it) => (low(it.text) === kw ? MI.blue : MI.ink),
    }));
    if (b.data.element) objectImg(ctx, env, b.data.element, 0, ch / 2 - 190, 260, { alpha: outCubic(prog(lt, 0.25, 0.4)), shadow: 'rgba(0,0,0,0.15)' });
    ctx.restore();
  },
  // contador de números com barras que crescem; a frase embaixo
  'mi-count'(ctx, b, lt, env) {
    miBg(ctx, true, lt);
    const m = String(b.data.text || '').match(/\d[\d.,]*/);
    const n = m ? Number(m[0].replace(/\./g, '').replace(',', '.')) : 100;
    const target = Number.isFinite(n) && n > 0 ? n : 100;
    const shown = Math.round(target * outCubic(prog(lt, 0.05, 1.0)));
    ctx.save();
    setFilter(ctx);
    ctx.fillStyle = MI.white;
    ctx.font = `260px "${FI9}"`;
    ctx.letterSpacing = '-8px';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(shown.toLocaleString('pt-BR'), 540, 840);
    ctx.restore();
    [0.32, 0.48, 0.4, 0.7, 1.0].forEach((h, i) => {
      const e = clamp(outBack(prog(lt, 0.15 + i * 0.1, 0.5)));
      if (e <= 0) return;
      const x = 540 + (i - 2) * 170;
      ctx.save();
      setFilter(ctx);
      ctx.fillStyle = i === 4 ? MI.white : MI.blue;
      const bh = 380 * h * e;
      roundRectPath(ctx, x - 55, 1220 - bh, 110, bh, 28);
      ctx.fill();
      ctx.restore();
    });
    miLines(beatWords(b), 26).forEach((ln, i) => line(ctx, ln, lt, { x: 540, y: 1420 + i * 92, size: 64, font: FI7, color: miWhiteSoft, maxW: 900, ls: -0.02 }));
  },
  // opções em linhas brancas (A, B, C): cada uma entra quando é falada
  'mi-list'(ctx, b, lt, env) {
    miBg(ctx, false, lt);
    const [pre] = splitAtKey(b);
    miLines(pre.length ? pre : beatWords(b).slice(0, 4), 24).forEach((ln, i) => line(ctx, ln, lt, { x: 540, y: 560 + i * 90, size: 72, font: FI9, color: MI.ink, maxW: 900, ls: -0.03 }));
    const ws = beatWords(b);
    const items = (b.data.keys || []).slice(0, 3).map((kk, i) => ({ text: kk, at: ws.find((w) => low(w.text) === low(kk))?.at ?? 0.3 + i * 0.4 }));
    items.forEach((it, i) => {
      const e = clamp(outCubic(prog(lt, it.at - 0.05, 0.4)));
      if (e <= 0) return;
      const y = 900 + i * 220;
      ctx.save();
      ctx.translate(540 + (1 - e) * 240, y);
      ctx.globalAlpha = clamp(e * 1.2);
      setFilter(ctx);
      ctx.shadowColor = 'rgba(14,26,51,0.12)';
      ctx.shadowBlur = 30;
      ctx.shadowOffsetY = 12;
      ctx.fillStyle = MI.white;
      roundRectPath(ctx, -430, -85, 860, 170, 42);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.fillStyle = MI.blue;
      ctx.beginPath();
      ctx.arc(-345, 0, 52, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = MI.white;
      ctx.font = `56px "${FI9}"`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String.fromCharCode(65 + i), -345, 2);
      line(ctx, [{ text: it.text, at: it.at }], lt, { x: -255, y: 20, size: 60, font: FI7, color: MI.ink, align: 'left', maxW: 660, ls: -0.02 });
      ctx.restore();
    });
  },
  // fechamento no navy: a palavra final vira um botão branco que pulsa de leve
  'mi-cta'(ctx, b, lt, env) {
    miBg(ctx, true, lt);
    const [pre, key, post] = splitAtKey(b);
    const kt = key[0]?.at ?? 0.2;
    miLines(pre, 22).forEach((ln, i) => line(ctx, ln, lt, { x: 540, y: 760 + i * 92, size: 64, font: FI7, color: miWhiteSoft, maxW: 900, ls: -0.02 }));
    miPill(ctx, key, lt, { y: 960, size: 150, at: kt, fill: MI.white, color: MI.navy, pulse: 0.03, glow: 'rgba(255,255,255,0.35)' });
    miLines(post, 26).forEach((ln, i) => line(ctx, ln, lt, { x: 540, y: 1140 + i * 92, size: 64, font: FI7, color: miWhiteSoft, maxW: 900, ls: -0.02 }));
  },
};

// ─────────────────────────────── cinético (letras e câmera) ───────────────────────────────
// Letras animadas (máquina de escrever com cursor, letra que sobe com desfoque, letra que desliza
// com rastro, caixa colorida atrás da palavra-chave) e movimentos de câmera (zoom, panorâmica
// rápida com desfoque, tremor, zoom de saída, faixa diagonal de transição). Fundo muda de cor a
// cada cena (claro, verde, laranja, escuro, gradiente), como nas referências.
const CN_BG = ['#F2F1EE', '#E8F0E8', '#FFF4E8', '#111114', '#E8EEF5'];
const CN_CAM = { 'cn-type': 'push', 'cn-slide': 'whip', 'cn-rise': 'shake', 'cn-box': 'pull', 'cn-stripe': 'drift', 'bl-hit': 'pull', 'bl-echo': 'push', 'bl-stripe': 'shake', 'bl-slice': 'whip', 'mk-intro': 'push', 'mk-card': 'drift', 'mk-bars': 'pull', 'mk-logo': 'shake', 'cg-letter': 'push', 'cg-select': 'drift', 'cg-circle': 'pull', 'cg-number': 'push', 'cg-pair': 'push', 'cg-mark': 'drift', 'pm-count': 'push', 'pm-calendar': 'push', 'pm-stage': 'still', 'pm-search': 'drift', 'pm-progress': 'still', 'pm-icon': 'pull', 're-dark': 'push', 're-light': 'push', 're-question': 'push', 're-list': 'drift', 're-number': 'push' };
const CAM_STYLES = new Set(['cinetico', 'bloco', 'marca', 'colagem', 'premium', 'reel', 'monocromo', 'neon', 'fantasma', 'retro']);
Object.assign(CN_CAM, {
  'mo-spot': 'push', 'mo-number': 'push', 'mo-select': 'drift', 'mo-panels': 'pull', 'mo-pair': 'push', 'mo-burst': 'shake',
  'ne-icon': 'push', 'ne-orbit': 'drift', 'ne-list': 'drift', 'ne-chart': 'still', 'ne-orb': 'drift',
  'fa-ghost': 'drift', 'fa-object': 'push', 'fa-dark': 'push', 'rt-title': 'push', 'rt-circle': 'drift',
});
const cnDark = (bg) => bg === '#111114';
const cnInk = (bg) => (cnDark(bg) ? '#FFFFFF' : '#111111');

/** Movimento da câmera no tempo lt (s) de uma cena de duração dur: escala, deslocamento, giro, desfoque. */
function camFor(model, lt, dur) {
  const p = clamp(lt / Math.max(0.5, dur));
  if (model === 'push') return { s: lerp(1, 1.09, p), tx: 0, ty: 0, rot: 0, blur: 0 };
  if (model === 'pull') return { s: lerp(1.09, 1, p), tx: 0, ty: 0, rot: 0, blur: 0 };
  if (model === 'whip') { const w = 1 - outCubic(clamp(lt / 0.32)); return { s: 1, tx: w * BW * 0.4, ty: 0, rot: 0, blur: 14 * w }; }
  if (model === 'still') return { s: 1, tx: 0, ty: 0, rot: 0, blur: 0 };
  if (model === 'shake') return { s: 1.04, tx: Math.sin(lt * 23) * 7, ty: Math.cos(lt * 19) * 7, rot: Math.sin(lt * 9) * 0.006, blur: 0 };
  return { s: 1 + 0.02 * p, tx: 0, ty: 0, rot: 0, blur: 0 };
}

/** Fundo da cena (cor da lista pelo índice da cena, ou uma cor fixa). */
function cnBg(ctx, bi, force = null) {
  const c = force || CN_BG[bi % CN_BG.length];
  const dark = c === '#111114';
  if (dark) {
    klickBg(ctx, null, 0, bi, { halftoneColor: '#D4A040', accent: '#CC8800', dark: true });
  } else {
    klickBg(ctx, c, 0, bi, { halftoneColor: '#D4A040', accent: '#CC8800' });
  }
  return c;
}

/**
 * Texto letra a letra. fx: 'type' (aparece de uma vez, com cursor piscando), 'rise' (sobe com
 * desfoque), 'slide' (desliza de lado com rastro), 'pop' (estoura). `stagger` = intervalo entre
 * letras (s). `box` = caixa colorida atrás da palavra {word, fill, text} que desliza da esquerda.
 */
function fxLine(ctx, items, lt, { y, size, font = FI9, color = '#111111', fx = 'rise', maxW = 940, ls = -0.03, stagger = 0.05, box = null, cursor = false }) {
  if (!items.length) return;
  const text = items.map((it) => it.text).join(' ');
  let s = size;
  const w0 = measure(ctx, text, s, font, ls);
  if (w0 > maxW) s *= maxW / w0;
  const spaceW = measure(ctx, ' ', s, font, 0);
  const letters = [];
  let cx = 0;
  items.forEach((it, wi) => {
    [...it.text].forEach((ch, j) => {
      const w = measure(ctx, ch, s, font, ls);
      letters.push({ ch, x: cx, w, at: it.at + j * stagger, wi, word: low(it.text) });
      cx += w;
    });
    cx += spaceW;
  });
  const total = cx - spaceW;
  const x0 = 540 - total / 2;
  if (box) {
    const hit = letters.filter((L) => L.word === box.word);
    if (hit.length) {
      const first = hit[0];
      const last = hit[hit.length - 1];
      const e = outCubic(prog(lt, first.at - 0.05, 0.25));
      if (e > 0) {
        const pad = s * 0.18;
        ctx.save();
        setFilter(ctx);
        ctx.fillStyle = box.fill;
        roundRectPath(ctx, x0 + first.x - pad, y - s * 0.95, (last.x + last.w - first.x + pad * 2) * e, s * 1.2, s * 0.22);
        ctx.fill();
        ctx.restore();
      }
    }
  }
  const lastAt = letters.length ? letters[letters.length - 1].at : 0;
  let visible = 0;
  for (const L of letters) {
    const t = lt - L.at;
    const hot = box && L.word === box.word;
    ctx.save();
    ctx.font = `${s}px "${font}"`;
    ctx.letterSpacing = `${ls * s}px`;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillStyle = hot ? box.text : color;
    const px = x0 + L.x;
    if (fx === 'type') {
      if (t < 0) { ctx.restore(); continue; }
      visible += 1;
      setFilter(ctx);
      ctx.fillText(L.ch, px, y);
    } else if (fx === 'rise') {
      const e = outCubic(prog(lt, L.at, 0.3));
      if (e <= 0) { ctx.restore(); continue; }
      ctx.globalAlpha *= e;
      setFilter(ctx, (1 - e) * 12);
      ctx.fillText(L.ch, px, y + (1 - e) * s * 0.42);
    } else if (fx === 'slide') {
      const e = outCubic(prog(lt, L.at, 0.28));
      if (e <= 0) { ctx.restore(); continue; }
      const dx = (1 - e) * s * 0.9 * (L.wi % 2 ? 1 : -1);
      ctx.globalAlpha *= e * 0.35; // rastro do movimento
      setFilter(ctx, 8);
      ctx.fillText(L.ch, px + dx * 1.7, y);
      ctx.globalAlpha = e;
      setFilter(ctx, (1 - e) * 6);
      ctx.fillText(L.ch, px + dx, y);
    } else {
      if (t < 0) { ctx.restore(); continue; }
      const e = clamp(outBack(prog(lt, L.at, 0.3)));
      ctx.translate(px + L.w / 2, y);
      ctx.scale(e, e);
      setFilter(ctx);
      ctx.fillText(L.ch, -L.w / 2, 0);
    }
    ctx.restore();
  }
  if (cursor && visible > 0 && lt <= lastAt + 1.8 && Math.floor(lt * 3) % 2 === 0) {
    const last = letters[visible - 1];
    ctx.save();
    setFilter(ctx);
    ctx.fillStyle = color;
    ctx.fillRect(x0 + last.x + last.w + s * 0.04, y - s * 0.82, Math.max(4, s * 0.07), s * 0.92);
    ctx.restore();
  }
}

/** Frase em linhas (sem cortar palavra): cada linha com letras animadas; o cursor fica só na última. */
function cnBlock(ctx, items, lt, opts) {
  const maxChars = Math.max(8, Math.floor(980 / (opts.size * 0.52)));
  const groups = miLines(items, maxChars);
  const n = groups.length;
  groups.forEach((g, i) => fxLine(ctx, g, lt, { ...opts, cursor: Boolean(opts.cursor) && i === n - 1, y: opts.y + (i - (n - 1) / 2) * opts.size * 1.08 }));
}

const CN_DRAW = {
  // máquina de escrever com cursor (como "Make it you|")
  'cn-type'(ctx, b, lt, env, bi) {
    const bg = cnBg(ctx, bi);
    cnBlock(ctx, beatWords(b), lt, { y: 960, size: 150, color: cnInk(bg), fx: 'type', cursor: true, stagger: 0.09, maxW: 980 });
  },
  // palavras deslizam de lado com rastro (panorâmica rápida)
  'cn-slide'(ctx, b, lt, env, bi) {
    const bg = cnBg(ctx, bi);
    cnBlock(ctx, beatWords(b), lt, { y: 900, size: 170, color: cnInk(bg), fx: 'slide', stagger: 0.03, maxW: 980 });
  },
  // letras sobem uma a uma com desfoque; o assunto da fala aparece em cima
  'cn-rise'(ctx, b, lt, env, bi) {
    const bg = cnBg(ctx, bi);
    if (b.data.element) objectImg(ctx, env, b.data.element, 540, 470, 420, { alpha: outCubic(prog(lt, 0.1, 0.5)), shadow: 'rgba(0,0,0,0.25)' });
    cnBlock(ctx, beatWords(b), lt, { y: 1180, size: 130, color: cnInk(bg), fx: 'rise', stagger: 0.045, maxW: 980 });
  },
  // a palavra-chave dentro de uma caixa colorida que desliza da esquerda
  'cn-box'(ctx, b, lt, env, bi) {
    const bg = cnBg(ctx, bi);
    cnBlock(ctx, beatWords(b), lt, { y: 960, size: 120, color: cnInk(bg), fx: 'pop', stagger: 0.05, maxW: 980, box: { word: low(b.data.keyword), fill: '#0E7C62', text: '#FFFFFF' } });
  },
  // faixa diagonal que varre a tela e revela a frase sobre o fundo escuro
  'cn-stripe'(ctx, b, lt, env, bi) {
    cnBg(ctx, bi, '#0B0B12');
    const sweep = clamp(lt / 0.4);
    if (sweep < 1) {
      ctx.save();
      setFilter(ctx);
      ctx.fillStyle = '#FFFFFF';
      ctx.translate(540, 960);
      ctx.rotate(-0.5);
      ctx.fillRect(lerp(-1400, 1400, outCubic(sweep)) - 160, -1600, 320, 3200);
      ctx.restore();
    }
    if (lt > 0.25) cnBlock(ctx, beatWords(b), lt - 0.25, { y: 960, size: 120, color: '#FFFFFF', fx: 'slide', stagger: 0.035, maxW: 980 });
  },
};

// ─────────────────────────────── bloco, marca e contador (referências de 4 vídeos) ───────────────────────────────
const BLK_ORANGE = '#F04E23';
const MK_LILAC = '#5F5CC9';
function flatBg(ctx, c, idx = 0) {
  const dark = c === '#000000' || c === '#111114';
  if (dark) {
    klickBg(ctx, null, 0, idx, { halftoneColor: '#E07050', accent: BLK_ORANGE, dark: true });
  } else if (c === BLK_ORANGE || c === MK_LILAC) {
    ctx.save();
    setFilter(ctx);
    const g = ctx.createLinearGradient(0, 0, BW * 0.2, BH);
    g.addColorStop(0, c);
    g.addColorStop(1, c === BLK_ORANGE ? '#D83E18' : '#4A48B0');
    ctx.fillStyle = g;
    ctx.fillRect(-200, -200, BW + 400, BH + 400);
    diagBands(ctx, 0.06);
    halftone(ctx, 200, 400, 200, '#FFFFFF', 0.06, 4);
    halftone(ctx, 900, 1500, 240, '#FFFFFF', 0.05, 4);
    ctx.restore();
  } else {
    klickBg(ctx, c === '#FFFFFF' ? '#F4F3F1' : c === '#E2E2E4' ? '#ECEAE8' : c, 0, idx, { halftoneColor: '#E07050', accent: BLK_ORANGE });
  }
}

const BLO_DRAW = {
  // palavras grandes em preto; a palavra-chave dentro de um bloco laranja que desliza
  'bl-hit'(ctx, b, lt) {
    flatBg(ctx, '#000000');
    cnBlock(ctx, beatWords(b), lt, { y: 900, size: 170, color: '#FFFFFF', fx: 'pop', stagger: 0.06, box: { word: low(b.data.keyword), fill: BLK_ORANGE, text: '#000000' } });
  },
  // a palavra repetida em linhas (eco) no fundo branco; a frase por cima
  'bl-echo'(ctx, b, lt) {
    flatBg(ctx, '#FFFFFF');
    const e = outCubic(prog(lt, 0, 0.6));
    ctx.save();
    setFilter(ctx);
    ctx.font = `200px "${FI9}"`;
    ctx.letterSpacing = '-6px';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#111111';
    for (let r = 0; r < 7; r += 1) {
      ctx.globalAlpha = (0.06 + 0.05 * (r % 2)) * e;
      ctx.fillText(b.data.keyword.toUpperCase(), 540 + (r % 2 ? 40 : -40) * e, 260 + r * 250);
    }
    ctx.restore();
    cnBlock(ctx, beatWords(b), lt, { y: 960, size: 120, color: '#111111', fx: 'rise', stagger: 0.04 });
  },
  // faixa branca larga que varre a tela sobre o laranja; a frase em preto
  'bl-stripe'(ctx, b, lt) {
    flatBg(ctx, BLK_ORANGE);
    const e = outCubic(prog(lt, 0, 0.35));
    ctx.save();
    setFilter(ctx);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 760, BW * e, 380);
    ctx.restore();
    cnBlock(ctx, beatWords(b), lt, { y: 950, size: 150, color: '#111111', fx: 'slide', stagger: 0.035 });
  },
  // a frase em fatias verticais que sobem e descem fora de ordem (corte em tiras)
  'bl-slice'(ctx, b, lt) {
    flatBg(ctx, '#000000');
    const items = beatWords(b);
    const strips = 6;
    for (let i = 0; i < strips; i += 1) {
      const e = outCubic(prog(lt, i * 0.03, 0.35));
      ctx.save();
      ctx.beginPath();
      ctx.rect((i * BW) / strips, 0, BW / strips, BH);
      ctx.clip();
      ctx.translate(0, (1 - e) * (i % 2 ? 1 : -1) * 260);
      cnBlock(ctx, items, lt, { y: 940, size: 190, color: '#FFFFFF', fx: 'rise', stagger: 0.02 });
      ctx.restore();
    }
  },
};

// Marca (referência "SoftwareWOW"): sans geométrica (Montserrat 700, como a da referência),
// frase centrada no alto, cartão separado do texto, nada encostando.
const MK_FONT = { font: FM7, ls: -0.01 };
const MRC_DRAW = {
  // lilás: palavra em contorno gigante ao fundo e a frase entrando
  'mk-intro'(ctx, b, lt) {
    flatBg(ctx, MK_LILAC);
    ctx.save();
    setFilter(ctx, 1);
    ctx.font = `440px "${FI9}"`;
    ctx.letterSpacing = '-10px';
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 4;
    ctx.textAlign = 'left';
    ctx.strokeText(b.data.keyword.toUpperCase(), 40 - lt * 50, 1420);
    ctx.restore();
    cnBlock(ctx, beatWords(b), lt, { y: 900, size: 104, color: '#FFFFFF', fx: 'rise', stagger: 0.05, ...MK_FONT });
  },
  // branco: a frase no alto e, abaixo dela (sem encostar), o cartão lilás inclinado que sobe com o
  // objeto; sem objeto, a palavra-chave grande dentro do cartão (o cartão nunca fica vazio)
  'mk-card'(ctx, b, lt, env) {
    flatBg(ctx, '#FFFFFF');
    const e = clamp(outBack(prog(lt, 0, 0.5)));
    const cy = 1150;
    ctx.save();
    ctx.translate(540, cy + (1 - e) * 500);
    ctx.transform(1, 0, (1 - e) * -0.25, 1, 0, 0);
    ctx.rotate(-0.035);
    ctx.shadowColor = 'rgba(40,30,120,0.25)';
    ctx.shadowBlur = 70;
    ctx.shadowOffsetY = 34;
    ctx.fillStyle = MK_LILAC;
    setFilter(ctx);
    roundRectPath(ctx, -330, -400, 660, 800, 54);
    ctx.fill();
    ctx.restore();
    const ws = beatWords(b);
    const kw = ws.find((w) => low(w.text) === low(b.data.keyword));
    if (b.data.element) objectImg(ctx, env, b.data.element, 540, cy + (1 - e) * 500, 420, { alpha: outCubic(prog(lt, 0.2, 0.4)), shadow: 'rgba(0,0,0,0.25)' });
    else if (kw) fxLine(ctx, [{ ...kw, text: kw.text }], lt, { y: cy + 50 + (1 - e) * 500, size: 120, color: '#FFFFFF', fx: 'pop', stagger: 0, maxW: 560, ...MK_FONT });
    const rest = b.data.element ? ws : ws.filter((w) => w !== kw);
    cnBlock(ctx, rest, lt, { y: 560, size: 80, color: '#111111', fx: 'slide', stagger: 0.04, ...MK_FONT });
  },
  // lilás: barras que crescem em sequência; a frase em cima
  'mk-bars'(ctx, b, lt) {
    flatBg(ctx, MK_LILAC);
    [0.3, 0.45, 0.6, 0.78, 1].forEach((h, i) => {
      const e = clamp(outBack(prog(lt, 0.1 + i * 0.12, 0.5)));
      if (e <= 0) return;
      ctx.save();
      setFilter(ctx);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      roundRectPath(ctx, 540 + (i - 2) * 170 - 60, 1600 - 640 * h * e, 120, 640 * h * e, 26);
      ctx.fill();
      ctx.restore();
    });
    cnBlock(ctx, beatWords(b), lt, { y: 640, size: 100, color: '#FFFFFF', fx: 'rise', stagger: 0.05, ...MK_FONT });
  },
  // branco: logo em duas cores (degradê na palavra-chave) e a frase pequena em cima
  'mk-logo'(ctx, b, lt) {
    flatBg(ctx, '#FFFFFF');
    const ws = beatWords(b);
    const kwAt = ws.find((w) => low(w.text) === low(b.data.keyword));
    cnBlock(ctx, ws.filter((w) => w !== kwAt), lt, { y: 800, size: 74, color: '#111111', fx: 'rise', stagger: 0.05, ...MK_FONT });
    const g = ctx.createLinearGradient(300, 0, 780, 0);
    g.addColorStop(0, '#5F5CC9');
    g.addColorStop(1, '#E36D9B');
    fxLine(ctx, [{ text: b.data.keyword, at: kwAt?.at ?? 0.3 }], lt, { y: 1010, size: 170, color: g, fx: 'pop', stagger: 0, ...MK_FONT });
  },
};

/** Número da frase (o contador sobe de 0 até ele). */
function rollTarget(b) {
  const m = String(b.data.text || '').match(/\d[\d.,]*/);
  return m ? Math.min(99999, Number(m[0].replace(/\./g, '').replace(',', '.'))) : 0;
}
/** Duração da subida do contador dentro da batida. */
function rollDur(b) { return Math.max(0.8, (b.end - b.start) * 0.7); }

const RLG_DRAW = {
  // frase sem número: entra palavra por palavra sobre o mesmo fundo cinza
  'rl-text'(ctx, b, lt) {
    flatBg(ctx, '#E2E2E4');
    cnBlock(ctx, beatWords(b), lt, { y: 960, size: 130, color: '#111111', fx: 'rise', stagger: 0.04 });
  },
  // uma caixa só: o número sobe de 0 até o valor dito na frase; a frase entra embaixo
  'rl-grid'(ctx, b, lt) {
    flatBg(ctx, '#E2E2E4');
    const target = rollTarget(b);
    const roll = rollDur(b);
    const v = Math.round(target * outCubic(prog(lt, 0.1, roll)));
    const pw = Math.max(460, measure(ctx, String(target), 230, FI9, -0.03) + 200);
    ctx.save();
    setFilter(ctx);
    ctx.shadowColor = 'rgba(0,0,0,0.2)';
    ctx.shadowBlur = 40;
    ctx.shadowOffsetY = 16;
    ctx.fillStyle = '#E8E8EA';
    roundRectPath(ctx, 540 - pw / 2, 760, pw, 280, 140);
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.font = `230px "${FI9}"`;
    ctx.letterSpacing = '-3px';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#444444';
    setFilter(ctx);
    ctx.fillText(String(v), 540, 904);
    ctx.restore();
    cnBlock(ctx, beatWords(b), lt, { y: 1180, size: 96, color: '#333333', fx: 'rise', stagger: 0.04 });
  },
};

// ── destaque azul (modelo enviado): serifa itálica pequena, palavra-chave azul com sublinhado, selo com número, palavra final em azul-marinho
const FGI = 'RF Garamond 400i';
const FBK = 'RF Barlow 900i';
const AZ_BLUE = '#2F7BFF';
const AZ_NAVY = '#0E1E3F';
const AZ_GREY = '#5B6478';
function azBg(ctx) {
  klickBg(ctx, '#E8F0FF', 0, 0, { halftoneColor: '#7BAAF0', accent: '#2F7BFF' });
}
function azSparkle(ctx, x, y, r, a) {
  if (r <= 0) return;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.fillStyle = AZ_BLUE;
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.quadraticCurveTo(x, y, x, y + r);
  ctx.quadraticCurveTo(x, y, x - r, y);
  ctx.quadraticCurveTo(x, y, x, y - r);
  ctx.fill();
  ctx.restore();
}

const AZ_DRAW = {
  // linha pequena antes, palavra-chave azul com sublinhado desenhado, resto em azul-marinho
  'az-hero'(ctx, b, lt) {
    azBg(ctx);
    const items = beatWords(b);
    const ki = items.findIndex((w) => low(w.text) === low(b.data.keyword));
    if (ki < 0) { cnBlock(ctx, items, lt, { y: 960, size: 170, color: AZ_NAVY, font: FI9, fx: 'rise', stagger: 0.04 }); return; }
    const before = items.slice(0, ki);
    const kw = items[ki];
    const after = items.slice(ki + 1);
    if (before.length) fxLine(ctx, before, lt, { y: 760, size: 84, font: FGI, color: AZ_GREY, fx: 'rise', stagger: 0.03, maxW: 900 });
    const size0 = 190;
    ctx.font = `${size0}px "${FBK}"`;
    const kwW = measure(ctx, kw.text, size0, FBK, -0.03);
    const size = Math.min(size0, (size0 * 960) / Math.max(1, kwW));
    const y = 1010;
    fxLine(ctx, [kw], lt, { y, size, font: FBK, color: AZ_BLUE, fx: 'pop', stagger: 0, maxW: 980 });
    // sublinhado à mão: traço que se desenha depois da palavra
    const w = measure(ctx, kw.text, size, FBK, -0.03);
    const e = outCubic(prog(lt, kw.at + 0.15, 0.5));
    const L = w + 60;
    const yU = y + size * 0.5;
    ctx.save();
    setFilter(ctx);
    ctx.strokeStyle = AZ_BLUE;
    ctx.lineWidth = Math.max(8, size * 0.07);
    ctx.lineCap = 'round';
    ctx.setLineDash([L, L]);
    ctx.lineDashOffset = L * (1 - e);
    ctx.beginPath();
    ctx.moveTo(540 - w / 2 - 20, yU);
    ctx.quadraticCurveTo(540, yU + 26, 540 + w / 2 + 20, yU - 8);
    ctx.stroke();
    ctx.restore();
    if (after.length) fxLine(ctx, after, lt, { y: 1240, size: 150, font: FI9, color: AZ_NAVY, fx: 'rise', stagger: 0.03, maxW: 960 });
  },
  // selo azul com o número que entra com molinha; brilho ao lado; resto da frase embaixo
  'az-badge'(ctx, b, lt) {
    azBg(ctx);
    const m = String(b.data.text || '').match(/\d[\d.,]*/);
    const num = m ? m[0] : '1';
    const e = clamp(outBack(prog(lt, 0.05, 0.45)));
    ctx.save();
    ctx.translate(540, 760);
    ctx.scale(Math.max(0, e), Math.max(0, e));
    ctx.shadowColor = 'rgba(47,123,255,0.35)';
    ctx.shadowBlur = 40;
    ctx.shadowOffsetY = 14;
    ctx.fillStyle = AZ_BLUE;
    setFilter(ctx);
    roundRectPath(ctx, -140, -160, 280, 320, 34);
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.translate(540, 760);
    ctx.scale(Math.max(0, e), Math.max(0, e));
    ctx.font = `${num.length > 2 ? 150 : 190}px "${FI9}"`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(num, 0, 12);
    ctx.restore();
    azSparkle(ctx, 540 + 170, 760 - 170, 78 * clamp(outBack(prog(lt, 0.2, 0.35))), 1);
    const words = beatWords(b).filter((w) => !/\d/.test(w.text));
    if (words.length) cnBlock(ctx, words, lt, { y: 1120, size: 130, color: AZ_NAVY, font: FI9, fx: 'rise', stagger: 0.04 });
  },
  // palavra final, grande, em azul-marinho
  'az-end'(ctx, b, lt) {
    azBg(ctx);
    cnBlock(ctx, beatWords(b), lt, { y: 960, size: 200, color: AZ_NAVY, font: FI9, fx: 'pop', stagger: 0.05, maxW: 960 });
  },
};

// ── colagem editorial (pasta "MOTIONS REFE."): fundo cinza claro com luz de janela, pontinhos e
// código de barras; recortes 3D; palavra com o objeto no lugar de uma letra ("br🧠ins"); caixa de
// seleção tracejada com o cursor que clica; círculo com objeto e palavra serifada circulada à mão;
// número gigante que sobe; manchas pretas que varrem os cantos na troca de frase.
const FG7 = 'RF Garamond 700';
const CG_RED = '#E3262E';
const CG_INK = '#141414';
const CG_GREEN = '#2E5E3A';
function cgBg(ctx, lt) {
  ctx.save();
  setFilter(ctx);
  ctx.fillStyle = '#E2DFDC';
  ctx.fillRect(-200, -200, BW + 400, BH + 400);
  const g = ctx.createRadialGradient(540, 900, 80, 540, 960, 1150);
  g.addColorStop(0, 'rgba(244,243,241,1)');
  g.addColorStop(0.6, 'rgba(232,230,227,0.9)');
  g.addColorStop(1, 'rgba(195,192,188,0)');
  ctx.fillStyle = g;
  ctx.fillRect(-200, -200, BW + 400, BH + 400);
  // full-frame grid (reference: light gray grid visible everywhere)
  ctx.strokeStyle = 'rgba(0,0,0,0.055)';
  ctx.lineWidth = 1;
  const gs = 72;
  for (let x = gs; x < BW; x += gs) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, BH); ctx.stroke(); }
  for (let y = gs; y < BH; y += gs) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(BW, y); ctx.stroke(); }
  // arcs
  ctx.strokeStyle = 'rgba(40,40,40,0.22)';
  ctx.lineWidth = 2;
  const sh = lt * 6;
  for (const [cx, cy, r] of [[-420, 1400, 1250], [1500, -300, 1350], [1300, 2300, 1100]]) {
    ctx.beginPath();
    ctx.arc(cx + sh, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  // dark abstract star shapes in corners (like editorial references)
  ctx.fillStyle = '#1A1A1A';
  starPath(ctx, 40, 60, 160, 0.3 + lt * 0.06, 0.10);
  ctx.fill();
  starPath(ctx, 1050, 1870, 180, -0.2 - lt * 0.05, 0.10);
  ctx.fill();
  // dot grid in lower-left
  ctx.fillStyle = 'rgba(0,0,0,0.06)';
  for (let y = 1250; y < 1700; y += 26) for (let x = 60; x < 360; x += 26) ctx.fillRect(x, y, 3, 3);
  ctx.restore();
}
/** Mancha orgânica (pétalas arredondadas), como as que varrem a tela nas referências. */
function cgBlob(ctx, cx, cy, r, seed) {
  if (r <= 1) return;
  const n = 5;
  ctx.beginPath();
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * Math.PI * 2 + seed;
    const h = Math.PI / n;
    const p0 = [cx + Math.cos(a - h) * r * 0.5, cy + Math.sin(a - h) * r * 0.5];
    const p1 = [cx + Math.cos(a + h) * r * 0.5, cy + Math.sin(a + h) * r * 0.5];
    if (i === 0) ctx.moveTo(...p0);
    ctx.bezierCurveTo(cx + Math.cos(a - h * 0.9) * r * 1.25, cy + Math.sin(a - h * 0.9) * r * 1.25, cx + Math.cos(a + h * 0.9) * r * 1.25, cy + Math.sin(a + h * 0.9) * r * 1.25, ...p1);
  }
  ctx.closePath();
  ctx.fill();
}
/** Na troca de frase, duas manchas pretas saem dos cantos e encolhem (0,5 s). */
function cgBlobs(ctx, lt, bi) {
  if (!bi) return;
  const e = clamp(lt / 0.5);
  if (e >= 1) return;
  const s = 1 - outCubic(e);
  ctx.save();
  setFilter(ctx);
  ctx.fillStyle = CG_INK;
  cgBlob(ctx, -40, -40, 560 * s, 0.4 + bi);
  cgBlob(ctx, BW + 40, BH + 40, 660 * s, 1.1 + bi);
  ctx.restore();
}
function cgZig(ctx, x, y, a) {
  if (a <= 0) return;
  ctx.save();
  setFilter(ctx);
  ctx.globalAlpha = a;
  ctx.strokeStyle = CG_INK;
  ctx.lineWidth = 7;
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  ctx.moveTo(x, y + 30);
  ctx.lineTo(x + 30, y);
  ctx.lineTo(x + 60, y + 30);
  ctx.lineTo(x + 90, y);
  ctx.stroke();
  ctx.restore();
}
const FPR = 'RF Playfair 400';
const cgKey = (b, items) => items.find((w) => low(w.text) === low(b.data.keyword)) || items[items.length - 1] || { text: String(b.data.keyword || ''), at: 0.2 };

const CG_DRAW = {
  // palavra grande com o objeto 3D no lugar de uma letra; palavra pequena antes, frase embaixo
  'cg-letter'(ctx, b, lt, env, bi) {
    cgBg(ctx, lt);
    const items = beatWords(b);
    // a palavra grande é a do assunto (onde o objeto entra); a palavra-chave fica em vermelho embaixo
    const kIt = (b.data.objWord && items.find((w) => low(w.text) === low(b.data.objWord))) || cgKey(b, items);
    const ki = items.indexOf(kIt);
    const word = kIt.text.toUpperCase();
    const has = b.data.element && env.image?.(b.data.element);
    // letra redonda (o, a, 0, e) mais perto do meio da palavra vira o objeto
    let li = -1;
    if (has) {
      [...word].forEach((ch, j) => {
        if (j > 0 && 'OA0E'.includes(ch) && (li < 0 || Math.abs(j - (word.length - 1) / 2) < Math.abs(li - (word.length - 1) / 2))) li = j;
      });
    }
    const left = li >= 0 ? word.slice(0, li) : word;
    const right = li >= 0 ? word.slice(li + 1) : '';
    const widthAt = (sz) => measure(ctx, left, sz, FBK, -0.01) + (right ? measure(ctx, right, sz, FBK, -0.01) : 0) + (li >= 0 ? sz * 0.66 : 0);
    let s = 270;
    const full = widthAt(s);
    if (full > 940) s *= 940 / full;
    const lw = measure(ctx, left, s, FBK, -0.01);
    const rw = right ? measure(ctx, right, s, FBK, -0.01) : 0;
    const gap = li >= 0 ? s * 0.66 : 0;
    const x0 = 540 - (lw + gap + rw) / 2;
    const y = 960;
    // bloco cinza atrás da palavra e código de barras (como "THE FOCUS" na referência)
    const be = outCubic(prog(lt, Math.max(0, kIt.at - 0.2), 0.4));
    if (be > 0) {
      ctx.save();
      setFilter(ctx);
      ctx.fillStyle = 'rgba(160,157,154,0.55)';
      ctx.fillRect(BW - 470 * be, y - s * 0.2, 470, s * 1.15);
      ctx.restore();
      barcode(ctx, 120, y + s * 0.75, 230, 56, be);
    }
    const e = outCubic(prog(lt, kIt.at, 0.35));
    if (e > 0) {
      ctx.save();
      ctx.globalAlpha = e;
      setFilter(ctx, (1 - e) * 12);
      ctx.font = `${s}px "${FBK}"`;
      ctx.letterSpacing = `${(-0.01 * s).toFixed(1)}px`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = CG_INK;
      ctx.fillText(left, x0, y + (1 - e) * 40);
      if (right) ctx.fillText(right, x0 + lw + gap, y + (1 - e) * 40);
      ctx.restore();
    }
    if (li >= 0) objectImg(ctx, env, b.data.element, x0 + lw + gap / 2, y - s * 0.34, s * 0.98 * clamp(outBack(prog(lt, kIt.at + 0.15, 0.45))), { shadow: 'rgba(0,0,0,0.25)' });
    const pre = items.slice(Math.max(0, ki - 2), ki);
    if (pre.length) line(ctx, pre, lt, { x: x0 + 8, y: y - s * 0.8, size: 62, font: FI7, color: CG_INK, align: 'left', maxW: 700 });
    const post = items.slice(ki + 1);
    const red = post.find((w) => low(w.text) === low(b.data.keyword) && low(w.text) !== word) || (post.length > 1 ? post[post.length - 1] : null);
    if (post.length) line(ctx, post.slice(0, 6), lt, { x: 540, y: y + 120, size: 74, font: FI7, maxW: 960, color: (it) => (it === red ? CG_RED : CG_INK) });
  },
  // frase em caixa alta pequena + palavra-chave dentro da caixa de seleção; o cursor entra e clica
  'cg-select'(ctx, b, lt, env, bi) {
    cgBg(ctx, lt);
    const items = beatWords(b);
    const kIt = cgKey(b, items);
    const ki = items.indexOf(kIt);
    const pre = items.slice(0, ki);
    const post = items.slice(ki + 1);
    if (pre.length) line(ctx, pre, lt, { x: 540, y: 850, size: 54, font: FI7, color: '#3A3A3A', maxW: 900 });
    const kt = kIt.text;
    let s = 120;
    const w0 = measure(ctx, kt, s, FPR, -0.01);
    if (w0 > 860) s *= 860 / w0;
    const w = measure(ctx, kt, s, FPR, -0.01);
    const bw = w + 80;
    const bh = s * 1.2;
    const bx = 540 - bw / 2;
    const by = 890;
    const eb = outCubic(prog(lt, Math.max(0, kIt.at - 0.25), 0.35));
    if (eb > 0) {
      ctx.save();
      setFilter(ctx);
      ctx.globalAlpha = eb;
      ctx.strokeStyle = CG_INK;
      ctx.lineWidth = 3;
      ctx.setLineDash([12, 9]);
      ctx.strokeRect(bx, by, bw, bh);
      ctx.setLineDash([]);
      ctx.fillStyle = '#FFFFFF';
      for (const [cx, cy] of [[bx, by], [bx + bw, by], [bx, by + bh], [bx + bw, by + bh]]) {
        ctx.fillRect(cx - 9, cy - 9, 18, 18);
        ctx.strokeRect(cx - 9, cy - 9, 18, 18);
      }
      ctx.restore();
    }
    fxLine(ctx, [{ text: kt, at: kIt.at }], lt, { y: by + s * 0.9, size: s, font: FPR, color: CG_INK, fx: 'pop', stagger: 0, maxW: 900 });
    // cursor: entra pelo canto de baixo e clica no canto da caixa
    const ce = outCubic(prog(lt, Math.max(0, kIt.at - 0.45), 0.4));
    const ck = prog(lt, kIt.at, 0.16);
    const press = ck > 0 && ck < 1 ? 0.84 : 1;
    const tx = lerp(BW + 120, bx + bw - 6, ce);
    const ty = lerp(BH * 0.82, by + bh - 6, ce);
    if (env.image?.('real/cursor')) objectImg(ctx, env, 'real/cursor', tx + 46, ty + 50, 120 * press, { shadow: 'rgba(0,0,0,0.28)' });
    else {
      ctx.save();
      setFilter(ctx);
      ctx.translate(tx, ty);
      ctx.scale(press, press);
      ctx.fillStyle = CG_INK;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, 64);
      ctx.lineTo(16, 50);
      ctx.lineTo(28, 76);
      ctx.lineTo(40, 70);
      ctx.lineTo(28, 46);
      ctx.lineTo(48, 46);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    if (post.length) line(ctx, post, lt, { x: 540, y: by + bh + 110, size: 66, font: FGI, color: '#2A2A2A', maxW: 900 });
  },
  // rótulo no alto, círculo verde com o objeto e, embaixo, a palavra serifada circulada à mão
  'cg-circle'(ctx, b, lt, env, bi) {
    cgBg(ctx, lt);
    const items = beatWords(b);
    const kIt = cgKey(b, items);
    const ki = items.indexOf(kIt);
    // círculo tracejado se desenha e a palavra entra letra a letra dentro dele (como "Ads")
    const ce = outCubic(prog(lt, Math.max(0, kIt.at - 0.35), 0.55));
    if (ce > 0) {
      ctx.save();
      setFilter(ctx);
      ctx.strokeStyle = '#2A2A2A';
      ctx.lineWidth = 4;
      ctx.setLineDash([16, 12]);
      ctx.beginPath();
      ctx.arc(540, 900, 250, -Math.PI / 2, -Math.PI / 2 + ce * Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    let s2 = 120;
    const kw = kIt.text;
    const w = measure(ctx, kw, s2, FPR, -0.01);
    if (w > 400) s2 *= 400 / w;
    fxLine(ctx, [{ text: kw, at: kIt.at }], lt, { y: 900 + s2 * 0.34, size: s2, font: FPR, color: '#2A2A2A', fx: 'rise', stagger: 0.05, maxW: 420, ls: -0.01 });
    const pre = items.slice(Math.max(0, ki - 4), ki);
    const post = items.slice(ki + 1, ki + 6);
    if (pre.length) line(ctx, pre, lt, { x: 540, y: 560, size: 60, font: FI7, color: '#3A3A3A', maxW: 900 });
    if (post.length) line(ctx, post, lt, { x: 540, y: 1260, size: 60, font: FI7, color: '#3A3A3A', maxW: 900 });
  },
  // pequena + GRANDE serifada + pequena (como "most / Businesses / fail online") e o recorte do
  // assunto em preto e branco embaixo, centralizado e na escala do quadro
  'cg-pair'(ctx, b, lt, env, bi) {
    cgBg(ctx, lt);
    const items = beatWords(b);
    const kIt = (b.data.objWord && items.find((w) => low(w.text) === low(b.data.objWord))) || cgKey(b, items);
    const ki = items.indexOf(kIt);
    const has = b.data.element && env.image?.(b.data.element);
    const y = has ? 600 : 900;
    let s2 = 190;
    const w = measure(ctx, kIt.text, s2, FPR, -0.02);
    if (w > 860) s2 *= 860 / w;
    const kw2 = measure(ctx, kIt.text, s2, FPR, -0.02);
    fxLine(ctx, [{ text: kIt.text, at: kIt.at }], lt, { y, size: s2, font: FPR, color: '#3B3A39', fx: 'rise', stagger: 0.03, maxW: 900, ls: -0.02 });
    const pre = items.slice(Math.max(0, ki - 3), ki);
    const post = items.slice(ki + 1, ki + 6);
    if (pre.length) line(ctx, pre, lt, { x: 540 + kw2 / 2, y: y - s2 * 0.78, size: 50, font: FI7, color: '#2A2A2A', align: 'right', maxW: 700 });
    if (post.length) line(ctx, post, lt, { x: 540 - kw2 / 2 + 8, y: y + 62, size: 50, font: FI7, color: '#2A2A2A', align: 'left', maxW: 760 });
    if (has) {
      const e = outCubic(prog(lt, 0.05, 0.6));
      objectImg(ctx, env, b.data.element, 540, 1170 + (1 - e) * 260, 940, { alpha: e, filter: 'grayscale(1) contrast(1.1)', shadow: 'rgba(0,0,0,0.25)' });
    }
  },
  // marcador: frase pequena e a palavra-chave numa faixa oliva que corre por trás (como "that is marketing")
  'cg-mark'(ctx, b, lt, env, bi) {
    cgBg(ctx, lt);
    const items = beatWords(b);
    const kIt = cgKey(b, items);
    const ki = items.indexOf(kIt);
    const pre = items.slice(Math.max(0, ki - 4), ki);
    const size = 84;
    const pw = pre.length ? measure(ctx, pre.map((w) => w.text).join(' '), size, FI7, -0.03) + 22 : 0;
    const kw = measure(ctx, kIt.text, size, FI9, -0.03);
    const total = pw + kw;
    const sc = Math.min(1, 940 / total);
    const x0 = 540 - (total * sc) / 2;
    const y = 960;
    const me = outCubic(prog(lt, Math.max(0, kIt.at - 0.1), 0.35));
    if (me > 0) {
      ctx.save();
      setFilter(ctx);
      ctx.fillStyle = '#8E7C5C';
      ctx.fillRect(x0 + pw * sc - 10, y - size * sc * 0.82, (kw * sc + 20) * me, size * sc * 1.08);
      ctx.restore();
    }
    if (pre.length) line(ctx, pre, lt, { x: x0, y, size: size * sc, font: FI7, color: '#1E1E1E', align: 'left', maxW: 940 });
    line(ctx, [kIt], lt, { x: x0 + pw * sc, y, size: size * sc, font: FI9, color: '#1E1E1E', align: 'left', maxW: 940 });
    const post = items.slice(ki + 1, ki + 7);
    if (post.length) line(ctx, post, lt, { x: 540, y: y + 130, size: 56, font: FI7, color: '#3A3A3A', maxW: 900 });
  },
  // número gigante que sobe de 0 ao valor dito; objeto apagado atrás; frase em cima e embaixo
  'cg-number'(ctx, b, lt, env, bi) {
    cgBg(ctx, lt);
    objectImg(ctx, env, b.data.element, 540, 960, 780, { alpha: 0.16, shadow: 'rgba(0,0,0,0)' });
    const target = rollTarget(b);
    const v = Math.round(target * outCubic(prog(lt, 0.1, rollDur(b))));
    let s = 560;
    const w = measure(ctx, String(target), s, FI9, -0.04);
    if (w > 900) s *= 900 / w;
    const e = clamp(outBack(prog(lt, 0, 0.35)));
    ctx.save();
    setFilter(ctx);
    ctx.font = `${s}px "${FI9}"`;
    ctx.letterSpacing = `${(-0.04 * s).toFixed(1)}px`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = CG_INK;
    ctx.translate(540, 1170);
    ctx.scale(Math.max(0.001, e), Math.max(0.001, e));
    ctx.fillText(String(v), 0, 0);
    ctx.restore();
    const words = beatWords(b).filter((w2) => !/\d/.test(w2.text));
    const half = Math.ceil(words.length / 2);
    if (words.length) line(ctx, words.slice(0, half), lt, { x: 540, y: 640, size: 72, font: FI7, color: '#2B2B2B', maxW: 900 });
    if (words.length > half) line(ctx, words.slice(half), lt, { x: 540, y: 1330, size: 86, font: FGI, color: CG_INK, maxW: 900 });
  },
};

// ── premium (pasta "MOTIONS REFE.", v1.91): contador de dinheiro em número grande e limpo,
// calendário que vira as folhas até o número de dias, "palco" (silhueta que segura os objetos nas
// mãos e a câmera passeia: plano geral → close no item A → close no item B → plano geral),
// barra de busca com lupa que varre os resultados, botão → barra de progresso → check, e ícone de
// traço animado sobre degradê. Itens sempre ancorados (na mão, no cartão) e na escala do quadro.
const PM_INK = '#121214';
const pmNorm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const PM_MONEY_RE = /r\$|\breais\b|\breal\b|d[oó]lar|\$|dinheiro|grana|fatur|lucr|ganh|vend|milh[aã]o|milh[oõ]es|\bmil\b|caixa|sal[aá]rio|renda|investi/i;
const PM_SEARCH_RE = /pesquis|\bbusc|procur|google|encontr|descobr|\bachar\b|\bache[i]?\b|search/i;
const PM_DONE_RE = /resultado|pronto|conclu|termin|finaliz|carreg|process|progress|aprovad|consegu|complet|entreg|\bmeta\b|objetivo|upload|\benvi|100 ?%|funcion/i;
const PM_MULT = { mil: 1e3, k: 1e3, milhao: 1e6, milhoes: 1e6, mi: 1e6, bilhao: 1e9, bilhoes: 1e9, bi: 1e9 };

/** Valor dito na frase ("R$ 50 mil" → 50000, "1 milhão" → 1000000, "um milhão" → 1000000). */
export function moneyTarget(text) {
  const s = pmNorm(text);
  const m = s.match(/(\d[\d.,]*)\s*(mil|k|milhao|milhoes|mi|bilhao|bilhoes|bi)?\b/);
  if (!m) {
    if (/\bmeio milhao\b/.test(s)) return 500000;
    return /\bmilh(ao|oes)\b/.test(s) ? 1000000 : /\bmil\b/.test(s) ? 1000 : 0;
  }
  let n = m[1].replace(/[.,]$/, '');
  if (/^\d{1,3}(\.\d{3})+$/.test(n)) n = n.replace(/\./g, '');
  else if (/^\d{1,3}(,\d{3})+$/.test(n)) n = n.replace(/,/g, '');
  else n = n.replace(',', '.');
  let v = Number(n);
  if (!Number.isFinite(v)) return 0;
  if (m[2]) v *= PM_MULT[m[2]];
  return Math.min(999e9, Math.round(v));
}
/** É uma frase sobre dinheiro (o contador ganha o "R$")? */
export const isMoneyText = (text) => PM_MONEY_RE.test(String(text || ''));
/** Dias da frase ("30 dias" → 30, "uma semana" → 7, "3 meses" → 90, "um ano" → 365). 0 se não há. */
export function dayTarget(text) {
  const s = pmNorm(text);
  let m = s.match(/(\d+)\s*(dias?|days?)\b/);
  if (m) return Math.max(1, Math.min(365, Number(m[1])));
  m = s.match(/(\d+)\s*semanas?\b/);
  if (m) return Math.min(365, Number(m[1]) * 7);
  if (/\b(uma|1) semana\b/.test(s)) return 7;
  m = s.match(/(\d+)\s*mes(es)?\b/);
  if (m) return Math.min(365, Number(m[1]) * 30);
  if (/\b(um|1) mes\b/.test(s)) return 30;
  if (/\b(um|1) ano\b/.test(s)) return 365;
  return 0;
}
/** Número da frase quando não é dinheiro (até 1 milhão). */
function pmPlainTarget(text) {
  const v = moneyTarget(text);
  return v > 0 ? Math.min(1e6, v) : 0;
}
/** 1234567 → "1.234.567" (sem depender do idioma do servidor). */
export function pmFmt(v) {
  const s = String(Math.max(0, Math.round(v)));
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** Ícone de traço para o assunto da frase. */
const PM_ICON_OF = {
  money: 'bag', sale: 'bag', spend: 'bag', discount: 'bag', gift: 'bag', win: 'bag',
  time: 'clock', clock: 'clock', calendar: 'clock', past: 'clock', fast: 'clock', tired: 'clock',
  love: 'heart', happy: 'heart', people: 'heart', team: 'heart', chat: 'heart', talk: 'heart',
  idea: 'bulb', brain: 'bulb', think: 'bulb', learn: 'bulb', wisdom: 'bulb', magic: 'bulb', secret: 'bulb', dream: 'bulb', question: 'bulb', course: 'bulb', write: 'bulb',
  goal: 'target', strategy: 'target', best: 'target', leader: 'target', right: 'target', key: 'target',
  growth: 'chart', boom: 'chart', strength: 'chart', energy: 'chart', fire: 'chart', system: 'chart', work: 'chart',
};
export const PM_ICONS = ['bag', 'clock', 'heart', 'bulb', 'target', 'chart'];
const PM_ICON_RANK = ['bag', 'chart', 'target', 'clock', 'bulb', 'heart'];
/** Ícone da frase: o assunto mais forte (dinheiro > crescimento > meta > tempo > ideia > pessoas). */
export function pmIconFor(conceptIds, i = 0) {
  const ids = Array.isArray(conceptIds) ? conceptIds : [conceptIds];
  const icons = ids.map((id) => PM_ICON_OF[id]).filter(Boolean);
  if (icons.length) return icons.sort((a, b) => PM_ICON_RANK.indexOf(a) - PM_ICON_RANK.indexOf(b))[0];
  return ['bulb', 'target', 'chart'][i % 3];
}
const PM_GRAD = {
  bag: ['#77742A', '#F3F46E'], clock: ['#1D3478', '#5EA0F7'], heart: ['#8E1237', '#FB7590'],
  bulb: ['#8A2F0F', '#FDB872'], target: ['#43198A', '#A98BFB'], chart: ['#075A42', '#6DE6B4'],
};

/** O que vai na barra de busca: a palavra forte logo depois de "pesquisar/buscar/procurar". */
function pmQuery(chunk) {
  const i = chunk.findIndex((w) => PM_SEARCH_RE.test(clean(w)));
  const pool = (i >= 0 ? chunk.slice(i + 1) : chunk).filter((w, j, all) => wordRole(w, j, all) !== 'small' && !/^(n[aã]o|sim|e|ou|mas)$/i.test(tidy(clean(w))));
  // "google" pode ser a busca; os verbos (pesquisar, buscar…) não
  const w = pool.find((x) => !/pesquis|busc|procur|encontr|descobr|^ach/i.test(clean(x)));
  return w ? tidy(clean(w)) : '';
}

/** Tempos (relativos à batida) em que cada palavra-objeto é falada. */
function pmObjTimes(b) {
  const ws = beatWords(b);
  const dur = Math.max(1.2, b.end - b.start);
  const objs = (b.data.objs || []).slice(0, 2);
  return objs.map((o, i) => {
    const w = ws.find((x) => low(x.text) === low(o.word));
    return w ? w.at : dur * (i ? 0.62 : 0.3);
  });
}

// ── palco: silhueta de terno com as mãos para cima segurando os objetos ──
const PM_FIG = { x: 540, y: 1520, s: 0.92 };
const PM_PALM = { x: 352, y: -668 };
/** Onde fica o objeto na mão (lado -1 esquerda, 1 direita), em coordenadas do quadro. */
function pmItemAt(side, size) {
  return { x: PM_FIG.x + side * PM_PALM.x * PM_FIG.s, y: PM_FIG.y + PM_PALM.y * PM_FIG.s - size * 0.43 };
}
const PM_ITEM = 270;

/** Câmera do palco: [tempo, {cx, cy, s}] (cx, cy = ponto do quadro no centro da tela). */
export function pmStageKeys(b) {
  const dur = Math.max(1.6, b.end - b.start);
  const n = Math.min(2, (b.data.objs || []).length);
  const [ta = dur * 0.3, tb = dur * 0.62] = pmObjTimes(b);
  const WIDE = { cx: 540, cy: 1060, s: 1 };
  const INTRO = { cx: 540, cy: 860, s: 1.75 };
  const shot = (side) => { const p = pmItemAt(side, PM_ITEM); return { cx: p.x, cy: p.y + 40, s: 2.05 }; };
  const keys = [[0, INTRO], [0.6, WIDE]];
  const push = (t, v) => keys.push([Math.max(t, keys[keys.length - 1][0] + 0.25), v]);
  const A = shot(-1);
  push(ta - 0.15, WIDE);
  push(ta + 0.4, A);
  if (n >= 2) {
    const B = shot(1);
    const tB = Math.max(tb, ta + 1.0);
    push(tB - 0.15, A);
    push(tB + 0.4, B);
  }
  const tEnd = Math.min(dur - 0.15, keys[keys.length - 1][0] + 1.1);
  const last = keys[keys.length - 1][1];
  if (tEnd - 0.5 > keys[keys.length - 1][0]) {
    push(tEnd - 0.5, last);
    push(tEnd, WIDE);
  }
  return keys;
}
function pmCamAt(keys, lt) {
  if (lt <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i += 1) {
    const [t1, v1] = keys[i];
    const [t0, v0] = keys[i - 1];
    if (lt <= t1) {
      const e = inOutCubic(clamp((lt - t0) / Math.max(0.01, t1 - t0)));
      return { cx: lerp(v0.cx, v1.cx, e), cy: lerp(v0.cy, v1.cy, e), s: lerp(v0.s, v1.s, e) };
    }
  }
  return keys[keys.length - 1][1];
}

function pmPoly(ctx, pts) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fill();
}
/** Silhueta (unidades: 1000 de altura, pés em 0). `ink` = cor do corpo. */
function pmBody(ctx, ink, details) {
  ctx.fillStyle = ink;
  ctx.strokeStyle = ink;
  // pernas e sapatos
  // pernas juntas no alto (sem fresta: a luz de contorno não vaza entre elas)
  pmPoly(ctx, [[-66, -470], [1, -470], [1, -360], [-20, -22], [-64, -22]]);
  pmPoly(ctx, [[-1, -470], [66, -470], [64, -22], [20, -22], [-1, -360]]);
  roundRectPath(ctx, -104, -30, 92, 30, 14);
  ctx.fill();
  roundRectPath(ctx, 12, -30, 92, 30, 14);
  ctx.fill();
  // paletó
  ctx.beginPath();
  ctx.moveTo(-150, -770);
  ctx.quadraticCurveTo(-150, -812, -108, -818);
  ctx.lineTo(108, -818);
  ctx.quadraticCurveTo(150, -812, 150, -770);
  ctx.lineTo(116, -500);
  ctx.lineTo(124, -430);
  ctx.lineTo(-124, -430);
  ctx.lineTo(-116, -500);
  ctx.closePath();
  ctx.fill();
  // pescoço e cabeça (bloco anguloso, levemente inclinado)
  ctx.fillRect(-28, -858, 56, 50);
  pmPoly(ctx, [[-58, -1006], [62, -992], [64, -872], [36, -846], [-52, -852]]);
  // braços: ombro → cotovelo → mão aberta para cima
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 64;
  for (const sd of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(sd * 128, -770);
    ctx.lineTo(sd * 190, -610);
    ctx.lineTo(sd * 300, -650);
    ctx.stroke();
    // palma aberta (dedos para fora)
    ctx.beginPath();
    ctx.moveTo(sd * 286, -676);
    ctx.quadraticCurveTo(sd * 360, -684, sd * 420, -678);
    ctx.quadraticCurveTo(sd * 432, -672, sd * 418, -664);
    ctx.quadraticCurveTo(sd * 360, -646, sd * 300, -628);
    ctx.closePath();
    ctx.fill();
  }
  if (!details) return;
  // vinco entre as pernas
  ctx.strokeStyle = '#2A2B30';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, -440);
  ctx.lineTo(0, -360);
  ctx.stroke();
  // camisa e gravata
  ctx.fillStyle = '#EEF3F1';
  pmPoly(ctx, [[-42, -816], [42, -816], [0, -640]]);
  ctx.fillStyle = '#26B3A2';
  pmPoly(ctx, [[-13, -800], [13, -800], [19, -668], [0, -630], [-19, -668]]);
  ctx.fillStyle = '#1C8F82';
  pmPoly(ctx, [[-14, -812], [14, -812], [10, -792], [-10, -792]]);
}
function pmFigure(ctx, x, y, s, lift = 0) {
  ctx.save();
  setFilter(ctx);
  ctx.translate(x, y + lift);
  ctx.scale(s, s);
  // luz de contorno (azul-verde) de um lado, como nas referências
  ctx.save();
  ctx.translate(7, -4);
  pmBody(ctx, '#57D6C8', false);
  ctx.restore();
  pmBody(ctx, PM_INK, true);
  ctx.restore();
}

/** Ícone de traço (unidades: caixa de 100, centro em 0). */
function pmIcon(ctx, kind, lt) {
  const loop = (p) => ((lt % p) + p) % p;
  ctx.strokeStyle = '#FFFFFF';
  ctx.fillStyle = '#FFFFFF';
  ctx.lineWidth = 5.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const stroke = (fn) => { ctx.beginPath(); fn(); ctx.stroke(); };
  if (kind === 'bag') {
    // moeda cai no saco a cada 1,4 s; o saco amassa e volta
    const ph = loop(1.4);
    const fall = clamp(ph / 0.45);
    const hit = ph >= 0.45 ? Math.exp(-(ph - 0.45) * 9) * Math.sin((ph - 0.45) * 30) : 0;
    if (fall < 1) {
      ctx.save();
      ctx.globalAlpha *= 1 - fall * 0.6;
      stroke(() => ctx.arc(0, lerp(-96, -40, fall * fall), 8, 0, Math.PI * 2));
      ctx.lineWidth = 3;
      stroke(() => { ctx.moveTo(0, lerp(-96, -40, fall * fall) - 4); ctx.lineTo(0, lerp(-96, -40, fall * fall) + 4); });
      ctx.restore();
    }
    ctx.save();
    ctx.translate(0, 40);
    ctx.scale(1 + hit * 0.06, 1 - hit * 0.07);
    ctx.translate(0, -40);
    stroke(() => {
      ctx.moveTo(-15, -20);
      ctx.bezierCurveTo(-46, -2, -42, 40, 0, 40);
      ctx.bezierCurveTo(42, 40, 46, -2, 15, -20);
    });
    stroke(() => { ctx.moveTo(-17, -21); ctx.lineTo(17, -21); });
    stroke(() => { ctx.moveTo(-15, -21); ctx.lineTo(-25, -38); ctx.lineTo(25, -38); ctx.lineTo(15, -21); });
    ctx.font = `38px "${FI9}"`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('$', 0, 12);
    ctx.restore();
    // mão que segura (traço embaixo)
    stroke(() => { ctx.moveTo(-52, 30); ctx.quadraticCurveTo(-40, 52, 0, 50); ctx.quadraticCurveTo(26, 50, 44, 40); });
    stroke(() => { ctx.moveTo(-56, 20); ctx.lineTo(-56, 52); });
  } else if (kind === 'clock') {
    const spin = outCubic(clamp(lt / 1.6));
    stroke(() => ctx.arc(0, 4, 40, 0, Math.PI * 2));
    for (let k = 0; k < 12; k += 1) {
      const a = (k / 12) * Math.PI * 2;
      const r0 = k % 3 ? 34 : 30;
      ctx.lineWidth = k % 3 ? 3 : 5;
      stroke(() => { ctx.moveTo(Math.cos(a) * r0, 4 + Math.sin(a) * r0); ctx.lineTo(Math.cos(a) * 36, 4 + Math.sin(a) * 36); });
    }
    ctx.lineWidth = 5.5;
    const am = -Math.PI / 2 + spin * Math.PI * 4 + loop(60) * 0.1;
    const ah = -Math.PI / 2 + spin * Math.PI * 0.6;
    stroke(() => { ctx.moveTo(0, 4); ctx.lineTo(Math.cos(am) * 28, 4 + Math.sin(am) * 28); });
    stroke(() => { ctx.moveTo(0, 4); ctx.lineTo(Math.cos(ah) * 18, 4 + Math.sin(ah) * 18); });
    // sininhos no alto balançando
    const wob = Math.sin(lt * 18) * Math.exp(-loop(2.4) * 2) * 0.25;
    for (const sd of [-1, 1]) {
      ctx.save();
      ctx.translate(sd * 30, -38);
      ctx.rotate(sd * 0.5 + wob);
      stroke(() => ctx.arc(0, 0, 11, Math.PI, 0));
      ctx.restore();
    }
  } else if (kind === 'heart') {
    const ph = loop(1.1);
    const beat = 1 + 0.09 * (Math.exp(-((ph - 0.1) ** 2) / 0.004) + 0.6 * Math.exp(-((ph - 0.32) ** 2) / 0.004));
    ctx.save();
    ctx.scale(beat, beat);
    stroke(() => {
      ctx.moveTo(0, 38);
      ctx.bezierCurveTo(-60, -4, -34, -46, 0, -20);
      ctx.bezierCurveTo(34, -46, 60, -4, 0, 38);
    });
    ctx.restore();
    const r = (beat - 1) * 11;
    if (r > 0.05) {
      ctx.save();
      ctx.globalAlpha *= clamp(r);
      for (const a of [-2.5, -1.57, -0.64]) stroke(() => { ctx.moveTo(Math.cos(a) * 52, Math.sin(a) * 52 - 2); ctx.lineTo(Math.cos(a) * 64, Math.sin(a) * 64 - 2); });
      ctx.restore();
    }
  } else if (kind === 'bulb') {
    const glow = 0.5 + 0.5 * Math.sin(lt * 4);
    stroke(() => {
      ctx.arc(0, -12, 28, Math.PI * 0.78, Math.PI * 0.22);
      ctx.lineTo(13, 18);
      ctx.lineTo(-13, 18);
      ctx.closePath();
    });
    stroke(() => { ctx.moveTo(-12, 27); ctx.lineTo(12, 27); });
    stroke(() => { ctx.moveTo(-8, 36); ctx.lineTo(8, 36); });
    ctx.lineWidth = 3.5;
    stroke(() => { ctx.moveTo(-7, 12); ctx.lineTo(-7, -6); ctx.lineTo(-2, -12); ctx.lineTo(3, -6); ctx.lineTo(7, -12); ctx.lineTo(7, 12); });
    ctx.lineWidth = 5.5;
    for (let k = 0; k < 5; k += 1) {
      const a = -Math.PI / 2 + (k - 2) * 0.6;
      const l = 8 + glow * 6;
      stroke(() => { ctx.moveTo(Math.cos(a) * 40, -12 + Math.sin(a) * 40); ctx.lineTo(Math.cos(a) * (40 + l), -12 + Math.sin(a) * (40 + l)); });
    }
  } else if (kind === 'target') {
    for (const r of [40, 26, 12]) stroke(() => ctx.arc(0, 0, r, 0, Math.PI * 2));
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, Math.PI * 2);
    ctx.fill();
    // flecha entra pelo canto e treme ao acertar
    const fly = outCubic(clamp((lt - 0.25) / 0.35));
    const wob = lt > 0.6 ? Math.sin((lt - 0.6) * 40) * Math.exp(-(lt - 0.6) * 5) * 0.12 : 0;
    ctx.save();
    ctx.translate(lerp(60, 0, fly), lerp(-60, 0, fly));
    ctx.rotate(wob);
    stroke(() => { ctx.moveTo(0, 0); ctx.lineTo(48, -48); });
    stroke(() => { ctx.moveTo(40, -56); ctx.lineTo(48, -48); ctx.lineTo(56, -40); });
    stroke(() => { ctx.moveTo(32, -46); ctx.lineTo(40, -38); });
    ctx.restore();
  } else {
    // gráfico subindo: eixos, a linha se desenha e a seta na ponta
    stroke(() => { ctx.moveTo(-40, -40); ctx.lineTo(-40, 40); ctx.lineTo(42, 40); });
    const pts = [[-30, 24], [-10, 2], [6, 12], [34, -28]];
    const e = outCubic(clamp((lt - 0.2) / 0.9));
    const segs = pts.length - 1;
    const upto = e * segs;
    stroke(() => {
      ctx.moveTo(...pts[0]);
      for (let k = 1; k <= segs; k += 1) {
        const f = clamp(upto - (k - 1));
        if (f <= 0) break;
        ctx.lineTo(lerp(pts[k - 1][0], pts[k][0], f), lerp(pts[k - 1][1], pts[k][1], f));
      }
    });
    if (e > 0.98) stroke(() => { ctx.moveTo(22, -30); ctx.lineTo(34, -28); ctx.lineTo(32, -16); });
  }
}

/** Tempos da cena da barra de progresso (relativos), proporcionais à duração da frase. */
export function pmProgT(b) {
  const D = Math.max(2.4, b.end - b.start);
  const f = Math.min(1, D / 3.4);
  return { D, pop: 0, click: 0.75 * f, circle: 0.85 * f, bar: 1.1 * f, fill: 1.32 * f, done: D - 0.95 * f, check: D - 0.7 * f };
}

const PM_DRAW = {
  // número grande e limpo subindo até o valor (com R$ quando é dinheiro), fundo quase preto
  'pm-count'(ctx, b, lt) {
    klickBg(ctx, null, lt, 0, { halftoneColor: '#D4A860', accent: '#CC9933', dark: true });
    const text = b.data.text || '';
    const money = isMoneyText(text);
    const target = money ? moneyTarget(text) : pmPlainTarget(text);
    const dur = rollDur(b);
    const p = 1 - (1 - prog(lt, 0.15, dur)) ** 4;
    const v = Math.round(lerp(target * 0.02, target, p));
    const prefix = money ? (/d[oó]lar|us\$/i.test(text) ? 'US$ ' : 'R$ ') : '';
    const str = `${prefix}${pmFmt(v)}`;
    const strEnd = `${prefix}${pmFmt(target)}`;
    // algarismos de largura fixa: o número não "dança" enquanto sobe
    let s = 200;
    const adv = (size) => measure(ctx, '0', size, FI7, 0);
    const widthOf = (t2, size) => [...t2].reduce((a, ch) => a + (/\d/.test(ch) ? adv(size) : measure(ctx, ch, size, FI7, 0)), 0);
    const wEnd = widthOf(strEnd, s);
    if (wEnd > 940) s *= 940 / wEnd;
    const done = prog(lt, 0.15 + dur, 0.35);
    const pulse = 1 + 0.045 * Math.sin(Math.PI * done);
    const e = outCubic(prog(lt, 0, 0.3));
    const w = widthOf(str, s);
    const d = adv(s);
    ctx.save();
    setFilter(ctx, (1 - e) * 10);
    ctx.globalAlpha *= e;
    ctx.translate(540, 980);
    ctx.scale(pulse, pulse);
    ctx.font = `${s}px "${FI7}"`;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'center';
    const c = Math.round(lerp(176, 238, done));
    ctx.fillStyle = `rgb(${c},${Math.round(c * 0.95)},${Math.round(c * 0.9)})`;
    if (done > 0) { ctx.shadowColor = `rgba(255,240,220,${0.25 * done})`; ctx.shadowBlur = 40; }
    let x = -w / 2;
    for (const ch of str) {
      const cw = /\d/.test(ch) ? d : measure(ctx, ch, s, FI7, 0);
      ctx.font = `${s}px "${FI7}"`;
      ctx.fillText(ch, x + cw / 2, 0);
      x += cw;
    }
    ctx.restore();
    // fio embaixo que acompanha a subida
    ctx.save();
    setFilter(ctx);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(540 - (wEnd * Math.min(1, s / 200)) / 2, 1040, wEnd * Math.min(1, s / 200) * p, 3);
    ctx.restore();
    const words = beatWords(b).filter((w2) => !/\d|r\$|^\$/i.test(w2.text) && !/^(mil|milh[aã]o|milh[oõ]es|reais)$/i.test(low(w2.text)));
    if (words.length) line(ctx, words.slice(0, 7), lt, { x: 540, y: 1150, size: 54, font: FI7, color: '#8A837C', maxW: 900 });
  },
  // calendário: as folhas viram de 1 até o número de dias, com sombra macia
  'pm-calendar'(ctx, b, lt) {
    klickBg(ctx, '#FBF9F5', lt, 1, { halftoneColor: '#D4A860', accent: '#CC9933' });
    const N = dayTarget(b.data.text) || 30;
    const dur = Math.max(0.9, (b.end - b.start) * 0.6);
    const f = 1 + (N - 1) * outCubic(prog(lt, 0.4, dur));
    const cur = Math.min(N, Math.floor(f));
    const ph = cur >= N ? 0 : f - cur;
    const next = Math.min(N, cur + 1);
    const cx = 540;
    const cy = 900;
    const W2 = 520;
    const H2 = 250; // meia altura
    const ent = clamp(outBack(prog(lt, 0, 0.45)));
    const out = prog(lt, b.end - b.start - 0.35, 0.3);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(Math.max(0.001, ent), Math.max(0.001, ent));
    ctx.globalAlpha *= 1 - out;
    // sombra e argolas
    ctx.save();
    setFilter(ctx);
    ctx.shadowColor = 'rgba(0,0,0,0.22)';
    ctx.shadowBlur = 70;
    ctx.shadowOffsetY = 40;
    ctx.fillStyle = '#D9D9DC';
    roundRectPath(ctx, -W2 / 2 + 18, -H2 - 46, W2 - 36, 90, 26);
    ctx.fill();
    ctx.restore();
    ctx.save();
    setFilter(ctx);
    ctx.fillStyle = '#F4F4F6';
    for (const sd of [-1, 1]) { ctx.beginPath(); ctx.arc(sd * 110, -H2 - 16, 13, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
    const digits = String(N).length;
    const fs = Math.min(300, (W2 * 0.78) / (digits * 0.62));
    const half = (num, which, sy, shade) => {
      const top = which === 'top';
      ctx.save();
      setFilter(ctx);
      ctx.scale(1, Math.max(0.001, sy));
      ctx.beginPath();
      if (top) ctx.rect(-W2 / 2 - 2, -H2 - 2, W2 + 4, H2 + 2);
      else ctx.rect(-W2 / 2 - 2, 0, W2 + 4, H2 + 80);
      ctx.clip();
      if (!top) { ctx.shadowColor = 'rgba(0,0,0,0.25)'; ctx.shadowBlur = 50; ctx.shadowOffsetY = 30; }
      ctx.fillStyle = top ? '#E0442D' : '#F45A3F';
      roundRectPath(ctx, -W2 / 2, -H2, W2, H2 * 2, 44);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.font = `${fs}px "${FI7}"`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(String(num), 0, fs * 0.04);
      if (shade > 0) { ctx.fillStyle = `rgba(0,0,0,${(shade * 0.35).toFixed(3)})`; ctx.fillRect(-W2 / 2, -H2, W2, H2 * 2); }
      ctx.restore();
    };
    // fixo: metade de cima já com o próximo número, de baixo com o atual; a folha vira por cima
    half(cur >= N ? N : next, 'top', 1, 0);
    half(cur, 'bottom', 1, 0);
    if (cur < N) {
      if (ph < 0.5) half(cur, 'top', 1 - ph * 2, ph);
      else half(next, 'bottom', ph * 2 - 1, 1 - ph);
    }
    // dobra no meio
    ctx.save();
    setFilter(ctx);
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(-W2 / 2, -2, W2, 4);
    ctx.restore();
    ctx.restore();
    const lab = N === 1 ? 'DIA' : 'DIAS';
    const le = outCubic(prog(lt, 0.3, 0.4));
    ctx.save();
    setFilter(ctx, (1 - le) * 8);
    ctx.globalAlpha *= le * (1 - out);
    ctx.font = `68px "${FI9}"`;
    ctx.letterSpacing = '14px';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#1A1A1C';
    ctx.fillText(lab, 540, 1290);
    ctx.restore();
    const words = beatWords(b).filter((w2) => !/\d/.test(w2.text) && !/^(dias?|semanas?|m[eê]s(es)?|anos?)$/i.test(low(w2.text)));
    if (words.length) line(ctx, words.slice(0, 8), lt, { x: 540, y: 1390, size: 52, font: FI7, color: '#6B6B70', maxW: 900, alpha: 1 - out });
  },
  // palco: a silhueta segura os objetos nas mãos e a câmera vai de um para o outro
  'pm-stage'(ctx, b, lt, env) {
    klickBg(ctx, '#F0EDE6', lt, 2, { halftoneColor: '#D4A860', accent: '#CC9933' });
    const keys = pmStageKeys(b);
    const cam = pmCamAt(keys, lt);
    const prev = pmCamAt(keys, lt - 1 / 30);
    // desfoque de movimento proporcional à velocidade da câmera
    const speed = Math.hypot(cam.cx - prev.cx, cam.cy - prev.cy) * cam.s + Math.abs(cam.s - prev.s) * 600;
    FOCUS += Math.min(7, speed * 0.06);
    ctx.save();
    ctx.translate(540, 960);
    ctx.scale(cam.s, cam.s);
    ctx.translate(-cam.cx, -cam.cy);
    // luz atrás e sombra no chão
    ctx.save();
    setFilter(ctx);
    const g = ctx.createRadialGradient(540, 1000, 60, 540, 1000, 760);
    g.addColorStop(0, 'rgba(255,255,255,0.85)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-400, -400, BW + 800, BH + 800);
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.beginPath();
    ctx.ellipse(540, PM_FIG.y + 4, 230, 26, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    const lift = (1 - outCubic(prog(lt, 0, 0.55))) * 420;
    pmFigure(ctx, PM_FIG.x, PM_FIG.y, PM_FIG.s, lift);
    const objs = (b.data.objs || []).slice(0, 2);
    const times = pmObjTimes(b);
    objs.forEach((o, i) => {
      const side = i ? 1 : -1;
      const at = Math.min(0.55 + i * 0.12, times[i] - 0.2);
      const e = clamp(outBack(prog(lt, Math.max(0.3, at), 0.45)));
      if (e <= 0) return;
      const p = pmItemAt(side, PM_ITEM);
      const bob = Math.sin(lt * 2.2 + i * 1.7) * 5;
      objectImg(ctx, env, o.el, p.x, p.y + lift + bob - (1 - e) * 30, PM_ITEM * e, { shadow: 'rgba(0,0,0,0.28)' });
      // etiqueta com a palavra quando a câmera chega no item
      const le = outCubic(prog(lt, times[i] + 0.1, 0.3)) * clamp((cam.s - 1.4) / 0.5);
      if (le > 0.01 && o.word) {
        const label = String(o.word).toUpperCase();
        ctx.save();
        setFilter(ctx);
        ctx.globalAlpha *= le;
        ctx.font = `30px "${FI9}"`;
        ctx.letterSpacing = '3px';
        const lw = ctx.measureText(label).width + 40;
        const ly = p.y - PM_ITEM * 0.62 - (1 - le) * 14;
        ctx.fillStyle = PM_INK;
        roundRectPath(ctx, p.x - lw / 2, ly - 26, lw, 52, 26);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, p.x + 1.5, ly + 2);
        ctx.restore();
      }
    });
    ctx.restore();
  },
  // barra de busca: a palavra é digitada, os resultados entram e a lupa varre até achar
  'pm-search'(ctx, b, lt) {
    klickBg(ctx, '#FAFAF7', lt, 3, { halftoneColor: '#D4A860', accent: '#CC9933' });
    const BLUE = '#2430D6';
    const kw = String(b.data.query || b.data.keyword || '').slice(0, 22);
    const typeAt = 0.25;
    const nType = Math.floor(clamp((lt - typeAt) / 0.07, 0, kw.length));
    // campo de busca
    const fe = clamp(outBack(prog(lt, 0, 0.4)));
    ctx.save();
    ctx.translate(540, 700);
    ctx.scale(fe, fe);
    setFilter(ctx);
    ctx.shadowColor = 'rgba(20,20,60,0.14)';
    ctx.shadowBlur = 40;
    ctx.shadowOffsetY = 14;
    ctx.fillStyle = '#FFFFFF';
    roundRectPath(ctx, -420, -64, 840, 128, 64);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = '#E2E3EA';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = '#9A9AA6';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(-352, -6, 20, 0, Math.PI * 2);
    ctx.moveTo(-338, 8);
    ctx.lineTo(-322, 24);
    ctx.stroke();
    let size = 58;
    const tw = measure(ctx, kw, size, FI7, -0.01);
    if (tw > 620) size *= 620 / tw;
    ctx.font = `${size}px "${FI7}"`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#18181C';
    const shown = kw.slice(0, nType);
    ctx.fillText(shown, -290, 4);
    const cw = measure(ctx, shown, size, FI7, -0.01);
    if (Math.floor(lt * 2.4) % 2 === 0 && lt < 2.6) { ctx.fillStyle = BLUE; ctx.fillRect(-290 + cw + 6, -30, 5, 64); }
    ctx.restore();
    // resultados: cartões com miniatura e linhas cinza
    const cards = [880, 1050, 1220];
    const tSweep = typeAt + kw.length * 0.07 + 0.3;
    const pick = 1;
    const hl = outCubic(prog(lt, tSweep + 1.45, 0.3));
    const drawCards = () => {
      cards.forEach((y, i) => {
        const e = outCubic(prog(lt, tSweep - 0.25 + i * 0.1, 0.35));
        if (e <= 0) return;
        ctx.save();
        ctx.globalAlpha *= e;
        ctx.translate(0, (1 - e) * 40);
        setFilter(ctx);
        const on = i === pick ? hl : 0;
        ctx.fillStyle = '#FFFFFF';
        ctx.shadowColor = 'rgba(20,20,60,0.08)';
        ctx.shadowBlur = 24;
        roundRectPath(ctx, 130, y - 62, 820, 124, 20);
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.strokeStyle = on ? `rgba(36,48,214,${on.toFixed(2)})` : '#ECECF1';
        ctx.lineWidth = on ? 5 : 2.5;
        ctx.stroke();
        ctx.fillStyle = on ? `rgba(36,48,214,${(0.18 + on * 0.6).toFixed(2)})` : '#DCDCE2';
        roundRectPath(ctx, 158, y - 38, 76, 76, 12);
        ctx.fill();
        const widths = [560, 420, 260];
        widths.forEach((w, j) => {
          ctx.fillStyle = on && j === 0 ? BLUE : '#DCDCE2';
          roundRectPath(ctx, 262, y - 34 + j * 26, w * (j === 0 ? 1 : 0.9), j === 0 ? 16 : 12, 6);
          ctx.fill();
        });
        ctx.restore();
      });
    };
    drawCards();
    // lupa: varre os cartões e para no escolhido (com a lente aumentando o que está embaixo)
    const path = [[820, 860], [300, 900], [760, 1060], [560, 1050]];
    const sp = prog(lt, tSweep, 1.4);
    if (lt > tSweep - 0.2) {
      const seg = Math.min(path.length - 2, Math.floor(sp * (path.length - 1)));
      const f = inOutCubic(sp * (path.length - 1) - seg);
      const mx = lerp(path[seg][0], path[seg + 1][0], f);
      const my = lerp(path[seg][1], path[seg + 1][1], f);
      const me = outBack(prog(lt, tSweep - 0.2, 0.35));
      const R = 74 * clamp(me, 0, 1.2) * (1 + hl * 0.12);
      if (R > 1) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(mx, my, R, 0, Math.PI * 2);
        ctx.clip();
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(mx - R, my - R, R * 2, R * 2);
        ctx.translate(mx, my);
        ctx.scale(1.45, 1.45);
        ctx.translate(-mx, -my);
        drawCards();
        ctx.restore();
        ctx.save();
        setFilter(ctx);
        ctx.strokeStyle = BLUE;
        ctx.lineCap = 'round';
        ctx.lineWidth = 14;
        ctx.beginPath();
        ctx.arc(mx, my, R, 0, Math.PI * 2);
        ctx.stroke();
        ctx.lineWidth = 22;
        ctx.beginPath();
        ctx.moveTo(mx + R * 0.72, my + R * 0.72);
        ctx.lineTo(mx + R * 1.45, my + R * 1.45);
        ctx.stroke();
        ctx.restore();
      }
    }
    const rest = beatWords(b);
    if (rest.length) line(ctx, rest.slice(0, 8), lt, { x: 540, y: 1460, size: 52, font: FI7, color: '#55555E', maxW: 900 });
  },
  // botão → bolinha → barra de progresso com etiqueta de % → check verde
  'pm-progress'(ctx, b, lt) {
    const T = pmProgT(b);
    const ok = outCubic(prog(lt, T.done, 0.3));
    klickBg(ctx, null, lt, 4, { halftoneColor: '#6080CC', accent: '#2244AA', dark: true });
    if (ok > 0) {
      ctx.save();
      setFilter(ctx);
      ctx.globalAlpha = ok * 0.4;
      ctx.fillStyle = '#0B5A1C';
      ctx.fillRect(-200, -200, BW + 400, BH + 400);
      ctx.restore();
    }
    const BLUE = '#2B5BFF';
    const kw = String(b.data.keyword || 'enviar').toUpperCase().slice(0, 18);
    const cy = 900;
    // tudo 30% maior, a partir do centro do botão
    ctx.save();
    ctx.translate(540, cy);
    ctx.scale(1.3, 1.3);
    ctx.translate(-540, -cy);
    const pop = clamp(outBack(prog(lt, 0, 0.4)));
    const press = lt > T.click - 0.06 && lt < T.click + 0.12 ? 0.94 : 1;
    const toCircle = inOutCubic(prog(lt, T.circle, 0.25));
    const toBar = inOutCubic(prog(lt, T.bar, 0.25));
    const fill = inOutCubic(prog(lt, T.fill, Math.max(0.6, T.done - T.fill - 0.1)));
    const toDone = inOutCubic(prog(lt, T.done, 0.25));
    ctx.save();
    setFilter(ctx);
    ctx.font = `64px "${FI9}"`;
    const bw0 = Math.min(820, ctx.measureText(kw).width + 220);
    let w = lerp(bw0, 150, toCircle);
    let h = lerp(130, 150, toCircle);
    w = lerp(w, 720, toBar);
    h = lerp(h, 34, toBar);
    w = lerp(w, 230, toDone);
    h = lerp(h, 230, toDone);
    ctx.translate(540, cy);
    ctx.scale(pop * press, pop * press);
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 40;
    ctx.shadowOffsetY = 18;
    const base = toBar > 0.5 && toDone < 0.5 ? '#FFFFFF' : toDone >= 0.5 ? '#25E25A' : BLUE;
    ctx.fillStyle = base;
    roundRectPath(ctx, -w / 2, -h / 2, w, h, Math.min(h / 2, w / 2));
    ctx.fill();
    ctx.shadowColor = 'transparent';
    if (toBar > 0.5 && toDone < 0.5) {
      ctx.fillStyle = BLUE;
      roundRectPath(ctx, -w / 2, -h / 2, Math.max(h, w * fill), h, h / 2);
      ctx.fill();
    }
    if (toCircle < 0.6) {
      ctx.globalAlpha *= 1 - toCircle / 0.6;
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      let fs = 64;
      const tw = ctx.measureText(kw).width;
      if (tw > bw0 - 200) fs *= (bw0 - 200) / tw;
      ctx.font = `${fs}px "${FI9}"`;
      ctx.fillText(kw, 34, 4);
      // seta para cima dentro de uma nuvem simplificada
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const ix = -bw0 / 2 + 70;
      ctx.beginPath();
      ctx.moveTo(ix, 22);
      ctx.lineTo(ix, -18);
      ctx.moveTo(ix - 16, -4);
      ctx.lineTo(ix, -20);
      ctx.lineTo(ix + 16, -4);
      ctx.stroke();
    }
    ctx.restore();
    // etiqueta de % acompanhando o preenchimento
    if (toBar > 0.9 && toDone < 0.3) {
      const pct = Math.round(fill * 100);
      const tx = 540 - 360 + 720 * fill;
      ctx.save();
      setFilter(ctx);
      ctx.globalAlpha *= clamp((toBar - 0.9) * 10) * (1 - toDone / 0.3);
      ctx.fillStyle = '#F0336E';
      roundRectPath(ctx, tx - 54, cy - 104, 108, 54, 12);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(tx - 10, cy - 51);
      ctx.lineTo(tx, cy - 36);
      ctx.lineTo(tx + 10, cy - 51);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `30px "${FI9}"`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${pct}%`, tx, cy - 76);
      ctx.restore();
    }
    // check se desenhando
    const ce = outCubic(prog(lt, T.check, 0.35));
    if (ce > 0) {
      ctx.save();
      setFilter(ctx);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 26;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const pts = [[-52, 4], [-14, 42], [56, -36]];
      const l1 = Math.hypot(38, 38);
      const l2 = Math.hypot(70, 78);
      const L = (l1 + l2) * ce;
      ctx.beginPath();
      ctx.moveTo(540 + pts[0][0], cy + pts[0][1]);
      if (L <= l1) ctx.lineTo(540 + lerp(pts[0][0], pts[1][0], L / l1), cy + lerp(pts[0][1], pts[1][1], L / l1));
      else {
        ctx.lineTo(540 + pts[1][0], cy + pts[1][1]);
        const f2 = (L - l1) / l2;
        ctx.lineTo(540 + lerp(pts[1][0], pts[2][0], f2), cy + lerp(pts[1][1], pts[2][1], f2));
      }
      ctx.stroke();
      ctx.restore();
      const words = beatWords(b);
      line(ctx, words.slice(0, 8).map((w2) => ({ ...w2, at: Math.max(w2.at, T.check) })), lt, { x: 540, y: 1150, size: 60, font: FI9, color: '#FFFFFF', maxW: 700 });
    }
    // cursor que entra e clica no botão
    const ce2 = outCubic(prog(lt, 0.2, T.click - 0.2));
    const cOut = prog(lt, T.circle + 0.2, 0.3);
    if (ce2 > 0 && cOut < 1) {
      const x = lerp(860, 600, ce2);
      const y = lerp(1250, cy + 20, ce2) + (cOut > 0 ? cOut * 300 : 0);
      ctx.save();
      setFilter(ctx);
      ctx.globalAlpha *= 1 - cOut;
      ctx.translate(x, y);
      ctx.scale(press < 1 ? 0.9 : 1, press < 1 ? 0.9 : 1);
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, 64);
      ctx.lineTo(16, 50);
      ctx.lineTo(28, 76);
      ctx.lineTo(40, 70);
      ctx.lineTo(28, 46);
      ctx.lineTo(48, 46);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  },
  // ícone de traço branco sobre degradê, com animação curta (moeda, ponteiros, batida, luz, flecha, gráfico)
  'pm-icon'(ctx, b, lt) {
    const kind = PM_ICONS.includes(b.data.icon) ? b.data.icon : 'bulb';
    const [c0] = PM_GRAD[kind];
    klickBg(ctx, null, lt, 5, { halftoneColor: '#D4A860', accent: c0, dark: true });
    const e = clamp(outBack(prog(lt, 0, 0.5)));
    ctx.save();
    setFilter(ctx);
    ctx.translate(540, 860);
    ctx.scale(4.1 * e, 4.1 * e);
    ctx.rotate((1 - e) * -0.2);
    pmIcon(ctx, kind, lt);
    ctx.restore();
    const [pre, key, post] = splitAtKey(b);
    if (key.length) fxLine(ctx, key.map((k2) => ({ ...k2, text: k2.text.toUpperCase() })), lt, { y: 1300, size: 120, font: FI9, color: '#FFFFFF', fx: 'rise', stagger: 0.03, maxW: 920 });
    const rest = [...pre, ...post];
    if (rest.length) line(ctx, rest.slice(0, 8), lt, { x: 540, y: 1410, size: 52, font: FI7, color: 'rgba(255,255,255,0.88)', maxW: 900 });
  },
};

/** Sons do estilo premium (contagem, folhas virando, câmera, digitação, clique, sucesso). */
function premiumSfx(b, i, add) {
  const kw = (b.words || []).find((w) => low(w.w) === low(b.data.keyword));
  if (b.type === 'pm-count') {
    const dur = rollDur(b);
    for (let k = 1; k <= 14; k += 1) add(b.start + 0.15 + dur * (1 - (1 - k / 14) ** (1 / 4)) * 0.98, 'rl-tick', 0.28, 'contagem');
    add(b.start + 0.15 + dur, isMoneyText(b.data.text) ? 'cash' : 'cg-ding', 0.5, 'valor final');
  } else if (b.type === 'pm-calendar') {
    const N = dayTarget(b.data.text) || 30;
    const dur = Math.max(0.9, (b.end - b.start) * 0.6);
    const n = Math.min(12, N - 1);
    for (let k = 1; k <= n; k += 1) {
      const j = (k / n) * (N - 1);
      add(b.start + 0.4 + dur * (1 - (1 - j / Math.max(1, N - 1)) ** (1 / 3)), 'bk-slice', 0.3, 'folha');
    }
    add(b.start + 0.4 + dur, 'mi-ding', 0.4, 'dia final');
  } else if (b.type === 'pm-stage') {
    const keys = pmStageKeys(b);
    for (let k = 1; k < keys.length; k += 1) {
      const a = keys[k - 1][1];
      const z = keys[k][1];
      if (k > 1 && (a.cx !== z.cx || a.s !== z.s)) add(b.start + keys[k - 1][0], 'cn-whoosh', 0.3, 'câmera');
    }
    (b.data.objs || []).slice(0, 2).forEach((_, j) => add(b.start + 0.55 + j * 0.12, 'cg-pop', 0.4, 'objeto na mão'));
  } else if (b.type === 'pm-search') {
    const q = String(b.data.query || b.data.keyword || '').slice(0, 22);
    for (let k = 0; k < Math.min(10, q.length); k += 1) add(b.start + 0.25 + k * 0.07, 'cn-key', 0.3, 'digitando');
    const tS = 0.25 + q.length * 0.07 + 0.3;
    add(b.start + tS, 'cn-whoosh', 0.25, 'lupa');
    add(b.start + tS + 1.45, 'mi-tick', 0.4, 'achou');
  } else if (b.type === 'pm-progress') {
    const T = pmProgT(b);
    add(b.start + T.click, 'cg-click', 0.5, 'clique');
    add(b.start + T.fill, 'mi-rise', 0.35, 'carregando');
    add(b.start + T.check, 'mi-ding', 0.5, 'pronto');
  } else if (b.type === 'pm-icon') {
    add(b.start + 0.05, 'cg-pop', 0.45, 'ícone');
    if (b.data.icon === 'bag') [0.45, 1.85].forEach((t) => { if (t < b.end - b.start) add(b.start + t, 'coin', 0.35, 'moeda'); });
    if (kw && kw.t - b.start > 0.3) add(kw.t, 'mi-pop', 0.3, 'palavra');
  }
}

// ── Reel editado (o "depois" das referências de pessoa falando): telas cheias CURTAS só nos
// momentos fortes — fundo escuro com texto condensado enorme brilhando, cinza claro com grade e a
// palavra dourada em serifa itálica, "?" gigante, cartão de vidro com lista sobre bolhas
// vermelhas, número gigante vermelho. Entrada e saída com clarão de luz laranja.
const RE_GOLD = '#E8B931';
const RE_RED = '#E5262A';
const FPF = 'RF Playfair 900i';
const FAN = 'RF Anton';
/** Tipo da cena do reel (rodízio; número e lista quando a frase pede). */
export function reelType({ i = 0, num = false, keys = [], text = '', prev = null }) {
  if (num && prev !== 're-number') return 're-number';
  if (/\?|\b(por ?que|como|quem|qual)\b/i.test(text) && prev !== 're-question') return 're-question';
  // lista só em enumeração de verdade (4+ palavras fortes ou vírgulas)
  if ((keys.length >= 4 || (text.match(/,/g) || []).length >= 2) && prev !== 're-list') return 're-list';
  const rot = ['re-dark', 're-light', 're-dark', 're-question'];
  const t = rot[i % rot.length];
  return t === prev ? rot[(i + 1) % rot.length] : t;
}
function reFlash(ctx, lt, dur) {
  // clarão de luz quente (filme queimando) na entrada e na saída
  const a = Math.max(1 - clamp(lt / 0.32), clamp((lt - (dur - 0.22)) / 0.22));
  if (a <= 0.01) return;
  ctx.save();
  setFilter(ctx);
  ctx.globalCompositeOperation = 'screen';
  const g = ctx.createLinearGradient(0, 0, BW * 0.4, BH);
  g.addColorStop(0, `rgba(255,214,120,${(0.95 * a).toFixed(3)})`);
  g.addColorStop(0.45, `rgba(255,120,40,${(0.8 * a).toFixed(3)})`);
  g.addColorStop(1, `rgba(180,30,20,${(0.35 * a).toFixed(3)})`);
  ctx.fillStyle = g;
  ctx.fillRect(-200, -200, BW + 400, BH + 400);
  ctx.restore();
}
function reDarkBg(ctx, warm = true) {
  klickBg(ctx, null, 0, 0, { halftoneColor: warm ? '#CC6644' : '#888899', accent: warm ? '#CC4422' : '#555566', dark: true });
}
/** Texto condensado enorme (Anton), em até 2 linhas, com brilho. */
function reBig(ctx, text, lt, at, { y = 900, color = '#FFFFFF', glow = 'rgba(255,255,255,0.55)', maxW = 1020, size = 520 } = {}) {
  const words = String(text || '').toUpperCase().split(' ').filter(Boolean);
  if (!words.length) return;
  const lines = words.length > 2 ? [words.slice(0, Math.ceil(words.length / 2)).join(' '), words.slice(Math.ceil(words.length / 2)).join(' ')] : [words.join(' ')];
  const e = outCubic(prog(lt, at, 0.4));
  if (e <= 0) return;
  let s = size;
  for (const ln of lines) { const w = measure(ctx, ln, s, FAN, 0); if (w > maxW) s *= maxW / w; }
  ctx.save();
  setFilter(ctx, (1 - e) * 14);
  ctx.globalAlpha *= e;
  ctx.translate(540, y);
  const sc = lerp(1.18, 1, e);
  ctx.scale(sc, sc);
  ctx.font = `${s}px "${FAN}"`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = glow;
  ctx.shadowBlur = 50;
  ctx.fillStyle = color;
  lines.forEach((ln, i) => ctx.fillText(ln, 0, (i - (lines.length - 1) / 2) * s * 0.95));
  ctx.restore();
}
/** Frase pequena + palavra-chave grande em serifa itálica dourada (como "A influência é a nova / moeda"). */
function reGoldPair(ctx, b, lt, { y = 960, small = '#1D1D1F', kwColor = RE_GOLD } = {}) {
  const [pre, key, post] = splitAtKey(b);
  const head = [...pre];
  if (head.length) line(ctx, head, lt, { x: 540, y: y - 130, size: 58, font: FI7, color: small, maxW: 900, ls: -0.03 });
  if (key.length) {
    const k = key[0];
    const e = outCubic(prog(lt, k.at - 0.04, 0.45));
    if (e > 0) {
      let s = 230;
      const w = measure(ctx, k.text, s, FPF, -0.02);
      if (w > 940) s *= 940 / w;
      ctx.save();
      setFilter(ctx, (1 - e) * 10);
      ctx.globalAlpha *= e;
      ctx.translate(540, y + 40 + (1 - e) * 30);
      ctx.font = `${s}px "${FPF}"`;
      ctx.letterSpacing = `${(-0.02 * s).toFixed(1)}px`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.shadowColor = 'rgba(232,185,49,0.45)';
      ctx.shadowBlur = 40;
      const g = ctx.createLinearGradient(0, -s * 0.7, 0, s * 0.1);
      g.addColorStop(0, '#F6D774');
      g.addColorStop(1, kwColor);
      ctx.fillStyle = g;
      ctx.fillText(k.text, 0, 0);
      ctx.restore();
    }
  }
  if (post.length) line(ctx, post, lt, { x: 540, y: y + 150, size: 52, font: FI7, color: small, maxW: 900, ls: -0.03 });
}
const RE_DRAW = {
  // escuro quente: frase-chave condensada enorme, branca e brilhando; objeto do assunto no meio
  're-dark'(ctx, b, lt, env) {
    reDarkBg(ctx);
    const [, key] = splitAtKey(b);
    const kt = key[0]?.at ?? 0.1;
    const words = beatWords(b);
    // frase curta inteira; longa: o trecho final que termina na palavra-chave (até 3 palavras seguidas)
    const ki = Math.max(0, words.findIndex((w) => low(w.text) === low(b.data.keyword)));
    const strong = words.length <= 4 ? words.map((w) => w.text).join(' ') : words.slice(Math.max(0, ki - 2), ki + 1).map((w) => w.text).join(' ');
    reBig(ctx, strong, lt, Math.min(0.15, kt), { y: 880 });
    if (b.data.element) {
      const e = clamp(outBack(prog(lt, Math.max(0.2, kt), 0.5)));
      objectImg(ctx, env, b.data.element, 540, 900, 380 * e, { shadow: 'rgba(0,0,0,0.5)', rot: Math.sin(lt * 2) * 0.05 });
    }
    reFlash(ctx, lt, b.end - b.start);
  },
  // cinza claro com grade: frase pequena escura e a palavra-chave dourada em serifa itálica
  're-light'(ctx, b, lt) {
    klickBg(ctx, '#EBEAE8', lt, 1, { halftoneColor: '#D4A060', accent: RE_GOLD });
    reGoldPair(ctx, b, lt, { y: 960 });
    reFlash(ctx, lt, b.end - b.start);
  },
  // quase preto com "?" gigante apagado atrás; frase pequena branca e a palavra dourada
  're-question'(ctx, b, lt) {
    reDarkBg(ctx, false);
    ctx.save();
    setFilter(ctx, 6);
    ctx.globalAlpha = 0.16;
    ctx.font = `1300px "${FPF}"`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('?', 540 + Math.sin(lt * 0.8) * 10, 1000);
    ctx.restore();
    reGoldPair(ctx, b, lt, { y: 1000, small: 'rgba(255,255,255,0.9)' });
    reFlash(ctx, lt, b.end - b.start);
  },
  // bolhas vermelhas desfocadas; cartão de vidro com título vermelho condensado e lista
  're-list'(ctx, b, lt) {
    reDarkBg(ctx);
    ctx.save();
    setFilter(ctx, 18);
    for (const [x, y, r] of [[160, 420, 260], [960, 760, 300], [220, 1480, 280], [900, 1650, 200]]) {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(229,38,42,0.85)');
      g.addColorStop(1, 'rgba(229,38,42,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x + Math.sin(lt + x) * 12, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    const e = clamp(outBack(prog(lt, 0, 0.5)));
    ctx.save();
    setFilter(ctx);
    ctx.translate(540, 960);
    ctx.rotate(-0.05 * (1 - e) - 0.02);
    ctx.scale(lerp(0.9, 1, e), lerp(0.9, 1, e));
    ctx.globalAlpha *= e;
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 2;
    roundRectPath(ctx, -360, -380, 720, 760, 28);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    reBig(ctx, b.data.keyword, lt, 0.1, { y: 760, color: RE_RED, glow: 'rgba(229,38,42,0.7)', size: 240, maxW: 640 });
    const items = (b.data.keys || []).filter((k) => low(k) !== low(b.data.keyword)).slice(0, 4);
    const ws = beatWords(b);
    items.forEach((it, j) => {
      const w = ws.find((x) => low(x.text) === low(it));
      line(ctx, [{ text: `- ${it}`, at: w ? w.at : 0.3 + j * 0.25 }], lt, { x: 240, y: 920 + j * 80, size: 54, font: FI7, color: '#FFFFFF', align: 'left', maxW: 600 });
    });
    reFlash(ctx, lt, b.end - b.start);
  },
  // número gigante vermelho brilhando sobre o escuro; o resto da frase pequeno embaixo
  're-number'(ctx, b, lt) {
    reDarkBg(ctx);
    const m = String(b.data.text || '').match(/\d[\d.,]*%?/);
    const n = m ? m[0] : b.data.keyword;
    const nw = beatWords(b).find((w) => /\d/.test(w.text));
    reBig(ctx, n, lt, nw ? Math.max(0, nw.at - 0.05) : 0.1, { y: 880, color: RE_RED, glow: 'rgba(229,38,42,0.8)', size: 620, maxW: 860 });
    const rest = beatWords(b).filter((w) => !/\d/.test(w.text));
    if (rest.length) line(ctx, rest.slice(0, 7), lt, { x: 540, y: 1320, size: 58, font: FI7, color: 'rgba(255,255,255,0.88)', maxW: 900 });
    reFlash(ctx, lt, b.end - b.start);
  },
};


// ── VOX (colagem editorial de papel, regras do "vox-style-video"): um só mundo de papel creme
// com grão e retícula; recortes em preto e branco com borda de papel; etiquetas curtas carimbadas
// (assentam com um leve exagero); círculo e seta desenhados à mão; anéis de radar; documento
// colado com marca-texto; a frase anterior fica atrás, desfocada (foco de rack). Movimento calmo:
// papel desliza, nada de zoom rápido nem brilho. Paleta: creme, tinta, coral, marinho, sálvia e
// um amarelo contido.
const VX = { paper: '#EFE7D6', paper2: '#E6DCC6', ink: '#1C1B19', red: '#B8322A', coral: '#D9735F', navy: '#2F4366', sage: '#8FA58A', yellow: '#E9C25B', card: '#F8F3E8' };
const FVX = 'RF Anton';
const FVS = 'RF Garamond 400i';
const FVB = 'RF Garamond 700';
function vxBg(ctx, lt, bi) {
  ctx.save();
  setFilter(ctx);
  ctx.fillStyle = VX.paper;
  ctx.fillRect(-200, -200, BW + 400, BH + 400);
  // luz suave no meio e borda mais escura (papel impresso)
  const g = ctx.createRadialGradient(540, 880, 120, 540, 960, 1250);
  g.addColorStop(0, 'rgba(255,250,238,0.55)');
  g.addColorStop(1, 'rgba(120,100,70,0.22)');
  ctx.fillStyle = g;
  ctx.fillRect(-200, -200, BW + 400, BH + 400);
  // tiras de papel colorido nas bordas (deslizam devagar: paralaxe do papel)
  const d = Math.sin(lt * 0.6 + bi) * 6;
  const strip = (x, y, w, h, rot, color, a) => { ctx.save(); ctx.globalAlpha = a; ctx.translate(x + d, y); ctx.rotate(rot); ctx.fillStyle = color; ctx.fillRect(-w / 2, -h / 2, w, h); ctx.restore(); };
  strip(-40, 1180 + bi * 37 % 160, 420, 120, -0.08, VX.sage, 0.55);
  strip(BW + 30, 1540 - bi * 53 % 260, 460, 140, 0.06, VX.navy, 0.42);
  strip(BW - 60, 170, 260, 70, -0.12, VX.coral, 0.5);
  // retícula (pontos) num canto e grão do papel
  ctx.fillStyle = 'rgba(28,27,25,0.10)';
  for (let y = 1380; y < 1840; y += 22) for (let x = 40; x < 420; x += 22) { const r = 2.6 * (1 - (x - 40) / 420) * (1 - (y - 1380) / 520) + 0.6; ctx.beginPath(); ctx.arc(x + (y % 44 ? 11 : 0), y, r, 0, Math.PI * 2); ctx.fill(); }
  const f = Math.floor(lt * 12);
  ctx.fillStyle = 'rgba(60,45,25,0.06)';
  for (let i = 0; i < 520; i += 1) ctx.fillRect(rnd(i + f * 997) * BW, rnd(i * 3.1 + f * 13) * BH, 2, 2);
  ctx.restore();
}
/** Recorte de revista: objeto em preto e branco, com a borda branca do papel recortado e sombra. */
function vxCutout(ctx, env, id, x, y, size, { alpha = 1, rot = 0, blur = 0 } = {}) {
  const img = id ? env.image?.(id) : null;
  if (!img || size <= 0 || alpha <= 0) return false;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  ctx.rotate(rot);
  setFilter(ctx, blur, 'brightness(0) invert(1)');
  ctx.shadowColor = 'rgba(40,30,15,0.28)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 16;
  for (const [dx, dy] of [[-7, 0], [7, 0], [0, -7], [0, 7], [-5, -5], [5, 5], [-5, 5], [5, -5]]) ctx.drawImage(img, -size / 2 + dx, -size / 2 + dy, size, size);
  ctx.shadowColor = 'transparent';
  setFilter(ctx, blur, 'grayscale(1) contrast(1.45) brightness(1.05)');
  ctx.drawImage(img, -size / 2, -size / 2, size, size);
  // retícula por cima (impresso), só no miolo do recorte (fora dele, nada de pontinhos)
  setFilter(ctx, blur);
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.36, 0, Math.PI * 2);
  ctx.clip();
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = 'rgba(30,30,30,0.12)';
  for (let yy = -size / 2; yy < size / 2; yy += 14) for (let xx = -size / 2; xx < size / 2; xx += 14) { ctx.beginPath(); ctx.arc(xx + (yy % 28 ? 7 : 0), yy, 2.2, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
  return true;
}
/** Etiqueta carimbada: cartão de papel com borda de tinta, assenta com um leve exagero. */
function vxStamp(ctx, text, x, y, size, e, { color = VX.red, rot = -0.06, card = VX.card } = {}) {
  if (e <= 0 || !text) return;
  const t = String(text).toUpperCase();
  let s = size;
  const w0 = measure(ctx, t, s, FVX, 0.02);
  if (w0 > 860) s *= 860 / w0;
  const w = measure(ctx, t, s, FVX, 0.02) + s * 0.8;
  const h = s * 1.35;
  const k = e < 1 ? 1 + 0.22 * (1 - outBack(e)) : 1;
  ctx.save();
  setFilter(ctx);
  ctx.globalAlpha *= clamp(e * 1.6);
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(k, k);
  ctx.shadowColor = 'rgba(40,30,15,0.25)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 10;
  ctx.fillStyle = card;
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(4, s * 0.06);
  ctx.strokeRect(-w / 2 + s * 0.12, -h / 2 + s * 0.12, w - s * 0.24, h - s * 0.24);
  ctx.font = `${s}px "${FVX}"`;
  ctx.letterSpacing = `${(0.02 * s).toFixed(1)}px`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(t, 0, s * 0.04);
  ctx.restore();
}
/** Círculo à mão (traço que se desenha, com tremida) em volta de (x, y). */
function vxCircle(ctx, x, y, rx, ry, e, color = VX.coral, seed = 1) {
  if (e <= 0) return;
  ctx.save();
  setFilter(ctx);
  ctx.strokeStyle = color;
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  const end = Math.PI * 2.15 * e;
  for (let a = 0; a <= end; a += 0.05) {
    const wob = 1 + Math.sin(a * 3 + seed) * 0.035 + Math.sin(a * 7 + seed * 2) * 0.015;
    const px = x + Math.cos(a - 1.9) * rx * wob;
    const py = y + Math.sin(a - 1.9) * ry * wob;
    if (a === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.restore();
}
/** Seta desenhada a lápis de (x0, y0) até (x1, y1), com a ponta no fim. */
function vxArrow(ctx, x0, y0, x1, y1, e, color = VX.ink) {
  if (e <= 0) return;
  const mx = (x0 + x1) / 2 + (y1 - y0) * 0.18;
  const my = (y0 + y1) / 2 - (x1 - x0) * 0.18;
  const pt = (t) => [(1 - t) ** 2 * x0 + 2 * (1 - t) * t * mx + t * t * x1, (1 - t) ** 2 * y0 + 2 * (1 - t) * t * my + t * t * y1];
  ctx.save();
  setFilter(ctx);
  ctx.strokeStyle = color;
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let t = 0; t <= e; t += 0.02) { const [px, py] = pt(t); if (t === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); }
  ctx.stroke();
  if (e > 0.92) {
    const [ax, ay] = pt(1);
    const [bx, by] = pt(0.94);
    const ang = Math.atan2(ay - by, ax - bx);
    ctx.beginPath();
    ctx.moveTo(ax, ay); ctx.lineTo(ax - Math.cos(ang - 0.5) * 34, ay - Math.sin(ang - 0.5) * 34);
    ctx.moveTo(ax, ay); ctx.lineTo(ax - Math.cos(ang + 0.5) * 34, ay - Math.sin(ang + 0.5) * 34);
    ctx.stroke();
  }
  ctx.restore();
}
const vxKey = (b, items) => items.find((w) => low(w.text) === low(b.data.keyword)) || items[items.length - 1] || { text: String(b.data.keyword || ''), at: 0.2 };
/** Frase pequena em itálico serifado (o contexto), entrando palavra a palavra. */
const vxLine = (ctx, items, lt, y, size = 58) => line(ctx, items.slice(0, 9), lt, { x: 540, y, size, font: FVS, color: VX.ink, maxW: 900, ls: 0, blurIn: 10, rise: 10 });

const VX_DRAW = {
  // etiqueta carimbada (+ recorte do assunto, se houver): o essencial da frase em 1–3 palavras
  'vx-stamp'(ctx, b, lt, env, bi) {
    vxBg(ctx, lt, bi);
    const items = beatWords(b);
    const kIt = vxKey(b, items);
    const slide = outCubic(prog(lt, 0.05, 0.6));
    const has = vxCutout(ctx, env, b.data.element, 540, 860 + (1 - slide) * 260, 560, { alpha: slide, rot: -0.03, blur: (1 - slide) * 10 });
    vxLine(ctx, items, lt, has ? 360 : 760);
    vxStamp(ctx, kIt.text, 540, has ? 1290 : 1000, 150, prog(lt, kIt.at - 0.05, 0.32));
  },
  // círculo à mão em volta do assunto + seta saindo da etiqueta
  'vx-circle'(ctx, b, lt, env, bi) {
    vxBg(ctx, lt, bi);
    const items = beatWords(b);
    const kIt = vxKey(b, items);
    const e = outCubic(prog(lt, 0.05, 0.55));
    const has = vxCutout(ctx, env, b.data.element, 560, 900, 520, { alpha: e, rot: 0.04, blur: (1 - e) * 10 });
    if (!has) line(ctx, [kIt], lt, { x: 540, y: 960, size: 170, font: FVB, color: VX.ink, maxW: 860, ls: -0.01 });
    vxCircle(ctx, has ? 560 : 540, has ? 900 : 905, has ? 330 : 400, has ? 330 : 150, outCubic(prog(lt, kIt.at, 0.7)), VX.coral, bi + 1);
    const label = (b.data.keys || []).find((k2) => low(k2) !== low(kIt.text)) || items[0]?.text || '';
    vxStamp(ctx, label, 300, 1420, 84, prog(lt, kIt.at + 0.35, 0.3), { color: VX.navy, rot: 0.05 });
    vxArrow(ctx, 360, 1340, has ? 470 : 470, has ? 1180 : 1030, outCubic(prog(lt, kIt.at + 0.55, 0.45)));
    vxLine(ctx, items, lt, 420);
  },
  // anéis de radar a partir de um ponto + etiqueta (lugar, alvo, alcance)
  'vx-rings'(ctx, b, lt, env, bi) {
    vxBg(ctx, lt, bi);
    const items = beatWords(b);
    const kIt = vxKey(b, items);
    ctx.save();
    setFilter(ctx);
    // grade fina de mapa
    ctx.strokeStyle = 'rgba(47,67,102,0.14)';
    ctx.lineWidth = 2;
    for (let x = 120; x < BW; x += 140) { ctx.beginPath(); ctx.moveTo(x, 520); ctx.lineTo(x + 60, 1500); ctx.stroke(); }
    for (let y = 560; y < 1500; y += 140) { ctx.beginPath(); ctx.moveTo(60, y); ctx.lineTo(BW - 60, y + 30); ctx.stroke(); }
    const t0 = Math.max(0, kIt.at - 0.1);
    for (let r = 0; r < 4; r += 1) {
      const q = ((lt - t0) * 0.55 - r * 0.25);
      if (q <= 0) continue;
      const qq = q % 1;
      ctx.globalAlpha = (1 - qq) * 0.7;
      ctx.strokeStyle = VX.navy;
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(540, 1000, 60 + qq * 420, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = clamp((lt - t0) * 4);
    ctx.fillStyle = VX.red;
    ctx.beginPath(); ctx.arc(540, 1000, 26, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    vxCutout(ctx, env, b.data.element, 540, 1000, 300, { alpha: outCubic(prog(lt, t0, 0.4)) });
    vxStamp(ctx, kIt.text, 540, 1530, 120, prog(lt, kIt.at + 0.2, 0.32));
    vxLine(ctx, items, lt, 420);
  },
  // documento colado (marcas ilegíveis) com marca-texto amarelo e a etiqueta por cima
  'vx-doc'(ctx, b, lt, env, bi) {
    vxBg(ctx, lt, bi);
    const items = beatWords(b);
    const kIt = vxKey(b, items);
    const e = outCubic(prog(lt, 0.05, 0.55));
    ctx.save();
    setFilter(ctx, (1 - e) * 10);
    ctx.globalAlpha = e;
    ctx.translate(520 + (1 - e) * -180, 960);
    ctx.rotate(-0.05);
    ctx.shadowColor = 'rgba(40,30,15,0.25)'; ctx.shadowBlur = 26; ctx.shadowOffsetY = 14;
    ctx.fillStyle = VX.card;
    ctx.fillRect(-330, -430, 660, 860);
    ctx.shadowColor = 'transparent';
    // linhas ilegíveis (texto de mentira não lido: o texto exato vem na etiqueta)
    for (let i = 0; i < 16; i += 1) {
      const w = 420 + rnd(i + bi * 7) * 160;
      ctx.fillStyle = i === 7 ? 'rgba(28,27,25,0.55)' : 'rgba(28,27,25,0.22)';
      ctx.fillRect(-270, -360 + i * 48, i % 5 === 4 ? w * 0.55 : w, 12);
    }
    const hl = outCubic(prog(lt, kIt.at - 0.1, 0.45));
    if (hl > 0) { ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = 'rgba(233,194,91,0.75)'; ctx.fillRect(-285, -360 + 7 * 48 - 14, 560 * hl, 40); }
    ctx.restore();
    vxStamp(ctx, kIt.text, 640, 1460, 120, prog(lt, kIt.at + 0.25, 0.32), { rot: 0.07 });
    vxLine(ctx, items, lt, 400);
  },
  // foco de rack: cada palavra forte entra nítida e a anterior recua (desfocada, menor, mais clara)
  'vx-focus'(ctx, b, lt, env, bi) {
    vxBg(ctx, lt, bi);
    const items = beatWords(b);
    const kIt = vxKey(b, items);
    const keys = items.filter((w) => w === kIt || (b.data.keys || []).map(low).includes(low(w.text))).slice(-4);
    const list = keys.length ? keys : [kIt];
    list.forEach((it, j) => {
      const on = prog(lt, it.at - 0.05, 0.35);
      if (on <= 0) return;
      const next = list[j + 1];
      const back = next ? outCubic(prog(lt, next.at - 0.05, 0.4)) : 0;
      const y = 700 + j * 210;
      ctx.save();
      ctx.globalAlpha = clamp(on * 1.4) * (1 - back * 0.55);
      setFilter(ctx, (1 - outCubic(on)) * 12 + back * 7);
      const s = 150 * (1 - back * 0.3);
      ctx.font = `${s}px "${FVB}"`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = it === kIt ? VX.red : VX.ink;
      ctx.fillText(it.text, 540, y + (1 - outCubic(on)) * 20);
      ctx.restore();
    });
    const last = list[list.length - 1];
    vxCircle(ctx, 540, 700 + (list.length - 1) * 210 - 50, 360, 120, outCubic(prog(lt, last.at + 0.3, 0.6)), VX.coral, bi + 3);
    vxLine(ctx, items, lt, 430, 52);
  },
};

// ─────────────── v1.148: estilos das referências novas (pasta do Drive, dez/2026) ───────────────
// monocromo (Porsche/cérebro): cinza claro com vinheta, estrelas pretas de 4 pontas nos cantos,
//   traço curvo, holofote que varre até o disco com o objeto, número gigante com a foto DENTRO
//   dos algarismos, caixas de seleção tracejadas com alças, painéis fatiados e linhas de velocidade.
// neon (ícones de vidro, trading, branding verde × vermelho, roxo): fundo quase preto com brilho de
//   cor pelo SENTIDO da frase (verde = bom, vermelho = ruim, roxo = neutro), ícone no círculo de
//   vidro, rede de nós em órbita, lista de ícones ligados por uma curva, cartão com gráfico de velas
//   e contador, esfera que brilha com círculos vazados.
// fantasma (bege "You don't need motivation"): luz de janela em faixas diagonais, palavra gigante
//   desfocada atrás, serifa fina + sans pesada, ✦✦✦, recorte do objeto e cena escura com anel.
// retro (colagem vermelha): vinho com vinheta e retícula, recorte P&B em retícula com papel rasgado,
//   rabiscos vermelhos (X e ?), letreiro em serifa caixa alta e etiqueta circulada com seta.

const NEG_RE = /\b(n[aã]o|nunca|jamais|perd\w*|erro\w*|err\w+|ruim|pior\w*|ca[ií]\w*|queda|medo|problema\w*|fracass\w*|d[ií]vida\w*|risco\w*|mata\w*|morr\w*|dor|triste\w*|bad|lose|lost|never|fail\w*|down|drop\w*|fear|wrong|worse|harm\w*|problem\w*|mistake\w*)\b/i;
const POS_RE = /\b(ganh\w*|cresc\w*|sobe|subi\w*|melhor\w*|lucro\w*|sucesso|vend\w*|resultado\w*|conquist\w*|aument\w*|f[aá]cil|livre|feliz|amor|win\w*|grow\w*|up|best|better|profit\w*|success\w*|good|great|love|free)\b/i;
/** Sentido da frase: 'pos' (verde), 'neg' (vermelho) ou 'neutro'. A negação ganha. Puro. */
export function phraseMood(text) {
  const s = String(text || '');
  if (NEG_RE.test(s)) return 'neg';
  if (POS_RE.test(s)) return 'pos';
  return 'neutro';
}
const URGENT_RE = /\b(r[aá]pid\w*|corr\w*|tempo|agora|urgente|pressa|j[aá]|hoje|imediat\w*|fast|run\w*|now|time|today|hurry)\b/i;
/** Primeiro número da frase como aparece ("75", "1.000", "30%"), ou null. */
const firstNum = (text) => (String(text || '').match(/\d[\d.,]*%?/) || [null])[0];

// ── monocromo ──
const MO = { ink: '#151515', grey: '#6E6E6E', light: '#F2F2F2' };
function moBg(ctx, lt, bi) {
  ctx.save();
  setFilter(ctx);
  const g = ctx.createRadialGradient(540, 820, 60, 540, 960, 1300);
  g.addColorStop(0, '#F5F5F5');
  g.addColorStop(0.55, '#E1E1E1');
  g.addColorStop(1, '#9E9E9E');
  ctx.fillStyle = g;
  ctx.fillRect(-200, -200, BW + 400, BH + 400);
  // traço curvo que se desenha devagar (o "swoosh" das referências)
  const up = bi % 2 ? -880 : 0;
  const d = outCubic(prog(lt, 0.1, 1.3));
  const L = 1900;
  ctx.strokeStyle = 'rgba(25,25,25,0.5)';
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  ctx.setLineDash([L, L]);
  ctx.lineDashOffset = L * (1 - d);
  ctx.beginPath();
  ctx.moveTo(-60, 1760 + up);
  ctx.bezierCurveTo(320, 1480 + up, 720, 1840 + up, 1160, 1390 + up);
  ctx.stroke();
  ctx.setLineDash([]);
  // estrelas pretas de 4 pontas nos cantos, entrando girando
  const e = clamp(outBack(prog(lt, 0, 0.6)), 0, 1.2);
  ctx.fillStyle = MO.ink;
  const corners = bi % 2 ? [[1010, 70, 230], [70, 1850, 250]] : [[70, 80, 230], [1010, 1850, 250]];
  corners.forEach(([x, y, s], j) => { starPath(ctx, x, y, s * Math.max(0, e), (1 - e) * -1.2 + lt * 0.05 * (j ? -1 : 1), 0.09); ctx.fill(); });
  ctx.restore();
}
/** Linhas de velocidade de quadrinho convergindo para (cx, cy) — o "zoom de impacto". */
function speedLines(ctx, cx, cy, r0, a, seed = 1, color = MO.ink) {
  if (a <= 0) return;
  ctx.save();
  setFilter(ctx);
  ctx.globalAlpha *= a;
  ctx.fillStyle = color;
  const n = 90;
  for (let i = 0; i < n; i += 1) {
    const ang = (i / n) * Math.PI * 2 + rnd(i * 3 + seed) * 0.05;
    const len = 380 + rnd(i + seed * 7) * 900;
    const w = 0.006 + rnd(i * 5 + seed) * 0.012;
    const r1 = r0 + rnd(i * 11 + seed) * 220;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
    ctx.lineTo(cx + Math.cos(ang - w) * (r1 + len), cy + Math.sin(ang - w) * (r1 + len));
    ctx.lineTo(cx + Math.cos(ang + w) * (r1 + len), cy + Math.sin(ang + w) * (r1 + len));
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}
/** Disco cinza com o objeto em P&B (ou o ícone, sem objeto). */
function moDisc(ctx, env, b, x, y, r, lt) {
  ctx.save();
  setFilter(ctx);
  ctx.shadowColor = 'rgba(0,0,0,0.28)';
  ctx.shadowBlur = 50;
  ctx.shadowOffsetY = 26;
  const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, '#D6D6D6');
  g.addColorStop(1, '#9A9A9A');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  if (b.data.element) objectImg(ctx, env, b.data.element, x, y, r * 1.5, { filter: GRAY, shadow: 'rgba(0,0,0,0.35)' });
  else {
    ctx.save();
    setFilter(ctx);
    ctx.translate(x, y);
    ctx.scale(r / 70, r / 70);
    pmIcon(ctx, PM_ICONS.includes(b.data.icon) ? b.data.icon : 'bulb', lt);
    ctx.restore();
  }
}
const MO_DRAW = {
  // holofote: o feixe escuro varre até o disco com o objeto; a frase aparece dentro do feixe
  'mo-spot'(ctx, b, lt, env, bi) {
    moBg(ctx, lt, bi);
    const e = outCubic(prog(lt, 0, 0.9));
    const dx = 540;
    const dy = lerp(760, 1330, e);
    const r = lerp(200, 270, e);
    const ang = lerp(-0.75, 0, outCubic(prog(lt, 0.15, 0.9)));
    ctx.save();
    setFilter(ctx);
    ctx.translate(dx, dy);
    ctx.rotate(ang);
    ctx.fillStyle = '#2E2E2E';
    ctx.beginPath();
    ctx.moveTo(-r * 0.96, 0);
    ctx.lineTo(-380, -dy - 200);
    ctx.lineTo(380, -dy - 200);
    ctx.lineTo(r * 0.96, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    moDisc(ctx, env, b, dx, dy, r, lt);
    const [pre, key, post] = splitAtKey(b);
    const a = clamp(prog(lt, 0.55, 0.3));
    ctx.save();
    ctx.globalAlpha = a;
    if (pre.length) line(ctx, pre.slice(-5), lt, { x: 540, y: 520, size: 62, font: FI7, color: '#EDEDED', maxW: 520 });
    if (key.length) fxLine(ctx, key, lt, { y: 660, size: 118, font: FI9, color: '#FFFFFF', fx: 'rise', stagger: 0.03, maxW: 560 });
    // o resto em até duas linhas curtas (cabem dentro do feixe)
    const p2 = post.slice(0, 6);
    const cut = Math.ceil(p2.length / 2);
    [p2.slice(0, cut), p2.slice(cut)].forEach((pp, j) => { if (pp.length) line(ctx, pp, lt, { x: 540, y: 770 + j * 66, size: 56, font: FI7, color: '#CFCFCF', maxW: 470 }); });
    ctx.restore();
  },
  // número gigante com a foto dentro dos algarismos; rótulo pequeno em cima, resto embaixo à direita
  'mo-number'(ctx, b, lt, env, bi) {
    moBg(ctx, lt, bi);
    const num = firstNum(b.data.text) || String(b.data.number || 1);
    const words = beatWords(b).filter((w) => !/\d/.test(w.text));
    const ki = Math.max(0, words.findIndex((w) => low(w.text) === low(b.data.keyword)));
    const before = words.slice(0, Math.min(ki, 4));
    const after = words.slice(Math.min(ki, 4));
    barcode(ctx, 330, 330, 240, 60, clamp(prog(lt, 0.1, 0.3)));
    if (before.length) line(ctx, before, lt, { x: 150, y: 520, size: 70, font: FI7, color: MO.ink, align: 'left', maxW: 760 });
    const e = outCubic(prog(lt, 0.15, 0.7));
    let size = 760;
    const w0 = measure(ctx, num, size, FI9, -0.04);
    if (w0 > 960) size *= 960 / w0;
    const w = measure(ctx, num, size, FI9, -0.04);
    const x0 = 540 - w / 2;
    const yb = 1000 + size * 0.36;
    ctx.save();
    setFilter(ctx, (1 - e) * 14);
    ctx.globalAlpha = e;
    ctx.font = `${size}px "${FI9}"`;
    ctx.letterSpacing = `${-0.04 * size}px`;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    const img = b.data.element ? env.image?.(b.data.element) : null;
    const lift = (1 - e) * 120;
    if (img && ctx.createPattern) {
      // a foto preenche os algarismos (padrão de preenchimento), com o empurrão lento da câmera
      const pat = ctx.createPattern(img, 'no-repeat');
      const s = (w * 1.15) / Math.max(1, img.width || 1);
      const zoom = 1 + lt * 0.03;
      if (pat?.setTransform && typeof DOMMatrix !== 'undefined') {
        pat.setTransform(new DOMMatrix([s * zoom, 0, 0, s * zoom, x0 - w * 0.075, yb - size * 0.78 + lift - (img.height * s * zoom - size * 0.75) / 2]));
        ctx.fillStyle = '#2A2A2A';
        ctx.fillText(num, x0, yb + lift);
        ctx.filter = GRAY;
        ctx.fillStyle = pat;
      } else ctx.fillStyle = '#2A2A2A';
    } else {
      const g = ctx.createLinearGradient(0, yb - size * 0.75, 0, yb);
      g.addColorStop(0, '#5A5A5A');
      g.addColorStop(1, '#0E0E0E');
      ctx.fillStyle = g;
    }
    ctx.shadowColor = 'rgba(0,0,0,0.3)';
    ctx.shadowBlur = 40;
    ctx.shadowOffsetY = 20;
    ctx.fillText(num, x0, yb + lift);
    ctx.restore();
    ctx.letterSpacing = '0px';
    if (after.length) line(ctx, after.slice(0, 5), lt, { x: 930, y: yb + 120, size: 74, font: FI7, color: MO.ink, align: 'right', maxW: 760 });
  },
  // a frase em duas caixas de seleção tracejadas com alças, serifa itálica, uma depois da outra
  'mo-select'(ctx, b, lt, env, bi) {
    moBg(ctx, lt, bi);
    const ws = beatWords(b);
    const half = Math.ceil(ws.length / 2);
    const parts = ws.length > 3 ? [ws.slice(0, half), ws.slice(half)] : [ws];
    parts.forEach((p, j) => {
      const y = parts.length > 1 ? 820 + j * 330 : 960;
      const a = outCubic(prog(lt, (p[0]?.at || 0) - 0.05, 0.35));
      const r = line(ctx, p, lt, { x: 540, y, size: 92, font: FGI, color: MO.ink, maxW: 760, ls: 0, blurIn: 8, rise: 10 });
      edSelectBox(ctx, 540, y, Math.max(200, r.w), r.size * 1.05, lt, a);
    });
  },
  // painéis altos fatiados (a foto dividida em 3 tiras que sobem em sequência) e o título pesado
  'mo-panels'(ctx, b, lt, env, bi) {
    moBg(ctx, lt, bi);
    const [pre, key, post] = splitAtKey(b);
    const top = [...pre, ...key];
    if (top.length) line(ctx, top.slice(-4), lt, { x: 110, y: 470, size: 96, font: FI9, color: MO.ink, align: 'left', maxW: 640 });
    const img = b.data.element ? env.image?.(b.data.element) : null;
    for (let j = 0; j < 3; j += 1) {
      const e = outCubic(prog(lt, 0.15 + j * 0.12, 0.55));
      const x = 120 + j * 290;
      const y = 560 + (1 - e) * 500 + j * 30;
      const w = 260;
      const h = 760;
      ctx.save();
      setFilter(ctx, (1 - e) * 10);
      ctx.globalAlpha = e;
      ctx.shadowColor = 'rgba(0,0,0,0.3)';
      ctx.shadowBlur = 40;
      ctx.shadowOffsetY = 24;
      ctx.fillStyle = '#3A3A3A';
      roundRectPath(ctx, x, y, w, h, 18);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.clip();
      const g = ctx.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, '#7A7A7A');
      g.addColorStop(1, '#1C1C1C');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
      if (img) {
        // a mesma foto, cada tira mostra a sua parte (deslocada um pouco: "fatiada")
        const S = 1100;
        ctx.filter = GRAY;
        ctx.drawImage(img, 540 - S / 2 - 30 + j * 25 + lt * 8, 1010 - S / 2, S, S);
      }
      ctx.restore();
    }
    if (post.length) line(ctx, post.slice(0, 6), lt, { x: 540, y: 1480, size: 78, font: FGI, color: MO.ink, maxW: 900, ls: 0 });
    barcode(ctx, 420, 1590, 240, 56, clamp(prog(lt, 0.6, 0.3)));
  },
  // objeto no meio com as palavras em volta (esquerda, direita, embaixo em serifa)
  'mo-pair'(ctx, b, lt, env, bi) {
    moBg(ctx, lt, bi);
    const ws = beatWords(b);
    const e = clamp(outBack(prog(lt, 0.05, 0.6)), 0, 1.2);
    // elipse no chão e o objeto
    ctx.save();
    setFilter(ctx);
    ctx.strokeStyle = 'rgba(20,20,20,0.45)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.ellipse(540, 1170, 420 * e, 120 * e, -0.08, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    if (b.data.element) objectImg(ctx, env, b.data.element, 540, 960 + (1 - e) * 80, 620 * e, { filter: GRAY });
    else moDisc(ctx, env, b, 540, 960, 230 * e, lt);
    const n = ws.length;
    const a = ws.slice(0, Math.max(1, Math.floor(n / 3)));
    const m = ws.slice(a.length, Math.max(a.length + 1, Math.floor((2 * n) / 3)));
    const z = ws.slice(a.length + m.length);
    line(ctx, a, lt, { x: 540, y: 520, size: 92, font: FI9, color: MO.ink, maxW: 900 });
    if (m.length) {
      line(ctx, m.slice(0, 1), lt, { x: 210, y: 990, size: 84, font: FI7, color: MO.ink, maxW: 300, slide: -60 });
      if (m.length > 1) line(ctx, m.slice(1, 3), lt, { x: 870, y: 990, size: 84, font: FGI, color: MO.ink, maxW: 320, ls: 0, slide: 60 });
    }
    if (z.length) line(ctx, z.slice(0, 6), lt, { x: 540, y: 1420, size: 80, font: FGI, color: MO.ink, maxW: 900, ls: 0 });
  },
  // linhas de velocidade convergindo no objeto (urgência: "rápido", "tempo", "agora")
  'mo-burst'(ctx, b, lt, env, bi) {
    moBg(ctx, lt, bi);
    const e = outCubic(prog(lt, 0, 0.35));
    const pulse = 1 + Math.sin(lt * 9) * 0.015;
    speedLines(ctx, 540, 900, 430 - e * 90, e * 0.92, bi + 1);
    if (b.data.element) objectImg(ctx, env, b.data.element, 540, 900, 640 * pulse * (0.7 + 0.3 * e), { filter: GRAY });
    else moDisc(ctx, env, b, 540, 900, 250 * pulse, lt);
    const [pre, key, post] = splitAtKey(b);
    // fundo claro atrás do texto (as linhas não atrapalham a leitura)
    ctx.save();
    setFilter(ctx);
    const pg = ctx.createLinearGradient(0, 1260, 0, 1700);
    pg.addColorStop(0, 'rgba(232,232,232,0)');
    pg.addColorStop(0.25, 'rgba(232,232,232,0.94)');
    pg.addColorStop(0.8, 'rgba(232,232,232,0.94)');
    pg.addColorStop(1, 'rgba(232,232,232,0)');
    ctx.fillStyle = pg;
    ctx.fillRect(-200, 1260, BW + 400, 440);
    ctx.restore();
    if (key.length) fxLine(ctx, key.map((k2) => ({ ...k2, text: k2.text.toUpperCase() })), lt, { y: 1440, size: 150, font: FI9, color: MO.ink, fx: 'pop', stagger: 0.02, maxW: 940 });
    const rest = [...pre, ...post];
    if (rest.length) line(ctx, rest.slice(0, 8), lt, { x: 540, y: 1560, size: 56, font: FI7, color: '#2B2B2B', maxW: 900 });
  },
};

// ── neon ──
const NE_COL = { pos: ['#22E07A', '#0B3D22'], neg: ['#FF3B4E', '#45070F'], neutro: ['#8B5CF6', '#1E0F45'] };
function neBg(ctx, lt, mood, bi) {
  const [c, deep] = NE_COL[mood] || NE_COL.neutro;
  ctx.save();
  setFilter(ctx);
  ctx.fillStyle = '#05050A';
  ctx.fillRect(-200, -200, BW + 400, BH + 400);
  // brilho de cor que respira num canto (troca de lado a cada frase)
  const cx = bi % 2 ? 980 : 100;
  const cy = bi % 2 ? 180 : 1750;
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 1200 + Math.sin(lt * 1.6) * 60);
  g.addColorStop(0, `${c}AA`);
  g.addColorStop(0.35, `${deep}88`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(-200, -200, BW + 400, BH + 400);
  // grade bem fraca
  ctx.strokeStyle = 'rgba(255,255,255,0.035)';
  ctx.lineWidth = 1;
  for (let x = 90; x < BW; x += 90) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, BH); ctx.stroke(); }
  for (let y = 90; y < BH; y += 90) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(BW, y); ctx.stroke(); }
  ctx.restore();
}
/** Círculo de vidro com borda de neon e o ícone de traço dentro. */
function neGlassIcon(ctx, x, y, r, kind, color, lt, a = 1) {
  if (a <= 0 || r <= 1) return;
  ctx.save();
  setFilter(ctx);
  ctx.globalAlpha *= a;
  const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, `${color}55`);
  g.addColorStop(1, `${color}18`);
  ctx.fillStyle = g;
  ctx.shadowColor = color;
  ctx.shadowBlur = 60;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = Math.max(3, r * 0.05);
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.translate(x, y);
  ctx.scale(r / 62, r / 62);
  ctx.shadowBlur = 18;
  ctx.shadowColor = '#FFFFFF';
  pmIcon(ctx, kind, lt);
  ctx.restore();
}
const neIcon = (b, j = 0) => (PM_ICONS.includes(b.data.icon) ? PM_ICONS[(PM_ICONS.indexOf(b.data.icon) + j) % PM_ICONS.length] : PM_ICONS[j % PM_ICONS.length]);
/** Texto pequeno embaixo (como a legenda das referências neon). */
function neCaption(ctx, b, lt, y = 1500, color = '#FFFFFF') {
  const [pre, key, post] = splitAtKey(b);
  line(ctx, [...pre, ...key, ...post].slice(0, 9), lt, { x: 540, y, size: 54, font: FI7, color: (it) => (low(it.text) === low(b.data.keyword) ? color : 'rgba(255,255,255,0.9)'), maxW: 900, blurIn: 10, rise: 10 });
}
const NE_DRAW = {
  // ícone no círculo de vidro com borda de neon, entrando com molinha; frase pequena embaixo
  'ne-icon'(ctx, b, lt, env, bi) {
    const mood = phraseMood(b.data.text);
    const [c] = NE_COL[mood];
    neBg(ctx, lt, mood, bi);
    const e = clamp(outBack(prog(lt, 0, 0.55)), 0, 1.15);
    neGlassIcon(ctx, 540, 880, 230 * e, neIcon(b), c, lt, clamp(e));
    // anel que se expande (pulso)
    const p = (lt % 1.6) / 1.6;
    ctx.save();
    setFilter(ctx);
    ctx.globalAlpha = (1 - p) * 0.5 * clamp(e);
    ctx.strokeStyle = c;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(540, 880, 240 + p * 220, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    neCaption(ctx, b, lt, 1330, c);
  },
  // rede: nó central e satélites em órbita ligados por linhas (entram um a um)
  'ne-orbit'(ctx, b, lt, env, bi) {
    const mood = phraseMood(b.data.text);
    const [c] = NE_COL[mood];
    neBg(ctx, lt, mood, bi);
    const n = 5;
    const rot = lt * 0.25;
    for (let j = 0; j < n; j += 1) {
      const e = outCubic(prog(lt, 0.25 + j * 0.12, 0.45));
      if (e <= 0) continue;
      const ang = rot + (j / n) * Math.PI * 2 - Math.PI / 2;
      const rr = 330 + (j % 2) * 70;
      const x = 540 + Math.cos(ang) * rr * e;
      const y = 880 + Math.sin(ang) * rr * e * 0.82;
      ctx.save();
      setFilter(ctx);
      ctx.globalAlpha = e * 0.7;
      ctx.strokeStyle = c;
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 10]);
      ctx.lineDashOffset = -lt * 30;
      ctx.beginPath();
      ctx.moveTo(540, 880);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.restore();
      neGlassIcon(ctx, x, y, 62 * e, neIcon(b, j + 1), c, lt, e);
    }
    const e0 = clamp(outBack(prog(lt, 0, 0.5)), 0, 1.15);
    neGlassIcon(ctx, 540, 880, 150 * e0, neIcon(b), c, lt, clamp(e0));
    neCaption(ctx, b, lt, 1420, c);
  },
  // lista: ícone + palavra em caixa alta, uma embaixo da outra, ligadas por uma curva que se desenha
  'ne-list'(ctx, b, lt, env, bi) {
    const mood = phraseMood(b.data.text);
    const [c] = NE_COL[mood];
    neBg(ctx, lt, mood, bi);
    const keys = (b.data.keys || []).slice(0, 4);
    const items = keys.length ? keys : [b.data.keyword];
    const ws = b.words || [];
    const n = items.length;
    const y0 = 960 - ((n - 1) * 300) / 2;
    // curva que liga os itens
    const d = outCubic(prog(lt, 0.1, 1.2));
    const L = 2600;
    ctx.save();
    setFilter(ctx);
    ctx.strokeStyle = c;
    ctx.lineWidth = 4;
    ctx.shadowColor = c;
    ctx.shadowBlur = 20;
    ctx.setLineDash([L, L]);
    ctx.lineDashOffset = L * (1 - d);
    ctx.beginPath();
    ctx.moveTo(880, y0 - 260);
    ctx.bezierCurveTo(1100, y0 + 200, 100, y0 + (n - 1) * 150, 320, y0 + (n - 1) * 300 + 260);
    ctx.stroke();
    ctx.restore();
    items.forEach((k2, j) => {
      const w = ws.find((x) => low(x.w) === low(k2));
      const at = w ? Math.max(0, Number(w.t) - b.start) : 0.2 + j * 0.4;
      const e = clamp(outBack(prog(lt, at - 0.1, 0.45)), 0, 1.15);
      const y = y0 + j * 300;
      neGlassIcon(ctx, 540, y - 60, 70 * e, neIcon(b, j), c, lt, clamp(e));
      fxLine(ctx, [{ text: String(k2).toUpperCase(), at }], lt, { y: y + 70, size: 64, font: FI9, color: '#FFFFFF', fx: 'rise', stagger: 0.025, maxW: 760, ls: 0.06 });
    });
  },
  // cartão de vidro com borda de neon: título, contador e gráfico de velas (sobe se bom, cai se ruim)
  'ne-chart'(ctx, b, lt, env, bi) {
    const mood = phraseMood(b.data.text);
    const [c] = NE_COL[mood];
    neBg(ctx, lt, mood, bi);
    const e = outCubic(prog(lt, 0, 0.5));
    const x = 110;
    const y = 560 + (1 - e) * 160;
    const w = 860;
    const h = 760;
    ctx.save();
    setFilter(ctx, (1 - e) * 12);
    ctx.globalAlpha = e;
    // cartões de trás (pilha)
    for (let j = 2; j >= 1; j -= 1) {
      ctx.strokeStyle = `${c}${j === 2 ? '33' : '66'}`;
      ctx.lineWidth = 3;
      roundRectPath(ctx, x + j * 26, y - j * 34, w - j * 52, h, 30);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(10,10,18,0.92)';
    ctx.shadowColor = c;
    ctx.shadowBlur = 40;
    roundRectPath(ctx, x, y, w, h, 30);
    ctx.fill();
    ctx.strokeStyle = c;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.restore();
    // título e contador
    const kw = String(b.data.keyword || '').toUpperCase();
    ctx.save();
    setFilter(ctx);
    ctx.globalAlpha = e;
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `64px "${FI9}"`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    let ts = 64;
    while (ts > 30 && measure(ctx, kw, ts, FI9, 0) > w - 120) ts -= 4;
    ctx.font = `${ts}px "${FI9}"`;
    ctx.fillText(kw, x + 60, y + 110);
    const num = firstNum(b.data.text);
    if (num) {
      const target = Number(String(num).replace(/[^\d]/g, '')) || 0;
      const v = Math.round(target * outCubic(prog(lt, 0.2, 1.1)));
      ctx.font = `92px "${FI9}"`;
      ctx.fillStyle = c;
      ctx.shadowColor = c;
      ctx.shadowBlur = 24;
      ctx.fillText(`${pmFmt(v)}${/%$/.test(num) ? '%' : ''}`, x + 60, y + 230);
    }
    ctx.restore();
    // velas
    const n = 22;
    const base = y + h - 120;
    const top = y + (num ? 290 : 190);
    const span = base - top;
    const show = outCubic(prog(lt, 0.25, 1.4)) * n;
    const dir = mood === 'neg' ? -1 : 1;
    let v = 0.5;
    ctx.save();
    setFilter(ctx);
    for (let j = 0; j < n; j += 1) {
      const step = (rnd(j * 3 + bi) - 0.45) * 0.24 + dir * 0.035;
      const o = v;
      v = clamp(v + step, 0.05, 0.95);
      if (j >= show) break;
      const up = v >= o;
      const cx = x + 70 + (j / (n - 1)) * (w - 140);
      const yo = base - o * span;
      const yc = base - v * span;
      ctx.strokeStyle = up ? '#22E07A' : '#FF3B4E';
      ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx, Math.min(yo, yc) - 18 - rnd(j) * 20);
      ctx.lineTo(cx, Math.max(yo, yc) + 18 + rnd(j + 9) * 20);
      ctx.stroke();
      ctx.fillRect(cx - 11, Math.min(yo, yc), 22, Math.max(4, Math.abs(yc - yo)));
    }
    // linha tracejada do nível
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.setLineDash([10, 10]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + 50, base - 0.5 * span);
    ctx.lineTo(x + w - 50, base - 0.5 * span);
    ctx.stroke();
    ctx.restore();
    const rest = beatWords(b).filter((it) => !/\d/.test(it.text));
    if (rest.length) line(ctx, rest.slice(0, 8), lt, { x: 540, y: y + h + 110, size: 50, font: FI7, color: 'rgba(255,255,255,0.88)', maxW: 900 });
  },
  // minimalista: esfera que brilha e anda, círculos vazados flutuando, a frase com a palavra em negrito
  'ne-orb'(ctx, b, lt, env, bi) {
    const mood = phraseMood(b.data.text);
    const c = mood === 'neutro' ? '#FF5FA8' : NE_COL[mood][0];
    ctx.save();
    setFilter(ctx);
    ctx.fillStyle = '#000';
    ctx.fillRect(-200, -200, BW + 400, BH + 400);
    for (let j = 0; j < 7; j += 1) {
      const e = outCubic(prog(lt, j * 0.08, 0.6));
      const x = 540 + Math.cos(j * 2.4 + lt * 0.3) * (250 + rnd(j) * 300);
      const y = 600 + Math.sin(j * 1.7 + lt * 0.25) * (130 + rnd(j + 4) * 110);
      ctx.globalAlpha = e * 0.55;
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, 24 + rnd(j + 2) * 40, 0, Math.PI * 2);
      ctx.stroke();
    }
    const e = outCubic(prog(lt, 0.1, 0.8));
    const ox = lerp(760, 560, e);
    const oy = lerp(520, 640, e);
    const R = 46 + e * 50;
    ctx.globalAlpha = 1;
    const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, R * 6);
    g.addColorStop(0, `${c}AA`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(ox - R * 6, oy - R * 6, R * 12, R * 12);
    const g2 = ctx.createRadialGradient(ox - R * 0.3, oy - R * 0.3, 0, ox, oy, R);
    g2.addColorStop(0, '#FFFFFF');
    g2.addColorStop(1, c);
    ctx.fillStyle = g2;
    ctx.beginPath();
    ctx.arc(ox, oy, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    const items = beatWords(b).slice(0, 9);
    const kw = items.find((it) => low(it.text) === low(b.data.keyword));
    const rest = items.filter((it) => it !== kw);
    if (rest.length) line(ctx, rest, lt, { x: 540, y: 1010, size: 76, font: FI7, color: '#FFFFFF', maxW: 900 });
    if (kw) fxLine(ctx, [kw], lt, { y: rest.length ? 1140 : 1040, size: 120, font: FI9, color: '#FFFFFF', fx: 'pop', stagger: 0.02, maxW: 900 });
  },
};

// ── fantasma (editorial claro) ──
function faBg(ctx, lt, b, dark = false) {
  ctx.save();
  setFilter(ctx);
  ctx.fillStyle = dark ? '#121010' : '#ECE8E1';
  ctx.fillRect(-200, -200, BW + 400, BH + 400);
  // luz de janela: faixas diagonais macias que andam devagar
  ctx.translate(540, 960);
  ctx.rotate(-0.62);
  for (let j = -4; j <= 4; j += 1) {
    const x = j * 330 + ((lt * 18) % 330);
    const g = ctx.createLinearGradient(x - 90, 0, x + 90, 0);
    const c = dark ? 'rgba(255,255,255,' : 'rgba(60,50,40,';
    g.addColorStop(0, `${c}0)`);
    g.addColorStop(0.5, `${c}${dark ? 0.05 : 0.13})`);
    g.addColorStop(1, `${c}0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - 90, -1600, 180, 3200);
  }
  ctx.restore();
  // palavra-fantasma gigante desfocada atrás, deslizando
  const word = String(b.data.keyword || '').toUpperCase();
  if (word) {
    ctx.save();
    setFilter(ctx, 7);
    ctx.font = `440px "${FI9}"`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = dark ? 'rgba(255,255,255,0.08)' : 'rgba(40,35,30,0.13)';
    ctx.fillText(word, 540 + 120 - lt * 40, 820);
    ctx.restore();
  }
}
function faStars(ctx, x, y, a, color = '#2A2622') {
  if (a <= 0) return;
  ctx.save();
  setFilter(ctx);
  ctx.globalAlpha = a;
  ctx.fillStyle = color;
  for (let j = -1; j <= 1; j += 1) { starPath(ctx, x + j * 46, y, 16, 0, 0.18); ctx.fill(); }
  ctx.restore();
}
function faText(ctx, b, lt, y, { dark = false, accent = null } = {}) {
  const [pre, key, post] = splitAtKey(b);
  const ink = dark ? '#F2EEE8' : '#2A2622';
  if (pre.length) line(ctx, pre.slice(-6), lt, { x: 540, y: y - 120, size: 64, font: FPR, color: ink, maxW: 860, ls: 0, blurIn: 10, rise: 8 });
  if (key.length) fxLine(ctx, key, lt, { y, size: 132, font: FI7, color: accent || ink, fx: 'rise', stagger: 0.035, maxW: 900, ls: -0.02 });
  if (post.length) line(ctx, post.slice(0, 7), lt, { x: 540, y: y + 100, size: 58, font: FPR, color: ink, maxW: 860, ls: 0, blurIn: 10, rise: 8 });
  faStars(ctx, 540, y + (post.length ? 190 : 110), clamp(prog(lt, 0.5, 0.4)), dark ? '#F2EEE8' : '#2A2622');
}
function faDeco(ctx, lt) {
  ctx.save();
  setFilter(ctx);
  ctx.strokeStyle = 'rgba(40,35,30,0.55)';
  ctx.lineWidth = 2;
  const d = outCubic(prog(lt, 0.1, 1));
  ctx.beginPath();
  ctx.moveTo(870, 300);
  ctx.lineTo(870 + 160 * d, 300 + 260 * d);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(250, 1500, 120 * d, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(40,35,30,0.8)';
  ctx.beginPath();
  ctx.arc(900, 1220, 10 * d, 0, Math.PI * 2);
  ctx.fill();
  // brilho fino vertical (como a faísca das referências)
  ctx.fillStyle = 'rgba(40,35,30,0.7)';
  starPath(ctx, 960, 1380, 70 * d, 0, 0.06, 2.2);
  ctx.fill();
  ctx.restore();
}
const FA_DRAW = {
  'fa-ghost'(ctx, b, lt) {
    faBg(ctx, lt, b);
    faDeco(ctx, lt);
    faText(ctx, b, lt, 980);
  },
  // o objeto grande saindo de baixo, a frase em cima, a palavra-fantasma atrás
  'fa-object'(ctx, b, lt, env) {
    faBg(ctx, lt, b);
    const e = outCubic(prog(lt, 0.05, 0.8));
    if (b.data.element) objectImg(ctx, env, b.data.element, 540, 1520 + (1 - e) * 300, 900, { alpha: e, shadow: 'rgba(40,30,20,0.35)' });
    faText(ctx, b, lt, 700);
  },
  // cena escura com o anel desfocado que se abre e a frase em serifa + sans
  'fa-dark'(ctx, b, lt) {
    faBg(ctx, lt, b, true);
    const e = outCubic(prog(lt, 0, 1.2));
    ctx.save();
    setFilter(ctx, 18 * (1 - e) + 6);
    ctx.globalAlpha = 0.65 * (1 - e * 0.5);
    ctx.strokeStyle = '#D8D2CA';
    ctx.lineWidth = 46;
    ctx.beginPath();
    ctx.arc(540, 960, 160 + e * 420, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    // poeira
    ctx.save();
    setFilter(ctx);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    for (let j = 0; j < 40; j += 1) ctx.fillRect(rnd(j) * BW, (rnd(j + 50) * BH + lt * (20 + rnd(j + 9) * 40)) % BH, 3, 3);
    ctx.restore();
    faText(ctx, b, lt, 1000, { dark: true });
  },
};

// ── retro (colagem vermelha em retícula) ──
const RT = { wine: '#5A0B12', red: '#E1262F', cream: '#EFE3D3' };
function rtBg(ctx, lt, bi) {
  ctx.save();
  setFilter(ctx);
  const g = ctx.createRadialGradient(540, 900, 100, 540, 960, 1250);
  g.addColorStop(0, '#8C1A22');
  g.addColorStop(0.6, RT.wine);
  g.addColorStop(1, '#1A0204');
  ctx.fillStyle = g;
  ctx.fillRect(-200, -200, BW + 400, BH + 400);
  halftone(ctx, 200 + (bi % 2) * 680, 420, 300, '#000000', 0.25, 8);
  // rabiscos vermelhos (X e ?) espalhados, entrando
  ctx.strokeStyle = RT.red;
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  [[150, 1500], [930, 380], [880, 1650], [120, 300]].forEach(([x, y], j) => {
    const d = outCubic(prog(lt, 0.1 + j * 0.12, 0.3));
    if (d <= 0) return;
    const s = 46;
    ctx.beginPath();
    ctx.moveTo(x - s * d, y - s * d);
    ctx.lineTo(x + s * d, y + s * d);
    ctx.moveTo(x + s * d, y - s * d);
    ctx.lineTo(x - s * d, y + s * d);
    ctx.stroke();
  });
  ctx.font = `120px "${FG7}"`;
  ctx.fillStyle = 'rgba(239,227,211,0.35)';
  ctx.textAlign = 'center';
  ctx.fillText('?', 860 + Math.sin(lt * 2) * 6, 1180);
  ctx.fillText('?', 210, 860 + Math.cos(lt * 2) * 6);
  ctx.restore();
}
/** Recorte P&B em retícula com borda de papel rasgado. */
function rtCutout(ctx, env, id, x, y, size, e) {
  if (!id || e <= 0) return;
  ctx.save();
  setFilter(ctx);
  ctx.globalAlpha = e;
  ctx.fillStyle = RT.cream;
  ctx.beginPath();
  const n = 26;
  for (let j = 0; j <= n; j += 1) {
    const a = (j / n) * Math.PI * 2;
    const r = size * 0.52 * (0.93 + rnd(j * 7) * 0.1);
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (j) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.closePath();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 16;
  ctx.fill();
  ctx.restore();
  objectImg(ctx, env, id, x, y, size * 0.92, { alpha: e, filter: STATUE, shadow: null });
}
const RT_DRAW = {
  // letreiro em serifa caixa alta (a palavra-chave em vermelho), recorte em retícula atrás
  'rt-title'(ctx, b, lt, env, bi) {
    rtBg(ctx, lt, bi);
    const e = outCubic(prog(lt, 0, 0.6));
    if (b.data.element) rtCutout(ctx, env, b.data.element, 540, 640, 580, e);
    const items = beatWords(b).map((it) => ({ ...it, text: it.text.toUpperCase() }));
    cnBlock(ctx, items, lt, { y: b.data.element ? 1360 : 960, size: 118, font: FG7, color: RT.cream, fx: 'rise', stagger: 0.03, maxW: 940, ls: 0 });
  },
  // o objeto no círculo com a etiqueta circulada à mão e a seta
  'rt-circle'(ctx, b, lt, env, bi) {
    rtBg(ctx, lt, bi);
    const e = clamp(outBack(prog(lt, 0, 0.55)), 0, 1.15);
    rtCutout(ctx, env, b.data.element, 470, 820, 640 * e, clamp(e));
    if (!b.data.element) {
      ctx.save();
      setFilter(ctx);
      ctx.translate(470, 820);
      ctx.scale(4 * e, 4 * e);
      pmIcon(ctx, PM_ICONS.includes(b.data.icon) ? b.data.icon : 'target', lt);
      ctx.restore();
    }
    const kw = String(b.data.keyword || '').toUpperCase();
    const d = outCubic(prog(lt, 0.45, 0.5));
    ctx.save();
    setFilter(ctx);
    ctx.font = `64px "${FG7}"`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = RT.cream;
    ctx.globalAlpha = d;
    const kws = Math.min(64, (64 * 300) / Math.max(1, measure(ctx, kw, 64, FG7, 0)));
    ctx.font = `${kws}px "${FG7}"`;
    ctx.fillText(kw, 800, 1180);
    ctx.strokeStyle = RT.cream;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(800, 1180, 190, 90, -0.1, 0, Math.PI * 2 * d);
    ctx.stroke();
    // seta à mão do círculo até o objeto
    ctx.beginPath();
    ctx.moveTo(780, 1280);
    ctx.quadraticCurveTo(660, 1380, 560, 1180);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(560, 1180);
    ctx.lineTo(548, 1230);
    ctx.moveTo(560, 1180);
    ctx.lineTo(600, 1212);
    ctx.stroke();
    ctx.restore();
    const rest = beatWords(b).map((it) => ({ ...it, text: it.text.toUpperCase() }));
    if (rest.length) cnBlock(ctx, rest.slice(0, 7), lt, { y: 1540, size: 84, font: FG7, color: RT.cream, fx: 'rise', stagger: 0.03, maxW: 940, ls: 0 });
  },
};

const DRAW = { monocromo: MO_DRAW, neon: NE_DRAW, fantasma: FA_DRAW, retro: RT_DRAW, editorial: ED_DRAW, bordo: BO_DRAW, 'cinema-escuro': CI_DRAW, minimalista: MI_DRAW, cinetico: CN_DRAW, bloco: BLO_DRAW, marca: MRC_DRAW, rolagem: RLG_DRAW, azul: AZ_DRAW, colagem: CG_DRAW, premium: PM_DRAW, reel: RE_DRAW, vox: VX_DRAW };
