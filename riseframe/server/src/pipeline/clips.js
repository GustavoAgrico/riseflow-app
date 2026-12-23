import path from 'node:path';
import fs from 'node:fs/promises';
import { probeSummary, runFfmpeg, x264Fast } from './ffmpeg.js';
import { remapTranscript, remuxByKeepSegments } from './timeline.js';
import { burnCaptions } from './captions.js';
import { colorFilter } from './color.js';
import { finalRender, convertAspect } from './render.js';
import { extractThemes } from './analyze.js';
import { selectClips } from './clipSelect.js';
import { llmConfig } from './llm.js';
import { PODCAST_STYLES, cleanClipModel, clipModelOptions, pickClipStyle } from '../../../shared/podcastCut.js';
import { makeLogger } from '../logger.js';
import { jobStopped } from '../jobContext.js';

const log = makeLogger('clips');

// Palavras-gatilho que costumam marcar um bom momento de corte curto.
const HOOKS = new Set(
  ('como porque segredo dica dicas erro erros nunca sempre importante atenção incrível ' +
    'melhor pior primeiro passo truque verdade ninguém descobri resultado transformar ' +
    'você precisa vou mostrar olha veja imagina')
    .split(/\s+/),
);

// Palavras que ABREM dependendo do que veio antes (o clipe começa "no meio" e
// fica sem contexto se começar por elas): conectivos e pronomes de referência.
const CONTEXT_OPENERS = new Set(
  ('e mas porque porém porem então entao aí ai daí dai pois logo assim portanto ' +
    'isso isto esse essa esses essas aquilo aquele aquela ele ela eles elas dele dela ' +
    'ou seja além alem também tambem por depois antes')
    .split(/\s+/),
);

function firstContentWord(segs) {
  const t = String(segs?.[0]?.text || '').toLowerCase();
  const m = t.match(/[a-záàâãéêíóôõúüç0-9]+/i);
  return m ? m[0] : '';
}

function windowText(segs) {
  return segs.map((s) => s.text).join(' ');
}

/**
 * Particiona a transcrição em janelas naturais (quebra em pausas grandes ou ao
 * atingir o comprimento-alvo) e pontua cada uma por sinais de engajamento.
 * Puro/exportado para teste.
 * @returns {Array<{start,end,title,score,words}>}
 */
export function findHighlights(transcript, meta, options = {}) {
  const minLen = options.clipMin ?? 15;
  const maxLen = options.clipMax ?? 50;
  const count = options.clipsCount ?? 3;
  const segments = transcript?.segments || [];
  if (!segments.length) return [];

  // 1) monta janelas
  const windows = [];
  let cur = [];
  const flush = () => {
    if (!cur.length) return;
    const start = cur[0].start;
    const end = cur[cur.length - 1].end;
    if (end - start >= Math.min(minLen, 4)) windows.push({ segs: cur, start, end });
    cur = [];
  };
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    cur.push(seg);
    const start = cur[0].start;
    const dur = seg.end - start;
    const gapNext = i + 1 < segments.length ? segments[i + 1].start - seg.end : 99;
    if (dur >= maxLen || (dur >= minLen && gapNext > 0.7)) flush();
  }
  flush();
  if (!windows.length) return [];

  // 2) pontua
  const scored = windows.map((w) => {
    const dur = Math.max(1, w.end - w.start);
    const words = w.segs.reduce((a, s) => a + (s.words?.length || s.text.split(/\s+/).length), 0);
    const text = windowText(w.segs).toLowerCase();
    const tokens = text.split(/[^a-záàâãéêíóôõúüç0-9]+/i).filter(Boolean);
    const unique = new Set(tokens.filter((t) => t.length >= 5)).size;
    const hookHits = tokens.filter((t) => HOOKS.has(t)).length;
    const hasQuestion = /\?/.test(text) ? 1 : 0;
    const hasNumber = /\d/.test(text) ? 1 : 0;

    const pace = words / dur; // palavras/seg (fala densa engaja)
    const density = unique / dur; // informação por segundo
    // encaixe de duração: melhor entre 20–45s
    const lenFit = dur >= 20 && dur <= 45 ? 1 : dur < 20 ? dur / 20 : Math.max(0.3, 45 / dur);

    // CONTEXTO: penaliza clipe que começa "no meio" (por conectivo/pronome) e
    // premia clipe que termina numa frase completa (pontuação final). Assim o
    // corte curto tende a ser autoexplicativo, não um pedaço solto.
    const opensCold = CONTEXT_OPENERS.has(firstContentWord(w.segs)) ? 1 : 0;
    const endsComplete = /[.!?]\s*$/.test(windowText(w.segs).trim()) ? 1 : 0;

    const score =
      pace * 1.0 + density * 2.0 + hookHits * 1.5 + hasQuestion * 1.2 + hasNumber * 0.6 + lenFit * 1.5
      - opensCold * 2.5 + endsComplete * 1.0;

    const themes = extractThemes(text, 3).map((t) => t.term);
    const title = titleFor(w.segs, themes);
    return { start: w.start, end: w.end, title, score: Math.round(score * 100) / 100, words };
  });

  // 3) top N (já não se sobrepõem — são partições), ordenados por tempo na saída
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .sort((a, b) => a.start - b.start);
}

function titleFor(segs, themes) {
  const words = (segs[0]?.text || '').split(/\s+/).slice(0, 6).join(' ');
  const base = themes[0] ? themes[0][0].toUpperCase() + themes[0].slice(1) : words;
  return (base || 'Clipe').slice(0, 48);
}

/** Junta os pedaços (gancho + corte) num vídeo só, na ordem. */
async function joinParts(files, work, hasAudio) {
  const out = path.join(work, 'withhook.mp4');
  const n = files.length;
  const inputs = files.flatMap((f) => ['-i', f]);
  const labels = files.map((_, k) => (hasAudio ? `[${k}:v][${k}:a]` : `[${k}:v]`)).join('');
  const fc = `${labels}concat=n=${n}:v=1:a=${hasAudio ? 1 : 0}[v]${hasAudio ? '[a]' : ''}`;
  await runFfmpeg([...inputs, '-filter_complex', fc, '-map', '[v]', ...(hasAudio ? ['-map', '[a]', '-c:a', 'aac', '-b:a', '192k'] : []), ...x264Fast(), '-movflags', '+faststart', '-y', out], { label: 'gancho' });
  return out;
}

/** Transcrição do gancho + a do corte deslocada para depois dele (legenda das duas partes). Puro. */
export function joinTranscripts(hookT, mainT, offset) {
  const shift = (sg) => ({
    ...sg,
    start: +(Number(sg.start) + offset).toFixed(3),
    end: +(Number(sg.end) + offset).toFixed(3),
    words: (sg.words || []).map((w) => ({
      ...w,
      start: +(Number(w.start) + offset).toFixed(3),
      end: +(Number(w.end) + offset).toFixed(3),
      ...(Number.isFinite(Number(w.cs)) ? { cs: +(Number(w.cs) + offset).toFixed(3), ce: +(Number(w.ce) + offset).toFixed(3) } : {}),
    })),
  });
  const hs = (hookT?.segments || []).filter((sg) => Number(sg.start) < offset);
  const segments = [...hs, ...(mainT?.segments || []).map(shift)];
  return { ...mainT, segments, text: segments.map((sg) => sg.text || (sg.words || []).map((w) => w.word).join(' ')).join(' ') };
}

/** Só as palavras que começam dentro do corte (a vizinha encostada piscava na legenda). Puro. */
export function wordsWithin(transcript, a, b) {
  const inn = (x) => Number(x.start) >= a - 0.02 && Number(x.start) < b - 0.02;
  const segments = (transcript?.segments || []).flatMap((s) => {
    if (!s.words?.length) return inn(s) ? [s] : [];
    const words = s.words.filter(inn);
    if (!words.length) return [];
    return [words.length === s.words.length ? s : { ...s, words, start: words[0].start, end: words[words.length - 1].end, text: words.map((w) => w.word).join(' ') }];
  });
  return { ...transcript, segments };
}

/**
 * Trecho a recortar, com a folga de antes e de depois sem entrar na palavra vizinha (a 1ª palavra da
 * frase seguinte aparecia no fim do corte). Puro.
 */
export function clipRange(transcript, w, duration, { leadIn = 0.4, leadOut = 0.35 } = {}) {
  const words = (transcript?.segments || []).flatMap((s) => (s.words?.length ? s.words : [s])).filter((x) => !x.removed);
  const before = Math.max(-1, ...words.filter((x) => Number(x.start) < w.start - 0.02).map((x) => Math.min(Number(x.end), w.start)));
  const after = Math.min(Infinity, ...words.filter((x) => Number(x.start) >= w.end - 0.02).map((x) => Number(x.start)));
  return {
    start: Math.max(0, w.start - leadIn, Math.min(before + 0.02, w.start)),
    end: Math.max(w.end, Math.min(duration, w.end + leadOut, after - 0.03)),
  };
}

/**
 * Quem fala em cada momento do corte já montado (gancho + trecho), a partir dos turnos do episódio.
 * `parts`: [{ start, end, at }] pedaço do episódio e onde ele começa no corte. Puro.
 */
export function clipTurns(turns, parts) {
  return parts.flatMap((p) => (turns || [])
    .map((t) => ({ who: t.who, start: Math.max(t.start, p.start) - p.start + p.at, end: Math.min(t.end, p.end) - p.start + p.at }))
    .filter((t) => t.end - t.start > 0.05)
    .map((t) => ({ who: t.who, start: +t.start.toFixed(3), end: +t.end.toFixed(3) })));
}

/**
 * Gera os clipes curtos: para cada janela, corta a fonte, remapeia a transcrição,
 * queima legendas, aplica o grade e reframe. Reutiliza os módulos do pipeline.
 * @returns {Promise<Array>} clips com {index,start,end,title,file,durationSec}
 */
export async function generateClips(ctx, onProgress = () => {}) {
  const { source, work, outputsDir, jobId, transcript, meta, options } = ctx;
  // Escolha inteligente (IA lê a fala inteira; sem IA, análise por regras): trechos que
  // fazem sentido sozinhos, com nota, tipo e motivo — do melhor para o pior.
  const windows = await selectClips(transcript, meta, options, ctx.llm === false ? null : llmConfig(options));
  if (!windows.length) throw new Error('não foi possível identificar trechos para clipes');

  const aspect = options.clipAspect || '9:16';
  const results = [];
  // Cortes no estilo do podcast: cada um passa pela edição completa (câmeras, legenda, cartões,
  // sons e trilha do estilo). Quem fala é achado uma vez só, para a pessoa ter a mesma cor em todos.
  const model = ctx.edit ? cleanClipModel(options.clipModel) : 'simples';
  let turns = [];
  if (model !== 'simples' && (model === 'auto' || PODCAST_STYLES[model].hook) && ctx.speakers) {
    ctx.say?.('Ouvindo as vozes para saber quem fala');
    const inWin = (x) => windows.some((w) => x.start < w.end && x.end > w.start);
    turns = (await ctx.speakers((transcript.segments || []).filter(inWin)).catch(() => null))?.turns || [];
  }

  for (let i = 0; i < windows.length; i++) {
    const w = windows[i];
    const base = (i + 0) / windows.length;
    const span = 1 / windows.length;
    const prog = (p) => onProgress(base + Math.max(0, Math.min(1, p)) * span);

    const cwork = path.join(work, `clip${i}`);
    await fs.mkdir(cwork, { recursive: true });

    // 1) corta a fonte para a janela — com uma pequena folga (lead-in/out) para
    //    não decepar a 1ª/última palavra e dar um respiro de contexto.
    const leadIn = 0.4;
    const leadOut = 0.35;
    const keep = [clipRange(transcript, w, meta.duration, { leadIn, leadOut })];
    const cut = await remuxByKeepSegments(source, cwork, meta, keep, () => {}, 'clipcut');
    let input = cut.output;
    // 2) transcrição local (remapeada para 0..dur, palavras da janela)
    let localTranscript = remapTranscript(wordsWithin(transcript, w.start, w.end), keep);
    const parts = [{ start: keep[0].start, end: keep[0].end, at: 0 }];
    if (model !== 'simples') {
      ctx.say?.(`Editando o corte ${i + 1} de ${windows.length}`);
      // muletas e frases refeitas saem ANTES de juntar o gancho (a frase dele se repete de propósito)
      if (options.autoClean && ctx.clean) localTranscript = (await ctx.clean(localTranscript)).transcript;
    }

    // 1b) gancho na abertura: a frase mais forte do corte vem primeiro (até ~6 s) e depois o
    //     corte inteiro — quem rola decide nos primeiros segundos (clipSelect.pickColdOpen)
    let hookSec = 0;
    if (w.hook) {
      const hk = [{ start: Math.max(0, w.hook.start - 0.08), end: Math.min(meta.duration, w.hook.end + 0.15) }];
      try {
        const hcut = await remuxByKeepSegments(source, cwork, meta, hk, () => {}, 'hookcut');
        const joined = await joinParts([hcut.output, input], cwork, meta.hasAudio);
        hookSec = (await probeSummary(hcut.output)).duration || (hk[0].end - hk[0].start);
        input = joined;
        localTranscript = joinTranscripts(remapTranscript(wordsWithin(transcript, w.hook.start, w.hook.end), hk), localTranscript, hookSec);
        parts[0].at = hookSec;
        parts.unshift({ start: hk[0].start, end: hk[0].end, at: 0 });
      } catch (err) {
        log.warn(`gancho do clipe ${i + 1} não entrou (${err.message}); segue sem`);
        hookSec = 0;
      }
    }
    const clipId = `${jobId}_clip${i}`;
    const info = {
      index: i,
      start: Math.round(w.start * 10) / 10,
      end: Math.round(w.end * 10) / 10,
      title: w.title,
      score: w.score, // 0–100
      type: w.type, // gancho | historia | opiniao | ensinamento | conclusao
      typeLabel: w.typeLabel,
      reason: w.reason, // por que este trecho foi escolhido
      by: w.by, // IA (claude/groq) ou regras
      goal: w.goal,
      // gancho que abre o clipe (a frase repetida depois, no lugar dela)
      ...(hookSec ? { hook: { text: w.hook.text, seconds: Math.round(hookSec * 10) / 10 } } : {}),
      // Janela exata no vídeo original (com as folgas): o "Editar" do clipe recorta daqui.
      srcStart: keep[0].start,
      srcEnd: keep[0].end,
      wordsFrom: w.start,
      wordsTo: w.end,
      aspect,
    };

    // 3') edição completa no estilo do podcast
    let modelError = '';
    if (model !== 'simples') {
      const style = model === 'auto' ? pickClipStyle(localTranscript.segments, { type: w.type }) : model;
      // título: o digitado (vídeo inteiro), o da IA, ou a frase mais forte do corte (vazio)
      const title = options.clipWhole ? options.podcastHook || '' : /^IA/.test(w.by || '') ? w.title : '';
      const workDir = path.join(cwork, 'edicao');
      await fs.mkdir(workDir, { recursive: true });
      try {
        const own = clipModelOptions(options, style, { hook: title, turns: clipTurns(turns, parts) });
        // o formato final vem ANTES: o estilo mede o rosto já no quadro vertical (legenda abaixo do
        // queixo, zoom no rosto) e a reação de quem ouve entra no enquadramento
        const ar = await convertAspect(input, cwork, await probeSummary(input), own, input, (p) => prog(p * 0.2));
        const r = await ctx.edit({
          id: clipId, inputPath: ar.output, workDir,
          options: { ...own, podcastHeard: true }, // as vozes já foram ouvidas no episódio
          readyTranscript: { ...localTranscript, provider: transcript.provider, language: transcript.language },
        }, (p) => prog(0.2 + p * 0.8));
        results.push({
          ...info,
          model: style, modelLabel: PODCAST_STYLES[style].label,
          podcastHook: r.podcast?.title || title,
          face: r.podcast?.face || null, // rosto no quadro final: o editor abre sem medir de novo
          // sem IA, o nome do corte é o título que aparece no vídeo (não o começo solto da fala)
          ...(!/^IA/.test(w.by || '') && r.podcast?.title ? { title: r.podcast.title[0].toUpperCase() + r.podcast.title.slice(1) } : {}),
          durationSec: Math.round((r.output?.duration || w.end - w.start + hookSec) * 10) / 10,
          file: r.output.file,
        });
        await fs.rm(cwork, { recursive: true, force: true });
        log.ok(`corte ${i + 1}/${windows.length} (${PODCAST_STYLES[style].label}): "${w.title}"`);
        continue;
      } catch (err) {
        if (jobStopped(jobId)) throw err; // pausado/cancelado
        modelError = String(err.message || err).slice(0, 200);
        log.warn(`corte ${i + 1}: o estilo não entrou (${modelError}); sai só com legenda e cor`);
      }
    }
    const trackInput = input; // corte limpo (antes das legendas) para o tracker de reframe
    let cmeta = await probeSummary(input);

    // 3) formato (9:16…) ANTES das legendas: a legenda é desenhada no quadro final (tamanho
    // certo, sem sair cortada nas laterais e respeitando a área segura das redes).
    const ar = await convertAspect(input, cwork, cmeta, { ...options, aspect }, trackInput, () => {});
    if (ar.applied) {
      input = ar.output;
      cmeta = await probeSummary(input);
    }

    // 4) legendas
    if (options.captions !== false) {
      const style = {
        template: options.captionTemplate || 'pop', // clipes: default palavra-a-palavra
        color: options.captionColor || 'white',
        font: options.captionFont || 'auto',
        animation: options.captionAnimation || 'auto',
        fontScale: options.captionScale || 1,
        mode: options.captionMode,
        highlight: options.captionHighlight === true,
        lines: options.captionLines,
        maxChars: options.captionMaxChars,
        background: options.captionBackground,
        position: options.captionPosition,
        highlightStyle: options.captionHighlightStyle,
        safeZone: options.captionSafeZone !== false,
        fontStyle: options.captionFontStyle,
        customFont: options.captionFontFile ? { family: options.captionFontFamily, file: options.captionFontFile } : null,
        italic: options.captionItalic === true,
        underline: options.captionUnderline === true,
        textCase: options.captionCase,
        letterSpacing: options.captionSpacing,
        shadowMode: options.captionShadow,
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
      };
      const r = await burnCaptions(input, cwork, cmeta, localTranscript, style, () => {});
      input = r.output;
    }
    prog(0.5);

    // 5) color grade (auto por padrão) — aplicado dentro do render final
    const colorLook = options.colorLook || 'auto';
    const { vf: colorVf } = await colorFilter(input, { ...options, colorLook });

    // 6) cor + render final → outputs/<jobId>_clipN.mp4 (já no formato: só a resolução)
    const r = await finalRender(input, outputsDir, clipId, cmeta, { ...options, aspect, trackInput, colorVf, reframe: ar.reframe }, () => {});
    prog(1);

    results.push({
      ...info,
      durationSec: Math.round((w.end - w.start + hookSec) * 10) / 10,
      file: path.basename(r.output),
      ...(modelError ? { modelError } : {}),
    });
    await fs.rm(cwork, { recursive: true, force: true });
    log.ok(`clipe ${i + 1}/${windows.length}: "${w.title}" (${results[i].durationSec}s)`);
  }

  return results;
}
