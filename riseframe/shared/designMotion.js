// Estilo "Motion Design": as regras de direção de um motion designer de anúncios de produto
// (pacote "Motion Design" enviado pelo dono), aplicadas sobre o vídeo da pessoa:
// - Toda troca de cena é uma TRANSFORMAÇÃO: um disco no centro dá uma antecipação (encolhe ~8%),
//   cresce até cobrir o quadro na cor da marca e a cena seguinte entra por baixo dele (93% → 100%).
//   Nada de fusão cruzada.
// - Câmera contínua que nunca volta: cada cena é um empurrão lento para dentro, rápido no começo e
//   devagar por mais tempo (ease-out exponencial); o zoom nunca recua na tela (só por baixo do
//   disco, escondido). Sempre algo se movendo, e o rosto fica no lugar.
// - O que importa no centro (cruz invisível): textos centralizados, linhas curtas, em caixa de
//   frase e com ponto final; cada palavra sobe do desfocado ao nítido (sem pulo nem escala).
// - Final: chamada para ação centralizada, sem a câmera derivar no último plano.
// - Som (as regras do pacote): whoosh só onde há movimento (o empurrão da câmera), batida suave
//   na transformação, um clique tonal em cada texto que sobe de tom (0,9 → 1,3) e muda de
//   volume (nunca o mesmo som igual), subida terminando no momento final + batida grave.
// Tudo vira camadas normais do editor (textos, formas, quadros-chave do vídeo, efeitos e sons) —
// editável e igual na prévia e no render. Puro.
import { phraseChunks } from './kinetic.js';

export const DESIGN_LOOK = { text: '#FFFFFF', accent: '#B9A6FF', flood: '#0D0B14', cta: '#FFFFFF', ctaText: '#0D0B14' };
const CTA = /(?<!\p{L})(link|bio|coment\w*|segu\w*|inscrev\w*|site|cliqu\w*|clica|baix\w*|whats\w*|direct|dm|compartilh\w*|salv\w*|acess\w*|garant\w*)(?!\p{L})/iu;
const STRONG = /\d|(?<!\p{L})(nunca|sempre|segredo|erro|dinheiro|resultado|melhor|pior|r[aá]pido|simples|f[aá]cil|gr[aá]tis|novo|agora|hoje)(?!\p{L})/iu;

const r3 = (v) => +Number(v).toFixed(3);
const r4 = (v) => +Number(v).toFixed(4);
const clampN = (v, a, b) => Math.max(a, Math.min(b, v));
const clean = (w) => String(w?.word ?? w ?? '').trim();

/** Caixa de frase: só a 1ª letra maiúscula (siglas curtas ficam), termina em ponto. Puro. */
export function sentenceCase(text) {
  const ws = String(text || '').replace(/\s+/g, ' ').trim().replace(/[,;:–—-]+$/u, '').split(' ').filter(Boolean);
  if (!ws.length) return '';
  const caps = ws.filter((x) => /\p{Lu}/u.test(x) && x === x.toUpperCase()).length;
  const out = ws.map((w, i) => {
    // sigla (CRM, SEO, PDF): 2–4 letras sem acento, numa frase que não está toda em maiúsculas
    const acro = /^[A-Z0-9]{2,4}$/.test(w) && /[A-Z]/.test(w) && caps * 2 < ws.length;
    const low = acro ? w : w.toLowerCase();
    return i === 0 ? low.charAt(0).toUpperCase() + low.slice(1) : low;
  }).join(' ');
  return /[.!?…]$/u.test(out) ? out : `${out}.`;
}

/** Quebra em até 2 linhas curtas (equilibradas). Puro. */
export function shortLines(text, max = 22) {
  const t = String(text || '').trim();
  if (t.length <= max) return [t];
  const ws = t.split(' ');
  let best = [t];
  let bestCost = Infinity;
  for (let k = 1; k < ws.length; k++) {
    const a = ws.slice(0, k).join(' ');
    const b = ws.slice(k).join(' ');
    const cost = Math.max(a.length, b.length) * 2 + Math.abs(a.length - b.length);
    if (cost < bestCost) { bestCost = cost; best = [a, b]; }
  }
  return best;
}

/**
 * Curva do empurrão de câmera de uma cena: escala em `q` (0–1 do tempo da cena), rápida no
 * começo e devagar por mais tempo, sempre crescendo. Puro.
 */
export function pushAt(q, from = 1, to = 1.09) {
  const e = (1 - Math.exp(-4.2 * clampN(q, 0, 1))) / (1 - Math.exp(-4.2));
  return from + (to - from) * e;
}

/**
 * Plano do estilo Motion Design.
 * @param {object} p
 * @param {Array} p.segments frases com palavras (tempo do vídeo)
 * @param {number} p.dur duração
 * @param {{x:number,y:number}|null} [p.face] rosto (0–1): fica no lugar nos empurrões
 * @returns {{scenes, layers, elements, sfx, keys, fx, hits, morphs}}
 */
export function designPlan({ segments, dur, aspect = 9 / 16, face = null, amount = 'chave', existing = [], available = null, look = DESIGN_LOOK } = {}) {
  const total = Number(dur) || 0;
  const L = { ...DESIGN_LOOK, ...(look || {}) };
  const has = (id) => !available || available.has(id);
  const pick = (ids) => ids.find(has) || null;
  const busy = (existing || []).filter((l) => Number.isFinite(Number(l.start)));
  const chunks = phraseChunks(segments, 6).filter((c) => c.length >= 2);
  // momentos de texto: os mais fortes, espaçados (~1 a cada 5 s; "muitos" = quase todos)
  const scored = chunks.map((c, i) => {
    const text = c.map(clean).join(' ');
    const s = c[0].start;
    const e = c[c.length - 1].end;
    const score = (STRONG.test(text) ? 3 : 0) + (c.length >= 3 && c.length <= 6 ? 1 : 0) + (i === 0 ? 2 : 0) + (CTA.test(text) && e > total - 6 ? 4 : 0);
    return { c, i, text, s, e, score };
  }).filter((x) => !busy.some((l) => x.s < Number(l.end) && x.e > Number(l.start)));
  const gap = amount === 'muitos' ? 0.6 : 3.2;
  const limit = amount === 'muitos' ? 999 : Math.max(1, Math.round((total || 30) / 5));
  const chosen = [];
  for (const x of [...scored].sort((a, b) => b.score - a.score || a.s - b.s)) {
    if (chosen.length >= limit) break;
    if (chosen.some((p) => x.s < p.e + gap && x.e > p.s - gap)) continue;
    chosen.push(x);
  }
  chosen.sort((a, b) => a.s - b.s);
  // chamada final: a última frase com CTA perto do fim vira o cartão final
  const ctaIdx = chosen.findIndex((x) => CTA.test(x.text) && x.e > total - 6);
  const payoff = chosen.reduce((best, x, k) => (k !== ctaIdx && (!best || x.score > best.score) ? x : best), null);

  const layers = [];
  const sfx = [];
  const fx = [];
  const hits = [];
  const morphs = [];
  const snd = (t, type, volume, why, pitch = 1) => { if (type && has(type)) sfx.push({ t: r3(Math.max(0, t)), type, volume: r3(volume), why, ...(pitch !== 1 ? { pitch: r3(pitch) } : {}) }); };
  const click = pick(['mi-pop', 'cn-pop', 'pop']);
  const air = pick(['pr-air', 'mi-air', 'whoosh']);
  const soft = pick(['pr-hit', 'thud']);
  const rise = pick(['pr-rise', 'riser']);

  // transformações: antes dos momentos fortes, com pelo menos ~7 s entre elas (e não no 1º s)
  const morphEvery = amount === 'muitos' ? 5 : 7;
  for (const x of chosen) {
    const t = r3(x.s - 0.05);
    if (t < 1.2 || t > total - 1.5) continue;
    if (morphs.length && t - morphs[morphs.length - 1] < morphEvery) continue;
    if (x.score < 2 && x !== payoff) continue;
    morphs.push(t);
  }
  // disco: aparece pequeno no centro, antecipa, cresce cobrindo o quadro e some revelando a cena
  const cover = Math.sqrt(1 + aspect * aspect) * 1.04; // diâmetro que cobre o quadro (fração da altura)
  const fxOf = { x: clampN(face?.x ?? 0.5, 0.2, 0.8), y: clampN(face?.y ?? 0.42, 0.2, 0.6) };
  for (const tm of morphs) {
    const a = r3(tm - 0.62); // começa antes: o disco cobre o quadro em tm
    layers.push({
      kind: 'shape', shape: 'ellipse', x: 0.5, y: 0.5, w: r4(cover / aspect), h: r4(cover), color: L.flood, opacity: 1,
      start: a, end: r3(tm + 0.34), animIn: 'fade', animInDur: 0.08, animOut: 'fade', animOutDur: 0.3, design: 'morph',
      kf: { scale: [
        { t: 0, v: 0.06, eo: true }, { t: 0.16, v: 0.055, ei: true, eo: true }, // antecipação (~8%)
        { t: 0.62, v: 1, ei: true }, // cresce e cobre (tm)
      ] },
    });
    fx.push({ start: r3(tm - 0.2), end: r3(tm + 0.05), effect: 'motionblur' });
    snd(tm, soft, 0.55, 'transformação (batida suave)');
    hits.push(tm);
  }

  // câmera: um empurrão contínuo por cena (entre as transformações), sempre para dentro
  const endCard = ctaIdx >= 0 ? chosen[ctaIdx] : null;
  const camEnd = endCard ? r3(Math.max(0.5, endCard.s - 0.1)) : total;
  const cuts = [0, ...morphs, camEnd].filter((t, i, a) => i === 0 || t > a[i - 1] + 0.3);
  const keys = [];
  const off = (Z) => ({ x: r4((fxOf.x - 0.5) * (1 - Z)), y: r4((fxOf.y - 0.5) * (1 - Z)), rot: 0 });
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = cuts[i];
    const b = cuts[i + 1];
    const span = b - a;
    if (span <= 0.2) continue;
    // a cena seguinte entra a 93% do fim da anterior; aqui: começa em 1,0 e vai a ~1,1
    const to = clampN(1 + Math.min(0.12, 0.018 * span + 0.03), 1.04, 1.12);
    const steps = [0, 0.08, 0.2, 0.4, 0.7, 1];
    steps.forEach((q, k) => {
      const t = r3(a + span * q - (k === steps.length - 1 && i + 1 < cuts.length - 1 ? 0.02 : 0));
      const Z = r4(pushAt(q, 1, to));
      // no fim de cada cena (escondido pelo disco) a câmera volta para 1,0 de uma vez (hold + salto)
      keys.push({ t, scale: Z, ...off(Z), ...(k === steps.length - 1 && i + 1 < cuts.length - 1 ? { hold: true } : {}) });
    });
    // whoosh só no movimento: o empurrão que abre o vídeo (as cenas seguintes começam na
    // transformação, que leva a batida suave — nunca um whoosh)
    if (i === 0 && span > 1.2 && air) snd(0.02, air, 0.42, 'empurrão da câmera (movimento)');
  }
  // cartão final: câmera parada (sem derivar), tudo no centro
  if (endCard && keys.length) {
    const last = keys[keys.length - 1];
    keys.push({ t: r3(Math.min(total, camEnd + 0.01)), scale: last.scale, x: last.x, y: last.y, rot: 0, hold: true });
  }

  // textos: centralizados, linhas curtas, caixa de frase, palavra a palavra do desfoque ao nítido
  let n = 0;
  chosen.forEach((x, k) => {
    if (k === ctaIdx) return;
    const text = sentenceCase(x.text);
    if (!text) return;
    const lines = shortLines(text);
    const len = Math.max(...lines.map((l) => l.length));
    const size = r4(clampN((0.82 * aspect) / (Math.max(9, len) * 0.56), 0.036, x === payoff ? 0.076 : 0.064));
    const start = r3(Math.max(0, x.s - 0.04));
    const end = r3(Math.min(total, Math.max(x.e + 0.35, start + 1.1)));
    layers.push({
      text: lines.join('\n'), x: 0.5, y: 0.74, size, font: 'poppins', tracking: -30, color: x === payoff ? L.accent : L.text,
      align: 'center', box: 'none', stroke: false, start, end, animIn: 'palavras-foco', wordGap: 0.075, wordDur: 0.42,
      animOut: 'blur', animOutDur: 0.32, shadow: true, shadowColor: '#000000', shadowOpacity: 0.42, shadowDist: 0, shadowAngle: 90, shadowBlur: 0.014,
      scene: k + 1, design: 'text',
    });
    // clique tonal que sobe de tom a cada texto (0,9 → 1,3) e muda de volume
    snd(start + 0.02, click, 0.32 + (n % 3) * 0.05, 'texto entrando', 0.9 + Math.min(0.4, n * 0.08));
    n++;
  });
  // momento final: subida terminando nele + batida grave
  const finalT = endCard ? r3(endCard.s) : payoff ? r3(payoff.s) : null;
  if (finalT != null && finalT > 1.3) {
    snd(finalT, rise, 0.5, 'subida até o momento final');
    snd(finalT, soft, 0.8, 'batida grave no momento final');
    hits.push(finalT);
  }
  if (endCard) {
    const k = ctaIdx;
    const text = sentenceCase(endCard.text).replace(/\.$/u, '');
    const size = 0.03;
    const w = clampN((text.length * 0.56 * size) / aspect + 0.1, 0.4, 0.9);
    const start = r3(endCard.s);
    const end = r3(Math.min(total, Math.max(endCard.e + 0.8, total)));
    // caixa de busca no centro que digita a chamada (com o cursor)
    layers.push(
      { kind: 'shape', shape: 'rect', x: 0.5, y: 0.5, w: r4(w), h: 0.064, radius: 1, color: L.cta, opacity: 0.96, start, end, animIn: 'blur-in', animInDur: 0.4, animOut: 'fade',
        shadow: true, shadowColor: '#000000', shadowOpacity: 0.3, shadowDist: 0.004, shadowAngle: 90, shadowBlur: 0.02, scene: k + 1, design: 'cta' },
      { text: `${text}|`, x: 0.5, y: 0.5, size, font: 'poppins', tracking: -20, color: L.ctaText, align: 'center', box: 'none', stroke: false,
        start: r3(start + 0.3), end, animIn: 'typewriter', animOut: 'fade', scene: k + 1, design: 'cta' },
    );
    snd(start, click, 0.4, 'caixa da chamada', 1.2);
  }
  // sons colados demais atrapalham: no máximo um a cada 0,12 s (fica o mais forte)
  sfx.sort((a, b) => a.t - b.t || b.volume - a.volume);
  const tidy = [];
  for (const s of sfx) { const last = tidy[tidy.length - 1]; if (last && s.t - last.t < 0.12 && s.type === last.type) { if (s.volume > last.volume) tidy[tidy.length - 1] = s; continue; } tidy.push(s); }
  keys.sort((a, b) => a.t - b.t);
  const scenes = chosen.map((x, k) => ({ start: r3(x.s), end: r3(x.e), theme: 'design', scene: k + 1 }));
  return { scenes, layers, elements: [], sfx: tidy, keys, fx, hits: [...new Set(hits)].sort((a, b) => a - b), morphs };
}
