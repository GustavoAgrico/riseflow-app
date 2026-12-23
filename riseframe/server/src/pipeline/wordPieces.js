/** Texto → números do vocabulário (WordPiece do BERT multilíngue), com [CLS] e [SEP]. Puro. */
export function wordPieces(text, vocab, max = 128) {
  const unk = vocab.get('[UNK]');
  const out = [vocab.get('[CLS]')];
  for (const w of String(text || '').normalize('NFC').match(/[\p{L}\p{M}\p{N}]+|[^\s\p{L}\p{M}\p{N}]/gu) || []) {
    const got = [];
    for (let i = 0; i < w.length;) {
      let j = w.length;
      let id;
      for (; j > i; j--) { id = vocab.get((i ? '##' : '') + w.slice(i, j)); if (id !== undefined) break; }
      if (id === undefined) { got.length = 0; got.push(unk); break; }
      got.push(id);
      i = j;
    }
    out.push(...got);
  }
  return [...out.slice(0, max - 1), vocab.get('[SEP]')];
}
