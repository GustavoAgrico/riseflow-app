// Motion v1.147: presets que viram quadros-chave editáveis, unidades do texto por caractere
// visível (grafema), animação por linha, ordem do escalonamento e copiar/colar um quadro-chave.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { KF_PRESETS, KFP_CATS, applyKfPreset, removeKfFx, retuneKfFx, staggerDelays, kfPresetBlock, kfPresetById, cleanKfFx } from '../../shared/kfPresets.js';
import { graphemes, letterPlan, wordPlan, revealPlan, staggerRanks, cleanTextLayers, LINE_ANIMS, TEXT_ANIMS_IN } from '../../shared/textLayers.js';
import { kfValue, keysAt, pasteKeysAt, cleanLayerKf } from '../../shared/layerKeys.js';
import { textLayerAt, textMotionPose } from '../../shared/textMotion.js';
import { buildTextAss } from '../src/pipeline/texts.js';
import { ffmpegPath } from '../src/pipeline/ffmpeg.js';
import { tmpDir } from '../testkit/tmp.js';

const near = (a, b, eps = 1e-3) => Math.abs(a - b) <= eps;
const TXT = { key: 't1', text: 'Oi', start: 2, end: 6, x: 0.5, y: 0.4, scale: 1, opacity: 1 };

test('letra = caractere visível: emoji composto, bandeira e acento combinado não quebram', () => {
  const g = graphemes('Olá 👨‍👩‍👧 👍🏽 🇧🇷 e\u0301!');
  assert.deepEqual(g, ['O', 'l', 'á', ' ', '👨‍👩‍👧', ' ', '👍🏽', ' ', '🇧🇷', ' ', 'e\u0301', '!']);
  // a animação por letra anima o emoji inteiro (um tempo só), não pedaços dele
  const plan = letterPlan({ animIn: 'letras-subir', start: 0, end: 3 }, ['a👍🏽b']);
  assert.deepEqual(plan[0].map((p) => p.u), ['a', '👍🏽', 'b']);
  assert.equal(revealPlan({ animIn: 'typewriter', start: 0, end: 3 }, ['🇧🇷!'])[0].length, 2);
  // quebra de linha continua separando as linhas
  assert.equal(letterPlan({ animIn: 'letras-pop', start: 0, end: 3 }, ['ab', 'c']).length, 2);
});

test('ordem do escalonamento: começo, fim, centro, pontas e aleatória (igual na prévia e no render)', () => {
  assert.deepEqual(staggerRanks(5, 'start'), [0, 1, 2, 3, 4]);
  assert.deepEqual(staggerRanks(5, 'end'), [4, 3, 2, 1, 0]);
  assert.deepEqual(staggerRanks(5, 'center'), [2, 1, 0, 1, 2]);
  assert.deepEqual(staggerRanks(5, 'edges'), [0, 1, 2, 1, 0]);
  const r = staggerRanks(8, 'random', 'abc');
  assert.deepEqual([...r].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7], 'aleatória é uma permutação');
  assert.deepEqual(staggerRanks(8, 'random', 'abc'), r, 'mesmo texto, mesma ordem');
  const l = { animIn: 'letras-subir', start: 0, end: 3, letterGap: 0.1, staggerOrder: 'end' };
  const p = letterPlan(l, ['abc'])[0];
  assert.deepEqual(p.map((x) => x.t), [0.2, 0.1, 0]);
  // palavras do centro para as pontas (os espaços não entram na fila)
  const w = wordPlan({ animIn: 'palavras-subir', start: 0, end: 3, wordGap: 0.2, staggerOrder: 'center' }, ['um dois três'])[0].filter((x) => x.t != null);
  assert.deepEqual(w.map((x) => x.t), [0.2, 0, 0.2]);
  // o campo é guardado no texto (e o padrão não ocupa espaço)
  assert.equal(cleanTextLayers([{ text: 'abc', start: 0, end: 2, animIn: 'letras-subir', staggerOrder: 'edges' }])[0].staggerOrder, 'edges');
  assert.equal(cleanTextLayers([{ text: 'abc', start: 0, end: 2, staggerOrder: 'start' }])[0].staggerOrder, undefined);
  assert.equal(cleanTextLayers([{ text: 'abc', start: 0, end: 2, staggerOrder: 'xyz' }])[0].staggerOrder, undefined);
});

test('animação por linha: cada linha entra inteira, no seu tempo', () => {
  assert.ok(LINE_ANIMS.every((a) => Object.hasOwn(TEXT_ANIMS_IN, a)));
  const p = wordPlan({ animIn: 'linhas-subir', start: 0, end: 4, wordGap: 0.3 }, ['  primeira linha', '', 'segunda']);
  assert.deepEqual(p[0].map((x) => [x.u, x.t]), [['  ', null], ['primeira linha', 0]], 'o recuo fica parado');
  assert.deepEqual(p[1], []);
  assert.deepEqual(p[2].map((x) => [x.u, x.t]), [['segunda', 0.3]]);
  const ass = buildTextAss(cleanTextLayers([{ text: 'UM DOIS\nTRES', start: 0, end: 3, x: 0.5, y: 0.5, animIn: 'linhas-mola', animOut: 'none' }]), { width: 320, height: 240 });
  assert.ok(ass.includes('}UM DOIS') && ass.includes('}TRES'), 'uma unidade por linha (a linha não é cortada em palavras)');
  assert.ok(!ass.includes('}UM\n') && !/\}DOIS/.test(ass));
});

test('render: a 2ª linha só aparece depois da 1ª (linhas subindo)', () => {
  const W = 320;
  const H = 240;
  const ass = buildTextAss(cleanTextLayers([{ text: 'AAAA\nBBBB', start: 0, end: 3, x: 0.5, y: 0.5, size: 0.12, color: '#FFFFFF', stroke: false, animIn: 'linhas-subir', animOut: 'none', wordDur: 0.3, wordGap: 0.8 }]), { width: W, height: H });
  const lit = (buf, y0, y1) => { let n = 0; for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) if (buf[y * W + x] > 128) n++; return n; };
  const early = frameAt(ass, W, H, 0.5);
  const late = frameAt(ass, W, H, 1.6);
  // 1ª linha acima de y≈122, 2ª abaixo
  assert.ok(lit(early, 0, 122) > 100, 'a 1ª linha já entrou');
  assert.ok(lit(early, 122, H) < 20, 'a 2ª ainda não');
  assert.ok(lit(late, 122, H) > 100, 'depois a 2ª entra');
});

test('render: emoji/acento numa animação por letra sai inteiro no .ass', () => {
  const ass = buildTextAss(cleanTextLayers([{ text: 'Sim👍🏽é\u0301', start: 0, end: 3, animIn: 'letras-pop', animOut: 'none' }]), { width: 320, height: 240 });
  assert.ok(ass.includes('}👍🏽'), 'o emoji com tom de pele é um evento só');
  assert.ok(!/\}\u{1F3FD}/u.test(ass), 'o tom de pele não vira letra solta');
  assert.ok(ass.includes('}é\u0301'), 'acento combinado junto da letra');
});

test('presets: todos têm categoria válida e o que não serve é recusado com o motivo', () => {
  assert.ok(KF_PRESETS.length >= 20);
  for (const p of KF_PRESETS) assert.ok(p.cats.every((c) => Object.hasOwn(KFP_CATS, c)), p.id);
  for (const c of Object.keys(KFP_CATS)) assert.ok(KF_PRESETS.some((p) => p.cats.includes(c)), c);
  assert.match(applyKfPreset({ kind: 'shape', start: 0, end: 3 }, 'char-reveal').error, /só para textos/);
  assert.match(applyKfPreset(TXT, 'draw-on').error, /só para formas/);
  assert.match(applyKfPreset({ kind: 'audio', duration: 4 }, 'fade-in', {}, true).error, /áudio/);
  assert.match(applyKfPreset({ ...TXT, end: 2.1 }, 'fade-in').error, /curta/);
  assert.match(applyKfPreset(TXT, 'nada').error, /desconhecido/);
  assert.equal(kfPresetBlock(kfPresetById('fade-in'), TXT, 'text'), null);
});

test('Fade Up: quadros de opacidade e posição, editáveis, com a curva no trecho', () => {
  const { patch } = applyKfPreset(TXT, 'fade-up', { dur: 0.6 });
  assert.deepEqual(patch.kf.opacity.map((k) => [k.t, k.v]), [[0, 0], [0.6, 1]]);
  assert.deepEqual(patch.kf.pos.map((k) => k.v), [[0.5, 0.46], [0.5, 0.4]]);
  assert.deepEqual(patch.kf.opacity[0].cb, [0.22, 1, 0.36, 1], 'easing "suave" vira o gráfico de velocidade do quadro');
  assert.equal(patch.kf.opacity[1].cb, undefined, 'o último quadro não tem trecho');
  // a prévia/render leem os mesmos quadros: invisível no começo, no lugar depois
  const l = { ...TXT, ...patch };
  assert.ok(near(textMotionPose(l, 2).alpha, 0));
  assert.ok(near(textLayerAt(l, 3).y, 0.4) && near(textMotionPose(l, 3).alpha, 1));
  assert.ok(textLayerAt(l, 2.15).y > 0.4 && textLayerAt(l, 2.15).y < 0.46);
  assert.equal(patch.kfFx[0].id, 'fade-up');
  // o servidor guarda o que foi aplicado (para reajustar/tirar depois de reabrir)
  const saved = cleanTextLayers([{ ...l, animIn: 'none', animOut: 'none' }])[0];
  assert.equal(saved.kfFx[0].id, 'fade-up');
  assert.equal(saved.kf.opacity[0].v, 0, 'opacidade 0 fica (antes o mínimo era 10%)');
});

test('combinar: entrada + saída na mesma propriedade; reaplicar troca; tirar só um', () => {
  let l = { ...TXT, ...applyKfPreset(TXT, 'fade-up').patch };
  l = { ...l, ...applyKfPreset(l, 'fade-out', { dur: 0.5 }).patch };
  assert.deepEqual(l.kf.opacity.map((k) => [k.t, k.v]), [[0, 0], [0.6, 1], [3.5, 1], [4, 0]]);
  assert.ok(near(kfValue(l.kf.opacity, 2), 1), 'no meio fica inteiro');
  // aplicar de novo o mesmo preset (outra duração/intensidade) troca o anterior, não empilha
  l = { ...l, ...applyKfPreset(l, 'fade-up', { dur: 1, amount: 2 }).patch };
  assert.equal(l.kfFx.filter((f) => f.id === 'fade-up').length, 1);
  assert.deepEqual(l.kf.pos.map((k) => [k.t, k.v[1]]), [[0, 0.52], [1, 0.4]]);
  assert.deepEqual(l.kf.opacity.map((k) => k.t), [0, 1, 3.5, 4]);
  // reajustar pela lista "Aplicados": muda a duração do fade-out
  const out = l.kfFx.find((f) => f.id === 'fade-out');
  l = { ...l, ...retuneKfFx(l, out.uid, { dur: 1.5 }).patch };
  assert.deepEqual(l.kf.opacity.map((k) => k.t), [0, 1, 2.5, 4]);
  // tirar o fade-out: a entrada continua como estava
  const out2 = l.kfFx.find((f) => f.id === 'fade-out');
  l = { ...l, ...removeKfFx(l, out2.uid).patch };
  assert.deepEqual(l.kf.opacity.map((k) => [k.t, k.v]), [[0, 0], [1, 1]]);
  assert.deepEqual(l.kfFx.map((f) => f.id), ['fade-up']);
  // tirar o último: a camada volta a não ter quadros
  l = { ...l, ...removeKfFx(l, l.kfFx[0].uid).patch };
  assert.equal(l.kf, undefined);
  assert.equal(l.kfFx, undefined);
});

test('preset de entrada/saída substitui o fade simples do bloco (sem dois fades) e o ✕ devolve', () => {
  const t = { ...TXT, animIn: 'fade', animOut: 'zoom' };
  let l = { ...t, ...applyKfPreset(t, 'fade-up').patch };
  assert.equal(l.animIn, 'none');
  l = { ...l, ...applyKfPreset(l, 'scale-out').patch };
  assert.equal(l.animOut, 'none');
  // reaplicar não perde a entrada original
  l = { ...l, ...applyKfPreset(l, 'fade-up', { dur: 1 }).patch };
  assert.equal(l.kfFx.find((f) => f.id === 'fade-up').prevIn, 'fade');
  l = { ...l, ...removeKfFx(l, l.kfFx.find((f) => f.id === 'fade-up').uid).patch };
  assert.equal(l.animIn, 'fade');
  l = { ...l, ...removeKfFx(l, l.kfFx[0].uid).patch };
  assert.equal(l.animOut, 'zoom');
  // entrada por letra continua junto (Fade Up no bloco + letras subindo)
  const letters = { ...TXT, animIn: 'letras-subir' };
  assert.equal(applyKfPreset(letters, 'fade-up').patch.animIn, undefined);
  // Slow Zoom (a camada inteira) não mexe na entrada
  assert.equal(applyKfPreset(t, 'slow-zoom-in').patch.animIn, undefined);
  // mídia: a entrada animada da mídia também dá lugar ao preset
  const m = applyKfPreset({ kind: 'image', start: 0, duration: 4, animIn: 'whip-left' }, 'pop-in', {}, true).patch;
  assert.equal(m.animIn, 'none');
  assert.equal(cleanKfFx(m.kfFx)[0].prevIn, 'whip-left');
});

test('preset respeita a duração da camada e chega no valor que a animação já tem', () => {
  // camada de 1 s: entrada de 3 s vira no máximo 0,9 s
  const short = { ...TXT, end: 3 };
  const { patch } = applyKfPreset(short, 'scale-in', { dur: 3 });
  assert.ok(Math.max(...patch.kf.scale.map((k) => k.t)) <= 0.9 + 1e-9);
  // com escala já animada (1 → 2), o Pop In chega na escala daquele instante
  const anim = { ...TXT, kf: { scale: [{ t: 0, v: 1 }, { t: 4, v: 2 }] } };
  const p2 = applyKfPreset(anim, 'pop-in', { dur: 0.4 }).patch;
  assert.ok(near(p2.kf.scale.find((k) => k.t === 0.4).v, 1.1));
  assert.ok(p2.kf.scale.some((k) => k.t === 4 && k.v === 2), 'o resto da animação fica');
  // a camada inteira (Slow Zoom In): do começo ao fim
  const z = applyKfPreset(TXT, 'slow-zoom-in', { amount: 1 }).patch;
  assert.deepEqual(z.kf.scale.map((k) => [k.t, k.v]), [[0, 1], [4, 1.12]]);
  assert.equal(z.kf.scale[0].cb, undefined, 'linear');
});

test('mídia: Pan e Slide In nas coordenadas da mídia; direção e intensidade ajustáveis', () => {
  const full = { key: 'm1', kind: 'video', start: 1, duration: 5, filename: 'a.mp4' };
  const pan = applyKfPreset(full, 'pan-left', {}, true).patch;
  assert.deepEqual(pan.kf.pos.map((k) => k.v), [[0.55, 0.5], [0.45, 0.5]]);
  assert.ok(pan.kf.scale[0].v > 1.1, 'tela cheia ganha zoom para a borda não aparecer');
  const pip = { key: 'm2', kind: 'image', start: 0, duration: 4, mode: 'pip', cx: 0.3, cy: 0.6, scale: 0.4 };
  const s = applyKfPreset(pip, 'slide-in', { dir: 'right', amount: 0.5 }, true).patch;
  assert.deepEqual(s.kf.pos[0].v, [0.475, 0.6], 'vem da direita, metade da distância');
  assert.deepEqual(s.kf.pos[s.kf.pos.length - 1].v, [0.3, 0.6]);
  assert.ok(cleanLayerKf(s.kf, undefined, { curves: true }), 'o render da mídia aceita os quadros (com a curva)');
});

test('presets que usam o motor pronto: entrada por unidade, flutuar e forma que se desenha', () => {
  const e = applyKfPreset({ ...TXT }, 'word-reveal', { dur: 0.8 }).patch;
  assert.equal(e.animIn, 'palavras-desfoque-subir');
  assert.equal(e.wordDur, 0.8);
  const l = { ...TXT, ...e };
  assert.equal(removeKfFx(l, l.kfFx[0].uid).patch.animIn, 'fade', 'tirar volta a entrada padrão');
  const f = applyKfPreset(TXT, 'float', { amount: 0.6 }).patch;
  assert.equal(f.motion, 'float');
  assert.equal(f.motionAmp, 0.6);
  const d = applyKfPreset({ kind: 'shape', start: 0, end: 3 }, 'draw-on', { dir: 'up' }).patch;
  assert.equal(d.reveal, 'up');
});

test('Staggered Reveal: várias camadas entram uma depois da outra (de cima para baixo)', () => {
  const ls = [{ key: 'a', x: 0.5, y: 0.7 }, { key: 'b', x: 0.5, y: 0.2 }, { key: 'c', x: 0.1, y: 0.45 }, { key: 'd', x: 0.9, y: 0.45 }];
  assert.deepEqual([...staggerDelays(ls, 0.15)], [['b', 0], ['c', 0.15], ['d', 0.3], ['a', 0.45]]);
  const p = applyKfPreset(TXT, 'fade-in', { delay: 0.45, dur: 0.5 }).patch;
  assert.deepEqual(p.kf.opacity.map((k) => [k.t, k.v]), [[0.45, 0], [0.95, 1]]);
  assert.ok(near(textMotionPose({ ...TXT, ...p }, 2.2).alpha, 0), 'invisível até a vez dela');
  assert.deepEqual([...staggerDelays([{ key: 'x', start: 5 }, { key: 'y', start: 1 }], 0.1, 'time')], [['y', 0], ['x', 0.1]]);
});

test('anotações de presets são limpas ao carregar (nada de lixo no projeto)', () => {
  assert.equal(cleanKfFx('x'), undefined);
  const c = cleanKfFx([{ uid: 'fade-in-0-1', id: 'fade-in', dur: 99, t0: 0, t1: 0.5, props: ['opacity', 'hack'] }, { uid: '<b>', id: 'fade-in' }, { uid: 'z', id: 'nao-existe' }]);
  assert.equal(c.length, 1);
  assert.equal(c[0].dur, 5);
  assert.deepEqual(c[0].props, ['opacity']);
});

test('copiar e colar UM quadro-chave (todas as propriedades do instante)', () => {
  const kf = { pos: [{ t: 0, v: [0.2, 0.5] }, { t: 1, v: [0.8, 0.5], cb: [0.34, 1.56, 0.64, 1] }], scale: [{ t: 1, v: 1.5, hold: true }], opacity: [{ t: 0.5, v: 0.3 }] };
  const keys = keysAt(kf, 1);
  assert.deepEqual(Object.keys(keys), ['pos', 'scale']);
  const out = pasteKeysAt({ pos: [{ t: 0, v: [0.1, 0.1] }, { t: 2.01, v: [0, 0] }] }, keys, 2);
  assert.deepEqual(out.pos.map((k) => k.t), [0, 2], 'o quadro que estava no mesmo ponto é trocado');
  assert.deepEqual(out.pos[1].cb, [0.34, 1.56, 0.64, 1], 'a curva vai junto');
  assert.deepEqual(out.scale, [{ t: 2, v: 1.5, hold: true }]);
  assert.equal(keysAt(kf, 0.7), null);
});

test('render: Fade In + Pop In aplicados por preset saem no vídeo (pixels)', () => {
  const W = 320;
  const H = 240;
  const base = { key: 'p', text: 'OI', start: 0, end: 3, x: 0.5, y: 0.5, size: 0.2, color: '#FFFFFF', stroke: false, animIn: 'none', animOut: 'none' };
  const fadeIn = { ...base, ...applyKfPreset(base, 'fade-in', { dur: 1, ease: 'linear' }).patch };
  const ass = buildTextAss(cleanTextLayers([fadeIn]), { width: W, height: H });
  const peak = (buf) => buf.reduce((m, v) => Math.max(m, v), 0);
  assert.ok(peak(frameAt(ass, W, H, 0.04)) < 40, 'começa invisível (opacidade 0)');
  const mid = peak(frameAt(ass, W, H, 0.5));
  assert.ok(mid > 70 && mid < 190, `metade do fade: ${mid}`);
  assert.ok(peak(frameAt(ass, W, H, 1.5)) > 230, 'inteiro depois');
  const pop = { ...base, ...applyKfPreset(base, 'pop-in', { dur: 0.6 }).patch };
  const assP = buildTextAss(cleanTextLayers([pop]), { width: W, height: H });
  const area = (buf) => buf.reduce((n, v) => n + (v > 128 ? 1 : 0), 0);
  const a0 = area(frameAt(assP, W, H, 0.12));
  const a1 = area(frameAt(assP, W, H, 1.5));
  assert.ok(a1 > 200 && a0 < a1 * 0.7, `cresce até o tamanho: ${a0} → ${a1}`);
});

/** Um quadro (cinza) do ASS no instante t. */
function frameAt(ass, W, H, t) {
  const dir = tmpDir('rf-kfp-');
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
