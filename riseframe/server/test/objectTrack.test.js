// Seguir um objeto (v1.157): o rastreio, os quadros-chave e a conta vídeo original ↔ quadro final.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { tmpDir } from '../testkit/tmp.js';
import { followKeys, frameToVideo, smoothTrack, trackFrames, videoToFrame } from '../../shared/objectTrack.js';
import { cleanLayerKf, kfValue } from '../../shared/layerKeys.js';

const DIR = tmpDir('obj-track-');
process.env.DATA_DIR = DIR;
const { trackObject } = await import('../src/pipeline/trackObject.js');
const { ffmpegPath } = await import('../src/pipeline/ffmpeg.js');

const W = 160; const H = 280;
const rnd = (() => { let s = 9; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
const wall = Uint8Array.from({ length: W * H }, () => 90 + rnd() * 50);
const face = Array.from({ length: 25 }, () => (rnd() > 0.5 ? 235 : 15)); // 5×5 blocos
/** Quadro com o objeto centrado em (x, y) px, tamanho k. */
const frame = (x, y, k = 1, on = true) => {
  const f = Uint8Array.from(wall);
  const r = 18 * k;
  if (on) for (let Y = Math.ceil(y - r); Y < y + r; Y++) for (let X = Math.ceil(x - r); X < x + r; X++) if (X >= 0 && Y >= 0 && X < W && Y < H) f[Y * W + X] = face[Math.min(4, Math.floor(((Y - y + r) / (2 * r)) * 5)) * 5 + Math.min(4, Math.floor(((X - x + r) / (2 * r)) * 5))];
  return f;
};
const err = (t, x, y) => Math.hypot(t.x * W - x, t.y * H - y);

test('acompanha quem anda e cresce, some e volta, e o corte de cena para outro tamanho', () => {
  const at = (i) => (i < 20 ? [50 + i * 2.5, 80 + 20 * Math.sin(i / 4), 1 + i * 0.01] : i < 25 ? null : i < 35 ? [100, 90, 1.2] : [45, 210, 0.7]);
  const fr = Array.from({ length: 45 }, (_, i) => { const p = at(i); return p ? frame(...p) : frame(0, 0, 1, false); });
  const t = trackFrames(fr, W, H, { x: 50 / W, y: 80 / H, size: 0.22 });
  assert.equal(t.length, 45);
  for (const i of [5, 12, 19, 30, 40, 44]) { const p = at(i); assert.ok(err(t[i], p[0], p[1]) < 4, `quadro ${i}: erro ${err(t[i], p[0], p[1]).toFixed(1)}`); }
  assert.ok(t.slice(20, 25).every((p) => !p.ok), 'sumiu: diz que não achou');
  assert.ok(Math.abs(t[44].k - 0.7) < 0.2);
  assert.equal(trackFrames([new Uint8Array(W * H).fill(100)], W, H, { x: 0.5, y: 0.5 }), null, 'parede lisa: não há o que seguir');
});

test('vira poucos quadros-chave, guarda a distância e pula junto no corte', () => {
  const pts = Array.from({ length: 90 }, (_, i) => ({ t: i / 15, x: i < 45 ? 0.3 + i * 0.004 : 0.8, y: 0.4 }));
  const pos = followKeys(pts, { at: 1, from: [0.5, 0.2] });
  assert.ok(pos.length <= 6, `${pos.length} quadros`);
  assert.ok(Math.abs(kfValue(pos, 1)[0] - 0.5) < 0.004 && Math.abs(kfValue(pos, 1)[1] - 0.2) < 0.001, 'onde a pessoa pôs');
  assert.ok(Math.abs(kfValue(pos, 2)[0] - 0.56) < 0.006);
  assert.ok(Math.abs(kfValue(pos, 2.97)[0] - kfValue(pos, 2.94)[0]) < 0.01, 'não desliza no meio do corte');
  assert.ok(Math.abs(kfValue(pos, 3.05)[0] - (0.5 + 0.8 - 0.36)) < 0.006);
  assert.equal(cleanLayerKf({ pos }).pos.length, pos.length, 'passa na conferência do servidor');
  const noisy = Array.from({ length: 300 }, (_, i) => ({ t: i / 15, x: 0.5 + 0.1 * Math.sin(i / 3), y: 0.5 }));
  assert.ok(followKeys(noisy, { max: 30 }).length <= 30);
  assert.equal(followKeys([]), null);
  const s = smoothTrack([{ x: 0.1, y: 0 }, { x: 0.1, y: 0 }, { x: 0.8, y: 0 }, { x: 0.8, y: 0 }]);
  assert.ok(s[1].x < 0.11 && s[2].x > 0.79, 'suavizar não mistura os dois lados do corte');
});

test('do vídeo para o quadro final e de volta: recorte, zoom, giro e deslocamento', () => {
  const geo = { x: -0.6, y: 0, w: 2.2, h: 1 };
  const K = { scale: 1.3, x: 0.1, y: -0.05, rot: 12 };
  const m = { scale: 1.2, ox: 30, oy: 60 };
  const p = { x: 0.42, y: 0.35 };
  const q = videoToFrame(p, geo, K, m, 9 / 16);
  const b = frameToVideo(q, geo, K, m, 9 / 16);
  assert.ok(Math.abs(b.x - p.x) < 1e-9 && Math.abs(b.y - p.y) < 1e-9);
  assert.deepEqual(videoToFrame(p, { x: 0, y: 0, w: 1, h: 1 }, { scale: 1, x: 0, y: 0, rot: 0 }, { scale: 1, ox: 50, oy: 50 }, 1), p);
  assert.ok(Math.abs(videoToFrame({ x: 0.75, y: 0.5 }, { x: 0, y: 0, w: 1, h: 1 }, { scale: 2, x: 0, y: 0, rot: 0 }, { scale: 1, ox: 50, oy: 50 }, 1).x - 1) < 1e-9);
});

test('no arquivo de verdade: para a frente e para trás do clique, no tempo do vídeo', async () => {
  const v = path.join(DIR, 'v.mp4');
  execFileSync(ffmpegPath, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'nullsrc=s=360x640:d=4:r=30,geq=lum=\'128+40*sin(X/9)*cos(Y/13)\':cb=128:cr=128', '-f', 'lavfi', '-i', 'testsrc=s=80x80:d=4:r=30', '-filter_complex', "[0][1]overlay=x='40+50*t':y='200+30*t'", '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', v]);
  const r = await trackObject(v, { t: 2, x: (140 + 40) / 360, y: (260 + 40) / 640, size: 0.2, start: 0.5, end: 3.5 });
  assert.ok(r.found > 0.9);
  assert.ok(Math.abs(r.track[0].t - 0.5) < 0.01 && r.track[r.track.length - 1].t > 3.3);
  for (const p of r.track.filter((_, i) => i % 9 === 0)) assert.ok(Math.hypot(p.x * 360 - (80 + 50 * p.t), p.y * 640 - (240 + 30 * p.t)) < 8, `${p.t}s: ${(p.x * 360).toFixed(0)},${(p.y * 640).toFixed(0)}`);
  await assert.rejects(trackObject(path.join(DIR, 'nada.mp4'), { t: 0, x: 0.5, y: 0.5, start: 0, end: 1 }));
});
