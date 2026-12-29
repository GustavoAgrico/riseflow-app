// "Alta performance" (v1.158): a direção do vídeo inteiro a partir da fala, numa decisão só. Câmera que troca a cada
// frase, palavra gigante atrás da cabeça, frase batendo em tela cheia, "isto × aquilo", número, chamada final e o
// som de cada um. Regras medidas nas referências do dono (43 vídeos): algo novo a cada 1,2–2 s, a 1ª entrada em
// até 0,2 s, entrada de ~0,33 s, nunca mais de ~3 s parado. Nada entra depois da palavra falada. Puro.

import { STAGE_LOOKS, STAGE_OF } from './performanceStages.js';
import { conceptsIn } from './sceneElements.js';

export const PERFORMANCE_BEATS = ['pf-behind', 'pf-stack', 'pf-slam', 'pf-versus', 'pf-count', 'pf-cta', 'pf-art', 'pf-photo', 'pf-object', 'pf-box', 'pf-list', 'pf-ring'];
/** As que cobrem a tela (o vídeo some por um instante) e as que ficam por cima da pessoa. */
const FULL = new Set(['pf-slam', 'pf-versus', 'pf-art', 'pf-photo', 'pf-object', 'pf-box']);
const SOFT = new Set(['pf-stack', 'pf-count', 'pf-cta', 'pf-list', 'pf-ring']);
export const isSoftBeat = (type) => SOFT.has(type);

const fold = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const bare = (w) => fold(w).replace(/[^a-z0-9%$]/g, '');
const show = (w) => String(w || '').replace(/^[^\p{L}\p{N}$%"“]+|[^\p{L}\p{N}%"”!?]+$/gu, '');
const r3 = (v) => +Number(v).toFixed(3);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// nunca é a palavra grande: ligação, auxiliar e verbo leve ("tiver", "chegar", "jeito" não querem dizer nada sozinhos)
const WEAK = new Set(('a o as os um uma uns umas de da do das dos em no na nos nas num numa e ou que se por pra para pro com sem mas porque '
  + 'nao nem eu tu ele ela eles elas voce voces nos gente me te lhe meu minha seu sua dele dela isso isto esse essa este esta aquele aquela aquilo '
  + 'ser sou e sao era eram foi foram seja ter tem tinha tiver teve ha haver estar esta estao estava ir vai vou vao ia iam vem vir vim fazer faz fez feito '
  + 'poder pode podia dar da deu ficar fica ficou querer quer queria dizer diz disse falar chegar chega chegou passar passa passando colocar deixar deixa '
  + 'aparece aparecer olhando olhar ver ve viu saber sabe sabia achar acha jeito coisa coisas tipo ai la ali aqui ja ainda tambem so ate muito muita mais menos '
  + 'quando onde quem qual quais como entao depois antes hoje agora ao aos pelo pela pelos pelas sobre cima baixo dentro fora vez vezes ano dia hora parte lado alguem '
  + 'mim si cada todo toda todos todas outro outra mesmo mesma proprio propria bem assim conteudo conteudos the a an and or but of to in on at for with is are was be this that it you i we they my your so if as do does').split(/\s+/));
const WEAK_TAIL = new Set('a o as os um uma de da do dos das em no na e que se por para pra com sem'.split(' '));
const HOT = /^(deus|jesus|rei|lider\w*|medo|morte|vida|amor|odio|guerra|segredo|erro\w*|verdade|mentira|dinheiro|lucro\w*|fracass\w*|sucesso|poder|coragem|traica\w*|vinganca|revidar|injust\w*|justo|perd\w*|ganh\w*|nunca|jamais|ninguem|nada|impossivel|unico|gratis|proibid\w*|perigo\w*|chance|meta|sonho\w*|respeito|confianca|disciplina|fogo|crise|choque|inimigo|batalha\w*)$/;
const CTA = /\b(sig[ao]|segue|inscrev\w*|comenta\w*|comente|salv[ae]|compartilh\w*|link|curt[ae])\b/;

const wordsOf = (segments) => (segments || []).flatMap((s) => s.words || [])
  .filter((w) => !w.removed && String(w.word || '').trim() && Number.isFinite(Number(w.start)))
  .map((w) => ({ word: String(w.word).trim(), start: Number(w.start), end: Math.max(Number(w.start) + 0.05, Number(w.end) || 0) }))
  .sort((a, b) => a.start - b.start);

// onde uma frase comprida se parte sem estragar o sentido: antes destas
const JOINT = new Set('e mas porque que quando se quem onde como para pra pois entao enquanto ate sem com por'.split(' '));

/** A fala em frases de respirar: pontuação e pausa; a comprida se parte antes de uma ligação ("… | quando tiver a chance"). */
export function clausesOf(segments, { max = 8 } = {}) {
  const ws = [];
  for (const w of wordsOf(segments)) { // "matá -lo": pedaço que a transcrição separou
    if (/^-\p{L}/u.test(w.word) && ws.length) { const p = ws[ws.length - 1]; ws[ws.length - 1] = { ...p, word: p.word + w.word, end: w.end }; } else ws.push(w);
  }
  const parts = [];
  let cur = [];
  ws.forEach((w, i) => {
    if (cur.length && w.start - ws[i - 1].end >= 0.4) { parts.push(cur); cur = []; }
    cur.push(w);
    if (/[.!?…]["”']?$/.test(w.word) || (/[;:,]["”']?$/.test(w.word) && cur.length >= 2)) { parts.push(cur); cur = []; }
  });
  if (cur.length) parts.push(cur);
  const out = [];
  const split = (c) => {
    if (c.length <= max) { out.push(c); return; }
    const mid = c.length / 2;
    const at = c.map((w, i) => i).filter((i) => i >= 3 && i <= c.length - 2 && JOINT.has(bare(c[i].word)) && !WEAK_TAIL.has(bare(c[i - 1].word))).sort((x, y) => Math.abs(x - mid) - Math.abs(y - mid))[0] ?? Math.ceil(mid);
    split(c.slice(0, at)); split(c.slice(at));
  };
  parts.forEach(split);
  // pedaço de uma palavra fraca gruda no vizinho da mesma frase
  const joined = [];
  for (const c of out) {
    const last = joined[joined.length - 1];
    if (last && c.length === 1 && WEAK.has(bare(c[0].word)) && last.length < max && !/[.!?…]$/.test(last[last.length - 1].word)) last.push(...c); else joined.push([...c]);
  }
  return joined;
}

/** Peso de cada palavra: assunto que se repete, nome próprio, palavra quente, número. */
function weights(clauses) {
  const freq = {};
  for (const c of clauses) for (const w of c) freq[bare(w.word)] = (freq[bare(w.word)] || 0) + 1;
  return (w, i, c) => {
    const b = bare(w.word);
    if (!b) return -9;
    if (/\d/.test(b)) return 4;
    if (WEAK.has(b)) return HOT.test(b) ? 0.5 : -2;
    let s = 1;
    if (HOT.test(b)) s += 2;
    if (freq[b] > 1) s += Math.min(1.2, freq[b] * 0.4);
    if (i > 0 && /^\p{Lu}/u.test(w.word) && !/[.!?]$/.test(c[i - 1].word)) s += 1.2; // nome no meio da frase
    if (b.length >= 6) s += 0.4;
    if (/(cao|coes|dade|mento|ismo|ista|eza|ura|encia|ancia)$/.test(b)) s += 0.5;
    if (/(ndo|mente)$/.test(b)) s -= 0.5;
    if (i === c.length - 1) s += 0.6; // a frase termina no golpe
    return s;
  };
}

/** Cada frase com a palavra forte e a força dela. */
export function readClauses(segments) {
  const clauses = clausesOf(segments);
  const weigh = weights(clauses);
  return clauses.map((ws, i) => {
    const w = ws.map((x, k) => weigh(x, k, ws));
    const key = w.indexOf(Math.max(...w));
    const text = ws.map((x) => x.word).join(' ');
    const prev = clauses[i - 1];
    const pause = prev ? ws[0].start - prev[prev.length - 1].end : 1;
    const f = fold(text);
    const power = Math.max(0, w[key]) + (/[!?]/.test(text) ? 0.8 : 0) + (pause > 0.4 ? 0.5 : 0) + (/\b(nao|nunca|jamais|ninguem)\b/.test(f) ? 0.6 : 0) - (ws.length > 6 ? 0.4 : 0);
    return { i, ws, w, text, start: ws[0].start, end: ws[ws.length - 1].end, key, power: +power.toFixed(2), num: ws.findIndex((x) => /\d/.test(x.word)), cta: CTA.test(f), neg: /\b(nao|nunca)\b/.test(f) };
  });
}

function ctaLabel(text) {
  const f = fold(text);
  return /coment/.test(f) ? ['Comentar', 'Comentado ✓'] : /salv/.test(f) ? ['Salvar', 'Salvo ✓'] : /compart/.test(f) ? ['Compartilhar', 'Enviado ✓'] : /inscrev/.test(f) ? ['Inscrever-se', 'Inscrito ✓'] : /link/.test(f) ? ['Abrir o link', 'Aberto ✓'] : ['Seguir', 'Seguindo ✓'];
}
/** Rosto grande demais para caber palavra em cima: quanto a imagem recua para a cabeça ficar a ~1/4 do topo. */
const fitOf = (headTop, look) => (Object.hasOwn(STAGE_LOOKS, look || '') ? r3(clamp(0.69 / (1 - (headTop ?? 0.2)), 0.6, 0.96)) : r3(clamp(0.74 / (1 - (headTop ?? 0.2)), 0.7, 1)));

/** O item de uma lista: a frase sem a ligação do começo ("quando o chefe for injusto" → "o chefe for injusto"). */
const itemOf = (c, head) => c.ws.slice(head).map((w) => show(w.word)).join(' ');
/**
 * Frases irmãs em seguida viram uma lista: começam igual ("quando… quando…") ou são curtas e separadas por vírgula.
 * → [{ list: [frases], head: quantas palavras iguais no começo }]
 */
export function listRuns(cs) {
  const out = [];
  for (let i = 0; i < cs.length - 1; i += 1) {
    const run = [cs[i]];
    const same = (a, b) => bare(a.ws[0].word) === bare(b.ws[0].word) && a.ws.length > 2 && b.ws.length > 2;
    const short = (a, b) => a.ws.length <= 3 && b.ws.length <= 3 && /,$/.test(a.ws[a.ws.length - 1].word);
    const by = same(cs[i], cs[i + 1]) ? same : short;
    while (run.length < 4 && cs[i + run.length] && by(run[run.length - 1], cs[i + run.length]) && cs[i + run.length].start - run[run.length - 1].end < 0.9 && cs[i + run.length].ws.length <= 8 && !/[.!?…]$/.test(run[run.length - 1].ws.at(-1).word)) run.push(cs[i + run.length]);
    if (run.length < (by === short ? 3 : 2)) continue;
    // "o jeito que você sobe, é o jeito…": sujeito repetido não é lista; "quando", "se", "sem" é
    if (by === same && !/^(quando|se|sem|nem|com|para|pra|por|uns|umas|cada|mais|menos|seja|when|if|no|without)$/.test(bare(run[0].ws[0].word))) continue;
    out.push({ list: run, head: by === same ? 1 : 0 });
    i += run.length - 1;
  }
  return out;
}

/** O pedaço de até `n` palavras em volta da palavra forte que faz sentido sozinho (não acaba em ligação). */
function piece(c, n) {
  let a = Math.max(0, Math.min(c.key, c.ws.length - 1));
  let b = a;
  while (b - a + 1 < n && (b < c.ws.length - 1 || a > 0)) {
    if (a > 0 && (b >= c.ws.length - 1 || b - c.key >= c.key - a)) a--; else if (b < c.ws.length - 1) b++; else a--;
  }
  while (b > c.key && WEAK.has(bare(c.ws[b].word))) b--;
  return c.ws.slice(a, b + 1);
}

/** Palavra para o desenho: `s` 2 = a forte, 1 = tem sentido próprio, 0 = ligação. Aparece um pouco antes de ser dita. */
const T = (w, c) => ({ w: show(w.word), t: r3(Math.max(0, w.start - 0.05)), s: c && w === c.ws[c.key] ? 2 : WEAK.has(bare(w.word)) ? 0 : 1 });

/**
 * A direção. `face`: { x, y, h } no quadro (0–1) ou null; `amount`: 'chave' | 'muitos'; `ai`: [{ i, kind, key }]
 * de performanceDirector (o que não vier, sai da regra); `available`: sons que existem. `pictures`: [{ start, end,
 * image }] as cenas da história que a fala conta (biblioteca da Bíblia), para o quadro com imagem.
 * → { scenes, keys, fx, sfx, hits, shots, report }
 */
export function performancePlan({ segments, dur, aspect = 9 / 16, face = null, amount = 'chave', look = 'impacto', ai = [], available = null, pictures = [] } = {}) {
  const total = Number(dur) || 0;
  const cs = readClauses(segments);
  // modelo com palco próprio: o objeto de verdade de que a frase fala entra na cena (nunca um ícone genérico)
  const stage = Object.hasOwn(STAGE_LOOKS, look);
  // recorte da pessoa com a palavra atrás: só no modelo que é feito disso; nos outros ela fica limpa, com o texto na frente
  const person = Boolean(STAGE_LOOKS[look]?.person);
  if (stage) for (const c of cs) { const o = conceptsIn(c.ws).find((x) => x.real && x.id !== 'leader'); if (o) { c.object = o.real; c.power += 0.6; } }
  for (const p of pictures) { const c = cs.filter((x) => p.start < x.end - 0.2 && p.end > x.start + 0.4).sort((a, b) => Math.abs(a.start - p.start) - Math.abs(b.start - p.start))[0]; if (c && !c.photo) { c.photo = p.image; c.power += 1; } }
  const empty = { scenes: [], keys: [], fx: [], sfx: [], hits: [], shots: [], report: { beats: 0, maxStill: total } };
  if (!cs.length || total < 3) return empty;
  for (const a of ai || []) {
    const c = cs[a.i];
    if (!c) continue;
    const k = c.ws.findIndex((w) => bare(w.word) === bare(a.key));
    if (k >= 0) { c.key = k; c.set = true; }
    if (PERFORMANCE_BEATS.includes(a.kind) || a.kind === 'none') c.want = a.kind;
    if (Number.isFinite(a.power)) c.power = clamp(a.power, 0, 3) * 2;
  }
  // ── quais frases ganham texto grande ──
  const gap = amount === 'muitos' ? 1.9 : 2.6;
  const beats = [];
  const used = new Set();
  const taken = new Set(); // palavras que já foram a gigante
  const fits = (a, b, room) => beats.every((x) => a >= x.end + room || b <= x.start - room);
  const far = (a) => beats.every((x) => Math.abs(x.start - a) >= gap);
  const put = (kind, list, extra = {}) => {
    const type = ['pf-behind', 'pf-art', 'pf-ring'].includes(kind) && !(face && face.h > 0.03) ? 'pf-stack' : kind;
    const first = list[0];
    const last = list[list.length - 1];
    const next = cs[last.i + 1];
    const start = first.i === 0 && first.start < 1.5 ? 0 : Math.max(0, first.start - 0.06); // o gancho entra no 1º quadro
    // lê até o fim da frase e um respiro, sem invadir a próxima
    const end = Math.min(total, Math.max(start + 0.9, Math.min(Math.max(last.end + 0.35, last.ws[last.ws.length - 1].start + 0.8), next ? Math.max(last.end + 0.05, next.start - 0.04, !SOFT.has(type) ? last.ws[last.ws.length - 1].start + 0.8 : 0) : total))); // a última palavra fica ao menos 0,8 s na tela
    if (end - start < 0.7) return false;
    // a mesma palavra não é a gigante duas vezes: usa a segunda mais forte da frase, se ela aguentar
    for (const c of list) {
      const again = taken.has(bare(c.ws[c.key].word));
      const k = again && type !== 'pf-versus' && c.w.map((v, q) => [v, q]).filter(([v, q]) => v >= 1 && !taken.has(bare(c.ws[q].word))).sort((x, y) => y[0] - x[0])[0];
      if (k && !c.set) c.key = k[1];
    }
    // palavra gigante dita só no fim da frase: a cena começa perto dela (antes, a legenda leva a fala)
    let from = start;
    if (first.i > 0 && !['pf-versus', 'pf-cta', 'pf-list', 'pf-photo'].includes(type)) from = Math.max(start, (type === 'pf-count' ? first.ws[first.num] : first.ws[first.key]).start - (type === 'pf-stack' ? 0.8 : 0.55));
    if (end - from < 0.8) from = Math.max(start, end - 0.8);
    if (!fits(from, end, type === 'pf-cta' ? 0 : 0.35)) return false;
    beats.push({ type, start: r3(from), end: r3(end), clauses: list, ...extra });
    for (const c of list) { used.add(c.i); taken.add(bare(c.ws[c.key].word)); }
    return true;
  };
  // 1. o gancho: a primeira frase já entra com texto
  const hook = cs[0];
  const open = hook.photo ? 'pf-photo' : person ? 'pf-behind' : stage ? (hook.object ? 'pf-object' : 'pf-slam') : 'pf-stack';
  put(hook.want && !['none', 'pf-versus', 'pf-list'].includes(hook.want) ? hook.want : open, [hook]);
  // 2. "X não faz isto, X faz aquilo"
  cs.forEach((c, i) => {
    const n = cs[i + 1];
    if (used.has(c.i) || !n || used.has(n.i) || !c.neg || n.neg || c.ws.length > 6 || n.ws.length > 6 || n.start - c.end > 0.8) return;
    const same = bare(c.ws[0].word) === bare(n.ws[0].word) && !WEAK.has(bare(c.ws[0].word));
    if (!(same || c.want === 'pf-versus' || /^(mas|e sim|sim)$/.test(bare(n.ws[0].word)))) return;
    // a virada é o que muda, não o sujeito repetido
    if (!n.set) { const said = new Set(c.ws.map((w) => bare(w.word))); n.key = n.w.map((v, q) => [said.has(bare(n.ws[q].word)) ? -99 : v, q]).sort((x, y) => y[0] - x[0])[0][1]; }
    put('pf-versus', [c, n]);
  });
  // 3. frases irmãs em seguida: a lista
  for (const { list, head } of listRuns(cs)) if (list.every((c) => !used.has(c.i) && !c.want) && far(list[0].start) && beats.every((x) => x.type !== 'pf-list')) put('pf-list', list, { head });
  // 4. a chamada do fim
  const cta = [...cs].reverse().find((c) => c.cta && c.start > total * 0.6);
  if (cta && !used.has(cta.i)) put('pf-cta', [cta]);
  // 5. número
  for (const c of cs) if (!used.has(c.i) && c.num >= 0 && far(c.start)) put('pf-count', [c]);
  // 6. as frases mais fortes, cada uma na cena que combina, sem repetir a da vizinha. A pessoa DENTRO da arte é
  //    exceção (1 a cada ~30 s): nas referências ela fica limpa na tela, e o que muda é o que entra em volta.
  const artMax = person && total >= 10 ? Math.max(1, Math.round(total / 30)) : 0;
  const slamMax = Math.max(1, Math.floor(total / (stage && !person ? 9 : 11)));
  const count = (k) => beats.filter((x) => x.type === k).length;
  const kindFor = (c) => {
    const len = c.end - c.start;
    const near = (types, s) => beats.some((x) => types.includes(x.type) && Math.abs(x.start - c.start) < s);
    const before = beats.filter((x) => x.start < c.start).sort((a, b) => b.start - a.start)[0];
    const after = beats.filter((x) => x.start > c.start).sort((a, b) => a.start - b.start)[0];
    // telas cheias coladas, ou mais de 40% do vídeo coberto: a pessoa precisa respirar entre elas
    const crowd = [before, after].filter((x) => x && FULL.has(x.type) && Math.max(x.start - c.end, c.start - x.end) < 1.2).length
      + (beats.filter((x) => FULL.has(x.type)).reduce((a, x) => a + x.end - x.start, 0) + len > total * 0.4 ? 1.5 : 0);
    const opts = [];
    const add = (k, v, ok = true) => { if (ok && k !== before?.type && k !== after?.type) opts.push([k, v - 1.1 * count(k) - (FULL.has(k) ? 1.3 * crowd : 0)]); };
    const late = c.start > 2.6;
    add('pf-photo', 6, Boolean(c.photo) && len >= 0.9);
    add('pf-object', 4.6, Boolean(c.object) && late);
    add('pf-art', 4.2, count('pf-art') < artMax && late && c.power >= 2 && len >= 0.8);
    add('pf-slam', 3.6, count('pf-slam') < slamMax && late && c.power >= 2.6 && c.ws.length >= 2 && c.ws.length <= 6 && len >= 0.9 && len <= 2.6 && !near(['pf-slam'], 9));
    add('pf-box', 3.4, late && c.ws.length >= 2 && c.ws.length <= 5 && len >= 0.7 && len <= 2.6 && !near(['pf-box'], 10));
    add('pf-ring', 3.1, person && late && !near(['pf-ring'], 14) && /\b(voce|quem|eu|ele|ela|lider|olh\w+|rosto|gente|you|who)\b/.test(fold(c.text)));
    add('pf-behind', 2.8, person && !near(['pf-behind'], 7));
    add('pf-stack', 2);
    return opts.sort((a, b) => b[1] - a[1])[0]?.[0] || 'pf-stack';
  };
  for (const c of [...cs].sort((a, b) => b.power - a.power)) {
    if (used.has(c.i) || c.want === 'none' || c.power < 1.2 || !far(c.start)) continue;
    const kind = c.want && !['pf-versus', 'pf-list'].includes(c.want) && (person || !['pf-behind', 'pf-art', 'pf-ring'].includes(c.want)) && !(c.want === 'pf-object' && !c.object) && !(c.want === 'pf-photo' && !c.photo) ? c.want : kindFor(c);
    if (!put(kind, [c]) && kind !== 'pf-stack') put('pf-stack', [c]);
  }
  beats.sort((a, b) => a.start - b.start);

  // ── a câmera: um plano por frase ──
  const F = face && face.h > 0.03 ? { x: clamp(face.x, 0.2, 0.8), y: clamp(face.y, 0.15, 0.7), h: face.h } : { x: 0.5, y: 0.38, h: 0.26 };
  const top = clamp(0.56 / F.h, 1.1, 1.42); // rosto já grande: aproxima menos
  const LEVELS = [1, 0.62, 0.28, 0.85, 0.12, 0.5].map((q) => r3(1 + (top - 1) * q));
  const shots = [];
  let lv = 0;
  cs.forEach((c, i) => {
    const prev = shots[shots.length - 1];
    if (prev && c.start - prev.start < 1.15) return; // frase colada: o plano segura
    const s = i === 0 ? LEVELS[2] : LEVELS[lv++ % LEVELS.length];
    shots.push({ start: i === 0 ? 0 : r3(c.start - 0.03), scale: s });
  });
  // trecho comprido numa frase só: um plano novo no meio (na palavra mais próxima)
  const all = wordsOf(segments);
  for (let k = 0; k < shots.length; k++) {
    const b = shots[k + 1]?.start ?? total;
    if (b - shots[k].start <= 3.4) continue;
    const w = all.filter((x) => x.start > shots[k].start + 1.3 && x.start < b - 1.1).sort((p, q) => Math.abs(p.start - (shots[k].start + b) / 2) - Math.abs(q.start - (shots[k].start + b) / 2))[0];
    if (w) shots.splice(k + 1, 0, { start: r3(w.start - 0.03), scale: shots[k].scale > 1 + (top - 1) * 0.45 ? LEVELS[4] : LEVELS[0] });
  }
  const covered = (t) => beats.some((b) => FULL.has(b.type) && b.type !== 'pf-art' && t >= b.start && t <= b.end);
  const at = (t, s, x = {}) => {
    const m = (s - 1) / 2;
    return { t: r3(Math.max(0, t)), scale: r3(s), x: r3(clamp((0.5 - F.x) * (s - 1), -m, m)), y: r3(clamp((0.5 - F.y) * (s - 1), -m, m)), rot: 0, ...x };
  };
  const keys = [];
  shots.forEach((sh, k) => {
    const end = shots[k + 1]?.start ?? total;
    const hit = beats.find((b) => b.start >= sh.start - 0.2 && b.start < end - 0.4 && !covered(b.start));
    const w = hit && hit.clauses[0].ws[hit.clauses[0].key];
    if (k === 0) keys.push(at(0, sh.scale + 0.2, { eo: false }), at(0.42, sh.scale, { ei: true })); // o gancho abre com a câmera recuando
    else keys.push(at(sh.start, sh.scale));
    const from = keys[keys.length - 1].t;
    // toque na palavra forte: chega em 0,1 s e assenta
    if (w && w.start > from + 0.12 && w.start < end - 0.55) keys.push(at(w.start - 0.02, sh.scale + 0.012), at(w.start + 0.1, sh.scale + 0.075, { ei: true }), at(w.start + 0.36, sh.scale + 0.045, { ei: true }));
    if (end - keys[keys.length - 1].t > 0.12) keys.push(at(end - 0.034, sh.scale + (w ? 0.06 : 0.04), { hold: true })); // nunca para: aproxima devagar
  });

  // ── o texto de cada batida ──
  const scaleAt = (t) => shots.reduce((s, x) => (x.start <= t + 0.05 ? x.scale : s), 1);
  const scenes = beats.map((b) => {
    const c = b.clauses[0];
    const k = c.ws[c.key];
    const s = scaleAt(b.start);
    const faceTop = F.y - F.h * 0.72 * s; // topo da cabeça, com o plano daquele instante
    let words = c.ws.map((w) => T(w, c));
    const data = { text: c.text, keyword: show(k.word), look, headTop: r3(clamp(faceTop, 0.02, 0.6)), chin: r3(clamp(F.y + F.h * 0.62 * s, 0.3, 0.9)) };
    if (b.type === 'pf-behind' || b.type === 'pf-art' || b.type === 'pf-photo') {
      const near = [c.ws[c.key - 1], c.ws[c.key + 1]].filter(Boolean).find((w) => !WEAK.has(bare(w.word)) && show(w.word).length + show(k.word).length <= 9);
      const big = near ? [near, k].sort((p, q) => p.start - q.start) : [k];
      data.big = big.map((w) => show(w.word)).join(' ');
      data.bigAt = r3(Math.max(b.start + 0.02, b === beats[0] && c.i === 0 ? Math.min(big[0].start, b.start + 0.1) : big[0].start - 0.04));
      const i0 = c.ws.indexOf(big[0]);
      const after = c.ws.slice(c.ws.indexOf(big[big.length - 1]) + 1);
      while (after.length && WEAK.has(bare(after[after.length - 1].word))) after.pop();
      words = [...c.ws.slice(Math.max(0, i0 - 4), i0).map((w) => ({ ...T(w, c), pre: true })), ...after.map((w) => T(w, null))];
      if (b.type === 'pf-photo') data.image = c.photo;
      else data.fit = fitOf(data.headTop, b.type === 'pf-art' ? look : null);
      if (b.type === 'pf-art') data.cx = r3(F.x);
      if (b.type === 'pf-behind') data.plain = true; // a pessoa como está no vídeo, só com a palavra atrás dela
    } else if (b.type === 'pf-list') {
      data.items = b.clauses.map((x) => ({ w: itemOf(x, b.head).slice(0, 40), t: r3(Math.max(0, x.start - 0.04)) }));
      if (b.head) data.title = show(c.ws[0].word);
      words = data.items.map((x) => ({ w: x.w, t: x.t, s: 1 }));
    } else if (b.type === 'pf-ring') {
      words = (c.ws.length > 6 ? piece(c, 6) : c.ws).map((w) => T(w, c));
      data.cx = r3(F.x);
    } else if (b.type === 'pf-stack' || b.type === 'pf-count') {
      const list = c.ws.length > 6 ? piece(c, 6) : c.ws;
      words = list.map((w) => T(w, c));
      if (b.type === 'pf-count') { const raw = show(c.ws[c.num].word); data.num = raw; data.numAt = r3(c.ws[c.num].start); data.keyword = raw; }
    } else if (b.type === 'pf-versus') {
      const [x, y] = b.clauses;
      data.no = x.ws.map((w, q) => ({ ...T(w, x), s: q === x.ws.length - 1 ? 2 : T(w, null).s }));
      data.strike = r3(x.end + 0.02);
      data.yes = y.ws.map((w) => T(w, y));
      data.yesKey = show(y.ws[y.key].word);
      data.noKey = show(x.ws[x.ws.length - 1].word);
      words = [...data.no, ...data.yes];
    } else if (b.type === 'pf-cta') {
      const [label, done] = ctaLabel(c.text);
      Object.assign(data, { label, done, tap: r3(Math.min(b.end - 0.6, b.start + 1)) });
    }
    data.index = beats.indexOf(b);
    if ((b.type === 'pf-slam' || b.type === 'pf-object') && c.object) data.element = c.object;
    // o que já foi dito antes da cena abrir entra junto, em cascata rápida; "o rei": o artigo vai na linha da palavra
    let q = 0;
    if (b.type !== 'pf-versus' && b.type !== 'pf-list') words = words.map((w) => (w.t < b.start + 0.02 || (b === beats[0] && (w.pre || (FULL.has(b.type) && !b.type.endsWith('photo') && words.indexOf(w) <= words.findIndex((x) => x.s === 2)))) ? { ...w, t: r3(b.start + 0.05 * q++) } : w));
    words = words.map((w, k2) => (w.s === 0 && w.w.length <= 2 && words[k2 + 1]?.s === 1 && !(words[k2 - 1]?.s === 0) ? { ...w, s: 1 } : w));
    if (data.no) { data.no = words.slice(0, data.no.length); data.yes = words.slice(data.no.length); }
    return { start: b.start, end: b.end, style: 'performance', over: true, ...(SOFT.has(b.type) ? { soft: true } : {}), beats: [{ type: b.type, start: b.start, end: b.end, words, data }] };
  });

  // ── o som: um por entrada, discreto, com o peso no momento certo ──
  const has = (id) => !available || available.has(id);
  const sfx = [];
  const snd = (t, ids, volume, why) => { const type = ids.find(has); if (type && t >= 0 && t < total - 0.05 && !sfx.some((x) => Math.abs(x.t - t) < 0.28)) sfx.push({ t: r3(t), type, volume, why }); };
  beats.forEach((b, i) => {
    const sc = scenes[i].beats[0];
    if (b.type === 'pf-slam') { snd(sc.words[0].t, ['pr-hit', 'thud'], 0.9, 'frase forte'); snd(sc.words[sc.words.length - 1].t, ['pr-hit', 'thud'], 1, 'última palavra'); }
    else if (b.type === 'pf-versus') { snd(b.start, ['pr-air', 'whoosh'], 0.6, 'comparação'); snd(sc.data.strike, ['slice', 'swoosh', 'pr-air'], 0.7, 'risco'); snd(sc.data.yes[sc.data.yes.length - 1].t, ['pr-hit', 'thud'], 0.95, 'virada'); }
    else if (b.type === 'pf-list') sc.data.items.forEach((x) => snd(x.t, ['pr-key', 'click'], 0.7, 'item da lista'));
    else if (b.type === 'pf-box') { snd(b.start, ['pr-air', 'whoosh'], 0.5, 'caixa'); snd(sc.words[sc.words.length - 1].t, ['pr-key', 'click'], 0.8, 'caixa fecha'); }
    else if (b.type === 'pf-object') { snd(b.start + 0.04, ['pr-air', 'whoosh'], 0.6, 'objeto'); snd(b.start + 0.3, ['pr-hit', 'thud'], 0.6, 'objeto'); }
    else if (b.type === 'pf-ring') snd(b.start + 0.05, ['pr-air', 'swoosh'], 0.5, 'anel');
    else if (b.type === 'pf-photo') { snd(Math.max(0, b.start - 0.05), ['pr-air', 'whoosh'], 0.7, 'imagem'); snd(sc.data.bigAt + 0.1, ['pr-hit', 'thud'], 0.6, 'palavra'); }
    else if (b.type === 'pf-behind' || b.type === 'pf-art') { snd(Math.max(0, sc.data.bigAt - 0.06), ['pr-air', 'whoosh'], 0.7, 'palavra gigante'); snd(sc.data.bigAt + 0.24, ['pr-hit', 'thud'], 0.6, 'palavra gigante'); }
    else if (b.type === 'pf-count') snd(sc.data.numAt, ['pr-shine', 'bling', 'pr-hit'], 0.6, 'número');
    else if (b.type === 'pf-cta') { snd(b.start + 0.1, ['pr-air', 'whoosh'], 0.45, 'chamada'); snd(sc.data.tap, ['pr-key', 'click'], 0.9, 'toque no botão'); }
    else snd(b.clauses[0].ws[b.clauses[0].key].start, ['pr-key', 'click'], 0.55, 'palavra');
  });
  shots.slice(1).forEach((s, k) => { if (k % 3 === 1) snd(s.start, ['pr-air', 'swoosh'], 0.35, 'troca de plano'); });
  sfx.sort((a, b) => a.t - b.t);

  // borrão curto só nas viradas de tela cheia (entra e sai da frase forte)
  // e as bordas escurecidas no vídeo inteiro: o texto e o rosto saltam
  const fx = [{ start: 0, end: r3(total), effect: 'softvignette' }, ...beats.filter((b) => FULL.has(b.type) && b.type !== 'pf-art').map((b) => ({ start: r3(Math.max(0, b.start - 0.1)), end: r3(b.start + 0.02), effect: 'motionblur' }))];
  // o maior trecho sem nada novo
  const news = [0, ...shots.map((s) => s.start), ...scenes.flatMap((s) => [s.start, s.end]), total].sort((a, b) => a - b);
  const maxStill = news.slice(1).reduce((m, t, i) => Math.max(m, t - news[i]), 0);
  return {
    scenes, keys, fx, sfx, shots, hits: beats.filter((b) => b.type !== 'pf-stack').map((b) => b.start),
    report: { beats: beats.length, shots: shots.length, maxStill: +maxStill.toFixed(2), per10: +(((beats.length + shots.length) / total) * 10).toFixed(1), kinds: beats.map((b) => b.type) },
  };
}

/** A cena com todos os tempos levados por `fn` (corte, arrasto na timeline). Puro. */
export function mapPerformance(scene, fn) {
  const at = (v) => (Number.isFinite(Number(v)) ? r3(fn(Number(v))) : v);
  const ws = (l) => (l || []).map((w) => ({ ...w, t: at(w.t) }));
  return { ...scene, start: at(scene.start), end: at(scene.end), beats: (scene.beats || []).map((b) => {
    const d = { ...(b.data || {}) };
    for (const k of ['bigAt', 'strike', 'numAt', 'tap']) if (k in d) d[k] = at(d[k]);
    for (const k of ['no', 'yes', 'items']) if (d[k]) d[k] = ws(d[k]);
    return { ...b, start: at(b.start), end: at(b.end), words: ws(b.words), data: d };
  }) };
}

/** A batida como chega do navegador, conferida: só o que o desenho usa. Puro. */
export function cleanPerformanceData(d, looks) {
  const str = (v, n) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').slice(0, n);
  const num = (v, a, b) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? clamp(Number(v), a, b) : null);
  const out = {};
  if (Object.hasOwn(looks, d?.look)) out.look = d.look;
  for (const [k, n] of [['text', 160], ['keyword', 60], ['big', 40], ['num', 24], ['label', 24], ['done', 24], ['title', 24]]) if (d?.[k]) out[k] = str(d[k], n);
  for (const k of ['bigAt', 'strike', 'numAt', 'tap']) { const v = num(d?.[k], 0, 1e5); if (v !== null) out[k] = v; }
  for (const k of ['headTop', 'chin', 'fit', 'cx']) { const v = num(d?.[k], 0, 1); if (v !== null) out[k] = v; }
  if (/^[a-z0-9-]+(\/[a-z0-9-]+)?$/.test(d?.element || '')) out.element = d.element;
  if (/^biblia\/[a-z0-9-]+$/.test(d?.image || '')) out.image = d.image;
  if (d?.plain === true) out.plain = true;
  if (Array.isArray(d?.items)) out.items = d.items.slice(0, 5).map((w) => cleanWord(w));
  const i = num(d?.index, 0, 999); if (i !== null) out.index = i;
  for (const k of ['no', 'yes']) if (Array.isArray(d?.[k])) out[k] = d[k].slice(0, 10).map((w) => cleanWord(w));
  return out;
}
export const cleanWord = (w) => ({ w: String(w?.w ?? '').replace(/[\u0000-\u001f<>]/g, ' ').slice(0, 40), t: clamp(Number(w?.t) || 0, 0, 1e5), s: [0, 1, 2].includes(w?.s) ? w.s : 0, ...(w?.pre === true ? { pre: true } : {}) });

/** O visual que combina com a fala: fé e história → cinema; conselho → dourado; tecnologia → neon; o resto → impacto. */
export function lookFor(segments) {
  const t = fold((segments || []).flatMap((s) => s.words || []).filter((w) => !w.removed).map((w) => w.word).join(' '));
  const n = (re) => (t.match(re) || []).length;
  const score = {
    cinema: n(/\b(deus|jesus|biblia|rei|davi|guerra|morte|medo|historia|segredo|mat(ar|ou)|traic\w*|inimigo|caverna|soldado\w*)\b/g),
    dourado: n(/\b(disciplina|proposito|sonho\w*|familia|gratidao|vida|coragem|respeito|lider\w*|carater|exemplo)\b/g),
    neon: n(/\b(ia|inteligencia|tecnolog\w*|digital|app\w*|algoritmo\w*|dados|site\w*|automac\w*)\b/g) * 1.3,
    impacto: 1 + n(/\b(vend\w*|client\w*|dinheiro|empresa\w*|negocio\w*|lucro\w*|marketing|reais|faturou|faturei)\b/g) * 1.2,
  };
  return Object.entries(score).sort((a, b) => b[1] - a[1])[0][0];
}

/** Os visuais do motion que usam esta direção. */
export const isPerformance = (theme) => theme === 'premium-total' || theme === 'criador' || Object.hasOwn(STAGE_OF, theme || '');
/** O visual escolhido: o do tema, o da pessoa ou o que combina com a fala. */
export const performanceLookOf = (theme, choice, segments) => (Object.hasOwn(STAGE_OF, theme || '') ? STAGE_OF[theme] : theme === 'criador' ? 'criador' : choice && choice !== 'auto' ? choice : lookFor(segments));
/** O rosto no quadro FINAL: o vídeo deitado que vira em pé é cortado no rosto (a altura não muda); outra mudança, não dá para saber. */
export function faceInFrame(face, srcAr, outAr) {
  if (!(face?.h > 0.03) || !(srcAr > 0) || !(outAr > 0)) return null;
  if (Math.abs(srcAr / outAr - 1) < 0.02) return face;
  return srcAr > outAr ? { x: 0.5, y: face.y, h: face.h } : null;
}
/** A legenda das referências (pequena, limpa, embaixo, uma linha), onde a pessoa não escolheu outra. */
export function performanceCaption(o = {}, theme = '') {
  if (o.captionTemplate && o.captionTemplate !== 'clean') return {};
  if (theme === 'reel') return { captionTemplate: 'reel' }; // a palavra dourada na legenda é parte do Reel editado
  const free = (k, d) => o[k] === undefined || o[k] === null || o[k] === '' || o[k] === d;
  return {
    ...(free('captionFont', 'auto') ? { captionFont: 'inter' } : {}),
    ...(free('captionPosition', 'auto') ? { captionPosition: 'bottom' } : {}),
    ...(free('captionScale', 1) ? { captionScale: 0.62 } : {}),
    ...(free('captionLines', 2) ? { captionLines: 1 } : {}),
    ...(free('captionMaxChars', 0) ? { captionMaxChars: 19 } : {}),
  };
}

/** Nomes na tela dos tipos de batida. */
export const PERFORMANCE_BEAT_LABELS = { 'pf-behind': 'Palavra atrás da cabeça', 'pf-stack': 'Texto embaixo', 'pf-slam': 'Tela cheia', 'pf-versus': 'Isto × aquilo (separe com /)', 'pf-count': 'Número contando', 'pf-cta': 'Botão de chamada', 'pf-art': 'Pessoa dentro da arte', 'pf-photo': 'Imagem da cena com título', 'pf-object': 'Objeto no círculo', 'pf-box': 'Caixa de seleção', 'pf-list': 'Lista (separe com /)', 'pf-ring': 'Anel no rosto' };
/** A batida com outro texto, outra palavra forte ou outro tipo: os tempos seguem os das palavras de antes. Puro. */
export function editPerformance(b, { type = b.type, text, keyword, look = b.data.look } = {}) {
  const old = ['pf-behind', 'pf-art', 'pf-photo'].includes(b.type) ? [...(b.words || []).filter((w) => w.pre), { w: b.data.big, t: b.data.bigAt }, ...(b.words || []).filter((w) => !w.pre)] : (b.words || []);
  const now = b.type === 'pf-list' ? (b.data.items || []).map((x) => x.w).join(' / ') : b.type === 'pf-versus' ? `${(b.data.no || []).map((w) => w.w).join(' ')} / ${(b.data.yes || []).map((w) => w.w).join(' ')}` : old.map((w) => w.w).join(' ');
  const raw = String(text ?? now).trim();
  const sides = raw.split('/').map((x) => x.split(/\s+/).filter(Boolean));
  const parts = sides.flat().slice(0, 12);
  if (!parts.length) return b;
  let kind = type;
  if (kind === 'pf-object' && !b.data.element) kind = 'pf-slam';
  if (kind === 'pf-photo' && !b.data.image) kind = 'pf-behind';
  if (kind === 'pf-list' && sides.filter((x) => x.length).length < 2) kind = 'pf-stack';
  if (kind === 'pf-versus' && !(sides.length > 1 && sides[0].length && sides[1].length)) kind = 'pf-stack';
  const num = parts.findIndex((p) => /\d/.test(p));
  if (kind === 'pf-count' && num < 0) kind = 'pf-stack';
  const at = (i) => r3(parts.length === old.length ? old[i].t : old.length ? old[Math.min(old.length - 1, Math.floor((i * old.length) / parts.length))].t + 0.04 * i : b.start + 0.1 * i);
  const same = (x) => bare(x) === bare(keyword ?? b.data.keyword);
  let key = parts.findIndex(same);
  if (key < 0) key = parts.map((p, i) => [WEAK.has(bare(p)) ? -1 : bare(p).length, i]).sort((x, y) => y[0] - x[0])[0][1];
  const words = parts.map((w, i) => ({ w, t: at(i), s: i === key ? 2 : WEAK.has(bare(w)) ? 0 : 1 }));
  const data = { look, ...(b.data.element ? { element: b.data.element } : {}), ...(b.data.image ? { image: b.data.image } : {}), index: b.data.index, headTop: b.data.headTop ?? 0.2, chin: b.data.chin ?? 0.62, text: raw, keyword: parts[key] };
  if (b.data.cx !== undefined) data.cx = b.data.cx;
  if (kind === 'pf-list') {
    let q = 0;
    data.items = sides.filter((x) => x.length).slice(0, 4).map((x) => { const it = { w: x.join(' ').slice(0, 40), t: words[Math.min(q, words.length - 1)].t }; q += x.length; return it; });
    if (b.data.title) data.title = b.data.title;
    return { ...b, type: kind, data, words: data.items.map((x) => ({ ...x, s: 1 })) };
  }
  if (kind === 'pf-behind' || kind === 'pf-art' || kind === 'pf-photo') {
    Object.assign(data, { big: parts[key], bigAt: words[key].t, ...(kind === 'pf-photo' ? {} : { fit: fitOf(data.headTop, kind === 'pf-art' ? look : null) }), ...(kind === 'pf-behind' ? { plain: true } : {}) });
    return { ...b, type: kind, data, words: words.map((w, i) => (i < key ? { ...w, pre: true } : w)).filter((_, i) => i !== key) };
  }
  if (kind === 'pf-versus') {
    const n = sides[0].length;
    data.no = words.slice(0, n).map((w, i) => ({ ...w, s: i === n - 1 ? 2 : Math.min(1, w.s) }));
    let yes = words.slice(n);
    if (!yes.some((w) => w.s === 2)) yes = yes.map((w, i) => (i === yes.length - 1 ? { ...w, s: 2 } : w));
    data.yes = yes;
    data.strike = r3(Math.min(yes[0].t - 0.05, data.no[n - 1].t + 0.35));
    return { ...b, type: kind, data, words: [...data.no, ...data.yes] };
  }
  if (kind === 'pf-count') Object.assign(data, { num: parts[num], numAt: words[num].t, keyword: parts[num] });
  if (kind === 'pf-cta') { const [label, done] = ctaLabel(raw); Object.assign(data, { label, done, tap: r3(Math.max(b.start + 0.5, Math.min(b.end - 0.6, b.start + 1))) }); }
  return { ...b, type: kind, data, words };
}
