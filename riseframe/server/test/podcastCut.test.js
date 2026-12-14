// Habilidade "Corte de podcast" (referências do dono, docs/ANALISE-PODCAST-REF.md) e B-roll coerente
// com a fala: contas puras, os trechos reais das referências e o vídeo final pelos pixels.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';
import {
  PODCAST_STYLES, sentencesOf, shotPlan, cameraKeys, emphasisPlan, contrastOf, comparisonOf, hookKind, arcOf, endingOf,
  podcastPlan, applyEmphasis, podcastDefaults, senseOf,
} from '../../shared/podcastCut.js';
import { sceneFor, isSensitive, snapMoment, snapBrollMoments } from '../../shared/brollAnchor.js';
import { pickBrollMoments, alignToSpeech, extractThemes } from '../src/pipeline/analyze.js';
import { cleanTextLayers } from '../../shared/textLayers.js';
import { CAPTION_FONTS } from '../../shared/captionStyle.js';

/** Frases com o tempo de cada palavra (0,3 s por palavra, `gap` entre frases). */
function speech(lines, { gap = 0.5, start = 0 } = {}) {
  let t = start;
  return lines.map((line) => {
    const words = line.split(' ').map((w) => { const x = { word: w, start: +t.toFixed(2), end: +(t + 0.28).toFixed(2) }; t += 0.3; return x; });
    t += gap;
    return { start: words[0].start, end: words[words.length - 1].end, text: line, words };
  });
}

// os trechos reais transcritos das referências (Whisper)
const REF_01 = speech(['Quando eu te pergunto, o que desperta as emoções nas pessoas?', 'Conflito e mudança é um princípio que faz a mente guardar aquele momento.',
  'Então, se você quer despertar emoção, se você quer fazer o seu público engajar no seu conteúdo,', 'ter um choque emocional, isso é criar conteúdo com base em princípios.'], { gap: 0.3 });
const REF_05 = speech(['the best investment in the world today.', "I'm not kidding you, better than real estate,", 'better than oil, better than gas is silver.', 'All right.',
  "Because, I'm giving you early warning,", 'this is going down.', 'I hear you.', 'When this goes down, the rupee goes down with it.', 'Do you have life advice?', "That's it."]);
const REF_02 = speech(['Even with YouTube,', "it's not like you put out loads of content,", 'but it seems to be very much high quality.', 'Quality over quantity wins every single time']);

test('frases: pontuação e pausa; na câmera, vírgula com respiro e fala corrida longa também quebram', () => {
  const s = sentencesOf(REF_01);
  assert.equal(s.length, 3, 'a 3ª frase termina em vírgula e emenda na 4ª');
  assert.match(s[0].text, /\?$/);
  const c = sentencesOf(REF_01, { clauses: true });
  assert.equal(c.length, 4, 'vírgula com respiro quebra; vírgula sem respiro (dentro da frase) não');
  const breath = speech(['primeiro eu fiz isso,'], { gap: 0.25 }).concat(speech(['depois aquilo.'], { start: 1.75 }));
  assert.equal(sentencesOf(breath, { clauses: true }).length, 2);
  const long = speech(['uma fala muito comprida sem ponto nenhum que continua e continua e não para nunca mais de jeito nenhum mesmo'], { gap: 0 });
  assert.ok(sentencesOf(long, { maxLen: 2 }).length >= 2);
});

test('gancho, arco e fim (o que as referências fazem)', () => {
  const s1 = sentencesOf(REF_01);
  assert.equal(hookKind(s1[0]), 'pergunta');
  assert.equal(arcOf(s1), 'pergunta-resposta');
  const s5 = sentencesOf(REF_05);
  assert.equal(hookKind(s5[0]), 'superlativo');
  assert.equal(endingOf(s5, s5[s5.length - 1].end + 0.3), 'punchline');
  assert.equal(hookKind(sentencesOf(speech(['If I could go back, I would tell younger me'])) [0]), 'condicional');
  const letter = sentencesOf(speech(['Bryan wrote you a letter.', 'July 2005 is the lowest moment in my life.', 'I love you.']));
  assert.equal(arcOf(letter), 'revelacao');
  assert.equal(endingOf(letter, letter[2].end + 2.5), 'reacao', 'silêncio no fim = reação muda');
});

test('câmera: cada troca cai no fim de uma frase, o 1º plano situa e o conselho vai ao close extremo', () => {
  const sents = sentencesOf(REF_05, { clauses: true, maxLen: 4.8 });
  const D = sents[sents.length - 1].end + 0.4;
  const st = PODCAST_STYLES.autoridade;
  const shots = shotPlan(sents, D, st);
  assert.ok(shots.length >= 4, `planos: ${shots.length}`);
  assert.equal(shots[0].framing, 'aberto');
  assert.equal(shots[0].start, 0);
  assert.equal(shots[shots.length - 1].end, +D.toFixed(3));
  for (const sh of shots.slice(1)) {
    const near = sents.some((s) => sh.start >= s.end - 0.01 && sh.start <= s.end + 0.13);
    assert.ok(near, `corte em ${sh.start} fora do fim de frase`);
  }
  for (const sh of shots.slice(0, -1)) assert.ok(sh.end - sh.start >= st.shot * 0.6 - 0.01, `plano curto demais: ${sh.start}-${sh.end}`);
  // pergunta nunca vai ao extremo
  const ask = shots.find((sh) => sents.some((s) => s.start >= sh.start && s.start < sh.end && /\?$/.test(s.text)));
  if (ask) assert.notEqual(ask.framing, 'extremo');
  // conselho: plano aberto → close extremo (e fica nele)
  const adv = sentencesOf(speech(['If I could go back,', "I'd tell younger me,", 'all you have to do is be yourself.', 'that will always be enough.'], { gap: 0.7 }), { clauses: true });
  const cs = shotPlan(adv, adv[adv.length - 1].end + 0.3, PODCAST_STYLES.conselho);
  assert.equal(cs[0].framing, 'aberto');
  assert.ok(cs.slice(1).every((x) => x.framing === 'extremo'), JSON.stringify(cs));
  // documentário: o plano segura (sem câmera)
  assert.deepEqual(shotPlan(sents, D, PODCAST_STYLES.documentario), []);
});

test('quadros-chave: troca seca (Manter) no corte, rosto no lugar, empurrão lento no gancho', () => {
  const shots = [{ start: 0, end: 3, framing: 'aberto' }, { start: 3, end: 6, framing: 'close' }, { start: 6, end: 9, framing: 'extremo' }];
  const k = cameraKeys(shots, PODCAST_STYLES.dinamico, { x: 0.6, y: 0.35 });
  assert.equal(k.length, 3);
  assert.ok(k.every((x) => x.hold));
  assert.equal(k[1].scale, PODCAST_STYLES.dinamico.close);
  assert.equal(k[2].scale, PODCAST_STYLES.dinamico.extreme);
  // o ponto do rosto (0,6; 0,35) fica parado: x' = (x−0,5)·Z + 0,5 + dx
  const fx = (z, dx) => (0.6 - 0.5) * z + 0.5 + dx;
  assert.ok(Math.abs(fx(k[2].scale, k[2].x) - 0.6) < 1e-3);
  const push = cameraKeys(shots, PODCAST_STYLES.autoridade, null);
  assert.equal(push[0].scale, 1);
  assert.ok(push[0].eo && push[1].ei, 'empurrão suave');
  assert.equal(push[1].scale, PODCAST_STYLES.autoridade.push);
  assert.deepEqual(cameraKeys([{ start: 0, end: 5, framing: 'aberto' }], PODCAST_STYLES.ensinamento, null), [], 'sem mudança, sem câmera');
});

test('legenda: cor pelo sentido, palavra-chave maior e, no documentário, a cor de quem pergunta', () => {
  assert.equal(senseOf('não'), 'neg');
  assert.equal(senseOf('Warning,'), 'alert');
  assert.equal(senseOf('sucesso!'), 'pos');
  const sents = sentencesOf(speech(['Você não precisa de sorte.', 'O sucesso vem do cuidado com o cliente.']));
  const em = emphasisPlan(sents, PODCAST_STYLES.ensinamento);
  const at = (w) => em.find((e) => Math.abs(e.t - sents.flatMap((s) => s.words).find((x) => x.word.startsWith(w)).start) < 1e-3);
  assert.equal(at('não').emColor, 'red');
  assert.equal(at('sucesso').emColor, 'gold');
  assert.equal(em.filter((e) => e.emBig).length, 2, 'uma palavra-chave por frase');
  const doc = emphasisPlan(sentencesOf(speech(['What role do you think you played?', 'It was tough on them.'])), PODCAST_STYLES.documentario);
  assert.equal(doc.length, 7, 'só a pergunta, toda dourada');
  assert.ok(doc.every((e) => e.emColor === 'gold' && !e.emBig));
  // aplicar nas palavras e marcar (para dar para tirar depois)
  const segs = applyEmphasis(sents, em);
  const w = segs[0].words.find((x) => x.word === 'não');
  assert.equal(w.emColor, 'red');
  assert.equal(w.pcEm, true);
  const mine = applyEmphasis([{ ...sents[0], words: sents[0].words.map((x) => (x.word === 'não' ? { ...x, emColor: 'blue' } : x)) }], em);
  assert.equal(mine[0].words.find((x) => x.word === 'não').emColor, 'blue', 'a ênfase da pessoa fica');
});

test('gráficos: correção "não é X, é Y" / "X over Y", comparação em lista e seta caindo', () => {
  const q = contrastOf(sentencesOf(REF_02).pop());
  assert.deepEqual([q.right, q.wrong], ['Quality', 'quantity']);
  const pt = contrastOf(sentencesOf(speech(['O problema não é o dinheiro, é o tempo que você perde.']))[0]);
  assert.deepEqual([pt.wrong, pt.right.replace(/\W+$/, '')], ['dinheiro,', 'tempo']);
  const cmp = comparisonOf(sentencesOf(REF_05));
  assert.deepEqual(cmp.map((c) => c.text), ['real estate', 'oil', 'gas']);
  const plan = podcastPlan({ segments: REF_05, dur: REF_05[REF_05.length - 1].end + 0.4, style: 'autoridade' });
  assert.ok(plan.report.graphics.includes('lista'));
  assert.ok(plan.report.graphics.includes('seta'));
  const arrow = plan.layers.find((l) => l.text === '↓');
  const down = REF_05.flatMap((s) => s.words).find((w) => w.word === 'down.');
  assert.ok(Math.abs(arrow.start - (down.start - 0.05)) < 0.01, 'a seta entra na palavra "down"');
  // gráficos não se sobrepõem e são camadas válidas do editor (passam na limpeza sem perder nada)
  const g = plan.layers.filter((l) => l.pc === 'seta' || l.pc === 'lista');
  const kept = cleanTextLayers(plan.layers, Object.keys(CAPTION_FONTS), 400);
  assert.equal(kept.length, plan.layers.length);
  assert.ok(g.length >= 4);
  // "up" solto ("set up") não vira seta
  const up = podcastPlan({ segments: speech(['Let me set up the camera first.']), dur: 3, style: 'autoridade' });
  assert.ok(!up.layers.some((l) => l.pc === 'seta'));
});

test('plano completo nos 5 estilos: trilha, sons, transições e tela final só quando pedida', () => {
  const D = REF_02[REF_02.length - 1].end + 2;
  for (const id of Object.keys(PODCAST_STYLES)) {
    const p = podcastPlan({ segments: REF_02, dur: D, style: id, available: new Set(['cn-impact', 'cn-swipe', 'glitch', 'pr-hit', 'whoosh', 'mi-air', 'pr-shine', 'sweepup', 'whooshdown', 'cn-whoosh', 'swoosh']) });
    assert.equal(p.style, id);
    assert.equal(p.soundtrack, PODCAST_STYLES[id].soundtrack);
    if (id === 'documentario') {
      assert.equal(p.sfx.length, 0, 'documentário: silêncio');
      assert.equal(p.keys.length, 0);
      assert.equal(p.fx.length, 0);
    }
    if (id === 'dinamico') {
      assert.ok(p.fx.every((f) => f.effect === 'glitch' && f.end - f.start <= 0.2));
      assert.ok(p.sfx.some((x) => x.type === 'cn-impact' && x.t < 0.2), 'batida no gancho');
    }
    assert.ok(!p.layers.some((l) => l.pc === 'cta'));
  }
  const cta = podcastPlan({ segments: REF_02, dur: D, style: 'conselho', cta: 'Siga para mais cortes' });
  const card = cta.layers.filter((l) => l.pc === 'cta');
  assert.equal(card.length, 2);
  assert.ok(card[0].start > REF_02[REF_02.length - 1].end, 'a tela final vem depois da última fala');
  // fala até o fim: a chamada vira um cartão embaixo nos últimos 2,5 s
  const tight = podcastPlan({ segments: REF_02, dur: REF_02[REF_02.length - 1].end + 0.2, style: 'conselho', cta: 'Siga' }).layers.filter((l) => l.pc === 'cta');
  assert.equal(tight.length, 1);
  assert.ok(tight[0].y > 0.7 && tight[0].box === 'box');
});

test('opções do job: a legenda e a trilha do estilo só entram onde a pessoa não escolheu', () => {
  const base = { kinetic: true, kineticTheme: 'podcast', podcastStyle: 'documentario', captionTemplate: 'clean', captionFont: 'auto', captionColor: 'white', soundtrack: '' };
  const a = podcastDefaults(base, {});
  assert.equal(a.captionTemplate, 'elegant');
  assert.equal(a.captionFont, 'garamond');
  const b = podcastDefaults({ ...base, podcastStyle: 'dinamico', captionTemplate: 'hormozi' }, { captionTemplate: 'hormozi' });
  assert.equal(b.captionTemplate, 'hormozi', 'a escolha da pessoa vale');
  assert.equal(b.soundtrack, 'tech');
  assert.equal(podcastDefaults({ ...base, podcastStyle: 'dinamico' }, { soundtrack: '' }).soundtrack, '', 'sem trilha escolhida de propósito');
  assert.equal(podcastDefaults({ ...base, kineticTheme: 'design' }, {}).captionTemplate, 'clean');
});

test('B-roll coerente: cena filmável, entra na palavra, nada em relato sensível', () => {
  assert.equal(sceneFor('mente', 'pt'), 'pessoa pensativa lembrando olhando fotos');
  assert.equal(sceneFor('casamento'), null, 'radical não pega palavra de outro sentido');
  assert.equal(sceneFor('down'), 'red chart falling down');
  assert.equal(sceneFor('download'), null);
  assert.equal(sceneFor('país'), null, 'país × pais: ambíguo fica de fora');
  assert.ok(isSensitive('July 2005 is the lowest moment in my life, wanting to end it'));
  // entra na palavra (não no começo da frase) e não atravessa para a próxima frase
  const m = snapMoment({ start: 3.4, end: 6.6, term: 'mente', query: 'x' }, REF_01);
  const w = REF_01.flatMap((s) => s.words).find((x) => x.word === 'mente');
  assert.equal(m.start, +(w.start - 0.12).toFixed(3));
  const seg = REF_01.find((s) => s.words.includes(w));
  assert.ok(m.end <= seg.end + 0.35 + 1e-6);
  // sem sobreposição
  const two = snapBrollMoments([{ start: 0, end: 3, term: 'pergunto' }, { start: 0.2, end: 3, term: 'emoções' }], REF_01);
  assert.ok(two.length <= 2 && (two.length < 2 || two[1].start >= two[0].end + 0.29));
  // a análise por regras no trecho real: "mente" vira a cena da memória, na hora da palavra
  const dur = REF_01[REF_01.length - 1].end;
  const text = REF_01.map((s) => s.text).join(' ');
  const got = alignToSpeech(pickBrollMoments(REF_01, extractThemes(text), dur, { imageSource: 'google', brollEverySec: 4, brollMax: 5 }), REF_01, dur);
  const mem = got.find((x) => x.query === 'pessoa pensativa lembrando olhando fotos');
  assert.ok(mem, JSON.stringify(got));
  assert.ok(Math.abs(mem.start - (w.start - 0.12)) < 0.01);
  // relato sensível: nenhum B-roll em volta de "end it"
  const letter = speech(['July 2005 is the lowest moment in my life,', 'wanting to end it.', 'You and Jeff were there for me with my family.'], { gap: 0.4, start: 2 });
  const lm = alignToSpeech(pickBrollMoments(letter, [], 12, { imageSource: 'google', brollSkipIntro: 0, brollEverySec: 2 }), letter, 12);
  assert.equal(lm.length, 0, JSON.stringify(lm));
});

test('vídeo final (automático): Corte de podcast "Dinâmico" troca o enquadramento no corte', async () => {
  const { runPipeline } = await import('../src/pipeline/index.js');
  const { config } = await import('../src/config.js');
  const { ensureDirs } = await import('../src/storage.js');
  config.transcribe.provider = 'mock';
  await ensureDirs();
  const id = `test_pod_${Date.now()}`;
  const work = path.join(config.paths.work, id);
  await fs.mkdir(work, { recursive: true });
  const input = path.join(work, 'in.mp4');
  // fala em blocos de 2,4 s com 0,7 s de respiro
  const mk = spawnSync(ffmpegPath, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=360x640:rate=24:duration=12', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=12',
    '-filter_complex', "[1:a]volume='if(lt(mod(t,3.1),2.4),0.6,0)':eval=frame[a]", '-map', '0:v', '-map', '[a]', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', input]);
  assert.equal(mk.status, 0);
  const report = await runPipeline({ id, inputPath: input, workDir: work, outputsDir: config.paths.outputs,
    options: { kinetic: true, kineticTheme: 'podcast', podcastStyle: 'dinamico', soundtrack: '', soundEffects: false, cutSilence: false, captions: false, colorLook: 'none', aspect: 'original' } }, () => {});
  assert.equal(report.podcast?.style, 'dinamico', JSON.stringify(report.podcast));
  const cuts = report.podcast.cuts;
  assert.ok(cuts.length >= 2, JSON.stringify(cuts));
  const out = path.join(config.paths.outputs, `${id}.mp4`);
  const frame = (file, t) => spawnSync(ffmpegPath, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', 'scale=90:160', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 24 }).stdout;
  const diff = (a, b) => { let s = 0; for (let i = 0; i < Math.min(a.length, b.length); i++) s += Math.abs(a[i] - b[i]); return s / Math.max(1, a.length); };
  // 1º plano (aberto, escala 1) ≈ original; 2º plano (close) = imagem aproximada (bem diferente)
  const t1 = (cuts[0].t + cuts[1].t) / 2;
  const close = cuts.find((c) => c.framing !== 'aberto');
  assert.ok(close, 'tem plano fechado');
  const nextT = cuts[cuts.indexOf(close) + 1]?.t ?? 12;
  const t2 = (close.t + nextT) / 2;
  const dOpen = diff(frame(input, t1), frame(out, t1));
  const dClose = diff(frame(input, t2), frame(out, t2));
  assert.ok(dOpen < 6, `plano aberto igual ao original (${dOpen.toFixed(1)})`);
  assert.ok(dClose > dOpen * 2 + 4, `plano fechado aproximado (${dClose.toFixed(1)} × ${dOpen.toFixed(1)})`);
  await fs.rm(work, { recursive: true, force: true });
  await fs.rm(out, { force: true });
});
