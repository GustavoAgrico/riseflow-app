// B-roll escolhido pelo que se vê (v1.156). O modelo aqui é simulado (as medidas com o de verdade estão em
// docs/AVALIACAO-MOTION.md); os vídeos, o acervo e o render são de verdade.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { tmpDir } from '../testkit/tmp.js';
import { KIND_TEXTS, LOOK_FLOOR, kindsOf, pickByLook, refusedKind } from '../../shared/brollPick.js';

const DIR = tmpDir('broll-pick-');
process.env.DATA_DIR = DIR;
const { chooseByLook, libraryCands, lookAll, lookReady, lookTexts, onlyGuess } = await import('../src/pipeline/brollLook.js');
const { brollCandidates, insertBroll } = await import('../src/pipeline/broll.js');
const { parseOptions } = await import('../src/routes/jobs.js');
const { ffmpegPath } = await import('../src/pipeline/ffmpeg.js');
const ff = (...a) => execFileSync(ffmpegPath, ['-v', 'error', '-y', ...a]);
const f = (n) => path.join(DIR, n);
const colorAt = (file, t) => [...execFileSync(ffmpegPath, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', 'scale=1:1:flags=area,format=rgb24', '-f', 'rawvideo', '-'])];

/** Semelhanças com as perguntas fixas de uma imagem do tipo `t` (0,28 no tipo dela, 0,2 no resto). */
const TYPE = { foto: /real|photo of/, desenho: /cartoon|drawing/, texto: /slide with text|title card/, fala: /preaching|pulpit/ };
const kindRow = (t, shot = '') => KIND_TEXTS.map((x) => (TYPE[t].test(x) ? 0.28 : 0.2) + (shot && x.includes(shot) ? 0.1 : 0));
const K = (t, shot) => kindsOf(kindRow(t, shot));
const unit = (...v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };

test('o que a imagem é: desenho, slide e pregador saem; quem pede desenho ou livro recebe', () => {
  assert.equal(refusedKind(K('foto')), null);
  assert.equal(refusedKind(K('desenho'), { query: 'man walking' }), 'desenho');
  assert.equal(refusedKind(K('desenho'), { query: 'child drawing a house' }), null);
  assert.equal(refusedKind(K('desenho'), { query: 'art of david', bible: true }), 'desenho', 'na Bíblia, nunca desenho');
  assert.equal(refusedKind(K('texto'), { query: 'mountain sunrise' }), 'texto');
  assert.equal(refusedKind(K('texto'), { query: 'open book on table' }), null);
  assert.equal(refusedKind(K('fala'), { query: 'desert walk', source: 'youtube' }), 'fala');
  assert.equal(refusedKind(K('fala'), { query: 'desert walk', source: 'pexels' }), null, 'banco de vídeo: gente falando pode ser a cena');
  assert.equal(refusedKind(null), null);
  assert.equal(K('foto', 'wide').shot, 'wide');
  assert.equal(K('foto', 'close-up portrait').shot, 'face');
});

test('a escolha: a que mais mostra a cena; vídeo e acervo desempatam; fora do assunto não entra', () => {
  const c = (id, sim, x = {}) => ({ id, sim, kind: 'image', source: 'pexels', kinds: K('foto'), vec: null, ...x });
  const one = (cands) => pickByLook([{ query: 'dog on beach', cands }])[0];
  assert.equal(one([c('a', 0.24), c('b', 0.31), c('d', 0.28)]).order[0], 1);
  assert.equal(one([c('a', 0.285), c('b', 0.28, { kind: 'video' })]).order[0], 1);
  assert.equal(one([c('a', 0.30), c('b', 0.285, { source: 'acervo' })]).order[0], 1);
  assert.equal(one([c('a', 0.30), c('b', 0.25, { source: 'acervo' })]).order[0], 0, 'o acervo não ganha com imagem errada');
  const r = one([c('a', LOOK_FLOOR - 0.02), c('b', 0.3, { kinds: K('desenho') }), c('x', null)]);
  assert.deepEqual(r.order, [], 'melhor o rosto do que imagem sem sentido');
  assert.deepEqual(r.out.map((o) => o.why), ['sem relação', 'desenho']);
  assert.deepEqual(one([c('a', 0.3), c('x', null)]).order, [0, 1], 'miniatura que não abriu: só de reserva');
  assert.equal(one([c('y', 0.33, { unseen: true, source: 'youtube' }), c('a', 0.26)]).order[0], 1, 'cena do YouTube fica atrás dos bancos');
});

test('um momento depois do outro: nada de imagem repetida, e o plano varia quando dá no mesmo', () => {
  const praia = unit(1, 0.02, 0);
  const c = (id, sim, vec, shot = '') => ({ id, sim, kind: 'video', source: 'pexels', kinds: K('foto', shot), vec });
  const r = pickByLook([
    { query: 'beach', cands: [c('a', 0.30, praia, 'wide')] },
    { query: 'beach walk', cands: [c('b', 0.31, unit(1, 0.05, 0), 'wide'), c('d', 0.27, unit(0.4, 1, 0))] },
    { query: 'sea', cands: [c('e', 0.285, unit(0.2, 0, 1), 'wide'), c('g', 0.28, unit(0, 0.3, 1))] },
  ]);
  assert.deepEqual(r.map((x) => x.order[0]), [0, 1, 0]);
  const same = pickByLook([{ query: 'a', cands: [c('e', 0.3, unit(0, 0, 1), 'wide')] }, { query: 'b', cands: [c('h', 0.285, unit(0.3, 1, 0), 'wide'), c('g', 0.28, unit(1, 0.3, 0))] }]);
  assert.equal(same[1].order[0], 1, 'dois planos abertos seguidos: troca pelo outro quase igual em nota');
  const only = pickByLook([{ query: 'a', cands: [c('a', 0.3, praia)] }, { query: 'b', cands: [c('a', 0.3, praia)] }]);
  assert.equal(only[1].order[0], 0, 'sem outra opção, fica');
});

const PNG = Buffer.concat([Buffer.from('imagem '), Buffer.alloc(900, 65)]);
const okFetch = (bad = /nunca/) => async (u) => (bad.test(u) ? new Response('x', { status: 404 }) : new Response(Buffer.concat([Buffer.from(`${u} `), PNG]), { headers: { 'content-type': 'image/jpeg' } }));
/** Modelo de mentira: a miniatura cujo endereço traz o nome da busca é a certa; "slide" no endereço = texto. */
const fakeLook = (log = []) => async (texts, images) => {
  const name = (b) => (Array.isArray(b) ? 'vetor' : Buffer.isBuffer(b) ? b.toString('latin1', 0, 60) : '');
  log.push(images.length);
  const sims = texts.map(([t], i) => images.map((b) => (i < KIND_TEXTS.length ? kindRow(/slide/.test(name(b)) ? 'texto' : 'foto')[i] : name(b).includes(t.split(' ')[0]) ? 0.33 : 0.21)));
  return { sims, vecs: images.map((b, j) => (Array.isArray(b) ? b : Array.from({ length: 8 }, (_, k) => (k === j % 8 ? 1 : 0)))) };
};
const cand = (id, thumb, x = {}) => ({ id, thumb, link: `https://x.test/${id}.mp4`, kind: 'video', source: 'pexels', desc: '', ...x });

test('dezenas de opções: a certa sobe mesmo no fim da lista, o slide sai; sem miniatura ou sem modelo, segue como antes', async () => {
  const many = Array.from({ length: 30 }, (_, i) => cand(`n${i}`, `https://t.test/outra-${i}.jpg`));
  const m = { query: 'cachorro na praia', cands: [cand('s', 'https://t.test/slide-cachorro.jpg'), ...many, cand('ok', 'https://t.test/cachorro.jpg')] };
  const brand = { query: 'Nike logo', entity: 'Nike', cands: [cand('l', 'https://t.test/l.jpg')] };
  const log = [];
  const r = await chooseByLook([m, brand], { look: fakeLook(log), fetchFn: okFetch() });
  assert.equal(r[0].cands[0].id, 'ok');
  assert.deepEqual(r[0].out.map((c) => [c.id, c.why]), [['s', 'texto']]);
  assert.deepEqual([r[1].looked, r[1].cands[0].id], [false, 'l'], 'nome citado: o resultado certeiro, sem mexer');
  assert.equal(log[0], 32);
  let again = null;
  await chooseByLook([m], { look: async (t, images) => { again = images; return fakeLook()(t, images); }, fetchFn: okFetch(/./) });
  assert.ok(again.length === 32 && again.every(Array.isArray), 'já vistas: não baixa nem passa no modelo de novo');
  const outro = { query: 'gato', cands: [cand('g', 'https://t.test/gato-novo.jpg')] };
  assert.equal(await chooseByLook([outro], { look: fakeLook(), fetchFn: okFetch(/./) }), null);
  assert.equal(await chooseByLook([outro], { look: async () => { throw new Error('sem memória'); }, fetchFn: okFetch() }), null);
  assert.ok(!onlyGuess(r[0]) && !onlyGuess(r[1]) && !onlyGuess(null));
  assert.ok(onlyGuess({ looked: true, cands: [{ sim: 0.22 }] }) && onlyGuess({ looked: true, cands: [] }), 'palpite não entra sozinho sem IA');
  assert.equal(await lookReady(), false, 'os testes não baixam o modelo');
  assert.deepEqual(lookTexts({ query: 'dog', queryPt: 'cachorro' }), ['dog', 'cachorro']);
  assert.match(lookTexts({ query: 'x', bible: 'saul-caverna-6' })[0], /cutting the robe/);
});

test('acervo da pessoa: lido uma vez por arquivo; arquivo apagado ou trocado não atrapalha', async () => {
  fs.writeFileSync(f('foto.jpg'), 'x'.repeat(50));
  const media = [{ id: 'm1', path: f('foto.jpg'), kind: 'image', name: 'praia.jpg' }, { id: 'm2', path: f('sumiu.mp4'), kind: 'video', name: 'sumiu' }, { id: 'm3', path: f('foto.jpg'), kind: 'audio' }];
  let reads = 0;
  const scenesOf = async () => { reads++; return [{ start: 0, end: 5, image: true, thumb: 'data:image/jpeg;base64,Y2FjaG9ycm8=' }]; };
  const a = await libraryCands(media, { scenesOf });
  assert.deepEqual(a.map((c) => [c.id, c.mediaId, c.source, c.at]), [['lib:m1:0', 'm1', 'acervo', null]]);
  const r = await lookAll([{ query: 'cachorro', cands: [] }], { media, look: fakeLook(), fetchFn: okFetch() });
  assert.equal(r[0].cands[0].mediaId, 'm1', 'momento sem nada nos bancos: o acervo resolve');
  const b = await libraryCands(media, { scenesOf });
  assert.equal(reads, 1);
  assert.equal(b[0].vec.length, 8, 'a conta da imagem também fica guardada');
  fs.writeFileSync(f('foto.jpg'), 'y'.repeat(99));
  await libraryCands(media, { scenesOf });
  assert.equal(reads, 2, 'arquivo trocado: lê de novo');
  assert.equal((await libraryCands([{ id: 'novo', path: f('foto.jpg'), kind: 'image' }], { scenesOf, budgetMs: -1 })).length, 0, 'sem tempo: fica para o próximo');
});

test('no vídeo pronto: a busca pede muitas, entra a que mostra a cena, e a cena do acervo é cortada do arquivo', async () => {
  ff('-f', 'lavfi', '-i', 'color=gray:s=180x320:d=8:r=30', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', f('base.mp4'));
  ff('-f', 'lavfi', '-i', 'color=red:s=180x320:d=4:r=30', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', f('certa.mp4'));
  ff('-f', 'lavfi', '-i', 'color=green:s=180x320:d=3:r=30', '-f', 'lavfi', '-i', 'color=blue:s=180x320:d=4:r=30', '-filter_complex', 'concat=n=2:v=1', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', f('meu.mp4'));
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('api.pexels.com/videos')) {
      asked.push(Number(new URL(u).searchParams.get('per_page')));
      const q = new URL(u).searchParams.get('query');
      return Response.json({ videos: q === 'barco' ? [] : Array.from({ length: 12 }, (_, i) => ({ id: i + 1, url: `https://www.pexels.com/video/dog-beach-${i}/`, image: `https://t.test/${i === 11 ? 'cachorro' : 'outro'}-${i}.jpg`, video_files: [{ link: `https://v.test/${i === 11 ? 'certa' : 'errada'}.mp4`, height: 1280, file_type: 'video/mp4' }] })) });
    }
    if (u.includes('api.pexels.com/v1')) return Response.json({ photos: [] });
    if (u === 'https://v.test/certa.mp4') return new Response(fs.readFileSync(f('certa.mp4')), { headers: { 'content-type': 'video/mp4' } });
    if (u.startsWith('https://t.test/')) return okFetch()(u);
    return new Response('', { status: 404 });
  };
  try {
    // o acervo já lido: 2 cenas do vídeo da pessoa; a azul (aos 3 s) é o barco
    const mine = { id: 'v1', path: f('meu.mp4'), kind: 'video', name: 'meu.mp4' };
    await libraryCands([mine], { scenesOf: async () => ['verde', 'barco'].map((n, i) => ({ start: i * 3.2, end: i * 3.2 + 3, thumb: `data:image/jpeg;base64,${Buffer.from(n).toString('base64')}` })) });
    fs.mkdirSync(f('w'));
    const r = await insertBroll(f('base.mp4'), f('w'), { duration: 8, width: 180, height: 320, fps: 30, hasAudio: false },
      { brollMoments: [{ start: 1, end: 3, query: 'cachorro', text: 'o cachorro' }, { start: 4.5, end: 6.5, query: 'barco', text: 'o barco' }] },
      { imageSource: 'pexels', pexelsKey: 'k', brollVision: false, libraryMedia: [mine], _look: { look: fakeLook(), fetchFn: globalThis.fetch } });
    assert.equal(r.inserted, 2, JSON.stringify(r));
    assert.ok(asked[0] >= 20, `pediu ${asked[0]}`);
    const [a, b] = [colorAt(r.output, 2), colorAt(r.output, 5.5)];
    assert.ok(a[0] > 180 && a[1] < 60, `a 12ª da busca é a que mostra: ${a}`);
    assert.ok(b[2] > 180 && b[1] < 60, `a cena certa do acervo: ${b}`);
  } finally { globalThis.fetch = real; }
});

test('mistura larga: mais dos bancos, pouco de quem limita os pedidos; o acervo só entra quando a pessoa liga', async () => {
  const real = globalThis.fetch;
  const seen = {};
  globalThis.fetch = async (url) => {
    const u = new URL(String(url));
    seen[u.host + u.pathname] = Number(u.searchParams.get('per_page') || u.searchParams.get('gsrlimit'));
    return Response.json({ videos: [], photos: [], hits: [], query: { pages: [] } });
  };
  try { await brollCandidates('x', { source: 'mix', apiKey: 'k', pixabayKey: 'p', google: {}, limit: 40 }); } finally { globalThis.fetch = real; }
  assert.ok(seen['api.pexels.com/videos/search'] >= 12);
  assert.ok(seen['commons.wikimedia.org/w/api.php'] <= 16);
  assert.equal(parseOptions({}).brollLibrary, false);
  assert.equal(parseOptions({ brollLibrary: true, libraryMedia: [{ path: '/etc/passwd' }] }).brollLibrary, true);
  assert.equal(parseOptions({ libraryMedia: [{ path: '/etc/passwd' }] }).libraryMedia, undefined, 'o navegador nunca manda caminho');
});
