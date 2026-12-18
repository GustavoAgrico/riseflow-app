// Sound Design — linha do tempo de eventos do vídeo (o que PODE pedir som).
// Junta três fontes: a análise da imagem (cortes, transições, câmera, zoom, movimento, texto),
// o que o próprio editor sabe com o tempo exato (texto entrando, transição, zoom, cena de motion,
// logo) e o áudio original (fala, silêncio). Cada evento: { id, t, dur, type, intensity 0–1,
// confidence 0–1, source, meta }. Nem todo movimento vira som — quem decide é o planejador
// (shared/soundPlan.js); aqui só se detecta, com limiares conservadores. Puro: o servidor monta o
// relatório e o editor mostra o mesmo.

export const EVENT_TYPES = {
  cut: 'Corte', fade: 'Fade (preto)', dissolve: 'Dissolve', transition: 'Transição do editor',
  pan: 'Câmera andando (pan)', tilt: 'Câmera subindo/descendo', zoom_in: 'Zoom de aproximação', zoom_out: 'Zoom de afastamento',
  motion: 'Movimento brusco', text_in: 'Texto entra', text_out: 'Texto sai', graphic_in: 'Gráfico entra',
  logo: 'Logo', emphasis: 'Destaque', typing: 'Digitação', click: 'Clique',
  environment: 'Cena de ambiente', speech: 'Fala', silence: 'Silêncio',
};

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const r3 = (v) => +Number(v).toFixed(3);
const median = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

/** Média móvel centrada (janela em amostras). */
function smooth(vals, win = 3) {
  const h = Math.floor(win / 2);
  return vals.map((_, i) => {
    let s = 0;
    let n = 0;
    for (let j = i - h; j <= i + h; j += 1) if (j >= 0 && j < vals.length && Number.isFinite(vals[j])) { s += vals[j]; n += 1; }
    return n ? s / n : 0;
  });
}

/** Trechos contínuos em que `pred(i)` vale, com duração mínima (s). → [{ a, b, i0, i1 }] */
function runs(ts, pred, minDur, step) {
  const out = [];
  let i0 = -1;
  for (let i = 0; i <= ts.length; i += 1) {
    const on = i < ts.length && pred(i);
    if (on && i0 < 0) i0 = i;
    if (!on && i0 >= 0) {
      const a = ts[i0];
      const b = ts[i - 1] + step;
      if (b - a >= minDur) out.push({ a, b, i0, i1: i - 1 });
      i0 = -1;
    }
  }
  return out;
}

/**
 * Eventos visuais a partir das amostras do worker (sound_worker.py video) ou do FFmpeg.
 * `samples`: [{ t, luma, diff?, mag?, pan?, tilt?, zoom?, chg?, faces?, sat?, green?, blue? }].
 * `scenes`: [{ start, end }] do PySceneDetect (quando houver). `ocr`: [{ t, lines:[{text}] }].
 */
export function visualEvents({ samples = [], scenes = [], ocr = [], duration = 0, sampleFps = 6 } = {}) {
  const ev = [];
  const S = samples.filter((s) => Number.isFinite(Number(s?.t)));
  const ts = S.map((s) => Number(s.t));
  const step = 1 / Math.max(1, Number(sampleFps) || 6);
  const dur = Number(duration) || (ts.length ? ts[ts.length - 1] + step : 0);
  // ── cortes: PySceneDetect manda; sem ele, pico da diferença de histograma
  const cutTimes = [];
  if (scenes.length > 1) {
    for (const sc of scenes.slice(1)) cutTimes.push({ t: Number(sc.start), intensity: 0.8, confidence: 0.9 });
  } else {
    const d = S.map((s) => Number(s.diff) || 0);
    d.forEach((v, i) => {
      const around = median(d.slice(Math.max(0, i - 6), i).concat(d.slice(i + 1, i + 7)));
      if (v >= 0.5 && v > around * 2.5 + 0.1) cutTimes.push({ t: ts[i], intensity: clamp(v), confidence: clamp(0.5 + (v - around)) });
    });
  }
  for (const c of cutTimes) {
    // força do corte = quanto a imagem muda (diferença da amostra do corte)
    const i = ts.findIndex((t) => t >= c.t - step / 2);
    const diff = i >= 0 ? Number(S[i]?.diff) || c.intensity : c.intensity;
    ev.push({ t: r3(c.t), dur: 0, type: 'cut', intensity: r3(clamp(Math.max(diff, 0.35))), confidence: r3(c.confidence), source: 'vision', meta: {} });
  }
  const nearCut = (t, w = 0.4) => cutTimes.some((c) => Math.abs(c.t - t) <= w);
  // ── fade para o preto (a imagem escurece e volta)
  for (const r of runs(ts, (i) => Number(S[i].luma) < 0.06, step * 1.5, step)) {
    if (r.a <= step || r.b >= dur - step) continue; // começo/fim pretos não são transição
    ev.push({ t: r3(r.a), dur: r3(r.b - r.a), type: 'fade', intensity: 0.6, confidence: 0.75, source: 'vision', meta: {} });
  }
  // ── dissolve: várias amostras seguidas mudando um pouco (sem um pico de corte)
  for (const r of runs(ts, (i) => { const v = Number(S[i].diff) || 0; return v >= 0.16 && v < 0.5 && (Number(S[i].mag) || 0) < 0.25; }, step * 3, step)) {
    const total = S.slice(r.i0, r.i1 + 1).reduce((a, s) => a + (Number(s.diff) || 0), 0);
    if (total < 0.8 || nearCut((r.a + r.b) / 2, 0.6)) continue;
    ev.push({ t: r3(r.a), dur: r3(r.b - r.a), type: 'dissolve', intensity: r3(clamp(total / 2)), confidence: 0.55, source: 'vision', meta: {} });
  }
  // ── câmera: pan/tilt e zoom (suavizados, com duração mínima de 0,4 s)
  const pan = smooth(S.map((s) => Number(s.pan) || 0), 3);
  const tilt = smooth(S.map((s) => Number(s.tilt) || 0), 3);
  const zoom = smooth(S.map((s) => Number(s.zoom) || 0), 3);
  const mag = S.map((s) => Number(s.mag) || 0);
  const pushRuns = (vals, type, test, norm) => {
    for (const r of runs(ts, (i) => test(vals[i]) && !nearCut(ts[i], step), 0.4, step)) {
      const seg = vals.slice(r.i0, r.i1 + 1);
      const peak = seg.reduce((a, v) => (Math.abs(v) > Math.abs(a) ? v : a), 0);
      const pi = r.i0 + seg.indexOf(peak);
      ev.push({ t: r3(r.a), dur: r3(r.b - r.a), type, intensity: r3(clamp(Math.abs(peak) / norm)), confidence: r3(clamp(0.45 + seg.length * 0.05, 0, 0.9)), source: 'vision', meta: { peakAt: r3(ts[pi]), dir: Math.sign(peak) } });
    }
  };
  pushRuns(pan, 'pan', (v) => Math.abs(v) >= 0.1, 0.6);
  pushRuns(tilt, 'tilt', (v) => Math.abs(v) >= 0.1, 0.6);
  pushRuns(zoom, 'zoom_in', (v) => v >= 0.04, 0.3);
  pushRuns(zoom, 'zoom_out', (v) => v <= -0.04, 0.3);
  // ── movimento brusco (chicote): pico do fluxo bem acima do normal do trecho
  mag.forEach((v, i) => {
    const base = median(mag.slice(Math.max(0, i - 8), i + 9));
    if (v >= 0.35 && v > base * 3 && !nearCut(ts[i], step * 1.5)) ev.push({ t: r3(ts[i]), dur: r3(step), type: 'motion', intensity: r3(clamp(v / 1.2)), confidence: 0.55, source: 'vision', meta: {} });
  });
  // ── texto/gráfico entrando: com OCR, linha nova; sem OCR, mudança localizada com a câmera parada
  if (ocr.length) {
    let prev = new Set();
    for (const o of ocr) {
      const cur = new Set((o.lines || []).map((l) => String(l.text || '').trim().toLowerCase()).filter((x) => x.length >= 2));
      for (const x of cur) if (!prev.has(x)) ev.push({ t: r3(o.t), dur: 0, type: 'text_in', intensity: 0.5, confidence: 0.8, source: 'ocr', meta: { text: x.slice(0, 60) } });
      for (const x of prev) if (!cur.has(x)) ev.push({ t: r3(o.t), dur: 0, type: 'text_out', intensity: 0.3, confidence: 0.7, source: 'ocr', meta: { text: x.slice(0, 60) } });
      prev = cur;
    }
  } else {
    S.forEach((s, i) => {
      const c = Number(s.chg) || 0;
      if (c >= 0.008 && c <= 0.25 && (Number(s.mag) || 0) < 0.06 && !nearCut(ts[i], step * 1.5)) {
        const before = Number(S[i - 1]?.chg) || 0;
        if (c > before * 3) ev.push({ t: r3(ts[i]), dur: 0, type: 'graphic_in', intensity: r3(clamp(c * 6, 0.2, 1)), confidence: 0.5, source: 'vision', meta: { area: r3(c) } });
      }
    });
  }
  return ev;
}

/**
 * Cenas (entre cortes) com o que a imagem diz delas: rosto (apresentador), movimento médio e cor —
 * base para "cena de ambiente" (sem rosto, sem fala, calma). Puro.
 */
export function describeScenes({ samples = [], scenes = [], duration = 0, cuts = [] } = {}) {
  const S = samples.filter((s) => Number.isFinite(Number(s?.t)));
  const bounds = scenes.length ? scenes.map((s) => [Number(s.start), Number(s.end)]) : (() => {
    const ts = [0, ...cuts.map(Number).filter((t) => t > 0 && t < duration).sort((a, b) => a - b), duration];
    return ts.slice(1).map((b, i) => [ts[i], b]);
  })();
  return bounds.filter(([a, b]) => b - a > 0.05).map(([a, b], i) => {
    const inS = S.filter((s) => s.t >= a && s.t < b);
    const faces = inS.filter((s) => s.faces != null);
    const avg = (k) => (inS.length ? inS.reduce((x, s) => x + (Number(s[k]) || 0), 0) / inS.length : 0);
    return {
      id: `sc_${i + 1}`, start: r3(a), end: r3(b), dur: r3(b - a),
      faceShare: r3(faces.length ? faces.filter((s) => s.faces > 0).length / faces.length : 0),
      motion: r3(avg('mag')), luma: r3(avg('luma')), sat: r3(avg('sat')), green: r3(avg('green')), blue: r3(avg('blue')),
    };
  });
}

/** Clima provável do ambiente pela cor/luz (heurística: sem classificador de cena). */
export function ambienceGuess(scene) {
  if (!scene) return 'room';
  if (scene.green >= 0.18) return 'nature';
  if (scene.blue >= 0.18) return scene.luma > 0.45 ? 'outdoor' : 'water';
  if (scene.luma < 0.22) return 'night';
  if (scene.sat < 0.18) return 'room';
  return 'city';
}

/** Janelas de fala (s) a partir dos segmentos da transcrição. */
export function speechSpans(segments = []) {
  const out = [];
  for (const sg of segments || []) {
    const ws = (sg?.words || []).filter((w) => !w.hidden && Number.isFinite(Number(w.start)) && Number.isFinite(Number(w.end)));
    if (ws.length) for (const w of ws) out.push([Number(w.start), Number(w.end)]);
    else if (Number.isFinite(Number(sg?.start)) && Number.isFinite(Number(sg?.end))) out.push([Number(sg.start), Number(sg.end)]);
  }
  out.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [a, b] of out) {
    const last = merged[merged.length - 1];
    if (last && a - last[1] <= 0.35) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  return merged.map(([a, b]) => [r3(a), r3(b)]);
}
export const speechAt = (spans, t, pad = 0) => (spans || []).some(([a, b]) => t >= a - pad && t <= b + pad);
export const speechShare = (spans, a, b) => {
  const len = Math.max(1e-6, b - a);
  let s = 0;
  for (const [x, y] of spans || []) s += Math.max(0, Math.min(b, y) - Math.max(a, x));
  return clamp(s / len);
};

/** Eventos que o editor conhece (tempo exato): limpa e marca a origem. */
export function editorEvents(raw = []) {
  const ok = new Set(['text_in', 'text_out', 'graphic_in', 'transition', 'zoom_in', 'zoom_out', 'logo', 'emphasis', 'typing', 'click', 'motion']);
  return (Array.isArray(raw) ? raw : []).filter((e) => e && ok.has(e.type) && Number.isFinite(Number(e.t)) && Number(e.t) >= 0).slice(0, 400).map((e) => ({
    t: r3(e.t), dur: r3(clamp(Number(e.dur) || 0, 0, 30)), type: e.type, intensity: r3(clamp(Number(e.intensity ?? 0.6))), confidence: 1, source: 'editor',
    meta: { ...(typeof e.label === 'string' ? { label: e.label.slice(0, 60) } : {}), ...(typeof e.ref === 'string' ? { ref: e.ref.slice(0, 40) } : {}) },
  }));
}

/**
 * Relatório final de eventos: visão + editor + áudio, ordenado, com ids, e os duplicados
 * fundidos (o corte que a imagem achou e a transição que o editor sabe no mesmo ponto viram um
 * evento só, do editor). Inclui cenas de ambiente e silêncios longos. Puro.
 */
export function buildEventTimeline({ visual = [], editor = [], segments = [], scenes = [], duration = 0 } = {}) {
  const spans = speechSpans(segments);
  const all = [...editor, ...visual].sort((a, b) => a.t - b.t || (a.source === 'editor' ? -1 : 1));
  const SAME = { cut: ['transition', 'cut', 'fade', 'dissolve'], transition: ['cut', 'fade', 'dissolve', 'transition'], fade: ['cut', 'transition'], dissolve: ['cut', 'transition'],
    text_in: ['graphic_in', 'text_in'], graphic_in: ['text_in', 'graphic_in'], zoom_in: ['zoom_in'], zoom_out: ['zoom_out'] };
  const kept = [];
  for (const e of all) {
    const dup = kept.find((k) => (SAME[k.type] || [k.type]).includes(e.type) && Math.abs(k.t - e.t) <= (k.type === 'cut' || e.type === 'cut' ? 0.2 : 0.3));
    if (dup) {
      // fica o de maior confiança (o do editor, que sabe o instante exato); a força vem da imagem
      if (e.source === 'vision' && dup.source === 'editor') dup.meta = { ...dup.meta, visionIntensity: e.intensity };
      else if (e.source === 'editor' && dup.source !== 'editor') kept[kept.indexOf(dup)] = { ...e, meta: { ...e.meta, visionIntensity: dup.intensity } };
      continue;
    }
    kept.push({ ...e });
  }
  // cenas de ambiente: sem rosto, quase sem fala, calmas e com 3 s ou mais
  for (const sc of scenes) {
    if (sc.dur >= 3 && sc.faceShare < 0.25 && sc.motion < 0.2 && speechShare(spans, sc.start, sc.end) < 0.3) {
      kept.push({ t: sc.start, dur: sc.dur, type: 'environment', intensity: r3(clamp(1 - sc.motion * 3)), confidence: 0.6, source: 'vision', meta: { scene: sc.id, mood: ambienceGuess(sc) } });
    }
  }
  // fala e silêncios longos (≥ 1,2 s) — referência para abaixar música e não cobrir a voz
  for (const [a, b] of spans) kept.push({ t: a, dur: r3(b - a), type: 'speech', intensity: 0.5, confidence: 0.9, source: 'audio', meta: {} });
  let last = 0;
  for (const [a, b] of [...spans, [duration, duration]]) {
    if (a - last >= 1.2) kept.push({ t: r3(last), dur: r3(a - last), type: 'silence', intensity: 0.5, confidence: 0.85, source: 'audio', meta: {} });
    last = Math.max(last, b);
  }
  kept.sort((a, b) => a.t - b.t || a.type.localeCompare(b.type));
  return kept.filter((e) => e.t <= (duration || Infinity)).map((e, i) => ({ id: `ev_${i + 1}`, ...e }));
}
