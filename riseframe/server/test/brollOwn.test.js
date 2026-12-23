// B-roll da própria pessoa (v1.154): cenas de um vídeo enviado e imagens criadas com o Gemini. O Gemini
// aqui é simulado (a chave é de cada pessoa); os vídeos e o render são de verdade.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { tmpDir } from '../testkit/tmp.js';
import { geminiAspect, imagePrompt, storyOfMoment } from '../../shared/imagePrompt.js';

const DIR = tmpDir('broll-own-');
process.env.DATA_DIR = DIR;
const { findScenes, matchScenes, inOrder, shotsFrom, spread, cutScene } = await import('../src/pipeline/ownScenes.js');
const { hasPicture } = await import('../src/pipeline/youtubeScenes.js');
const { geminiImage, cleanGeminiKey, geminiError, readGeminiImage } = await import('../src/pipeline/geminiImage.js');
const { insertBroll, bibleCandidates } = await import('../src/pipeline/broll.js');
const { ffmpegPath } = await import('../src/pipeline/ffmpeg.js');
const ff = (...a) => execFileSync(ffmpegPath, ['-v', 'error', '-y', ...a]);
const f = (n) => path.join(DIR, n);
ff('-f', 'lavfi', '-i', 'color=gray:s=360x640:d=8:r=30', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', f('base.mp4'));
const KEY = 'AIzaSyTeste-chave_falsa_1234567890abcd';
/** Cor média (r,g,b) de um pedaço do quadro em `t`. */
const colorAt = (file, t, crop) => [...execFileSync(ffmpegPath, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `crop=${crop},scale=1:1:flags=area,format=rgb24`, '-f', 'rawvideo', '-'])];
const near = (c, want, tol = 45) => c.every((v, i) => Math.abs(v - want[i]) <= tol);

test('cortes viram cenas: sem preto, sem piscada, plano comprido dividido, espalhadas pelo vídeo', () => {
  const s = shotsFrom([4, 5, 5.4, 30], 0, 40, [{ start: 3.6, end: 5 }]);
  assert.ok(s.every((x) => x.end - x.start >= 1.4));
  assert.ok(s.every((x) => x.end <= 3.6 || x.start >= 5), 'nada do trecho preto');
  assert.ok(s.filter((x) => x.start >= 5.4 && x.end <= 30).length >= 2, 'plano de 25 s vira mais de uma opção');
  const l = spread(Array.from({ length: 100 }, (_, i) => i), 10);
  assert.equal(l.length, 10);
  assert.ok(l[0] < 10 && l[9] > 90);
  assert.deepEqual(inOrder(3, 6), [1, 3, 5]);
  assert.deepEqual(inOrder(3, 2), [0, 1, -1], 'não repete cena');
});

test('a IA olha as cenas e escolhe; recusa fica sem cena; sem IA ou com erro, vale a ordem', async () => {
  const scenes = Array.from({ length: 30 }, (_, i) => ({ start: i * 3, end: i * 3 + 3, thumb: 'data:image/jpeg;base64,QUJD' }));
  const moments = [{ said: 'corta o manto' }, { said: 'a caverna' }, { said: 'o rei' }];
  let seen = null;
  const ask = async (_s, content) => { seen = content; return '{"picks":[{"m":1,"s":3},{"m":2,"s":3},{"m":3,"s":0}]}'; };
  const r = await matchScenes(moments, scenes, { cfg: { anthropicKey: 'k' }, ask });
  assert.equal(r.by, 'ia');
  assert.ok(r.picks[0] >= 0);
  assert.deepEqual(r.picks.slice(1), [-1, -1], 'cena repetida e recusada ficam de fora');
  assert.ok(seen.filter((x) => x.type === 'image').length <= 24, 'cabe no servidor da conta');
  assert.equal((await matchScenes(moments, scenes, { cfg: {}, ask })).by, 'ordem');
  assert.equal((await matchScenes(moments, scenes, { cfg: { anthropicKey: 'k' }, ask: async () => { throw new Error('caiu'); } })).by, 'ordem');
});

test('vídeo da pessoa → cenas com miniatura; a cena escolhida entra no vídeo pronto, sem faixa preta', async () => {
  ff('-f', 'lavfi', '-i', 'color=red:s=640x270:d=3:r=24', '-f', 'lavfi', '-i', 'testsrc=s=640x270:d=3:r=24', '-f', 'lavfi', '-i', 'color=blue:s=640x270:d=4:r=24',
    '-filter_complex', '[0]drawgrid=w=40:h=40:c=white[a];[2]drawgrid=w=40:h=40:c=white[c];[a][1][c]concat=n=3:v=1,pad=640:360:0:45', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', f('film.mp4'));
  const s = await findScenes(f('film.mp4'), { tmp: f('t') });
  assert.equal(s.length, 3);
  assert.ok(Math.abs(s[2].start - 6) < 0.3 && s.every((x) => x.thumb.startsWith('data:image/jpeg')));
  fs.mkdirSync(f('w1'));
  const r = await insertBroll(f('base.mp4'), f('w1'), { duration: 8, width: 360, height: 640, fps: 30, hasAudio: false }, {}, {
    brollLayout: 'top', brollPlan: [{ start: 1, end: 3, file: f('film.mp4'), kind: 'video', at: s[2].start }, { start: 4, end: 6, file: f('film.mp4'), kind: 'video', at: 0 }],
  });
  assert.equal(r.inserted, 2);
  for (const t of [1.2, 2.8]) { const c = colorAt(r.output, t, '360:300:0:10'); assert.ok(c[2] > 120 && c[0] < 110, `azul aos ${t}s: ${c}`); }
  const c2 = colorAt(r.output, 5, '360:300:0:10');
  assert.ok(c2[0] > 120 && c2[2] < 110, `vermelho: ${c2}`);
  const top = colorAt(r.output, 2, '200:6:80:2');
  assert.ok(top[2] > 90, `sem faixa preta no alto: ${top}`);
});

test('vídeo sem nenhum quadro não divide a tela; vídeo curto segura a última imagem', async () => {
  ff('-f', 'lavfi', '-i', 'color=green:s=320x240:d=1:r=25', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', f('curto.mp4'));
  try { ff('-ss', '30', '-i', f('curto.mp4'), '-t', '2', '-c:v', 'libx264', f('vazio.mp4')); } catch { fs.writeFileSync(f('vazio.mp4'), ''); }
  assert.equal(await hasPicture(f('vazio.mp4')), false);
  assert.equal(await hasPicture(f('curto.mp4')), true);
  fs.mkdirSync(f('w2'));
  const r = await insertBroll(f('base.mp4'), f('w2'), { duration: 8, width: 360, height: 640, fps: 30, hasAudio: false }, {}, {
    brollLayout: 'top', brollPlan: [{ start: 1, end: 3, file: f('vazio.mp4'), kind: 'video' }, { start: 4, end: 7, file: f('curto.mp4'), kind: 'video' }],
  });
  assert.equal(r.inserted, 1, 'o vazio fica de fora');
  assert.ok(near(colorAt(r.output, 6.7, '360:300:0:10'), [0, 128, 0]), 'a imagem fica até o fim do momento');
  assert.ok(near(colorAt(r.output, 2, '360:300:0:10'), [128, 128, 128]), 'o momento sem imagem fica com o vídeo inteiro');
});

test('pedido ao Gemini: cena da história, personagens fixos, foto e não desenho', () => {
  const p = imagePrompt({ query: 'david cuts the corner of saul robe', queryPt: 'Davi corta a ponta do manto', bible: 'saul-caverna-6' }, { said: 'Puxa a faca e corta só a ponta do manto', ref: true });
  assert.match(p, /Photorealistic/);
  assert.match(p, /Not an illustration.*not a comic/);
  assert.match(p, /David: a man of about 25/);
  assert.match(p, /King Saul/);
  assert.match(p, /Puxa a faca/);
  assert.match(p, /keep the same faces/);
  assert.equal(storyOfMoment('saul-caverna-6').ch, 24);
  // o Saulo de Damasco não é o rei Saul
  assert.doesNotMatch(imagePrompt({ query: 'conversion of saul road to damascus light', bible: 'saulo-1' }), /King Saul/);
  const comum = imagePrompt({ query: 'team meeting' }, { said: 'reuni a equipe', speech: 'como liderar' });
  assert.match(comum, /como liderar/);
  assert.doesNotMatch(comum, /Bible|ancient/);
  assert.match(imagePrompt({ query: 'x' }, { extra: 'Davi de costas' }), /Davi de costas/);
  assert.equal(geminiAspect('fullscreen', 9 / 16), '9:16');
  assert.ok(['1:1', '5:4'].includes(geminiAspect('top', 9 / 16)));
  assert.equal(geminiAspect('cartoes', 9 / 16), '4:5');
});

const ok = (bytes = 5000) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'pronto' }, { inlineData: { mimeType: 'image/png', data: Buffer.alloc(bytes, 7).toString('base64') } }] } }] }), { status: 200 });
const bad = (status, message, st = '') => new Response(JSON.stringify({ error: { message, status: st } }), { status });

test('Gemini: chave no cabeçalho, referência, troca de modelo, nova tentativa e erros claros', async () => {
  assert.equal(cleanGeminiKey(' curta '), '');
  assert.equal(cleanGeminiKey(` ${KEY}\n`), KEY);
  const calls = [];
  const seq = [bad(404, 'model not found'), bad(503, 'overloaded'), ok()];
  const img = await geminiImage('cena', { key: KEY, aspect: '5:4', ref: { data: Buffer.from('x'), type: 'image/jpeg' }, pause: 1, fetchFn: async (u, o) => { calls.push({ u, o }); return seq.shift(); } });
  assert.equal(img.model, 'gemini-2.5-flash-image');
  assert.equal(img.data.length, 5000);
  assert.equal(calls.length, 3);
  assert.ok(calls.every((c) => !c.u.includes(KEY) && c.o.headers['x-goog-api-key'] === KEY), 'a chave não vai no endereço');
  const body = JSON.parse(calls[0].o.body);
  assert.equal(body.generationConfig.imageConfig.aspectRatio, '5:4');
  assert.equal(body.contents[0].parts[0].inlineData.mimeType, 'image/jpeg');
  assert.ok(geminiError(400, { error: { message: 'API key not valid. Please pass a valid API key.' } }).badKey);
  assert.match(geminiError(429, { error: { message: 'Quota exceeded for metric generate_content_free_tier_requests, limit: 0' } }).message, /ative o faturamento/);
  assert.throws(() => readGeminiImage({ candidates: [{ finishReason: 'IMAGE_SAFETY' }] }), /escreva a cena de outro jeito/);
  let n = 0;
  await assert.rejects(geminiImage('x', { key: KEY, pause: 1, fetchFn: async () => { n++; return bad(400, 'API key not valid'); } }), (e) => e.badKey && !e.message.includes(KEY));
  assert.equal(n, 1, 'chave recusada não insiste');
});

test('automático com o Gemini: a 1ª imagem é referência das outras; sem saldo, para na primeira', async () => {
  ff('-f', 'lavfi', '-i', 'testsrc=s=640x512:d=1', '-frames:v', '1', f('g.png'));
  const png = fs.readFileSync(f('g.png'));
  const real = globalThis.fetch;
  const refs = [];
  globalThis.fetch = async (_u, o) => { refs.push(JSON.parse(o.body).contents[0].parts.length > 1); return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: png.toString('base64') } }] } }] }), { status: 200 }); };
  const mo = [1, 3, 5].map((s, i) => ({ start: s, end: s + 1.5, query: 'david cuts the corner of saul robe', bible: `saul-caverna-${i}`, must: ['david'] }));
  const run = (w) => { fs.mkdirSync(f(w)); return insertBroll(f('base.mp4'), f(w), { duration: 8, width: 360, height: 640, fps: 30, hasAudio: false }, { brollMoments: mo }, { brollLayout: 'top', imageSource: 'gemini', geminiKey: KEY }); };
  try {
    const r = await run('w3');
    assert.equal(r.inserted, 3);
    assert.deepEqual(refs.sort(), [false, true, true]);
    assert.ok(r.items.every((x) => /Gemini/.test(x.credit)));
    let n = 0;
    globalThis.fetch = async () => { n++; return bad(429, 'limit: 0 free_tier', 'RESOURCE_EXHAUSTED'); };
    const r2 = await run('w4');
    assert.equal(r2.inserted, 0);
    assert.equal(n, 1);
    assert.match(r2.reason, /faturamento/);
  } finally { globalThis.fetch = real; }
});

test('YouTube no modo bíblico fica por último e marcado como não conferido', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async (u) => ({ ok: true, status: 200, json: async () => (String(u).includes('/videos/') ? { videos: [] } : { photos: [{ id: 5, alt: 'antique dagger in hand', src: { large2x: 'https://p/5.jpg' } }] }) });
  try {
    const c = await bibleCandidates({ query: 'david cuts the corner of saul robe', must: ['david'] }, { source: 'youtube', apiKey: 'k', google: {}, limit: 4, noRemote: true });
    assert.equal(c[0].id, 'p5');
    assert.ok(c.filter((x) => x.source === 'youtube').every((x) => x.unseen));
  } finally { globalThis.fetch = real; }
});
