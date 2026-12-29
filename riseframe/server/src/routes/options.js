import { Router } from 'express';
import { capabilities } from '../config.js';
import { appCapabilities } from '../appCaps.js';
import { lookNames } from '../pipeline/color.js';
import { NICHES } from '../pipeline/niche.js';
import { VOICE_NOISE, VOICE_PRESETS, VOICE_EFFECTS } from '../pipeline/voice.js';
import { CAPTION_FONTS, CAPTION_TEMPLATE_LABELS, CAPTION_ANIMATIONS, CAPTION_BACKGROUNDS, CAPTION_POSITIONS } from '../pipeline/captions.js';
import { CAPTION_COLOR_LIST, HIGHLIGHT_STYLES } from '../../../shared/captionStyle.js';
import { CLIP_GOALS } from '../pipeline/clipSelect.js';
import { CAPTION_LANGUAGES } from '../pipeline/translate.js';
import { MOMENT_EFFECTS } from '../../../shared/transform.js';
import { TEXT_TEMPLATES, TEXT_ANIMS_IN, TEXT_ANIMS_OUT, TEXT_BOXES, VIDEO_FX } from '../../../shared/textLayers.js';
import { SFX_LIBRARY, SFX_CATEGORIES, sfxInfo, sfxPreviewFile } from '../pipeline/sfx.js';
import { config as appConfig } from '../config.js';
import { TRANSITIONS, TRANSITION_TARGETS } from '../pipeline/transitions.js';
import { LAYER_ANIMATIONS, BLEND_MODES } from '../pipeline/overlay.js';
import { EASINGS } from '../../../shared/easing.js';

export const optionsRouter = Router();

/** Som de um efeito sonoro, para ouvir na prévia do editor (o mesmo arquivo do render). */
optionsRouter.get('/sfx/:type', async (req, res) => {
  try {
    const file = await sfxPreviewFile(req.params.type, appConfig.paths.cache);
    if (!file) return res.status(404).json({ error: 'efeito sonoro desconhecido' });
    (file.endsWith('.wav') ? res.type('audio/wav') : res).set('Cache-Control', 'public, max-age=86400').sendFile(file);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Catálogo de escolhas para a UI montar os controles. */
optionsRouter.get('/options', async (_req, res) => {
  res.json({
    capabilities: await appCapabilities(),
    colorLooks: lookNames().map((id) => ({ id, label: LABELS.color[id] || id })),
    captionTemplates: Object.entries(CAPTION_TEMPLATE_LABELS).map(([id, label]) => ({ id, label })),
    voiceNoises: Object.entries(VOICE_NOISE).map(([id, label]) => ({ id, label })),
    voicePresets: Object.entries(VOICE_PRESETS).map(([id, label]) => ({ id, label })),
    voiceEffects: Object.entries(VOICE_EFFECTS).map(([id, label]) => ({ id, label })),
    captionFonts: [
      { id: 'auto', label: 'Automática (por estilo)' },
      ...Object.entries(CAPTION_FONTS).map(([id, f]) => ({ id, label: f.label })),
    ],
    captionAnimations: Object.entries(CAPTION_ANIMATIONS).map(([id, label]) => ({ id, label })),
    captionBackgrounds: Object.entries(CAPTION_BACKGROUNDS).map(([id, label]) => ({ id, label })),
    captionPositions: Object.entries(CAPTION_POSITIONS).map(([id, label]) => ({ id, label })),
    captionModes: [
      { id: 'auto', label: 'Automático (do estilo)' },
      { id: 'word', label: 'Palavra por palavra' },
      { id: 'phrase', label: 'Frase (várias palavras)' },
    ],
    captionLanguages: Object.entries(CAPTION_LANGUAGES).map(([id, label]) => ({ id, label })),
    momentEffects: Object.entries(MOMENT_EFFECTS).map(([id, label]) => ({ id, label })),
    videoFx: Object.entries(VIDEO_FX).map(([id, label]) => ({ id, label })),
    textTemplates: Object.entries(TEXT_TEMPLATES).map(([id, t]) => ({ id, ...t })),
    textAnimsIn: Object.entries(TEXT_ANIMS_IN).map(([id, label]) => ({ id, label })),
    textAnimsOut: Object.entries(TEXT_ANIMS_OUT).map(([id, label]) => ({ id, label })),
    textBoxes: Object.entries(TEXT_BOXES).map(([id, label]) => ({ id, label })),
    // lead: segundos antes do momento em que o som começa (o riser "chega" no ponto)
    sfxTypes: [{ id: 'none', label: 'Nenhum' }, ...Object.entries(SFX_LIBRARY).map(([id, x]) => ({ id, label: x.label, lead: x.lead || 0, ...sfxInfo(id) }))],
    sfxCategories: Object.entries(SFX_CATEGORIES).map(([id, label]) => ({ id, label })),
    transitions: Object.entries(TRANSITIONS).map(([id, label]) => ({ id, label })),
    transitionTargets: Object.entries(TRANSITION_TARGETS).map(([id, label]) => ({ id, label })),
    layerAnimations: Object.entries(LAYER_ANIMATIONS).map(([id, label]) => ({ id, label })),
    layerEases: Object.entries(EASINGS).map(([id, label]) => ({ id, label })),
    blendModes: Object.entries(BLEND_MODES).map(([id, x]) => ({ id, label: x.label })),
    musicDuckings: [
      { id: 'off', label: 'Desligado' },
      { id: 'suave', label: 'Suave' },
      { id: 'medio', label: 'Médio' },
      { id: 'forte', label: 'Forte' },
    ],
    captionColors: CAPTION_COLOR_LIST,
    clipGoals: Object.entries(CLIP_GOALS).map(([id, label]) => ({ id, label })),
    captionHighlightStyles: [{ id: 'auto', label: 'Do estilo' }, ...HIGHLIGHT_STYLES],
    videoMotions: [
      { id: 'none', label: 'Sem movimento' },
      { id: 'dynamic', label: 'Punch-in nos momentos-chave ✨' },
      { id: 'zoom-in', label: 'Zoom in nos momentos-chave' },
      { id: 'zoom-out', label: 'Zoom out nos momentos-chave' },
      { id: 'ken-burns', label: 'Ken Burns nos momentos-chave' },
      { id: 'pulse', label: 'Pulse nos momentos-chave' },
    ],
    motionIntensities: [
      { id: 'suave', label: 'Suave' },
      { id: 'medio', label: 'Médio' },
      { id: 'forte', label: 'Forte' },
    ],
    // Força do corte automático (silêncio + muletas): quanto maior, mais o vídeo é enxugado.
    cutStrengths: [
      { id: 'suave', label: 'Suave' },
      { id: 'equilibrado', label: 'Equilibrado' },
      { id: 'forte', label: 'Forte' },
    ],
    niches: [
      { id: 'auto', label: 'Detectar automaticamente' },
      ...Object.entries(NICHES).map(([id, n]) => ({ id, label: n.label })),
    ],
    brollLayouts: [
      { id: 'variado', label: 'Variado' },
      { id: 'fullscreen', label: 'Tela cheia' },
      { id: 'top', label: 'Apoio em cima' },
      { id: 'bottom', label: 'Apoio embaixo' },
      { id: 'cartoes', label: 'Cartões (inclinado, sombra)' },
    ],
    personCrops: [
      { id: 'top', label: 'Topo' },
      { id: 'center', label: 'Centro' },
      { id: 'bottom', label: 'Base' },
    ],
    imageSources: [
      { id: 'mix', label: 'Tudo: vídeos + fotos de todos os bancos ✨' },
      { id: 'gemini', label: 'Criar imagens com o Gemini (sua chave do Google)' },
      { id: 'youtube', label: 'YouTube (cenas com licença Creative Commons)' },
      { id: 'pexels', label: 'Pexels (vídeos + fotos livres)' },
      { id: 'pixabay', label: 'Pixabay (vídeos + fotos livres)' },
      { id: 'unsplash', label: 'Unsplash (fotos livres)' },
      { id: 'wikimedia', label: 'Wikimedia Commons (acervo livre, sem chave)' },
      { id: 'google', label: 'Google Imagens (contextual) ⚠️ copyright' },
    ],
    qualities: [
      { id: 'original', label: 'Original' },
      { id: '720', label: '720p HD' },
      { id: '1080', label: '1080p Full HD' },
      { id: '2160', label: '4K Ultra HD' },
    ],
    aspects: [
      { id: 'original', label: 'Manter original' },
      { id: '9:16', label: 'Vertical 9:16 (Reels/Shorts/TikTok)' },
      { id: '1:1', label: 'Quadrado 1:1' },
      { id: '16:9', label: 'Horizontal 16:9 (YouTube)' },
    ],
    defaults: {
      cutSilence: true,
      cutStrength: 'forte', // enxuga mais por padrão (pausas curtas + muletas)
      cutBreaths: true, // respirações entre as frases saem junto com as pausas
      cutCoughs: true, // tosse, pigarro e estalos de boca saem
      speed: 1, // velocidade do vídeo final
      quality: 'original', // qualidade de exportação (720p/1080p/4K: Premium)
      voiceEnhance: false,
      voiceIntensity: 'medio',
      voiceNoise: 'medio',
      voicePreset: 'natural',
      voiceDeEss: true,
      voiceEffect: 'none',
      voicePitch: 0,
      captionKeys: 'ritmo',
      autoClean: true,
      soundEffects: false,
      sfxIntensity: 'medio',
      sfxReal: false,
      stabilize: '',
      podcastStyle: 'dinamico',
      podcastCta: '',
      podcastHook: '',
      clipModel: 'auto',
      clipsCount: 3,
      clipMin: 30,
      clipMax: 60,
      clipMusic: true,
      captions: true,
      captionTemplate: 'clean',
      captionColor: 'white',
      captionFont: 'auto',
      captionAnimation: 'auto',
      captionBackground: 'auto',
      captionPosition: 'auto',
      captionMode: 'auto',
      captionScale: 1,
      captionLines: 2,
      captionMaxChars: 0,
      captionHighlightStyle: 'auto',
      captionLanguage: '',
      musicDucking: 'medio',
      sfxBrollType: 'whoosh',
      sfxZoomType: 'whoosh',
      sfxCutType: 'none',
      transition: 'none',
      transitionAt: 'broll',
      colorLook: 'auto',
      videoMotion: 'none',
      motionIntensity: 'medio',
      broll: false,
      niche: 'auto',
      brollLayout: 'variado',
      personCrop: 'center',
      brollMove: true, // as fotos do B-roll ganham movimento pela fala
      brollDepth: true, // e profundidade (a frente anda mais que o fundo)
      brollLibrary: false, // o acervo da pessoa entra na escolha só quando ela liga
      imageSource: 'mix', // todos os bancos disponíveis (os acervos livres sempre funcionam)
      aspect: 'original',
      reframeTrack: true,
    },
  });
});

const LABELS = {
  color: {
    auto: 'Automático natural (corrige luz e cor) ✨',
    none: 'Sem ajuste',
    clean: 'Limpo (correção técnica)',
    'teal-orange': 'Teal & Orange (cinematográfico)',
    warm: 'Quente',
    cold: 'Frio',
    vibrant: 'Vibrante',
    moody: 'Dramático (moody)',
  },
};
