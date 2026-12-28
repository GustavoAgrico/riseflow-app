// O que se pede ao Gemini para cada momento do B-roll (v1.154): uma foto de cena, realista, com os mesmos
// personagens do começo ao fim. Puro: a tela mostra o mesmo texto que o servidor manda.
import { BIBLE_STORIES, storyOf } from './bibleStories.js';

/** Modelos de imagem do Gemini (preço de tabela por imagem de ~1 megapixel; quem cobra é o Google). */
export const GEMINI_IMAGE_MODELS = [
  { id: 'gemini-3.1-flash-image', label: 'Melhor qualidade', usd: 0.067 },
  { id: 'gemini-3.1-flash-lite-image', label: 'Econômico', usd: 0.034 },
];
export const DEFAULT_GEMINI_MODEL = GEMINI_IMAGE_MODELS[0].id;

// cada personagem com a mesma cara em todas as cenas
const CAST = [
  [/\bdavid\b/, 'David: a man of about 25, olive skin, dark curly hair, short beard, worn brown wool tunic with a leather belt'],
  [/\bsaul\b(?!.*damascus)/, 'King Saul: a tall man of about 55, greying beard, thin bronze crown band, dark red cloak over bronze scale armor'],
  [/\bgoliath\b/, 'Goliath: a giant warrior almost three meters tall, bronze helmet and scale armor, huge spear'],
  [/\bsamuel\b/, 'Samuel: an old prophet with long white hair and beard, plain linen robe'],
  [/\bjesus|christ\b/, 'Jesus: a man of about 33, olive skin, shoulder-length dark brown hair, beard, simple cream linen tunic, treated with reverence'],
  [/\bpeter\b/, 'Peter: a sturdy fisherman of about 40, short grey-brown curly hair and beard, rough blue-grey tunic'],
  [/\bmoses\b/, 'Moses: a man of about 80, long grey beard, weathered face, dark red and brown robe, wooden staff'],
  [/\bpharaoh\b/, 'Pharaoh: an Egyptian king of about 40, shaved face, striped royal headdress, gold collar'],
  [/\bjoseph\b/, 'Joseph: a young man of about 20, dark hair, light beard, striped woven coat when in Canaan, white Egyptian linen when in Egypt'],
  [/\bdaniel\b/, 'Daniel: an old man of about 80, white beard, calm eyes, dark blue robe'],
  [/\bnoah\b/, 'Noah: an old man with a long grey beard, rough brown robe'],
  [/\babraham\b/, 'Abraham: an old man with a long white beard, sand-colored robe and headcloth'],
  [/\bisaac\b/, 'Isaac: a boy of about 14, dark hair, simple light tunic'],
  [/\belijah\b/, 'Elijah: a man of about 60, wild grey hair and beard, garment of camel hair with a leather belt'],
  [/\bjonah\b/, 'Jonah: a man of about 40, dark beard, brown tunic'],
  [/\bmary\b(?!.*magdalene)/, 'Mary: a young woman of about 18, dark hair under a soft blue head covering'],
  [/\bprodigal|\bfather embraces/, 'The son: a man of about 22, dark messy hair, torn dirty tunic. The father: a man of about 65, white beard, fine dark blue robe'],
  [/\besther\b/, 'Esther: a young queen of about 22, long dark hair, gold crown, purple Persian gown'],
  [/\bruth\b/, 'Ruth: a young woman of about 25, dark hair under a beige head covering, simple brown dress'],
  [/\bsamson\b/, 'Samson: a very strong man of about 30, very long dark braided hair, leather and wool clothes'],
  [/\bjob\b/, 'Job: a man of about 60, grey beard, torn sackcloth'],
  [/\bpaul\b|damascus/, 'Paul: a man of about 40, receding dark hair, dark beard, grey-brown robe'],
];
const era = (book = '') => (/Genesis/.test(book) ? 'the ancient Near East, about 1900 BC: tents, desert, stone and wood'
  : /Exodus/.test(book) ? 'ancient Egypt and the Sinai desert, about 1300 BC'
    : /Daniel/.test(book) ? 'ancient Babylon, about 550 BC'
      : /Esther|Nehemiah/.test(book) ? 'the ancient Persian empire, about 470 BC'
        : /Gospel|Acts/.test(book) ? 'first-century Judea and Galilee under Roman rule'
          : 'ancient Israel, about 1000 BC: rocky desert hills, caves, stone villages');

const LOOK = 'Photorealistic still frame from a big-budget live-action film: real people, real skin, hair and fabric texture, natural light, 35mm lens, shallow depth of field, subtle film grain, muted earthy colors.';
const NEVER = 'Not an illustration, not a painting, not a comic, not a cartoon, not a 3D render. No text, letters, captions, subtitles, logos, watermarks, frames or borders. One single image, not a collage.';

/** A história de um momento bíblico ("saul-caverna-6"). Puro. */
export function storyOfMoment(bible) {
  const id = String(bible || '').replace(/-\d+$/, '');
  return BIBLE_STORIES.find((s) => s.id === id) || null;
}

const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** O momento da história que o texto conta, em inglês. Puro. */
const beatOf = (story, text) => (story.beats.find(([re]) => re.test(fold(text))) || story.beats[0])[1];

/**
 * O pedido da imagem. `m`: { query, queryPt, bible }; `said`: a frase daquele momento; `speech`: a fala
 * do vídeo (contexto); `extra`: o que a pessoa escreveu para esta cena; `ref`: vai junto uma imagem de
 * referência dos personagens. Puro.
 */
export function imagePrompt(m, { said = '', speech = '', extra = '', ref = false } = {}) {
  // a cena que a pessoa descreveu (ou a frase, num momento criado à mão) também diz qual é a história
  const own = storyOf(extra, { short: true }) || (!m?.bible && !m?.query ? storyOf(said, { short: true }) : null);
  const story = own || storyOfMoment(m?.bible);
  const q = own ? beatOf(own, extra || said) : String(m?.query || '');
  const bible = Boolean(story || m?.bible);
  const cast = bible ? CAST.filter(([re]) => re.test(q.toLowerCase())).map(([, d]) => d) : [];
  const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
  return [
    LOOK,
    extra ? `Scene (written by the video author, in Portuguese; follow it): ${clip(extra, 400)}` : `Scene: ${clip(q && m?.queryPt && !own ? `${q} ("${m.queryPt}")` : q || said, 240)}.`,
    said ? `At this exact moment the narrator says, in Portuguese: "${clip(said, 260)}". ${extra ? 'That is only the context: show the scene described above.' : 'Show this action, as it happens, so that a viewer without sound understands it.'}` : '',
    story ? `It is one moment of a Bible story (${story.title}, ${story.book} ${story.ch}). Setting: ${era(story.book)}. Historically plausible clothes and objects; nothing modern.` : bible ? 'A Bible scene. Historically plausible ancient clothes and places; nothing modern.' : '',
    cast.length ? `Characters, always with this same look: ${cast.join('. ')}.` : '',
    ref && cast.length ? 'The attached image is a previous scene of the same film: keep the same faces, clothes and color mood for the same characters, but make a completely new composition.' : '',
    !bible && speech ? `The whole video, for context (Portuguese): "${clip(speech, 900)}". Present-day Brazil unless the scene or the speech says otherwise.` : '',
    'Clear, simple composition with the main action in the center, faces fully inside the frame.',
    NEVER,
  ].filter(Boolean).join('\n');
}

const SHAPE = { '9:16': 'vertical', '3:4': 'vertical', '4:5': 'vertical', '1:1': 'square' };
/**
 * O mesmo pedido para colar no APP do Gemini, que é grátis (v1.160). O app não tem campo de formato nem imagem
 * anexa: o formato vai escrito, e `again` (já saiu outra cena nesta conversa) pede os mesmos personagens. Puro.
 */
export function appPrompt(m, { aspect = '9:16', again = false, ...o } = {}) {
  return [
    `Create one image now, do not ask me anything first. Format: ${SHAPE[aspect] || 'horizontal'}, aspect ratio ${aspect}.`,
    imagePrompt(m, { ...o, ref: false }),
    again ? 'If there are earlier images in this chat, they are scenes of the same film: keep the same faces, clothes and color mood for the same characters, with a completely new composition.' : '',
  ].filter(Boolean).join('\n');
}

/** Formato da imagem para a área do B-roll (tela cheia, metade ou cartão). Puro. */
export function geminiAspect(layout, frameAspect = 9 / 16) {
  const f = Number(frameAspect) > 0 ? Number(frameAspect) : 9 / 16;
  const ar = layout === 'top' || layout === 'bottom' ? f * 2 : layout === 'cartoes' ? 0.8 : f;
  const opts = { '9:16': 9 / 16, '3:4': 3 / 4, '4:5': 4 / 5, '1:1': 1, '5:4': 5 / 4, '4:3': 4 / 3, '3:2': 3 / 2, '16:9': 16 / 9, '21:9': 21 / 9 };
  return Object.entries(opts).sort((a, b) => Math.abs(Math.log(a[1] / ar)) - Math.abs(Math.log(b[1] / ar)))[0][0];
}
