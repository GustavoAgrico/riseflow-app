// VSL montado no editor: o render (modo "render", o mesmo do botão Exportar do editor) recebe a
// câmera como quadros-chave do vídeo, o fundo na faixa "por baixo" e a moldura do card por cima
// com fade — confere pelos pixels do vídeo final, inclusive a troca de estilo (luxo).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';
import { runPipeline } from '../src/pipeline/index.js';
import { config } from '../src/config.js';
import { ensureDirs } from '../src/storage.js';
import { elementFile } from '../src/pipeline/elements.js';
import { vslEditorParts, VSL_CARD } from '../../shared/vslPlan.js';
import { cleanKeys } from '../../shared/transform.js';

config.transcribe.provider = 'mock';
const W = 360;
const H = 640;
const splits = [{ start: 2, end: 4.5 }];
const punches = [{ start: 5.5, end: 6.3, scale: 1.16 }];

/** Quadro do vídeo no tempo t, em RGB (W×H×3). */
function frameAt(file, t) {
  const r = spawnSync(ffmpegPath, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-'], { maxBuffer: 1 << 26 });
  assert.equal(r.status, 0, r.stderr?.toString());
  return r.stdout;
}
/** Cor média de um retângulo (frações do quadro). */
function avg(buf, x0, y0, x1, y1) {
  const s = [0, 0, 0];
  let n = 0;
  for (let y = Math.round(y0 * H); y < Math.round(y1 * H); y++) for (let x = Math.round(x0 * W); x < Math.round(x1 * W); x++) { const i = (y * W + x) * 3; s[0] += buf[i]; s[1] += buf[i + 1]; s[2] += buf[i + 2]; n++; }
  return s.map((v) => v / n);
}
/** Mesma conta, na imagem da moldura (escalada para W×H, sobre preto). */
function frameImgAvg(id, ...box) {
  const r = spawnSync(ffmpegPath, ['-v', 'error', '-f', 'lavfi', '-i', `color=black:s=${W}x${H}`, '-i', elementFile(id), '-filter_complex', `[1:v]scale=${W}:${H}[f];[0:v][f]overlay=0:0`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 26 });
  return avg(r.stdout, ...box);
}
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

async function renderVsl(theme, work, input, transcript) {
  const parts = vslEditorParts({ splits, punches, hook: { end: 1 }, theme, focus: { x: 0.5, y: 0.4 } });
  const id = `test_vsled_${theme}_${Date.now()}`;
  const dir = path.join(work, id);
  await fs.mkdir(dir, { recursive: true });
  // como o editor manda (web: userMedia com `element`; o servidor troca pelo arquivo — routes/jobs.js)
  const userMedia = parts.media.map((m) => ({ ...m, file: elementFile(m.element), px: 0.5, py: 0.5, blend: 'normal', offset: 0 }));
  await runPipeline({
    id, mode: 'render', inputPath: input, workDir: dir, outputsDir: config.paths.outputs, editedTranscript: transcript, sourceId: 'src',
    options: { cutSilence: false, captions: false, colorLook: 'none', broll: false, aspect: 'original', transformKeys: cleanKeys(parts.keys), userMedia, fxMoments: parts.fx },
  }, () => {});
  return path.join(config.paths.outputs, `${id}.mp4`);
}

test('VSL do editor: o vídeo exportado tem a tela dividida com moldura do estilo e o punch', async () => {
  await ensureDirs();
  const work = path.join(config.paths.work, `test_vsled_${Date.now()}`);
  await fs.mkdir(work, { recursive: true });
  const input = path.join(work, 'in.mp4');
  // vídeo "pessoa": quadro de teste colorido (alto contraste) com áudio
  const mk = spawnSync(ffmpegPath, ['-hide_banner', '-y', '-f', 'lavfi', '-i', `testsrc2=size=${W}x${H}:rate=24:duration=8`, '-f', 'lavfi', '-i', 'sine=frequency=300:duration=8',
    '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', input], { stdio: 'ignore' });
  assert.equal(mk.status, 0);
  const tr = await runPipeline({ id: `test_vsled_tr_${Date.now()}`, mode: 'transcribe', inputPath: input, workDir: path.join(work, 'tr'), outputsDir: config.paths.outputs, options: {} }, () => {});

  const out = await renderVsl('roxo', work, input, tr.transcript);
  const top = [0.1, 0.1, 0.9, 0.42]; // painel de cima (moldura opaca)
  const card = [VSL_CARD.x + 0.05, VSL_CARD.y + 0.05, VSL_CARD.x + VSL_CARD.w - 0.05, VSL_CARD.y + VSL_CARD.h - 0.05];
  // meio da tela dividida: em cima é a moldura roxa; no card, o vídeo
  const mid = frameAt(out, 3.3);
  const purple = frameImgAvg('vsl/frame', ...top);
  assert.ok(dist(avg(mid, ...top), purple) < 18, `painel roxo: ${avg(mid, ...top).map(Math.round)} × ${purple.map(Math.round)}`);
  const src = frameAt(input, 3.3);
  assert.ok(dist(avg(mid, ...card), purple) > 40, 'no card aparece o vídeo, não a moldura');
  // tela cheia (fora da divisão e do gancho): sem moldura, o vídeo ocupa tudo
  const full = frameAt(out, 7.2);
  assert.ok(dist(avg(full, ...top), purple) > 40, 'tela cheia: sem moldura');
  assert.ok(dist(avg(full, ...top), avg(frameAt(input, 7.2), ...top)) < 30, 'tela cheia: o vídeo (com o punch leve)');
  // gancho em preto e branco (efeito do editor)
  const hook = frameAt(out, 0.5);
  const [r, g, b] = avg(hook, 0.1, 0.1, 0.9, 0.9);
  assert.ok(Math.max(Math.abs(r - g), Math.abs(g - b)) < 12, `gancho sem cor: ${[r, g, b].map(Math.round)}`);
  assert.ok(src.length === mid.length);

  // estilo luxo: o mesmo VSL com a moldura preta e dourada
  const outL = await renderVsl('luxo', work, input, tr.transcript);
  const midL = frameAt(outL, 3.3);
  const black = frameImgAvg('vsl/frame-luxo', ...top);
  assert.ok(dist(avg(midL, ...top), black) < 18, `painel luxo: ${avg(midL, ...top).map(Math.round)} × ${black.map(Math.round)}`);
  assert.ok(dist(black, purple) > 25, 'os dois estilos são diferentes de verdade');

  await fs.rm(work, { recursive: true, force: true });
  await fs.rm(out, { force: true });
  await fs.rm(outL, { force: true });
});
