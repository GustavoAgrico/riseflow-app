// v1.145: acabamento do motion por prompt — texto nunca sai do quadro com o zoom da câmera,
// destaque com brilho continua nítido, a seta do gráfico não risca os números e o showreel de
// palavras não tem quadro vazio entre uma palavra e outra.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import { fallbackPromptSpec, sanitizePromptSpec, drawPromptMotion, safeWidth, PM_TEMPLATES } from '../../shared/promptMotion.js';
import { registerFonts } from '../src/pipeline/motionRender.js';

registerFonts();
const tpl = (id) => PM_TEMPLATES.find((x) => x.id === id);
const specOf = (id) => { const t = tpl(id); return fallbackPromptSpec(t.prompt, { goal: t.goal, look: t.look, duration: 5, aspect: '9:16' }); };

test('safeWidth desconta o zoom da câmera e o espaço até a borda', () => {
  const spec = { camera: [{ at: 0, dur: 5, zoom: 1.25 }] };
  assert.ok(Math.abs(safeWidth(spec, { maxWidth: 0.9, x: 0.5 }) - 0.9 * 0.94 / 1.25) < 0.05);
  assert.ok(safeWidth(spec, { maxWidth: 0.9, x: 0.5, fixed: true }) > 0.84);
  assert.ok(safeWidth({ camera: [] }, { maxWidth: 0.9, x: 0.8 }) <= 0.4 * 0.94 + 1e-9, 'perto da borda direita');
});

test('palavra longa com câmera aproximando fica dentro do quadro (pixels)', () => {
  const spec = sanitizePromptSpec({
    duration: 3, font: 'display', palette: { bg: '#000000', bg2: '#000000', text: '#FFFFFF', accent: '#FF6B35', muted: '#999999' },
    bg: { kind: 'solid', colors: ['#000000'] }, camera: [{ at: 0, dur: 3, zoom: 1.3 }],
    elements: [{ type: 'text', text: 'CONSTANTEMENTE', upper: true, at: 0, y: 0.5, size: 0.14, maxWidth: 1, in: { fx: 'none', dur: 0.1 } }],
  });
  const W = 270; const H = 480;
  const c = createCanvas(W, H); const ctx = c.getContext('2d');
  drawPromptMotion(ctx, spec, 2.9, { W, H });
  const d = ctx.getImageData(0, 0, W, H).data;
  let edge = 0;
  for (let y = 0; y < H; y++) for (const x of [0, 1, W - 2, W - 1]) if (d[(y * W + x) * 4] > 128) edge++;
  assert.equal(edge, 0, 'letra encostando na borda');
});

test('destaque com brilho: a letra fica nítida na cor do destaque (o brilho fica em volta)', () => {
  const spec = sanitizePromptSpec({
    duration: 2, font: 'display', palette: { bg: '#000000', bg2: '#000000', text: '#FFFFFF', accent: '#FF6B35', muted: '#999999' },
    bg: { kind: 'solid', colors: ['#000000'] }, camera: [],
    elements: [{ type: 'text', text: 'DINHEIRO', at: 0, y: 0.5, size: 0.12, highlight: ['DINHEIRO'], highlightColor: '#FF6B35', highlightStyle: 'color', glow: 1, in: { fx: 'none', dur: 0.1 } }],
  });
  const W = 270; const H = 480;
  const c = createCanvas(W, H); const ctx = c.getContext('2d');
  drawPromptMotion(ctx, spec, 1.5, { W, H });
  const d = ctx.getImageData(0, 0, W, H).data;
  // miolo das letras na cor do destaque; o halo em volta é laranja, não cinza/branco (que
  // lavava a palavra e tirava o contraste)
  let exact = 0; let grayHalo = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (Math.abs(d[i] - 0xff) < 6 && Math.abs(d[i + 1] - 0x6b) < 8 && Math.abs(d[i + 2] - 0x35) < 8) exact++;
    else if (d[i] > 30 && Math.abs(d[i] - d[i + 1]) < 12 && Math.abs(d[i + 1] - d[i + 2]) < 12) grayHalo++;
  }
  assert.ok(exact > 1500, `miolo das letras na cor do destaque: ${exact}`);
  assert.ok(grayHalo < 50, `halo branco/cinza em volta da palavra destacada: ${grayHalo}`);
});

test('gráfico: a seta é desenhada atrás das barras e termina acima da última', () => {
  const spec = specOf('grafico');
  const iA = spec.elements.findIndex((e) => e.type === 'arrow');
  const iB = spec.elements.findIndex((e) => e.type === 'bars');
  assert.ok(iA >= 0 && iB >= 0 && iA < iB, 'seta antes (atrás) das barras');
  const bars = spec.elements[iB];
  const arrow = spec.elements[iA];
  assert.ok(arrow.to[1] < bars.y - bars.h / 2, 'ponta acima do topo das barras');
});

test('showreel: sempre tem uma palavra na tela (nenhum quadro vazio)', () => {
  const spec = specOf('showreel');
  const words = spec.elements.filter((e) => e.type === 'text');
  assert.ok(words.length >= 3);
  for (let t = 0.2; t < spec.duration - 0.1; t += 0.02) {
    const on = words.some((w) => t >= w.at && (w.dur == null || t <= w.at + w.dur));
    assert.ok(on, `quadro vazio em ${t.toFixed(2)} s`);
  }
});
