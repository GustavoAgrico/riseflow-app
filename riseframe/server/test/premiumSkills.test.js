// Habilidades "motion-graphics" (batida da música), "vox-style-video" (colagem editorial de papel) e
// "free-b-roll" (Unsplash, licença e créditos). Contas puras, o áudio de verdade e os pixels do VOX.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { onsetEnvelope, estimateBeats, gridBeats, nearestBeat, snapItems } from '../../shared/beatSync.js';
import { soundtrackPlan, renderSoundtrack } from '../../shared/soundtrack.js';
import { musicBeats } from '../src/pipeline/beats.js';
import { drawExplainer, previewScene, MOTION_STYLES } from '../../shared/motionEngine.js';
import { styleBeatsFor } from '../../shared/motionStyles.js';
import { registerFonts } from '../src/pipeline/motionRender.js';
import { elementFile } from '../src/pipeline/elements.js';
import { KINETIC_THEMES } from '../../shared/kinetic.js';
import { unsplashCandidates, pingUnsplash, licenseOf, STOCK_LICENSES } from '../src/pipeline/broll.js';
import { creditsOf, brollCreditLines } from '../../shared/sourceCredits.js';

const SR = 11025;
const click = (bpm, ph, d) => {
  const p = 60 / bpm;
  const r = spawnSync(ffmpegPath, ['-v', 'error', '-f', 'lavfi', '-i', `aevalsrc='0.8*exp(-40*mod(t-${ph}+${p}*100,${p}))*sin(2*PI*80*t)+0.05*random(0)':s=${SR}:d=${d}`, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  return new Float32Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.length / 4);
};

test('batida: andamento e fase certos (erro ≤ 20 ms em 30 s) em 96, 120 e 140 bpm', () => {
  for (const [bpm, ph] of [[96, 0.31], [120, 0.13], [140, 0.05]]) {
    const e = onsetEnvelope(click(bpm, ph, 30), SR);
    const r = estimateBeats(e.env, e.hopSec, { duration: 30, delay: e.delay });
    assert.ok(Math.abs(r.bpm - bpm) <= 0.6, `${bpm}: achou ${r.bpm}`);
    const p = 60 / bpm;
    const err = Math.max(...r.beats.map((b) => Math.abs(b - (ph + Math.round((b - ph) / p) * p))));
    assert.ok(err <= 0.02, `${bpm}: erro ${err.toFixed(3)} s`);
  }
});

test('batida: as trilhas geradas pelo app (Pulso, Tech, Épico) — a Épico não vira o dobro do andamento', () => {
  for (const style of ['pulso', 'tech', 'epico']) {
    const plan = soundtrackPlan({ dur: 20, style, seed: 3 });
    const e = onsetEnvelope(renderSoundtrack(plan, { sampleRate: SR }).left, SR);
    const r = estimateBeats(e.env, e.hopSec, { duration: 20, delay: e.delay });
    assert.ok(Math.abs(r.bpm - plan.bpm) <= 1, `${style}: ${plan.bpm} → ${r.bpm}`);
  }
  assert.deepEqual(gridBeats(120, 2.1), [0, 0.5, 1, 1.5, 2]);
});

test('batida pelo arquivo (rota do editor): música em .m4a', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'beat-'));
  try {
    const f = path.join(dir, 'm.m4a');
    const mk = spawnSync(ffmpegPath, ['-v', 'error', '-y', '-f', 'lavfi', '-i', "aevalsrc='0.8*exp(-40*mod(t+50,0.5))*sin(2*PI*80*t)':s=44100:d=10", '-c:a', 'aac', f]);
    assert.equal(mk.status, 0);
    const r = await musicBeats(f);
    assert.ok(Math.abs(r.bpm - 120) <= 1, String(r.bpm));
    assert.ok(r.beats.length >= 18 && r.confidence > 0.3, JSON.stringify({ n: r.beats.length, c: r.confidence }));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('encaixar na batida: só o que está perto (≤ 0,12 s) anda, e a duração fica', () => {
  const beats = [0, 0.5, 1, 1.5, 2];
  assert.equal(nearestBeat(0.93, beats), 1);
  assert.equal(nearestBeat(0.75, beats), null);
  const layers = [{ start: 0.42, end: 1.2 }, { start: 0.75, end: 1.5 }, { start: 1.505, end: 2 }];
  const r = snapItems(layers, beats, { start: (x) => x.start, move: (x, dt) => ({ ...x, start: +(x.start + dt).toFixed(3), end: +(x.end + dt).toFixed(3) }) });
  assert.equal(r.moved, 1);
  assert.deepEqual(r.items[0], { start: 0.5, end: 1.28 });
  assert.deepEqual(r.items[1], layers[1], 'longe da batida: fica');
  assert.deepEqual(r.items[2], layers[2], 'já na batida: fica');
});

test('VOX: estilo no seletor, uma cena por frase com o tipo certo (número → documento, objeto → círculo)', () => {
  assert.ok(KINETIC_THEMES.vox && MOTION_STYLES.vox);
  const ws = (t, s = 0) => t.split(' ').map((w, i) => ({ word: w, start: s + i * 0.3, end: s + i * 0.3 + 0.25 }));
  const chunks = [ws('O segredo do mercado'), ws('custa 300 reais por mês', 3), ws('o cérebro guarda a emoção', 6), ws('onde fica o mercado no mundo', 9)];
  const beats = styleBeatsFor('vox', chunks);
  assert.equal(beats[0].type, 'vx-stamp');
  assert.equal(beats[1].type, 'vx-doc');
  assert.ok(beats.every((b) => /^vx-/.test(b.type)));
  assert.ok(beats.some((b) => b.type === 'vx-rings' || b.type === 'vx-circle'));
});

test('VOX: cada cena desenha o papel creme, a tinta de destaque (carimbo/círculo/etiqueta) e o recorte em preto e branco', async () => {
  registerFonts();
  const img = await loadImage(elementFile('real/cash-pile'));
  const W = 270;
  const H = 480;
  const words = ['O', 'segredo', 'do', 'mercado', 'é', 'a', 'memória'].map((w, i) => ({ w, t: +(0.2 + i * 0.25).toFixed(2) }));
  for (const type of MOTION_STYLES.vox) {
    const c = createCanvas(W, H);
    const ctx = c.getContext('2d');
    drawExplainer(ctx, { style: 'vox', start: 0, end: 5, beats: [{ type, start: 0, end: 5, words, data: { keyword: 'memória', keys: ['segredo', 'mercado', 'memória'], text: 'o segredo do mercado é a memória', element: 'real/cash-pile' } }] }, 4, { W, H, image: () => img });
    const d = ctx.getImageData(0, 0, W, H).data;
    let cream = 0;
    let red = 0;
    let gray = 0;
    for (let i = 0; i < d.length; i += 4) {
      const [r, g, b] = [d[i], d[i + 1], d[i + 2]];
      if (r > 200 && g > 190 && b > 165 && r - b > 12 && r - b < 45) cream++;
      // tinta de destaque: vermelho do carimbo, coral do círculo ou marinho da etiqueta
      if ((r > 140 && g < 80 && b < 80) || (r > 190 && g > 95 && g < 135 && b > 75 && b < 115) || (r < 70 && g > 55 && g < 85 && b > 90 && b < 125)) red++;
      if (Math.abs(r - g) < 6 && Math.abs(g - b) < 6 && r < 120) gray++;
    }
    const n = W * H;
    assert.ok(cream / n > 0.35, `${type}: papel creme ${(cream / n).toFixed(2)}`);
    if (type !== 'vx-focus') assert.ok(red / n > 0.004, `${type}: tinta de destaque ${(red / n).toFixed(4)}`);
    if (type === 'vx-stamp' || type === 'vx-circle') assert.ok(gray / n > 0.01, `${type}: recorte em preto e branco ${(gray / n).toFixed(3)}`);
  }
  // cenas antigas salvas em projetos seguem com este desenho; o modelo novo é o palco 'st-vox' (stages.test.js)
  assert.equal(previewScene('vox').beats[0].data.look, 'st-vox');
});

test('Unsplash: foto com crédito, licença, página e o aviso de download só para a API do Unsplash', async () => {
  const calls = [];
  const fake = async (url, opts) => {
    calls.push({ url, auth: opts?.headers?.Authorization });
    return { ok: true, json: async () => ({ results: [
      { id: 'abc', alt_description: 'city at night', urls: { regular: 'https://images.unsplash.com/photo-1', small: 'https://images.unsplash.com/photo-1s' }, user: { name: 'Ana Lima' }, links: { html: 'https://unsplash.com/photos/abc', download_location: 'https://api.unsplash.com/photos/abc/download' } },
      { id: 'bad', urls: {}, user: { name: 'X' }, links: {} },
    ] }) };
  };
  const out = await unsplashCandidates('city night', { key: 'K', orientation: 'portrait', limit: 4, fetchFn: fake });
  assert.equal(out.length, 1);
  assert.match(calls[0].url, /^https:\/\/api\.unsplash\.com\/search\/photos\?query=city%20night.*orientation=portrait/);
  assert.equal(calls[0].auth, 'Client-ID K');
  assert.equal(out[0].credit, 'Foto de Ana Lima no Unsplash');
  assert.equal(out[0].license, STOCK_LICENSES.unsplash);
  assert.equal(out[0].page, 'https://unsplash.com/photos/abc');
  assert.equal(out[0].ping, 'https://api.unsplash.com/photos/abc/download');
  assert.deepEqual(await unsplashCandidates('x', { key: '', fetchFn: fake }), [], 'sem chave, sem Unsplash');
  assert.equal(await pingUnsplash('https://api.unsplash.com/photos/abc/download', 'K', fake), true);
  assert.equal(await pingUnsplash('https://evil.example/ping', 'K', fake), false, 'só a API do Unsplash');
  assert.deepEqual(licenseOf('pexels', 'http://inseguro'), { license: STOCK_LICENSES.pexels });
});

test('créditos para o post: imagens (autor, licença, página), música e sons, sem repetir', () => {
  const report = {
    broll: { items: [
      { credit: 'Foto de Ana Lima no Unsplash', license: STOCK_LICENSES.unsplash, page: 'https://unsplash.com/photos/abc' },
      { credit: 'Foto de Ana Lima no Unsplash', license: STOCK_LICENSES.unsplash, page: 'https://unsplash.com/photos/abc' },
      { credit: 'CC BY 4.0 · João · Wikimedia Commons', license: 'CC BY 4.0', page: 'https://commons.wikimedia.org/wiki/File:x.jpg' },
      { credit: null },
    ] },
    soundtrack: { credit: '"Song" de Fulano (CC BY 4.0) via Jamendo' },
    sfx: { real: { credits: ['impacto — Beltrano, CC0'] } },
  };
  const c = creditsOf(report);
  assert.deepEqual(c.sections.map((s) => s.title), ['Imagens de apoio', 'Música', 'Sons']);
  assert.equal(c.sections[0].lines.length, 2, 'repetida conta uma vez');
  assert.equal(c.sections[0].lines[1], 'CC BY 4.0 · João · Wikimedia Commons — https://commons.wikimedia.org/wiki/File:x.jpg', 'licença já no crédito não repete');
  assert.match(c.text, /^Imagens de apoio:\n• Foto de Ana Lima no Unsplash — Licença Unsplash/);
  assert.equal(creditsOf({}).text, '');
  assert.deepEqual(brollCreditLines([{ credit: 'A', page: 'javascript:alert(1)' }]), ['A'], 'página só https');
});
