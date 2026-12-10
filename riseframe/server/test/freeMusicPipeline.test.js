// Automático com "música do acervo livre": a faixa entra por baixo da voz, com crédito no
// relatório; se o acervo não responder (limite/rede), entra a trilha gerada e o vídeo sai.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import { spawnSync } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';
import { runPipeline } from '../src/pipeline/index.js';
import { config } from '../src/config.js';
import { ensureDirs } from '../src/storage.js';
import { tmpDir } from '../testkit/tmp.js';

config.transcribe.provider = 'mock';
const tmp = tmpDir('rf-musica-pipe-');
const realFetch = globalThis.fetch;
let mode = 'ok';
let mp3;
before(() => {
  mp3 = path.join(tmp, 'faixa.mp3');
  const r = spawnSync(ffmpegPath, ['-v', 'error', '-y', '-f', 'lavfi', '-i', "aevalsrc='0.4*sin(2*PI*330*t)':s=44100:d=60", '-c:a', 'libmp3lame', '-b:a', '128k', mp3]);
  assert.equal(r.status, 0);
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    if (u.startsWith('https://api.openverse.org/')) {
      if (mode === 'limite') return new Response('{}', { status: 429 });
      return new Response(JSON.stringify({ results: [{ id: 'trackteste1', title: 'Calma Lo-fi', creator: 'Autora', url: 'https://prod-1.storage.jamendo.com/?trackid=1&format=mp32', license: 'by', license_version: '4.0', source: 'jamendo', duration: 60000, tags: [{ name: 'instrumental' }], foreign_landing_url: 'https://www.jamendo.com/track/1' }] }), { status: 200 });
    }
    if (u.startsWith('https://prod-1.storage.jamendo.com/')) return new Response(fsSync.readFileSync(mp3), { status: 200, headers: { 'content-type': 'audio/mpeg' } });
    return realFetch(url, opts);
  };
});
after(() => { globalThis.fetch = realFetch; });

const rms = (file, t0, t1) => {
  const r = spawnSync(ffmpegPath, ['-v', 'error', '-ss', String(t0), '-t', String(t1 - t0), '-i', file, '-map', '0:a', '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], { maxBuffer: 1 << 26 });
  let s = 0;
  for (let i = 0; i + 1 < r.stdout.length; i += 2) s += (r.stdout.readInt16LE(i) / 32768) ** 2;
  return Math.sqrt(s / Math.max(1, r.stdout.length / 2));
};

async function make(id) {
  await ensureDirs();
  const work = path.join(config.paths.work, id);
  await fs.mkdir(work, { recursive: true });
  const input = path.join(work, 'in.mp4');
  const mk = spawnSync(ffmpegPath, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=360x640:rate=24:duration=10', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=10',
    '-filter_complex', "[1:a]volume='if(lt(mod(t,2.6),2.0),0.6,0)':eval=frame[a]", '-map', '0:v', '-map', '[a]', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', input]);
  assert.equal(mk.status, 0);
  return { work, input };
}

test('automático: música do acervo livre por baixo da voz, com crédito', async () => {
  mode = 'ok';
  const id = `test_musica_${Date.now()}`;
  const { work, input } = await make(id);
  const report = await runPipeline({ id, inputPath: input, workDir: work, outputsDir: config.paths.outputs,
    options: { soundtrack: 'livre:lofi', cutSilence: false, captions: false, colorLook: 'none', aspect: 'original' } }, () => {});
  assert.equal(report.soundtrack?.source, 'acervo');
  assert.equal(report.soundtrack.title, 'Calma Lo-fi');
  assert.match(report.soundtrack.credit, /Calma Lo-fi.*Autora.*CC BY 4\.0/);
  const out = path.join(config.paths.outputs, `${id}.mp4`);
  assert.ok(rms(input, 2.1, 2.5) < 0.01 && rms(out, 2.1, 2.5) > 0.01, 'música aparece na pausa da fala');
  await fs.rm(work, { recursive: true, force: true });
  await fs.rm(out, { force: true });
});

test('automático: acervo fora do ar (limite) → entra a trilha gerada e o vídeo sai', async () => {
  mode = 'limite';
  const id = `test_musica_lim_${Date.now()}`;
  const { work, input } = await make(id);
  const report = await runPipeline({ id, inputPath: input, workDir: work, outputsDir: config.paths.outputs,
    options: { soundtrack: 'livre:energia', cutSilence: false, captions: false, colorLook: 'none', aspect: 'original' } }, () => {});
  assert.ok(report.soundtrack?.fallback, JSON.stringify(report.soundtrack));
  assert.match(report.soundtrack.error, /muitos pedidos/);
  assert.equal(report.soundtrack.style, 'pulso');
  const out = path.join(config.paths.outputs, `${id}.mp4`);
  assert.ok(rms(out, 2.1, 2.5) > 0.005, 'trilha gerada na pausa');
  await fs.rm(work, { recursive: true, force: true });
  await fs.rm(out, { force: true });
});
