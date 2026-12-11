import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { REAL_KINDS, realKindOf, analyzeClip, listenCheck, fitWindow, rankReal } from '../../shared/realSfx.js';
import { realPool, realizeSfxEvents, decodePcm } from '../src/pipeline/realSfx.js';
import { buildSfxMix, SFX_LIBRARY } from '../src/pipeline/sfx.js';
import { runFfmpeg } from '../src/pipeline/ffmpeg.js';

const SR = 22050;
// ruído determinístico
function noise(seed = 1) {
  let s = seed;
  return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 1073741824 - 1; };
}
/** som sintético: env(t) × ruído, `pad` s de silêncio antes */
function clip(dur, env, { pad = 0.2, seed = 1 } = {}) {
  const r = noise(seed);
  const n = Math.round((dur + pad * 2) * SR);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR - pad;
    x[i] = t >= 0 && t <= dur ? env(t) * r() * 0.8 : 0;
  }
  return x;
}
const hit = () => clip(0.8, (t) => Math.exp(-t * 9) * Math.min(1, t / 0.004));
const swell = () => clip(1.2, (t) => Math.sin(Math.PI * t / 1.2) ** 2);
const rise = () => clip(2.5, (t) => (t / 2.5) ** 2.2 * (t > 2.45 ? (2.5 - t) / 0.05 : 1));
const loop = () => { const r = noise(3); return Float32Array.from({ length: SR * 5 }, () => r() * 0.4); };

test('tipos reais cobrem as famílias do catálogo (teclas ficam de fora)', () => {
  assert.equal(realKindOf('whoosh'), 'whoosh');
  assert.equal(realKindOf('impact'), 'impact');
  assert.equal(realKindOf('bling'), 'sparkle');
  assert.equal(realKindOf('pr-hit'), 'thud');
  assert.equal(realKindOf('pr-rise'), 'riser');
  assert.equal(realKindOf('typing'), null);
  assert.equal(realKindOf('tick'), null);
  assert.equal(realKindOf('coin'), null);
  for (const id of Object.keys(SFX_LIBRARY)) {
    const k = realKindOf(id);
    if (k) assert.ok(REAL_KINDS[k], `tipo ${k}`);
  }
});

test('analyzeClip acha o pico, o começo e o ataque', () => {
  const h = analyzeClip(hit(), SR);
  assert.ok(Math.abs(h.apex - 0.2) < 0.03, `apex ${h.apex}`);
  assert.ok(Math.abs(h.start - 0.2) < 0.03, `start ${h.start}`);
  assert.ok(h.attack <= 0.02, `attack ${h.attack}`);
  assert.ok(h.tailDrop > 20);
  const s = analyzeClip(swell(), SR);
  assert.ok(Math.abs(s.apex - 0.8) < 0.08, `apex swell ${s.apex}`);
  assert.ok(s.attack > 0.1);
  const r = analyzeClip(rise(), SR);
  assert.ok(r.apex > 2.4, `apex rise ${r.apex}`);
  assert.ok(r.riseRatio > 2);
});

test('03 Escutar: cada som só passa no tipo em que soa certo', () => {
  const H = analyzeClip(hit(), SR);
  const S = analyzeClip(swell(), SR);
  const R = analyzeClip(rise(), SR);
  const L = analyzeClip(loop(), SR);
  assert.ok(listenCheck(H, 'impact').ok);
  assert.ok(listenCheck(H, 'pop').ok);
  assert.equal(listenCheck(H, 'whoosh').ok, false, 'impacto não é whoosh');
  assert.equal(listenCheck(H, 'riser').ok, false);
  assert.ok(listenCheck(S, 'whoosh').ok, JSON.stringify(listenCheck(S, 'whoosh')));
  assert.equal(listenCheck(S, 'impact').ok, false, 'whoosh não bate seco');
  assert.ok(listenCheck(R, 'riser').ok, JSON.stringify(listenCheck(R, 'riser')));
  assert.equal(listenCheck(R, 'impact').ok, false);
  const l = listenCheck(L, 'whoosh');
  assert.equal(l.ok, false);
  assert.ok(l.why.some((w) => /loop|ambiente/.test(w)));
  // silêncio
  assert.equal(listenCheck(analyzeClip(new Float32Array(SR), SR), 'pop').ok, false);
});

test('02 Encaixar: o corte guarda o pico e o lead põe o pico no instante', () => {
  const H = analyzeClip(hit(), SR);
  const w = fitWindow(H, 'impact');
  assert.ok(w.from >= H.start - 1e-9 && w.from <= H.apex);
  assert.ok(w.lead <= REAL_KINDS.impact.pre + 1e-9);
  assert.ok(Math.abs(w.from + w.lead - H.apex) < 1e-3);
  const S = analyzeClip(swell(), SR);
  const ws = fitWindow(S, 'whoosh');
  assert.ok(ws.lead > 0.4 && ws.lead <= 0.9, `lead whoosh ${ws.lead}`);
  assert.ok(ws.to <= S.apex + REAL_KINDS.whoosh.post + 1e-3);
});

test('01 Buscar: rankReal prefere nome/duração certos e tira música/ambiente', () => {
  const r = rankReal([
    { name: 'Forest ambience loop', dur: 2, preview: 'a', tags: [] },
    { name: 'click 3', dur: 0.3, preview: 'b', tags: [] },
    { name: 'Whoosh fast', dur: 1, preview: 'c', tags: ['swoosh'] },
    { name: 'long thing', dur: 40, preview: 'd', tags: [] },
    { name: 'transition', dur: 0.8, preview: 'e', tags: [] },
  ], 'whoosh');
  assert.equal(r[0].preview, 'c');
  assert.ok(!r.some((c) => c.preview === 'a' || c.preview === 'd'));
});

test('buildSfxMix: gravação real entra adiantada pelo lead (pico no instante)', () => {
  const mix = buildSfxMix([{ t: 2, type: 'whoosh', file: '/x/real.wav', lead: 0.6, real: 'whoosh', base: 'whoosh' }, { t: 3, type: 'online', file: '/x/o.mp3' }]);
  assert.match(mix.filter, /adelay=1400\|1400/);
  assert.match(mix.filter, /adelay=3000\|3000/);
});

test('realPool + realizeSfxEvents: busca, escuta, encaixa e troca só o que passou', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'realsfx-'));
  try {
    const sounds = { 'u-hit': hit(), 'u-loop': loop(), 'u-swell': swell() };
    const calls = { search: 0, cut: [] };
    const deps = {
      search: async (q) => { calls.search++; return /impact|hit|boom/.test(q) ? [{ name: 'impact hit', dur: 0.8, preview: 'u-hit', credit: 'X · CC0' }, { name: 'impact rumble', dur: 4.9, preview: 'u-loop' }] : /whoosh|swoosh/.test(q) ? [{ name: 'whoosh', dur: 1.2, preview: 'u-swell' }] : []; },
      download: async (u) => u,
      decode: async (u) => sounds[u],
      cut: async (src, out, win) => { calls.cut.push({ src, win }); await fs.writeFile(out, 'wav'); },
    };
    const pool = await realPool('impact', dir, deps);
    assert.equal(pool.length, 1, 'o loop não passa na escuta');
    assert.equal(calls.cut[0].src, 'u-hit');
    assert.ok(pool[0].lead <= 0.03);
    // segunda vez vem do cache (sem buscar de novo)
    const n = calls.search;
    assert.equal((await realPool('impact', dir, deps)).length, 1);
    assert.equal(calls.search, n);
    const r = await realizeSfxEvents([
      { t: 1, type: 'impact' }, { t: 2, type: 'whoosh' }, { t: 3, type: 'tick' }, { t: 4, type: 'pop' }, { t: 5, type: 'online', file: '/a.mp3' },
    ], SFX_LIBRARY, dir, deps);
    assert.equal(r.used, 2);
    assert.equal(r.events[0].real, 'impact');
    assert.equal(r.events[1].real, 'whoosh');
    assert.ok(r.events[1].lead > 0.3);
    assert.equal(r.events[2].file, undefined, 'tecla fica');
    assert.equal(r.events[3].file, undefined, 'pop sem gravação fica com o catálogo');
    assert.deepEqual(r.missing, ['pop']);
    assert.equal(r.events[4].file, '/a.mp3');
    // som do catálogo que já é gravação em arquivo não é trocado
    const lib = { ...SFX_LIBRARY, 'x-hit': { base: 'thud', file: '/pack/hit.mp3' } };
    const r2 = await realizeSfxEvents([{ t: 1, type: 'x-hit' }], lib, dir, deps);
    assert.equal(r2.used, 0);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('render: o pico da gravação real cai no instante do evento (ffmpeg)', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'realsfx-ff-'));
  try {
    // "gravação baixada": 0,5 s de silêncio + whoosh de 1,2 s (pico em ~1,3 s do arquivo)
    const src = path.join(dir, 'src.wav');
    await runFfmpeg(['-y', '-f', 'lavfi', '-i', "aevalsrc='if(between(t,0.5,1.7),0.8*sin(PI*(t-0.5)/1.2)^2*(random(0)*2-1),0)':d=2.4:s=44100", src], { quiet: true });
    const pool = await realPool('whoosh', dir, { search: async () => [{ name: 'whoosh', dur: 2.4, preview: 'x' }], download: async () => src });
    assert.equal(pool.length, 1);
    const fitted = analyzeClip(await decodePcm(pool[0].file, dir), SR);
    // o arquivo encaixado começa `lead` antes do pico
    assert.ok(Math.abs(fitted.apex - pool[0].lead) < 0.06, `apex ${fitted.apex} lead ${pool[0].lead}`);
    assert.ok(fitted.peakDb > -3 && fitted.peakDb <= 0, `pico normalizado ${fitted.peakDb}`);
    // mix: evento em 2 s → pico do som em ~2 s
    const mix = buildSfxMix([{ t: 2, type: 'whoosh', file: pool[0].file, lead: pool[0].lead, real: 'whoosh', base: 'whoosh' }]);
    const base = path.join(dir, 'base.wav');
    await runFfmpeg(['-y', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', '4', base], { quiet: true });
    const out = path.join(dir, 'out.wav');
    await runFfmpeg(['-y', '-i', base, '-i', pool[0].file, '-filter_complex', mix.filter, '-map', '[aout]', out], { quiet: true });
    const mixed = analyzeClip(await decodePcm(out, dir), SR);
    assert.ok(Math.abs(mixed.apex - 2) < 0.08, `pico no vídeo em ${mixed.apex}s`);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
