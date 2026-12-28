// Thread do photoDepth.js: `depth` = mapa de profundidade de cada foto; `clip` = quadros da câmera andando.
import fs from 'node:fs';
import os from 'node:os';
import { parentPort, workerData } from 'node:worker_threads';
import { drawPhoto, softDepth } from '../../../shared/photoMove.js';

const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];

/** Foto RGBA no tamanho do modelo → { w, h, data: 0–255, maior = mais perto }. */
async function depth({ model, pics }) {
  const ort = await import('onnxruntime-web');
  ort.env.logLevel = 'error';
  ort.env.wasm.numThreads = Math.max(1, Math.min(4, os.cpus().length - 1));
  const net = await ort.InferenceSession.create(fs.readFileSync(model));
  for (let k = 0; k < pics.length; k++) {
    const { w, h, rgba } = pics[k];
    const n = w * h;
    const a = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) a[c * n + i] = (rgba[i * 4 + c] / 255 - MEAN[c]) / STD[c];
    const o = (await net.run({ [net.inputNames[0]]: new ort.Tensor('float32', a, [1, 3, h, w]) }))[net.outputNames[0]];
    let lo = Infinity; let hi = -Infinity;
    for (const v of o.data) { if (v < lo) lo = v; if (v > hi) hi = v; }
    const [oh, ow] = o.dims.slice(-2);
    parentPort.postMessage({ k, w: Number(ow), h: Number(oh), data: Uint8Array.from(o.data, (v) => ((v - lo) / Math.max(1e-6, hi - lo)) * 255) });
  }
  parentPort.postMessage({ done: true });
}

/** Um quadro por pedido (quem grava dita o ritmo): recebe o número, devolve o RGBA. */
function clip({ src, map, W, H, frames, cam }) {
  const d = map ? { data: softDepth(map.data, map.w, map.h), w: map.w, h: map.h } : null;
  parentPort.on('message', (i) => {
    const out = new Uint8Array(W * H * 4);
    drawPhoto(out, W, H, src, d, { ...cam, p: frames > 1 ? i / (frames - 1) : 0 });
    parentPort.postMessage(out, [out.buffer]);
  });
  parentPort.postMessage('pronto');
}

if (workerData.mode === 'depth') depth(workerData).catch((e) => parentPort.postMessage({ error: String(e?.message || e).slice(0, 300) }));
else clip(workerData);
