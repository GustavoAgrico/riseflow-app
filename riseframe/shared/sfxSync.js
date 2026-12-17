// Efeitos sonoros "como um sound designer faria" (a partir das ferramentas Openverse + Earshot +
// Real SFX): cada efeito encaixado no início de um quadro, som nos cortes de cena da imagem,
// efeitos que abaixam quando alguém fala (a voz e a música originais nunca mudam), um WAV só com
// os efeitos e um relatório de sincronia e licenças. Puro: o servidor mede e mixa.

const r3 = (v) => Math.round(Number(v) * 1000) / 1000;

/** Instante encaixado no início do quadro mais próximo. Puro. */
export function snapToFrame(t, fps) {
  const f = Number(fps) > 0 ? Number(fps) : 30;
  return r3(Math.round(Number(t) * f) / f);
}

/**
 * Encaixa os efeitos no quadro (o pico/ataque do som cai exatamente num frame). Os que ficariam
 * no mesmo quadro de outro do MESMO tipo saem (dois sons iguais colados soam como um defeito).
 * Puro. → eventos com `t` encaixado e `t0` (o pedido)
 */
export function snapEvents(events, fps) {
  const out = [];
  const seen = new Set();
  for (const e of [...(events || [])].sort((a, b) => a.t - b.t)) {
    if (!e || !Number.isFinite(Number(e.t))) continue;
    const t = snapToFrame(e.t, fps);
    const key = `${e.type}|${e.file || ''}|${Math.round(t * (Number(fps) || 30))}`;
    if (e.type !== 'tick' && seen.has(key)) continue;
    seen.add(key);
    out.push({ ...e, t, t0: r3(e.t) });
  }
  return out;
}

/**
 * Janelas de fala (s) a partir das palavras da transcrição (as cortadas não contam): onde os
 * efeitos abaixam. Junta falas separadas por menos de `merge` s e alarga `pad` s de cada lado.
 * Puro. → [[a, b], …]
 */
export function speechWindows(segments, { pad = 0.08, merge = 0.35, max = 400 } = {}) {
  const words = [];
  for (const s of segments || []) {
    for (const w of s.words || []) {
      if (w.removed || !Number.isFinite(w.start) || !Number.isFinite(w.end)) continue;
      words.push([Math.max(0, w.start - pad), w.end + pad]);
    }
    if (!(s.words || []).length && !s.removed && Number.isFinite(s.start) && Number.isFinite(s.end)) words.push([Math.max(0, s.start - pad), s.end + pad]);
  }
  words.sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const [a, b] of words) {
    const last = out[out.length - 1];
    if (last && a - last[1] < merge) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out.slice(0, max).map(([a, b]) => [r3(a), r3(b)]);
}

/**
 * Cortes de cena (detectados na imagem) que ainda não têm efeito por perto ganham um.
 * Puro. → eventos novos { t, type, why: 'corte de cena' }
 */
export function sceneCutEvents(cuts, existing, { type = 'whoosh', minGap = 0.25, dur = Infinity, edge = 0.3 } = {}) {
  const have = (existing || []).filter((e) => e && e.type !== 'tick').map((e) => Number(e.t));
  const out = [];
  for (const c of [...new Set((cuts || []).map(Number))].sort((a, b) => a - b)) {
    if (!Number.isFinite(c) || c < edge || c > dur - edge) continue;
    if (have.some((t) => Math.abs(t - c) < minGap) || out.some((e) => Math.abs(e.t - c) < 0.5)) continue;
    out.push({ t: r3(c), type, why: 'corte de cena' });
  }
  return out;
}

/** O filtro de volume que abaixa os efeitos nas janelas de fala (ffmpeg). Puro. → string | '' */
export function duckFilter(windows, gainDb = -8) {
  const ws = (windows || []).filter(([a, b]) => b > a);
  if (!ws.length) return '';
  const g = (10 ** (gainDb / 20)).toFixed(3);
  return `volume=volume=${g}:enable='${ws.map(([a, b]) => `between(t,${a},${b})`).join('+')}'`;
}

/** Licença de um efeito pelo que se sabe da origem dele. Puro. */
export function sfxLicense(e) {
  if (e.real || e.src === 'openverse') return { source: 'Openverse', license: e.license || 'licença aberta (ver crédito)', credit: e.credit || '' };
  if (e.src === 'earshot') return { source: 'Earshot', license: 'gerado (Earshot, MIT): o som é seu', credit: '' };
  if (e.file && e.online) return { source: e.online, license: e.license || 'CC0', credit: e.credit || '' };
  if (e.file) return { source: 'arquivo seu', license: 'seu', credit: '' };
  return { source: 'Riseframe', license: 'gerado pelo app: o som é seu', credit: '' };
}

/**
 * Relatório de sincronia: por efeito, o quadro, o instante pedido e, medido no WAV dos efeitos,
 * onde o pico caiu contra onde devia cair (o erro, em ms e quadros) e quanto o pico fica antes ou
 * depois do momento (`peakOffsetMs`: o desenho do som — um whoosh chega antes do corte). Efeitos a
 * menos de 0,3 s de outro são medidos em conjunto e não entram no "pior erro". `measured` aceita
 * números (o pico esperado é o próprio t) ou { expected, measured }. Puro.
 */
export function syncReport(events, measured, fps) {
  const f = Number(fps) > 0 ? Number(fps) : 30;
  const list = (events || []).filter((e) => e.type !== 'tick');
  const rows = list.map((e, i) => {
    const raw = measured?.[i];
    const m = raw && typeof raw === 'object' ? raw.measured : raw;
    const want = raw && typeof raw === 'object' && Number.isFinite(raw.expected) ? raw.expected : Number(e.t);
    const together = list.some((o, j) => j !== i && Math.abs(Number(o.t) - Number(e.t)) < 0.3);
    const err = Number.isFinite(m) ? (m - want) * 1000 : null;
    const lic = sfxLicense(e);
    return {
      t: r3(e.t), frame: Math.round(e.t * f), onFrame: Math.abs(e.t * f - Math.round(e.t * f)) < 1e-3,
      measured: Number.isFinite(m) ? r3(m) : null, errMs: err == null ? null : Math.round(err * 10) / 10,
      errFrames: err == null ? null : Math.round((err / 1000) * f * 100) / 100, together,
      peakOffsetMs: Number.isFinite(want) ? Math.round((want - Number(e.t)) * 1000) : null,
      type: e.type, why: e.why || '', ...lic,
    };
  });
  const solo = rows.filter((r) => !r.together && r.errFrames != null);
  return {
    fps: f, count: rows.length, onFrame: rows.every((r) => r.onFrame),
    worstFrames: solo.length ? Math.max(...solo.map((r) => Math.abs(r.errFrames))) : null,
    measuredSolo: solo.length, rows,
  };
}

/** Linhas de crédito dos efeitos (o que pede atribuição: CC BY / CC BY-SA). Puro. */
export function sfxCreditLines(rows) {
  return [...new Set((rows || []).filter((r) => r.credit && !/cc0|domínio público|public domain/i.test(`${r.license} ${r.credit}`)).map((r) => r.credit))];
}
