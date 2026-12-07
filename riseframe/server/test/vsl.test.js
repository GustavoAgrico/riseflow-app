import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { vslPlan, VSL_SWITCH } from '../../shared/vslPlan.js';
import { vslCameraParts, splitAmountExpr } from '../src/pipeline/vsl.js';
import { cleanTextLayers } from '../../shared/textLayers.js';
import { CAPTION_FONTS } from '../../shared/captionStyle.js';
import { buildTextAss } from '../src/pipeline/texts.js';
import { SFX_LIBRARY } from '../src/pipeline/sfx.js';
import { ffmpegPath } from '../src/pipeline/ffmpeg.js';
import { elementFile } from '../src/pipeline/elements.js';

const seg = (t0, text) => {
  let t = t0;
  const words = text.split(' ').map((w) => { const o = { start: +t.toFixed(2), end: +(t + 0.26).toFixed(2), word: w }; t += 0.3; return o; });
  return { start: t0, end: t, words };
};
const SEGS = [
  seg(0.2, 'olha só isso aqui'),
  seg(1.8, 'você está perdendo tempo'),
  seg(3.6, 'o segredo do dinheiro é a estratégia e o tempo investido'),
  seg(8.2, 'nunca faça isso'),
  seg(10.4, 'são 3 passos simples'),
  seg(12.6, 'primeiro organize as suas tarefas e o seu calendário'),
  seg(17.4, 'depois foque no resultado'),
  seg(19.6, 'e comenta aqui embaixo'),
];
const plan = vslPlan({ segments: SEGS, dur: 22, available: new Set(Object.keys(SFX_LIBRARY)) });

test('VSL: gancho, telas divididas de 2 s ou mais, separadas por tela cheia', () => {
  assert.ok(plan.hook && plan.hook.end >= 0.8 && plan.hook.end <= 1.6);
  assert.ok(plan.splits.length >= 2, `telas divididas: ${plan.splits.length}`);
  for (const sp of plan.splits) assert.ok(sp.end - sp.start >= 2 && sp.start > plan.hook.end);
  for (let i = 1; i < plan.splits.length; i++) assert.ok(plan.splits[i].start - plan.splits[i - 1].end >= 2.2 - 1e-6);
  assert.ok(plan.splits[plan.splits.length - 1].end <= 22 - 1.5 + 1e-6, 'termina em tela cheia');
});

test('VSL: frase de impacto vira letreiro com punch seco, fora das telas divididas', () => {
  assert.ok(plan.punches.length >= 1);
  const p = plan.punches[0];
  assert.ok(Math.abs(p.start - 8.18) < 0.05 && p.scale > 1.1);
  assert.ok(!plan.splits.some((sp) => p.start < sp.end + VSL_SWITCH && p.end > sp.start));
  assert.ok(plan.layers.some((l) => l.text === 'NUNCA' || l.text === 'NUNCA FAÇA'));
});

test('VSL: legenda some nas telas divididas (com a troca) e nos letreiros', () => {
  for (const sp of plan.splits) assert.ok(plan.hide.some((h) => h.start <= sp.start && h.end >= sp.end + VSL_SWITCH));
  for (const p of plan.punches) assert.ok(plan.hide.some((h) => h.start <= p.start + 0.05 && h.end >= p.end));
});

test('VSL: som enxuto (no máximo 0,8 por segundo, nada colado)', () => {
  assert.ok(plan.sfx.length <= 22 * 0.8);
  for (let i = 1; i < plan.sfx.length; i++) assert.ok(plan.sfx[i].t - plan.sfx[i - 1].t >= 0.6 - 1e-6);
  for (const s of plan.sfx) assert.ok(Object.hasOwn(SFX_LIBRARY, s.type), s.type);
});

test('VSL: textos na zona segura e nada sobre o card do apresentador nas telas divididas', () => {
  const texts = plan.layers.filter((l) => l.kind !== 'shape');
  for (const l of texts) assert.ok(l.y >= 0.05 && l.y <= 0.8, `${l.text} y=${l.y}`);
  for (const sp of plan.splits) {
    const inside = texts.filter((l) => l.start >= sp.start && l.start <= sp.end && !/^\d\d:\d\d/.test(l.text));
    assert.ok(inside.length >= 2, 'rótulo + título');
    for (const l of inside) assert.ok(l.y < 0.5, `${l.text} fica em cima (y=${l.y})`);
  }
  // as camadas passam na validação do app (fontes e estilos existem)
  assert.equal(cleanTextLayers(plan.layers, Object.keys(CAPTION_FONTS), 400).length, plan.layers.length);
});

test('VSL: objetos do assunto existem no app', () => {
  for (const e of plan.elements) assert.ok(elementFile(e.element), e.element);
});

test('VSL: troca suave (0 na tela cheia, 1 no meio da tela dividida)', () => {
  const expr = splitAmountExpr([{ start: 4, end: 7 }]);
  const at = (t) => Function('t', 'clip', `return ${expr.replace(/clip\(/g, 'clip(')}`)(t, (x, a, b) => Math.max(a, Math.min(b, x)));
  assert.equal(at(3), 0);
  assert.equal(at(5.5), 1);
  assert.ok(at(4.2) > 0 && at(4.2) < 1);
  assert.equal(at(8), 0);
});

test('VSL: o FFmpeg monta a câmera e o render desenha os textos do plano', () => {
  const W = 360;
  const H = 640;
  const parts = vslCameraParts({ W, H, splits: plan.splits, punches: plan.punches, hook: plan.hook, focus: { x: 0.5, y: 0.33 } });
  const still = (f) => ['-framerate', '15', '-loop', '1', '-t', '22', '-i', f];
  const r = spawnSync(ffmpegPath, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=360x640:d=22:r=15',
    ...still(elementFile('backgrounds/vsl')), ...still(elementFile('backgrounds/vsl').replace(/backgrounds[\\/]vsl\.jpg$/, 'vsl/frame.png')),
    '-filter_complex', parts.join(';'), '-map', '[vout]', '-f', 'null', '-']);
  assert.equal(r.status, 0, r.stderr.toString().slice(0, 500));
  const ass = buildTextAss(cleanTextLayers(plan.layers, Object.keys(CAPTION_FONTS), 400), { width: W, height: H, duration: 22 });
  assert.ok(ass.split('\n').filter((l) => l.startsWith('Dialogue')).length > 20);
});

test('VSL com prints de prova: vão primeiro nas telas divididas com número, sem título por cima', () => {
  const withProofs = vslPlan({ segments: SEGS, dur: 22, available: new Set(Object.keys(SFX_LIBRARY)), proofs: 1 });
  assert.equal(withProofs.proofSlots.length, Math.min(1, withProofs.splits.length));
  const slot = withProofs.proofSlots[0];
  const sp = withProofs.splits[slot.split];
  // a tela dividida escolhida é a que cita número ("são 3 passos")
  const words = SEGS.flatMap((s) => s.words).filter((w) => w.start >= sp.start && w.end <= sp.end + 0.2);
  assert.ok(words.some((w) => /\d/.test(w.word)), words.map((w) => w.word).join(' '));
  const inSlot = withProofs.layers.filter((l) => l.start >= slot.start - 0.01 && l.end <= slot.end + 0.01);
  assert.deepEqual(inSlot.map((l) => l.text), ['OS NÚMEROS'], 'só o rótulo, o print ocupa o painel');
  assert.equal(plan.proofSlots.length, 0, 'sem prints, nada muda');
});

test('VSL premium: traço sob o rótulo, sublinhado que se desenha e palavra forte respirando', async () => {
  const { VSL_COLORS } = await import('../../shared/vslPlan.js');
  const shapes = plan.layers.filter((l) => l.kind === 'shape' && l.reveal === 'left');
  assert.ok(shapes.length >= plan.splits.length + 1, `traços/sublinhados: ${shapes.length}`);
  for (const sh of shapes) assert.equal(sh.color, VSL_COLORS.destaque);
  const star = plan.layers.find((l) => l.motion === 'pulse' && l.kind !== 'shape' && !l.group);
  assert.ok(star, 'a palavra forte do letreiro pulsa');
  assert.ok(star.motionAmp < 0.5, 'de leve');
  // sem premium, nada disso
  const plain = vslPlan({ segments: SEGS, dur: 22, available: new Set(Object.keys(SFX_LIBRARY)), premium: false });
  assert.equal(plain.layers.filter((l) => l.reveal || l.motion || l.count).length, 0);
  assert.equal(plain.cta, null);
});

test('VSL premium: chamada no fim vira botão pulsando, com a legenda escondida', () => {
  assert.ok(plan.cta, 'achou "comenta aqui embaixo"');
  assert.match(plan.cta.text, /COMENTA/);
  const btn = plan.layers.filter((l) => l.group && l.group.startsWith('vsl-cta'));
  assert.equal(btn.length, 2, 'botão + texto no mesmo grupo');
  assert.ok(btn.every((l) => l.motion === 'pulse'));
  assert.ok(btn.find((l) => l.kind === 'shape').radius === 1);
  assert.ok(plan.hide.some((h) => h.start <= plan.cta.start && h.end >= plan.cta.end - 0.01), 'legenda some');
  assert.ok(plan.cta.end <= 22 + 1e-6);
  const texts = plan.layers.filter((l) => l.kind !== 'shape');
  for (const l of texts) assert.ok(l.y >= 0.05 && l.y <= 0.8, `${l.text} y=${l.y}`);
});

test('VSL premium: número grande conta até o valor; pequeno não', () => {
  const segs = [seg(0.2, 'olha só isso aqui'), seg(1.8, 'faturei 250 mil reais'), seg(4.6, 'em 30 dias com isso'), seg(7.5, 'são 3 passos'), seg(9.5, 'e funciona')];
  const p = vslPlan({ segments: segs, dur: 12, available: new Set(Object.keys(SFX_LIBRARY)) });
  const nums = p.layers.filter((l) => l.box === 'box' && /\d/.test(l.text));
  for (const n of nums) assert.equal(!!n.count, Number(n.text.replace(/\D/g, '')) >= 10, n.text);
});

test('VSL temas: cores do tema nos textos/cards, luxo com serifa itálica no destaque', async () => {
  const { VSL_THEMES, vslTheme } = await import('../../shared/vslPlan.js');
  assert.deepEqual(Object.keys(VSL_THEMES), ['roxo', 'luxo', 'tech', 'dinheiro', 'vibrante']);
  assert.equal(vslTheme('nao-existe'), VSL_THEMES.roxo);
  for (const id of Object.keys(VSL_THEMES)) {
    const p = vslPlan({ segments: SEGS, dur: 22, available: new Set(Object.keys(SFX_LIBRARY)), theme: id });
    const T = VSL_THEMES[id];
    assert.equal(p.theme, id);
    const colors = new Set(p.layers.map((l) => l.color));
    assert.ok(colors.has(T.destaque) && colors.has(T.apoio), `${id}: ${[...colors]}`);
    // todas as camadas passam na validação e o render monta
    assert.equal(cleanTextLayers(p.layers, Object.keys(CAPTION_FONTS), 400).length, p.layers.length, id);
  }
  const lux = vslPlan({ segments: SEGS, dur: 22, available: new Set(Object.keys(SFX_LIBRARY)), theme: 'luxo' });
  assert.ok(lux.layers.some((l) => l.font === 'garamond' && l.fontStyle === '400i'), 'serifa itálica no destaque');
});

test('VSL temas: o fundo e a moldura são recoloridos pelo FFmpeg (conferido pelos pixels)', () => {
  const W = 180;
  const H = 320;
  const avg = (filter) => {
    const r = spawnSync(ffmpegPath, ['-v', 'error', '-loop', '1', '-t', '1', '-i', elementFile('backgrounds/vsl'),
      '-vf', `scale=${W}:${H}${filter ? `,${filter}` : ''},format=rgb24`, '-frames:v', '1', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 24 });
    assert.equal(r.status, 0, r.stderr.toString());
    let R = 0; let G = 0; let B = 0;
    for (let i = 0; i < r.stdout.length; i += 3) { R += r.stdout[i]; G += r.stdout[i + 1]; B += r.stdout[i + 2]; }
    const n = r.stdout.length / 3;
    return { R: R / n, G: G / n, B: B / n };
  };
  const roxo = avg('');
  assert.ok(roxo.B > roxo.G && roxo.R > roxo.G, `roxo: ${JSON.stringify(roxo)}`);
  return import('../../shared/vslPlan.js').then(({ VSL_THEMES }) => {
    const lux = avg(VSL_THEMES.luxo.bgFilter);
    assert.ok(Math.abs(lux.R - lux.B) < 6 && Math.abs(lux.G - lux.B) < 6, `luxo cinza/preto: ${JSON.stringify(lux)}`);
    const tech = avg(VSL_THEMES.tech.bgFilter);
    assert.ok(tech.B > tech.R + 5, `tech azul: ${JSON.stringify(tech)}`);
    const din = avg(VSL_THEMES.dinheiro.bgFilter);
    assert.ok(din.G > din.R && din.G > din.B, `dinheiro verde: ${JSON.stringify(din)}`);
    const vib = avg(VSL_THEMES.vibrante.bgFilter);
    assert.ok(vib.R > vib.B && vib.R > vib.G, `vibrante rosa: ${JSON.stringify(vib)}`);
    // a câmera inteira (com a moldura recolorida, que tem transparência) monta com cada tema
    for (const id of Object.keys(VSL_THEMES)) {
      const parts = vslCameraParts({ W: 360, H: 640, splits: plan.splits, punches: plan.punches, hook: plan.hook, focus: { x: 0.5, y: 0.33 }, theme: id });
      const still = (f) => ['-framerate', '10', '-loop', '1', '-t', '8', '-i', f];
      const r = spawnSync(ffmpegPath, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=360x640:d=8:r=10',
        ...still(elementFile('backgrounds/vsl')), ...still(elementFile('backgrounds/vsl').replace(/backgrounds[\\/]vsl\.jpg$/, 'vsl/frame.png')),
        '-filter_complex', parts.join(';'), '-map', '[vout]', '-f', 'null', '-']);
      assert.equal(r.status, 0, `${id}: ${r.stderr.toString().slice(0, 300)}`);
    }
  });
});

test('VSL: barra de progresso no topo cresce sem parar do começo ao fim', async () => {
  const { progressAt, VSL_PROGRESS } = await import('../../shared/vslPlan.js');
  const bar = plan.layers.filter((l) => l.group === 'vsl-progresso' && l.w < 0.999);
  assert.ok(bar.length >= 8, `pedaços: ${bar.length}`);
  for (const l of bar) { assert.ok(!l.reveal || (l.animInDur <= 2.5 + 1e-6 && l.animInDur <= (l.end - l.start) / 2 + 0.002)); assert.equal(l.y, VSL_PROGRESS.y); }
  assert.ok(plan.layers.every((l) => l.end <= 22 + 1e-6), 'nada passa do fim (a sequência não cresce no editor)');
  for (const t of [0, 3.3, 7, 11, 15.5, 19.9, 21.5]) assert.ok(Math.abs(progressAt(plan.layers, t) - t / 22) < 0.03, `t ${t}: ${progressAt(plan.layers, t)}`);
  assert.ok(progressAt(plan.layers, 21.9) > 0.995, 'cheia no fim');
  // a prévia (shapeFrame) desenha igual: a soma das larguras visíveis bate com o tempo
  const { shapeFrame } = await import('../../shared/textLayers.js');
  const clean = cleanTextLayers(plan.layers, Object.keys(CAPTION_FONTS), 400).filter((l) => l.reveal && l.y < 0.02);
  for (const t of [5, 12.3, 21]) {
    const w = cleanTextLayers(plan.layers, Object.keys(CAPTION_FONTS), 400).filter((l) => l.y < 0.02 && l.w < 0.99 && t >= l.start).reduce((a, l) => a + (l.w - 0.001) * shapeFrame(l, t - l.start).sx, 0);
    assert.ok(Math.abs(w - t / 22) < 0.015, `prévia t ${t}: ${w}`);
  }
  assert.equal(vslPlan({ segments: SEGS, dur: 22, available: new Set(Object.keys(SFX_LIBRARY)), progress: false }).layers.filter((l) => l.group === 'vsl-progresso').length, 0);
});

test('VSL: trocar o estilo depois recolore as camadas (e a fonte de destaque do luxo)', async () => {
  const { detectVslTheme, restyleVsl, VSL_THEMES } = await import('../../shared/vslPlan.js');
  const clean = cleanTextLayers(plan.layers, Object.keys(CAPTION_FONTS), 400);
  assert.equal(detectVslTheme(clean), 'roxo');
  const other = [{ text: 'meu texto', color: '#123456', start: 0, end: 2 }];
  const lux = restyleVsl([...clean, ...other], 'roxo', 'luxo');
  assert.equal(detectVslTheme(lux), 'luxo');
  assert.ok(!lux.some((l) => [l.color, l.shadowColor, l.strokeColor].includes(VSL_THEMES.roxo.destaque)), 'nada do roxo sobrou');
  assert.equal(lux[lux.length - 1].color, '#123456', 'texto que não é do VSL fica');
  assert.ok(lux.some((l) => l.font === 'garamond' && l.fontStyle === '400i'), 'destaque em serifa itálica');
  // e volta
  const back = restyleVsl(lux, 'luxo', 'tech');
  assert.equal(detectVslTheme(back), 'tech');
  assert.ok(!back.some((l) => l.font === 'garamond'), 'sem serifa fora do luxo');
  assert.equal(cleanTextLayers(back, Object.keys(CAPTION_FONTS), 400).length, back.length);
  assert.equal(detectVslTheme(other), null);
});

test('VSL: ligar e desligar a barra de progresso no editor (sobrevive à limpeza das camadas)', async () => {
  const { vslProgressLayers, hasVslProgress, withoutVslProgress, progressAt, detectVslTheme } = await import('../../shared/vslPlan.js');
  const bar = vslProgressLayers(31.4, 'tech');
  const clean = cleanTextLayers(bar, Object.keys(CAPTION_FONTS), 400);
  assert.equal(clean.length, bar.length, 'nenhum pedaço some na limpeza');
  assert.ok(hasVslProgress(clean));
  assert.ok(clean.every((l) => l.end <= 31.4 + 1e-6));
  for (const t of [2, 14, 30]) assert.ok(Math.abs(progressAt(clean, t) - t / 31.4) < 0.03, `t ${t}`);
  assert.ok(clean.some((l) => l.color.toLowerCase() === '#38bdf8'), 'cor de destaque do tema');
  const other = { kind: 'text', text: 'oi', start: 0, end: 2 };
  assert.deepEqual(withoutVslProgress([...clean, other]), [other]);
  assert.equal(vslProgressLayers(0.5).length, 0, 'vídeo curto demais: sem barra');
  assert.equal(detectVslTheme(withoutVslProgress(clean)), null);
});
