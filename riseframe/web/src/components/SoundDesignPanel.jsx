import React, { useEffect, useRef, useState } from 'react';
import { C } from '../theme.js';
import {
  soundStatusApi, soundAnalyzeApi, soundJobApi, soundAnalysisApi, soundSearchApi, soundComposeApi, soundTimelineApi, soundPatchApi,
  soundMixApi, soundRenderApi, soundLicenseApi, soundAcquireApi, soundIngestApi, soundDownload, mediaFileUrl,
} from '../api.js';
import { EVENT_TYPES } from '../../../shared/soundEvents.js';
import { TRACKS, CATEGORIES, DENSITY, MUSIC_QUERIES } from '../../../shared/soundPlan.js';

/**
 * Sound Design dentro do editor (aba Áudio): 1) análise do vídeo, 2) músicas, 3) efeitos,
 * 4) composição automática, 5) trilhas (cada clipe editável: tempo, ganho, fades, trocar,
 * licença, remover, regerar a trilha), 6) mixagem e 7) render/exportação. Os clipes entram na
 * timeline do editor como camadas de áudio comuns (onApply); mexer neles na timeline volta para
 * cá (sincroniza com o servidor). Só gravações reais dos acervos ou importadas pela pessoa.
 */
const btn = (on = false, off = false) => ({ padding: '5px 10px', borderRadius: 7, border: `1px solid ${on ? 'rgba(255,106,26,0.6)' : C.border}`, background: on ? 'rgba(255,106,26,0.18)' : 'rgba(255,255,255,0.04)', color: off ? C.faint : C.text, fontSize: 12, fontWeight: 650, cursor: off ? 'not-allowed' : 'pointer', fontFamily: 'inherit', opacity: off ? 0.55 : 1 });
const inp = { height: 26, borderRadius: 6, border: `1px solid ${C.border}`, background: '#101016', color: C.text, fontSize: 12, padding: '0 6px', fontFamily: 'inherit' };
const H = ({ n, children }) => <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 0.6, color: C.faint, marginTop: 4 }}>{n}. {children}</div>;
const fmt = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;
const SD_TRACKS = ['music', 'ambience', 'whoosh', 'impact', 'foley', 'logo'];
const dbOf = (v) => 20 * Math.log10(Math.max(1e-4, Number(v) || 0));

export default function SoundDesignPanel({ projectId, dur = 0, cur = 0, segments = [], editorEvents = [], sdMedia = [], onApply, onSeek }) {
  const [status, setStatus] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [data, setData] = useState(null); // { timeline, layers, mixProfile }
  const [job, setJob] = useState(null);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [mode, setMode] = useState('commercial');
  const [density, setDensity] = useState('normal');
  const [want, setWant] = useState(() => new Set(SD_TRACKS));
  const [mood, setMood] = useState('');
  const [ocr, setOcr] = useState(false);
  const [off, setOff] = useState(() => new Set()); // eventos sem som (ajuste manual)
  const [lic, setLic] = useState(null); // { assetId, data }
  const [swap, setSwap] = useState(null); // clipId com a lista de troca aberta
  const [mq, setMq] = useState('');
  const [mRes, setMRes] = useState(null);
  const [fq, setFq] = useState('');
  const [fRes, setFRes] = useState(null);
  const [fTrack, setFTrack] = useState('whoosh');
  const [render, setRender] = useState(null);
  const [problems, setProblems] = useState([]);
  const [ing, setIng] = useState({ provider: 'mixkit', sourceUrl: '', title: '', kind: 'sfx', confirmed: false, file: null });
  const afterJob = useRef(null);
  const audio = useRef(null);
  const tl = data?.timeline || null;

  useEffect(() => {
    if (!projectId) return;
    soundStatusApi().then(setStatus).catch(() => {});
    soundTimelineApi(projectId).then((d) => { if (d) setData(d); }).catch(() => {});
  }, [projectId]);
  useEffect(() => () => { try { audio.current?.pause(); } catch { /* sem áudio */ } }, []);

  // acompanha o job (análise, composição ou render) até terminar
  useEffect(() => {
    if (!job || ['done', 'error'].includes(job.status)) return undefined;
    const t = setInterval(async () => {
      try {
        const j = await soundJobApi(job.id);
        setJob(j);
        if (j.status === 'done' || j.status === 'error') {
          clearInterval(t);
          if (j.status === 'error') { setErr(j.error || 'falhou'); if (j.details) setProblems(j.details); return; }
          await afterJob.current?.(j);
        }
      } catch (e) { setErr(e.message); clearInterval(t); }
    }, 1200);
    return () => clearInterval(t);
  }, [job?.id, job?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const apply = (d) => { setData(d); onApply?.(d.layers || []); };

  async function analyze(then = null) {
    setErr(''); setNote('Analisando o vídeo…');
    try {
      afterJob.current = async (j) => {
        const a = await soundAnalysisApi(j.result.analysisId, projectId);
        setAnalysis(a);
        setNote(`Análise pronta: ${a.events.filter((e) => !['speech', 'silence'].includes(e.type)).length} eventos visuais (${a.engine.sampler === 'python' ? 'OpenCV + PySceneDetect' : 'FFmpeg'}).`);
        if (then) await then(a);
      };
      setJob(await soundAnalyzeApi({ projectId, segments, editorEvents, ocr }));
    } catch (e) { setErr(e.message); setNote(''); }
  }

  async function compose(tracks = null, a = analysis) {
    if (!a) { analyze((an) => compose(tracks, an)); return; }
    setErr(''); setProblems([]); setNote(tracks ? `Regerando ${tracks.map((k) => TRACKS[k]?.label).join(', ')}…` : 'Buscando sons reais nos acervos e montando as trilhas…');
    try {
      afterJob.current = async (j) => {
        const d = await soundTimelineApi(projectId);
        if (d) apply(d);
        const errs = j.result.providerErrors || [];
        setNote(`${j.result.clips} clipe(s) em ${j.result.tracks.filter((k) => k !== 'voice').length} trilha(s).${j.result.warnings?.length ? ` ${j.result.warnings[0]}.` : ''}${errs.length ? ` Acervo: ${errs.map((e) => `${e.provider} (${e.code})`).join(', ')}.` : ''}`);
      };
      setJob(await soundComposeApi({
        projectId, analysisId: a.id, mode, density, tracks: tracks || [...want],
        overrides: { disabled: [...off] }, music: { enabled: want.has('music'), ...(mood ? { mood } : {}) }, ambience: { enabled: want.has('ambience') },
      }));
    } catch (e) { setErr(e.message); setNote(''); }
  }

  async function patch(ops) {
    if (!tl) return;
    try { apply(await soundPatchApi(projectId, { version: tl.version, ops })); } catch (e) {
      if (e.status === 409) { const d = await soundTimelineApi(projectId); if (d) apply(d); setErr('a timeline mudou em outra aba; recarreguei'); } else setErr(e.message);
    }
  }

  // mexeu no clipe direto na timeline do editor → manda para o servidor (sem reaplicar)
  const syncRef = useRef(null);
  useEffect(() => {
    if (!tl) return undefined;
    clearTimeout(syncRef.current);
    syncRef.current = setTimeout(async () => {
      const byClip = new Map(sdMedia.map((m) => [m.sd?.clipId, m]));
      const tracks = Object.fromEntries(tl.tracks.map((t) => [t.key, t]));
      const ops = [];
      for (const c of tl.clips) {
        if (tracks[c.track]?.muted) continue;
        const m = byClip.get(c.id);
        if (!m) { if (c.mediaId) ops.push({ op: 'remove', id: c.id }); continue; }
        const gainDb = +(dbOf(m.volume) - (tracks[c.track]?.gainDb || 0)).toFixed(2);
        const ch = {};
        for (const k of ['start', 'offset', 'duration', 'fadeIn', 'fadeOut']) if (Math.abs((Number(m[k]) || 0) - (Number(c[k]) || 0)) > 0.005) ch[k] = Number(m[k]) || 0;
        if (Math.abs(gainDb - (c.gainDb || 0)) > 0.1 && Number(m.volume) < 1.999) ch.gainDb = gainDb;
        if (Object.keys(ch).length) ops.push({ op: 'update', id: c.id, ...ch });
      }
      if (!ops.length) return;
      try { setData(await soundPatchApi(projectId, { version: tl.version, ops })); } catch { /* recarrega na próxima ação */ }
    }, 1500);
    return () => clearTimeout(syncRef.current);
  }, [sdMedia]); // eslint-disable-line react-hooks/exhaustive-deps

  function preview(src, from = 0, len = null) {
    const a = audio.current || (audio.current = new Audio());
    a.pause();
    a.src = src;
    a.currentTime = from;
    a.play().catch(() => setErr('não deu para tocar a prévia'));
    if (len) setTimeout(() => { if (a.src.endsWith(src) || a.src === src) a.pause(); }, len * 1000 + 50);
  }

  async function search(kind) {
    const q = kind === 'music' ? mq : fq;
    if (!q.trim()) return;
    setErr('');
    try {
      const r = await soundSearchApi({ query: q, kind: kind === 'music' ? 'music' : fTrack === 'ambience' ? 'ambience' : 'sfx', use: mode === 'personal' ? 'personal' : 'commercial' });
      (kind === 'music' ? setMRes : setFRes)(r);
    } catch (e) { setErr(e.message); }
  }
  async function useFound(a, kind) {
    setErr(''); setNote(`Trazendo "${a.title}"…`);
    try {
      const r = await soundAcquireApi({ provider: a.provider, providerId: a.providerId, kind: a.kind, category: kind === 'music' ? 'music' : fTrack });
      if (!tl) { setNote('Som na biblioteca. Gere o sound design para criar as trilhas.'); return; }
      if (kind === 'music') {
        const len = Math.min(dur, r.asset.duration || dur);
        await patch([...tl.clips.filter((c) => c.track === 'music').map((c) => ({ op: 'remove', id: c.id })), { op: 'add', track: 'music', assetId: r.asset.id, start: 0, duration: len, fadeIn: 1, fadeOut: 2.5, gainDb: -10, duck: true }]);
      } else {
        await patch([{ op: 'add', track: fTrack, assetId: r.asset.id, start: +cur.toFixed(3), duck: fTrack === 'ambience' }]);
      }
      setNote(`"${r.asset.title}" na trilha ${kind === 'music' ? 'Música' : TRACKS[fTrack].label}.`);
    } catch (e) { setErr(e.message); setNote(''); }
  }
  async function ingest() {
    setErr('');
    try {
      const a = await soundIngestApi({ ...ing, category: ing.kind === 'music' ? 'music' : ing.kind === 'ambience' ? 'ambience' : fTrack === 'foley' ? 'foley_click' : fTrack });
      setNote(`"${a.title}" importado (${a.license.code}). Ele entra nas próximas composições e nas buscas.`);
      setIng((s) => ({ ...s, sourceUrl: '', title: '', file: null, confirmed: false }));
    } catch (e) { setErr(e.message); }
  }
  async function exportMix() {
    setErr(''); setProblems([]); setRender(null); setNote('Mixando…');
    try {
      afterJob.current = async (j) => { setRender(j.result); setNote(`Pronto: ${j.result.lufs.after} LUFS, pico ${j.result.lufs.truePeak} dBTP.`); };
      setJob(await soundRenderApi({ projectId, mode }));
    } catch (e) { setErr(e.message); setProblems(e.problems || []); setNote(''); }
  }
  async function showLicense(assetId) {
    if (lic?.assetId === assetId) { setLic(null); return; }
    try { setLic({ assetId, data: await soundLicenseApi(assetId) }); } catch (e) { setErr(e.message); }
  }

  const busy = job && !['done', 'error'].includes(job.status);
  const visualEvents = (analysis?.events || []).filter((e) => !['speech', 'silence'].includes(e.type));
  const box = { border: `1px solid ${C.border}`, borderRadius: 10, padding: 10, display: 'grid', gap: 8, background: 'rgba(0,0,0,0.2)' };
  const resultList = (res, kind) => (
    <div style={{ display: 'grid', gap: 4, maxHeight: 220, overflow: 'auto' }}>
      {(res?.errors || []).map((e) => <div key={e.provider} style={{ fontSize: 11, color: '#F59E0B' }}>{e.provider}: {e.message}</div>)}
      {res && !res.results.length && <div style={{ fontSize: 11.5, color: C.faint }}>Nada encontrado.</div>}
      {(res?.results || []).slice(0, 25).map((a) => (
        <div key={`${a.provider}:${a.providerId}`} data-sd-result style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
          <button type="button" onClick={() => a.previewUrl && preview(a.previewUrl)} disabled={!a.previewUrl} style={btn(false, !a.previewUrl)} aria-label={`Ouvir ${a.title}`}>▶</button>
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={`${a.title} — ${a.creator} (${a.provider}${a.origin ? `/${a.origin}` : ''})`}>{a.title} <span style={{ color: C.faint }}>· {a.creator || a.provider} · {a.duration ? `${a.duration}s` : '?'}</span></span>
          <span title={a.licenseCheck?.reasons?.join('; ') || 'liberado para este uso'} style={{ fontSize: 10.5, padding: '1px 6px', borderRadius: 5, background: a.licenseCheck?.eligible ? 'rgba(34,197,94,0.15)' : 'rgba(239,68,68,0.15)', color: a.licenseCheck?.eligible ? '#4ADE80' : '#F87171' }}>{a.licenseCheck?.label || a.license?.code}</span>
          <button type="button" disabled={!a.licenseCheck?.eligible || !['openverse', 'freesound'].includes(a.provider)} onClick={() => useFound(a, kind)} style={btn(true, !a.licenseCheck?.eligible)}>{kind === 'music' ? 'Usar' : 'No playhead'}</button>
        </div>
      ))}
    </div>
  );

  return (
    <div data-sound-design style={{ background: 'rgba(0,0,0,0.28)', border: `1px solid ${C.border}`, borderRadius: 12, padding: 14, display: 'grid', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <b style={{ fontSize: 13.5 }}>Sound Design</b>
        <span style={{ fontSize: 11, color: C.faint }}>sons e músicas reais dos acervos · cada clipe editável na timeline</span>
      </div>
      {status && (
        <div style={{ fontSize: 10.5, color: C.faint, lineHeight: 1.5 }}>
          Acervos: {Object.entries(status.providers).map(([id, p]) => `${p.label} ${p.active ? '✓' : '—'}${id === 'freesound' && p.active && !p.commercialApproved ? ' (só pessoal)' : ''}`).join(' · ')} · análise: {status.engine === 'opencv' ? 'OpenCV/PySceneDetect' : 'FFmpeg'}
        </div>
      )}
      {(note || busy) && <div data-sd-note style={{ fontSize: 12, color: C.muted }}>{note}{busy ? ` ${Math.round((job.progress || 0) * 100)}%${job.status === 'retrying' ? ' (acervo ocupado — tentando de novo)' : ''}` : ''}</div>}
      {err && <div data-sd-error style={{ fontSize: 12, color: '#F87171' }}>{err}</div>}
      {problems.length > 0 && <div style={{ fontSize: 11.5, color: '#F87171' }}>{problems.map((p) => <div key={p.assetId}>• {p.title}: {p.reasons.join('; ')}</div>)}</div>}

      <H n={1}>ANÁLISE DO VÍDEO</H>
      <div style={box}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <button type="button" data-sd-analyze disabled={busy} onClick={() => analyze()} style={btn(true, busy)}>{analysis ? 'Analisar de novo' : 'Analisar o vídeo'}</button>
          {status?.python?.libs?.paddleocr && <label style={{ fontSize: 11.5, color: C.muted }}><input type="checkbox" checked={ocr} onChange={(e) => setOcr(e.target.checked)} /> ler texto na imagem (OCR)</label>}
        </div>
        {analysis && (
          <>
            <div style={{ fontSize: 11.5, color: C.muted }}>{analysis.scenes.length} cena(s) · {Object.entries(analysis.counts).filter(([k]) => !['speech', 'silence'].includes(k)).map(([k, v]) => `${v} ${EVENT_TYPES[k] || k}`).join(' · ')}</div>
            <div style={{ display: 'grid', gap: 2, maxHeight: 170, overflow: 'auto' }}>
              {visualEvents.slice(0, 60).map((e) => (
                <label key={e.id} style={{ display: 'flex', gap: 6, fontSize: 11.5, alignItems: 'center', color: off.has(e.id) ? C.faint : C.text }}>
                  <input type="checkbox" checked={!off.has(e.id)} onChange={() => setOff((s) => { const n = new Set(s); if (n.has(e.id)) n.delete(e.id); else n.add(e.id); return n; })} title="Desmarque para este evento não ganhar som" />
                  <button type="button" onClick={() => onSeek?.(e.t)} style={{ ...btn(), padding: '1px 6px', fontSize: 11 }}>{fmt(e.t)}</button>
                  {EVENT_TYPES[e.type] || e.type} <span style={{ color: C.faint }}>força {Math.round(e.intensity * 100)}% · {e.source}{e.meta?.text ? ` · "${e.meta.text}"` : ''}</span>
                </label>
              ))}
            </div>
          </>
        )}
      </div>

      <H n={2}>BIBLIOTECA DE MÚSICAS</H>
      <div style={box}>
        <div style={{ display: 'flex', gap: 6 }}>
          <input value={mq} onChange={(e) => setMq(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search('music')} placeholder="ex.: cinematic piano" style={{ ...inp, flex: 1 }} aria-label="Buscar música" />
          <button type="button" onClick={() => search('music')} style={btn()}>Buscar</button>
        </div>
        {resultList(mRes, 'music')}
      </div>

      <H n={3}>BIBLIOTECA DE EFEITOS</H>
      <div style={box}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <input value={fq} onChange={(e) => setFq(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search('sfx')} placeholder="ex.: whoosh, impact, rain" style={{ ...inp, flex: 1, minWidth: 120 }} aria-label="Buscar efeito" />
          <select value={fTrack} onChange={(e) => setFTrack(e.target.value)} style={inp} aria-label="Trilha do efeito">{SD_TRACKS.filter((k) => k !== 'music').map((k) => <option key={k} value={k}>{TRACKS[k].label}</option>)}</select>
          <button type="button" onClick={() => search('sfx')} style={btn()}>Buscar</button>
        </div>
        {resultList(fRes, 'sfx')}
        <details>
          <summary style={{ fontSize: 11.5, color: C.muted, cursor: 'pointer' }}>Importar som do Pixabay ou Mixkit (arquivo que você baixou)</summary>
          <div style={{ display: 'grid', gap: 6, marginTop: 6 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <select value={ing.provider} onChange={(e) => setIng((s) => ({ ...s, provider: e.target.value }))} style={inp}><option value="mixkit">Mixkit</option><option value="pixabay">Pixabay</option></select>
              <select value={ing.kind} onChange={(e) => setIng((s) => ({ ...s, kind: e.target.value }))} style={inp}><option value="sfx">Efeito</option><option value="ambience">Ambiente</option><option value="music">Música</option></select>
              <input type="file" accept="audio/*" onChange={(e) => setIng((s) => ({ ...s, file: e.target.files?.[0] || null }))} style={{ fontSize: 11 }} />
            </div>
            <input value={ing.sourceUrl} onChange={(e) => setIng((s) => ({ ...s, sourceUrl: e.target.value }))} placeholder={`página do som no ${ing.provider === 'mixkit' ? 'mixkit.co' : 'pixabay.com'}`} style={inp} />
            <input value={ing.title} onChange={(e) => setIng((s) => ({ ...s, title: e.target.value }))} placeholder="título" style={inp} />
            <label style={{ fontSize: 11.5, color: C.muted }}><input type="checkbox" checked={ing.confirmed} onChange={(e) => setIng((s) => ({ ...s, confirmed: e.target.checked }))} /> baixei este arquivo nessa página, com a licença do site</label>
            <button type="button" disabled={!ing.file || !ing.confirmed || !ing.sourceUrl} onClick={ingest} style={btn(true, !ing.file || !ing.confirmed || !ing.sourceUrl)}>Importar</button>
          </div>
        </details>
      </div>

      <H n={4}>COMPOSIÇÃO AUTOMÁTICA</H>
      <div style={box}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <select value={mode} onChange={(e) => setMode(e.target.value)} style={inp} aria-label="Uso"><option value="commercial">Uso comercial</option><option value="personal">Uso pessoal</option></select>
          <select value={density} onChange={(e) => setDensity(e.target.value)} style={inp} aria-label="Densidade">{Object.keys(DENSITY).map((d) => <option key={d} value={d}>{d === 'sutil' ? 'Sutil' : d === 'intenso' ? 'Intenso' : 'Normal'}</option>)}</select>
          <select value={mood} onChange={(e) => setMood(e.target.value)} style={inp} aria-label="Clima da música"><option value="">Música: clima automático</option>{Object.keys(MUSIC_QUERIES).map((m) => <option key={m} value={m}>{m}</option>)}</select>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {SD_TRACKS.map((k) => <label key={k} style={{ fontSize: 11.5, color: C.muted }}><input type="checkbox" checked={want.has(k)} onChange={() => setWant((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; })} /> {TRACKS[k].label}</label>)}
        </div>
        <button type="button" data-sd-compose disabled={busy || !want.size} onClick={() => compose()} style={btn(true, busy)}>{tl ? 'Gerar de novo (tudo)' : 'Gerar sound design completo'}</button>
      </div>

      {tl && (
        <>
          <H n={5}>TRILHAS</H>
          <div style={box}>
            {tl.tracks.filter((t) => t.key !== 'voice').map((t) => {
              const clips = tl.clips.filter((c) => c.track === t.key);
              return (
                <div key={t.key} data-sd-track={t.key} style={{ display: 'grid', gap: 4, paddingBottom: 6, borderBottom: `1px solid ${C.border}` }}>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    <b style={{ fontSize: 12 }}>{t.label}</b>
                    <span style={{ fontSize: 11, color: C.faint }}>{clips.length} clipe(s)</span>
                    <label style={{ fontSize: 11, color: C.muted, marginLeft: 'auto' }}>ganho <input type="number" step="0.5" value={t.gainDb} onChange={(e) => patch([{ op: 'track', key: t.key, gainDb: Number(e.target.value) }])} style={{ ...inp, width: 56 }} /> dB</label>
                    <label style={{ fontSize: 11, color: C.muted }}><input type="checkbox" checked={t.muted} onChange={(e) => patch([{ op: 'track', key: t.key, muted: e.target.checked }])} /> mudo</label>
                    <label style={{ fontSize: 11, color: C.muted }}><input type="checkbox" checked={t.solo} onChange={(e) => patch([{ op: 'track', key: t.key, solo: e.target.checked }])} /> solo</label>
                    <button type="button" disabled={busy} onClick={() => compose([t.key])} style={btn(false, busy)}>Regerar</button>
                  </div>
                  {clips.map((c) => {
                    const a = tl.assets[c.assetId] || {};
                    const cands = (tl.candidates?.[c.category === 'ambience' ? Object.keys(tl.candidates).find((k) => k.startsWith('ambience')) : c.category] || []).filter((x) => x.assetId !== c.assetId);
                    return (
                      <div key={c.id} data-sd-clip={c.id} style={{ display: 'grid', gap: 3, fontSize: 11.5 }}>
                        <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap' }}>
                          <button type="button" onClick={() => c.mediaId && preview(mediaFileUrl(c.mediaId), c.offset, Math.min(c.duration, 12))} style={{ ...btn(), padding: '1px 6px' }} aria-label="Ouvir o clipe">▶</button>
                          <span style={{ flex: '1 1 120px', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={`${a.title} — ${a.creator} · ${a.licenseLabel}`}>{a.title || 'som'}{c.category && c.category !== t.key ? <span style={{ color: C.faint }}> · {CATEGORIES[c.category]?.label || c.category}</span> : null}</span>
                          <label title="Início (s)">⏱<input type="number" step="0.01" min="0" value={c.start} onChange={(e) => patch([{ op: 'update', id: c.id, start: Number(e.target.value) }])} style={{ ...inp, width: 64 }} /></label>
                          <label title="Ganho (dB)">dB<input type="number" step="0.5" value={c.gainDb} onChange={(e) => patch([{ op: 'update', id: c.id, gainDb: Number(e.target.value) }])} style={{ ...inp, width: 52 }} /></label>
                          <label title="Fade de entrada (s)">↗<input type="number" step="0.05" min="0" value={c.fadeIn} onChange={(e) => patch([{ op: 'update', id: c.id, fadeIn: Number(e.target.value) }])} style={{ ...inp, width: 50 }} /></label>
                          <label title="Fade de saída (s)">↘<input type="number" step="0.05" min="0" value={c.fadeOut} onChange={(e) => patch([{ op: 'update', id: c.id, fadeOut: Number(e.target.value) }])} style={{ ...inp, width: 50 }} /></label>
                          <button type="button" onClick={() => onSeek?.(c.start)} style={{ ...btn(), padding: '1px 6px' }} title="Ir até o clipe">↦</button>
                          <button type="button" disabled={!cands.length} onClick={() => setSwap(swap === c.id ? null : c.id)} style={{ ...btn(false, !cands.length), padding: '1px 6px' }} title="Trocar por outro som da mesma categoria">Trocar</button>
                          <button type="button" onClick={() => showLicense(c.assetId)} style={{ ...btn(lic?.assetId === c.assetId), padding: '1px 6px' }} title="Origem e licença">Licença</button>
                          <button type="button" onClick={() => patch([{ op: 'remove', id: c.id }])} style={{ ...btn(), padding: '1px 6px', color: '#F87171' }} aria-label="Remover o clipe">✕</button>
                        </div>
                        {swap === c.id && (
                          <div style={{ display: 'grid', gap: 2, paddingLeft: 18 }}>
                            {cands.map((x) => { const ca = tl.assets[x.assetId] || {}; return (
                              <div key={x.assetId} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                                <button type="button" onClick={() => ca.mediaId && preview(mediaFileUrl(ca.mediaId), 0, 6)} style={{ ...btn(), padding: '1px 6px' }}>▶</button>
                                <span style={{ flex: 1 }}>{ca.title} <span style={{ color: C.faint }}>nota {Math.round(x.score * 100)} · {ca.licenseLabel}</span></span>
                                <button type="button" onClick={() => { setSwap(null); patch([{ op: 'replace', id: c.id, assetId: x.assetId }]); }} style={btn(true)}>Usar</button>
                              </div>
                            ); })}
                          </div>
                        )}
                        {lic?.assetId === c.assetId && lic.data && (
                          <div data-sd-license style={{ paddingLeft: 18, color: C.muted, lineHeight: 1.5 }}>
                            <div>{lic.data.asset.title} — {lic.data.asset.creator || '—'} · {lic.data.asset.provider}{lic.data.asset.origin ? `/${lic.data.asset.origin}` : ''}</div>
                            <div>Licença: {lic.data.commercial.label}{lic.data.license?.url ? <> · <a href={lic.data.license.url} target="_blank" rel="noreferrer" style={{ color: C.orangeSoft }}>texto</a></> : null}{lic.data.asset.sourceUrl ? <> · <a href={lic.data.asset.sourceUrl} target="_blank" rel="noreferrer" style={{ color: C.orangeSoft }}>página</a></> : null}</div>
                            <div>Comercial: {lic.data.commercial.eligible ? 'liberado' : `não — ${lic.data.commercial.reasons.join('; ')}`}</div>
                            {lic.data.attribution && <div>Crédito: {lic.data.attribution}</div>}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
            {(tl.report?.warnings || []).length > 0 && <div style={{ fontSize: 11, color: '#F59E0B' }}>{tl.report.warnings.slice(0, 4).join(' · ')}</div>}
          </div>

          <H n={6}>MIXAGEM</H>
          <div style={box}>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', fontSize: 11.5, color: C.muted }}>
              <label>Música abaixa na fala <select defaultValue={data?.mixProfile?.musicDuck || 'medio'} onChange={(e) => soundMixApi(projectId, { musicDuck: e.target.value }).then((r) => setData((d) => ({ ...d, mixProfile: r.mixProfile }))).catch((x) => setErr(x.message))} style={inp}><option value="off">não</option><option value="suave">pouco</option><option value="medio">médio</option><option value="forte">muito</option></select></label>
              <label>Volume final <input type="number" step="0.5" min="-24" max="-9" defaultValue={data?.mixProfile?.masterLufs ?? -14} onBlur={(e) => soundMixApi(projectId, { masterLufs: Number(e.target.value) }).catch((x) => setErr(x.message))} style={{ ...inp, width: 60 }} /> LUFS</label>
              {tl.report?.beatAlign && <span>batidas nos cortes: {tl.report.beatAlign.onBeat}/{tl.report.beatAlign.of}</span>}
            </div>
            <div style={{ fontSize: 10.5, color: C.faint }}>Na exportação normal do editor, a música e o ambiente abaixam na fala e os efeitos não. O render abaixo gera também o WAV da mistura e uma trilha (stem) por grupo.</div>
          </div>

          <H n={7}>RENDER E EXPORTAÇÃO</H>
          <div style={box}>
            <button type="button" data-sd-render disabled={busy} onClick={exportMix} style={btn(true, busy)}>Exportar mix ({mode === 'commercial' ? 'comercial' : 'pessoal'}): vídeo + WAV + stems</button>
            {render && (
              <div data-sd-render-files style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button type="button" onClick={() => soundDownload(render.files.video, 'sound-design.mp4').catch((e) => setErr(e.message))} style={btn(true)}>Vídeo final (MP4)</button>
                <button type="button" onClick={() => soundDownload(render.files.mix, 'mix.wav').catch((e) => setErr(e.message))} style={btn()}>Mix (WAV)</button>
                {Object.entries(render.files.stems).map(([k, u]) => <button key={k} type="button" onClick={() => soundDownload(u, `stem-${k}.wav`).catch((e) => setErr(e.message))} style={btn()}>{TRACKS[k]?.label || k}</button>)}
                <button type="button" onClick={() => soundDownload(render.files.manifest, 'licencas-e-clipes.json').catch((e) => setErr(e.message))} style={btn()}>Licenças (JSON)</button>
              </div>
            )}
            {(tl.credits || []).length > 0 && (
              <div style={{ fontSize: 11.5, color: C.muted }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>Créditos para a descrição <button type="button" onClick={() => navigator.clipboard?.writeText(tl.credits.join('\n'))} style={{ ...btn(), padding: '1px 6px' }}>Copiar</button></div>
                {tl.credits.map((c) => <div key={c}>{c}</div>)}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
