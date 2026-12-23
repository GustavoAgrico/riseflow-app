// Música do acervo livre (Openverse) e B-roll escolhido pela imagem com o contexto da fala.
// Rede simulada: os testes não dependem da internet nem do limite do Openverse.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';
import { cleanTrack, rankTracks, musicCredit, musicEntryOffset, musicHitSfx, isFreeMusicChoice, MUSIC_MOODS } from '../../shared/freeMusic.js';
import { tmpDir } from '../testkit/tmp.js';

const tmp = tmpDir('rf-musica-');
const ov = (id, extra = {}) => ({ id, title: `Faixa ${id}`, creator: 'Autor', url: `https://prod-1.storage.jamendo.com/?trackid=${id}&format=mp32`, license: 'by-sa', license_version: '3.0', source: 'jamendo', duration: 160000, tags: [{ name: 'instrumental' }], foreign_landing_url: `https://www.jamendo.com/track/${id}`, ...extra });

test('só licenças que permitem uso comercial; instrumental e duração que cobre o vídeo primeiro', () => {
  assert.equal(cleanTrack(ov('a', { license: 'by-nc' })), null, 'não comercial fica de fora');
  assert.equal(cleanTrack(ov('b', { license: 'by-nd' })), null, 'sem edição fica de fora');
  const t = cleanTrack(ov('c'));
  assert.equal(t.duration, 160);
  assert.ok(t.instrumental);
  const ranked = rankTracks([
    cleanTrack(ov('curta', { duration: 25000 })),
    cleanTrack(ov('cantada', { tags: [{ name: 'vocals' }], title: 'Song with vocals' })),
    cleanTrack(ov('boa', { duration: 95000 })),
    cleanTrack(ov('remix', { title: 'Beat remix' })),
  ], { dur: 60 });
  assert.equal(ranked[0].id, 'boa');
  assert.equal(ranked[ranked.length - 1].id, 'curta', 'curta demais para o vídeo vai para o fim');
  assert.ok(ranked.findIndex((x) => x.id === 'cantada') > ranked.findIndex((x) => x.id === 'boa'));
  assert.equal(musicCredit(t), 'Música: "Faixa c" — Autor (CC BY-SA 3.0 · Jamendo) https://www.jamendo.com/track/c');
  assert.ok(isFreeMusicChoice('livre:lofi') && !isFreeMusicChoice('livre:xyz') && !isFreeMusicChoice('pulso'));
  assert.ok(Object.keys(MUSIC_MOODS).length >= 6);
});

test('a música entra onde já tem energia (pula a introdução parada), sem faltar música no fim', () => {
  const quietIntro = [...Array(12).fill(0.01), ...Array(80).fill(0.2)]; // 6 s parada
  assert.equal(musicEntryOffset(quietIntro, { trackDur: 120, dur: 30 }), 5.5);
  assert.equal(musicEntryOffset(Array(90).fill(0.2), { trackDur: 120, dur: 30 }), 0, 'já começa com energia');
  assert.equal(musicEntryOffset(quietIntro, { trackDur: 33, dur: 30 }), 0, 'faixa curta: não pula');
  assert.equal(musicEntryOffset([...Array(70).fill(0.01), ...Array(30).fill(0.2)], { trackDur: 300, dur: 30 }), 0, 'introdução longa demais (> 25 s): começa do início');
  const sfx = musicHitSfx([1, 6.2, 7, 14], { dur: 20 });
  assert.deepEqual(sfx.map((s) => [s.t, s.type]), [[5.1, 'pr-rise'], [6.2, 'pr-hit'], [12.9, 'pr-rise'], [14, 'pr-hit']]);
});

test('busca no Openverse: filtros de licença e música, cache, limite com aviso claro', async () => {
  const { searchFreeMusic, freeTrack, MusicError } = await import('../src/pipeline/music.js');
  const calls = [];
  const fetchFn = async (url) => { calls.push(String(url)); return new Response(JSON.stringify({ results: [ov('x1'), ov('x2', { license: 'by-nc' }), ov('x3', { duration: 9000 })] }), { status: 200 }); };
  const list = await searchFreeMusic({ q: 'piano teste unico', dur: 40, fetchFn });
  assert.deepEqual(list.map((t) => t.id), ['x1'], 'sem a não comercial e sem a de 9 s');
  const u = new URL(calls[0]);
  assert.equal(u.searchParams.get('category'), 'music');
  assert.equal(u.searchParams.get('license_type'), 'commercial,modification');
  await searchFreeMusic({ q: 'piano teste unico', dur: 40, fetchFn });
  assert.equal(calls.length, 1, 'a mesma busca vem do cache');
  const busy = async () => new Response('{}', { status: 429 });
  await assert.rejects(searchFreeMusic({ q: 'outra busca 429', fetchFn: busy }), (e) => e instanceof MusicError && /muitos pedidos/.test(e.message));
  await assert.rejects(freeTrack('../../etc/passwd', { fetchFn }), /inválida/);
  const one = await freeTrack('abcdef1234', { fetchFn: async () => new Response(JSON.stringify(ov('abcdef1234')), { status: 200 }) });
  assert.equal(one.url, 'https://prod-1.storage.jamendo.com/?trackid=abcdef1234&format=mp32', 'a URL vem do Openverse, não do navegador');
});

test('baixa a faixa e calcula a entrada pelo som (introdução parada é pulada)', async () => {
  const { fetchFreeMusic } = await import('../src/pipeline/music.js');
  // "música": 8 s quase em silêncio e depois um tom cheio
  const fake = async (_url, dest) => {
    const r = spawnSync(ffmpegPath, ['-v', 'error', '-y', '-f', 'lavfi', '-i', "aevalsrc='if(lt(t,8),0.002,0.4)*sin(2*PI*220*t)':s=44100:d=40", '-c:a', 'libmp3lame', '-b:a', '128k', dest]);
    assert.equal(r.status, 0);
  };
  const t = cleanTrack(ov('mp3teste01', { duration: 40000 }));
  const out = await fetchFreeMusic(t, tmp, { dur: 10, fetchOnce: fake });
  assert.ok(out.offset >= 7 && out.offset <= 8, `entra em ${out.offset}`);
  assert.ok(path.basename(out.file).endsWith('.mp3'));
});

test('B-roll pelo contexto: o Claude olha as miniaturas com a frase e escolhe (ou recusa)', async () => {
  const { visionRank, momentText, visionReady } = await import('../src/pipeline/brollVision.js');
  const segs = [{ words: [{ start: 9, end: 9.4, word: 'quando' }, { start: 9.4, end: 9.8, word: 'gravo' }, { start: 10, end: 10.4, word: 'vídeo' }, { start: 10.4, end: 10.8, word: 'no' }, { start: 10.8, end: 11.2, word: 'celular' }, { start: 20, end: 20.5, word: 'longe' }] }];
  assert.equal(momentText(segs, { start: 10, end: 11 }), 'quando gravo vídeo no celular');
  const png = Buffer.from('89504e470d0a1a0a' + '00'.repeat(600), 'hex');
  const fetchFn = async () => new Response(png, { status: 200, headers: { 'content-type': 'image/png' } });
  const cands = [{ id: 'a', thumb: 'https://x/a.png' }, { id: 'b', thumb: 'https://x/b.png' }, { id: 'c', thumb: 'https://x/c.png' }];
  const cfg = { anthropicKey: 'k' };
  let seen = null;
  const ask = async (system, content) => { seen = content; return '{"pick": 2, "why": "mulher gravando com o celular"}'; };
  const v = await visionRank(cands, { text: 'quando gravo vídeo no celular', query: 'woman recording video phone', cfg, fetchFn, ask });
  assert.ok(v.used && !v.none);
  assert.deepEqual(v.cands.map((c) => c.id), ['b', 'a', 'c']);
  assert.match(seen[0].text, /gravo vídeo no celular/);
  assert.equal(seen.filter((b) => b.type === 'image').length, 3);
  const none = await visionRank(cands, { text: 'x', query: 'y', cfg, fetchFn, ask: async () => '{"pick":0,"why":"nada a ver"}' });
  assert.ok(none.used && none.none && none.cands.length === 0, 'recusa: sem B-roll nesse trecho');
  // sem a chave (ou com a IA só de texto pela conta): não usa, fica a ordem por texto
  // app de PC sem chave: quem olha é o Claude da conta do site (v1.154)
  assert.equal(visionReady({ remoteServer: 'x', remoteToken: 'y' }), true);
  assert.equal(visionReady({ groqKey: 'g' }), false);
  const off = await visionRank(cands, { text: 'x', cfg: {}, fetchFn, ask });
  assert.equal(off.used, false);
  // resposta estranha da IA: não quebra
  const bad = await visionRank(cands, { text: 'x', cfg, fetchFn, ask: async () => 'não sei' });
  assert.equal(bad.used, false);
});
