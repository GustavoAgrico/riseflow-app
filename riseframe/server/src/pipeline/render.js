import { retimePieces, retimeGraph, retimedDuration } from './retime.js';
import path from 'node:path';
import fs from 'node:fs/promises';
import { runFfmpeg, x264Fast, x264Final } from './ffmpeg.js';
import { faceCropGeometry } from './broll.js';
import { geoVf } from './frame.js';
import { smartReframeVf, TARGETS } from './reframe.js';
import { PODCAST_STYLES } from '../../../shared/podcastCut.js';
import { makeLogger } from '../logger.js';

const log = makeLogger('render');

const RESIZE = { original: null, ...TARGETS };

// Qualidade de exportação (Premium): lado MENOR do quadro final, em pixels.
export const QUALITIES = { 720: 720, 1080: 1080, 2160: 2160 };
const even = (x) => Math.max(2, Math.round(x / 2) * 2);

/**
 * Tamanho do quadro final: o do formato (9:16 → 1080×1920…) ou o do vídeo (original),
 * levado à qualidade pedida (720p/1080p/4K, pelo lado menor). Null = sem mudança. Puro.
 */
export function outputTarget(meta, options = {}) {
  const base = RESIZE[options.aspect || 'original'] || null;
  const q = QUALITIES[options.quality];
  if (!q) return base;
  const w0 = base ? base.w : meta?.width;
  const h0 = base ? base.h : meta?.height;
  if (!w0 || !h0) return base;
  const s = q / Math.min(w0, h0);
  return { w: even(w0 * s), h: even(h0 * s) };
}

/**
 * Ampliação com melhoria: escala Lanczos e, quando aumenta bastante, uma redução leve
 * de ruído antes (para não ampliar o chuvisco) e nitidez depois. Puro.
 */
export function upscaleVf(fromW, toW, W, H) {
  const k = fromW ? toW / fromW : 1;
  if (k > 1.25) return `hqdn3d=1.5:1.5:4:4,scale=${W}:${H}:flags=lanczos,unsharp=5:5:0.6:3:3:0`;
  return `scale=${W}:${H}:flags=lanczos`;
}

/** Trechos com Ajustar (Fit): [{ start, end }] válidos, ordenados. Puro. */
export function cleanFitRanges(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((r) => ({ start: Number(r?.start), end: Number(r?.end) }))
    .filter((r) => Number.isFinite(r.start) && Number.isFinite(r.end) && r.start >= 0 && r.end - r.start >= 0.05)
    .map((r) => ({ start: +r.start.toFixed(3), end: +r.end.toFixed(3) }))
    .sort((a, b) => a.start - b.start)
    .slice(0, 200);
}

/**
 * Ajustar (Fit) nos trechos: ali o vídeo entra INTEIRO no formato, com faixas pretas (como o
 * Fit do Premiere); no resto, o enquadramento normal (vf). null quando não dá para montar.
 */
export function withFitRanges(vf, ranges, W, H) {
  const list = cleanFitRanges(ranges);
  if (!list.length || /[;[]/.test(vf)) return null;
  const en = list.map((r) => `between(t,${r.start.toFixed(3)},${r.end.toFixed(3)})`).join('+');
  return `split=2[fita][fitb];[fita]${vf}[fitc];[fitb]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,format=yuv420p[fitf];[fitc][fitf]overlay=0:0:enable='${en}',format=yuv420p`;
}

/** O vídeo já está na proporção do formato pedido? */
export function matchesAspect(meta, target) {
  return Boolean(target && meta?.width && meta?.height && Math.abs(meta.width / meta.height - target.w / target.h) < 0.01);
}

/**
 * Filtro que leva o vídeo ao formato pedido, conforme o enquadramento escolhido:
 *  - 'auto'   segue o rosto/sujeito (tracking); sem tracking, recorte central;
 *  - 'manual' recorte fixo no ponto escolhido pelo usuário (personFocusX/Y, já
 *             considerando o zoom do reenquadramento, se houve);
 *  - 'fit'    vídeo INTEIRO, sem cortar nada, com fundo desfocado (estilo Reels);
 *  - 'split'  tela dividida para duas pessoas (podcast), uma em cada metade, cada uma
 *             no próprio rosto; com uma pessoa só, segue o rosto como no 'auto'.
 * @returns {Promise<{vf:string, reframe:object}>}
 */
export async function aspectVf(input, meta, target, options = {}, trackInput = input) {
  const mode = ['manual', 'fit', 'split'].includes(options.reframeMode) ? options.reframeMode : 'auto';
  const { w: W, h: H } = target;
  if (mode === 'fit') {
    return {
      vf: `split[rfa][rfb];[rfa]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=28:2,eq=brightness=-0.06[rfbg];` +
        `[rfb]scale=${W}:${H}:force_original_aspect_ratio=decrease,setsar=1[rffg];[rfbg][rffg]overlay=(W-w)/2:(H-h)/2,setsar=1,format=yuv420p`,
      reframe: { tracked: false, axis: null, source: 'fit' },
    };
  }
  if (mode === 'manual' && Number.isFinite(Number(options.personFocusX))) {
    let focus = { x: Number(options.personFocusX), y: Number.isFinite(Number(options.personFocusY)) ? Number(options.personFocusY) : 0.4 };
    // Se o vídeo já foi ampliado no ponto (reenquadramento), o ponto mudou de lugar.
    const zoom = Math.min(3, Math.max(1, Number(options.personZoom) || 1));
    if (zoom > 1.001) {
      const z = faceCropGeometry(meta.width, meta.height, meta.width, meta.height, focus, zoom);
      focus = { x: (focus.x * z.scaledW - z.cropX) / meta.width, y: (focus.y * z.scaledH - z.cropY) / meta.height };
    }
    const g = faceCropGeometry(meta.width, meta.height, W, H, focus, 1);
    return {
      vf: `${geoVf(meta.width, meta.height, g, W, H)},format=yuv420p`,
      reframe: { tracked: false, axis: null, source: 'manual' },
    };
  }
  if (options.reframeTrack !== false || mode === 'split') {
    const smart = await smartReframeVf(input, meta, target, trackInput, { split: mode === 'split', swap: Boolean(options.splitSwap), reactions: options.kinetic === true && options.kineticTheme === 'podcast' && PODCAST_STYLES[options.podcastStyle]?.reactions === true });
    if (smart) return smart;
  }
  return {
    vf: [`scale=${W}:${H}:force_original_aspect_ratio=increase`, `crop=${W}:${H}`, 'setsar=1', 'format=yuv420p'].join(','),
    reframe: { tracked: false, axis: null, source: 'center' },
  };
}

/**
 * Passa o vídeo para o formato de saída ANTES das legendas: assim a legenda é desenhada
 * já no quadro final (9:16, 1:1…) e nunca sai cortada nas laterais.
 * @returns {Promise<{output:string, applied:boolean, reframe:object|null}>}
 */
export async function convertAspect(input, work, meta, options, trackInput, onProgress) {
  const target = outputTarget(meta, options);
  if (!target) return { output: input, applied: false, reframe: null };
  // Já no formato: só muda se a qualidade pedida pede outro tamanho (aí amplia ANTES das
  // legendas, para elas serem desenhadas nítidas na resolução final).
  const sameSize = meta.width === target.w && meta.height === target.h;
  if (matchesAspect(meta, target) && (sameSize || !QUALITIES[options.quality])) return { output: input, applied: false, reframe: null };
  let vf;
  let reframe = null;
  if (matchesAspect(meta, target)) {
    vf = `${upscaleVf(meta.width, target.w, target.w, target.h)},setsar=1,format=yuv420p`;
  } else {
    ({ vf, reframe } = await aspectVf(input, meta, target, options, trackInput || input));
    const fit = withFitRanges(vf, options.fitRanges, target.w, target.h);
    if (fit) vf = fit;
    // Fonte bem menor que o quadro final (ex.: 464p → 4K): limpa o ruído antes e dá nitidez depois.
    const k = Math.min(target.w / meta.width, target.h / meta.height);
    if (QUALITIES[options.quality] && k > 1.25 && !['fit', 'split'].includes(options.reframeMode)) vf = `hqdn3d=1.5:1.5:4:4,${vf},unsharp=5:5:0.6:3:3:0`;
  }
  const output = path.join(work, 'aspect.mp4');
  const args = ['-i', input, '-vf', vf, ...x264Fast()];
  if (meta.hasAudio) args.push('-c:a', 'copy');
  args.push('-movflags', '+faststart', '-y', output);
  await runFfmpeg(args, { label: 'formato', totalDuration: meta.duration, onProgress });
  log.ok(`formato ${options.aspect || 'original'} ${target.w}x${target.h}${reframe ? ` (${reframe.source}${reframe.tracked ? ', tracking' : ''})` : ''}`);
  return { output, applied: true, reframe };
}

/**
 * Render final: normaliza para o formato de saída escolhido e gera um MP4 web-ready
 * (yuv420p + faststart). Quando o formato exige reframe e `reframeTrack` está ligado,
 * segue o sujeito (rosto/movimento) com crop dinâmica; senão, crop central.
 * `options.colorVf` (opcional) é aplicado antes, na mesma passada — evita recodificar
 * o vídeo inteiro só para a cor.
 * @returns {Promise<{output:string, aspect:string, sizeBytes:number, reframe:object|null}>}
 */
/**
 * Filtros de velocidade (k× mais rápido/lento): vídeo com `setpts` (mantendo o fps) e
 * áudio com `atempo` (sem mudar o tom). Null quando a velocidade é normal. Puro.
 */
export function speedFilters(speed, fps) {
  const k = Number(speed);
  if (!Number.isFinite(k) || k <= 0 || Math.abs(k - 1) < 0.01) return null;
  const f = Math.max(0.5, Math.min(2, k));
  const rate = Number(fps) > 0 ? Math.round(Number(fps) * 1000) / 1000 : 30;
  return { k: f, vf: `setpts=PTS/${f},fps=${rate}`, af: `atempo=${f}` };
}

/** Quadros por segundo aceitos na exportação (0 = o do vídeo gravado). */
export const EXPORT_FPS = [24, 25, 30, 50, 60, 120];

/**
 * Filtro de fps da exportação: abaixo do gravado descarta quadros (fps); acima, cria os
 * quadros que faltam misturando os vizinhos (framerate) — fica mais fluido, mas não
 * inventa movimento que a câmera não gravou. Null = mantém o fps do vídeo. Puro.
 */
export function fpsVf(fps, srcFps) {
  const n = Number(fps);
  if (!EXPORT_FPS.includes(n)) return null;
  const src = Number(srcFps) || 30;
  if (Math.abs(n - src) < 0.5) return null;
  return n > src ? `framerate=fps=${n}` : `fps=${n}`;
}

export async function finalRender(input, outputsDir, jobId, meta, options, onProgress) {
  const aspect = options.aspect || 'original';
  const target = outputTarget(meta, options);
  const output = path.join(outputsDir, `${jobId}.mp4`);

  let vf;
  let reframe = options.reframe || null;
  if (target && matchesAspect(meta, target)) {
    // Já está no formato (convertido antes das legendas): só a resolução final.
    vf = `scale=${target.w}:${target.h}:flags=${QUALITIES[options.quality] ? 'lanczos' : 'bicubic'},setsar=1,format=yuv420p`;
  } else if (target) {
    // Vídeo que não passou pela etapa de formato: converte aqui mesmo.
    ({ vf, reframe } = await aspectVf(input, meta, target, options, options.trackInput || input));
  } else {
    vf = 'format=yuv420p';
  }

  if (options.colorVf) vf = `${options.colorVf},${vf}`;
  // Velocidade: no mesmo passe do render final (legendas, sons e cortes já estão no
  // vídeo, então tudo acelera junto e continua sincronizado). A voz mantém o tom.
  const speed = speedFilters(options.speed, meta.fps);
  // Velocidade por trecho / congelar quadro: o vídeo é montado em pedaços (a velocidade
  // geral entra multiplicada em cada um).
  const pieces = retimePieces(options.speedRanges, options.freezes, meta.duration, speed ? speed.k : 1);
  if (pieces) {
    const W = target ? target.w : meta.width;
    const H = target ? target.h : meta.height;
    let graph = retimeGraph(pieces, { fps: meta.fps, hasAudio: meta.hasAudio, baseVf: vf });
    let vOut = '[rtv]';
    const inputs = ['-i', input];
    if (options.coverFile) {
      inputs.push('-loop', '1', '-t', '1', '-i', options.coverFile);
      graph += `;[1:v]scale=${W}:${H},setsar=1,format=yuv420p[rfcover];[rtv][rfcover]overlay=0:0:enable='lt(t,0.4)':eof_action=pass,format=yuv420p[rfout]`;
      vOut = '[rfout]';
    }
    const args = [...inputs, '-filter_complex', graph, '-map', vOut, ...(meta.hasAudio ? ['-map', '[rta]', '-c:a', 'aac', '-b:a', '192k'] : []), ...x264Final(), ...(EXPORT_FPS.includes(Number(options.fps)) ? ['-r', String(Number(options.fps))] : []), '-movflags', '+faststart', '-y', output];
    await runFfmpeg(args, { label: 'render', totalDuration: retimedDuration(pieces), onProgress });
    const st = await fs.stat(output);
    log.ok(`render final: ${path.basename(output)} (${(st.size / 1e6).toFixed(1)} MB, ${aspect}, ${pieces.length} pedaços de velocidade/congelar)`);
    return { output, aspect, sizeBytes: st.size, reframe };
  }
  if (speed) vf = `${vf},${speed.vf}`;
  // Quadros por segundo escolhidos na janela Exportar (depois da velocidade).
  const fv = fpsVf(options.fps, meta.fps);
  if (fv) vf = `${vf},${fv}`;
  let args = ['-i', input, '-vf', vf, ...x264Final()];
  // Capa no começo (vira a miniatura nas redes): a imagem por cima dos primeiros 0,4 s,
  // no mesmo passe (não muda a duração nem a sincronia).
  if (options.coverFile) {
    const W = target ? target.w : meta.width;
    const H = target ? target.h : meta.height;
    args = ['-i', input, '-loop', '1', '-t', '1', '-i', options.coverFile,
      '-filter_complex', `[0:v]${vf}[rfbase];[1:v]scale=${W}:${H},setsar=1,format=yuv420p[rfcover];[rfbase][rfcover]overlay=0:0:enable='lt(t,0.4)':eof_action=pass[rfout]`,
      '-map', '[rfout]', ...(meta.hasAudio ? ['-map', '0:a'] : []), ...x264Final()];
  }
  if (meta.hasAudio) {
    if (speed) args.push('-af', speed.af);
    args.push('-c:a', 'aac', '-b:a', '192k');
  }
  args.push('-movflags', '+faststart', '-y', output);

  await runFfmpeg(args, { label: 'render', totalDuration: meta.duration / (speed ? speed.k : 1), onProgress });

  const stat = await fs.stat(output);
  log.ok(`render final: ${path.basename(output)} (${(stat.size / 1e6).toFixed(1)} MB, ${aspect}${reframe?.tracked ? ', tracking' : ''})`);
  return { output, aspect, sizeBytes: stat.size, reframe };
}
