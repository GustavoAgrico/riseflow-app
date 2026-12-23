// Onde cada cena da pessoa entra (v1.155): ela sobe os vídeos de apoio e o editor casa cada cena com a
// frase que ela mostra. Recebe a semelhança frase × cena (server/src/pipeline/clipModel.js) e monta a
// faixa: cada cena uma vez, na hora da fala, sem atropelar a outra e com o rosto aparecendo no meio. Puro.

const PUNCT = /[.!?…,;:]["”']?$/;

/**
 * A fala em pedaços do tamanho de uma cena (1,6 a 6 s), cortados na pontuação e nas pausas.
 * → [{ start, end, text, near }] (`near`: a frase com a anterior, para o contexto).
 */
export function phrasesOf(segments, { min = 1.6, max = 6 } = {}) {
  const words = (segments || []).flatMap((s) => s.words || []).filter((w) => !w.removed && Number.isFinite(Number(w.start)) && Number.isFinite(Number(w.end)) && String(w.word || '').trim())
    .map((w) => ({ word: String(w.word).trim(), start: Number(w.start), end: Number(w.end) })).sort((a, b) => a.start - b.start);
  const parts = [];
  let cur = [];
  words.forEach((w, i) => {
    cur.push(w);
    const next = words[i + 1];
    const long = w.end - cur[0].start >= max - 0.6;
    if (!next || PUNCT.test(w.word) || next.start - w.end >= 0.55 || long) { parts.push(cur); cur = []; }
  });
  // pedaço curtinho junta com o seguinte ("Três mil soldados," + "um rei com inveja,")
  const out = [];
  for (const p of parts) {
    const last = out[out.length - 1];
    const closed = last && /[.!?…]["”']?$/.test(last[last.length - 1].word);
    const len = (x) => x[x.length - 1].end - x[0].start;
    if (last && (len(last) < min || (len(p) < 0.9 && !closed)) && p[p.length - 1].end - last[0].start <= max && p[0].start - last[last.length - 1].end < 1.2) last.push(...p);
    else out.push([...p]);
  }
  const txt = (p) => p.map((w) => w.word).join(' ');
  return out.map((p, i) => ({ start: p[0].start, end: p[p.length - 1].end, text: txt(p), near: `${i ? `${txt(out[i - 1])} ` : ''}${txt(p)}` }));
}

/**
 * Tira o viés: há imagem que "parece com tudo" e frase que combina com qualquer coisa. O que vale é o
 * quanto o par passa do normal da linha e da coluna.
 */
export function centered(sim) {
  const R = sim.length;
  const C = sim[0]?.length || 0;
  if (!R || !C) return [];
  const avg = (l) => l.reduce((s, x) => s + x, 0) / l.length;
  const row = sim.map(avg);
  const col = Array.from({ length: C }, (_, j) => avg(sim.map((r) => r[j])));
  const all = avg(row);
  return sim.map((r, i) => r.map((v, j) => v - row[i] - col[j] + all));
}

/** Melhor combinação do conjunto todo (húngaro, maximiza): linha → coluna ou −1. Puro. */
export function bestPairs(M) {
  const flip = M.length > (M[0]?.length || 0);
  const A = flip ? M[0].map((_, j) => M.map((r) => r[j])) : M;
  const n = A.length;
  const m = A[0]?.length || 0;
  if (!n || !m) return M.map(() => -1);
  const u = Array(n + 1).fill(0);
  const v = Array(m + 1).fill(0);
  const p = Array(m + 1).fill(0);
  const way = Array(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const low = Array(m + 1).fill(Infinity);
    const seen = Array(m + 1).fill(false);
    do {
      seen[j0] = true;
      let d = Infinity;
      let j1 = 0;
      for (let j = 1; j <= m; j++) {
        if (seen[j]) continue;
        const c = -A[p[j0] - 1][j - 1] - u[p[j0]] - v[j];
        if (c < low[j]) { low[j] = c; way[j] = j0; }
        if (low[j] < d) { d = low[j]; j1 = j; }
      }
      for (let j = 0; j <= m; j++) { if (seen[j]) { u[p[j]] += d; v[j] -= d; } else low[j] -= d; }
      j0 = j1;
    } while (p[j0]);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const r = Array(n).fill(-1);
  for (let j = 1; j <= m; j++) if (p[j]) r[p[j] - 1] = j - 1;
  if (!flip) return r;
  const out = M.map(() => -1);
  r.forEach((row, col) => { if (row >= 0) out[row] = col; });
  return out;
}

/**
 * Melhor colocação que respeita a ordem `cols` das cenas (cada uma depois da anterior). Quem sobra
 * (momento ou cena) fica de fora. → { score, rows: momento → cena ou −1 }. Puro.
 */
function inOrder(M, cols) {
  const R = M.length;
  const few = cols.length <= R;
  const n = few ? cols.length : R;
  const m = few ? R : cols.length;
  const val = (i, j) => (few ? M[j][cols[i]] : M[i][cols[j]]);
  const T = [Array(m + 1).fill(0)];
  for (let i = 0; i < n; i++) {
    const cur = Array(m + 1).fill(-Infinity);
    for (let j = i; j < m; j++) cur[j + 1] = Math.max(cur[j], T[i][j] + val(i, j));
    T.push(cur);
  }
  const rows = Array(R).fill(-1);
  for (let i = n, j = m; i > 0; j--) {
    if (T[i][j] === T[i][j - 1]) continue;
    if (few) rows[j - 1] = cols[i - 1]; else rows[i - 1] = cols[j - 1];
    i--;
  }
  return { score: T[n][m], rows };
}

/**
 * As cenas vieram na ordem da fala (cena 1, cena 2…)? Compara a ordem enviada com 300 ordens sorteadas:
 * a fração que ela vence (≥ 0,95 = sim). Com menos de 4 cenas não dá para saber: 0. Puro.
 */
export function orderEvidence(M) {
  const n = M[0]?.length || 0;
  if (n < 4 || M.length < 4) return 0;
  const id = Array.from({ length: n }, (_, i) => i);
  const mine = inOrder(M, id).score;
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  let win = 0;
  for (let t = 0; t < 300; t++) {
    const c = [...id];
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [c[i], c[j]] = [c[j], c[i]]; }
    if (mine > inOrder(M, c).score) win++;
  }
  return win / 300;
}

/** Arquivos numerados em sequência ("cena 1", "cena 2"… ou "01", "02"…), na ordem? Puro. */
export function numbered(names) {
  const l = [...new Set(names.map((n) => String(n || '').replace(/\.[a-z0-9]+$/i, '')))].map((n) => /^(.*?)(\d+)\D*$/.exec(n));
  return l.length >= 3 && l.every(Boolean) && Number(l[0][2]) <= 1 && l.every((m, i) => m[1] === l[0][1] && Number(m[2]) === Number(l[0][2]) + i);
}

/**
 * Coloca as cenas. `slots`: momentos possíveis [{ start, end, extra? }] na ordem do tempo (`extra`: só se
 * sobrar cena); `scenes`: [{ start, end, file, image, name }]; `sim`: momento × cena, ou null (na ordem);
 * `blocked`: trechos ocupados. → [{ start, end, slot, scene, at }] na ordem do tempo. Puro.
 */
export function placeScenes(slots, scenes, sim, { duration = Infinity, blocked = [], max = null, intro = 0.8 } = {}) {
  const live = slots.map((s, i) => ({ s, i })).filter(({ s }) => !blocked.some((b) => s.start < Number(b.end) && s.end > Number(b.start)));
  if (!live.length || !scenes.length) return [];
  const D = Math.min(duration, slots[slots.length - 1].end + 0.6);
  const files = new Set(scenes.map((s) => s.file)).size;
  // vídeos separados: todos têm vez; um filme inteiro: uma cena a cada ~5 s de fala, no máximo
  const limit = max ?? Math.max(1, Math.min(30, Math.max(Math.round(D / 5), Math.min(files, Math.round(D / 3)))));
  const pos = (k, n) => (k + 0.5) / n;
  let M = live.map((_, a) => scenes.map((__, j) => -0.2 * Math.abs(pos(a, live.length) - pos(j, scenes.length))));
  let rows = null; // colocação pela ordem de envio, quando ela combina com a fala
  if (sim) {
    const z = centered(live.map(({ i }) => sim[i])).map((r, a) => r.map((v) => v - (live[a].s.extra ? 0.012 : 0)));
    // vieram na ordem da história (o normal de quem gera as cenas): a ordem desempata cenas parecidas
    M = z;
    if (orderEvidence(z) >= (numbered(scenes.map((s) => s.name)) ? 0.6 : 0.95)) rows = inOrder(z, scenes.map((_, j) => j)).rows;
  }
  const windowOf = (s, c) => {
    const room = c.image ? 5 : c.end - c.start;
    const start = Math.max(intro, s.start - 0.05);
    const end = Math.min(D, start + Math.min(5, room), Math.max(start + 1.6, s.end + 0.15));
    return end - start >= 1.2 ? { start, end } : null;
  };
  const out = [];
  const usedScene = new Set();
  const usedSlot = new Set();
  /**
   * Põe a cena `j` no momento `a` se couber: não atropela outra, e na 4ª seguida o rosto aparece 1 s antes
   * (a cena não muda de frase por isso: na frase errada ela perde o sentido).
   */
  const add = (a, j) => {
    if (out.length >= limit || usedScene.has(j) || usedSlot.has(a)) return false;
    let w = windowOf(live[a].s, scenes[j]);
    if (!w) return false;
    for (const o of out) {
      if (w.start >= o.end || w.end <= o.start) continue;
      if (o.start <= w.start) w = { start: o.end, end: w.end }; else w = { start: w.start, end: o.start };
    }
    if (w.end - w.start < 1.3) return false;
    const all = [...out, w].sort((x, y) => x.start - y.start);
    let run = 1;
    let crowded = false;
    for (let k = 1; k < all.length; k++) { run = all[k].start - all[k - 1].end < 0.9 ? run + 1 : 1; if (run > 3) { crowded = true; run = 1; } }
    if (crowded && w.end - w.start >= 2.6) w = { start: w.start + 1, end: w.end };
    out.push({ ...w, slot: live[a].i, scene: j, score: +M[a][j].toFixed(4) });
    usedScene.add(j);
    usedSlot.add(a);
    return true;
  };
  const pairs = (rows || bestPairs(M)).map((j, a) => ({ a, j })).filter((p) => p.j >= 0).sort((x, y) => M[y.a][y.j] - M[x.a][x.j]);
  // filme com cenas de sobra: só entra o que combina de verdade
  const loose = files < scenes.length && sim;
  for (const { a, j } of pairs) if (!loose || M[a][j] > 0) add(a, j);
  // vídeo enviado que ficou sem lugar: o melhor momento livre
  if (files > 1) {
    const left = live.flatMap((_, a) => scenes.map((__, j) => ({ a, j }))).sort((x, y) => M[y.a][y.j] - M[x.a][x.j]);
    // (só onde não destoa: na frase errada, melhor o rosto; a tela conta quantos ficaram de fora)
    for (const { a, j } of left) if ((!sim || M[a][j] > -0.008) && !out.some((o) => scenes[o.scene].file === scenes[j].file)) add(a, j);
  }
  return out.sort((x, y) => x.start - y.start).map((o) => {
    const c = scenes[o.scene];
    const need = o.end - o.start;
    // o meio da cena é o quadro que foi olhado: ele fica no meio do momento
    const at = c.image ? 0 : Math.max(c.start, Math.min((c.start + c.end) / 2 - need / 2, c.end - need));
    return { ...o, start: +o.start.toFixed(3), end: +o.end.toFixed(3), at: +at.toFixed(2) };
  });
}
