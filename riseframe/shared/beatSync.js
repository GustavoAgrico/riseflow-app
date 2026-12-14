// Batida da música (o que a habilidade "motion-graphics" faz com o librosa): acha o andamento e as
// batidas da trilha e encaixa nelas as entradas do motion, os cortes de câmera e os efeitos que já
// estão a poucos quadros de uma batida — sem tirar nada do tempo da fala (no máximo ~0,12 s).
// Puro: o servidor decodifica o áudio (PCM) e chama estas contas; o editor só move os tempos.

/**
 * Envelope de ataques: aumento de energia (log) entre janelas, só a parte positiva. `hop` em
 * amostras. Puro. @returns {{ env: Float32Array, hopSec: number }}
 */
export function onsetEnvelope(pcm, sr, { win = 512, hop = 128 } = {}) {
  const n = Math.max(0, Math.floor((pcm.length - win) / hop) + 1);
  const energy = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    const o = i * hop;
    for (let k = 0; k < win; k++) { const v = pcm[o + k]; s += v * v; }
    energy[i] = Math.log10(1e-9 + s / win);
  }
  const env = new Float32Array(n);
  for (let i = 1; i < n; i++) env[i] = Math.max(0, energy[i] - energy[i - 1]);
  // tira a média móvel (sobra o que é ataque de verdade)
  const out = new Float32Array(n);
  const R = 8;
  for (let i = 0; i < n; i++) {
    let m = 0;
    let c = 0;
    for (let k = Math.max(0, i - R); k <= Math.min(n - 1, i + R); k++) { m += env[k]; c++; }
    out[i] = Math.max(0, env[i] - m / c);
  }
  // o ataque aparece meia janela + um passo depois do começo do quadro (atraso fixo)
  return { env: out, hopSec: hop / sr, delay: (win / 2 + hop) / sr };
}

/**
 * Andamento e batidas: autocorrelação do envelope entre `minBpm` e `maxBpm` (prefere 90–150, o
 * comum em trilha) e a fase que mais cai em ataques. Puro.
 * @returns {{ bpm: number, period: number, beats: number[], confidence: number }}
 */
export function estimateBeats(env, hopSec, { minBpm = 70, maxBpm = 180, duration = null, delay = 0 } = {}) {
  const n = env.length;
  const D = duration ?? n * hopSec;
  if (n < 16) return { bpm: 0, period: 0, beats: [], confidence: 0 };
  let mean = 0;
  for (let i = 0; i < n; i++) mean += env[i];
  mean /= n;
  const lagMin = Math.max(1, Math.floor(60 / maxBpm / hopSec));
  const lagMax = Math.min(n - 1, Math.ceil(60 / minBpm / hopSec));
  let best = { lag: 0, score: -Infinity };
  let zero = 0;
  for (let i = 0; i < n; i++) zero += (env[i] - mean) ** 2;
  const scores = [];
  for (let lag = lagMin; lag <= lagMax; lag++) {
    let s = 0;
    for (let i = 0; i + lag < n; i++) s += (env[i] - mean) * (env[i + lag] - mean);
    s /= n - lag;
    const bpm = 60 / (lag * hopSec);
    // leve preferência pelo andamento comum (evita pegar a metade ou o dobro)
    const w = Math.exp(-0.5 * (Math.log2(bpm / 120) / 0.9) ** 2);
    scores.push({ lag, s, w });
    if (s * w > best.score) best = { lag, score: s * w };
  }
  if (!best.lag) return { bpm: 0, period: 0, beats: [], confidence: 0 };
  // refina o período (interpola entre os vizinhos)
  const i0 = scores.findIndex((x) => x.lag === best.lag);
  const a = scores[i0 - 1]?.s ?? scores[i0].s;
  const b = scores[i0].s;
  const c = scores[i0 + 1]?.s ?? scores[i0].s;
  const den = a - 2 * b + c;
  const lag = best.lag + (den ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / den)) : 0);
  // período e fase juntos: a grade que mais cai em ataques na música INTEIRA (um erro pequeno no
  // período vira deriva de décimos de segundo depois de algumas dezenas de batidas)
  const p0 = lag * hopSec;
  // valor do envelope no instante exato (interpolado): sem folga de quadros vizinhos, que
  // deixava uma grade levemente errada pontuar igual à certa
  const at = (t) => { const x = t / hopSec; const j = Math.floor(x); if (j < 0 || j + 1 >= n) return 0; const f = x - j; return env[j] * (1 - f) + env[j + 1] * f; };
  let period = p0;
  let phase = 0;
  let bestSum = -Infinity;
  for (let pi = -40; pi <= 40; pi++) {
    const p = p0 * (1 + pi * 0.001);
    const steps = Math.max(12, Math.round(p / hopSec) * 2);
    for (let k = 0; k < steps; k++) {
      const ph = (k / steps) * p;
      let sum = 0;
      for (let t = ph; t < D; t += p) sum += at(t);
      if (sum > bestSum) { bestSum = sum; phase = ph; period = p; }
    }
  }
  // andamento dobrado (pegou o contratempo): se a metade do andamento explica quase o mesmo,
  // fica com a metade — a batida "forte" da música
  const gridSum = (p, ph) => { let sum = 0; let k = 0; for (let t = ph; t < D; t += p) { sum += at(t); k++; } return { sum, k }; };
  if (60 / period > 140) {
    const full = gridSum(period, phase);
    const halfA = gridSum(period * 2, phase);
    const halfB = gridSum(period * 2, phase + period);
    const half = halfA.sum >= halfB.sum ? { ...halfA, ph: phase } : { ...halfB, ph: phase + period };
    if (half.sum / Math.max(1, half.k) >= 1.15 * (full.sum / Math.max(1, full.k))) { period *= 2; phase = half.ph; }
  }
  const beats = [];
  for (let t = phase + delay; t < D - 0.02; t += period) beats.push(+t.toFixed(3));
  // confiança: contraste entre os ataques NA batida e no meio do caminho entre elas (batida bem
  // marcada ≈ 1; música sem pulso ou andamento errado ≈ 0)
  const g = gridSum(period, phase);
  const mid = gridSum(period, phase + period / 2);
  const on = g.sum / Math.max(1, g.k);
  const off = mid.sum / Math.max(1, mid.k);
  // e quantas batidas têm ataque de verdade (fala ou ruído com poucos ataques soltos não é pulso)
  const sorted = Array.from(env).sort((x, y) => x - y);
  const thr = 0.3 * (sorted[Math.floor(sorted.length * 0.95)] || 0);
  let hit = 0;
  let tot = 0;
  for (let t = phase; t < D; t += period) { tot++; if (at(t) > thr) hit++; }
  const coverage = tot ? hit / tot : 0;
  const contrast = on + off > 0 ? Math.max(0, Math.min(1, ((on - off) / (on + off)) * 1.6)) : 0;
  const confidence = Math.max(0, Math.min(1, contrast * Math.min(1, coverage / 0.8)));
  return { bpm: +(60 / period).toFixed(1), period: +period.toFixed(4), beats, confidence: +confidence.toFixed(2) };
}

/** Batidas de uma trilha com andamento conhecido (a gerada pelo app começa no tempo 0). Puro. */
export function gridBeats(bpm, duration, offset = 0) {
  const p = 60 / Number(bpm);
  if (!(p > 0) || !(duration > 0)) return [];
  const out = [];
  for (let t = offset; t < duration - 0.02; t += p) out.push(+t.toFixed(3));
  return out;
}

/** A batida mais perto de `t` dentro da tolerância (ou null). Puro. */
export function nearestBeat(t, beats, tol = 0.12) {
  let lo = 0;
  let hi = beats.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (beats[mid] < t) lo = mid + 1; else hi = mid; }
  const cand = [beats[lo - 1], beats[lo]].filter((x) => x != null);
  let best = null;
  for (const b of cand) if (Math.abs(b - t) <= tol && (best == null || Math.abs(b - t) < Math.abs(best - t))) best = b;
  return best;
}

/**
 * Encaixa na batida o que está perto dela: cada item ganha o deslocamento até a batida (o fim
 * anda junto, a duração fica). `start(item)` lê o tempo e `move(item, dt)` devolve o item movido.
 * Puro. @returns {{ items: any[], moved: number }}
 */
export function snapItems(items, beats, { start, move, tol = 0.12, offsetT = (t) => t } = {}) {
  let moved = 0;
  const out = (items || []).map((it) => {
    const t = Number(start(it));
    if (!Number.isFinite(t)) return it;
    const b = nearestBeat(offsetT(t), beats, tol);
    if (b == null) return it;
    const dt = +(b - offsetT(t)).toFixed(3);
    if (Math.abs(dt) < 0.01) return it;
    moved++;
    return move(it, dt);
  });
  return { items: out, moved };
}
