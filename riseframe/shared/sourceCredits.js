// Créditos do vídeo publicado, num bloco só para colar na descrição do post: imagens de apoio
// (autor, licença e página — o que a habilidade "free-b-roll" pede guardar de cada mídia), música
// do acervo livre e sons reais. Puro: usado pela tela de resultado e conferido nos testes.

const clean = (v) => String(v || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Linhas de crédito das imagens de apoio, sem repetir (mesmo autor e página contam uma vez). */
export function brollCreditLines(items = []) {
  const seen = new Set();
  const out = [];
  for (const it of items || []) {
    const credit = clean(it?.credit);
    if (!credit) continue;
    const page = /^https:\/\//.test(String(it?.page || '')) ? String(it.page) : '';
    const key = `${credit}|${page}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const lic = clean(it?.license);
    out.push([credit, lic && !credit.includes(lic) ? lic : '', page].filter(Boolean).join(' — '));
  }
  return out;
}

/**
 * O bloco de créditos do relatório do vídeo (vazio se nada pede crédito).
 * @returns {{ text: string, sections: Array<{title:string, lines:string[]}> }}
 */
export function creditsOf(report = {}) {
  const sections = [];
  const broll = brollCreditLines(report?.broll?.items);
  if (broll.length) sections.push({ title: 'Imagens de apoio', lines: broll });
  const music = clean(report?.soundtrack?.credit);
  if (music) sections.push({ title: 'Música', lines: [music] });
  // gravações reais (Openverse) e sons da biblioteca online com crédito (sound design v1.146)
  const sfx = [...(report?.sfx?.real?.credits || []), ...(report?.sfx?.design?.credits || [])].map(clean).filter(Boolean);
  if (sfx.length) sections.push({ title: 'Sons', lines: [...new Set(sfx)] });
  const text = sections.map((s) => `${s.title}:\n${s.lines.map((l) => `• ${l}`).join('\n')}`).join('\n\n');
  return { text, sections };
}
