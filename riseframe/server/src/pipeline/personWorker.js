// Thread do personMask.js: um quadro 256×256 RGB entra, a máscara da pessoa (0–255) sai.
import fs from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import * as ort from 'onnxruntime-web';

const N = 256;
ort.env.logLevel = 'error';
ort.env.wasm.numThreads = 1; // modelo minúsculo: dividir em threads só atrapalha
const net = await ort.InferenceSession.create(fs.readFileSync(workerData.model));
let prev = null;
parentPort.on('message', async (rgb) => {
  try {
    if (!rgb) { prev = null; return; } // outro trecho: não mistura com o anterior
    const a = new Float32Array(3 * N * N);
    for (let i = 0; i < N * N; i++) for (let c = 0; c < 3; c++) a[c * N * N + i] = rgb[i * 3 + c] / 255;
    const m = (await net.run({ [net.inputNames[0]]: new ort.Tensor('float32', a, [1, 3, N, N]) }))[net.outputNames[0]].data;
    // menos tremido: mistura com o quadro anterior; o que é dúvida (encosto da cadeira) cai para fora
    const s = new Float32Array(N * N);
    for (let i = 0; i < s.length; i++) s[i] = prev ? 0.7 * m[i] + 0.3 * prev[i] : m[i];
    prev = s;
    const out = new Uint8Array(N * N);
    for (let i = 0; i < s.length; i++) { const v = (s[i] - 0.4) / 0.4; out[i] = v <= 0 ? 0 : v >= 1 ? 255 : v * 255; }
    parentPort.postMessage(out);
  } catch (e) { parentPort.postMessage({ error: String(e?.message || e).slice(0, 200) }); }
});
parentPort.postMessage('pronto');
