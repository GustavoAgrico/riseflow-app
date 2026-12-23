import React, { useEffect, useRef, useState } from 'react';
import { C, GRAD, glass, FONT_DISPLAY } from '../theme.js';
import Icon from './Icon.jsx';
import { Spinner } from './ui.jsx';
import Uploader from './Uploader.jsx';
import YoutubeLink, { YoutubeCard } from './YoutubeLink.jsx';
import CaptionPreview from './CaptionPreview.jsx';
import CaptionGallery, { presetPatch, currentPreset, CAPTION_PRESETS } from './CaptionGallery.jsx';
import CostLine from './CostLine.jsx';
import { KINETIC_THEMES } from '../../../shared/kinetic.js';
import { PODCAST_STYLES } from '../../../shared/podcastCut.js';
import PodcastPeople from './PodcastPeople.jsx';
import { ClipModelGrid, ClipSettings, clipModelOf } from './ClipModels.jsx';
import { SOUNDTRACK_STYLES } from '../../../shared/soundtrack.js';
import { MUSIC_MOODS } from '../../../shared/freeMusic.js';
import { drawExplainer, EXPLAINER_FONT_FILES, previewScene } from '../../../shared/motionEngine.js';
import { FORMATS } from '../formats.js';
import { listBrands, loadBrand, activeBrandId, setActiveBrand, brandOptions } from '../brandKit.js';
import { readyProfiles, activeProfileId, setActiveProfile, flowOptions, FLOW_OPTION_KEYS } from '../editFlow.js';
import { addProjectMedia, listTemplatesApi, mediaFileUrl, uploadMedia } from '../api.js';
import { VSL_THEMES } from '../../../shared/vslPlan.js';

const STEPS = [
  { id: 'format', label: 'Formato' },
  { id: 'upload', label: 'Vídeo' },
  { id: 'ai', label: 'Edição com IA' },
];

let _styleFontsP = null;
function loadStyleFonts() {
  if (!_styleFontsP && typeof FontFace !== 'undefined') {
    _styleFontsP = Promise.all(EXPLAINER_FONT_FILES.map(([fam, f]) =>
      new FontFace(fam, `url(/api/fonts/${f})`).load().then((ff) => document.fonts.add(ff)).catch(() => null)
    ));
  }
  return _styleFontsP || Promise.resolve();
}

// Quadro da miniatura: depois que todas as palavras do exemplo entraram (a última em ~1 s).
const PREVIEW_T = 2.2;
const _thumbCache = new Map();
/** Miniatura do estilo Motion Design: disco crescendo (a próxima cena), texto em foco no centro. */
function drawDesignThumb(ctx, W, H) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#2b2633');
  g.addColorStop(1, '#141118');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath(); ctx.ellipse(W / 2, H * 0.4, W * 0.2, H * 0.12, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillRect(W * 0.22, H * 0.52, W * 0.56, H * 0.5);
  ctx.fillStyle = '#0D0B14';
  ctx.beginPath(); ctx.arc(W * 0.5, H * 0.5, W * 0.34, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(185,166,255,0.6)';
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.arc(W * 0.5, H * 0.5, W * 0.4, 0, Math.PI * 2); ctx.stroke();
  ctx.textAlign = 'center';
  ctx.font = '700 11px Poppins, sans-serif';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText('Cada cena vira', W / 2, H * 0.74);
  ctx.fillStyle = '#B9A6FF';
  ctx.fillText('a próxima.', W / 2, H * 0.74 + 13);
}
/** Miniatura do Corte de podcast: pessoa no microfone, legenda com palavra vermelha e seta. */
function drawPodcastThumb(ctx, W, H) {
  const g = ctx.createRadialGradient(W * 0.5, H * 0.32, 4, W * 0.5, H * 0.4, H * 0.7);
  g.addColorStop(0, '#3b1d22'); g.addColorStop(1, '#0a0a0c');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#5a4844';
  ctx.beginPath(); ctx.ellipse(W * 0.46, H * 0.3, W * 0.15, H * 0.1, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(W * 0.46, H * 0.68, W * 0.36, H * 0.24, 0, Math.PI, 0); ctx.fill();
  ctx.fillStyle = '#1c1c1f';
  ctx.fillRect(W * 0.7, H * 0.36, W * 0.1, H * 0.16);
  ctx.textAlign = 'center';
  ctx.font = 'italic 600 10px "Playfair Display", serif';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText('não é sobre', W / 2, H * 0.64);
  ctx.font = '900 15px Poppins, sans-serif';
  ctx.fillStyle = '#E5262A';
  ctx.fillText('QUALIDADE', W / 2, H * 0.64 + 16);
  ctx.font = '900 22px Poppins, sans-serif';
  ctx.fillStyle = '#2ED47A';
  ctx.fillText('↑', W * 0.82, H * 0.2);
}
/** Miniatura do estilo Criador: pessoa no escuro, palavra limão com brilho, risco e anel. */
function drawCreatorThumb(ctx, W, H) {
  const g = ctx.createRadialGradient(W * 0.5, H * 0.35, 4, W * 0.5, H * 0.4, H * 0.7);
  g.addColorStop(0, '#3a3130'); g.addColorStop(1, '#0b0a0c');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#5a4a44';
  ctx.beginPath(); ctx.ellipse(W * 0.5, H * 0.34, W * 0.15, H * 0.1, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(W * 0.5, H * 0.72, W * 0.36, H * 0.26, 0, Math.PI, 0); ctx.fill();
  ctx.strokeStyle = '#F6E7C1'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(W * 0.5, H * 0.34, W * 0.26, 0, Math.PI * 2); ctx.stroke();
  ctx.font = '700 8px Inter, sans-serif'; ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
  ctx.fillText('seu', W * 0.32, H * 0.58);
  ctx.font = '900 19px Inter, sans-serif'; ctx.shadowColor = '#C6FF1A'; ctx.shadowBlur = 8; ctx.fillStyle = '#D8FF3C';
  ctx.fillText('Conteúdo', W * 0.5, H * 0.66);
  ctx.shadowBlur = 0; ctx.strokeStyle = '#FF2B3A'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(W * 0.12, H * 0.655); ctx.lineTo(W * 0.88, H * 0.625); ctx.stroke();
  ctx.font = '700 8px Inter, sans-serif'; ctx.fillStyle = '#fff'; ctx.fillText('está falhando', W * 0.62, H * 0.71);
}

/** Trilha sonora original gerada para o vídeo (sobe antes das cenas e bate na entrada). */
function SoundtrackPick({ options, set }) {
  const cur = SOUNDTRACK_STYLES[options.soundtrack] || /^livre:/.test(options.soundtrack || '') ? options.soundtrack : '';
  const chipS = (on) => ({ padding: '6px 10px', borderRadius: 10, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5, fontWeight: 650, border: `1px solid ${on ? C.orange : C.border}`, background: on ? 'rgba(255,107,53,0.12)' : 'transparent', color: C.text });
  return (
    <div data-soundtrack-pick style={{ display: 'grid', gap: 6 }}>
      <div style={{ fontSize: 11, color: C.faint, fontWeight: 700, letterSpacing: 0.8 }}>GERADA PELO APP</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {Object.entries(SOUNDTRACK_STYLES).map(([id, st]) => (
          <button key={id} type="button" data-soundtrack-style={id} aria-pressed={cur === id} onClick={() => set({ soundtrack: id })} style={chipS(cur === id)}>{st.label}</button>
        ))}
      </div>
      <div style={{ fontSize: 10.5, color: C.faint, lineHeight: 1.4 }}>Gerada: música original criada para o seu vídeo (sem direitos autorais), que sobe antes de cada cena e bate na entrada.</div>
      <div style={{ fontSize: 11, color: C.faint, fontWeight: 700, letterSpacing: 0.8, marginTop: 4 }}>OU UMA MÚSICA DO ACERVO LIVRE</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {Object.entries(MUSIC_MOODS).map(([id, m]) => (
          <button key={id} type="button" data-soundtrack-style={`livre:${id}`} aria-pressed={cur === `livre:${id}`} onClick={() => set({ soundtrack: `livre:${id}` })} style={chipS(cur === `livre:${id}`)}>{m.label}</button>
        ))}
      </div>
      <div style={{ fontSize: 10.5, color: C.faint, lineHeight: 1.4 }}>Acervo livre: música de verdade (Openverse/Jamendo) com licença para uso comercial, escolhida pelo clima; o crédito sai no resultado para você pôr na descrição. Em todas, a música abaixa sozinha quando você fala.</div>
    </div>
  );
}

const pickChip = (on) => ({ padding: '6px 10px', borderRadius: 10, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5, fontWeight: 650, border: `1px solid ${on ? C.orange : C.border}`, background: on ? 'rgba(255,107,53,0.12)' : 'transparent', color: on ? C.text : C.muted });
/** Efeitos sonoros: os do app ou gravações reais (Openverse, encaixadas no pico). */
function SfxSourcePick({ options, set }) {
  const real = options.sfxReal === true;
  return (
    <div data-sfx-source style={{ padding: '10px 14px', borderRadius: 12, border: `1px solid ${C.border}`, background: 'rgba(255,255,255,0.03)', display: 'grid', gap: 6 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        <button type="button" data-sfx-real="off" onClick={() => set({ sfxReal: false })} style={pickChip(!real)}>Sons do app</button>
        <button type="button" data-sfx-real="on" onClick={() => set({ sfxReal: true })} style={pickChip(real)}>Gravações reais</button>
      </div>
      <div style={{ fontSize: 10.5, color: C.faint, lineHeight: 1.4 }}>{real ? 'Busca gravações livres no Openverse, encaixa o pico de cada uma no instante do efeito e descarta o que não soa certo (o que não achar fica com o som do app — ou com o Earshot, se ele estiver instalado no computador).' : 'Sons criados pelo app, sempre iguais e sem internet.'}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        <button type="button" data-sfx-scene-cuts onClick={() => set({ sfxSceneCuts: options.sfxSceneCuts !== true })} style={pickChip(options.sfxSceneCuts === true)}>Som nos cortes de cena</button>
        <button type="button" data-sfx-voice-safe onClick={() => set({ sfxVoiceSafe: options.sfxVoiceSafe === false })} style={pickChip(options.sfxVoiceSafe !== false)}>Abaixar quando falam</button>
      </div>
      <div style={{ fontSize: 10.5, color: C.faint, lineHeight: 1.4 }}>Cada efeito cai no quadro exato da ação. A voz, os diálogos e a música originais nunca mudam: os efeitos é que abaixam quando alguém fala. Junto do vídeo sai um WAV só com os efeitos e o relatório de sincronia e licenças.</div>
    </div>
  );
}
/** Força da estabilização. */
function StabilizePick({ options, set }) {
  const cur = options.stabilize || 'medio';
  return (
    <div data-stabilize-pick style={{ padding: '10px 14px', borderRadius: 12, border: `1px solid ${C.border}`, background: 'rgba(255,255,255,0.03)', display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
      {[['suave', 'Suave'], ['medio', 'Médio'], ['forte', 'Forte']].map(([id, label]) => (
        <button key={id} type="button" data-stabilize={id} onClick={() => set({ stabilize: id })} style={pickChip(cur === id)}>{label}</button>
      ))}
      <span style={{ fontSize: 10.5, color: C.faint }}>Forte segura mais e corta mais as bordas.</span>
    </div>
  );
}

/** Corte de podcast: os 8 estilos tirados das referências (legenda, câmera, gráficos e som). */
function PodcastStylePick({ options, set }) {
  const cur = PODCAST_STYLES[options.podcastStyle] ? options.podcastStyle : 'dinamico';
  const choose = (id) => {
    const st = PODCAST_STYLES[id];
    // a legenda e a trilha do estilo entram já (a prévia mostra); dá para trocar depois
    set({ podcastStyle: id, captionTemplate: st.caption.captionTemplate, captionColor: st.caption.captionColor || 'white',
      captionFont: st.caption.captionFont || 'auto', captionPosition: st.caption.captionPosition || 'auto', soundtrack: st.soundtrack || '',
      captionScale: st.caption.captionScale || 1, captionLines: st.caption.captionLines || 2, captionMaxChars: st.caption.captionMaxChars || 0 });
  };
  return (
    <div data-podcast-pick style={{ display: 'grid', gap: 8 }}>
      <div style={{ fontSize: 11, color: C.faint, fontWeight: 700, letterSpacing: 0.8 }}>ESTILO DO CORTE DE PODCAST</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {Object.entries(PODCAST_STYLES).map(([id, st]) => (
          <button key={id} type="button" data-podcast-style={id} onClick={() => choose(id)} title={st.hint} style={pickChip(cur === id)}>{st.label}</button>
        ))}
      </div>
      <div style={{ fontSize: 11, color: C.faint, lineHeight: 1.4 }}>{PODCAST_STYLES[cur].hint}</div>
      {PODCAST_STYLES[cur].hook && <PodcastPeople hook={options.podcastHook || ''} onHook={(v) => set({ podcastHook: v })} names={options.podcastNames} onNames={(v) => set({ podcastNames: v })} />}
      <input data-podcast-cta value={options.podcastCta || ''} maxLength={60} onChange={(e) => set({ podcastCta: e.target.value })}
        placeholder="Chamada na tela final (opcional): ex. Siga para mais cortes"
        style={{ width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: 9, border: `1px solid ${C.border}`, background: 'rgba(255,255,255,0.04)', color: C.text, fontFamily: 'inherit', fontSize: 12.5 }} />
    </div>
  );
}

function MotionStyleThumb({ style, selected, onClick, label }) {
  const ref = React.useRef(null);
  const [ready, setReady] = React.useState(false);
  React.useEffect(() => { loadStyleFonts().then(() => setReady(true)); }, []);
  React.useEffect(() => {
    const c = ref.current;
    if (!c || !ready) return;
    const key = style;
    if (_thumbCache.has(key)) {
      const ctx = c.getContext('2d');
      ctx.putImageData(_thumbCache.get(key), 0, 0);
      return;
    }
    const W = 108;
    const H = 192;
    c.width = W;
    c.height = H;
    if (style === 'criador' || style === 'design' || style === 'podcast') {
      const ctx = c.getContext('2d');
      if (style === 'design') drawDesignThumb(ctx, W, H); else if (style === 'podcast') drawPodcastThumb(ctx, W, H); else drawCreatorThumb(ctx, W, H);
      _thumbCache.set(key, ctx.getImageData(0, 0, W, H));
      return;
    }
    const scene = previewScene(style);
    if (!scene) return;
    const ctx = c.getContext('2d');
    try {
      drawExplainer(ctx, scene, PREVIEW_T, { W, H, image: () => null });
      _thumbCache.set(key, ctx.getImageData(0, 0, W, H));
    } catch { /* fallback: leave canvas empty */ }
  }, [style, ready]);
  return (
    <button type="button" onClick={onClick} style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5, padding: 0, background: 'none',
      border: 'none', cursor: 'pointer', width: 90, flexShrink: 0,
    }}>
      <div style={{
        width: 84, height: 150, borderRadius: 10, overflow: 'hidden', position: 'relative',
        border: `2px solid ${selected ? '#FF6B35' : 'rgba(255,255,255,0.08)'}`,
        boxShadow: selected ? '0 0 12px rgba(255,107,53,0.3)' : 'none',
        transition: 'border-color 0.15s, box-shadow 0.15s',
      }}>
        <canvas ref={ref} width={108} height={192}
          style={{ width: '100%', height: '100%', display: 'block', background: '#111' }} />
      </div>
      <span style={{
        fontSize: 10, fontWeight: selected ? 700 : 500, textAlign: 'center',
        color: selected ? C.text : C.muted, lineHeight: 1.2, maxWidth: 88,
        whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
      }}>{label}</span>
    </button>
  );
}

const HIGHLIGHT = ['premium', 'reel', 'vsl', 'keyword', 'duo', 'karaoke', 'marker'];

// Agrupa as melhorias por assunto, para o cliente achar sem ler a lista inteira.
const TASK_GROUPS = [
  ['Cortes e fala', ['cut', 'clean', 'short', 'moments']],
  ['Legendas', ['captions', 'highlight']],
  ['Imagem', ['reframe', 'stabilize', 'color', 'zoom', 'broll', 'bible']],
  ['Som e trilha', ['audio', 'music', 'sfx']],
  ['Motion e destaques', ['premiumAll', 'kinetic', 'textBehind', 'vsl']],
  ['Depois de criar', ['review']],
];
// O "recomendado" liga só o essencial: corta o tempo morto, limpa a fala, legenda e corrige a cor.
const RECOMMENDED = ['cut', 'clean', 'captions', 'reframe', 'color'];

/**
 * O que a IA faz, em linguagem simples. Cada item lê/escreve as opções do vídeo (e o
 * modo: automático, timeline ou cortes). `off` = não se aplica agora (com o motivo).
 */
function aiTasks({ options, mode, caps }) {
  const isClips = mode === 'clips';
  const brollOk = caps.openverseReady || caps.brollReady || caps.googleImagesReady;
  const notClips = isClips ? 'não vale para cortes' : null;
  return [
    { id: 'cut', icon: 'scissors', title: 'Remover pausas e silêncios', desc: 'Deixa o vídeo mais dinâmico, sem tempo parado', on: options.cutSilence !== false, set: (v) => ({ cutSilence: v }), off: notClips },
    { id: 'clean', icon: 'mic', title: 'Limpar a fala', desc: 'Tira “é…”, gaguejos, frases refeitas e tosse', on: options.autoClean !== false, set: (v) => ({ autoClean: v, cutCoughs: v }), off: notClips },
    { id: 'captions', icon: 'captions', title: 'Gerar legendas', desc: 'Legendas automáticas e dinâmicas', on: options.captions !== false, set: (v) => ({ captions: v }) },
    {
      id: 'highlight', icon: 'sparkles', title: 'Destacar palavras importantes', desc: 'Realça o que realmente importa (estilo Premium)',
      on: options.captions !== false && HIGHLIGHT.includes(options.captionTemplate),
      set: (v) => (v ? presetPatch('premium') : presetPatch('classico')),
      off: options.captions === false ? 'ligue as legendas' : null,
    },
    {
      id: 'reframe', icon: 'crop', title: 'Corrigir enquadramento', desc: 'Mantém o rosto no centro no novo formato',
      on: (options.reframeMode || 'auto') === 'auto',
      set: (v) => ({ reframeMode: v ? 'auto' : 'fit' }),
      off: !isClips && (options.aspect || 'original') === 'original' ? 'formato original' : null,
    },
    { id: 'audio', icon: 'volume', title: 'Melhorar áudio', desc: 'Remove ruído e deixa a voz clara e profissional', on: options.voiceEnhance === true, set: (v) => ({ voiceEnhance: v, ...(v && !options.voiceNoise ? { voiceNoise: 'medio' } : null) }), off: notClips },
    { id: 'color', icon: 'palette', title: 'Corrigir luz e cor', desc: 'Acerta a cor e clareia vídeo escuro', on: (options.colorLook || 'auto') !== 'none', set: (v) => ({ colorLook: v ? 'auto' : 'none' }) },
    { id: 'zoom', icon: 'zap', title: 'Zoom nos momentos-chave', desc: 'Aproxima nas frases mais fortes', on: options.videoMotion === 'dynamic', set: (v) => ({ videoMotion: v ? 'dynamic' : 'none' }), off: notClips },
    { id: 'broll', icon: 'image', title: 'Imagens de apoio (B-roll)', desc: options.brollMedia?.length ? `Seus ${options.brollMedia.length} ${options.brollMedia.length === 1 ? 'arquivo de apoio' : 'arquivos de apoio'}, cada cena na hora certa da fala` : 'Ilustra o que você fala com imagens e vídeos', on: options.broll === true, set: (v) => ({ broll: v }), off: notClips || (!brollOk ? 'indisponível no servidor' : null) },
    // cenas do YouTube (licença livre) das passagens e sentimentos citados, em cima, com a pessoa embaixo
    {
      id: 'bible', icon: 'film', title: 'Cenas de Jesus e da Bíblia', desc: 'Reconhece a história que você conta e mostra cada momento dela com imagem real, na ordem, em cima de você. Para usar os SEUS vídeos, envie no passo anterior',
      on: !options.brollMedia?.length && options.broll === true && options.niche === 'faith' && options.imageSource === 'youtube',
      set: (v) => (v ? { broll: true, niche: 'faith', imageSource: 'youtube', brollLayout: 'top', brollMax: 8 } : { broll: false, niche: 'auto', imageSource: 'mix', brollLayout: 'fullscreen', brollMax: 6 }),
      off: notClips || (options.brollMedia?.length ? 'você enviou os seus vídeos de apoio' : null),
    },
    // um clique: o vídeo pronto já sai com o motion premium que mistura TODAS as referências
    // (cada trecho da fala ganha o estilo que combina com ele — shared/motionStyles.js mixStyleFor)
    { id: 'premiumAll', icon: 'star', title: 'Estilo premium no vídeo pronto', desc: 'Motion com todas as referências: cada trecho ganha o visual que combina com a fala (holofote, número com foto, neon, colagem, editorial…), com sons', on: options.kinetic === true && options.kineticTheme === 'premium-total', set: (v) => (v ? { kinetic: true, kineticTheme: 'premium-total', vsl: false } : { kinetic: false }), off: notClips },
    { id: 'kinetic', icon: 'sparkles', title: 'Motion tipográfico', desc: 'Frases animadas palavra por palavra, com sons', on: options.kinetic === true, set: (v) => ({ kinetic: v, ...(v ? { vsl: false } : {}) }), off: notClips },
    { id: 'textBehind', icon: 'user', title: 'Texto atrás da pessoa', desc: 'Palavra-chave gigante atrás de você (recorte com IA)', on: options.textBehind === true, set: (v) => ({ textBehind: v }), off: notClips },
    {
      id: 'vsl', icon: 'film', title: 'Reel VSL (interface animada)',
      desc: 'Tela cheia com zoom ↔ tela dividida com painel de vidro, letreiros nas frases fortes e som enxuto (vertical 9:16)',
      on: options.vsl === true,
      set: (v) => ({ vsl: v, ...(v ? { aspect: '9:16', kinetic: false } : {}) }),
      off: notClips || (mode === 'editor' ? 'por enquanto só no automático' : null),
    },
    { id: 'sfx', icon: 'volume', title: 'Efeitos sonoros', desc: 'Teclas na legenda e whoosh nas transições e zooms', on: options.soundEffects === true, set: (v) => ({ soundEffects: v, ...(v ? {} : { sfxReal: false }) }), off: notClips },
    {
      id: 'music', icon: 'volume', title: 'Trilha sonora',
      desc: options.kinetic === true || options.vsl === true ? 'Música por baixo da fala que bate nas cenas do motion (abaixa sozinha quando você fala)' : 'Música por baixo da fala (abaixa sozinha quando você fala)',
      on: Boolean(options.soundtrack), set: (v) => ({ soundtrack: v ? options.soundtrack || 'pulso' : '' }), off: notClips,
    },
    { id: 'stabilize', icon: 'crop', title: 'Estabilizar a imagem', desc: 'Tira a tremida da câmera na mão (corta um pouco as bordas)', on: Boolean(options.stabilize), set: (v) => ({ stabilize: v ? options.stabilize || 'medio' : '' }), off: notClips },
    { id: 'short', icon: 'zap', title: 'Transformar em um vídeo curto', desc: 'A IA monta UM vídeo com o essencial: gancho, ideia principal e conclusão', on: Number(options.shortTarget) > 0, set: (v) => ({ shortTarget: v ? 60 : 0 }), off: notClips },
    { id: 'moments', icon: 'film', title: 'Detectar melhores momentos', desc: 'Gera vários cortes curtos com os trechos mais fortes', on: isClips, mode: (v) => (v ? 'clips' : 'auto') },
    { id: 'review', icon: 'edit', title: 'Revisar na timeline antes', desc: 'Abre o editor para você ajustar antes de finalizar', on: mode === 'editor', mode: (v) => (v ? 'editor' : 'auto'), off: isClips ? 'não vale para cortes' : null },
  ];
}

function Check({ on, disabled }) {
  return (
    <span style={{
      width: 22, height: 22, borderRadius: 7, flexShrink: 0, display: 'grid', placeItems: 'center',
      background: on && !disabled ? GRAD : 'transparent', border: on && !disabled ? 'none' : `1.5px solid ${C.borderStrong}`,
      boxShadow: on && !disabled ? '0 4px 12px -4px rgba(255,107,53,0.7)' : 'none', transition: 'all .15s',
    }}>
      {on && !disabled && <Icon name="check" size={14} strokeWidth={3} color="#fff" />}
    </span>
  );
}

/** Cabeçalho com o passo atual e a barra de progresso. */
function StepHeader({ step }) {
  return (
    <div style={{ marginBottom: 26 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
        {STEPS.map((s, i) => (
          <React.Fragment key={s.id}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: i <= step ? C.text : C.faint, fontSize: 13, fontWeight: 600 }}>
              <span style={{ width: 24, height: 24, borderRadius: '50%', display: 'grid', placeItems: 'center', fontSize: 12, fontWeight: 800, background: i < step ? C.green : i === step ? GRAD : 'rgba(255,255,255,0.06)', color: i <= step ? '#fff' : C.faint }}>
                {i < step ? <Icon name="check" size={13} strokeWidth={3} /> : i + 1}
              </span>
              <span className="rf-step-label">{s.label}</span>
            </div>
            {i < STEPS.length - 1 && <div style={{ flex: 1, height: 1, background: i < step ? C.green : C.border, minWidth: 16 }} />}
          </React.Fragment>
        ))}
        <span style={{ marginLeft: 8, fontSize: 12, color: C.faint, whiteSpace: 'nowrap' }}>{step + 1} de {STEPS.length}</span>
      </div>
      <div style={{ height: 3, borderRadius: 3, background: 'rgba(255,255,255,0.06)', overflow: 'hidden' }}>
        <div style={{ width: `${((step + 1) / STEPS.length) * 100}%`, height: '100%', background: GRAD, transition: 'width .3s ease' }} />
      </div>
    </div>
  );
}

const h2 = { fontSize: 'clamp(24px, 3.4vw, 32px)', fontWeight: 800, fontFamily: FONT_DISPLAY, letterSpacing: -0.8, margin: '0 0 6px' };
const lead = { color: C.muted, fontSize: 15, margin: '0 0 22px', lineHeight: 1.55 };

function NavButtons({ onBack, onNext, nextLabel = 'Próximo', nextDisabled, nextIcon = 'arrowRight', big }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 26 }}>
      {onBack ? (
        <button onClick={onBack} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, background: 'none', border: 'none', color: C.muted, fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', padding: '10px 4px' }}>
          <Icon name="arrowLeft" size={16} strokeWidth={2} /> Voltar
        </button>
      ) : <span />}
      <button
        onClick={onNext}
        disabled={nextDisabled}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 9, border: 'none', borderRadius: 13, fontFamily: 'inherit', fontWeight: 700,
          padding: big ? '16px 30px' : '13px 24px', fontSize: big ? 16 : 14.5,
          background: nextDisabled ? 'rgba(255,255,255,0.08)' : GRAD, color: nextDisabled ? C.faint : '#fff',
          cursor: nextDisabled ? 'not-allowed' : 'pointer', boxShadow: nextDisabled ? 'none' : '0 12px 28px -10px rgba(255,107,53,0.65)',
        }}
      >
        {nextLabel} <Icon name={nextIcon} size={17} strokeWidth={2.2} />
      </button>
    </div>
  );
}

/**
 * Criar vídeo em 3 passos (como um onboarding): 1) o que você quer criar (formato),
 * 2) envie o vídeo, 3) o que a IA deve fazer — com prévia ao vivo e ajustes avançados.
 */
export default function CreateWizard({
  catalog, options, onOptions, mode, onMode, file, onFile, videoUrl,
  formatId, onFormat, onStart, onExample, loadingExample, recent, onReopen, reopening, reopenError, renderAdvanced,
}) {
  const [step, setStep] = useState(formatId ? 1 : 0);
  const [advanced, setAdvanced] = useState(false);
  const [styleOpen, setStyleOpen] = useState(true);
  // Modelo salvo (Modelos da conta) aplicado ANTES da edição: o editor abre com ele.
  const [templates, setTemplates] = useState([]);
  const [templateId, setTemplateId] = useState('');
  useEffect(() => { listTemplatesApi().then((t) => setTemplates(t)).catch(() => setTemplates([])); }, []);
  function pickTemplate(id) {
    setTemplateId(id);
    const t = templates.find((x) => x.id === id);
    // legenda e cor do modelo entram nas opções do vídeo: a prévia e o render usam essas opções
    const capPatch = Object.fromEntries(Object.entries(t?.data?.cap || {}).filter(([k]) => k === 'captions' || k.startsWith('caption')));
    const lookPatch = {
      ...(t?.data?.colorLook !== undefined ? { colorLook: t.data.colorLook } : null),
      ...(t?.data?.colorAdj ? { colorAdjust: t.data.colorAdj } : null),
    };
    if (t?.data) set({ ...capPatch, ...lookPatch });
    try {
      if (t?.data) sessionStorage.setItem('rf_carry_style', JSON.stringify(t.data));
      else sessionStorage.removeItem('rf_carry_style');
    } catch { /* sem armazenamento: começa do padrão */ }
  }
  // Marca (cliente) deste vídeo: a ativa do Brand Kit, outra, ou nenhuma.
  const [brands] = useState(() => listBrands().filter((b) => b.name || b.logo || b.preset));
  const [brandSel, setBrandSel] = useState(() => (options.brandOff ? '' : activeBrandId()));
  function chooseBrand(id) {
    setBrandSel(id);
    // tira os ajustes de legenda da marca anterior (volta ao padrão) e aplica os da nova
    const base = Object.fromEntries(Object.entries(catalog?.defaults || {}).filter(([k]) => k.startsWith('caption')));
    if (!id) return set({ ...base, captionPreset: undefined, brandOff: true });
    setActiveBrand(id);
    set({ ...base, captionPreset: undefined, ...brandOptions({ ...loadBrand(id), enabled: true }), brandOff: false });
  }
  // Estilo do "Meu fluxo" deste vídeo (corte, animação, câmera, som): o ativo, outro ou nenhum.
  const [flows] = useState(readyProfiles);
  const [flowSel, setFlowSel] = useState(() => (flows.some((p) => p.id === activeProfileId()) ? activeProfileId() : ''));
  function chooseFlow(id) {
    setFlowSel(id);
    setActiveProfile(id);
    // volta as chaves do estilo anterior ao padrão do app e aplica as do novo
    const base = Object.fromEntries(FLOW_OPTION_KEYS.map((k) => [k, catalog?.defaults?.[k]]).filter(([, v]) => v !== undefined));
    const off = { editNotes: false, kinetic: false, transition: catalog?.defaults?.transition ?? 'none' };
    set({ ...base, ...off, ...(id ? flowOptions(flows.find((p) => p.id === id)) : {}) });
  }
  const caps = catalog?.capabilities || {};
  // Shorts, longo → curto e Podcast/Cortes: o mais comum é partir de um vídeo do YouTube
  const fromLinkFirst = ['shorts', 'cortes', 'resumo'].includes(formatId);
  const set = (patch) => onOptions({ ...options, ...patch });

  function pickFormat(f) {
    onFormat(f.id);
    if (f.clips) {
      onMode('clips');
      set({ clipAspect: f.aspect === 'original' ? 'original' : f.aspect, shortTarget: 0 });
    } else {
      if (mode === 'clips') onMode('auto');
      // longo → curto: um vídeo só com o essencial (60 s por padrão)
      set({ aspect: f.aspect, shortTarget: f.short ? Number(options.shortTarget) || 60 : 0 });
    }
    setStep(1);
  }

  const tasks = aiTasks({ options, mode, caps });
  // Zoom e enquadramento (antes do editor): automático no rosto, ou o ponto que eu escolher.
  const framingManual = Number.isFinite(Number(options.personFocusX));
  const zoomVal = Math.min(2.5, Math.max(1, Number(options.personZoom) || 1));
  const setZoom = (z) => set({ personZoom: +Math.min(2.5, Math.max(1, z)).toFixed(2) });
  const toggle = (t) => {
    if (t.off) return;
    if (t.mode) onMode(t.mode(!t.on));
    else set(t.set(!t.on));
  };
  const activeCount = tasks.filter((t) => t.on && !t.off).length;
  const selectableCount = tasks.filter((t) => !t.off).length;
  const styleName = CAPTION_PRESETS.find((p) => p.id === currentPreset(options))?.label || 'Personalizado';
  // Liga o recomendado e desliga o resto (exceto os de modo, que o cliente escolhe à parte).
  function applyRecommended() {
    let patch = {};
    for (const t of tasks) {
      // com vídeos de apoio enviados, o B-roll fica como a pessoa pediu
      if (!t.set || t.off || t.id === 'highlight' || (options.brollMedia?.length && ['broll', 'bible'].includes(t.id))) continue;
      patch = { ...patch, ...t.set(RECOMMENDED.includes(t.id)) };
    }
    set(patch);
  }
  // Podcast / Cortes: só os modelos de edição e os ajustes dos cortes (as outras melhorias são do modelo)
  const clipsMode = mode === 'clips';
  const clipSimple = clipsMode && clipModelOf(options) === 'simples';
  const previewAspect = mode === 'clips' ? options.clipAspect || '9:16' : options.aspect || 'original';
  const ctaLabel = mode === 'clips' ? 'Gerar meus cortes' : mode === 'editor' ? 'Abrir no editor' : 'Criar meu vídeo';

  return (
    <div className="rf-wizard" style={{ ...glass({ padding: 'clamp(18px, 3vw, 30px)' }) }}>
      <StepHeader step={step} />

      {step === 0 && (
        <div className="rf-anim">
          <h2 style={h2}>O que você quer criar?</h2>
          <p style={lead}>Escolha o formato do seu vídeo para uma edição sob medida.</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 12 }}>
            {FORMATS.map((f) => {
              const on = formatId === f.id;
              return (
                <button
                  key={f.id}
                  onClick={() => pickFormat(f)}
                  className="rf-lift"
                  style={{
                    textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', color: C.text, borderRadius: 16, padding: '18px 16px 16px',
                    background: on ? 'linear-gradient(180deg, rgba(255,107,53,0.16), rgba(194,65,12,0.08))' : 'rgba(255,255,255,0.035)',
                    border: `1px solid ${on ? 'transparent' : C.border}`, boxShadow: on ? `0 0 0 1.5px ${C.orange}` : 'none',
                  }}
                >
                  <span style={{ width: 42, height: 42, borderRadius: 12, display: 'grid', placeItems: 'center', background: `${f.tint}1c`, border: `1px solid ${f.tint}40`, color: f.tint, marginBottom: 14 }}>
                    <Icon name={f.icon} size={21} strokeWidth={1.9} />
                  </span>
                  <div style={{ fontWeight: 700, fontSize: 14.5 }}>{f.label}</div>
                  <div style={{ fontSize: 12, color: C.faint, marginTop: 3 }}>{f.sub}</div>
                </button>
              );
            })}
          </div>
          <NavButtons onNext={() => setStep(1)} nextDisabled={!formatId} />
        </div>
      )}

      {step === 1 && (
        <div className="rf-anim">
          <h2 style={h2}>Envie seu vídeo</h2>
          <p style={lead}>
            {fromLinkFirst
              ? 'Cole o link do vídeo do YouTube que você quer cortar — ou envie o arquivo do seu computador ou celular.'
              : 'Arraste o arquivo ou selecione no seu computador ou celular. Qualquer tamanho.'}
          </p>
          {file?.youtubeUrl
            ? <YoutubeCard source={file} onClear={() => onFile(null)} />
            : <Uploader file={file} onFile={onFile} />}
          {!file && <YoutubeLink onFile={onFile} available={caps.youtubeImport !== false} />}
          {file && mode !== 'clips' && <SupportVideos options={options} set={set} />}
          {!file && (
            <div style={{ textAlign: 'center', marginTop: 14 }}>
              <button onClick={onExample} disabled={loadingExample} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: loadingExample ? 'wait' : 'pointer', background: 'transparent', border: `1px solid ${C.border}`, color: C.muted, borderRadius: 20, padding: '8px 16px', fontSize: 13, fontFamily: 'inherit' }}>
                {loadingExample ? <Spinner size={13} color={C.orange} /> : <Icon name="sparkles" size={14} color={C.orangeSoft} />}
                {loadingExample ? 'Carregando exemplo…' : 'Experimentar com um vídeo de exemplo'}
              </button>
            </div>
          )}
          {recent?.length > 0 && (
            <div style={{ marginTop: 24 }}>
              <div style={{ fontSize: 12, color: C.faint, fontWeight: 700, letterSpacing: 0.8, marginBottom: 8 }}>OU CONTINUE UM VÍDEO RECENTE</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8 }}>
                {recent.map((j) => (
                  <button key={j.sourceId} onClick={() => onReopen(j)} disabled={!!reopening} style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', textAlign: 'left', background: 'rgba(255,255,255,0.035)', border: `1px solid ${C.border}`, borderRadius: 12, padding: '10px 13px', color: C.text, fontFamily: 'inherit', fontSize: 14, cursor: reopening ? 'wait' : 'pointer' }}>
                    <span style={{ width: 32, height: 32, borderRadius: 9, background: C.panel2, display: 'grid', placeItems: 'center', color: C.orangeSoft, flexShrink: 0 }}>
                      {reopening === j.sourceId ? <Spinner size={14} color={C.orange} /> : <Icon name="clapper" size={16} strokeWidth={1.8} />}
                    </span>
                    <span style={{ flex: 1, minWidth: 0, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{j.title}</span>
                    <span className="rf-hide-xs" style={{ fontSize: 12, color: C.faint, flexShrink: 0, whiteSpace: 'nowrap' }}>Abrir na timeline</span>
                  </button>
                ))}
              </div>
              {reopenError && <div style={{ color: C.red, fontSize: 12.5, marginTop: 8 }}>{reopenError}</div>}
            </div>
          )}
          <NavButtons onBack={() => setStep(0)} onNext={() => setStep(2)} nextDisabled={!file} />
        </div>
      )}

      {step === 2 && (
        <div className="rf-anim">
          <h2 style={h2}>{clipsMode ? 'Como você quer os cortes?' : 'O que você quer que a IA faça?'}</h2>
          <p style={lead}>{clipsMode ? 'Escolha o modelo: cada corte já sai editado, com câmeras, legenda, título e som.' : 'Escolha as melhorias. Dá para ajustar cada detalhe em “Ajustes avançados”.'}</p>
          {clipsMode && (
            <div className="rf-ai-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.25fr) minmax(0, 1fr)', gap: 26, alignItems: 'start' }}>
              <ClipModelGrid options={options} set={set} />
              <div style={{ display: 'grid', gap: 18 }}>
                <ClipSettings options={options} set={set} />
                {clipSimple && (
                  <>
                    <CaptionPreview options={{ ...options, aspect: previewAspect }} videoUrl={videoUrl} />
                    <CaptionGallery options={options} onApply={(p) => set(p)} compact />
                  </>
                )}
              </div>
            </div>
          )}
          {!clipsMode && templates.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 16, padding: '10px 12px', borderRadius: 12, background: 'rgba(255,255,255,0.04)', border: `1px solid ${C.border}` }}>
              <span style={{ fontSize: 13, color: C.muted }}>Usar um modelo salvo:</span>
              <select value={templateId} onChange={(e) => pickTemplate(e.target.value)} aria-label="Modelo salvo"
                style={{ height: 32, borderRadius: 8, border: `1px solid ${C.border}`, background: '#0E0E14', color: C.text, padding: '0 8px', fontSize: 13, fontFamily: 'inherit', minWidth: 200 }}>
                <option value="">Nenhum (começar do padrão)</option>
                {templates.map((t) => <option key={t.id} value={t.id}>{t.name}{t.isDefault ? ' (padrão)' : ''}</option>)}
              </select>
              <span style={{ fontSize: 12, color: C.faint }}>Legenda, cor, efeitos e marca já entram no vídeo novo.</span>
            </div>
          )}
          {!clipsMode && <div className="rf-ai-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.25fr) minmax(0, 1fr)', gap: 22, alignItems: 'start' }}>
            <div style={{ display: 'grid', gap: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', padding: '10px 12px', borderRadius: 12, background: 'rgba(255,255,255,0.04)', border: `1px solid ${C.border}` }}>
                <span style={{ fontSize: 13, color: C.muted }}><b style={{ color: C.text }}>{activeCount}</b> de {selectableCount} melhorias ativas</span>
                <button type="button" onClick={applyRecommended} style={{ border: `1px solid ${C.border}`, background: 'transparent', color: C.text, borderRadius: 999, padding: '6px 13px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
                  ✨ Usar o recomendado
                </button>
              </div>
              {TASK_GROUPS.map(([groupName, ids]) => {
                const list = tasks.filter((t) => ids.includes(t.id));
                if (!list.length) return null;
                return (
                  <div key={groupName} style={{ display: 'grid', gap: 7 }}>
                    <div style={{ fontSize: 11.5, color: C.faint, fontWeight: 700, letterSpacing: 0.8, textTransform: 'uppercase', padding: '0 2px' }}>{groupName}</div>
                    {list.map((t) => (
                      <React.Fragment key={t.id}>
                      <button
                        onClick={() => toggle(t)}
                        disabled={!!t.off}
                        style={{
                          display: 'flex', alignItems: 'center', gap: 13, width: '100%', textAlign: 'left', fontFamily: 'inherit', color: C.text,
                          padding: '12px 14px', borderRadius: 13, cursor: t.off ? 'not-allowed' : 'pointer', opacity: t.off ? 0.5 : 1,
                          background: t.on && !t.off ? 'rgba(255,107,53,0.07)' : 'rgba(255,255,255,0.03)',
                          border: `1px solid ${t.on && !t.off ? 'rgba(255,107,53,0.32)' : C.border}`, transition: 'all .15s',
                        }}
                      >
                        <span style={{ width: 36, height: 36, borderRadius: 10, display: 'grid', placeItems: 'center', background: 'rgba(255,255,255,0.05)', color: t.on && !t.off ? C.orangeSoft : C.muted, flexShrink: 0 }}>
                          <Icon name={t.icon} size={18} strokeWidth={1.9} />
                        </span>
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <span style={{ display: 'block', fontWeight: 650, fontSize: 14 }}>{t.title}</span>
                          <span style={{ display: 'block', fontSize: 12, color: C.faint, marginTop: 2 }}>{t.off || t.desc}</span>
                        </span>
                        <Check on={t.on} disabled={!!t.off} />
                      </button>
                      {t.id === 'kinetic' && t.on && !t.off && (
                        <div style={{ padding: '12px 14px', borderRadius: 12, border: `1px solid ${C.border}`, background: 'rgba(255,255,255,0.03)', display: 'grid', gap: 10 }}>
                          <div>
                            <div style={{ fontSize: 11, color: C.faint, fontWeight: 700, letterSpacing: 0.8, marginBottom: 8 }}>ESTILO DO MOTION</div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
                              {Object.entries(KINETIC_THEMES).map(([id, label]) => (
                                <MotionStyleThumb key={id} style={id} label={label.split('(')[0].trim()}
                                  selected={(options.kineticTheme || 'estrategia') === id}
                                  onClick={() => set({ kineticTheme: id })} />
                              ))}
                            </div>
                          </div>
                          {options.kineticTheme === 'podcast' && <PodcastStylePick options={options} set={set} />}
                          <div style={{ fontSize: 10.5, color: C.faint, lineHeight: 1.4 }}>O estilo controla cores, fontes e layout do motion. Você pode trocar depois no editor.</div>
                        </div>
                      )}
                      {t.id === 'vsl' && t.on && !t.off && <VslThemes options={options} set={set} />}
                      {t.id === 'vsl' && t.on && !t.off && <VslProofs options={options} set={set} />}
                      {t.id === 'music' && t.on && !t.off && <div style={{ padding: '12px 14px', borderRadius: 12, border: `1px solid ${C.border}`, background: 'rgba(255,255,255,0.03)' }}><SoundtrackPick options={options} set={set} /></div>}
                      {t.id === 'sfx' && t.on && !t.off && <SfxSourcePick options={options} set={set} />}
                      {t.id === 'stabilize' && t.on && !t.off && <StabilizePick options={options} set={set} />}
                      </React.Fragment>
                    ))}
                  </div>
                );
              })}
            </div>
            <div className="rf-ai-side" style={{ position: 'sticky', top: 16, display: 'grid', gap: 14 }}>
              <CaptionPreview options={{ ...options, aspect: previewAspect }} videoUrl={videoUrl}
                onFocus={framingManual && mode !== 'clips' ? (x, y) => set({ personFocusX: x, personFocusY: y }) : null} />
              {options.captions !== false && (
                <div style={{ display: 'grid', gap: 8 }}>
                  <button type="button" onClick={() => setStyleOpen((o) => !o)} aria-expanded={styleOpen}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, width: '100%', border: `1px solid ${C.border}`, background: 'rgba(255,255,255,0.03)', color: C.text, borderRadius: 12, padding: '10px 12px', fontFamily: 'inherit', cursor: 'pointer', textAlign: 'left' }}>
                    <span style={{ fontSize: 12, color: C.faint, fontWeight: 700, letterSpacing: 0.8 }}>ESTILO DA LEGENDA</span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 700 }}>
                      {styleName}
                      <span style={{ fontSize: 12, color: C.orangeSoft, fontWeight: 600 }}>{styleOpen ? 'fechar' : 'trocar'}</span>
                    </span>
                  </button>
                  {styleOpen && <CaptionGallery options={options} onApply={(p) => set(p)} compact />}
                </div>
              )}
            </div>
          </div>}

          {mode !== 'clips' && (
            <div style={{ marginTop: 18, padding: '14px 16px', borderRadius: 14, border: `1px solid ${C.border}`, background: 'rgba(255,255,255,0.03)' }}>
              <div style={{ fontSize: 12, color: C.faint, fontWeight: 700, letterSpacing: 0.8, marginBottom: 4 }}>ENQUADRAMENTO E ZOOM</div>
              <div style={{ fontSize: 12.5, color: C.muted, marginBottom: 10, lineHeight: 1.45 }}>Aproxime e posicione você no quadro — vale para o vídeo inteiro.</div>
              <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
                {[[false, 'Automático (rosto)'], [true, 'Ajustar eu mesmo']].map(([manual, label]) => {
                  const on = framingManual === manual;
                  return (
                    <button key={label} type="button"
                      onClick={() => (manual ? set({ personFocusX: Number.isFinite(Number(options.personFocusX)) ? options.personFocusX : 0.5, personFocusY: Number.isFinite(Number(options.personFocusY)) ? options.personFocusY : 0.4 }) : set({ personFocusX: undefined, personFocusY: undefined }))}
                      style={{ flex: 1, border: on ? `1.5px solid ${C.orange}` : `1px solid ${C.border}`, borderRadius: 10, padding: '9px 10px', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
                        background: on ? 'rgba(255,107,53,0.14)' : 'rgba(255,255,255,0.03)', color: on ? C.orangeSoft || C.orange : C.muted }}>
                      {label}
                    </button>
                  );
                })}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: 13, color: C.muted, width: 40 }}>Zoom</span>
                <button type="button" onClick={() => setZoom(zoomVal - 0.05)} aria-label="Menos zoom" style={{ width: 30, height: 30, borderRadius: 8, border: `1px solid ${C.border}`, background: 'rgba(0,0,0,0.25)', color: C.text, cursor: 'pointer', fontSize: 16 }}>−</button>
                <input type="range" min="1" max="2.5" step="0.05" value={zoomVal} onChange={(e) => setZoom(Number(e.target.value))} style={{ flex: 1 }} aria-label="Zoom" />
                <button type="button" onClick={() => setZoom(zoomVal + 0.05)} aria-label="Mais zoom" style={{ width: 30, height: 30, borderRadius: 8, border: `1px solid ${C.border}`, background: 'rgba(0,0,0,0.25)', color: C.text, cursor: 'pointer', fontSize: 16 }}>+</button>
                <span style={{ fontSize: 13, color: C.text, width: 46, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{zoomVal.toFixed(2)}×</span>
              </div>
              <div style={{ fontSize: 11.5, color: C.faint, marginTop: 8, lineHeight: 1.45 }}>
                {framingManual
                  ? <>Arraste o vídeo na <b>prévia</b> para posicionar o rosto (a linha azul aparece quando fica centralizado).</>
                  : <>Com zoom, a IA aproxima no seu rosto. Para escolher o ponto, use <b>Ajustar eu mesmo</b>.</>}
              </div>
            </div>
          )}

          {brands.length > 0 && (
            <div style={{ marginTop: 18 }}>
              <div style={{ fontSize: 12, color: C.faint, fontWeight: 700, letterSpacing: 0.8, marginBottom: 8 }}>MARCA DESTE VÍDEO</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {[...brands, { id: '', name: 'Sem marca' }].map((x) => {
                  const on = brandSel === x.id;
                  return (
                    <button key={x.id || 'none'} type="button" onClick={() => chooseBrand(x.id)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 7, border: on ? '2px solid #fff' : `1px solid ${C.border}`, borderRadius: 999, padding: '6px 14px 6px 8px', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit',
                        background: on ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.03)', color: on ? C.text : C.muted, fontWeight: on ? 700 : 500 }}>
                      {x.logo ? <img src={x.logo} alt="" style={{ width: 20, height: 20, objectFit: 'contain', borderRadius: 4 }} /> : <span style={{ width: 20, height: 20, borderRadius: 6, display: 'grid', placeItems: 'center', background: 'rgba(255,255,255,0.08)', fontSize: 11, fontWeight: 800 }}>{x.id ? (x.name || '?').slice(0, 1).toUpperCase() : '–'}</span>}
                      {x.name || 'Sem nome'}
                    </button>
                  );
                })}
              </div>
              <div style={{ fontSize: 12, color: C.faint, marginTop: 8 }}>{clipsMode && !clipSimple ? 'O logo da marca entra nos cortes; a legenda é a do modelo.' : 'A legenda, as cores, a fonte e o logo da marca entram neste vídeo.'} Cadastre outras marcas no <b>Brand Kit</b>.</div>
            </div>
          )}

          {!clipsMode && flows.length > 0 && (
            <div style={{ marginTop: 18 }}>
              <div style={{ fontSize: 12, color: C.faint, fontWeight: 700, letterSpacing: 0.8, marginBottom: 8 }}>ESTILO DE EDIÇÃO (MEU FLUXO)</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {[...flows, { id: '', name: 'Sem estilo' }].map((x) => {
                  const on = flowSel === x.id;
                  return (
                    <button key={x.id || 'none'} type="button" onClick={() => chooseFlow(x.id)}
                      style={{ border: on ? '2px solid #fff' : `1px solid ${C.border}`, borderRadius: 999, padding: '7px 14px', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit',
                        background: on ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.03)', color: on ? C.text : C.muted, fontWeight: on ? 700 : 500 }}>
                      {x.name || 'Sem nome'}
                    </button>
                  );
                })}
              </div>
              <div style={{ fontSize: 12, color: C.faint, marginTop: 8 }}>O ritmo do corte, as notas faladas, a animação, a câmera e o som do seu estilo entram neste vídeo. Monte outros em <b>Meu fluxo</b>.</div>
            </div>
          )}

          {mode !== 'clips' && Number(options.shortTarget) > 0 && (
            <div style={{ marginTop: 18 }}>
              <div style={{ fontSize: 12, color: C.faint, fontWeight: 700, letterSpacing: 0.8, marginBottom: 8 }}>DURAÇÃO DO VÍDEO CURTO</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {[30, 45, 60, 90, 120].map((s) => {
                  const on = Number(options.shortTarget) === s;
                  return (
                    <button key={s} type="button" onClick={() => set({ shortTarget: s })}
                      style={{ border: on ? '2px solid #fff' : `1px solid ${C.border}`, borderRadius: 999, padding: '8px 14px', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit',
                        background: on ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.03)', color: on ? C.text : C.muted, fontWeight: on ? 700 : 500 }}>
                      {s < 60 ? `${s} s` : s === 60 ? '1 min' : s === 90 ? '1 min 30' : '2 min'}
                    </button>
                  );
                })}
              </div>
              {catalog?.clipGoals && (
                <>
                  <div style={{ fontSize: 12, color: C.faint, fontWeight: 700, letterSpacing: 0.8, margin: '14px 0 8px' }}>OBJETIVO DO VÍDEO</div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {catalog.clipGoals.map((g) => {
                      const on = (options.clipGoal || 'auto') === g.id;
                      return (
                        <button key={g.id} type="button" onClick={() => set({ clipGoal: g.id })} title={g.label}
                          style={{ border: on ? '2px solid #fff' : `1px solid ${C.border}`, borderRadius: 999, padding: '8px 14px', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit',
                            background: on ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.03)', color: on ? C.text : C.muted, fontWeight: on ? 700 : 500 }}>
                          {g.label.replace(/ \(.*\)$/, '')}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
              <div style={{ fontSize: 12, color: C.faint, marginTop: 8, lineHeight: 1.5 }}>
                A IA lê o vídeo inteiro e monta um único vídeo curto que conta a ideia do começo ao fim — abre com um gancho, pula apresentação, repetições e enrolação, e fecha com a conclusão.
                {mode !== 'editor' && <> Dica: ligue <b>Revisar na timeline antes</b> para ver o que ficou (o resto aparece riscado) e devolver qualquer trecho.</>}
              </div>
            </div>
          )}

          {mode === 'clips' && options.clipWhole !== true && catalog?.clipGoals && (
            <div style={{ marginTop: 18 }}>
              <div style={{ fontSize: 12, color: C.faint, fontWeight: 700, letterSpacing: 0.8, marginBottom: 8 }}>OBJETIVO DOS CORTES</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {catalog.clipGoals.map((g) => {
                  const on = (options.clipGoal || 'auto') === g.id;
                  return (
                    <button key={g.id} type="button" onClick={() => set({ clipGoal: g.id })} title={g.label}
                      style={{ border: on ? '2px solid #fff' : `1px solid ${C.border}`, borderRadius: 999, padding: '8px 14px', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit',
                        background: on ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.03)', color: on ? C.text : C.muted, fontWeight: on ? 700 : 500 }}>
                      {g.label.replace(/ \(.*\)$/, '')}
                    </button>
                  );
                })}
              </div>
              <div style={{ fontSize: 12, color: C.faint, marginTop: 8 }}>{(catalog.clipGoals.find((g) => g.id === (options.clipGoal || 'auto')) || {}).label}. Cada corte vem com nota e o motivo da escolha.</div>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginTop: 14, cursor: 'pointer', fontSize: 13, color: C.text }}>
                <input type="checkbox" checked={options.clipHook !== false} onChange={(e) => set({ clipHook: e.target.checked })} style={{ marginTop: 2 }} />
                <span>
                  <b>Abrir com o gancho</b>
                  <span style={{ display: 'block', fontSize: 12, color: C.faint, marginTop: 2 }}>A frase mais forte do corte aparece nos primeiros segundos e depois vem o trecho inteiro, com o contexto (como nos Shorts que retêm). Só quando a 1ª frase não prende.</span>
                </span>
              </label>
            </div>
          )}

          <button onClick={() => setAdvanced((a) => !a)} style={{ marginTop: 18, display: 'inline-flex', alignItems: 'center', gap: 8, background: 'none', border: `1px solid ${C.border}`, color: C.text, borderRadius: 11, padding: '10px 14px', fontSize: 13.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
            <Icon name="gear" size={16} strokeWidth={1.9} /> Ajustes avançados
            <span style={{ display: 'inline-flex', transform: advanced ? 'rotate(90deg)' : 'none', transition: 'transform .2s' }}><Icon name="chevron" size={14} strokeWidth={2.4} /></span>
          </button>
          {advanced && (
            <div style={{ marginTop: 12, padding: '4px 18px 14px', borderRadius: 14, border: `1px solid ${C.border}`, background: 'rgba(0,0,0,0.18)' }}>
              {renderAdvanced()}
            </div>
          )}

          <CostLine mode={mode === 'clips' ? 'clips' : mode === 'editor' ? 'transcribe' : 'auto'} options={options} style={{ marginTop: 18, marginBottom: 0 }} />
          <NavButtons onBack={() => setStep(1)} onNext={onStart} nextDisabled={!file} nextLabel={ctaLabel} nextIcon={mode === 'editor' ? 'edit' : 'sparkles'} big />
        </div>
      )}

      <style>{`
        .rf-lift{ transition: transform .16s ease, border-color .16s, box-shadow .16s; }
        .rf-lift:hover{ transform: translateY(-3px); border-color: ${C.borderStrong} !important; }
        @media (max-width: 860px){
          .rf-ai-grid{ grid-template-columns: 1fr !important; }
          .rf-ai-side{ position: static !important; order: -1; }
        }
        @media (max-width: 560px){ .rf-step-label{ display: none; } }
      `}</style>
    </div>
  );
}

/** Tema do Reel VSL: cores dos textos, cards e do fundo da tela dividida (premium). */
function VslThemes({ options, set }) {
  const cur = VSL_THEMES[options.vslTheme] ? options.vslTheme : 'roxo';
  return (
    <div data-vsl-themes style={{ margin: '0 0 6px 49px', display: 'grid', gap: 6 }}>
      <div style={{ fontSize: 12.5, fontWeight: 700 }}>Estilo do VSL</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {Object.entries(VSL_THEMES).map(([id, th]) => (
          <button key={id} type="button" data-vsl-theme={id} aria-pressed={cur === id} onClick={() => set({ vslTheme: id })}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '6px 10px 6px 6px', borderRadius: 10, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5, fontWeight: 650,
              border: `1px solid ${cur === id ? th.destaque : C.border}`, background: cur === id ? 'rgba(255,255,255,0.06)' : 'transparent', color: C.text }}>
            <span aria-hidden style={{ width: 30, height: 20, borderRadius: 5, background: th.fundo, border: `1px solid ${th.destaque}`, display: 'grid', placeItems: 'center', fontSize: 10, fontWeight: 900, color: th.apoio, fontFamily: th.accent ? 'Georgia, serif' : 'inherit', fontStyle: th.accent ? 'italic' : 'normal' }}>Aa</span>
            {th.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * Vídeos e fotos de apoio, enviados junto com o vídeo principal: o editor olha cada cena, compara com o
 * que é dito e coloca na hora certa (server/src/pipeline/ownScenes.js).
 */
function SupportVideos({ options, set }) {
  const [busy, setBusy] = useState(null); // { name, k, n, p }
  const [err, setErr] = useState('');
  const [over, setOver] = useState(false);
  const list = Array.isArray(options.brollMedia) ? options.brollMedia : [];
  const live = useRef(list);
  live.current = list;
  const latest = useRef(set); // o envio demora: usa as opções de quando termina
  latest.current = set;
  const put = (next) => {
    live.current = next;
    latest.current(next.length ? { brollMedia: next, broll: true } : { brollMedia: [], broll: false });
  };
  async function add(files) {
    const l = [...files].filter((f) => /^(video|image)\//.test(f.type || '') || /\.(mp4|mov|m4v|webm|mkv|avi|jpe?g|png|webp)$/i.test(f.name)).slice(0, 60 - live.current.length);
    setErr('');
    if (!l.length) { setErr('escolha vídeos ou fotos'); return; }
    let got = [...live.current];
    const bad = [];
    for (let k = 0; k < l.length; k++) {
      try {
        const m = await addProjectMedia(l[k], (p) => setBusy({ name: l[k].name, k: k + 1, n: l.length, p })); // eslint-disable-line no-await-in-loop
        if (m.kind !== 'audio' && !got.some((x) => x.mediaId === m.id)) got = [...got, { mediaId: m.id, name: m.filename || l[k].name, kind: m.kind }];
      } catch (e) { bad.push(`${l[k].name}: ${e.message || 'falhou'}`); }
    }
    setBusy(null);
    if (bad.length) setErr(bad.slice(0, 2).join(' · '));
    if (got.length) put(got);
  }
  const layouts = [['fullscreen', 'Tela cheia'], ['top', 'Em cima, você embaixo'], ['bottom', 'Embaixo, você em cima']];
  return (
    <div data-support-videos onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); add(e.dataTransfer.files); }}
      style={{ marginTop: 16, padding: 16, borderRadius: 14, border: `1px dashed ${over ? C.orange : C.border}`, background: over ? 'rgba(255,107,53,0.08)' : 'rgba(255,255,255,0.025)', display: 'grid', gap: 11 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
        <Icon name="film" size={17} color={C.orangeSoft} />
        <b style={{ fontSize: 14.5 }}>Vídeos de apoio (B-roll)</b>
        <span style={{ fontSize: 12, color: C.faint }}>opcional</span>
      </div>
      <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.5 }}>
        Envie os vídeos e fotos que ilustram a sua fala. O editor olha cada cena, compara com o que você diz e coloca na hora certa, sozinho. Se puder, selecione na ordem da fala: ajuda quando as cenas são parecidas.
      </div>
      {list.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {list.map((m, i) => (
            <span key={m.mediaId} style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12, padding: '4px 6px 4px 5px', borderRadius: 9, border: `1px solid ${C.border}`, background: 'rgba(0,0,0,0.25)', maxWidth: 230 }}>
              {m.kind === 'image' ? <img src={mediaFileUrl(m.mediaId)} alt="" style={{ width: 34, height: 24, objectFit: 'cover', borderRadius: 5 }} /> : <Icon name="play" size={12} color={C.orangeSoft} />}
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{i + 1}. {m.name}</span>
              <button type="button" onClick={() => put(list.filter((x) => x.mediaId !== m.mediaId))} aria-label={`Tirar ${m.name}`} style={{ border: 'none', background: 'transparent', color: C.muted, cursor: 'pointer', fontSize: 15, lineHeight: 1, padding: '2px 4px' }}>×</button>
            </span>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 13, fontWeight: 650, padding: '8px 13px', borderRadius: 10, border: `1px solid ${C.borderStrong}`, cursor: busy ? 'wait' : 'pointer', opacity: busy ? 0.6 : 1 }}>
          <Icon name="plus" size={14} strokeWidth={2.2} /> {list.length ? 'Enviar mais' : 'Escolher vídeos e fotos'}
          <input data-support-file type="file" accept="video/*,image/*" multiple hidden disabled={Boolean(busy)} onChange={(e) => { const f = [...e.target.files]; e.target.value = ''; add(f); }} />
        </label>
        {busy && <span style={{ fontSize: 12.5, color: C.muted, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 320 }}>Enviando {busy.k} de {busy.n}: {busy.name} ({Math.round((busy.p || 0) * 100)}%)</span>}
      </div>
      {list.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 12.5, color: C.muted }}>
          Aparecem:
          {layouts.map(([id, label]) => {
            const on = (options.brollLayout || 'fullscreen') === id;
            return <button key={id} type="button" aria-pressed={on} onClick={() => set({ brollLayout: id })} style={{ fontSize: 12.5, fontWeight: 650, padding: '6px 11px', borderRadius: 9, cursor: 'pointer', fontFamily: 'inherit', color: on ? C.text : C.muted, border: `1px solid ${on ? C.orange : C.border}`, background: on ? 'rgba(255,107,53,0.12)' : 'transparent' }}>{label}</button>;
          })}
        </div>
      )}
      {err && <div style={{ color: C.red, fontSize: 12.5 }}>{err}</div>}
    </div>
  );
}

/** Prints de prova do VSL (perfil, resultados, depoimentos): sobem para a biblioteca de mídias
 *  e entram no painel de cima da tela dividida, primeiro onde a pessoa cita números. */
function VslProofs({ options, set }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const list = Array.isArray(options.vslProofs) ? options.vslProofs.filter((p) => p && p.mediaId) : [];
  async function add(files) {
    setErr('');
    setBusy(true);
    try {
      const out = [...list];
      for (const f of [...files]) {
        if (out.length >= 8) break;
        if (!String(f.type || '').startsWith('image/')) continue;
        const r = await uploadMedia(f);
        out.push({ mediaId: r.id, name: r.filename || f.name });
      }
      set({ vslProofs: out });
    } catch (e) {
      setErr(e.message || 'não deu para enviar a imagem');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div style={{ margin: '0 0 4px 49px', padding: '10px 12px', borderRadius: 12, border: `1px dashed ${C.border}`, background: 'rgba(255,255,255,0.02)', display: 'grid', gap: 8 }}>
      <div style={{ fontSize: 12.5, fontWeight: 700 }}>Prints de prova (opcional)</div>
      <div style={{ fontSize: 12, color: C.faint, lineHeight: 1.45 }}>Perfil, resultados, depoimentos… Entram em cima, na tela dividida, quando você cita números (até 8).</div>
      {list.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {list.map((p, i) => (
            <span key={p.mediaId} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, padding: '4px 6px 4px 10px', borderRadius: 20, border: `1px solid ${C.border}`, maxWidth: 220 }}>
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{i + 1}. {p.name || 'print'}</span>
              <button type="button" onClick={() => set({ vslProofs: list.filter((_, j) => j !== i) })} aria-label={`Tirar o print ${i + 1}`}
                style={{ border: 'none', background: 'transparent', color: C.muted, cursor: 'pointer', fontSize: 14, lineHeight: 1, padding: '0 2px' }}>×</button>
            </span>
          ))}
        </div>
      )}
      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, width: 'fit-content', fontSize: 13, fontWeight: 650, padding: '7px 12px', borderRadius: 10, border: `1px solid ${C.border}`, cursor: busy || list.length >= 8 ? 'not-allowed' : 'pointer', opacity: busy || list.length >= 8 ? 0.6 : 1 }}>
        <Icon name="image" size={14} strokeWidth={2} /> {busy ? 'Enviando…' : 'Adicionar prints'}
        <input type="file" accept="image/*" multiple hidden disabled={busy || list.length >= 8} onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      </label>
      {err && <div style={{ color: C.red, fontSize: 12 }}>{err}</div>}
    </div>
  );
}
