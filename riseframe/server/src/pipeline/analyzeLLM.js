import { makeLogger } from '../logger.js';
import { entityQuery } from './entities.js';

const log = makeLogger('analyze-ai');

/**
 * Representação compacta da transcrição (tempo + texto) para o LLM. Vídeo longo: junta
 * segmentos vizinhos em blocos para o vídeo INTEIRO caber (antes só os 80 primeiros
 * segmentos iam, e o B-roll ficava todo no começo).
 */
export function compactTranscript(transcript, maxLines = 120) {
  const segs = (transcript.segments || []).filter((s) => String(s.text || '').trim());
  const per = Math.max(1, Math.ceil(segs.length / maxLines));
  const lines = [];
  for (let i = 0; i < segs.length; i += per) {
    const group = segs.slice(i, i + per);
    lines.push(`[${group[0].start.toFixed(1)}s] ${group.map((s) => s.text.trim()).join(' ')}`);
  }
  return lines.join('\n');
}

const INSTRUCTION = (duration, maxCount, niche, source = 'pexels') => {
  // A query segue a FONTE de imagens: Pexels é indexado em inglês; Google Imagens
  // busca melhor em português com o contexto real da fala.
  const queryRule = source === 'google'
    ? `"query" — termos de busca EM PORTUGUÊS que representem CONCRETAMENTE o que está sendo dito no trecho (ex.: "reunião de equipe", "médico com paciente", "gráfico de crescimento"), visuais e ALINHADOS ao nicho.`
    : `"query" — termos de busca EM INGLÊS para um banco de vídeos (ex.: "business leadership team", "doctor hospital", "mentor coaching"), concretos, visuais e ALINHADOS ao nicho. Monte a busca como uma CENA filmável — quem + fazendo o quê + onde (2 a 5 palavras: "woman recording video phone", "entrepreneur planning laptop office") — nunca só um conceito abstrato ("mindset", "success", "energy", "brain", "growth"), que traz imagens aleatórias.`;
  return `Você seleciona momentos de B-roll para um editor de vídeo. Recebe a transcrição com marcações de tempo (em segundos) de um vídeo de ${duration.toFixed(0)}s.
${niche
    ? `O NICHO/LINGUAGEM do vídeo é: ${niche}. TODAS as buscas devem ser visualmente coerentes com esse nicho (o clima, as pessoas e os cenários precisam combinar com ${niche}).`
    : `Primeiro, identifique o NICHO/tema do vídeo (ex.: liderança, medicina, mentoria, finanças, fitness) e mantenha TODAS as buscas visualmente coerentes com ele.`}
${/B[ií]blia/.test(niche || '') ? 'VÍDEO DE FÉ: primeiro identifique QUAL passagem ou história da Bíblia está sendo contada. Cada imagem é um momento DESSA história, na ordem em que a fala conta, como num filme bíblico, sempre com o nome do personagem na busca ("david cuts the corner of saul robe", "jesus crucifixion scene", "moses parting the red sea", "prodigal son returns father hug"). Nunca uma foto genérica, um cenário moderno, nem o nome da pessoa como "entity". Palavra solta não é cena: em "e quem entra na caverna, sozinho, o rei Saul", a imagem é o rei Saul entrando na caverna, não uma pessoa sozinha. Na parte em que a pessoa aplica a história à vida de quem assiste (trabalho, chefe, família, "me siga"), NÃO sugira imagem: fica o rosto. Trate o assunto com respeito.\n' : ''}Antes de escolher, entenda o ASSUNTO CENTRAL do vídeo (sobre o que a pessoa está falando, para quem e com qual objetivo). Toda imagem precisa deixar CLARO esse assunto para quem assiste sem som: mostre a cena concreta do que está sendo dito naquele trecho, dentro do contexto do assunto central (ex.: num vídeo sobre cobrar resultados da equipe, "metas" vira "gestor revisando metas com a equipe em reunião", e não "alvo com flecha"). Evite imagens genéricas, abstratas, de ícones ou de texto, e nada que contradiga o que está sendo dito.
NOMES CITADOS VÊM PRIMEIRO: sempre que a fala citar pelo nome uma MARCA/empresa/produto (Apple, Nike, iPhone, Coca-Cola, Nubank), uma PESSOA (Elon Musk, Steve Jobs, Neymar), um LUGAR (São Paulo, Paris, Times Square), uma obra, evento ou qualquer coisa específica, o momento em que ela é citada DEVE mostrar exatamente isso: devolva "entity" com o nome oficial (ex.: "Apple") e "kind" ("brand" para marca/empresa/produto, "person", "place" ou "other"). Nesses momentos a "query" é o próprio nome — marca: "<nome> logo" (ex.: "Apple logo", "Nike logo"); pessoa/lugar/outro: o nome (ex.: "Elon Musk", "Torre Eiffel") — nunca uma cena genérica. Cada nome entra uma vez (na primeira vez que é citado).
Escolha até ${maxCount} momentos onde inserir imagens de apoio, distribuídos ao longo do vídeo INTEIRO (evite a introdução e escolha trechos em que a fala cita algo que dá para mostrar). IMPORTANTE: cada "query" deve ser DIFERENTE das demais — nunca repita o mesmo termo de busca, para não repetir imagens ao longo do vídeo.
COERÊNCIA COM A FALA (o mais importante): a imagem mostra o SENTIDO DA FRASE INTEIRA naquele contexto, não a palavra solta (numa fala sobre memória, "guardar aquele momento" é "pessoa olhando fotos antigas", não um cofre; "isso vai cair" numa fala sobre moeda é "gráfico caindo", não uma pessoa caindo). Mostre o ACONTECIMENTO, não só o objeto: "a fábrica pegou fogo" é uma fábrica EM CHAMAS (não uma fábrica qualquer); "família, velas, abraço" é uma festa de aniversário; "o céu da cidade fica vermelho" num incêndio é a cidade em chamas à noite. Expressão não é objeto: "todo mundo" não é o planeta, "mão de obra" não é uma obra. Ideia abstrata vira uma cena concreta que quem assiste sem som entende. Espalhe as imagens pelo vídeo INTEIRO (do começo ao fim), não só no começo. Se o trecho não tem nada que dê para mostrar com coerência, NÃO escolha esse trecho — melhor sem imagem do que uma imagem fora de contexto. Nunca ponha imagem por cima de relato pessoal sensível (morte, suicídio, abuso, doença grave, luto): ali o rosto da pessoa é o que importa.
Para cada momento devolva: "anchor" (a palavra ou expressão EXATA da transcrição, como foi dita, que a imagem ilustra — a imagem entra no instante em que ela é falada), "start" (segundo de início, número), "end" (fim, número, 1.5–4s após o start) e ${queryRule} (nos momentos de nome, a query segue a regra dos NOMES acima), mais "entity" e "kind" quando for um nome citado.
Também devolva "topic" (o assunto central em uma frase curta, em português), "niche" (o nicho em 1-2 palavras, em português) e "themes": 3–6 temas centrais.
Responda APENAS com JSON no formato: {"topic":"...","niche":"...","themes":["..."],"brollMoments":[{"anchor":"...","start":0,"end":0,"query":"..."},{"anchor":"Apple","start":0,"end":0,"query":"Apple logo","entity":"Apple","kind":"brand"}]}`;
};

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    const m = text.match(/\{[\s\S]*\}/);
    if (m) return JSON.parse(m[0]);
    throw new Error('resposta não-JSON');
  }
}

function normalize(data, duration, maxCount) {
  const seen = new Set(); // dedupe de query → evita repetir a mesma imagem
  const moments = (data.brollMoments || data.moments || [])
    .map((m) => {
      const entity = String(m.entity || '').trim().slice(0, 60);
      const kind = ['brand', 'person', 'place', 'other'].includes(m.kind) ? m.kind : 'other';
      const anchor = String(m.anchor || '').trim().slice(0, 60);
      return {
        ...(anchor ? { anchor } : {}),
        start: Math.max(0, Number(m.start) || 0),
        end: Math.min(duration, Number(m.end) || (Number(m.start) || 0) + 3),
        query: String(m.query || m.q || '').trim() || (entity ? entityQuery(entity, kind) : ''),
        ...(entity ? { entity, entityKind: kind, term: entity } : {}),
      };
    })
    .filter((m) => m.query && m.end - m.start >= 0.8 && m.start < duration)
    .filter((m) => {
      const k = m.query.toLowerCase().trim();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, maxCount);
  const themes = (data.themes || []).map((t) => ({ term: String(t).toLowerCase(), count: 1 })).slice(0, 6);
  return { themes, brollMoments: moments, topic: String(data.topic || '').slice(0, 160) };
}

// ─── Anthropic (Claude) via SDK oficial ───────────────────────────────
export async function analyzeWithClaude(transcript, meta, options, cfg) {
  const maxCount = options.brollMax ?? 6;
  const model = cfg.model || 'claude-opus-5-5';
  // Opus 5.5 com pensamento adaptativo (llm.js askClaude): escolhe os momentos de B-roll
  const { askClaude } = await import('./llm.js');
  const text = await askClaude(INSTRUCTION(meta.duration, maxCount, cfg.niche, cfg.imageSource), compactTranscript(transcript), { ...cfg, model }, { maxTokens: 16000, task: 'analyze' });
  log.info(`Claude (${model}) respondeu ${text.length} chars`);
  return normalize(parseJson(text), meta.duration, maxCount);
}

// ─── OpenAI / Groq via HTTP (API no formato OpenAI; fetch é aceitável aqui) ───────
export async function analyzeWithOpenAI(transcript, meta, options, cfg) {
  return chatJson(transcript, meta, options, cfg, { url: 'https://api.openai.com/v1/chat/completions', key: cfg.openaiKey, model: cfg.openaiModel || 'gpt-4o-mini', label: 'OpenAI' });
}

/** Groq (Llama): a mesma chave da transcrição já basta para o B-roll entender o assunto. */
export async function analyzeWithGroq(transcript, meta, options, cfg) {
  return chatJson(transcript, meta, options, cfg, { url: 'https://api.groq.com/openai/v1/chat/completions', key: cfg.groqKey, model: cfg.groqModel || 'llama-3.3-70b-versatile', label: 'Groq' });
}

/** App de PC sem chave: a IA da conta do site analisa (só o texto vai). */
export async function analyzeWithRemote(transcript, meta, options, cfg) {
  const { askRemoteText } = await import('./llm.js');
  const maxCount = options.brollMax ?? 6;
  const text = await askRemoteText(INSTRUCTION(meta.duration, maxCount, cfg.niche, cfg.imageSource), compactTranscript(transcript), cfg, { maxTokens: 1500 });
  log.info(`IA da conta respondeu ${text.length} chars`);
  return normalize(parseJson(text), meta.duration, maxCount);
}

async function chatJson(transcript, meta, options, cfg, { url, key, model, label }) {
  const maxCount = options.brollMax ?? 6;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(45000),
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      max_tokens: 1200,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: INSTRUCTION(meta.duration, maxCount, cfg.niche, cfg.imageSource) },
        { role: 'user', content: compactTranscript(transcript) },
      ],
    }),
  });
  if (!res.ok) throw new Error(`${label} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  const text = data.choices?.[0]?.message?.content || '';
  log.info(`${label} (${model}) respondeu ${text.length} chars`);
  return normalize(parseJson(text), meta.duration, maxCount);
}
