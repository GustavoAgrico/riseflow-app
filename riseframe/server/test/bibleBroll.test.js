// B-roll de Jesus e da Bíblia com cenas do YouTube (v1.152): a passagem citada vira a cena, só entra
// vídeo com licença Creative Commons, e do vídeo sai um plano limpo. O yt-dlp aqui é um script falso.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { tmpDir } from '../testkit/tmp.js';
import { bibleMoments, bibleSceneFor, isFaith, BIBLE_SCENES } from '../../shared/bibleScenes.js';
import { snapBrollMoments } from '../../shared/brollAnchor.js';
import { youtubeStart } from '../../shared/youtubeUrl.js';

const talk = (lines) => {
  let t = 0.3;
  return lines.map((text) => {
    const words = text.split(' ').map((word) => { const w = { word, start: +t.toFixed(2), end: +(t + 0.28).toFixed(2) }; t += 0.34; return w; });
    t += 0.6;
    return { start: words[0].start, end: words[words.length - 1].end, text, words };
  });
};
const PREACH = talk(['Tem dias que a gente acha que Deus esqueceu da gente.', 'Na noite antes da cruz ele suou sangue no Getsêmani e pediu forças ao Pai.', 'Isso não foi fraqueza, foi entrega total por amor a nós.',
  'E mesmo assim ele morreu na cruz por você.', 'Ninguém entendeu nada naquele dia tão escuro e tão longo.', 'No terceiro dia o túmulo estava vazio.', 'E eu te digo que ainda hoje dá para recomeçar do zero.', 'Abra a Bíblia hoje mesmo antes de dormir.']);

test('a passagem citada vira a cena, na palavra dela; a morte de Jesus não é barrada como relato sensível', () => {
  assert.ok(isFaith(PREACH.map((s) => s.text).join(' ')));
  const m = bibleMoments(PREACH, { duration: 60, max: 8 });
  assert.deepEqual(m.map((x) => x.bible), ['getsemani', 'crucificacao', 'ressurreicao', 'biblia']);
  const word = PREACH[3].words.find((w) => w.word === 'morreu');
  assert.ok(Math.abs(m[1].start - (word.start - 0.12)) < 0.01, `${m[1].start} × ${word.start}`);
  for (const x of m) assert.ok(x.end - x.start >= 2 && x.end - x.start <= 5.5);
  const two = bibleMoments(talk(['Ouça bem o que eu vou dizer agora.', 'Jesus morreu na cruz.', 'No terceiro dia ele ressuscitou.']), { duration: 20 });
  assert.deepEqual(two.map((x) => x.bible), ['crucificacao', 'ressurreicao'], 'acontecimentos em sequência');
  assert.ok(two[0].end <= two[1].start);
  const kept = snapBrollMoments(m, PREACH, { duration: 60, textAt: () => 'ele morreu, a morte dele' });
  assert.equal(kept.length, m.length);
});

test('fora de vídeo de fé, palavra comum não vira cena bíblica', () => {
  assert.equal(isFaith('Meu Deus, que dia corrido no mercado hoje.'), false);
  assert.equal(bibleSceneFor('A luz acabou e veio uma tempestade.', { faith: false }), null);
  assert.equal(bibleSceneFor('Fomos para Belém do Pará de carro.'), null);
  assert.equal(bibleSceneFor('Comprei pão e fui trabalhar.'), null);
  assert.equal(new Set(BIBLE_SCENES.map((s) => s.id)).size, BIBLE_SCENES.length);
  assert.ok(BIBLE_SCENES.every((s) => s.pt && s.en && !s.re.global));
});

test('ponto do link: ?t=83, &t=1m23s', () => {
  assert.equal(youtubeStart('https://youtu.be/abcdefghijk?t=83'), 83);
  assert.equal(youtubeStart('https://www.youtube.com/watch?v=abcdefghijk&t=1m23s'), 83);
  assert.equal(youtubeStart('https://youtu.be/abcdefghijk'), 0);
});

test('YouTube: busca só licença livre, confere antes de baixar e tira um plano limpo', async (t) => {
  if (process.platform === 'win32') return t.skip('script de teste é shell');
  const dir = tmpDir('rf-cenas-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { default: ffmpeg } = await import('ffmpeg-static').catch(() => ({ default: 'ffmpeg' }));
  // trecho: 1 s preto, 2 s vermelho, 9 s verde, tudo com faixas pretas de cinema
  const src = path.join(dir, 'trecho.mp4');
  execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=black:s=640x272:r=25:d=1', '-f', 'lavfi', '-i', 'color=red:s=640x272:r=25:d=2', '-f', 'lavfi', '-i', 'color=lime:s=640x272:r=25:d=9',
    '-filter_complex', '[0][1][2]concat=n=3:v=1,pad=640:360:0:44:black', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-y', src]);
  const calls = path.join(dir, 'calls.log');
  const bin = path.join(dir, 'yt-dlp');
  fs.writeFileSync(bin, `#!/bin/sh
echo "$*" >> "${calls}"
case "$*" in *--version*) echo 2099.01.01; exit 0;; esac
case "$*" in *--flat-playlist*)
echo '{"id":"aaaaaaaaaaa","title":"Pregação completa: a crucificação de Jesus ao vivo","duration":5400,"channel":"Canal A"}'
echo '{"id":"bbbbbbbbbbb","title":"Jesus Crucifixion Scene - Bible Movie Footage 4K","duration":240,"channel":"Canal Livre"}'
echo '{"id":"ccccccccccc","title":"Jesus crucifixion scene film","duration":180,"channel":"Canal C"}'
echo '{"id":"ddddddddddd","title":"Receita de bolo","duration":180,"channel":"Canal D"}'
exit 0;; esac
case "$*" in *--dump-single-json*)
case "$*" in *ccccccccccc*) echo '{"id":"ccccccccccc","title":"x","duration":180,"license":null}';; *) echo '{"id":"bbbbbbbbbbb","title":"Jesus Crucifixion","duration":240,"channel":"Canal Livre","license":"Creative Commons Attribution license (reuse allowed)","heatmap":[{"start_time":2,"end_time":4,"value":1},{"start_time":100,"end_time":104,"value":0.9}]}';; esac
exit 0;; esac
out=""; prev=""
for a in "$@"; do [ "$prev" = "-o" ] && out="$a"; prev="$a"; done
cp "${src}" "$(echo "$out" | sed 's/%(ext)s/mp4/')"
`, { mode: 0o755 });
  Object.assign(process.env, { DATA_DIR: dir, YTDLP_BIN: bin, YTDLP_AUTO_DOWNLOAD: '0' });
  const yt = await import('../src/pipeline/youtubeScenes.js');
  const c = await yt.youtubeCandidates('jesus crucifixion scene', { limit: 5 });
  assert.deepEqual(c.map((x) => x.id), ['ybbbbbbbbbbb', 'yccccccccccc'], 'a cena de filme primeiro; pregação falada e assunto diferente ficam de fora');
  assert.match(c[0].credit, /Canal Livre \(CC BY\)/);
  assert.match(fs.readFileSync(calls, 'utf8'), /sp=EgIwAQ/, 'filtro Creative Commons na busca');

  const out = path.join(dir, 'cena.mp4');
  await yt.downloadYoutubeScene(c[0].link, out, { need: 4, query: 'jesus crucifixion scene' });
  assert.match(fs.readFileSync(calls, 'utf8'), /--download-sections \*99\.0-/, 'só o trecho mais visto (sem a abertura)');
  const { probeSummary } = await import('../src/pipeline/ffmpeg.js');
  const m = await probeSummary(out);
  assert.ok(m.duration >= 4 && m.duration <= 5, `${m.duration}`);
  assert.ok(m.height < 300 && m.width >= 636, `sem as faixas pretas: ${m.width}x${m.height}`);
  assert.equal(Boolean(m.hasAudio), false, 'o som do vídeo do YouTube não entra');
  const px = execFileSync(ffmpeg, ['-v', 'error', '-i', out, '-frames:v', '1', '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  assert.ok(px[1] > 80 && px[0] < 60, `plano inteiro (verde), sem o preto nem o corte: ${[...px]}`);

  await assert.rejects(() => yt.downloadYoutubeScene(c[1].link, path.join(dir, 'x.mp4'), { need: 4 }), /Creative Commons/);
  await yt.downloadYoutubeScene(c[1].link, path.join(dir, 'y.mp4'), { need: 3, at: 30, own: true });
  assert.ok(fs.existsSync(path.join(dir, 'y.mp4')), 'o vídeo que a pessoa indicou entra');
});

test('onde está a cena: ponto pedido, capítulo que combina, mais visto; plano que cabe', async () => {
  const { scenePoint, pickShot, barsCrop, sceneScore } = await import('../src/pipeline/youtubeScenes.js');
  assert.equal(scenePoint({ duration: 600 }, 'x', 83), 83);
  assert.equal(scenePoint({ duration: 600, chapters: [{ title: 'Intro', start_time: 0 }, { title: 'The Crucifixion', start_time: 300 }] }, 'jesus crucifixion scene'), 302);
  assert.equal(scenePoint({ duration: 20 }, 'x'), 0);
  assert.equal(scenePoint({ duration: 100 }, 'x'), 35);
  assert.equal(pickShot([1, 3], 12, 4), 3.06);
  assert.equal(pickShot([], 12, 4), 0);
  assert.equal(barsCrop([480, 270, 0, 0], 1920, 1080), null, 'sem faixa, sem recorte');
  assert.ok(sceneScore({ id: 'aaaaaaaaaaa', title: 'live', duration: 100, live_status: 'is_live' }, 'x') < 0);
});

test('o vídeo pronto: a cena entra em cima, a pessoa continua embaixo, com crédito e página', async (t) => {
  if (process.platform === 'win32') return t.skip('script de teste é shell');
  const { insertBroll } = await import('../src/pipeline/broll.js');
  const { runFfmpeg } = await import('../src/pipeline/ffmpeg.js');
  const dir = tmpDir('rf-cenas2-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const src = path.join(dir, 'pessoa.mp4');
  await runFfmpeg(['-f', 'lavfi', '-i', 'color=blue:s=360x640:r=25:d=8', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-y', src]);
  const cena = path.join(dir, 'cena.mp4');
  await runFfmpeg(['-f', 'lavfi', '-i', 'color=green:s=640x272:r=25:d=6', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-y', cena]);
  const r = await insertBroll(src, dir, { width: 360, height: 640, duration: 8, fps: 25, hasAudio: false }, {}, {
    brollLayout: 'top', imageSource: 'youtube', brollVision: false,
    brollPlan: [{ start: 2, end: 5, kind: 'video', file: cena, url: 'https://www.youtube.com/watch?v=bbbbbbbbbbb', query: 'jesus crucifixion scene', credit: 'YouTube · Canal Livre (CC BY)', license: 'CC BY', page: 'https://www.youtube.com/watch?v=bbbbbbbbbbb' }],
  });
  assert.equal(r.inserted, 1);
  assert.match(r.items[0].credit, /Canal Livre/);
  assert.match(r.items[0].page, /watch\?v=bbbbbbbbbbb/);
  const px = path.join(dir, 'p.rgb');
  await runFfmpeg(['-ss', '3.5', '-i', r.output, '-frames:v', '1', '-vf', 'scale=1:2:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-y', px]);
  const b = fs.readFileSync(px);
  assert.ok(b[1] > 80 && b[2] < 60, `em cima, a cena: ${[...b.subarray(0, 3)]}`);
  assert.ok(b[5] > 120, `embaixo, a pessoa: ${[...b.subarray(3, 6)]}`);
});

test('plano do editor: o ponto da cena e o "posso usar" passam; em outro site não valem', async () => {
  const { parseOptions } = await import('../src/routes/jobs.js');
  const base = { start: 1, end: 4, kind: 'video', at: 70, own: true };
  const [a, b] = parseOptions({ imageSource: 'youtube', niche: 'faith', brollPlan: [{ ...base, url: 'https://www.youtube.com/watch?v=bbbbbbbbbbb' }, { ...base, url: 'https://videos.pexels.com/x.mp4' }] }).brollPlan;
  assert.deepEqual([a.at, a.own], [70, true]);
  assert.deepEqual([b.at, b.own], [undefined, undefined]);
  assert.equal(parseOptions({ imageSource: 'youtube' }).imageSource, 'youtube');
});

test('análise do vídeo de fé: passagens primeiro, sem foto solta de "Jesus"', async () => {
  const { withBible, analyze } = await import('../src/pipeline/analyze.js');
  const m = withBible([{ start: 1, end: 3, query: 'Jesus', entity: 'Jesus', entityKind: 'person' }, { start: 6.5, end: 9, query: 'sad man' }], PREACH, { duration: 60, max: 8 });
  assert.ok(m.every((x) => !x.entity));
  assert.ok(m.some((x) => x.bible === 'crucificacao'));
  const r = await analyze({ segments: PREACH }, { duration: 60 }, { broll: true, brollMax: 8, imageSource: 'youtube' });
  assert.equal(r.niche, 'faith', 'nicho achado pela fala');
  assert.ok(r.brollMoments.filter((x) => x.bible).length >= 3);
});

test('YouTube fora do ar: completa com o acervo livre e diz o motivo', async () => {
  const { brollCandidates } = await import('../src/pipeline/broll.js');
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url) => {
    asked.push(String(url));
    if (String(url).includes('commons.wikimedia.org')) return { ok: true, status: 200, json: async () => ({ query: { pages: [{ pageid: 7, title: 'File:Crucifixion.jpg', imageinfo: [{ url: 'https://w/7.jpg', mime: 'image/jpeg', width: 2000, extmetadata: { LicenseShortName: { value: 'Public domain' } } }] }] } }) };
    return { ok: false, status: 503, json: async () => ({}) };
  };
  try {
    fs.rmSync(process.env.YTDLP_BIN || '/nao-existe', { force: true }); // o yt-dlp deixou de funcionar
    const c = await brollCandidates('jesus crucifixion scene', { source: 'youtube', limit: 6, google: {} });
    assert.ok(c.length >= 1 && c.every((x) => x.source === 'wikimedia'));
    assert.equal(new Set(c.map((x) => x.id)).size, c.length, 'sem repetir');
    assert.ok(c.ytError, 'o motivo vai junto');
    assert.ok(asked.some((u) => /crucifixion\+painting|crucifixion%20painting/.test(u)), 'procura a pintura da passagem');
  } finally {
    globalThis.fetch = real;
  }
});
