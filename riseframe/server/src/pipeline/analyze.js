import { config } from '../config.js';
import { makeLogger } from '../logger.js';
import { analyzeWithClaude, analyzeWithOpenAI, analyzeWithGroq, analyzeWithRemote } from './analyzeLLM.js';
import { remoteLlm } from './llm.js';
import { resolveNiche, NICHES } from './niche.js';
import { withEntityMoments } from './entities.js';
import { bibleMoments, bibleNames, bibleSceneFor } from '../../../shared/bibleScenes.js';
import { brollLimit, storyOf, storyMoments } from '../../../shared/bibleStories.js';
import { sceneFor, isAbstract, isSensitive, snapBrollMoments, eventOf, eventQuery } from '../../../shared/brollAnchor.js';

const log = makeLogger('analyze');

// Stopwords pt-BR + algumas en, para extração de temas/keywords por frequência.
const STOP = new Set(
  ('de a o que e do da em um para com nao não uma os no se na por mais as dos como mas ao ele das ' +
    'seu sua ou ser quando muito ha nos ja esta eu tambem so pelo pela ate isso ela entre era depois ' +
    'sem mesmo aos seus quem nas me esse eles voce vc vamos gente agora aqui hoje isso beleza entao ' +
    'então você cê pra pro tá né tipo assim coisa cara galera the a an and or of to in is it for on with this that you we they i ' +
    'porque como onde então cada toda todo todos todas mesmo ainda outra outro sobre ' +
    // inglês (cortes de podcast em inglês): ligação e verbos que não ilustram nada
    'because really always never about would could should might wanna gonna gotta just like know think thing things ' +
    'right okay alright yeah well actually maybe there their them then than when what which while where who whom ' +
    'have having been being does doing done make made get got give given going played play different every single ' +
    'better best much many more most very some something someone anything nothing into from your yours mine ours ' +
    // tempo, quantidade e palavras vagas: não ilustram nada ("90 anos", "duas semanas", "milhares")
    'ano anos dia dias mes meses semana semanas hora vez vezes coisa coisas tudo nada milhoes milhões milhares centenas ' +
    'years year days weeks months times thing things')
    .split(/\s+/),
);

/** Mini-dicionário pt→EN para melhorar o acerto no Pexels (indexado em inglês). */
const PT_EN = {
  vídeo: 'video', video: 'video', câmera: 'camera', câmara: 'camera',
  cidade: 'city', natureza: 'nature', praia: 'beach', montanha: 'mountain',
  trabalho: 'work office', escritório: 'office', negócio: 'business', negócios: 'business',
  empresa: 'business company', empresário: 'entrepreneur', empreendedor: 'entrepreneur',
  empreendedorismo: 'entrepreneurship',
  dinheiro: 'money cash', mercado: 'market', comida: 'food', cozinha: 'kitchen cooking',
  viagem: 'travel', carro: 'car driving', tecnologia: 'technology', computador: 'computer laptop',
  celular: 'smartphone', internet: 'internet network', pessoas: 'people', pessoa: 'person',
  equipe: 'team teamwork', time: 'team', reunião: 'meeting', treino: 'workout gym',
  academia: 'gym fitness', saúde: 'health wellness', médico: 'doctor medical', hospital: 'hospital',
  música: 'music', dança: 'dance', esporte: 'sports', futebol: 'soccer',
  estudo: 'study', estudar: 'studying', escola: 'school classroom', faculdade: 'university',
  livro: 'books reading', livros: 'books', leitura: 'reading', ciência: 'science laboratory',
  resultado: 'success growth', resultados: 'success results', crescimento: 'growth chart',
  vendas: 'sales', venda: 'sales selling', comprar: 'shopping', compras: 'shopping',
  cliente: 'customer', clientes: 'customers', produto: 'product', produtos: 'products',
  marketing: 'marketing', social: 'social media', vida: 'lifestyle life', sucesso: 'success winner',
  tempo: 'time clock', casa: 'home house', família: 'family', criança: 'children kids',
  crianças: 'children kids', filho: 'child family', amor: 'love couple', felicidade: 'happiness smile',
  sol: 'sun sunrise', chuva: 'rain', floresta: 'forest', rio: 'river', mar: 'ocean sea',
  céu: 'sky clouds', paisagem: 'landscape scenery', flor: 'flowers', animal: 'animals wildlife',
  importante: 'important idea', ideia: 'idea lightbulb', ideias: 'ideas brainstorming', foco: 'focus',
  atenção: 'attention focus', detalhe: 'detail closeup', diferença: 'contrast comparison',
  começar: 'start beginning', início: 'beginning start', futuro: 'future innovation',
  mundo: 'world globe', digital: 'digital technology', dados: 'data analytics',
  gráfico: 'chart graph', gráficos: 'charts graphs', números: 'numbers statistics',
  investimento: 'investment finance', investir: 'investing finance', banco: 'bank finance',
  finanças: 'finance money', economia: 'economy finance', renda: 'income money',
  liderança: 'leadership leader', líder: 'leader', motivação: 'motivation inspiration',
  mente: 'mindset brain', mentalidade: 'mindset', disciplina: 'discipline focus',
  hábito: 'habit routine', hábitos: 'habits routine', rotina: 'routine morning',
  meta: 'goal target', metas: 'goals target', objetivo: 'goal target', sonho: 'dream aspiration',
  projeto: 'project planning', plano: 'plan strategy', estratégia: 'strategy planning',
  processo: 'process workflow', comunicação: 'communication speaking',
  palco: 'stage speaker', apresentação: 'presentation speaker', público: 'audience crowd',
  celebração: 'celebration success', conquista: 'achievement success', vitória: 'victory winning',
  problema: 'problem challenge', solução: 'solution idea', mudança: 'change transformation',
  transformação: 'transformation change', energia: 'energy power', poder: 'power strength',
  força: 'strength power', trabalhar: 'working office',
  vender: 'selling sales', crescer: 'growth rising', ganhar: 'winning earning',
  aprender: 'learning study', ensinar: 'teaching mentor', mentor: 'mentor coaching',
  coach: 'coaching mentor', negociar: 'negotiation deal', contrato: 'contract deal signing',
  tráfego: 'city traffic', estrada: 'road highway', avião: 'airplane travel',
  relógio: 'clock time', calendário: 'calendar schedule',
};

export function extractThemes(text, max = 6) {
  const freq = new Map();
  for (const raw of String(text).toLowerCase().split(/[^a-záàâãéêíóôõúüç0-9]+/i)) {
    const w = raw.trim();
    if (w.length < 4 || STOP.has(w)) continue;
    freq.set(w, (freq.get(w) || 0) + 1);
  }
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([term, count]) => ({ term, count }));
}

/** Traduz/normaliza um termo pt para uma query de busca em inglês. */
export function translateQuery(term) {
  const t = String(term).toLowerCase().trim();
  return PT_EN[t] || t;
}

/** O termo tem tradução conhecida para inglês? (garante query relevante no Pexels) */
export function isTranslatable(term) {
  return Object.prototype.hasOwnProperty.call(PT_EN, String(term).toLowerCase().trim());
}

/**
 * Palavra-chave mais saliente de um segmento. Prioriza termos TRADUZÍVEIS (o Pexels
 * é indexado em inglês) para não buscar por palavra em português — o que traz
 * imagens aleatórias. Ordem: tema forte traduzível > palavra traduzível > tema
 * forte presente > palavra mais longa.
 */
function pickKeyword(seg, themeTerms) {
  const words = (seg.words?.length ? seg.words.map((w) => w.word) : String(seg.text || '').split(/\s+/))
    .map((w) => String(w).toLowerCase().replace(/[^a-záàâãéêíóôõúüç0-9]/gi, ''))
    .filter((w) => w.length >= 4 && !STOP.has(w));
  if (!words.length) return null;
  // 1) tema forte presente no trecho E traduzível
  const themeHit = words.find((w) => themeTerms.includes(w) && isTranslatable(w));
  if (themeHit) return themeHit;
  // 2) qualquer palavra traduzível do trecho (mais longa primeiro = mais específica)
  const translatable = words.filter(isTranslatable).sort((a, b) => b.length - a.length);
  if (translatable.length) return translatable[0];
  // 3) tema forte presente (mesmo sem tradução — o chamador decide o fallback)
  const inTheme = words.find((w) => themeTerms.includes(w));
  if (inTheme) return inTheme;
  // 4) a palavra mais longa (última opção)
  return words.sort((a, b) => b.length - a.length)[0];
}

/**
 * Frase de busca EM PORTUGUÊS a partir do que está sendo dito no trecho. Para o
 * Google Imagens (não indexado só em inglês e ótimo em pt) usamos o contexto real
 * da fala em vez de traduzir/limitar a um dicionário. Prioriza temas fortes e
 * junta até `max` palavras de conteúdo para dar contexto (ex.: "disciplina foco").
 * Puro/exportado para teste.
 */
export function pickPhrasePt(seg, themeTerms = [], max = 2) {
  const words = (seg.words?.length ? seg.words.map((w) => w.word) : String(seg.text || '').split(/\s+/))
    .map((w) => String(w).toLowerCase().replace(/[^a-záàâãéêíóôõúüç0-9]/gi, ''))
    .filter((w) => w.length >= 4 && !STOP.has(w));
  if (!words.length) return null;
  // Mantém 1ª aparição de cada palavra e ranqueia: tema forte primeiro, depois a
  // mais longa (mais específica). Preserva a ordem de fala no empate para soar natural.
  const seen = new Set();
  const uniq = words.filter((w) => (seen.has(w) ? false : (seen.add(w), true)));
  const ranked = uniq
    .map((w, i) => ({ w, i, theme: themeTerms.includes(w) ? 1 : 0 }))
    .sort((a, b) => b.theme - a.theme || b.w.length - a.w.length || a.i - b.i)
    .slice(0, max)
    .sort((a, b) => a.i - b.i) // reordena pela fala
    .map((x) => x.w);
  return ranked.join(' ') || null;
}

/** Rótulo curto e limpo do nicho em pt (sem "/" nem vírgulas) para usar como query. */
function nicheLabelPt(niche) {
  if (!niche?.label) return null;
  return niche.label.split(/[/,]/)[0].trim() || null;
}

/**
 * Escolhe momentos de B-roll alinhados a cenas (segmentos), espaçados, sem
 * repetição consecutiva de query e sem cobrir a introdução.
 *
 * A query respeita a FONTE de imagens:
 *  • pexels (padrão): termos EM INGLÊS (banco indexado em inglês), via dicionário
 *    pt→en + nicho; trechos sem tradução caem no nicho ou são pulados.
 *  • google: termos EM PORTUGUÊS com o contexto real da fala (mais preciso e sem a
 *    limitação do dicionário); só cai no nicho quando não há palavra de conteúdo.
 */
/**
 * Palavras de conteúdo do trecho, únicas e ranqueadas (tema forte primeiro, depois
 * as mais longas). No fim acrescenta os temas do vídeo como candidatos extras.
 */
// Expressões em que a palavra não quer dizer o objeto: "todo mundo" (todos), "mão de obra"
// (trabalhadores), "de novo", "por conta", "dar certo": a palavra sai da busca.
export function dropIdioms(words) {
  const low = words.map((w) => String(w).toLowerCase().replace(/[^a-záàâãéêíóôõúüç0-9]/gi, ''));
  return low.map((w, i) => {
    const p1 = low[i - 1];
    const p2 = low[i - 2];
    if (w === 'mundo' && p1 === 'todo') return '';
    if (w === 'obra' && p1 === 'de' && p2 === 'mão') return '';
    if ((w === 'conta' || w === 'certo' || w === 'novo') && ['por', 'dar', 'deu', 'de'].includes(p1)) return '';
    if (w === 'cabeça' && p1 === 'na') return '';
    return w;
  });
}

function candidateTerms(seg, themeTerms = []) {
  const words = dropIdioms(seg.words?.length ? seg.words.map((w) => w.word) : String(seg.text || '').split(/\s+/))
    .filter((w) => w.length >= 4 && !STOP.has(w));
  const uniq = [...new Set(words)];
  // Prioriza os termos que TAMBÉM são tema do vídeo (mais relevantes), depois os
  // mais longos/específicos. NÃO adiciona temas que não foram ditos neste trecho —
  // isso evitava B-roll fora de contexto (imagem do tema num trecho genérico).
  // Palavra que vira uma CENA filmável ("tempo" → relógio, "cair" → gráfico caindo) vem antes:
  // é o que mostra o sentido da fala. Abstrata sem cena ("princípio", "felicidade") sai — trazia
  // imagem aleatória.
  const scene = (w) => (sceneFor(w) ? 1 : 0);
  return uniq.filter((w) => !isAbstract(w) || themeTerms.includes(w))
    .sort((a, b) => scene(b) - scene(a) || ((themeTerms.includes(b) ? 1 : 0) - (themeTerms.includes(a) ? 1 : 0)) || b.length - a.length);
}

/** Forma de verbo (gerúndio, passado, imperfeito) ou advérbio em -mente: não ilustra nada. */
export function isVerbish(w) {
  const n = String(w || '').toLowerCase();
  return /(ando|endo|indo|ondo)$/.test(n) || /(aram|eram|iram|avam|iam|ava|ia)$/.test(n) && n.length >= 6 && !/(ncia|logia|grafia|ria|tia|dia|mia|via|pia|sia|cia|gia)$/.test(n)
    || (/ou$/.test(n) && n.length >= 5) || /mente$/.test(n) || (/(amos|emos|imos)$/.test(n) && n.length >= 5);
}

/** Cara de adjetivo/particípio ("assustadores" fica de fora: "-ores" também é nome). */
export function isAdjectiveish(w) {
  return /(ados|adas|idos|idas|ado|ada|ido|ida|osos|osas|oso|osa|ivos|ivas|ivo|iva|áveis|íveis|ável|ível|antes|entes)$/.test(String(w || '').toLowerCase())
    && !/(estado|mercado|resultado|dado|lado|cuidado|soldado|vida|comida|bebida|saída|partida|medida|ida)$/.test(String(w || '').toLowerCase());
}
const ADJ_TAIL = /(al|ais|ico|ica|icos|icas|ivo|iva|ário|ária|ista|ês|esa|ano|ana|eiro|eira|ar)$/;

// Número por extenso não ilustra nada sozinho ("oitenta", "cinquenta").
const NUMBER_WORDS = /^(zero|dois|duas|três|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove|vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa|cem|cento|duzentos|trezentos|quatrocentos|quinhentos|seiscentos|setecentos|oitocentos|novecentos|mil|milhão|milhões|bilhão|bilhões)$/i;

const LINK = new Set(['de', 'da', 'do', 'das', 'dos']);
const bare = (w) => String(w || '').replace(/[^\p{L}\p{N}-]/gu, '');

/**
 * A palavra com o complemento dela na frase, para a busca de imagens entender o contexto:
 * "maior apagão de mão de obra" → "apagão de mão de obra"; "pesquisa do Manpower Group em
 * 2026" → "pesquisa do Manpower Group". Até 2 complementos "de/da/do + palavra", e nomes
 * próprios seguidos. Sem complemento, a palavra sozinha. Puro.
 */
export function contextQuery(seg, term) {
  const words = (seg?.words?.length ? seg.words.map((w) => w.word) : String(seg?.text || '').split(/\s+/)).map(bare).filter(Boolean);
  const low = (w) => w.toLowerCase();
  const i = words.findIndex((w) => low(w) === String(term).toLowerCase());
  if (i < 0) return term;
  const out = [words[i]];
  let k = i + 1;
  for (let ext = 0; ext < 2 && k + 1 < words.length; ext++) {
    if (!LINK.has(low(words[k]))) break;
    const next = words[k + 1];
    if (STOP.has(low(next)) || next.length < 3 || isVerbish(next)) break;
    out.push(low(words[k]), /^\p{Lu}/u.test(next) ? next : low(next));
    k += 2;
    // nome próprio composto ("Manpower Group", "Banco Central")
    while (k < words.length && /^\p{Lu}/u.test(words[k]) && out.length < 7) { out.push(words[k]); k++; }
    // adjetivo que fecha o complemento ("inteligência artificial")
    const adj = words[k];
    if (adj && !LINK.has(low(adj)) && !STOP.has(low(adj)) && adj.length >= 5 && !isVerbish(adj) && ADJ_TAIL.test(low(adj)) && out.length < 7) { out.push(low(adj)); k++; }
  }
  return out.join(' ');
}

export function pickBrollMoments(segments, themes, duration, opts = {}) {
  // espalha pelo vídeo INTEIRO: com o limite de imagens, uma a cada ~7 s a partir do começo
  // acabava nos primeiros 20 s e o resto do vídeo ficava sem nenhuma (o caso do vídeo de 1:45)
  const maxN = opts.brollMax ?? 6;
  const everySec = Math.max(opts.brollEverySec ?? 7, ((Number(duration) || 0) - (opts.brollSkipIntro ?? 2)) / Math.max(1, maxN) * 0.85);
  const clipLen = opts.brollClipLen ?? 3.2;
  const skipIntro = opts.brollSkipIntro ?? 2;
  const maxCount = opts.brollMax ?? 6;
  const minGap = opts.brollMinGap ?? 4;
  const themeTerms = themes.map((t) => t.term);

  const source = opts.imageSource === 'google' ? 'google' : 'pexels';
  // fonte padrão do app é 'mix' (todos os bancos): sem imageSource, vale como mix
  const mixed = !opts.imageSource || opts.imageSource === 'mix' || opts.imageSource === 'wikimedia';
  const moments = [];
  let nextAt = skipIntro;
  // Dedupe de query no VÍDEO INTEIRO (não só em sequência) — evita a mesma imagem
  // repetir em contextos diferentes. Cada momento recebe um termo de busca distinto.
  const usedQueries = new Set();
  const nq = (q) => String(q).toLowerCase().trim();
  for (const seg0 of segments || []) {
    // Frase que começa antes da abertura (ou colada no B-roll anterior): o B-roll entra no
    // primeiro ponto permitido DENTRO dela, com as palavras ditas dali em diante. Antes a
    // frase inteira era pulada — num vídeo curto com a fala numa frase só (a transcrição
    // junta), nenhum trecho virava busca e o vídeo saía sem B-roll.
    const from = Math.max(Number(seg0.start) || 0, skipIntro, nextAt);
    if ((Number(seg0.end) || 0) - from < 1.2) continue;
    const seg = from > seg0.start && seg0.words?.length
      ? { ...seg0, start: from, words: seg0.words.filter((w) => Number(w.end) > from + 0.05) }
      : seg0;
    if (seg.words && !seg.words.length && seg0.words?.length) continue;
    const niche = opts.niche; // {core, fallback, label} | null — casa o B-roll com o tema
    const cands = candidateTerms(seg, themeTerms);
    // RELEVÂNCIA: só usa termos que casam com o CONTEXTO — um tema do vídeo ou uma
    // palavra específica (>=5 letras). Palavra genérica solta é ignorada (melhor
    // ficar sem B-roll do que colocar uma imagem fora de contexto).
    const relevant = cands.filter((c) => sceneFor(c) || themeTerms.includes(c) || c.length >= 5);
    // relato sensível (morte, suicídio, abuso): sem imagem por cima — o rosto é o que importa
    if (isSensitive(seg.text || (seg.words || []).map((w) => w.word).join(' '))) continue;
    let query = null;
    let kw = null;
    // ACONTECIMENTO da frase primeiro ("a fábrica pegou fogo" → fábrica em chamas; "família,
    // velas, abraço" → aniversário): a imagem mostra o que aconteceu, não só o objeto citado
    const segText = seg.text || (seg.words || []).map((w) => w.word).join(' ');
    const evLang = source === 'google' ? 'pt' : 'en';
    const evQ = eventQuery(segText, evLang);
    if (evQ && !usedQueries.has(nq(evQ))) {
      const ev = eventOf(segText);
      const ws = (seg.words || []).map((w) => String(w.word || ''));
      const anchorWord = ws.find((w) => /^(f[aá]brica|pr[eé]dio|casa|cidade|loja|empresa|galp[aã]o|escrit[oó]rio)/i.test(w.replace(/[^\p{L}]/gu, ''))) || ws.find((w) => ev.re.test(w)) || null;
      query = evQ;
      kw = anchorWord ? anchorWord.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase() : null;
    }

    // Busca em português com contexto (Google Imagens / Wikimedia entendem): a palavra vai
    // com o complemento dela ("apagão" → "apagão de mão de obra"; sozinha trazia foto de falta
    // de luz) e verbo não vira busca ("vivendo", "mostrou"). O assunto da frase primeiro:
    // palavra com complemento, tema do vídeo; adjetivo ("assustadores") por último.
    const ptQuery = () => {
      const ranked = relevant.filter((c) => (sceneFor(c) || !isVerbish(c)) && !NUMBER_WORDS.test(c)).map((c, idx) => {
        const q0 = contextQuery(seg, c);
        // cena filmável só quando a palavra não tem complemento na frase nem é tema do vídeo
        // ("apagão de mão de obra" diz mais que a cena genérica de "Brasil")
        const sc = q0.toLowerCase() === c.toLowerCase() ? sceneFor(c, 'pt') : null;
        if (sc) return { c, q: sc, score: (themeTerms.includes(c) ? 2.5 : 1.5) - idx * 0.01 };
        const q = q0;
        // palavra solta, sem complemento, sem cena e fora dos temas ("fundada", "pensam",
        // "anos"): não vira busca — trazia imagem aleatória (melhor ficar sem)
        if (q.toLowerCase() === c.toLowerCase() && !themeTerms.includes(c)) return null;
        const score = (q.toLowerCase() !== c.toLowerCase() ? 3 : 0) + (themeTerms.includes(c) ? 2 : 0) - (isAdjectiveish(c) ? 2 : 0) - idx * 0.01;
        return { c, q, score };
      }).filter(Boolean).sort((a, b) => b.score - a.score);
      for (const { c, q } of ranked) {
        if (!usedQueries.has(nq(q)) && !usedQueries.has(nq(c))) { query = q; kw = c; return; }
      }
    };
    // Pexels: banco indexado em inglês → traduz (mini-dicionário) e casa com o nicho.
    const enQuery = () => {
      for (const c of relevant) {
        // cena filmável conhecida: a busca é a cena (sem o nicho na frente, que a desviava)
        const sc = sceneFor(c, 'en');
        if (!sc && !isTranslatable(c)) continue;
        const q = sc || (niche ? `${niche.core} ${translateQuery(c)}` : translateQuery(c)).trim();
        if (!usedQueries.has(nq(q))) { query = q; kw = c; return; }
      }
    };

    if (query) {
      // já veio do acontecimento da frase
    } else if (source === 'google') {
      ptQuery();
      if (!query) {
        const nl = nicheLabelPt(niche);
        if (nl && !usedQueries.has(nq(nl))) { query = nl; kw = nl; }
      }
    } else {
      enQuery();
      // "Tudo" (mix) também busca no Google e no Wikimedia, que entendem português: sem
      // tradução, a busca em português com contexto (antes o trecho ficava sem B-roll)
      if (!query && mixed) ptQuery();
      if (!query && niche && !usedQueries.has(nq(niche.fallback))) { query = niche.fallback; kw = niche.core; }
    }

    if (!query) continue; // nenhum termo NOVO para este trecho → pula (melhor que repetir)
    const end = Math.min(seg.start + clipLen, duration);
    if (end - seg.start < 1) continue;
    usedQueries.add(nq(query));
    moments.push({ start: seg.start, end, query, term: kw });
    nextAt = seg.start + Math.max(everySec, minGap);
    if (moments.length >= maxCount) break;
  }
  return moments;
}

/** Texto falado durante um momento (para saber se é relato sensível). */
function spokenIn(segments, m) {
  // a frase de antes e a de depois também contam: "the lowest moment… wanting to end it"
  return (segments || []).flatMap((s) => s.words || []).filter((w) => !w.removed && w.end > m.start - 5 && w.start < m.end + 5).map((w) => w.word).join(' ');
}

/**
 * B-roll na hora certa: cada imagem entra na palavra que ilustra e sai antes da próxima ideia;
 * relato sensível fica sem imagem; sem sobreposição. Exportado para teste.
 */
export function alignToSpeech(moments, segments, duration) {
  const out = snapBrollMoments(moments, segments, { duration, textAt: (m) => spokenIn(segments, m) });
  const moved = out.filter((m) => m.anchored).length;
  if (moved) log.info(`B-roll: ${moved} imagem(ns) encaixada(s) na palavra falada`);
  return out;
}

/**
 * Vídeo de fé. Se a fala CONTA uma passagem (Davi e Saul na caverna), as imagens são só os momentos
 * dela, na ordem, e nada na parte em que a pessoa fala com quem assiste. Sem história reconhecida,
 * valem as passagens citadas (bibleScenes.js). Da análise por IA só entra o que é cena bíblica; as
 * buscas por palavra solta ("sozinho", "chefe", "escolheu") ficam de fora: melhor o rosto do que uma
 * imagem sem sentido. Puro.
 */
export function withBible(moments, segments, { duration, max = 6, lang = 'en' } = {}) {
  const text = (segments || []).map((s) => s.text || (s.words || []).map((w) => w.word).join(' ')).join(' ');
  const pt = (m) => ({ ...m, query: lang === 'pt' ? m.queryPt : m.query }); // queryPt fica: é o nome do momento na faixa
  const story = storyOf(text);
  if (story) {
    const list = storyMoments(segments, story, { duration, max: brollLimit([{ story: 1 }], max) }).map(pt);
    if (list.length) return list;
  }
  const own = bibleMoments(segments, { duration, max, faith: true, strict: true }).map(pt);
  const used = new Set(own.map((m) => m.bible));
  const out = [...own];
  for (const m0 of moments || []) {
    if (out.length >= max) break;
    const said = m0.entity || m0.query;
    const found = bibleSceneFor(said, { faith: false });
    const scene = found?.scene.w >= 2 ? found.scene : null;
    // passagem que não está na lista, mas a IA descreveu com o personagem ("hannah praying temple")
    const names = scene ? scene.must : bibleNames(m0.query);
    if (!names.length || (scene && used.has(scene.id))) continue;
    const { entity, entityKind, ...rest } = m0;
    const m = { ...rest, query: scene ? (lang === 'pt' ? scene.pt : scene.en) : m0.query, bible: scene?.id || `ia-${names[0]}`, must: names };
    if (out.some((o) => m.start < o.end + 2 && m.end > o.start - 2)) continue;
    if (scene) used.add(scene.id);
    out.push(m);
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * @returns {Promise<{provider,themes:Array,brollMoments:Array}>}
 */
export async function analyze(transcript, meta, options) {
  // A transcrição editada na timeline não traz o texto inteiro (só os segmentos): sem
  // isto os temas viravam a palavra "undefined".
  const fullText = transcript.text || (transcript.segments || []).map((s) => s.text || (s.words || []).filter((w) => !w.removed).map((w) => w.word).join(' ')).join(' ');
  transcript = { ...transcript, text: fullText };
  const themes = extractThemes(fullText);
  // Nicho do vídeo: escolha do usuário (options.niche) ou detecção pela fala. Faz o
  // B-roll casar com o tema (liderança, médico, mentor...).
  let niche = resolveNiche(options.niche, transcript.text);
  // a fala conta uma história da Bíblia (mesmo num vídeo de liderança): vale o modo bíblico
  const story = niche?.id === 'faith' ? null : storyOf(transcript.text);
  if (story) { niche = resolveNiche('faith', ''); log.info(`a fala conta uma história da Bíblia: ${story.title}`); }
  if (niche) log.info(`nicho do vídeo: ${niche.id}${options.niche && options.niche !== 'auto' ? ' (definido)' : ' (detectado)'}`);

  const faith = niche?.id === 'faith';
  const bible = (list) => (faith ? withBible(list, transcript.segments, { duration: meta.duration, max: options.brollMax ?? 6, lang: options.imageSource === 'google' ? 'pt' : 'en' }) : list);

  // Camada por IA (opcional): melhora a relevância dos momentos/queries.
  // A chave da Anthropic do USUÁRIO (options.anthropicKey, vinda das Configurações)
  // tem prioridade; senão, cai para a config do servidor (.env).
  // Basta ter a chave (do usuário ou do servidor) para ligar o B-roll por IA —
  // não precisa também setar ANALYZE_PROVIDER.
  const anthropicKey = options.anthropicKey || config.analyze.anthropicKey;
  const useOpenAI = !anthropicKey && config.analyze.provider === 'openai' && config.analyze.openaiKey;
  const useGroq = !anthropicKey && !useOpenAI && Boolean(config.analyze.groqKey);
  // App de PC sem chave de IA: a IA da conta do site entende o assunto do vídeo
  const remote = !anthropicKey && !useOpenAI && !useGroq ? remoteLlm(options._jobId) : {};
  const useRemote = Boolean(remote.remoteToken);
  if (options.broll && (anthropicKey || useOpenAI || useGroq || useRemote)) {
    const provider = anthropicKey ? 'anthropic' : useOpenAI ? 'openai' : useGroq ? 'groq' : 'nuvem';
    try {
      const nicheLabel = niche ? NICHES[niche.id]?.label : null;
      const imageSource = options.imageSource === 'google' ? 'google' : 'pexels';
      const llm = anthropicKey
        ? await analyzeWithClaude(transcript, meta, options, { ...config.analyze, anthropicKey, niche: nicheLabel, imageSource })
        : useOpenAI
          ? await analyzeWithOpenAI(transcript, meta, options, { ...config.analyze, niche: nicheLabel, imageSource })
          : useGroq
            ? await analyzeWithGroq(transcript, meta, options, { ...config.analyze, niche: nicheLabel, imageSource })
            : await analyzeWithRemote(transcript, meta, options, { ...remote, niche: nicheLabel, imageSource });
      if (llm?.brollMoments?.length) {
        // nomes que a IA deixou passar (marcas da lista, nomes compostos) também entram
        if (!faith) llm.brollMoments = withEntityMoments(llm.brollMoments, transcript.segments, { duration: meta.duration, max: options.brollMax ?? 6 });
        llm.brollMoments = alignToSpeech(bible(llm.brollMoments), transcript.segments, meta.duration);
        log.ok(`análise por IA (${provider}): ${llm.brollMoments.length} momentos${llm.topic ? ` · assunto: ${llm.topic}` : ''}${niche ? ` · nicho ${niche.id}` : ''}`);
        return { provider, themes: llm.themes?.length ? llm.themes : themes, brollMoments: llm.brollMoments, niche: niche?.id || null, topic: llm.topic || null };
      }
    } catch (err) {
      log.warn(`análise por IA falhou (${err.message}); usando heurística`);
    }
  }

  const brollMoments = options.broll
    ? alignToSpeech(bible(withEntityMoments(pickBrollMoments(transcript.segments, themes, meta.duration, { ...options, niche }), transcript.segments, { duration: meta.duration, max: options.brollMax ?? 6 })), transcript.segments, meta.duration)
    : [];
  return { provider: 'heuristic', themes, brollMoments, niche: niche?.id || null };
}
