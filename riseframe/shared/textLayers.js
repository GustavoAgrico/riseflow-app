import { easeValue, easeBack } from './easing.js';
const hasNum = (v) => v != null && Number.isFinite(Number(v));
// Texto livre na timeline (como o "Texto" do CapCut) e efeitos de vídeo por momento.
// Compartilhado pelo site (editor + prévia) e pelo servidor (render).
import { isFontStyle } from './captionStyle.js';
import { textAnimDur, cleanTextMotionFields, hasTextMotion } from './textMotion.js';

/** Animações de entrada e saída de um texto. */
export const TEXT_ANIMS_IN = {
  none: 'Nenhuma', fade: 'Fade', pop: 'Pop', zoom: 'Zoom', 'slide-up': 'Subir', 'slide-left': 'Entrar da direita', typewriter: 'Máquina de escrever', words: 'Palavra por palavra',
  'blur-in': 'Entrar do desfoque', 'slide-down': 'Descer de cima', grow: 'Crescer do zero', 'spin-in': 'Girar entrando',
  'letras-subir': 'Letras subindo', 'letras-pop': 'Letras pulando', 'letras-desfoque': 'Letras entrando do desfoque',
  'letras-desfoque-subir': 'Letras subindo do desfoque', 'letras-mola': 'Letras com mola (passa do ponto)',
  'letras-queda': 'Letras caindo e quicando', 'letras-escala': 'Letras assentando (zoom suave)',
  'letras-empurrao': 'Letras empurradas (quase sem inércia)',
  'letras-deslizar': 'Letras deslizando da esquerda', 'letras-impacto': 'Letras de impacto (caem da tela)',
  'letras-elastico': 'Letras elásticas (sobem e passam do ponto)',
  'letras-foco': 'Letras em foco (do desfoque ao nítido, sem pulo)',
  'palavras-subir': 'Palavras subindo', 'palavras-pop': 'Palavras pulando', 'palavras-desfoque': 'Palavras do desfoque',
  'palavras-desfoque-subir': 'Palavras subindo do desfoque', 'palavras-mola': 'Palavras com mola',
  'palavras-queda': 'Palavras caindo', 'palavras-escala': 'Palavras assentando',
  'palavras-empurrao': 'Palavras empurradas',
  'palavras-deslizar': 'Palavras deslizando da esquerda', 'palavras-impacto': 'Palavras de impacto',
  'palavras-elastico': 'Palavras elásticas',
  'palavras-foco': 'Palavras em foco (do desfoque ao nítido, sem pulo)',
  'linhas-subir': 'Linhas subindo', 'linhas-desfoque-subir': 'Linhas subindo do desfoque',
  'linhas-foco': 'Linhas em foco (do desfoque ao nítido)', 'linhas-deslizar': 'Linhas deslizando da esquerda',
  'linhas-mola': 'Linhas com mola', 'linhas-escala': 'Linhas assentando',
};

// ── Unidades do texto (letra, palavra, linha) ────────────────────────────────────────────
// Letra = caractere VISÍVEL (grafema): emoji com tom de pele, família (ZWJ), bandeira e letra
// com acento combinado contam como UM — dividir por ponto de código quebrava esses desenhos.
const GRAPHEME = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('pt-BR', { granularity: 'grapheme' }) : null;
/** Caracteres visíveis de um texto (sem quebrar emojis compostos nem acentos). Puro. */
export function graphemes(s) {
  const str = String(s ?? '');
  if (GRAPHEME) return Array.from(GRAPHEME.segment(str), (x) => x.segment);
  // reserva (sem Intl.Segmenter): junta acentos combinados, ZWJ, seletores e tons de pele ao anterior
  const out = [];
  for (const ch of str) {
    const prev = out[out.length - 1];
    if (prev != null && (/^[\u0300-\u036f\u200d\ufe0e\ufe0f]$/u.test(ch) || /^[\u{1F3FB}-\u{1F3FF}]$/u.test(ch) || prev.endsWith('\u200d'))) out[out.length - 1] = prev + ch;
    else out.push(ch);
  }
  return out;
}

/** Ordem em que as letras/palavras/linhas entram (o "stagger"). */
export const STAGGER_ORDERS = { start: 'Do começo ao fim', end: 'Do fim ao começo', center: 'Do centro para as pontas', edges: 'Das pontas para o centro', random: 'Aleatória' };
const hashStr = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return h; };
/**
 * Posição de cada unidade na fila do escalonamento (k = ordem de leitura, n = quantas): o
 * atraso dela é posição × intervalo. "Aleatória" é sempre a mesma para o mesmo texto (a prévia
 * e o render sorteiam igual). Puro.
 */
export function staggerRanks(n, order = 'start', seed = '') {
  const mid = (n - 1) / 2;
  if (order === 'end') return Array.from({ length: n }, (_, k) => n - 1 - k);
  if (order === 'center') return Array.from({ length: n }, (_, k) => Math.abs(k - mid));
  if (order === 'edges') return Array.from({ length: n }, (_, k) => mid - Math.abs(k - mid));
  if (order === 'random') {
    const idx = Array.from({ length: n }, (_, k) => k).sort((a, b) => (hashStr(`${seed}|${a}`) - hashStr(`${seed}|${b}`)) || a - b);
    const out = new Array(n);
    idx.forEach((k, r) => { out[k] = r; });
    return out;
  }
  return Array.from({ length: n }, (_, k) => k);
}
const orderOf = (l) => (Object.hasOwn(STAGGER_ORDERS, l?.staggerOrder) ? l.staggerOrder : 'start');
/** Marca o atraso de cada unidade visível ([linha][unidade]{u, t, d}) na ordem escolhida. Puro. */
function stagger(units, l, d, gap) {
  const n = units.flat().filter((u) => u.trim()).length || 1;
  const ranks = staggerRanks(n, orderOf(l), units.flat().join(''));
  let k = 0;
  return units.map((us) => us.map((u) => (u.trim() ? { u, t: +(ranks[k++] * gap).toFixed(4), d } : { u, t: null, d })));
}
/** Animações por letra: cada letra entra no seu tempo (escalonado), como os motion de agência. */
/** Animações por letra que são amostradas em passos no render (curva com overshoot ou desfoque). */
export const LETTER_SAMPLED = ['letras-foco', 'letras-desfoque-subir', 'letras-mola', 'letras-queda', 'letras-escala', 'letras-empurrao', 'letras-deslizar', 'letras-impacto', 'letras-elastico'];
export const LETTER_ANIMS = ['letras-subir', 'letras-pop', 'letras-desfoque', ...LETTER_SAMPLED];
/** Animações por palavra: cada palavra entra no seu tempo, mesmas curvas que as letras. */
export const WORD_SAMPLED = ['palavras-foco', 'palavras-desfoque-subir', 'palavras-mola', 'palavras-queda', 'palavras-escala', 'palavras-empurrao', 'palavras-deslizar', 'palavras-impacto', 'palavras-elastico'];
export const WORD_ANIMS = ['palavras-subir', 'palavras-pop', 'palavras-desfoque', ...WORD_SAMPLED];
/** Animações por linha: cada linha entra inteira no seu tempo, com as curvas das letras. */
export const LINE_ANIMS = ['linhas-subir', 'linhas-desfoque-subir', 'linhas-foco', 'linhas-deslizar', 'linhas-mola', 'linhas-escala'];
export const LINE_SAMPLED = LINE_ANIMS.filter((a) => LETTER_SAMPLED.includes(a.replace('linhas-', 'letras-')));
/** Animação por palavra ou por linha → a curva da letra equivalente. Puro. */
export const unitToLetterAnim = (a) => String(a).replace(/^(palavras|linhas)-/, 'letras-');
const wordToLetterAnim = unitToLetterAnim;
/** Duração de cada letra (s) e o espaçamento entre as letras, pela duração do texto. */
export function letterTiming(l, count) {
  const dur = Math.max(0.2, Number(l.end) - Number(l.start) || 3);
  // duração e atraso por letra: o que a pessoa escolheu, ou o automático
  const d = hasNum(l.letterDur) && Number(l.letterDur) > 0 ? Number(l.letterDur) : Math.min(0.42, dur * 0.3);
  const total = Math.min(1.4, dur * 0.5);
  const stagger = hasNum(l.letterGap) ? Number(l.letterGap) : Math.max(0.02, Math.min(0.07, (total - d) / Math.max(1, count - 1)));
  return { d: +d.toFixed(3), stagger: +stagger.toFixed(4) };
}
/**
 * Quando cada letra entra (animações por letra). Para cada linha: [{ u, t, d }] — t = segundos
 * desde o começo do texto (null nos espaços). A mesma conta na prévia e no render. Puro.
 */
export function letterPlan(l, lines) {
  if (!LETTER_ANIMS.includes(l?.animIn)) return null;
  const units = lines.map((ln) => graphemes(ln));
  const count = units.flat().filter((u) => u.trim()).length || 1;
  const { d, stagger: gap } = letterTiming(l, count);
  return stagger(units, l, d, gap);
}
/** Progresso de uma letra no tempo `tRel` (0..1) e os valores da animação. Puro: prévia e render. */
export function letterFrame(anim, p, l = {}) {
  const e = 1 - (1 - p) * (1 - p) * (1 - p); // ease-out cúbico
  // distância (fração da altura) e intensidade do overshoot: o que a pessoa escolheu, ou o padrão
  const dist = (def) => (hasNum(l.letterDist) ? Number(l.letterDist) : def);
  const over = hasNum(l.overshoot) ? Number(l.overshoot) : 0.5;
  if (anim === 'letras-subir') return { dy: (1 - e) * dist(0.06), scale: 1, blur: 0, alpha: e };
  // em foco (Motion Design): sobe um pouco do desfocado ao nítido, sem escala nem pulo
  if (anim === 'letras-foco') { const s = Math.sin((Math.PI / 2) * p); return { dy: (1 - s) * dist(0.03), scale: 1, blur: (1 - s) * 0.014, alpha: s }; }
  // sobe do desfoque: sobe, desfoca e aumenta junto, e assenta
  if (anim === 'letras-desfoque-subir') return { dy: (1 - e) * dist(0.05), scale: 1.12 - 0.12 * e, blur: (1 - e) * 0.012, alpha: e };
  // mola: passa do ponto (overshoot) e assenta
  if (anim === 'letras-mola') return { dy: 0, scale: Math.max(0, easeBack(p, over)), blur: 0, alpha: Math.min(1, p * 3) };
  // queda: entra de cima acelerando, ultrapassa a linha e volta
  if (anim === 'letras-queda') return { dy: (1 - easeBack(p, over)) * -dist(0.1), scale: 1, blur: 0, alpha: Math.min(1, p * 2.5) };
  // assenta de uma escala maior, sem deslocar
  if (anim === 'letras-escala') return { dy: 0, scale: 1.35 - 0.35 * e, blur: 0, alpha: e };
  // empurrão lateral curto, quase sem inércia: chega da direita com desaceleração forte (dx em fração da largura)
  if (anim === 'letras-empurrao') return { dx: (1 - p) ** 5 * dist(0.05), dy: 0, scale: 1, blur: 0, alpha: Math.min(1, p * 4) };
  // desliza da esquerda (o contrário do empurrão), com desaceleração suave
  if (anim === 'letras-deslizar') return { dx: -(1 - e) * dist(0.08), dy: 0, scale: 1, blur: 0, alpha: e };
  // impacto: a letra cai "da tela" (bem grande e desfocada) e bate no lugar
  if (anim === 'letras-impacto') return { dy: 0, scale: 1 + (1 - e) * 1.6, blur: (1 - e) * 0.01, alpha: Math.min(1, p * 2.5) };
  // elástica: sobe de baixo, passa da linha (overshoot) e volta
  if (anim === 'letras-elastico') return { dy: (1 - easeBack(p, over)) * dist(0.08), scale: 1, blur: 0, alpha: Math.min(1, p * 2.5) };
  if (anim === 'letras-pop') {
    // 0 → 115% → 100%, em dois trechos lineares (como os \t do libass)
    const s = p < 0.6 ? (p / 0.6) * 1.15 : 1.15 - ((p - 0.6) / 0.4) * 0.15;
    return { dy: 0, scale: Math.max(0, s), blur: 0, alpha: Math.min(1, p * 3) };
  }
  return { dy: 0, scale: 1, blur: (1 - e) * 0.012, alpha: e }; // desfoque: fração da altura
}
/**
 * Passos de uma animação por letra amostrada: [{ t0, t1, f }] — `f` é o quadro (letterFrame) de
 * t0 a t1 (segundos desde o começo da letra). O último passo vai de `d` até o fim (t1 = null).
 * O render usa estes passos (ASS não tem curvas); a prévia usa letterFrame direto. Puro.
 */
export function letterSegments(anim, d, steps = 10, l = {}) {
  const out = [];
  for (let k = 0; k <= steps; k++) {
    const p = k / steps;
    out.push({ t0: +(d * p).toFixed(4), t1: k < steps ? +(d * (k + 1) / steps).toFixed(4) : null, f: letterFrame(anim, p, l) });
  }
  return out;
}
/** Progresso de uma palavra no tempo: delega à curva da letra equivalente. Puro. */
export function wordFrame(anim, p, l = {}) {
  return letterFrame(wordToLetterAnim(anim), p, l);
}
/** Duração e atraso de cada palavra (como letterTiming, mas mais lento). */
export function wordTiming(l, count) {
  const dur = Math.max(0.2, Number(l.end) - Number(l.start) || 3);
  const d = hasNum(l.wordDur) && Number(l.wordDur) > 0 ? Number(l.wordDur) : Math.min(0.5, dur * 0.35);
  const total = Math.min(2, dur * 0.6);
  const stagger = hasNum(l.wordGap) ? Number(l.wordGap) : Math.max(0.05, Math.min(0.15, (total - d) / Math.max(1, count - 1)));
  return { d: +d.toFixed(3), stagger: +stagger.toFixed(4) };
}
/** Duração e atraso de cada linha (usa os mesmos campos das palavras, wordDur/wordGap). */
export function lineTiming(l, count) {
  const dur = Math.max(0.2, Number(l.end) - Number(l.start) || 3);
  const d = hasNum(l.wordDur) && Number(l.wordDur) > 0 ? Number(l.wordDur) : Math.min(0.6, dur * 0.35);
  const total = Math.min(2, dur * 0.6);
  const stagger = hasNum(l.wordGap) ? Number(l.wordGap) : Math.max(0.12, Math.min(0.3, (total - d) / Math.max(1, count - 1)));
  return { d: +d.toFixed(3), stagger: +stagger.toFixed(4) };
}
/**
 * Quando cada palavra (ou linha, nas animações "linhas-") entra: [line][unidade]{u, t, d}.
 * Linha = uma unidade só com a linha inteira. Mesma conta na prévia e no render. Puro.
 */
export function wordPlan(l, lines) {
  const byLine = LINE_ANIMS.includes(l?.animIn);
  if (!byLine && !WORD_ANIMS.includes(l?.animIn)) return null;
  // linha: o recuo do começo fica parado (como o espaço entre palavras) e o resto entra inteiro
  const units = lines.map((ln) => (byLine ? (String(ln).trim() ? /^(\s*)([\s\S]*)$/.exec(String(ln)).slice(1).filter(Boolean) : []) : String(ln).split(/(\s+)/).filter(Boolean)));
  const count = units.flat().filter((u) => u.trim()).length || 1;
  const { d, stagger: gap } = (byLine ? lineTiming : wordTiming)(l, count);
  return stagger(units, l, d, gap);
}
/** Passos amostrados de uma animação por palavra (como letterSegments). Puro. */
export function wordSegments(anim, d, steps = 10, l = {}) {
  const out = [];
  for (let k = 0; k <= steps; k++) {
    const p = k / steps;
    out.push({ t0: +(d * p).toFixed(4), t1: k < steps ? +(d * (k + 1) / steps).toFixed(4) : null, f: wordFrame(anim, p, l) });
  }
  return out;
}
/** Entradas que revelam o texto aos poucos (letra a letra / palavra a palavra). */
export const REVEAL_ANIMS = ['typewriter', 'words'];
/**
 * Quando cada pedaço do texto aparece (máquina de escrever / palavra por palavra): para cada
 * linha, [{ u: texto, t: segundos desde o começo do texto | null (espaço) }]. A mesma conta
 * na prévia e no render. null quando o texto não tem essa entrada. Puro.
 */
export function revealPlan(l, lines) {
  if (!REVEAL_ANIMS.includes(l?.animIn)) return null;
  const dur = Math.max(0.2, Number(l.end) - Number(l.start) || 3);
  const total = Math.min(2, dur * 0.6);
  const units = lines.map((ln) => (l.animIn === 'words' ? String(ln).split(/(\s+)/).filter(Boolean) : graphemes(ln)));
  const count = units.flat().filter((u) => u.trim()).length || 1;
  let k = 0;
  return units.map((us) => us.map((u) => ({ u, t: u.trim() ? +((k++ * total) / count).toFixed(3) : null })));
}
export const TEXT_ANIMS_OUT = {
  none: 'Nenhuma', fade: 'Fade', zoom: 'Encolher',
  'slide-down': 'Descer saindo', 'slide-up': 'Subir saindo', 'slide-left': 'Sair pela esquerda', 'slide-right': 'Sair pela direita',
  pop: 'Pop (estoura)', grow: 'Crescer e sumir', blur: 'Desfocar saindo', spin: 'Girar saindo',
};
/** Saídas que também esmaecem (o \\fad do render). */
export const TEXT_OUT_FADES = new Set(['fade', 'slide-down', 'slide-up', 'slide-left', 'slide-right', 'grow', 'blur', 'spin']);
/** Deslocamento das saídas que andam (fração da tela). */
export const TEXT_OUT_MOVES = { 'slide-down': [0, 0.06], 'slide-up': [0, -0.06], 'slide-left': [-0.2, 0], 'slide-right': [0.2, 0] };
/**
 * Quadro da saída do texto no progresso q (0 = começou a sair, 1 = sumiu), para a prévia —
 * as mesmas contas do render (texts.js). → { alpha, scale, dx, dy (fração), rot (graus), blur (px a 1080) }
 */
export function textInFrame(anim, q) {
  const p = Math.max(0, Math.min(1, Number(q) || 0));
  const f = { alpha: 1, scale: 1, dx: 0, dy: 0, rot: 0, blur: 0 };
  if (['fade', 'slide-up', 'slide-left', 'zoom', 'blur-in', 'slide-down', 'grow', 'spin-in'].includes(anim)) f.alpha = p;
  if (anim === 'slide-up') f.dy = 0.06 * (1 - p);
  if (anim === 'slide-down') f.dy = -0.06 * (1 - p);
  if (anim === 'slide-left') f.dx = 0.2 * (1 - p);
  if (anim === 'zoom') f.scale = 0.6 + 0.4 * p;
  if (anim === 'pop') f.scale = p < 0.6 ? 1.15 * (p / 0.6) : 1.15 - 0.15 * ((p - 0.6) / 0.4);
  if (anim === 'grow') f.scale = p;
  if (anim === 'blur-in') f.blur = 18 * (1 - p);
  if (anim === 'spin-in') { f.rot = -360 * (1 - p); f.scale = p; }
  return f;
}
/** Quadro da saída (ver textInFrame). */
export function textOutFrame(anim, q) {
  const p = Math.max(0, Math.min(1, Number(q) || 0));
  const f = { alpha: TEXT_OUT_FADES.has(anim) ? 1 - p : 1, scale: 1, dx: 0, dy: 0, rot: 0, blur: 0 };
  const mv = TEXT_OUT_MOVES[anim];
  if (mv) { f.dx = mv[0] * p; f.dy = mv[1] * p; }
  if (anim === 'zoom') f.scale = 1 - p;
  if (anim === 'pop') f.scale = p < 0.6 ? 1 + 0.15 * (p / 0.6) : 1.15 * (1 - (p - 0.6) / 0.4);
  if (anim === 'grow') f.scale = 1 + 0.5 * p;
  if (anim === 'blur') f.blur = 18 * p;
  if (anim === 'spin') { f.rot = -360 * p; f.scale = 1 - p; }
  return f;
}
/** Fundo do texto: só contorno, caixa sólida ou nada. */
export const TEXT_BOXES = { outline: 'Contorno', box: 'Caixa', none: 'Sem fundo' };

/** Altura da linha do texto (em "em", igual ao line-height do CSS da prévia). */
export const TEXT_LINE_H = 1.15;
export const TEXT_PAD_DEFAULT = 0.28;
/**
 * Medidas da caixa de cada linha, em "em" (tamanho da letra) — a MESMA conta na prévia e
 * no render. pad = folga dos lados (Tamanho do fundo); em cima/embaixo é 43% disso.
 * radius 0–1 = canto reto até a ponta toda arredondada (pílula).
 */
export function textBoxMetrics(l) {
  const L = textLook(l);
  const box = L.bg;
  const pad = box ? num(l.pad, 0, 1.2, TEXT_PAD_DEFAULT) : 0;
  // fundo inteiro (uma forma atrás do bloco): a folga é igual nos 4 lados e não mexe na
  // altura das linhas (a entrelinha muda só o texto)
  const block = box && L.bgMode === 'block';
  const padY = block ? pad : pad * 0.43;
  const boxH = TEXT_LINE_H + 2 * padY;
  return { padX: pad, padY, boxH, block, pitch: box && !block ? boxH : TEXT_LINE_H, r: box ? num(l.radius, 0, 1, 0) * (block ? 1 : boxH / 2) : 0 };
}

/**
 * Modelos de texto prontos (os mais usados em Reels/Shorts). Cada um é só um conjunto
 * de valores iniciais — depois tudo pode ser mudado no texto.
 * x/y: centro do texto em fração da tela · size: altura da letra em fração da altura.
 */
export const TEXT_TEMPLATES = {
  titulo: { label: 'Título de capítulo', text: 'CAPÍTULO 1', font: 'montserrat', size: 0.062, color: '#FFFFFF', box: 'box', boxColor: '#111111', x: 0.5, y: 0.16, animIn: 'slide-up', animOut: 'fade' },
  episodio: { label: 'Episódio', text: 'EPISÓDIO 1', font: 'bebas', size: 0.05, color: '#111111', box: 'box', boxColor: '#FFFFFF', x: 0.5, y: 0.1, animIn: 'pop', animOut: 'fade' },
  chamada: { label: 'Chamada (CTA)', text: 'Comenta AQUI 👇', font: 'anton', size: 0.06, color: '#FFE24B', box: 'outline', boxColor: '#000000', x: 0.5, y: 0.74, animIn: 'pop', animOut: 'zoom' },
  destaque: { label: 'Número em destaque', text: '3 DICAS', font: 'archivo', size: 0.09, color: '#FF6B35', box: 'outline', boxColor: '#FFFFFF', x: 0.5, y: 0.3, animIn: 'zoom', animOut: 'fade' },
  nome: { label: 'Nome (lower third)', text: 'Seu Nome\nEspecialista', font: 'poppins', size: 0.04, color: '#FFFFFF', box: 'box', boxColor: '#FF6B35', x: 0.32, y: 0.84, animIn: 'slide-left', animOut: 'fade' },
  citacao: { label: 'Citação', text: '“Uma frase marcante”', font: 'playfair', size: 0.05, color: '#FFFFFF', box: 'outline', boxColor: '#000000', x: 0.5, y: 0.5, animIn: 'fade', animOut: 'fade' },
  neon: { label: 'Neon', text: 'NOVIDADE', font: 'righteous', size: 0.07, color: '#22D3EE', box: 'outline', boxColor: '#0B3B47', x: 0.5, y: 0.4, animIn: 'fade', animOut: 'fade' },
  simples: { label: 'Texto simples', text: 'Seu texto aqui', font: 'poppins', size: 0.045, color: '#FFFFFF', box: 'outline', boxColor: '#000000', x: 0.5, y: 0.5, animIn: 'fade', animOut: 'fade' },
};

/** Efeitos de vídeo aplicados só nos momentos escolhidos (faixa EFEITOS da timeline). */
export const VIDEO_FX = {
  bw: 'Preto e branco',
  retro: 'Retrô',
  nostalgic: 'Nostálgico (sépia)',
  grain: 'Grão de filme',
  vignette: 'Vinheta',
  softvignette: 'Vinheta leve',
  film: 'Moldura de filme',
  blur: 'Desfoque',
  glow: 'Brilho',
  vhs: 'VHS',
  glitch: 'Glitch',
  shake: 'Tremor',
  strobe: 'Flash (estroboscópio)',
  negative: 'Negativo',
  mirror: 'Espelho',
  pixel: 'Pixelado',
  cold: 'Frio',
  warm: 'Quente',
  saturated: 'Cores vivas',
  // ── como o painel do Film Impact (categorias do Premiere) ──
  blursoft: 'Desfoque suave',
  bokeh: 'Desfoque bokeh',
  chblur: 'Desfoque de canal',
  motionblur: 'Desfoque de movimento',
  sharpen: 'Nitidez',
  faded: 'Desbotado',
  contrast: 'Alto contraste',
  tealorange: 'Teal & orange',
  cinematic: 'Cinematográfico',
  desat: 'Dessaturar',
  tint: 'Duotone azul',
  brighten: 'Clarear',
  darken: 'Escurecer',
  exposure: 'Exposição +',
  vflip: 'Espelho vertical',
  fisheye: 'Olho de peixe',
  tilt: 'Inclinar',
  posterize: 'Posterizar',
  edges: 'Contorno (bordas)',
  sketch: 'Desenho a lápis',
  emboss: 'Relevo',
  noisehard: 'Ruído forte',
  goldlight: 'Luz dourada',
  zoomfix: 'Aumentar (zoom 125%)',
  zoomfix2: 'Aproximar forte (zoom 150%)',
  sway: 'Balançar',
  handheld: 'Câmera na mão',
  shakehard: 'Tremor forte',
  persp3d: 'Perspectiva 3D',
  tiltr: 'Inclinar para a direita',
  wideangle: 'Grande-angular',
  rgbsplit: 'Divisão RGB',
  pixelbig: 'Pixelado forte',
  grid3: 'Grade (terços)',
  frame: 'Moldura branca',
  black: 'Tela preta',
  white: 'Tela branca',
  letterbox: 'Faixas de cinema 2.35',
  pillarbox: 'Faixas laterais',
  pulse: 'Pulso de luz',
  coolglow: 'Brilho frio',
  scanlines: 'Linhas de TV',
  static: 'Estática',
  summer: 'Verão',
  winter: 'Inverno',
  matrix: 'Matrix (verde)',
  noir: 'Noir',
  popart: 'Pop art',
  // Tempo
  echo: 'Eco (rastro de movimento)',
  trails: 'Rastro de luz',
  ghost: 'Fantasma (quadro duplo)',
  motionpop: 'Realçar movimento',
};
/** Aproximação do efeito na prévia do editor (CSS). O render usa FFmpeg. */
export const VIDEO_FX_CSS = {
  bw: 'grayscale(1)',
  retro: 'sepia(0.35) contrast(1.1) saturate(0.85)',
  nostalgic: 'sepia(0.85) contrast(1.05)',
  grain: 'contrast(1.05)',
  vignette: 'brightness(0.92)',
  softvignette: 'brightness(0.98)',
  film: 'contrast(1.08)',
  blur: 'blur(6px)',
  glow: 'brightness(1.12) saturate(1.35)',
  vhs: 'saturate(1.3) contrast(1.1)',
  glitch: 'hue-rotate(25deg) contrast(1.2)',
  shake: '',
  strobe: '',
  negative: 'invert(1)',
  mirror: '',
  pixel: '',
  cold: 'hue-rotate(-12deg) saturate(0.9) brightness(1.03)',
  warm: 'sepia(0.25) saturate(1.15)',
  saturated: 'saturate(1.9) contrast(1.08)',
  blursoft: 'blur(2px)',
  bokeh: 'blur(8px) brightness(1.05) saturate(1.2)',
  chblur: 'blur(1.5px) hue-rotate(8deg) saturate(1.3)',
  motionblur: 'blur(3px)',
  sharpen: 'contrast(1.15) saturate(1.05)',
  faded: 'contrast(0.82) saturate(0.7) brightness(1.05)',
  contrast: 'contrast(1.45) saturate(1.1)',
  tealorange: 'sepia(0.25) saturate(1.4) hue-rotate(-8deg)',
  cinematic: 'contrast(1.15) saturate(0.85) sepia(0.12)',
  desat: 'saturate(0.4)',
  tint: 'grayscale(1) sepia(1) hue-rotate(170deg) saturate(2.5)',
  brighten: 'brightness(1.2)',
  darken: 'brightness(0.78)',
  exposure: 'brightness(1.4)',
  vflip: '',
  fisheye: 'contrast(1.02)',
  tilt: '',
  posterize: 'contrast(1.4) saturate(1.4)',
  edges: 'contrast(2.2) saturate(1.5)',
  sketch: 'grayscale(1) contrast(2.5) brightness(1.4)',
  emboss: 'grayscale(1) contrast(1.6)',
  noisehard: 'contrast(1.1)',
  goldlight: 'sepia(0.3) brightness(1.08) saturate(1.25)',
  zoomfix: '',
  zoomfix2: '',
  sway: '',
  handheld: '',
  shakehard: '',
  persp3d: '',
  tiltr: '',
  wideangle: 'contrast(1.02)',
  rgbsplit: 'saturate(1.4) hue-rotate(6deg)',
  pixelbig: '',
  grid3: '',
  frame: '',
  black: 'brightness(0)',
  white: 'brightness(0) invert(1)',
  letterbox: 'contrast(1.05)',
  pillarbox: '',
  pulse: 'brightness(1.12)',
  coolglow: 'hue-rotate(-14deg) brightness(1.08) saturate(1.1)',
  scanlines: 'contrast(1.05)',
  static: 'saturate(0.3) contrast(1.2)',
  summer: 'sepia(0.2) saturate(1.4) brightness(1.04)',
  winter: 'hue-rotate(-18deg) saturate(0.75)',
  matrix: 'hue-rotate(60deg) saturate(1.2) contrast(1.15)',
  noir: 'grayscale(1) contrast(1.5) brightness(0.95)',
  popart: 'saturate(2.2) contrast(1.4)',
  echo: 'blur(0.8px) contrast(1.05)',
  trails: 'brightness(1.08) contrast(1.08)',
  ghost: 'blur(0.5px) opacity(0.92)',
  motionpop: 'contrast(1.25) saturate(1.1)',
};

const HEX = /^#[0-9A-Fa-f]{6}$/;

/** Alinhamento do parágrafo (como os botões do Premiere) e vertical do bloco. */
export const TEXT_ALIGNS = ['left', 'center', 'right', 'justify-left', 'justify-center', 'justify-right', 'justify-all'];
export const TEXT_VALIGNS = ['top', 'center', 'bottom'];
/**
 * Aparência e tipografia de um texto (como o Essential Graphics do Premiere), com os
 * padrões dos textos antigos (`box`: contorno/caixa). A MESMA leitura na prévia e no render.
 * Medidas em px ficam em fração da ALTURA do quadro (como `size`); tracking em 1/1000 em.
 */
export function textLook(l) {
  const box = l?.box;
  const legacyStroke = l?.kind !== 'shape' && (box === 'outline' || box == null); // forma nasce sem contorno
  const hasNew = (k) => l != null && l[k] != null;
  const size = num(l?.size, 0.015, 0.2, 0.05);
  return {
    fill: l?.fill !== false,
    fillColor: HEX.test(l?.color) ? l.color : '#FFFFFF',
    stroke: hasNew('stroke') ? l.stroke === true : legacyStroke,
    strokeColor: HEX.test(l?.strokeColor) ? l.strokeColor : HEX.test(l?.boxColor) ? l.boxColor : '#000000',
    // largura do contorno (fração da altura); o padrão antigo era 3,5% do tamanho da letra
    strokeW: hasNew('strokeW') ? num(l.strokeW, 0, 0.05, 0) : +(size * 0.035).toFixed(5),
    strokePos: l?.strokePos === 'center' ? 'center' : 'outer',
    bg: hasNew('bg') ? l.bg === true : box === 'box',
    bgColor: HEX.test(l?.bgColor) ? l.bgColor : HEX.test(l?.boxColor) ? l.boxColor : '#000000',
    bgOpacity: num(l?.bgOpacity, 0, 1, 1),
    // 'lines' = uma caixa por linha (junto com o texto); 'block' = uma forma atrás do bloco
    bgMode: l?.bgMode === 'block' || l?.bgMode === 'lines' ? l.bgMode : hasNew('bg') ? 'block' : 'lines',
    shadow: l?.shadow === true,
    shadowColor: HEX.test(l?.shadowColor) ? l.shadowColor : '#000000',
    shadowOpacity: num(l?.shadowOpacity, 0, 1, 0.75),
    shadowAngle: num(l?.shadowAngle, -360, 360, 135),
    shadowDist: num(l?.shadowDist, 0, 0.1, 0.004),
    shadowBlur: num(l?.shadowBlur, 0, 0.05, 0.004),
    bold: l?.bold === true,
    italic: l?.italic === true,
    caps: l?.caps === true,
    smallCaps: l?.smallCaps === true,
    underline: l?.underline === true,
    script: l?.script === 'super' || l?.script === 'sub' ? l.script : null,
    align: TEXT_ALIGNS.includes(l?.align) ? l.align : 'center',
    valign: TEXT_VALIGNS.includes(l?.valign) ? l.valign : 'center',
    tracking: num(l?.tracking, -500, 1000, 0),
    leading: num(l?.leading, -0.1, 0.2, 0),
    baseline: num(l?.baseline, -0.1, 0.1, 0),
    rot: num(l?.rot, -3600, 3600, 0),
    opacity: num(l?.opacity, 0, 1, 1),
    scale: num(l?.scale, 0.1, 5, 1),
  };
}
/** Alinhamento de cada linha: o "justificado" alinha as linhas pela regra do Premiere. */
export function lineAlign(align, isLast) {
  if (align === 'left' || align === 'center' || align === 'right') return align;
  if (align === 'justify-all') return 'left';
  return isLast ? align.replace('justify-', '') : 'left';
}
/** Tamanho efetivo (fração da altura) com escala e sobrescrito/subscrito. */
export function textEm(l) {
  const L = textLook(l);
  return num(l?.size, 0.015, 0.2, 0.05) * L.scale * (L.script ? 0.62 : 1);
}
/** Texto que aparece (TODAS MAIÚSCULAS). */
/**
 * Contador: o número do texto (inteiro) sobe do zero até o valor, com desaceleração, nos primeiros
 * 70% da camada (até 2,5 s). Mesma conta na prévia (countText) e no render (expandCounterLayers).
 */
const fmtThousands = (v) => String(v).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
export function countTarget(text) {
  const m = String(text ?? '').match(/\d[\d.,]*/);
  if (!m) return null;
  const n = Number(m[0].replace(/[.,]/g, ''));
  return Number.isFinite(n) ? n : null;
}
export function countDur(l) {
  return Math.min(2.5, Math.max(0.4, (Number(l.end) - Number(l.start) || 3) * 0.7));
}
/** Texto da camada `t` segundos depois do começo (contador). Sem número, o texto é o mesmo. */
export function countText(l, t) {
  const target = countTarget(l.text);
  if (target == null) return String(l.text ?? '');
  const p = Math.max(0, Math.min(1, t / countDur(l)));
  const v = Math.round(target * (1 - (1 - p) ** 3));
  return String(l.text).replace(/\d[\d.,]*/, fmtThousands(v));
}
/** Troca cada camada de contador por passos (uma camada por passo, com o número daquele instante). */
export function expandCounterLayers(layers, steps = 12) {
  const out = [];
  for (const l of layers) {
    if (!l.count || l.kind === 'shape' || countTarget(l.text) == null) { out.push(l); continue; }
    const dur = Number(l.end) - Number(l.start);
    const d = countDur(l);
    for (let k = 0; k <= steps; k++) {
      const t0 = Math.min(dur, (d * k) / steps);
      const t1 = k < steps ? Math.min(dur, (d * (k + 1)) / steps) : dur;
      if (t1 - t0 < 0.02) continue;
      // só o 1º passo faz a entrada e só o último faz a saída (senão cada número novo
      // entraria de novo com a animação e o contador piscaria no vídeo final)
      const first = !out.some((x) => x.countOf === l);
      const last = t1 >= dur - 1e-6;
      out.push({ ...l, count: false, countOf: l, text: countText(l, t0), start: +(l.start + t0).toFixed(3), end: +(l.start + t1).toFixed(3), ...(first ? {} : { animIn: 'none' }), ...(last ? {} : { animOut: 'none' }),
        // com motion, a pose e a entrada/saída contam do começo/fim da camada original
        ...(hasTextMotion(l) ? { motionStart: l.start, motionEnd: l.end } : {}) });
    }
  }
  for (const x of out) delete x.countOf;
  return out;
}
export function textShown(l) {
  const t = String(l?.text ?? '');
  return textLook(l).caps ? t.toUpperCase() : t;
}
const num = (v, lo, hi, def) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : def);
const pickOf = (obj, v, def) => (Object.hasOwn(obj, v) ? v : def);

/** Normaliza as camadas de texto (vindas do cliente). `fonts` = ids de fonte válidos. */
/** Formas (como as do Premiere): retângulo e elipse. */
export const SHAPES = { rect: 'Retângulo', ellipse: 'Elipse' };
/** Entrada de forma que estica a partir de um lado (como uma barra se abrindo). */
export const SHAPE_REVEALS = { left: 'Esticar da esquerda', right: 'Esticar da direita', up: 'Subir de baixo', center: 'Abrir do centro' };
/** Duração das entradas/saídas das formas e dos textos (ms) — a mesma do render (texts.js). */
export const SHAPE_ANIM_MS = 350;
/**
 * Quadro da forma no instante `t` (segundos desde o começo dela), para a prévia — as mesmas
 * contas do render: esmaece na entrada/saída (\fad) e estica pelo lado escolhido (\fscx/\fscy).
 * → { alpha, sx, sy, origin } (origin = ponto fixo do CSS transform-origin). Puro.
 */
export function shapeFrame(l, t) {
  const len = Math.max(0, (Number(l.end) || 0) - (Number(l.start) || 0));
  // duração da entrada/saída: a escolhida na forma (animInDur/animOutDur) ou 0,35 s
  const { inS, outS } = textAnimDur(l);
  const f = { alpha: 1, sx: 1, sy: 1, origin: 'center' };
  const pin = inS > 0 ? Math.max(0, Math.min(1, t / inS)) : 1;
  const pout = outS > 0 ? Math.max(0, Math.min(1, (len - t) / outS)) : 1;
  const cam = (Number(l.camFrom) || 1) !== 1 || (Number(l.camTo) || 1) !== 1;
  const rv = !cam && Object.hasOwn(SHAPE_REVEALS, l.reveal) ? l.reveal : null;
  if (!rv && ['fade', 'slide-up', 'slide-left', 'zoom'].includes(l.animIn)) f.alpha *= pin;
  if (TEXT_OUT_FADES.has(l.animOut)) f.alpha *= pout;
  if (rv === 'up') { f.sy = pin; f.origin = 'center bottom'; } else if (rv) { f.sx = pin; f.origin = rv === 'left' ? 'left center' : rv === 'right' ? 'right center' : 'center'; }
  return f;
}
/**
 * Forma na faixa de textos/gráficos: centro x/y e tamanho w/h em fração da tela (w da
 * largura, h da altura); cantos 0–1 (retângulo); o resto da aparência é a do texto.
 */
function cleanShape(l) {
  const start = Number(l?.start);
  const end = Number(l?.end);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end - start < 0.2) return null;
  return {
    kind: 'shape',
    shape: pickOf(SHAPES, l.shape, 'rect'),
    text: '',
    start: Math.max(0, start),
    end: Math.min(start + 600, end),
    x: num(l.x, -0.5, 1.5, 0.5),
    y: num(l.y, -0.5, 1.5, 0.5),
    w: num(l.w, 0.005, 3, 0.4),
    h: num(l.h, 0.005, 3, 0.1),
    color: HEX.test(l.color) ? l.color : '#FF6B35',
    radius: num(l.radius, 0, 1, 0),
    animIn: pickOf(TEXT_ANIMS_IN, l.animIn, 'fade'),
    animOut: pickOf(TEXT_ANIMS_OUT, l.animOut, 'fade'),
    // forma que "estica" a partir de um lado (barras de nome, sublinhados, caixas que se abrem)
    ...(Object.hasOwn(SHAPE_REVEALS, l.reveal) ? { reveal: l.reveal } : {}),
    // câmera da forma: escala de camFrom a camTo na duração (1 = parada)
    ...(l.camFrom != null || l.camTo != null ? { camFrom: num(l.camFrom, 0.5, 2, 1), camTo: num(l.camTo, 0.5, 2, 1) } : {}),
    ...pickLook({ ...l, bg: undefined }),
    // quadros-chave, movimento contínuo, duração da entrada/saída e grupo (shared/textMotion.js)
    ...cleanTextMotionFields(l),
  };
}

export function cleanTextLayers(raw, fonts = null, max = 30) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const l of raw) {
    if (l?.kind === 'shape') {
      const sh = cleanShape(l);
      if (sh) out.push(sh);
      if (out.length >= max) break;
      continue;
    }
    const text = String(l?.text ?? '').replace(/\r/g, '').slice(0, 200);
    const start = Number(l?.start);
    const end = Number(l?.end);
    if (!text.trim() || !Number.isFinite(start) || !Number.isFinite(end) || end - start < 0.2) continue;
    out.push({
      text,
      start: Math.max(0, start),
      end: Math.min(start + 600, end),
      // fonte da lista ou "custom:<id>" (fonte enviada pela pessoa — o servidor confere o dono)
      font: typeof l.font === 'string' && ((!fonts || fonts.includes(l.font)) || /^custom:[\w-]{1,40}$/.test(l.font)) ? l.font : 'poppins',
      // estilo do arquivo da fonte (Regular, Itálico, Black…), como nas legendas
      ...(typeof l.fontStyle === 'string' && l.fontStyle && isFontStyle(l.font, l.fontStyle) ? { fontStyle: l.fontStyle } : {}),
      size: num(l.size, 0.015, 0.2, 0.05),
      color: HEX.test(l.color) ? l.color : '#FFFFFF',
      box: pickOf(TEXT_BOXES, l.box, 'outline'),
      boxColor: HEX.test(l.boxColor) ? l.boxColor : '#000000',
      // caixa: tamanho do fundo (folga) e arredondar os cantos
      ...(l.box === 'box' || l.bg === true ? { pad: num(l.pad, 0, 1.2, TEXT_PAD_DEFAULT), radius: num(l.radius, 0, 1, 0) } : {}),
      // aparência e tipografia (Propriedades, como no Premiere) — só o que foi mudado
      ...pickLook(l),
      x: num(l.x, 0, 1, 0.5),
      y: num(l.y, 0, 1, 0.5),
      animIn: pickOf(TEXT_ANIMS_IN, l.animIn, 'fade'),
      animOut: pickOf(TEXT_ANIMS_OUT, l.animOut, 'fade'),
      ...(l.count === true && countTarget(text) != null ? { count: true } : {}),
      // animação por letra: duração, atraso, distância e overshoot (só quando a pessoa mexeu)
      ...(hasNum(l.letterDur) ? { letterDur: num(l.letterDur, 0.1, 1.5, 0.4) } : {}),
      ...(hasNum(l.letterGap) ? { letterGap: num(l.letterGap, 0, 0.2, 0.05) } : {}),
      ...(hasNum(l.letterDist) ? { letterDist: num(l.letterDist, 0, 0.3, 0.06) } : {}),
      ...(hasNum(l.overshoot) ? { overshoot: num(l.overshoot, 0, 1, 0.5) } : {}),
      // animação por palavra: duração e atraso (distância e overshoot são os mesmos das letras)
      ...(hasNum(l.wordDur) ? { wordDur: num(l.wordDur, 0.15, 2, 0.5) } : {}),
      ...(hasNum(l.wordGap) ? { wordGap: num(l.wordGap, 0, 0.5, 0.1) } : {}),
      // ordem do escalonamento das letras/palavras/linhas (padrão: do começo ao fim)
      ...(Object.hasOwn(STAGGER_ORDERS, l.staggerOrder) && l.staggerOrder !== 'start' ? { staggerOrder: l.staggerOrder } : {}),
      // quadros-chave, movimento contínuo, duração da entrada/saída e grupo (shared/textMotion.js)
      ...cleanTextMotionFields(l),
    });
    if (out.length >= max) break;
  }
  return out;
}

/** Campos novos de aparência/tipografia que vieram no texto (normalizados). */
function pickLook(l) {
  const L = textLook(l);
  const out = {};
  const keys = ['fill', 'stroke', 'strokeColor', 'strokeW', 'strokePos', 'bg', 'bgColor', 'bgOpacity', 'bgMode', 'shadow', 'shadowColor', 'shadowOpacity', 'shadowAngle', 'shadowDist', 'shadowBlur',
    'bold', 'italic', 'caps', 'smallCaps', 'underline', 'script', 'align', 'valign', 'tracking', 'leading', 'baseline', 'rot', 'opacity', 'scale'];
  for (const k of keys) if (l[k] != null) out[k] = L[k];
  if (out.script === null) delete out.script;
  return out;
}

/** Normaliza os momentos de efeito de vídeo. */
export function cleanFxMoments(raw, max = 40) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const m of raw) {
    const start = Number(m?.start);
    const end = Number(m?.end);
    if (!Object.hasOwn(VIDEO_FX, m?.effect) || !Number.isFinite(start) || !Number.isFinite(end) || end - start < 0.15) continue;
    out.push({ start: Math.max(0, start), end: Math.min(start + 600, end), effect: m.effect });
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Chroma key (fundo verde/azul) das mídias, como o "Keying" dos programas de motion: a cor
 * vira transparência e o vazamento de cor nas bordas é tirado. Puro.
 * → { color: '#rrggbb', similarity 0.05–0.6, smooth 0–0.4, spill: 'green'|'blue' } | null
 */
export const KEY_PRESETS = { green: '#00FF00', blue: '#0047FF' };
export function cleanKey(k) {
  if (!k || typeof k !== 'object') return null;
  const preset = Object.hasOwn(KEY_PRESETS, k.color) ? k.color : null;
  const hex = preset ? KEY_PRESETS[preset] : /^#[0-9a-f]{6}$/i.test(String(k.color || '')) ? String(k.color).toUpperCase() : null;
  if (!hex) return null;
  const num = (v, lo, hi, def) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : def);
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return {
    color: hex,
    similarity: +num(k.similarity, 0.05, 0.6, 0.3).toFixed(3),
    smooth: +num(k.smooth, 0, 0.4, 0.08).toFixed(3),
    spill: g > r && g > b ? 'green' : b > r && b > g ? 'blue' : null,
  };
}
