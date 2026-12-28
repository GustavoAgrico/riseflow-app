import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suggestThemes } from '../../shared/themeSuggest.js';
import { KINETIC_THEMES } from '../../shared/kinetic.js';

const say = (t) => t.split(/(?<=[.?!])\s+/).map((text, i) => ({ start: i * 3, end: i * 3 + 3, text, words: text.split(' ').map((word, j) => ({ word, start: i * 3 + j * 0.2, end: i * 3 + j * 0.2 + 0.2 })) }));
const VENDAS = 'Eu faturei 50 mil reais em 30 dias vendendo pelo WhatsApp. O cliente não compra preço, compra confiança. Aumentei meu lucro em 40% só com isso. Quer vender mais? Comenta aqui.';
const ROTINA = 'Todo mundo começa a manhã com um café bem quente. Depois a gente pega a estrada e dirige até o trabalho. No fim do dia eu corro na praia para descansar.';

test('três visuais que combinam com a fala, com o motivo verdadeiro', () => {
  const first = (t, o) => suggestThemes(say(t), o)[0].id;
  assert.equal(first(VENDAS), 'premium');
  assert.equal(first('Saul queria matar Davi e entrou sozinho na caverna. Davi teve medo, mas poupou o rei. Era noite e havia inveja e perigo.'), 'cinema-escuro');
  assert.equal(first('Hoje eu trago três dicas para dormir melhor. A primeira dica é apagar a luz. O segundo passo é deixar o celular longe.'), 'minimalista');
  assert.equal(first('Você precisa parar de esperar a motivação. Disciplina é fazer mesmo sem vontade. Acredite no seu sonho e não desista.'), 'fantasma');
  assert.equal(first(ROTINA, { people: 2 }), 'podcast');
  for (const t of [VENDAS, ROTINA]) {
    const l = suggestThemes(say(t));
    assert.ok(l.length >= 2 && l.length <= 3);
    assert.ok(l.every((x) => KINETIC_THEMES[x.id] && x.why));
    assert.equal(new Set(l.map((x) => x.id)).size, l.length);
  }
  assert.ok(!suggestThemes(say(ROTINA)).some((x) => /número|dinheiro|digital/.test(x.why)), 'não inventa motivo');
  assert.deepEqual(suggestThemes(say('Oi, tudo bem?')), [], 'fala curta demais: sem palpite');
  assert.deepEqual(suggestThemes(null), []);
});
