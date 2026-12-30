// Os modelos de motion com palco próprio: cada um desenha o seu fundo, com a pessoa dentro da arte e a palavra atrás dela.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { STAGE_FONT_FILES, STAGE_LOOKS, STAGE_OF, toneCss, toneVf } from '../../shared/performanceStages.js';
import { ALL_LOOKS, drawPerformance, growMask, headOf, headPlace, headTrack, typicalHead } from '../../shared/performanceDraw.js';
import { editPerformance, isPerformance, performanceCaption, performanceLookOf, performancePlan } from '../../shared/performancePlan.js';
import { KINETIC_THEMES } from '../../shared/kinetic.js';
import { drawExplainer, previewScene } from '../../shared/motionEngine.js';
import { registerFonts } from '../src/pipeline/motionRender.js';
import { elementFile } from '../src/pipeline/elements.js';
import { parseOptions } from '../src/routes/jobs.js';

const say = (list) => list.map(([t, text]) => ({ start: t, end: t + text.split(' ').length * 0.32, text, words: text.split(' ').map((word, i) => ({ word, start: +(t + i * 0.32).toFixed(2), end: +(t + i * 0.32 + 0.28).toFixed(2) })) }));
const SEGS = say([[0.3, 'Você ainda vai ser rei.'], [3, 'Quando tiver a chance de ganhar dinheiro, pensa bem.'], [7, 'Tem uma meta que não aparece no papel.'], [11, 'Líder não grita.'], [12.4, 'Líder ensina com calma.'], [15.5, 'Me siga para mais dicas.']]);
const FACE = { x: 0.5, y: 0.35, h: 0.34 };
const W = 216; const H = 384;
const pixels = (c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
/** Um "vídeo" azul com uma pessoa verde e o recorte dela. */
function person(w = W, h = H) {
  const shape = (g) => { g.beginPath(); g.ellipse(w * 0.5, h * 0.3, w * 0.24, h * 0.17, 0, 0, 7); g.fill(); g.fillRect(w * 0.2, h * 0.45, w * 0.6, h * 0.55); };
  const pic = createCanvas(w, h); const p = pic.getContext('2d');
  p.fillStyle = '#1030c0'; p.fillRect(0, 0, w, h); p.fillStyle = '#20d040'; shape(p);
  const mask = createCanvas(w, h); shape(mask.getContext('2d'));
  const layer = createCanvas(w, h).getContext('2d');
  return { W: w, H: h, frame: () => pic, mask: () => mask, head: () => ({ top: 0.13, cx: 0.5, h: 0.36 }), image: () => null,
    layer: (k) => { layer.setTransform(1, 0, 0, 1, 0, 0); layer.globalCompositeOperation = 'source-over'; layer.globalAlpha = 1; layer.clearRect(0, 0, w, h); layer.scale(k, k); return layer; } };
}

test('todo modelo do seletor usa a direção nova (menos o Corte de podcast e o Premium com IA)', () => {
  for (const id of Object.keys(KINETIC_THEMES)) assert.equal(isPerformance(id), !['podcast', 'premium-ia'].includes(id), id);
  for (const [theme, look] of Object.entries(STAGE_OF)) { assert.ok(KINETIC_THEMES[theme], theme); assert.ok(STAGE_LOOKS[look], look); assert.equal(performanceLookOf(theme, 'neon', SEGS), look); }
  assert.equal(new Set(Object.values(STAGE_LOOKS).map((l) => l.stage)).size, Object.keys(STAGE_LOOKS).length, 'cada um com o seu fundo');
  for (const [, f] of STAGE_FONT_FILES) assert.ok(fs.existsSync(new URL(`../assets/fonts/${f}`, import.meta.url)), f);
  assert.deepEqual(performanceCaption({ captionTemplate: 'clean' }, 'reel'), { captionTemplate: 'reel' });
});

test('cada modelo: fundo próprio, a pessoa na frente da palavra e nada vazio, em pé e deitado', () => {
  registerFonts();
  const seen = new Map();
  for (const look of Object.keys(STAGE_LOOKS)) {
    const plan = performancePlan({ segments: SEGS, dur: 18, face: FACE, look });
    for (const [w, h] of [[W, H], [H, W]]) for (const sc of plan.scenes) for (const t of [sc.start + 0.02, (sc.start + sc.end) / 2, sc.end - 0.05]) {
      const c = createCanvas(w, h);
      drawPerformance(c.getContext('2d'), sc, t, person(w, h));
      assert.ok(!pixels(c).some(Number.isNaN), `${look} ${sc.beats[0].type}`);
    }
    const art = plan.scenes.filter((s) => s.beats[0].type === 'pf-art');
    assert.ok(art.length <= 1, `${look}: a pessoa entra na arte no máximo uma vez`);
    const sc = { ...plan.scenes[0], beats: [editPerformance(plan.scenes[0].beats[0], { type: 'pf-art' })] };
    const c = createCanvas(W, H);
    drawPerformance(c.getContext('2d'), sc, sc.beats[0].data.bigAt + 0.7, person());
    const d = pixels(c);
    const at = (x, y) => [...d.slice((Math.floor(y) * W + Math.floor(x)) * 4, (Math.floor(y) * W + Math.floor(x)) * 4 + 4)];
    assert.ok(at(W / 2, H * 0.45)[3] > 250 && at(4, H * 0.3)[3] > 250, `${look}: a tela é do modelo`);
    const face = at(W / 2, H * 0.44);
    assert.ok(face[1] > face[2] + 20 && face[1] > face[0], `${look}: o rosto por cima de tudo (${face})`);
    seen.set(look, at(6, H * 0.3).slice(0, 3).join());
  }
  assert.ok(new Set(seen.values()).size >= 14, `fundos diferentes: ${[...seen.values()].join(' | ')}`);
});

test('o objeto de verdade só entra quando a frase fala dele', () => {
  const plan = performancePlan({ segments: SEGS, dur: 18, face: FACE, look: 'st-retro' });
  const els = plan.scenes.map((s) => s.beats[0]).filter((b) => b.data.element);
  for (const b of els) { assert.match(b.data.element, /^real\//); assert.ok(elementFile(b.data.element), b.data.element); assert.ok(['pf-object', 'pf-slam'].includes(b.type)); }
  assert.ok(els.some((b) => b.type === 'pf-object'));
  assert.ok(performancePlan({ segments: SEGS, dur: 18, face: FACE, look: 'impacto' }).scenes.every((s) => !s.beats[0].data.element));
  const back = parseOptions({ kinetic: true, kineticTheme: 'retro', motionScenes: plan.scenes }).motionScenes;
  assert.deepEqual(back.map((s) => [s.beats[0].data.look, s.beats[0].data.element, s.beats[0].data.cx]), plan.scenes.map((s) => [s.beats[0].data.look, s.beats[0].data.element, s.beats[0].data.cx]));
  assert.equal(parseOptions({ motionScenes: [{ ...plan.scenes[0], beats: [{ ...plan.scenes[0].beats[0], data: { look: 'st-retro', element: '../../etc/passwd' } }] }] }).motionScenes[0].beats[0].data.element, undefined);
  assert.equal(editPerformance(plan.scenes[0].beats[0], { look: 'st-vox' }).data.look, 'st-vox');
});

test('a cabeça é achada no recorte, em qualquer lugar e tamanho, e trazida para o lugar da arte', () => {
  const draw = (cx, top, w) => { const c = createCanvas(256, 256); const g = c.getContext('2d'); const h = (w * 1.3 * 9) / 16; g.beginPath(); g.ellipse(cx * 256, (top + h / 2) * 256, (w / 2) * 256, (h / 2) * 256, 0, 0, 7); g.fill(); g.fillRect((cx - w) * 256, (top + h * 0.95) * 256, w * 512, 256); g.fillRect(3, 3, 6, 6); return pixels(c).filter((_, i) => i % 4 === 3); };
  for (const [cx, top, w] of [[0.5, 0.1, 0.5], [0.3, 0.5, 0.25], [0.7, 0.3, 0.2]]) {
    const h = headOf(draw(cx, top, w), 256, 9 / 16);
    assert.ok(Math.abs(h.top - top) < 0.03 && Math.abs(h.cx - cx) < 0.04, JSON.stringify([cx, top, h]));
    const p = headPlace(h);
    const y = p.y + h.top * p.f;
    assert.ok(y > 0.2 && y < 0.42, `topo da cabeça em ${y.toFixed(2)}`);
    assert.ok(p.y <= 0.35 && p.y + p.f >= 0.94, 'o pé da imagem não aparece');
  }
  assert.equal(headOf(new Uint8Array(65536), 256, 0.5625), null);
  assert.equal(typicalHead([null, { top: 1, cx: 1, h: 1 }, { top: 2, cx: 2, h: 2 }, { top: 9, cx: 9, h: 9 }]).top, 2);
  // corte no meio da cena: uma medida para cada plano, e um quadro falho não vira corte
  const A = { top: 0.5, cx: 0.5, h: 0.2 }; const B = { top: 0.1, cx: 0.4, h: 0.4 };
  const at = headTrack([A, A, A, B, A, A, A, A, B, B, B, null, B, B], 10, 3);
  assert.deepEqual([3, 3.3, 3.7, 3.8, 4.3, 9].map((t) => at(t).top), [0.5, 0.5, 0.5, 0.1, 0.1, 0.1]);
  assert.equal(headTrack([], 10)(1), null);
  const m = new Uint8Array(100); m[55] = 200;
  assert.equal(growMask(m, 10, 1).filter((v) => v === 200).length, 9);
});

test('a cor da pessoa é a mesma na prévia (CSS) e no vídeo (FFmpeg)', () => {
  for (const [id, l] of Object.entries(STAGE_LOOKS)) if (l.tone) { assert.match(toneCss(l.tone), /^grayscale\(/, id); assert.match(toneVf(l.tone), /^hue=s=0?\.?\d/, id); }
  assert.equal(toneVf(null), '');
});

test('Motion Design: a cena nasce de um disco que cresce, e o vídeo volta crescendo de dentro dela', () => {
  const plan = performancePlan({ segments: SEGS, dur: 18, face: FACE, look: 'st-design' });
  const sc = plan.scenes.find((s) => s.beats[0].type === 'pf-slam' || s.beats[0].type === 'pf-versus');
  const alpha = (t, x, y) => { const c = createCanvas(W, H); drawPerformance(c.getContext('2d'), sc, t, { W, H, image: () => null }); return c.getContext('2d').getImageData(Math.floor(x), Math.floor(y), 1, 1).data[3]; };
  assert.ok(alpha(sc.start + 0.06, W / 2, H * 0.47) > 200 && alpha(sc.start + 0.06, 3, 3) === 0, 'disco pequeno no centro');
  assert.ok(alpha(sc.start + 0.6, 3, 3) > 250, 'cobriu a tela');
  const near = sc.end - 0.08;
  for (const [x, y] of [[W / 2, H * 0.46], [W * 0.75, H * 0.46], [W * 0.25, H * 0.46], [W / 2, H * 0.6]]) assert.ok(alpha(near, x, y) < 10, `o vídeo aparece em ${x},${y}`);
  assert.ok(alpha(near, 3, 3) > 200);
});

test('miniatura de cada modelo desenha com o mesmo motor', () => {
  for (const id of Object.keys(KINETIC_THEMES).filter(isPerformance)) {
    const s = previewScene(id);
    assert.ok(ALL_LOOKS[s.beats[0].data.look], id);
    const c = createCanvas(108, 192);
    drawExplainer(c.getContext('2d'), s, 2, person(108, 192));
    assert.ok(pixels(c).some((v, i) => i % 4 === 3 && v > 200), id);
  }
});
