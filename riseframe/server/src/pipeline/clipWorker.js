// Thread do clipModel.js: carrega o modelo, transforma textos e imagens em vetores e devolve a semelhança.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import * as ort from 'onnxruntime-web';
import { wordPieces } from './wordPieces.js';

const N = 224;
const MEAN = [0.48145466, 0.4578275, 0.40821073];
const STD = [0.26862954, 0.26130258, 0.27577711];
const unit = (v) => { let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1; return v.map((x) => x / n); };

async function main() {
  const { models, texts, pics } = workerData;
  ort.env.logLevel = 'error';
  ort.env.wasm.numThreads = Math.max(1, Math.min(4, os.cpus().length - 1));
  const read = (f) => fs.readFileSync(path.join(models, f));
  const total = pics.length + texts.length;
  let done = 0;
  const step = () => parentPort.postMessage({ p: ++done / total });

  // imagem já vista (chega como vetor pronto): não passa de novo pelo modelo
  const vision = pics.some((p) => !Array.isArray(p)) ? await ort.InferenceSession.create(read('clip-vision.onnx')) : null;
  const images = [];
  for (const buf of pics) {
    if (Array.isArray(buf)) { images.push(buf); step(); continue; }
    // arquivo que não abre não derruba as outras: fica sem nota
    const img = await loadImage(Buffer.from(buf)).catch(() => null);
    if (!img?.width) { images.push(null); step(); continue; }
    // a imagem INTEIRA, espremida no quadrado: o recorte central perdia quem está nas pontas e errava a cena
    const ctx = createCanvas(N, N).getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, img.width * 0.03, img.height * 0.03, img.width * 0.94, img.height * 0.94, 0, 0, N, N);
    const px = ctx.getImageData(0, 0, N, N).data;
    const a = new Float32Array(3 * N * N);
    for (let i = 0; i < N * N; i++) for (let c = 0; c < 3; c++) a[c * N * N + i] = (px[i * 4 + c] / 255 - MEAN[c]) / STD[c];
    const o = await vision.run({ pixel_values: new ort.Tensor('float32', a, [1, 3, N, N]) });
    images.push(unit(Array.from(o.image_embeds.data)));
    step();
  }
  await vision?.release();

  const text = await ort.InferenceSession.create(read('clip-text.onnx'));
  const st = read('clip-dense.safetensors');
  const head = 8 + Number(st.readBigUInt64LE(0));
  const W = new Float32Array(st.buffer.slice(st.byteOffset + head, st.byteOffset + head + 512 * 768 * 4));
  const vocab = new Map(read('clip-vocab.txt').toString('utf8').split('\n').map((w, i) => [w, i]));
  const embed = async (s) => {
    const ids = wordPieces(s, vocab);
    const big = (l) => new ort.Tensor('int64', BigInt64Array.from(l.map(BigInt)), [1, l.length]);
    const o = await text.run({ input_ids: big(ids), attention_mask: big(ids.map(() => 1)) });
    const h = o.last_hidden_state.data;
    const mean = new Float32Array(768);
    for (let i = 0; i < ids.length; i++) for (let k = 0; k < 768; k++) mean[k] += h[i * 768 + k] / ids.length;
    const e = Array(512).fill(0);
    for (let r = 0; r < 512; r++) for (let k = 0; k < 768; k++) e[r] += W[r * 768 + k] * mean[k];
    return unit(e);
  };
  const sims = [];
  for (const group of texts) {
    const l = [];
    for (const s of group) l.push(await embed(s));
    const t = l.length > 1 ? unit(l[0].map((_, i) => l.reduce((s, v) => s + v[i], 0))) : l[0];
    sims.push(images.map((v) => (v ? v.reduce((s, x, i) => s + x * t[i], 0) : null)));
    step();
  }
  parentPort.postMessage({ sims, vecs: images });
}
main().catch((e) => parentPort.postMessage({ error: String(e?.message || e).slice(0, 300) }));
