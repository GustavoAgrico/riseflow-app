import path from 'node:path';
import { brollLimit } from '../../../shared/bibleStories.js';
import { placeOwnMedia } from './ownScenes.js';
import fs from 'node:fs';
import { assembleSequence } from './sequence.js';
import { downloadYoutube } from './youtube.js';
import { sequenceTranscript } from './seqTranscript.js';
import { onlineSfxFile } from './sfxOnline.js';
import { realizeSfxEvents } from './realSfx.js';
import { stabilizeVideo, cleanStabilize } from './clipOps.js';
import { config } from '../config.js';
import { probeSummary, runFfmpeg, sdrVf, x264Fast } from './ffmpeg.js';
import { transcribe } from './transcribe/index.js';
import { analyze } from './analyze.js';
import { silenceRemovalRanges } from './silence.js';
import { applyEditNotes } from './editNotes.js';
import { preciseRemovals, wordGapRanges, dropSlivers } from './cutRefine.js';
import { remapKf } from '../../../shared/layerKeys.js';
import { subtractRanges, keptDuration, remuxByKeepSegments, remapTranscript, snapKeep, remapTime, remapMotionScenes, unmapTime } from './timeline.js';
import { insertBroll, faceCropGeometry, fitBrollWithScenes } from './broll.js';
import { applyTextBehind } from './textBehind.js';
import { applyManualFrame, applyVideoCrop, cleanCrop, cleanCropRanges, hasCrop, applyVideoBlanks, cleanBlanks } from './frame.js';
import { applyUnderlay, hasUnderlay } from './underlay.js';
import { applyUserMedia } from './overlay.js';
import { applyMotion, dynamicZoomWindows } from './motion.js';
import { enhanceVoice, voiceActive, voiceSettings } from './voice.js';
import { applyAudioGain, gainAf } from './gain.js';
import { normalizeLoudness } from './loudness.js';
import { applyAudiogram } from './audiogram.js';
import { cleanAudiogram } from '../../../shared/audiogram.js';
import { markFillers } from './cleanup.js';
import { classifyNarrative } from './narrative.js';
import { cleanupWithLLM } from './cleanupLLM.js';
import { jobAccountToken } from '../account.js';
import { burnCaptions, captionSfxEvents } from './captions.js';
import { translateTranscript } from './translate.js';
import { mergeExtraCaptions } from '../../../shared/extraCaptions.js';
import { captionCues, toSrt, toVtt, toTxt } from '../../../shared/captionExport.js';
import { applySoundEffects, SFX_LIBRARY } from './sfx.js';
import { detectSceneCuts, measureSfxPeaks, measurePreservation } from './sfxReport.js';
import { snapEvents, speechWindows, sceneCutEvents, syncReport, sfxCreditLines } from '../../../shared/sfxSync.js';
import { kineticPlan } from '../../../shared/kinetic.js';
import { elementFile } from './elements.js';
import { explainerPlan, MOTION_STYLES } from '../../../shared/motionEngine.js';
import { explainerLayers } from './motionRender.js';
import { vslPlan, vslProofMedia, brollOutsideVsl } from '../../../shared/vslPlan.js';
import { designPlan } from '../../../shared/designMotion.js';
import { podcastPlan, applyEmphasis, PODCAST_STYLES } from '../../../shared/podcastCut.js';
import { stackOutside } from '../../../shared/podcastStack.js';
import { faceInFrame, isPerformance, performanceCaption, performanceLookOf, performancePlan } from '../../../shared/performancePlan.js';
import { SOUNDTRACK_STYLES, soundtrackPlan, renderSoundtrack, wavBytes } from '../../../shared/soundtrack.js';
import { isFreeMusicChoice, musicCredit, musicHitSfx } from '../../../shared/freeMusic.js';
import { momentText } from './brollVision.js';
import { applyVslCamera } from './vsl.js';
import { averageSubjectCenter, quickFace } from './reframe.js';
import { cleanTextLayers } from '../../../shared/textLayers.js';
import { CAPTION_FONTS, splitHidden } from '../../../shared/captionStyle.js';
import { transitionVf, motionTransitionVf, cutJoins } from './transitions.js';
import { applyVideoFx } from './videofx.js';
import { burnTexts, textsVf } from './texts.js';
import { applyWatermark } from './watermark.js';
import { colorFilter, hasColorAdjust } from './color.js';
import { convertAspect, finalRender, outputTarget, speedFilters, matchesAspect } from './render.js';
import { retimePieces, retimeTime } from './retime.js';
import { burnHeadline, makeCover } from './headline.js';
import { generateClips } from './clips.js';
import { selectStory, markStory } from './shortVideo.js';
import { llmConfig, remoteLlm } from './llm.js';
import { makeLogger } from '../logger.js';

const log = makeLogger('pipeline');

/**
 * Vídeo com `L` s de preto e silêncio antes e `T` s depois (sem mexer no original).
 * Vídeo HDR já sai em cor normal (a conversão de depois vê SDR). → caminho do novo arquivo
 */
export async function padInput(input, work, L, T, gaps = []) {
  const m = await probeSummary(input);
  const out = path.join(work, 'padded.mp4');
  const mid = (gaps || []).map((g) => ({ at: Number(g?.at), dur: Number(g?.dur) }))
    .filter((g) => Number.isFinite(g.at) && Number.isFinite(g.dur) && g.dur > 0.01 && g.at > 0.01 && g.at < (m.duration || 0) - 0.01)
    .sort((a, b) => a.at - b.at);
  if (mid.length) return padWithGaps(input, work, out, m, L, T, mid);
  const total = (m.duration || 0) + L + T;
  const vf = [sdrVf(m), 'setsar=1', `tpad=start_duration=${L.toFixed(3)}:stop_duration=${T.toFixed(3)}:color=black`].filter(Boolean).join(',');
  const args = ['-i', input];
  if (!m.hasAudio) args.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo');
  args.push('-map', '0:v:0', '-map', m.hasAudio ? '0:a:0' : '1:a:0', '-vf', vf);
  if (m.hasAudio) args.push('-af', `aresample=48000,adelay=${Math.round(L * 1000)}:all=1,apad=pad_dur=${T.toFixed(3)}`);
  args.push('-t', total.toFixed(3), ...x264Fast(), '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-y', out);
  await runFfmpeg(args, { label: 'pad', totalDuration: total });
  log.ok(`espaço na sequência: ${L.toFixed(2)} s antes, ${T.toFixed(2)} s depois`);
  return out;
}

/**
 * Espaços no meio também (clipes da V1 arrastados): o vídeo é partido nos pontos e entre
 * os pedaços entra preto e silêncio — uma passada só (concat).
 */
async function padWithGaps(input, work, out, m, L, T, gaps) {
  const even = (n) => Math.max(2, Math.round(n / 2) * 2);
  const W = even(m.width || 1080);
  const H = even(m.height || 1920);
  const fps = m.fps > 0 ? m.fps : 30;
  const bounds = [0, ...gaps.map((g) => g.at), m.duration];
  const n = bounds.length - 1;
  const f3 = (x) => Number(x).toFixed(3);
  const parts = [
    `[0:v]${[sdrVf(m), `scale=${W}:${H}`, 'setsar=1', `fps=${fps}`, 'format=yuv420p'].filter(Boolean).join(',')},split=${n}${Array.from({ length: n }, (_, i) => `[sv${i}]`).join('')}`,
  ];
  if (m.hasAudio) parts.push(`[0:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asplit=${n}${Array.from({ length: n }, (_, i) => `[sa${i}]`).join('')}`);
  const seq = [];
  let k = 0;
  const black = (d) => {
    const i = k++;
    parts.push(`color=c=black:s=${W}x${H}:r=${fps}:d=${f3(d)},format=yuv420p,setsar=1[bv${i}]`);
    parts.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${f3(d)},aformat=sample_fmts=fltp:channel_layouts=stereo[ba${i}]`);
    seq.push(`[bv${i}][ba${i}]`);
  };
  if (L > 0.01) black(L);
  for (let i = 0; i < n; i++) {
    const a = bounds[i];
    const b = bounds[i + 1];
    parts.push(`[sv${i}]trim=start=${f3(a)}:end=${f3(b)},setpts=PTS-STARTPTS[pv${i}]`);
    parts.push(m.hasAudio
      ? `[sa${i}]atrim=start=${f3(a)}:end=${f3(b)},asetpts=PTS-STARTPTS[pa${i}]`
      : `anullsrc=r=48000:cl=stereo,atrim=duration=${f3(b - a)},aformat=sample_fmts=fltp:channel_layouts=stereo[pa${i}]`);
    seq.push(`[pv${i}][pa${i}]`);
    if (i < gaps.length) black(gaps[i].dur);
  }
  if (T > 0.01) black(T);
  parts.push(`${seq.join('')}concat=n=${seq.length}:v=1:a=1[vout][aout]`);
  const script = path.join(work, 'pad_filter.txt');
  await fs.promises.mkdir(work, { recursive: true });
  await fs.promises.writeFile(script, parts.join(';\n'), 'utf8');
  const total = (m.duration || 0) + L + T + gaps.reduce((s0, g) => s0 + g.dur, 0);
  await runFfmpeg(['-i', input, '-filter_complex_script', script, '-map', '[vout]', '-map', '[aout]', ...x264Fast(), '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-y', out],
    { label: 'pad', totalDuration: total });
  log.ok(`espaços na sequência: ${L.toFixed(2)} s antes, ${gaps.length} entre os clipes, ${T.toFixed(2)} s depois`);
  return out;
}

/**
 * Começo antes da 1ª palavra (deixa 0,25 s de respiro) e fim depois da última (deixa 0,4 s).
 * Puro. Exportado para teste.
 */
export function edgeRanges(transcript, duration) {
  const ws = (transcript?.segments || []).flatMap((sg) => sg.words || []).filter((w) => !w.removed && Number.isFinite(Number(w.start)) && Number.isFinite(Number(w.end)));
  if (!ws.length) return [];
  const first = Math.min(...ws.map((w) => Number(w.start)));
  const last = Math.max(...ws.map((w) => Number(w.end)));
  const out = [];
  if (first - 0.25 > 0.3) out.push({ start: 0, end: +(first - 0.25).toFixed(3) });
  if (Number(duration) - (last + 0.4) > 0.3) out.push({ start: +(last + 0.4).toFixed(3), end: Number(duration) });
  return out;
}

/**
 * Plano de etapas por modo, com pesos (etapas desligadas são removidas e o peso
 * redistribuído).
 * - transcribe: sonda + transcreve e para (para o editor de transcrição).
 * - auto/render: pipeline completo. Em render, a transcrição já vem editada do cliente.
 */
function buildPlan(mode, options) {
  let all;
  if (mode === 'transcribe') {
    all = [
      { key: 'sequence', label: 'Montando a timeline', weight: 45, enabled: options.sequenceBuild === true },
      { key: 'probe', label: 'Sondando o vídeo', weight: 5, enabled: true },
      { key: 'transcribe', label: 'Transcrevendo a fala', weight: 95, enabled: true },
    ].filter((s) => s.enabled);
  } else if (mode === 'clips') {
    all = [
      { key: 'probe', label: 'Sondando o vídeo', weight: 3, enabled: true },
      { key: 'transcribe', label: 'Transcrevendo a fala', weight: 22, enabled: true },
      { key: 'clips', label: 'Gerando clipes curtos', weight: 75, enabled: true },
    ];
  } else {
    const hasRemoval = options.cutSilence !== false || options.autoClean === true || options.editNotes === true || mode === 'render' || Number(options.shortTarget) > 0;
    // Alta performance e Criador (câmera e efeitos de vídeo vêm do plano) e trilha original gerada
    // (Motion Design e Corte de podcast também mexem na câmera: a etapa de zoom precisa estar ligada)
    const creatorAuto = options.kinetic === true && (isPerformance(options.kineticTheme) || ['design', 'podcast'].includes(options.kineticTheme)) && mode !== 'render';
    const autoSoundtrack = (Object.hasOwn(SOUNDTRACK_STYLES, options.soundtrack || '') || isFreeMusicChoice(options.soundtrack)) && mode !== 'render';
    all = [
      { key: 'probe', label: 'Sondando o vídeo', weight: 2, enabled: true },
      { key: 'stabilize', label: 'Estabilizando o vídeo', weight: 25, enabled: Boolean(cleanStabilize(options.stabilize)) },
      { key: 'voice', label: 'Tratando a voz (ruído e equalização)', weight: 10, enabled: voiceActive(options, 'clean') },
      { key: 'gain', label: 'Ajustando o volume', weight: 6, enabled: Boolean(gainAf(options)) },
      { key: 'blank', label: 'Deixando os espaços vazios', weight: 5, enabled: cleanBlanks(options.videoBlanks).length > 0 },
      { key: 'transcribe', label: 'Transcrevendo a fala', weight: 15, enabled: mode !== 'render' && !options.hasTranscript },
      { key: 'voicefx', label: 'Aplicando o modificador de voz', weight: 6, enabled: voiceActive(options, 'fx') },
      { key: 'cut', label: 'Aplicando cortes na timeline', weight: 20, enabled: hasRemoval },
      // vídeo bem maior que o final (ex.: 4K → 1080p): reduz UMA vez, e as etapas seguintes
      // trabalham com 4× menos pixels
      { key: 'prescale', label: 'Preparando o vídeo no tamanho final', weight: 6, enabled: mode === 'render' && Boolean(outputTarget({ width: 1080, height: 1920 }, { aspect: options.aspect, quality: options.quality })) },
      { key: 'analyze', label: 'Analisando temas', weight: 3, enabled: true },
      // mídia por baixo do vídeo (V0): o recorte e o movimento entram na mesma passada
      { key: 'underlay', label: 'Montando o fundo (por baixo do vídeo)', weight: 12, enabled: hasUnderlay(options) },
      { key: 'crop', label: 'Recortando o vídeo', weight: 5, enabled: hasCrop(options) && !hasUnderlay(options) },
      { key: 'motion', label: 'Aplicando movimento (zoom)', weight: 12, enabled: !hasUnderlay(options) && ((Boolean(options.videoMotion) && options.videoMotion !== 'none') || (Array.isArray(options.transformKeys) && options.transformKeys.length > 0) || creatorAuto) },
      { key: 'frame', label: 'Reenquadrando o vídeo', weight: 8, enabled: (Number(options.personZoom) || 1) > 1.001 },
      { key: 'aspect', label: QUALITY_STAGE[options.quality] || 'Ajustando ao formato', weight: QUALITY_STAGE[options.quality] ? 12 : 8, enabled: ['9:16', '16:9', '1:1'].includes(options.aspect) || Boolean(QUALITY_STAGE[options.quality]) },
      { key: 'broll', label: 'Inserindo B-roll', weight: 14, enabled: options.broll === true },
      // Reel VSL: câmera tela cheia ↔ tela dividida (card do apresentador), gancho com glitch
      { key: 'vsl', label: 'Montando o Reel VSL', weight: 12, enabled: options.vsl === true && mode !== 'render' },
      { key: 'vfx', label: 'Aplicando efeitos de vídeo', weight: 8, enabled: (Array.isArray(options.fxMoments) && options.fxMoments.length > 0) || creatorAuto },
      { key: 'usermedia', label: 'Aplicando suas mídias', weight: 10, enabled: (Array.isArray(options.userMedia) && options.userMedia.some((m) => m?.above !== true)) || (Array.isArray(options.motionScenes) && options.motionScenes.length > 0) || ((options.kinetic === true || options.vsl === true) && mode !== 'render') || autoSoundtrack },
      { key: 'behind', label: 'Texto atrás da pessoa', weight: 18, enabled: options.textBehind === true },
      { key: 'captions', label: 'Renderizando legendas dinâmicas', weight: 20, enabled: options.captions !== false },
      { key: 'texts', label: 'Colocando os textos', weight: 8, enabled: (Array.isArray(options.textLayers) && options.textLayers.length > 0) || ((options.kinetic === true || options.vsl === true) && mode !== 'render') },
      // objetos 3D e rabiscos das cenas de motion: por cima das legendas e dos textos
      { key: 'elements', label: 'Animando os elementos', weight: 8, enabled: (Array.isArray(options.userMedia) && options.userMedia.some((m) => m?.above === true)) || ((options.kinetic === true || options.vsl === true) && mode !== 'render') },
      { key: 'headline', label: 'Colocando o título (headline)', weight: 6, enabled: Boolean(options.headline?.text) },
      { key: 'watermark', label: 'Aplicando o seu logo', weight: 6, enabled: Boolean(options.watermark?.file) },
      { key: 'sfx', label: 'Adicionando efeitos sonoros', weight: 8, enabled: options.soundEffects === true || options.sfxSceneCuts === true || (Array.isArray(options.sfxMoments) && options.sfxMoments.length > 0) || ((options.kinetic === true || options.vsl === true) && mode !== 'render') },
      { key: 'audiogram', label: 'Desenhando a onda do áudio', weight: 6, enabled: Boolean(cleanAudiogram(options.audiogram)) },
      { key: 'color', label: 'Analisando as cores', weight: 3, enabled: (options.colorLook || 'teal-orange') !== 'none' || hasColorAdjust(options.colorAdjust) },
      { key: 'render', label: 'Renderização final', weight: 18, enabled: true },
    ].filter((s) => s.enabled);
  }
  // Vídeo pelo link do YouTube: baixa antes de tudo (vira o vídeo de entrada do job).
  if (options.sourceUrl) all.unshift({ key: 'download', label: 'Baixando o vídeo do YouTube', weight: mode === 'clips' ? 20 : 12 });
  const total = all.reduce((a, s) => a + s.weight, 0);
  let acc = 0;
  for (const s of all) {
    s.from = acc / total;
    acc += s.weight;
    s.to = acc / total;
  }
  return all;
}

/**
 * Só o que aparece na legenda: tira as palavras com legenda oculta (hidden — a fala
 * continua no vídeo) e os segmentos que ficaram vazios. Palavras com cs/ce (legenda
 * movida/esticada na timeline, como no CapCut) aparecem nesse tempo, não no da fala.
 */
export function visibleCaptions(transcript) {
  const segments = [];
  for (const seg of splitHidden(transcript?.segments)) {
    const src = seg.words?.length ? seg.words : null;
    if (!src) { segments.push(seg); continue; }
    const shown = src.filter((w) => !w.hidden);
    const moved = shown.some((w) => Number.isFinite(Number(w.cs)) && Number.isFinite(Number(w.ce)));
    const words = !moved ? shown : shown
      .map((w) => {
        if (!Number.isFinite(Number(w.cs)) || !Number.isFinite(Number(w.ce))) return w;
        const { cs, ce, ...rest } = w;
        return { ...rest, start: Number(cs), end: Math.max(Number(cs) + 0.05, Number(ce)) };
      })
      .sort((a, b) => a.start - b.start);
    if (!words.length) continue;
    if (!moved && words.length === src.length) { segments.push(seg); continue; }
    segments.push({ ...seg, start: words[0].start, end: Math.max(words[words.length - 1].end, moved ? words[words.length - 1].end : seg.end), text: words.map((w) => w.word).join(' '), words });
  }
  return { ...transcript, segments };
}

/** Legendas da fala + as adicionadas à mão (onde há uma à mão, ela vale). */
export function withExtraCaptions(transcript, extras) {
  if (!Array.isArray(extras) || !extras.length) return transcript;
  return { ...transcript, segments: mergeExtraCaptions(transcript?.segments || [], extras, { drop: true }) };
}

/**
 * Leva as mídias do usuário da timeline original para a cortada: o início vai para a
 * nova posição e a duração encolhe pelo que foi cortado dentro da janela dela. Mídias
 * que caíram inteiras num trecho cortado saem.
 */
export function remapUserMedia(items, keep) {
  return items
    .map((m) => {
      const start = remapTime(Number(m.start) || 0, keep);
      const end = remapTime((Number(m.start) || 0) + (Number(m.duration) || 0), keep);
      if (end - start < 0.2) return null;
      // os quadros-chave vão junto para o tempo cortado (senão a animação para ou pula)
      const kf = m.kf ? remapKf(m.kf, Number(m.start) || 0, start, (t) => remapTime(t, keep)) : m.kf;
      return { ...m, start: +start.toFixed(3), duration: +(end - start).toFixed(3), ...(m.kf ? { kf } : {}) };
    })
    .filter(Boolean);
}

/** Remove palavras marcadas (removed) da transcrição sem remapear tempos. */
function dropRemovedWords(transcript) {
  const segments = [];
  for (const seg of transcript?.segments || []) {
    const words = (seg.words?.length ? seg.words : [{ start: seg.start, end: seg.end, word: seg.text }])
      .filter((w) => !w.removed);
    if (!words.length) continue;
    segments.push({ ...seg, start: words[0].start, end: words[words.length - 1].end, text: words.map((w) => w.word).join(' '), words });
  }
  return { ...transcript, segments };
}

/**
 * Executa o pipeline sobre um job.
 * @param {object} job {id, mode, inputPath, workDir, outputsDir, options, editedTranscript?}
 */

// Etapa de formato quando há qualidade de exportação escolhida (Premium).
const QUALITY_STAGE = { 720: 'Melhorando para 720p', 1080: 'Melhorando para 1080p', 2160: 'Melhorando para 4K' };
export async function runPipeline(job, onUpdate = () => {}) {
  const mode = job.mode || 'auto';
  const plan = buildPlan(mode, { ...job.options, hasTranscript: Boolean(job.readyTranscript) });
  // Cópia: depois do corte, os tempos do B-roll e dos zooms (definidos na timeline
  // ORIGINAL) são remapeados para a timeline cortada.
  const options = { ...job.options };
  const work = job.workDir;
  let input = job.inputPath;

  // Fonte "limpa" para o tracker de reframe (antes de legendas/B-roll). Atualizada
  // após o corte de timeline (mesma geometria/timeline do vídeo final).
  let trackInput = input;
  const report = { mode, stages: [], provider: {}, options };
  let sfxStemFile = null; // WAV só com os efeitos (vai para a pasta de saída no fim)
  const stageByKey = Object.fromEntries(plan.map((s) => [s.key, s]));
  const emit = (patch) => onUpdate(patch);
  const has = (key) => Boolean(stageByKey[key]);

  function progressFor(key) {
    const s = stageByKey[key];
    return (pct) => emit({ progress: Math.round((s.from + Math.max(0, Math.min(1, pct)) * (s.to - s.from)) * 100), stage: key, stageLabel: s.label });
  }
  function enter(key) {
    const s = stageByKey[key];
    log.info(`▶ ${s.label}`);
    emit({ progress: Math.round(s.from * 100), stage: key, stageLabel: s.label });
    return { onProgress: progressFor(key), record: (data) => report.stages.push({ key, ...data }) };
  }

  // Etapas deste job (o site mostra só as que vão rodar, na ordem certa).
  emit({ steps: plan.map((s) => ({ key: s.key, label: s.label })) });

  // 0. Link do YouTube: baixa o vídeo para o caminho de entrada do job (só uma vez — ao
  // retomar/pausar, o arquivo já baixado é reaproveitado).
  if (options.sourceUrl && has('download')) {
    const st = enter('download');
    if (!fs.existsSync(input)) {
      const got = await downloadYoutube(options.sourceUrl, input, st.onProgress);
      emit({ filename: got.filename });
      report.source = { kind: 'youtube', url: options.sourceUrl, title: got.title };
    }
  }

  // 0. Timeline em branco: junta os clipes da trilha V1 num vídeo só (vira o vídeo do editor).
  if (job.sequence && has('sequence')) {
    const st = enter('sequence');
    if (!fs.existsSync(input)) await assembleSequence({ ...job.sequence, output: input, work }, st.onProgress);
    report.sequence = { clips: job.sequence.clips.length, music: Boolean(job.sequence.music), ...(job.sequence.blank ? { blank: true } : {}) };
  }

  // 1. Probe
  enter('probe');
  // Espaço vazio antes do vídeo principal / camadas depois do fim (timeline): preto e sem
  // som nas pontas. Os tempos já vêm deslocados pelo editor (padStart).
  if (Number(options.padStart) > 0 || Number(options.padEnd) > 0 || options.padGaps?.length) {
    emit({ stageLabel: 'Preparando os espaços vazios da timeline' });
    input = await padInput(input, work, Number(options.padStart) || 0, Number(options.padEnd) || 0, options.padGaps || []);
    trackInput = input;
  }
  let meta = await probeSummary(input);
  report.input = meta;
  if (!meta.duration || meta.duration < 0.3) throw new Error('vídeo inválido ou muito curto');

  // 1a. Vídeo HDR (iPhone grava em HLG 10-bit): converte UMA vez para cor normal
  // (BT.709) em alta qualidade. Sem isso o vídeo final sai com a cor lavada/diferente
  // do que se vê no celular e na prévia.
  const toSdr = mode === 'transcribe' ? null : sdrVf(meta);
  if (toSdr) {
    const out = path.join(work, 'sdr.mp4');
    emit({ stage: 'probe', stageLabel: 'Convertendo cor HDR do celular' });
    const args = ['-i', input, '-vf', toSdr, ...x264Fast()];
    if (meta.hasAudio) args.push('-c:a', 'copy');
    args.push('-movflags', '+faststart', '-y', out);
    await runFfmpeg(args, { label: 'hdr→sdr', totalDuration: meta.duration });
    input = out;
    trackInput = input;
    meta = { ...meta, ...(await probeSummary(input)) };
    report.hdrConverted = true;
    log.ok(`HDR (${report.input.colorTransfer}) convertido para SDR BT.709`);
  }

  // 1a'. Estabilizar (CapCut): tira a tremida da câmera do vídeo principal (vidstab em 2
  // passadas, cortando um pouco as bordas). Antes de tudo: o resto já trabalha no vídeo firme.
  if (has('stabilize')) {
    const st = enter('stabilize');
    const level = cleanStabilize(options.stabilize);
    try {
      const out = path.join(work, 'stab.mp4');
      await stabilizeVideo(input, out, { level, work, totalDuration: meta.duration, onProgress: st.onProgress });
      input = out;
      trackInput = input;
      report.stabilize = { level };
    } catch (err) {
      log.warn(`estabilização falhou (${err.message}); segue sem`);
      report.stabilize = { level, error: err.message };
    }
    st.onProgress(1);
  }

  // 1b. Correção de voz (áudio): denoise + normalização de volume. Antes da
  // transcrição — a ASR também se beneficia do áudio limpo. Fonte limpa p/ tracker.
  if (has('voice')) {
    const st = enter('voice');
    const r = await enhanceVoice(input, work, meta, options, st.onProgress);
    if (r.applied) {
      input = r.output;
      trackInput = r.output;
      report.voice = { applied: true, ...voiceSettings(options) };
    }
    st.onProgress(1);
  }

  // Áudio para achar pausas/palavras nos cortes: o de ANTES do volume e dos espaços vazios
  // (tirar o som de um trecho não pode fazer as palavras dele parecerem silêncio e o
  // trecho sumir do vídeo).
  const analysisInput = input;

  // Volume da fala (geral/mudo/por trecho). Antes dos cortes, então os trechos usam
  // o tempo original — o mesmo que a timeline mostra.
  if (has('gain')) {
    const st = enter('gain');
    const r = await applyAudioGain(input, work, meta, options, st.onProgress);
    if (r.applied) {
      input = r.output;
      trackInput = r.output;
      report.gain = { mute: options.audioMute === true, volume: Number(options.audioVolume ?? 1), ranges: (options.audioGains || []).length };
    }
    st.onProgress(1);
  }

  // 1c. Espaços vazios (Excluir no vídeo): preto e sem som, sem mudar a duração.
  if (has('blank')) {
    const st = enter('blank');
    const r = await applyVideoBlanks(input, work, meta, options.videoBlanks, st.onProgress);
    if (r.applied) { input = r.output; trackInput = r.output; }
    report.blanks = { count: cleanBlanks(options.videoBlanks).length };
    st.onProgress(1);
  }

  // 2. Transcrição (ASR no auto/transcribe; já vem do cliente no render)
  let transcript;
  let cutKeep = null; // trechos mantidos (timeline original), se o vídeo foi cortado
  // Cópia da transcrição na TIMELINE ORIGINAL (com as remoções da limpeza marcadas),
  // para o editor/timeline abrir depois de qualquer modo e reprocessar via /render.
  let editorTranscript = null;
  if (mode === 'render') {
    transcript = job.editedTranscript || { segments: [], text: '' };
    report.provider.transcribe = 'edited';
    // A edição da timeline (palavras cortadas, posições, ênfases) fica no relatório: o
    // projeto pode ser reaberto na timeline depois ("Continuar editando").
    editorTranscript = transcript;
  } else if (job.readyTranscript) {
    // corte de um episódio já transcrito (clips.js): a fala do trecho vem pronta
    transcript = job.readyTranscript;
    report.provider.transcribe = transcript.provider;
    editorTranscript = transcript;
  } else {
    const st = enter('transcribe');
    // montagem da timeline: reaproveita a fala dos clipes que já tinham (só o novo é transcrito)
    transcript = job.sequence && !job.sequence.blank
      ? await sequenceTranscript(job, input, work, meta, st.onProgress, { jobId: job.id })
      : await transcribe(input, work, meta, st.onProgress, { jobId: job.id });
    report.provider.transcribe = transcript.provider;
    if (transcript.fallbackFrom) report.provider.transcribeFallback = transcript.fallbackReason;
    st.record({ segments: transcript.segments.length, provider: transcript.provider });
    st.onProgress(1);
    editorTranscript = transcript; // base (atualizada abaixo se a limpeza marcar cortes)
  }

  // Modo clips: encontra os melhores trechos e gera vários clipes curtos.
  if (mode === 'clips') {
    const st = enter('clips');
    const clips = await generateClips(
      {
        source: input, work, outputsDir: job.outputsDir, jobId: job.id, transcript, meta, options,
        // cada corte no estilo do podcast passa pela edição completa (este mesmo pipeline)
        edit: (clipJob, onP) => runPipeline({ ...clipJob, mode: 'auto', outputsDir: job.outputsDir, ownerId: job.ownerId }, (u) => { if (Number.isFinite(u.progress)) onP(u.progress / 100); }),
        clean: (tr) => cleanSpeech(tr, options, { jobId: job.id }),
        speakers: async (segments) => (await import('./speakers.js')).detectSpeakers(input, segments, work),
        say: (label) => { stageByKey.clips.label = label; emit({ stageLabel: label }); },
      },
      st.onProgress,
    );
    report.clips = clips;
    // Transcrição na timeline do vídeo original: cada clipe pode ser aberto na timeline
    // depois (POST /jobs/:id/clips/:index/edit) sem transcrever de novo.
    report.clipsTranscript = { provider: transcript.provider, language: transcript.language, segments: transcript.segments };
    report.provider.transcribe = transcript.provider;
    emit({ progress: 100, stage: 'done', stageLabel: 'Clipes prontos' });
    log.ok(`${clips.length} clipes gerados para job ${job.id}`);
    return report;
  }

  // Modo transcribe: devolve a transcrição e para (o upload é preservado para o render).
  if (mode === 'transcribe') {
    // Notas de edição faladas ("nota de edição … fim da nota"): o trecho já abre riscado.
    if (options.editNotes) {
      const n = applyEditNotes(transcript, options);
      transcript = n.transcript;
      if (n.notes.length) report.editNotes = n.notes;
    }
    // O editor já abre com as muletas, frases refeitas e erros corrigidos riscados
    // (o usuário vê o que vai sair e pode devolver qualquer palavra com um toque).
    if (options.autoClean) {
      const c = await cleanSpeech(transcript, options, { jobId: job.id });
      transcript = c.transcript;
      report.autoClean = c.report;
    }
    // Vídeo longo → curto: o editor já abre só com o que fica (o resto riscado).
    if (Number(options.shortTarget) > 0) {
      emit({ stageLabel: 'Montando o vídeo curto' });
      const r = await shortStory(transcript, meta, options);
      transcript = r.transcript;
      if (r.report) report.short = r.report;
    }
    report.transcript = transcript;
    report.sourceId = job.id;
    emit({ progress: 100, stage: 'done', stageLabel: 'Transcrição pronta' });
    log.ok(`transcrição pronta para job ${job.id} (${transcript.segments.length} segmentos)`);
    return report;
  }

  // 2b. Modificadores de voz (tom/efeito): DEPOIS da transcrição, para a IA ouvir a voz
  // original. Não mexem no tempo da fala, então os tempos das palavras continuam valendo.
  if (has('voicefx')) {
    const st = enter('voicefx');
    const r = await enhanceVoice(input, work, meta, options, st.onProgress, 'fx');
    if (r.applied) {
      input = r.output;
      report.voiceFx = { effect: voiceSettings(options).effect, pitch: voiceSettings(options).pitch };
    }
    st.onProgress(1);
  }

  // Fronteiras dos cortes na timeline final (para as transições nos cortes).
  let joins = [];

  // 3. Cortes na timeline: silêncio (auto/render, se ligado) + palavras removidas (render)
  if (has('cut')) {
    const st = enter('cut');

    // Notas de edição faladas: o trecho da nota sai do vídeo e o texto vai para o relatório.
    // (no render a timeline já traz as palavras da nota riscadas — e a pessoa pode devolver)
    if (options.editNotes && mode !== 'render') {
      const n = applyEditNotes(transcript, options);
      transcript = n.transcript;
      editorTranscript = n.transcript;
      if (n.notes.length) report.editNotes = n.notes;
    }
    // Limpeza automática da fala: muletas, gagueiras, frases refeitas e erros corrigidos.
    // No render (timeline) a transcrição já vem limpa e revisada pelo usuário — rodar de
    // novo cortaria as palavras que ele devolveu.
    if (options.autoClean && mode !== 'render') {
      const c = await cleanSpeech(transcript, options, { jobId: job.id });
      transcript = c.transcript;
      editorTranscript = c.transcript; // timeline original com as muletas/cortes já marcados
      report.autoClean = c.report;
    }
    // Vídeo longo → UM vídeo curto: só ficam as frases que contam a ideia principal.
    if (Number(options.shortTarget) > 0 && mode !== 'render') {
      emit({ stageLabel: 'Montando o vídeo curto' });
      const r = await shortStory(transcript, meta, options);
      transcript = r.transcript;
      editorTranscript = r.transcript;
      if (r.report) report.short = r.report;
    }

    const pauses = [];
    if (options.manualSilence) {
      // Cortes de silêncio escolhidos na timeline (mesma linha do tempo original das palavras).
      for (const c of options.silenceCuts || []) {
        if (c && c.end > c.start) pauses.push({ start: Math.max(0, c.start), end: Math.min(meta.duration, c.end) });
      }
      // Silêncios que a timeline não mostrou (a transcrição esticou as palavras e a pausa
      // "sumiu"): saem também, menos onde o usuário escolheu manter a pausa.
      if (Array.isArray(options.keptPauses) && options.cutSilence !== false) {
        const kept = options.keptPauses;
        for (const r of await silenceRemovalRanges(analysisInput, meta, options)) {
          if (!kept.some((k) => r.start < k.end + 0.15 && r.end > k.start - 0.15)) pauses.push(r);
        }
      }
    } else if (options.cutSilence !== false) {
      pauses.push(...(await silenceRemovalRanges(analysisInput, meta, options)));
      // Respirações ficam acima do limiar do detector de volume: os vãos entre as
      // palavras da transcrição também entram (as bordas são ajustadas pelo áudio).
      if (options.cutBreaths !== false) pauses.push(...wordGapRanges(transcript, { minGap: options.silenceMinDuration ?? 0.45, duration: meta.duration }));
      // antes da 1ª palavra e depois da última: sai pela transcrição, mesmo com ruído de fundo
      // (o detector de volume não via silêncio num começo com ar-condicionado/chiado a −30 dB)
      pauses.push(...edgeRanges(transcript, meta.duration));
    }
    // Vídeo curto: o que vem antes da 1ª frase escolhida e depois da última (abertura,
    // vinheta, despedida, silêncio) sai sempre, com ou sem corte de silêncio.
    if (Number(options.shortTarget) > 0) {
      const kept = (transcript.segments || []).flatMap((sg) => sg.words || []).filter((w) => !w.removed && Number.isFinite(w.start));
      if (kept.length) {
        const first = Math.min(...kept.map((w) => w.start));
        const last = Math.max(...kept.map((w) => w.end));
        if (first > 0.4) pauses.push({ start: 0, end: first - 0.2 });
        if (meta.duration - last > 0.5) pauses.push({ start: last + 0.3, end: meta.duration });
      }
    }
    // Precisão: pausas nunca invadem palavras (transcrição + volume real do áudio) e as
    // palavras removidas são cortadas no vale de volume entre as vizinhas.
    st.onProgress(0.04); // análise do áudio pronta: a barra anda antes do corte em si
    const precise = await preciseRemovals(analysisInput, {
      pauses,
      transcript,
      hasAudio: meta.hasAudio,
      breaths: options.cutBreaths !== false,
      // tosse, pigarro e estalos de boca nos vãos entre as palavras (sem palavras não dá
      // para separar tosse de fala: nada sai)
      coughs: options.cutCoughs !== false && (transcript.segments || []).some((sg) => sg.words?.length),
      keepNoises: options.keptNoises || [],
      duration: meta.duration,
      strength: options.cutStrength,
    });
    if (precise.noises?.length) report.noisesRemoved = precise.noises.length;
    st.onProgress(0.08);
    // Espaços vazios com o som tirado (vídeo excluído sem fechar): pausas e ruídos ali dentro
    // não saem — senão o espaço encolheria (e as camadas por cima, como a logo, junto).
    // (e clipes que entraram sem transcrição: sem palavras, tudo ali pareceria pausa)
    const holes = [...cleanBlanks(options.videoBlanks).filter((b) => b.audio !== false), ...cleanBlanks(options.noCutRanges)];
    const outHoles = (list) => list.flatMap((p) => holes.reduce((parts, h) => parts.flatMap((q) => (h.end <= q.start || h.start >= q.end ? [q] : [{ ...q, end: h.start }, { ...q, start: h.end }].filter((x) => x.end - x.start > 0.02))), [p]));
    const removals = outHoles(precise.pauses);
    // Trechos cortados à mão na faixa de vídeo: valem sempre, com ou sem corte de silêncio.
    for (const c of options.videoCuts || []) {
      if (c && c.end > c.start) removals.push({ start: Math.max(0, c.start), end: Math.min(meta.duration, c.end) });
    }
    // Palavras marcadas como removidas: edição manual do cliente (render) e/ou limpeza automática.
    // (tosses/sons achados também entram aqui — nunca dentro dos clipes sem transcrição)
    removals.push(...outHoles(precise.removed));

    // Ajusta ao grid de frames e usa o MESMO keep no corte do vídeo e no remap das
    // legendas — evita o drift progressivo (legenda adiantando/atrasando após cortes).
    // (sem os pedacinhos soltos entre dois cortes, que soavam como clique)
    const exact = dropSlivers(subtractRanges(meta.duration, removals), precise.words);
    const keep = snapKeep(exact, meta.fps);
    if (!keep.length) throw new Error('todos os trechos foram removidos — nada para renderizar');

    const removedSeconds = Math.max(0, meta.duration - keptDuration(keep));
    if (removedSeconds > 0.15) {
      // Som cortado no ponto exato (o vídeo, no quadro): o pedacinho que o ajuste ao frame
      // traz de volta só fica mudo se tiver som de algo cortado; se for só o ruído de
      // fundo, fica (sem "buraco" no som ambiente).
      const fps = Math.max(1, Math.round(meta.fps || 30));
      const audioKeep = exact.map((k) => {
        const s0 = Math.floor(k.start * fps + 1e-6) / fps;
        const e0 = Math.ceil(k.end * fps - 1e-6) / fps;
        return { start: precise.quietBetween(s0, k.start) ? s0 : k.start, end: precise.quietBetween(k.end, e0) ? e0 : k.end };
      });
      const r = await remuxByKeepSegments(input, work, meta, keep, (p) => st.onProgress(0.08 + 0.92 * p), 'cut', { audioKeep });
      input = r.output;
      trackInput = input; // fonte limpa (pós-corte, pré-legendas/B-roll) para o tracker
      transcript = remapTranscript(transcript, keep); // sincroniza legendas com a nova timeline
      // B-roll e zooms marcados na timeline original → mesma posição no vídeo cortado.
      const remapRange = (x) => {
        const start = remapTime(Number(x.start), keep);
        const end = remapTime(Number(x.end), keep);
        return end - start >= 0.3 ? { ...x, start: +start.toFixed(3), end: +end.toFixed(3) } : null;
      };
      if (Array.isArray(options.brollPlan)) options.brollPlan = options.brollPlan.map(remapRange).filter(Boolean);
      if (Array.isArray(options.zoomMoments)) options.zoomMoments = options.zoomMoments.map(remapRange).filter(Boolean);
      if (Array.isArray(options.podcastTurns)) options.podcastTurns = options.podcastTurns.map((x) => ({ ...x, start: +remapTime(Number(x.start), keep).toFixed(3), end: +remapTime(Number(x.end), keep).toFixed(3) })).filter((x) => x.end > x.start);
      // Efeitos de vídeo e textos livres também foram colocados na timeline original.
      if (Array.isArray(options.fxMoments)) options.fxMoments = options.fxMoments.map(remapRange).filter(Boolean);
      if (Array.isArray(options.textLayers)) options.textLayers = options.textLayers.map(remapRange).filter(Boolean);
      // Cenas de motion (desenhadas no editor, tempo original): acompanham a fala no vídeo cortado.
      if (Array.isArray(options.motionScenes)) options.motionScenes = remapMotionScenes(options.motionScenes, keep);
      // Legendas adicionadas à mão: mesmo remap (as que caíram num corte saem).
      if (Array.isArray(options.extraCaptions)) {
        options.extraCaptions = options.extraCaptions.map((c) => {
          const start = remapTime(Number(c.start), keep);
          const end = remapTime(Number(c.end), keep);
          return end - start >= 0.2 ? { ...c, start: +start.toFixed(3), end: +end.toFixed(3) } : null;
        }).filter(Boolean);
      }
      // Quadros-chave do Transformar (tempo original) → mesma posição no vídeo cortado.
      if (Array.isArray(options.transitions)) options.transitions = options.transitions.map((tr) => ({ ...tr, t: +remapTime(Number(tr.t), keep).toFixed(3) }));
      // Velocidade por trecho e congelar quadro: do tempo original para o vídeo cortado.
      if (Array.isArray(options.speedRanges)) options.speedRanges = options.speedRanges.map((r) => ({ ...r, start: +remapTime(Number(r.start), keep).toFixed(3), end: +remapTime(Number(r.end), keep).toFixed(3) })).filter((r) => r.end - r.start >= 0.05);
      if (Array.isArray(options.freezes)) options.freezes = options.freezes.map((f) => ({ ...f, t: +remapTime(Number(f.t), keep).toFixed(3) }));
      if (Array.isArray(options.fitRanges)) options.fitRanges = options.fitRanges.map((r) => ({ start: +remapTime(Number(r.start), keep).toFixed(3), end: +remapTime(Number(r.end), keep).toFixed(3) })).filter((r) => r.end - r.start >= 0.05);
      if (Array.isArray(options.cropRanges)) options.cropRanges = cleanCropRanges(options.cropRanges).map((r) => ({ ...r, start: +remapTime(r.start, keep).toFixed(3), end: +remapTime(r.end, keep).toFixed(3) })).filter((r) => r.end - r.start >= 0.05);
      if (Array.isArray(options.transformKeys)) options.transformKeys = options.transformKeys.map((k) => ({ ...k, t: +remapTime(Number(k.t), keep).toFixed(3) }));
      if (Array.isArray(options.sfxMoments)) options.sfxMoments = options.sfxMoments.map((m) => ({ ...m, t: +remapTime(Number(m.t), keep).toFixed(3) }));
      // Minhas mídias também foram posicionadas na timeline original.
      if (Array.isArray(options.userMedia)) options.userMedia = remapUserMedia(options.userMedia, keep);
      joins = cutJoins(keep);
      meta = { ...meta, ...(await probeSummary(input)) };
      report.cut = { removedSeconds: Math.round(removedSeconds * 10) / 10, kept: keep.length, keep };
      cutKeep = keep;
    } else {
      // Nada relevante para recortar. Ainda assim, se a limpeza automática marcou
      // palavras, tira-as das legendas (sem remapear tempos — o vídeo não foi cortado).
      transcript = dropRemovedWords(transcript);
      report.cut = { removedSeconds: 0, kept: keep.length };
    }
    st.record(report.cut);
    st.onProgress(1);
  }

  // 3y. Motion tipográfico escolhido no começo (modo automático, sem abrir a timeline): as
  // cenas saem da fala JÁ cortada (tempo final), com os sons e a legenda escondida durante
  // cada cena. No render da timeline elas já vêm prontas do editor (camadas de texto).
  // 3y'. Reel VSL (modo automático): textos, objetos e sons saem da fala já cortada; a câmera
  // é montada na etapa "vsl" (depois do formato final). Só para vídeo vertical 9:16.
  const soundHits = []; // momentos fortes para a trilha bater (motion, VSL)
  let vsl = null;
  if (options.vsl === true && mode !== 'render') {
    const out = outputTarget(meta, { aspect: options.aspect });
    const W = out?.w || meta.width || 1080;
    const H = out?.h || meta.height || 1920;
    if (Math.abs(W / H - 9 / 16) > 0.02) {
      log.warn('Reel VSL é para vídeo vertical 9:16; mantendo a edição normal');
    } else {
      const proofs = Array.isArray(options.vslProofs) ? options.vslProofs : [];
      vsl = vslPlan({ segments: transcript.segments, dur: meta.duration, aspect: W / H, available: new Set(Object.keys(SFX_LIBRARY)), proofs: proofs.length, theme: options.vslTheme || 'roxo' });
      // prints de prova no painel de cima da tela dividida (cabem entre y 0,15 e 0,47)
      const dims = [];
      for (const file of proofs.slice(0, 8)) {
        const dim = await probeSummary(file).catch(() => null);
        dims.push({ file, w: dim?.width || 0, h: dim?.height || 0 });
      }
      const proofMedia = vslProofMedia(vsl.proofSlots, dims, W / H);
      if (proofMedia.length) options.userMedia = [...(options.userMedia || []), ...proofMedia];
      options.kinetic = false; // o VSL já é o motion deste vídeo
      options.textLayers = cleanTextLayers([...(options.textLayers || []), ...vsl.layers], Object.keys(CAPTION_FONTS), 400);
      options.sfxMoments = [...(options.sfxMoments || []), ...vsl.sfx];
      const els = vsl.elements.map((e) => ({ ...e, file: elementFile(e.element) })).filter((e) => e.file);
      if (els.length) options.userMedia = [...(options.userMedia || []), ...els];
      // legenda curta (1 linha) e escondida na tela dividida, nas trocas e nos letreiros
      if (options.captionLines == null) options.captionLines = 1;
      if (options.captionMaxChars == null) options.captionMaxChars = 16;
      const hid = (w) => vsl.hide.some((h) => (w.start + w.end) / 2 >= h.start && (w.start + w.end) / 2 <= h.end);
      transcript = { ...transcript, segments: transcript.segments.map((sg) => (sg.words?.length ? { ...sg, words: sg.words.map((w) => (hid(w) ? { ...w, hidden: true } : w)) } : sg)) };
      report.vsl = { theme: vsl.theme, cta: vsl.cta?.text || null, splits: vsl.splits.length, punches: vsl.punches.length, texts: vsl.layers.length, elements: vsl.elements.length, sounds: vsl.sfx.length, proofs: (vsl.proofSlots || []).length };
    }
  }

  // Motion premium com IA (sem prompt): o Claude Opus 5.5 lê a fala e cria as cenas,
  // seguindo o guia de estilo das referências da pessoa; sem IA, o Premium por regras
  if (options.kinetic === true && mode !== 'render' && options.kineticTheme === 'premium-ia') {
    const { directMotion } = await import('./motionDirector.js');
    const { loadGuide } = await import('./motionRefs.js');
    const out = outputTarget(meta, { aspect: options.aspect });
    const W = out?.w || meta.width || 1080;
    const H = out?.h || meta.height || 1920;
    const cfgAi = llmConfig(options);
    const cfgUse = cfgAi.anthropicKey || cfgAi.groqKey ? cfgAi : { ...cfgAi, ...remoteLlm(job.id) };
    const r = await directMotion({
      segments: transcript.segments, duration: meta.duration, amount: options.kineticAmount,
      aspect: W > H ? '16:9' : W === H ? '1:1' : '9:16', guide: await loadGuide(job.ownerId), available: new Set(Object.keys(SFX_LIBRARY)),
    }, cfgUse);
    options.kinetic = false;
    if (r.scenes.length) {
      options.motionScenes = r.scenes;
      options.sfxMoments = [...(options.sfxMoments || []), ...r.sfx];
      const inScene = (w) => r.scenes.some((sc) => (w.start + w.end) / 2 >= sc.start && (w.start + w.end) / 2 <= sc.end);
      transcript = { ...transcript, segments: transcript.segments.map((sg) => (sg.words?.length ? { ...sg, words: sg.words.map((w) => (inScene(w) ? { ...w, hidden: true } : w)) } : sg)) };
    }
    report.kinetic = { scenes: r.scenes.length, sounds: r.sfx.length, style: 'premium-ia', source: r.source, ...(r.notes.length ? { notes: r.notes.slice(0, 6) } : {}) };
  }

  // Alta performance: uma direção só para o vídeo (câmera, texto, golpes e som), pela fala
  if (options.kinetic === true && mode !== 'render' && isPerformance(options.kineticTheme)) {
    const out = outputTarget(meta, { aspect: options.aspect });
    const outAr = (out?.w || meta.width || 9) / (out?.h || meta.height || 16);
    const face = options.reframeMode === 'split' ? null : faceInFrame(await quickFace(input, meta.duration), meta.width / meta.height, outAr);
    const look = performanceLookOf(options.kineticTheme, options.performanceLook, transcript.segments);
    const plan = performancePlan({ segments: transcript.segments, dur: meta.duration, aspect: outAr, face, amount: options.kineticAmount, look, available: new Set(Object.keys(SFX_LIBRARY)) });
    Object.assign(options, performanceCaption(options));
    options.kinetic = false;
    if (plan.scenes.length) {
      options.motionScenes = plan.scenes;
      options.sfxMoments = [...(options.sfxMoments || []), ...plan.sfx];
      options.fxMoments = [...(options.fxMoments || []), ...plan.fx];
      if (!(Array.isArray(options.transformKeys) && options.transformKeys.length)) options.transformKeys = plan.keys;
      if (options.videoMotion !== 'none') options.videoMotion = 'none'; // a câmera já é desta direção
      soundHits.push(...plan.hits);
      const inScene = (w) => plan.scenes.some((sc) => (w.start + w.end) / 2 >= sc.start && (w.start + w.end) / 2 <= sc.end);
      transcript = { ...transcript, segments: transcript.segments.map((sg) => (sg.words?.length ? { ...sg, words: sg.words.map((w) => (inScene(w) ? { ...w, hidden: true } : w)) } : sg)) };
    }
    report.kinetic = { scenes: plan.scenes.length, sounds: plan.sfx.length, style: 'performance', look, ...plan.report, face: Boolean(face) };
    log.info(`alta performance (${look}): ${plan.report.beats} batidas, ${plan.report.shots} planos, no máximo ${plan.report.maxStill} s sem novidade`);
  }

  // motion explicativo (preset B) no automático: cenas desenhadas, com os sons e a legenda escondida
  if (options.kinetic === true && mode !== 'render' && Object.hasOwn(MOTION_STYLES, options.kineticTheme)) {
    // Reel editado: a legenda por cima da pessoa é parte do estilo (palavra dourada em serifa
    // itálica) — entra quando a legenda está no modelo padrão
    if (options.kineticTheme === 'reel' && (!options.captionTemplate || options.captionTemplate === 'clean')) options.captionTemplate = 'reel';
    const plan = explainerPlan({ segments: transcript.segments, dur: meta.duration, amount: options.kineticAmount, style: options.kineticTheme });
    options.kinetic = false;
    if (plan.scenes.length) {
      options.motionScenes = plan.scenes;
      options.sfxMoments = [...(options.sfxMoments || []), ...plan.sfx];
      const inScene = (w) => plan.scenes.some((sc) => (w.start + w.end) / 2 >= sc.start && (w.start + w.end) / 2 <= sc.end);
      transcript = { ...transcript, segments: transcript.segments.map((sg) => (sg.words?.length ? { ...sg, words: sg.words.map((w) => (inScene(w) ? { ...w, hidden: true } : w)) } : sg)) };
    }
    report.kinetic = { scenes: plan.scenes.length, sounds: plan.sfx.length, style: options.kineticTheme };
  }

  if (options.kinetic === true && mode !== 'render') {
    const out = outputTarget(meta, { aspect: options.aspect });
    const W = out?.w || meta.width || 1080;
    const H = out?.h || meta.height || 1920;
    let plan;
    if (options.kineticTheme === 'podcast') {
      // Corte de podcast (referências do dono): câmeras no fim da frase, legenda com sentido,
      // gráficos na palavra, transições e sons do estilo — camadas normais do editor
      const sameFrame = Math.abs((meta.width || W) / (meta.height || H) - W / H) < 0.02;
      const s = sameFrame ? await averageSubjectCenter(input).catch(() => null) : null;
      // quem fala (pela voz): cor da legenda por pessoa e cartões de nome (estilos de entrevista)
      let turns = Array.isArray(options.podcastTurns) ? options.podcastTurns : [];
      if (!turns.length && !options.podcastHeard && PODCAST_STYLES[options.podcastStyle]?.hook) turns = (await (await import('./speakers.js')).detectSpeakers(input, transcript.segments, work)).turns;
      const pc = podcastPlan({ segments: transcript.segments, dur: meta.duration, style: options.podcastStyle, aspect: W / H, face: s?.face || null, available: new Set(Object.keys(SFX_LIBRARY)), cta: options.podcastCta, turns, names: options.podcastNames, hook: options.podcastHook });
      if (pc.keys.length && !(Array.isArray(options.transformKeys) && options.transformKeys.length)) options.transformKeys = pc.keys;
      if (pc.fx.length) options.fxMoments = [...(options.fxMoments || []), ...pc.fx];
      if (pc.layers.length) options.textLayers = cleanTextLayers([...(options.textLayers || []), ...pc.layers], Object.keys(CAPTION_FONTS), 900);
      if (pc.sfx.length) options.sfxMoments = [...(options.sfxMoments || []), ...pc.sfx];
      transcript = { ...transcript, segments: applyEmphasis(transcript.segments, pc.emphasis) };
      const pcEls = pc.elements.map((e) => ({ ...e, file: elementFile(e.element) })).filter((e) => e.file);
      if (pcEls.length) options.userMedia = [...(options.userMedia || []), ...pcEls];
      if (pc.hide.length) {
        // a frase está na legenda empilhada: a legenda normal some ali (volta embaixo do B-roll)
        const hid = (w) => pc.hide.some((h) => (w.start + w.end) / 2 >= h.start && (w.start + w.end) / 2 <= h.end);
        transcript = { ...transcript, segments: transcript.segments.map((sg) => (sg.words?.length ? { ...sg, words: sg.words.map((w) => (!w.hidden && hid(w) ? { ...w, hidden: true, khid: true } : w)) } : sg)) };
      }
      soundHits.push(...pc.hits);
      report.podcast = { ...pc.report, ...(s?.face ? { face: { x: s.face.x, y: s.face.y, h: s.face.h } } : {}) };
      log.info(`corte de podcast (${pc.style}): ${pc.shots.length} planos, gancho ${pc.report.hook}, arco ${pc.report.arc}, fim ${pc.report.ending}${pc.report.graphics.length ? `, gráficos: ${pc.report.graphics.join(', ')}` : ''}`);
      plan = { scenes: [], layers: [], sfx: [], elements: [] };
    } else if (options.kineticTheme === 'design') {
      // Motion Design: disco que vira a próxima cena, câmera contínua (rosto no lugar), texto em foco
      const sameFrame = Math.abs((meta.width || W) / (meta.height || H) - W / H) < 0.02;
      const s = sameFrame ? await averageSubjectCenter(input).catch(() => null) : null;
      plan = designPlan({ segments: transcript.segments, dur: meta.duration, aspect: W / H, face: s?.face || null, amount: options.kineticAmount, available: new Set(Object.keys(SFX_LIBRARY)) });
      if (plan.keys.length && !(Array.isArray(options.transformKeys) && options.transformKeys.length)) options.transformKeys = plan.keys;
      if (plan.fx.length) options.fxMoments = [...(options.fxMoments || []), ...plan.fx];
      soundHits.push(...plan.hits);
    } else {
      plan = kineticPlan({
        segments: transcript.segments, dur: meta.duration, aspect: W / H,
        theme: options.kineticTheme, amount: options.kineticAmount, available: new Set(Object.keys(SFX_LIBRARY)),
      });
      soundHits.push(...plan.scenes.map((sc) => sc.start));
    }
    if (plan.scenes.length) {
      options.textLayers = cleanTextLayers([...(options.textLayers || []), ...plan.layers], Object.keys(CAPTION_FONTS), 400);
      options.sfxMoments = [...(options.sfxMoments || []), ...plan.sfx];
      // objetos 3D e rabiscos das cenas (arquivos que vão com o app)
      const els = (plan.elements || []).map((e) => ({ ...e, file: elementFile(e.element) })).filter((e) => e.file);
      if (els.length) options.userMedia = [...(options.userMedia || []), ...els];
      const inScene = (w) => plan.scenes.some((sc) => (w.start + w.end) / 2 >= sc.start && (w.start + w.end) / 2 <= sc.end);
      transcript = { ...transcript, segments: transcript.segments.map((sg) => (sg.words?.length ? { ...sg, words: sg.words.map((w) => (inScene(w) ? { ...w, hidden: true } : w)) } : sg)) };
    }
    report.kinetic = { scenes: plan.scenes.length, sounds: plan.sfx.length, elements: (plan.elements || []).length, ...(plan.morphs?.length ? { morphs: plan.morphs } : {}) };
  }

  // 3y. Trilha sonora ORIGINAL (gerada aqui, sem direitos autorais): sobe antes das cenas do
  // motion / telas divididas do VSL e bate na entrada; entra como música (o ducking abaixa na fala).
  if ((Object.hasOwn(SOUNDTRACK_STYLES, options.soundtrack || '') || isFreeMusicChoice(options.soundtrack)) && mode !== 'render') {
    if (vsl) soundHits.push(...vsl.splits.map((sp) => sp.start));
    let done = false;
    // música de verdade do acervo livre (Openverse), pelo clima; se não der, a trilha gerada
    if (isFreeMusicChoice(options.soundtrack)) {
      try {
        const { autoFreeMusic } = await import('./music.js');
        const { file, track, offset } = await autoFreeMusic(options.soundtrack.slice(6), work, { dur: meta.duration });
        const len = Math.max(1, Math.min(meta.duration, (Number(track.duration) || meta.duration + offset) - offset));
        options.userMedia = [...(options.userMedia || []), { kind: 'audio', file, start: 0, duration: +len.toFixed(3), volume: 0.25, fadeIn: offset > 0 ? 0.8 : 0.3, fadeOut: 2.5, offset }];
        // a música não muda: subida + batida nos momentos do motion fazem a virada das cenas
        options.sfxMoments = [...(options.sfxMoments || []), ...musicHitSfx(soundHits, { dur: meta.duration, available: new Set(Object.keys(SFX_LIBRARY)) })];
        report.soundtrack = { source: 'acervo', mood: options.soundtrack.slice(6), title: track.title, creator: track.creator, license: track.license, credit: musicCredit(track), offset };
        done = true;
      } catch (e) {
        log.warn(`música do acervo: ${e.message} — usando a trilha gerada`);
        report.soundtrack = { source: 'acervo', error: String(e.message || e).slice(0, 160) };
      }
    }
    if (!done) {
      const style = Object.hasOwn(SOUNDTRACK_STYLES, options.soundtrack) ? options.soundtrack : 'pulso';
      // cada vídeo ganha a sua melodia (semente pela pasta do job), sempre a mesma no mesmo job
      const seed = [...String(work)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 999983 + 1;
      const stPlan = soundtrackPlan({ dur: meta.duration, style, hits: soundHits, seed });
      const file = path.join(work, 'trilha.wav');
      fs.writeFileSync(file, wavBytes(renderSoundtrack(stPlan)));
      options.userMedia = [...(options.userMedia || []), { kind: 'audio', file, start: 0, duration: +Math.min(meta.duration, stPlan.total).toFixed(3), volume: 0.28, fadeIn: 0, fadeOut: 0, offset: 0 }];
      report.soundtrack = { ...(report.soundtrack || {}), style: stPlan.style, bpm: stPlan.bpm, hits: stPlan.hits.length, ...(report.soundtrack ? { fallback: true } : {}) };
      log.info(`trilha "${stPlan.label}" (${stPlan.bpm} bpm) batendo em ${stPlan.hits.length} momento(s)`);
    }
  }

  // 3z. Vídeo bem maior que o quadro final (ex.: gravado em 4K, exportando em 1080p): reduz
  // uma vez aqui, e todas as etapas seguintes (fundo, B-roll, legendas…) trabalham no tamanho
  // final — antes cada uma recodificava o 4K inteiro e só o render final reduzia. Fica a folga
  // do zoom no rosto e do Transformar (ampliar depois não perde nitidez).
  if (has('prescale')) {
    const st = enter('prescale');
    const target = outputTarget(meta, { aspect: options.aspect, quality: options.quality });
    const room = Math.min(2.5, Math.max(1, Number(options.personZoom) || 1, ...((options.transformKeys || []).map((k) => Number(k?.scale) || 1))));
    const s = target ? Math.max(target.w / meta.width, target.h / meta.height) * room : 1;
    if (s < 0.8 && meta.width && meta.height) {
      const ev = (x) => Math.max(2, Math.round(x / 2) * 2);
      const w = ev(meta.width * s);
      const h = ev(meta.height * s);
      const out = path.join(work, 'prescale.mp4');
      const args = ['-i', input, '-vf', `scale=${w}:${h}:flags=lanczos,setsar=1`, ...x264Fast()];
      if (meta.hasAudio) args.push('-c:a', 'copy');
      args.push('-movflags', '+faststart', '-y', out);
      await runFfmpeg(args, { label: 'prescale', totalDuration: meta.duration, onProgress: st.onProgress });
      log.ok(`vídeo reduzido para o tamanho final: ${meta.width}x${meta.height} → ${w}x${h}`);
      report.prescale = { from: [meta.width, meta.height], to: [w, h] };
      input = out;
      trackInput = out;
      meta = { ...meta, ...(await probeSummary(out)) };
    }
    st.onProgress(1);
  }

  // 4. Análise (sobre a transcrição já remapeada)
  let analysis = { themes: [], brollMoments: [] };
  {
    const st = enter('analyze');
    // Cenas de motion cobrem a tela: B-roll que cai dentro delas ficava escondido (as imagens do
    // Google "sumiam" com o motion ligado). Pede momentos a mais e fica com os de fora das cenas.
    // (o texto do terço de baixo convive com a imagem)
    const scenes = (Array.isArray(options.motionScenes) ? options.motionScenes : []).filter((s) => !s.soft);
    const soft = (options.motionScenes || []).filter((s) => s.soft);
    const brollMax = options.brollMax ?? 6;
    // VSL: o B-roll não entra nas telas divididas nem no gancho (ficaria dentro do card) —
    // pede momentos a mais e fica com os da tela cheia
    const extra = scenes.length + (vsl ? vsl.splits.length + 1 : 0);
    analysis = await analyze(transcript, meta, { ...options, ...(extra ? { brollMax: brollMax + extra } : {}), _jobId: job.id });
    // Vídeos de apoio que a pessoa enviou: cada cena entra na frase que ela mostra (ownScenes.js)
    if (options.broll && options.brollMedia?.length && !options.brollPlan?.length) {
      const llm = llmConfig(options);
      try {
        const own = await placeOwnMedia({ media: options.brollMedia, segments: transcript.segments, duration: meta.duration, cfg: llm.anthropicKey || llm.groqKey ? llm : { ...llm, ...remoteLlm(job.id) }, tmp: path.join(work, 'apoio'), onProgress: (p) => st.onProgress(p) });
        const files = new Map(options.brollMedia.map((m) => [m.id, m.path]));
        analysis.brollMoments = own.moments.map((m) => ({ start: m.start, end: m.end, term: m.term, query: m.term, own: true, file: files.get(m.mediaId), isImage: m.kind === 'image', at: m.at }));
        report.ownBroll = { sent: options.brollMedia.length, placed: own.moments.length, by: own.by, ...(own.bad?.length ? { bad: own.bad.slice(0, 10) } : {}) };
      } catch (e) {
        log.warn(`vídeos de apoio: ${e.message}`);
        analysis.brollMoments = [];
        report.ownBroll = { sent: options.brollMedia.length, placed: 0, error: String(e.message).slice(0, 200) };
      }
    }
    if (vsl && Array.isArray(analysis.brollMoments)) {
      const before = analysis.brollMoments.length;
      analysis.brollMoments = brollOutsideVsl(analysis.brollMoments, vsl).slice(0, brollLimit(analysis.brollMoments, brollMax) + scenes.length);
      if (before !== analysis.brollMoments.length) log.info(`VSL: ${before - analysis.brollMoments.length} momento(s) de B-roll fora das telas divididas e do gancho`);
    }
    if (vsl && Array.isArray(options.brollPlan) && options.brollPlan.length) {
      const keep = new Set(brollOutsideVsl(options.brollPlan, vsl));
      options.brollPlan = options.brollPlan.map((p) => (keep.has(p) ? p : { ...p, remove: true }));
    }
    if (scenes.length && Array.isArray(analysis.brollMoments)) {
      // motion cobrindo quase tudo: em vez de sumir com o B-roll, abre espaço nas cenas para ele
      const fit = fitBrollWithScenes(analysis.brollMoments, scenes, brollLimit(analysis.brollMoments, brollMax));
      analysis.brollMoments = fit.moments;
      if (fit.carved.length) {
        options.motionScenes = [...fit.scenes, ...soft].sort((a, b) => a.start - b.start);
        const inWin = (t) => fit.carved.some((w) => t >= w.start - 0.05 && t <= w.end + 0.05);
        // sons das batidas que saíram (o B-roll tem o próprio som de entrada)
        options.sfxMoments = (options.sfxMoments || []).filter((m) => !(m.why && inWin(Number(m.t))));
        // no automático a legenda volta nesses trechos (ela estava escondida pelo motion)
        if (mode !== 'render') {
          const inScene = (t) => fit.scenes.some((sc) => t >= sc.start && t <= sc.end);
          transcript = { ...transcript, segments: transcript.segments.map((sg) => (sg.words?.length ? { ...sg, words: sg.words.map((w) => { const mid = (w.start + w.end) / 2; return w.hidden && inWin(mid) && !inScene(mid) ? { ...w, hidden: false } : w; }) } : sg)) };
        }
        log.info(`B-roll: ${fit.carved.length} imagem(ns) abriram espaço dentro do motion`);
        report.brollInMotion = fit.carved.length;
      }
    }
    report.themes = analysis.themes;
    if (analysis.niche) report.niche = analysis.niche;
    // Classificação narrativa (heurística): marca gancho/desenvolvimento/clímax/CTA.
    const narr = classifyNarrative(transcript.segments, meta.duration);
    report.narrative = { summary: narr.summary, hasHook: narr.hasHook, hasCta: narr.hasCta };
    if (narr.hasHook || narr.hasCta) log.info(`narrativa: ${JSON.stringify(narr.summary)}`);
    st.record({ themes: analysis.themes.length, brollMoments: analysis.brollMoments.length });
    st.onProgress(1);
  }

  // 4a. Mídias por baixo do vídeo principal (V0) + recorte + movimento, numa passada.
  let underlayFrame = null; // montado já no formato final (o reenquadramento já foi feito)
  let preUnderlayInput = null; // vídeo antes do fundo: a metade da pessoa (tela dividida) sai dele
  if (has('underlay')) {
    const st = enter('underlay');
    const blanksNow = cleanBlanks(options.videoBlanks)
      .map((b) => (cutKeep ? { start: remapTime(b.start, cutKeep), end: remapTime(b.end, cutKeep) } : b))
      .filter((b) => b.end - b.start > 0.04);
    // Formato diferente do vídeo (ex.: 16:9 → 9:16): monta o fundo, o recorte e o Transformar
    // já no quadro final, com o mesmo enquadramento da prévia (foco + zoom). Antes era tudo
    // montado no quadro do vídeo e só depois cortado para 9:16 — posição e recorte mudavam.
    const target = outputTarget(meta, { aspect: options.aspect });
    const focus = Number.isFinite(Number(options.personFocusX))
      ? { x: Number(options.personFocusX), y: Number.isFinite(Number(options.personFocusY)) ? Number(options.personFocusY) : 0.4 }
      : { x: 0.5, y: 0.4 };
    const zoom = Math.min(2.5, Math.max(1, Number(options.personZoom) || 1));
    if (target && !matchesAspect(meta, target) && !['fit', 'split'].includes(options.reframeMode)) {
      underlayFrame = { w: target.w, h: target.h, geo: faceCropGeometry(meta.width, meta.height, target.w, target.h, focus, zoom) };
    } else if (zoom > 1.001 && !['fit', 'split'].includes(options.reframeMode)) {
      // Mesmo formato, com zoom no rosto (Enquadramento): o zoom vale SÓ no vídeo principal,
      // como na prévia. Antes a etapa "Reenquadrando" vinha depois e ampliava o quadro
      // inteiro — o fundo da V0 junto (a imagem saía maior e mais alta, e o corte descia
      // sobre a cabeça).
      underlayFrame = { w: meta.width, h: meta.height, geo: faceCropGeometry(meta.width, meta.height, meta.width, meta.height, focus, zoom) };
    }
    const r = await applyUnderlay(input, work, meta, options, st.onProgress, transcript.segments, blanksNow, underlayFrame);
    if (r.applied) preUnderlayInput = input;
    input = r.output;
    trackInput = r.output;
    if (r.applied && underlayFrame) meta = { ...meta, ...(await probeSummary(input)) };
    else underlayFrame = null;
    report.underlay = { applied: r.applied, count: r.count };
    st.record(report.underlay);
    st.onProgress(1);
  }

  // 4b. Recorte (Crop) do vídeo principal — antes do zoom/movimento, como no Premiere:
  // o que foi recortado fica preto e o resto não muda de lugar.
  if (has('crop')) {
    const st = enter('crop');
    const r = await applyVideoCrop(input, work, meta, options.videoCrop, st.onProgress, options.cropRanges);
    input = r.output;
    report.crop = { applied: r.applied, ...cleanCrop(options.videoCrop), ranges: cleanCropRanges(options.cropRanges).length };
    st.record(report.crop);
    st.onProgress(1);
  }

  // 5. Movimento (zoom/pan) — sobre o vídeo base, antes de B-roll/legendas para não
  // ampliar as legendas junto. Atualiza também o trackInput (fonte limpa do reframe).
  // fonte sem o movimento: na tela dividida a metade da pessoa sai dela e recebe o mesmo
  // Transformar/zoom no tamanho da metade (como a prévia)
  let preMotionInput = null;
  let personMotion = null;
  // Formato diferente do vídeo (ex.: 16:9 → 9:16): o Transformar vale no quadro FINAL, como na
  // prévia (que mexe no vídeo já no 9:16). Antes ampliava/movia o vídeo horizontal e depois
  // cortava: a posição e o tamanho saíam diferentes do editor.
  const motionTarget = outputTarget(meta, { aspect: options.aspect });
  const motionAfterAspect = has('motion') && has('aspect') && Boolean(motionTarget) && !matchesAspect(meta, motionTarget) && options.reframeMode !== 'split';
  const runMotion = async () => {
    const st = enter('motion');
    const before = input;
    const r = await applyMotion(input, work, meta, options, st.onProgress, transcript.segments);
    if (r.output !== before) {
      preMotionInput = before;
      personMotion = { keys: options.transformKeys, windows: r.windows, intensity: options.motionIntensity };
    }
    input = r.output;
    trackInput = r.output;
    report.motion = { effect: r.motion, intensity: options.motionIntensity || 'medio', moments: r.moments, keyframes: r.keyframes, ...(motionAfterAspect ? { finalFrame: true } : {}) };
    st.record(report.motion);
    st.onProgress(1);
  };
  if (has('motion') && !motionAfterAspect) await runMotion();

  // 5b. Reenquadramento manual (zoom + foco no rosto) do VÍDEO INTEIRO — antes do B-roll,
  // para valer no vídeo todo (inclusive fora dos momentos de B-roll) e nunca cortar o
  // B-roll. Na tela dividida, a metade da pessoa usa a fonte SEM este reenquadramento
  // (preFrameInput) e aplica o mesmo foco/zoom no tamanho da metade — como na prévia.
  let preFrameInput = null;
  if (has('frame') && !underlayFrame) {
    const st = enter('frame');
    preFrameInput = input;
    const r = await applyManualFrame(input, work, meta, options, st.onProgress);
    input = r.output;
    if (r.applied) {
      meta = { ...meta, ...(await probeSummary(input)) };
      // o rastreador do formato (9:16…) olha o vídeo já ampliado — senão o recorte
      // seguiria o rosto no lugar errado
      trackInput = input;
    } else preFrameInput = null;
    report.frame = { applied: r.applied };
    st.record(report.frame);
    st.onProgress(1);
  }

  // 6-. Formato de saída (9:16, 1:1, 16:9) ANTES do B-roll, das mídias e das legendas:
  // tudo é montado no quadro final (como na prévia). Antes o B-roll era montado no vídeo
  // ainda horizontal e o corte para 9:16 levava quase todo ele embora (e desmontava a
  // tela dividida). O enquadramento segue o que o usuário escolheu.
  let aspectReframe = null;
  let preAspectInput = null; // vídeo antes do formato: a metade da pessoa na tela dividida sai dele
  if (has('aspect')) {
    const st = enter('aspect');
    const r = await convertAspect(input, work, meta, options, trackInput, st.onProgress);
    if (r.applied) {
      preAspectInput = input;
      input = r.output;
      meta = { ...meta, ...(await probeSummary(input)) };
      aspectReframe = r.reframe;
    }
    st.record({ applied: r.applied, mode: options.reframeMode || 'auto' });
    st.onProgress(1);
  }
  if (motionAfterAspect) await runMotion();

  // VSL: o rosto é achado no vídeo ANTES do B-roll (com o B-roll na tela, o rastreador achava
  // o rosto no lugar errado e o card cortava a cabeça) — só o rosto, com o tamanho dele
  let vslFocus = null;
  if (has('vsl') && vsl) {
    const s = await averageSubjectCenter(input).catch(() => null);
    vslFocus = s?.face ? { ...s.face, source: 'face' } : s ? { x: s.x, y: s.y, source: s.source } : null;
  }

  // 6. B-roll
  let brollWindows = []; // momentos do B-roll em tela dividida (timeline deste vídeo) — a legenda centraliza neles
  if (has('broll')) {
    const st = enter('broll');
    // Tela dividida: a pessoa vem da fonte sem o reenquadramento e sem o formato (recorta
    // a metade direto do vídeo original, como a prévia faz).
    // (Transformar depois do formato: a pessoa sai do vídeo de antes do formato, sem movimento)
    // Com fundo (V0): o vídeo montado já tem o zoom no rosto e o Transformar; a pessoa sai do
    // vídeo de ANTES do fundo e recebe o zoom e o Transformar uma vez só, na metade dela (como
    // a prévia). Antes saía do montado e o zoom valia duas vezes (pessoa ~25% maior).
    const personInput = preUnderlayInput || (motionAfterAspect ? preFrameInput || preAspectInput || preMotionInput : preMotionInput || preFrameInput || preAspectInput);
    const personMeta = personInput ? await probeSummary(personInput) : null;
    const underlayMotion = preUnderlayInput ? { keys: options.transformKeys, windows: [], intensity: options.motionIntensity } : null;
    // cada momento leva a frase falada em volta (o Claude escolhe a imagem pelo contexto)
    const brollAnalysis = { ...analysis, brollMoments: (analysis.brollMoments || []).map((m) => ({ ...m, text: m.text || momentText(transcript.segments, m) })) };
    const r = await insertBroll(input, work, meta, brollAnalysis, { ...options, _speech: (transcript.segments || []).map((s) => s.text || '').join(' ').slice(0, 1200), personInput, personMeta, personMotion: underlayMotion || (preMotionInput ? personMotion : null) }, st.onProgress);
    input = r.output;
    // só na tela dividida: a legenda centraliza na linha entre as duas metades
    brollWindows = r.layout && r.layout !== 'fullscreen' ? (r.items || []).map((it) => ({ start: it.start, end: it.end })) : [];
    // Corte de podcast (entrevista): com a imagem cobrindo o vídeo, a legenda empilhada dá lugar à
    // legenda pequena embaixo, como nas referências
    if (r.items?.length && Array.isArray(options.textLayers) && !brollWindows.length) {
      const so = stackOutside(options.textLayers, r.items.map((it) => ({ start: Number(it.start), end: Number(it.end) })));
      if (so.freed.length) {
        options.textLayers = so.layers;
        const back = (w) => w.khid && so.freed.some((g) => (w.start + w.end) / 2 >= g.start - 0.05 && (w.start + w.end) / 2 <= g.end + 0.05);
        transcript = { ...transcript, segments: transcript.segments.map((sg) => (sg.words?.length ? { ...sg, words: sg.words.map((w) => (back(w) ? { ...w, hidden: false } : w)) } : sg)) };
      }
    }
    // Tempos do B-roll de volta na timeline ORIGINAL (para o simulador da página inicial).
    const toOrig = (t) => (cutKeep ? unmapTime(t, cutKeep) : t);
    report.broll = {
      inserted: r.inserted,
      ...(r.inserted ? {} : { tried: r.tried ?? 0, reason: r.reason || null, source: r.source || null }),
      layout: r.layout,
      ...(r.notice ? { notice: r.notice } : {}),
      ...(report.ownBroll ? {
        own: report.ownBroll,
        ...(report.ownBroll.error && !r.inserted ? { reason: report.ownBroll.error } : {}),
        ...(report.ownBroll.by === 'ordem' ? { notice: 'Não deu para comparar os seus vídeos com a fala neste computador (faltou baixar o modelo que olha as cenas): eles entraram na ordem em que você enviou. Confira na timeline.' }
          : report.ownBroll.bad?.length ? { notice: `Não deu para ler: ${report.ownBroll.bad.slice(0, 3).join(', ')}. Os outros vídeos entraram.` } : {}),
      } : {}),
      ...(r.framing ? { framing: r.framing } : {}),
      items: (r.items || []).map((it) => ({ ...it, start: +toOrig(it.start).toFixed(3), end: +toOrig(it.end).toFixed(3) })),
    };
    st.record(report.broll);
    st.onProgress(1);
  }

  // Momentos de B-roll já na timeline final (plano travado na revisão ou o da análise).
  const brollMomentsFinal = () => {
    const plan = Array.isArray(options.brollPlan) && options.brollPlan.length ? options.brollPlan.filter((p) => !p.remove) : null;
    return plan || analysis.brollMoments || [];
  };
  const transitionAtCuts = () => ['cuts', 'both'].includes(options.transitionAt);
  const transitionAtBroll = () => (options.transitionAt || 'broll') !== 'cuts';

  // 5y. Reel VSL: câmera (punch, tela dividida com o card, gancho com glitch), no formato final.
  if (has('vsl') && vsl) {
    const st = enter('vsl');
    const focus = vslFocus;
    const r = await applyVslCamera(input, work, meta, vsl, focus, st.onProgress);
    input = r.output;
    st.record({ splits: vsl.splits.length, focus: focus ? focus.source : 'centro' });
    st.onProgress(1);
  }

  // 5z. Efeitos de vídeo nos momentos (P&B, retrô, desfoque…) — no vídeo e no B-roll,
  // ANTES das mídias por cima (logo, PiP), das legendas e dos textos: nenhum deles é
  // pintado nem desfocado (como os efeitos do CapCut, que valem para o que está embaixo).
  if (has('vfx') && options.fxMoments?.length) {
    const st = enter('vfx');
    const r = await applyVideoFx(input, work, meta, options.fxMoments, st.onProgress);
    if (r.applied) input = r.output;
    report.videoFx = { count: r.count, effects: options.fxMoments.map((m) => m.effect) };
    st.record(report.videoFx);
    st.onProgress(1);
  }

  // 6-. Mídias do usuário (imagens/vídeos/músicas próprias) — por baixo das legendas.
  if (has('usermedia')) {
    const st = enter('usermedia');
    // cenas do motion explicativo: desenhadas agora, no tamanho final, e entram como vídeo
    if (Array.isArray(options.motionScenes) && options.motionScenes.length) {
      const layers = await explainerLayers(options.motionScenes, meta, work, (p) => st.onProgress(p * 0.5), input);
      options.userMedia = [...(options.userMedia || []), ...layers];
    }
    const r = await applyUserMedia(input, work, meta, options, st.onProgress);
    if (r.applied) {
      input = r.output;
      meta = { ...meta, ...(await probeSummary(input)) };
    }
    report.userMedia = { applied: r.applied, visual: r.visual, audio: r.audio };
    st.record(report.userMedia);
    st.onProgress(1);
  }

  // 5c. Texto atrás da pessoa: a palavra-chave gigante no fundo, a pessoa na frente (antes da
  // legenda, que continua por cima). Fora das cenas de motion e do B-roll.
  if (has('behind')) {
    const st = enter('behind');
    try {
      const exclude = [...brollWindows, ...(Array.isArray(options.motionScenes) ? options.motionScenes.map((s) => ({ start: s.start, end: s.end })) : [])];
      const cur = { ...meta, ...(await probeSummary(input)) };
      const r = await applyTextBehind(input, work, cur, transcript.segments, { exclude }, st.onProgress);
      if (r) {
        input = r.output;
        report.textBehind = { count: r.items.length, words: r.items.map((x) => x.text), ...(r.skipped ? { skipped: r.skipped } : {}) };
      }
    } catch (e) {
      // efeito extra: se falhar, o vídeo segue sem ele (não derruba o job)
      log.warn(`texto atrás da pessoa: ${e.message}`);
      report.textBehind = { count: 0, skipped: 'falhou ao recortar a pessoa' };
    }
    st.record(report.textBehind || { count: 0 });
    st.onProgress(1);
  }

  // 6. Legendas (transcrição sincronizada)
  let captionStyle = null; // o estilo usado também decide os sons da legenda (6b)
  let textsDone = false; // textos livres já queimados junto com as legendas
  let cueSegments = null; // a legenda no tempo do vídeo final (vira .srt/.vtt/.txt no fim)
  if (has('captions')) {
    const st = enter('captions');
    const style = {
      template: options.captionTemplate || 'clean',
      color: options.captionColor || 'white',
      font: options.captionFont || 'auto', // tipografia (auto = padrão do estilo)
      animation: options.captionAnimation || 'auto', // animação de entrada do texto
      background: options.captionBackground || 'auto', // sombra | caixa | sem sombra
      position: options.captionPosition || 'auto', // topo | meio | embaixo
      safeZone: options.captionSafeZone !== false, // fora dos botões do Reels/TikTok (vertical)
      mode: options.captionMode, // compat legado
      fontScale: options.captionScale || 1,
      highlight: options.captionHighlight === true, // destacar a palavra falada (padrão: não)
      highlightStyle: options.captionHighlightStyle, // cor | caixa | maior | brilho | sublinhado
      keys: options.captionKeys === 'todas' ? 'todas' : 'ritmo', // som de tecla: ritmo de digitação ou toda palavra
      lines: options.captionLines, // 1 ou 2 linhas por legenda
      maxChars: options.captionMaxChars, // caracteres por linha (0 = automático)
      posX: options.captionX, // posição livre arrastada na prévia (0–1), vale para todas as frases
      posY: options.captionY,
      fontStyle: options.captionFontStyle, // estilo da fonte (Regular, Itálico, Black…)
      customFont: options.captionFontFile ? { family: options.captionFontFamily, file: options.captionFontFile } : null, // fonte própria
      italic: options.captionItalic === true, // itálico inclinado (fonte sem arquivo itálico)
      underline: options.captionUnderline === true,
      textCase: options.captionCase, // auto | upper | lower | normal
      letterSpacing: options.captionSpacing, // espaçamento entre as letras (em)
      shadowMode: options.captionShadow, // sombra: auto (do estilo) | off | on
      shadowSize: options.captionShadowSize,
      shadowOpacity: options.captionShadowOpacity,
      shadowBlend: options.captionShadowBlend, // sombra projetada (como no Photoshop)
      shadowColor: options.captionShadowColor,
      shadowAngle: options.captionShadowAngle,
      shadowDistance: options.captionShadowDistance,
      shadowSpread: options.captionShadowSpread,
      shadowBlur: options.captionShadowBlur,
      minDuration: options.captionMinDuration, // duração mínima de cada legenda (s)
      gap: options.captionGap, // intervalo entre legendas (s)
      noPunct: options.captionNoPunct === true, // remover pontuação
      // tela dividida com B-roll: a legenda vai para o meio (na linha entre as metades)
      centerWindows: options.captionBrollCenter !== false ? brollWindows : [],
    };
    captionStyle = style;
    // Tradução opcional: só muda o texto queimado; a transcrição do editor segue no original.
    let captionTranscript = withExtraCaptions(visibleCaptions(transcript), options.extraCaptions);
    let translation = null;
    if (options.captionLanguage) {
      try {
        captionTranscript = await translateTranscript(captionTranscript, options.captionLanguage, {
          anthropicKey: options.anthropicKey || config.analyze.anthropicKey,
          model: config.analyze.model,
          anthropicWorkspaceId: config.analyze.anthropicWorkspaceId,
          // app de PC sem chave: a IA da conta do site traduz
          ...(!(options.anthropicKey || config.analyze.anthropicKey) ? remoteLlm(job.id) : {}),
        });
        translation = { language: options.captionLanguage };
      } catch (err) {
        log.warn(`tradução das legendas falhou (${err.message}); mantendo o idioma original`);
        translation = { language: options.captionLanguage, skipped: err.message };
      }
    }
    cueSegments = captionTranscript.segments;
    // os textos livres entram na mesma passada (por cima das legendas, como antes)
    const tVf = has('texts') ? await textsVf(work, meta, options.textLayers) : null;
    const before = input;
    const r = await burnCaptions(input, work, meta, captionTranscript, style, st.onProgress, tVf);
    input = r.output;
    if (tVf && r.output !== before) textsDone = true;
    report.captions = { segments: r.count, template: style.template, color: style.color, ...(translation ? { translation } : {}) };
    st.record(report.captions);
  }

  // 6-b. Textos livres (modelos de texto da timeline), por cima das legendas.
  if (has('texts')) {
    const st = enter('texts');
    const r = textsDone ? { output: input, count: options.textLayers.length } : await burnTexts(input, work, meta, options.textLayers, st.onProgress);
    input = r.output;
    report.texts = { count: r.count, ...(textsDone ? { withCaptions: true } : {}) };
    st.record(report.texts);
    st.onProgress(1);
  }

  // 6-c. Elementos por cima de tudo (objetos 3D e rabiscos das cenas de motion).
  if (has('elements')) {
    const st = enter('elements');
    const r = await applyUserMedia(input, work, meta, options, st.onProgress, { above: true });
    if (r.applied) input = r.output;
    report.elements = { applied: r.applied, count: r.visual };
    st.record(report.elements);
    st.onProgress(1);
  }

  // 6a. Logo do Brand Kit num canto (depois do formato final e das legendas).
  // 6a. Headline: título fixo no topo (ou meio/embaixo), do começo até N s ou o vídeo todo.
  if (has('headline')) {
    const st = enter('headline');
    const r = await burnHeadline(input, work, meta, options.headline, st.onProgress);
    input = r.output;
    report.headline = { text: options.headline.text, seconds: options.headline.seconds };
    st.onProgress(1);
  }

  if (has('watermark')) {
    const st = enter('watermark');
    const r = await applyWatermark(input, work, meta, options, st.onProgress);
    if (r.applied) input = r.output;
    report.watermark = { applied: r.applied, position: options.watermark?.position };
    st.onProgress(1);
  }

  // 6b. Efeitos sonoros: o tipo escolhido (biblioteca de SFX) nas entradas de B-roll,
  // nos punch-ins do zoom dinâmico e nas transições dos cortes, mais os efeitos
  // colocados à mão na timeline. (Sem "bip" nas legendas: a cada frase cansava.)
  if (has('sfx')) {
    const st = enter('sfx');
    const events = [];
    const pick = (v, def) => (v === undefined || v === null || v === '' ? def : v);
    if (options.soundEffects === true) {
      const brollType = pick(options.sfxBrollType, 'whoosh');
      const zoomType = pick(options.sfxZoomType, 'whoosh');
      const cutType = pick(options.sfxCutType, 'none');
      if (has('broll') && brollType !== 'none') {
        for (const m of brollMomentsFinal()) events.push({ t: m.start, type: brollType });
      }
      if (report.motion?.moments && zoomType !== 'none') {
        for (const [a] of dynamicZoomWindows(transcript.segments, meta, options.zoomMoments)) events.push({ t: a, type: zoomType });
      }
      if (cutType !== 'none') for (const t of joins) events.push({ t, type: cutType });
    }
    // Sons da legenda: tecla a cada palavra (estilo Premium) e nas palavras com ênfase.
    if (options.soundEffects === true && captionStyle) events.push(...captionSfxEvents(transcript.segments, captionStyle));
    // Dois efeitos automáticos quase juntos viram ruído: mantém um a cada 0,8 s no mínimo
    // (as teclas ficam todas — são curtinhas e marcam cada palavra).
    events.sort((x, y) => x.t - y.t);
    const kept = [];
    for (const e of events) {
      const prev = e.type === 'tick' ? null : [...kept].reverse().find((k) => k.type !== 'tick');
      if (prev && e.t - prev.t < 0.8) continue;
      kept.push(e);
    }
    events.length = 0;
    events.push(...kept);
    // Efeitos colocados à mão na timeline entram sempre, do jeito que foram colocados.
    for (const m of options.sfxMoments || []) {
      // som da biblioteca online: baixa (cache) e entra como arquivo
      let file = null;
      if (m.url) {
        file = await onlineSfxFile(m.url, config.paths.cache).catch((err) => { log.warn(`som online: ${err.message}`); return null; });
        if (!file) continue;
      }
      events.push({ t: m.t, type: m.type, ...(file ? { file, online: m.src || 'online', ...(m.credit ? { credit: m.credit } : {}) } : {}), ...(m.volume != null ? { volume: m.volume } : {}), ...(m.pitch ? { pitch: m.pitch } : {}) });
    }
    // Cortes de cena da própria imagem (não só os da remoção de silêncio) que ficaram sem som
    let sceneAdded = 0;
    if (options.sfxSceneCuts === true) {
      const cuts = await detectSceneCuts(input).catch(() => []);
      const add = sceneCutEvents(cuts, events, { type: SFX_LIBRARY[options.sfxCutType] ? options.sfxCutType : 'whoosh', dur: meta.duration });
      events.push(...add);
      sceneAdded = add.length;
    }
    // Sons reais (Openverse): busca gravações livres, escuta e encaixa o pico de cada uma no
    // instante do evento; o que não achar fica com o som do catálogo.
    let real = null;
    if (options.sfxReal === true && events.length) {
      try {
        real = await realizeSfxEvents(events, SFX_LIBRARY, config.paths.cache);
        events.length = 0;
        events.push(...real.events);
      } catch (err) {
        log.warn(`sons reais: ${err.message}`);
      }
    }
    // cada efeito no início de um quadro; a fala (palavras que ficaram) diz onde os efeitos abaixam
    const snapped = snapEvents(events, meta.fps);
    events.length = 0;
    events.push(...snapped);
    const duckWindows = options.sfxVoiceSafe === false ? [] : speechWindows(transcript?.segments);
    const before = input;
    const r = await applySoundEffects(input, work, meta, events, { ...options, sfxDuckWindows: duckWindows }, st.onProgress);
    if (r.applied) input = r.output;
    report.sfx = { count: r.count, byType: r.byType || {}, ...(real ? { real: { used: real.used, byKind: real.byKind, credits: real.credits, missing: real.missing } } : {}) };
    // conferência: onde cada efeito bateu de verdade e se o original passou intacto
    if (r.applied && r.stem) {
      sfxStemFile = r.stem;
      try {
        const placed = (r.events || []).filter((e) => e.type !== 'tick');
        const sync = syncReport(placed, await measureSfxPeaks(r.stem, placed, work), meta.fps);
        const keep = await measurePreservation(before, r.output, r.stem, work).catch(() => null);
        report.sfx.design = {
          onFrame: sync.onFrame, worstFrames: sync.worstFrames, measuredSolo: sync.measuredSolo, fps: sync.fps,
          rows: sync.rows.slice(0, 80), credits: sfxCreditLines(sync.rows), sceneCuts: sceneAdded,
          voiceSafe: duckWindows.length > 0, speechWindows: duckWindows.length, ...(keep ? { original: keep } : {}),
        };
      } catch (err) {
        log.warn(`relatório dos efeitos: ${err.message}`);
      }
    }
    st.record(report.sfx);
    st.onProgress(1);
  }

  // Audiograma (onda do áudio na tela): depois dos efeitos sonoros, com o som final
  if (has('audiogram')) {
    const st = enter('audiogram');
    const r = await applyAudiogram(input, work, meta, options.audiogram, st.onProgress);
    if (r.applied) input = r.output;
    report.audiogram = { applied: r.applied, style: options.audiogram?.style };
    st.onProgress(1);
  }

  // 7. Color grade: só decide o filtro aqui; ele é aplicado no render final, na
  // mesma passada (uma recodificação do vídeo inteiro a menos).
  let colorVf = null;
  if (has('color')) {
    const st = enter('color');
    // mede no vídeo limpo: com as cenas de motion, B-roll e efeitos escuros, a correção clareava tudo
    const r = await colorFilter(trackInput || input, options);
    colorVf = r.vf;
    report.color = { look: r.look, ai: r.ai || null };
    st.record({ look: r.look });
    st.onProgress(1);
  }

  // 7b. Capa (JPG para baixar e, se pedido, nos primeiros instantes do vídeo): o quadro
  // escolhido do vídeo limpo (sem legendas), com a mesma cor e o título por cima.
  let coverFile = null;
  if (options.cover) {
    try {
      const c = options.cover;
      const dims = outputTarget(meta, options) || { w: meta.width, h: meta.height };
      const tCut = cutKeep ? remapTime(c.t, cutKeep) : c.t;
      coverFile = path.join(job.outputsDir, `${job.id}_cover.jpg`);
      await makeCover(trackInput, path.join(work, 'capa'), {
        t: tCut, W: dims.w, H: dims.h, fx: c.fx, preVf: colorVf || '',
        text: c.text, headline: options.headline, position: c.position,
      }, coverFile);
      report.cover = { file: path.basename(coverFile), intro: c.intro, t: c.t };
      log.ok(`capa gerada (${dims.w}x${dims.h}${c.intro ? ', no início do vídeo' : ''})`);
    } catch (err) {
      coverFile = null;
      log.warn(`capa não gerada: ${err.message}`);
    }
  }

  // 8. Render final
  {
    const st = enter('render');
    // Transições (cortes e/ou B-roll) entram na mesma passada da cor.
    const points = [];
    if (transitionAtCuts()) points.push(...joins);
    if (transitionAtBroll() && has('broll')) for (const m of brollMomentsFinal()) points.push(m.start, m.end);
    const tVf = transitionVf(options.transition, points, meta.duration);
    if (tVf) report.transition = { type: options.transition, at: options.transitionAt || 'broll' };
    // Transições manuais (como no CapCut): cada uma num ponto escolhido, com o seu tipo.
    const manual = Array.isArray(options.transitions) ? options.transitions : [];
    // agrupadas por tipo e duração (cada transição pode ter a sua, como no CapCut)
    const byType = {};
    for (const tr of manual) (byType[`${tr.type}|${tr.dur || ''}`] ||= []).push(tr.t);
    const mVf = Object.entries(byType).map(([k, pts]) => { const [type, d] = k.split('|'); return transitionVf(type, pts, meta.duration, Number(d) > 0 ? Number(d) / 2 : null); }).filter(Boolean);
    const camVf = motionTransitionVf(manual.map((tr) => ({ t: tr.t, type: tr.type, half: Number(tr.dur) > 0 ? Number(tr.dur) / 2 : null })), meta, meta.duration);
    if (camVf) mVf.unshift(camVf);
    if (manual.length) report.transitions = manual.length;
    const vf = [colorVf, tVf, ...mVf].filter(Boolean).join(',') || null;
    const r = await finalRender(input, job.outputsDir, job.id, meta, { ...options, trackInput, colorVf: vf, reframe: aspectReframe, coverFile: options.cover?.intro ? coverFile : null }, st.onProgress);
    // Volume padrão no vídeo final (a mistura toda: fala, música, efeitos, B-roll): −14 LUFS
    // para as redes, medido em 2 passadas e sem recodificar a imagem. 'off' mantém como está.
    {
      const loudOpt = vsl && options.loudness === 'off' ? 'social' : options.loudness || 'social';
      try {
        const loud = await normalizeLoudness(r.output, work, await probeSummary(r.output), loudOpt);
        if (loud.applied) await fs.promises.copyFile(loud.output, r.output);
        if (loud.before) report.loudness = { target: loud.target.I, before: loud.before.I, peakBefore: loud.before.TP, applied: loud.applied };
      } catch (err) { log.warn(`não deu para ajustar o volume final: ${err.message}`); }
    }
    // WAV só com os efeitos, ao lado do MP4 (mesma duração, mesmo ganho do volume final)
    const sfxTrack = sfxStemFile
      ? await exportSfxStem(sfxStemFile, job, options, meta, report.loudness).catch((err) => { log.warn(`WAV dos efeitos: ${err.message}`); return null; })
      : null;
    if (sfxTrack?.skipped && report.sfx?.design) report.sfx.design.stemSkipped = sfxTrack.skipped;
    // Exportar só o vídeo (sem som) ou só o áudio (MP3), como no Premiere
    const streamsOut = await exportStreams(r.output, job, options.streams, meta)
      .catch((err) => { log.warn(`não deu para separar vídeo/áudio: ${err.message}`); return null; });
    if (streamsOut?.sizeBytes && options.streams === 'video') r.sizeBytes = streamsOut.sizeBytes;
    const outMeta = await probeSummary(r.output).catch(() => ({}));
    // Legenda em arquivo (.srt/.vtt/.txt), no tempo do vídeo final (com a velocidade)
    const captionFiles = await writeCaptionFiles(job, cueSegments || withExtraCaptions(visibleCaptions(transcript), options.extraCaptions)?.segments, options, meta)
      .catch((err) => { log.warn(`não deu para gerar a legenda em arquivo: ${err.message}`); return null; });
    report.output = { ...(captionFiles ? { captionFiles } : {}), ...(sfxTrack?.file ? { sfxTrack: sfxTrack.file, sfxTrackBytes: sfxTrack.sizeBytes } : {}), ...(streamsOut?.audioFile ? { audioFile: streamsOut.audioFile, audioBytes: streamsOut.sizeBytes } : {}), ...(options.streams === 'video' && streamsOut ? { streams: 'video' } : {}), file: `${job.id}.mp4`, aspect: r.aspect, sizeBytes: r.sizeBytes, reframe: r.reframe, width: outMeta.width || null, height: outMeta.height || null, speed: options.speed && options.speed !== 1 ? options.speed : undefined, duration: outMeta.duration || null };
    st.record({ aspect: r.aspect });
    st.onProgress(1);
  }

  // Guarda a transcrição da timeline original + o id da fonte, para o resultado
  // oferecer "Ajustar na timeline" depois de qualquer modo (auto/render).
  if (editorTranscript?.segments?.length) {
    report.editorTranscript = { provider: editorTranscript.provider, language: editorTranscript.language, segments: editorTranscript.segments };
    // Vídeo original: o do próprio job, ou (render da timeline) o da transcrição editada.
    report.sourceId = job.sourceId || job.id;
  }

  emit({ progress: 100, stage: 'done', stageLabel: 'Concluído' });
  log.ok(`pipeline (${mode}) concluído para job ${job.id}`);
  return report;
}

/**
 * O WAV só com os efeitos na pasta de saída, alinhado com o MP4 final: a mesma velocidade geral
 * e o mesmo ganho do volume final. Com velocidade por trecho ou congelar quadro o tempo deixa de
 * bater, então não sai (e o relatório diz). → { file, sizeBytes } | { skipped } | null
 */
async function exportSfxStem(stem, job, options, meta, loudness) {
  const speed = speedFilters(options.speed, meta.fps);
  if (retimePieces(options.speedRanges, options.freezes, meta.duration, speed ? speed.k : 1)) {
    return { skipped: 'velocidade por trecho ou congelar quadro: o WAV dos efeitos não acompanharia o vídeo' };
  }
  const af = [];
  if (speed?.af) af.push(speed.af);
  if (loudness?.applied && Number.isFinite(loudness.target) && Number.isFinite(loudness.before)) {
    af.push(`volume=${Math.max(-30, Math.min(30, loudness.target - loudness.before)).toFixed(2)}dB`);
  }
  const file = `${job.id}_efeitos.wav`;
  const out = path.join(job.outputsDir, file);
  await runFfmpeg(['-i', stem, ...(af.length ? ['-af', af.join(',')] : []), '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', '-y', out], { label: 'WAV dos efeitos' });
  return { file, sizeBytes: (await fs.promises.stat(out)).size };
}

/**
 * Exportar só o vídeo ('video': tira o som do MP4) ou só o áudio ('audio': grava um MP3 ao
 * lado do MP4). → { sizeBytes, audioFile? } ou null quando não há o que separar.
 */
async function exportStreams(output, job, streams, meta) {
  if (streams === 'video') {
    if (!meta.hasAudio) return null;
    const tmp = path.join(job.outputsDir, `${job.id}.noaudio.mp4`);
    await runFfmpeg(['-i', output, '-map', '0:v:0', '-c', 'copy', '-movflags', '+faststart', '-y', tmp], { label: 'só vídeo' });
    await fs.promises.rename(tmp, output);
    return { sizeBytes: (await fs.promises.stat(output)).size };
  }
  if (streams === 'audio') {
    if (!meta.hasAudio) throw new Error('o vídeo não tem áudio');
    // o MP4 continua (prévia no app); o arquivo exportado é o MP3
    const file = `${job.id}.mp3`;
    const out = path.join(job.outputsDir, file);
    await runFfmpeg(['-i', output, '-vn', '-c:a', 'libmp3lame', '-b:a', '192k', '-y', out], { label: 'só áudio' });
    return { audioFile: file, sizeBytes: (await fs.promises.stat(out)).size };
  }
  return null;
}

/**
 * Grava a legenda do vídeo final em .srt, .vtt e .txt na pasta de saída (para subir nas
 * redes ou abrir no Premiere). Os tempos já estão no vídeo final; aqui entra a velocidade
 * (geral e por trecho / congelar). → { srt, vtt, txt, count } ou null sem fala.
 */
async function writeCaptionFiles(job, segments, options, meta) {
  if (!segments?.length) return null;
  const k = speedFilters(options.speed, meta.fps)?.k || 1;
  const pieces = retimePieces(options.speedRanges, options.freezes, meta.duration, k);
  const mapT = pieces ? (t) => retimeTime(t, pieces) : (t) => t / k;
  const cues = captionCues(segments, { lines: options.captionLines === 1 ? 1 : 2, maxChars: Number(options.captionMaxChars) > 0 ? Number(options.captionMaxChars) : 42, mapT });
  if (!cues.length) return null;
  const files = { srt: `${job.id}.srt`, vtt: `${job.id}.vtt`, txt: `${job.id}.txt` };
  await fs.promises.writeFile(path.join(job.outputsDir, files.srt), toSrt(cues), 'utf8');
  await fs.promises.writeFile(path.join(job.outputsDir, files.vtt), toVtt(cues), 'utf8');
  await fs.promises.writeFile(path.join(job.outputsDir, files.txt), toTxt(cues), 'utf8');
  return { ...files, count: cues.length };
}

/** Escolhe o que fica no vídeo curto e marca o resto como removido. */
async function shortStory(transcript, meta, options) {
  const story = await selectStory(transcript, meta, options, llmConfig(options));
  if (!story) return { transcript, report: null };
  return {
    transcript: markStory(transcript, story.parts),
    report: { target: story.target, seconds: story.seconds, parts: story.parts.length, title: story.title, summary: story.summary, by: story.by },
  };
}

/**
 * Limpeza da fala: 1) heurística SEMPRE (muletas, repetições, gagueiras, frases refeitas;
 * em "forte" fica mais agressiva); 2) IA por cima (Claude com a chave do usuário ou do
 * servidor; sem ela, o Llama da Groq): frases refeitas, erros corrigidos e falsos começos
 * sutis, preservando o que a heurística marcou. Falha da IA → fica a heurística.
 */
export async function cleanSpeech(transcript, options = {}, ctx = {}) {
  const h = markFillers(transcript, { aggressive: options.cutStrength === 'forte' });
  let cleaned = h;
  let method = 'heurística';
  let total = h.removedCount;
  const aiKey = options.anthropicKey || config.analyze.anthropicKey;
  // App de PC sem chave de IA: a correção da fala é feita pela IA da conta do site.
  const remoteToken = !aiKey && !config.analyze.groqKey && config.account.server ? jobAccountToken(ctx.jobId) : '';
  if (options.cleanAI !== false && (aiKey || config.analyze.groqKey || remoteToken)) {
    try {
      const ai = await cleanupWithLLM(h, {
        anthropicKey: aiKey,
        model: config.analyze.model,
        anthropicWorkspaceId: config.analyze.anthropicWorkspaceId,
        groqKey: config.analyze.groqKey,
        groqModel: config.analyze.groqModel,
        remoteServer: config.account.server,
        remoteToken,
      });
      cleaned = ai;
      method = `heurística + IA (${ai.llm})`;
      total = h.removedCount + ai.removedCount; // a IA conta só as NOVAS
    } catch (err) {
      log.warn(`limpeza por IA falhou (${err.message}); mantendo heurística`);
    }
  }
  if (total) log.info(`limpeza automática (${method}): ${total} palavras marcadas`);
  const { removedCount, llm, ...rest } = cleaned;
  return { transcript: rest, report: { removed: total, method } };
}
