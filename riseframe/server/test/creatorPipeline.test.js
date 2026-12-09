// Edição automática com o estilo Criador + trilha original: o pipeline aplica o zoom no rosto
// (quadros-chave), o desfoque de movimento e põe a trilha por baixo da voz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';
import { runPipeline } from '../src/pipeline/index.js';
import { config } from '../src/config.js';
import { ensureDirs } from '../src/storage.js';

config.transcribe.provider = 'mock';

const rms = (file, t0, t1) => {
  const r = spawnSync(ffmpegPath, ['-v', 'error', '-ss', String(t0), '-t', String(t1 - t0), '-i', file, '-map', '0:a', '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], { maxBuffer: 1 << 26 });
  const b = r.stdout;
  let s = 0;
  for (let i = 0; i + 1 < b.length; i += 2) s += (b.readInt16LE(i) / 32768) ** 2;
  return Math.sqrt(s / Math.max(1, b.length / 2));
};

test('automático: estilo Criador com trilha "Tech" — câmera, efeitos e música por baixo da voz', async () => {
  await ensureDirs();
  const id = `test_cri_${Date.now()}`;
  const work = path.join(config.paths.work, id);
  await fs.mkdir(work, { recursive: true });
  const input = path.join(work, 'in.mp4');
  // fala com pausas (2 s de som, 0,6 s de silêncio)
  const mk = spawnSync(ffmpegPath, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=360x640:rate=24:duration=16', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=16',
    '-filter_complex', "[1:a]volume='if(lt(mod(t,2.6),2.0),0.6,0)':eval=frame[a]", '-map', '0:v', '-map', '[a]', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', input]);
  assert.equal(mk.status, 0);
  const report = await runPipeline({ id, inputPath: input, workDir: work, outputsDir: config.paths.outputs,
    options: { kinetic: true, kineticTheme: 'criador', kineticAmount: 'muitos', soundtrack: 'tech', cutSilence: false, captions: false, colorLook: 'none', aspect: 'original' } }, () => {});
  assert.ok(report.kinetic?.scenes > 0, JSON.stringify(report.kinetic));
  assert.equal(report.soundtrack?.style, 'tech');
  const out = path.join(config.paths.outputs, `${id}.mp4`);
  // música nas pausas da fala (antes só silêncio): 2,1–2,5 s é pausa no original
  const pauseOrig = rms(input, 2.1, 2.5);
  const pauseOut = rms(out, 2.1, 2.5);
  assert.ok(pauseOrig < 0.01 && pauseOut > 0.01, `pausa: ${pauseOrig.toFixed(4)} → ${pauseOut.toFixed(4)}`);
  // a voz continua na frente (a trilha abaixa sob a fala)
  assert.ok(rms(out, 0.5, 1.8) > pauseOut, 'voz mais alta que a trilha');
  await fs.rm(work, { recursive: true, force: true });
  await fs.rm(out, { force: true });
});
