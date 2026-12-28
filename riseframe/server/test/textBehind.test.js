import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { applyTextBehind, behindPlan, behindAss, behindFilter, behindFontSize, behindSpot, BEHIND_FILL } from '../src/pipeline/textBehind.js';
import { fontMetrics } from '../src/pipeline/fontMetrics.js';
import { ffmpegPath, probeSummary } from '../src/pipeline/ffmpeg.js';
import { personMask } from '../src/pipeline/personMask.js';
import { tmpDir } from '../testkit/tmp.js';

const seg = (t0, text) => {
  let t = t0;
  const words = text.split(' ').map((w) => { const o = { word: w, start: +t.toFixed(2), end: +(t + 0.28).toFixed(2) }; t += 0.3; return o; });
  return { start: t0, end: t, text, words };
};
const SEGS = [seg(0.5, 'é ter seguidores qualificados'), seg(2.5, 'que compram de você'), seg(8, 'não coloca dinheiro no bolso'), seg(16, 'todo santo dia você posta')];

test('texto atrás da pessoa: palavra-chave da frase, espaçada, fora do motion/B-roll', () => {
  const plan = behindPlan(SEGS, 30);
  assert.ok(plan.length >= 2);
  assert.equal(plan[0].text, 'QUALIFICADOS');
  for (let i = 1; i < plan.length; i += 1) assert.ok(plan[i].start >= plan[i - 1].end + 6, 'uma a cada 6 s');
  for (const p of plan) assert.ok(p.end - p.start >= 0.8 && p.end - p.start <= 2.21);
  const ex = behindPlan(SEGS, 30, { exclude: [{ start: 7.5, end: 10 }] });
  assert.ok(!ex.some((p) => p.text === 'DINHEIRO'), 'dentro do motion não entra');
});

test('ASS das palavras gigantes e filtro de composição (texto onde não é pessoa)', () => {
  const ass = behindAss([{ start: 1, end: 3, text: 'DINHEIRO' }], { width: 1080, height: 1920 });
  assert.match(ass, /PlayResX: 1080/);
  assert.match(ass, /Dialogue: 0,0:00:01\.00,0:00:03\.00,Behind,,0,0,0,,\{\\pos\(540,480\)\\fs\d+/); // 25% da altura
  const f = behindFilter({ width: 1080, height: 1920 });
  assert.match(f, /subtitles=behind\.ass:fontsdir=fonts/);
  assert.match(f, /\[a\]\[b\]\[m\]maskedmerge/);
});

test('texto atrás: palavra ocupa ~94% da largura (medida da Anton), sem passar da borda', () => {
  const m = fontMetrics('Anton');
  for (const word of ['EMPREENDEDORES', 'QUALIFICADOS', 'DINHEIRO']) {
    const fs = behindFontSize(word, { width: 1080, height: 1920 });
    const px = (m.width(word) * fs) / m.cell; // largura na tela (ASS: tamanho = em × célula)
    assert.ok(px <= 1080 * BEHIND_FILL + 2, `${word} cabe (${Math.round(px)} px)`);
    assert.ok(px >= 1080 * 0.9 || fs === Math.round(1920 * 0.35), `${word} grande (${Math.round(px)} px)`);
  }
  // antes: EMPREENDEDORES saía com ~57% da largura
  assert.ok(behindFontSize('EMPREENDEDORES', { width: 1080, height: 1920 }) > 161 * 1.5);
});

test('a palavra vai para a altura em que se lê; rosto que toma tudo: sem palavra', () => {
  const n = 100;
  const head = (top, half) => Float32Array.from({ length: n * n }, (_, i) => (Math.floor(i / n) >= top * n && Math.abs((i % n) - 50) < half * n ? 1 : 0));
  const dim = { width: 1080, height: 1920, text: 'PERIGOSO' };
  const fs_ = behindFontSize('PERIGOSO', dim);
  const near = behindSpot(head(0.12, 0.32), n, fs_, dim);
  const far = behindSpot(head(0.4, 0.15), n, fs_, dim);
  assert.ok(near < 0.13, `cabeça no alto do quadro: a palavra sobe (${near})`);
  assert.ok(far > 0.2, `cabeça no meio: a palavra desce até passar por trás (${far})`);
  assert.equal(behindSpot(head(0, 0.5), n, fs_, dim), null);
});

test('recorte da pessoa sem Python nem download: dentro do app, no tempo certo, e o vídeo sai inteiro', async () => {
  const dir = tmpDir('rf-mask-');
  const ff = (...a) => execFileSync(ffmpegPath, ['-v', 'error', '-y', ...a], { maxBuffer: 1e9 });
  try {
    // "pessoa" de desenho não conta: sem gente no vídeo, a palavra aparece inteira por cima
    ff('-f', 'lavfi', '-i', 'color=0x203040:s=270x480:d=6:r=30', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', path.join(dir, 'v.mp4'));
    const mask = await personMask(path.join(dir, 'v.mp4'), path.join(dir, 'm.mkv'), [[2, 3]], { fps: 30, duration: 6 });
    assert.ok(mask.shapes.length === 1 && mask.shapes[0].every((v) => v < 0.5));
    const raw = ff('-i', mask.file, '-f', 'rawvideo', '-pix_fmt', 'gray', '-');
    const n = raw.length / 65536;
    assert.ok(n >= 94 && n <= 97, `${n} quadros: até a última janela`);
    assert.ok(raw.subarray(0, 50 * 65536).every((v) => v === 0) && raw.subarray((n - 1) * 65536).every((v) => v === 0), 'fora da janela, preto');
    const r = await applyTextBehind(path.join(dir, 'v.mp4'), dir, { width: 270, height: 480, fps: 30, duration: 6, hasAudio: false }, [seg(2, 'ter seguidores qualificados')]);
    assert.equal(r.items.length, 1);
    const white = (t) => ff('-ss', String(t), '-i', r.output, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-').reduce((m, v) => Math.max(m, v), 0);
    assert.ok(white(r.items[0].start + 0.6) > 230 && white(5.5) < 80, 'a palavra entra e sai');
    assert.ok(Math.abs((await probeSummary(r.output)).duration - 6) < 0.1, 'o vídeo não encurta');
    await assert.rejects(personMask(path.join(dir, 'nada.mp4'), path.join(dir, 'x.mkv'), [[0, 1]], {}));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
