// Motion v1.148: estilos das referências novas (pasta do Drive, dez/2026) — Monocromo editorial,
// Neon escuro, Editorial claro (palavra-fantasma) e Colagem retrô — e o "Premium — todas as
// referências", que escolhe o estilo de cada cena pela fala.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { explainerPlan, drawExplainer, MOTION_STYLES, MIX_STYLE, previewScene } from '../../shared/motionEngine.js';
import { STYLE_BEATS, MIX_STYLES, mixStyleFor, phraseMood } from '../../shared/motionStyles.js';
import { KINETIC_THEMES } from '../../shared/kinetic.js';
import { parseOptions } from '../src/routes/jobs.js';
import { renderExplainerScene, registerFonts } from '../src/pipeline/motionRender.js';
import { elementFile } from '../src/pipeline/elements.js';
import { probeSummary } from '../src/pipeline/ffmpeg.js';
import { SFX_LIBRARY } from '../src/pipeline/sfx.js';
import { tmpDir } from '../testkit/tmp.js';

const NEW = ['monocromo', 'neon', 'fantasma', 'retro'];
const seg = (t, text) => { const ws = text.split(' '); return { start: t, end: t + ws.length * 0.3 + 0.4, text, words: ws.map((w, i) => ({ word: w, start: +(t + i * 0.3).toFixed(2), end: +(t + i * 0.3 + 0.26).toFixed(2) })) }; };
const chunk = (text) => text.split(' ').map((w, i) => ({ word: w, start: i * 0.3, end: i * 0.3 + 0.26 }));

test('estilos novos aparecem no assistente e no editor, com a ordem certa', () => {
  for (const st of NEW) {
    assert.ok(KINETIC_THEMES[st], st);
    assert.ok(MOTION_STYLES[st]?.length >= 2, st);
  }
  assert.equal(Object.keys(KINETIC_THEMES)[0], MIX_STYLE, 'o Premium com todas as referências vem primeiro');
  assert.ok(previewScene(MIX_STYLE)?.beats?.length, 'miniatura do seletor');
  for (const st of MIX_STYLES) assert.ok(STYLE_BEATS[st], `estilo misturado existe: ${st}`);
});

test('sentido da frase: verde no que é bom, vermelho no que é ruim (a negação ganha)', () => {
  assert.equal(phraseMood('as vendas cresceram muito'), 'pos');
  assert.equal(phraseMood('você vai perder dinheiro'), 'neg');
  assert.equal(phraseMood('isso não é sucesso'), 'neg');
  assert.equal(phraseMood('o conteúdo do dia'), 'neutro');
});

test('cada estilo novo: batidas do próprio estilo, a escolha segue a fala e os sons existem', () => {
  const segments = [seg(0.2, 'seu cérebro jamais volta ao tamanho original'), seg(2.8, 'há mais de 75 anos definindo excelência'), seg(5.4, 'o tempo está acabando corre agora'),
    seg(7.8, 'foco disciplina constância método'), seg(9.8, 'isso não é só dinheiro é uma declaração')];
  for (const st of NEW) {
    const plan = explainerPlan({ segments, dur: 13, amount: 'muitos', style: st });
    const beats = plan.scenes.flatMap((sc) => sc.beats);
    assert.ok(beats.length >= 4, `${st}: ${beats.length} batidas`);
    for (const b of beats) assert.ok(STYLE_BEATS[st].includes(b.type), `${st}: ${b.type}`);
    for (const s of plan.sfx) assert.ok(SFX_LIBRARY[s.type], `${st}: som ${s.type} existe`);
    assert.ok(plan.scenes.every((sc) => sc.style === st));
    // o editor manda as cenas de volta ao servidor: nada é descartado
    const back = parseOptions({ kinetic: true, kineticTheme: st, motionScenes: plan.scenes }).motionScenes;
    assert.equal(back.flatMap((sc) => sc.beats).length, beats.length, `${st}: cenas passam pelo filtro`);
  }
  const mono = explainerPlan({ segments, dur: 13, amount: 'muitos', style: 'monocromo' }).scenes.flatMap((sc) => sc.beats).map((b) => b.type);
  assert.ok(mono.includes('mo-number'), `número com a foto: ${mono}`);
  assert.ok(mono.includes('mo-burst'), `urgência vira linhas de velocidade: ${mono}`);
  const neon = explainerPlan({ segments, dur: 13, amount: 'muitos', style: 'neon' }).scenes.flatMap((sc) => sc.beats);
  assert.ok(neon.some((b) => b.type === 'ne-chart'), 'número vira o cartão com gráfico');
  assert.ok(neon.some((b) => b.type === 'ne-list'), 'quatro palavras fortes viram a lista de ícones');
  assert.ok(neon.every((b) => b.data.icon), 'toda cena neon tem o ícone');
});

test('todas as cenas novas desenham em qualquer instante, com e sem imagem', () => {
  const ctx = createCanvas(108, 192).getContext('2d');
  const img = createCanvas(20, 20);
  for (const st of NEW) for (const type of STYLE_BEATS[st]) {
    const data = { text: 'ganhei 75 mil em pouco tempo e nunca mais perdi', keyword: 'tempo', keys: ['foco', 'disciplina', 'método'], element: 'real/clock-antique', icon: 'bag' };
    const sc = { start: 0, end: 5, style: st, beats: [{ type, start: 0, end: 3, words: [{ w: 'ganhei', t: 0.2 }, { w: 'tempo', t: 1.1 }], data }, { type, start: 3, end: 5, words: [], data: { text: 'só', keyword: '' } }] };
    for (let t = -0.2; t < 5.3; t += 0.3) {
      drawExplainer(ctx, sc, t, { W: 108, H: 192, image: () => img });
      drawExplainer(ctx, sc, t, { W: 108, H: 192, image: () => null });
    }
  }
});

/** Quadro 1080×1920 reduzido de uma batida no instante t. */
async function frame(style, type, data, t = 2, imgId = null) {
  registerFonts();
  const img = imgId ? await loadImage(elementFile(imgId)) : null;
  const c = createCanvas(270, 480);
  const ctx = c.getContext('2d');
  const words = String(data.text).split(' ').map((w, j) => ({ w, t: 0.15 + j * 0.15 }));
  drawExplainer(ctx, { start: 0, end: 4, style, beats: [{ type, start: 0, end: 4, words, data }] }, t, { W: 270, H: 480, image: () => img });
  return ctx.getImageData(0, 0, 270, 480).data;
}
const avg = (d, x0, y0, x1, y1, W = 270) => {
  let r = 0; let g = 0; let b = 0; let n = 0;
  for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) { const i = (y * W + x) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; n += 1; }
  return [r / n, g / n, b / n];
};

test('pixels: neon fica verde no que é bom e vermelho no que é ruim', async () => {
  const good = await frame('neon', 'ne-icon', { text: 'as vendas cresceram', keyword: 'vendas', icon: 'chart' });
  const bad = await frame('neon', 'ne-icon', { text: 'você vai perder tudo', keyword: 'perder', icon: 'chart' });
  // o anel do ícone (borda de neon) em volta do centro
  const ringG = avg(good, 70, 150, 200, 290);
  const ringB = avg(bad, 70, 150, 200, 290);
  assert.ok(ringG[1] > ringG[0] * 1.3, `verde domina no bom: ${ringG.map(Math.round)}`);
  assert.ok(ringB[0] > ringB[1] * 1.3, `vermelho domina no ruim: ${ringB.map(Math.round)}`);
});

test('pixels: o número do Monocromo leva a foto dentro dos algarismos', async () => {
  const data = { text: 'há mais de 75 anos', keyword: 'anos' };
  const withImg = await frame('monocromo', 'mo-number', { ...data, element: 'real/clock-antique' }, 2, 'real/clock-antique');
  const plain = await frame('monocromo', 'mo-number', data, 2);
  // dentro dos algarismos a foto muda os pixels; fora deles (o fundo) fica igual
  const diff = (x0, y0, x1, y1) => { let n = 0; let m = 0; for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { const i = (y * 270 + x) * 4; m += 1; if (Math.abs(withImg[i] - plain[i]) > 40) n += 1; } return n / m; };
  assert.ok(diff(60, 170, 210, 320) > 0.15, `números com foto: ${diff(60, 170, 210, 320).toFixed(2)}`);
  assert.ok(diff(20, 420, 60, 470) < 0.02, `fundo igual: ${diff(20, 420, 60, 470).toFixed(2)}`);
});

test('pixels: fundo de cada família (cinza, quase preto, bege com luz, vinho)', async () => {
  const mono = avg(await frame('monocromo', 'mo-select', { text: 'precisão em cada curva', keyword: 'curva' }), 100, 200, 170, 260);
  const neon = avg(await frame('neon', 'ne-orb', { text: 'seja autêntico', keyword: 'autêntico' }), 10, 380, 60, 470);
  const fa = avg(await frame('fantasma', 'fa-ghost', { text: 'você não precisa de motivação', keyword: 'motivação' }), 10, 400, 80, 470);
  const rt = avg(await frame('retro', 'rt-title', { text: 'e se envelhecer nunca foi o problema', keyword: 'problema' }), 100, 60, 170, 120);
  assert.ok(mono[0] > 180 && Math.abs(mono[0] - mono[2]) < 8, `cinza claro neutro: ${mono.map(Math.round)}`);
  assert.ok(neon[0] < 40 && neon[1] < 40, `quase preto: ${neon.map(Math.round)}`);
  assert.ok(fa[0] > 180 && fa[0] > fa[2] + 4, `bege quente: ${fa.map(Math.round)}`);
  assert.ok(rt[0] > rt[1] * 2 && rt[0] > 60, `vinho: ${rt.map(Math.round)}`);
});

test('Premium — todas as referências: cada trecho ganha o estilo que combina com a fala, sem repetir em seguida', () => {
  assert.equal(mixStyleFor([chunk('a gente faturou 50 mil reais em 30 dias')]), 'premium', 'dinheiro falado → contador');
  assert.equal(mixStyleFor([chunk('você precisa de disciplina na vida')]), 'fantasma', 'conselho → editorial claro');
  assert.equal(mixStyleFor([chunk('você vai perder tudo se não mudar')]), 'neon', 'ruim → neon vermelho');
  const first = mixStyleFor([chunk('o relógio e o dinheiro na mesa')]);
  assert.ok(['monocromo', 'colagem', 'premium'].includes(first), `objetos → estilo com recorte: ${first}`);
  assert.notEqual(mixStyleFor([chunk('o relógio e o dinheiro na mesa')], [first]), first, 'a cena seguinte troca de visual');
  // vídeo inteiro: várias cenas, estilos variados, cada cena só com batidas do próprio estilo
  const segments = [];
  const lines = ['a gente faturou 50 mil reais', 'em apenas 30 dias', 'com foco e disciplina', 'você precisa de disciplina na vida', 'motivação passa rápido',
    'o hábito fica para sempre', 'você vai perder clientes', 'se não mudar agora', 'o erro custa caro', 'olha o relógio na mesa',
    'tempo é dinheiro', 'o mercado não espera', 'há mais de 75 anos', 'definindo excelência', 'feito para durar'];
  lines.forEach((l, i) => segments.push(seg(0.3 + i * 2.4, l)));
  const plan = explainerPlan({ segments, dur: 38, amount: 'muitos', style: MIX_STYLE });
  assert.ok(plan.scenes.length >= 3, `cenas: ${plan.scenes.length}`);
  const styles = plan.scenes.map((sc) => sc.style);
  assert.ok(new Set(styles).size >= 3, `estilos variados: ${styles}`);
  for (let i = 1; i < styles.length; i += 1) assert.notEqual(styles[i], styles[i - 1], `sem repetir em seguida: ${styles}`);
  for (const sc of plan.scenes) for (const b of sc.beats) assert.ok(STYLE_BEATS[sc.style].includes(b.type), `${sc.style}: ${b.type}`);
  for (const s of plan.sfx) assert.ok(SFX_LIBRARY[s.type], `som ${s.type}`);
  // o servidor aceita o tema e as cenas misturadas que voltam do editor
  const o = parseOptions({ kinetic: true, kineticTheme: MIX_STYLE, motionScenes: plan.scenes });
  assert.equal(o.kineticTheme, MIX_STYLE);
  assert.deepEqual(o.motionScenes.map((sc) => sc.style), styles);
});

test('render real: cena do Premium misturado vira vídeo do tamanho e da duração certos', async () => {
  const dir = tmpDir('rf-refsty-');
  try {
    const segments = ['há mais de 75 anos', 'definindo excelência', 'o tempo está acabando corre agora'].map((l, i) => seg(0.2 + i * 1.6, l));
    const plan = explainerPlan({ segments, dur: 6, amount: 'muitos', style: 'monocromo' });
    const sc = plan.scenes[0];
    assert.ok(sc, 'há uma cena');
    const out = path.join(dir, 'm.mp4');
    await renderExplainerScene(sc, { W: 270, H: 480, fps: 10 }, out);
    const info = await probeSummary(out);
    assert.equal(info.width, 270);
    assert.equal(info.height, 480);
    assert.ok(Math.abs(info.duration - (sc.end - sc.start)) < 0.25, `duração ${info.duration}`);
    assert.ok(fs.statSync(out).size > 3000);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
