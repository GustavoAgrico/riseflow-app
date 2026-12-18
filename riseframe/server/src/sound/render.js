// Sound Design — render (módulo 9) com FFmpeg: corta cada clipe (offset/duração), aplica ganho e
// fades, posiciona (adelay), soma por trilha, abaixa música/ambiente na fala (sidechain pela
// própria voz), mistura com a voz original e ajusta o volume final. Dois passos para PRESERVAR a
// voz: 1) mistura sem processar a voz (só soma) e mede o volume integrado; 2) um ganho fixo até o
// alvo (ex.: -14 LUFS) + limitador — a dinâmica da voz não é comprimida.
// Saídas separadas (nada sobrescreve a mídia de origem nem os sons do cache):
//   <saída>/mix.wav, <saída>/stems/<trilha>.wav, <saída>/final.mp4 (vídeo copiado + áudio novo)
// e um manifest.json com clipes, créditos e licenças.
import fs from 'node:fs';
import path from 'node:path';
import { ffmpegPath, probeSummary } from '../pipeline/ffmpeg.js';
import { run, loudness } from './analyze.js';
import { validateLicense } from '../../../shared/soundLicense.js';
import { TRACKS } from '../../../shared/soundPlan.js';

const DUCK = { suave: { threshold: 0.05, ratio: 4 }, medio: { threshold: 0.03, ratio: 8 }, forte: { threshold: 0.015, ratio: 16 } };
const f3 = (v) => Number(v).toFixed(3);

/**
 * Confere as licenças antes de exportar. → { ok, problems: [{ assetId, title, reasons }] }
 * `assets`: { id: registro da biblioteca }. Exportação comercial com som não liberado = bloqueada.
 */
export function checkLicenses(clips, assets, { use = 'commercial', flags = {} } = {}) {
  const problems = [];
  const seen = new Set();
  for (const c of clips) {
    if (seen.has(c.assetId)) continue;
    seen.add(c.assetId);
    const a = assets[c.assetId];
    if (!a) { problems.push({ assetId: c.assetId, title: '(som removido)', reasons: ['o som não está mais na biblioteca'] }); continue; }
    const v = validateLicense(a, { use, flags });
    if (!v.eligible) problems.push({ assetId: a.id, title: a.title, reasons: v.reasons });
  }
  return { ok: problems.length === 0, problems };
}

/**
 * Filtro do FFmpeg da mistura. `clips` com `_in` (índice da entrada) e trilhas. Puro (testável).
 * → { graph: string[], stems: [{ key, label }], master: '[mix]' }
 */
export function mixGraph({ clips, tracks, duration, hasVoice = true, duck = 'medio' }) {
  const D = f3(duration);
  const g = [];
  const solo = tracks.some((t) => t.solo);
  const live = new Map(tracks.filter((t) => !t.muted && (!solo || t.solo || t.key === 'voice')).map((t) => [t.key, t]));
  const byTrack = {};
  clips.forEach((c) => {
    const t = live.get(c.track);
    if (!t) return;
    const gain = (Number(c.gainDb) || 0) + (Number(t.gainDb) || 0);
    const len = Math.max(0.03, Number(c.duration));
    const ms = Math.round(Math.max(0, Number(c.start)) * 1000);
    const fi = Math.min(Number(c.fadeIn) || 0, len / 2);
    const fo = Math.min(Number(c.fadeOut) || 0, len / 2);
    const lab = `[c${c._in}]`;
    g.push(`[${c._in}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=0:${f3(len)},asetpts=PTS-STARTPTS,volume=${gain.toFixed(2)}dB`
      + (fi > 0.005 ? `,afade=t=in:st=0:d=${f3(fi)}` : '') + (fo > 0.005 ? `,afade=t=out:st=${f3(len - fo)}:d=${f3(fo)}` : '')
      + (ms > 0 ? `,adelay=${ms}|${ms}` : '') + `,apad=whole_dur=${D},atrim=0:${D}${lab}`);
    (byTrack[c.track] ||= []).push(lab);
  });
  const stems = [];
  const bus = [];
  const ducked = [];
  for (const [key, labs] of Object.entries(byTrack).sort((a, b) => (TRACKS[a[0]]?.order ?? 9) - (TRACKS[b[0]]?.order ?? 9))) {
    const out = `[t_${key}]`;
    g.push(labs.length > 1 ? `${labs.join('')}amix=inputs=${labs.length}:normalize=0:dropout_transition=0${out}` : `${labs[0]}anull${out}`);
    g.push(`${out}asplit=2[s_${key}][b_${key}]`);
    stems.push({ key, label: `[s_${key}]` });
    (['music', 'ambience'].includes(key) && hasVoice && live.has('voice') && DUCK[duck] ? ducked : bus).push(`[b_${key}]`);
  }
  const voiceOn = hasVoice && live.has('voice');
  if (voiceOn) {
    const vg = Number(live.get('voice').gainDb) || 0;
    g.push(`[0:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo${vg ? `,volume=${vg.toFixed(2)}dB` : ''},apad=whole_dur=${D},atrim=0:${D}[vin]`);
    if (ducked.length) g.push('[vin]asplit=3[voice][vsc][vstem]'); else g.push('[vin]asplit=2[voice][vstem]');
    stems.unshift({ key: 'voice', label: '[vstem]' });
  }
  if (ducked.length) {
    const d = DUCK[duck];
    g.push(`${ducked.join('')}amix=inputs=${ducked.length}:normalize=0:dropout_transition=0[bed]`);
    g.push(`[bed][vsc]sidechaincompress=threshold=${d.threshold}:ratio=${d.ratio}:attack=15:release=350[bedd]`);
    bus.push('[bedd]');
  }
  const all = [...(voiceOn ? ['[voice]'] : []), ...bus];
  if (!all.length) g.push(`anullsrc=r=48000:cl=stereo,atrim=0:${D}[mix]`);
  else g.push(all.length > 1 ? `${all.join('')}amix=inputs=${all.length}:normalize=0:dropout_transition=0[mix]` : `${all[0]}anull[mix]`);
  return { graph: g, stems, master: '[mix]' };
}

/**
 * Renderiza. `source` = vídeo de origem (voz no áudio dele). `clips` com `file` (arquivo do som).
 * → { mix, stems: {key: file}, video, lufs: { before, after }, manifest }
 */
export async function renderSoundDesign({ source, clips, tracks, duration, outDir, mix = {}, onProgress = () => {} }) {
  const meta = await probeSummary(source);
  const dur = Math.min(Number(duration) || meta.duration, meta.duration || Infinity);
  fs.mkdirSync(path.join(outDir, 'stems'), { recursive: true });
  const usable = clips.filter((c) => c.file && fs.existsSync(c.file) && c.start < dur).map((c, i) => ({ ...c, _in: i + 1 }));
  const { graph, stems } = mixGraph({ clips: usable, tracks, duration: dur, hasVoice: meta.hasAudio, duck: mix.musicDuck || 'medio' });
  const script = path.join(outDir, 'mix_filter.txt');
  fs.writeFileSync(script, graph.join(';\n'));
  const args = ['-hide_banner', '-y', '-i', source];
  for (const c of usable) args.push('-ss', f3(Math.max(0, c.offset || 0)), '-t', f3(Math.max(0.05, c.duration) + 0.1), '-i', c.file);
  args.push('-filter_complex_script', script);
  const pre = path.join(outDir, 'premaster.wav');
  args.push('-map', '[mix]', '-c:a', 'pcm_s24le', '-ar', '48000', pre);
  const stemFiles = {};
  for (const s of stems) {
    const f = path.join(outDir, 'stems', `${s.key}.wav`);
    stemFiles[s.key] = f;
    args.push('-map', s.label, '-c:a', 'pcm_s16le', '-ar', '48000', f);
  }
  onProgress(0.1);
  const r1 = await run(ffmpegPath, args, { timeoutMs: 3_600_000 });
  if (r1.code !== 0) throw Object.assign(new Error(`mistura falhou: ${r1.err.split('\n').filter(Boolean).slice(-3).join(' ')}`), { retryable: false });
  onProgress(0.6);
  // passo 2: ganho fixo até o alvo + limitador (a voz não é comprimida)
  const before = await loudness(pre);
  const target = Number(mix.masterLufs) || -14;
  const gain = Number.isFinite(before.lufs) ? Math.max(-20, Math.min(20, target - before.lufs)) : 0;
  const mixFile = path.join(outDir, 'mix.wav');
  const video = path.join(outDir, 'final.mp4');
  // limitador com 4x de superamostragem: segura também os picos ENTRE amostras (true peak ≤ −1 dBTP)
  const af = `aresample=192000,volume=${gain.toFixed(2)}dB,alimiter=limit=0.85:attack=5:release=50:latency=1:level=0,aresample=48000`;
  const r2 = await run(ffmpegPath, ['-hide_banner', '-y', '-i', pre, '-af', af, '-c:a', 'pcm_s16le', mixFile], { timeoutMs: 1_800_000 });
  if (r2.code !== 0) throw Object.assign(new Error('não deu para ajustar o volume final'), { retryable: false });
  onProgress(0.8);
  const vArgs = ['-hide_banner', '-y', '-i', source, '-i', mixFile, '-map', '0:v:0?', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-t', f3(dur), '-movflags', '+faststart', '-shortest', video];
  const r3 = await run(ffmpegPath, vArgs, { timeoutMs: 1_800_000 });
  if (r3.code !== 0) throw Object.assign(new Error('não deu para juntar o áudio com o vídeo'), { retryable: false });
  fs.rmSync(pre, { force: true });
  const after = await loudness(mixFile);
  onProgress(1);
  return { mix: mixFile, stems: stemFiles, video, lufs: { before: before.lufs, after: after.lufs, truePeak: after.truePeak, gainDb: +gain.toFixed(2) }, clipsRendered: usable.length };
}
