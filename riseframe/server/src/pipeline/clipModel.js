// O modelo que ENTENDE a imagem (v1.155): diz o quanto uma cena combina com uma frase, no próprio
// computador, sem chave de IA. CLIP ViT-B/32 (OpenAI, MIT) para a imagem e a versão multilíngue do texto
// (sentence-transformers, Apache-2.0), em WebAssembly (onnxruntime-web): igual em Windows, Mac e Linux.
// Baixado na 1ª vez (226 MB) e conferido pelo SHA-256. Roda numa thread separada, que some ao terminar.
import os from 'node:os';
import { Worker } from 'node:worker_threads';
import { modelStore } from './modelStore.js';
import { makeLogger } from '../logger.js';

const log = makeLogger('imagem-ia');
const HF = 'https://huggingface.co';
const TXT = `${HF}/sentence-transformers/clip-ViT-B-32-multilingual-v1/resolve/main`;
export const CLIP_FILES = [
  { file: 'clip-vision.onnx', url: `${HF}/Xenova/clip-vit-base-patch32/resolve/main/onnx/vision_model_quantized.onnx`, size: 89117001, sha256: '583fd1110a514667812fee7d684952aaf82a99b959760c8d7dca7e0ab9839299' },
  { file: 'clip-text.onnx', url: `${TXT}/onnx/model_quint8_avx2.onnx`, size: 135377779, sha256: 'fbc8fbeaa5237d96bd1bf430057c70d34de8334a463e933a5faa305f6caeed9c' },
  { file: 'clip-dense.safetensors', url: `${TXT}/2_Dense/model.safetensors`, size: 1572984, sha256: 'd12568dc7300970a4d3dbb49068ad16cd89b99840b74b026f8e48071e9414f74' },
  { file: 'clip-vocab.txt', url: `${TXT}/vocab.txt`, size: 995526, sha256: 'fe0fda7c425b48c516fc8f160d594c8022a0808447475c1a7c6d6479763f310c' },
];
const store = modelStore(CLIP_FILES, 'o modelo que entende as imagens');
export const clipReady = store.ready;
export const ensureClip = store.ensure;
export const clipSoon = store.soon;

/** Este computador aguenta o modelo? (site no plano grátis: ele pede ~700 MB e derrubaria tudo) */
export const clipFits = () => Math.min(os.totalmem(), process.constrainedMemory?.() || Infinity) >= 1.6e9;

/** Semelhança texto × imagem: só a matriz [texto][imagem] do `clipLook`, sem arquivo que não abre. */
export async function clipSims(texts, images, opt = {}) {
  const { sims } = await clipLook(texts, images, opt);
  return sims.map((r) => r.map((v) => v ?? 0));
}

/**
 * `texts`: [[texto, …]] (várias descrições do mesmo momento viram uma); `images`: JPEG/PNG (Buffer ou
 * data-url) ou o vetor de uma imagem já vista. → { sims: [texto][imagem] (null = não abriu), vecs: vetor
 * de cada imagem }. Erro se o modelo não puder rodar.
 */
export async function clipLook(texts, images, { onProgress } = {}) {
  if (!clipFits()) throw new Error('pouca memória neste servidor para o modelo que olha as cenas');
  const models = await ensureClip((p) => onProgress?.(p * 0.5, 'baixando'));
  const pics = images.map((x) => (typeof x === 'string' ? Buffer.from(x.slice(x.indexOf(',') + 1), 'base64') : x));
  const t0 = Date.now();
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./clipWorker.js', import.meta.url), { workerData: { models, texts, pics } });
    const timer = setTimeout(() => { w.terminate(); reject(new Error('o modelo de imagem demorou demais')); }, 10 * 60_000);
    const end = (fn, v) => { clearTimeout(timer); w.terminate(); fn(v); };
    w.on('message', (m) => {
      if (m.p != null) onProgress?.(0.5 + m.p * 0.5, 'olhando');
      else if (m.error) end(reject, new Error(m.error));
      else { log.info(`${images.length} cena(s) × ${texts.length} momento(s) olhados em ${((Date.now() - t0) / 1000).toFixed(1)} s`); end(resolve, { sims: m.sims, vecs: m.vecs }); }
    });
    w.on('error', (e) => end(reject, e));
    w.on('exit', (c) => { if (c) end(reject, new Error(`o modelo de imagem parou (${c})`)); });
  });
}
