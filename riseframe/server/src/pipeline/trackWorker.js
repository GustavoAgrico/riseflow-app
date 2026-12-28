// Thread do trackObject.js: segue o pedaço para a frente e para trás a partir do quadro clicado.
import { parentPort, workerData } from 'node:worker_threads';
import { smoothTrack, trackFrames } from '../../../shared/objectTrack.js';

const { buf, W, H, n, at, x, y, size } = workerData;
const frames = Array.from({ length: n }, (_, i) => buf.subarray(i * W * H, (i + 1) * W * H));
const go = trackFrames(frames.slice(at), W, H, { x, y, size });
const back = go && trackFrames(frames.slice(0, at + 1).reverse(), W, H, { x, y, size });
parentPort.postMessage(go ? smoothTrack([...back.slice(1).map((p) => ({ ...p, i: at - p.i })).reverse(), ...go.map((p) => ({ ...p, i: at + p.i }))]) : null);
