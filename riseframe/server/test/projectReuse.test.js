// Reutilizar um projeto com outro vídeo: o que vai e o que fica, e os tempos no vídeo novo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reuseData, fitReuse, fitSpan, REUSE_KEYS, REUSE_SKIP } from '../../shared/projectReuse.js';

const state = {
  cap: { captionTemplate: 'premium', captionColor: 'lime' }, colorLook: 'cinema', fx: { transition: 'none', stabilize: 'medio' },
  segments: [{ start: 0, end: 2, words: [] }], cuts: [{ start: 1, end: 2 }], brollReview: [{ start: 3 }], extraCaps: [{ text: 'x' }],
  textLayers: [
    { key: 't1', text: 'Título', start: 0.5, end: 3 },
    { key: 't2', text: 'Marca dagua', start: 0, end: 29 },
    { key: 't3', text: 'Link na bio', start: 27, end: 30 },
    { key: 't4', text: 'No meio', start: 20, end: 22 },
  ],
  media: [
    { key: 'm1', mediaId: 'logo', kind: 'image', start: 0, duration: 30, previewUrl: 'blob:x' },
    { key: 'm2', mediaId: 'foto', kind: 'image', start: 5, duration: 3 },
    { key: 'm3', kind: 'video', motionScene: { start: 10, end: 12 }, start: 10, duration: 2 },
  ],
  sfxMoments: [{ t: 0.5, type: 'pop' }, { t: 27.2, type: 'pr-hit' }, { t: 20, type: 'whoosh' }],
  transitions: [{ t: 8, type: 'flash' }],
  fxMoments: [{ start: 0, end: 30, effect: 'grain' }],
  transformKeys: [{ t: 1, scale: 1.1 }],
};

test('vai o jeito do projeto; fica de fora a fala, os cortes e o B-roll daquela fala', () => {
  const d = reuseData(state, 30);
  assert.equal(d.reuse, true);
  assert.equal(d.dur, 30);
  for (const k of ['cap', 'colorLook', 'fx', 'textLayers', 'media', 'sfxMoments', 'transitions', 'fxMoments', 'transformKeys']) assert.ok(d[k] !== undefined, k);
  for (const k of ['segments', 'cuts', 'brollReview', 'extraCaps']) assert.equal(d[k], undefined, k);
  assert.ok(!REUSE_KEYS.some((k) => REUSE_SKIP.includes(k)));
  assert.equal(d.media[0].previewUrl, undefined, 'endereço da prévia não vai junto');
});

test('vídeo novo mais curto: o que cobre tudo estica, o fim acompanha o fim, o resto fica', () => {
  const d = fitReuse(reuseData(state, 30), 15);
  const tl = Object.fromEntries(d.textLayers.map((l) => [l.key, l]));
  assert.deepEqual([tl.t1.start, tl.t1.end], [0.5, 3]);
  assert.deepEqual([tl.t2.start, tl.t2.end], [0, 15], 'marca dagua cobre o vídeo novo inteiro');
  assert.deepEqual([tl.t3.start, tl.t3.end], [12, 15], 'chamada final no fim do vídeo novo');
  assert.equal(tl.t4, undefined, 'o que passou do fim sai');
  const md = Object.fromEntries(d.media.map((m) => [m.key, m]));
  assert.equal(md.m1.duration, 15);
  assert.equal(md.m2.start, 5);
  assert.equal(md.m3.start, 10);
  assert.deepEqual(md.m3.motionScene, { start: 10, end: 12 });
  assert.deepEqual(d.sfxMoments.map((s) => s.t), [0.5, 12.2], 'som da chamada final vai junto com ela');
  assert.deepEqual(d.fxMoments[0], { start: 0, end: 15, effect: 'grain' });
  assert.equal(d.dur, 15);
});

test('vídeo novo mais longo: a chamada final vai para o fim; o começo fica igual', () => {
  const d = fitReuse(reuseData(state, 30), 60);
  const t3 = d.textLayers.find((l) => l.key === 't3');
  assert.deepEqual([t3.start, t3.end], [57, 60]);
  assert.equal(d.textLayers.find((l) => l.key === 't4').start, 20);
  assert.equal(fitSpan(5, 6, 30, 30).start, 5, 'mesma duração: nada muda');
});
