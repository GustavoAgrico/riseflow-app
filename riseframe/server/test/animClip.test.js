import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyAnim, pasteAnim, animBase, sharedMediaPatch } from '../../shared/animClip.js';
import { kfValue } from '../../shared/layerKeys.js';

const near = (a, b, e = 1e-3) => Math.abs(a - b) <= e;

test('copiar/colar animação: texto → texto, relativo ao lugar do destino', () => {
  const src = { x: 0.5, y: 0.5, start: 1, end: 4, scale: 1, motion: 'float', motionSpeed: 1.5, animIn: 'fade', animInDur: 0.6,
    kf: { pos: [{ t: 0, v: [0.2, 0.5], cb: [0, 0.55, 0.45, 1], so: [0, -0.2] }, { t: 2, v: [0.5, 0.5] }], scale: [{ t: 0, v: 2 }, { t: 1, v: 1 }], rot: [{ t: 0, v: 10 }, { t: 2, v: 40 }] } };
  const clip = copyAnim(src, 'text');
  assert.ok(clip && clip.kf && clip.motion === 'float');
  const dst = { x: 0.7, y: 0.2, start: 5, end: 10, scale: 0.5, rot: 0 };
  const p = pasteAnim(clip, dst, 'text');
  // o caminho anda o mesmo tanto, em volta de onde o destino fica (chega no lugar dele)
  assert.deepEqual(p.kf.pos[0].v, [0.4, 0.2]);
  assert.deepEqual(p.kf.pos[1].v, [0.7, 0.2]);
  assert.deepEqual(p.kf.pos[0].cb, [0, 0.55, 0.45, 1], 'curva de velocidade vem junto');
  assert.deepEqual(p.kf.pos[0].so, [0, -0.2], 'alças do caminho vêm junto');
  // escala proporcional à dela (o dobro → 1, normal → 0,5); giro soma ao dela
  assert.equal(p.kf.scale[0].v, 1);
  assert.equal(p.kf.scale[1].v, 0.5);
  assert.deepEqual(pasteAnim(clip, { ...dst, rot: 5 }, 'text').kf.rot.map((k) => k.v), [15, 45]);
  assert.equal(p.motion, 'float');
  assert.equal(p.motionSpeed, 1.5);
  assert.equal(p.animIn, 'fade');
  assert.equal(p.animInDur, 0.6);
  // a fonte não muda
  assert.deepEqual(src.kf.pos[0].v, [0.2, 0.5]);
});

test('copiar/colar animação: destino mais curto corta os quadros com um no fim', () => {
  const clip = copyAnim({ x: 0.5, y: 0.5, start: 0, end: 6, kf: { opacity: [{ t: 0, v: 0 }, { t: 1, v: 1 }, { t: 5, v: 0.2 }] } }, 'text');
  const p = pasteAnim(clip, { x: 0.5, y: 0.5, start: 0, end: 3 }, 'text');
  assert.deepEqual(p.kf.opacity.map((k) => k.t), [0, 1, 3]);
  assert.ok(near(p.kf.opacity[2].v, kfValue(clip.kf.opacity, 3)));
});

test('copiar/colar animação: texto → mídia leva quadros e movimento, não a entrada do texto', () => {
  const clip = copyAnim({ x: 0.3, y: 0.3, start: 0, end: 3, scale: 1, animIn: 'typewriter', motion: 'pulse', kf: { pos: [{ t: 0, v: [0.3, 0.3] }, { t: 1, v: [0.6, 0.3] }], scale: [{ t: 0, v: 1 }, { t: 1, v: 1.5 }] } }, 'text');
  const m = { cx: 0.5, cy: 0.8, scale: 0.4, start: 2, duration: 4, mode: 'pip', animIn: 'zoom' };
  const p = pasteAnim(clip, m, 'media');
  assert.deepEqual(p.kf.pos.map((k) => k.v), [[0.5, 0.8], [0.8, 0.8]]);
  assert.deepEqual(p.kf.scale.map((k) => k.v), [0.4, 0.6], 'escala proporcional à largura da mídia');
  assert.equal(p.motion, 'pulse');
  assert.equal('animIn' in p, false, 'nomes de entrada de texto não valem para mídia');
  // mídia → mídia leva a entrada
  const mc = copyAnim({ ...m, kf: null, animIn: 'zoom', animDur: 0.8 }, 'media');
  assert.equal(pasteAnim(mc, { cx: 0.1, cy: 0.1, duration: 2 }, 'media').animIn, 'zoom');
  // sem animação: nada para copiar; colar sem quadros tira os do destino
  assert.equal(copyAnim({ x: 0.5, y: 0.5, start: 0, end: 2 }, 'text'), null);
  const onlyMotion = pasteAnim(copyAnim({ start: 0, end: 2, motion: 'shake' }, 'text'), { start: 0, end: 2, kf: { rot: [{ t: 0, v: 1 }] } }, 'text');
  assert.equal(onlyMotion.kf, undefined);
  assert.equal(onlyMotion.motion, 'shake');
  assert.deepEqual(animBase({ cx: 0.2, cy: 0.4, scale: 0.3, mode: 'pip' }, 'media'), { pos: [0.2, 0.4], scale: 0.3, rot: 0 });
  assert.deepEqual(animBase({ cx: 0.2, scale: 0.3, mode: 'cover' }, 'media'), { pos: [0.5, 0.5], scale: 1, rot: 0 }, 'tela cheia');
});

test('várias mídias selecionadas: o estilo vale para todas, sem posição, tempo e arquivo', () => {
  assert.deepEqual(sharedMediaPatch({ opacity: 0.5, blend: 'screen', cx: 0.2, cy: 0.1, mode: 'pip', start: 3, duration: 2, filename: 'a.png', rot: 15 }), { opacity: 0.5, blend: 'screen', rot: 15 });
});
