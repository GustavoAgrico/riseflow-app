// Thread do motionRender.js: uma cena de motion por vez, desenhada e gravada no arquivo.
import { parentPort } from 'node:worker_threads';
import { renderExplainerScene } from './motionRender.js';

parentPort.on('message', async ({ scene, size, file }) => {
  try {
    await renderExplainerScene(scene, size, file, (p) => parentPort.postMessage({ p }));
    parentPort.postMessage({ done: true });
  } catch (e) { parentPort.postMessage({ error: e.message }); }
});
