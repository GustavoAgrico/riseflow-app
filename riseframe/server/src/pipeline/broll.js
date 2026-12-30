import path from 'node:path';
import fs from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline as streamPipeline } from 'node:stream/promises';
import { parseYoutubeUrl } from '../../../shared/youtubeUrl.js';
import { youtubeCandidates, downloadYoutubeScene, hasPicture } from './youtubeScenes.js';
import { cutScene } from './ownScenes.js';
import { geminiImage, imageExt } from './geminiImage.js';
import { geminiAspect, imagePrompt } from '../../../shared/imagePrompt.js';
import { config } from '../config.js';
import { runFfmpeg, x264Fast } from './ffmpeg.js';
import { averageSubjectCenter } from './reframe.js';
import { keyframesVf, momentsZoomVf } from './motion.js';
import { makeLogger } from '../logger.js';
import { detectFaces } from './brollFaces.js';
import { llmConfig } from './llm.js';
import { visionRank, visionReady } from './brollVision.js';
import { WIDE, lookAll, lookReady, onlyGuess } from './brollLook.js';
import { faceFocus } from '../../../shared/brollFocus.js';
import { planMoves } from '../../../shared/photoMove.js';
import { depthOf, photoClip, photoLanes } from './photoDepth.js';
import { fitsReal, isDrawn, realFor } from '../../../shared/bibleReal.js';
import { bibleImagesFor, bibleTitle } from '../../../shared/bibleLibrary.js';
import { elementFile } from './elements.js';
import { brollLimit, fitsScene } from '../../../shared/bibleStories.js';
import { BROLL_LAYOUT_IDS, cleanBrollLayout, isSplitLayout, layoutsFor } from '../../../shared/brollLayout.js';
import { splitPersonCrop, splitFaceFor, splitFaceInWindow } from '../../../shared/splitFrame.js';

const log = makeLogger('broll');

// Toda chamada externa tem prazo: um banco de imagens lento ou fora do ar não pode
// deixar o vídeo parado em "Inserindo B-roll" (acontecia — fetch sem timeout).
const API_TIMEOUT_MS = 12000;
const http = (url, opts = {}, ms = API_TIMEOUT_MS) => fetch(url, { ...opts, signal: AbortSignal.timeout(ms) });

/**
 * Escolhe um item entre os `top` primeiros candidatos (relevância) de forma
 * aleatória — dá VARIEDADE (não pega sempre o mesmo 1º resultado) sem perder o
 * contexto. Puro/exportado para teste.
 */
/**
 * Momentos de B-roll fora das cenas de motion (as cenas cobrem a tela inteira: o B-roll
 * dentro delas não aparece). Sai o momento que tem mais de 0,4 s (ou 30%) dentro de uma cena.
 */
export function brollOutsideScenes(moments, scenes) {
  const list = Array.isArray(scenes) ? scenes : [];
  return (moments || []).filter((m) => {
    const a = Number(m.start);
    const b = Number(m.end);
    const inside = list.reduce((acc, sc) => acc + Math.max(0, Math.min(b, Number(sc.end)) - Math.max(a, Number(sc.start))), 0);
    return !(inside > 0.4 || inside > (b - a) * 0.3);
  });
}

/**
 * Recorta as cenas de motion nas janelas dadas: a cena vira duas (antes e depois), as batidas
 * que começam dentro da janela saem e as que entram nela são encurtadas. Partes curtas somem. Puro.
 */
export function carveScenes(scenes, windows) {
  let out = Array.isArray(scenes) ? scenes : [];
  for (const w of windows || []) {
    const next = [];
    for (const sc of out) {
      // motion por prompt (cena feita pela pessoa) nunca é recortado pelo B-roll
      if (sc.style === 'prompt' || w.end <= sc.start || w.start >= sc.end) { next.push(sc); continue; }
      for (const [a, b] of [[sc.start, w.start], [w.end, sc.end]]) {
        if (b - a < 1.2) continue;
        const beats = (sc.beats || [])
          .filter((bt) => bt.start >= a - 0.05 && bt.start < b - 0.4)
          .map((bt) => ({ ...bt, start: +Math.max(bt.start, a).toFixed(3), end: +Math.min(bt.end, b).toFixed(3) }))
          .filter((bt) => bt.end - bt.start >= 0.4);
        if (beats.length) next.push({ ...sc, start: +a.toFixed(3), end: +b.toFixed(3), beats });
      }
    }
    out = next;
  }
  return out;
}

/**
 * B-roll junto com o motion. Fica com os momentos de fora das cenas; quando o motion cobre
 * quase o vídeo todo e eles não bastam, usa momentos de dentro e abre espaço na cena naquele
 * trecho (antes o B-roll pedido simplesmente sumia). → { moments, scenes, carved }
 */
export function fitBrollWithScenes(moments, scenes, max) {
  const list = Array.isArray(moments) ? moments : [];
  const outside = brollOutsideScenes(list, scenes);
  const want = Math.min(Math.max(0, Number(max) || 0), list.length);
  const chosen = outside.slice(0, want);
  if (chosen.length >= want || !scenes?.length) return { moments: chosen, scenes, carved: [] };
  const carved = [];
  for (const m of list) {
    if (chosen.length >= want) break;
    if (outside.includes(m)) continue;
    // dentro de um motion por prompt: não (essa cena não abre espaço)
    if ((scenes || []).some((sc) => ['prompt', 'performance'].includes(sc.style) && Math.min(Number(sc.end), Number(m.end)) - Math.max(Number(sc.start), Number(m.start)) > 0.2)) continue;
    // espaço entre um B-roll e outro (pelo menos 1,5 s de motion ou de fala no meio)
    if (chosen.some((c) => Math.min(Number(c.end), Number(m.end)) - Math.max(Number(c.start), Number(m.start)) > -1.5)) continue;
    chosen.push(m);
    carved.push({ start: Number(m.start), end: Number(m.end) });
  }
  chosen.sort((a, b) => Number(a.start) - Number(b.start));
  return { moments: chosen, scenes: carved.length ? carveScenes(scenes, carved) : scenes, carved };
}

export function pickVaried(list, top = 5) {
  if (!list || !list.length) return null;
  const n = Math.min(top, list.length);
  return list[Math.floor(Math.random() * n)];
}

// ── Coerência: o resultado do banco tem a ver com a busca? ─────────────────────────────
// Pexels (nome do vídeo na URL / texto da foto) e Pixabay (etiquetas) descrevem o conteúdo;
// o primeiro resultado nem sempre tem a ver ("mindset brain" → um sol de energia). Pontua cada
// um pelas palavras da busca na descrição e prefere os que batem.
const REL_STOP = new Set(['the', 'and', 'with', 'for', 'from', 'into', 'over', 'that', 'this', 'are', 'its', 'his', 'her', 'their', 'man', 'woman', 'person', 'people', 'free', 'stock', 'video', 'photo', 'image', 'footage', 'de', 'da', 'do', 'das', 'dos', 'com', 'para', 'por', 'uma', 'um', 'que', 'em', 'no', 'na', 'nos', 'nas', 'e', 'o', 'a', 'os', 'as']);
const relWords = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !REL_STOP.has(w));
/** Nome do vídeo/foto na URL do Pexels ("/video/brain-scan-animation-123/" → "brain scan animation"). Puro. */
export function pexelsSlug(url) {
  const m = String(url || '').match(/pexels\.com\/(?:[a-z-]+\/)?(?:video|photo)\/([a-z0-9-]+?)(?:-\d+)?\/?$/i);
  return m ? m[1].replace(/-/g, ' ') : '';
}
/** Quantas palavras da busca aparecem na descrição (por radical: "work" ↔ "worker"). Puro. */
export function relevanceScore(desc, query) {
  const d = relWords(desc);
  if (!d.length) return null; // sem descrição: não dá para saber
  const q = [...new Set(relWords(query))];
  const stem = (w) => w.slice(0, Math.max(4, Math.min(6, w.length - 2)));
  return q.filter((w) => d.some((x) => x.startsWith(stem(w)) || w.startsWith(x.slice(0, Math.max(4, x.length - 2))))).length;
}
/**
 * Ordena os candidatos pela coerência com a busca (estável). Banco de vídeo/foto (Pexels,
 * Pixabay) com descrição que não tem NADA a ver sai da lista — melhor sem B-roll do que uma
 * imagem aleatória; Google/Wikimedia (buscas por nome/frase) só reordenam. Puro.
 */
export function rankByRelevance(cands, query) {
  const scored = (cands || []).map((c, i) => ({ c, i, s: relevanceScore(c.desc, query) }));
  const strict = (c) => c.source === 'pexels' || c.source === 'pixabay';
  const kept = scored.filter((x) => !(x.s === 0 && strict(x.c)));
  return kept.sort((a, b) => (b.s ?? 0.5) - (a.s ?? 0.5) || a.i - b.i).map((x) => ({ ...x.c, score: x.s }));
}
/** Para a tela de revisão: todos os candidatos, os mais coerentes primeiro (nada some). Puro. */
export function sortByRelevance(cands, query) {
  return (cands || []).map((c, i) => ({ c, i, s: relevanceScore(c.desc, query) }))
    .sort((a, b) => (b.s ?? 0.5) - (a.s ?? 0.5) || a.i - b.i).map((x) => ({ ...x.c, score: x.s }));
}

/**
 * Escolhe o melhor arquivo de vídeo de um resultado do Pexels: mp4 com altura
 * mais próxima do alvo, sem passar muito da resolução (evita baixar 4K à toa).
 * Puro/exportado para teste.
 */
export function pickBestVideoFile(files, targetH) {
  const mp4 = (files || []).filter((f) => f.file_type === 'video/mp4' && f.link && f.height);
  if (!mp4.length) return null;
  const cap = targetH * 1.4;
  const scored = mp4
    .map((f) => ({ f, over: f.height > cap ? f.height - cap : 0, dist: Math.abs(f.height - targetH) }))
    .sort((a, b) => a.over - b.over || a.dist - b.dist);
  return scored[0].f;
}

/**
 * Escolhe a melhor URL de foto do Pexels: a maior versão disponível.
 * Puro/exportado para teste.
 */
export function pickBestPhotoFile(src) {
  if (!src) return null;
  return src.original || src.large2x || src.large || src.medium || null;
}

/**
 * Escolhe a 1ª imagem ainda não usada de um resultado do Openverse.
 * Puro/exportado para teste.
 * @returns {{id:string, link:string}|null}
 */
export function pickOpenverseHit(items, usedIds) {
  for (const item of items || []) {
    const link = item.url; // URL direta do arquivo de imagem
    if (!link || !/^https?:\/\//i.test(link)) continue;
    const id = `o${item.id || link}`;
    if (usedIds.has(id)) continue;
    return { id, link };
  }
  return null;
}

/**
 * Geometria do enquadramento no rosto: cobre a região e centraliza o crop no ponto
 * de foco (0–1), com zoom opcional. Garante que o crop cabe (head nunca cortada
 * porque o foco fica dentro dos limites). Puro/exportado para teste.
 * @returns {{scaledW:number, scaledH:number, cropX:number, cropY:number}}
 */
/**
 * Enquadra o B-roll na região (cobre sem distorcer). Com o ajuste do usuário, amplia
 * (zoom 1–2.5) e posiciona o recorte no ponto de foco (fx/fy 0–1). Puro/testável.
 */
export function brollFrameVf(regionW, regionH, c = {}) {
  const z = Math.min(2.5, Math.max(1, Number(c.zoom) || 1));
  const fx = Math.min(1, Math.max(0, Number.isFinite(Number(c.fx)) ? Number(c.fx) : 0.5));
  // Sem foco definido: com zoom, o recorte fica um pouco acima do centro (folga de cabeça).
  // Centro (0,5) cortava o topo da cabeça de quem aparece no B-roll quando há zoom.
  const fy = Math.min(1, Math.max(0, Number.isFinite(Number(c.fy)) ? Number(c.fy) : (z > 1 ? 0.3 : 0.5)));
  const even = (n) => Math.max(2, Math.round(n / 2) * 2);
  const sw = even(regionW * z);
  const sh = even(regionH * z);
  return `scale=${sw}:${sh}:force_original_aspect_ratio=increase,crop=${regionW}:${regionH}:(iw-ow)*${fx.toFixed(3)}:(ih-oh)*${fy.toFixed(3)}`;
}

export function faceCropGeometry(inW, inH, regionW, regionH, focus = {}, zoom = 1, headroom = 0) {
  const base = Math.max(regionW / inW, regionH / inH);
  const s = base * Math.min(2.5, Math.max(1, zoom));
  const scaledW = Math.max(regionW, Math.round(inW * s));
  const scaledH = Math.max(regionH, Math.round(inH * s));
  const fx = Math.min(1, Math.max(0, Number.isFinite(focus.x) ? focus.x : 0.5));
  const fy = Math.min(1, Math.max(0, Number.isFinite(focus.y) ? focus.y : 0.4));
  const cropX = Math.round(Math.min(Math.max(fx * scaledW - regionW / 2, 0), scaledW - regionW));
  // headroom: fração da metade a mais de espaço acima do foco (o centro do rosto fica abaixo da cabeça)
  const cropY = Math.round(Math.min(Math.max(fy * scaledH - regionH / 2 - headroom * regionH, 0), scaledH - regionH));
  return { scaledW, scaledH, cropX, cropY };
}


// ─── Mais bancos gratuitos ────────────────────────────────────────────────
const UA = { 'User-Agent': 'Riseframe/1.0 (editor de video; contato no site)', Accept: 'application/json' };

/**
 * PIXABAY (vídeos + fotos, licença Pixabay: uso comercial livre, sem atribuição).
 * Precisa de chave grátis (PIXABAY_API_KEY). Puro em relação ao formato da resposta.
 */
export async function pixabayCandidates(query, { key, orientation = 'portrait', limit = 6, targetH = 1280, lang = '' } = {}) {
  if (!key) return [];
  const out = [];
  // Busca digitada pela pessoa vem em português (lang=pt); a automática já vem em inglês.
  const q = encodeURIComponent(query) + (lang ? `&lang=${lang}` : '');
  const rv = await http(`https://pixabay.com/api/videos/?key=${encodeURIComponent(key)}&q=${q}&per_page=${Math.max(3, limit)}&safesearch=true`);
  if (rv.ok) {
    const d = await rv.json();
    for (const h of d.hits || []) {
      const v = h.videos || {};
      // tamanho mais próximo do alvo sem baixar 4K à toa
      const sizes = ['tiny', 'small', 'medium', 'large'].map((k) => v[k]).filter((f) => f?.url);
      const pick = sizes.find((f) => (f.height || 0) >= targetH * 0.7) || sizes[sizes.length - 1];
      if (!pick) continue;
      const thumb = v.medium?.thumbnail || v.small?.thumbnail || v.tiny?.thumbnail || (h.picture_id ? `https://i.vimeocdn.com/video/${h.picture_id}_640x360.jpg` : null);
      out.push({ id: `px${h.id}`, link: pick.url, thumb: thumb || pick.url, kind: 'video', source: 'pixabay', credit: h.user ? `Pixabay · ${h.user}` : 'Pixabay', desc: String(h.tags || ''), ...licenseOf('pixabay', h.pageURL) });
    }
  }
  const orient = orientation === 'portrait' ? 'vertical' : 'horizontal';
  const rp = await http(`https://pixabay.com/api/?key=${encodeURIComponent(key)}&q=${q}&image_type=photo&orientation=${orient}&per_page=${Math.max(3, limit)}&safesearch=true`);
  if (rp.ok) {
    const d = await rp.json();
    for (const h of d.hits || []) {
      const link = h.largeImageURL || h.webformatURL;
      if (link) out.push({ id: `pi${h.id}`, link, thumb: h.webformatURL || h.previewURL || link, kind: 'image', source: 'pixabay', credit: h.user ? `Pixabay · ${h.user}` : 'Pixabay', desc: String(h.tags || ''), ...licenseOf('pixabay', h.pageURL) });
    }
  }
  return out;
}

// Licenças que NÃO servem para vídeo publicado/comercial.
const BAD_LICENSE = /\b(NC|ND)\b|non-?commercial|no ?deriv|fair use/i;

/**
 * WIKIMEDIA COMMONS (fotos e vídeos de licença livre; grátis e sem chave). Só entram
 * arquivos com licença livre para uso comercial (CC0, domínio público, CC BY, CC BY-SA).
 * `kind`: 'image' | 'video'.
 */
export async function wikimediaCandidates(query, { kind = 'image', limit = 6 } = {}) {
  // 'logo': desenhos (SVG) — o Commons devolve uma versão PNG pronta para o quadro
  const logo = kind === 'logo';
  const filter = kind === 'video' ? 'filetype:video' : logo ? 'filetype:drawing' : 'filetype:bitmap';
  const params = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', origin: '*',
    generator: 'search', gsrsearch: `${query} ${filter}`, gsrnamespace: '6', gsrlimit: String(Math.max(4, limit * 2)),
    prop: 'imageinfo', iiprop: 'url|mime|size|extmetadata', iiurlwidth: kind === 'video' ? '640' : '1600',
  });
  const r = await http(`https://commons.wikimedia.org/w/api.php?${params}`, { headers: UA });
  if (!r.ok) return [];
  const d = await r.json();
  const pages = Array.isArray(d.query?.pages) ? d.query.pages : Object.values(d.query?.pages || {});
  const out = [];
  for (const pg of pages.sort((a, b) => (a.index || 0) - (b.index || 0))) {
    const ii = pg.imageinfo?.[0];
    if (!ii?.url) continue;
    const lic = ii.extmetadata?.LicenseShortName?.value || '';
    if (!lic || BAD_LICENSE.test(lic)) continue;
    const isVideo = /^video\//.test(ii.mime || '') || /\.(webm|ogv|mp4)$/i.test(ii.url);
    if ((kind === 'video') !== isVideo) continue;
    const svg = /^image\/svg/.test(ii.mime || '');
    if (logo) {
      if (!(svg || /^image\/png/.test(ii.mime || '')) || !ii.thumburl) continue;
    } else {
      if (!isVideo && !/^image\/(jpeg|png|webp)/.test(ii.mime || '')) continue; // sem SVG/TIFF/GIF
      if (!isVideo && (ii.width || 0) < 640) continue; // pequena demais para o quadro
    }
    if (isVideo && (ii.size || 0) > 60e6) continue; // original enorme (4K): demoraria a baixar e processar
    const artist = String(ii.extmetadata?.Artist?.value || '').replace(/<[^>]+>/g, '').trim().slice(0, 60);
    // Foto: a versão de 1600 px (a original pode ter 8000 px e dezenas de MB).
    out.push({ id: `w${pg.pageid}`, link: isVideo ? ii.url : (ii.thumburl || ii.url), thumb: ii.thumburl || ii.url, kind: isVideo ? 'video' : 'image', source: 'wikimedia', credit: `${lic}${artist ? ` · ${artist}` : ''} · Wikimedia Commons`, desc: String(pg.title || '').replace(/^File:|\.[a-z0-9]+$/gi, ''), ...(logo ? { logo: true } : {}), license: lic, ...(ii.descriptionurl ? { page: ii.descriptionurl } : {}) });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Fonte efetiva do B-roll: a escolhida, se disponível; senão a mistura de todas.
 * Puro/exportado para teste.
 */
/** Credenciais do "Google Imagens": API do Google (CSE) e/ou Serper e/ou Brave. */
export function googleConfig() {
  return {
    key: config.broll.googleImagesKey,
    cx: config.broll.googleImagesCx,
    unrestricted: config.broll.googleImagesUnrestricted,
    serperKey: config.broll.serperKey,
    braveKey: config.broll.braveKey,
  };
}
export const googleReady = (g) => Boolean((g?.key && g?.cx) || g?.serperKey || g?.braveKey);

// Só https (o render só baixa https) e nada de ícone/animação.
const isPhotoUrl = (u) => /^https:\/\/\S+$/i.test(u || '') && !/\.(svg|gif)(\?|$)/i.test(u);

/**
 * Busca de imagens na web para o "Google Imagens", na ordem: API do Google (quem já tem a
 * chave; fecha em 2027), Serper (resultados do Google Imagens) e Brave Search. Em
 * português do Brasil (as buscas da IA vêm no idioma da fala). Só fotos, sem as pequenas.
 */
export async function googleImageCandidates(query, google, limit = 6, { minWidth = 500 } = {}) {
  const out = [];
  const want = Math.max(limit * 2, 10);
  if (google.key && google.cx) {
    const params = new URLSearchParams({ key: google.key, cx: google.cx, q: query, searchType: 'image', num: String(Math.min(10, want)), safe: 'active', imgType: 'photo', imgSize: 'xlarge' });
    if (!google.unrestricted) params.set('rights', 'cc_publicdomain,cc_attribute,cc_sharealike');
    const res = await http(`https://www.googleapis.com/customsearch/v1?${params}`).catch(() => null);
    if (res?.ok) {
      const d = await res.json();
      for (const it of d.items || []) {
        if (isPhotoUrl(it.link)) out.push({ id: `g${it.link}`, link: it.link, thumb: it.image?.thumbnailLink || it.link, kind: 'image', source: 'google', desc: String(it.title || '') });
      }
    }
  }
  if (!out.length && google.serperKey) {
    const res = await http('https://google.serper.dev/images', {
      method: 'POST',
      headers: { 'X-API-KEY': google.serperKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: query, gl: 'br', hl: 'pt-br', num: want }),
    }).catch(() => null);
    if (res?.ok) {
      const d = await res.json();
      for (const it of d.images || []) {
        if (!isPhotoUrl(it.imageUrl) || (it.imageWidth && it.imageWidth < minWidth)) continue;
        out.push({ id: `g${it.imageUrl}`, link: it.imageUrl, thumb: it.thumbnailUrl || it.imageUrl, kind: 'image', source: 'google', credit: it.domain || it.source || null, desc: String(it.title || '') });
      }
    } else if (res) log.warn(`Serper respondeu ${res.status}`);
  }
  if (!out.length && google.braveKey) {
    const params = new URLSearchParams({ q: query, count: String(Math.min(50, want)), country: 'BR', search_lang: 'pt-br', safesearch: 'strict' });
    const res = await http(`https://api.search.brave.com/res/v1/images/search?${params}`, {
      headers: { Accept: 'application/json', 'X-Subscription-Token': google.braveKey },
    }).catch(() => null);
    if (res?.ok) {
      const d = await res.json();
      for (const it of d.results || []) {
        const link = it.properties?.url || it.url;
        if (!isPhotoUrl(link)) continue;
        out.push({ id: `g${link}`, link, thumb: it.thumbnail?.src || link, kind: 'image', source: 'google', credit: it.source || null, desc: String(it.title || '') });
      }
    } else if (res) log.warn(`Brave Search respondeu ${res.status}`);
  }
  return out.slice(0, want);
}

/**
 * App de PC sem chaves de banco de imagens: as buscas vão pela conta do site, que tem as
 * chaves (Pexels, Pixabay, Google) — então qualquer fonte escolhida vale e quem decide é o site.
 */
export function searchesViaSite({ apiKey, pixabayKey, googleReady } = {}) {
  return Boolean(config.account.server) && !apiKey && !pixabayKey && !googleReady;
}

/**
 * Fonte que vai ser usada. A escolha da pessoa vale ao pé da letra: "Google" busca SÓ no
 * Google (antes, sem a chave do Google neste servidor, virava "Tudo" e vinha Pexels,
 * Pixabay e Wikimedia junto). No app de PC sem a chave local, a busca daquela fonte vai
 * pela conta do site. Só sem chave em lugar nenhum é que cai na mistura.
 */
export function resolveSource(wanted, { apiKey, pixabayKey, googleReady } = {}) {
  if (searchesViaSite({ apiKey, pixabayKey, googleReady }) && ['pexels', 'pixabay', 'google', 'wikimedia', 'mix'].includes(wanted)) return wanted;
  const site = Boolean(config.account.server);
  if (wanted === 'pexels') return apiKey || site ? 'pexels' : 'mix';
  if (wanted === 'pixabay') return pixabayKey || site ? 'pixabay' : 'mix';
  if (wanted === 'google') return googleReady || site ? 'google' : 'mix';
  if (wanted === 'unsplash') return config.broll.unsplashKey ? 'unsplash' : 'mix';
  if (wanted === 'gemini') return 'gemini'; // imagens criadas com a chave da pessoa (geminiImage.js)
  if (wanted === 'youtube') return 'youtube'; // cenas com licença Creative Commons (youtubeScenes.js)
  if (['wikimedia', 'mix'].includes(wanted)) return wanted; // NASA/Openverse saíram: viram a mistura
  return 'mix';
}

/** Esta fonte precisa ir pela conta do site (não há a chave dela aqui)? Puro. */
export function needsSite(source, { apiKey, pixabayKey, google } = {}) {
  if (source === 'google') return !googleReady(google);
  if (source === 'pexels') return !apiKey;
  if (source === 'pixabay') return !pixabayKey;
  if (source === 'mix') return !apiKey && !pixabayKey && !googleReady(google);
  return false;
}

/** Busca mais curta para tentar de novo no Google ("carro elétrico na estrada" → "carro elétrico"). Puro. */
export function shorterQuery(query) {
  const w = String(query || '').trim().split(/\s+/).filter(Boolean);
  return w.length > 2 ? w.slice(0, 2).join(' ') : '';
}

/** Extensão do arquivo a partir da URL (para o FFmpeg reconhecer webm/ogv/png…). */
export function extOf(url, isImage) {
  const m = String(url || '').split('?')[0].match(/\.([a-z0-9]{2,4})$/i);
  const e = m ? m[1].toLowerCase() : '';
  if (isImage) return ['jpg', 'jpeg', 'png', 'webp'].includes(e) ? e : 'jpg';
  return ['mp4', 'webm', 'ogv', 'mov', 'm4v'].includes(e) ? e : 'mp4';
}

/**
 * Candidatos para um NOME citado (marca, pessoa, lugar…): a imagem daquilo, não uma cena
 * genérica. Marca → logo (Google Imagens e os logos do Wikimedia Commons); pessoa/lugar →
 * foto pelo nome. Os bancos de vídeo (Pexels/Pixabay) só completam se faltar.
 * Google só entra quando a fonte permite (Tudo ou Google).
 */
async function entityCandidates(query, opts) {
  const { source, google, limit = 6 } = opts;
  const brand = opts.entity === 'brand';
  const name = brand ? query.replace(/\s+logo$/i, '').trim() : query;
  // Escolheu "Google": só o Google (sem Wikimedia nem os bancos de vídeo)
  if (source === 'google') {
    if (!googleReady(google)) return [];
    let out = await googleImageCandidates(brand ? `${name} logo` : name, google, limit, { minWidth: brand ? 250 : 500 }).catch(() => []);
    if (!out.length && brand) out = await googleImageCandidates(name, google, limit, { minWidth: 250 }).catch(() => []);
    return out.map((c) => (brand ? { ...c, logo: true } : c));
  }
  const useGoogle = (source === 'mix' || source === 'google') && googleReady(google);
  const safe = (p) => p.catch((err) => { log.warn(`busca de "${query}": ${err.message}`); return []; });
  const lists = await Promise.all([
    useGoogle ? safe(googleImageCandidates(brand ? `${name} logo` : name, google, limit, { minWidth: brand ? 250 : 500 })) : [],
    brand ? safe(wikimediaCandidates(`${name} logo`, { kind: 'logo', limit: 3 })) : safe(wikimediaCandidates(name, { kind: 'image', limit: 4 })),
  ]);
  const out = lists.flat().map((c) => (brand && c.kind === 'image' ? { ...c, logo: true } : c));
  // pouco resultado: os bancos de vídeo pelo nome (ex.: "Nike" traz tênis da marca)
  if (out.length < 2) out.push(...await brollCandidates(name, { ...opts, entity: null, noRemote: true }));
  const seen = new Set();
  return out.filter((c) => !seen.has(c.id) && seen.add(c.id)).slice(0, Math.max(limit, 9));
}

/**
 * Lista VÁRIOS candidatos de B-roll para uma busca (para a tela de revisão do
 * usuário escolher/trocar). Não baixa nada — só devolve links + miniaturas.
 * @returns {Promise<Array<{id:string, link:string, thumb:string, kind:'image'|'video'}>>}
 */
/**
 * Licença e página de cada banco (o crédito do vídeo publicado leva os dois: quem fez, onde está e
 * em que termos — como pede a habilidade "free-b-roll"). Puro.
 */
export const STOCK_LICENSES = {
  pexels: 'Licença Pexels: uso comercial livre (crédito ao Pexels e ao autor é bem-vindo)',
  pixabay: 'Licença Pixabay: uso comercial livre, sem atribuição obrigatória',
  unsplash: 'Licença Unsplash: uso comercial livre (crédito ao fotógrafo no Unsplash)',
};
export function licenseOf(source, page) {
  return { license: STOCK_LICENSES[source] || null, ...(typeof page === 'string' && /^https:\/\//.test(page) ? { page } : {}) };
}

/**
 * UNSPLASH (fotos; licença Unsplash: uso comercial livre). Precisa de UNSPLASH_ACCESS_KEY. A foto
 * escolhida avisa o Unsplash pelo `download_location` (regra da API) — ver `pingUnsplash`.
 */
export async function unsplashCandidates(query, { key, orientation = 'portrait', limit = 6, fetchFn = http } = {}) {
  if (!key) return [];
  const orient = orientation === 'portrait' ? 'portrait' : 'landscape';
  const r = await fetchFn(`https://api.unsplash.com/search/photos?query=${encodeURIComponent(query)}&per_page=${Math.max(3, Math.min(30, limit))}&orientation=${orient}&content_filter=high`, { headers: { Authorization: `Client-ID ${key}`, 'Accept-Version': 'v1' } });
  if (!r.ok) return [];
  const d = await r.json();
  const out = [];
  for (const p of d.results || []) {
    const link = p.urls?.regular || p.urls?.full;
    if (!link) continue;
    const name = String(p.user?.name || '').slice(0, 60);
    out.push({
      id: `u${p.id}`, link, thumb: p.urls?.small || link, kind: 'image', source: 'unsplash',
      credit: name ? `Foto de ${name} no Unsplash` : 'Unsplash', desc: String(p.alt_description || p.description || ''),
      ...licenseOf('unsplash', p.links?.html),
      ...(typeof p.links?.download_location === 'string' && p.links.download_location.startsWith('https://api.unsplash.com/') ? { ping: p.links.download_location } : {}),
    });
  }
  return out;
}

/** Foto do Unsplash usada no vídeo: avisa o Unsplash (obrigatório pela API). Não trava o vídeo. */
export async function pingUnsplash(ping, key, fetchFn = http) {
  if (!ping || !key || !String(ping).startsWith('https://api.unsplash.com/')) return false;
  try {
    const r = await fetchFn(ping, { headers: { Authorization: `Client-ID ${key}`, 'Accept-Version': 'v1' } });
    return Boolean(r.ok);
  } catch {
    return false;
  }
}

/** As cenas da biblioteca do app para um momento bíblico (a dele primeiro), no formato das opções dos bancos. */
export const libraryCandidates = (bible) => (bible ? bibleImagesFor(bible) : []).map((id) => libraryCandidate(id)).filter(Boolean);
export function libraryCandidate(id) {
  const file = elementFile(`biblia/${id}`);
  const url = `/api/elements/biblia/${id}.jpg`;
  return file ? { id: `biblia:${id}`, element: `biblia/${id}`, kind: 'image', source: 'biblia', link: url, thumb: url, desc: bibleTitle(id), credit: BIBLE_CREDIT, file } : null;
}
export const BIBLE_CREDIT = 'Cena da biblioteca do Riseframe (criada com IA)';

/**
 * Momento da Bíblia, sempre com imagem REAL (nada de desenho, pintura ou animação):
 *  1. filmagem/foto de época da coisa concreta daquele momento (shared/bibleReal.js), dos bancos;
 *  2. o que cita a passagem na fonte escolhida. O YouTube fica por último: o título diz "Davi e Saul" e o
 *     vídeo é um pastor com slide, letra de música ou capa — só entra sozinho se a IA olhou e aprovou.
 * O que não passa no filtro fica de fora: melhor o rosto do que uma imagem sem sentido.
 */
export async function bibleCandidates(m, opts = {}) {
  const { context, entity, ...rest } = opts;
  const real = realFor(m.query);
  const drop = (e) => { log.warn(`cena bíblica "${m.query}": ${e.message}`); return []; };
  const [named, props] = await Promise.all([
    brollCandidates(m.query, { ...rest, plain: true }).catch(drop),
    real ? brollCandidates(real.q, { ...rest, source: ['youtube', 'wikimedia'].includes(rest.source) ? 'mix' : rest.source, ...(rest.limit > 12 ? {} : { context: bibleContext(m) }) }).catch(drop) : [],
  ]);
  // o acervo do Wikimedia para estes nomes é quase todo pintura, e o título nem sempre avisa
  const paintings = (c) => c.source === 'wikimedia' && c.kind !== 'video';
  const vids = (l) => [...l.filter((c) => c.kind === 'video'), ...l.filter((c) => c.kind !== 'video')];
  const seen = new Set();
  const cites = named.filter((c) => c.desc && !paintings(c) && !isDrawn(c.desc) && fitsScene(c.desc, m));
  const out = [
    ...cites.filter((c) => c.source !== 'youtube'),
    ...vids(props.filter((c) => !paintings(c) && fitsReal(c.desc, real))),
    ...cites.filter((c) => c.source === 'youtube').map((c) => ({ ...c, unseen: true })),
  ].filter((c) => !seen.has(c.id) && seen.add(c.id));
  if (named.ytError) out.ytError = named.ytError;
  return out;
}
/** O que a visão da IA confere na imagem de um momento bíblico. */
const bibleContext = (m) => `Cena da Bíblia: ${m.queryPt || m.query}. Só filmagem ou foto realista de época; recuse desenho, pintura e qualquer coisa moderna.`;

export async function brollCandidates(query, opts = {}) {
  const { source, apiKey, google, pixabayKey, unsplashKey = config.broll.unsplashKey, orientation = 'portrait', targetH = 1280, limit = 6, unrestricted = false, lang = '' } = opts;
  // App de PC sem chaves de banco de imagens: a busca vai pela conta do site (Pexels,
  // Pixabay, Google com as chaves do servidor). Se não der, segue com o acervo livre.
  if (config.account.server && !opts.noRemote && needsSite(source, { apiKey, pixabayKey, google })) {
    try {
      const { jobAccountToken, fetchWaking } = await import('../account.js');
      const token = jobAccountToken(opts.jobId);
      if (token) {
        const res = await fetchWaking(`${config.account.server}/api/remote/broll-search`, {
          method: 'POST',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ query, source, orientation, targetH, limit, lang, ...(opts.entity ? { entity: opts.entity } : {}), ...(opts.context ? { context: String(opts.context).slice(0, 240) } : {}) }),
          timeoutMs: 60_000,
        });
        const data = await res.json().catch(() => ({}));
        // o site pode ter escolhido pela imagem (visão do Claude): vem junto, na ordem dele
        if (res.ok && data.vision?.used && data.vision.none) { const none = []; none.vision = data.vision; return none; }
        if (res.ok && Array.isArray(data.candidates) && data.candidates.length) { const list = data.candidates; if (data.vision?.used) list.vision = data.vision; return list; }
        if (!res.ok) log.warn(`busca de B-roll pela conta: ${data.error || res.status}`);
      }
    } catch (err) {
      log.warn(`busca de B-roll pela conta falhou (${err.message}); usando o acervo livre`);
    }
    // Fonte escolhida que só o site tem (ex.: Google): não troca por outra — fica sem.
    if (source !== 'mix') return [];
    // "Tudo" sem a conta: o que houver aqui (no mínimo o acervo livre, Wikimedia)
  }
  if (source === 'gemini') return []; // não é busca
  if (opts.entity) return entityCandidates(query, opts);
  // 'mix': junta VÍDEOS (Pexels, Pixabay), Google Imagens e o acervo livre (Wikimedia
  // Commons) numa lista só, intercalada (vídeo primeiro), para o usuário escolher entre todos.
  if (source === 'mix') {
    const srcs = [apiKey ? 'pexels' : null, pixabayKey ? 'pixabay' : null, unsplashKey ? 'unsplash' : null, googleReady(google) ? 'google' : null, 'wikimedia'].filter(Boolean);
    const per = Math.max(3, Math.ceil((limit + 3) / srcs.length));
    const wide = limit > 12; // o modelo vai olhar todas: mais dos bancos, menos de quem limita os pedidos
    const lists = await Promise.all(srcs.map((src) => brollCandidates(query, { ...opts, source: src, limit: wide ? (['google', 'wikimedia'].includes(src) ? 8 : Math.max(per, 12)) : per })));
    const mixed = [];
    for (let i = 0; mixed.length < limit + 3 && lists.some((l) => l[i]); i++) {
      for (const l of lists) if (l[i]) mixed.push(l[i]);
    }
    return mixed.slice(0, Math.max(limit, 9));
  }
  const out = [];
  let ytError = '';
  try {
    if (source === 'youtube') {
      try { out.push(...await youtubeCandidates(query, { limit: Math.min(12, limit) })); } catch (err) {
        ytError = String(err.message || err).slice(0, 200);
        log.warn(`cenas do YouTube "${query}": ${ytError}`);
      }
      // pouca coisa com licença livre: completa com os bancos e com a arte sacra em domínio público
      if (out.length < 3 && !opts.plain) {
        const art = query.replace(/\b(scene|cinematic|movie|cena)\b/gi, '').replace(/\s+/g, ' ').trim();
        const more = await Promise.all([
          brollCandidates(query, { ...opts, source: 'mix', limit: 3 }).then((l) => l.slice(0, 3)).catch(() => []), // (no app de PC, pela conta do site)
          wikimediaCandidates(/jesus|bible|david|moses|noah|daniel|elijah|cristo/i.test(art) ? `${art} painting` : art, { kind: 'image', limit: 3 }).catch(() => []),
        ]);
        for (const c of more.flat()) if (!out.some((x) => x.id === c.id)) out.push(c);
      }
      const list = out.slice(0, limit);
      if (ytError) list.ytError = ytError;
      return list;
    }
    if (source === 'pixabay') {
      out.push(...await pixabayCandidates(query, { key: pixabayKey, orientation, limit, targetH, lang }));
      // vídeos e fotos intercalados (vídeo primeiro)
      const vids = out.filter((c) => c.kind === 'video');
      const imgs = out.filter((c) => c.kind !== 'video');
      out.length = 0;
      for (let i = 0; i < Math.max(vids.length, imgs.length); i++) { if (vids[i]) out.push(vids[i]); if (imgs[i]) out.push(imgs[i]); }
    } else if (source === 'unsplash') {
      out.push(...await unsplashCandidates(query, { key: unsplashKey, orientation, limit }));
    } else if (source === 'wikimedia') {
      const [vids, imgs] = await Promise.all([wikimediaCandidates(query, { kind: 'video', limit: 2 }), wikimediaCandidates(query, { kind: 'image', limit })]);
      out.push(...vids, ...imgs);
    } else if (source === 'google') {
      // SÓ Google: sem resultado, tenta uma busca mais curta — não troca de fonte
      if (googleReady(google)) {
        out.push(...await googleImageCandidates(query, google, limit));
        const short = out.length ? '' : shorterQuery(query);
        if (short) out.push(...await googleImageCandidates(short, google, limit));
        if (!out.length) log.warn(`Google Imagens sem resultados para "${query}"`);
      } else {
        log.warn('Google Imagens selecionado mas sem chave aqui nem conta do site (CSE/Serper/Brave)');
      }
    } else if (apiKey) {
      const loc = lang === 'pt' ? '&locale=pt-BR' : '';
      const rv = await http(`https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&per_page=${limit > 20 ? Math.ceil(limit * 0.6) : limit}&orientation=${orientation}${loc}`, { headers: { Authorization: apiKey } });
      if (rv.ok) {
        const d = await rv.json();
        for (const v of d.videos || []) {
          const f = pickBestVideoFile(v.video_files, targetH);
          if (f) out.push({ id: String(v.id), link: f.link, thumb: v.image, kind: 'video', source: 'pexels', desc: pexelsSlug(v.url), credit: v.user?.name ? `Pexels · ${v.user.name}` : 'Pexels', ...licenseOf('pexels', v.url) });
        }
      }
      const rp = await http(`https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&per_page=${limit}&orientation=${orientation}${loc}`, { headers: { Authorization: apiKey } });
      if (rp.ok) {
        const d = await rp.json();
        for (const p of d.photos || []) {
          const link = pickBestPhotoFile(p.src);
          if (link) out.push({ id: `p${p.id}`, link, thumb: p.src?.medium || link, kind: 'image', source: 'pexels', desc: String(p.alt || pexelsSlug(p.url)), credit: p.photographer ? `Pexels · ${p.photographer}` : 'Pexels', ...licenseOf('pexels', p.url) });
        }
      }
    }
  } catch (err) {
    log.warn(`candidatos de B-roll "${query}": ${err.message}`);
  }
  return out.slice(0, limit);
}

/**
 * Baixa a mídia com prazo e teto de tamanho (vídeo original em 4K da Wikimedia/NASA
 * podia ter centenas de MB e travar a etapa). Exportado para teste.
 */
// Alguns sites (CDN com proteção contra robôs) recusam o download com o nome do app e só
// entregam a foto a um navegador comum. Sem isso a original falhava e entrava a miniatura
// do Google (~200 px), esticada e borrada no vídeo final.
const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
  Accept: 'image/avif,image/webp,image/apng,image/*,video/*,*/*;q=0.8',
  'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
};

export async function download(url, dest, { timeoutMs = 45000, maxBytes = 80e6, browser = false } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: browser ? BROWSER_HEADERS : { 'User-Agent': UA['User-Agent'] } });
    if (!res.ok || !res.body) throw Object.assign(new Error(`download falhou ${res.status}`), { status: res.status, retryAfter: Number(res.headers.get('retry-after')) || 0 });
    const type = String(res.headers.get('content-type') || '');
    // página de bloqueio/HTML no lugar da imagem: não é a mídia
    if (/text\/html/i.test(type)) throw Object.assign(new Error('o site devolveu uma página, não a imagem'), { status: 403 });
    const len = Number(res.headers.get('content-length')) || 0;
    if (len > maxBytes) throw new Error(`arquivo grande demais (${(len / 1e6).toFixed(0)} MB)`);
    let got = 0;
    const src = Readable.fromWeb(res.body);
    src.on('data', (chunk) => {
      got += chunk.length;
      if (got > maxBytes) src.destroy(new Error(`arquivo grande demais (> ${(maxBytes / 1e6).toFixed(0)} MB)`));
    });
    await streamPipeline(src, createWriteStream(dest));
    return dest;
  } catch (err) {
    await fs.rm(dest, { force: true }).catch(() => {});
    throw ctrl.signal.aborted ? new Error('download demorou demais') : err;
  } finally {
    clearTimeout(timer);
  }
}

let wikiPace = 1;
/** Só para os testes: encurta a espera do 429. */
export const setWikiPace = (v) => { wikiPace = v; };

/** Baixa a mídia; se a original falhar (grande/lenta), tenta a versão menor (miniatura). */
export async function downloadMedia(link, thumb, dest, isImage, { fetchOnce = download } = {}) {
  const caps = isImage ? { maxBytes: 25e6, timeoutMs: 30000 } : { maxBytes: 80e6, timeoutMs: 60000 };
  // Wikimedia pede calma (429): espera o tempo que ela manda e tenta de novo, sem insistir
  const wiki = /^https:\/\/(commons|upload)\.wikimedia\.org\//.test(link);
  const once = async () => {
    for (let k = 0; ; k++) {
      try { return await fetchOnce(link, dest, caps); } catch (err) {
        if (!wiki || err.status !== 429 || k >= 5) throw err;
        await new Promise((ok) => { setTimeout(ok, Math.min(20, Math.max(2 + 2 * k, err.retryAfter || 0)) * 1000 * wikiPace); });
      }
    }
  };
  try {
    return await once();
  } catch (err) {
    // recusado (403/401/429, página no lugar da imagem): tenta de novo como um navegador comum
    if ((!wiki && [401, 403, 429].includes(err.status)) || /fetch failed|ECONNRESET|socket/i.test(String(err.message))) {
      try {
        return await fetchOnce(link, dest, { ...caps, browser: true });
      } catch (err2) {
        err = err2;
      }
    }
    if (isImage && thumb && thumb !== link) {
      log.warn(`B-roll: original falhou (${err.message}); usando a miniatura (pode sair com pouca nitidez)`);
      return fetchOnce(thumb, dest, caps);
    }
    throw err;
  }
}

/** A mídia escolhida no disco: cena do YouTube (só o trecho) ou arquivo do banco. */
async function fetchBroll(m, thumb, link, dest, isImage) {
  if (!isImage && parseYoutubeUrl(link)) {
    return downloadYoutubeScene(link, dest, { need: Math.max(1.5, m.end - m.start), at: Number.isFinite(m.at) ? m.at : null, query: m.query || '', own: m.own === true });
  }
  return downloadMedia(link, thumb, dest, isImage);
}

/** Roda `fn` em cada item com no máximo `n` ao mesmo tempo (resultado na ordem dos itens). */
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}

/**
 * Insere B-roll em tela cheia nos momentos escolhidos, mantendo o áudio.
 * Refino: clipes deduplicados, encaixe por resolução, orientação conforme o quadro.
 * Só roda com PEXELS_API_KEY.
 * @returns {Promise<{output:string, inserted:number}>}
 */
/**
 * Começo preto do B-roll (vídeo de banco que abre com fade do preto) e mídia toda escura. Lê o
 * relatório do blackdetect (vídeo) ou o brilho médio (foto). Puro (só o texto). Exportado p/ teste.
 * @returns {{ offset: number, allDark: boolean }}
 */
export function parseDarkLead(stderr, { probeSec = 6, isImage = false } = {}) {
  const txt = String(stderr || '');
  if (isImage) {
    const ys = [...txt.matchAll(/lavfi\.signalstats\.YAVG=([0-9.]+)/g)].map((m) => Number(m[1]));
    const y = ys.length ? ys[0] : 128;
    return { offset: 0, allDark: y < 16 };
  }
  const runs = [...txt.matchAll(/black_start:\s*([0-9.]+)\s+black_end:\s*([0-9.]+)/g)].map((m) => ({ a: Number(m[1]), b: Number(m[2]) }));
  const first = runs.find((r) => r.a <= 0.08);
  const offset = first ? +(first.b + 0.04).toFixed(3) : 0;
  return { offset, allDark: offset >= probeSec - 0.3 };
}
export async function darkLead(file, { isImage = false, probeSec = 6 } = {}) {
  try {
    const { stderr } = isImage
      ? await runFfmpeg(['-i', file, '-frames:v', '1', '-vf', 'scale=160:-2,signalstats,metadata=print', '-f', 'null', '-'], { label: 'broll-escuro', quiet: true })
      : await runFfmpeg(['-t', String(probeSec), '-i', file, '-an', '-vf', 'scale=160:-2,blackdetect=d=0.05:pic_th=0.92:pix_th=0.08', '-f', 'null', '-'], { label: 'broll-preto', quiet: true });
    return parseDarkLead(stderr, { probeSec, isImage });
  } catch {
    return { offset: 0, allDark: false };
  }
}

/** Cada foto vira um trecho com a câmera andando (shared/photoMove.js). O que falhar fica parado, como foto. */
async function movePhotos(clips, { work, areaOf, on, depth, onProgress }) {
  const photos = on ? clips.filter((c) => c.isImage && !c.logo) : [];
  if (!photos.length) return;
  const moves = planMoves(photos.map((c) => ({ said: c.text || c.term, query: c.query, move: c.move })));
  const go = photos.map((c, i) => ({ c, move: moves[i], i })).filter((x) => x.move !== 'still');
  const deep = go.filter((x) => depth && !x.c.flat);
  const maps = await depthOf(deep.map((x) => x.c.file), { waitMs: 60_000 }).catch((e) => { log.warn(`profundidade: ${e.message}`); return []; });
  deep.forEach((x, k) => { x.map = maps[k] || null; });
  let done = 0;
  await pool(go, photoLanes(), async ({ c, move, i, map }) => {
    try {
      const { w: W, h: H } = areaOf(c.layout);
      c.clip = await photoClip({ file: c.file, dest: path.join(work, `broll_foto_${i}.mp4`), W, H, seconds: Math.max(0.6, c.end - c.start), move, zoom: c.zoom || 1, fx: c.fx ?? 0.5, fy: c.fy ?? 0.5, depth: map });
      c.move = move;
    } catch (e) { log.warn(`foto em ${c.start.toFixed(1)}s fica parada: ${e.message}`); }
    onProgress?.(++done / go.length);
  });
  log.ok(`${go.filter((x) => x.c.clip).length} foto(s) com movimento (${go.filter((x) => x.map).length} com profundidade)`);
}

export async function insertBroll(input, work, meta, analysis, options, onProgress) {
  // Chave da interface (options.pexelsKey) tem prioridade; senão, a do servidor (.env).
  const apiKey = options.pexelsKey || config.broll.pexelsKey;
  // Fonte de imagens: pexels (padrão) ou google (Custom Search). Google exige as
  // credenciais configuradas; se pedirem google sem elas, cai para o Pexels.
  const google = googleConfig();
  // Fonte escolhida: pexels (padrão histórico) | google (Custom Search, exige chave) |
  // openverse (Creative Commons, grátis e SEM chave). Google sem credenciais cai para
  // Pexels; Openverse funciona sempre.
  const pixabayKey = options.pixabayKey || config.broll.pixabayKey;
  // Fonte pedida, se estiver disponível (Pexels/Pixabay/Google precisam de chave); senão
  // a mistura de tudo o que há — que sempre inclui os acervos livres (CC e Wikimedia).
  const source = resolveSource(options.imageSource, { apiKey, pixabayKey, googleReady: googleReady(google) });
  const moments = (analysis.brollMoments || []).slice(0, brollLimit(analysis.brollMoments, options.brollMax ?? 6));
  const hasPlan = Array.isArray(options.brollPlan) && options.brollPlan.length > 0;
  if (!moments.length && !hasPlan) return { output: input, inserted: 0, tried: 0, reason: 'nenhum trecho da fala virou busca de imagem' };

  const W = meta.width || 1080;
  const H = meta.height || 1920;
  const orientation = H >= W ? 'portrait' : 'landscape';

  // Layout: tela cheia (padrão) OU tela dividida (metade a metade) com o vídeo da
  // pessoa em uma metade e o B-roll na outra (o usuário escolhe em cima/embaixo).
  // v1.161: cada momento tem a sua tela (options.brollLayout é a escolha geral, 'variado' alterna).
  const layout = cleanBrollLayout(options.brollLayout);
  const even = (n) => Math.max(2, Math.round(n / 2) * 2);
  const halfH = even(H / 2);
  // Cartões: o B-roll vira um cartão 4:5 arredondado, inclinado e com sombra sobre o vídeo
  const cardH = Math.min(even(H * 0.8), even((W * 0.72) * 1.25));
  const cardW = even(cardH / 1.25);
  /** O tamanho da área do B-roll em cada tela. */
  const areaOf = (l) => (isSplitLayout(l) ? { w: W, h: halfH } : l === 'cartoes' ? { w: cardW, h: cardH } : { w: W, h: H });

  // Baixa clipes distintos; ignora os que falharem ou repetirem. Se não houver
  // VÍDEO para o momento, cai para uma FOTO do Pexels (mesmo contexto/nicho).
  const usedIds = new Set();
  // visão do Claude para escolher pelo contexto (chave da Anthropic aqui; senão o site faz)
  const llmCfg = options.brollVision === false ? null : llmConfig(options);
  const visionCfg = llmCfg && visionReady(llmCfg) ? llmCfg : null;
  const visionStats = { checked: 0, refused: 0, seen: 0, dropped: 0 };
  const clips = [];

  // ── PLANO TRAVADO (revisão do B-roll): o usuário já escolheu na tela de revisão
  //    o que entra em cada momento. Usa exatamente essas mídias (arquivo próprio ou
  //    URL do banco), sem buscar de novo; itens marcados como removidos são pulados.
  const plan = Array.isArray(options.brollPlan) && options.brollPlan.length ? options.brollPlan : null;
  // Busca e download em paralelo (3 por vez), com prazo total: passou do prazo, os
  // momentos que faltam ficam sem B-roll — o vídeo segue em vez de travar.
  const budget = options.brollBudgetMs ?? (source === 'youtube' || source === 'gemini' || moments[0]?.own || (options.brollPlan || []).some((p) => parseYoutubeUrl(p?.url)) ? 420000 : 150000);
  let deadline = Date.now() + budget;
  const late = () => Date.now() > deadline;
  // o plano é o que a pessoa montou na faixa: entra inteiro (o limite de momentos é da escolha automática)
  const todo0 = plan ? plan.filter((p) => p && !p.remove).slice(0, 60) : moments;
  const lays = layoutsFor(todo0, layout);
  const todo = todo0.map((m, i) => ({ ...m, layout: lays[i] }));
  let done = 0;
  let tick0 = 0;
  const tick = () => { done++; onProgress?.(tick0 + (0.4 - tick0) * (done / Math.max(1, todo.length))); };
  onProgress?.(0.01);
  const miss = { none: 0, failed: 0, late: 0, lastError: '', yt: '' };
  // Gemini: a 1ª cena vira referência das outras (os mesmos personagens do começo ao fim)
  let refDone; let giveUp = null;
  const ref = new Promise((ok) => { refDone = ok; });
  const makeImage = async (m, idx) => {
    const first = idx === 0 ? null : await ref;
    if (giveUp) throw giveUp; // chave recusada ou sem saldo: não insiste em cada cena
    try {
      const prompt = imagePrompt(m, { said: m.text || '', speech: options._speech || '', ref: Boolean(first) });
      const img = await geminiImage(prompt, { key: options.geminiKey, model: options.geminiModel, aspect: geminiAspect(m.layout, W / H), ref: first });
      const file = path.join(work, `broll_${idx}.${imageExt(img.type)}`);
      await fs.writeFile(file, img.data);
      if (idx === 0) refDone(img);
      return { ...m, file, isImage: true, link: null, credit: 'Imagem criada com IA (Gemini)', source: 'gemini' };
    } catch (err) {
      if (err.badKey || err.quota) giveUp = err;
      throw err;
    } finally { if (idx === 0) refDone(null); }
  };
  // ── OLHAR ANTES DE ESCOLHER ── com o modelo local, cada busca traz dezenas de opções, todas são vistas e
  //    só as melhores seguem (a IA com visão decide entre elas). Sem o modelo, tudo como antes.
  const searches = !plan && source !== 'gemini' && !moments[0]?.own;
  const library = searches && Array.isArray(options.libraryMedia) ? options.libraryMedia : [];
  // momento da Bíblia que tem cena na biblioteca do app: é a cena certa, sem busca (cada imagem uma vez)
  if (searches && options.bibleLibrary !== false) {
    const taken = new Set();
    for (const m of todo) { const hit = libraryCandidates(m.bible).find((c, k) => k === 0 && !taken.has(c.id)); if (hit) { taken.add(hit.id); m.scene = hit; } }
  }
  const wide = searches && todo.some((m) => !m.scene) && (Boolean(options._look) || await lookReady({ waitMs: 90_000 })); // (_look: modelo simulado, nos testes)
  const searchFor = (m) => ({
    source, apiKey, google, pixabayKey, orientation, targetH: areaOf(m.layout).h, limit: wide && !m.entity ? WIDE : 6, unrestricted: google.unrestricted,
    ...(m.entity ? { entity: m.entityKind || 'other' } : {}),
    // com o modelo aqui, a visão da conta do site olha as finalistas depois (não as primeiras da busca)
    ...(m.text && !m.entity && !wide ? { context: m.text } : {}),
  });
  const find = async (m) => (m.scene ? [] : m.must ? bibleCandidates(m, searchFor(m)) : brollCandidates(m.query, searchFor(m)));
  let found = null;
  if (wide) {
    const lists = await pool(todo, 3, async (m) => find(m).catch((e) => { log.warn(`busca de "${m.query}": ${e.message}`); return []; }));
    const looked = await lookAll(todo.map((m, i) => ({ ...m, cands: lists[i] })), { media: library, onProgress: (p) => onProgress?.(0.02 + 0.18 * p), ...options._look });
    if (looked) looked.forEach((x) => { if (x.looked) { visionStats.seen += x.cands.length + x.out.length; visionStats.dropped += x.out.length; } });
    found = lists.map((raw, i) => ({ raw, ...(looked?.[i] || { looked: false }) }));
  }
  if (wide) { tick0 = 0.2; deadline = Date.now() + budget; } // o prazo é o de baixar; olhar tem o seu
  const got = await pool(todo, 3, async (item, idx) => {
    try {
      if (late()) { miss.late++; log.warn(`B-roll: prazo esgotado, pulando o momento ${idx + 1}`); return null; }
      if (plan) {
        const p = item;
        const start = Math.max(0, Number(p.start) || 0);
        const end = Math.min(meta.duration, Number(p.end) || start + 3.2);
        if (end - start < 0.6) return null;
        const isImage = p.kind !== 'video';
        let file = p.file || null; // mídia própria já resolvida pelo servidor
        // cena de um vídeo da pessoa: corta só aquele pedaço
        if (file && !isImage && Number.isFinite(p.at)) file = await cutScene(file, path.join(work, `broll_${idx}.mp4`), { at: p.at, need: end - start });
        if (!file && p.url) {
          file = path.join(work, `broll_${idx}.${extOf(p.url, isImage)}`);
          await fetchBroll({ ...p, start, end }, p.thumb, p.url, file, isImage);
        }
        if (!file) return null;
        if (!isImage && !(await hasPicture(file))) { miss.failed++; miss.lastError = 'o vídeo veio sem imagem'; log.warn(`B-roll (plano) em ${start.toFixed(1)}s veio sem imagem: fica o vídeo inteiro`); return null; }
        // começo preto (fade do preto no vídeo de banco) pula; mídia toda escura sai
        const dk = await darkLead(file, { isImage });
        if (dk.allDark) { log.warn(`B-roll (plano) em ${start.toFixed(1)}s está todo escuro: fica de fora`); return null; }
        if (p.ping) pingUnsplash(p.ping, config.broll.unsplashKey);
        return { start, end, layout: p.layout, query: p.query || 'mídia', term: p.query || null, file, isImage, zoom: p.zoom, fx: p.fx, fy: p.fy, link: p.url || null, credit: p.credit || null, license: p.license || null, page: p.page || null, logo: Boolean(p.logo && isImage), ...(isImage && p.move ? { move: p.move } : {}), ...(isImage && p.flat ? { flat: true } : {}), ...(dk.offset > 0 && !isImage ? { offset: dk.offset } : {}) };
      }
      const m = item;
      if (m.own) { // vídeo ou foto que a pessoa enviou, já com a cena escolhida
        const file = m.isImage ? m.file : await cutScene(m.file, path.join(work, `broll_${idx}.mp4`), { at: m.at, need: m.end - m.start });
        if (!m.isImage && !(await hasPicture(file))) throw new Error('a cena veio sem imagem');
        return { ...m, file, link: null, credit: null };
      }
      if (source === 'gemini') return await makeImage(m, idx);
      if (m.scene) return { ...m, scene: undefined, file: m.scene.file, isImage: true, link: null, credit: m.scene.credit, source: 'biblia' };
      const seenHere = found?.[idx]?.looked ? found[idx] : null;
      const raw = found ? found[idx].raw : await find(m);
      if (raw.ytError) miss.yt = raw.ytError;
      const cands = (seenHere?.cands || raw).filter((c) => !usedIds.has(c.id));
      // Nome citado (marca/pessoa/lugar): o resultado mais certeiro, sem sortear. Cena
      // genérica: só o que combina com a busca; entre os melhores, vídeo (movimento) primeiro
      // (cenas do YouTube já vêm na ordem certa: título, cara de cena e duração)
      const ordered = seenHere || m.entity || m.must || raw.vision?.used || cands[0]?.source === 'youtube';
      const ranked = ordered ? cands : rankByRelevance(cands, m.query);
      // CONTEXTO: o Claude olha as miniaturas com a frase falada e escolhe (ou recusa todas)
      let vis = raw.vision?.used ? { used: true, none: raw.vision.none, cands: ranked } : null;
      const say = m.must ? bibleContext(m) : m.text;
      if (!vis && !m.entity && say && visionCfg) vis = await visionRank(ranked, { text: say, query: m.query, cfg: visionCfg, ...(seenHere ? { max: 6 } : {}) });
      const bestScore = ranked[0]?.score ?? null;
      const top = m.entity ? [] : ranked.filter((c) => (c.score ?? 0.5) >= (bestScore ?? 0.5));
      // cena do YouTube que ninguém olhou não entra sozinha
      if (m.must && !vis?.used) for (let k = cands.length - 1; k >= 0; k--) if (cands[k].unseen) cands.splice(k, 1);
      const hit = m.entity ? cands[0] : vis?.used ? (vis.none ? null : vis.cands[0]) : seenHere ? (onlyGuess(seenHere) ? null : cands[0]) : m.must ? cands[0] : top.slice(0, 4).find((c) => c.kind === 'video') || pickVaried(top);
      if (vis?.used) { visionStats.checked++; if (vis.none) visionStats.refused++; }
      if (!hit || late()) {
        if (!hit) { miss.none++; log.info(cands.length ? `sem B-roll que combine com "${m.query}" (${cands.length} resultado(s) sem relação)` : `sem B-roll para "${m.query}"`); } else miss.late++;
        return null;
      }
      // o escolhido e, se ele vier todo escuro, os próximos da lista (até 3)
      const tries = [hit, ...(m.entity || ordered ? cands : vis?.used ? vis.cands : top).filter((c) => c !== hit && !usedIds.has(c.id))].slice(0, 3);
      for (let k = 0; k < tries.length; k++) {
        const h = tries[k];
        // reserva antes de baixar: os momentos são buscados juntos e escolhiam a mesma mídia
        if (usedIds.has(h.id) && k < tries.length - 1) continue;
        usedIds.add(h.id);
        const isImage = h.kind !== 'video';
        const dest = path.join(work, `broll_${idx}_${k}.${extOf(h.link || (isImage ? h.file : ''), isImage)}`);
        try {
          // do acervo da pessoa: o arquivo já está aqui (vídeo: só a cena)
          if (h.file) { if (isImage) await fs.copyFile(h.file, dest); else await cutScene(h.file, dest, { at: h.at, need: m.end - m.start }); }
          else await fetchBroll({ ...m, at: h.at, own: h.own }, h.thumb, h.link, dest, isImage);
        } catch (e) {
          if (k === tries.length - 1) throw e;
          continue;
        }
        if (!isImage && !(await hasPicture(dest))) { log.info(`B-roll "${m.query}": o vídeo veio sem imagem, tentando o próximo`); continue; }
        const dk = await darkLead(dest, { isImage });
        if (dk.allDark) { log.info(`B-roll "${m.query}": resultado todo escuro, tentando o próximo`); continue; }
        if (h.ping) pingUnsplash(h.ping, config.broll.unsplashKey);
        if (dk.offset > 0 && !isImage) log.info(`B-roll "${m.query}": começo preto de ${dk.offset.toFixed(2)} s pulado`);
        return { ...m, file: dest, isImage, link: h.link, credit: h.credit || null, license: h.license || null, page: h.page || null, source: h.source, logo: Boolean(h.logo && isImage), ...(dk.offset > 0 && !isImage ? { offset: dk.offset } : {}) };
      }
      miss.none++;
      return null;
    } catch (err) {
      miss.failed++;
      miss.lastError = String(err.message || err).slice(0, 160);
      log.warn(`B-roll ${plan ? `(plano) em ${Number(item.start).toFixed(1)}s` : `"${item.query}"`} falhou: ${err.message}`);
      return null;
    } finally {
      tick();
    }
  });
  clips.push(...got.filter(Boolean).sort((x, y) => x.start - y.start));
  if (!clips.length) {
    // nenhuma imagem entrou: o motivo vai para o relatório (a tela de resultado mostra)
    const why = [
      miss.yt ? `YouTube: ${miss.yt.replace(/\.$/, '')}` : '',
      miss.none ? `nenhuma imagem encontrada para ${miss.none} trecho(s)` : '',
      miss.failed ? `${miss.failed} download(s) falharam${miss.lastError ? ` (${miss.lastError})` : ''}` : '',
      miss.late ? `${miss.late} trecho(s) passaram do tempo limite da busca` : '',
    ].filter(Boolean).join('; ');
    log.warn(`B-roll: nada inserido (${todo.length} trecho(s)): ${why || 'sem motivo registrado'}`);
    return { output: input, inserted: 0, tried: todo.length, reason: why || 'nenhuma imagem pôde ser usada', source };
  }

  // Enquadramento pelo ROSTO: sem ponto de foco escolhido, o recorte que cobre a área do
  // B-roll é posicionado para a cabeça de quem aparece caber inteira (antes: centro, que
  // cortava a cabeça em fotos mais altas que a área). Sem rosto/OpenCV, fica o padrão.
  for (const c of clips) c.layout = BROLL_LAYOUT_IDS.includes(c.layout) ? c.layout : 'fullscreen';
  await pool(clips, 3, async (c) => {
    if (c.logo || (Number.isFinite(c.fx) && Number.isFinite(c.fy))) return;
    const f = faceFocus(await detectFaces(c.file, { at: 0.5 }), areaOf(c.layout).w / areaOf(c.layout).h, c.zoom);
    if (!f) return;
    if (!Number.isFinite(c.fx)) c.fx = f.fx;
    if (!Number.isFinite(c.fy)) c.fy = f.fy;
    c.autoFocus = true;
  });
  await movePhotos(clips, { work, areaOf, on: options.brollMove !== false, depth: options.brollDepth !== false, onProgress: (p) => onProgress?.(0.4 + 0.15 * p) });
  const framed = clips.filter((c) => c.autoFocus).length;
  if (framed) log.ok(`B-roll enquadrado no rosto em ${framed} de ${clips.length} momento(s)`);

  // Enquadramento da pessoa na tela dividida: a metade é SEMPRE preenchida e enquadrada no
  // rosto, com o zoom calculado pelo tamanho do rosto (shared/splitFrame.js) — o zoom que a
  // pessoa deu no vídeo inteiro não vale aqui. Foco manual (options) decide o centro; o
  // rastreador dá o tamanho do rosto (e o centro, sem foco manual).
  const split = clips.filter((c) => isSplitLayout(c.layout));
  const isSplit = split.length > 0;
  let personFocus = null;
  let faceTrack = null; // rosto no tempo: cada momento de B-roll é enquadrado no rosto dele
  // como a pessoa foi enquadrada (aparece no resultado: sem isso não dava para saber se o
  // rosto foi achado no computador de quem renderizou)
  let framing = isSplit ? { mode: 'none' } : null;
  if (isSplit && options.splitFace) {
    // a pessoa ajustou a metade à mão na timeline: vale para todos os momentos
    personFocus = { ...options.splitFace, source: 'timeline' };
    framing = { mode: 'timeline' };
    log.ok(`tela dividida: pessoa enquadrada como na timeline (${personFocus.x.toFixed(2)}, ${personFocus.y.toFixed(2)})`);
  } else if (isSplit) {
    // só o rosto detectado (o centro de movimento cai nas mãos/peito e cortava a cabeça)
    let trackWhy = null;
    const subj = await averageSubjectCenter(options.personInput || input, { onError: (w, msg) => { trackWhy = msg || w; } });
    faceTrack = subj?.track?.length ? subj.track : null;
    // o foco manual é o ponto do zoom do vídeo inteiro: só vale sem rosto (splitFrame.js)
    personFocus = splitFaceFor(subj?.face || null, options.personFocusX, options.personFocusY);
    framing = personFocus
      ? { mode: personFocus.source, engine: subj?.engine || null }
      : { mode: 'none', why: trackWhy ? String(trackWhy).split('\n').pop().slice(0, 160) : 'nenhum rosto encontrado no vídeo' };
    if (personFocus) log.ok(`tela dividida: pessoa enquadrada no ${personFocus.source} (${personFocus.x.toFixed(2)}, ${personFocus.y.toFixed(2)}${personFocus.h ? `, rosto ${Math.round(personFocus.h * 100)}%` : ''})${faceTrack ? `, ajustada a cada momento (${faceTrack.length} amostras)` : ''}`);
    else log.info('tela dividida: sem rosto detectado; a metade mostra o topo do vídeo');
  }

  // Filtergraph: cada clipe (vídeo ou foto) escalado/cropado para a região do
  // layout e sobreposto na sua janela de tempo. Foto → congela pela duração.
  const parts = [];
  clips.forEach((c, i) => {
    const dur = Math.max(0.6, c.end - c.start).toFixed(2);
    const A = areaOf(c.layout);
    if (c.logo) {
      // Logo: inteiro e centralizado num fundo claro (cortar para preencher o quadro
      // deixaria a marca pela metade). PNG transparente fica limpo sobre o fundo.
      parts.push(`color=c=0xF5F5F7:s=${A.w}x${A.h}:r=30:d=${dur}[lbg${i}]`);
      parts.push(`[${i + 1}:v]scale=${even(A.w * 0.66)}:${even(A.h * 0.4)}:force_original_aspect_ratio=decrease,format=rgba[lfg${i}]`);
      parts.push(
        `[lbg${i}][lfg${i}]overlay=x=(W-w)/2:y=(H-h)/2:shortest=1,setsar=1,format=yuv420p,` +
          `trim=0:${dur},setpts=PTS-STARTPTS+${c.start.toFixed(3)}/TB[b${i}]`,
      );
      return;
    }
    parts.push(
      // vídeo mais curto que o momento: segura o último quadro (antes a área ficava vazia)
      `[${i + 1}:v]${brollFrameVf(A.w, A.h, c.clip ? {} : c)},setsar=1,${c.isImage && !c.clip ? '' : `tpad=stop_mode=clone:stop_duration=${dur},`}` +
        `trim=0:${dur},setpts=PTS-STARTPTS+${c.start.toFixed(3)}/TB[b${i}]`,
    );
  });

  let last = '[0:v]';
  const under = {}; // a metade da pessoa de cada momento dividido
  if (isSplit) {
    // Tela dividida: a pessoa PREENCHE a metade dela, enquadrada no rosto (cabeça com folga,
    // ombros embaixo), no zoom que o tamanho do rosto pede (shared/splitFrame.js).
    const n = split.length;
    // geometria da metade da pessoa sobre a fonte dela (o vídeo antes do formato, quando houver)
    const pW = options.personInput && options.personMeta?.width ? options.personMeta.width : W;
    const pH = options.personInput && options.personMeta?.height ? options.personMeta.height : H;
    // enquadramento de cada momento: o rosto naquele trecho (a pessoa se mexe), ou o do vídeo
    const faces = split.map((c) => (faceTrack ? splitFaceInWindow(faceTrack, c.start, c.end, personFocus) : personFocus));
    const geo = faces.map((f) => splitPersonCrop(pW, pH, W, halfH, f));
    if (framing && faceTrack) framing.moments = { withFace: faces.filter((f) => f && f !== personFocus).length, total: n };
    // A metade da pessoa vem da fonte SEM o reenquadramento do vídeo inteiro (quando houver),
    // para o foco/zoom não ser aplicado duas vezes. O resto do vídeo usa a entrada 0.
    const personIdx = options.personInput ? clips.length + 1 : 0;
    if (personIdx) {
      parts.push(`[0:v]null[base]`);
      parts.push(`[${personIdx}:v]split=${n}${split.map((_, i) => `[p${i}]`).join('')}`);
    } else {
      parts.push(`[0:v]split=${n + 1}[base]${split.map((_, i) => `[p${i}]`).join('')}`);
    }
    last = '[base]';
    // Transformar (quadros-chave) e zoom dos momentos na metade da pessoa: aplicados DEPOIS
    // do recorte, no tamanho da metade — como a prévia (que mexe só na metade). Antes o
    // vídeo inteiro era ampliado/deslocado e depois recortado: a pessoa saía maior e fora do
    // lugar (o deslocamento valia o dobro).
    const pm = options.personMotion;
    const halfMeta = { width: W, height: halfH, fps: meta.fps };
    split.forEach((c, i) => {
      // preenche a metade, enquadrada no rosto (a mesma conta da prévia)
      const g = geo[i];
      // zoom dos momentos ancorado no topo da cabeça (pelo centro, o punch cortava o cabelo)
      // rosto que já enche a metade: sem o zoom do momento (o queixo sairia da metade)
      const pmVf = pm ? [keyframesVf(pm.keys, halfMeta), g.punchOk === false ? null : momentsZoomVf(pm.windows, halfMeta, pm.intensity, { anchorY: g.anchorY })].filter(Boolean).join(',') : '';
      parts.push(
        `[p${i}]scale=${g.scaledW}:${g.scaledH}:flags=bicubic,` +
          `crop=${W}:${halfH}:${g.cropX}:${g.cropY},setsar=1[ph${i}]`,
      );
      if (pmVf) parts.push(`[ph${i}]${pmVf},setsar=1[phm${i}]`);
      under[clips.indexOf(c)] = pmVf ? `[phm${i}]` : `[ph${i}]`;
    });
  }
  // Cartões: o quadro do vídeo fica por baixo; cada B-roll é um cartão arredondado (máscara
  // com cantos), inclinado alternando para os dois lados, com sombra projetada e entrada
  // com escala e subida suave (0,4 s). Tudo no tempo do momento (enable).
  const R = Math.round(cardW * 0.08);
  const dx = Math.round(W * 0.017);
  const dy = Math.round(W * 0.022);
  const M = (w, h) => `geq=r='r(X\\,Y)':g='g(X\\,Y)':b='b(X\\,Y)':a='if(lte(hypot(max(0\\,max(${R}-X\\,X-(${w - 1}-${R})))\\,max(0\\,max(${R}-Y\\,Y-(${h - 1}-${R}))))\\,${R})\\,255\\,0)'`;
  clips.forEach((c, i) => {
    const S = c.start.toFixed(3);
    const win = `enable='between(t,${S},${c.end.toFixed(3)})'`;
    const out = i === clips.length - 1 ? '[outv]' : `[o${i}]`;
    if (isSplitLayout(c.layout)) {
      // 1) encaixa a pessoa na metade dela; 2) coloca o B-roll na outra metade.
      parts.push(`${last}${under[i]}overlay=x=0:y=${c.layout === 'top' ? halfH : 0}:${win}[s${i}]`);
      parts.push(`[s${i}][b${i}]overlay=x=0:y=${c.layout === 'bottom' ? H - halfH : 0}:${win}${out}`);
    } else if (c.layout === 'cartoes') {
      const ang = i % 2 ? 0.045 : -0.055;
      const E = `(1-pow(1-min(1\\,(t-${S})/0.4)\\,3))`;
      parts.push(`[b${i}]split=2[bc${i}][bs${i}]`);
      const card = `[bc${i}]format=rgba,${M(cardW, cardH)},rotate=a=${ang}:ow=rotw(${ang}):oh=roth(${ang}):c=0x00000000,` +
        `scale=w='iw*(0.8+0.2*${E})':h='ih*(0.8+0.2*${E})':eval=frame[card${i}]`;
      const sh = `[bs${i}]format=rgba,${M(cardW, cardH)},colorchannelmixer=rr=0:gg=0:bb=0,boxblur=${Math.max(6, Math.round(W * 0.013))}:2,` +
        `rotate=a=${ang}:ow=rotw(${ang}):oh=roth(${ang}):c=0x00000000,scale=w='iw*(0.8+0.2*${E})':h='ih*(0.8+0.2*${E})':eval=frame[sh${i}]`;
      parts.push(card, sh);
      parts.push(`${last}[sh${i}]overlay=x=(W-w)/2+${dx}:y=(H-h)/2+${dy}+(1-${E})*${Math.round(H * 0.04)}:${win}[s${i}]`);
      parts.push(`[s${i}][card${i}]overlay=x=(W-w)/2:y=(H-h)/2+(1-${E})*${Math.round(H * 0.04)}:${win}${out}`);
    } else {
      // Tela cheia: o B-roll cobre o quadro inteiro durante o momento.
      parts.push(`${last}[b${i}]overlay=${win}${out}`);
    }
    last = out;
  });

  const scriptPath = path.join(work, 'broll_filter.txt');
  await fs.writeFile(scriptPath, parts.join(';\n'), 'utf8');

  const output = path.join(work, 'broll.mp4');
  const args = ['-i', input];
  for (const c of clips) {
    // Foto entra como input em loop, limitado à duração do momento.
    if (c.isImage && !c.clip) args.push('-loop', '1', '-t', Math.max(0.6, c.end - c.start).toFixed(2));
    // Vídeo: lê só o trecho usado (antes decodificava o clipe inteiro, mesmo usando 3 s).
    else {
      // começo preto do clipe de banco: entra já na imagem
      if (c.offset > 0) args.push('-ss', c.offset.toFixed(3));
      args.push('-t', (Math.max(0.6, c.end - c.start) + 0.5).toFixed(2));
    }
    args.push('-i', c.clip || c.file);
  }
  if (isSplit && options.personInput) args.push('-i', options.personInput);
  args.push('-filter_complex_script', scriptPath, '-map', '[outv]');
  if (meta.hasAudio) args.push('-map', '0:a', '-c:a', 'copy');
  args.push(...x264Fast(), '-movflags', '+faststart', '-y', output);

  await runFfmpeg(args, { label: 'broll', totalDuration: meta.duration, onProgress: (x) => onProgress?.(0.55 + 0.45 * x) });
  const nImg = clips.filter((c) => c.isImage).length;
  const layoutLabel = `${clips.length - split.length} em tela cheia ou cartão, ${split.length} em tela dividida`;
  log.ok(`${clips.length} inserções de B-roll (${clips.length - nImg} vídeos, ${nImg} fotos, ${layoutLabel})`);
  // Itens inseridos (para o simulador da página inicial): tempos na timeline deste vídeo.
  const items = clips.map((c) => ({
    start: +c.start.toFixed(3), end: +c.end.toFixed(3), kind: c.isImage ? 'image' : 'video', link: c.link || null, layout: c.layout,
    query: c.queryPt || c.query || c.term || null, zoom: c.zoom, fx: c.fx, fy: c.fy, credit: c.credit || null,
    ...(c.license ? { license: c.license } : {}), ...(c.page ? { page: c.page } : {}), ...(c.clip ? { move: c.move } : {}),
  }));
  if (visionStats.seen) log.info(`B-roll: ${visionStats.seen} opções olhadas neste computador, ${visionStats.dropped} fora (desenho, texto ou sem relação)`);
  if (visionStats.checked) log.info(`B-roll pela imagem (Claude): ${visionStats.checked} trecho(s) conferidos, ${visionStats.refused} sem imagem que combinasse`);
  return { output, inserted: clips.length, items, layout, ...(miss.yt ? { notice: `As cenas do YouTube não vieram (${miss.yt.replace(/\.$/, '')}); entraram imagens dos acervos livres.` } : {}), ...(framing ? { framing } : {}), ...(visionStats.checked ? { vision: visionStats } : {}) };
}
