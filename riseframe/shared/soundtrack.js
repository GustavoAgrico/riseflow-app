// Trilha sonora ORIGINAL gerada pelo app (sintetizada aqui, sem direitos autorais de ninguém),
// feita sob medida para o vídeo — como um editor faria à mão:
// - andamento e clima pelo estilo (pulso cinematográfico, lo-fi, tech, épico);
// - a música "respira" com o motion: sobe (riser) antes de cada cena, some um tempo antes da
//   entrada (drop), bate (impacto) no instante em que a cena entra e recomeça o compasso ali;
// - intro só com a harmonia, saída suave no fim.
// O ducking (a música abaixa sozinha quando a pessoa fala) é o da mistura do render
// (server/src/pipeline/overlay.js). Puro: o servidor grava o WAV; os testes medem o áudio.

export const SOUNDTRACK_STYLES = {
  pulso: {
    label: 'Pulso cinematográfico', bpm: 100, kick: 'half', snare: false, hat: 'sixteenths', bass: 'pulse8', chords: 'pad', pump: 0.35,
    // Lá menor: Am – F – C – G
    prog: [[57, 60, 64], [53, 57, 60], [55, 60, 64], [55, 59, 62]], roots: [45, 41, 36, 43],
  },
  lofi: {
    label: 'Lo-fi tranquilo', bpm: 82, kick: 'lofi', snare: true, hat: 'swing8', bass: 'long', chords: 'keys', swing: 0.12, crackle: true,
    // Fmaj7 – Em7 – Dm7 – Cmaj7
    prog: [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]], roots: [41, 40, 38, 36],
  },
  tech: {
    label: 'Tech / negócios', bpm: 118, kick: 'four', snare: true, hat: 'offbeat', bass: 'off8', chords: 'pluck', pump: 0.5,
    // Dó menor: Cm – Ab – Eb – Bb
    prog: [[55, 60, 63], [56, 60, 63], [55, 58, 63], [53, 58, 62]], roots: [36, 32, 39, 34],
  },
  epico: {
    label: 'Épico (motivação)', bpm: 90, kick: 'toms', snare: false, hat: 'quiet', bass: 'long', chords: 'strings',
    // Ré menor: Dm – Bb – F – C
    prog: [[50, 57, 62, 65], [46, 53, 58, 62], [53, 57, 60, 65], [48, 55, 60, 64]], roots: [38, 34, 41, 36],
  },
};
export const SOUNDTRACK_MAX = 300; // s (vídeos mais longos: a trilha cobre os 5 primeiros minutos)

const r3 = (v) => +Number(v).toFixed(3);
const midiHz = (m) => 440 * 2 ** ((m - 69) / 12);

/**
 * Onde cada coisa acontece na trilha. `hits` = instantes em que entra uma cena/momento forte
 * (s); ficam só os que têm pelo menos 3 s de distância e cabem no vídeo. Puro.
 */
export function soundtrackPlan({ dur, style = 'pulso', hits = [], seed = 7 } = {}) {
  const S = SOUNDTRACK_STYLES[style] || SOUNDTRACK_STYLES.pulso;
  const id = SOUNDTRACK_STYLES[style] ? style : 'pulso';
  const total = r3(Math.max(3, Math.min(SOUNDTRACK_MAX, Number(dur) || 0)));
  const beat = 60 / S.bpm;
  const bar = beat * 4;
  const hs = [];
  for (const h of [...new Set((hits || []).map(Number).filter((t) => Number.isFinite(t)))].sort((a, b) => a - b)) {
    if (h < 2.5 || h > total - 2) continue;
    if (hs.length && h - hs[hs.length - 1] < 3) continue;
    hs.push(r3(h));
  }
  const bounds = [0, ...hs, total];
  const ev = { kicks: [], snares: [], hats: [], bass: [], chords: [], risers: [], impacts: [], drops: [] };
  const intro = Math.min(bar * 2, total * 0.25); // primeiros compassos: só a harmonia
  let chordIdx = 0;
  for (let si = 0; si < bounds.length - 1; si++) {
    const s0 = bounds[si];
    const s1 = bounds[si + 1];
    const nextHit = si < bounds.length - 2 ? s1 : null;
    // drop: a bateria some 1 tempo antes da cena entrar; riser sobe até a entrada
    const dropAt = nextHit != null ? Math.max(s0 + beat, nextHit - beat) : s1;
    if (nextHit != null) {
      ev.drops.push({ start: r3(dropAt), end: r3(nextHit) });
      ev.risers.push({ start: r3(Math.max(s0 + 0.5, nextHit - Math.min(2.6, Math.max(1.2, (nextHit - s0) * 0.45)))), end: r3(nextHit) });
    }
    if (si > 0) ev.impacts.push(r3(s0));
    // acordes: um por compasso a partir do começo da seção (a cena entra no "1")
    for (let t = s0; t < s1 - 0.05; t += bar) {
      const d = Math.min(bar, s1 - t);
      ev.chords.push({ t: r3(t), d: r3(d), notes: S.prog[chordIdx % S.prog.length], root: S.roots[chordIdx % S.roots.length] });
      chordIdx++;
    }
    // bateria e baixo na grade da seção
    for (let k = 0; ; k++) {
      const t0 = s0 + k * beat;
      if (t0 >= s1 - 1e-6) break;
      const inBeat = k % 4;
      const sw = S.swing && k % 2 === 1 ? S.swing * beat : 0;
      const drumsOn = t0 >= (si === 0 ? intro : s0) && t0 < dropAt - 1e-6 && t0 < total - bar * 0.75;
      if (drumsOn) {
        if (S.kick === 'four' || (S.kick === 'half' && (inBeat === 0 || inBeat === 2))) ev.kicks.push(r3(t0));
        else if (S.kick === 'lofi' && (inBeat === 0 || (inBeat === 2 && k % 8 !== 6))) ev.kicks.push(r3(t0));
        else if (S.kick === 'toms' && (inBeat === 0 || inBeat === 2)) ev.kicks.push(r3(t0));
        if (S.kick === 'lofi' && inBeat === 2 && k % 8 === 6) ev.kicks.push(r3(t0 + beat * 0.5));
        if (S.kick === 'toms' && inBeat === 2) ev.kicks.push(r3(t0 + beat * 0.5));
        if (S.snare && (inBeat === 1 || inBeat === 3)) ev.snares.push(r3(t0 + sw));
        if (S.hat === 'sixteenths') for (let q = 0; q < 4; q++) ev.hats.push({ t: r3(t0 + q * beat / 4), open: false, v: q === 2 ? 0.8 : 0.45 });
        else if (S.hat === 'swing8') { ev.hats.push({ t: r3(t0), open: false, v: 0.6 }); ev.hats.push({ t: r3(t0 + beat / 2 + S.swing * beat), open: false, v: 0.4 }); }
        else if (S.hat === 'offbeat') ev.hats.push({ t: r3(t0 + beat / 2), open: true, v: 0.7 });
        else if (S.hat === 'quiet' && inBeat === 3) ev.hats.push({ t: r3(t0 + beat / 2), open: false, v: 0.35 });
      }
      const chord = ev.chords.findLast((c) => c.t <= t0 + 1e-6);
      const f = midiHz(chord ? chord.root : S.roots[0]);
      const bassOn = t0 >= (si === 0 ? Math.min(intro, bar) : s0) && t0 < dropAt - 1e-6;
      if (!bassOn) continue;
      if (S.bass === 'pulse8') { ev.bass.push({ t: r3(t0), d: r3(beat / 2 * 0.9), f }); ev.bass.push({ t: r3(t0 + beat / 2), d: r3(beat / 2 * 0.9), f }); }
      else if (S.bass === 'off8') ev.bass.push({ t: r3(t0 + beat / 2), d: r3(beat / 2 * 0.85), f });
      else if (S.bass === 'long' && inBeat === 0) ev.bass.push({ t: r3(t0), d: r3(Math.min(bar, dropAt - t0)), f, long: true });
    }
  }
  return { style: id, label: S.label, bpm: S.bpm, beat: r3(beat), total, hits: hs, seed, ...ev };
}

// ── síntese ──────────────────────────────────────────────────────────────────────────────
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const TBL = 4096;
const SINE = new Float32Array(TBL + 1);
for (let i = 0; i <= TBL; i++) SINE[i] = Math.sin((2 * Math.PI * i) / TBL);
const sinP = (ph) => { const x = (ph - Math.floor(ph)) * TBL; const i = x | 0; return SINE[i] + (SINE[i + 1] - SINE[i]) * (x - i); };

/**
 * Gera o áudio da trilha (estéreo, Float32 −1…1). Determinístico (mesmo plano → mesmo áudio). Puro.
 * @returns {{ sampleRate:number, left:Float32Array, right:Float32Array }}
 */
export function renderSoundtrack(plan, { sampleRate = 44100 } = {}) {
  const SR = sampleRate;
  const S = SOUNDTRACK_STYLES[plan.style] || SOUNDTRACK_STYLES.pulso;
  const n = Math.round(plan.total * SR);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const send = new Float32Array(n); // mandada para o reverb (mono)
  const pumpEnv = new Float32Array(n).fill(1); // "respiração" da harmonia no bumbo
  const rnd = mulberry32(plan.seed || 7);
  const at = (t) => Math.max(0, Math.round(t * SR));
  const put = (i, v, pan = 0, rev = 0) => { if (i < 0 || i >= n) return; L[i] += v * (1 - pan) * 0.5 * 2 ** 0.5; R[i] += v * (1 + pan) * 0.5 * 2 ** 0.5; if (rev) send[i] += v * rev; };

  // bumbo / tom grave
  const toms = S.kick === 'toms';
  for (const t of plan.kicks) {
    const i0 = at(t);
    const len = Math.round((toms ? 0.7 : 0.42) * SR);
    let ph = 0;
    for (let k = 0; k < len; k++) {
      const tt = k / SR;
      const f = toms ? 70 + 60 * Math.exp(-tt * 18) : 46 + 80 * Math.exp(-tt * 30);
      ph += f / SR;
      const env = Math.exp(-tt * (toms ? 5 : 8)) * Math.min(1, tt * 400);
      const click = k < 80 ? (rnd() * 2 - 1) * Math.exp(-k / 18) * 0.25 : 0;
      put(i0 + k, (sinP(ph) * env + click) * (toms ? 0.85 : 0.9), 0, toms ? 0.25 : 0.02);
      if (S.pump) { const j = i0 + k; if (j < n) pumpEnv[j] = Math.min(pumpEnv[j], 1 - S.pump * Math.exp(-tt * 7)); }
    }
  }
  // caixa / palma
  for (const t of plan.snares) {
    const i0 = at(t);
    const len = Math.round(0.28 * SR);
    let prev = 0;
    let ph = 0;
    for (let k = 0; k < len; k++) {
      const tt = k / SR;
      const w = rnd() * 2 - 1;
      const hp = w - prev; prev = w;
      ph += 185 / SR;
      const v = hp * 0.32 * Math.exp(-tt * 16) + sinP(ph) * 0.2 * Math.exp(-tt * 30);
      put(i0 + k, v * (plan.style === 'lofi' ? 0.6 : 0.8), 0.05, 0.35);
    }
  }
  // chimbal
  for (const h of plan.hats) {
    const i0 = at(h.t);
    const len = Math.round((h.open ? 0.22 : 0.05) * SR);
    let p1 = 0; let p2 = 0;
    for (let k = 0; k < len; k++) {
      const tt = k / SR;
      const w = rnd() * 2 - 1;
      const hp = w - 2 * p1 + p2; p2 = p1; p1 = w; // passa-altas de 2ª ordem (brilho)
      put(i0 + k, hp * 0.07 * h.v * Math.exp(-tt * (h.open ? 14 : 70)), 0.25, 0.05);
    }
  }
  // baixo
  for (const b of plan.bass) {
    const i0 = at(b.t);
    const len = Math.round(b.d * SR);
    let ph = 0;
    for (let k = 0; k < len; k++) {
      const tt = k / SR;
      ph += b.f / SR;
      const env = b.long ? Math.min(1, tt * 20) * Math.min(1, (len - k) / (0.12 * SR)) : Math.min(1, tt * 300) * Math.exp(-tt * 5) * Math.min(1, (len - k) / (0.01 * SR));
      const v = sinP(ph) + 0.28 * sinP(ph * 2) + 0.08 * sinP(ph * 3);
      put(i0 + k, v * env * 0.34, 0, 0);
    }
  }
  // harmonia (pad, teclas, pluck ou cordas)
  const inst = S.chords;
  for (const c of plan.chords) {
    const i0 = at(c.t);
    const len = Math.round((c.d + (inst === 'pluck' ? 0 : 0.6)) * SR);
    const att = inst === 'pad' ? 0.5 : inst === 'strings' ? 0.9 : 0.004;
    const H = inst === 'strings' ? 6 : inst === 'pad' ? 4 : inst === 'pluck' ? 6 : 3;
    c.notes.forEach((m, vi) => {
      const f = midiHz(m);
      const pan = (vi / Math.max(1, c.notes.length - 1) - 0.5) * 0.6;
      for (const det of inst === 'keys' || inst === 'pluck' ? [0] : [-0.004, 0.004]) {
        let ph = rnd();
        for (let k = 0; k < len; k++) {
          const tt = k / SR;
          const vib = inst === 'strings' ? 1 + 0.003 * Math.sin(2 * Math.PI * 5 * tt) : inst === 'keys' ? 1 + 0.002 * Math.sin(2 * Math.PI * 0.7 * tt) : 1;
          ph += (f * (1 + det) * vib) / SR;
          let env;
          if (inst === 'pluck') env = Math.min(1, tt * 250) * Math.exp(-tt * 6);
          else if (inst === 'keys') env = Math.min(1, tt * 250) * Math.exp(-tt * 1.1) * Math.min(1, (len - k) / (0.3 * SR));
          else env = Math.min(1, tt / att) * Math.min(1, (len - k) / (0.6 * SR));
          let v = 0;
          const bright = inst === 'pluck' ? Math.exp(-tt * 9) * 0.8 + 0.1 : 0.55;
          for (let h = 1; h <= H; h++) v += sinP(ph * h) * (bright ** (h - 1)) / h;
          if (inst === 'keys') v += 0.18 * sinP(ph * 4.02) * Math.exp(-tt * 6); // brilho de sino do piano elétrico
          const j = i0 + k;
          const amp = (inst === 'pluck' ? 0.11 : inst === 'keys' ? 0.13 : 0.075) * (j < n ? pumpEnv[j] : 1);
          put(j, v * env * amp, pan, inst === 'pluck' ? 0.4 : 0.3);
        }
      }
    });
  }
  // riser: ruído que abre + tom que sobe, até a entrada da cena
  for (const r of plan.risers) {
    const i0 = at(r.start);
    const len = Math.max(1, at(r.end) - i0);
    let lp = 0; let ph = 0;
    for (let k = 0; k < len; k++) {
      const q = k / len;
      const fc = 300 + 7000 * q * q;
      const a = 1 - Math.exp((-2 * Math.PI * fc) / SR);
      lp += a * ((rnd() * 2 - 1) - lp);
      ph += (220 + 660 * q * q) / SR;
      const env = q ** 1.8;
      put(i0 + k, (lp * 0.95 + sinP(ph) * 0.12) * env, Math.sin(q * 9) * 0.3, 0.25);
    }
  }
  // impacto na entrada: sub grave + ruído
  for (const t of plan.impacts) {
    const i0 = at(t);
    const len = Math.round(1.8 * SR);
    let ph = 0; let lp = 0;
    for (let k = 0; k < len; k++) {
      const tt = k / SR;
      ph += (32 + 40 * Math.exp(-tt * 6)) / SR;
      lp += 0.08 * ((rnd() * 2 - 1) - lp);
      const v = sinP(ph) * 0.75 * Math.exp(-tt * 2.2) * Math.min(1, tt * 600) + lp * 0.9 * Math.exp(-tt * 9);
      put(i0 + k, v, 0, 0.5);
    }
  }
  // chiado de vinil (lo-fi)
  if (S.crackle) {
    let lp = 0;
    for (let i = 0; i < n; i++) {
      lp += 0.05 * ((rnd() * 2 - 1) - lp);
      let v = lp * 0.03;
      if (rnd() < 0.00025) v += (rnd() - 0.5) * 0.25;
      put(i, v, 0, 0);
    }
  }
  // reverb (pente + passa-tudo, um por lado com tempos diferentes)
  const combsL = [1116, 1188, 1277, 1356].map((d) => ({ b: new Float32Array(Math.round(d * SR / 44100)), i: 0 }));
  const combsR = [1139, 1211, 1300, 1379].map((d) => ({ b: new Float32Array(Math.round(d * SR / 44100)), i: 0 }));
  const aps = (ds) => ds.map((d) => ({ b: new Float32Array(Math.round(d * SR / 44100)), i: 0 }));
  const apL = aps([556, 441]);
  const apR = aps([579, 464]);
  const comb = (cs, x) => { let y = 0; for (const c of cs) { const o = c.b[c.i]; c.b[c.i] = x + o * 0.82; c.i = (c.i + 1) % c.b.length; y += o; } return y / cs.length; };
  const allp = (as, x) => { let y = x; for (const a of as) { const o = a.b[a.i]; a.b[a.i] = y + o * 0.5; a.i = (a.i + 1) % a.b.length; y = o - y; } return y; };
  const wet = 0.55;
  for (let i = 0; i < n; i++) {
    const x = send[i] * 0.35;
    L[i] += allp(apL, comb(combsL, x)) * wet;
    R[i] += allp(apR, comb(combsR, x)) * wet;
  }
  // master: entrada e saída suaves, saturação leve e pico em −1 dB
  const fin = Math.round(Math.min(1.2, plan.total * 0.1) * SR);
  const fout = Math.round(Math.min(2.5, plan.total * 0.2) * SR);
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const g = Math.min(1, i / Math.max(1, fin), (n - i) / Math.max(1, fout));
    L[i] = Math.tanh(L[i] * 1.2) * g;
    R[i] = Math.tanh(R[i] * 1.2) * g;
    peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  }
  const norm = peak > 0 ? 0.89 / peak : 1;
  for (let i = 0; i < n; i++) { L[i] *= norm; R[i] *= norm; }
  return { sampleRate: SR, left: L, right: R };
}

/** WAV estéreo 16 bits dos canais. Puro. */
export function wavBytes({ sampleRate, left, right }) {
  const n = left.length;
  const buf = new ArrayBuffer(44 + n * 4);
  const v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 4, true);
  let o = 44;
  for (let i = 0; i < n; i++) {
    v.setInt16(o, Math.max(-1, Math.min(1, left[i])) * 32767, true);
    v.setInt16(o + 2, Math.max(-1, Math.min(1, right[i])) * 32767, true);
    o += 4;
  }
  return new Uint8Array(buf);
}

/**
 * Momentos fortes do vídeo para a trilha bater: entrada das cenas de motion, telas divididas do
 * VSL e cenas premium (o que vier do editor/pipeline). Puro.
 */
export function soundtrackHits({ scenes = [], splits = [], extra = [] } = {}) {
  return [...scenes.map((s) => Number(s.start)), ...splits.map((s) => Number(s.start)), ...extra.map(Number)].filter((t) => Number.isFinite(t)).sort((a, b) => a - b);
}
