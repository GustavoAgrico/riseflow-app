// "Alta performance": a direção (o que entra e quando), o desenho, o recorte da pessoa, a edição da cena e o render.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import { listRuns, readClauses, cleanPerformanceData, editPerformance, faceInFrame, isPerformance, lookFor, mapPerformance, performanceCaption, performanceLookOf, performancePlan, PERFORMANCE_BEATS, PERFORMANCE_BEAT_LABELS } from '../../shared/performancePlan.js';
import { ALL_LOOKS, drawPerformance, PERFORMANCE_FONT_FILES, PERFORMANCE_LOOKS } from '../../shared/performanceDraw.js';
import { registerFonts } from '../src/pipeline/motionRender.js';
import { remapMotionScenes } from '../src/pipeline/timeline.js';
import { parseOptions } from '../src/routes/jobs.js';
import fs from 'node:fs';

const say = (list) => list.map(([t, text]) => { const ws = text.split(' '); return { start: t, end: t + ws.length * 0.32, text, words: ws.map((word, i) => ({ word, start: +(t + i * 0.32).toFixed(2), end: +(t + i * 0.32 + 0.28).toFixed(2) })) }; });
const SEGS = say([[0.6, 'Davi ainda ia ser rei,'], [2.6, 'mas ele não ia chegar lá passando por cima de ninguém.'], [6.6, 'O jeito que você sobe é o jeito que você vai liderar.'],
  [11, 'Tem uma meta que não aparece no papel.'], [14.4, 'O que você faz quando tiver a chance de revidar?'], [18.6, 'Faturei 50 mil em 30 dias.'], [21.6, 'Líder não grita.'], [22.8, 'Líder combina e cobre.'], [25.4, 'Me siga para mais conteúdos como esse.']]);
const FACE = { x: 0.5, y: 0.35, h: 0.38 };
const plan = performancePlan({ segments: SEGS, dur: 28.5, face: FACE, look: 'st-editorial' }); // o modelo com a pessoa na arte
const beat = (type) => plan.scenes.find((s) => s.beats[0].type === type)?.beats[0];

test('a direção: algo novo sempre, a palavra na hora em que é dita e nada por cima de nada', () => {
  assert.ok(plan.report.maxStill <= 3.2, `parado ${plan.report.maxStill} s`);
  assert.ok(plan.report.per10 >= 6, `${plan.report.per10} novidades por 10 s`);
  assert.equal(plan.scenes[0].start, 0, 'o gancho entra no primeiro quadro');
  for (let i = 1; i < plan.scenes.length; i += 1) assert.ok(plan.scenes[i].start >= plan.scenes[i - 1].end - 0.001, 'as cenas não se cruzam');
  const said = SEGS.flatMap((s) => s.words);
  for (const sc of plan.scenes.slice(1)) for (const w of sc.beats[0].words) {
    const real = said.filter((x) => x.word.replace(/[,.?!]/g, '') === w.w.replace(/[?!]/g, '')).map((x) => x.start);
    assert.ok(real.some((t) => w.t >= t - 0.1 && w.t <= Math.max(t, sc.start + 0.4) + 0.05), `${w.w} entra na fala`);
  }
  for (const sc of plan.scenes) { const last = Math.max(...sc.beats[0].words.map((w) => w.t), sc.beats[0].data.bigAt || 0); assert.ok(sc.end - last >= 0.45, `${sc.beats[0].data.text}: a última palavra dá tempo de ler`); }
});

test('cada frase vira a cena que combina com ela', () => {
  assert.equal(beat('pf-behind').data.big, 'rei');
  assert.equal(beat('pf-count').data.num, '50');
  assert.deepEqual([beat('pf-versus').data.no.map((w) => w.w).join(' '), beat('pf-versus').data.yes.map((w) => w.w).join(' ')], ['Líder não grita', 'Líder combina e cobre']);
  assert.notEqual(beat('pf-versus').data.yesKey, 'Líder', 'a virada destaca o que muda');
  assert.equal(beat('pf-cta').data.label, 'Seguir');
  assert.ok(['pf-slam', 'pf-box', 'pf-object', 'pf-art'].some(beat), 'uma frase enche a tela');
  for (const sc of plan.scenes) assert.ok(!/^(que|de|não|tiver|por|você|uma?)$/i.test(sc.beats[0].data.keyword), `palavra forte de verdade: ${sc.beats[0].data.keyword}`);
});

test('as cenas variam como nas referências: nenhuma igual à vizinha e a pessoa quase sempre limpa na tela', () => {
  for (const look of ['impacto', 'st-editorial', 'st-vox', 'st-neon']) {
    const p = performancePlan({ segments: SEGS, dur: 28.5, face: FACE, look, amount: 'muitos' });
    const kinds = p.scenes.map((s) => s.beats[0].type);
    for (let i = 1; i < kinds.length; i += 1) assert.ok(kinds[i] !== kinds[i - 1] || kinds[i] === 'pf-stack', `${look}: ${kinds}`);
    assert.ok(new Set(kinds).size >= Math.min(5, kinds.length - 3), `${look}: ${kinds}`);
    // pedido do dono: rosto com elemento atrás ou em volta, só no Editorial P&B
    if (look === 'st-editorial') assert.ok(kinds.includes('pf-behind') && kinds.filter((k) => k === 'pf-art').length <= 1, `${look}: ${kinds}`);
    else assert.ok(!kinds.some((k) => ['pf-art', 'pf-behind', 'pf-ring'].includes(k)), `${look}: a pessoa fica limpa (${kinds})`);
    assert.ok(p.scenes.filter((s) => s.beats[0].type === 'pf-behind').every((s) => s.beats[0].data.plain), 'atrás da cabeça: o vídeo como ele é');
    const cover = p.scenes.filter((s) => !s.soft && s.beats[0].type !== 'pf-behind').reduce((a, s) => a + s.end - s.start, 0);
    assert.ok(cover < 28.5 * 0.5, `${look}: ${cover.toFixed(1)} s sem a pessoa`);
  }
});

test('um modelo só tem a pessoa recortada; a tela cheia entra e sai varrendo', () => {
  assert.deepEqual(Object.entries(ALL_LOOKS).filter(([, l]) => l.person).map(([k]) => k), ['st-editorial']);
  registerFonts();
  const words = [{ w: 'por', t: 0, s: 0 }, { w: 'cima', t: 0, s: 1 }, { w: 'ninguém', t: 0, s: 2 }];
  for (const look of Object.keys(ALL_LOOKS).filter((l) => l.startsWith('st-'))) for (const poster of [0, 1, 2]) {
    const c = createCanvas(216, 384); const ctx = c.getContext('2d');
    const sc = { start: 0, end: 2, over: true, beats: [{ type: 'pf-slam', start: 0, end: 2, words, data: { look, keyword: 'ninguém', text: 'por cima ninguém', index: 1, poster } }] };
    const cover = (t) => { drawPerformance(ctx, sc, t, { W: 216, H: 384, image: () => null }); const d = ctx.getImageData(0, 0, 216, 384).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 200) n += 1; return n / (216 * 384); };
    assert.ok(cover(1) > 0.995, `${look} ${poster}: cobre a tela`);
    assert.ok(cover(0.02) < 0.9, `${look} ${poster}: entra abrindo (${cover(0.02).toFixed(2)})`);
    assert.ok(cover(1.97) < 0.9, `${look} ${poster}: sai abrindo (${cover(1.97).toFixed(2)})`);
  }
});

test('frases irmãs viram lista; sujeito repetido e frases de sentenças diferentes, não', () => {
  const list = (l) => listRuns(readClauses(say(l))).map((r) => r.list.map((c) => c.text));
  assert.deepEqual(list([[0, 'Quando o chefe for injusto,'], [2, 'quando o colega puxar o tapete,'], [4.2, 'olhe para dentro.']]), [['Quando o chefe for injusto,', 'quando o colega puxar o tapete,']]);
  assert.deepEqual(list([[0, 'o jeito que você sobe,'], [1.8, 'o jeito que você lidera.']]), []);
  assert.deepEqual(list([[0, 'Quando tiver a chance?'], [1.6, 'Quando o chefe gritar.']]), []);
  const p = performancePlan({ segments: say([[0.3, 'Você precisa ouvir isto agora.'], [4, 'Quando o chefe for injusto,'], [6, 'quando o colega puxar o tapete,'], [8.4, 'respira e pensa.']]), dur: 12, face: FACE });
  const b = p.scenes.find((s) => s.beats[0].type === 'pf-list').beats[0];
  assert.deepEqual([b.data.title, b.data.items.map((x) => x.w)], ['Quando', ['o chefe for injusto', 'o colega puxar o tapete']]);
  const e = editPerformance(b, { text: 'fé / coragem / amor' });
  assert.deepEqual(e.data.items.map((x) => x.w), ['fé', 'coragem', 'amor']);
});

test('sem rosto no vídeo não há palavra atrás da cabeça; rosto grande faz a imagem recuar', () => {
  assert.ok(performancePlan({ segments: SEGS, dur: 28.5 }).scenes.every((s) => !['pf-behind', 'pf-art', 'pf-ring'].includes(s.beats[0].type)));
  assert.ok(beat('pf-behind').data.fit < 0.95);
  const small = performancePlan({ segments: SEGS, dur: 28.5, face: { x: 0.5, y: 0.5, h: 0.12 }, look: 'st-editorial' }).scenes[0].beats[0];
  assert.equal(small.data.fit, 1);
  assert.deepEqual(performancePlan({ segments: [], dur: 10 }).scenes, []);
});

test('câmera: quadros-chave em ordem, com zoom que muda a cada plano e sem mostrar borda', () => {
  for (let i = 1; i < plan.keys.length; i += 1) assert.ok(plan.keys[i].t >= plan.keys[i - 1].t);
  for (const k of plan.keys) { assert.ok(k.scale >= 1 && k.scale < 1.8); assert.ok(Math.abs(k.x) <= (k.scale - 1) / 2 + 0.002 && Math.abs(k.y) <= (k.scale - 1) / 2 + 0.002); }
  for (let i = 1; i < plan.shots.length; i += 1) assert.ok(Math.abs(plan.shots[i].scale - plan.shots[i - 1].scale) > 0.03);
});

test('visual: pelo tema, pela escolha ou pela fala; o rosto acompanha o formato final; legenda só onde ninguém mexeu', () => {
  assert.ok(isPerformance('premium-total') && isPerformance('criador') && !isPerformance('podcast'));
  assert.equal(performanceLookOf('criador', 'neon', SEGS), 'criador');
  assert.equal(performanceLookOf('premium-total', 'neon', SEGS), 'neon');
  assert.equal(performanceLookOf('premium-total', 'auto', SEGS), lookFor(SEGS));
  assert.equal(lookFor(say([[0, 'Aumente as vendas da sua empresa e ganhe mais dinheiro com clientes']])), 'impacto');
  assert.deepEqual(faceInFrame({ x: 0.7, y: 0.3, h: 0.3 }, 16 / 9, 9 / 16), { x: 0.5, y: 0.3, h: 0.3 });
  assert.equal(faceInFrame({ x: 0.7, y: 0.3, h: 0.3 }, 9 / 16, 16 / 9), null);
  assert.equal(performanceCaption({ captionTemplate: 'clean' }).captionScale, 0.62);
  assert.deepEqual(performanceCaption({ captionTemplate: 'tiktok' }), {});
  assert.equal(performanceCaption({ captionTemplate: 'clean', captionPosition: 'top' }).captionPosition, undefined);
});

test('a cena editada: outro texto, outra palavra forte, outro tipo', () => {
  const b = beat('pf-behind');
  const k = editPerformance(b, { keyword: 'ser' });
  assert.deepEqual([k.data.big, k.words.filter((w) => w.pre).length], ['ser', b.words.filter((w) => w.pre).length - 1]);
  const v = editPerformance(b, { type: 'pf-versus', text: 'gritar / ensinar com calma' });
  assert.deepEqual([v.type, v.data.no.length, v.data.yes.length], ['pf-versus', 1, 3]);
  assert.equal(editPerformance(b, { type: 'pf-versus' }).type, 'pf-stack', 'sem os dois lados não há comparação');
  assert.equal(editPerformance(b, { type: 'pf-count' }).type, 'pf-stack', 'sem número não há contador');
  const back = editPerformance(editPerformance(b, { type: 'pf-slam' }), { type: 'pf-behind' });
  assert.equal(back.data.big, b.data.big);
  assert.deepEqual(Object.keys(PERFORMANCE_BEAT_LABELS), PERFORMANCE_BEATS);
});

test('corte e arrasto levam todos os tempos; a cena que caiu num corte some', () => {
  const sc = plan.scenes.find((s) => s.beats[0].type === 'pf-versus');
  const m = mapPerformance(sc, (t) => t + 2);
  assert.ok(Math.abs(m.beats[0].data.strike - sc.beats[0].data.strike - 2) < 0.002 && Math.abs(m.beats[0].data.yes[0].t - sc.beats[0].data.yes[0].t - 2) < 0.002);
  const cut = remapMotionScenes(plan.scenes, [{ start: 0, end: 4 }, { start: 21, end: 28.5 }]);
  assert.ok(cut.length < plan.scenes.length && cut.every((s) => s.beats.length));
  assert.ok(cut.some((s) => s.beats[0].type === 'pf-versus' && s.start < 6));
});

test('o servidor aceita as cenas do editor e joga fora o que não conhece', () => {
  const o = parseOptions({ kinetic: true, kineticTheme: 'premium-total', performanceLook: 'neon', motionScenes: plan.scenes });
  assert.equal(o.performanceLook, 'neon');
  assert.equal(o.motionScenes.length, plan.scenes.length);
  const strip = (l) => JSON.parse(JSON.stringify(l.map((s) => ({ type: s.beats[0].type, big: s.beats[0].data.big, fit: s.beats[0].data.fit, w: s.beats[0].words }))));
  assert.deepEqual(strip(o.motionScenes), strip(plan.scenes));
  assert.equal(parseOptions({ performanceLook: 'x' }).performanceLook, 'auto');
  assert.deepEqual(cleanPerformanceData({ look: '__proto__', big: 'a<b', evil: 1 }, PERFORMANCE_LOOKS), { big: 'a b' });
});

test('desenho: transparente onde não há nada, a palavra na cor do visual e a pessoa na frente', () => {
  registerFonts();
  for (const [, f] of PERFORMANCE_FONT_FILES) assert.ok(fs.existsSync(new URL(`../assets/fonts/${f}`, import.meta.url)), f);
  const W = 270; const H = 480;
  const c = createCanvas(W, H); const ctx = c.getContext('2d');
  const count = (f) => { const d = ctx.getImageData(0, 0, W, H).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (f(d[i], d[i + 1], d[i + 2], d[i + 3])) n += 1; return n; };
  const yellow = (r, g, b, a) => a > 200 && r > 200 && g > 160 && b < 90;
  for (const type of PERFORMANCE_BEATS) for (const wh of [[270, 480], [480, 270]]) {
    const sc = plan.scenes.find((s) => s.beats[0].type === type) || { ...plan.scenes[0], beats: [editPerformance(plan.scenes[0].beats[0], { type })] };
    [c.width, c.height] = wh;
    drawPerformance(ctx, sc, sc.end - 0.3, { W: wh[0], H: wh[1] });
    const d = ctx.getImageData(0, 0, ...wh).data;
    assert.ok(d.some((v, i) => i % 4 === 3 && v > 200), `${type} ${wh}: desenha`);
  }
  [c.width, c.height] = [W, H];
  const sc = { ...plan.scenes[0], beats: [{ ...plan.scenes[0].beats[0], data: { ...plan.scenes[0].beats[0].data, look: 'impacto', fit: 1, headTop: 0.25 } }] };
  drawPerformance(ctx, sc, 1.5, { W, H });
  const free = count(yellow);
  assert.ok(free > 1500, `palavra amarela: ${free}`);
  assert.equal(ctx.getImageData(W / 2, H * 0.6, 1, 1).data[3] < 60, true, 'o meio continua transparente');
  const layer = createCanvas(W, H).getContext('2d');
  const mask = createCanvas(W, H); mask.getContext('2d').fillRect(W * 0.3, H * 0.05, W * 0.4, H);
  drawPerformance(ctx, sc, 1.5, { W, H, mask: () => mask, layer: (k) => { layer.setTransform(1, 0, 0, 1, 0, 0); layer.globalCompositeOperation = 'source-over'; layer.globalAlpha = 1; layer.clearRect(0, 0, W, H); layer.scale(k, k); return layer; } });
  assert.ok(count(yellow) < free * 0.75, `a pessoa cobre a palavra ${free} ${count(yellow)}`);
  assert.ok(ctx.getImageData(W / 2, H * 0.2, 1, 1).data[3] < 20, 'nada por cima da pessoa');
});
