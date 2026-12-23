// Cenas da Bíblia e da fé para o B-roll (v1.152): a fala cita Jesus, uma passagem ou um sentimento de
// fé → a CENA que mostra aquilo, em inglês (YouTube e bancos de vídeo rendem mais) e em português.
// Medido na referência do dono (pessoa embaixo, cena de filme em cima): inserções de 3 a 7 s, na frase
// que descrevem, umas 6 em 2min30. Puro.
const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * `re`: como a fala diz (sem acento, minúsculas). `w`: peso — acontecimento (3) vale mais que pessoa
 * (2), que símbolo ou sentimento (1). `faith: true` = só vale em vídeo de fé ("luz", "deserto").
 */
export const BIBLE_SCENES = [
  // ── a vida de Jesus ──
  { id: 'crucificacao', w: 3, re: /crucific\w*|morreu na cruz|pregad\w+ (na|numa) cruz|\bcalvario|golgota|coroa de espinhos|crucifi(ed|xion)|died on the cross/, pt: 'crucificação de Jesus cena', en: 'jesus crucifixion scene' },
  { id: 'via-sacra', w: 3, re: /carreg\w+ (a|sua|aquela) cruz|via (sacra|dolorosa)|acoit\w+|chicot\w+|flagel\w+|carr(y|ied|ying) (the|his) cross/, pt: 'Jesus carregando a cruz', en: 'jesus carrying the cross scene' },
  { id: 'ressurreicao', w: 3, re: /ressurrei\w*|ressuscit\w+|tumulo vazio|sepulcro|terceiro dia|venceu a morte|resurrect\w*|empty tomb|risen/, pt: 'ressurreição de Jesus túmulo vazio', en: 'jesus resurrection empty tomb scene' },
  { id: 'ultima-ceia', w: 3, re: /ultima ceia|santa ceia|partiu o pao|last supper/, pt: 'última ceia Jesus e os discípulos', en: 'last supper jesus disciples scene' },
  { id: 'lava-pes', w: 3, re: /lav(ou|ar|ando) os pes|lava-?pes|wash\w* (their|the|his) feet/, pt: 'Jesus lavando os pés dos discípulos', en: 'jesus washing disciples feet' },
  { id: 'getsemani', w: 3, re: /getsemani|jardim das oliveiras|suou sangue|gethsemane/, pt: 'Jesus orando no Getsêmani', en: 'jesus praying gethsemane scene' },
  { id: 'nascimento', w: 3, re: /manjedoura|jesus nasceu|nascimento de (jesus|cristo)|\bbelem\b(?! do para)|reis magos|estrela de belem|nativity|manger|bethlehem/, pt: 'nascimento de Jesus manjedoura', en: 'nativity birth of jesus scene' },
  { id: 'batismo', w: 3, re: /rio jordao|joao batista|batiz\w+|batismo|baptis\w+|baptiz\w+/, pt: 'batismo no rio Jordão', en: 'jesus baptism jordan river scene' },
  { id: 'aguas', w: 3, re: /(and\w+|caminh\w+) sobre (as aguas|o mar|a agua)|walk\w* on (the )?water/, pt: 'Jesus andando sobre as águas', en: 'jesus walking on water scene' },
  { id: 'tempestade', w: 3, re: /acalm\w+ (a tempestade|o mar|o vento)|tempestade|tormenta|calm\w* the storm|\bstorm/, faith: true, pt: 'Jesus acalma a tempestade barco', en: 'jesus calms the storm boat' },
  { id: 'paes', w: 3, re: /multiplic\w+|cinco paes|paes e (os |dois )?peixes|loaves|five thousand/, faith: true, pt: 'Jesus multiplica os pães e peixes', en: 'jesus feeding five thousand scene' },
  { id: 'cura', w: 3, re: /cur(ou|ava|ar|a) (o|a|um|uma|os) (cego|leproso|paralitico|surdo|doente|enferm\w+|filha|servo)|\bcego\b|leproso|paralitico|heal\w* the (blind|sick|leper)/, faith: true, pt: 'Jesus curando o cego', en: 'jesus healing the blind man scene' },
  { id: 'lazaro', w: 3, re: /\blazaro|lazarus/, pt: 'ressurreição de Lázaro', en: 'jesus raises lazarus scene' },
  { id: 'fluxo', w: 3, re: /fluxo de sangue|toc\w+ (na|a) (orla|veste|roupa)|hem of his garment/, pt: 'mulher toca as vestes de Jesus', en: 'woman touching jesus garment scene' },
  { id: 'samaritana', w: 3, re: /samaritana|poco de jaco|agua viva|woman at the well/, pt: 'Jesus e a mulher samaritana no poço', en: 'jesus woman at the well scene' },
  { id: 'adultera', w: 3, re: /mulher adultera|atire a primeira pedra|primeira pedra|first stone/, pt: 'Jesus e a mulher adúltera', en: 'jesus woman caught in adultery scene' },
  { id: 'prodigo', w: 3, re: /filho prodigo|correu e (o )?abracou|prodigal/, pt: 'filho pródigo abraço do pai', en: 'prodigal son returns father hug' },
  { id: 'samaritano', w: 3, re: /bom samaritano|good samaritan/, pt: 'bom samaritano', en: 'good samaritan scene' },
  { id: 'ovelha', w: 3, re: /ovelha (perdida|desgarrada)|noventa e nove|bom pastor|meu pastor|ovelhas?\b|lost sheep|good shepherd|my shepherd/, pt: 'bom pastor com ovelhas', en: 'good shepherd carrying sheep' },
  { id: 'monte', w: 3, re: /sermao (do|da) mont\w+|bem-?aventurad\w+|sermon on the mount|beatitudes/, pt: 'sermão da montanha Jesus', en: 'jesus sermon on the mount scene' },
  { id: 'judas', w: 3, re: /\bjudas\b|trinta moedas|traiu jesus|thirty pieces/, pt: 'Judas trai Jesus', en: 'judas betrays jesus scene' },
  { id: 'pedro-nega', w: 3, re: /pedro negou|galo cant\w+|negou (jesus|tres vezes)|peter denied|rooster crow/, pt: 'Pedro nega Jesus', en: 'peter denies jesus scene' },
  { id: 'pilatos', w: 3, re: /pilatos|barrabas|pilate|barabbas/, pt: 'Jesus diante de Pilatos', en: 'jesus before pilate scene' },
  { id: 'volta', w: 3, re: /jesus (vai |ira )?volt\w+|segunda vinda|arrebatamento|apocalipse|second coming|rapture|revelation/, pt: 'volta de Jesus nas nuvens', en: 'second coming of jesus clouds' },
  // ── Antigo Testamento ──
  { id: 'criacao', w: 3, re: /haja luz|no principio (deus )?criou|criou (os ceus|o mundo|o homem)|criacao do mundo|let there be light|god created/, pt: 'criação do mundo luz', en: 'creation of the world light universe' },
  { id: 'eden', w: 3, re: /adao e eva|jardim do eden|fruto proibido|adam and eve|garden of eden/, pt: 'Adão e Eva no jardim do Éden', en: 'adam and eve garden of eden scene' },
  { id: 'noe', w: 3, re: /\bnoe\b|diluvio|arca de noe|noah|great flood/, pt: 'arca de Noé dilúvio', en: 'noah ark flood scene' },
  { id: 'abraao', w: 3, re: /abraao|isaque|abraham|isaac/, pt: 'Abraão e Isaque', en: 'abraham and isaac scene' },
  { id: 'jose', w: 3, re: /jose do egito|vendid\w+ (pelos|por seus) irmaos|joseph sold/, pt: 'José do Egito vendido pelos irmãos', en: 'joseph sold by his brothers scene' },
  { id: 'mar-vermelho', w: 3, re: /mar vermelho|abriu o mar|red sea|parted the sea/, pt: 'Moisés abre o mar Vermelho', en: 'moses parting the red sea scene' },
  { id: 'sarca', w: 3, re: /sarca ardente|burning bush/, pt: 'Moisés e a sarça ardente', en: 'moses burning bush scene' },
  { id: 'moises', w: 2, re: /\bmoises|dez mandamentos|farao|\bmoses|ten commandments|pharaoh/, pt: 'Moisés cena', en: 'moses movie scene' },
  { id: 'golias', w: 3, re: /golias|goliath/, pt: 'Davi e Golias', en: 'david and goliath scene' },
  { id: 'davi', w: 2, re: /rei davi\b|\bdavi (era|foi|escreveu|disse|orou|tocava)|king david/, pt: 'rei Davi com harpa', en: 'king david harp scene' },
  { id: 'leoes', w: 3, re: /cova dos leoes|\bdaniel (foi|na|orou)|lions'? den/, pt: 'Daniel na cova dos leões', en: 'daniel in the lions den scene' },
  { id: 'fornalha', w: 3, re: /fornalha|sadraque|fiery furnace/, pt: 'fornalha ardente três homens', en: 'fiery furnace shadrach scene' },
  { id: 'jonas', w: 3, re: /\bjonas\b|grande peixe|jonah/, faith: true, pt: 'Jonas e o grande peixe', en: 'jonah whale scene' },
  { id: 'jo', w: 3, re: /\bpaciencia de jo\b|\bjo (perdeu|era|disse|adorou)|livro de jo\b|\bbook of job/, pt: 'homem de joelhos sofrendo na terra', en: 'job bible suffering man kneeling' },
  { id: 'elias', w: 3, re: /\belias\b|fogo do ceu|elijah/, faith: true, pt: 'profeta Elias fogo do céu', en: 'elijah fire from heaven scene' },
  { id: 'jerico', w: 3, re: /jerico|muralhas? ca\w+|jericho/, pt: 'muralhas de Jericó caindo', en: 'walls of jericho falling scene' },
  { id: 'ester', w: 3, re: /rainha ester|queen esther/, pt: 'rainha Ester', en: 'queen esther scene' },
  { id: 'rute', w: 3, re: /\brute e noemi|noemi\b|\bruth and naomi/, pt: 'Rute e Noemi', en: 'ruth and naomi scene' },
  // ── pessoas do Novo Testamento ──
  { id: 'maria', w: 2, re: /maria,? mae de jesus|virgem maria|maria madalena|mary magdalene|virgin mary/, pt: 'Maria mãe de Jesus', en: 'mary mother of jesus scene' },
  { id: 'paulo', w: 3, re: /saulo|damasco|apostolo paulo|damascus|apostle paul/, pt: 'conversão de Saulo caminho de Damasco', en: 'saul conversion road to damascus scene' },
  { id: 'pentecostes', w: 3, re: /pentecostes|linguas de fogo|pentecost/, pt: 'Pentecostes línguas de fogo', en: 'pentecost tongues of fire scene' },
  { id: 'discipulos', w: 2, re: /discipulos|apostolos|pescadores de homens|disciples|apostles/, pt: 'Jesus com os discípulos', en: 'jesus and disciples walking' },
  { id: 'jesus-ama', w: 2, re: /jesus (te )?(ama|amou|perdo\w+|chorou|abrac\w+|cham\w+)|amor de (deus|jesus|cristo)|jesus (loves|wept)|love of god/, pt: 'Jesus abraçando uma pessoa', en: 'jesus comforting hugging person scene' },
  { id: 'jesus', w: 2, re: /\bjesus\b|\bcristo\b|messias|nazareno|\bchrist\b|messiah/, pt: 'Jesus caminhando cena', en: 'jesus walking cinematic scene' },
  // ── a fé hoje: símbolos e sentimentos ──
  { id: 'biblia', w: 1.5, re: /\bbiblia|escrituras?\b|versiculos?|evangelho|\bsalmos?\b|palavra de deus|\bbible|scriptures?|gospel|\bpsalm/, pt: 'pessoa lendo a Bíblia luz da janela', en: 'person reading bible sunlight' },
  { id: 'oracao', w: 1.5, re: /\bor(ar|ei|ou|ando|acao|acoes|e a deus)\b|de joelhos|ajoelh\w+|\bpray\w*|kneel\w*|on (my|his|her) knees/, pt: 'pessoa orando de joelhos', en: 'person praying on knees' },
  { id: 'louvor', w: 1.5, re: /louv\w+|ador(ar|acao|ando)|worship|praise/, pt: 'pessoas louvando com as mãos levantadas', en: 'people worship raised hands' },
  { id: 'igreja', w: 1, re: /\bigreja|\bculto\b|congregacao|\bchurch/, pt: 'igreja por dentro com luz', en: 'church interior light rays' },
  { id: 'cruz', w: 1.5, re: /\bcruz\b|\bcross\b/, faith: true, pt: 'cruz no monte ao pôr do sol', en: 'cross on hill sunset' },
  { id: 'ceu', w: 1, re: /\bceus?\b|eternidade|vida eterna|paraiso|heaven|eternal life/, faith: true, pt: 'céu com raios de luz nas nuvens', en: 'heaven light rays clouds' },
  { id: 'deserto', w: 1, re: /deserto|desert\b|wilderness/, faith: true, pt: 'homem sozinho no deserto', en: 'man walking alone desert' },
  { id: 'choro', w: 1, re: /chor(ei|ou|ar|ava|ando)|lagrimas?|\bcr(y|ied|ying)\b|tears/, faith: true, pt: 'pessoa chorando em silêncio', en: 'person crying emotional close up' },
  { id: 'perdao', w: 1, re: /perdao|perdo(ar|ou|ei)|forgiv\w+/, faith: true, pt: 'abraço emocionado de perdão', en: 'emotional hug forgiveness' },
  { id: 'solidao', w: 1, re: /sozinh[oa]|solidao|abandon\w+|\balone\b|lonely/, faith: true, pt: 'pessoa sozinha sentada à noite', en: 'lonely person sitting at night' },
  { id: 'esperanca', w: 1, re: /esperanca|recomec\w+|milagre|\bhope\b|miracle/, faith: true, pt: 'nascer do sol sobre as montanhas', en: 'sunrise over mountains hope' },
  { id: 'luz', w: 1, re: /luz do mundo|\bluz\b|light of the world/, faith: true, pt: 'luz entrando na escuridão', en: 'light breaking through darkness' },
  { id: 'medo', w: 1, re: /\bmedo\b|ansiedade|angustia|desesper\w+|\bfear\b|anxiety/, faith: true, pt: 'pessoa aflita no escuro', en: 'anguished person in the dark' },
];

// o que a imagem precisa citar: o personagem ou a passagem; nas cenas de fé sem personagem, o assunto
const NAME = /^(jesus|nativity|prodigal|samaritan|judas|peter|pilate|adam|eve|noah|abraham|isaac|joseph|moses|david|goliath|daniel|shadrach|jonah|elijah|jericho|esther|ruth|naomi|lazarus|pentecost|crucifixion|resurrection|baptism|gethsemane|creation|shepherd|saul|damascus|mary|job|hannah|samuel|solomon|gideon|samson|delilah|joshua|jacob|esau|cain|abel|elisha|naaman|nehemiah|john|baptist|paul|silas|stephen|thomas|magdalene|zacchaeus|christ|bible|biblical|apostles?|disciples|israelites|pharaoh|nebuchadnezzar)$/;
const SYMBOL = ['bible', 'pray', 'worship', 'church', 'cross', 'jesus', 'christ', 'faith', 'god', 'gospel', 'biblical'];
/** Nomes bíblicos de uma busca em inglês (vazio = não é cena da Bíblia). Puro. */
export const bibleNames = (q) => [...new Set(String(q || '').toLowerCase().split(/[^a-z]+/).filter((w) => NAME.test(w)))];
for (const s of BIBLE_SCENES) s.must = s.w >= 2 ? bibleNames(s.en) : SYMBOL;

const FAITH = /\b(jesus|cristo|deus|senhor|biblia|evangelho|salmos?|versiculos?|oracao|orar|orei|igreja|fe|pecados?|graca|salvacao|espirito santo|apostolos?|discipulos?|profetas?|ressurrei\w+|cruz|milagres?|god|lord|christ|bible|gospel|prayer|church|faith|sin|grace|salvation|holy spirit)\b/g;
/** A fala é sobre fé/Bíblia? Duas menções diferentes, ou quatro no total. Puro. */
export function isFaith(text) {
  const m = fold(text).match(FAITH) || [];
  return new Set(m).size >= 2 || m.length >= 4;
}

// sentimento solto não identifica cena nenhuma ("sozinho" virava uma mulher na praia)
const WEAK = new Set(['solidao', 'medo', 'choro', 'luz', 'deserto', 'esperanca', 'perdao', 'ceu']);

/** A cena bíblica de um trecho: a mais forte (acontecimento > pessoa > símbolo) ou null. Puro. */
export function bibleSceneFor(text, { faith = true, skip = null } = {}) {
  const t = fold(text);
  let best = null;
  for (const s of BIBLE_SCENES) {
    if ((s.faith && !faith) || skip?.has(s.id)) continue;
    const m = s.re.exec(t);
    if (m && (!best || s.w > best.scene.w)) best = { scene: s, hit: m[0].trim() };
  }
  return best;
}

const wordsOf = (segments) => (segments || []).flatMap((s) => (s.words || []).map((w) => w))
  .filter((w) => !w.removed && Number.isFinite(Number(w.start)) && Number.isFinite(Number(w.end)) && String(w.word || '').trim())
  .map((w) => ({ word: String(w.word).trim(), start: Number(w.start), end: Number(w.end) }))
  .sort((a, b) => a.start - b.start);

/** A fala em frases (pontuação ou pausa de 0,7 s), com o tempo de cada letra → palavra. */
function phrases(words) {
  const out = [];
  let cur = [];
  words.forEach((w, i) => {
    cur.push(w);
    const next = words[i + 1];
    if (!next || /[.!?…]["”']?$/.test(w.word) || next.start - w.end >= 0.7 || (cur.length >= 14 && /[,;:]$/.test(w.word))) { out.push(cur); cur = []; }
  });
  return out;
}

/**
 * Os momentos de B-roll de um vídeo de fé: em cada frase, a cena mais forte, entrando na palavra que a
 * cita. Acontecimentos primeiro; a mesma cena não repete; de 2,6 a 5,5 s; `gap` s de rosto entre uma
 * e outra (a pessoa precisa aparecer); acontecimentos podem vir em sequência, como numa cena de filme. Puro. → [{ start, end, query, queryPt, term, bible }]
 */
export function bibleMoments(segments, { duration = Infinity, max = 6, gap = 3, intro = 1.5, faith = null, strict = false } = {}) {
  const words = wordsOf(segments);
  if (!words.length) return [];
  const on = faith ?? isFaith(words.map((w) => w.word).join(' '));
  const cands = [];
  for (const ph of phrases(words)) {
    const flat = ph.map((w) => fold(w.word));
    const text = flat.join(' ');
    for (const s of BIBLE_SCENES) {
      if (s.faith && !on) continue;
      if (strict && WEAK.has(s.id)) continue;
      const m = s.re.exec(text);
      if (!m) continue;
      let pos = 0;
      const k = flat.findIndex((w) => { const end = pos + w.length; const ok = m.index <= end; pos = end + 1; return ok; });
      const at = ph[Math.max(0, k)];
      const start = Math.max(0, at.start - 0.12);
      const stop = ph[ph.length - 1].end + 0.35;
      const end = Math.min(duration, start + Math.max(2.6, Math.min(5.5, stop - start)));
      if (start < intro || end - start < 2) continue;
      cands.push({ id: s.id, w: s.w, start: +start.toFixed(3), end: +end.toFixed(3), query: s.en, queryPt: s.pt, must: s.must, term: at.word.replace(/[^\p{L}\p{N}-]/gu, '') || s.pt });
    }
  }
  // uma cena por frase e por assunto, as mais fortes primeiro e espalhadas pelo vídeo
  const out = [];
  for (const c of cands.sort((a, b) => b.w - a.w || a.start - b.start)) {
    if (out.length >= max) break;
    // acontecimentos podem vir quase em seguida (a história anda); símbolo e sentimento, não
    const g = c.w >= 3 ? 0 : gap;
    if (out.some((o) => o.id === c.id)) continue;
    // a cena de antes cede o fim para a seguinte (se ainda sobrar 1,5 s dela)
    const prev = g ? null : out.find((o) => o.w >= 3 && o.start < c.start && o.end > c.start && c.start - o.start >= 1.5);
    if (out.some((o) => o !== prev && c.start < o.end + g && c.end > o.start - g)) continue;
    if (prev) prev.end = c.start;
    out.push(c);
  }
  return out.sort((a, b) => a.start - b.start).map(({ id, w, ...m }) => ({ ...m, bible: id }));
}
