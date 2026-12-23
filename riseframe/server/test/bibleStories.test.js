// História da Bíblia contada na fala (v1.153): a imagem é o momento daquela passagem, na ordem, e nada fora
// dela. Caso real: "quem entra na caverna, sozinho, o rei Saul" trazia uma mulher sozinha na praia.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpDir } from '../testkit/tmp.js';
import { BIBLE_STORIES, brollLimit, fitsScene, storyMoments, storyOf } from '../../shared/bibleStories.js';
import { BIBLE_SCENES } from '../../shared/bibleScenes.js';
import { fitsReal, isDrawn, realFor } from '../../shared/bibleReal.js';
import { STILL_DRIFT, stillDrift } from '../../shared/brollFocus.js';

process.env.DATA_DIR ||= tmpDir('bible-stories-');
const { withBible, analyze } = await import('../src/pipeline/analyze.js');
const { bibleCandidates, brollFrameVf, downloadMedia, setWikiPace } = await import('../src/pipeline/broll.js');

const talk = (lines) => {
  let t = 0.3;
  return lines.map((text) => {
    const words = text.split(' ').map((word) => { const w = { word, start: +t.toFixed(2), end: +(t + 0.28).toFixed(2) }; t += 0.34; return w; });
    t += 0.5;
    return { start: words[0].start, end: words[words.length - 1].end, text, words };
  });
};
// a narração do vídeo que saiu errado
const SAUL = talk(['O rei queria matá-lo, e ele poupou o rei.', 'Três mil soldados, um rei com inveja, um jovem fugindo do deserto, Davi.',
  'Ele tinha feito tudo certo, tinha vencido batalhas pelo rei, e mesmo assim virou inimigo.', 'E ele se esconde numa caverna com os seus homens.',
  'E quem entra na mesma caverna, sozinho, o rei Saul, sem guarda, sem saber quem está ali no escuro.', 'Os homens sussurraram, é agora, Deus entregou ele na sua mão.',
  'Davi chega perto, ele tem a faca, tem a escuridão, tem os homens ao seu lado, ninguém ia saber.', 'Puxa a faca e corta só a ponta do manto, mas nada.',
  'Não vou levantar a mão contra ele, pois sai da caverna e mostre o pedaço do manto, ele podia.', 'E ele escolheu não fazer.',
  'O próprio Saul ficou sem palavras, e reconhece, você é o mais justo do que eu.', 'Davi ainda ia ser rei, mas não ia chegar lá passando por cima de ninguém.',
  'Quando o chefe for injusto, quando o colega puxar o seu tapete, a sua equipe está olhando como você reage.', 'Líder não grita, líder combina e cobra. Me siga para mais conteúdos como esse.']);
const END = SAUL[SAUL.length - 1].end;
const wordAt = (w) => SAUL.flatMap((s) => s.words).find((x) => x.word.startsWith(w)).start;

test('a história é reconhecida e cada momento cai na frase dele, na ordem', async () => {
  const r = await analyze({ segments: SAUL }, { duration: END + 1 }, { broll: true, brollMax: 8, imageSource: 'youtube' });
  const m = r.brollMoments;
  assert.ok(m.length >= 8, `${m.length} momentos`);
  assert.ok(m.every((x) => x.story === 'saul-caverna' && x.must.includes('david')));
  assert.deepEqual(m.map((x) => x.bible), [...m].sort((a, b) => Number(a.bible.split('-').pop()) - Number(b.bible.split('-').pop())).map((x) => x.bible), 'na ordem da passagem');
  const cut = m.find((x) => x.bible === 'saul-caverna-6');
  assert.ok(Math.abs(cut.start - wordAt('Puxa')) < 0.6, 'corta o manto na frase que conta isso, não em "ele tem a faca"');
  // nada das buscas soltas que estragaram o vídeo, nem imagem na parte da aplicação
  assert.ok(m.every((x) => !/lonely|person|leader|team|crossroads|smartphone|meeting/.test(x.query)));
  assert.ok(m.every((x) => x.start < wordAt('Quando') - 1));
  for (let i = 1; i < m.length; i++) assert.ok(m[i].start >= m[i - 1].end - 0.001);
});

test('nome comum não vira história; as conhecidas são achadas', () => {
  assert.equal(storyOf('Quando o José entrou na empresa a equipe dele cresceu e a gente vendeu muito'), null);
  assert.equal(storyOf('Meu amigo Daniel tem medo de leões no zoológico'), null);
  assert.equal(storyOf('O filho mais novo pediu a herança, gastou tudo, foi parar com os porcos e voltou. O pai correu e o abraçou.').id, 'prodigo');
  assert.equal(storyOf('Davi pegou uma pedra e a funda, e o gigante Golias caiu').id, 'golias');
  assert.equal(storyOf('Moisés levantou o cajado e o mar se abriu, o exército de Faraó vinha atrás').id, 'exodo');
  assert.deepEqual(storyMoments(SAUL, null), []);
});

test('sem história inteira: sentimento solto e cena da vida comum não viram imagem', () => {
  const segs = talk(['Deus te vê quando você está sozinho no meio da noite.', 'O chefe foi injusto e a equipe toda viu.', 'Jesus morreu na cruz por você.']);
  const m = withBible([{ start: 1, end: 3, query: 'lonely person sitting at night' }, { start: 4, end: 7, query: 'leader leading meeting' }, { start: 7.5, end: 8, query: 'hannah praying in the temple' }], segs, { duration: 30, max: 8 });
  assert.ok(m.some((x) => x.bible === 'crucificacao'));
  assert.ok(m.every((x) => x.must?.length && !/lonely|leader/.test(x.query)));
});

test('resultado do banco só entra se citar a passagem', () => {
  const m = { query: 'david cuts the corner of saul robe', must: ['david', 'saul', 'gedi'] };
  assert.ok(fitsScene('David and Saul in the cave of En Gedi', m));
  assert.ok(!fitsScene('Woman alone on the beach at sunset', m));
  assert.ok(!fitsScene('David Beckham free kick', m));
  assert.ok(!fitsScene('Better Call Saul scene', m));
  assert.ok(fitsScene('Rei Davi na caverna: filme bíblico', { ...m, must: ['david'] }), 'título em português');
  assert.ok(fitsScene('Moisés abre o Mar Vermelho, cena do filme', { query: 'moses parting the red sea', must: ['moses'] }));
  assert.ok(!fitsScene('Event at the church, movie night', { query: 'adam and eve garden of eden', must: ['adam', 'eve'] }));
  assert.ok(fitsScene('qualquer coisa', { query: 'x' }), 'fora do modo bíblico nada muda');
  assert.equal(brollLimit([{ story: 'a' }], 8), 12);
  assert.equal(brollLimit([{ story: 'a' }], 3), 3, 'quem pediu poucos, recebe poucos');
  assert.equal(brollLimit([{}], 8), 8);
});

test('imagem real: desenho, pintura, animação e coisa moderna ficam de fora', () => {
  for (const d of ['David and Goliath animated movie', 'Bible cartoon for kids', 'Davi e Saul desenho animado', 'David spares Saul painting by Doré', 'Superbook David', 'História em quadrinhos de Davi', 'Bible illustration', 'lego David']) assert.ok(isDrawn(d), d);
  for (const d of ['David and Saul cave scene full movie', 'man in robe walking on desert dunes', 'king with golden crown']) assert.ok(!isDrawn(d), d);
  const knife = realFor('david cuts the corner of saul robe');
  assert.ok(fitsReal('antique dagger with carved handle', knife));
  assert.ok(!fitsReal('chef knife cutting onions in the kitchen', knife));
  const army = realFor('king saul army pursuing david');
  assert.ok(fitsReal('group of medieval knights with shields and swords', army));
  assert.ok(!fitsReal('soldiers with rifles marching', army));
  assert.ok(!fitsReal('businessman in suit', army));
  assert.ok(!fitsReal('', army), 'sem descrição não dá para saber: fica fora');
  assert.equal(realFor('lonely person sitting at night'), null);
  // o Mar Vermelho não vira pirâmide
  assert.match(realFor('egyptians drowned in the red sea').q, /wave/);
  // toda história tem imagem real para pelo menos metade dos momentos, fora as que são só gente conversando
  const poor = BIBLE_STORIES.filter((x) => x.beats.filter((b) => realFor(b[1])).length < x.beats.length / 2).map((x) => x.id);
  assert.ok(poor.length <= 8, poor.join(', '));
  for (const x of BIBLE_SCENES) assert.ok(x.must.length, x.id);
});

test('candidatos: cena da passagem, depois imagem real de época; nada solto nem desenhado', async () => {
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url) => {
    const u = decodeURIComponent(String(url)); asked.push(u);
    const old = /dagger/.test(u);
    return { ok: true, status: 200, json: async () => (u.includes('/videos/')
      ? { videos: [{ id: old ? 11 : 1, url: `https://www.pexels.com/video/${old ? 'hand-holding-an-ancient-dagger-11' : 'woman-alone-on-the-beach-1'}/`, image: 'https://p/1.jpg', video_files: [{ file_type: 'video/mp4', link: 'https://p/1.mp4', height: 1280 }] }] }
      : { photos: old ? [{ id: 12, alt: 'chef knife in a kitchen', src: { large2x: 'https://p/12.jpg' } }, { id: 13, alt: 'old sword and dagger on wood', src: { large2x: 'https://p/13.jpg' } }]
        : [{ id: 2, alt: 'David and Saul biblical painting', src: { large2x: 'https://p/2.jpg' } }, { id: 3, alt: 'David and Saul actors in a biblical film', src: { large2x: 'https://p/3.jpg' } }] }) };
  };
  try {
    const m = { bible: 'saul-caverna-6', query: 'david cuts the corner of saul robe', must: ['david', 'saul', 'gedi'] };
    const c = await bibleCandidates(m, { source: 'pexels', apiKey: 'k', google: {}, limit: 6, noRemote: true });
    assert.deepEqual(c.map((x) => x.id), ['p3', '11', 'p13']);
    assert.ok(c.filter((x) => x.kind === 'image').every((x) => x.drift), 'foto ganha movimento');
    assert.ok(asked.some((u) => /ancient dagger/.test(u)));
  } finally { globalThis.fetch = real; }
});

test('foto parada: aproximação lenta, a mesma na prévia e no render', () => {
  assert.equal(stillDrift(0, 0, 4), 1);
  assert.equal(stillDrift(9, 5, 9), 1 + STILL_DRIFT);
  assert.match(brollFrameVf(1080, 960, { drift: true, isImage: true, start: 1, end: 5 }), /zoompan=z='1\+0\.07\*min\(1,on\/120\)'/);
  assert.doesNotMatch(brollFrameVf(1080, 960, { drift: true, isImage: false }), /zoompan|lanczos/);
});

test('Wikimedia pede calma (429): espera e tenta de novo, sem trocar de endereço', async () => {
  setWikiPace(0.001);
  const calls = [];
  const dest = path.join(tmpDir('wiki-429-'), 'a.jpg');
  const fetchOnce = async (url, d) => { calls.push(url); if (calls.length < 3) throw Object.assign(new Error('429'), { status: 429, retryAfter: 1 }); fs.writeFileSync(d, 'x'); return d; };
  await downloadMedia('https://upload.wikimedia.org/a.jpg', 'https://upload.wikimedia.org/t.jpg', dest, true, { fetchOnce });
  assert.deepEqual(new Set(calls).size, 1);
  assert.equal(calls.length, 3);
  setWikiPace(1);
});
