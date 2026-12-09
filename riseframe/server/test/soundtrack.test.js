// Trilha sonora original gerada pelo app: sobe antes de cada cena, para um tempo antes da
// entrada, bate na entrada e recomeça o compasso ali. Conferido pelo plano e pelo próprio áudio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { soundtrackPlan, renderSoundtrack, wavBytes, soundtrackHits, SOUNDTRACK_STYLES, SOUNDTRACK_MAX } from '../../shared/soundtrack.js';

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
