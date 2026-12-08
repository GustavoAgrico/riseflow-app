// Reel VSL ("interface animada"): o apresentador fala e a tela responde. A câmera alterna
// TELA CHEIA (punch-in) e TELA DIVIDIDA (painel de vidro em cima, o apresentador num card
// embaixo), com troca animada de 0,45 s; cada palavra-chave entra na palavra falada; a
// legenda some na tela dividida e nas trocas; sons só nas trocas e nos impactos.
//
// Este módulo só PLANEJA (puro, compartilhado com os testes): janelas da câmera, punch de
// impacto, textos (camadas da timeline), objetos 3D, sons e o que esconder da legenda. O
// render da câmera é server/src/pipeline/vsl.js.

import { phraseChunks, composeLines, textWidthEm } from './kinetic.js';
import { conceptsIn } from './sceneElements.js';

export const VSL_COLORS = { fundo: '#1F123D', texto: '#FFFFFF', destaque: '#8B5CF6', apoio: '#B9A3FF', acento2: '#A59CC4' };
/**
 * Temas do Reel VSL: cores dos textos/cards e o ajuste do fundo da câmera (`bgFilter`, filtro
 * do FFmpeg sobre o fundo roxo e a moldura do card). `accent` = fonte da palavra de destaque
 * (o luxo usa Garamond itálico, como revistas).
 */
export const VSL_THEMES = {
  roxo: { label: 'Roxo neon', ...VSL_COLORS, bgFilter: '' },
  luxo: { label: 'Preto e ouro (luxo)', fundo: '#0E0C08', texto: '#FFFFFF', destaque: '#D4AF37', apoio: '#F3D98B', acento2: '#BFAF83', bgFilter: 'hue=s=0,eq=brightness=-0.12:contrast=1.08',
    accent: { font: 'garamond', fontStyle: '400i', widthFont: 'garamond-400i', tracking: 0 } },
  tech: { label: 'Azul tech', fundo: '#0B1B3A', texto: '#FFFFFF', destaque: '#38BDF8', apoio: '#A5E3FF', acento2: '#8FB3D9', bgFilter: 'hue=h=-60' },
  dinheiro: { label: 'Verde dinheiro', fundo: '#062A1E', texto: '#FFFFFF', destaque: '#22C55E', apoio: '#A7F3D0', acento2: '#93C7AE', bgFilter: 'hue=h=-130' },
  vibrante: { label: 'Rosa vibrante', fundo: '#3A0D2E', texto: '#FFFFFF', destaque: '#F472B6', apoio: '#FBCFE8', acento2: '#D7A6C4', bgFilter: 'hue=h=55' },
};
export const vslTheme = (id) => VSL_THEMES[id] || VSL_THEMES.roxo;
export const VSL_SWITCH = 0.45; // troca de layout (s)
export const VSL_PUNCH = 1.06; // punch-in base da tela cheia
export const VSL_IMPACT = 1.16; // punch seco na frase de impacto
// card do apresentador na tela dividida (frações do quadro 9:16) — igual à moldura PNG
export const VSL_CARD = { x: 44 / 1080, y: 980 / 1920, w: 992 / 1080, h: 896 / 1920 };

const W = (re) => new RegExp(`(?<!\\p{L})(?:${re})(?!\\p{L})`, 'iu');
// chamada para ação no fim (comenta, segue, link…): vira botão
const CTA = W('coment[ae]|comenta|segue|siga|me segue|link|clica|clique|salva|salve|compartilha|compartilhe|manda|chama|direct|inscreva|ativa o sininho|baixa|baixe|garanta|garante|acessa|acesse');
const IMPACT = W('nunca|sempre|tudo|nada|ningu[eé]m|segredo|verdade|erro|pare|agora|imposs[ií]vel|absurdo|simples|exatamente|jamais|todo mundo|ningu[eé]m');
const KICKER = {
  time: 'TEMPO', clock: 'ROTINA', money: 'DINHEIRO', spend: 'GASTOS', sale: 'VENDAS', brain: 'MENTE', idea: 'A IDEIA', think: 'PENSA COMIGO',
  growth: 'RESULTADO', fall: 'CUIDADO', fast: 'VELOCIDADE', error: 'O ERRO', alert: 'ATENÇÃO', right: 'O CERTO', goal: 'O OBJETIVO', fire: 'IMPORTANTE',
  secret: 'O SEGREDO', key: 'A CHAVE', phone: 'NAS REDES', work: 'NO TRABALHO', write: 'ANOTA AÍ', list: 'O PLANO', computer: 'NO DIGITAL',
  keyboard: 'NA PRÁTICA', leader: 'LIDERANÇA', strategy: 'ESTRATÉGIA', team: 'QUEM FAZ', people: 'AS PESSOAS', love: 'O QUE IMPORTA', best: 'O MELHOR',
  magic: 'A VIRADA', look: 'REPARA', talk: 'COMUNICAÇÃO', chat: 'CONVERSA', gift: 'BÔNUS', calendar: 'NA SEMANA', home: 'EM CASA',
  strength: 'DISCIPLINA', energy: 'ENERGIA', learn: 'APRENDIZADO', course: 'FORMAÇÃO', world: 'NO MUNDO', question: 'A PERGUNTA', win: 'A CONQUISTA',
  boom: 'IMPACTO', mail: 'MENSAGEM', system: 'O SISTEMA',
};

const clean = (w) => String(w?.word ?? '').trim();
const r3 = (v) => +Number(v).toFixed(3);
const isNum = (w) => /\d/.test(clean(w));
const tidy = (s) => s.replace(/[.,;:!?…]+$/u, '');

/** Linha de texto alinhada à esquerda numa borda (x = centro da linha). */
function leftText(text, { left, y, size, font, fontStyle, widthFont, tracking = 0, aspect, ...rest }) {
  const w = textWidthEm(text, widthFont, tracking) * size;
  return { text, x: r3(left + w / aspect / 2), y: r3(y), size: r3(size), font, fontStyle, tracking, align: 'center', box: 'none', stroke: false, ...rest };
}

/**
 * Planeja o Reel VSL.
 * @param {object} p
 * @param {Array} p.segments frases com palavras (tempo do vídeo final)
 * @param {number} p.dur duração
 * @param {number} [p.aspect] largura/altura (o estilo é para 9:16)
 * @param {Set<string>} [p.available] sons existentes
 * @returns {{splits:Array<{start,end}>, punches:Array<{start,end,scale}>, hook:{end:number}|null,
 *   layers:Array, elements:Array, sfx:Array, hide:Array<{start,end}>}}
 */
export function vslPlan({ segments, dur, aspect = 9 / 16, available = null, proofs = 0, proofSplits = null, theme = 'roxo', premium = true, progress = false } = {}) {
  const total = Number(dur) || 0;
  const C = vslTheme(theme);
  const themeId = VSL_THEMES[theme] ? theme : 'roxo';
  const chunks = phraseChunks(segments, 8).filter((c) => c.length);
  const layers = [];
  const elements = [];
  const sfx = [];
  const hide = [];
  const splits = [];
  const punches = [];
  const has = (id) => !available || available.has(id);
  const snd = (t, ids, volume, why) => { const id = ids.find(has); if (id) sfx.push({ t: r3(Math.max(0, t)), type: id, volume, why }); };
  const proofSlots = [];
  if (!chunks.length || total < 4) return { splits, punches, hook: null, layers, elements, sfx, hide, proofSlots, theme: themeId, cta: null };

  // 1) gancho: os primeiros ~1,5 s com cara de filmadora, depois glitch + boom
  const hookEnd = Math.min(1.6, Math.max(0.8, chunks[0][chunks[0].length - 1].end));
  const hook = { end: r3(hookEnd) };
  hudLayers(layers, hookEnd);
  snd(hookEnd, ['boom', 'impact', 'pr-hit'], 0.7, 'glitch do gancho');

  // 2) janelas da tela dividida: frases com conteúdo (2+ palavras-chave, assunto ou número),
  //    com pelo menos 2,2 s de tela cheia entre elas; cada janela junta até 3 frases (≤ 5,5 s)
  const content = (c) => composeLines(c).filter((l) => l.role !== 'small').length >= 2 || conceptsIn(c).length > 0 || c.some(isNum);
  let lastSwitch = hookEnd;
  let open = null;
  const close = (at) => {
    const end = Math.min(at, total - 1.5);
    if (end - open.start >= 2) splits.push({ start: r3(open.start), end: r3(end), chunks: open.chunks });
    lastSwitch = end;
    open = null;
  };
  for (const c of chunks) {
    const s = c[0].start;
    const e = c[c.length - 1].end;
    if (open) {
      if (e - open.start <= 5.5 && open.chunks.length < 3) { open.chunks.push(c); continue; }
      close(open.chunks[open.chunks.length - 1][open.chunks[open.chunks.length - 1].length - 1].end + 0.1);
      continue;
    }
    if (s - lastSwitch >= 2.2 && content(c) && total - s > 3.5) open = { start: Math.max(0, s - 0.05), chunks: [c] };
  }
  if (open) close(open.chunks[open.chunks.length - 1][open.chunks[open.chunks.length - 1].length - 1].end + 0.1);

  // 3) conteúdo de cada tela dividida: rótulo + título + card de vidro com os itens falados
  // prints de prova (enviados pela pessoa): vão nas telas divididas em que ela cita NÚMERO
  // (seguidores, faturamento…), depois nas outras; ali o painel mostra o print no lugar do título
  const withNum = (sp) => sp.chunks.some((c) => c.some(isNum));
  // a pessoa pode escolher a tela de cada print (`proofSplits[k]` = índice da tela dividida, ou
  // null = automático); os automáticos vão nas melhores telas que sobraram, na ordem
  const nProofs = Math.max(0, Math.min(8, Number(proofs) || 0));
  const proofOf = new Map(); // tela → print
  for (let k = 0; k < nProofs; k++) {
    const j = Number(proofSplits?.[k]);
    if (proofSplits?.[k] != null && Number.isInteger(j) && j >= 0 && j < splits.length && !proofOf.has(j)) proofOf.set(j, k);
  }
  const autoK = Array.from({ length: nProofs }, (_, k) => k).filter((k) => ![...proofOf.values()].includes(k));
  const best = splits.map((sp, i) => ({ i, n: withNum(sp) })).sort((a, b) => Number(b.n) - Number(a.n) || a.i - b.i).map((x) => x.i).filter((i) => !proofOf.has(i));
  const autoSplits = best.slice(0, autoK.length).sort((a, b) => a - b);
  autoSplits.forEach((i, n) => proofOf.set(i, autoK[n]));
  splits.forEach((sp, i) => {
    if (proofOf.has(i)) {
      const at0 = sp.start + VSL_SWITCH * 0.6;
      layers.push(leftText(withNum(sp) ? 'OS NÚMEROS' : 'A PROVA', { left: 0.09, y: 0.115, size: 0.021, font: 'inter', fontStyle: '700', widthFont: 'inter-700', tracking: 220, aspect,
        color: C.acento2, start: r3(at0), end: r3(sp.end), animIn: 'fade', animOut: 'fade' }));
      proofSlots.push({ start: r3(at0), end: r3(sp.end), split: i, proof: proofOf.get(i) });
    } else splitLayers({ sp, layers, elements, aspect, index: i, C, premium });
    snd(sp.start, ['swoosh', 'whoosh', 'pr-air'], 0.5, 'troca para tela dividida');
    snd(sp.end, ['whoosh', 'swoosh', 'pr-air'], 0.45, 'volta para tela cheia');
    // legenda some na tela dividida e na troca (ela "vazaria" com o quadro encolhendo)
    hide.push({ start: r3(sp.start - 0.05), end: r3(sp.end + VSL_SWITCH + 0.05) });
  });

  // 4) tela cheia: frase de impacto vira letreiro no peito (com punch seco); número vira pílula
  const inSplit = (a, b) => splits.some((sp) => a < sp.end + VSL_SWITCH + 0.2 && b > sp.start - 0.3);
  // chamada no fim (últimos 6 s, fora da tela dividida): a última frase com verbo de ação
  const ctaChunk = premium ? [...chunks].reverse().find((c) => c[0].start >= total - 6 && c[0].start > hookEnd + 0.3 && !inSplit(c[0].start, c[c.length - 1].end) && CTA.test(c.map(clean).join(' '))) : null;
  let lastLetter = -10;
  for (const c of chunks) {
    const s = c[0].start;
    const e = c[c.length - 1].end;
    if (s < hookEnd + 0.3 || inSplit(s, e) || c === ctaChunk) continue;
    const text = c.map(clean).join(' ');
    if (c.length <= 6 && (IMPACT.test(text) || /!$/.test(text)) && s - lastLetter >= 5) {
      lastLetter = s;
      letteringLayers({ c, layers, aspect, end: Math.min(e + 0.6, total), C, premium });
      punches.push({ start: r3(s - 0.02), end: r3(e + 0.3), scale: VSL_IMPACT });
      hide.push({ start: r3(s - 0.05), end: r3(e + 0.65) });
      snd(s, ['pr-hit', 'impact', 'thud'], 0.6, 'letreiro de impacto');
      continue;
    }
    const n = composeLines(c).find((l) => l.role === 'num');
    if (n) {
      const label = tidy(n.unit ? `${n.text} ${n.unit}` : n.text).toUpperCase();
      const size = 0.04;
      const w = textWidthEm(label, 'inter-900', 40) * size + 2 * 0.5 * size;
      layers.push({ text: label, x: 0.5, y: 0.74, size, font: 'inter', fontStyle: '900', tracking: 40, color: C.texto, align: 'center',
        box: 'box', bg: true, bgColor: C.fundo, bgOpacity: 0.86, bgMode: 'lines', pad: 0.5, radius: 1, stroke: false,
        shadow: true, shadowColor: C.destaque, shadowOpacity: 0.45, shadowDist: 0, shadowBlur: 0.012,
        start: r3(n.words[0].start), end: r3(Math.min(e + 0.8, total)), animIn: 'pop', animOut: 'fade', _w: w,
        // premium: o número CONTA até o valor (a partir de 10, para não ficar bobo em "3 passos")
        ...(premium && Number(String(n.text).replace(/\D/g, '')) >= 10 ? { count: true } : {}) });
      hide.push({ start: r3(n.words[0].start - 0.05), end: r3(Math.min(e + 0.85, total)) });
    }
  }

  // barra de progresso fina no topo (retenção): o vídeo todo
  if (progress) progressLayers(layers, total, C, splits.map((sp) => sp.start));

  let cta = null;
  if (ctaChunk) {
    const s = ctaChunk[0].start;
    const e = Math.min(total, Math.max(ctaChunk[ctaChunk.length - 1].end + 1.2, s + 2.2));
    cta = ctaLayers({ c: ctaChunk, layers, aspect, start: s, end: e, C });
    if (cta) {
      hide.push({ start: r3(s - 0.05), end: r3(e) });
      snd(s, ['pop', 'pr-pop', 'click', 'ding'], 0.55, 'botão da chamada');
    }
  }

  // som enxuto: no máximo ~0,8 por segundo
  sfx.sort((a, b) => a.t - b.t);
  const lean = [];
  for (const s of sfx) if (!lean.length || s.t - lean[lean.length - 1].t >= 0.6) lean.push(s);
  const cap = Math.max(1, Math.floor(total * 0.8));
  return {
    theme: themeId, cta,
    splits: splits.map(({ start, end }) => ({ start, end })), punches, hook, proofSlots,
    layers: layers.map(({ _w, ...l }) => l), elements, sfx: lean.slice(0, cap), hide,
  };
}

/**
 * Barra de progresso no topo: um trilho claro e o preenchimento na cor de destaque, feito de
 * pedaços que se desenham da esquerda um depois do outro (cada um ≤ 2,5 s, a revelação das formas
 * é linear) — juntos crescem sem parar do começo ao fim do vídeo.
 */
export const VSL_PROGRESS = { y: 0.0065, h: 0.005, group: 'vsl-progresso', tickW: 0.004, tickH: 2.4 };
const isProgress = (l) => l?.group === VSL_PROGRESS.group;
function progressLayers(layers, total, C, chapters = []) {
  const { y, h, group } = VSL_PROGRESS;
  if (total < 1) return;
  const tickAt = (chapters || []).map(Number).filter((t) => t > 0.3 && t < total - 0.3);
  layers.push({ kind: 'shape', shape: 'rect', x: 0.5, y, w: 1, h, color: '#FFFFFF', opacity: 0.18, start: 0, end: r3(total), animIn: 'none', animOut: 'none', group });
  // cada pedaço cresce em g s e fica na tela até o fim do vídeo; a entrada vale no máximo metade
  // da camada, então perto do fim os pedaços encolhem (g ≤ metade do que falta) e nenhum passa
  // do fim (camada depois do fim faria a sequência crescer no editor)
  let s0 = 0;
  const piece = (start, g, reveal) => layers.push({ kind: 'shape', shape: 'rect', x: r3((start + g / 2) / total), y, w: r3(g / total + 0.001), h, color: C.destaque, opacity: 1,
    start: r3(start), end: r3(total), animIn: 'none', animOut: 'none', ...(reveal ? { reveal: 'left', animInDur: r3(g) } : {}), group });
  while (total - s0 >= 0.6) {
    const g = Math.min(2.5, (total - s0) / 2);
    piece(s0, g, true);
    s0 += g;
  }
  // o restinho (< 0,6 s) aparece inteiro no fim (camada de pelo menos 0,25 s)
  if (total - s0 > 0.001) piece(Math.min(s0, total - 0.25), total - s0, false);
  // marcas dos capítulos (cada tela dividida): tracinhos claros por cima do trilho e do preenchimento
  for (const t of tickAt) {
    layers.push({ kind: 'shape', shape: 'rect', x: r3(t / total), y, w: VSL_PROGRESS.tickW, h: r3(h * VSL_PROGRESS.tickH), color: '#FFFFFF', opacity: 0.85,
      start: 0, end: r3(total), animIn: 'none', animOut: 'none', group });
  }
}
/** É uma marca de capítulo da barra (mais alta que a barra)? Puro. */
export const isProgressTick = (l) => l?.group === VSL_PROGRESS.group && Math.abs(Number(l.h) - VSL_PROGRESS.h) > 1e-4;
/** As camadas da barra de progresso para um vídeo de `total` s no estilo `theme` (editor). Puro. */
export function vslProgressLayers(total, theme = 'roxo', chapters = []) {
  const layers = [];
  progressLayers(layers, Number(total) || 0, vslTheme(theme), chapters);
  return layers;
}
/** Tem a barra de progresso do VSL? Tira a barra das camadas. Puros. */
export const hasVslProgress = (layers) => (layers || []).some(isProgress);
export const withoutVslProgress = (layers) => (layers || []).filter((l) => !isProgress(l));
/** Quanto da barra está preenchido no instante t (0–1), pelas camadas do plano — para conferir. */
export function progressAt(layers, t) {
  let w = 0;
  for (const l of layers) {
    if (!isProgress(l) || l.w >= 0.999 || isProgressTick(l) || t < l.start) continue;
    const p = l.reveal ? Math.max(0, Math.min(1, (t - l.start) / Math.min(Number(l.animInDur), (l.end - l.start) / 2))) : 1;
    w += (l.w - 0.001) * p;
  }
  return Math.min(1, w);
}

// ── Trocar o estilo depois (no editor): recolore as camadas do VSL ───────────────────────
const lc = (c) => String(c || '').toLowerCase();
/** Qual estilo do VSL as camadas usam (pelas cores de destaque e apoio); null se nenhum. Puro. */
export function detectVslTheme(layers) {
  const colors = new Set((layers || []).flatMap((l) => [l.color, l.shadowColor, l.strokeColor, l.bgColor].map(lc)));
  let best = null;
  for (const [id, T] of Object.entries(VSL_THEMES)) {
    const hits = [T.destaque, T.apoio, T.acento2].filter((c) => colors.has(lc(c))).length;
    if (hits >= 2 && (!best || hits > best.hits)) best = { id, hits };
  }
  return best?.id || null;
}
/**
 * As camadas com as cores (e a fonte de destaque) do estilo `to` no lugar das do `from`: troca
 * cor do texto, sombra, contorno e fundo que eram do estilo antigo; no luxo, o destaque em
 * Inter grossa vira Garamond itálico (e volta ao sair). Camadas que não são do VSL ficam. Puro.
 */
export function restyleVsl(layers, from, to) {
  const A = VSL_THEMES[from];
  const B = VSL_THEMES[to];
  if (!A || !B || from === to) return layers;
  const map = new Map(['fundo', 'destaque', 'apoio', 'acento2'].map((k) => [lc(A[k]), B[k]]));
  if (from === 'roxo') map.set('#e8e2ff', B.apoio); // itens do card no visual antigo
  const sw = (c) => (c && map.has(lc(c)) ? map.get(lc(c)) : c);
  return (layers || []).map((l) => {
    const n = { ...l };
    for (const f of ['color', 'shadowColor', 'strokeColor', 'bgColor']) if (n[f]) n[f] = sw(n[f]);
    // texto em cima do botão (luxo usa texto escuro no dourado)
    if (l.kind !== 'shape' && lc(l.color) === lc(A.fundo === '#0E0C08' ? '#0E0C08' : '#FFFFFF') && l.group?.startsWith?.('vsl-cta')) n.color = B.fundo === '#0E0C08' ? '#0E0C08' : '#FFFFFF';
    const wasAccent = lc(l.color) === lc(A.apoio) && l.kind !== 'shape';
    if (wasAccent && B.accent && l.font === 'inter' && String(l.fontStyle) === '900') Object.assign(n, { font: B.accent.font, fontStyle: B.accent.fontStyle, tracking: B.accent.tracking });
    if (wasAccent && A.accent && !B.accent && l.font === A.accent.font) Object.assign(n, { font: 'inter', fontStyle: '900', tracking: -20 });
    return n;
  });
}

// ── VSL dentro do editor: a câmera vira recursos que o editor já tem ────────────────────
// (quadros-chave do vídeo principal, fundo na faixa "por baixo", moldura como imagem por cima e
// efeitos de vídeo no gancho) — assim a prévia é o vídeo final e tudo fica editável.
export const VSL_SPLIT_SCALE = 0.96; // escala do vídeo dentro do card
/** Arquivos do fundo e da moldura de cada estilo (já recoloridos, em server/assets/elements). */
export function vslAssets(theme) {
  const id = VSL_THEMES[theme] && theme !== 'roxo' ? theme : '';
  return { bg: id ? `backgrounds/vsl-${id}` : 'backgrounds/vsl', frame: id ? `vsl/frame-${id}` : 'vsl/frame' };
}
/** Todos os ids desses arquivos (lista de elementos permitidos no servidor). */
export const VSL_ASSET_IDS = Object.keys(VSL_THEMES).flatMap((id) => Object.values(vslAssets(id)));

const clampN = (v, a, b) => Math.max(a, Math.min(b, v));
/**
 * Escala do vídeo dentro do card pelo TAMANHO do rosto (`faceH` = altura do rosto em fração do
 * quadro): a cabeça ocupa ~30 % da altura do card — pessoa longe ganha zoom, perto fica como
 * estava. Sem rosto: a escala padrão. Puro.
 */
export function vslSplitScale(faceH) {
  const h = Number(faceH);
  if (!(h > 0.02)) return VSL_SPLIT_SCALE;
  return r4(clampN((0.3 * VSL_CARD.h) / h, VSL_SPLIT_SCALE, 1.6));
}
/**
 * Janelas em que o B-roll NÃO entra no VSL: as telas divididas (com a troca e uma folga — o B-roll
 * ficaria dentro do card) e o gancho. O B-roll fica só na tela cheia. Puro.
 */
export function vslBrollBlocked(plan) {
  const out = [];
  if (plan?.hook?.end) out.push({ start: 0, end: r3(plan.hook.end + 0.3) });
  for (const sp of plan?.splits || []) out.push({ start: r3(Math.max(0, sp.start - 0.4)), end: r3(sp.end + VSL_SWITCH + 0.4) });
  return out;
}
/** Tira os momentos de B-roll que encostam nas janelas bloqueadas do VSL. Puro. */
export function brollOutsideVsl(moments, plan) {
  const bl = vslBrollBlocked(plan);
  return (moments || []).filter((m) => !bl.some((w) => Number(m.start) < w.end && Number(m.end) > w.start));
}
const r4 = (v) => +Number(v).toFixed(4);
/**
 * Câmera do VSL como quadros-chave do vídeo principal (escala em torno do centro + deslocamento
 * em fração da tela, como `shared/transform.js`): tela cheia com punch a partir do rosto, punch
 * seco nas frases de impacto (Manter) e a troca suave de 0,45 s para o vídeo dentro do card.
 * A mesma conta do FFmpeg (`server/src/pipeline/vsl.js`). Puro.
 */
export function vslCameraKeys({ splits = [], punches = [], focus = null } = {}) {
  const fx = clampN(focus?.x ?? 0.5, 0.15, 0.85);
  const fy = clampN(focus?.y ?? 0.36, 0.15, 0.7);
  const full = (P) => ({ scale: r4(P), x: r4((fx - 0.5) * (1 - P)), y: r4((fy - 0.5) * (1 - P)), rot: 0 });
  const S = vslSplitScale(focus?.h);
  const { x: cx, y: cy, w: cw, h: ch } = VSL_CARD;
  const xS = clampN(0.5 - fx * S, cx + cw - S, cx);
  const yS = clampN(cy + ch * 0.4 - fy * S, cy + ch - S, cy);
  const split = { scale: S, x: r4(xS + S / 2 - 0.5), y: r4(yS + S / 2 - 0.5), rot: 0 };
  const D = VSL_SWITCH;
  const keys = [{ t: 0, ...full(VSL_PUNCH), hold: true }];
  const items = [...splits.map((sp) => ({ ...sp, split: true })), ...punches].sort((a, b) => a.start - b.start);
  for (const it of items) {
    const a = r3(it.start);
    const b = r3(it.end);
    if (a <= (keys[keys.length - 1].t) + 0.02) continue; // encavalado com o anterior: fica de fora
    if (it.split) {
      keys.push({ t: a, ...full(VSL_PUNCH), eo: true }, { t: r3(a + D), ...split, ei: true, hold: true, split: true }, { t: b, ...split, eo: true, split: true }, { t: r3(b + D), ...full(VSL_PUNCH), ei: true, hold: true });
    } else {
      keys.push({ t: a, ...full(it.scale || VSL_PUNCH), hold: true }, { t: b, ...full(VSL_PUNCH), hold: true });
    }
  }
  return keys;
}

/**
 * Tudo da câmera do VSL para o editor: quadros-chave, mídias (fundo por baixo e moldura por
 * cima em cada tela dividida, com a troca em fade) e efeitos do gancho (preto e branco + glitch).
 * As mídias levam `vslPart` ('bg' | 'frame') para trocar o estilo depois. Puro.
 */
export function vslEditorParts({ splits = [], punches = [], hook = null, theme = 'roxo', focus = null } = {}) {
  const A = vslAssets(theme);
  const D = VSL_SWITCH;
  const keys = vslCameraKeys({ splits, punches, focus });
  const media = [];
  for (const sp of splits) {
    const len = r3(sp.end + D - sp.start);
    media.push({ kind: 'image', element: A.bg, vslPart: 'bg', mode: 'pip', cx: 0.5, cy: 0.5, scale: 1, under: true, layer: 0,
      start: r3(Math.max(0, sp.start - 0.05)), duration: r3(len + 0.1), animIn: 'none', animOut: 'none', opacity: 1, volume: 0 });
    media.push({ kind: 'image', element: A.frame, vslPart: 'frame', mode: 'pip', cx: 0.5, cy: 0.5, scale: 1,
      start: r3(sp.start), duration: len, animIn: 'fade', animOut: 'fade', animDur: D, opacity: 1, volume: 0 });
  }
  const fx = hook?.end ? [{ start: 0, end: r3(hook.end), effect: 'bw' }, { start: r3(hook.end), end: r3(hook.end + 0.22), effect: 'glitch' }] : [];
  return { keys, media, fx };
}
/**
 * Prints de prova no painel de cima da tela dividida (cabem entre y 0,15 e 0,47): um por vaga
 * do plano (`proofSlots`), na ordem. `proofs` = [{ w, h, ...campos da mídia }] (tamanho em px).
 * Largura: até 86 % do quadro, altura até 32 % — a mesma conta no automático e no editor. Puro.
 */
export function vslProofMedia(slots, proofs, aspect = 9 / 16) {
  const out = [];
  (slots || []).forEach((slot, k) => {
    const p = proofs?.[Number.isInteger(slot?.proof) ? slot.proof : k];
    const w = Number(p?.w);
    const h = Number(p?.h);
    if (!p || !(w > 0) || !(h > 0)) return;
    const { w: _w, h: _h, ...rest } = p;
    const scale = Math.min(0.86, (0.32 * w) / h / aspect);
    out.push({ kind: 'image', ...rest, start: r3(slot.start), duration: r3(slot.end - slot.start), mode: 'pip', cx: 0.5, cy: 0.31, scale: r4(scale),
      px: 0.5, py: 0.1, opacity: 1, volume: 0, above: true, layer: 11, animIn: 'zoom', animOut: 'fade', animDur: 0.4, animEase: 'out', blend: 'normal', motion: 'float', motionSpeed: 0.6, motionAmp: 0.35 });
  });
  return out;
}
/** Limites do vídeo na tela dividida (centro, em fração da tela): ele sempre cobre o card. */
export function vslSplitBounds(S = VSL_SPLIT_SCALE) {
  const { x: cx, y: cy, w: cw, h: ch } = VSL_CARD;
  return { x: [r4(cx + cw - S + S / 2 - 0.5), r4(cx + S / 2 - 0.5)], y: [r4(cy + ch - S + S / 2 - 0.5), r4(cy + S / 2 - 0.5)] };
}
const isSplitKey = (k) => k?.split === true || Math.abs(Number(k?.scale) - VSL_SPLIT_SCALE) < 1e-4;
/** As telas divididas nos quadros-chave: [{ a, b, x, y }] (a/b = tempo dos quadros parados). Puro. */
export function vslSplitPoses(keys) {
  const out = [];
  const ks = (keys || []).filter(isSplitKey);
  for (let i = 0; i + 1 < ks.length; i += 2) out.push({ a: ks[i].t, b: ks[i + 1].t, x: ks[i].x, y: ks[i].y, scale: ks[i].scale });
  return out;
}
/**
 * Arrasta o vídeo dentro do card só nas telas divididas (os quadros de tela cheia não mudam):
 * soma (dx, dy) — em fração da tela — à posição, sem deixar borda no card. `at` = só a tela
 * dividida que contém esse tempo (null = todas). Puro.
 */
export function nudgeVslSplit(keys, dx, dy, at = null) {
  const poses = vslSplitPoses(keys);
  const hit = at == null ? null : poses.find((p) => at >= p.a - VSL_SWITCH - 0.05 && at <= p.b + VSL_SWITCH + 0.05) || null;
  if (at != null && !hit) return keys;
  return (keys || []).map((k) => {
    if (!isSplitKey(k) || (hit && (k.t < hit.a - 1e-6 || k.t > hit.b + 1e-6))) return k;
    const B = vslSplitBounds(k.scale);
    return { ...k, x: r4(clampN(k.x + dx, B.x[0], B.x[1])), y: r4(clampN(k.y + dy, B.y[0], B.y[1])) };
  });
}
/** Troca o fundo e a moldura das mídias do VSL para outro estilo. Puro. */
export function restyleVslMedia(media, to) {
  const A = vslAssets(to);
  return (media || []).map((m) => (m?.vslPart === 'bg' ? { ...m, element: A.bg } : m?.vslPart === 'frame' ? { ...m, element: A.frame } : m));
}

/** HUD de filmadora no gancho: cantos, REC piscando e o contador de tempo. */
function hudLayers(layers, end) {
  const m = 0.05;
  const arm = 0.07;
  const t = 0.004;
  const white = '#FFFFFF';
  const bar = (x, y, w, h) => ({ kind: 'shape', shape: 'rect', x, y, w, h, color: white, opacity: 0.9, start: 0, end: r3(end), animIn: 'none', animOut: 'fade' });
  const ar = 9 / 16;
  for (const [cx, cy, sx, sy] of [[m, m * ar * 1.6, 1, 1], [1 - m, m * ar * 1.6, -1, 1], [m, 1 - m * ar * 1.6, 1, -1], [1 - m, 1 - m * ar * 1.6, -1, -1]]) {
    layers.push(bar(r3(cx + (sx * arm) / 2), r3(cy), arm, t * ar * 1.2));
    layers.push(bar(r3(cx), r3(cy + (sy * arm * ar) / 2), t, r3(arm * ar)));
  }
  layers.push({ kind: 'shape', shape: 'ellipse', x: 0.115, y: 0.088, w: 0.032, h: r3(0.032 * ar), color: '#FF3B30', start: 0, end: r3(end), animIn: 'none', animOut: 'fade' });
  layers.push({ text: 'REC', x: 0.19, y: 0.088, size: 0.026, font: 'inter', fontStyle: '700', tracking: 120, color: white, align: 'center', box: 'none', stroke: false, start: 0, end: r3(end), animIn: 'none', animOut: 'fade' });
  // contador (troca a cada 0,25 s)
  for (let a = 0; a < end - 0.05; a += 0.25) {
    const b = Math.min(end, a + 0.25);
    if (b - a < 0.2) break;
    const f = Math.floor((a % 1) * 30);
    const tc = `00:00:${String(Math.floor(a)).padStart(2, '0')}:${String(f).padStart(2, '0')}`;
    layers.push({ text: tc, x: 0.8, y: 0.088, size: 0.022, font: 'inter', fontStyle: '700', tracking: 40, color: white, align: 'center', box: 'none', stroke: false, start: r3(a), end: r3(b), animIn: 'none', animOut: 'none' });
  }
}

/** Conteúdo da tela dividida (área de cima: y 0,09–0,48). */
function splitLayers({ sp, layers, elements, aspect, index, C = VSL_COLORS, premium = false }) {
  const left = 0.09;
  const colW = 0.82 * aspect; // largura útil em frações da altura
  const at0 = sp.start + VSL_SWITCH * 0.6;
  const words = sp.chunks.flat();
  const concept = conceptsIn(words)[0] || null;
  const end = sp.end;
  // rótulo (kicker) e título: as palavras-chave da 1ª frase
  const kicker = KICKER[concept?.id] || ['PRESTA ATENÇÃO', 'O PONTO É', 'ENTENDA', 'NA PRÁTICA'][index % 4];
  layers.push(leftText(kicker, { left, y: 0.115, size: 0.021, font: 'inter', fontStyle: '700', widthFont: 'inter-700', tracking: 220, aspect,
    color: C.acento2, start: r3(at0), end: r3(end), animIn: 'fade', animOut: 'fade' }));
  // premium: um traço na cor de destaque que se desenha da esquerda, embaixo do rótulo
  if (premium) layers.push({ kind: 'shape', shape: 'rect', x: r3(left + 0.035), y: 0.133, w: 0.07, h: 0.0032, color: C.destaque, opacity: 0.95,
    start: r3(at0 + 0.05), end: r3(end), animIn: 'fade', animOut: 'fade', reveal: 'left', animInDur: 0.5 });
  const first = composeLines(sp.chunks[0]).filter((l) => l.role !== 'small');
  const titleLines = [];
  let cur = '';
  for (const l of first) {
    const t = tidy(l.role === 'num' && l.unit ? `${l.text} ${l.unit}` : l.text);
    if (!cur) cur = t;
    else if ((cur + ' ' + t).length <= 16) cur += ` ${t}`;
    else { titleLines.push(cur); cur = t; }
  }
  if (cur) titleLines.push(cur);
  const title = titleLines.slice(0, 2);
  // tema com fonte de destaque (luxo): a última linha do título em serifa itálica
  const acc = premium && C.accent && title.length > 1 ? C.accent : null;
  const fontOf = (k) => (acc && k === title.length - 1 ? acc : { font: 'inter', fontStyle: '900', widthFont: 'inter-900', tracking: -30 });
  const longest = Math.max(...title.map((t, k) => textWidthEm(t, fontOf(k).widthFont, fontOf(k).tracking)), 0.1);
  const tSize = Math.min(0.064, colW / longest);
  title.forEach((t, k) => {
    const f = fontOf(k);
    layers.push(leftText(t, { left, y: 0.165 + tSize * 1.05 * k + tSize * 0.5, size: tSize, font: f.font, fontStyle: f.fontStyle, widthFont: f.widthFont, tracking: f.tracking, aspect,
      color: k === title.length - 1 ? C.apoio : C.texto, start: r3(Math.max(at0, sp.chunks[0][0].start)), end: r3(end), animIn: 'palavras-desfoque', animOut: 'fade' }));
  });
  // card de vidro com os itens ditos depois (um por palavra-chave, cada um na sua palavra)
  const items = [];
  for (const c of sp.chunks.slice(1).concat(sp.chunks.length === 1 ? [] : [])) {
    for (const l of composeLines(c)) if (l.role !== 'small' && items.length < 3) items.push(l);
  }
  if (!items.length) {
    // uma frase só: os itens são as palavras-chave que não entraram no título
    for (const l of first.slice(2)) if (items.length < 3) items.push(l);
  }
  const cardTop = 0.165 + tSize * 1.05 * title.length + 0.03;
  const rowH = 0.05;
  const cardH = Math.max(0.1, items.length * rowH + 0.05);
  const cardCy = cardTop + cardH / 2;
  const fits = items.length > 0 && cardTop + cardH <= 0.49;
  // o card entra junto com o 1º item falado (nunca vazio na tela)
  if (fits) {
    layers.push({ kind: 'shape', shape: 'rect', x: 0.5, y: r3(cardCy), w: 0.82, h: r3(cardH), color: C.fundo, opacity: 0.8, radius: 0.18,
      stroke: true, strokeColor: C.destaque, strokeW: 0.0012, shadow: true, shadowColor: C.destaque, shadowOpacity: 0.3, shadowDist: 0, shadowBlur: 0.015,
      start: r3(Math.max(at0 + 0.1, items[0].words[0].start - 0.2)), end: r3(end), animIn: 'zoom', animOut: 'fade' });
  }
  if (fits) items.forEach((l, k) => {
    const t = tidy(l.role === 'num' && l.unit ? `${l.text} ${l.unit}` : l.text);
    const label = `→  ${t}`;
    const size = Math.min(0.034, (0.56 * aspect) / textWidthEm(label, 'inter-700', 0));
    layers.push(leftText(label, { left: 0.14, y: cardTop + 0.025 + rowH * k + rowH / 2, size, font: 'inter', fontStyle: '700', widthFont: 'inter-700', aspect,
      color: k === 0 ? C.texto : C.apoio, start: r3(Math.max(at0 + 0.15, l.words[0].start - 0.03)), end: r3(end), animIn: 'palavras-desfoque', animOut: 'fade' }));
  });
  // objeto 3D do assunto, à direita no card (entra na palavra e flutua)
  if (concept) {
    const scale = 0.17;
    elements.push({
      kind: 'image', mode: 'pip', above: true, layer: 12, element: concept.element,
      cx: 0.78, cy: r3(fits ? Math.max(cardTop + 0.02, cardCy - 0.01) : Math.min(0.42, cardTop + 0.08)), scale, rot: 8,
      start: r3(Math.max(at0, concept.word.start - 0.06)), duration: r3(Math.max(0.3, end - Math.max(at0, concept.word.start - 0.06))),
      animIn: 'elastic', animOut: 'fade', animDur: 0.45, motion: 'float-rotate', motionSpeed: 1, motionAmp: 0.9,
    });
  }
}

/** Letreiro empilhado no peito (tela cheia), uma linha por palavra-chave, em caixa alta. */
function letteringLayers({ c, layers, aspect, end, C = VSL_COLORS, premium = false }) {
  const lines = composeLines(c).map((l) => ({ ...l, t: tidy(l.role === 'num' && l.unit ? `${l.text} ${l.unit}` : l.text).toUpperCase() }));
  const keys = lines.filter((l) => l.role !== 'small').slice(0, 3);
  if (!keys.length) return;
  const col = 0.8 * aspect;
  const star0 = keys.reduce((a, b) => (IMPACT.test(b.t) || b.t.length > a.t.length ? b : a));
  // tema com fonte de destaque (luxo): a palavra forte em serifa itálica (em caixa normal)
  const acc = premium && C.accent ? C.accent : null;
  const look = (l) => (acc && l === star0 ? { ...acc, t: l.t.charAt(0) + l.t.slice(1).toLowerCase() } : { font: 'inter', fontStyle: '900', widthFont: 'inter-900', tracking: -20, t: l.t });
  const sized = keys.map((l) => { const f = look(l); return { ...l, f, size: Math.min(0.085, col / textWidthEm(f.t, f.widthFont, f.tracking)) }; });
  const totalH = sized.reduce((a, l) => a + l.size * 1.02, 0);
  let y = Math.min(0.8, 0.7 - totalH / 2 + 0.06) ;
  const star = sized[keys.indexOf(star0)];
  for (const l of sized) {
    const h = l.size * 1.02;
    const isStar = l === star;
    layers.push({ text: l.f.t, x: 0.5, y: r3(y + h / 2), size: r3(l.size), font: l.f.font, fontStyle: l.f.fontStyle, tracking: l.f.tracking, align: 'center', box: 'none', stroke: false,
      color: isStar ? C.apoio : C.texto, shadow: true, shadowColor: isStar ? C.destaque : '#000000', shadowOpacity: 0.6, shadowDist: 0, shadowBlur: 0.012,
      start: r3(Math.max(0, l.words[0].start - 0.03)), end: r3(end), animIn: 'letras-subir', animOut: 'fade',
      // premium: a palavra forte "respira" de leve enquanto está na tela
      ...(premium && isStar ? { motion: 'pulse', motionSpeed: 0.8, motionAmp: 0.35 } : {}) });
    // premium: sublinhado na cor de destaque que se desenha embaixo da palavra forte
    if (premium && isStar) {
      const w = Math.min(0.86, (textWidthEm(l.f.t, l.f.widthFont, l.f.tracking) * l.size) / aspect);
      layers.push({ kind: 'shape', shape: 'rect', x: 0.5, y: r3(Math.min(0.8, y + h * 0.98)), w: r3(w * 0.9), h: r3(Math.max(0.004, l.size * 0.09)), color: C.destaque, opacity: 0.95, radius: 1,
        start: r3(Math.max(0, l.words[0].start + 0.2)), end: r3(end), animIn: 'fade', animOut: 'fade', reveal: 'left', animInDur: 0.4 });
    }
    y += h;
  }
}

/**
 * Chamada para ação no fim: um rótulo pequeno ("ÚLTIMO PASSO") e um botão na cor de destaque
 * com a frase de ação, pulsando de leve. Devolve { start, end, text } ou null.
 */
function ctaLayers({ c, layers, aspect, start, end, C }) {
  // a frase de ação inteira (sem o conector do começo: "e", "então", "agora"…), até ~24 letras
  const words = c.map(clean).map(tidy).filter(Boolean);
  while (words.length > 1 && /^(e|então|entao|agora|ent[aã]o|a[ií]|bom|tá|ta|ok|só|so)$/i.test(words[0])) words.shift();
  let label = '';
  for (const k of words) { const n = (label ? `${label} ${k}` : k).toUpperCase(); if (n.length > 24) break; label = n; }
  label = tidy(label || String(words[0] || '').toUpperCase().slice(0, 24));
  if (!label) return null;
  const size = Math.min(0.042, (0.62 * aspect) / Math.max(0.1, textWidthEm(label, 'inter-900', 20)));
  const wText = (textWidthEm(label, 'inter-900', 20) * size) / aspect;
  const bw = Math.min(0.9, wText + 0.14);
  const bh = size * 2.1;
  const cy = 0.74;
  const group = `vsl-cta-${Math.round(start * 1000)}`;
  const pulse = { motion: 'pulse', motionSpeed: 0.9, motionAmp: 0.6, group };
  layers.push(leftText('ÚLTIMO PASSO', { left: 0.5 - bw / 2, y: r3(cy - bh / 2 - 0.03), size: 0.019, font: 'inter', fontStyle: '700', widthFont: 'inter-700', tracking: 220, aspect,
    color: C.acento2, start: r3(start), end: r3(end), animIn: 'fade', animOut: 'fade' }));
  layers.push({ kind: 'shape', shape: 'rect', x: 0.5, y: cy, w: r3(bw), h: r3(bh), color: C.destaque, opacity: 1, radius: 1,
    shadow: true, shadowColor: C.destaque, shadowOpacity: 0.5, shadowDist: 0, shadowBlur: 0.02,
    start: r3(start), end: r3(end), animIn: 'pop', animOut: 'fade', ...pulse });
  layers.push({ text: label, x: 0.5, y: cy, size: r3(size), font: 'inter', fontStyle: '900', tracking: 20, color: C.fundo === '#0E0C08' ? '#0E0C08' : '#FFFFFF', align: 'center', box: 'none', stroke: false,
    start: r3(start + 0.05), end: r3(end), animIn: 'pop', animOut: 'fade', ...pulse });
  return { start: r3(start), end: r3(end), text: label };
}
