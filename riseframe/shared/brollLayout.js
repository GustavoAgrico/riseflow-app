// A tela de cada B-roll (v1.161): cheia, dividida (a pessoa continua na outra metade) ou cartão, POR MOMENTO. Antes
// valia uma escolha só para o vídeo inteiro. "Variado" alterna sozinho, e a pessoa troca qualquer um na timeline. Puro:
// a prévia e o vídeo final fazem a mesma conta.
export const BROLL_LAYOUT_IDS = ['fullscreen', 'top', 'bottom', 'cartoes'];
export const BROLL_LAYOUT_NAMES = { fullscreen: 'Tela cheia', top: 'Dividida, você embaixo', bottom: 'Dividida, você em cima', cartoes: 'Cartão' };
export const isSplitLayout = (l) => l === 'top' || l === 'bottom';
/** Escolha geral que o editor e o servidor aceitam ("variado" + as quatro). */
export const cleanBrollLayout = (l, d = 'fullscreen') => (l === 'variado' || BROLL_LAYOUT_IDS.includes(l) ? l : d);

/**
 * A tela de cada momento, na ordem do vídeo. `list`: [{ start, end, layout? }]; `sel`: a escolha geral.
 * No "variado": a primeira enche a tela; imagem de até 2,2 s também (não dá tempo de ler duas); a de 4,5 s ou mais
 * divide (a pessoa não some por muito tempo); no resto, alterna. Nunca três iguais seguidas. O que a pessoa
 * escolheu para um momento vale sempre. → ['fullscreen', 'top', …]
 */
export function layoutsFor(list, sel = 'fullscreen') {
  const order = (list || []).map((m, i) => ({ m, i })).filter((x) => x.m).sort((a, b) => a.m.start - b.m.start);
  const out = (list || []).map(() => null);
  const hist = [];
  for (const { m, i } of order) {
    let l = BROLL_LAYOUT_IDS.includes(m.layout) ? m.layout : null;
    if (!l && sel !== 'variado') l = BROLL_LAYOUT_IDS.includes(sel) ? sel : 'fullscreen';
    if (!l) {
      const len = m.end - m.start;
      const prev = hist[hist.length - 1];
      const twice = prev && hist[hist.length - 2] === prev;
      const flip = prev === 'fullscreen' ? 'top' : 'fullscreen';
      const want = !prev ? 'fullscreen' : len <= 2.2 ? 'fullscreen' : len >= 4.5 ? 'top' : flip;
      l = twice && want === prev ? flip : want;
    }
    out[i] = l;
    hist.push(l);
  }
  return out;
}
