// Estilo "Criador" (referência enviada pelo dono): tipografia limão sobre a pessoa, risco
// vermelho no assunto da fala negativa, zoom no rosto com anel, alertas com visor REC nas
// perguntas, sons e momentos para a trilha bater.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creatorPlan, creatorZoom, CREATOR_LOOK } from '../../shared/creatorMotion.js';
import { cleanTextLayers } from '../../shared/textLayers.js';
import { CAPTION_FONTS } from '../../shared/captionStyle.js';
import { keyAt, cleanKeys } from '../../shared/transform.js';
import { buildTextAss } from '../src/pipeline/texts.js';

const seg = (t0, text) => {
  let t = t0;
  const words = text.split(' ').map((w) => { const o = { start: +t.toFixed(2), end: +(t + 0.26).toFixed(2), word: w }; t += 0.3; return o; });
  return { start: t0, end: t, words };
};
const SEGS = [
  seg(0.2, 'se os clientes precisam te encontrar'),
  seg(2.6, 'para entender o seu valor'),
  seg(4.8, 'seu conteúdo nunca funciona'),
  seg(7.2, 'você sabe que conteúdo importa'),
  seg(9.6, 'mas aparecer na câmera te estressa'),
  seg(12.2, 'o que falar?'),
  seg(13.6, 'como transformar em vendas?'),
  seg(15.6, 'nós tiramos isso do seu prato'),
];
const FACE = { x: 0.5, y: 0.3, h: 0.14 };
const plan = creatorPlan({ segments: SEGS, dur: 18, face: FACE, amount: 'muitos' });
const texts = plan.layers.filter((l) => l.text);

test('tipografia: palavra-chave limão com brilho, ligação pequena e branca', () => {
  const keys = texts.filter((l) => l.size > 0.03);
  assert.ok(keys.length >= 6);
  assert.ok(keys.every((l) => l.color === CREATOR_LOOK.key && l.shadow && l.shadowDist === 0 && l.shadowColor === CREATOR_LOOK.glow));
  const small = texts.filter((l) => l.size < 0.03 && l.scene && !/^(!|×|REC)$/.test(l.text) && !/\?$/.test(l.text));
  assert.ok(small.length >= 4 && small.every((l) => l.color === '#FFFFFF'));
  // passa na validação do app, nada passa do fim e o render monta
  const clean = cleanTextLayers(plan.layers, Object.keys(CAPTION_FONTS), 400);
  assert.equal(clean.length, plan.layers.length);
  assert.ok(plan.layers.every((l) => l.end <= 18 + 1e-6));
  const ass = buildTextAss(clean, { width: 540, height: 960, duration: 18 });
  assert.ok(ass.split('\n').filter((l) => l.startsWith('Dialogue')).length > 40);
});

test('fala negativa: risco vermelho no ASSUNTO ("conteúdo"), nunca na palavra negativa', () => {
  const strikes = plan.layers.filter((l) => l.kind === 'shape' && l.reveal === 'left' && l.color === CREATOR_LOOK.strike);
  assert.equal(strikes.length, 1);
  const st = strikes[0];
  const target = texts.find((l) => l.scene === st.scene && Math.abs(l.x - st.x) < 1e-6 && Math.abs(l.y - st.y) < 0.02);
  assert.equal(target.text, 'conteúdo');
  assert.ok(st.start >= target.start + 0.2, 'risca depois de a palavra aparecer');
  const nunca = SEGS[2].words.find((w) => w.word === 'nunca');
  assert.ok(Math.abs(st.start - nunca.start) < 0.31, 'no instante do "nunca"');
  // só a palavra negativa no bloco: não risca
  const only = creatorPlan({ segments: [seg(0.2, 'isso falhando')], dur: 3, face: FACE });
  assert.equal(only.layers.filter((l) => l.reveal === 'left').length, 0);
});

test('câmera: zoom no rosto (o rosto fica no lugar) com anel vazado, desfoque e som', () => {
  const keys = cleanKeys(plan.keys);
  assert.ok(keys.length >= 5);
  const Z = creatorZoom(FACE.h);
  const rings = plan.layers.filter((l) => l.shape === 'ellipse' && l.fill === false);
  assert.ok(rings.length >= 2 && rings.length % 2 === 0, 'anel + halo em cada zoom');
  assert.ok(rings.every((r) => !r.shadow), 'sem sombra (sairia cheia no render)');
  for (const r of rings.filter((x) => x.strokeW < 0.01)) {
    const mid = (r.start + r.end) / 2;
    const k = keyAt(keys, mid);
    assert.ok(Math.abs(k.scale - Z) < 1e-3, `zoom ${k.scale}`);
    // o rosto continua no mesmo ponto da tela: centro + (rosto − 0,5) × escala + deslocamento
    const sx = 0.5 + (FACE.x - 0.5) * k.scale + k.x;
    const sy = 0.5 + (FACE.y - 0.5) * k.scale + k.y;
    assert.ok(Math.abs(sx - FACE.x) < 1e-3 && Math.abs(sy - FACE.y) < 1e-3, `rosto em ${sx}, ${sy}`);
    assert.ok(Math.abs(r.x - FACE.x) < 1e-3 && Math.abs(r.y - FACE.y) < 1e-3, 'anel em volta do rosto');
    assert.ok(Math.abs(r.w * (9 / 16) - r.h) < 1e-3, 'círculo de verdade no 9:16');
    // textos do bloco ficam fora do anel
    for (const l of texts.filter((t) => t.scene === r.scene)) assert.ok(l.y < r.y - r.h / 2 || l.y > r.y + r.h / 2, `${l.text} em cima do rosto`);
    assert.ok(plan.fx.some((f) => f.effect === 'motionblur' && Math.abs(f.start - (r.start - 0.14)) < 0.02), 'desfoque na ida');
    assert.ok(plan.sfx.some((s) => Math.abs(s.t - (r.start - 0.14)) < 0.02), 'som do movimento');
  }
  // fora dos zooms a câmera volta ao normal
  assert.deepEqual(keyAt(keys, 0.1), { scale: 1, x: 0, y: 0, rot: 0 });
  // menos zooms em "momentos-chave"
  const chave = creatorPlan({ segments: SEGS, dur: 18, face: FACE });
  assert.ok(chave.fx.length <= plan.fx.length);
});

test('perguntas: cartões de alerta empilhados com o visor de gravação (REC + cantos)', () => {
  const alerts = texts.filter((l) => /\?$/.test(l.text));
  assert.deepEqual(alerts.map((l) => l.text), ['o que falar?', 'como transformar em vendas?']);
  assert.ok(alerts[1].y > alerts[0].y, 'empilhados');
  assert.equal(alerts[0].end, alerts[1].end, 'ficam até o fim da pilha');
  assert.deepEqual(texts.filter((l) => l.text === '!' || l.text === '×').map((l) => l.text), ['!', '×']);
  const rec = texts.find((l) => l.text === 'REC');
  assert.ok(rec && Math.abs(rec.start - alerts[0].start) < 0.2);
  // as perguntas não viram tipografia grande (o cartão é o visual delas)
  assert.ok(!texts.some((l) => l.size > 0.03 && l.start >= 12.1 && l.start < 15.5));
  assert.ok(plan.hits.some((h) => Math.abs(h - 12.16) < 0.1), 'a trilha bate na entrada dos alertas');
});

test('sem rosto achado: zoom pelo centro-alto, anel de tamanho normal e texto fora dele', () => {
  const p = creatorPlan({ segments: SEGS, dur: 18, amount: 'muitos' });
  assert.ok(p.layers.length > 20);
  assert.ok(cleanKeys(p.keys).every((k) => Number.isFinite(k.scale)));
  const rings = p.layers.filter((l) => l.shape === 'ellipse' && l.fill === false && l.strokeW < 0.01);
  assert.ok(rings.length >= 1);
  for (const r of rings) {
    assert.ok(r.h <= 0.5, `anel ${r.h}`);
    for (const l of p.layers.filter((t) => t.scene === r.scene && t.text)) {
      const top = l.y - l.size / 2;
      const bot = l.y + l.size / 2;
      assert.ok(bot < r.y - r.h / 2 || top > r.y + r.h / 2, `${l.text} dentro do anel`);
      assert.ok(top > 0.03 && bot < 0.97, `${l.text} fora da tela`);
    }
  }
});
