// Peças dos cortes de entrevista (6 referências novas, docs/ANALISE-PODCAST-REF.md, v1.150), medidas
// quadro a quadro. Tudo vira camada normal do editor (texto, forma, imagem), igual na prévia e no
// render. Puro.
// - LEGENDA EMPILHADA: a frase ACUMULA em escada, linha a linha, cada palavra no instante da fala
//   (do desfoque ao nítido), com tamanhos e letras diferentes; some inteira no fim da frase. Cor por
//   quem fala (apresentador amarelo, convidado branco, 2º convidado verde) e vermelho/verde pelo sentido.
// - GANCHO em caixa nos 2,4 s iniciais, com a palavra forte colorida.
// - CARTÃO DE NOME em neon ao lado da pessoa + função datilografada, com a câmera abrindo espaço.
// - CARIMBO de data/lugar datilografado; PAINEL DE ETAPAS (número grande + etapas que se acendem).
import { pickKeyword } from './captionKeyword.js';
import { textWidthEm } from './kinetic.js';

const r3 = (v) => +Number(v).toFixed(3);
const r4 = (v) => +Number(v).toFixed(4);
const clampN = (v, a, b) => Math.max(a, Math.min(b, v));
const bare = (w) => String(w?.word ?? w ?? '').trim();
const noPunct = (t) => String(t).replace(/^[\s"“”'(¿¡-]+|[\s"“”.,;:!?…)]+$/g, '');
const low = (w) => bare(w).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’]/g, "'").replace(/[^a-z0-9'$%]/g, '');

/** Cores medidas nas referências. */
export const PC_COLORS = { host: '#FFC64A', guest: '#FFFFFF', guest2: '#B9FF7A', neg: '#E5485D', pos: '#9CF27C' };

// palavras que ganham cor pelo sentido (perda, dor, perigo × conquista, bem)
const NEG = new Set(("nao nunca jamais ninguem morte morreu morrer matar matou guerra dor medo abuso abusivo abusiva violencia odio doenca doente cancer crise "
  + "falhar falhou fracasso perder perdeu perdi perda pobre pobreza divida quebrado quebrou errado erro erros golpe perigo perigoso risco impossivel terrivel horrivel sofrer sofrimento sozinho chorei preso "
  + "not never can't cant don't dont won't nobody death dead die died kill killed war pain fear abuse abusive hate sick sickness disease crisis fail failed failure lose lost loss poor "
  + "broke broken wrong danger dangerous risk impossible terrible terrifying horrible horrifying suffer suffering alone unconscious corrupt rigged against struggling attack bomb scared").split(' '));
const POS = new Set(("sucesso melhor ganhar ganhei liberdade amor feliz rico rica riqueza vitoria venceu vencer incrivel sonho sorte crescer cresceu dinheiro oportunidade solucao saude paz futuro "
  + "success successful best win won freedom love happy rich wealth amazing dream luck lucky luckier grow grew money opportunity solution health peace gold skills help clean").split(' '));
export const stackSense = (w) => { const k = low(w); return NEG.has(k) ? 'neg' : POS.has(k) ? 'pos' : null; };
// negações do dia a dia: só colorem quando estão sozinhas (senão "i don't" viraria duas linhas)
const NEGF = new Set("nao nunca ninguem not never can't cant don't dont won't nobody".split(' '));
const isNum = (w) => /\d/.test(bare(w));
// palavras de ligação: nunca viram destaque
const GLUE = new Set(("a o as os um uma uns umas de do da dos das em no na nos nas por pelo pela para pra pro com sem e ou mas que se eu tu ele ela nos voce voces eles elas me te lhe meu minha seu sua isso isto esse essa este esta "
  + "ao aos ja la ai so muito mais como quando onde porque foi era ser estar esta estao sao tem ter vai vou ir "
  + "the an of in on at by for to with and or but that this these those it its it's is are was were be been i you he she we they me my your his her our their them i'm you're i'll i'd so as if not do does did have has had will would can could gonna just there what who how when where why than then from into about up").split(' '));

/** Quem fala no instante t. */
export function whoAt(turns, t) {
  const l = turns || [];
  const hit = l.find((u) => t >= u.start - 0.05 && t <= u.end + 0.05);
  if (hit) return hit.who;
  let best = null;
  for (const u of l) { const d = t < u.start ? u.start - t : t - u.end; if (!best || d < best.d) best = { d, who: u.who }; }
  return best && best.d < 1.5 ? best.who : 'guest';
}

const inside = (t, wins) => (wins || []).some((w) => t >= w.start && t < w.end);

/** Junta pedaços que o Whisper separa da palavra ("10" + ",000", "well" + "-connected", "$" + "5"). Puro. */
export function joinTokens(words) {
  const out = [];
  for (const w of words) {
    const t = bare(w);
    const p = out[out.length - 1];
    if (p && w.start - p.end < 0.25 && (/^[-–,.'’%]\p{L}|^[,.%]\d|^%$/u.test(t) || /[-$€£]$/.test(p.word))) {
      out[out.length - 1] = { ...p, word: p.word + t, end: w.end };
    } else out.push({ ...w, word: t });
  }
  return out;
}

/**
 * Blocos da legenda empilhada: cada bloco é um pedaço de frase (4–8 palavras, até 4,2 s, de UMA
 * pessoa) que fica na tela até o fim. A quebra cai onde custa menos: pontuação, respiro, antes de
 * palavra de ligação — nunca separando a ligação da palavra dela. `skip`: janelas sem legenda
 * empilhada (gancho, cartão, B-roll, painel). → [{ words, who, start, end }]. Puro.
 */
export function stackBlocks(sents, { turns = [], skip = [], dur = Infinity } = {}) {
  const out = [];
  for (const s of sents) {
    // trechos contínuos da mesma pessoa, fora das janelas puladas
    const runs = [];
    let cur = null;
    for (const w of joinTokens(s.words)) {
      const mid = (w.start + w.end) / 2;
      if (inside(mid, skip)) { cur = null; continue; }
      const who = whoAt(turns, mid);
      if (!cur || cur.who !== who) { cur = { who, words: [] }; runs.push(cur); }
      cur.words.push(w);
    }
    for (const r of runs) {
      const W = r.words;
      const N = W.length;
      const brk = (j) => { // custo de quebrar antes da palavra j
        if (j === N) return 0;
        const gap = W[j].start - W[j - 1].end;
        return (/[,;:]$/.test(W[j - 1].word) ? 0 : 3) - Math.min(3, gap * 6) + (GLUE.has(low(W[j - 1])) ? 4 : 0) - (GLUE.has(low(W[j])) ? 1.2 : 0)
          + (/^\p{Lu}/u.test(W[j].word) && /^\p{Lu}/u.test(W[j - 1].word) ? 3 : 0) + (isNum(W[j - 1]) ? 3 : 0);
      };
      const best = [0];
      const from = [0];
      for (let j = 1; j <= N; j++) {
        best[j] = Infinity;
        for (let i = Math.max(0, j - 10); i < j; i++) {
          const n = j - i;
          const len = W[j - 1].end - W[i].start;
          const c = best[i] + brk(j) + 0.35 * (n - 6) ** 2 * (n < 6 ? 0.5 : 1) + (len > 4.2 ? (len - 4.2) * 6 : 0) + (len < 0.7 && N > 3 ? 4 : 0);
          if (c < best[j]) { best[j] = c; from[j] = i; }
        }
      }
      const parts = [];
      for (let j = N; j > 0; j = from[j]) parts.unshift(W.slice(from[j], j));
      for (const words of parts) out.push({ words, who: r.who });
    }
  }
  // o bloco fica até o próximo entrar (ou 0,7 s depois da última palavra)
  out.forEach((b, i) => {
    const last = b.words[b.words.length - 1];
    const next = out[i + 1];
    b.start = r3(Math.max(0, b.words[0].start - 0.04));
    const lim = Math.min(dur, next ? next.words[0].start - 0.06 : dur, ...skip.filter((k) => k.start >= last.end - 0.05).map((k) => k.start));
    b.end = r3(Math.max(last.start + 0.12, Math.min(lim, last.end + 0.7))); // um bloco de cada vez
  });
  return out.filter((b) => b.end - b.start >= 0.25);
}

/**
 * Linhas de um bloco: palavras de ligação juntas numa linha fina; a palavra forte (número, sentido,
 * palavra-chave da frase) sozinha numa linha grande. No máximo 5 linhas. Puro.
 */
export function stackLines(words) {
  const k = pickKeyword(words);
  const strong = (w, i) => (isNum(w) || stackSense(w) != null || i === k) && !NEGF.has(low(w));
  const lines = [];
  words.forEach((w, i) => {
    const text = noPunct(bare(w)) || bare(w);
    const last = lines[lines.length - 1];
    // unidade logo depois do número ("13 anos", "2 hours") fica na linha dele
    if (last?.num && last.words.length === 1 && !GLUE.has(low(w)) && !isNum(w) && stackSense(w) == null && (last.text + text).length <= 12) { last.words.push(w); last.text += ` ${text}`; return; }
    if (strong(w, i) && !(GLUE.has(low(w)) && stackSense(w) == null)) {
      lines.push({ key: true, num: isNum(w), sense: stackSense(w), words: [w], text });
      return;
    }
    if (last && !last.key && (last.text + text).length <= (text.length <= 3 ? 16 : 14)) { last.words.push(w); last.text += ` ${text}`; return; }
    lines.push({ key: false, sense: null, words: [w], text });
  });
  // "i" + "love" → "i love"; negação sozinha ganha a cor
  for (let j = 0; j < lines.length - 1; j++) {
    const [p, q] = [lines[j], lines[j + 1]];
    if (!p.key && p.text.length <= 2 && !q.num && q.text.length <= 9) lines.splice(j, 2, { ...q, words: [...p.words, ...q.words], text: `${p.text} ${q.text}` });
  }
  // "call" + "you" no fim: fecha na mesma linha
  const z = lines.length - 1;
  if (z > 0 && !lines[z].key && lines[z - 1].key && !lines[z - 1].num && lines[z].text.length <= 4 && (lines[z - 1].text + lines[z].text).length <= 11) {
    const [p, q] = lines.splice(z - 1, 2);
    lines.push({ ...p, words: [...p.words, ...q.words], text: `${p.text} ${q.text}` });
  }
  for (const l of lines) if (!l.key && l.words.length === 1 && NEGF.has(low(l.words[0]))) { l.key = true; l.sense = 'neg'; }
  // linhas demais: junta as duas vizinhas mais curtas até caber em 5
  while (lines.length > 5) {
    let b = 0;
    const len = (j) => (lines[j].text + lines[j + 1].text).length + (lines[j].num || lines[j + 1].num || lines[j].sense || lines[j + 1].sense ? 8 : 0);
    for (let j = 1; j < lines.length - 1; j++) if (len(j) < len(b)) b = j;
    const [p, q] = [lines[b], lines[b + 1]];
    lines.splice(b, 2, { key: p.key || q.key, num: false, sense: p.sense || q.sense, words: [...p.words, ...q.words], text: `${p.text} ${q.text}` });
  }
  // pergunta mantém o ponto de interrogação
  const lw = bare(words[words.length - 1]);
  if (/\?/.test(lw) && lines.length) lines[lines.length - 1].text += '?';
  return lines;
}

// letras de cada papel: [fonte do editor, estilo, tabela de medidas, tamanho máximo]
const F = {
  glue: ['inter', '700', 'inter-700', 0.04],
  heavy: ['archivo', null, 'archivo', 0.06],
  bold: ['inter', '900', 'inter-900', 0.06],
  italic: ['inter', '900i', 'inter-900i', 0.058],
  soft: ['inter', '700', 'inter-700', 0.057],
  serif: ['garamond', '400i', 'garamond-400i', 0.072],
  serifCaps: ['garamond', '400', 'garamond-400', 0.06],
};
const KEYS_CAPS = ['heavy', 'bold', 'heavy', 'serifCaps', 'italic'];
const KEYS_LOW = ['soft', 'serif', 'bold', 'soft', 'italic', 'serif'];

/**
 * Camadas de um bloco. `n`: número do bloco (alterna MAIÚSCULAS justificadas e minúsculas em escada,
 * como nas referências). `calm`: só minúsculas, entrada mais lenta (relato). Puro.
 */
export function stackLayers(block, { aspect = 9 / 16, n = 0, calm = false, top = 0.585, color = '#FFFFFF' } = {}) {
  const caps = !calm && n % 2 === 0;
  const lines = stackLines(block.words);
  const W = 0.64 * Math.min(aspect, 0.8); // largura do bloco em frações da ALTURA
  let kn = n;
  const sized = lines.map((ln) => {
    const role = !ln.key ? 'glue' : ln.num ? 'heavy' : (caps ? KEYS_CAPS : KEYS_LOW)[kn++ % (caps ? KEYS_CAPS : KEYS_LOW).length];
    const [font, fontStyle, tbl, max] = F[role];
    const text = caps ? ln.text.toUpperCase() : ln.num ? ln.text : ln.text.toLowerCase();
    const em = textWidthEm(text, tbl, -15);
    const size = r4(Math.min(max * (calm && ln.key ? 0.95 : 1), W / em));
    return { ...ln, text, font, fontStyle, size, w: em * size };
  });
  // entrelinha apertada (as linhas quase se encostam); cabe acima do rodapé
  const hOf = (l) => l.size * (caps ? 0.93 : 1.02);
  const total = sized.reduce((a, l) => a + hOf(l), 0);
  const fit = Math.min(1, 0.235 / total);
  let y = top;
  // bloco de frase curta fica mais estreito (a escada não se espalha pela tela)
  const B = Math.min(W, Math.max(W * 0.45, Math.max(...sized.map((l) => l.w)) * 1.28));
  const left = 0.5 - B / aspect / 2;
  return sized.map((l, i) => {
    const size = r4(l.size * fit);
    const w = l.w * fit;
    const h = hOf(l) * fit;
    // escada: a 1ª linha encosta na esquerda, a última na direita
    const x0 = left + (Math.max(0, B - w) / aspect) * (sized.length > 1 ? i / (sized.length - 1) : 0.5);
    const cy = y + h / 2;
    y += h;
    const a = r3(Math.max(block.start, l.words[0].start - 0.04));
    const many = l.text.split(' ').length > 1;
    const gap = l.words.length > 1 ? (l.words[l.words.length - 1].start - l.words[0].start) / (l.words.length - 1) : 0.1;
    const inDur = calm ? 0.34 : 0.18;
    return {
      text: l.text, x: r4(x0 + w / aspect / 2), y: r4(cy), size, font: l.font, ...(l.fontStyle ? { fontStyle: l.fontStyle } : {}),
      color: l.sense === 'neg' ? PC_COLORS.neg : l.sense === 'pos' && !calm ? PC_COLORS.pos : color,
      align: 'center', box: 'none', stroke: false, tracking: -15,
      shadow: true, shadowColor: '#000000', shadowOpacity: 0.55, shadowDist: 0.0015, shadowAngle: 90, shadowBlur: 0.005,
      start: a, end: block.end, ...(many ? { animIn: 'palavras-foco', wordGap: r3(clampN(gap, 0, 0.5)), wordDur: inDur + 0.04 } : { animIn: 'blur-in', animInDur: inDur }),
      animOut: calm ? 'fade' : 'blur', animOutDur: calm ? 0.3 : 0.14,
      pc: 'pilha', group: block.id,
    };
  }).filter((l) => l.end - l.start >= 0.2);
}

// ─── gancho ───
const HOOK = /\b(melhor|maior|pior|unico|primeiro|ninguem|nunca|segredo|verdade|milhoes|milhao|mil|best|worst|biggest|only|nobody|never|secret|truth|million|billion)\b/;
const ARTICLE = new Set('o a os as um uma the an'.split(' '));
/**
 * Só frases compridas: o fecho mais forte de uma delas ("…é o desafio dos $5" → "o desafio dos $5"),
 * 3 a 7 palavras até a pontuação, com número ou palavra de peso. Puro.
 */
function hookTail(sents) {
  let best = null;
  sents.forEach((s, k) => s.words.forEach((w, i) => {
    if (i < s.words.length - 1 && !/[.,;:!?…]["”']?$/.test(bare(w))) return;
    for (let n = 3; n <= 7 && n <= i + 1; n++) {
      const ws = s.words.slice(i - n + 1, i + 1);
      const head = low(ws[0]);
      if (ws.slice(0, -1).some((x) => /[.,;:!?…]$/.test(bare(x))) || GLUE.has(low(ws[n - 1])) || (GLUE.has(head) && !ARTICLE.has(head))) continue;
      const force = (HOOK.test(ws.map(low).join(' ')) ? 2 : 0) + ws.filter((x) => stackSense(x)).length * 1.5 + (ws.some(isNum) ? 1.5 : 0);
      if (force < 1.5) continue;
      const sc = force + (ARTICLE.has(head) ? 0.6 : 0) - Math.abs(n - 4) * 0.2 - k * 0.05;
      if (!best || sc > best.sc) best = { sc, ws };
    }
  }));
  return best ? noPunct(joinTokens(best.ws).map((w) => w.word).join(' ')) : '';
}
/** Frase do gancho quando a pessoa não escreveu: a mais forte com até 8 palavras (as do começo valem mais). Puro. */
export function autoHook(sents) {
  let best = null;
  sents.forEach((s, i) => {
    const ws = s.words;
    if (ws.length < 3 || ws.length > 8) return;
    const t = ws.map(low).join(' ');
    const sc = (HOOK.test(t) ? 3 : 0) + ws.filter((w) => stackSense(w)).length * 1.5 + (ws.some(isNum) ? 1.5 : 0) + (/\?/.test(s.text) ? 1.5 : 0) + (i === 0 ? 1 : 0)
      + Math.max(0, 1 - i * 0.05) - (GLUE.has(low(ws[ws.length - 1])) ? 2 : 0);
    if (!best || sc > best.sc) best = { sc, s };
  });
  if (!best || best.sc < 2) return hookTail(sents);
  // sem a muleta do começo ("And also, …", "Então, …")
  const ws = joinTokens(best.s.words).map((w) => w.word);
  while (ws.length > 3 && /^(and|but|so|also|well|okay|yeah|now|because|e|mas|entao|bom|olha|ai|tipo|porque)$/.test(low(ws[0]))) ws.shift();
  return ws.join(' ');
}

/** Até onde a caixa do gancho pode descer (fração da altura). */
export const HOOK_FLOOR = 0.692;

/** O queixo passa do topo da caixa? (a caixa cobriria a boca) Puro. */
export const hookLow = (chin, top) => chin > top + 0.05;

/** Caixa do gancho: 2–3 linhas da mesma largura, a palavra forte colorida. `light`: caixa branca. Puro. */
export function hookLayers(text, { aspect = 9 / 16, end = 2.4, light = false, y = 0.64, chin = 0 } = {}) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean).slice(0, 10);
  if (!words.length) return [];
  const W = 0.58 * Math.min(aspect, 0.8);
  // divide em linhas de tamanho parecido
  const nl = words.length <= 2 ? 1 : words.join(' ').length <= 22 ? 2 : 3;
  const target = words.join(' ').length / nl;
  const rows = [[]];
  for (const w of words) {
    const r = rows[rows.length - 1];
    const len = r.join(' ').length;
    if (len && rows.length < nl && len + w.length / 2 > target) rows.push([w]); else r.push(w);
  }
  const up = rows.map((r) => r.map((w) => noPunct(w) + (/\?["”]?$/.test(w) ? '?' : '')).join(' ').toUpperCase());
  // a linha da palavra mais forte leva a cor
  const score = (r) => Math.max(...r.map((w) => (stackSense(w) ? 5 : 0) + (isNum(w) ? 3 : 0) + (GLUE.has(low(w)) ? 0 : Math.min(3, low(w).length / 4))));
  const star = rows.reduce((b, r, i) => (score(r) >= score(rows[b]) ? i : b), 0);
  const sense = rows[star].map(stackSense).find(Boolean);
  const sized = up.map((t, i) => {
    const tbl = i === star || light ? 'archivo' : 'inter-900';
    const em = textWidthEm(t, tbl, -10);
    return { t, tbl, size: r4(Math.min(light ? 0.027 : 0.062, W / em)) };
  });
  const hOf = (l) => l.size * (light ? 1.15 : 0.98);
  const total = sized.reduce((a, l) => a + hOf(l), 0);
  const bw = Math.max(...sized.map((l) => textWidthEm(l.t, l.tbl, -10) * l.size));
  // a base da caixa nunca encosta na legenda normal (2 linhas começam perto de 0,705): 3 linhas sobem
  y = Math.min(y, HOOK_FLOOR - (total + 0.022) / 2);
  // close fechado (queixo baixo): a caixa cobriria a boca; desce para baixo do queixo, até a área segura,
  // e a legenda normal espera ela sair (`hookLow`)
  if (hookLow(chin, y - (total + 0.022) / 2)) y = Math.min(chin + 0.015, 0.79 - total - 0.022) + (total + 0.022) / 2;
  const out = [{ kind: 'shape', shape: 'rect', x: 0.5, y: r4(y), w: r4(bw / aspect + 0.055), h: r4(total + 0.022), color: light ? '#FFFFFF' : '#000000', opacity: light ? 1 : 0.92, radius: light ? 0 : 0.06, start: 0, end: r3(end), animIn: 'none', animOut: 'fade', animOutDur: 0.25, pc: 'gancho', group: 'pcgancho' }];
  let yy = y - total / 2;
  sized.forEach((l, i) => {
    out.push({
      text: l.t, x: 0.5, y: r4(yy + hOf(l) / 2), size: l.size, font: l.tbl === 'archivo' ? 'archivo' : 'inter', ...(l.tbl === 'archivo' ? {} : { fontStyle: '900' }), tracking: -10,
      color: light ? '#0B0B0B' : i === star ? (sense === 'neg' ? PC_COLORS.neg : PC_COLORS.pos) : '#FFFFFF',
      align: 'center', box: 'none', stroke: false, start: 0, end: r3(end), animIn: 'none', animOut: 'blur', animOutDur: 0.25, pc: 'gancho', group: 'pcgancho',
    });
    yy += hOf(l);
  });
  return out;
}

// ─── cartões de nome ───
export const cleanNames = (raw) => {
  const one = (p) => ({ name: String(p?.name || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 40), role: String(p?.role || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 60) });
  return { host: one(raw?.host), guest: one(raw?.guest), guest2: one(raw?.guest2) };
};

/** Quando cada cartão entra: na 1ª fala longa da pessoa, depois do gancho. → [{ who, name, role, start, end }] Puro. */
export function nameSlots(names, turns, sents, { after = 2.4, dur = Infinity } = {}) {
  const out = [];
  const N = cleanNames(names);
  for (const who of ['guest', 'guest2', 'host']) {
    if (!N[who].name) continue;
    const own = turns?.length ? turns.filter((t) => t.who === who) : who === 'guest' && sents.length ? [{ start: sents[0].start, end: sents[sents.length - 1].end }] : [];
    for (const t of own) {
      // começo de frase dentro do turno, com espaço para ler (nome + função)
      const s = sents.find((x) => x.start >= Math.max(after, t.start - 0.1) && x.start < t.end - 1.8 && !out.some((o) => x.start < o.end + 0.5 && x.start + 3.4 > o.start - 0.5));
      if (!s) continue;
      const start = r3(Math.max(after, s.start));
      const end = r3(Math.min(dur, start + 3.4, Math.max(t.end, start + 2.2)));
      if (end - start < 1.8) continue;
      out.push({ who, ...N[who], start, end });
      break;
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

const GLOW = { guest: '#7CFF6B', guest2: '#E08BFF', host: '#FFC64A' };
/** Nome em neon (2 linhas em escada, levemente inclinado) e função datilografada. Puro. */
export function nameLayers(slot, { aspect = 9 / 16, side = 'left', face = null } = {}) {
  const glow = GLOW[slot.who] || GLOW.guest;
  const ws = slot.name.split(/\s+/);
  const rows = ws.length === 1 ? [slot.name] : [ws.slice(0, Math.ceil(ws.length / 2)).join(' '), ws.slice(Math.ceil(ws.length / 2)).join(' ')];
  const W = 0.6 * Math.min(aspect, 0.8);
  const serif = slot.who !== 'guest2';
  const tbl = serif ? 'garamond-800' : 'archivo';
  const size = r4(Math.min(0.062, ...rows.map((t) => (W * 0.92) / textWidthEm(t.toUpperCase(), tbl, 0))));
  const cx = side === 'left' ? 0.36 : 0.64;
  const left = clampN(cx - W / aspect / 2, 0.05, 1);
  const out = [];
  // na altura do ombro: abaixo do queixo com a câmera já aproximada (não cobre o rosto)
  const em = slot.role ? textWidthEm(slot.role, 'garamond-400', 0) : 0;
  const rs = slot.role ? r4(clampN((W * 1.1) / em, 0.018, 0.03)) : 0;
  // a função (última linha, inclinada) termina antes da legenda normal, como a caixa do gancho
  const low = HOOK_FLOOR - rows.length * size * 0.98 - rs * 0.85;
  const y0 = r4(Math.min(low, face?.h ? clampN((face.y ?? 0.4) + face.h * 0.55 * 1.34 + 0.04, 0.46, 0.565) : 0.54));
  const common = { align: 'center', box: 'none', stroke: false, rot: -4, group: `pcnome-${slot.who}`, pc: 'nome' };
  rows.forEach((t, i) => {
    const w = textWidthEm(t.toUpperCase(), tbl, 0) * size;
    out.push({ ...common, text: t.toUpperCase(), x: r4(left + (w / 2 + (i ? W * 0.08 : 0)) / aspect), y: r4(y0 + i * size * 0.98), size, font: serif ? 'garamond' : 'archivo', ...(serif ? { fontStyle: '800' } : {}), color: '#FFFFFF',
      shadow: true, shadowColor: glow, shadowOpacity: 1, shadowDist: 0, shadowAngle: 90, shadowBlur: 0.016, start: r3(slot.start + 0.15 + i * 0.12), end: slot.end, animIn: 'blur-in', animInDur: 0.3, animOut: 'blur', animOutDur: 0.2 });
  });
  if (slot.role) {
    out.push({ ...common, text: slot.role, x: r4(left + Math.min((em * rs) / 2 + W * 0.06, W * 0.6) / aspect), y: r4(y0 + rows.length * size * 0.98 + rs * 0.35), size: rs, font: 'garamond', fontStyle: '400', color: '#FFFFFF',
      shadow: true, shadowColor: '#000000', shadowOpacity: 0.7, shadowDist: 0.001, shadowAngle: 90, shadowBlur: 0.006, start: r3(slot.start + 0.6), end: slot.end, animIn: 'typewriter', animInDur: r3(clampN(slot.role.length * 0.05, 0.4, 1.6)), animOut: 'blur', animOutDur: 0.2 });
  }
  return out;
}

/** Câmera do cartão: aproxima e empurra a pessoa para o lado, abrindo espaço para o nome. Puro. */
export function nameCamera(slot, back, { face = null, side = 'left' } = {}) {
  const Z = 1.34;
  const fx = clampN(face?.x ?? 0.5, 0.2, 0.8);
  const fy = clampN(face?.y ?? 0.4, 0.2, 0.6);
  const lim = (Z - 1) / 2;
  const x = r4(clampN((fx - 0.5) * (1 - Z) + (side === 'left' ? 1 : -1) * 0.2, -lim, lim));
  const y = r4(clampN((fy - 0.5) * (1 - Z), -lim, lim));
  return [
    { t: r3(slot.start), scale: back.scale, x: back.x, y: back.y, rot: 0, eo: true },
    { t: r3(Math.min(slot.end - 0.2, slot.start + 0.45)), scale: Z, x, y, rot: 0, ei: true, hold: true },
    { t: r3(slot.end), scale: back.scale, x: back.x, y: back.y, rot: 0, hold: true },
  ];
}

// ─── carimbo de data ───
const MONTHS = 'janeiro|fevereiro|março|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|january|february|march|april|may|june|july|august|september|october|november|december';
const DATE_RE = new RegExp(`(?:\\b\\d{1,2}(?:st|nd|rd|th)? (?:de |of )?)?(?:\\b(?:${MONTHS})\\b,? (?:de |of |\\d{1,2},? )?)?\\b(?:19|20)\\d{2}\\b`, 'i');
/** Datas ditas na fala viram carimbo datilografado no alto. → [{ text, start, end }] (até 3). Puro. */
export function stampsOf(sents, { skip = [], dur = Infinity } = {}) {
  const out = [];
  for (const s of sents) {
    const m = DATE_RE.exec(s.text);
    if (!m || out.length >= 3) continue;
    const year = m[0].match(/(19|20)\d{2}/)[0];
    const w = s.words.find((x) => bare(x).includes(year));
    if (!w) continue;
    const n = m[0].trim().split(/\s+/).length;
    const i = s.words.indexOf(w);
    const start = r3(Math.max(0, s.words[Math.max(0, i - n + 1)].start - 0.05));
    if (inside(start, skip) || out.some((o) => start < o.end + 4)) continue;
    out.push({ text: noPunct(m[0]).toUpperCase(), start, end: r3(Math.min(dur, start + 2.6)) });
  }
  return out;
}
export const stampLayers = (st) => [{
  text: st.text, x: 0.5, y: 0.2, size: 0.024, font: 'inter', fontStyle: '900', tracking: 180, color: '#F6FF5C', align: 'center', box: 'none', stroke: false,
  shadow: true, shadowColor: '#D7FF1F', shadowOpacity: 0.9, shadowDist: 0, shadowAngle: 90, shadowBlur: 0.014, start: st.start, end: st.end, animIn: 'typewriter', animInDur: r3(clampN(st.text.length * 0.06, 0.4, 1.2)), animOut: 'fade', animOutDur: 0.2, pc: 'data', group: 'pcdata',
}];

// ─── painel de etapas ───
/** Quantidades com unidade ("$5", "2 horas", "14 equipes") numa sequência → etapas do painel. Puro. */
export function stepsOf(sents, { skip = [], dur = Infinity } = {}) {
  const ws = joinTokens(sents.flatMap((s) => s.words));
  // "two hours", "três minutos": número por extenso só vale com unidade de medida
  const SPELL = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10 };
  const UNIT = /^(hours?|minutes?|days?|weeks?|months?|years?|times|steps?|tips|people|teams?|horas?|minutos?|dias?|semanas?|mes(es)?|anos?|vezes|passos?|dicas?|pessoas|equipes?|reais|dollars?|dolares)$/;
  const items = [];
  ws.forEach((w, i) => {
    const sp = ws[i + 1] && UNIT.test(low(ws[i + 1])) ? SPELL[low(w)] : 0;
    const t = sp ? String(sp) : noPunct(bare(w));
    if (!/^(r\$|us\$|\$|€|£)?\d[\d.,]*%?$/i.test(t) || inside(w.start, skip) || /^(19|20)\d{2}$/.test(t)) return;
    let num = t;
    let j = i + 1;
    if (/^(mil|milhao|milhoes|thousand|million|billion|bilhoes)$/.test(low(ws[j]))) { num += ` ${noPunct(bare(ws[j]))}`; j += 1; }
    const money = /[$€£]/.test(num);
    const next = ws[j] && ws[j].start - ws[j - 1].end < 0.4 ? noPunct(bare(ws[j])) : '';
    const unit = !money && !/%$/.test(num) && next && !GLUE.has(low(next)) ? next : '';
    if (!money && !unit && !/%$/.test(num)) return;
    const label = `${num}${unit ? ` ${unit}` : ''}`.toUpperCase();
    if (items.some((x) => x.label === label)) return;
    items.push({ t: w.start, num: num.toUpperCase(), unit: unit.toUpperCase(), label, end: (unit ? ws[j] : ws[j - 1]).end });
  });
  // a maior sequência com até 9 s entre um número e outro
  let best = [];
  let run = [];
  for (const it of items) {
    if (run.length && it.t - run[run.length - 1].t > 9) run = [];
    run.push(it);
    if (run.length > best.length) best = [...run];
  }
  if (best.length < 2) return [];
  best = best.slice(0, 4);
  return best.map((it, i) => ({ ...it, start: r3(Math.max(0, it.t - 0.12)), end: r3(Math.min(dur, best[i + 1] && best[i + 1].t - it.t <= 5.5 ? best[i + 1].t - 0.12 : it.t + 3.2)) }));
}
/** Trechos do painel (etapas coladas viram um só): onde entra o fundo escuro. Puro. */
export const stepsWindows = (steps) => steps.reduce((o, s) => { const l = o[o.length - 1]; if (l && s.start - l.end < 0.05) l.end = s.end; else o.push({ start: s.start, end: s.end }); return o; }, []);
/** Título em pílula vermelha, o número grande e as etapas que vão se acendendo (sobre o fundo escuro). Puro. */
export function stepsLayers(steps, title, { aspect = 9 / 16 } = {}) {
  const out = [];
  const red = '#E3202B';
  const W = Math.min(aspect, 0.8);
  let head = '';
  for (const w of String(title || '').split(/\s+/)) { if ((head + w).length > 26) break; head = `${head} ${w}`.trim(); }
  while (/\s/.test(head) && GLUE.has(low(head.split(' ').pop()))) head = head.replace(/\s+\S+$/, '');
  steps.forEach((st, k) => {
    const { start, end } = st;
    const joined = k > 0 && start - steps[k - 1].end < 0.05;
    const base = { align: 'center', box: 'none', stroke: false, start, end, pc: 'etapas', group: `pcetapa-${k}` };
    if (head) out.push({ ...base, text: head.toUpperCase(), x: 0.5, y: 0.17, size: 0.018, font: 'inter', fontStyle: '900', tracking: 60, color: '#FFFFFF', box: 'box', boxColor: red, pad: 0.7, radius: 1, animIn: joined ? 'none' : 'slide-down', animOut: 'none' });
    const ns = r4(Math.min(0.15, (W * 0.8) / textWidthEm(st.num, 'archivo', -20)));
    out.push({ ...base, text: st.num, x: 0.5, y: 0.37, size: ns, font: 'archivo', tracking: -20, color: red, shadow: true, shadowColor: red, shadowOpacity: 0.45, shadowDist: 0, shadowAngle: 90, shadowBlur: 0.02, animIn: 'pop', animInDur: 0.25, animOut: 'none' });
    if (st.unit) out.push({ ...base, text: st.unit, x: 0.5, y: r4(0.37 + ns * 0.62 + 0.025), size: r4(Math.min(0.046, (W * 0.8) / textWidthEm(st.unit, 'archivo', 0))), font: 'archivo', color: '#FFFFFF', start: r3(start + 0.08), animIn: 'slide-up', animInDur: 0.25, animOut: 'none' });
    const cw = 0.84 / steps.length;
    steps.forEach((q, i) => {
      const on = i <= k;
      const cx = r4(0.08 + cw * (i + 0.5));
      out.push({ kind: 'shape', shape: 'rect', x: cx, y: 0.58, w: r4(cw * 0.92), h: 0.05, color: on ? '#26090C' : '#17171A', radius: 0.2, stroke: true, strokeColor: i === k ? red : on ? '#7A1A20' : '#2A2A2E', strokeW: 0.0014, start, end, animIn: 'none', animOut: 'none', pc: 'etapas', group: `pcetapa-${k}` });
      out.push({ ...base, text: on ? q.label : String(i + 1), x: cx, y: 0.58, size: r4(on ? Math.min(0.019, (cw * aspect * 0.8) / textWidthEm(q.label, 'inter-900', 0)) : 0.013), font: 'inter', fontStyle: '900', color: on ? (i === k ? '#FF4650' : '#C94A50') : '#6B6B72', animIn: i === k ? 'pop' : 'none', animOut: 'none' });
    });
  });
  return out;
}

/**
 * Tira a legenda empilhada de onde outra imagem cobre o vídeo (B-roll): ali volta a legenda pequena,
 * como nas referências. → { layers, freed: [{start,end}] (palavras que voltam a aparecer) }. Puro.
 */
export function stackOutside(layers, covers) {
  if (!covers?.length) return { layers, freed: [] };
  const groups = new Map();
  for (const l of layers) if (l.pc === 'pilha' || String(l.group || '').startsWith('pcb-')) { const g = groups.get(l.group) || { start: l.start, end: l.end }; g.start = Math.min(g.start, l.start); g.end = Math.max(g.end, l.end); groups.set(l.group, g); }
  const drop = new Map();
  for (const [id, g] of groups) {
    const cov = covers.reduce((s, c) => s + Math.max(0, Math.min(g.end, c.end) - Math.max(g.start, c.start)), 0);
    if (cov >= (g.end - g.start) * 0.45) drop.set(id, g);
  }
  return { layers: layers.filter((l) => !drop.has(l.group)), freed: [...drop.values()] };
}
