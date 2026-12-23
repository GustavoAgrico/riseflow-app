// Cortes de entrevista (v1.150): legenda empilhada, gancho, cartão de nome, data, painel de etapas e
// quem fala pela voz — regras medidas nas 6 referências novas (docs/ANALISE-PODCAST-REF.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';
import { podcastPlan, podcastDefaults, sentencesOf, PODCAST_STYLES, PC_SHADE } from '../../shared/podcastCut.js';
import { stackBlocks, stackLines, stackLayers, joinTokens, autoHook, hookLayers, nameSlots, nameLayers, stampsOf, stepsOf, stackOutside, cleanNames, PC_COLORS } from '../../shared/podcastStack.js';
import { textWidthEm } from '../../shared/kinetic.js';
import { splitHidden, CAPTION_FONTS } from '../../shared/captionStyle.js';
import { cleanTextLayers } from '../../shared/textLayers.js';
import { clusterVoices, pickHost, turnsOf } from '../src/pipeline/speakers.js';
import { elementFile } from '../src/pipeline/elements.js';
import { withReactions } from '../src/pipeline/reframe.js';

function speech(lines, { gap = 0.5, start = 0 } = {}) {
  let t = start;
  return lines.map((line) => {
    const words = line.split(' ').map((w) => { const x = { word: w, start: +t.toFixed(2), end: +(t + 0.28).toFixed(2) }; t += 0.3; return x; });
    t += gap;
    return { start: words[0].start, end: words[words.length - 1].end, text: line, words };
  });
}
const ENT = speech(['Como você saiu de casa tão cedo?', 'Eu fui embora de casa com treze anos, porque a minha mãe morreu.', 'Eu não durmo mais desde 2005.', 'E o que você fez depois disso?', 'Eu trabalhei todo dia por 100% do meu sonho.', 'É isso.']);
const TURNS = [{ start: ENT[0].start, end: ENT[0].end, who: 'host' }, { start: ENT[1].start, end: ENT[2].end, who: 'guest' }, { start: ENT[3].start, end: ENT[3].end, who: 'host' }, { start: ENT[4].start, end: ENT[5].end, who: 'guest' }];
const D = ENT[5].end + 1;

test('blocos: uma pessoa por bloco, sem buracos, quebra no respiro e nunca depois de palavra de ligação', () => {
  const bl = stackBlocks(sentencesOf(ENT), { turns: TURNS, dur: D });
  const said = bl.flatMap((b) => b.words.map((w) => w.word)).join(' ');
  assert.equal(said, ENT.map((s) => s.text).join(' '), 'nenhuma palavra perdida nem repetida');
  for (const b of bl) {
    assert.ok(b.words.length <= 10);
    assert.ok(TURNS.some((t) => t.who === b.who && b.words[0].start >= t.start - 0.05 && b.words[b.words.length - 1].end <= t.end + 0.05), 'bloco dentro do turno de quem fala');
  }
  for (let i = 1; i < bl.length; i++) assert.ok(bl[i].start >= bl[i - 1].end - 0.001, 'um bloco de cada vez');
  // janela pulada (cartão/B-roll) não tem legenda empilhada
  const sk = stackBlocks(sentencesOf(ENT), { turns: TURNS, dur: D, skip: [{ start: 3, end: 6 }] });
  assert.ok(sk.every((b) => b.words.every((w) => (w.start + w.end) / 2 < 3 || (w.start + w.end) / 2 >= 6)));
});

test('linhas: ligação junta e fina, palavra forte sozinha, número com a unidade, até 5 linhas', () => {
  const L = (t) => stackLines(speech([t])[0].words);
  const a = L('it is a huge terrifying pain');
  assert.ok(a.find((l) => l.text === 'terrifying')?.sense === 'neg');
  assert.ok(L('eu saí com 13 anos de casa').some((l) => l.num && l.text === '13 anos'));
  assert.ok(L("I don't sleep")[0].text.startsWith("I don't"), 'negação não vira linha própria');
  assert.match(L('você já matou alguém?').at(-1).text, /\?$/);
  assert.ok(L('um dois mil 3 casas 4 carros 5 motos morte guerra medo sonho amor').length <= 5);
  // pedaços que o Whisper separa
  const j = joinTokens([{ word: '10', start: 0, end: 0.2 }, { word: ',000', start: 0.2, end: 0.4 }, { word: 'well', start: 0.5, end: 0.7 }, { word: '-connected', start: 0.7, end: 0.9 }]);
  assert.deepEqual(j.map((w) => w.word), ['10,000', 'well-connected']);
});

test('camadas da pilha: cada linha entra na fala, todas saem juntas, cabem na tela e viram camada válida', () => {
  const bl = stackBlocks(sentencesOf(ENT), { turns: TURNS, dur: D });
  const tbl = (l) => (l.font === 'archivo' ? 'archivo' : `${l.font}-${l.fontStyle}`);
  bl.forEach((b, n) => {
    for (const aspect of [9 / 16, 1, 16 / 9]) {
      const ls = stackLayers({ ...b, id: `pcb-${n}` }, { aspect, n, color: PC_COLORS[b.who] });
      assert.ok(ls.length >= 1 && ls.length <= 5);
      let y = 0;
      for (const l of ls) {
        const w = (textWidthEm(l.text, tbl(l), -15) * l.size) / aspect;
        assert.ok(l.x - w / 2 > 0.02 && l.x + w / 2 < 0.98, `"${l.text}" dentro da tela`);
        assert.ok(l.y > y && l.y < 0.86);
        y = l.y;
        assert.equal(l.end, b.end, 'a frase inteira sai junta');
      }
      assert.equal(cleanTextLayers(ls, Object.keys(CAPTION_FONTS), 900).length, ls.length);
    }
  });
  const host = stackLayers({ ...bl[0], id: 'pcb-0' }, { color: PC_COLORS.host });
  assert.ok(host.some((l) => l.color === '#FFC64A'), 'apresentador em amarelo');
});

test('gancho: a frase forte sem a muleta do começo; caixa com a palavra colorida', () => {
  assert.equal(autoHook(sentencesOf(speech(['One of the most memorable ones that people love to talk about is the $5 challenge.', 'It was a number of years ago and I was asked to teach a whole week there.']))), 'the $5 challenge', 'só frases compridas: o fecho forte');
  assert.equal(autoHook(sentencesOf(speech(['Hoje a gente vai conversar sobre como organizar a mesa do escritório inteiro.']))), '', 'sem nada forte, sem caixa');
  assert.equal(autoHook(sentencesOf(speech(['Bom dia a todos aqui.', 'E você já matou alguém?', 'Sim.']))), 'você já matou alguém?');
  const h = hookLayers('Eu não durmo mais', { end: 2.4 });
  assert.equal(h[0].kind, 'shape');
  assert.ok(h.slice(1).some((l) => l.color === PC_COLORS.neg));
  // título de 3 linhas não encosta na legenda (que começa perto de 0,705); o curto fica onde estava
  const tall = hookLayers('A verdade sobre o Brasil', { y: 0.62 })[0];
  assert.ok(tall.y + tall.h / 2 <= 0.6921 && tall.y < 0.62, JSON.stringify(tall));
  assert.equal(hookLayers('Eu voltei', { y: 0.62 })[0].y, 0.62);
  // close fechado (queixo a 0,64): a caixa desce para não cobrir a boca, dentro da área segura
  const close = hookLayers('A verdade sobre o Brasil', { y: 0.62, chin: 0.64 })[0];
  assert.ok(close.y - close.h / 2 > 0.58 && close.y + close.h / 2 <= 0.791, JSON.stringify(close));
  assert.equal(hookLayers('A verdade sobre o Brasil', { y: 0.62, chin: 0.52 })[0].y, tall.y, 'plano normal: no lugar de sempre');
  assert.ok(hookLayers('O desafio dos $5', { light: true }).slice(1).every((l) => l.color === '#0B0B0B'));
});

test('cartão de nome: com o rosto baixo, a função termina antes da legenda', () => {
  const L = nameLayers({ who: 'guest', name: 'Ana Souza', role: 'Economista', start: 3, end: 6 }, { face: { x: 0.6, y: 0.5, h: 0.4 } });
  const role = L[L.length - 1];
  assert.equal(role.text, 'Economista');
  assert.ok(role.y + role.size / 2 <= 0.693, `${role.y} ${role.size}`);
});

test('cartão de nome: na 1ª fala longa da pessoa, depois do gancho; data e etapas', () => {
  const s = sentencesOf(ENT);
  const sl = nameSlots({ guest: { name: 'Ana Souza', role: 'Atriz' }, host: { name: 'Beto' } }, TURNS, s, { after: 2.4, dur: D });
  assert.equal(sl[0].who, 'guest');
  assert.ok(sl[0].start >= 2.4 && sl[0].end - sl[0].start >= 1.8);
  assert.equal(nameSlots({}, TURNS, s, {}).length, 0, 'sem nome, sem cartão');
  assert.equal(cleanNames({ guest: { name: `  A\n${'x'.repeat(90)}` } }).guest.name.length, 40);
  assert.deepEqual(stampsOf(sentencesOf(speech(['A guerra começou em fevereiro de 2022 naquela noite.']))).map((x) => x.text), ['FEVEREIRO DE 2022']);
  const st = stepsOf(sentencesOf(speech(['Eram 14 equipes na sala.', 'Cada uma tinha R$5 no envelope.', 'E duas horas para lucrar.', 'Depois 3 minutos para apresentar.'])));
  assert.deepEqual(st.map((x) => x.label), ['14 EQUIPES', 'R$5', '2 HORAS', '3 MINUTOS']);
  for (let i = 1; i < st.length; i++) assert.ok(st[i].start >= st[i - 1].end - 0.001);
});

test('plano dos 3 estilos novos: legenda normal some só onde há pilha, sombra existe, câmera do cartão volta', () => {
  assert.ok(elementFile(PC_SHADE), 'a imagem da sombra vai com o app');
  for (const style of ['entrevista', 'relato', 'etapas']) {
    const p = podcastPlan({ segments: ENT, dur: D, style, turns: TURNS, names: { guest: { name: 'Ana Souza', role: 'Atriz' } }, hook: 'Saí de casa aos 13' });
    assert.equal(p.style, style);
    const pile = p.layers.filter((l) => l.pc === 'pilha');
    assert.equal(pile.length > 0, Boolean(PODCAST_STYLES[style].stack));
    assert.equal(p.hide.length > 0, pile.length > 0);
    const words = ENT.flatMap((s) => s.words);
    // cada palavra: ou na pilha, ou na legenda normal — nunca nas duas nem em nenhuma
    for (const w of words) {
      const mid = (w.start + w.end) / 2;
      const hid = p.hide.some((h) => mid >= h.start && mid <= h.end);
      const on = pile.some((l) => l.start <= w.start + 0.1 && l.end >= mid);
      if (hid) assert.ok(on, `"${w.word}" escondida sem estar na pilha`);
    }
    const card = p.layers.filter((l) => l.pc === 'nome');
    assert.ok(card.length >= 2);
    const k = p.keys.filter((x) => x.t >= card[0].start && x.t < card[0].end);
    assert.ok(k.some((x) => x.scale > 1.3), 'aproxima no cartão');
    const after = [...p.keys].reverse().find((x) => x.t <= card[0].end + 0.05);
    assert.ok(after.scale < 1.3, 'e volta ao plano');
    for (let i = 1; i < p.keys.length; i++) assert.ok(p.keys[i].t >= p.keys[i - 1].t);
    for (const x of p.keys) assert.ok(Math.abs(x.x) <= (x.scale - 1) / 2 + 1e-3 || x.scale <= 1.001, 'a câmera não mostra borda');
  }
  // cor por quem fala também na legenda pequena
  const p = podcastPlan({ segments: ENT, dur: D, style: 'etapas', turns: TURNS });
  assert.ok(p.emphasis.some((e) => e.emColor === 'yellow' && e.t < 1));
  const o = podcastDefaults({ kinetic: true, kineticTheme: 'podcast', podcastStyle: 'etapas', captionTemplate: 'clean', captionLines: 2, captionMaxChars: 0 }, {});
  assert.equal(o.captionLines, 1);
  assert.equal(o.captionMaxChars, 14);
});

test('B-roll por cima: a pilha sai e a legenda pequena volta', () => {
  const ls = [{ group: 'pcb-0', start: 0, end: 2 }, { group: 'pcb-1', start: 2, end: 4 }, { group: 'outro', start: 2, end: 4 }];
  const r = stackOutside(ls, [{ start: 2.2, end: 4.5 }]);
  assert.deepEqual(r.layers.map((l) => l.group), ['pcb-0', 'outro']);
  assert.deepEqual(r.freed, [{ start: 2, end: 4 }]);
});

test('legenda com trecho oculto no meio vira duas (não junta o começo com o fim)', () => {
  const [s] = speech(['um dois três quatro cinco seis sete']);
  const seg = { ...s, words: s.words.map((w, i) => (i >= 1 && i <= 4 ? { ...w, hidden: true } : w)) };
  const out = splitHidden([seg]);
  assert.deepEqual(out.map((x) => x.text), ['um', 'seis sete']);
  assert.ok(out[0].end < out[1].start);
  assert.equal(splitHidden([s])[0], s, 'sem oculta, nada muda');
  const tail = splitHidden([{ ...s, words: s.words.map((w, i) => (i > 2 ? { ...w, hidden: true } : w)) }]);
  assert.equal(tail[0].end, s.words[2].end, 'não fica na tela durante a parte oculta');
});

test('vozes: agrupa por semelhança (1 a 3 pessoas) e o apresentador é quem fala menos e pergunta', () => {
  const v = (k, n) => Array.from({ length: 24 }, (_, i) => (i % 3 === k ? 1 : 0) + 0.12 * Math.sin(n * 7.3 + i * 2.1));
  const mk = (seq) => seq.map(([k, d, text], i) => ({ start: i * 5, end: i * 5 + d, text, words: text.split(' ').map((w) => ({ word: w })), emb: k == null ? null : v(k, i) }));
  const u = mk([[0, 1.5, 'Como foi isso?'], [1, 4, 'Foi difícil demais naquele ano.'], [1, 4, 'Eu perdi tudo.'], [0, 1.6, 'E depois?'], [null, 0.3, 'Sim.'], [1, 4, 'Recomecei do zero.'], [0, 1.4, 'Valeu a pena?'], [1, 3, 'Valeu muito.']]);
  const r = turnsOf(u);
  assert.equal(r.people, 2);
  assert.deepEqual(r.turns.map((t) => t.who), ['host', 'guest', 'host', 'guest', 'host', 'guest']);
  assert.equal(new Set(clusterVoices(mk([[0, 3, 'a'], [1, 3, 'b'], [2, 3, 'c'], [0, 3, 'd'], [1, 3, 'e'], [2, 3, 'f']]))).size, 3);
  assert.equal(turnsOf(mk([[0, 3, 'a b'], [0, 3, 'c d'], [0, 3, 'e f']])).people, 1, 'uma voz só');
  assert.equal(pickHost(u, u.map(() => 0)), -1);
});

test('reação de quem ouve: ~1 s do outro num plano longo, sem buraco e nunca em plano curto', () => {
  const r = withReactions([{ start: 0, end: 30, who: 0 }, { start: 30, end: 34, who: 1 }]);
  assert.equal(r[0].start, 0);
  assert.equal(r.at(-1).end, 34);
  for (let i = 1; i < r.length; i++) assert.equal(r[i].start, r[i - 1].end);
  const re = r.filter((x) => x.who === 1 && x.end < 30);
  assert.equal(re.length, 2);
  assert.ok(re.every((x) => x.end - x.start > 0.9 && x.end - x.start < 1.3));
  assert.deepEqual(r.at(-1), { start: 30, end: 34, who: 1 });
});

test('estilos sem transição (Conselho, Documentário…) terminam na edição automática, e a pilha aparece no vídeo', async () => {
  const { runPipeline } = await import('../src/pipeline/index.js');
  const { config } = await import('../src/config.js');
  const { ensureDirs } = await import('../src/storage.js');
  config.transcribe.provider = 'mock';
  await ensureDirs();
  const run = async (style) => {
    const id = `test_pile_${style}_${Date.now()}`;
    const work = path.join(config.paths.work, id);
    fs.mkdirSync(work, { recursive: true });
    const input = path.join(work, 'in.mp4');
    const mk = spawnSync(ffmpegPath, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x404040:s=360x640:r=24:d=9', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=9',
      '-filter_complex', "[1:a]volume='if(lt(mod(t,3.1),2.4),0.6,0)':eval=frame[a]", '-map', '0:v', '-map', '[a]', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', input]);
    assert.equal(mk.status, 0);
    const report = await runPipeline({ id, inputPath: input, workDir: work, outputsDir: config.paths.outputs,
      options: podcastDefaults({ kinetic: true, kineticTheme: 'podcast', podcastStyle: style, podcastTurns: [{ start: 0, end: 9, who: 'host' }], podcastHook: 'Teste do gancho', soundtrack: '', soundEffects: false, cutSilence: false, captions: true, captionTemplate: 'clean', colorLook: 'none', aspect: 'original' }, { soundtrack: '' }) }, () => {});
    return { report, out: path.join(config.paths.outputs, `${id}.mp4`), work };
  };
  const a = await run('conselho');
  assert.equal(a.report.podcast.style, 'conselho');
  const b = await run('entrevista');
  assert.ok(b.report.podcast.blocks > 0);
  // pixels amarelos (cor do apresentador) na faixa da pilha, no meio do vídeo
  const px = spawnSync(ffmpegPath, ['-v', 'error', '-ss', '4.6', '-i', b.out, '-frames:v', '6', '-vf', 'fps=4,crop=iw:ih*0.28:0:ih*0.55,scale=180:-2', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 26 }).stdout;
  let y = 0;
  for (let i = 0; i + 2 < px.length; i += 3) if (px[i] > 190 && px[i + 1] > 140 && px[i + 1] < 225 && px[i + 2] < 120) y += 1;
  assert.ok(y > 60, `legenda empilhada amarela no vídeo (${y} px)`);
  for (const r of [a, b]) { fs.rmSync(r.work, { recursive: true, force: true }); fs.rmSync(r.out, { force: true }); }
});
