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
const plan = vslPlan({ segments: SEGS, dur: 22, available: new Set(Object.keys(SFX_LIBRARY)), progress: true });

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

test('VSL no editor: quadros-chave da câmera batem com a conta do FFmpeg em todo instante', async () => {
  const { vslCameraKeys, VSL_SPLIT_SCALE, VSL_CARD, VSL_PUNCH } = await import('../../shared/vslPlan.js');
  const { keyAt, cleanKeys } = await import('../../shared/transform.js');
  const focus = { x: 0.46, y: 0.33 };
  const keys = cleanKeys(vslCameraKeys({ splits: plan.splits, punches: plan.punches, focus }));
  assert.ok(plan.splits.length >= 1 && keys.length >= 5);
  // referência: as expressões de server/src/pipeline/vsl.js, em JS (W = H = 1 em frações)
  const D = VSL_SWITCH;
  const sm = (p) => { const q = Math.max(0, Math.min(1, p)); return q * q * (3 - 2 * q); };
  const K = (t) => plan.splits.reduce((a, { start: s, end: e }) => a + sm((t - s) / D) * sm((e + D - t) / D), 0);
  const P = (t) => VSL_PUNCH + plan.punches.reduce((a, p) => a + (t >= p.start && t <= p.end ? p.scale - VSL_PUNCH : 0), 0);
  const S0 = VSL_SPLIT_SCALE;
  const xS = Math.min(Math.max(0.5 - focus.x * S0, VSL_CARD.x + VSL_CARD.w - S0), VSL_CARD.x);
  const yS = Math.min(Math.max(VSL_CARD.y + VSL_CARD.h * 0.4 - focus.y * S0, VSL_CARD.y + VSL_CARD.h - S0), VSL_CARD.y);
  const ref = (t) => {
    const k = K(t); const p = P(t); const S = p + (S0 - p) * k;
    const cx = (focus.x * (1 - p) + p / 2) * (1 - k) + (xS + S0 / 2) * k;
    const cy = (focus.y * (1 - p) + p / 2) * (1 - k) + (yS + S0 / 2) * k;
    return { scale: S, x: cx - 0.5, y: cy - 0.5 };
  };
  const probe = [];
  for (let t = 0; t <= 22; t += 0.05) probe.push(+t.toFixed(2));
  // pula os instantes colados num punch seco (troca exatamente no quadro)
  const nearEdge = (t) => plan.punches.some((p) => Math.abs(t - p.start) < 0.06 || Math.abs(t - p.end) < 0.06);
  for (const t of probe.filter((t) => !nearEdge(t))) {
    const a = keyAt(keys, t); const b = ref(t);
    for (const pr of ['scale', 'x', 'y']) assert.ok(Math.abs(a[pr] - b[pr]) < 1e-3, `t ${t} ${pr}: ${a[pr]} × ${b[pr]}`);
  }
});

test('VSL no editor: moldura e fundo por estilo, efeitos do gancho e troca de estilo das mídias', async () => {
  const { vslEditorParts, restyleVslMedia, vslAssets, VSL_ASSET_IDS } = await import('../../shared/vslPlan.js');
  const { elementFile } = await import('../src/pipeline/elements.js');
  for (const id of VSL_ASSET_IDS) assert.ok(elementFile(id), `arquivo de ${id}`);
  const p = vslEditorParts({ splits: plan.splits, punches: plan.punches, hook: plan.hook, theme: 'luxo' });
  const frames = p.media.filter((m) => m.vslPart === 'frame');
  const bgs = p.media.filter((m) => m.vslPart === 'bg');
  assert.equal(frames.length, plan.splits.length);
  assert.equal(bgs.length, plan.splits.length);
  assert.ok(bgs.every((m) => m.under && m.element === 'backgrounds/vsl-luxo'));
  assert.ok(frames.every((m) => !m.under && m.element === 'vsl/frame-luxo' && m.animIn === 'fade' && m.animDur === VSL_SWITCH));
  frames.forEach((m, i) => { assert.equal(m.start, plan.splits[i].start); assert.ok(Math.abs(m.start + m.duration - plan.splits[i].end - VSL_SWITCH) < 0.002); });
  assert.deepEqual(p.fx.map((f) => f.effect), ['bw', 'glitch']);
  const back = restyleVslMedia([...p.media, { kind: 'image', mediaId: 'x' }], 'roxo');
  assert.ok(back.filter((m) => m.vslPart === 'frame').every((m) => m.element === vslAssets('roxo').frame));
  assert.ok(back.filter((m) => m.vslPart === 'bg').every((m) => m.element === 'backgrounds/vsl'));
  assert.deepEqual(back[back.length - 1], { kind: 'image', mediaId: 'x' });
});

test('VSL: marcas de capítulo na barra de progresso (uma por tela dividida)', async () => {
  const { isProgressTick, progressAt, vslProgressLayers } = await import('../../shared/vslPlan.js');
  const ticks = plan.layers.filter(isProgressTick);
  assert.equal(ticks.length, plan.splits.filter((s) => s.start > 0.3 && s.start < 21.7).length);
  ticks.forEach((l, i) => assert.ok(Math.abs(l.x - plan.splits[i].start / 22) < 0.001));
  assert.ok(Math.abs(progressAt(plan.layers, 11) - 0.5) < 0.03, 'as marcas não contam como preenchimento');
  // desenhadas depois do preenchimento (ficam por cima)
  const iFill = plan.layers.findLastIndex((l) => l.group === 'vsl-progresso' && !isProgressTick(l));
  assert.ok(plan.layers.findIndex(isProgressTick) > iFill);
  assert.equal(cleanTextLayers(ticks, Object.keys(CAPTION_FONTS), 400).length, ticks.length);
  assert.equal(vslProgressLayers(20, 'roxo', [5, 12]).filter(isProgressTick).length, 2);
});

test('VSL no editor: o vídeo montado com quadros-chave + fundo + moldura sai igual à câmera do FFmpeg (pixels)', async () => {
  const { vslCameraKeys, vslAssets } = await import('../../shared/vslPlan.js');
  const { keyframesVf } = await import('../src/pipeline/motion.js');
  const W = 180; const H = 320; const fps = 10; const T = 16;
  const focus = { x: 0.5, y: 0.36 };
  const splits = plan.splits.filter((s) => s.end + VSL_SWITCH < T);
  const punches = plan.punches.filter((p) => p.end < T);
  const A = vslAssets('roxo');
  const imgs = ['-framerate', String(fps), '-loop', '1', '-t', String(T), '-i', elementFile(A.bg), '-framerate', String(fps), '-loop', '1', '-t', String(T), '-i', elementFile(A.frame)];
  const src = ['-f', 'lavfi', '-i', `testsrc2=s=${W}x${H}:d=${T}:r=${fps}`];
  const raw = (graph) => {
    const r = spawnSync(ffmpegPath, ['-v', 'error', ...src, ...imgs, '-filter_complex', graph, '-map', '[o]', '-t', String(T), '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 28 });
    assert.equal(r.status, 0, r.stderr.toString().slice(0, 600));
    return r.stdout;
  };
  // 1) câmera do FFmpeg (auto)
  // leve desfoque nos dois: compara o encaixe (card, moldura, punch), não o arredondamento de
  // 1–3 px de cada filtro de escala
  const a = raw(`${vslCameraParts({ W, H, splits, punches, hook: null, focus }).join(';')};[vout]gblur=sigma=3[o]`);
  // 2) como o editor manda para o render: quadros-chave no vídeo (bordas transparentes), fundo
  //    por baixo e a moldura por cima com fade de entrada/saída em cada tela dividida
  const kf = keyframesVf(vslCameraKeys({ splits, punches, focus }), { width: W, height: H, fps }, { alpha: true });
  const fr = splits.map((sp) => `fade=t=in:st=${sp.start}:d=${VSL_SWITCH}:alpha=1,fade=t=out:st=${sp.end}:d=${VSL_SWITCH}:alpha=1`);
  const g = [`[0:v]eq=saturation=1.04:contrast=1.05:brightness=-0.015,format=rgba,${kf}[cam]`, `[1:v]scale=${W}:${H},setsar=1,format=rgba[bg]`, '[bg][cam]overlay=0:0:format=auto[base]',
    `[2:v]scale=${W}:${H},format=rgba,split=${splits.length}${splits.map((_, i) => `[f${i}]`).join('')}`];
  let last = '[base]';
  splits.forEach((sp, i) => { g.push(`[f${i}]${fr[i]}[g${i}]`); const out = `[o${i}]`; g.push(`${last}[g${i}]overlay=0:0:format=auto${out}`); last = out; });
  g.push(`${last}format=yuv420p,gblur=sigma=3[o]`);
  const b = raw(g.join(';'));
  const N = W * H;
  assert.equal(a.length, b.length);
  const diff = (t) => { const n = Math.round(t * fps); let s = 0; for (let i = n * N; i < (n + 1) * N; i++) s += Math.abs(a[i] - b[i]); return s / N; };
  const mid = (sp) => (sp.start + sp.end) / 2;
  // tela dividida e troca: o encaixe do card e da moldura; tela cheia e punch: o FFmpeg antigo
  // arredonda a posição do punch (overlay em yuv420p, ~2–3 px neste tamanho), o editor não
  const moments = [[mid(splits[0]), 5], [splits[0].start + VSL_SWITCH / 2, 5], [2.5, 10], ...punches.map((p) => [(p.start + p.end) / 2, 10]), [splits[0].end + 1.2, 10]];
  const got = moments.map(([t, lim]) => [t, diff(t), lim]);
  for (const [t, d, lim] of got) assert.ok(d < lim, `t ${t.toFixed(2)}: diferença média ${d.toFixed(2)} (${got.map(([x, y]) => `${x.toFixed(2)}:${y.toFixed(2)}`).join(' ')})`);
  // e um erro de verdade (moldura fora do lugar) seria pego: sem a moldura a diferença explode
  const noFrame = raw(`[0:v]eq=saturation=1.04:contrast=1.05:brightness=-0.015,format=rgba,${kf}[cam];[1:v]scale=${W}:${H},setsar=1,format=rgba[bg];[bg][cam]overlay=0:0:format=auto,format=yuv420p,gblur=sigma=3[o]`);
  const n = Math.round(mid(splits[0]) * fps); let s2 = 0; for (let i = n * N; i < (n + 1) * N; i++) s2 += Math.abs(a[i] - noFrame[i]);
  assert.ok(s2 / N > 12, `sem moldura: ${(s2 / N).toFixed(2)}`);
});

test('VSL: prints de prova no painel de cima — a mesma conta no automático e no editor', async () => {
  const { vslProofMedia } = await import('../../shared/vslPlan.js');
  const withProofs = vslPlan({ segments: SEGS, dur: 22, available: new Set(Object.keys(SFX_LIBRARY)), proofs: 2 });
  const slots = withProofs.proofSlots;
  assert.ok(slots.length >= 1);
  const m = vslProofMedia(slots, [{ mediaId: 'perfil', w: 1080, h: 1350 }, { mediaId: 'largo', w: 2000, h: 500 }], 9 / 16);
  assert.equal(m.length, Math.min(2, slots.length));
  assert.equal(m[0].mediaId, 'perfil');
  assert.equal(m[0].start, slots[0].start);
  assert.ok(Math.abs(m[0].start + m[0].duration - slots[0].end) < 0.002);
  // retrato: limitado pela altura (32 % do quadro) — largura = 0,32 × (16/9) × (1080/1350)
  assert.ok(Math.abs(m[0].scale - (0.32 * 16 / 9) * (1080 / 1350)) < 1e-3, String(m[0].scale));
  // altura do print em fração do quadro ≤ 0,32 e dentro do painel de cima (centro 0,31)
  const hFrac = (img, sc) => sc * (img.h / img.w) * (9 / 16);
  assert.ok(hFrac({ w: 1080, h: 1350 }, m[0].scale) <= 0.3201);
  if (m[1]) assert.equal(m[1].scale, 0.86, 'paisagem larga: até 86 % da largura');
  assert.ok(m.every((x) => x.above && x.cy === 0.31 && x.animIn === 'zoom'));
  // sem tamanho (arquivo que não abriu): a vaga fica vazia, as outras seguem a ordem
  const skip = vslProofMedia(slots, [{ mediaId: 'ruim', w: 0, h: 0 }, { mediaId: 'b', w: 100, h: 100 }]);
  assert.ok(skip.every((x) => x.mediaId !== 'ruim'));
});

test('VSL: escolher a tela dividida de cada print (o resto continua automático)', async () => {
  const { vslProofMedia } = await import('../../shared/vslPlan.js');
  const base = vslPlan({ segments: SEGS, dur: 22, available: new Set(Object.keys(SFX_LIBRARY)), proofs: 1 });
  assert.equal(base.splits.length, 2);
  const auto = base.proofSlots[0].split;
  const other = 1 - auto;
  // print 1 escolhido para a outra tela
  const pick = vslPlan({ segments: SEGS, dur: 22, available: new Set(Object.keys(SFX_LIBRARY)), proofs: 1, proofSplits: [other] });
  assert.deepEqual(pick.proofSlots.map((s) => [s.split, s.proof]), [[other, 0]]);
  // a tela escolhida mostra o print (só o rótulo); a outra volta a ter título e card
  const inSplit = (pl, i) => pl.layers.filter((l) => l.text && l.start >= pl.splits[i].start - 0.01 && l.end <= pl.splits[i].end + 0.01);
  assert.equal(inSplit(pick, other).length, 1);
  assert.ok(inSplit(pick, auto).length > 1);
  // dois prints: o 2º escolhido na 1ª tela, o 1º automático fica com a que sobrou
  const two = vslPlan({ segments: SEGS, dur: 22, available: new Set(Object.keys(SFX_LIBRARY)), proofs: 2, proofSplits: [null, 0] });
  assert.deepEqual(two.proofSlots.map((s) => [s.split, s.proof]), [[0, 1], [1, 0]]);
  const media = vslProofMedia(two.proofSlots, [{ mediaId: 'a', w: 10, h: 10 }, { mediaId: 'b', w: 10, h: 10 }]);
  assert.deepEqual(media.map((m) => m.mediaId), ['b', 'a'], 'cada print vai na tela que pediu');
  // escolha inválida (tela que não existe, repetida): vira automático
  const bad = vslPlan({ segments: SEGS, dur: 22, available: new Set(Object.keys(SFX_LIBRARY)), proofs: 2, proofSplits: [7, 7] });
  assert.equal(new Set(bad.proofSlots.map((s) => s.split)).size, 2);
  assert.deepEqual(bad.proofSlots.map((s) => s.proof).sort(), [0, 1]);
});

test('VSL: arrastar o vídeo dentro do card mexe só nas telas divididas, sem deixar borda', async () => {
  const { vslCameraKeys, nudgeVslSplit, vslSplitPoses, vslSplitBounds } = await import('../../shared/vslPlan.js');
  const { keyAt } = await import('../../shared/transform.js');
  const keys = vslCameraKeys({ splits: plan.splits, punches: plan.punches });
  const poses = vslSplitPoses(keys);
  assert.equal(poses.length, plan.splits.length);
  const B = vslSplitBounds();
  const moved = nudgeVslSplit(keys, 0.01, -0.02);
  const p2 = vslSplitPoses(moved);
  p2.forEach((p, i) => { assert.ok(Math.abs(p.x - Math.min(B.x[1], Math.max(B.x[0], poses[i].x + 0.01))) < 1e-4); assert.ok(Math.abs(p.y - Math.min(B.y[1], Math.max(B.y[0], poses[i].y - 0.02))) < 1e-4); });
  // tela cheia igual
  const fullT = [0.5, plan.punches[0] ? (plan.punches[0].start + plan.punches[0].end) / 2 : 9, 21];
  for (const t of fullT) assert.deepEqual(keyAt(moved, t), keyAt(keys, t));
  // nunca passa do limite (o vídeo cobre o card)
  const far = vslSplitPoses(nudgeVslSplit(keys, 5, 5));
  assert.ok(far.every((p) => p.x === B.x[1] && p.y === B.y[1]));
  // só a tela dividida do playhead
  const sp0 = plan.splits[0];
  const one = vslSplitPoses(nudgeVslSplit(keys, 0, 0.01, (sp0.start + sp0.end) / 2));
  assert.notEqual(one[0].y, poses[0].y);
  assert.equal(one[1].y, poses[1].y);
  assert.equal(nudgeVslSplit(keys, 0, 0.01, 0.2), keys, 'fora de tela dividida: nada muda');
});

test('VSL: sem a linha de progresso no topo por padrão (liga no editor)', () => {
  const plain = vslPlan({ segments: SEGS, dur: 22, available: new Set(Object.keys(SFX_LIBRARY)) });
  assert.equal(plain.layers.filter((l) => l.group === 'vsl-progresso').length, 0);
  assert.ok(plain.layers.every((l) => !(l.kind === 'shape' && l.y < 0.02)), 'nada encostado no topo');
});

test('VSL: B-roll só na tela cheia — fora das telas divididas (do card) e do gancho', async () => {
  const { brollOutsideVsl, vslBrollBlocked } = await import('../../shared/vslPlan.js');
  const bl = vslBrollBlocked(plan);
  assert.equal(bl.length, plan.splits.length + 1);
  const sp = plan.splits[0];
  const moments = [
    { start: 0.5, end: 2, query: 'gancho' },
    { start: sp.start + 0.5, end: sp.start + 2, query: 'dentro do card' },
    { start: sp.end + 0.2, end: sp.end + 1.5, query: 'na troca' },
    { start: sp.end + VSL_SWITCH + 0.6, end: sp.end + VSL_SWITCH + 2, query: 'tela cheia' },
  ];
  assert.deepEqual(brollOutsideVsl(moments, plan).map((m) => m.query), ['tela cheia']);
});

test('VSL: o card enquadra a pessoa pelo tamanho do rosto (automático e editor iguais)', async () => {
  const { vslSplitScale, vslCameraKeys, vslSplitPoses, nudgeVslSplit, vslSplitBounds, VSL_SPLIT_SCALE, VSL_CARD } = await import('../../shared/vslPlan.js');
  assert.equal(vslSplitScale(undefined), VSL_SPLIT_SCALE, 'sem rosto: como antes');
  assert.equal(vslSplitScale(0.4), VSL_SPLIT_SCALE, 'rosto grande: não encolhe');
  const S = vslSplitScale(0.1);
  assert.ok(S > 1.3 && S <= 1.6, `pessoa longe ganha zoom: ${S}`);
  // a cabeça ocupa ~30 % da altura do card
  assert.ok(Math.abs((0.1 * S) / VSL_CARD.h - 0.3) < 0.01);
  const focus = { x: 0.42, y: 0.3, h: 0.1 };
  const keys = vslCameraKeys({ splits: plan.splits, punches: plan.punches, focus });
  const poses = vslSplitPoses(keys);
  assert.equal(poses.length, plan.splits.length);
  assert.ok(poses.every((p) => p.scale === S));
  // o rosto cai no card, a 40 % da altura dele, e o vídeo cobre o card inteiro
  const p = poses[0];
  const top = 0.5 + p.y - S / 2;
  const left = 0.5 + p.x - S / 2;
  assert.ok(Math.abs(top + focus.y * S - (VSL_CARD.y + VSL_CARD.h * 0.4)) < 0.002);
  assert.ok(left <= VSL_CARD.x + 1e-3 && left + S >= VSL_CARD.x + VSL_CARD.w - 1e-3);
  assert.ok(top <= VSL_CARD.y + 1e-3 && top + S >= VSL_CARD.y + VSL_CARD.h - 1e-3);
  // arrastar respeita os limites dessa escala
  const B = vslSplitBounds(S);
  assert.ok(vslSplitPoses(nudgeVslSplit(keys, 1, 1)).every((q) => q.x === B.x[1] && q.y === B.y[1]));
  // a câmera do FFmpeg usa a mesma escala
  const parts = vslCameraParts({ W: 360, H: 640, splits: plan.splits, punches: plan.punches, focus });
  assert.ok(parts.join(';').includes(`(${S}-(`), 'escala do card na expressão do FFmpeg');
});
