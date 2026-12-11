// Ferramentas de clipe do CapCut: máscara (6 formas), velocidade do clipe, inverter e estabilizar.
// Conferido pelos pixels/áudio do render.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { MASK_SHAPES, cleanMask, maskValue, maskGrid, cleanSpeed, sourceSpan, sourceTimeAt, atempoChain } from '../../shared/layerMask.js';
import { applyUserMedia, visualLayerParts } from '../src/pipeline/overlay.js';
import { reverseVideo, stabilizeVideo, stabilizeVf, REVERSE_MAX_SEC } from '../src/pipeline/clipOps.js';
import { ffmpegPath, probeSummary } from '../src/pipeline/ffmpeg.js';

const ff = (args) => {
  const r = spawnSync(ffmpegPath, ['-v', 'error', '-y', ...args]);
  assert.equal(r.status, 0, r.stderr?.toString().slice(0, 600));
};
// cor (RGB) de um pixel num instante
function pixel(file, t, x, y) {
  const r = spawnSync(ffmpegPath, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `crop=4:4:${x}:${y}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  const b = r.stdout;
  return [b[0], b[1], b[2]];
}
const near = (c, want, tol = 60) => c.every((v, i) => Math.abs(v - want[i]) <= tol);

test('máscaras: limpeza, dentro/fora de cada forma, suavização e inverter', () => {
  assert.equal(cleanMask({ shape: 'none' }), null);
  assert.equal(cleanMask({ shape: 'triangulo' }), null);
  for (const shape of Object.keys(MASK_SHAPES).filter((s) => s !== 'none' && s !== 'linear')) {
    const m = cleanMask({ shape, feather: 0 });
    assert.ok(maskValue(m, 0.5, 0.5) > 0.99, `${shape}: centro aparece`);
    assert.ok(maskValue(m, 0.02, 0.02) < 0.01, `${shape}: canto some`);
    assert.ok(maskValue({ ...m, invert: true }, 0.02, 0.02) > 0.99, `${shape}: invertida mostra o canto`);
  }
  const lin = cleanMask({ shape: 'linear', feather: 0 });
  assert.ok(maskValue(lin, 0.5, 0.2) > 0.99 && maskValue(lin, 0.5, 0.8) < 0.01, 'linear: acima aparece, abaixo some');
  // borda suave: valores intermediários perto da borda
  const soft = maskGrid(cleanMask({ shape: 'circulo', feather: 0.4 }), 64, 64);
  assert.ok([...soft].some((v) => v > 30 && v < 220));
  // círculo redondo numa camada larga (16:9): a mesma distância em pixels nos dois eixos
  const c = cleanMask({ shape: 'circulo', w: 0.3, h: 0.5, feather: 0 }); // 0,3×(16/9) ≈ 0,53 da altura
  assert.ok(maskValue(c, 0.5 + 0.24 / (16 / 9), 0.5, 16 / 9) > 0.5 && maskValue(c, 0.5, 0.74, 16 / 9) > 0.5);
});

test('velocidade: limites, trecho do arquivo, tempo na prévia e cadeia de atempo', () => {
  assert.equal(cleanSpeed(10), 4);
  assert.equal(cleanSpeed(0.1), 0.25);
  assert.equal(cleanSpeed('x'), 1);
  assert.equal(sourceSpan(5, 2), 10);
  assert.equal(sourceTimeAt({ start: 2, offset: 1, speed: 2 }, 3), 3);
  assert.equal(atempoChain(1), '');
  assert.equal(atempoChain(4), 'atempo=2,atempo=2');
  assert.equal(atempoChain(0.25), 'atempo=0.5,atempo=0.5');
  assert.equal(atempoChain(1.5), 'atempo=1.5');
  const parts = visualLayerParts([{ _inIdx: 1, kind: 'video', speed: 2, start: 0, end: 2, d: 2, mode: 'cover' }], { W: 64, H: 64, fps: 25, dur: 2 }).join(';');
  assert.match(parts, /trim=duration=4\.000,setpts=\(PTS-STARTPTS\)\/2,/);
});

test('render: máscara em círculo mostra a camada no centro e o vídeo principal nos cantos', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mask-'));
  try {
    const base = path.join(dir, 'base.mp4');
    const layer = path.join(dir, 'layer.mp4');
    ff(['-f', 'lavfi', '-i', 'color=c=blue:s=320x240:d=2:r=25', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', base]);
    ff(['-f', 'lavfi', '-i', 'color=c=red:s=320x240:d=2:r=25', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', layer]);
    const meta = await probeSummary(base);
    const r = await applyUserMedia(base, dir, meta, { userMedia: [{ file: layer, kind: 'video', start: 0, duration: 2, mode: 'cover', mask: { shape: 'circulo', w: 0.5, h: 0.5, feather: 0 }, muted: true }] });
    assert.ok(r.applied);
    assert.ok(near(pixel(r.output, 1, 158, 118), [255, 0, 0]), `centro vermelho: ${pixel(r.output, 1, 158, 118)}`);
    assert.ok(near(pixel(r.output, 1, 4, 4), [0, 0, 255]), `canto azul: ${pixel(r.output, 1, 4, 4)}`);
    // invertida: o contrário
    const r2 = await applyUserMedia(base, path.join(dir), meta, { userMedia: [{ file: layer, kind: 'video', start: 0, duration: 2, mode: 'cover', mask: { shape: 'estrela', w: 0.6, h: 0.8, feather: 0, invert: true }, muted: true }] });
    assert.ok(near(pixel(r2.output, 1, 158, 118), [0, 0, 255]), 'estrela invertida: centro mostra o principal');
    assert.ok(near(pixel(r2.output, 1, 4, 4), [255, 0, 0]), 'estrela invertida: canto mostra a camada');
    // camada pequena (PiP) com máscara: mesmo tamanho dos dois lados, sem travar o FFmpeg
    const r3 = await applyUserMedia(base, dir, meta, { userMedia: [{ file: layer, kind: 'video', start: 0, duration: 2, mode: 'pip', scale: 0.5, cx: 0.5, cy: 0.5, mask: { shape: 'circulo', w: 0.8, h: 0.8, feather: 0 }, muted: true }] });
    assert.ok(r3.applied);
    assert.ok(near(pixel(r3.output, 1, 158, 118), [255, 0, 0]), `pip: centro vermelho ${pixel(r3.output, 1, 158, 118)}`);
    assert.ok(near(pixel(r3.output, 1, 4, 4), [0, 0, 255]), 'pip: canto do vídeo principal');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('render: clipe a 2× mostra no segundo 1 o que o arquivo tem no segundo 2', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'speed-'));
  try {
    const base = path.join(dir, 'base.mp4');
    const layer = path.join(dir, 'layer.mp4');
    ff(['-f', 'lavfi', '-i', 'color=c=black:s=160x120:d=3:r=25', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', base]);
    // 0–1,5 s vermelho, 1,5–4 s verde
    ff(['-f', 'lavfi', '-i', 'color=c=red:s=160x120:d=1.5:r=25', '-f', 'lavfi', '-i', 'color=c=green:s=160x120:d=2.5:r=25',
      '-filter_complex', '[0:v][1:v]concat=n=2:v=1[v]', '-map', '[v]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', layer]);
    const meta = await probeSummary(base);
    const mk = (speed) => applyUserMedia(base, dir, meta, { userMedia: [{ file: layer, kind: 'video', start: 0, duration: 1.8, mode: 'cover', speed, muted: true }] });
    const normal = await mk(1);
    assert.ok(near(pixel(normal.output, 1.0, 80, 60), [255, 0, 0]), 'a 1×, no segundo 1 ainda é vermelho');
    const fast = await mk(2);
    assert.ok(near(pixel(fast.output, 1.0, 80, 60), [0, 128, 0], 70), `a 2×, no segundo 1 já é verde: ${pixel(fast.output, 1.0, 80, 60)}`);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('inverter: o primeiro quadro da cópia é o último do original; limite de duração', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rev-'));
  try {
    const src = path.join(dir, 'src.mp4');
    ff(['-f', 'lavfi', '-i', 'color=c=red:s=160x120:d=1:r=25', '-f', 'lavfi', '-i', 'color=c=green:s=160x120:d=1:r=25',
      '-filter_complex', '[0:v][1:v]concat=n=2:v=1[v]', '-map', '[v]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', src]);
    const out = path.join(dir, 'rev.mp4');
    await reverseVideo(src, out);
    assert.ok(near(pixel(out, 0.1, 80, 60), [0, 128, 0], 70), 'começa verde');
    assert.ok(near(pixel(out, 1.8, 80, 60), [255, 0, 0]), 'termina vermelho');
    assert.ok(REVERSE_MAX_SEC >= 30);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('estabilizar: tira a tremida de um vídeo tremido (mesma duração e tamanho)', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'stab-'));
  try {
    const src = path.join(dir, 'shaky.mp4');
    // padrão de teste tremendo de um lado para o outro (crop que pula)
    ff(['-f', 'lavfi', '-i', 'testsrc2=s=400x300:d=3:r=25', '-vf', "crop=320:240:x='40+30*sin(t*25)':y='30+20*cos(t*19)'", '-c:v', 'libx264', '-pix_fmt', 'yuv420p', src]);
    const out = path.join(dir, 'stab.mp4');
    await stabilizeVideo(src, out, { level: 'forte', work: dir });
    const a = await probeSummary(src);
    const b = await probeSummary(out);
    assert.equal(b.width, a.width);
    assert.equal(b.height, a.height);
    assert.ok(Math.abs(b.duration - a.duration) < 0.2);
    // movimento entre quadros seguidos: menor depois de estabilizar
    const motion = (file) => {
      const r = spawnSync(ffmpegPath, ['-v', 'error', '-i', file, '-vf', 'scale=80:60,format=gray', '-f', 'rawvideo', '-']);
      const px = 80 * 60;
      const n = Math.floor(r.stdout.length / px);
      let s = 0;
      for (let f = 1; f < n; f++) for (let i = 0; i < px; i += 7) s += Math.abs(r.stdout[f * px + i] - r.stdout[(f - 1) * px + i]);
      return s / (n - 1);
    };
    const before = motion(src);
    const after = motion(out);
    assert.ok(after < before * 0.75, `tremida: ${before.toFixed(0)} → ${after.toFixed(0)}`);
    assert.match(stabilizeVf("C:\\x\\a'b.trf"), /input='C\\:\/x\/a\\'b\.trf'/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
