// v1.146 — sound design como as ferramentas Openverse + Earshot + Real SFX: efeito no quadro
// exato, som nos cortes de cena, efeitos que abaixam na fala (o original nunca muda), WAV só dos
// efeitos e relatório de sincronia e licenças. Conferido pelas contas, pelo áudio e no pipeline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import { spawnSync } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';
import { snapToFrame, snapEvents, speechWindows, sceneCutEvents, duckFilter, syncReport, sfxCreditLines, sfxLicense } from '../../shared/sfxSync.js';
import { buildSfxMix, applySoundEffects } from '../src/pipeline/sfx.js';
import { detectSceneCuts, measureSfxPeaks, measurePreservation } from '../src/pipeline/sfxReport.js';
import { earshotArgs, earshotBin, EARSHOT_WANT } from '../src/pipeline/realSfx.js';
import { REAL_KINDS } from '../../shared/realSfx.js';
import { creditsOf } from '../../shared/sourceCredits.js';
import { runPipeline } from '../src/pipeline/index.js';
import { config } from '../src/config.js';
import { ensureDirs } from '../src/storage.js';
import { tmpDir } from '../testkit/tmp.js';

config.transcribe.provider = 'mock';
const tmp = tmpDir('rf-sound-design-');
const ff = (args) => { const r = spawnSync(ffmpegPath, ['-v', 'error', '-y', ...args]); assert.equal(r.status, 0, r.stderr?.toString()); };
const dur = (f) => Number(spawnSync(ffmpegPath, ['-i', f], { encoding: 'utf8' }).stderr.match(/Duration: (\d+):(\d+):([\d.]+)/).slice(1).reduce((a, x, i) => a + Number(x) * [3600, 60, 1][i], 0));

test('snapToFrame / snapEvents: cada efeito no início de um quadro; dois iguais no mesmo quadro viram um', () => {
  assert.equal(snapToFrame(3.41, 25), 3.4);
  assert.equal(snapToFrame(1.234, 30), 1.233);
  const ev = snapEvents([{ t: 1.01, type: 'pop' }, { t: 1.015, type: 'pop' }, { t: 1.012, type: 'whoosh' }, { t: 2.5, type: 'tick' }, { t: 2.51, type: 'tick' }], 25);
  assert.deepEqual(ev.map((e) => [e.type, e.t]), [['pop', 1], ['whoosh', 1], ['tick', 2.52], ['tick', 2.52]]);
  assert.equal(ev.filter((e) => e.type === 'pop').length, 1, 'dois pops no mesmo quadro');
  assert.equal(ev.filter((e) => e.type === 'tick').length, 2, 'teclas ficam todas');
  for (const e of ev) assert.ok(Math.abs(e.t * 25 - Math.round(e.t * 25)) < 1e-6, `${e.t} fora do quadro`);
  assert.equal(ev.find((e) => e.type === 'pop').t0, 1.01, 'guarda o instante pedido');
});

test('speechWindows: só as palavras que ficaram, juntando pausas curtas', () => {
  const w = speechWindows([{ words: [{ start: 1, end: 1.4 }, { start: 1.5, end: 2 }, { start: 3, end: 3.3, removed: true }, { start: 5, end: 5.5 }] }]);
  assert.deepEqual(w, [[0.92, 2.08], [4.92, 5.58]]);
  assert.deepEqual(speechWindows([]), []);
});

test('sceneCutEvents: só os cortes sem efeito por perto e longe das pontas', () => {
  const add = sceneCutEvents([0.1, 3, 3.02, 6, 9.9], [{ t: 6.1, type: 'pop' }], { dur: 10 });
  assert.deepEqual(add.map((e) => e.t), [3]);
  assert.equal(add[0].why, 'corte de cena');
});

test('duckFilter e buildSfxMix: barramento dos efeitos abaixa na fala, sai em WAV; o formato antigo fica igual', () => {
  assert.equal(duckFilter([]), '');
  assert.match(duckFilter([[1, 2], [3, 4]], -8), /^volume=volume=0\.398:enable='between\(t,1,2\)\+between\(t,3,4\)'$/);
  const old = buildSfxMix([{ t: 1, type: 'pop' }, { t: 2, type: 'whoosh' }]);
  assert.ok(old.filter.includes('amix=inputs=3:normalize=0') && !old.filter.includes('asplit'));
  const bus = buildSfxMix([{ t: 1, type: 'pop' }, { t: 2, type: 'whoosh' }], { stemDuration: 5, duckWindows: [[0.5, 1.5]] });
  assert.ok(bus.stem);
  assert.match(bus.filter, /amix=inputs=2:normalize=0[^;]*volume=volume=0\.398:enable='between\(t,0\.5,1\.5\)',asplit=2\[sfxa\]\[sfxw\]/);
  assert.match(bus.filter, /\[0:a\]\[sfxa\]amix=inputs=2:normalize=0:dropout_transition=0,alimiter=limit=0\.95:latency=1\[aout\]/);
  assert.match(bus.filter, /\[sfxw\]apad=whole_dur=5\.000,atrim=0:5\.000\[sfxout\]/);
  const one = buildSfxMix([{ t: 1, type: 'pop' }], { stemDuration: 3 });
  assert.match(one.filter, /\[e0\]aformat=channel_layouts=stereo,asplit=2/);
});

test('syncReport: quadro, erro medido e efeitos colados medidos em conjunto (fora do pior erro)', () => {
  const ev = [{ t: 1, type: 'pop' }, { t: 3, type: 'whoosh', real: 'whoosh', credit: 'Som — autor · CC BY 4.0' }, { t: 3.1, type: 'impact', src: 'earshot' }];
  const rep = syncReport(ev, [1.004, 2.99, 3.05], 25);
  assert.equal(rep.rows[0].frame, 25);
  assert.equal(rep.rows[0].errMs, 4);
  assert.equal(rep.rows[0].errFrames, 0.1);
  assert.equal(rep.rows[1].together, true);
  assert.equal(rep.worstFrames, 0.1, 'só o isolado conta');
  assert.equal(rep.rows[2].source, 'Earshot');
  assert.equal(rep.rows[0].source, 'Riseframe');
  assert.deepEqual(sfxCreditLines(rep.rows), ['Som — autor · CC BY 4.0']);
  assert.deepEqual(sfxCreditLines([{ credit: 'x · CC0', license: 'CC0' }]), [], 'CC0 não pede crédito');
  assert.equal(sfxLicense({ file: '/a.mp3', online: 'freesound', credit: 'a · CC0' }).source, 'freesound');
  const c = creditsOf({ sfx: { design: { credits: ['Som — autor · CC BY 4.0'] } } });
  assert.match(c.text, /Sons:\n• Som — autor · CC BY 4\.0/);
});

test('Earshot: pedido em palavras para cada tipo (os ids antigos do banco não existem mais); EARSHOT_IDS e EARSHOT_BIN', () => {
  for (const k of Object.keys(REAL_KINDS)) {
    const a = earshotArgs(k, '/tmp/x.wav');
    assert.deepEqual(a, ['make', EARSHOT_WANT[k], '-o', '/tmp/x.wav'], k);
  }
  const prev = process.env.EARSHOT_IDS;
  process.env.EARSHOT_IDS = JSON.stringify({ whoosh: 'whoosh_fast/crisp' });
  try {
    assert.deepEqual(earshotArgs('whoosh', '/o.wav').slice(0, 3), ['sfx', 'render', 'whoosh_fast/crisp']);
  } finally {
    if (prev === undefined) delete process.env.EARSHOT_IDS; else process.env.EARSHOT_IDS = prev;
  }
  assert.equal(earshotBin({ EARSHOT_BIN: 'off', PATH: '' }), '');
  assert.equal(earshotBin({ EARSHOT_BIN: '/opt/es/earshot', PATH: '' }), '/opt/es/earshot');
});

test('Earshot de verdade (se estiver instalado neste computador): o pedido do tipo vira um som', { skip: !earshotBin() && 'Earshot não instalado' }, () => {
  const out = path.join(tmp, 'es-whoosh.wav');
  const r = spawnSync(earshotBin(), earshotArgs('whoosh', out), { encoding: 'utf8', timeout: 180_000 });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fsSync.statSync(out).size > 5000);
});

test('áudio: efeitos no quadro, abaixam na fala, WAV do tamanho do vídeo e o original intacto', async () => {
  const dir = path.join(tmp, 'mix');
  await fs.mkdir(dir, { recursive: true });
  // "voz" (tom) de 1 a 3 s; vídeo de 6 s a 25 fps com dois cortes de cena (3 cores)
  const input = path.join(dir, 'in.mp4');
  ff(['-f', 'lavfi', '-i', 'color=c=red:s=320x240:r=25:d=2', '-f', 'lavfi', '-i', 'color=c=blue:s=320x240:r=25:d=2', '-f', 'lavfi', '-i', 'color=c=0x00ff00:s=320x240:r=25:d=2',
    '-f', 'lavfi', '-i', "aevalsrc='if(between(t,1,3),0.3*sin(2*PI*220*t),0)':s=44100:d=6",
    '-filter_complex', '[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]', '-map', '[v]', '-map', '3:a', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', input]);
  const cuts = await detectSceneCuts(input);
  assert.ok(cuts.some((c) => Math.abs(c - 2) < 0.05) && cuts.some((c) => Math.abs(c - 4) < 0.05), `cortes ${cuts}`);
  const events = snapEvents([{ t: 1.513, type: 'pop' }, { t: 4.788, type: 'pop' }], 25);
  const r = await applySoundEffects(input, dir, { hasAudio: true, duration: 6, fps: 25 }, events, { sfxDuckWindows: [[1, 3]] }, () => {});
  assert.ok(r.applied && r.stem && fsSync.existsSync(r.stem));
  assert.ok(Math.abs(dur(r.stem) - 6) < 0.05, `WAV ${dur(r.stem)} s`);
  const placed = r.events.filter((e) => e.type !== 'tick');
  const peaks = await measureSfxPeaks(r.stem, placed, dir);
  const rep = syncReport(placed, peaks, 25);
  assert.ok(rep.onFrame);
  for (const row of rep.rows) assert.ok(Math.abs(row.errFrames) <= 0.5, `${row.t}: ${row.errMs} ms`);
  // o pop da fala (1,52 s) sai ~8 dB mais baixo que o de fora (4,8 s) — mesmo som
  const lvl = (t) => { const s = spawnSync(ffmpegPath, ['-hide_banner', '-ss', String(t - 0.05), '-t', '0.2', '-i', r.stem, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr; return Number(s.match(/max_volume: ([-\d.]+) dB/)[1]); };
  const diff = lvl(4.8) - lvl(1.52);
  assert.ok(diff > 6 && diff < 10, `abaixou ${diff.toFixed(1)} dB na fala`);
  const keep = await measurePreservation(input, r.output, r.stem, dir);
  assert.ok(keep.corr > 0.99, `original ${keep.corr}`);
});

test('pipeline: cortes de cena com som, relatório e o WAV dos efeitos para baixar', async () => {
  await ensureDirs();
  const id = `test_sounddesign_${Date.now()}`;
  const work = path.join(config.paths.work, id);
  await fs.mkdir(work, { recursive: true });
  const input = path.join(work, 'in.mp4');
  ff(['-f', 'lavfi', '-i', 'color=c=red:s=360x640:r=25:d=3', '-f', 'lavfi', '-i', 'color=c=blue:s=360x640:r=25:d=3', '-f', 'lavfi', '-i', 'testsrc2=s=360x640:r=25:d=4',
    '-f', 'lavfi', '-i', "aevalsrc='0.3*sin(2*PI*180*t)*(lt(mod(t,2.5),1.8))':s=44100:d=10",
    '-filter_complex', '[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]', '-map', '[v]', '-map', '3:a', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', input]);
  const report = await runPipeline({ id, inputPath: input, workDir: work, outputsDir: config.paths.outputs,
    options: { cutSilence: false, captions: false, colorLook: 'none', aspect: 'original', sfxSceneCuts: true, sfxMoments: [{ t: 1.017, type: 'pop' }, { t: 8.5, type: 'ding' }] } }, () => {});
  const d = report.sfx?.design;
  assert.ok(d, 'relatório do sound design');
  assert.equal(d.sceneCuts, 2, 'os dois cortes de cena ganharam som');
  assert.ok(d.onFrame && d.fps === 25);
  assert.ok(d.worstFrames != null && d.worstFrames <= 0.5, `pior ${d.worstFrames}`);
  assert.ok(d.rows.some((x) => x.why === 'corte de cena' && Math.abs(x.t - 3) < 0.05));
  assert.ok(d.original?.corr > 0.99, `original ${d.original?.corr}`);
  const wav = path.join(config.paths.outputs, report.output.sfxTrack);
  assert.ok(fsSync.existsSync(wav));
  assert.ok(Math.abs(dur(wav) - dur(path.join(config.paths.outputs, report.output.file))) < 0.1, 'WAV do tamanho do vídeo final');
});
