// IMAGEM REAL para os momentos da Bíblia (v1.153): filmagem e foto, nunca desenho. Os bancos quase não
// têm "Davi cortando o manto de Saul", mas têm a coisa concreta daquele momento, de época: a adaga, a
// caverna, o exército antigo, a coroa. Cada cena vira essa busca, e o resultado só entra se a descrição
// trouxer o que foi pedido e nada moderno. Puro.
const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const DRAWN = /\b(cartoons?|animat\w+|animac\w+|animad\w+|anime|desenhos?|drawings?|drawn|illustrat\w+|ilustrac\w+|comics?|quadrinhos|hq|manga|paint(ing|ed|ings)?|pintura|gravura|engraving|etching|sketch|watercolou?r|fresco|mosaic|icons?|stained glass|vitral|vectors?|clip ?art|3d render|cgi|superbook|superlivro|lego|minecraft|roblox|gameplay|video ?game|kids|infantil|para criancas|for children|puppets?|fantoche|flannelgraph|slideshow|coloring|whiteboard|statues?|sculptures?|figurines?|toys?)\b/;
/** Desenho, pintura, animação, boneco ou jogo (pela descrição). */
export const isDrawn = (desc) => DRAWN.test(fold(desc));

const MODERN = /\b(suits?|office|business\w*|phones?|smartphone|laptop|computers?|cars?|trucks?|bus|street|city|urban|skyscrapers?|subway|train|beach|bikini|swimsuit|tourists?|hik(er|ers|ing)|backpack\w*|jeans|t-?shirts?|hoodie|jacket|sneakers|sunglasses|eyeglasses|cameras?|selfie|guns?|rifles?|pistol|militar\w*|camouflage|helicopter|tanks?|kitchen|cook(ing)?|chef|vegetables?|onions?|meat|steak|pizza|restaurant|party|gym|fitness|motorcycle|bicycle|bike|chess|halloween|neon|graffiti|concert|stadium|surf\w*|snowboard\w*|skateboard\w*|birthday|christmas tree|plastic|electric\w*|headphones|tattoo\w*|lingerie|makeup|manicure|fashion|model posing|mask|cosplay|yacht|speedboat|drone view of (the )?(city|town))\b/;

const OLD = 'roman|ancient|medieval|knights?|warriors?|legion\\w*|spartans?|gladiators?|armou?r|swords?|spears?|shields?|reenact\\w*|horseback|cavalry|chariots?';
/** [cena (em inglês) → busca no banco → o que a descrição precisa ter (todos)]. A primeira que casar vale. */
const REAL = [
  // Davi e Saul
  [/corner of saul robe/, 'ancient dagger in hand', ['daggers?|knife|sword|blade']],
  [/piece of his robe/, 'hands holding old linen cloth', ['cloth|fabric|linen|textile|robe']],
  [/enters the cave/, 'silhouette of man at cave entrance', ['caves?|cavern', 'man|person|silhouette|entrance|standing|figure']],
  [/urge him/, 'burning torch in dark cave', ['torch\\w*|caves?|cavern']],
  [/hiding in the cave|in the cave horeb/, 'light inside dark rocky cave', ['caves?|cavern']],
  [/saul weeps|before the king|king darius|sees bathsheba|judgment of solomon|solomon asks|repents/, 'medieval king with crown', ['kings?|crown|throne']],
  [/crowned|scepter|queen esther/, 'golden crown royal', ['crowns?|kings?|queens?']],
  [/army pursuing|warrior|israel army|saul armor|gideon army|sent to battle|chooses three hundred/, 'ancient warriors army battle', [OLD]],
  [/fleeing in the wilderness|cursed wandering|expelled|isaac journey|under the broom tree|fasting in the desert|road to emmaus/, 'man in robe walking in desert', ['desert|dunes?|wilderness|barren', 'man|person|robe\\w*|walk\\w*|silhouette|travel\\w*|nomad|bedouin']],
  [/sling stone|first stone/, 'hand holding stone', ['stones?|rocks?|pebbles?', 'hands?|hold\\w*']],
  [/goliath/, 'ancient warrior with sword and armor', [OLD]],
  [/shepherd|with sheep|feed my sheep|ram caught|fleece|passover|offerings/, 'shepherd with flock of sheep', ['sheep|lambs?|rams?|shepherds?|flock']],
  [/anoints/, 'pouring olive oil from clay jug', ['oil|jugs?|jars?|clay|amphora']],
  [/\bharp\b/, 'hands playing harp', ['harps?|lyre']],
  // antes de "egito" e "altar": estas cenas têm imagem própria
  [/chariots pursuing/, 'horses galloping in dust', ['horses?|chariots?']],
  [/red sea|drowned/, 'huge ocean wave wall of water', ['waves?|sea|ocean']],
  [/prison|chains|blinded|jailer/, 'chained hands in dark dungeon', ['chain\\w*|dungeon|prison|shackle\\w*|cell']],
  [/mount sinai|mountain kingdoms|mount moriah/, 'rocky desert mountain at sunrise', ['mountains?|peaks?|sinai']],
  [/bethlehem|flight into egypt|to the inn/, 'donkey walking in desert', ['donkeys?|camels?']],
  // Gênesis
  [/serpent/, 'snake on tree branch', ['snakes?|serpents?|python']],
  [/fruit to adam/, 'hand picking fruit from tree', ['fruits?|apples?|figs?|pomegranates?']],
  [/garden of eden|hiding from god/, 'lush garden sunlight trees paradise', ['garden|jungle|forest|paradise|trees']],
  [/building the ark/, 'wood carpenter hands hammer', ['wood\\w*|carpent\\w*|timber|lumber']],
  [/animals entering/, 'elephants and zebras walking together', ['elephants?|zebras?|giraffes?|animals']],
  [/great flood|ark flood/, 'heavy storm over ocean waves', ['storm\\w*|waves?|rain|flood']],
  [/dove/, 'white dove flying', ['doves?|pigeons?']],
  [/rainbow/, 'rainbow over mountains', ['rainbow']],
  [/tower of babel/, 'ancient ziggurat ruins', ['ziggurat|ruins?|ancient|tower']],
  [/carrying wood|altar|sacrifice/, 'stone altar with fire', ['altar|fire|flames?|bonfire|campfire']],
  [/angels? (stops|minister|appear)|wrestling|annunciation|ladder dream/, 'light rays breaking through clouds', ['rays?|beams?|sunlight|clouds?|heaven\\w*']],
  [/pharaoh|egypt|potiphar|dreams to his/, 'egyptian temple columns hieroglyphs', ['egypt\\w*|pyramids?|pharaohs?|hieroglyph\\w*']],
  [/into the pit/, 'looking up from inside old stone well', ['wells?|pit|hole|cave']],
  [/coat of many colors/, 'colorful woven fabric handmade', ['fabrics?|woven|textiles?|cloth|weav\\w*']],
  // Êxodo e a terra prometida
  [/burning bush|fire from heaven|chariot of fire|fiery furnace|tongues of fire/, 'flames fire on black background', ['fire|flames?|burning']],
  [/basket nile|finds moses/, 'wicker basket river reeds', ['baskets?|reeds?|nile|papyrus']],
  [/commandments|writing on the ground/, 'ancient hebrew writing on stone', ['hebrew|stone|tablets?|inscription|sand']],
  [/golden calf|golden statue/, 'melting gold fire', ['gold\\w*']],
  [/jordan/, 'man standing in river water', ['rivers?|jordan|stream']],
  [/trumpets/, 'man blowing shofar', ['shofar|trumpets?|horn']],
  [/walls of jericho|jerusalem wall/, 'ancient stone wall ruins', ['walls?|ruins?|fortress']],
  [/kills the lion|lions den/, 'lion close up dark', ['lions?|lioness']],
  [/temple/, 'ancient temple columns', ['temples?|columns?|pillars?']],
  [/gleaning|boaz/, 'woman in wheat field', ['wheat|barley|grain|harvest']],
  [/ravens/, 'black raven on rock', ['ravens?|crows?']],
  [/ashes|friends|bad news|job bible suffering/, 'old man in rags sitting on ground', ['ashes|rags|robe|elderly|old man|beggar']],
  [/ship fleeing/, 'old wooden sailing ship at sea', ['ships?|sail\\w*|boat']],
  [/great fish|whale/, 'whale underwater', ['whales?']],
  // Jesus
  [/manger|nativity/, 'baby lying in hay manger', ['manger|hay|nativity|newborn']],
  [/magi/, 'camels in desert at night stars', ['camels?|stars?|starry']],
  [/stones to bread|loaves|five thousand/, 'broken bread in hands', ['bread|loaf|loaves|fish']],
  [/water into wine|cana/, 'pouring wine clay jug', ['wine|jugs?|jars?|clay']],
  [/well|samaritan woman/, 'old stone water well', ['wells?|jugs?|jars?|pitcher']],
  [/storm|sleeping in the boat|thrown into the sea/, 'stormy sea waves at night', ['storm\\w*|waves?|rough sea']],
  [/peter sinking|saves peter/, 'hand reaching out of water', ['hands?', 'water|sea|ocean|underwater|drowning']],
  [/walking on water/, 'silhouette walking on water at sunset', ['water|sea|lake', 'walk\\w*|silhouette|man|person']],
  [/hem of jesus/, 'hand touching robe fabric', ['hands?', 'robe|fabric|cloth|linen']],
  [/last supper/, 'bread and wine on rustic wooden table', ['bread', 'wine|table|cup|chalice']],
  [/gethsemane/, 'old olive trees at night', ['olive']],
  [/judas/, 'silver coins in hand', ['coins?|silver']],
  [/crown of thorns|pilate|flagellation/, 'crown of thorns', ['thorns?']],
  [/carrying the cross/, 'man carrying wooden cross', ['cross']],
  [/crucifixion|cross on hill/, 'wooden cross on hill dramatic sky', ['cross|crosses|crucifix\\w*']],
  [/tomb|resurrection|wounds|magdalene|raising of lazarus|raises lazarus/, 'light coming into stone tomb', ['tombs?|caves?|cavern|sepulch\\w*']],
  [/catch of fish/, 'fisherman throwing net from boat', ['nets?|fisher\\w*']],
  [/rooster/, 'rooster crowing at dawn', ['roosters?|cockerel']],
  [/feeding pigs/, 'pigs in mud', ['pigs?|swine|hogs?']],
  [/son returning/, 'man in robe walking alone on dirt road', ['road|path|desert|trail', 'robe\\w*|silhouette|alone|barefoot']],
  [/inheritance|wasting money|gives to the poor/, 'pile of ancient gold coins', ['coins?|gold']],
  [/feast|banquet/, 'rustic banquet table candles bread', ['banquet|feast|bread|wine|candles?|candlelit']],
  [/in the tree/, 'old sycamore tree', ['sycamore|fig|olive|tree']],
  [/damascus/, 'blinding light rays from sky desert', ['light|rays?|sun\\w*']],
  [/preaching|paul/, 'ancient scroll parchment', ['scrolls?|parchment|papyrus|manuscript']],
  [/reading bible/, 'old bible open pages sunlight', ['bible|scripture']],
  [/worship raised/, 'hands raised in worship', ['worship\w*|prais\w*|hands raised|raised hands']],
  [/church interior/, 'light rays inside old church', ['church|chapel|cathedral|monastery']],
  [/pray|calls young samuel|hannah/, 'person praying by candlelight', ['pray\\w*', 'candle\\w*|robe|dark|kneel\\w*']],
];
const compiled = REAL.map(([re, q, need]) => ({ re, q, need: need.map((n) => new RegExp(`\\b(${n})\\b`)) }));

/** A busca de imagem real da cena → { q, need } ou null (melhor ficar sem). Puro. */
export function realFor(query) {
  const t = fold(query);
  return compiled.find((r) => r.re.test(t)) || null;
}

/** O resultado do banco é foto/filmagem real, de época, do que foi pedido? Puro. */
export function fitsReal(desc, real) {
  const t = fold(desc);
  return Boolean(real && t) && !isDrawn(t) && !MODERN.test(t) && real.need.every((n) => n.test(t));
}
