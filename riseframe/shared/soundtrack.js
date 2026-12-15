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
    label: 'Pulso cinematográfico', bpm: 100, kick: 'half', snare: false, hat: 'sixteenths', bass: 'pulse8', chords: 'pad', pump: 0.35, lead: 'bell',
    // Lá menor: Am – F – C – G (parte B: F – G – Em – Am)
    prog: [[57, 60, 64], [53, 57, 60], [55, 60, 64], [55, 59, 62]], roots: [45, 41, 36, 43],
    progB: [[53, 57, 60], [55, 59, 62], [52, 55, 59], [52, 57, 60]], rootsB: [41, 43, 40, 45],
    scale: [9, 11, 0, 2, 4, 5, 7],
  },
  lofi: {
    label: 'Lo-fi tranquilo', bpm: 82, kick: 'lofi', snare: true, hat: 'swing8', bass: 'long', chords: 'keys', swing: 0.12, crackle: true, lead: 'rhodes', warm: 5200,
    // Fmaj7 – Em7 – Dm7 – Cmaj7 (parte B: Bbmaj7 – Am7 – Gm7 – C7sus)
    prog: [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]], roots: [41, 40, 38, 36],
    progB: [[50, 53, 57, 58], [48, 52, 55, 57], [46, 50, 53, 55], [48, 53, 55, 58]], rootsB: [34, 33, 31, 36],
    scale: [0, 2, 4, 5, 7, 9, 11],
  },
  tech: {
    label: 'Tech / negócios', bpm: 118, kick: 'four', snare: true, hat: 'offbeat', bass: 'off8', chords: 'pluck', pump: 0.5, lead: 'arp',
    // Dó menor: Cm – Ab – Eb – Bb (parte B: Ab – Bb – Gm – Cm)
    prog: [[55, 60, 63], [56, 60, 63], [55, 58, 63], [53, 58, 62]], roots: [36, 32, 39, 34],
    progB: [[56, 60, 63], [53, 58, 62], [55, 58, 62], [55, 60, 63]], rootsB: [32, 34, 31, 36],
    scale: [0, 2, 3, 5, 7, 8, 10],
  },
  epico: {
    label: 'Épico (motivação)', bpm: 90, kick: 'toms', snare: false, hat: 'quiet', bass: 'long', chords: 'strings', lead: 'brass',
    // Ré menor: Dm – Bb – F – C (parte B: Gm – Bb – C – Dm)
    prog: [[50, 57, 62, 65], [46, 53, 58, 62], [53, 57, 60, 65], [48, 55, 60, 64]], roots: [38, 34, 41, 36],
    progB: [[50, 55, 58, 62], [46, 53, 58, 62], [48, 55, 60, 64], [50, 57, 62, 65]], rootsB: [43, 34, 36, 38],
    scale: [2, 4, 5, 7, 9, 10, 0],
  },
  emocional: {
    label: 'Emocional (piano)', bpm: 72, kick: 'soft', snare: false, hat: 'none', bass: 'long', chords: 'piano', lead: 'piano',
    // Dó maior: C – G/B – Am – F (parte B: Am – F – C – G)
    prog: [[48, 55, 60, 64], [47, 55, 59, 62], [45, 52, 57, 60], [41, 48, 53, 57]], roots: [36, 35, 33, 29],
    progB: [[45, 52, 57, 60], [41, 48, 53, 57], [48, 52, 55, 60], [43, 50, 55, 59]], rootsB: [33, 29, 36, 31],
    scale: [0, 2, 4, 5, 7, 9, 11],
  },
  trap: {
    label: 'Trap / hip hop', bpm: 140, kick: 'trap', snare: 'half', hat: 'trap', bass: '808', chords: 'pad', lead: 'bell',
    // Fá menor: Fm – Db – Ab – Eb
    prog: [[53, 56, 60], [53, 56, 61], [51, 56, 60], [51, 55, 58]], roots: [29, 37, 32, 39],
    progB: [[49, 53, 56], [51, 55, 58], [53, 56, 60], [53, 56, 60]], rootsB: [37, 39, 29, 29],
    scale: [5, 7, 8, 10, 0, 1, 3],
  },
  alegre: {
    label: 'Alegre / vlog', bpm: 122, kick: 'four', snare: true, hat: 'offbeat', bass: 'off8', chords: 'pluck', pump: 0.3, lead: 'bell',
    // Sol maior: G – D – Em – C (parte B: C – D – Bm – Em)
    prog: [[55, 59, 62], [54, 57, 62], [55, 59, 64], [55, 60, 64]], roots: [43, 38, 40, 36],
    progB: [[55, 60, 64], [54, 57, 62], [54, 59, 62], [55, 59, 64]], rootsB: [36, 38, 35, 40],
    scale: [7, 9, 11, 0, 2, 4, 6],
  },
};
export const SOUNDTRACK_MAX = 300; // s (vídeos mais longos: a trilha cobre os 5 primeiros minutos)

const r3 = (v) => +Number(v).toFixed(3);
const midiHz = (m) => 440 * 2 ** ((m - 69) / 12);

// Ritmos do motivo da melodia (em colcheias dentro de 2 compassos = 16 colcheias)
const MOTIF_RHYTHMS = [
  [0, 3, 6, 8, 10, 12],
  [0, 2, 3, 4, 8, 10, 11, 12],
  [0, 4, 6, 7, 8, 12],
  [2, 4, 6, 8, 9, 10, 14],
  [0, 3, 4, 7, 8, 11, 12, 14],
];

/** Nota da escala/acorde mais próxima de `m` (classes de altura em `pcs`). Puro. */
function snapTo(m, pcs) {
  for (let d = 0; d <= 6; d++) for (const c of [m - d, m + d]) if (pcs.includes(((c % 12) + 12) % 12)) return c;
  return m;
}

/**
 * Escala que combina com o acorde do momento: as notas do acorde entram e saem as da escala
 * que ficam meio tom acima delas (a nota que "raspa" no acorde). Puro.
 */
export function chordScale(scale, tones) {
  const ts = [...new Set(tones.map((n) => ((n % 12) + 12) % 12))];
  // nota de evitar: meio tom ACIMA de uma nota do acorde (Fá sobre Dó maior, Si sobre Si bemol)
  const near = (pc) => !ts.includes(pc) && ts.some((t) => (pc - t + 12) % 12 === 1);
  return [...new Set([...scale.filter((pc) => !near(pc)), ...ts])].sort((a, b) => a - b);
}

/**
 * Motivo da música (o "tema"): ritmo e contorno sorteados pela semente — a mesma trilha
 * sempre tem a mesma melodia, e cada trilha nova tem outra. Puro.
 */
export function soundtrackMotif(seed = 7, scale = [0, 2, 4, 5, 7, 9, 11]) {
  const rnd = mulberry32((seed || 7) * 7919 + 13);
  const rhythm = MOTIF_RHYTHMS[Math.floor(rnd() * MOTIF_RHYTHMS.length)];
  const steps = rhythm.map((_, i) => (i === 0 ? 0 : [-2, -1, -1, 1, 1, 2, 0, 3][Math.floor(rnd() * 8)]));
  return { rhythm, steps, scale };
}

/**
 * Onde cada coisa acontece na trilha. `hits` = instantes em que entra uma cena/momento forte
 * (s); ficam só os que têm pelo menos 3 s de distância e cabem no vídeo. Puro.
 *
 * Arranjo (como uma música de verdade, não um loop): frases de 4 compassos com ENERGIA —
 * 0 = intro (só harmonia), 1 = leve (bumbo e baixo, sem melodia), 2 = cheia (bateria toda +
 * melodia). Parte A e parte B (outra sequência de acordes) se alternam a cada 8 compassos, a
 * cada 4 frases uma "respiração" mais leve, virada de caixa no fim das frases cheias e prato
 * quando a energia volta. A entrada de cada cena começa sempre cheia.
 */
export function soundtrackPlan({ dur, style = 'pulso', hits = [], seed = 7 } = {}) {
  const S = SOUNDTRACK_STYLES[style] || SOUNDTRACK_STYLES.pulso;
  const id = SOUNDTRACK_STYLES[style] ? style : 'pulso';
  const total = r3(Math.max(3, Math.min(SOUNDTRACK_MAX, Number(dur) || 0)));
  const beat = 60 / S.bpm;
  const bar = beat * 4;
  const phraseLen = bar * 4;
  const hs = [];
  for (const h of [...new Set((hits || []).map(Number).filter((t) => Number.isFinite(t)))].sort((a, b) => a - b)) {
    if (h < 2.5 || h > total - 2) continue;
    if (hs.length && h - hs[hs.length - 1] < 3) continue;
    hs.push(r3(h));
  }
  const bounds = [0, ...hs, total];
  const ev = { kicks: [], snares: [], hats: [], bass: [], chords: [], risers: [], impacts: [], drops: [], lead: [], fills: [], crashes: [], sections: [] };
  const intro = Math.min(bar * 2, total * 0.25); // primeiros compassos: só a harmonia
  const motif = soundtrackMotif(seed, S.scale || [0, 2, 4, 5, 7, 9, 11]);
  let chordIdx = 0;
  let phraseNo = 0; // frases da música inteira (para A/B e respirações)
  let lastEnergy = 0;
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
    // energia de cada frase desta seção
    const energyOf = (ph) => {
      if (si === 0 && ph === 0) return total < phraseLen * 1.5 ? 2 : 1; // vídeo curto: já entra cheia depois da intro
      if (si > 0 && ph === 0) return 2; // a cena entra com tudo
      return (phraseNo + ph) % 4 === 3 ? 1 : 2; // a cada 4 frases, uma respiração
    };
    const partB = (ph) => Math.floor((phraseNo + ph) / 2) % 2 === 1 && S.progB;
    // acordes: um por compasso a partir do começo da seção (a cena entra no "1")
    for (let t = s0, bi = 0; t < s1 - 0.05; t += bar, bi++) {
      const d = Math.min(bar, s1 - t);
      const ph = Math.floor(bi / 4);
      const B = partB(ph);
      const prog = B ? S.progB : S.prog;
      const roots = B ? S.rootsB : S.roots;
      ev.chords.push({ t: r3(t), d: r3(d), notes: prog[chordIdx % prog.length], root: roots[chordIdx % roots.length], part: B ? 'B' : 'A' });
      chordIdx++;
    }
    const phrases = Math.max(1, Math.ceil((s1 - s0) / phraseLen - 1e-6));
    for (let ph = 0; ph < phrases; ph++) {
      const e = energyOf(ph);
      const p0 = s0 + ph * phraseLen;
      ev.sections.push({ start: r3(p0), end: r3(Math.min(s1, p0 + phraseLen)), energy: e, part: partB(ph) ? 'B' : 'A' });
      // prato quando a energia volta (a entrada das cenas já tem o impacto)
      if (e === 2 && lastEnergy < 2 && ph > 0 && p0 >= intro && p0 < dropAt - beat) ev.crashes.push(r3(p0));
      lastEnergy = e;
    }
    // bateria e baixo na grade da seção
    for (let k = 0; ; k++) {
      const t0 = s0 + k * beat;
      if (t0 >= s1 - 1e-6) break;
      const inBeat = k % 4;
      const ph = Math.floor(k / 16);
      const energy = energyOf(ph);
      const full = energy === 2;
      const sw = S.swing && k % 2 === 1 ? S.swing * beat : 0;
      const drumsOn = t0 >= (si === 0 ? intro : s0) && t0 < dropAt - 1e-6 && t0 < total - bar * 0.75;
      if (drumsOn) {
        if (S.kick === 'four' && (full || inBeat === 0 || inBeat === 2)) ev.kicks.push(r3(t0));
        else if (S.kick === 'half' && (inBeat === 0 || (full && inBeat === 2))) ev.kicks.push(r3(t0));
        else if (S.kick === 'lofi' && (inBeat === 0 || (inBeat === 2 && k % 8 !== 6))) ev.kicks.push(r3(t0));
        else if (S.kick === 'toms' && (inBeat === 0 || inBeat === 2)) ev.kicks.push(r3(t0));
        else if (S.kick === 'soft' && inBeat === 0 && (full || k % 8 === 0)) ev.kicks.push(r3(t0));
        else if (S.kick === 'trap' && inBeat === 0) ev.kicks.push(r3(t0));
        if (S.kick === 'lofi' && inBeat === 2 && k % 8 === 6) ev.kicks.push(r3(t0 + beat * 0.5));
        if (S.kick === 'toms' && inBeat === 2 && full) ev.kicks.push(r3(t0 + beat * 0.5));
        if (S.kick === 'trap' && inBeat === 2) ev.kicks.push(r3(t0 + beat * 0.5));
        if (S.kick === 'trap' && inBeat === 3 && full && k % 8 === 7 && t0 + beat * 0.5 < dropAt - 1e-6) ev.kicks.push(r3(t0 + beat * 0.5));
        if (S.snare === 'half' ? inBeat === 2 : S.snare && (inBeat === 1 || inBeat === 3) && (full || inBeat === 3)) ev.snares.push(r3(t0 + sw));
        if (S.hat === 'sixteenths') for (let q = 0; q < (full ? 4 : 2); q++) ev.hats.push({ t: r3(t0 + q * beat / (full ? 4 : 2)), open: false, v: (full ? q === 2 : q === 1) ? 0.8 : 0.45 });
        else if (S.hat === 'swing8') { ev.hats.push({ t: r3(t0), open: false, v: 0.6 }); if (full) ev.hats.push({ t: r3(t0 + beat / 2 + S.swing * beat), open: false, v: 0.4 }); }
        else if (S.hat === 'offbeat') ev.hats.push({ t: r3(t0 + beat / 2), open: full, v: full ? 0.7 : 0.45 });
        else if (S.hat === 'quiet' && inBeat === 3) ev.hats.push({ t: r3(t0 + beat / 2), open: false, v: 0.35 });
        else if (S.hat === 'trap') {
          // colcheias + rajada (sextinas de semicolcheia) no fim de cada 2 compassos
          const roll = full && inBeat === 3 && k % 8 === 7;
          const n = roll ? 6 : full ? 2 : 1;
          for (let q = 0; q < n; q++) ev.hats.push({ t: r3(t0 + (q * beat) / n), open: false, v: roll ? 0.35 + q * 0.07 : q ? 0.4 : 0.6 });
        }
        // virada de caixa no último tempo da frase cheia (não antes de uma cena: lá é o drop)
        const lastBeat = k % 16 === 15;
        const nextT = t0 + beat;
        if (full && lastBeat && S.kick !== 'soft' && nextT < s1 - 1e-6 && nextT < dropAt - 1e-6 && ph < Math.ceil((s1 - s0) / phraseLen) - 1) {
          for (let q = 0; q < 4; q++) ev.fills.push({ t: r3(t0 + (q * beat) / 4), v: 0.45 + q * 0.18 });
        }
      }
      const chord = ev.chords.findLast((c) => c.t <= t0 + 1e-6);
      const f = midiHz(chord ? chord.root : S.roots[0]);
      const bassOn = t0 >= (si === 0 ? Math.min(intro, bar) : s0) && t0 < dropAt - 1e-6;
      if (!bassOn) continue;
      if (S.bass === 'pulse8') { ev.bass.push({ t: r3(t0), d: r3(beat / 2 * 0.9), f }); if (full) ev.bass.push({ t: r3(t0 + beat / 2), d: r3(beat / 2 * 0.9), f }); }
      else if (S.bass === 'off8') ev.bass.push({ t: r3(t0 + beat / 2), d: r3(beat / 2 * 0.85), f });
      else if (S.bass === 'long' && inBeat === 0) ev.bass.push({ t: r3(t0), d: r3(Math.min(bar, dropAt - t0)), f, long: true });
      else if (S.bass === '808' && drumsOn && (inBeat === 0 || inBeat === 2)) {
        const t = inBeat === 0 ? t0 : t0 + beat * 0.5;
        const d = inBeat === 0 ? beat * 2.5 : beat * 1.5;
        if (t < dropAt - 1e-6) ev.bass.push({ t: r3(t), d: r3(Math.min(d, dropAt - t)), f: f * (f < 50 ? 2 : 1), sub: true });
      }
    }
    // melodia: o motivo nas frases cheias (compassos 1–2 o tema, 3–4 a resposta que resolve)
    for (let ph = 0; ph < phrases; ph++) {
      if (energyOf(ph) !== 2 || !S.lead) continue;
      const p0 = s0 + ph * phraseLen;
      if (p0 < intro - 1e-6) continue;
      for (let half = 0; half < 2; half++) {
        const h0 = p0 + half * bar * 2;
        if (S.lead === 'arp') {
          // tech: arpejo de semicolcheias com as notas do acorde, uma oitava acima
          for (let q = 0; q < 32; q++) {
            const t = r3(h0 + (q * beat) / 4);
            if (t >= dropAt - 1e-6 || t >= s1 - 1e-6 || t >= total - bar) break;
            const c = ev.chords.findLast((x) => x.t <= t + 1e-6);
            const ns = c ? c.notes : S.prog[0];
            const order = [0, 1, 2, 1, 0, 2, 1, 2];
            ev.lead.push({ t: r3(t), d: r3(beat / 4 * 0.8), m: ns[order[q % order.length] % ns.length] + 12, v: q % 4 === 0 ? 1 : 0.65 });
          }
          continue;
        }
        let m = 72 + (motif.scale[0] ?? 0);
        motif.rhythm.forEach((r, i) => {
          const t = r3(h0 + (r * beat) / 2);
          if (t >= dropAt - 1e-6 || t >= s1 - 1e-6 || t >= total - bar) return;
          const c = ev.chords.findLast((x) => x.t <= t + 1e-6);
          const tones = (c ? c.notes : S.prog[0]).map((n) => n % 12);
          const sc = chordScale(motif.scale, tones);
          const last = i === motif.rhythm.length - 1;
          let step = motif.steps[i];
          if (half === 1 && i >= motif.rhythm.length - 2) step = last ? -1 : 1; // a resposta muda o final
          m = snapTo(m + step * 2, sc);
          if (r % 8 === 0 || last) m = snapTo(m, tones); // tempo forte e fim: nota do acorde
          if (half === 1 && last && c) m = snapTo(m, [c.root % 12]); // resolve na tônica do acorde
          while (m > 86) m -= 12;
          while (m < 69) m += 12;
          const next = motif.rhythm[i + 1] ?? 16;
          ev.lead.push({ t: r3(t), d: r3(Math.min(next - r, last ? 4 : 2) * beat / 2 * 0.92), m, v: r % 8 === 0 ? 1 : 0.8 });
        });
      }
    }
    phraseNo += phrases;
  }
  ev.kicks.sort((x, y) => x - y);
  return { style: id, label: S.label, bpm: S.bpm, beat: r3(beat), total, hits: hs, seed, motif: { rhythm: motif.rhythm }, ...ev };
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
      put(i0 + k, (sinP(ph) * env + click) * (toms ? 0.85 : S.kick === 'soft' ? 0.45 : 0.9), 0, toms ? 0.25 : 0.02);
      if (S.pump) { const j = i0 + k; if (j < n) pumpEnv[j] = Math.min(pumpEnv[j], 1 - S.pump * Math.exp(-tt * 7)); }
    }
  }
  // caixa / palma (e as viradas, com a força de cada batida)
  const snareAt = (t, vel = 1) => {
    const i0 = at(t);
    const len = Math.round(0.28 * SR);
    let prev = 0;
    let ph = 0;
    const clap = S.kick === 'trap' || plan.style === 'alegre';
    for (let k = 0; k < len; k++) {
      const tt = k / SR;
      const w = rnd() * 2 - 1;
      const hp = w - prev; prev = w;
      ph += 185 / SR;
      // palma: 3 batidinhas coladas antes da cauda
      const flam = clap && tt < 0.03 ? Math.exp(-((tt % 0.01) * 300)) : 1;
      const v = hp * 0.32 * Math.exp(-tt * (clap ? 20 : 16)) * flam + (clap ? 0 : sinP(ph) * 0.2 * Math.exp(-tt * 30));
      put(i0 + k, v * (plan.style === 'lofi' ? 0.6 : 0.8) * vel, 0.05, 0.35);
    }
  };
  for (const t of plan.snares) snareAt(t, 1);
  for (const f of plan.fills || []) snareAt(f.t, f.v * 0.8);
  // prato (quando a energia volta)
  for (const t of plan.crashes || []) {
    const i0 = at(t);
    const len = Math.round(1.6 * SR);
    let p1 = 0; let p2 = 0;
    for (let k = 0; k < len; k++) {
      const tt = k / SR;
      const w = rnd() * 2 - 1;
      const hp = w - 2 * p1 + p2; p2 = p1; p1 = w;
      put(i0 + k, hp * 0.05 * Math.exp(-tt * 2.6) * Math.min(1, tt * 800), (rnd() - 0.5) * 0.6, 0.3);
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
  // baixo (o 808 do trap: grave longo, desliza da nota anterior e satura de leve)
  let prevBassF = 0;
  for (const b of plan.bass) {
    const i0 = at(b.t);
    const len = Math.round(b.d * SR);
    let ph = 0;
    const from = b.sub && prevBassF ? prevBassF : b.f;
    for (let k = 0; k < len; k++) {
      const tt = k / SR;
      const f = b.sub ? b.f + (from - b.f) * Math.exp(-tt * 40) : b.f;
      ph += f / SR;
      let env;
      if (b.sub) env = Math.min(1, tt * 500) * Math.exp(-tt * 0.9) * Math.min(1, (len - k) / (0.03 * SR));
      else env = b.long ? Math.min(1, tt * 20) * Math.min(1, (len - k) / (0.12 * SR)) : Math.min(1, tt * 300) * Math.exp(-tt * 5) * Math.min(1, (len - k) / (0.01 * SR));
      const v = b.sub ? Math.tanh(sinP(ph) * 1.8) * 0.8 : sinP(ph) + 0.28 * sinP(ph * 2) + 0.08 * sinP(ph * 3);
      const j = i0 + k;
      put(j, v * env * (b.sub ? 0.34 : b.long ? 0.22 : 0.25) * (S.pump && j < n ? 0.5 + 0.5 * pumpEnv[j] : 1), 0, 0);
    }
    prevBassF = b.f;
  }
  // harmonia (pad, teclas, pluck ou cordas)
  const inst = S.chords;
  const beatS = plan.beat || 60 / S.bpm;
  // piano (emocional): acorde quebrado em colcheias, cada nota soando por cima da anterior
  if (inst === 'piano') {
    const order = [0, 1, 2, 3, 2, 1, 2, 3];
    for (const c of plan.chords) {
      const steps = Math.max(1, Math.round(c.d / (beatS / 2)));
      for (let e = 0; e < steps; e++) {
        const m = c.notes[order[e % order.length] % c.notes.length];
        pianoNote(c.t + (e * beatS) / 2, m, beatS * 2.2, e === 0 ? 0.11 : 0.075, ((e % 4) / 3 - 0.5) * 0.5);
      }
    }
  }
  function pianoNote(t, m, d, amp, pan) {
    const i0 = at(t);
    const len = Math.round(d * SR);
    const f = midiHz(m);
    let ph = rnd();
    for (let k = 0; k < len; k++) {
      const tt = k / SR;
      ph += f / SR;
      const bright = 0.35 + 0.4 * Math.exp(-tt * 5);
      let v = 0;
      for (let h = 1; h <= 5; h++) v += sinP(ph * h * (1 + 0.0004 * h * h)) * (bright ** (h - 1)) / h;
      const env = Math.min(1, tt * 400) * Math.exp(-tt * 1.8) * Math.min(1, (len - k) / (0.15 * SR));
      put(i0 + k, v * env * amp, pan, 0.4);
    }
  }
  for (const c of inst === 'piano' ? [] : plan.chords) {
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
  // melodia (o tema), com eco de colcheia pontuada indo de um lado para o outro
  const LD = { L: new Float32Array(n), R: new Float32Array(n) };
  const lead = S.lead;
  for (const nt of plan.lead || []) {
    if (lead === 'piano') { pianoNote(nt.t, nt.m, nt.d + beatS, 0.1 * nt.v, 0.15); continue; }
    const i0 = at(nt.t);
    const tail = lead === 'arp' ? 0.05 : lead === 'brass' ? 0.25 : 0.6;
    const len = Math.round((nt.d + tail) * SR);
    const f = midiHz(nt.m);
    let ph = rnd();
    for (let k = 0; k < len; k++) {
      const tt = k / SR;
      const vib = lead === 'brass' || lead === 'rhodes' ? 1 + 0.004 * Math.sin(2 * Math.PI * 5.2 * tt) * Math.min(1, tt * 3) : 1;
      ph += (f * vib) / SR;
      const rel = Math.min(1, (len - k) / (tail * SR));
      let v;
      let env;
      if (lead === 'bell') {
        v = sinP(ph) + 0.35 * sinP(ph * 2) * Math.exp(-tt * 6) + 0.2 * sinP(ph * 3.01) * Math.exp(-tt * 9);
        env = Math.min(1, tt * 500) * Math.exp(-tt * 2.6) * rel;
      } else if (lead === 'rhodes') {
        v = sinP(ph) + 0.22 * sinP(ph * 2) + 0.16 * sinP(ph * 4.02) * Math.exp(-tt * 7);
        env = Math.min(1, tt * 300) * Math.exp(-tt * 1.6) * rel;
      } else if (lead === 'brass') {
        const bright = 0.25 + 0.4 * Math.min(1, tt * 5);
        v = 0;
        for (let h = 1; h <= 7; h++) v += sinP(ph * h) * (bright ** (h - 1)) / h;
        env = Math.min(1, tt / 0.07) * rel;
      } else { // arp
        v = sinP(ph) + 0.4 * sinP(ph * 2) * Math.exp(-tt * 20) + 0.2 * sinP(ph * 3);
        env = Math.min(1, tt * 600) * Math.exp(-tt * 14) * rel;
      }
      const amp = (lead === 'arp' ? 0.07 : lead === 'brass' ? 0.06 : 0.085) * nt.v;
      const j = i0 + k;
      if (j >= n) break;
      LD.L[j] += v * env * amp * 0.9;
      LD.R[j] += v * env * amp * 1.1;
      send[j] += v * env * amp * 0.35;
    }
  }
  if (plan.lead?.length) {
    const dl = Math.round(beatS * 0.75 * SR);
    const fb = lead === 'arp' ? 0.25 : 0.35;
    for (let i = dl; i < n; i++) {
      // pingue-pongue: o eco da esquerda vai para a direita e vice-versa
      LD.L[i] += LD.R[i - dl] * fb;
      LD.R[i] += LD.L[i - dl] * fb;
    }
    for (let i = 0; i < n; i++) { L[i] += LD.L[i]; R[i] += LD.R[i]; }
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
  // lo-fi: som "de fita" — passa-baixas suave (sem o brilho digital)
  if (S.warm) {
    const a = 1 - Math.exp((-2 * Math.PI * S.warm) / SR);
    let l = 0; let r = 0;
    for (let i = 0; i < n; i++) { l += a * (L[i] - l); r += a * (R[i] - r); L[i] = l; R[i] = r; }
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
