// A tela de cada B-roll (cheia, dividida ou cartão) por momento: a conta, a opção que chega do editor e o vídeo final.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { cleanBrollLayout, layoutsFor } from '../../shared/brollLayout.js';
import { bibleImageOf, bibleImagesFor, biblePictures, bibleTitle, BIBLE_IMAGES, searchBible } from '../../shared/bibleLibrary.js';
import { BIBLE_STORIES } from '../../shared/bibleStories.js';
import { BIBLE_SCENES } from '../../shared/bibleScenes.js';
import { performancePlan } from '../../shared/performancePlan.js';
import { elementFile } from '../src/pipeline/elements.js';
import { insertBroll, libraryCandidates } from '../src/pipeline/broll.js';
import { ffmpegPath } from '../src/pipeline/ffmpeg.js';
import { parseOptions } from '../src/routes/jobs.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-layout-'));
const f = (n) => path.join(dir, n);
const ff = (...a) => execFileSync(ffmpegPath, ['-v', 'error', '-y', ...a]);
const colorAt = (file, t, crop) => [...execFileSync(ffmpegPath, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `crop=${crop},scale=1:1`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])];
const near = (a, b, d = 26) => a.every((v, i) => Math.abs(v - b[i]) <= d);
before(() => {
  ff('-f', 'lavfi', '-i', 'color=gray:s=360x640:r=30:d=10', '-pix_fmt', 'yuv420p', f('base.mp4'));
  ff('-f', 'lavfi', '-i', 'color=red:s=360x640', '-frames:v', '1', f('img.png'));
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('variado: começa cheio, alterna, imagem curta enche a tela e a longa divide; a escolha da pessoa vale', () => {
  const m = (start, len, layout) => ({ start, end: start + len, ...(layout ? { layout } : {}) });
  const list = [m(1, 3), m(6, 3), m(11, 3), m(16, 3), m(21, 2), m(25, 5)];
  assert.deepEqual(layoutsFor(list, 'variado'), ['fullscreen', 'top', 'fullscreen', 'top', 'fullscreen', 'top']);
  assert.deepEqual(layoutsFor([m(1, 3), m(6, 3, 'bottom'), m(11, 3)], 'variado'), ['fullscreen', 'bottom', 'fullscreen']);
  assert.deepEqual(layoutsFor([m(9, 3), m(1, 3)], 'variado'), ['top', 'fullscreen'], 'na ordem do vídeo, não da lista');
  assert.deepEqual(layoutsFor(list.slice(0, 2), 'top'), ['top', 'top']);
  assert.deepEqual(layoutsFor([m(1, 3), null, m(9, 3)], 'fullscreen'), ['fullscreen', null, 'fullscreen']);
  const short = layoutsFor(Array.from({ length: 6 }, (_, i) => m(i * 3, 2)), 'variado');
  for (let i = 2; i < short.length; i += 1) assert.ok(new Set(short.slice(i - 2, i + 1)).size > 1, `três iguais: ${short}`);
  assert.equal(cleanBrollLayout('variado'), 'variado');
  assert.equal(cleanBrollLayout('x'), 'fullscreen');
});

test('o vídeo final: cheio, dividido em cima, dividido embaixo e cartão no mesmo vídeo', async () => {
  fs.mkdirSync(f('w'));
  const item = (start, layout) => ({ start, end: start + 1.5, file: f('img.png'), kind: 'image', layout });
  const r = await insertBroll(f('base.mp4'), f('w'), { duration: 10, width: 360, height: 640, fps: 30, hasAudio: false }, {}, {
    brollMove: false, brollPlan: [item(0.5, 'fullscreen'), item(2.5, 'top'), item(4.5, 'bottom'), item(6.5, 'cartoes')] });
  assert.deepEqual(r.items.map((x) => x.layout), ['fullscreen', 'top', 'bottom', 'cartoes']);
  const up = (t) => colorAt(r.output, t, '300:200:30:40'); const down = (t) => colorAt(r.output, t, '300:200:30:400');
  const RED = [254, 0, 0]; const GRAY = [128, 128, 128];
  assert.ok(near(up(1.2), RED) && near(down(1.2), RED), 'cheia');
  assert.ok(near(up(3.2), RED) && near(down(3.2), GRAY), 'dividida: imagem em cima');
  assert.ok(near(up(5.2), GRAY) && near(down(5.2), RED), 'dividida: imagem embaixo');
  assert.ok(near(colorAt(r.output, 7.6, '80:80:140:280'), RED) && near(colorAt(r.output, 7.6, '20:20:2:2'), GRAY), 'cartão no meio');
  assert.ok(near(up(8.8), GRAY) && near(down(8.8), GRAY), 'entre um e outro, a pessoa');
});

test('a escolha chega do editor, e a cena da Bíblia vai só pelo nome', () => {
  const o = parseOptions({ broll: true, brollLayout: 'variado', brollPlan: [{ start: 1, end: 3, element: `biblia/${BIBLE_IMAGES[0]}`, layout: 'bottom' }, { start: 4, end: 6, element: '../../etc/passwd', file: '/etc/passwd', layout: 'x' }] });
  assert.equal(o.brollLayout, 'variado');
  assert.equal(o.brollPlan[0].layout, 'bottom');
  assert.equal(o.brollPlan[0].file, elementFile(`biblia/${BIBLE_IMAGES[0]}`));
  assert.equal(o.brollPlan[1].layout, undefined);
  assert.equal(o.brollPlan[1].file, undefined);
});

test('biblioteca da Bíblia: toda cena tem arquivo e nome, e cada id é de um momento que a fala reconhece', () => {
  const ids = new Set([...BIBLE_STORIES.flatMap((s) => s.beats.map((_, i) => `${s.id}-${i}`)), ...BIBLE_SCENES.map((s) => `s-${s.id}`)]);
  for (const id of BIBLE_IMAGES) { assert.ok(ids.has(id), id); assert.ok(elementFile(`biblia/${id}`), id); assert.ok(bibleTitle(id).length > 3 && !/^s-|-\d$/.test(bibleTitle(id)), `${id}: ${bibleTitle(id)}`); }
  assert.equal(bibleImagesFor('golias-3')[0], 'golias-3');
  assert.equal(bibleImagesFor('golias')[0], 'golias-3', 'a cena solta usa a mesma imagem');
  assert.deepEqual(bibleImagesFor('inventada'), []);
  assert.equal(bibleImageOf('Davi enfrenta Golias com a funda'), 'golias-3');
  assert.equal(bibleImageOf('reunião de equipe'), null);
  assert.ok(searchBible('golias').includes('golias-3') && !searchBible('golias').includes('saul-caverna-6'));
  assert.equal(libraryCandidates('golias-3')[0].element, 'biblia/golias-3');
});

test('a fala conta a história: a cena certa entra no B-roll sem busca, e no motion quando não há B-roll', async () => {
  const say = (list) => list.map(([t, text]) => ({ start: t, end: t + text.split(' ').length * 0.32, text, words: text.split(' ').map((word, i) => ({ word, start: +(t + i * 0.32).toFixed(2), end: +(t + i * 0.32 + 0.28).toFixed(2) })) }));
  const segs = say([[0.3, 'Davi estava escondido na caverna com seus homens.'], [4, 'Saul entrou na caverna sem guarda.'], [7.4, 'Davi puxa a faca e corta só a ponta do manto.'], [12, 'E Saul chorou.']]);
  const pics = biblePictures(segs, { duration: 15 });
  assert.ok(pics.some((p) => p.image === 'biblia/saul-caverna-6' && p.start > 6 && p.start < 10), JSON.stringify(pics));
  const plan = performancePlan({ segments: segs, dur: 15, face: { x: 0.5, y: 0.35, h: 0.3 }, look: 'st-editorial', pictures: pics });
  // com a biblioteca cheia, várias falas têm imagem e o motion varia; a que entra é sempre a da fala daquele instante
  const shown = plan.scenes.filter((s) => s.beats[0].type === 'pf-photo');
  assert.ok(shown.length, plan.report.kinds.join());
  for (const s of shown) assert.ok(pics.some((p) => p.image === s.beats[0].data.image && p.start < s.end && p.end > s.start), JSON.stringify([s.start, s.end, s.beats[0].data.image, pics]));
  fs.mkdirSync(f('w2'));
  const real = globalThis.fetch; let calls = 0;
  globalThis.fetch = async () => { calls += 1; throw new Error('sem internet'); };
  try {
    const r = await insertBroll(f('base.mp4'), f('w2'), { duration: 10, width: 360, height: 640, fps: 30, hasAudio: false }, { brollMoments: [{ start: 2, end: 5, query: 'david cuts the corner of saul robe', bible: 'saul-caverna-6', must: ['david'] }] }, { brollMove: false, imageSource: 'mix', brollLayout: 'variado' });
    assert.equal(r.inserted, 1);
    assert.match(r.items[0].credit, /biblioteca do Riseframe/);
    assert.equal(calls, 0, 'sem buscar em banco nenhum');
  } finally { globalThis.fetch = real; }
});
