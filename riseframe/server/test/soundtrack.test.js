// Trilha sonora original gerada pelo app: sobe antes de cada cena, para um tempo antes da
// entrada, bate na entrada e recomeça o compasso ali. Conferido pelo plano e pelo próprio áudio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { soundtrackPlan, renderSoundtrack, wavBytes, soundtrackHits, chordScale, SOUNDTRACK_STYLES, SOUNDTRACK_MAX } from '../../shared/soundtrack.js';

const HITS = [8, 19.5, 31];
const rmsAt = (a, t0, t1) => { const sr = a.sampleRate; let s = 0; let n = 0; for (let i = Math.round(t0 * sr); i < Math.round(t1 * sr); i++) { s += a.left[i] ** 2 + a.right[i] ** 2; n += 2; } return Math.sqrt(s / Math.max(1, n)); };

test('plano: riser até cada cena, drop antes, impacto na entrada e compasso recomeçando nela', () => {
  for (const style of Object.keys(SOUNDTRACK_STYLES)) {
    const p = soundtrackPlan({ dur: 40, style, hits: HITS });
    assert.deepEqual(p.hits, HITS, style);
    assert.deepEqual(p.impacts, HITS);
    assert.deepEqual(p.risers.map((r) => r.end), HITS);
    p.risers.forEach((r) => assert.ok(r.end - r.start >= 1.2 - 1e-6 && r.end - r.start <= 2.6 + 1e-6));
    // nada de bateria no drop (1 tempo antes da entrada)
    for (const d of p.drops) assert.ok(!p.kicks.some((t) => t >= d.start - 1e-6 && t < d.end - 1e-6), `${style}: bumbo no drop`);
    // o 1º bumbo depois da entrada cai exatamente nela (o "1" do compasso)
    if (style !== 'lofi') for (const h of HITS) assert.ok(p.kicks.some((t) => Math.abs(t - h) < 0.002), `${style}: bumbo na entrada ${h}`);
    // acorde novo começando em cada entrada
    for (const h of HITS) assert.ok(p.chords.some((c) => Math.abs(c.t - h) < 0.002));
    // intro sem bateria
    assert.ok(p.kicks[0] >= Math.min((60 / p.bpm) * 8, 10) - 0.01, `${style}: intro`);
  }
});

test('momentos colados ou fora do vídeo são ignorados; duração limitada', () => {
  const p = soundtrackPlan({ dur: 20, hits: [1, 6, 7.5, 12, 19.5, 30] });
  assert.deepEqual(p.hits, [6, 12]);
  assert.equal(soundtrackPlan({ dur: 9999 }).total, SOUNDTRACK_MAX);
  assert.deepEqual(soundtrackHits({ scenes: [{ start: 9 }], splits: [{ start: 3 }], extra: [15] }), [3, 9, 15]);
});

test('áudio: sobe antes da cena, respira no drop e bate na entrada (medido no som)', () => {
  const p = soundtrackPlan({ dur: 40, style: 'pulso', hits: HITS });
  const a = renderSoundtrack(p);
  assert.equal(a.left.length, Math.round(40 * a.sampleRate));
  let peak = 0;
  for (let i = 0; i < a.left.length; i++) { assert.ok(Number.isFinite(a.left[i]) && Number.isFinite(a.right[i])); peak = Math.max(peak, Math.abs(a.left[i]), Math.abs(a.right[i])); }
  assert.ok(peak <= 0.9 && peak > 0.8, `pico ${peak}`);
  for (const [i, h] of HITS.entries()) {
    // a batida normal, antes de o riser começar
    const before = rmsAt(a, p.risers[i].start - 0.6, p.risers[i].start - 0.1);
    const rising = rmsAt(a, h - 0.35, h - 0.05);
    const hit = rmsAt(a, h, h + 0.3);
    assert.ok(rising > before * 1.1, `riser por cima da música antes de ${h}: ${before.toFixed(3)} → ${rising.toFixed(3)}`);
    assert.ok(hit > rising, `impacto em ${h}: ${rising.toFixed(3)} → ${hit.toFixed(3)}`);
  }
  // começa e termina suave
  assert.ok(rmsAt(a, 0, 0.1) < rmsAt(a, 3, 4) * 0.5);
  assert.ok(rmsAt(a, 39.9, 40) < rmsAt(a, 35, 36) * 0.3);
  // determinístico
  const b = renderSoundtrack(p);
  assert.equal(b.left[123456], a.left[123456]);
});

test('estilos soam diferentes (andamento e timbre) e o WAV sai válido', () => {
  const tech = soundtrackPlan({ dur: 12, style: 'tech' });
  const lofi = soundtrackPlan({ dur: 12, style: 'lofi' });
  assert.ok(tech.bpm > lofi.bpm);
  assert.ok(tech.kicks.length > lofi.kicks.length, 'tech: bumbo em todo tempo');
  const w = wavBytes(renderSoundtrack(lofi));
  const dv = new DataView(w.buffer);
  assert.equal(String.fromCharCode(...w.slice(0, 4)), 'RIFF');
  assert.equal(dv.getUint16(22, true), 2);
  assert.equal(dv.getUint32(24, true), 44100);
  assert.equal(dv.getUint32(40, true), Math.round(12 * 44100) * 4);
});

// ── v1.145: arranjo de música de verdade (não um loop de 4 acordes) ─────────────────────
test('arranjo: intro, frases leves e cheias, parte A/B, melodia só nas cheias, viradas e pratos', () => {
  const p = soundtrackPlan({ dur: 127, style: 'lofi', seed: 5 });
  const E = p.sections.map((s) => s.energy);
  assert.equal(E[0], 1, 'começa leve');
  assert.ok(E.includes(2) && E.slice(1).includes(1), `tem respirações no meio: ${E.join('')}`);
  assert.ok(p.chords.some((c) => c.part === 'B') && p.chords.some((c) => c.part === 'A'), 'parte B com outra sequência');
  assert.notDeepEqual(p.chords.find((c) => c.part === 'B').notes, p.chords[0].notes);
  assert.ok(p.lead.length > 40, 'tem melodia');
  for (const n of p.lead) {
    const sec = p.sections.findLast((s) => s.start <= n.t + 1e-6);
    assert.equal(sec.energy, 2, `melodia em frase leve (${n.t})`);
    assert.ok(n.m >= 69 && n.m <= 86, `registro ${n.m}`);
    const c = p.chords.findLast((x) => x.t <= n.t + 1e-6);
    assert.ok(chordScale(SOUNDTRACK_STYLES.lofi.scale, c.notes).includes(n.m % 12), `nota que raspa no acorde: ${n.m} sobre ${c.notes}`);
  }
  assert.ok(p.fills.length >= 4 && p.fills.length % 4 === 0, 'viradas de 4 batidas');
  assert.ok(p.crashes.length >= 1, 'prato quando a energia volta');
});

test('chordScale: tira a nota que raspa no acorde (Si natural sobre Si bemol)', () => {
  const sc = chordScale([0, 2, 4, 5, 7, 9, 11], [50, 53, 57, 58]); // Bbmaj7 com a escala de Dó
  assert.ok(sc.includes(10) && !sc.includes(11));
  assert.deepEqual(chordScale([0, 2, 4, 5, 7, 9, 11], [48, 52, 55]), [0, 2, 4, 7, 9, 11], 'Fá sobre Dó maior sai; Si fica');
});

test('melodia: cada trilha nova tem outro tema; a mesma semente dá a mesma música', () => {
  const a = soundtrackPlan({ dur: 60, style: 'pulso', seed: 1 });
  const b = soundtrackPlan({ dur: 60, style: 'pulso', seed: 2 });
  const sig = (p) => p.lead.slice(0, 12).map((n) => `${n.m}@${(n.t % 10).toFixed(2)}`).join(',');
  const seeds = new Set(Array.from({ length: 8 }, (_, i) => sig(soundtrackPlan({ dur: 60, style: 'pulso', seed: i + 1 }))));
  assert.ok(seeds.size >= 5, `temas diferentes: ${seeds.size}/8`);
  assert.equal(sig(a), sig(soundtrackPlan({ dur: 60, style: 'pulso', seed: 1 })));
  assert.ok(a.lead.length && b.lead.length);
});

test('entrada de cena sempre cheia (bumbo, melodia) e nada tocando no drop', () => {
  for (const style of Object.keys(SOUNDTRACK_STYLES)) {
    const p = soundtrackPlan({ dur: 80, style, hits: [25, 52], seed: 9 });
    for (const h of [25, 52]) assert.equal(p.sections.find((s) => Math.abs(s.start - h) < 0.002)?.energy, 2, `${style}: cena ${h}`);
    for (const d of p.drops) {
      assert.ok(!p.lead.some((n) => n.t >= d.start - 1e-6 && n.t < d.end - 1e-6), `${style}: melodia no drop`);
      assert.ok(!p.fills.some((f) => f.t >= d.start - 1e-6 && f.t < d.end - 1e-6), `${style}: virada no drop`);
    }
  }
});

test('estilos novos: emocional (piano), trap (808 que desliza, rajada de chimbal), alegre', () => {
  const emo = soundtrackPlan({ dur: 40, style: 'emocional', seed: 3 });
  assert.equal(emo.bpm, 72);
  assert.equal(emo.fills.length, 0, 'piano sem virada de caixa');
  const trap = soundtrackPlan({ dur: 40, style: 'trap', seed: 3 });
  assert.ok(trap.bass.every((b) => b.sub) && trap.bass.length > 10, '808');
  const beat = 60 / trap.bpm;
  const gaps = trap.hats.map((h, i) => (i ? h.t - trap.hats[i - 1].t : 1));
  assert.ok(gaps.some((g) => Math.abs(g - beat / 6) < 0.003), 'rajada de chimbal');
  const al = soundtrackPlan({ dur: 40, style: 'alegre', seed: 3 });
  assert.ok(al.bpm > 118);
  for (const st of ['emocional', 'trap', 'alegre']) {
    const a = renderSoundtrack(soundtrackPlan({ dur: 20, style: st, hits: [10], seed: 4 }));
    let peak = 0;
    for (let i = 0; i < a.left.length; i++) { assert.ok(Number.isFinite(a.left[i])); peak = Math.max(peak, Math.abs(a.left[i])); }
    assert.ok(peak > 0.5 && peak <= 0.9, `${st}: pico ${peak}`);
  }
});

test('frase cheia soa mais forte que a leve (medido no som)', () => {
  const p = soundtrackPlan({ dur: 127, style: 'tech', seed: 5 });
  const a = renderSoundtrack(p);
  const light = p.sections.filter((s, i) => i > 0 && s.energy === 1).map((s) => rmsAt(a, s.start + 1, s.end - 1));
  const full = p.sections.filter((s) => s.energy === 2).map((s) => rmsAt(a, s.start + 1, s.end - 1));
  const avg = (v) => v.reduce((x, y) => x + y, 0) / v.length;
  assert.ok(avg(full) > avg(light) * 1.15, `cheia ${avg(full).toFixed(3)} × leve ${avg(light).toFixed(3)}`);
});
