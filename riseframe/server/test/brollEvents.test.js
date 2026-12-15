// B-roll do vídeo "A fábrica pegou fogo" (enviado pelo dono): o acontecimento da frase entra na
// imagem, as imagens se espalham pelo vídeo inteiro, palavra solta e expressão não viram busca,
// o começo preto do vídeo de banco é pulado e o silêncio antes da 1ª fala sai.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';
import { eventQuery, sceneFor } from '../../shared/brollAnchor.js';
import { pickBrollMoments, alignToSpeech, extractThemes, dropIdioms } from '../src/pipeline/analyze.js';
import { parseDarkLead, darkLead } from '../src/pipeline/broll.js';
import { edgeRanges } from '../src/pipeline/index.js';

// as frases reais do vídeo (tempos da transcrição)
const LINES = [
  [2.48, 7.38, 'A fábrica pegou fogo no aniversário dele, o que ele faz depois ninguém espera.'],
  [7.7, 14.74, '11 de dezembro de 95, Aaron faz 70 anos, família, velas, abraço e o telefone toca.'],
  [15.2, 18.54, 'A fábrica da família está em chamas, fundada pelo avô.'],
  [18.74, 24.2, 'Quase 90 anos de história, o vento espalha o fogo e o céu da cidade fica vermelho,'],
  [24.4, 26.1, 'sobra fumaça e ferro torcido.'],
  [26.1, 30.3, 'Milhares de pessoas olham as ruínas e pensam a mesma coisa.'],
  [30.7, 33.66, 'Acabou, duas semanas antes do Natal.'],
  [34.0, 38.12, 'Era a hora certa de desistir, pegar o seguro, fechar as portas,'],
  [38.28, 41.82, 'mudar para onde a mão de obra é barata, todo mundo esperava isso.'],
  [42.5, 48.26, 'E era o que qualquer planilha mandaria fazer, cortar, fechar, seguir em frente.'],
  [48.8, 53.48, 'Ele olha para os seus funcionários e diz, não vou jogar essa gente na rua'],
  [56.84, 62.04, 'A fábrica parada e o salário caindo, mês, com o plano de saúde e tudo.'],
  [67.36, 71.98, 'Custou milhões, anos depois as dívidas apertaram'],
  [77.4, 82.92, 'Mas pergunta a quem passou aquele Natal com a comida na mesa e dignidade em casa.'],
  [88.78, 91.1, 'Prédio se reconstrói, confiança não.'],
  [101.92, 104.28, 'Me siga para mais conteúdos como esse.'],
];
const SEGS = LINES.map(([a, b, text]) => {
  const ws = text.split(' ');
  const step = (b - a) / ws.length;
  return { start: a, end: b, text, words: ws.map((w, i) => ({ word: w, start: +(a + i * step).toFixed(2), end: +(a + (i + 1) * step - 0.03).toFixed(2) })) };
});

test('acontecimento da frase: fábrica em chamas, aniversário com velas, cidade em chamas, Natal', () => {
  assert.equal(eventQuery(LINES[0][2], 'en'), 'factory on fire');
  assert.equal(eventQuery(LINES[0][2], 'pt'), 'fábrica em chamas');
  assert.equal(eventQuery(LINES[1][2], 'pt'), 'família comemorando aniversário com bolo e velas');
  assert.equal(eventQuery(LINES[3][2], 'en'), 'city on fire');
  assert.match(eventQuery(LINES[6][2], 'pt'), /Natal/);
  assert.equal(eventQuery('O segredo do mercado é a memória do cliente', 'en'), null);
  assert.equal(sceneFor('planilha', 'pt'), 'planilha financeira na tela do computador');
  assert.equal(sceneFor('comida', 'en'), 'family dinner at table');
});

test('expressões: "todo mundo" e "mão de obra" não viram busca de mundo/obra', () => {
  assert.deepEqual(dropIdioms(['todo', 'mundo', 'esperava']), ['todo', '', 'esperava']);
  assert.deepEqual(dropIdioms(['a', 'mão', 'de', 'obra']), ['a', 'mão', 'de', '']);
  assert.deepEqual(dropIdioms(['o', 'mundo', 'inteiro']), ['o', 'mundo', 'inteiro']);
});

test('o vídeo de 1:45: imagens espalhadas até o fim, com o acontecimento e sem palavra solta', () => {
  const text = SEGS.map((s) => s.text).join(' ');
  for (const [src, max] of [['mix', 6], ['google', 6], ['mix', 10]]) {
    const m = alignToSpeech(pickBrollMoments(SEGS, extractThemes(text), 105, { imageSource: src, brollMax: max }), SEGS, 105);
    assert.ok(m.length >= Math.min(5, max - 1), `${src}/${max}: ${m.length} imagens`);
    assert.ok(m[m.length - 1].start > 60, `${src}/${max}: a última imagem em ${m[m.length - 1].start} s (antes todas ficavam nos primeiros 23 s)`);
    const first = m[0];
    assert.ok(/fire|chamas/.test(first.query), `${src}/${max}: 1ª imagem "${first.query}"`);
    assert.ok(first.start >= 2.4 && first.start <= 3.5, `entra na fábrica (${first.start})`);
    for (const x of m) {
      assert.ok(!/^(fundada|fechar|pensam|anos|mundo|world globe|obra)$/i.test(x.query), `${src}/${max}: busca solta "${x.query}"`);
      assert.ok(!/drum|samba|desfile/i.test(x.query));
    }
  }
});

test('começo preto do vídeo de banco: pula até a imagem; mídia toda escura sai', async () => {
  assert.deepEqual(parseDarkLead('[blackdetect @ x] black_start:0 black_end:1.2 black_duration:1.2'), { offset: 1.24, allDark: false });
  assert.deepEqual(parseDarkLead('[blackdetect @ x] black_start:2.5 black_end:3 black_duration:0.5'), { offset: 0, allDark: false }, 'preto no meio não conta');
  assert.equal(parseDarkLead('black_start:0 black_end:6 black_duration:6').allDark, true);
  assert.equal(parseDarkLead('lavfi.signalstats.YAVG=9.5', { isImage: true }).allDark, true);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dk-'));
  try {
    const f = path.join(dir, 'fade.mp4');
    const mk = spawnSync(ffmpegPath, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black:s=320x568:d=1.2:r=25', '-f', 'lavfi', '-i', 'testsrc2=s=320x568:d=3:r=25', '-filter_complex', '[0:v][1:v]concat=n=2:v=1[v]', '-map', '[v]', '-c:v', 'libx264', '-preset', 'ultrafast', f]);
    assert.equal(mk.status, 0);
    const d = await darkLead(f);
    assert.ok(d.offset > 1.1 && d.offset < 1.4 && !d.allDark, JSON.stringify(d));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('silêncio antes da 1ª palavra e depois da última sai (com respiro), pela transcrição', () => {
  assert.deepEqual(edgeRanges({ segments: SEGS }, 107), [{ start: 0, end: 2.23 }, { start: 104.65, end: 107 }]);
  assert.deepEqual(edgeRanges({ segments: [{ words: [{ word: 'oi', start: 0.3, end: 0.6 }] }] }, 1), [], 'começo e fim curtos ficam');
  assert.deepEqual(edgeRanges({ segments: [] }, 10), []);
});
