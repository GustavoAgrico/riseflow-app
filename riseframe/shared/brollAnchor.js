// B-roll COERENTE com a fala (o que as referências de cortes de podcast fazem):
// - a imagem entra NA PALAVRA que ela ilustra (não no começo da frase) e sai antes da próxima
//   ideia — nunca atravessa para uma frase de outro assunto;
// - palavra abstrata vira uma CENA filmável que mostra o sentido ("mente" → pessoa lembrando,
//   "tempo" → relógio, "cair" → gráfico caindo) em vez de uma busca solta que traz qualquer coisa;
// - relato sensível (morte, suicídio, abuso, doença grave) fica sem B-roll: o rosto da pessoa é o
//   que importa (como no corte da carta do irmão, 23 s sem nenhuma imagem por cima).
// Puro: usado pela análise do servidor (IA e regras) e conferido nos testes.

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9$%-]/g, '');

/**
 * Conceito → cena filmável. `k` são radicais (sem acento) em português e inglês; `pt` e `en` são as
 * buscas. A ordem importa: o primeiro radical que casar vence.
 */
export const VISUAL_SCENES = [
  { k: ['mente', 'memori', 'lembr', 'cerebr', 'mind', 'memor', 'brain', 'remember'], pt: 'pessoa pensativa lembrando olhando fotos', en: 'person remembering looking at old photos' },
  { k: ['emoca', 'emoci', 'emotion', 'feeling', 'sentiment'], pt: 'pessoa emocionada com lágrimas nos olhos', en: 'emotional person close up tears' },
  { k: ['conflit', 'brig', 'discuss', 'conflict', 'argument', 'fight'], pt: 'duas pessoas discutindo', en: 'two people arguing' },
  { k: ['mudanc', 'transform', 'change'], pt: 'borboleta saindo do casulo', en: 'butterfly emerging cocoon' },
  { k: ['tempo', 'relogi', 'hora=', 'horas=', 'time=', 'clock', 'hour', 'minut'], pt: 'relógio ponteiros correndo', en: 'clock hands ticking close up' },
  { k: ['dinheir', 'grana', 'reais=', 'dolar', 'money', 'cash', 'dollar', 'rupee', 'rupia'], pt: 'notas de dinheiro contando', en: 'counting money banknotes' },
  { k: ['invest', 'stock', 'market'], pt: 'gráfico da bolsa de valores na tela', en: 'stock market chart screen' },
  { k: ['prata', 'silver'], pt: 'barras de prata', en: 'silver bars bullion' },
  { k: ['ouro', 'gold'], pt: 'barras de ouro', en: 'gold bars bullion' },
  { k: ['imove', 'casa=', 'casas=', 'apartament', 'estate', 'house', 'home='], pt: 'casa moderna fachada', en: 'modern house exterior' },
  { k: ['petrole', 'oleo', 'oil', 'barril'], pt: 'barris de petróleo', en: 'oil barrels industry' },
  { k: ['gas', 'gases'], pt: 'cilindros de gás industrial', en: 'gas cylinders industry' },
  { k: ['cresc', 'subir', 'subiu', 'aument', 'lucr', 'grow', 'rise', 'profit', 'increas'], pt: 'gráfico de crescimento subindo', en: 'growth chart going up' },
  { k: ['caind', 'caiu=', 'cair=', 'queda', 'crise', 'down=', 'fall', 'crash', 'crisis', 'collaps'], pt: 'gráfico caindo vermelho', en: 'red chart falling down' },
  { k: ['famil', 'family'], pt: 'família reunida em casa', en: 'family together at home' },
  { k: ['irma', 'brother', 'sister', 'sibling'], pt: 'irmãos abraçados', en: 'brothers hugging' },
  { k: ['pai', 'father', 'dad'], pt: 'pai e filho juntos', en: 'father and son together' },
  { k: ['mae', 'mother', 'mom'], pt: 'mãe e filho juntos', en: 'mother and child together' },
  { k: ['parent'], pt: 'pais com os filhos', en: 'parents with children' },
  { k: ['filh', 'crianc', 'child', 'kid', 'son', 'daughter'], pt: 'criança brincando', en: 'child playing' },
  { k: ['carta=', 'cartas=', 'letter'], pt: 'mão segurando uma carta escrita à mão', en: 'hand holding handwritten letter' },
  { k: ['escrev', 'caderno', 'anotar', 'write', 'writing', 'journal'], pt: 'mão escrevendo num caderno', en: 'hand writing in notebook' },
  { k: ['conteud', 'gravar', 'gravando', 'content', 'record'], pt: 'pessoa gravando vídeo com o celular', en: 'person recording video smartphone' },
  { k: ['youtube'], pt: 'tela do YouTube no celular', en: 'youtube app on phone screen' },
  { k: ['instagram', 'reels'], pt: 'pessoa rolando o Instagram no celular', en: 'scrolling instagram on phone' },
  { k: ['tiktok'], pt: 'pessoa rolando o TikTok no celular', en: 'scrolling tiktok on phone' },
  { k: ['rede social', 'redes', 'social', 'likes', 'curtid', 'seguidor', 'follow', 'engaj', 'engag', 'algoritm', 'algorithm'], pt: 'notificações de curtidas no celular', en: 'social media likes notifications phone' },
  { k: ['celular', 'phone', 'smartphone'], pt: 'pessoa usando o celular', en: 'person using smartphone' },
  { k: ['publico', 'audienc', 'plateia', 'audience', 'crowd'], pt: 'plateia assistindo', en: 'audience watching' },
  { k: ['sucess', 'vitori', 'conquist', 'success', 'victory'], pt: 'pessoa comemorando no topo da montanha', en: 'person celebrating on mountain top' },
  { k: ['fracass', 'erro=', 'erros=', 'errar', 'fail', 'mistake', 'error'], pt: 'pessoa frustrada com as mãos na cabeça', en: 'frustrated person hands on head' },
  { k: ['medo', 'ansied', 'fear', 'anxiety', 'afraid'], pt: 'pessoa ansiosa no escuro', en: 'anxious person in the dark' },
  { k: ['liberd', 'livre', 'freedom', 'free='], pt: 'pessoa de braços abertos na natureza', en: 'person arms open freedom nature' },
  { k: ['escrav', 'preso=', 'prisao', 'corrente', 'slave', 'chain', 'prison'], pt: 'correntes se quebrando', en: 'breaking chains' },
  { k: ['trein', 'academi', 'muscul', 'gym', 'workout', 'train'], pt: 'pessoa treinando na academia', en: 'person working out gym' },
  { k: ['trabalh', 'escritor', 'work', 'job', 'office'], pt: 'pessoa trabalhando no notebook', en: 'person working on laptop office' },
  { k: ['empres', 'negoci', 'business', 'company', 'startup'], pt: 'reunião de negócios no escritório', en: 'business meeting office' },
  { k: ['client', 'customer'], pt: 'atendimento ao cliente sorrindo', en: 'customer service smiling' },
  { k: ['venda', 'vender', 'vendas', 'sales', 'sell'], pt: 'aperto de mão fechando negócio', en: 'handshake closing deal' },
  { k: ['equipe', 'time de', 'team'], pt: 'equipe trabalhando junta', en: 'team working together' },
  { k: ['lider', 'leader', 'chefe', 'boss'], pt: 'líder conduzindo reunião', en: 'leader leading meeting' },
  { k: ['saude', 'health', 'medic', 'doctor'], pt: 'médico atendendo paciente', en: 'doctor with patient' },
  { k: ['aliment', 'dieta', 'food', 'diet', 'eat'], pt: 'prato de comida saudável', en: 'healthy food plate' },
  { k: ['viag', 'travel', 'trip'], pt: 'pessoa viajando com mala no aeroporto', en: 'traveler with suitcase airport' },
  { k: ['cidade', 'city'], pt: 'cidade vista de cima', en: 'city aerial view' },
  { k: ['sorte', 'luck', 'lucky'], pt: 'trevo de quatro folhas', en: 'four leaf clover' },
  { k: ['guerra', 'war', 'soldad', 'soldier'], pt: 'soldados em campo', en: 'soldiers in the field' },
  { k: ['nacao', 'country', 'nation', 'america', 'brasil'], pt: 'bandeira tremulando', en: 'flag waving' },
  { k: ['escola=', 'escolas=', 'estud', 'faculd', 'school', 'study', 'college', 'universit'], pt: 'estudante estudando com livros', en: 'student studying books' },
  { k: ['livro', 'leitur', 'ler=', 'book', 'reading'], pt: 'pessoa lendo um livro', en: 'person reading a book' },
  { k: ['ideia', 'idea', 'criativ', 'creativ'], pt: 'lâmpada acendendo', en: 'light bulb turning on' },
  { k: ['decis', 'escolh', 'decision', 'choice', 'choose'], pt: 'pessoa diante de dois caminhos', en: 'person at crossroads two paths' },
  { k: ['sonh', 'dream'], pt: 'pessoa olhando o horizonte ao pôr do sol', en: 'person looking at horizon sunset' },
  { k: ['jovem', 'younger', 'young', 'youth'], pt: 'jovem sozinho caminhando na cidade', en: 'young man walking alone city' },
  { k: ['telefon', 'phone call', 'ligacao', 'ligou'], pt: 'telefone antigo tocando', en: 'old telephone ringing' },
  { k: ['seguro=', 'seguros=', 'seguradora', 'insurance'], pt: 'pessoa assinando apólice de seguro', en: 'signing insurance papers' },
  { k: ['planilha', 'spreadsheet'], pt: 'planilha financeira na tela do computador', en: 'financial spreadsheet on computer screen' },
  { k: ['funcionari', 'operari', 'empregados', 'colaborador', 'employee', 'worker'], pt: 'operários de fábrica reunidos', en: 'factory workers team' },
  { k: ['salari', 'paycheck', 'salary'], pt: 'pagamento de salário em dinheiro', en: 'paycheck salary money' },
  { k: ['divida', 'debt', 'boleto', 'contas='], pt: 'contas e dívidas sobre a mesa', en: 'unpaid bills debt on table' },
  { k: ['comida', 'jantar', 'almoco', 'dinner', 'meal'], pt: 'família jantando à mesa', en: 'family dinner at table' },
  { k: ['fumaca', 'smoke'], pt: 'fumaça escura subindo', en: 'dark smoke rising' },
  { k: ['ruina', 'escombro', 'destrocos', 'ruins', 'rubble'], pt: 'ruínas de prédio queimado', en: 'burned building ruins' },
  { k: ['predio', 'edificio', 'building'], pt: 'prédio comercial visto de fora', en: 'commercial building exterior' },
  { k: ['reconstr', 'rebuild', 'construction'], pt: 'obra de reconstrução de prédio', en: 'building construction site' },
  { k: ['fabrica', 'industria', 'galpao', 'factory', 'industry'], pt: 'fábrica com linha de produção', en: 'factory production line' },
  { k: ['qualidad', 'quality'], pt: 'artesão trabalhando com cuidado', en: 'craftsman careful work detail' },
  { k: ['quantidad', 'quantity'], pt: 'pilha enorme de caixas', en: 'huge pile of boxes' },
  { k: ['princip', 'principle', 'fundament'], pt: 'mão construindo a base de uma estrutura', en: 'hands building foundation blocks' },
];

/**
 * O ACONTECIMENTO da frase (o que a imagem precisa mostrar além do objeto): "a fábrica pegou
 * fogo" é fábrica EM CHAMAS, não uma fábrica qualquer; "família, velas, abraço" é aniversário.
 * Ordem = prioridade. `with(nounPt, nounEn)` monta a busca com o objeto da frase. Puro.
 */
export const EVENT_SCENES = [
  { id: 'fogo', re: /\b(fogo|incendi\w*|chamas?|queim\w*|labareda\w*|fire|flames?|burn\w*|blaze)\b/i, pt: 'incêndio com chamas à noite', en: 'big fire flames at night', with: (p, e) => [`${p} em chamas`, `${e} on fire`] },
  { id: 'enchente', re: /\b(enchente|inunda\w*|alag\w*|flood\w*)\b/i, pt: 'rua alagada por enchente', en: 'flooded street', with: (p, e) => [`${p} alagada por enchente`, `flooded ${e}`] },
  { id: 'aniversario', re: /\b(anivers[aá]rio|velas|bolo|parab[eé]ns|birthday|candles)\b/i, pt: 'família comemorando aniversário com bolo e velas', en: 'family birthday party cake candles' },
  { id: 'natal', re: /\b(natal|natalin\w*|christmas)\b/i, pt: 'família no Natal com árvore iluminada', en: 'family christmas tree lights' },
  { id: 'demissao', re: /\b(demiti\w*|demiss\w*|desempreg\w*|sem trabalho|fechar as portas|fired|layoff\w*)\b/i, pt: 'funcionário saindo com caixa de pertences', en: 'employee leaving office with box' },
];
const NOUN_EN = { fabrica: 'factory', industria: 'factory', galpao: 'warehouse', predio: 'building', edificio: 'building', casa: 'house', cidade: 'city', loja: 'store', empresa: 'company building', escritorio: 'office', floresta: 'forest', carro: 'car', escola: 'school', igreja: 'church', rua: 'street', bairro: 'neighborhood', hospital: 'hospital', fazenda: 'farm', mercado: 'market' };
const NOUN_PT = { fabrica: 'fábrica', industria: 'indústria', galpao: 'galpão', predio: 'prédio', edificio: 'edifício', escritorio: 'escritório' };

/** O acontecimento da frase (ou null). Puro. */
export function eventOf(text) {
  const t = String(text || '');
  return EVENT_SCENES.find((e) => e.re.test(t)) || null;
}

/**
 * Busca de cena para o trecho com acontecimento: o acontecimento junto do objeto citado na frase
 * ("fábrica em chamas" / "factory on fire"), ou a cena do acontecimento sozinha. Sem
 * acontecimento: null (vale a busca normal). Puro.
 */
export function eventQuery(text, lang = 'en') {
  const ev = eventOf(text);
  if (!ev) return null;
  const words = String(text || '').split(/\s+/).map(norm);
  const noun = ev.with ? words.find((w) => NOUN_EN[w]) : null;
  if (noun) {
    const [pt, en] = ev.with(NOUN_PT[noun] || noun, NOUN_EN[noun]);
    return lang === 'pt' ? pt : en;
  }
  return lang === 'pt' ? ev.pt : ev.en;
}

/** Relato sensível: a imagem por cima tiraria o foco (e pode ofender). Puro. */
const SENSITIVE = /(suic|se matar|tirar a (pr[oó]pria )?vida|end it|kill myself|morr|morte|faleceu|funeral|velorio|death|died|abus|estupr|rape|violenc|cancer|c[aâ]ncer|overdose|luto|grief)/i;
export const isSensitive = (text) => SENSITIVE.test(String(text || '').normalize('NFC'));

/** A cena filmável de uma palavra (ou null). `lang`: 'pt' | 'en'. Puro. */
export function sceneFor(term, lang = 'en') {
  const n = norm(term);
  if (n.length < 3) return null;
  for (const s of VISUAL_SCENES) {
    if (s.k.some((k) => {
      // "casa=" casa só a palavra exata (senão "casamento" virava casa); radicais de até 3 letras
      // também ("gas" ≠ "gastar"); o resto casa pelo começo da palavra ("cresc" → "crescer")
      const short = norm(k).length <= 3;
      const kk = norm(k.replace(/=$/, ''));
      // radical curto: só a palavra ou o plural em "-es" ("pais" fica de fora: país × pais)
      if (short) return n === kk || n === `${kk}es`;
      if (k.endsWith('=')) return n === kk || n === `${kk}s` || n === `${kk}es`;
      return n.startsWith(kk);
    })) return lang === 'pt' ? s.pt : s.en;
  }
  return null;
}

/** Palavra abstrata sem cena conhecida (não ilustra nada sozinha). Puro. */
export function isAbstract(word) {
  const n = norm(word);
  if (sceneFor(n)) return false;
  return /(cao|coes|dade|dades|ismo|encia|ancia|mento|mentos|eza|ice|tion|ness|ity|ment|ence|ance)$/.test(n);
}

const flatWords = (segments) => (segments || []).flatMap((s) => (s.words || []).map((w) => ({ ...w, seg: s })))
  .filter((w) => !w.removed && Number.isFinite(Number(w.start)) && Number.isFinite(Number(w.end)));

/**
 * Encaixa um momento de B-roll na fala: começa ~0,12 s antes da palavra que ele ilustra
 * (`anchor`, `term` ou o começo da busca) e termina antes da próxima frase (+0,35 s de folga),
 * com 1,4 s no mínimo. Sem a palavra por perto, devolve o momento como veio. Puro.
 */
export function snapMoment(m, segments, { lead = 0.12, minLen = 1.4, maxLen = 4, search = 3, duration = Infinity } = {}) {
  if (m.bible) return m; // cena bíblica: já vem na palavra da passagem (bibleScenes.js)
  const words = flatWords(segments);
  if (!words.length) return m;
  const targets = [m.anchor, m.term, m.entity].map((x) => String(x || '').trim()).filter(Boolean);
  const len0 = Math.max(minLen, Math.min(maxLen, (Number(m.end) || 0) - (Number(m.start) || 0) || 2.5));
  const near = words.filter((w) => w.end > Number(m.start) - search && w.start < Number(m.end) + search);
  let best = null;
  for (const t of targets) {
    const parts = t.split(/\s+/).map(norm).filter((p) => p.length >= 2);
    if (!parts.length) continue;
    const head = parts[0];
    for (let i = 0; i < near.length; i++) {
      const w = norm(near[i].word);
      if (!w) continue;
      const hit = w === head || (head.length >= 4 && (w.startsWith(head) || head.startsWith(w) && w.length >= 4));
      if (!hit) continue;
      const d = Math.abs(near[i].start - Number(m.start));
      if (!best || d < best.d) best = { w: near[i], d };
    }
    if (best) break;
  }
  if (!best) return m;
  const w = best.w;
  const start = Math.max(0, +(w.start - lead).toFixed(3));
  const segEnd = Number(w.seg?.end);
  const room = Number.isFinite(segEnd) ? segEnd + 0.35 - start : len0;
  const len = Math.max(minLen, Math.min(len0, room));
  const end = +Math.min(duration, start + len).toFixed(3);
  return { ...m, start, end, anchored: String(w.word || '').trim() };
}

/**
 * Todos os momentos encaixados na fala, sem relato sensível e sem sobreposição (o que encosta
 * no anterior começa depois dele; se não sobrar 1 s, sai). Puro.
 */
export function snapBrollMoments(moments, segments, { duration = Infinity, textAt } = {}) {
  const out = [];
  const sorted = (moments || []).map((m) => snapMoment(m, segments, { duration }))
    .sort((a, b) => a.start - b.start);
  for (const m of sorted) {
    const text = textAt ? textAt(m) : '';
    if (text && isSensitive(text) && !m.entity && !m.bible) continue;
    const prev = out[out.length - 1];
    let s = m.start;
    if (prev && s < prev.end + 0.3) s = +(prev.end + 0.3).toFixed(3);
    if (m.end - s < 1) continue;
    out.push(s === m.start ? m : { ...m, start: s });
  }
  return out;
}
