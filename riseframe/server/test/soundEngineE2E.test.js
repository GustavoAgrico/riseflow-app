// Sound Design Engine (1.149) de ponta a ponta em vídeos de 30 s, 60 s e 5 min: análise (OpenCV +
// PySceneDetect quando o Python está instalado; senão FFmpeg), composição com sons importados da
// biblioteca da conta, edição de um clipe, render em 2 passos e conferência pelo áudio: o pico do
// efeito no instante do evento, voz intacta, loudness no alvo e vídeo copiado sem recodificar.
// Os "sons" aqui são SINAIS DE TESTE do FFmpeg (ruído, senoide) — só para exercitar o motor sem
// rede; o produto nunca sintetiza som, ele usa gravações reais dos acervos ou importadas.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';
import { tmpDir } from '../testkit/tmp.js';

process.env.DATA_DIR = tmpDir('rf-sound-e2e-');
const E = await import('../src/sound/engine.js');
const { ingestRecord } = await import('../src/sound/providers/ingested.js');
const { renderSoundDesign } = await import('../src/sound/render.js');
const { workerLibs } = await import('../src/sound/analyze.js');
const store = await import('../src/sound/store.js');
const { soundJobs } = await import('../src/sound/jobs.js');
const { probeSummary } = await import('../src/pipeline/ffmpeg.js');
const { DENSITY } = await import('../../shared/soundPlan.js');

const dir = tmpDir('rf-sound-e2e-fx-');
const U = 'conta-e2e';
const ff = (args) => {
  const r = spawnSync(ffmpegPath, ['-hide_banner', '-v', 'error', '-y', ...args], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
};
const f = (n) => path.join(dir, n);
/** PCM mono 8 kHz de um arquivo (float32). */
function pcm(file, sr = 8000) {
  const r = spawnSync(ffmpegPath, ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(sr), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  const b = r.stdout;
  return new Float32Array(b.buffer, b.byteOffset, Math.floor(b.length / 4));
}
const rms = (x, a, b) => { let s = 0; for (let i = a; i < b; i += 1) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, b - a)); };
function corr(a, b) {
  const n = Math.min(a.length, b.length);
  let ab = 0; let aa = 0; let bb = 0;
  for (let i = 0; i < n; i += 1) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
  return ab / Math.sqrt(aa * bb || 1);
}
/** Instante (s) do maior pico de energia (janela de 20 ms) dentro de [t0, t1]. */
function peakTime(x, t0, t1, sr = 8000) {
  const w = Math.round(sr * 0.02);
  let best = -1; let at = t0;
  for (let i = Math.round(t0 * sr); i + w < Math.min(x.length, t1 * sr); i += Math.round(w / 2)) {
    const e = rms(x, i, i + w);
    if (e > best) { best = e; at = (i + w / 2) / sr; }
  }
  return at;
}

/** Vídeo com cortes a cada `every` s e "fala" (ruído modulado) nos segmentos. */
function makeVideo(name, dur, every, segs) {
  const n = Math.ceil(dur / every);
  const parts = [];
  for (let i = 0; i < n; i += 1) parts.push(`[${i % 2}:v]trim=${i * every}:${(i + 1) * every},setpts=PTS-STARTPTS[p${i}]`);
  const voice = segs.map((s) => `between(t,${s.start},${s.end})`).join('+');
  ff([
    '-f', 'lavfi', '-i', `testsrc2=s=320x180:r=15:d=${dur}`, '-f', 'lavfi', '-i', `smptebars=s=320x180:r=15:d=${dur}`,
    '-f', 'lavfi', '-i', `anoisesrc=c=pink:a=0.25:d=${dur}:r=48000:seed=7`,
    '-filter_complex', `${parts.join(';')};${parts.map((_, i) => `[p${i}]`).join('')}concat=n=${n}:v=1[v];[2:a]volume='(${voice})*(0.6+0.4*sin(2*PI*4*t))':eval=frame,lowpass=f=3400,highpass=f=120[a]`,
    '-map', '[v]', '-map', '[a]', '-t', String(dur), '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-b:a', '128k', f(name),
  ]);
  return f(name);
}
const speechSegs = (dur) => {
  const out = [];
  for (let t = 0.5; t + 2.5 < dur; t += 4) out.push({ start: +t.toFixed(2), end: +(t + 2.5).toFixed(2), text: 'fala de teste', words: [{ word: 'fala', start: t, end: t + 2.5 }] });
  return out;
};

const VIDEOS = {};
before(async () => {
  // sinais de teste no lugar dos arquivos que a pessoa importaria do Mixkit. Ruído com semente fixa e pico
  // nítido: com ruído sorteado e subida lenta, o ponto mais alto mudava ±80 ms por acaso e o teste falhava.
  ff(['-f', 'lavfi', '-i', 'anoisesrc=c=pink:a=0.5:d=1.2:r=48000:seed=7', '-af', "asetnsamples=n=240,volume='exp(-9*abs(t-0.7))':eval=frame,highpass=f=600", f('whoosh.wav')]);
  ff(['-f', 'lavfi', '-i', 'sine=f=70:d=1.4:r=48000', '-af', "volume='exp(-4*t)':eval=frame,volume=1.6", f('impact.wav')]);
  ff(['-f', 'lavfi', '-i', 'sine=f=880:d=2:r=48000', '-af', "volume='exp(-2.5*t)':eval=frame", f('logo.wav')]);
  ff(['-f', 'lavfi', '-i', 'anoisesrc=c=brown:a=0.2:d=8:r=48000:seed=7', f('amb.wav')]);
  ff(['-f', 'lavfi', '-i', 'sine=f=55:d=24:r=48000', '-f', 'lavfi', '-i', 'sine=f=220:d=24:r=48000', '-filter_complex', "[0:a]volume='exp(-12*mod(t,0.5))':eval=frame[k];[1:a]volume=0.15[p];[k][p]amix=inputs=2:normalize=0", f('music.wav')]);
  const imp = (file, kind, category, title) => E.ingestAsset(U, { ...ingestRecord({ provider: 'mixkit', sourceUrl: `https://mixkit.co/free-sound-effects/${category}-${kind}/`, title, kind, confirmed: true }), category }, f(file));
  for (const [file, kind, cat, title] of [['whoosh.wav', 'sfx', 'transition', 'Fast whoosh'], ['whoosh.wav', 'sfx', 'whoosh', 'Air whoosh'], ['impact.wav', 'sfx', 'impact', 'Deep impact'], ['logo.wav', 'sfx', 'logo', 'Logo chime'], ['amb.wav', 'ambience', 'ambience', 'Room tone'], ['music.wav', 'music', 'music', 'Corporate pulse']]) await imp(file, kind, cat, title);
  VIDEOS[30] = { file: makeVideo('v30.mp4', 30, 10, speechSegs(30)), segs: speechSegs(30) };
  VIDEOS[60] = { file: makeVideo('v60.mp4', 60, 12, speechSegs(60)), segs: speechSegs(60) };
  VIDEOS[300] = { file: makeVideo('v300.mp4', 300, 20, speechSegs(300)), segs: speechSegs(300) };
});
after(() => soundJobs.stop());

async function analyzeAndCompose(dur, projectId, extra = {}) {
  const v = VIDEOS[dur];
  const an = await E.runAnalyze({ ownerId: U, projectId, input: { file: v.file, segments: v.segs, editor: [{ t: 2, type: 'text_in', dur: 2 }, { t: dur - 1.5, type: 'logo' }] } }, { progress: () => {} });
  const comp = await E.runCompose({ ownerId: U, projectId, input: { analysisId: an.analysisId, mode: 'commercial', providers: ['mixkit'], ...extra } }, { progress: () => {} });
  const proj = await store.loadProject(U, projectId);
  return { an, comp, proj, analysis: proj.analyses[an.analysisId] };
}
async function render(dur, proj, out) {
  const lib = await store.loadLibrary(U);
  return renderSoundDesign({
    source: VIDEOS[dur].file, clips: proj.timeline.clips.map((c) => ({ ...c, file: lib.assets[c.assetId].file })),
    tracks: proj.timeline.tracks, duration: dur, outDir: out, mix: proj.mixProfile || {},
  });
}

test('30 s: cortes achados, efeitos no quadro do evento, clipe editável, render com voz intacta e −14 LUFS', async (t) => {
  const py = await workerLibs();
  const { analysis, comp, proj } = await analyzeAndCompose(30, 'e2e-30s');
  assert.equal(analysis.engine.sampler, py.libs?.opencv ? 'python' : 'ffmpeg');
  const cuts = analysis.events.filter((e) => ['cut', 'transition'].includes(e.type)).map((e) => e.t);
  for (const t of [10, 20]) assert.ok(cuts.some((c) => Math.abs(c - t) <= 0.1), `corte em ${t}s (achou ${cuts})`);
  assert.ok(analysis.events.some((e) => e.type === 'speech'));
  assert.ok(comp.clips > 0);
  const tl = proj.timeline;
  const sfx = tl.clips.filter((c) => c.sync);
  assert.ok(sfx.length >= 3, `${sfx.length} efeitos`);
  for (const c of sfx) assert.ok(Math.abs(c.sync.lands - c.sync.eventT) <= 0.002, `${c.category} em ${c.sync.eventT}`);
  assert.ok(tl.clips.every((c) => c.mediaId && c.id), 'cada clipe vira camada do editor (mídia própria)');
  assert.ok(tl.clips.some((c) => c.track === 'music'));
  assert.ok(tl.tracks.some((t) => t.key === 'voice'));
  // editar um clipe (mover e baixar) e conflito de versão
  const c0 = sfx[0];
  await E.patchTimeline(U, 'e2e-30s', { version: tl.version, ops: [{ op: 'update', id: c0.id, gainDb: c0.gainDb - 3, fadeOut: 0.05 }] });
  await assert.rejects(E.patchTimeline(U, 'e2e-30s', { version: tl.version, ops: [] }), (e) => e.status === 409);
  const edited = (await store.loadProject(U, 'e2e-30s')).timeline;
  assert.equal(edited.clips.find((c) => c.id === c0.id).gainDb, +(c0.gainDb - 3).toFixed(3));
  assert.equal(edited.version, tl.version + 1);
  // render
  const outDir = path.join(dir, 'r30');
  const r = await render(30, { ...proj, timeline: edited }, outDir);
  assert.ok(Math.abs(r.lufs.after - -14) <= 1.5, `loudness ${r.lufs.after}`);
  assert.ok(r.lufs.truePeak <= -0.5, `true peak ${r.lufs.truePeak}`);
  for (const k of ['voice', 'music']) assert.ok(fs.statSync(r.stems[k]).size > 1000, `stem ${k}`);
  const src = await probeSummary(VIDEOS[30].file);
  const fin = await probeSummary(r.video);
  assert.ok(Math.abs(fin.duration - src.duration) <= 0.15, `duração ${fin.duration} vs ${src.duration}`);
  // voz intacta: a trilha de voz é o áudio original
  const vo = pcm(VIDEOS[30].file);
  const vs = pcm(r.stems.voice);
  assert.ok(corr(vo, vs) > 0.98, `voz preservada (correlação ${corr(vo, vs).toFixed(3)})`);
  // sincronia no arquivo: o pico do primeiro efeito cai no instante do evento (±30 ms)
  const tr = edited.clips.find((c) => c.sync && c.track !== 'music');
  const stem = pcm(r.stems[tr.track]);
  const pk = peakTime(stem, tr.sync.eventT - 0.5, tr.sync.eventT + 0.5);
  assert.ok(Math.abs(pk - tr.sync.eventT) <= 0.03, `${tr.category}: pico em ${pk.toFixed(3)} s, evento em ${tr.sync.eventT} s`);
  t.diagnostic(`motor ${analysis.engine.sampler}; ${sfx.length} efeitos; ${r.lufs.before} → ${r.lufs.after} LUFS, true peak ${r.lufs.truePeak} dBTP; voz r=${corr(vo, vs).toFixed(4)}; pico ${tr.category} ${((pk - tr.sync.eventT) * 1000).toFixed(0)} ms do evento`);
});

test('60 s: densidade sutil corta efeitos e regerar uma trilha mexe só nela', async () => {
  const { proj } = await analyzeAndCompose(60, 'e2e-60s', { density: 'sutil' });
  const tl = proj.timeline;
  const fx = tl.clips.filter((c) => c.sync);
  assert.ok(fx.length <= Math.round(DENSITY.sutil.perMin) + 2, `${fx.length} efeitos em 60 s no sutil`);
  const music0 = tl.clips.filter((c) => c.track === 'music').map((c) => c.id);
  const an = Object.keys(proj.analyses)[0];
  await E.runCompose({ ownerId: U, projectId: 'e2e-60s', input: { analysisId: an, mode: 'commercial', providers: ['mixkit'], density: 'intenso', tracks: ['whoosh', 'impact'] } }, { progress: () => {} });
  const tl2 = (await store.loadProject(U, 'e2e-60s')).timeline;
  assert.deepEqual(tl2.clips.filter((c) => c.track === 'music').map((c) => c.id), music0, 'a música ficou como estava');
  assert.ok(tl2.version > tl.version);
});

test('5 min: análise inteira, música cobre o vídeo sem buraco, render no tempo certo', async (t) => {
  const t0 = Date.now();
  const { analysis, proj } = await analyzeAndCompose(300, 'e2e-5min');
  const cuts = analysis.events.filter((e) => ['cut', 'transition'].includes(e.type));
  assert.ok(cuts.length >= 13, `${cuts.length} cortes em 5 min (esperado 14)`);
  const fx = proj.timeline.clips.filter((c) => c.sync);
  assert.ok(fx.length <= Math.round((DENSITY.normal.perMin * 300) / 60) + 2, `${fx.length} efeitos (teto por minuto)`);
  const mus = proj.timeline.clips.filter((c) => c.track === 'music').sort((a, b) => a.start - b.start);
  assert.ok(mus.length >= 10, 'faixa de 24 s repete para cobrir 5 min');
  assert.equal(mus[0].start, 0);
  for (let i = 1; i < mus.length; i += 1) assert.ok(mus[i].start <= mus[i - 1].start + mus[i - 1].duration + 1e-3, `sem buraco antes de ${mus[i].start}s`);
  assert.ok(Math.abs(mus.at(-1).start + mus.at(-1).duration - 300) <= 0.05);
  const r = await render(300, proj, path.join(dir, 'r300'));
  const fin = await probeSummary(r.video);
  assert.ok(Math.abs(fin.duration - 300) <= 0.2, `duração final ${fin.duration}`);
  assert.ok(Math.abs(r.lufs.after - -14) <= 1.5);
  // um efeito no fim do vídeo continua no lugar (sem deriva acumulada)
  const last = fx.at(-1);
  const stem = pcm(r.stems[last.track]);
  const pk = peakTime(stem, last.sync.eventT - 0.5, last.sync.eventT + 0.5);
  assert.ok(Math.abs(pk - last.sync.eventT) <= 0.03, `pico em ${pk.toFixed(3)} s, evento em ${last.sync.eventT} s`);
  t.diagnostic(`5 min: ${cuts.length} cortes, ${fx.length} efeitos, ${mus.length} trechos de música, ${r.lufs.after} LUFS / ${r.lufs.truePeak} dBTP, último efeito ${((pk - last.sync.eventT) * 1000).toFixed(0)} ms do evento, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  assert.ok(Date.now() - t0 < 240_000, 'cabe no tempo de um job');
});
