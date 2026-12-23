// Habilidade "Corte de podcast" — as regras tiradas das referências do dono analisadas quadro a
// quadro (docs/ANALISE-PODCAST-REF.md):
// - CÂMERA: troca no FIM DA FRASE (25 de 34 cortes das referências caíram a ≤0,35 s da fronteira);
//   escala de intimidade (aberto para situar → close na opinião → close extremo no conselho/
//   revelação); empurrão lento no gancho; no momento emocional o plano SEGURA (sem corte).
// - LEGENDA do estilo, com cor por SENTIDO (dourado/positivo, vermelho/negação ou alerta), a
//   palavra-chave de cada frase maior e, no documentário, a cor de QUEM FALA (pergunta dourada).
// - GRÁFICOS na palavra: correção "não é X, é Y" (X riscado), seta subindo/caindo, comparação em
//   lista ("melhor que A… melhor que B…").
// - SOM e TRILHA do estilo (cama densa, baixa, quase muda ou silêncio) e o FIM (eco da tese,
//   punchline ou reação muda); chamada para ação só numa tela própria depois do fim.
// Tudo vira camadas normais do editor (legenda, quadros-chave do vídeo, efeitos, textos, sons):
// editável e igual na prévia e no render. Puro.
import { pickKeyword } from './captionKeyword.js';
import {
  PC_COLORS, whoAt, stackBlocks, stackLayers, autoHook, hookLayers, HOOK_FLOOR, cleanNames, nameSlots, nameLayers, nameCamera, stampsOf, stampLayers, stepsOf, stepsLayers, stepsWindows,
} from './podcastStack.js';
import { sceneBackground } from './kinetic.js';

/** Os estilos (5 da v1.141 + 3 da v1.150, tirados das 11 referências). */
export const PODCAST_STYLES = {
  dinamico: {
    label: 'Dinâmico premium', hint: 'Preto e vermelho, algo novo na tela a cada 2 s, gráficos e efeitos em todas as entradas.',
    caption: { captionTemplate: 'klickpin', captionColor: 'red' }, colors: { pos: null, neg: 'red', alert: 'orange', kw: null },
    shot: 2.2, close: 1.12, extreme: 1.26, push: 0, transition: 'glitch', soundtrack: 'tech', sfx: 'cheio', graphics: true,
  },
  autoridade: {
    label: 'Autoridade 3D', hint: 'Legenda grande no alto, gráfico subindo/caindo e comparação; 3 ângulos, corte a cada 2,4 s.',
    caption: { captionTemplate: 'shadow3d', captionColor: 'sky', captionPosition: 'top' }, colors: { pos: 'green', neg: 'red', alert: 'red', kw: null },
    shot: 2.4, close: 1.1, extreme: 1.22, push: 1.1, transition: '', soundtrack: 'pulso', sfx: 'medio', graphics: true,
  },
  ensinamento: {
    label: 'Ensinamento dourado', hint: 'Palavra-chave dourada que acende, câmera calma, trilha quase muda.',
    caption: { captionTemplate: 'premium', captionColor: 'gold' }, colors: { pos: 'gold', neg: 'red', alert: 'orange', kw: null },
    shot: 4.1, close: 1.06, extreme: 1.14, push: 0, transition: 'blursoft', soundtrack: 'lofi', sfx: 'pouco', graphics: true,
  },
  conselho: {
    label: 'Conselho íntimo', hint: 'Abre no plano aberto e vai para o close extremo no conselho; cor por sentido.',
    caption: { captionTemplate: 'duo', captionColor: 'gold' }, colors: { pos: 'gold', neg: 'red', alert: 'red', kw: null },
    shot: 3.3, close: 1.18, extreme: 1.34, push: 0, stay: true, transition: '', soundtrack: 'pulso', sfx: 'pouco', graphics: false,
  },
  documentario: {
    label: 'Documentário', hint: 'Serifa pequena, cor de quem fala, sem zoom, sem efeitos e sem trilha: a emoção segura o plano.',
    caption: { captionTemplate: 'elegant', captionFont: 'garamond', captionColor: 'white' }, colors: { pos: null, neg: null, alert: null, kw: null, asker: 'gold' },
    shot: 0, close: 1, extreme: 1, push: 0, transition: '', soundtrack: '', sfx: 'nenhum', graphics: false,
  },
  // ── v1.150: as 6 referências de entrevista (docs/ANALISE-PODCAST-REF.md) ──
  entrevista: {
    label: 'Entrevista cinematográfica', hint: 'A frase se empilha em escada no ritmo da fala, cor por quem fala, gancho em caixa e nome em neon.',
    caption: { captionTemplate: 'clean', captionFont: 'inter', captionColor: 'white', captionPosition: 'bottom', captionScale: 0.6 }, colors: { pos: 'green', neg: 'red', alert: 'red', kw: null },
    shot: 1.9, close: 1.12, extreme: 1.24, push: 0, transition: 'blursoft', soundtrack: 'pulso', sfx: 'medio', graphics: false,
    stack: 'mix', hook: 'dark', shade: true, stamps: true, reactions: true,
  },
  relato: {
    label: 'Relato íntimo', hint: 'Fundo escuro, minúsculas em escada que saem do desfoque devagar, vermelho só na dor e o plano que segura.',
    caption: { captionTemplate: 'clean', captionFont: 'inter', captionColor: 'white', captionPosition: 'bottom', captionScale: 0.6 }, colors: { pos: null, neg: 'red', alert: 'red', kw: null },
    shot: 4, close: 1.1, extreme: 1.22, push: 1.06, transition: '', soundtrack: 'lofi', sfx: 'pouco', graphics: false,
    stack: 'calm', hook: 'dark', shade: true, stamps: true, reactions: true,
  },
  etapas: {
    label: 'Explicação em etapas', hint: 'Título em caixa branca, legenda de 2 palavras no centro e painel com os números que se acendem um a um.',
    caption: { captionTemplate: 'clean', captionFont: 'inter', captionColor: 'white', captionScale: 0.85, captionLines: 1, captionMaxChars: 14 }, colors: { pos: null, neg: null, alert: null, kw: null },
    shot: 5.5, close: 1.08, extreme: 1.16, push: 0, transition: 'goldlight', soundtrack: 'tech', sfx: 'medio', graphics: false,
    hook: 'light', steps: true, plain: true,
  },
};
/** Sombra de baixo (degradê preto) que segura a legenda nas referências. */
export const PC_SHADE = 'overlays/sombra-baixo';
export const PODCAST_STYLE_IDS = Object.keys(PODCAST_STYLES);
export const cleanPodcastStyle = (v) => (Object.hasOwn(PODCAST_STYLES, v) ? v : 'dinamico');

const r3 = (v) => +Number(v).toFixed(3);
const r4 = (v) => +Number(v).toFixed(4);
const clampN = (v, a, b) => Math.max(a, Math.min(b, v));
const bare = (w) => String(w?.word ?? w ?? '').trim();
const low = (w) => bare(w).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9'$%]/g, '');

// ─── sentido das palavras ───
const NEG = new Set(['nao', 'nunca', 'jamais', 'nem', 'ninguem', 'nada', 'not', 'never', "don't", 'dont', "doesn't", "can't", 'cant', 'nothing', 'nobody', "won't", 'no']);
const ALERT = new Set(['cuidado', 'atencao', 'alerta', 'perigo', 'risco', 'golpe', 'erro', 'errado', 'warning', 'careful', 'danger', 'risk', 'mistake', 'wrong', 'scam']);
const POS = new Set(['sucesso', 'melhor', 'ganhar', 'ganha', 'liberdade', 'amor', 'amo', 'feliz', 'rico', 'rica', 'certo', 'vitoria', 'grande', 'grandes', 'incrivel',
  'success', 'best', 'great', 'win', 'love', 'free', 'freedom', 'rich', 'enough', 'happy', 'amazing', 'better', 'yourself']);
/** 'pos' | 'neg' | 'alert' | null. Puro. */
export function senseOf(word) {
  const w = low(word);
  if (!w) return null;
  if (ALERT.has(w)) return 'alert';
  if (NEG.has(w)) return 'neg';
  if (POS.has(w)) return 'pos';
  return null;
}

// ─── frases ───
/**
 * A fala em frases (pontuação final ou pausa ≥ 0,6 s), com as palavras de cada uma. Com
 * `clauses`, também quebra na vírgula seguida de respiro (≥ 0,2 s) — os pontos de corte das
 * câmeras numa fala corrida. Puro.
 */
export function sentencesOf(segments, { clauses = false, maxLen = 0 } = {}) {
  const words = (segments || []).flatMap((s) => (s.words || []).filter((w) => !w.removed && !w.hidden && bare(w)))
    .map((w) => ({ ...w, start: Number(w.start), end: Number(w.end) }))
    .filter((w) => Number.isFinite(w.start) && Number.isFinite(w.end))
    .sort((a, b) => a.start - b.start);
  const out = [];
  let cur = [];
  const flush = () => {
    if (!cur.length) return;
    const text = cur.map(bare).join(' ');
    out.push({ start: cur[0].start, end: cur[cur.length - 1].end, text, words: cur });
    cur = [];
  };
  words.forEach((w, i) => {
    cur.push(w);
    const next = words[i + 1];
    const gap = next ? next.start - w.end : 0;
    if (/[.!?…]["”']?$/.test(bare(w)) || (next && gap >= 0.6) || (clauses && next && /[,;:]$/.test(bare(w)) && gap >= 0.15)) flush();
  });
  flush();
  if (!maxLen) return out;
  // fala corrida longa demais para um plano: quebra no maior respiro do meio dela
  const split = (s) => {
    if (s.end - s.start <= maxLen || s.words.length < 6) return [s];
    let k = -1;
    let g = -1;
    for (let i = Math.floor(s.words.length * 0.25); i < Math.ceil(s.words.length * 0.75); i++) {
      const gap = s.words[i + 1].start - s.words[i].end;
      if (gap > g) { g = gap; k = i; }
    }
    const mk = (ws) => ({ start: ws[0].start, end: ws[ws.length - 1].end, text: ws.map(bare).join(' '), words: ws });
    return [...split(mk(s.words.slice(0, k + 1))), ...split(mk(s.words.slice(k + 1)))];
  };
  return out.flatMap(split);
}

const QUESTION = /^(o que|que|como|por que|porque|qual|quais|quando|onde|quem|voce acha|voce ja|what|how|why|which|when|where|who|do you|did you|are you|is it|can you|would you|have you)\b/;
const normText = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
export const isQuestion = (s) => /\?["”']?\s*$/.test(s.text) || QUESTION.test(normText(s.text).replace(/^[^a-z]+/, ''));

const SUPERLATIVE = /\b(melhor|maior|pior|unico|primeiro|ninguem|nunca|todo mundo|segredo|best|worst|biggest|greatest|only|nobody|never|everyone|secret)\b/;
const CONDITIONAL = /\b(se eu pudesse|se eu voltasse|imagina|imagine|if i could|if you could|i'?d tell)\b/;
const CONTRAST = /\b(mas|porem|so que|nao e|em vez|melhor que|melhor do que|but|instead|not about|over|better than|rather than|even with|mesmo com)\b/;
const ADVICE = /\b(voce (precisa|tem que|deve|so precisa|nao precisa)|basta|o segredo|a verdade e|se eu pudesse|all you have|you (need|have|should|must|don'?t need|do not need)|i'?d tell|my advice|meu conselho)\b/;
const EMOTION = /\b(te amo|amo voces|obrigad[oa]|gratidao|chorei|chorar|carta|lowest|i love you|thank you|grateful|cried|letter|wouldn'?t be here|nao estaria aqui|end it|suicid|morreu|died|lost my)\b/;

/** Tipo do gancho (a 1ª frase). Puro. */
export function hookKind(s) {
  if (!s) return 'afirmacao';
  const t = normText(s.text);
  if (isQuestion(s)) return 'pergunta';
  if (CONDITIONAL.test(t)) return 'condicional';
  if (SUPERLATIVE.test(t)) return 'superlativo';
  if (CONTRAST.test(t)) return 'contradicao';
  return 'afirmacao';
}

/** Arco da história: pergunta-resposta | contraste | revelacao. Puro. */
export function arcOf(sents) {
  const all = normText(sents.map((s) => s.text).join(' '));
  if (EMOTION.test(all)) return 'revelacao';
  if (sents[0] && isQuestion(sents[0])) return 'pergunta-resposta';
  if (CONTRAST.test(all)) return 'contraste';
  return 'pergunta-resposta';
}

/** Como termina: eco (repete a tese) | punchline (frase curta) | reacao (silêncio no fim) | tese. Puro. */
export function endingOf(sents, dur) {
  const last = sents[sents.length - 1];
  if (!last) return 'tese';
  if (dur - last.end >= 1.5) return 'reacao';
  if (last.words.length <= 4 && sents.length > 2) return 'punchline';
  const key = (s) => new Set(s.words.map(low).filter((w) => w.length >= 5));
  const lk = key(last);
  if (sents.slice(0, -1).some((s) => [...key(s)].some((w) => lk.has(w)))) return 'eco';
  return 'tese';
}

// ─── câmera ───
/**
 * Plano das câmeras: cada plano começa numa fronteira de frase (nunca no meio da fala), dura pelo
 * menos `shot` segundos, alterna aberto/close e vai ao close extremo no conselho, na revelação ou
 * no clímax. O 1º plano pode ter um empurrão lento (gancho). O momento emocional segura o plano.
 * Puro. @returns {Array<{start,end,framing:'aberto'|'close'|'extremo',why:string}>}
 */
export function shotPlan(sents, dur, st) {
  if (!sents.length || !st.shot) return [];
  const shots = [];
  let a = 0;
  let open = sents[0];
  let n = 0;
  const pushShot = (b, framing, why) => { shots.push({ start: r3(a), end: r3(b), framing, why }); a = b; };
  for (let i = 0; i < sents.length; i++) {
    const s = sents[i];
    const next = sents[i + 1];
    const t = normText(s.text);
    const emotional = EMOTION.test(t);
    const isLast = !next;
    const long = s.end - a >= st.shot;
    // corta no fim da frase, quando o plano já durou o bastante (ou a próxima frase muda de tom)
    const nextT = next ? normText(next.text) : '';
    const turn = next && (ADVICE.test(nextT) || EMOTION.test(nextT) || isQuestion(next) !== isQuestion(s));
    if (isLast || ((long || (turn && s.end - a >= st.shot * 0.6)) && !emotional)) {
      const cut = isLast ? dur : clampN((s.end + next.start) / 2, s.end, s.end + 0.12);
      const frT = normText(sents.filter((x) => x.start >= a - 0.01 && x.start < cut).map((x) => x.text).join(' '));
      // o 1º plano situa (aberto); pergunta nunca vai ao extremo (é de quem pergunta)
      const ask = sents.some((x) => x.start >= a - 0.01 && x.start < cut && isQuestion(x));
      const framing = n === 0 ? 'aberto' : !ask && (ADVICE.test(frT) || EMOTION.test(frT) || (st.stay && shots.some((x) => x.framing === 'extremo'))) ? 'extremo' : n % 2 === 1 ? 'close' : 'aberto';
      pushShot(cut, framing, n === 0 ? 'gancho' : framing === 'extremo' ? (ADVICE.test(frT) ? 'conselho' : 'revelacao') : isQuestion(open) ? 'pergunta' : 'frase');
      n++;
      open = next;
    }
  }
  return shots;
}

/** Quadros-chave do vídeo para o plano de câmeras (o rosto fica no lugar). Puro. */
export function cameraKeys(shots, st, face) {
  if (!shots.length) return [];
  const fx = { x: clampN(face?.x ?? 0.5, 0.2, 0.8), y: clampN(face?.y ?? 0.4, 0.2, 0.6) };
  const off = (Z) => ({ x: r4((fx.x - 0.5) * (1 - Z)), y: r4((fx.y - 0.5) * (1 - Z)), rot: 0 });
  const zOf = (f) => (f === 'extremo' ? st.extreme : f === 'close' ? st.close : 1);
  const keys = [];
  shots.forEach((sh, i) => {
    const Z = zOf(sh.framing);
    if (i === 0 && st.push > 1) {
      // gancho: empurrão lento para dentro durante o 1º plano
      keys.push({ t: 0, scale: 1, ...off(1), eo: true }, { t: r3(sh.end - 0.04), scale: r3(st.push), ...off(st.push), ei: true, hold: true });
      return;
    }
    keys.push({ t: sh.start, scale: r3(Z), ...off(Z), hold: true });
  });
  // sem nenhuma mudança de escala, não há câmera
  return keys.some((k) => k.scale !== 1) ? keys : [];
}

// ─── legenda ───
/**
 * Ênfase por palavra: a palavra-chave de cada frase maior (emBig) e a cor pelo sentido; no
 * documentário a pergunta (entrevistador) vai toda na cor de quem pergunta. Puro.
 * @returns {Array<{t:number, emColor?:string, emBig?:true}>}
 */
export function emphasisPlan(sents, st) {
  const out = [];
  for (const s of sents) {
    if (st.colors.asker && isQuestion(s)) {
      for (const w of s.words) out.push({ t: r3(w.start), emColor: st.colors.asker });
      continue;
    }
    const k = st.shot ? pickKeyword(s.words) : -1;
    s.words.forEach((w, i) => {
      const sense = senseOf(w);
      const color = sense ? st.colors[sense] : null;
      const big = i === k;
      if (color || big) out.push({ t: r3(w.start), ...(color ? { emColor: color } : {}), ...(big ? { emBig: true } : {}) });
    });
  }
  return out;
}

// ─── gráficos ───
const UP = /^(sobe|subir|subindo|subiu|cresce|crescer|crescendo|cresceu|aumenta|aumentar|aumentou|dispara|disparou|rise|rising|grow|growing|grows|soar|soaring|up)$/;
const DOWN = /^(cai|cair|caindo|caiu|despenca|despencou|queda|desaba|down|fall|falling|falls|crash|crashing|drop|dropping)$/;
const UPDOWN_CTX = /^(goes|going|go|went|vai|esta|está|vem|is|are|will)$/;

/** Correção "não é X, é Y" / "X over Y" / "not X but Y": { wrong, right, ws, we }. Puro. */
export function contrastOf(s) {
  const ws = s.words;
  const L = ws.map(low);
  const content = (i) => i >= 0 && i < L.length && L[i].length >= 3 && !NEG.has(L[i]);
  for (let i = 1; i < L.length - 1; i++) {
    // "quality over quantity"
    if (L[i] === 'over' && content(i - 1) && content(i + 1) && L[i - 1].length >= 4 && L[i + 1].length >= 4) {
      return { right: bare(ws[i - 1]), wrong: bare(ws[i + 1]), ws: ws[i - 1].start, we: ws[i + 1].end };
    }
  }
  for (let i = 0; i < L.length - 2; i++) {
    // "não é X … é Y" / "not X but Y"
    const isNeg = (L[i] === 'nao' && /^(e|sao|foi)$/.test(L[i + 1])) || L[i] === 'not';
    if (!isNeg) continue;
    let j = i + (L[i] === 'not' ? 1 : 2);
    while (j < L.length && /^(o|a|os|as|um|uma|about|the|a|an)$/.test(L[j])) j++;
    if (!content(j)) continue;
    for (let k = j + 1; k < Math.min(L.length, j + 8); k++) {
      if (/^(e|sao|but|its|it's|mas)$/.test(L[k])) {
        let m = k + 1;
        while (m < L.length && /^(o|a|os|as|um|uma|sim|the|a|an|is|e)$/.test(L[m])) m++;
        if (content(m)) return { wrong: bare(ws[j]), right: bare(ws[m]), ws: ws[j].start, we: ws[m].end };
      }
    }
  }
  return null;
}

/** "melhor que A … melhor que B …" / "better than A, better than B": itens com o tempo de cada. Puro. */
export function comparisonOf(sents) {
  const items = [];
  const ws = sents.flatMap((s) => s.words);
  const L = ws.map(low);
  for (let i = 0; i < L.length - 2; i++) {
    const better = (L[i] === 'better' || L[i] === 'melhor' || L[i] === 'pior' || L[i] === 'worse') && (L[i + 1] === 'than' || L[i + 1] === 'que' || (L[i + 1] === 'do' && L[i + 2] === 'que'));
    if (!better) continue;
    let j = i + (L[i + 1] === 'do' ? 3 : 2);
    while (j < L.length && /^(o|a|os|as|um|uma|the|a|an)$/.test(L[j])) j++;
    if (j >= L.length || L[j].length < 3) continue;
    let text = bare(ws[j]).replace(/[.,;:!?]+$/, '');
    // duas palavras ("real estate", "renda fixa")
    if (j + 1 < L.length && L[j + 1].length >= 4 && !/[.,;:!?]$/.test(bare(ws[j])) && !/^(is|e|é|and|ou|or|better|melhor)$/.test(L[j + 1])) text += ` ${bare(ws[j + 1]).replace(/[.,;:!?]+$/, '')}`;
    items.push({ t: ws[i].start, text, end: ws[j].end, head: L[i] });
  }
  if (items.length < 2) return null;
  // só uma série junta (itens a menos de 6 s um do outro)
  const run = [items[0]];
  for (const it of items.slice(1)) if (it.t - run[run.length - 1].t <= 6) run.push(it);
  return run.length >= 2 ? run : null;
}

/**
 * Camadas de gráfico (textos e formas do editor), sons e efeitos de transição. Puro.
 */
export function graphicsPlan(sents, dur, st, { aspect = 9 / 16, snd }) {
  const layers = [];
  const busy = [];
  const free = (a, b) => !busy.some(([x, y]) => a < y && b > x);
  const take = (a, b) => busy.push([a, b]);
  const font = st === PODCAST_STYLES.autoridade ? 'archivo' : 'inter';
  const red = '#E5262A';
  const green = '#2ED47A';
  // 1. comparação em lista (autoridade/dinâmico)
  const cmp = comparisonOf(sents);
  if (cmp) {
    const a = r3(cmp[0].t - 0.05);
    const b = r3(Math.min(dur, cmp[cmp.length - 1].end + 1.4));
    take(a, b);
    const head = cmp[0].head === 'better' ? 'BETTER THAN' : cmp[0].head === 'worse' ? 'WORSE THAN' : cmp[0].head === 'pior' ? 'PIOR QUE' : 'MELHOR QUE';
    layers.push({ text: head, x: 0.5, y: 0.2, size: 0.03, font, fontStyle: '900', color: '#FFFFFF', align: 'center', box: 'none', stroke: false, start: a, end: b, animIn: 'fade', animOut: 'fade', pc: 'lista' });
    cmp.forEach((it, i) => {
      const y = r4(0.26 + i * 0.062);
      const t0 = r3(Math.max(a, it.t + 0.15));
      layers.push({ text: it.text.toUpperCase(), x: 0.5, y, size: 0.042, font, fontStyle: '900', color: i === cmp.length - 1 ? '#FFFFFF' : '#D9D9D9', align: 'center', box: 'box', boxColor: '#000000', bgOpacity: 0.65, pad: 0.3, radius: 0.3, stroke: false,
        start: t0, end: b, animIn: 'slide-left', animInDur: 0.28, animOut: 'fade', pc: 'lista' });
      snd(t0, st.sfx === 'cheio' ? 'cn-whoosh' : 'whoosh', 0.45, 'item da comparação');
    });
  }
  // 2. correção "não é X, é Y" (X riscado em vermelho, Y numa caixa)
  for (const s of sents) {
    const c = contrastOf(s);
    if (!c) continue;
    const a = r3(c.ws - 0.05);
    const b = r3(Math.min(dur, Math.max(c.we + 1.2, a + 2)));
    if (!free(a, b)) continue;
    take(a, b);
    const wrong = c.wrong.replace(/[.,;:!?]+$/, '');
    const right = c.right.replace(/[.,;:!?]+$/, '');
    const wW = Math.min(0.8, (wrong.length * 0.046 * 0.62) / aspect);
    layers.push({ text: wrong, x: 0.5, y: 0.27, size: 0.046, font, fontStyle: '900', color: '#BFBFBF', align: 'center', box: 'none', stroke: false, shadow: true, shadowColor: '#000000', shadowOpacity: 0.5, shadowDist: 0.003, shadowAngle: 90, shadowBlur: 0.006, start: a, end: b, animIn: 'pop', animOut: 'fade', pc: 'correcao' });
    layers.push({ kind: 'shape', shape: 'rect', x: 0.5, y: 0.272, w: r4(wW * 1.1), h: 0.007, rot: -4, color: red, radius: 1, start: r3(a + 0.35), end: b, animIn: 'none', animOut: 'fade', reveal: 'left', animInDur: 0.22, pc: 'correcao' });
    layers.push({ text: right, x: 0.5, y: 0.335, size: 0.052, font, fontStyle: '900', color: '#FFFFFF', align: 'center', box: 'box', boxColor: red, pad: 0.28, radius: 0.2, stroke: false, start: r3(Math.max(a + 0.4, c.we - 0.3)), end: b, animIn: 'pop', animOut: 'fade', pc: 'correcao' });
    snd(a, st.sfx === 'cheio' ? 'cn-swipe' : 'swoosh', 0.5, 'correção na tela');
    if (layers.filter((l) => l.pc === 'correcao').length >= 6) break;
  }
  // 3. seta subindo / caindo na palavra (números e mercado)
  let arrows = 0;
  for (const s of sents) {
    for (let i = 0; i < s.words.length && arrows < 3; i++) {
      const w = low(s.words[i]);
      const up = UP.test(w) && (w !== 'up' || UPDOWN_CTX.test(low(s.words[i - 1])));
      const down = DOWN.test(w) && (w !== 'down' || UPDOWN_CTX.test(low(s.words[i - 1])));
      if (!up && !down) continue;
      const a = r3(s.words[i].start - 0.05);
      const b = r3(Math.min(dur, a + 1.8));
      if (!free(a, b)) continue;
      take(a, b);
      arrows++;
      const col = up ? green : red;
      layers.push({ text: up ? '↑' : '↓', x: 0.78, y: 0.3, size: 0.11, font: 'inter', fontStyle: '900', color: col, align: 'center', box: 'none', stroke: false, shadow: true, shadowColor: col, shadowOpacity: 0.5, shadowDist: 0, shadowAngle: 90, shadowBlur: 0.014, start: a, end: b, animIn: up ? 'slide-up' : 'slide-down', animInDur: 0.3, animOut: 'fade', pc: 'seta' });
      layers.push({ text: bare(s.words[i]).replace(/[.,;:!?]+$/, '').toUpperCase(), x: 0.78, y: 0.37, size: 0.032, font, fontStyle: '900', color: col, align: 'center', box: 'none', stroke: false, start: r3(a + 0.1), end: b, animIn: 'fade', animOut: 'fade', pc: 'seta' });
      snd(a, up ? 'sweepup' : 'whooshdown', 0.45, up ? 'seta subindo' : 'seta caindo');
    }
  }
  return layers;
}

/**
 * O plano inteiro da habilidade. `available`: sons que existem (Set). `cta`: texto da tela final
 * (opcional). Puro.
 * @returns {{ style, caption, emphasis, keys, fx, layers, sfx, soundtrack, scenes:[], hits:number[], report }}
 */
export function podcastPlan({ segments, dur, style, aspect = 9 / 16, face = null, available = null, cta = '', turns = [], names = null, hook = '', covers = [] } = {}) {
  const id = cleanPodcastStyle(style);
  const st = PODCAST_STYLES[id];
  const D = Number(dur) || 0;
  const sents = sentencesOf(segments);
  const sfx = [];
  const has = (t) => !available || available.has(t);
  const snd = (t, type, volume, why) => { if (st.sfx !== 'nenhum' && type && has(type) && !sfx.some((x) => Math.abs(x.t - t) < 0.25)) sfx.push({ t: r3(Math.max(0, t)), type, volume: r3(volume), why }); };
  const shots = shotPlan(sentencesOf(segments, { clauses: true, maxLen: st.shot * 2 }), D, st);
  let keys = cameraKeys(shots, st, face);
  let emphasis = st.plain ? [] : emphasisPlan(sents, st);
  const layers = st.graphics ? graphicsPlan(sents, D, st, { aspect, snd }) : [];
  const elements = [];
  const hide = []; // onde a legenda normal some (a frase está na legenda empilhada)
  let extra = null;
  if (st.hook) {
    extra = interviewLayers({ sents, D, st, aspect, face, turns, names, hook, covers, snd, shots, keys, layers });
    keys = extra.keys;
    hide.push(...extra.hide);
    elements.push(...extra.elements);
    // cor por quem fala na legenda pequena (B-roll, gancho, cartão) e nas etapas
    if (turns.length) {
      const byWho = sents.flatMap((s) => s.words).map((w) => ({ t: r3(w.start), who: whoAt(turns, (w.start + w.end) / 2) })).filter((x) => x.who !== 'guest').map((x) => ({ t: x.t, emColor: x.who === 'host' ? 'yellow' : 'green' }));
      const own = new Set(byWho.map((e) => e.t));
      emphasis = [...byWho, ...emphasis.filter((e) => !own.has(e.t)).map(({ emBig, ...e }) => e)].filter((e) => e.emColor);
    } else emphasis = emphasis.map(({ emBig, ...e }) => e).filter((e) => e.emColor);
    if (st.shade) {
      // a imagem é 9:16: cobre a largura e encosta embaixo em qualquer formato
      const h = (aspect * 16) / 9;
      elements.push({ kind: 'image', mode: 'pip', element: PC_SHADE, cx: 0.5, cy: r4(1 - h / 2), scale: 1, start: 0, duration: r3(D), animIn: 'none', animOut: 'none', layer: 12, opacity: 1 });
    }
  }
  // transições do estilo nas trocas de plano (efeito curtinho sobre o corte)
  const fx = [];
  if (st.transition) {
    const cuts = shots.slice(1).map((s) => s.start);
    const pick = st.transition === 'glitch' ? cuts.filter((_, i) => i % 2 === 0).slice(0, 4) : cuts.length ? [cuts.reduce((b, c) => (Math.abs(c - D * 0.8) < Math.abs(b - D * 0.8) ? c : b))] : [];
    for (const c of pick) {
      const half = st.transition === 'glitch' ? 0.08 : 0.12;
      fx.push({ start: r3(Math.max(0, c - half)), end: r3(c + half), effect: st.transition });
      snd(c - 0.05, st.transition === 'glitch' ? 'glitch' : 'mi-air', st.transition === 'glitch' ? 0.35 : 0.3, 'transição');
    }
  }
  // gancho: batida no começo (estilos com som) e no corte para o close extremo
  if (st.sfx === 'cheio' || st.sfx === 'medio') snd(0.05, st.sfx === 'cheio' ? 'cn-impact' : 'pr-hit', 0.4, 'gancho');
  for (const sh of shots) if (sh.framing === 'extremo' && sh.start > 0.5) snd(sh.start, 'pr-shine', 0.3, 'close no conselho');
  // tela final com a chamada para ação (só se pedida): preta, depois da última fala
  const ctaText = String(cta || '').trim().slice(0, 60);
  const last = sents[sents.length - 1];
  if (ctaText && last && D - last.end > 0.8) {
    const a = r3(Math.max(last.end + 0.15, D - 3));
    layers.push(
      { kind: 'shape', shape: 'rect', x: 0.5, y: 0.5, w: 1.05, h: 1.05, color: '#000000', radius: 0, start: a, end: r3(D), animIn: 'fade', animInDur: 0.25, animOut: 'none', pc: 'cta' },
      { text: ctaText, x: 0.5, y: 0.5, size: 0.034, font: 'inter', fontStyle: '900', color: '#FFFFFF', align: 'center', box: 'none', stroke: false, start: r3(a + 0.2), end: r3(D), animIn: 'fade', animOut: 'none', pc: 'cta' },
    );
  } else if (ctaText && D > 4) {
    // a fala vai até o fim (sem espaço para a tela preta): a chamada entra num cartão embaixo
    // nos últimos 2,5 s, sem cobrir o rosto
    layers.push({ text: ctaText, x: 0.5, y: 0.8, size: 0.032, font: 'inter', fontStyle: '900', color: '#FFFFFF', align: 'center', box: 'box', boxColor: '#000000', bgOpacity: 0.75, pad: 0.4, radius: 0.35, stroke: false, start: r3(D - 2.5), end: r3(D), animIn: 'slide-up', animInDur: 0.3, animOut: 'none', pc: 'cta' });
  }
  sfx.sort((a, b) => a.t - b.t);
  const report = {
    style: id,
    hook: hookKind(sents[0]),
    arc: arcOf(sents),
    ending: endingOf(sents, D),
    shots: shots.length,
    closeups: shots.filter((s) => s.framing === 'extremo').length,
    graphics: [...new Set(layers.map((l) => l.pc).filter((x) => x && x !== 'pilha'))],
    ...(extra ? extra.report : {}),
    cuts: shots.map((sh) => ({ t: sh.start, framing: sh.framing })),
  };
  return {
    style: id, caption: { ...st.caption }, emphasis, keys, fx, layers, sfx, shots,
    soundtrack: st.soundtrack, scenes: [], elements, hide, hits: shots.slice(1).map((s) => s.start), report,
  };
}

/** Gancho, cartões de nome, carimbo, painel de etapas e legenda empilhada (estilos v1.150). Puro. */
function interviewLayers({ sents, D, st, aspect, face, turns, names, hook, covers, snd, shots, keys, layers }) {
  const hide = [];
  const skip = [];
  const title = String(hook || '').trim() || autoHook(sents);
  // a caixa sai no fim de uma frase (perto dos 2,4 s das referências; 5 s na caixa branca)
  const hookLen = Math.min(st.hook === 'light' ? 5 : 2.4, D * 0.35);
  const edge = sents.slice(1).map((s) => s.start - 0.06).filter((t) => t >= hookLen * 0.65 && t <= hookLen * 1.35).sort((a, b) => Math.abs(a - hookLen) - Math.abs(b - hookLen))[0];
  const hookEnd = title && D > 5 ? r3(edge ?? hookLen) : 0;
  if (hookEnd) {
    const chin = face?.h ? (face.y ?? 0.4) + face.h * 0.55 : 0;
    const box = hookLayers(title, { aspect, end: hookEnd, light: st.hook === 'light', y: 0.62, chin });
    layers.push(...box);
    if (box[0] && box[0].y + box[0].h / 2 > HOOK_FLOOR + 0.001) hide.push({ start: 0, end: hookEnd });
    skip.push({ start: 0, end: hookEnd });
  }
  // cartões de nome, com a câmera abrindo espaço (a pessoa vai para o lado mais perto dela)
  const slots = nameSlots(names, turns, sents, { after: hookEnd || 0.8, dur: D });
  const side = (face?.x ?? 0.5) >= 0.45 ? 'left' : 'right';
  let cam = keys;
  for (const slot of slots) {
    layers.push(...nameLayers(slot, { aspect, side, face }));
    skip.push({ start: slot.start - 0.05, end: slot.end });
    snd(slot.start + 0.1, 'swoosh', 0.35, 'cartão de nome');
    if (slot.role) snd(slot.start + 0.6, 'typing', 0.25, 'função datilografada');
    const at = [...cam].reverse().find((k) => k.t <= slot.end + 0.01);
    const back = at ? { scale: at.scale, x: at.x, y: at.y } : { scale: 1, x: 0, y: 0 };
    cam = [...cam.filter((k) => k.t < slot.start - 0.05 || k.t > slot.end + 0.05), ...nameCamera(slot, back, { face, side })].sort((a, b) => a.t - b.t);
    if (cam[0].t > 0) cam = [{ t: 0, scale: back.scale, x: back.x, y: back.y, rot: 0, hold: true }, ...cam];
  }
  const stamps = st.stamps ? stampsOf(sents, { skip, dur: D }) : [];
  for (const s of stamps) { layers.push(...stampLayers(s)); snd(s.start, 'typing', 0.22, 'data na tela'); }
  const steps = st.steps ? stepsOf(sents, { skip, dur: D }) : [];
  const elements = stepsWindows(steps).map((w) => ({ ...sceneBackground('escuro', w.start, w.end, aspect), animDur: 0.15, layer: 13 }));
  if (steps.length) {
    layers.push(...stepsLayers(steps, title, { aspect }));
    steps.forEach((s, i) => snd(s.start, i ? 'pop' : 'swoosh', 0.35, 'etapa na tela'));
  }
  let blocks = [];
  if (st.stack) {
    blocks = stackBlocks(sents, { turns, skip: [...skip, ...(covers || [])], dur: D });
    // legenda logo abaixo do queixo
    const top = face?.h ? clampN((face.y ?? 0.4) + face.h * 0.55 + 0.04, 0.55, 0.64) : 0.585;
    blocks.forEach((b, i) => {
      layers.push(...stackLayers({ ...b, id: `pcb-${i}` }, { aspect, n: i, calm: st.stack === 'calm', top, color: PC_COLORS[b.who] || '#FFFFFF' }));
      hide.push({ start: r3(b.words[0].start - 0.01), end: r3(b.words[b.words.length - 1].end + 0.01) });
    });
  }
  return {
    keys: cam, hide, elements,
    report: { title, people: turns.length ? new Set(turns.map((t) => t.who)).size : 1, names: slots.map((s) => s.name), blocks: blocks.length, stamps: stamps.map((s) => s.text), steps: steps.map((s) => s.label) },
  };
}

/** Aplica a ênfase do plano às palavras da transcrição (mesmo começo, ±30 ms). Puro. */
export function applyEmphasis(segments, emphasis, tag = 'pcEm') {
  const byT = new Map((emphasis || []).map((e) => [Math.round(e.t * 100), e]));
  const find = (t) => byT.get(Math.round(t * 100)) || byT.get(Math.round(t * 100) - 1) || byT.get(Math.round(t * 100) + 1)
    || byT.get(Math.round(t * 100) - 2) || byT.get(Math.round(t * 100) + 2) || byT.get(Math.round(t * 100) - 3) || byT.get(Math.round(t * 100) + 3);
  return (segments || []).map((sg) => (sg.words?.length ? {
    ...sg,
    words: sg.words.map((w) => {
      const e = find(Number(w.start));
      if (!e || w.emColor || w.emBig) return w;
      return { ...w, ...(e.emColor ? { emColor: e.emColor } : {}), ...(e.emBig ? { emBig: true } : {}), [tag]: true };
    }),
  } : sg));
}

/**
 * Opções do job quando o motion é "Corte de podcast": a legenda, a fonte, a posição e a trilha
 * do estilo entram onde a pessoa não escolheu outra coisa. Puro.
 */
export function podcastDefaults(opts, raw = {}) {
  if (!opts || opts.kinetic !== true || opts.kineticTheme !== 'podcast') return opts;
  const st = PODCAST_STYLES[cleanPodcastStyle(opts.podcastStyle)];
  const out = { ...opts, podcastStyle: cleanPodcastStyle(opts.podcastStyle) };
  const c = st.caption;
  if (!raw.captionTemplate || raw.captionTemplate === 'clean') out.captionTemplate = c.captionTemplate;
  if (c.captionFont && (!raw.captionFont || raw.captionFont === 'auto')) out.captionFont = c.captionFont;
  if (c.captionPosition && (!raw.captionPosition || raw.captionPosition === 'auto')) out.captionPosition = c.captionPosition;
  if (c.captionColor && (!raw.captionColor || raw.captionColor === 'white')) out.captionColor = c.captionColor;
  if (c.captionScale && (!raw.captionScale || Number(raw.captionScale) === 1)) out.captionScale = c.captionScale;
  if (c.captionLines && (!raw.captionLines || Number(raw.captionLines) === 2)) out.captionLines = c.captionLines;
  if (c.captionMaxChars && !Number(raw.captionMaxChars)) out.captionMaxChars = c.captionMaxChars;
  out.podcastNames = cleanNames(opts.podcastNames);
  if (raw.soundtrack === undefined && st.soundtrack) out.soundtrack = st.soundtrack;
  return out;
}

// ─── Vários cortes de um episódio, cada um já no estilo (v1.151) ───
/** 'auto' (o estilo que combina com cada corte), um estilo de podcast ou 'simples' (só legenda e cor). */
export const cleanClipModel = (v) => (v === 'auto' || Object.hasOwn(PODCAST_STYLES, v) ? v : 'simples');
/** Duração dos cortes. As 6 entrevistas de referência têm de 92 a 119 s ('longo'). */
export const CLIP_LENGTHS = {
  curto: { label: 'Curto', hint: '15 a 35 s', clipMin: 15, clipMax: 35 },
  medio: { label: 'Médio', hint: '30 a 60 s', clipMin: 30, clipMax: 60 },
  longo: { label: 'Longo', hint: '1 a 2 min, como as referências', clipMin: 60, clipMax: 120 },
};
const PAIN = /\b(medo|dor|guerra|morte|morrer|depressao|sozinh[oa]|doente|cancer|abandon\w+|chorava|fear|pain|war|death|sick|sickness|abus\w+|trauma|terrifying|tears)\b/;
const MARKET = /\b(investimento|investir|dolar|bolsa|acoes|bitcoin|mercado|inflacao|juros|preco|faturamento|lucro|investment|market|stocks?|dollar|inflation|revenue|profit)\b/g;
/**
 * O estilo que combina com um corte: números em sequência → etapas; dor/emoção → relato; conselho →
 * conselho; dinheiro/mercado → autoridade; ensinamento → ensinamento; o resto → entrevista. Puro.
 */
export function pickClipStyle(segments, { type = '' } = {}) {
  const sents = sentencesOf(segments);
  if (stepsOf(sents).length >= 3) return 'etapas';
  const t = normText(sents.map((s) => s.text).join(' '));
  const hits = (re) => (t.match(new RegExp(re.source, 'g')) || []).length;
  // uma palavra solta não decide ("obrigado", "você precisa"): história pesada ou repetição
  if (hits(EMOTION) + hits(PAIN) >= (type === 'historia' ? 1 : 2)) return 'relato';
  if (hits(ADVICE) >= (type === 'conclusao' ? 1 : 2)) return 'conselho';
  if ((t.match(MARKET) || []).length >= 3) return 'autoridade';
  if (type === 'ensinamento') return 'ensinamento';
  return 'entrevista';
}

// O que é de um vídeo só (posições na timeline, textos, mídias…) não vale para os cortes.
const ONE_VIDEO = ['sourceUrl', 'headline', 'cover', 'brollPlan', 'brollMoments', 'zoomMoments', 'transformKeys', 'fxMoments', 'textLayers', 'extraCaptions', 'userMedia', 'sfxMoments', 'transitions',
  'speedRanges', 'freezes', 'videoCuts', 'silenceCuts', 'keptPauses', 'keptNoises', 'manualSilence', 'audioGains', 'audioVolKeys', 'videoCrop', 'cropRanges', 'fitRanges', 'videoBlanks', 'noCutRanges',
  'padStart', 'padEnd', 'padGaps', 'motionScenes', 'audiogram', 'streams', 'personFocusX', 'personFocusY', 'splitFace', 'sequenceBuild'];
const KEEP_CAPTION = new Set(['captionSafeZone', 'captionLanguage']);
/**
 * Opções da edição completa de UM corte no estilo escolhido: a legenda, a trilha, a câmera e os sons
 * são os do estilo; do pedido ficam formato, qualidade, cor, voz, logo e nomes. Puro.
 */
export function clipModelOptions(options, style, { hook = '', turns = [] } = {}) {
  const base = Object.fromEntries(Object.entries(options || {}).filter(([k]) => !ONE_VIDEO.includes(k) && (!k.startsWith('caption') || KEEP_CAPTION.has(k))));
  const id = cleanPodcastStyle(style);
  // relato e documentário respiram: a pausa carrega a emoção, só o silêncio longo sai
  const slow = ['relato', 'documentario'].includes(id) ? { silenceMinDuration: Math.max(1.1, Number(base.silenceMinDuration) || 0), silencePadding: Math.max(0.25, Number(base.silencePadding) || 0), cutBreaths: false } : {};
  const out = podcastDefaults({
    ...base, ...slow, captions: true, captionTemplate: 'clean', captionColor: 'white', captionFont: 'auto', captionPosition: 'auto', captionScale: 1, captionLines: 2, captionMaxChars: 0, captionKeys: 'ritmo',
    aspect: base.clipAspect || '9:16', kinetic: true, kineticTheme: 'podcast', podcastStyle: id, podcastHook: hook, podcastTurns: turns, soundtrack: '',
    vsl: false, broll: false, textBehind: false, soundEffects: false, sfxSceneCuts: false, sfxStem: false, autoClean: false, editNotes: false, shortTarget: 0, videoMotion: 'none', transition: 'none',
  }, {});
  if (base.clipMusic === false) out.soundtrack = '';
  return out;
}
