// As HISTÓRIAS da Bíblia (v1.153). Num vídeo que narra uma passagem, a imagem não pode sair de palavras
// soltas: em "e quem entra na caverna, sozinho, o rei Saul", a busca por "sozinho" trazia uma mulher na
// praia. Aqui a fala é reconhecida como UMA passagem (personagens + pistas) e cada frase vira um momento
// dela, na ordem. Fora da passagem (a aplicação: "quando o chefe for injusto") fica o rosto. Puro.
const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * `who`: todos precisam aparecer. `cue`: pistas da passagem (pelo menos `min`, padrão 1). `book`/`ch`:
 * livro e capítulo (referência). `must`: a imagem precisa citar um destes. `beats`: os momentos na
 * ordem da narrativa → [como a fala diz, cena em inglês, cena em português].
 */
export const BIBLE_STORIES = [
  { id: 'eden', title: 'Adão e Eva', book: 'Genesis', ch: 3, who: [/\bad[ao]+o\b|\bevas?\b|\badam\b|\beve\b/], cue: /eden|serpente|fruto|jardim|costela|serpent|garden/, must: ['adam', 'eve', 'eden', 'genesis'], beats: [
    [/jardim|eden|garden/, 'garden of eden adam and eve', 'jardim do Éden'], [/serpente|cobra|serpent/, 'serpent tempts eve', 'a serpente e Eva'], [/fruto|comeu|comeram|fruit/, 'eve gives the fruit to adam', 'Eva dá o fruto a Adão'],
    [/escond|vergonha|nus\b|hid/, 'adam and eve hiding from god', 'Adão e Eva se escondem'], [/expuls|fora do jardim|expel/, 'adam and eve expelled from eden', 'expulsos do Éden']] },
  { id: 'caim', title: 'Caim e Abel', book: 'Genesis', ch: 4, who: [/\bcaim\b|\bcain\b/, /\babel\b/], cue: /oferta|inveja|irmao|matou|campo|offering|brother/, must: ['cain', 'abel'], beats: [
    [/oferta|sacrificio|offering/, 'cain and abel offerings altar', 'as ofertas de Caim e Abel'], [/inveja|ira\b|raiva|jealous|angry/, 'cain angry with abel', 'Caim com inveja'], [/matou|morte|campo|kill/, 'cain kills abel', 'Caim mata Abel'], [/onde esta|clama|marca|where is/, 'cain cursed wandering', 'Caim foge']] },
  { id: 'noe', title: 'A arca de Noé', book: 'Genesis', ch: 7, who: [/\bnoe\b|\bnoah\b/], cue: /arca|diluvio|chuva|animais|aguas|ark|flood|rain/, must: ['noah', 'ark', 'flood', 'deluge'], beats: [
    [/constru|madeira|build/, 'noah building the ark', 'Noé constrói a arca'], [/animais|casal|animals/, 'animals entering noah ark', 'os animais entram na arca'], [/chuva|diluvio|aguas|flood|rain/, 'great flood noah ark storm', 'o dilúvio'], [/pomba|corvo|dove/, 'noah dove olive branch', 'a pomba com o ramo'], [/arco|alianca|rainbow/, 'noah rainbow covenant altar', 'o arco-íris']] },
  { id: 'babel', title: 'A torre de Babel', book: 'Genesis', ch: 11, who: [/babel\b/], cue: /torre|linguas?|idioma|tower|language/, must: ['babel'], beats: [[/torre|constru|tower/, 'tower of babel building', 'a torre de Babel'], [/lingua|confund|espalh|language/, 'tower of babel confusion of tongues', 'a confusão das línguas']] },
  { id: 'isaque', title: 'Abraão e Isaque', book: 'Genesis', ch: 22, who: [/abra+ao|abraham/, /isaque|isaac/], cue: /sacrific|monte|cutelo|lenha|cordeiro|carneiro|altar|ram\b/, must: ['abraham', 'isaac'], beats: [
    [/unico filho|pediu|oferec|only son/, 'abraham and isaac journey', 'Deus pede Isaque'], [/monte|subi|lenha|mount|wood/, 'abraham isaac carrying wood mount moriah', 'subindo o monte Moriá'], [/altar|amarr|cutelo|faca|knife/, 'abraham sacrifice of isaac altar', 'Isaque no altar'], [/anjo|nao estend|parou|angel/, 'angel stops abraham sacrifice isaac', 'o anjo segura Abraão'], [/cordeiro|carneiro|prov(er|eu)|ram\b/, 'abraham ram caught in thicket', 'o carneiro no arbusto']] },
  { id: 'jaco', title: 'Jacó', book: 'Genesis', ch: 32, who: [/\bjaco\b|\bjacob\b/], cue: /esau|anjo|escada|lutou|raquel|labao|esau|ladder|wrestl/, must: ['jacob', 'esau'], beats: [
    [/primogenitura|lentilha|guisado|birthright/, 'esau sells birthright to jacob', 'Esaú vende a primogenitura'], [/escada|sonh|ladder/, 'jacob ladder dream angels', 'a escada de Jacó'], [/lut(ou|a)|anjo|quadril|wrestl/, 'jacob wrestling with the angel', 'Jacó luta com o anjo'], [/reencontr|perdo|abrac|reconcil/, 'jacob and esau reconcile', 'Jacó e Esaú se abraçam']] },
  { id: 'jose', title: 'José do Egito', book: 'Genesis', ch: 37, who: [/\bjose\b|\bjoseph\b/], cue: /irmaos|tunica|egito|farao|cova|poco|potifar|prisao|sonhos?|brothers|egypt|pharaoh/, min: 2, must: ['joseph', 'pharaoh', 'potiphar'], beats: [
    [/tunica|colorid|coat/, 'joseph coat of many colors', 'a túnica de José'], [/sonh(o|ou)|dream/, 'joseph tells his dreams to his brothers', 'os sonhos de José'], [/cova|poco|cisterna|pit|well/, 'joseph thrown into the pit', 'José na cova'], [/vend(eram|ido)|escravo|sold/, 'joseph sold by his brothers', 'José é vendido'], [/potifar|mulher de/, 'joseph and potiphars wife', 'a mulher de Potifar'], [/pris(ao|oneiro)|preso|prison/, 'joseph in prison egypt', 'José na prisão'], [/farao|governador|vacas|pharaoh/, 'joseph interprets pharaoh dream', 'José diante do faraó'], [/perdo|reconhec|abrac|forg/, 'joseph forgives his brothers', 'José perdoa os irmãos']] },
  { id: 'moises-bebe', title: 'Moisés no cesto', book: 'Exodus', ch: 2, who: [/moises|moses/], cue: /cesto|nilo|filha de farao|bebe|juncos|basket|nile/, must: ['moses', 'pharaoh'], beats: [[/cesto|nilo|bebe|juncos|basket/, 'baby moses basket nile', 'o cesto no Nilo'], [/filha|princesa|daughter/, 'pharaohs daughter finds moses', 'a filha do faraó acha Moisés']] },
  { id: 'exodo', title: 'Moisés e o mar Vermelho', book: 'Exodus', ch: 14, who: [/moises|moses/], cue: /mar vermelho|abriu|farao|pragas|egito|sarca|libert|red sea|pharaoh|plague|burning/, must: ['moses', 'red sea', 'exodus', 'pharaoh'], beats: [
    [/sarca|sandalias|burning/, 'moses and the burning bush', 'a sarça ardente'], [/farao|deixa o meu povo|pharaoh/, 'moses before pharaoh', 'Moisés diante do faraó'], [/praga|plague/, 'plagues of egypt', 'as pragas do Egito'], [/pascoa|cordeiro|passover/, 'first passover blood doorposts', 'a primeira Páscoa'], [/exercito|persegu|carros|army|chariot/, 'pharaoh army chariots pursuing israel', 'o exército do faraó'], [/mar\b|abriu|cajado|sea\b/, 'moses parting the red sea', 'o mar se abre'], [/afog|fechou|drown/, 'egyptians drowned in the red sea', 'o mar se fecha']] },
  { id: 'mandamentos', title: 'Os dez mandamentos', book: 'Exodus', ch: 32, who: [/moises|moses/], cue: /mandamentos|sinai|tabuas|bezerro|commandments|calf/, must: ['moses', 'sinai', 'golden calf', 'commandments'], beats: [[/sinai|monte|subiu/, 'moses on mount sinai', 'Moisés no Sinai'], [/tabuas|mandamentos|commandments/, 'moses ten commandments tablets', 'as tábuas da lei'], [/bezerro|idolo|calf/, 'golden calf worship israel', 'o bezerro de ouro']] },
  { id: 'jerico', title: 'As muralhas de Jericó', book: 'Joshua', ch: 6, who: [/josue|joshua/], cue: /jerico|muralha|trombeta|jordao|jericho|wall|trumpet/, must: ['joshua', 'jericho'], beats: [[/jordao|arca|jordan/, 'joshua crossing the jordan ark of the covenant', 'a travessia do Jordão'], [/volta|rode|sete|trombeta|march|trumpet/, 'march around jericho trumpets', 'as voltas em Jericó'], [/ca(iu|iram)|grit|fell|shout/, 'walls of jericho falling', 'as muralhas caem']] },
  { id: 'gideao', title: 'Gideão', book: 'Judges', ch: 7, who: [/gidea+o|gideon/], cue: /trezentos|300|midianitas|tochas|orvalho|midian|torches|fleece/, must: ['gideon', 'midian'], beats: [[/anjo|lagar|escond|angel/, 'angel appears to gideon', 'o anjo e Gideão'], [/la\b|orvalho|fleece/, 'gideon fleece', 'o velo de Gideão'], [/agua|beber|trezentos|300|water/, 'gideon chooses three hundred men drinking water', 'os trezentos de Gideão'], [/tocha|cantaro|trombeta|torch/, 'gideon army torches trumpets night', 'tochas e trombetas']] },
  { id: 'sansao', title: 'Sansão e Dalila', book: 'Judges', ch: 16, who: [/sansao|samson/], cue: /dalila|cabelo|forca|filisteus|colunas|leao|delilah|hair|philistine|pillar/, must: ['samson', 'delilah'], beats: [[/leao|lion/, 'samson kills the lion', 'Sansão e o leão'], [/dalila|segredo|delilah/, 'samson and delilah', 'Sansão e Dalila'], [/cabelo|cort|hair/, 'delilah cuts samson hair', 'o cabelo cortado'], [/olhos|cego|preso|blind/, 'samson blinded prison grinding', 'Sansão cego na prisão'], [/coluna|templo|derrub|pillar/, 'samson destroys the temple pillars', 'as colunas do templo']] },
  { id: 'rute', title: 'Rute', book: 'Ruth', ch: 2, who: [/\brute\b|\bruth\b/], cue: /noemi|boaz|espigas|moabe|sogra|naomi|glean/, must: ['ruth', 'naomi', 'boaz'], beats: [[/noemi|sogra|teu povo|naomi/, 'ruth and naomi', 'Rute e Noemi'], [/espigas|campo|colh|glean/, 'ruth gleaning in the field', 'Rute no campo'], [/boaz|resgat|cas(ou|amento)/, 'ruth and boaz', 'Rute e Boaz']] },
  { id: 'samuel', title: 'Ana e Samuel', book: 'First Book of Samuel', ch: 3, who: [/samuel/], cue: /\bana\b|\beli\b|templo|chamou|menino|hannah|temple|called/, must: ['samuel', 'hannah', 'eli'], beats: [[/\bana\b|esteril|orou|chor|hannah/, 'hannah praying in the temple eli', 'Ana ora no templo'], [/entreg|dedic|menino/, 'hannah presents samuel to eli', 'Samuel é entregue'], [/chamou|voz|noite|fala,? senhor|called/, 'god calls young samuel night', 'Deus chama Samuel']] },
  { id: 'davi-ungido', title: 'Davi é ungido', book: 'First Book of Samuel', ch: 16, who: [/\bdavi\b|\bdavid\b/], cue: /ungi(do|u)|jesse|samuel|menor dos|anoint/, must: ['david', 'samuel', 'jesse'], beats: [[/jesse|irmaos|aparencia|brothers/, 'samuel looks at the sons of jesse', 'Samuel e os filhos de Jessé'], [/ovelhas|pastor|campo|sheep/, 'young david shepherd with sheep', 'Davi pastor'], [/ungi|oleo|anoint/, 'samuel anoints david', 'Samuel unge Davi'], [/harpa|tocava|harp/, 'david plays harp for saul', 'Davi toca harpa para Saul']] },
  { id: 'golias', title: 'Davi e Golias', book: 'First Book of Samuel', ch: 17, who: [/golias|goliath|gigante/, /\bdavi\b|\bdavid\b/], cue: /pedra|funda|gigante|filisteu|armadura|golias|stone|sling|giant/, must: ['david', 'goliath'], beats: [[/desafi|gigante|quarenta|giant/, 'goliath challenges israel army', 'Golias desafia Israel'], [/irmaos|pao|queijo|acampamento/, 'david arrives at the camp brothers', 'Davi chega ao acampamento'], [/armadura|saul|armor/, 'david saul armor', 'a armadura de Saul'], [/pedra|funda|riacho|stone|sling/, 'david sling stone goliath', 'a pedra e a funda'], [/ca(iu|ido)|derrub|venceu|cabeca|fell/, 'david defeats goliath', 'Golias cai']] },
  { id: 'saul-caverna', title: 'Davi poupa Saul na caverna', book: 'First Book of Samuel', ch: 24, who: [/\bdavi\b|\bdavid\b/, /\bsaul\b/], cue: /caverna|manto|orla|poup(ou|a)|en-?gedi|ponta do|cave\b|robe|spared/, must: ['david', 'saul', 'gedi'], beats: [
    [/queria mata-?lo|persegui|soldados|tres mil|3\.?000|inveja|hunt|soldiers/, 'king saul army pursuing david', 'Saul persegue Davi'],
    [/fug(iu|indo|ia)|deserto|fled|wilderness/, 'david fleeing in the wilderness', 'Davi foge para o deserto'],
    [/batalhas?|venci(do|a|eu)|guerr|battle/, 'david warrior victory battle', 'Davi guerreiro'],
    [/escond\w+|com (os )?seus homens|hid(e|ing)?\b/, 'david and his men hiding in the cave', 'Davi e seus homens na caverna'],
    [/entra na|sem guarda|entrou|rei saul|enters/, 'king saul enters the cave', 'o rei Saul entra na caverna'],
    [/sussurr\w+|entregou|na sua mao|e agora|whisper/, 'david men urge him to kill saul cave', 'os homens de Davi sussurram'],
    [/faca|espada|manto|orla|cort(a|ou)|knife|robe/, 'david cuts the corner of saul robe', 'Davi corta a ponta do manto'],
    [/levantar a mao|sai da caverna|mostr\w+|pedaco|shows?/, 'david shows saul the piece of his robe', 'Davi mostra o pedaço do manto'],
    [/sem palavras|reconhec\w+|mais justo|chor\w+|righteous|wept/, 'saul weeps before david', 'Saul reconhece a justiça de Davi'],
    [/ia ser rei|seria rei|coroa\w*|become king|crown/, 'david crowned king of israel', 'Davi é feito rei']] },
  { id: 'bate-seba', title: 'Davi e Bate-Seba', book: 'Second Book of Samuel', ch: 11, who: [/\bdavi\b|\bdavid\b/], cue: /bate-?seba|urias|nata\b|terraco|bathsheba|uriah|nathan/, must: ['david', 'bathsheba', 'nathan', 'uriah'], beats: [[/terraco|banh|viu|roof/, 'david sees bathsheba from the roof', 'Davi no terraço'], [/urias|carta|batalha|uriah/, 'uriah sent to battle', 'Urias na batalha'], [/nata\b|tu es|homem|nathan/, 'nathan rebukes david', 'Natã repreende Davi'], [/arrepend|perdao|chor|coracao puro|repent/, 'king david repents praying', 'Davi se arrepende']] },
  { id: 'salomao', title: 'O julgamento de Salomão', book: 'First Book of Kings', ch: 3, who: [/salomao|solomon/], cue: /sabedoria|duas m(aes|ulheres)|bebe|espada|templo|wisdom|baby|sword/, must: ['solomon'], beats: [[/sabedoria|pediu|sonho|wisdom/, 'solomon asks god for wisdom', 'Salomão pede sabedoria'], [/m(aes|ulheres)|bebe|espada|dividir|baby|sword/, 'judgment of solomon two mothers baby', 'as duas mães'], [/templo|constru|temple/, 'solomon temple dedication', 'o templo de Salomão']] },
  { id: 'elias', title: 'Elias', book: 'First Book of Kings', ch: 18, who: [/\belias\b|elijah/], cue: /fogo|baal|carmelo|corvos|jezabel|caverna|viuva|zimbro|acabe|fire|ravens|jezebel|ahab/, must: ['elijah', 'baal', 'ahab', 'jezebel'], beats: [[/corvo|querite|raven/, 'elijah fed by ravens', 'Elias e os corvos'], [/viuva|azeite|farinha|widow/, 'elijah and the widow', 'Elias e a viúva'], [/fogo|altar|baal|carmelo|fire/, 'elijah fire from heaven mount carmel', 'fogo no Carmelo'], [/jezabel|fugiu|morrer|zimbro|jezebel/, 'elijah under the broom tree angel', 'Elias debaixo do zimbro'], [/caverna|brisa|sussurro|voz mansa|cave|whisper/, 'elijah in the cave horeb', 'Elias na caverna'], [/carro de fogo|redemoinho|chariot/, 'elijah chariot of fire', 'o carro de fogo']] },
  { id: 'naama', title: 'Naamã', book: 'Second Book of Kings', ch: 5, who: [/naama|naaman/], cue: /lepra|jordao|sete|eliseu|leprosy|jordan/, must: ['naaman', 'elisha'], beats: [[/menina|serva|girl/, 'servant girl tells naaman wife', 'a menina e Naamã'], [/jordao|mergulh|sete|jordan|wash/, 'naaman washes in the jordan', 'Naamã no Jordão']] },
  { id: 'jo', title: 'Jó', book: 'Job', ch: 2, who: [/\bjo\b(?=.*(perdeu|satan|bens|amigos|uz\b|adorou|paciencia|feridas))|\bbook of job\b/], cue: /perdeu|satan|bens|amigos|feridas|adorou|filhos|lost|friends/, must: ['job'], beats: [[/rico|integr|justo/, 'job prosperous family', 'Jó antes da prova'], [/perdeu|bens|filhos|mensageiro|lost/, 'job receives bad news messengers', 'as más notícias de Jó'], [/ferida|cinza|pele|sores/, 'job sitting in ashes sores', 'Jó nas cinzas'], [/amigos|friends/, 'job and his friends', 'Jó e os amigos'], [/restitu|dobro|restor/, 'job restored blessed', 'Jó é restaurado']] },
  { id: 'ester', title: 'Ester', book: 'Esther', ch: 5, who: [/\bester\b|esther/], cue: /hama\b|mardoqueu|rei|jejum|cetro|assuero|haman|mordecai|scepter/, must: ['esther', 'haman', 'mordecai'], beats: [[/escolhid|coroa|rainha|queen/, 'esther crowned queen', 'Ester coroada'], [/hama\b|forca|decreto|haman/, 'haman and mordecai', 'Hamã e Mardoqueu'], [/jejum|orar|fast/, 'esther fasting prayer', 'o jejum de Ester'], [/cetro|diante do rei|morrer|scepter/, 'esther before the king scepter', 'Ester diante do rei'], [/banquete|acus|banquet/, 'esther accuses haman banquet', 'o banquete de Ester']] },
  { id: 'fornalha', title: 'A fornalha ardente', book: 'Daniel', ch: 3, who: [/sadraque|mesaque|abednego|fornalha|shadrach|furnace/], cue: /fornalha|estatua|nabucodonosor|quarto homem|furnace|statue|nebuchadnezzar/, must: ['furnace', 'shadrach', 'nebuchadnezzar', 'daniel'], beats: [[/estatua|ouro|dobr|statue/, 'nebuchadnezzar golden statue', 'a estátua de ouro'], [/fogo|fornalha|quarto|furnace/, 'three men in the fiery furnace angel', 'os três na fornalha']] },
  { id: 'leoes', title: 'Daniel na cova dos leões', book: 'Daniel', ch: 6, who: [/\bdaniel\b/], cue: /leoes|cova|dario|janela|lions|den\b|darius/, must: ['daniel', 'lions'], beats: [[/orava|janela|tres vezes|pray/, 'daniel praying at the window', 'Daniel ora na janela'], [/cova|leoes|lancad|lions/, 'daniel in the lions den', 'Daniel na cova dos leões'], [/anjo|fechou|manha|angel/, 'king darius daniel alive lions den', 'Daniel vivo de manhã']] },
  { id: 'jonas', title: 'Jonas', book: 'Jonah', ch: 1, who: [/\bjonas\b|jonah/], cue: /peixe|ninive|navio|tempestade|baleia|fish|nineveh|ship|whale/, must: ['jonah', 'nineveh'], beats: [[/fug|navio|tarsis|ship/, 'jonah boards the ship fleeing', 'Jonas foge de navio'], [/tempestade|mar|lancad|storm/, 'jonah thrown into the sea storm', 'Jonas lançado ao mar'], [/peixe|baleia|ventre|fish|whale/, 'jonah and the great fish', 'Jonas e o grande peixe'], [/ninive|preg|arrepend|nineveh/, 'jonah preaching in nineveh', 'Jonas em Nínive']] },
  { id: 'neemias', title: 'Neemias e os muros', book: 'Nehemiah', ch: 4, who: [/neemias|nehemiah/], cue: /muros?|jerusalem|portas|copeiro|walls?/, must: ['nehemiah', 'jerusalem wall'], beats: [[/copeiro|rei|triste|king/, 'nehemiah before the king', 'Neemias diante do rei'], [/muro|constru|pedra|wall/, 'nehemiah rebuilding jerusalem wall', 'a reconstrução dos muros']] },
  // ── Novo Testamento ──
  { id: 'natal', title: 'O nascimento de Jesus', book: 'Gospel of Luke', ch: 2, who: [/manjedoura|\bmaria\b|jose\b|jesus|manger|mary/], cue: /manjedoura|belem\b(?! do para)|pastores|estalagem|magos|estrela|gabriel|manger|bethlehem|shepherds|magi/, must: ['nativity', 'mary', 'bethlehem', 'jesus', 'magi', 'shepherds', 'annunciation'], beats: [[/gabriel|anuncio|virgem|annunc/, 'annunciation angel gabriel mary', 'o anjo e Maria'], [/viag|jumento|estalagem|nao havia lugar|inn/, 'mary and joseph journey to bethlehem', 'a caminho de Belém'], [/nasceu|manjedoura|menino|born|manger/, 'nativity baby jesus manger', 'o menino na manjedoura'], [/pastores|anjos|shepherds/, 'angels appear to the shepherds', 'os pastores e os anjos'], [/magos|estrela|ouro|magi/, 'magi adoring baby jesus', 'os magos'], [/herodes|egito|fug|herod/, 'flight into egypt mary joseph', 'a fuga para o Egito']] },
  { id: 'tentacao', title: 'A tentação no deserto', book: 'Gospel of Matthew', ch: 4, who: [/jesus|cristo|christ/], cue: /quarenta dias|tentador|tentacao|tentado|diabo|temptation|forty days/, must: ['jesus', 'christ', 'temptation'], beats: [[/deserto|quarenta|jejum|forty/, 'jesus fasting in the desert', 'Jesus no deserto'], [/pedras?|pao|stone/, 'temptation of christ stones to bread', 'pedras em pães'], [/templo|pinaculo|reinos|monte/, 'temptation of christ mountain kingdoms', 'os reinos do mundo'], [/anjos|serviram|angels/, 'angels minister to jesus', 'os anjos servem Jesus']] },
  { id: 'cana', title: 'As bodas de Caná', book: 'Gospel of John', ch: 2, who: [/jesus|cristo|christ/], cue: /\bcana\b|bodas|agua em vinho|talhas|wedding|wine/, must: ['cana', 'jesus', 'wedding'], beats: [[/bodas|casamento|festa|wedding/, 'wedding at cana', 'as bodas de Caná'], [/talha|agua|vinho|wine/, 'jesus turns water into wine', 'água em vinho']] },
  { id: 'samaritana', title: 'A mulher samaritana', book: 'Gospel of John', ch: 4, who: [/samaritana|poco de jaco|woman at the well/], cue: /poco|agua|maridos|sede|well|water/, must: ['samaritan', 'well', 'jesus'], beats: [[/poco|sede|agua|well|water/, 'jesus and the samaritan woman at the well', 'Jesus e a samaritana'], [/maridos|vergonha|husbands/, 'samaritan woman talking to jesus', 'a conversa no poço'], [/cantaro|cidade|correu|city/, 'samaritan woman tells the city', 'ela corre para contar']] },
  { id: 'paes', title: 'A multiplicação dos pães', book: 'Gospel of John', ch: 6, who: [/jesus|cristo|christ|multiplic/], cue: /cinco paes|dois peixes|multiplic|multidao com fome|doze cestos|loaves|five thousand/, must: ['loaves', 'five thousand', 'jesus', 'feeding'], beats: [[/multidao|fome|crowd/, 'jesus and the hungry crowd', 'a multidão com fome'], [/menino|cinco|peixes|loaves|boy/, 'boy with loaves and fishes jesus', 'os pães e os peixes'], [/multiplic|partiu|cestos|sobr/, 'jesus feeding the five thousand', 'os pães multiplicados']] },
  { id: 'aguas', title: 'Jesus anda sobre as águas', book: 'Gospel of Matthew', ch: 14, who: [/pedro|jesus|peter/], cue: /sobre as aguas|afund|walk\w* on (the )?water|sinking/, must: ['jesus', 'peter', 'walking on water', 'sea'], beats: [[/barco|vento|noite|ondas|boat/, 'disciples boat storm night galilee', 'o barco na tempestade'], [/sobre as aguas|andou|walk/, 'jesus walking on water', 'Jesus anda sobre as águas'], [/pedro|afund|medo|duvid|peter|sink/, 'peter sinking jesus takes his hand', 'Pedro afunda'], [/mao|segur|salv|hand/, 'jesus saves peter from the sea', 'Jesus segura Pedro']] },
  { id: 'tempestade', title: 'Jesus acalma a tempestade', book: 'Gospel of Mark', ch: 4, who: [/jesus|cristo|discipulos|christ/], cue: /acalm\w+|dormia (na popa|no barco)|repreendeu o vento|aquieta|calm\w* the/, must: ['jesus', 'storm', 'galilee', 'christ'], beats: [[/tempestade|ondas|barco|storm/, 'storm on the sea of galilee disciples', 'a tempestade no barco'], [/dorm|popa|sleep/, 'jesus sleeping in the boat storm', 'Jesus dorme no barco'], [/repreend|aquiet|acalm|calm/, 'jesus calms the storm', 'Jesus acalma o mar']] },
  { id: 'fluxo', title: 'A mulher do fluxo de sangue', book: 'Gospel of Mark', ch: 5, who: [/fluxo de sangue|hemorragia|issue of blood|toc\w+ na(s)? (orla|veste)/], cue: /doze anos|orla|veste|toc|touch|garment/, must: ['jesus', 'woman', 'garment', 'blood'], beats: [[/doze anos|medicos|sangue|years/, 'sick woman crowd jesus', 'doze anos de doença'], [/toc|orla|veste|touch/, 'woman touches the hem of jesus garment', 'ela toca a veste'], [/quem me tocou|fe te salvou|faith/, 'jesus turns to the woman healed', 'a tua fé te salvou']] },
  { id: 'lazaro', title: 'Lázaro', book: 'Gospel of John', ch: 11, who: [/\blazaro\b|lazarus/], cue: /marta|maria|sepulcro|quatro dias|vem para fora|tomb|martha/, must: ['lazarus', 'martha'], beats: [[/doente|recado|sick/, 'martha and mary lazarus sick', 'Lázaro doente'], [/chorou|wept/, 'jesus wept mary martha', 'Jesus chorou'], [/pedra|sepulcro|quatro dias|tomb|stone/, 'jesus at the tomb of lazarus', 'o túmulo de Lázaro'], [/vem para fora|ressusc|come out/, 'raising of lazarus', 'Lázaro sai do túmulo']] },
  { id: 'zaqueu', title: 'Zaqueu', book: 'Gospel of Luke', ch: 19, who: [/zaqueu|zacchaeus/], cue: /arvore|figueira|publicano|casa|tree/, must: ['zacchaeus'], beats: [[/arvore|subiu|figueira|tree/, 'zacchaeus in the tree', 'Zaqueu na árvore'], [/desce|casa|house/, 'jesus calls zacchaeus down', 'Jesus chama Zaqueu'], [/metade|devolv|pobres|poor/, 'zacchaeus gives to the poor', 'Zaqueu devolve']] },
  { id: 'prodigo', title: 'O filho pródigo', book: 'Gospel of Luke', ch: 15, who: [/filho prodigo|prodigal|filho mais (novo|moco)/], cue: /heranca|porcos|pai|voltou|abra|inheritance|pigs|father/, must: ['prodigal'], beats: [[/heranca|parte|pediu|inherit/, 'prodigal son asks for his inheritance', 'ele pede a herança'], [/gast|festa|longe|desperdic|spent/, 'prodigal son wasting money feast', 'ele gasta tudo'], [/porcos|fome|pigs/, 'prodigal son feeding pigs', 'com os porcos'], [/voltou|levant|caminho|return/, 'prodigal son returning home', 'o caminho de volta'], [/correu|abrac|beij|hug|embrac/, 'father embraces the prodigal son', 'o abraço do pai'], [/anel|roupa|festa|novilho|ring/, 'prodigal son feast ring robe', 'a festa do pai'], [/irmao mais velho|elder/, 'elder brother of the prodigal son', 'o irmão mais velho']] },
  { id: 'samaritano', title: 'O bom samaritano', book: 'Gospel of Luke', ch: 10, who: [/bom samaritano|good samaritan|samaritano/], cue: /assalt|sacerdote|levita|ferid|estrada|robbers|priest|wound/, must: ['samaritan'], beats: [[/assalt|ferid|caido|robber/, 'man attacked by robbers road jericho', 'o homem assaltado'], [/sacerdote|levita|passou|priest/, 'priest and levite pass by the wounded man', 'o sacerdote passa'], [/samaritano|cuid|azeite|samaritan/, 'good samaritan helps the wounded man', 'o samaritano cuida'], [/estalagem|jumento|pagou|inn/, 'good samaritan brings the man to the inn', 'a estalagem']] },
  { id: 'adultera', title: 'A mulher adúltera', book: 'Gospel of John', ch: 8, who: [/adultera|primeira pedra|adultery|first stone/], cue: /pedra|chao|acus|condeno|fariseus|stone|condemn/, must: ['adultery', 'jesus', 'woman'], beats: [[/acus|fariseus|arrast|pharisee/, 'woman taken in adultery accusers jesus', 'os acusadores'], [/chao|escrev|ground/, 'jesus writing on the ground', 'Jesus escreve no chão'], [/pedra|stone/, 'he that is without sin first stone', 'a primeira pedra'], [/condeno|vai e|condemn/, 'jesus forgives the adulterous woman', 'nem eu te condeno']] },
  { id: 'paixao', title: 'A paixão de Jesus', book: 'Gospel of Matthew', ch: 27, who: [/jesus|cristo|christ/], cue: /\bcruz\b|crucific|getsemani|ceia|pilatos|calvario|golgota|espinhos|chicote|acoit|\bcross\b|gethsemane|pilate/, must: ['christ', 'jesus', 'crucifixion', 'calvary', 'golgotha', 'passion', 'pilate', 'gethsemane', 'last supper'], beats: [
    [/ceia|pao|calice|supper/, 'last supper jesus disciples', 'a última ceia'], [/getsemani|suou|oliveiras|gethsemane/, 'jesus praying in gethsemane', 'Jesus no Getsêmani'], [/judas|beijo|moedas|tra(i|ido|icao)|betray/, 'judas betrays jesus kiss', 'o beijo de Judas'], [/pilatos|barrabas|pilate/, 'jesus before pilate', 'Jesus diante de Pilatos'], [/chicot|acoit|espinhos|scourg|thorns/, 'flagellation of christ crown of thorns', 'os açoites e a coroa'],
    [/carreg|via|cireneu|carr(y|ies|ied)/, 'jesus carrying the cross', 'Jesus carrega a cruz'], [/morreu|cruz|crucific|pregos|consumado|cross|nails|died/, 'crucifixion of jesus calvary', 'a crucificação'], [/sepult|tumulo de|jose de arimateia|buri/, 'burial of jesus tomb', 'o sepultamento'], [/terceiro dia|ressusc|vazio|risen|empty/, 'resurrection of jesus empty tomb', 'o túmulo vazio']] },
  { id: 'ressurreicao', title: 'A ressurreição', book: 'Gospel of John', ch: 20, who: [/jesus|cristo|madalena|tome\b|christ/], cue: /ressusc|ressurrei|tumulo vazio|terceiro dia|jardineiro|emaus|resurrect|empty tomb|risen/, must: ['resurrection', 'jesus', 'christ', 'magdalene', 'thomas', 'emmaus', 'tomb'], beats: [[/tumulo|pedra|mulheres|tomb/, 'women at the empty tomb angel', 'as mulheres no túmulo'], [/madalena|jardineiro|magdalene/, 'jesus appears to mary magdalene', 'Jesus e Madalena'], [/tome\b|feridas|lado|thomas/, 'doubting thomas touches jesus wounds', 'Tomé toca as feridas'], [/emaus|caminho|emmaus/, 'road to emmaus', 'o caminho de Emaús'], [/ressusc|venceu|risen/, 'resurrection of jesus', 'Jesus ressuscita']] },
  { id: 'pedro', title: 'Jesus e Pedro', book: 'Gospel of John', ch: 21, who: [/\bpedro\b|\bpeter\b/], cue: /negou|galo|redes?|pesc|tu me amas|apascenta|rooster|denied|fish/, must: ['peter', 'jesus', 'fishermen', 'catch'], beats: [[/redes?|pesc|barco|net/, 'miraculous catch of fish peter jesus', 'a pesca milagrosa'], [/neg(ou|aria)|galo|fogueira|deni|rooster/, 'peter denies jesus rooster', 'Pedro nega Jesus'], [/chorou|amarg|wept/, 'peter weeping bitterly', 'Pedro chora'], [/amas|apascenta|praia|love me/, 'jesus and peter on the shore feed my sheep', 'tu me amas?']] },
  { id: 'pentecostes', title: 'Pentecostes', book: 'Acts', ch: 2, who: [/pentecostes|pentecost|linguas de fogo/], cue: /fogo|vento|espirito|cenaculo|linguas|fire|wind|spirit/, must: ['pentecost', 'apostles'], beats: [[/fogo|vento|espirito|fire/, 'pentecost tongues of fire apostles', 'o fogo de Pentecostes'], [/pedro|tres mil|preg|preach/, 'peter preaching at pentecost', 'Pedro prega']] },
  { id: 'saulo', title: 'Saulo no caminho de Damasco', book: 'Acts', ch: 9, who: [/\bsaulo\b|\bpaulo\b|\bsaul\b|\bpaul\b/], cue: /damasco|persegu\w+ (os )?crist|ananias|cavalo|escamas|damascus|scales/, must: ['paul', 'damascus', 'saul', 'ananias'], beats: [[/persegu|cristaos|estevao|persecut/, 'saul persecuting christians stephen', 'Saulo persegue os cristãos'], [/luz|ca(iu|ido)|damasco|cavalo|light|fell/, 'conversion of saul road to damascus light', 'a luz no caminho'], [/cego|ananias|escamas|blind/, 'ananias restores sight of saul', 'Ananias e Saulo'], [/preg|apostolo|igrejas|preach/, 'apostle paul preaching', 'Paulo prega']] },
  { id: 'paulo-silas', title: 'Paulo e Silas na prisão', book: 'Acts', ch: 16, who: [/\bpaulo\b|\bpaul\b/, /\bsilas\b/], cue: /pris|cadeias?|terremoto|carcereiro|cantavam|prison|earthquake|jailer/, must: ['paul', 'silas', 'prison'], beats: [[/acoit|pres|cadeia|prison/, 'paul and silas in prison chains', 'Paulo e Silas presos'], [/cant|meia-?noite|louv|sing/, 'paul and silas singing in prison', 'louvor na prisão'], [/terremoto|portas|earthquake/, 'earthquake opens prison doors paul silas', 'o terremoto'], [/carcereiro|salvo|jailer/, 'jailer saved paul silas', 'o carcereiro']] },
];

/** A fala conta qual passagem? A que tem todos os personagens e mais pistas. `short`: uma frase só (a descrição de uma cena), basta um momento, mas com duas pistas (um Paulo a cavalo não é o apóstolo). → história ou null. Puro. */
export function storyOf(text, { short = false } = {}) {
  const t = fold(text);
  let best = null;
  for (const s of BIBLE_STORIES) {
    if (!s.who.every((re) => re.test(t))) continue;
    const cues = new Set((t.match(new RegExp(s.cue.source, 'g')) || []).map((x) => x.slice(0, 6)));
    if (cues.size < (short && !/\b(jesus|cristo|christ)\b/.test(t) ? 2 : s.min || 1)) continue;
    const beats = s.beats.filter(([re]) => re.test(t)).length;
    if (beats < Math.min(short ? 1 : 2, s.beats.length)) continue;
    const sc = cues.size * 2 + beats + s.who.length;
    if (!best || sc > best.sc) best = { s, sc };
  }
  return best?.s || null;
}

// a pessoa saiu da história e fala com quem assiste
const APPLY = /\b(voce|voces|seu|sua|a gente|hoje em dia|ano que vem|chefe|colega|equipe|empresa|me siga|segue|compartilh\w+|comenta|sua vida|na vida real|you|your)\b/;

/**
 * Os momentos da passagem: em cada trecho da narração, a cena daquele ponto da história, na ordem.
 * Cenas seguidas podem emendar (como num filme); a mesma cena não repete; nada na parte em que a pessoa
 * fala com quem assiste. → [{ start, end, query, queryPt, term, bible, story, pos, must }] Puro.
 */
export function storyMoments(segments, story, { duration = Infinity, max = 10, intro = 1.2, minLen = 2.4, maxLen = 5 } = {}) {
  const words = (segments || []).flatMap((s) => s.words || []).filter((w) => !w.removed && Number.isFinite(Number(w.start)) && Number.isFinite(Number(w.end)) && String(w.word || '').trim())
    .map((w) => ({ word: String(w.word).trim(), start: Number(w.start), end: Number(w.end) })).sort((a, b) => a.start - b.start);
  if (!words.length || !story) return [];
  // orações: a vírgula também separa (narração corrida)
  const parts = [];
  let cur = [];
  words.forEach((w, i) => {
    cur.push(w);
    const next = words[i + 1];
    if (!next || /[.!?…,;:]["”']?$/.test(w.word) || next.start - w.end >= 0.6) { parts.push(cur); cur = []; }
  });
  const names = new RegExp(story.who.map((r) => r.source).join('|'));
  const hits = [];
  parts.forEach((ph, pi) => {
    const flat = ph.map((w) => fold(w.word));
    const text = flat.join(' ');
    // "o pedaço do manto que você…": só é aplicação se a frase não cita a história
    if (APPLY.test(text) && !names.test(text)) return;
    let best = null;
    story.beats.forEach(([re, en, pt], bi) => {
      const m = re.exec(text);
      if (!m) return;
      let pos = 0;
      const k = flat.findIndex((w) => { const ok = m.index <= pos + w.length; pos += w.length + 1; return ok; });
      // o trecho que cita mais pistas daquele momento ("puxa a faca e corta a ponta do manto")
      const sc = new Set(text.match(new RegExp(re.source, 'g'))).size * 20 + m[0].length;
      if (!best || sc > best.sc) best = { sc, bi, en, pt, at: ph[Math.max(0, k)], first: ph[0] };
    });
    if (best) hits.push({ ...best, pi, end: ph[ph.length - 1].end });
  });
  // cada momento entra na frase que melhor o conta (a mais cedo, no empate)
  const top = new Map();
  hits.forEach((h) => { const b = top.get(h.bi); if (!b || Math.floor(h.sc / 20) > Math.floor(b.sc / 20)) top.set(h.bi, h); });
  const seen = new Set();
  const out = [];
  for (const h of hits.filter((x) => x.pi >= top.get(x.bi).pi)) {
    if (out.length >= max) break;
    if (seen.has(h.bi)) {
      // continua no mesmo ponto da história: a cena segura mais um pouco
      const last = out[out.length - 1];
      if (last?.beat === h.bi && h.end - last.start <= maxLen + 1) last.end = Math.min(duration, h.end + 0.2);
      continue;
    }
    let start = Math.max(0, (h.at.start - h.first.start < 1.2 ? h.first.start : h.at.start) - 0.12);
    if (start < intro) { if (h.end - intro < minLen) continue; start = intro; }
    const prev = out[out.length - 1];
    if (prev && start < prev.end) {
      if (start - prev.start >= 2) prev.end = start; else start = prev.end;
    }
    const end = Math.min(duration, Math.max(start + minLen, Math.min(start + maxLen, h.end + 0.25)));
    if (end - start < 1.8) continue;
    seen.add(h.bi);
    out.push({ start, end, query: h.en, queryPt: h.pt, term: h.at.word.replace(/[^\p{L}\p{N}-]/gu, ''), bible: `${story.id}-${h.bi}`, story: story.id, beat: h.bi, pos: +(h.bi / Math.max(1, story.beats.length - 1)).toFixed(3), must: story.must });
  }
  return out.map(({ beat, ...m }) => ({ ...m, start: +m.start.toFixed(3), end: +m.end.toFixed(3) }));
}

// título em português também vale ("Rei Davi", "Moisés abre o mar")
const PT = {
  david: 'davi', moses: 'moises', noah: 'noe', joseph: 'jose', jacob: 'jaco', esau: 'esau', jonah: 'jonas', elijah: 'elias', elisha: 'eliseu', peter: 'pedro', paul: 'paulo', joshua: 'josue',
  samson: 'sansao', delilah: 'dalila', solomon: 'salomao', crucifixion: 'crucifica', resurrection: 'ressurrei', prodigal: 'prodigo', lazarus: 'lazaro', esther: 'ester', ruth: 'rute', adam: 'adao',
  eve: 'eva', cain: 'caim', abraham: 'abraao', isaac: 'isaque', gideon: 'gideao', goliath: 'golias', nativity: 'natividade', bethlehem: 'belem', mary: 'maria', pilate: 'pilatos', jericho: 'jerico',
  hannah: 'ana', job: 'jo', pharaoh: 'farao', lions: 'leoes', christ: 'cristo', bathsheba: 'bate-seba', nathan: 'nata', ark: 'arca', flood: 'diluvio', zacchaeus: 'zaqueu', naaman: 'naama', nehemiah: 'neemias',
};
// nome curto só inteiro ("eve" não é "event", "job" não é "jobs", "ark" não é "arkansas")
const cites = (t, w) => new RegExp(`(^|[^a-z])${w}${w.length <= 5 ? '($|[^a-z])' : ''}`).test(t);
/** O texto do banco cita a passagem? (um dos nomes, em inglês ou português) Puro. */
export const aboutStory = (desc, must) => { const t = fold(desc); return !must?.length || must.some((w) => cites(t, w) || (PT[w] && cites(t, PT[w]))); };

const BIBLICAL = /bibl|evang|gospel|testament|jesus|christ|cristo|prophet|profeta|apostol|apostle|disciple|\bking\b|\brei\b|\bfilm\b|movie|filme|sermon on|parable|parabola/;
const LOOSE_Q = /^(the|and|with|from|for|his|her|him|scene|cinematic|movie|cena|des?|das?|dos?|com|por|para|uma?|people|person|man|woman)$/;
/**
 * O resultado do banco serve para o momento bíblico? Precisa citar a passagem E ter mais um sinal: outro
 * nome dela, metade da busca ou cara de obra bíblica ("David" sozinho é qualquer David). Puro.
 */
export function fitsScene(desc, m) {
  if (!m?.must?.length) return true;
  const t = fold(desc);
  if (!aboutStory(t, m.must)) return false;
  if (m.must.filter((w) => aboutStory(t, [w])).length >= 2 || BIBLICAL.test(t)) return true;
  const q = [...new Set(fold(m.query).split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !LOOSE_Q.test(w)))];
  return q.length > 0 && q.filter((w) => t.includes(w.slice(0, 5))).length >= Math.max(2, q.length / 2);
}

/** Quantos momentos cabem: uma história contada do começo ao fim precisa de mais imagens. Puro. */
export const brollLimit = (moments, max = 6) => ((moments || []).some((m) => m.own) ? moments.length // vídeos da própria pessoa: entram todos os que couberam
  : max >= 6 && (moments || []).some((m) => m.story) ? Math.max(max, 12) : max);
