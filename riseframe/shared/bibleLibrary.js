// Biblioteca de cenas da Bíblia (v1.161): imagens realistas que vão com o app, uma por momento de cada história
// (shared/bibleStories.js) e por símbolo de fé. Os bancos gratuitos quase não têm "Davi corta o manto de Saul"; aqui
// a fala acha a CENA dela na hora, sem internet. Criadas com modelo aberto (Z-Image-Turbo, Apache 2.0) por
// scripts/biblia; os arquivos ficam em server/assets/elements/biblia. Puro.
import { BIBLE_STORIES, storyMoments, storyOf } from './bibleStories.js';
import { BIBLE_SCENES, bibleMoments, bibleSceneFor, isFaith } from './bibleScenes.js';
import { BIBLE_IMAGES } from './bibleImages.js';

const HAVE = new Set(BIBLE_IMAGES);
/** Cena solta (shared/bibleScenes.js) → a imagem dela. As que faltam aqui usam "s-<id>". */
const SCENE_IMAGE = {
  crucificacao: 'paixao-6', 'via-sacra': 'paixao-5', ressurreicao: 'ressurreicao-4', 'ultima-ceia': 'paixao-0', getsemani: 'paixao-1', nascimento: 'natal-2', aguas: 'aguas-1',
  tempestade: 'tempestade-2', paes: 'paes-2', lazaro: 'lazaro-3', fluxo: 'fluxo-1', samaritana: 'samaritana-0', adultera: 'adultera-0', prodigo: 'prodigo-4', samaritano: 'samaritano-2',
  judas: 'paixao-2', 'pedro-nega': 'pedro-1', pilatos: 'paixao-3', eden: 'eden-2', noe: 'noe-2', abraao: 'isaque-1', jose: 'jose-3', 'mar-vermelho': 'exodo-5', sarca: 'exodo-0',
  moises: 'mandamentos-1', golias: 'golias-3', davi: 'davi-ungido-3', leoes: 'leoes-1', fornalha: 'fornalha-1', jonas: 'jonas-2', jo: 'jo-2', elias: 'elias-2', jerico: 'jerico-2',
  ester: 'ester-3', rute: 'rute-0', paulo: 'saulo-1', pentecostes: 'pentecostes-0',
};
const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const storyId = (id) => /^(.+)-(\d+)$/.exec(id || '');

/** O nome da cena em português ("Davi corta a ponta do manto"). */
export function bibleTitle(id) {
  const m = storyId(id);
  const s = m && BIBLE_STORIES.find((x) => x.id === m[1]);
  if (s) { const pt = s.beats[Number(m[2])]?.[2] || s.title; return pt[0].toUpperCase() + pt.slice(1); }
  const sc = BIBLE_SCENES.find((x) => `s-${x.id}` === id);
  const pt = sc?.pt.replace(/ cena$/, '') || id;
  return pt[0].toUpperCase() + pt.slice(1);
}

/**
 * As imagens de um momento bíblico (`m.bible`): a dele e, depois, as vizinhas da mesma história (opções para trocar).
 * → ['golias-3', 'golias-4', …] Puro.
 */
export function bibleImagesFor(bible, max = 6) {
  const m = storyId(bible);
  const main = m && BIBLE_STORIES.some((s) => s.id === m[1]) ? bible : SCENE_IMAGE[bible] || `s-${bible}`;
  const k = storyId(main);
  const near = k ? BIBLE_IMAGES.filter((x) => { const q = storyId(x); return q && q[1] === k[1] && x !== main; }).sort((a, b) => Math.abs(Number(storyId(a)[2]) - k[2]) - Math.abs(Number(storyId(b)[2]) - k[2])) : [];
  return HAVE.has(main) ? [main, ...near].slice(0, max) : []; // sem a cena dele, a vizinha enganaria
}

/** A cena que um texto curto descreve ("jogam Daniel na cova dos leões") → id ou null. Puro. */
export function bibleImageOf(text) {
  const story = storyOf(text, { short: true });
  if (story) {
    const t = fold(text);
    const i = Math.max(0, story.beats.findIndex(([re]) => re.test(t)));
    if (HAVE.has(`${story.id}-${i}`)) return `${story.id}-${i}`;
  }
  const s = bibleSceneFor(text, { faith: isFaith(text) });
  return s ? bibleImagesFor(s.scene.id)[0] || null : null;
}

/** Procura na biblioteca pelo nome da cena, da história ou do livro. → ids. Puro. */
export function searchBible(q) {
  const words = fold(q).split(/[^a-z0-9]+/).filter((w) => w.length > 1);
  const text = (id) => { const m = storyId(id); const s = m && BIBLE_STORIES.find((x) => x.id === m[1]); return fold(`${bibleTitle(id)} ${s ? `${s.title} ${s.beats[Number(m[2])]?.[1]}` : BIBLE_SCENES.find((x) => `s-${x.id}` === id)?.en || ''}`); };
  return words.length ? BIBLE_IMAGES.filter((id) => { const t = text(id); return words.every((w) => t.includes(w)); }) : [...BIBLE_IMAGES];
}

/** As cenas que a fala conta, com a imagem de cada uma, para o motion. → [{ start, end, image: 'biblia/<id>' }] Puro. */
export function biblePictures(segments, { duration = Infinity } = {}) {
  const words = (segments || []).flatMap((s) => s.words || []).filter((w) => !w.removed);
  const story = storyOf(words.map((w) => w.word).join(' '));
  const list = story ? storyMoments(segments, story, { duration, max: 12, intro: 0 }) : bibleMoments(segments, { duration, max: 6, intro: 0, strict: true });
  return list.map((m) => ({ start: m.start, end: m.end, id: bibleImagesFor(m.bible)[0] })).filter((m) => m.id).map(({ id, ...m }) => ({ ...m, image: `biblia/${id}` }));
}
export { BIBLE_IMAGES };
