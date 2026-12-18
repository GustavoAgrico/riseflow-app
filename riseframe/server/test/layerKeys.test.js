import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanLayerKf, kfValue, layerAt, kfExpr, upsertKey, shiftKf } from '../../shared/layerKeys.js';
import { visualLayerParts } from '../src/pipeline/overlay.js';

test('quadros-chave da camada: limpeza, valor no tempo e camada animada', () => {
  assert.equal(cleanLayerKf(null), null);
  assert.equal(cleanLayerKf({ scale: [] }), null);
  const kf = cleanLayerKf({ pos: [{ t: 2, v: [0.8, 0.5] }, { t: 0, v: [0.2, 0.5] }, { t: 'x', v: [0, 0] }], scale: [{ t: 0, v: 9 }], opacity: [{ t: 1, v: 0 }] });
  assert.deepEqual(kf.pos.map((k) => k.t), [0, 2]);
  assert.equal(kf.scale[0].v, 3); // limite
  assert.equal(kf.opacity[0].v, 0); // pode chegar a 0 (Fade In/Out por quadros-chave)
  assert.deepEqual(kfValue(kf.pos, 1), [0.5, 0.5]);
  assert.deepEqual(kfValue(kf.pos, -1), [0.2, 0.5]);
  assert.deepEqual(kfValue(kf.pos, 9), [0.8, 0.5]);
  // suave: no meio vale o mesmo, perto das pontas anda menos
  const ease = [{ t: 0, v: 0, ease: true }, { t: 1, v: 1 }];
  assert.equal(kfValue(ease, 0.5), 0.5);
  assert.ok(kfValue(ease, 0.1) < 0.1);
  // camada em tela cheia com posição animada vira livre
  const m = layerAt({ start: 10, mode: 'cover', scale: 0.4, kf }, 11);
  assert.equal(m.mode, 'pip');
  assert.deepEqual([m.cx, m.cy], [0.5, 0.5]);
});

test('quadros-chave: pôr/trocar quadro e deslocar ao aparar ou dividir', () => {
  const tr = upsertKey(upsertKey([], 1, 5), 0, 2);
  assert.deepEqual(tr, [{ t: 0, v: 2 }, { t: 1, v: 5 }]);
  assert.deepEqual(upsertKey(tr, 1.02, 7), [{ t: 0, v: 2 }, { t: 1.02, v: 7 }]);
  const moved = shiftKf({ rot: [{ t: 0, v: 0 }, { t: 2, v: 90 }] }, 1);
  assert.deepEqual(moved.rot, [{ t: 0, v: 45 }, { t: 1, v: 90 }]);
});

test('quadros-chave no render: expressões de posição, escala, giro e opacidade', () => {
  const e = kfExpr([{ t: 0, v: 0 }, { t: 2, v: 90 }], { start: 1 });
  assert.equal(e, 'if(lt((t-1),0),0,if(lt((t-1),2),0+(90)*(((t-1)-0)/2),90))');
  assert.equal(kfExpr([{ t: 0, v: 0.5 }]), '0.5');
  const kf = { pos: [{ t: 0, v: [0.3, 0.3] }, { t: 2, v: [0.7, 0.7] }], scale: [{ t: 0, v: 0.3 }, { t: 2, v: 0.6 }], rot: [{ t: 0, v: 0 }, { t: 2, v: 90 }], opacity: [{ t: 0, v: 0.2 }, { t: 1, v: 1 }] };
  const [chain, ov] = visualLayerParts([{ _inIdx: 1, start: 0.5, end: 3, d: 2.5, mode: 'cover', _aspect: 1, kf }], { W: 1080, H: 1920, fps: 30, dur: 3 });
  assert.match(chain, /scale=648:-2/); // base = maior escala (0,6)
  assert.match(chain, /geq=.*a='alpha\(X,Y\)\*\(if\(lt\(\(T-0\.5\)/);
  assert.match(chain, /rotate=a='\(if\(lt\(\(t-0\.5\).*\*PI\/180':ow='hypot\(iw,ih\)':oh='hypot\(iw,ih\)':c=black@0/);
  assert.match(chain, /scale=w='max\(2,round\(iw\*\(if\(/);
  assert.match(ov, /overlay=x='round\(\(if\(lt\(\(t-0\.5\),0\),0\.3/);
});

test('interpolação por quadro (Premiere): linear, Bezier, Ease In/Out e Manter', async () => {
  const { kfInterpOf, withInterp, remapKf } = await import('../../shared/layerKeys.js');
  const tr = (a) => [{ t: 0, v: 0, ...a }, { t: 1, v: 1 }];
  assert.equal(kfValue(tr({}), 0.25), 0.25);
  assert.ok(kfValue(tr({ eo: true }), 0.25) < 0.1, 'Ease Out: sai devagar');
  assert.ok(kfValue([{ t: 0, v: 0 }, { t: 1, v: 1, ei: true }], 0.75) > 0.9, 'Ease In: chega devagar');
  assert.equal(kfValue(tr({ hold: true }), 0.9), 0, 'Manter: segura até o próximo');
  assert.equal(kfInterpOf(withInterp({ t: 0, v: 0, ease: true }, 'bezier')), 'bezier');
  assert.deepEqual(withInterp({ t: 0, v: 0, ei: true, eo: true }, 'linear'), { t: 0, v: 0 });
  // render igual à prévia
  assert.match(kfExpr(tr({ hold: true })), /if\(lt\(\(t-0\),1\),0,1\)/);
  assert.match(kfExpr(tr({ eo: true })), /\*\(\(\(\(t-0\)-0\)\/1\)\*\(\(\(t-0\)-0\)\/1\)\)/);
  // `ease` antigo vira Ease Out neste e Ease In no próximo
  const c = cleanLayerKf({ rot: [{ t: 0, v: 0, ease: true }, { t: 1, v: 90 }] });
  assert.deepEqual(c.rot, [{ t: 0, v: 0, eo: true }, { t: 1, v: 90, ei: true }]);
  // corte de pausa dentro da camada: os quadros vão para o tempo cortado
  const keep = (t) => (t < 11 ? t : t < 12 ? 11 : t - 1); // 1 s cortado em [11, 12]
  const r = remapKf({ pos: [{ t: 0, v: [0, 0] }, { t: 2.5, v: [1, 1] }] }, 10, 10, keep);
  assert.deepEqual(r.pos.map((k) => k.t), [0, 1.5]);
});

test('caminho curvo nas mídias: a expressão do FFmpeg faz a mesma Bezier da prévia', async () => {
  const { spawnSync } = await import('node:child_process');
  const { ffmpegPath } = await import('../src/pipeline/ffmpeg.js');
  const tr = cleanLayerKf({ pos: [
    { t: 0, v: [0.2, 0.7], so: [0, -0.5], eo: true },
    { t: 1, v: [0.5, 0.4], si: [-0.1, 0], so: [0.1, 0] },
    { t: 2, v: [0.8, 0.7], si: [0, -0.5] },
  ] }, undefined, { curves: true }).pos;
  assert.deepEqual(tr[1].so, [0.1, 0], 'mídia guarda as alças');
  // avalia a expressão como JS (if/lt/gte do FFmpeg) e compara com o kfValue (a prévia)
  const js = (e) => new Function('t', 'T', `const IF=(c,a,b)=>(c?a:b), LT=(a,b)=>(a<b?1:0); return ${e.replace(/\bif\(/g, 'IF(').replace(/\blt\(/g, 'LT(')};`);
  for (const idx of [0, 1]) {
    const f = js(kfExpr(tr, { start: 3, idx }));
    for (const t of [0, 0.3, 0.5, 0.9, 1.2, 1.7, 2, 2.5]) assert.ok(Math.abs(f(3 + t) - kfValue(tr, t)[idx]) < 2e-4, `idx ${idx} t ${t}: ${f(3 + t)} × ${kfValue(tr, t)[idx]}`);
  }
  // o FFmpeg aceita e põe o quadrado no alto da curva
  const W = 320;
  const H = 240;
  const x = `(${kfExpr(tr, { start: 0, idx: 0 })})*${W}-w/2`;
  const y = `(${kfExpr(tr, { start: 0, idx: 1 })})*${H}-h/2`;
  const at = (t) => {
    const r = spawnSync(ffmpegPath, ['-v', 'error', '-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:d=3:r=25`, '-f', 'lavfi', '-i', 'color=c=white:s=16x16:d=3:r=25',
      '-filter_complex', `[0:v][1:v]overlay=x='${x}':y='${y}':eval=frame,format=gray`, '-ss', String(t), '-frames:v', '1', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 26 });
    assert.equal(r.status, 0, r.stderr.toString());
    let n = 0; let sx = 0; let sy = 0;
    for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) if (r.stdout[yy * W + xx] > 128) { n++; sx += xx; sy += yy; }
    return [sx / n, sy / n];
  };
  for (const t of [0.48, 1.52]) {
    const [ex, ey] = kfValue(tr, t);
    const [gx, gy] = at(t);
    assert.ok(Math.abs(gx - ex * W) < 4 && Math.abs(gy - ey * H) < 4, `t ${t}: render (${gx}, ${gy}) × prévia (${ex * W}, ${ey * H})`);
  }
});

test('gráfico de velocidade: curva personalizada no trecho (prévia = expressão do FFmpeg)', async () => {
  const { speedCurveAt, cleanSpeedCurve, kfInterpOf, withInterp, KF_INTERP_LABEL, SPEED_PRESETS } = await import('../../shared/layerKeys.js');
  // igual ao cubic-bezier do CSS: ease-in-out em 25 % ≈ 0,129
  assert.ok(Math.abs(speedCurveAt([0.42, 0, 0.58, 1], 0.25) - 0.1292) < 1e-3);
  assert.ok(Math.abs(speedCurveAt([0, 0, 1, 1], 0.37) - 0.37) < 1e-6, 'constante = linear');
  const over = Math.max(...Array.from({ length: 101 }, (_, i) => speedCurveAt([0.34, 1.56, 0.64, 1], i / 100)));
  assert.ok(over > 1.05, `passa do ponto e volta: ${over}`);
  assert.equal(cleanSpeedCurve([2, 5, -1, 0.5]).join(), '1,2,0,0.5', 'x em 0–1, y em −1–2');
  assert.equal(cleanSpeedCurve([0.1, 0.2]), null);
  // interpolação "custom": entra/sai pelos menus sem perder a curva
  const k = withInterp({ t: 0, v: 0, ei: true }, 'custom');
  assert.equal(kfInterpOf(k), 'custom');
  assert.ok(KF_INTERP_LABEL.custom);
  assert.equal(withInterp({ ...k, cb: [0, 0.55, 0.45, 1] }, 'linear').cb, undefined);
  assert.ok(SPEED_PRESETS.length >= 5 && SPEED_PRESETS.every((p) => cleanSpeedCurve(p.cb)));
  // limpeza guarda a curva (não no Manter)
  const kf = cleanLayerKf({ scale: [{ t: 0, v: 1, cb: [0, 0.55, 0.45, 1] }, { t: 2, v: 2 }], rot: [{ t: 0, v: 0, hold: true, cb: [0, 0, 1, 1] }] });
  assert.deepEqual(kf.scale[0].cb, [0, 0.55, 0.45, 1]);
  assert.equal(kf.rot[0].cb, undefined);
  // valor na prévia segue a curva ("Freia": começa rápido)
  assert.ok(kfValue(kf.scale, 0.5) > 1.45, `freia: ${kfValue(kf.scale, 0.5)}`);
  // expressão do FFmpeg (16 retas) bate com a prévia
  const js = (e) => new Function('t', `const IF=(c,a,b)=>(c?a:b), LT=(a,b)=>(a<b?1:0), CLIP=(x,a,b)=>Math.max(a,Math.min(b,x)); return ${e.replace(/\bif\(/g, 'IF(').replace(/\blt\(/g, 'LT(').replace(/\bclip\(/g, 'CLIP(')};`);
  const tr = [{ t: 0, v: 0.2, cb: [0.34, 1.56, 0.64, 1] }, { t: 1, v: 0.8, cb: [0.8, 0, 0.2, 1] }, { t: 3, v: 0.5 }];
  const f = js(kfExpr(tr, { start: 2 }));
  for (const t of [0, 0.1, 0.33, 0.5, 0.77, 1, 1.4, 2, 2.9, 3.5]) assert.ok(Math.abs(f(2 + t) - kfValue(tr, t)) < 0.006, `t ${t}: ${f(2 + t)} × ${kfValue(tr, t)}`);
  // posição com caminho curvo + curva de velocidade
  const pos = [{ t: 0, v: [0.2, 0.5], so: [0, -0.3], cb: [0.42, 0, 0.58, 1] }, { t: 2, v: [0.8, 0.5] }];
  const fx = js(kfExpr(pos, { idx: 1 }));
  for (const t of [0.3, 1, 1.6]) assert.ok(Math.abs(fx(t) - kfValue(pos, t)[1]) < 0.006);
});

test('render: o FFmpeg aceita a curva de velocidade e o quadrado anda como na prévia', async () => {
  const { spawnSync } = await import('node:child_process');
  const { ffmpegPath } = await import('../src/pipeline/ffmpeg.js');
  const W = 320;
  const H = 120;
  const tr = [{ t: 0, v: [0.1, 0.5], cb: [0, 0.55, 0.45, 1] }, { t: 2, v: [0.9, 0.5] }];
  const x = `(${kfExpr(tr, { idx: 0 })})*${W}-w/2`;
  const r = spawnSync(ffmpegPath, ['-v', 'error', '-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:d=3:r=25`, '-f', 'lavfi', '-i', 'color=c=white:s=12x12:d=3:r=25',
    '-filter_complex', `[0:v][1:v]overlay=x='${x}':y=(H-h)/2:eval=frame,format=gray`, '-ss', '0.6', '-frames:v', '1', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 26 });
  assert.equal(r.status, 0, r.stderr.toString());
  let n = 0; let sx = 0;
  for (let i = 0; i < W * H; i++) if (r.stdout[i] > 128) { n++; sx += i % W; }
  const want = kfValue(tr, 0.6)[0] * W;
  assert.ok(n > 50 && Math.abs(sx / n - want) < 4, `x ${sx / n} × ${want} (linear daria ${(0.1 + 0.8 * 0.3) * W})`);
});
