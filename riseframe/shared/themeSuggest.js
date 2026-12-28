// Três visuais de motion que combinam com o vídeo (v1.157): são 23, e a pessoa não tem como saber qual usar.
// Olha a fala inteira (números, objetos, perguntas, tom, assunto, quantas pessoas) e diz o porquê. Puro.
import { conceptsIn } from './sceneElements.js';
import { phraseMood } from './motionStyles.js';

const RX = {
  money: /\b(r\$|reais|dinheiro|preco\w*|lucro\w*|fatur\w*|vend\w*|client\w*|empres\w*|negocio\w*|marketing|invest\w*|mercado|receita)\b/g,
  faith: /\b(deus|jesus|cristo|biblia|fe|oracao|orar|igreja|senhor|pecado|graca|evangelho|davi|moises|salmo\w*|espirito)\b/g,
  dark: /\b(medo|morte|morr\w*|mat(ar|ou|aram)|crime\w*|guerra\w*|misterio\w*|segredo\w*|perigo\w*|sangue|sozinh\w*|trai\w*|inveja|fug\w*)\b/g,
  advice: /\b(voce precisa|voce deve|voce tem que|disciplina|motiva\w*|sonho\w*|desist\w*|acredit\w*|habito\w*|foco|proposito)\b/g,
  tech: /\b(ia|inteligencia artificial|app\w*|aplicativo\w*|software|algoritmo\w*|codigo|dados|automac\w*|robo\w*|tecnolog\w*|site\w*|digital)\b/g,
  news: /\b(noticia\w*|governo|politic\w*|eleic\w*|lei|presidente|historia|seculo|pais|estudo|pesquisa|cientist\w*)\b/g,
  list: /\b(primeir[oa]|segund[oa]|terceir[oa]|dica\w*|passo\w*|erro\w*|motivo\w*|razo(es|ao)|etapa\w*)\b/g,
};
const fold = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/**
 * `segments`: a fala; `people`: quantas pessoas falam, se já se sabe. → [{ id, why }] (até `max`), do melhor
 * para o pior, sem dois da mesma família.
 */
export function suggestThemes(segments, { people = 0, max = 3 } = {}) {
  const words = (segments || []).flatMap((s) => (s.words || []).filter((w) => !w.removed && String(w.word || '').trim()));
  if (words.length < 8) return [];
  const text = fold(words.map((w) => w.word).join(' '));
  // por 100 palavras: vídeo comprido não ganha de curto só pelo tamanho
  const per = 100 / Math.max(40, words.length);
  const n = Object.fromEntries(Object.entries(RX).map(([k, re]) => [k, (text.match(re) || []).length * per]));
  const nums = words.filter((w) => /\d/.test(w.word)).length * per;
  const asks = (text.match(/\?/g) || []).length * per;
  const things = conceptsIn(words);
  const moods = (segments || []).map((s) => phraseMood(String(s.text || '')));
  const both = moods.includes('neg') && moods.includes('pos') ? 1 : 0;
  const kinds = Math.min(4, new Set(things.filter((x) => x.real).map((x) => x.real)).size); // objetos diferentes
  // cada estilo: [peso, motivo verdadeiro quando é ele que pesa]
  const S = [
    ['podcast', 'fala', [people >= 2 ? 9 : 0, 'duas pessoas conversando']],
    ['premium', 'escuro', [1.1 * n.money, 'fala de dinheiro e negócio'], [0.8 * nums, 'tem números, que viram contadores']],
    ['neon', 'escuro', [1.2 * n.tech, 'assunto digital, com ícones e gráficos'], [1.4 * both, 'compara o certo e o errado, em verde e vermelho']],
    ['cinema-escuro', 'escuro', [1.2 * n.dark, 'história com tensão']],
    ['monocromo', 'claro', [1.0 * nums, 'tem números, que ganham foto e destaque'], [0.35 * kinds, 'cita objetos, que ganham um holofote']],
    ['minimalista', 'claro', [1.3 * n.list, 'é uma lista de dicas ou passos']],
    ['editorial', 'claro', [0.8 * n.faith, 'mensagem de fé, sem distração']],
    ['fantasma', 'claro', [1.3 * n.advice, 'conselho ou motivação, com a palavra em luz'], [0.5 * n.faith, 'mensagem de fé, com a palavra em luz']],
    ['colagem', 'papel', [kinds >= 2 ? 0.75 * kinds : 0, 'cita objetos que dá para mostrar']],
    ['vox', 'papel', [0.9 * n.news, 'explica uma história ou notícia'], [0.7 * asks, 'faz perguntas e responde']],
    ['criador', 'pessoa', [1.6, 'deixa você na tela, com a câmera chegando perto']],
    ['premium-total', 'mistura', [1.5, 'mistura os estilos: cada trecho ganha o seu']],
  ].map(([id, family, ...parts]) => ({ id, family, score: parts.reduce((t, p) => t + p[0], 0), why: parts.reduce((b, p) => (p[0] > b[0] ? p : b))[1] }))
    .filter((x) => x.score >= 1.4).sort((a, b) => b.score - a.score);
  const out = [];
  for (const x of S) if (out.length < max && !out.some((o) => o.family === x.family)) out.push(x);
  return out.map(({ id, why }) => ({ id, why }));
}
