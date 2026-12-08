// Projeto salvo antes das rodas de cor: ao abrir a aba Cor o editor lia colorAdj.wheels.lift
// de um objeto sem "wheels" e a tela do app ficava vazia. O editor agora normaliza o que vem do
// projeto/rascunho/modelo com normColorAdj (e a aba Cor lê com segurança).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normColorAdj, WHEEL_IDS } from '../../web/src/colorAdj.js';

test('ajustes de cor de versão antiga ganham as rodas (e mantêm o que tinham)', () => {
  const old = normColorAdj({ brightness: 10, contrast: -5 });
  assert.equal(old.brightness, 10);
  assert.equal(old.contrast, -5);
  for (const k of WHEEL_IDS) assert.deepEqual(old.wheels[k], { x: 0, y: 0, m: 0 });
  assert.deepEqual(normColorAdj(undefined).wheels.lift, { x: 0, y: 0, m: 0 });
  assert.deepEqual(normColorAdj({ wheels: { gain: { x: 0.5 } } }).wheels.gain, { x: 0.5, y: 0, m: 0 });
});

test('o editor normaliza o valor restaurado e a aba Cor lê as rodas com segurança', () => {
  const src = fs.readFileSync(new URL('../../web/src/components/TimelineEditor.jsx', import.meta.url), 'utf8');
  assert.match(src, /colorAdj: \(v\) => setColorAdj\(normColorAdj\(v\)\)/, 'restaurar projeto/rascunho');
  assert.match(src, /setColorAdj\(normColorAdj\(d\.colorAdj\)\)/, 'aplicar modelo');
  assert.match(src, /colorAdj\.wheels\?\.\[w\.id\]/, 'aba Cor');
  assert.match(src, /<ErrorBoundary resetKey=\{tab\}/, 'erro numa aba não apaga o app');
});
