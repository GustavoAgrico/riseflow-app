// Foto do B-roll com vida (v1.157): a câmera pela fala, a profundidade e o trecho gravado no vídeo pronto.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { tmpDir } from '../testkit/tmp.js';
import { PHOTO_MOVES, cleanMove, drawPhoto, photoCam, photoCss, photoSize, planMoves, softDepth } from '../../shared/photoMove.js';

const DIR = tmpDir('photo-move-');
process.env.DATA_DIR = DIR;
const { insertBroll } = await import('../src/pipeline/broll.js');
const { depthSize, photoClip } = await import('../src/pipeline/photoDepth.js');
const { parseOptions } = await import('../src/routes/jobs.js');
const { ffmpegPath } = await import('../src/pipeline/ffmpeg.js');
const ff = (...a) => execFileSync(ffmpegPath, ['-v', 'error', '-y', ...a]);
const f = (n) => path.join(DIR, n);
const gray = (file, t, w, h) => execFileSync(ffmpegPath, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `scale=${w}:${h},format=gray`, '-f', 'rawvideo', '-']);
const diff = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;

test('o movimento sai do que é dito; nunca dois iguais seguidos; a escolha da pessoa vale', () => {
  const one = (said, query = '') => planMoves([{ said, query }])[0];
  assert.equal(one('Eu senti muito medo naquela noite'), 'in');
  assert.equal(one('De repente, ele descobriu a cidade inteira'), 'out');
  assert.ok(['left', 'right'].includes(one('Depois a gente viajou pela estrada')));
  assert.equal(one('O prédio subiu até o céu'), 'up');
  assert.equal(one('Tudo caiu no chão'), 'down');
  assert.equal(one('coisa qualquer', 'aerial city'), 'out', 'sem pista na fala: a busca ajuda');
  const l = planMoves(Array.from({ length: 9 }, () => ({ said: 'que medo' })));
  assert.ok(l.every((m, i) => !i || m !== l[i - 1]));
  assert.ok(l.every((m) => m in PHOTO_MOVES && m !== 'auto'));
  assert.deepEqual(planMoves([{ said: 'que medo', move: 'down' }, { said: 'x', move: 'still' }]), ['down', 'still']);
  const walk = planMoves([{ said: 'andou' }, { said: 'que dor' }, { said: 'andou' }]);
  assert.notEqual(walk[0], walk[2], 'desliza cada vez para um lado');
  assert.equal(cleanMove('auto'), null);
  assert.equal(cleanMove('../x'), null);
});

test('a câmera começa e termina onde deve, sem mostrar além da foto', () => {
  assert.equal(photoCam('in', 0).z, 0);
  assert.ok(photoCam('in', 1).z > 0.09 && photoCam('out', 0).z > 0.09 && photoCam('out', 1).z === 0);
  assert.equal(photoCam('left', 0).x, -photoCam('left', 1).x);
  assert.equal(photoCam('left', 0.2).x, -photoCam('right', 0.2).x);
  assert.match(photoCss('left', 1, { zoom: 1 }).transform, /^translate\(-3\.\d+%, 0\.000%\) scale\(1\.1190\)$/);
  assert.deepEqual(photoSize(4000, 3000, 1080, 1920), { w: 2816, h: 2112 }, 'cobre a área com a folga da aproximação');
  assert.deepEqual(photoSize(400, 300, 1080, 1920), { w: 400, h: 300 }, 'foto pequena não é inflada');
  // foto justa na área, com degradê: se a câmera passasse da borda, a última coluna viria repetida
  const w = 90; const h = 160;
  const src = { w, h, data: new Uint8Array(w * h * 4) };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { src.data[(y * w + x) * 4] = x * 2.8; src.data[(y * w + x) * 4 + 1] = y * 1.55; }
  const near = { w: 2, h: 2, data: Float32Array.from([0.5, 0.5, 0.5, 0.5]) }; // tudo na frente: o que mais anda
  for (const move of ['in', 'out', 'left', 'right', 'up', 'down', 'still']) for (const p of [0, 0.5, 1]) {
    const o = drawPhoto(new Uint8Array(180 * 320 * 4), 180, 320, src, near, { move, p });
    const at = (x, y, c) => o[(y * 180 + x) * 4 + c];
    assert.ok(at(8, 160, 0) > at(1, 160, 0) && at(178, 160, 0) > at(171, 160, 0), `${move} ${p}: lados`);
    assert.ok(at(90, 8, 1) > at(90, 1, 1) && at(90, 318, 1) > at(90, 311, 1), `${move} ${p}: em cima e embaixo`);
  }
});

test('profundidade: a frente anda mais que o fundo', () => {
  // fundo liso com uma faixa preta longe (em cima) e outra perto (embaixo)
  const w = 200; const h = 200;
  const src = { w, h, data: new Uint8Array(w * h * 4).fill(255) };
  const map = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (y >= h / 2) map[y * w + x] = 255;
    if (x >= 96 && x < 104) src.data.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3);
  }
  const depth = { w, h, data: softDepth(map, w, h) };
  assert.ok(depth.data[10] === -0.5 && depth.data[w * h - 10] === 0.5);
  const barAt = (o, row) => { let s = 0; let n = 0; for (let x = 0; x < 100; x++) { const v = 255 - o[(row * 100 + x) * 4]; s += v * x; n += v; } return s / n; };
  const at = (p, d) => { const o = drawPhoto(new Uint8Array(100 * 100 * 4), 100, 100, src, d, { move: 'left', p }); return [barAt(o, 15), barAt(o, 85)]; };
  const [far0, near0] = at(0, depth); const [far1, near1] = at(1, depth);
  const far = far0 - far1; const near = near0 - near1;
  assert.ok(near > far * 2 && far > 0.5, `perto ${near.toFixed(1)}, longe ${far.toFixed(1)}`);
  const [a0, b0] = at(0, null); const [a1, b1] = at(1, null);
  assert.ok(Math.abs((a0 - a1) - (b0 - b1)) < 0.2, 'sem o mapa, anda tudo junto');
  assert.deepEqual(depthSize(1000, 1000), { w: 518, h: 518 });
  const s = depthSize(1080, 1920);
  assert.ok(s.w % 14 === 0 && s.h % 14 === 0 && Math.abs(s.w / s.h - 0.5625) < 0.03);
});

test('no vídeo pronto: a foto anda; "parada" fica parada; desligado, nenhuma anda', async () => {
  ff('-f', 'lavfi', '-i', 'color=gray:s=180x320:d=8:r=30', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', f('base.mp4'));
  ff('-f', 'lavfi', '-i', 'testsrc=s=640x480:d=1', '-frames:v', '1', f('foto.png'));
  const meta = { duration: 8, width: 180, height: 320, fps: 30, hasAudio: false };
  const plan = [{ start: 1, end: 3, file: f('foto.png'), kind: 'image', move: 'in' }, { start: 4, end: 6, file: f('foto.png'), kind: 'image', move: 'still' }];
  fs.mkdirSync(f('a')); fs.mkdirSync(f('b'));
  const [r, r0] = await Promise.all([insertBroll(f('base.mp4'), f('a'), meta, {}, { brollPlan: plan }), insertBroll(f('base.mp4'), f('b'), meta, {}, { brollPlan: plan, brollMove: false, brollLayout: 'top' })]);
  const g = (o, t) => gray(o.output, t, 90, 160);
  assert.ok(diff(g(r, 1.1), g(r, 2.8)) > 4, 'a foto se aproxima');
  assert.ok(diff(g(r, 4.2), g(r, 5.8)) < 1.5, 'parada');
  assert.ok(diff(g(r0, 1.1), g(r0, 2.8)) < 1.5, 'desligado');
  assert.equal(r.items[0].move, 'in');
  assert.equal(r.items[0].kind, 'image');
  // sem salto no começo e no fim do momento: a foto cobre o trecho todo
  assert.ok(diff(g(r, 2.9), g(r, 3.2)) > 10 && diff(g(r, 2.9), g(r, 2.8)) < 4);
});

test('foto que não abre fica fora do movimento, sem derrubar; o pedido do navegador é conferido', async () => {
  fs.writeFileSync(f('ruim.jpg'), 'nada');
  await assert.rejects(photoClip({ file: f('ruim.jpg'), dest: f('x.mp4'), W: 90, H: 160, seconds: 1, move: 'in' }));
  const url = 'https://images.pexels.com/a.jpg';
  const [a, b, c] = parseOptions({ brollPlan: [{ start: 1, end: 3, kind: 'image', url, move: 'left', flat: true }, { start: 4, end: 6, kind: 'image', url, move: 'rm -rf' }, { start: 7, end: 9, kind: 'video', url, move: 'in' }] }).brollPlan;
  assert.deepEqual([a.move, a.flat, b.move, c.move], ['left', true, undefined, undefined]);
  assert.equal(parseOptions({}).brollMove, true);
  assert.equal(parseOptions({ brollMove: false }).brollMove, false);
});
