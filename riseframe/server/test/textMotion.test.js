import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { textLayerAt, textMotionPose, textMotionAt, textAnimDur, hasTextMotion, motionSlices, MOTION_PRESETS } from '../../shared/textMotion.js';
import { cleanTextLayers, shapeFrame, expandCounterLayers } from '../../shared/textLayers.js';
import { buildTextAss, textPoseAt } from '../src/pipeline/texts.js';
import { ffmpegPath } from '../src/pipeline/ffmpeg.js';
import { tmpDir } from '../testkit/tmp.js';

const near = (a, b, eps = 1e-3) => Math.abs(a - b) <= eps;

test('quadros-chave do texto: valor absoluto no tempo, com interpolação', () => {
  const l = { x: 0.5, y: 0.5, start: 2, end: 6, kf: { pos: [{ t: 0, v: [0.2, 0.5] }, { t: 2, v: [0.8, 0.5] }], scale: [{ t: 0, v: 1 }, { t: 2, v: 2 }], opacity: [{ t: 0, v: 1 }, { t: 1, v: 0.5 }] } };
  assert.ok(near(textLayerAt(l, 2).x, 0.2));
  assert.ok(near(textLayerAt(l, 3).x, 0.5), 'metade do caminho');
  assert.ok(near(textLayerAt(l, 9).x, 0.8), 'depois do último fica parado');
  assert.ok(near(textLayerAt(l, 3).scale, 1.5));
  const p = textMotionPose({ ...l, scale: 1, opacity: 1 }, 3);
  assert.ok(near(p.dx, 0) && near(p.scale, 1.5) && near(p.alpha, 0.5));
  // sem quadros-chave nem movimento: nada muda
  assert.deepEqual(textMotionPose({ x: 0.3, y: 0.4, start: 0, end: 2 }, 1), { dx: 0, dy: 0, scale: 1, rot: 0, alpha: 1 });
});

test('movimento contínuo do texto: os mesmos das mídias, com velocidade e intensidade', () => {
  assert.ok(MOTION_PRESETS.length >= 15);
  const l = { start: 0, end: 5, motion: 'spin', motionSpeed: 2, motionAmp: 1 };
  assert.ok(near(textMotionAt(l, 1).rot, 180), 'girar: 90°/s × velocidade 2');
  assert.ok(hasTextMotion(l));
  assert.ok(!hasTextMotion({ motion: 'none' }));
  const pulse = [0.25, 0.5, 1.5].map((t) => textMotionAt({ motion: 'pulse' }, t).scale);
  assert.ok(pulse.some((s) => s > 1.01) && pulse.some((s) => s < 0.99), 'pulsar: cresce e diminui');
});

test('duração da entrada/saída: escolhida (até metade da camada) ou 0,35 s', () => {
  assert.deepEqual(textAnimDur({ start: 0, end: 4 }), { inS: 0.35, outS: 0.35 });
  assert.deepEqual(textAnimDur({ start: 0, end: 4, animInDur: 1.2, animOutDur: 0.2 }), { inS: 1.2, outS: 0.2 });
  assert.equal(textAnimDur({ start: 0, end: 1, animInDur: 3 }).inS, 0.5, 'no máximo metade');
  // formas usam a mesma duração (prévia e render)
  const sh = { kind: 'shape', start: 0, end: 4, animIn: 'fade', animOut: 'fade', animInDur: 2 };
  assert.ok(near(shapeFrame(sh, 1).alpha, 0.5), 'fade de 2 s: na metade, 50%');
});

test('limpeza: guarda quadros-chave, movimento, durações e grupo do texto e da forma', () => {
  const [t, s] = cleanTextLayers([
    { text: 'Oi', start: 0, end: 3, kf: { rot: [{ t: 0, v: 0 }, { t: 1, v: 90 }] }, motion: 'float', motionSpeed: 9, motionAmp: 0.5, animInDur: 0.8, group: 'g1' },
    { kind: 'shape', start: 0, end: 3, motion: 'inexistente', animOutDur: 1, kf: { pos: [{ t: 0, v: [0.1, 0.2] }] } },
  ]);
  assert.equal(t.kf.rot.length, 2);
  assert.equal(t.motion, 'float');
  assert.equal(t.motionSpeed, 3, 'velocidade limitada');
  assert.equal(t.animInDur, 0.8);
  assert.equal(t.group, 'g1');
  assert.equal(s.motion, undefined, 'movimento desconhecido sai');
  assert.equal(s.animOutDur, 1);
  assert.deepEqual(s.kf.pos[0].v, [0.1, 0.2]);
});

test('fatias do render: cobrem a camada em passos de 1/15 s', () => {
  const sl = motionSlices({ start: 1, end: 2 });
  assert.equal(sl.length, 15);
  assert.equal(sl[0][0], 1);
  assert.equal(sl.at(-1)[1], 2);
  for (let k = 1; k < sl.length; k++) assert.equal(sl[k][0], sl[k - 1][1]);
});

test('pose do render = prévia: entrada (pop) + movimento + quadros-chave somados', () => {
  const l = { text: 'Oi', start: 0, end: 4, x: 0.5, y: 0.5, animIn: 'zoom', animOut: 'fade', kf: { pos: [{ t: 0, v: [0.5, 0.5] }, { t: 4, v: [0.9, 0.5] }] } };
  const p = textPoseAt(l, 0.175); // metade da entrada de 0,35 s
  assert.ok(near(p.scale, 0.8), `zoom na metade: ${p.scale}`);
  assert.ok(near(p.alpha, 0.5));
  assert.ok(near(p.dx, 0.0175), 'já andou um pouco pelo quadro-chave');
  const pEnd = textPoseAt(l, 3.9);
  assert.ok(pEnd.alpha < 0.5, 'saindo (fade)');
});

test('contador com motion: os passos contam o tempo da camada original', () => {
  const steps = expandCounterLayers([{ text: '100', count: true, start: 1, end: 5, motion: 'pulse' }]);
  assert.ok(steps.length > 3);
  assert.ok(steps.every((s) => s.motionStart === 1 && s.motionEnd === 5));
});

/** Um quadro (cinza) do ASS no instante t. */
function frameAt(ass, W, H, t) {
  const dir = tmpDir('rf-tmo-');
  try {
    const f = path.join(dir, 'a.ass');
    fs.writeFileSync(f, ass);
    const r = spawnSync(ffmpegPath, ['-v', 'error', '-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:d=3:r=25`, '-vf', `ass=${f}`, '-ss', String(t), '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 26 });
    assert.equal(r.status, 0, r.stderr.toString());
    return r.stdout;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
/** Centro (x, y) e quantidade dos pixels claros. */
function blob(buf, W, H) {
  let n = 0; let sx = 0; let sy = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (buf[y * W + x] > 128) { n++; sx += x; sy += y; }
  return { n, x: n ? sx / n : -1, y: n ? sy / n : -1 };
}

test('render: o texto anda pelo quadro seguindo os quadros-chave de posição', () => {
  const W = 320;
  const H = 240;
  const ls = cleanTextLayers([{ text: 'OI', start: 0, end: 3, x: 0.25, y: 0.5, size: 0.2, color: '#FFFFFF', stroke: false, animIn: 'none', animOut: 'none', kf: { pos: [{ t: 0, v: [0.25, 0.5] }, { t: 2, v: [0.75, 0.5] }] } }]);
  const ass = buildTextAss(ls, { width: W, height: H });
  assert.match(ass, /\\move\(/);
  const a = blob(frameAt(ass, W, H, 0.04), W, H);
  const b = blob(frameAt(ass, W, H, 1.0), W, H);
  const c = blob(frameAt(ass, W, H, 2.5), W, H);
  assert.ok(a.n > 50 && Math.abs(a.x - 80) < 12, `começo em x≈80: ${a.x}`);
  assert.ok(Math.abs(b.x - 160) < 12, `metade em x≈160: ${b.x}`);
  assert.ok(Math.abs(c.x - 240) < 12, `fim em x≈240: ${c.x}`);
});

test('render: escala por quadro-chave aumenta o texto e a opacidade some com ele', () => {
  const W = 320;
  const H = 240;
  const base = { text: 'OI', start: 0, end: 3, x: 0.5, y: 0.5, size: 0.15, color: '#FFFFFF', stroke: false, animIn: 'none', animOut: 'none' };
  const ass = buildTextAss(cleanTextLayers([{ ...base, kf: { scale: [{ t: 0, v: 1 }, { t: 2, v: 2 }] } }]), { width: W, height: H });
  const small = blob(frameAt(ass, W, H, 0.04), W, H).n;
  const big = blob(frameAt(ass, W, H, 2.2), W, H).n;
  assert.ok(big > small * 3, `dobrar a escala ≈ 4× a área: ${small} → ${big}`);
  const fade = buildTextAss(cleanTextLayers([{ ...base, kf: { opacity: [{ t: 0, v: 1 }, { t: 2, v: 0.1 }] } }]), { width: W, height: H });
  const bright = (buf) => buf.reduce((m, v) => Math.max(m, v), 0);
  assert.ok(bright(frameAt(fade, W, H, 2.2)) < 80, 'opacidade 10% no fim');
});

test('render: movimento contínuo (girar) e entrada mais longa saem no vídeo', () => {
  const W = 320;
  const H = 240;
  const ls = cleanTextLayers([{ text: 'I', start: 0, end: 3, x: 0.5, y: 0.5, size: 0.4, color: '#FFFFFF', stroke: false, animIn: 'none', animOut: 'none', motion: 'spin', motionSpeed: 1 }]);
  const ass = buildTextAss(ls, { width: W, height: H });
  // "I" em pé: alto e fino; depois de 1 s girando 90°: deitado
  const spread = (buf) => {
    let x0 = W; let x1 = 0; let y0 = H; let y1 = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (buf[y * W + x] > 128) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return { w: x1 - x0, h: y1 - y0 };
  };
  const s0 = spread(frameAt(ass, W, H, 0.02));
  const s1 = spread(frameAt(ass, W, H, 1.0));
  assert.ok(s0.h > s0.w * 2, `em pé: ${JSON.stringify(s0)}`);
  assert.ok(s1.w > s1.h * 2, `deitado: ${JSON.stringify(s1)}`);
  // entrada (fade) de 2 s: em 1 s ainda está pela metade
  const slow = buildTextAss(cleanTextLayers([{ text: 'OI', start: 0, end: 3, x: 0.5, y: 0.5, size: 0.2, color: '#FFFFFF', stroke: false, animIn: 'fade', animInDur: 2, animOut: 'none' }]), { width: W, height: H });
  const peak = (buf) => buf.reduce((m, v) => Math.max(m, v), 0);
  const mid = peak(frameAt(slow, W, H, 1.0));
  assert.ok(mid > 80 && mid < 190, `meio do fade de 2 s: ${mid}`);
});

test('render: texto com letras animadas, palavras, máquina de escrever e formas com motion — o libass aceita', () => {
  const layers = cleanTextLayers([
    { text: 'Letras', start: 0, end: 2, animIn: 'letras-mola', motion: 'float', shadow: true },
    { text: 'Duas palavras', start: 0, end: 2, animIn: 'palavras-subir', kf: { rot: [{ t: 0, v: 0 }, { t: 2, v: 30 }] } },
    { text: 'Digitando', start: 0, end: 2, animIn: 'typewriter', motion: 'wiggle', bg: true, bgColor: '#000000' },
    { kind: 'shape', start: 0, end: 2, x: 0.5, y: 0.5, w: 0.3, h: 0.1, reveal: 'left', motion: 'pulse', shadow: true },
    { kind: 'shape', shape: 'ellipse', start: 0, end: 2, x: 0.3, y: 0.3, w: 0.1, h: 0.1, kf: { pos: [{ t: 0, v: [0.3, 0.3] }, { t: 2, v: [0.7, 0.7] }] } },
  ]);
  const ass = buildTextAss(layers, { width: 540, height: 960 });
  const dir = tmpDir('rf-tmo-');
  try {
    const f = path.join(dir, 'all.ass');
    fs.writeFileSync(f, ass);
    const r = spawnSync(ffmpegPath, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=540x960:d=2', '-vf', `ass=${f}`, '-f', 'null', '-']);
    assert.equal(r.status, 0, r.stderr.toString());
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('animações prontas: entrada + movimento + saída válidos; salvar e aplicar a de um texto', async () => {
  const { ANIM_PRESETS, animOf, animPatch } = await import('../../shared/textMotion.js');
  const { TEXT_ANIMS_IN, TEXT_ANIMS_OUT } = await import('../../shared/textLayers.js');
  const { ELEMENT_MOTIONS } = await import('../../shared/elementMotion.js');
  assert.ok(ANIM_PRESETS.length >= 8);
  for (const p of ANIM_PRESETS) {
    assert.ok(TEXT_ANIMS_IN[p.patch.animIn], `${p.id} entrada`);
    assert.ok(TEXT_ANIMS_OUT[p.patch.animOut], `${p.id} saída`);
    assert.ok(ELEMENT_MOTIONS[p.patch.motion], `${p.id} movimento`);
    const [c] = cleanTextLayers([{ text: 'Oi', start: 0, end: 3, ...p.patch }]);
    assert.equal(c.motion, p.patch.motion);
  }
  const mine = animOf({ text: 'x', animIn: 'pop', motion: 'pulse', motionSpeed: 2, color: '#fff' });
  assert.deepEqual(mine, { animIn: 'pop', motion: 'pulse', motionSpeed: 2 });
  const patch = animPatch(mine);
  assert.equal(patch.animOut, 'none', 'aplicar limpa o que a animação não define');
  assert.equal(patch.motionAmp, undefined);
});

test('ritmo: batidas do áudio pelos picos e pulsos de escala nos instantes', async () => {
  const { beatTimes, pulseScaleKeys } = await import('../../shared/textMotion.js');
  // 10 s, 1000 picos: silêncio com golpes a cada 0,5 s
  const peaks = Array.from({ length: 1000 }, (_, i) => (i % 50 === 0 ? 1 : 0.05));
  const beats = beatTimes(peaks, 10, { from: 1, to: 4 });
  assert.deepEqual(beats, [1, 1.5, 2, 2.5, 3, 3.5, 4]);
  assert.deepEqual(beatTimes([], 10), []);
  const tr = pulseScaleKeys({ start: 1, end: 4, scale: 1 }, [1.5, 2.5, 3.5], { amount: 1.2, back: 0.2 });
  const at = (t) => tr.find((k) => Math.abs(k.t - t) < 1e-6)?.v;
  assert.equal(at(0), 1);
  assert.equal(at(0.5), 1.2, 'pico no instante da batida');
  assert.equal(at(0.7), 1, 'volta à base');
  assert.ok(tr.length <= 160);
  // passa pela limpeza com muitos quadros (texto aceita até 160)
  const many = pulseScaleKeys({ start: 0, end: 60, scale: 1 }, Array.from({ length: 80 }, (_, i) => 0.5 + i * 0.7));
  const [c] = cleanTextLayers([{ text: 'Oi', start: 0, end: 60, kf: { scale: many } }]);
  assert.ok(c.kf.scale.length > 30, `mais que o limite das mídias: ${c.kf.scale.length}`);
});

test('alinhar e distribuir várias camadas pelos centros', async () => {
  const { alignLayers } = await import('../../shared/textMotion.js');
  const items = [{ key: 'a', x: 0.2, y: 0.3 }, { key: 'b', x: 0.6, y: 0.5 }, { key: 'c', x: 0.4, y: 0.9 }];
  assert.deepEqual(alignLayers(items, 'h-center').a, { x: 0.4, y: 0.3 });
  assert.equal(alignLayers(items, 'v-center').c.y, 0.5667);
  const sc = alignLayers(items, 'screen');
  assert.ok(near(sc.a.x, 0.3) && near(sc.b.x, 0.7) && near(sc.a.y, 0.2) && near(sc.c.y, 0.8));
  const dh = alignLayers([{ key: 'a', x: 0.1, y: 0 }, { key: 'b', x: 0.15, y: 0 }, { key: 'c', x: 0.9, y: 0 }], 'dist-h');
  assert.equal(dh.b.x, 0.5);
  assert.deepEqual(alignLayers([{ key: 'a', x: 0.1, y: 0.1 }], 'h-center'), {});
});

test('caminho do movimento: amostras da trajetória e os quadros de posição', async () => {
  const { motionPath } = await import('../../shared/textMotion.js');
  assert.equal(motionPath({ kf: { pos: [{ t: 0, v: [0.1, 0.1] }] } }), null);
  const p = motionPath({ kf: { pos: [{ t: 0, v: [0.1, 0.2] }, { t: 2, v: [0.9, 0.2] }] } }, 4);
  assert.equal(p.pts.length, 5);
  assert.deepEqual(p.pts[2], [0.5, 0.2]);
  assert.deepEqual(p.keys.map((k) => k.i), [0, 1]);
});

test('caminho curvo: alças Bezier no quadro de posição (texto guarda, mídia não)', async () => {
  const { toggleCurveKey, setCurveHandle, motionPath } = await import('../../shared/textMotion.js');
  const { cleanLayerKf, kfValue, upsertKey } = await import('../../shared/layerKeys.js');
  const tr = [{ t: 0, v: [0.2, 0.5] }, { t: 2, v: [0.8, 0.5] }];
  // ligar a curva na ponta: alça inclinada, o meio do caminho sai da reta
  const c = toggleCurveKey(tr, 0);
  assert.ok(c[0].so && !c[0].si);
  assert.ok(Math.abs(kfValue(c, 1)[1] - 0.5) > 0.02, `saiu da reta: ${kfValue(c, 1)}`);
  assert.deepEqual(kfValue(c, 0), [0.2, 0.5], 'as pontas continuam nos quadros');
  assert.deepEqual(kfValue(c, 2), [0.8, 0.5]);
  // alça manual: sobe 0,3 e chega descendo 0,3 → curva em arco com pico em y≈0,275 no meio
  const arc = setCurveHandle(setCurveHandle(tr, 0, 'so', [0, -0.3]), 1, 'si', [0, -0.3]);
  assert.ok(near(kfValue(arc, 1)[1], 0.275) && near(kfValue(arc, 1)[0], 0.5));
  // espelhar: com as duas alças, mexer numa ajusta a outra
  const mid = toggleCurveKey([...tr.slice(0, 1), { t: 1, v: [0.5, 0.2] }, tr[1]], 1);
  assert.deepEqual(mid[1].si, [-0.1, 0]);
  assert.deepEqual(mid[1].so, [0.1, 0]);
  const moved = setCurveHandle(mid, 1, 'so', [0.1, 0.05]);
  assert.deepEqual(moved[1].si, [-0.1, -0.05]);
  assert.deepEqual(setCurveHandle(mid, 1, 'so', [0.1, 0.05], true)[1].si, mid[1].si, 'livre: o outro lado fica');
  // desligar tira as alças
  assert.ok(!toggleCurveKey(c, 0)[0].so);
  // limpeza: texto guarda as alças; mídia (render linear do FFmpeg) não
  assert.deepEqual(cleanLayerKf({ pos: arc }, 160, { curves: true }).pos[0].so, [0, -0.3]);
  assert.equal(cleanLayerKf({ pos: arc }).pos[0].so, undefined);
  const [txt] = cleanTextLayers([{ text: 'Oi', start: 0, end: 3, kf: { pos: arc } }]);
  assert.deepEqual(txt.kf.pos[1].si, [0, -0.3]);
  // trocar o valor do quadro (arrastar na prévia) mantém as alças
  assert.deepEqual(upsertKey(arc, 0, [0.3, 0.5])[0].so, [0, -0.3]);
  // o caminho desenhado segue a curva e traz as alças
  const mp = motionPath({ kf: { pos: arc } }, 4);
  assert.ok(near(mp.pts[2][1], 0.275));
  assert.deepEqual(mp.keys[0].so, [0, -0.3]);
});

test('render: o texto faz a curva do caminho (sobe no meio)', () => {
  const W = 320;
  const H = 240;
  const ls = cleanTextLayers([{ text: 'OI', start: 0, end: 3, x: 0.25, y: 0.7, size: 0.2, color: '#FFFFFF', stroke: false, animIn: 'none', animOut: 'none',
    kf: { pos: [{ t: 0, v: [0.25, 0.7], so: [0, -0.5] }, { t: 2, v: [0.75, 0.7], si: [0, -0.5] }] } }]);
  const ass = buildTextAss(ls, { width: W, height: H });
  const a = blob(frameAt(ass, W, H, 0.04), W, H);
  const b = blob(frameAt(ass, W, H, 1.0), W, H);
  assert.ok(Math.abs(a.y - 168) < 14, `começo em y≈168: ${a.y}`);
  // meio da Bezier: y = 0,7 − 0,75×0,5 = 0,325 → 78 px
  assert.ok(Math.abs(b.x - 160) < 12 && Math.abs(b.y - 78) < 14, `meio no alto da curva (160, 78): ${b.x}, ${b.y}`);
});

test('editar várias camadas juntas: só o estilo passa para as outras', async () => {
  const { sharedPatch } = await import('../../shared/textMotion.js');
  assert.deepEqual(sharedPatch({ color: '#FF0000', font: 'Inter', x: 0.2, y: 0.3, text: 'novo', kf: {}, start: 1, end: 2 }), { color: '#FF0000', font: 'Inter' });
  assert.deepEqual(sharedPatch({ motion: 'float', animIn: 'fade' }), { motion: 'float', animIn: 'fade' });
});
