// B-roll da própria pessoa (v1.154): cenas de um vídeo enviado e imagens criadas com o Gemini. O Gemini
// aqui é simulado (a chave é de cada pessoa); os vídeos e o render são de verdade.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { tmpDir } from '../testkit/tmp.js';
import { bestPairs, centered, numbered, orderEvidence, phrasesOf, placeScenes } from '../../shared/brollPlace.js';
import { BIBLE_STORIES } from '../../shared/bibleStories.js';
import { STORY_LOOK, lookOf } from '../../shared/bibleLook.js';
import { wordPieces } from '../src/pipeline/wordPieces.js';
import { appPrompt, geminiAspect, imagePrompt, storyOfMoment } from '../../shared/imagePrompt.js';

const DIR = tmpDir('broll-own-');
process.env.DATA_DIR = DIR;
const { findScenes, placeOwnMedia, slotsFor, shotsFrom, spread } = await import('../src/pipeline/ownScenes.js');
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
});

const talk = (lines) => {
  let t = 0.3;
  return lines.map((text) => {
    const words = text.split(' ').map((word) => { const w = { word, start: +t.toFixed(2), end: +(t + 0.3).toFixed(2) }; t += 0.36; return w; });
    t += 0.7;
    return { start: words[0].start, end: words[words.length - 1].end, text, words };
  });
};
const FALA = talk(['Todo mundo começa a manhã com um café bem quente.', 'Depois a gente pega a estrada e dirige até o trabalho.', 'No escritório a equipe se reúne em volta da mesa.', 'No fim do dia eu corro na praia para descansar.', 'E você, como organiza o seu dia inteiro?']);
/** Semelhança de mentira: a cena k mostra a frase truth[k]. */
const fakeSims = (truth) => async (texts, thumbs) => texts.map((_, i) => thumbs.map((__, j) => 0.25 + (truth[j] === i ? 0.06 : 0) + ((i * 7 + j * 3) % 5) * 0.002));
const clips = (n) => Array.from({ length: n }, (_, i) => ({ id: `v${i}`, path: '/x', kind: 'video', name: `v${i}.mp4` }));
const oneScene = async () => [{ start: 0, end: 6, thumb: 'data:image/jpeg;base64,QUJD' }];

test('cada vídeo enviado entra na frase que mostra, em qualquer ordem de envio', async () => {
  const slots = await slotsFor(FALA, { duration: 40 });
  const find = (re) => slots.findIndex((s) => re.test(s.said));
  const truth = [find(/praia/), find(/café/), find(/escritório/), find(/estrada/)];
  const r = await placeOwnMedia({ media: clips(4), segments: FALA, duration: 40, tmp: f('z'), scenesOf: oneScene, sims: fakeSims(truth) });
  assert.equal(r.by, 'imagem');
  assert.equal(r.moments.length, 4, 'todos os vídeos têm vez');
  const said = Object.fromEntries(r.moments.map((m) => [m.mediaId, m.said]));
  assert.match(said.v0, /praia/);
  assert.match(said.v1, /café/);
  assert.match(said.v2, /escritório/);
  assert.match(said.v3, /estrada/);
  // na hora da fala: começa com a frase, não atropela a próxima cena, o meio da cena no meio do momento
  const words = FALA.flatMap((s) => s.words);
  const cafe = r.moments.find((m) => m.mediaId === 'v1');
  assert.ok(Math.abs(cafe.start - Math.max(0.8, words[0].start)) < 0.6);
  for (let i = 1; i < r.moments.length; i++) assert.ok(r.moments[i].start >= r.moments[i - 1].end - 0.001);
  assert.ok(r.moments.every((m) => m.at >= 0 && m.at + (m.end - m.start) <= 6.01));
});

test('trecho que a pessoa já ocupou fica livre; sem o modelo, as cenas entram na ordem de envio; arquivo ruim não derruba', async () => {
  const busy = [{ start: 0, end: 6 }];
  const r = await placeOwnMedia({ media: clips(3), segments: FALA, duration: 40, tmp: f('z'), scenesOf: oneScene, sims: async () => { throw new Error('sem internet'); }, blocked: busy });
  assert.equal(r.by, 'ordem');
  assert.deepEqual(r.moments.map((m) => m.mediaId), ['v0', 'v1', 'v2']);
  assert.ok(r.moments.every((m) => m.start >= 6));
  const r2 = await placeOwnMedia({ media: clips(2), segments: FALA, duration: 40, tmp: f('z'), scenesOf: async (m) => { if (m.id === 'v0') throw new Error('corrompido'); return oneScene(); }, sims: fakeSims([1]) });
  assert.deepEqual(r2.bad, ['v0.mp4']);
  assert.equal(r2.moments.length, 1);
  await assert.rejects(placeOwnMedia({ media: clips(1), segments: FALA, duration: 40, tmp: f('z'), scenesOf: async () => { throw new Error('x'); } }), /não deu para ler/);
});

test('cenas parecidas enviadas na ordem da história: a ordem desempata; ordem ao acaso não vale', () => {
  const N = 8;
  const rnd = (() => { let s = 5; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
  const slots = Array.from({ length: N }, (_, i) => ({ start: i * 6, end: i * 6 + 3 }));
  const scenes = Array.from({ length: N }, (_, j) => ({ start: 0, end: 6, file: `v${j}` }));
  // a cena certa é só um pouco melhor, e a vizinha às vezes ganha
  const base = slots.map((_, i) => scenes.map((__, j) => 0.25 + 0.02 * Math.exp(-Math.abs(i - j)) + rnd() * 0.012));
  const good = placeScenes(slots, scenes, base, { duration: 60 }).filter((p) => p.slot === p.scene).length;
  assert.ok(good >= N - 1, `${good} de ${N}`);
  const mix = [5, 2, 7, 0, 3, 6, 1, 4];
  assert.ok(numbered(['cena 1.mp4', 'cena 2.mp4', 'cena 3.mp4']) && numbered(['01.mov', '02.mov', '03.mov']));
  assert.ok(!numbered(['cena 2.mp4', 'cena 1.mp4', 'cena 3.mp4']) && !numbered(['IMG_2031.mov', 'IMG_2032.mov', 'IMG_2033.mov']) && !numbered(['davi.mp4', 'rei.mp4', 'caverna.mp4']));
  assert.ok(orderEvidence(centered(base)) >= 0.95);
  assert.ok(orderEvidence(centered(base.map((r) => mix.map((j) => r[j])))) < 0.95);
  assert.deepEqual(bestPairs([[1, 5, 0], [4, 5, 0]]), [1, 0], 'o melhor do conjunto, não de cada um');
});

test('história da Bíblia: os momentos dela, cada um com o que se vê; as descrições batem com as histórias', async () => {
  for (const s of BIBLE_STORIES) assert.equal(STORY_LOOK[s.id]?.length, s.beats.length, s.id);
  assert.match(lookOf('saul-caverna-6'), /cutting the robe of a king/);
  assert.equal(lookOf('crucificacao'), '');
  const segs = talk(['Olha só esta história aqui.', 'Davi se esconde numa caverna com os seus homens.', 'E quem entra na caverna, sozinho, é o rei Saul.', 'Davi puxa a faca e corta só a ponta do manto.', 'Quando o chefe for injusto, lembre disso.']);
  const slots = await slotsFor(segs, { duration: 60, nScenes: 3 });
  assert.equal(slots.length, 3);
  assert.ok(slots.every((x) => !/david|saul/i.test(x.look[0])), 'sem nome próprio: o modelo não sabe quem é');
});

test('a IA de texto descreve as frases; frase sem imagem só recebe cena se sobrar', async () => {
  const ask = async (_s, user) => ({ text: JSON.stringify({ looks: user.split('\n').map((l) => (/você/.test(l) ? '' : 'a cup of hot coffee on a table')) }) });
  const slots = await slotsFor(FALA, { duration: 40, cfg: { groqKey: 'g' }, ask });
  assert.ok(slots.some((s) => s.look[0] === 'a cup of hot coffee on a table' && s.look.length === 2));
  assert.ok(slots.find((s) => /você/.test(s.said)).extra);
});

test('fala em pedaços do tamanho de uma cena; texto em pedaços do vocabulário', () => {
  const p = phrasesOf(FALA);
  assert.ok(p.every((x) => x.end - x.start <= 6.1));
  assert.ok(p.every((x, i) => !i || x.start >= p[i - 1].end));
  assert.equal(p.map((x) => x.text).join(' '), FALA.map((s) => s.text).join(' '), 'nada se perde');
  const vocab = new Map(['[PAD]', '[UNK]', '[CLS]', '[SEP]', 'o', 'rei', 'cor', '##ta', ','].map((w, i) => [w, i]));
  assert.deepEqual(wordPieces('o rei corta, xyz', vocab), [2, 4, 5, 6, 7, 8, 1, 3]);
});

// o modelo de verdade (226 MB) só roda onde já foi baixado: RISEFRAME_CLIP_DIR aponta a pasta
test('modelo de verdade: a frase em português acha a imagem', { skip: !process.env.RISEFRAME_CLIP_DIR }, async () => {
  const { clipSims } = await import('../src/pipeline/clipModel.js');
  fs.mkdirSync(path.join(DIR, 'models'), { recursive: true });
  for (const n of fs.readdirSync(process.env.RISEFRAME_CLIP_DIR)) fs.symlinkSync(path.join(process.env.RISEFRAME_CLIP_DIR, n), path.join(DIR, 'models', n));
  const pic = (color, name) => { ff('-f', 'lavfi', '-i', `color=${color}:s=320x240`, '-frames:v', '1', f(name)); return fs.readFileSync(f(name)); };
  const s = await clipSims([['uma parede vermelha'], ['uma parede azul']], [pic('blue', 'b.jpg'), pic('red', 'r.jpg')]);
  assert.ok(s[0][1] > s[0][0] && s[1][0] > s[1][1], JSON.stringify(s));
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

test('automático: as cenas da pessoa entram no vídeo pronto, cada uma no seu momento', async () => {
  fs.mkdirSync(f('w9'));
  const r = await insertBroll(f('base.mp4'), f('w9'), { duration: 8, width: 360, height: 640, fps: 30, hasAudio: false }, { brollMoments: [
    { start: 1, end: 3, own: true, file: f('film.mp4'), at: 6.5, term: 'azul' }, { start: 4, end: 6, own: true, file: f('film.mp4'), at: 0.2, term: 'vermelho' }] }, { brollLayout: 'fullscreen', brollMax: 1 });
  assert.equal(r.inserted, 2, 'o limite automático não corta os vídeos da pessoa');
  assert.ok(colorAt(r.output, 2, '360:300:0:100')[2] > 120);
  assert.ok(colorAt(r.output, 5, '360:300:0:100')[0] > 120);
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

test('momento criado à mão: a cena descrita diz a história; o pedido para o app do Gemini leva o formato', () => {
  const p = appPrompt({ query: '', queryPt: 'nova imagem' }, { extra: 'jogam Daniel na cova dos leões', said: 'procuraram um erro na vida dele', speech: 'a fala', aspect: '9:16' });
  assert.match(p, /vertical, aspect ratio 9:16/);
  assert.match(p, /jogam Daniel/);
  assert.match(p, /Daniel: an old man/);
  assert.match(p, /ancient Babylon/);
  assert.doesNotMatch(p, /Brazil|nova imagem|earlier images/);
  assert.match(p, /only the context/);
  assert.match(appPrompt({ query: 'x' }, { aspect: '16:9', again: true }), /horizontal[\s\S]*earlier images in this chat/);
  // nome comum numa cena de hoje não vira passagem bíblica
  for (const extra of ['Paulo monta a cavalo', 'Daniel abre a janela do escritório', 'Pedro jogando futebol na praia']) assert.doesNotMatch(imagePrompt({ query: '' }, { extra, speech: 'x' }), /Bible/, extra);
  // a frase sozinha também serve, e nunca o nome provisório do momento
  assert.match(imagePrompt({ query: '', queryPt: 'nova imagem' }, { said: 'reuni a equipe' }), /Scene: reuni a equipe\./);
  assert.ok(geminiError(429, { error: { message: 'free_tier_requests, limit: 0' } }).free);
  assert.ok(!geminiError(429, { error: { message: 'Resource exhausted' } }).free);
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
