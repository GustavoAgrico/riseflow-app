// Vários cortes de um episódio, cada um já no estilo do podcast (v1.151).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanClipModel, clipModelOptions, pickClipStyle, PODCAST_STYLES, CLIP_LENGTHS } from '../../shared/podcastCut.js';
import { clipTurns, clipRange, wordsWithin, generateClips } from '../src/pipeline/clips.js';
import { selectClips } from '../src/pipeline/clipSelect.js';
import { parseOptions } from '../src/routes/jobs.js';
import { runFfmpeg, probeSummary } from '../src/pipeline/ffmpeg.js';
import { runPipeline } from '../src/pipeline/index.js';

const talk = (lines, t0 = 0.3) => {
  let t = t0;
  return lines.map((text) => {
    const words = text.split(' ').map((word) => { const w = { word, start: +t.toFixed(2), end: +(t + 0.26).toFixed(2) }; t += 0.3; return w; });
    t += 0.4;
    return { start: words[0].start, end: words[words.length - 1].end, text, words };
  });
};

test('modelo dos cortes: pedido sem modelo continua como era; o do assistente é validado', () => {
  assert.equal(parseOptions({}).clipModel, 'simples');
  assert.equal(parseOptions({ clipModel: 'auto' }).clipModel, 'auto');
  assert.equal(parseOptions({ clipModel: 'relato' }).clipModel, 'relato');
  assert.equal(cleanClipModel('__proto__'), 'simples');
  for (const l of Object.values(CLIP_LENGTHS)) {
    const o = parseOptions({ clipMin: l.clipMin, clipMax: l.clipMax });
    assert.deepEqual([o.clipMin, o.clipMax], [l.clipMin, l.clipMax]);
  }
});

test('automático: o estilo sai do assunto do corte', () => {
  assert.equal(pickClipStyle(talk(['There were 14 teams in the room.', 'Each one had $5 in an envelope.', 'You have 2 hours to make money.', 'Then you have 3 minutes to present.'])), 'etapas');
  assert.equal(pickClipStyle(talk(['A guerra começou de madrugada.', 'Eu senti medo e dor pela minha família.']), { type: 'historia' }), 'relato');
  assert.equal(pickClipStyle(talk(['Muito obrigado por estar aqui.', 'Hoje a conversa é sobre política.']), { type: 'opiniao' }), 'entrevista', 'uma palavra solta não vira relato');
  assert.equal(pickClipStyle(talk(['O dólar subiu.', 'O mercado sente a inflação e os juros.'])), 'autoridade');
  assert.equal(pickClipStyle(talk(['Primeiro escreva a ideia central.']), { type: 'ensinamento' }), 'ensinamento');
});

test('opções do corte: legenda e trilha do estilo; o que é de um vídeo só não passa', () => {
  const asked = parseOptions({ clipModel: 'entrevista', captionTemplate: 'premium', captionColor: 'gold', captionScale: 1.4, quality: '1080', clipAspect: '1:1', broll: true, soundEffects: true, autoClean: true, textLayers: [{ text: 'x', start: 0, end: 3 }], podcastNames: { guest: { name: 'Ana' } } });
  const o = clipModelOptions({ ...asked, sourceUrl: 'https://youtu.be/x' }, 'entrevista', { hook: 'A verdade', turns: [{ start: 0, end: 2, who: 'host' }] });
  assert.equal(o.captionTemplate, PODCAST_STYLES.entrevista.caption.captionTemplate);
  assert.equal(o.captionScale, PODCAST_STYLES.entrevista.caption.captionScale);
  assert.equal(o.captionColor, 'white');
  assert.equal(o.soundtrack, PODCAST_STYLES.entrevista.soundtrack);
  assert.deepEqual([o.aspect, o.quality, o.podcastHook, o.podcastNames.guest.name], ['1:1', '1080', 'A verdade', 'Ana']);
  assert.ok(!('sourceUrl' in o) && !('textLayers' in o), 'o link não baixa de novo e os textos do vídeo não entram');
  assert.deepEqual([o.broll, o.soundEffects, o.autoClean, o.kinetic], [false, false, false, true]);
  assert.equal(clipModelOptions({ ...asked, clipMusic: false }, 'entrevista').soundtrack, '');
  assert.ok(clipModelOptions(asked, 'relato').silenceMinDuration >= 1.1, 'no relato a pausa curta fica');
});

test('folga do corte: não entra a palavra da frase vizinha', () => {
  const T = { segments: [{ words: [{ word: 'antes.', start: 1, end: 1.9 }, { word: 'Meu', start: 2, end: 2.3 }, { word: 'corte.', start: 2.4, end: 3 }, { word: 'Porque', start: 3.2, end: 3.5 }] }] };
  const r = clipRange(T, { start: 2, end: 3 }, 10);
  assert.ok(r.start >= 1.9 && r.start <= 2, `${r.start}`);
  assert.ok(r.end >= 3 && r.end < 3.2, `${r.end}`);
  assert.deepEqual(wordsWithin(T, 2, 3).segments.map((x) => x.text), ['Meu corte.']);
  assert.deepEqual(clipRange({ segments: [] }, { start: 2, end: 3 }, 10), { start: 1.6, end: 3.35 });
});

test('quem fala: os turnos do episódio vão para o tempo do corte (gancho na frente)', () => {
  const turns = [{ start: 0, end: 12, who: 'host' }, { start: 12, end: 40, who: 'guest' }];
  assert.deepEqual(clipTurns(turns, [{ start: 20, end: 23, at: 0 }, { start: 10, end: 30, at: 3 }]), [
    { who: 'guest', start: 0, end: 3 }, { who: 'host', start: 3, end: 5 }, { who: 'guest', start: 5, end: 23 }]);
});

test('o vídeo inteiro: um corte só, do começo ao fim', async () => {
  const r = await selectClips({ segments: talk(['Primeira frase do corte.', 'Segunda frase que fecha.']) }, { duration: 9 }, { clipWhole: true, clipsCount: 5 }, null);
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].start, r[0].end, r[0].hook], [0, 9, null]);
});

test('cada corte passa pela edição completa; se o estilo falhar, sai simples e avisado', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-cortes-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const src = path.join(dir, 'src.mp4');
  await runFfmpeg(['-f', 'lavfi', '-i', 'color=c=0x808080:s=360x640:r=25:d=14', '-f', 'lavfi', '-i', 'sine=f=220:d=14', '-shortest', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-y', src]);
  const segments = talk(['Existe um segredo que ninguém conta sobre dinheiro.', 'Eu descobri isso depois de muito trabalho duro.', 'A resposta mudou a minha vida para sempre.', 'E hoje eu ensino isso para todo mundo.']);
  const meta = await probeSummary(src);
  const options = { ...parseOptions({ clipModel: 'entrevista', clipWhole: true, clipMusic: false, cutSilence: false, colorLook: 'none', podcastNames: {} }) };
  const base = { source: src, outputsDir: dir, transcript: { segments, provider: 'teste', language: 'pt' }, meta, options, llm: false, speakers: async () => ({ people: 2, turns: [{ start: 0, end: 5, who: 'host' }, { start: 5, end: 14, who: 'guest' }] }) };
  let got;
  const [c] = await generateClips({ ...base, work: path.join(dir, 'w1'), jobId: 'jobA', edit: async (job, on) => { got = job; return runPipeline({ ...job, mode: 'auto', outputsDir: dir }, (u) => on((u.progress || 0) / 100)); } });
  assert.equal(c.model, 'entrevista');
  assert.equal(c.modelLabel, PODCAST_STYLES.entrevista.label);
  assert.ok(c.podcastHook, 'o corte tem título');
  assert.ok('face' in c, 'o rosto medido vai junto para o editor');
  assert.equal(got.options.podcastTurns.length, 2);
  const out = path.join(dir, c.file);
  // a sombra de baixo e a legenda do estilo estão no vídeo pronto: o pé do quadro fica escuro
  const px = path.join(dir, 'p.gray');
  await runFfmpeg(['-ss', '3', '-i', out, '-frames:v', '1', '-vf', 'crop=iw:ih*0.06:0:ih*0.93,scale=1:1,format=gray', '-f', 'rawvideo', '-y', px]);
  assert.ok(fs.readFileSync(px)[0] < 60, `pé do quadro ${fs.readFileSync(px)[0]}`);

  const [f] = await generateClips({ ...base, options: { ...options, captions: false }, work: path.join(dir, 'w2'), jobId: 'jobB', edit: async () => { throw new Error('quebrou'); } });
  assert.equal(f.modelError, 'quebrou');
  assert.equal(f.model, undefined);
  assert.ok(fs.existsSync(path.join(dir, f.file)));
});
