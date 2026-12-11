// Estilo "Motion Design" (regras do pacote do dono): cenas que se transformam (disco que cresce),
// câmera contínua que nunca recua na tela, texto em foco no centro e sons com tom variado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';
import { designPlan, sentenceCase, shortLines, pushAt } from '../../shared/designMotion.js';
import { letterFrame, TEXT_ANIMS_IN, WORD_SAMPLED } from '../../shared/textLayers.js';
import { KINETIC_THEMES } from '../../shared/kinetic.js';
import { buildSfxMix } from '../src/pipeline/sfx.js';
import { runPipeline } from '../src/pipeline/index.js';
import { config } from '../src/config.js';
import { ensureDirs } from '../src/storage.js';

config.transcribe.provider = 'mock';

// fala de exemplo: frases com pausa entre elas
function speech(sentences, gap = 0.6) {
  let t = 0.3;
  return sentences.map((s) => {
    const words = s.split(' ').map((w) => { const x = { word: w, start: +t.toFixed(2), end: +(t + 0.3).toFixed(2) }; t += 0.34; return x; });
    t += gap;
    return { start: words[0].start, end: words[words.length - 1].end, text: s, words };
  });
}
const SEG = speech([
  'Você está perdendo dinheiro todos os dias.', 'O erro é simples de resolver.', 'Eu vou te mostrar como fazer isso.',
  'Primeiro organize as suas finanças.', 'Depois corte o que não traz resultado.', 'Em 30 dias tudo muda.',
  'Funciona para qualquer pessoa.', 'Comenta aqui e segue para mais.',
]);
const DUR = SEG[SEG.length - 1].end + 1.2;

test('tema existe e a animação de texto em foco não tem escala nem pulo', () => {
  assert.ok(KINETIC_THEMES.design);
  assert.ok(TEXT_ANIMS_IN['palavras-foco'] && WORD_SAMPLED.includes('palavras-foco'));
  let prevBlur = Infinity;
  let prevDy = Infinity;
  for (let p = 0; p <= 1.0001; p += 0.1) {
    const f = letterFrame('letras-foco', p);
    assert.equal(f.scale, 1);
    assert.ok(f.blur <= prevBlur + 1e-9 && f.dy <= prevDy + 1e-9, 'desfoque e subida só diminuem');
    prevBlur = f.blur;
    prevDy = f.dy;
  }
  assert.ok(letterFrame('letras-foco', 0).blur > 0.01 && letterFrame('letras-foco', 1).blur < 1e-9);
});

test('texto: caixa de frase, ponto final e linhas curtas', () => {
  assert.equal(sentenceCase('VOCÊ ESTÁ perdendo DINHEIRO'), 'Você está perdendo dinheiro.');
  assert.equal(sentenceCase('Como faz isso?'), 'Como faz isso?');
  assert.equal(sentenceCase('use o CRM certo,'), 'Use o CRM certo.');
  const l = shortLines('Depois corte o que não traz resultado.');
  assert.equal(l.length, 2);
  assert.ok(Math.max(...l.map((x) => x.length)) <= 22);
});

test('câmera: rápida no começo, devagar depois, sempre para dentro', () => {
  const a = pushAt(0.2) - pushAt(0);
  const b = pushAt(1) - pushAt(0.8);
  assert.ok(a > b * 4, `começo ${a} × fim ${b}`);
  for (let q = 0; q < 1; q += 0.05) assert.ok(pushAt(q + 0.05) >= pushAt(q));
});

test('plano: disco antecipa e cobre, câmera nunca recua na tela, texto no centro, sons variados', () => {
  const plan = designPlan({ segments: SEG, dur: DUR, aspect: 9 / 16, amount: 'muitos' });
  assert.ok(plan.morphs.length >= 1, 'tem transformação');
  const discs = plan.layers.filter((l) => l.design === 'morph');
  assert.equal(discs.length, plan.morphs.length);
  for (const d of discs) {
    const sc = d.kf.scale.map((k) => k.v);
    assert.ok(sc[1] < sc[0] && sc[1] / sc[0] > 0.88, 'antecipação (~8%)');
    assert.equal(sc[sc.length - 1], 1);
    assert.ok(d.h >= Math.sqrt(1 + (9 / 16) ** 2), 'cobre o quadro');
  }
  // câmera: entre as transformações a escala só cresce; só recua (salto) nos instantes cobertos
  const ks = plan.keys;
  for (let i = 1; i < ks.length; i++) {
    if (ks[i].scale < ks[i - 1].scale - 1e-9) {
      assert.ok(ks[i - 1].hold, 'recuo só como salto (hold)');
      assert.ok(plan.morphs.some((m) => Math.abs(m - ks[i].t) < 0.05), `salto em ${ks[i].t} coberto pelo disco`);
    }
  }
  assert.ok(ks.every((k) => k.scale >= 1 && k.scale <= 1.13));
  // cartão final (CTA): câmera parada
  const cta = plan.layers.filter((l) => l.design === 'cta');
  assert.equal(cta.length, 2);
  const last = ks[ks.length - 1];
  assert.ok(last.hold && last.t <= cta[0].start + 0.05);
  assert.ok(cta.every((l) => l.x === 0.5 && l.y === 0.5), 'chamada no centro');
  const texts = plan.layers.filter((l) => l.design === 'text');
  assert.ok(texts.length >= 3);
  for (const t of texts) {
    assert.equal(t.x, 0.5);
    assert.equal(t.animIn, 'palavras-foco');
    assert.match(t.text, /^[A-ZÀ-Ý0-9]/u);
    assert.match(t.text, /[.!?…]$/u);
    for (const ln of t.text.split('\n')) assert.ok(ln.length <= 26, ln);
  }
  // sons: cliques sobem de tom; nenhum whoosh na transformação (só batida suave)
  const clicks = plan.sfx.filter((s) => s.why === 'texto entrando');
  assert.ok(clicks.length >= 3);
  for (let i = 1; i < clicks.length; i++) assert.ok((clicks[i].pitch || 1) >= (clicks[i - 1].pitch || 1));
  assert.ok(new Set(clicks.map((c) => `${c.pitch}|${c.volume}`)).size > 1, 'repetições não são idênticas');
  for (const m of plan.morphs) {
    const at = plan.sfx.filter((s) => Math.abs(s.t - m) < 0.05);
    assert.ok(at.some((s) => /transformação/.test(s.why)));
    assert.ok(!at.some((s) => /whoosh|air/.test(s.type)), 'transformação sem whoosh');
  }
});

test('buildSfxMix: tom muda a altura do som (asetrate)', () => {
  const mix = buildSfxMix([{ t: 1, type: 'pop', pitch: 1.2 }, { t: 2, type: 'pop' }]);
  assert.match(mix.filter, /asetrate=52920,aresample=44100,adelay/);
  assert.equal((mix.filter.match(/asetrate/g) || []).length, 1);
});

// cor média de uma região de um quadro
function avgColor(file, t, w, h, box) {
  const r = spawnSync(ffmpegPath, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `crop=${box.w}:${box.h}:${box.x}:${box.y}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 26 });
  const b = r.stdout;
  const s = [0, 0, 0];
  for (let i = 0; i + 2 < b.length; i += 3) { s[0] += b[i]; s[1] += b[i + 1]; s[2] += b[i + 2]; }
  const n = b.length / 3 || 1;
  return s.map((v) => v / n);
}

test('render: o disco cobre o quadro na transformação e a câmera empurra (pixels)', async () => {
  await ensureDirs();
  const id = `test_design_${Date.now()}`;
  const work = path.join(config.paths.work, id);
  await fs.mkdir(work, { recursive: true });
  const input = path.join(work, 'in.mp4');
  const mk = spawnSync(ffmpegPath, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=360x640:rate=24:duration=22', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=22',
    '-filter_complex', "[1:a]volume='if(lt(mod(t,2.6),2.0),0.6,0)':eval=frame[a]", '-map', '0:v', '-map', '[a]', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', input]);
  assert.equal(mk.status, 0);
  try {
    const report = await runPipeline({ id, inputPath: input, workDir: work, outputsDir: config.paths.outputs,
      options: { kinetic: true, kineticTheme: 'design', kineticAmount: 'muitos', cutSilence: false, captions: false, colorLook: 'none', aspect: 'original' } }, () => {});
    assert.ok(report.kinetic?.scenes > 0, JSON.stringify(report.kinetic));
    const out = path.join(config.paths.outputs, `${id}.mp4`);
    const morphs = report.kinetic.morphs || [];
    assert.ok(morphs.length >= 1, JSON.stringify(report.kinetic));
    const tm = morphs[0];
    // no instante da transformação o centro do quadro é a cor do disco (#0D0B14)
    const c = avgColor(out, tm + 0.01, 360, 640, { x: 60, y: 120, w: 240, h: 400 });
    assert.ok(c.every((v) => v < 40), `centro coberto: ${c.map((v) => v.toFixed(0))}`);
    // 0,4 s antes o disco ainda é pequeno: o canto do quadro mostra o vídeo (colorido)
    const before = avgColor(out, tm - 0.45, 360, 640, { x: 0, y: 0, w: 80, h: 80 });
    assert.ok(Math.max(...before) > 60, `antes: ${before.map((v) => v.toFixed(0))}`);
    await fs.rm(out, { force: true });
  } finally {
    await fs.rm(work, { recursive: true, force: true });
  }
});
