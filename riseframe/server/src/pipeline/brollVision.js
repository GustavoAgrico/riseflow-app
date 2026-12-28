// B-roll com CONTEXTO: o Claude (com visão) olha as miniaturas dos candidatos junto com a frase
// que está sendo falada naquele momento e escolhe a imagem que mostra o que a pessoa diz — ou
// nenhuma (melhor sem B-roll do que uma imagem fora de contexto). Só roda com a chave da
// Anthropic no servidor (no app de PC ligado à conta, roda no site, na busca pela conta).
import { askClaude, parseJsonLoose } from './llm.js';
import { makeLogger } from '../logger.js';

const log = makeLogger('broll-visao');
const TYPES = { 'image/jpeg': 'image/jpeg', 'image/jpg': 'image/jpeg', 'image/png': 'image/png', 'image/webp': 'image/webp', 'image/gif': 'image/gif' };

/** Dá para usar a visão? (chave da Anthropic aqui, ou o Claude da conta do site, no app de PC) */
export const visionReady = (cfg) => Boolean(cfg?.anthropicKey || (cfg?.remoteServer && cfg?.remoteToken));

/** Texto falado em volta do momento (para o Claude saber o contexto). Puro. */
export function momentText(segments, m, { before = 1.2, after = 0.8, max = 220 } = {}) {
  const a = Number(m.start) - before;
  const b = Number(m.end) + after;
  const words = (segments || []).flatMap((s) => s.words || [])
    .filter((w) => !w.removed && Number(w.end) > a && Number(w.start) < b)
    .map((w) => String(w.word || '').trim()).filter(Boolean);
  return words.join(' ').slice(0, max);
}

export const VISION_SYSTEM = `Você escolhe o B-roll (imagem de apoio) de um vídeo falado (Reels/Shorts).
Recebe a FRASE que a pessoa está falando naquele momento, a busca usada e as miniaturas numeradas.
Escolha a imagem que mostra CONCRETAMENTE o que a frase diz NAQUELE CONTEXTO (o sentido da frase inteira, não uma palavra solta), combinando com o assunto do vídeo.
Recuse (pick 0) se nenhuma tem a ver: imagem abstrata/aleatória, assunto diferente, desenho, ilustração, pintura ou quadrinho (salvo se a busca pede isso), texto, título, legenda ou marca d'água na imagem, capa de vídeo, alguém pregando, dando aula ou falando para a câmera, pessoa em situação que contradiz a fala, qualidade ruim.
Responda só com JSON: {"pick": número da imagem (1..N) ou 0, "why": "motivo curto"}`;

async function thumbB64(url, fetchFn) {
  try {
    const r = await fetchFn(url, { signal: AbortSignal.timeout(8000), headers: { Accept: 'image/*' } });
    if (!r.ok) return null;
    const type = TYPES[String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()];
    if (!type) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 500 || buf.length > 1_500_000) return null;
    return { type, data: buf.toString('base64') };
  } catch {
    return null;
  }
}

/**
 * Reordena os candidatos pelo que o Claude vê. `cands` já vem na ordem de relevância do texto.
 * @returns {Promise<{used:boolean, none?:boolean, cands:Array, why?:string}>}
 */
export async function visionRank(cands, { text = '', query = '', cfg, fetchFn = fetch, ask = askClaude, max = 5 } = {}) {
  const list = (cands || []).slice(0, max);
  if (!visionReady(cfg) || !text || list.length < 1) return { used: false, cands };
  const imgs = await Promise.all(list.map((c) => thumbB64(c.thumb || c.link, fetchFn)));
  const shown = list.map((c, i) => ({ c, img: imgs[i] })).filter((x) => x.img);
  if (!shown.length) return { used: false, cands };
  const content = [{ type: 'text', text: `Frase falada: "${text}"\nBusca usada: ${query}\nImagens: ${shown.length}` }];
  shown.forEach((x, i) => content.push({ type: 'text', text: `Imagem ${i + 1}:` }, { type: 'image', source: { type: 'base64', media_type: x.img.type, data: x.img.data } }));
  try {
    const out = parseJsonLoose(await ask(VISION_SYSTEM, content, cfg, { maxTokens: 400, task: 'analyze', timeoutMs: 45_000 }));
    const pick = Math.round(Number(out?.pick));
    if (!Number.isFinite(pick)) return { used: false, cands };
    if (pick === 0) { log.info(`nenhuma imagem combina com "${text.slice(0, 60)}" (${out?.why || ''})`); return { used: true, none: true, cands: [], why: String(out?.why || '').slice(0, 160) }; }
    const chosen = shown[pick - 1]?.c;
    if (!chosen) return { used: false, cands };
    return { used: true, none: false, cands: [chosen, ...cands.filter((c) => c !== chosen)], why: String(out?.why || '').slice(0, 160) };
  } catch (e) {
    log.warn(`visão do B-roll: ${e.message}`);
    return { used: false, cands };
  }
}
