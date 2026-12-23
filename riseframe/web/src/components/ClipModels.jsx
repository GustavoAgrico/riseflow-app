import React, { useEffect, useRef } from 'react';
import { C } from '../theme.js';
import PodcastPeople from './PodcastPeople.jsx';
import { PODCAST_STYLES, CLIP_LENGTHS } from '../../../shared/podcastCut.js';

/**
 * Podcast / Cortes (v1.151): só o que importa para cortes — o modelo de edição, quantos cortes, a
 * duração e os nomes. Cada corte sai com a edição completa do modelo (shared/podcastCut.js).
 */
export const CLIP_MODELS = [
  ['auto', 'Automático', 'Cada corte ganha o modelo que combina com ele: relato na história pesada, etapas quando há números, entrevista no resto.'],
  ...['entrevista', 'relato', 'etapas', 'dinamico', 'autoridade', 'ensinamento', 'conselho', 'documentario'].map((id) => [id, PODCAST_STYLES[id].label, PODCAST_STYLES[id].hint]),
  ['simples', 'Só legenda e cor', 'Sem câmeras, cartões, sons nem trilha: o trecho cortado com a legenda que você escolher.'],
];
export const clipModelOf = (o) => (CLIP_MODELS.some(([id]) => id === o?.clipModel) ? o.clipModel : 'auto');

// ─── miniaturas desenhadas (a composição de cada modelo) ───
const T = (ctx, t, x, y, font, color, align = 'left') => {
  ctx.font = font;
  // cabe no quadro (108 de largura, 7 de margem)
  const room = align === 'center' ? 94 : 101 - x;
  const k = Math.min(1, room / ctx.measureText(t).width);
  if (k < 1) ctx.font = font.replace(/([\d.]+)px/, (_, n) => `${(n * k).toFixed(1)}px`);
  ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(t, x, y);
};
function person(ctx, W, H, { x = 0.5, y = 0.3, s = 1, skin = '#6b5650', shirt = '#17181d' } = {}) {
  ctx.fillStyle = shirt;
  ctx.beginPath(); ctx.ellipse(W * x, H * (y + 0.42 * s), W * 0.42 * s, H * 0.26 * s, 0, Math.PI, 0); ctx.rect(W * (x - 0.42 * s), H * (y + 0.419 * s), W * 0.84 * s, H); ctx.fill();
  ctx.fillStyle = skin;
  ctx.fillRect(W * (x - 0.06 * s), H * (y + 0.06 * s), W * 0.12 * s, H * 0.13 * s);
  ctx.beginPath(); ctx.ellipse(W * x, H * y, W * 0.145 * s, H * 0.1 * s, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1d1614';
  ctx.beginPath(); ctx.ellipse(W * x, H * (y - 0.045 * s), W * 0.15 * s, H * 0.065 * s, 0, Math.PI, 0); ctx.fill();
}
function bg(ctx, W, H, a, b) { const g = ctx.createRadialGradient(W * 0.6, H * 0.25, 4, W * 0.5, H * 0.4, H * 0.75); g.addColorStop(0, a); g.addColorStop(1, b); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
function shade(ctx, W, H, k = 0.95) { const g = ctx.createLinearGradient(0, H * 0.42, 0, H); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.6, `rgba(0,0,0,${k * 0.8})`); g.addColorStop(1, `rgba(0,0,0,${k})`); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
const SANS = 'Inter, Poppins, sans-serif';
const SERIF = '"EB Garamond", Georgia, serif';
const DRAW = {
  entrevista(ctx, W, H) {
    bg(ctx, W, H, '#4a3f3a', '#101014'); person(ctx, W, H); shade(ctx, W, H);
    T(ctx, 'eu trabalhei', W * 0.12, H * 0.62, `600 10px ${SANS}`, '#fff');
    T(ctx, 'IMPOSSÍVEL', W * 0.12, H * 0.695, `900 15px ${SANS}`, '#FF4B4B');
    T(ctx, 'todos os dias', W * 0.3, H * 0.755, `italic 500 14px ${SERIF}`, '#fff');
    T(ctx, 'e depois?', W * 0.3, H * 0.83, `700 10px ${SANS}`, '#FFC64A');
  },
  relato(ctx, W, H) {
    bg(ctx, W, H, '#1a1d25', '#030304'); person(ctx, W, H, { s: 1.15, skin: '#57463f', shirt: '#08090b' }); shade(ctx, W, H, 1);
    T(ctx, 'foi uma', W * 0.16, H * 0.665, `500 11px ${SANS}`, '#fff');
    T(ctx, 'dor enorme', W * 0.24, H * 0.735, `600 14px ${SANS}`, '#E33A45');
    ctx.globalAlpha = 0.45; T(ctx, 'de verdade', W * 0.4, H * 0.795, `500 11px ${SANS}`, '#fff'); ctx.globalAlpha = 1;
  },
  etapas(ctx, W, H) {
    bg(ctx, W, H, '#26262c', '#0b0b0d');
    ctx.fillStyle = '#E3202B'; ctx.beginPath(); ctx.roundRect(W * 0.27, H * 0.13, W * 0.46, 10, 5); ctx.fill();
    T(ctx, 'O DESAFIO', W / 2, H * 0.13 + 7.6, `800 6.5px ${SANS}`, '#fff', 'center');
    T(ctx, '2', W / 2, H * 0.42, `900 44px ${SANS}`, '#fff', 'center');
    T(ctx, 'HORAS', W / 2, H * 0.5, `900 12px ${SANS}`, '#E3202B', 'center');
    ['$5', '2 H', '3'].forEach((t, i) => { ctx.strokeStyle = i < 2 ? '#E3202B' : '#3a3a42'; ctx.strokeRect(W * (0.12 + i * 0.26), H * 0.57, W * 0.24, 16); T(ctx, t, W * (0.24 + i * 0.26), H * 0.57 + 11, `800 8px ${SANS}`, i < 2 ? '#fff' : '#5a5a62', 'center'); });
    T(ctx, 'você tem', W / 2, H * 0.8, `700 11px ${SANS}`, '#fff', 'center');
  },
  dinamico(ctx, W, H) {
    bg(ctx, W, H, '#5a1518', '#0b0708'); person(ctx, W, H, { x: 0.46 }); shade(ctx, W, H, 0.7);
    T(ctx, 'não é sobre', W / 2, H * 0.66, `italic 500 13px ${SERIF}`, '#fff', 'center');
    ctx.shadowColor = '#FF2028'; ctx.shadowBlur = 9; T(ctx, 'QUALIDADE', W / 2, H * 0.73, `900 15px ${SANS}`, '#FF3038', 'center'); ctx.shadowBlur = 0;
    ctx.strokeStyle = '#FF3038'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(W * 0.18, H * 0.755); ctx.lineTo(W * 0.82, H * 0.745); ctx.stroke();
  },
  autoridade(ctx, W, H) {
    bg(ctx, W, H, '#31465c', '#0a0e14'); person(ctx, W, H, { y: 0.46 });
    ctx.shadowColor = '#000'; ctx.shadowOffsetY = 3; T(ctx, 'O MELHOR', W / 2, H * 0.17, `900 17px ${SANS}`, '#CFE6FF', 'center'); ctx.shadowOffsetY = 0;
    T(ctx, 'investimento', W / 2, H * 0.235, `italic 500 14px ${SERIF}`, '#fff', 'center');
    ctx.strokeStyle = '#2ED47A'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(W * 0.1, H * 0.84); ctx.lineTo(W * 0.35, H * 0.76); ctx.lineTo(W * 0.55, H * 0.8); ctx.lineTo(W * 0.9, H * 0.64); ctx.stroke();
  },
  ensinamento(ctx, W, H) {
    bg(ctx, W, H, '#4d4132', '#0f0d0a'); person(ctx, W, H); shade(ctx, W, H, 0.7);
    T(ctx, 'guardar aquele', W / 2, H * 0.6, `400 10px ${SANS}`, '#fff', 'center');
    ctx.shadowColor = '#F5B733'; ctx.shadowBlur = 8; T(ctx, 'Momento', W / 2, H * 0.69, `900 19px ${SANS}`, '#FFC94D', 'center'); ctx.shadowBlur = 0;
  },
  conselho(ctx, W, H) {
    bg(ctx, W, H, '#3a4150', '#0c0d11'); person(ctx, W, H, { s: 1.6, y: 0.36 }); shade(ctx, W, H, 0.7);
    T(ctx, 'você só precisa', W / 2, H * 0.665, `600 10px ${SANS}`, '#fff', 'center');
    T(ctx, 'ser você', W / 2, H * 0.745, `italic 800 17px ${SANS}`, '#FFC94D', 'center');
  },
  documentario(ctx, W, H) {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.beginPath(); ctx.roundRect(5, H * 0.17, W - 10, H * 0.66, 9); ctx.clip(); ctx.translate(0, H * 0.1); bg(ctx, W, H, '#4b4438', '#17150f'); person(ctx, W, H * 0.9); ctx.restore();
    T(ctx, 'uma carta', W / 2, H * 0.74, `500 14px ${SERIF}`, '#FFD98A', 'center');
  },
  simples(ctx, W, H) {
    bg(ctx, W, H, '#3d434b', '#15171b'); person(ctx, W, H);
    T(ctx, 'sua legenda', W / 2, H * 0.78, `800 12px ${SANS}`, '#fff', 'center');
  },
  auto(ctx, W, H) {
    [['entrevista', 0, 0], ['relato', 1, 0], ['etapas', 0, 1], ['ensinamento', 1, 1]].forEach(([id, i, j]) => {
      ctx.save(); ctx.beginPath(); ctx.rect(i * W / 2 + 1, j * H / 2 + 1, W / 2 - 2, H / 2 - 2); ctx.clip(); ctx.translate(i * W / 2, j * H / 2); ctx.scale(0.5, 0.5); DRAW[id](ctx, W, H); ctx.restore();
    });
  },
};

function Thumb({ id, w = 108 }) {
  const ref = useRef(null);
  useEffect(() => {
    let off = false;
    const paint = () => {
      const c = ref.current;
      if (!c || off) return;
      const ctx = c.getContext('2d');
      ctx.setTransform(3, 0, 0, 3, 0, 0);
      ctx.clearRect(0, 0, 108, 192);
      DRAW[id](ctx, 108, 192);
    };
    paint();
    document.fonts?.ready.then(paint).catch(() => {});
    return () => { off = true; };
  }, [id]);
  return <canvas ref={ref} width={324} height={576} aria-hidden style={{ width: w === '100%' ? '100%' : w, aspectRatio: '9 / 16', display: 'block', background: '#111' }} />;
}

const cap = { fontSize: 12, color: C.faint, fontWeight: 700, letterSpacing: 0.8, marginBottom: 8 };
const chip = (on) => ({ border: `1.5px solid ${on ? C.orange : C.border}`, borderRadius: 999, padding: '8px 14px', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit', background: on ? 'rgba(255,107,53,0.14)' : 'rgba(255,255,255,0.03)', color: on ? C.text : C.muted, fontWeight: on ? 700 : 500 });

/** Escolha do modelo de edição dos cortes. */
export function ClipModelGrid({ options, set }) {
  const cur = clipModelOf(options);
  return (
    <div>
      <div style={cap}>MODELO DE EDIÇÃO</div>
      <div data-clip-models style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))', gap: 12, alignItems: 'start' }}>
        {CLIP_MODELS.map(([id, label, hint]) => (
          <button key={id} type="button" data-clip-model={id} aria-pressed={cur === id} title={hint} onClick={() => set({ clipModel: id })}
            style={{ padding: 0, border: 'none', background: 'none', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'center' }}>
            <span style={{ display: 'block', borderRadius: 12, overflow: 'hidden', border: `2px solid ${cur === id ? C.orange : 'rgba(255,255,255,0.08)'}`, boxShadow: cur === id ? '0 0 14px rgba(255,107,53,0.3)' : 'none' }}><Thumb id={id} w="100%" /></span>
            <span style={{ display: 'block', marginTop: 6, fontSize: 12, lineHeight: 1.25, color: cur === id ? C.text : C.muted, fontWeight: cur === id ? 700 : 500 }}>{label}</span>
          </button>
        ))}
      </div>
      <div data-clip-hint style={{ fontSize: 13, color: C.muted, marginTop: 12, lineHeight: 1.5 }}>{CLIP_MODELS.find(([id]) => id === cur)[2]}</div>
    </div>
  );
}

/** Quantidade, duração, nomes e trilha dos cortes. */
export function ClipSettings({ options, set }) {
  const model = clipModelOf(options);
  const full = model !== 'simples';
  const whole = options.clipWhole === true;
  const count = Number(options.clipsCount) || 3;
  const len = Object.entries(CLIP_LENGTHS).find(([, l]) => l.clipMin === (options.clipMin ?? 15) && l.clipMax === (options.clipMax ?? 50))?.[0];
  const hasPeople = model === 'auto' || (full && PODCAST_STYLES[model].hook);
  return (
    <div style={{ display: 'grid', gap: 18 }}>
      <div>
        <div style={cap}>QUANTOS CORTES</div>
        <div data-clip-count style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[1, 3, 5, 8].map((n) => <button key={n} type="button" data-count={n} aria-pressed={!whole && count === n} onClick={() => set({ clipsCount: n, clipWhole: false })} style={chip(!whole && count === n)}>{n}</button>)}
          <button type="button" data-count="inteiro" aria-pressed={whole} onClick={() => set({ clipWhole: true })} style={chip(whole)}>O vídeo inteiro</button>
        </div>
        <div style={{ fontSize: 12, color: C.faint, marginTop: 8, lineHeight: 1.45 }}>{whole ? 'Seu vídeo já é o corte: o modelo entra nele todo, sem escolher trechos.' : 'A IA lê o episódio inteiro e escolhe os trechos mais fortes que fazem sentido sozinhos.'}</div>
      </div>
      {!whole && (
        <div>
          <div style={cap}>DURAÇÃO DE CADA CORTE</div>
          <div data-clip-length style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {Object.entries(CLIP_LENGTHS).map(([id, l]) => <button key={id} type="button" data-length={id} aria-pressed={len === id} onClick={() => set({ clipMin: l.clipMin, clipMax: l.clipMax })} style={chip(len === id)}>{l.label} <span style={{ color: C.faint, fontWeight: 500 }}>· {l.hint}</span></button>)}
          </div>
          {!len && <div style={{ fontSize: 12, color: C.faint, marginTop: 8 }}>Agora: de {options.clipMin ?? 15} a {options.clipMax ?? 50} s.</div>}
        </div>
      )}
      {hasPeople && (
        <div>
          <div style={cap}>QUEM APARECE (OPCIONAL)</div>
          <PodcastPeople hook={options.podcastHook || ''} onHook={whole ? (v) => set({ podcastHook: v }) : null} names={options.podcastNames} onNames={(v) => set({ podcastNames: v })} />
          {!whole && <div style={{ fontSize: 12, color: C.faint, marginTop: 6 }}>Cada corte ganha o próprio título de abertura.</div>}
        </div>
      )}
      {full && (
        <div style={{ display: 'grid', gap: 10 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', fontSize: 13, color: C.text }}>
            <input type="checkbox" data-clip-music checked={options.clipMusic !== false} onChange={(e) => set({ clipMusic: e.target.checked })} />
            <span><b>Trilha do modelo</b> <span style={{ color: C.faint }}>(baixa sozinha quando alguém fala)</span></span>
          </label>
          <input data-podcast-cta value={options.podcastCta || ''} maxLength={60} onChange={(e) => set({ podcastCta: e.target.value })} placeholder="Chamada na tela final (opcional): ex. Siga para mais cortes"
            style={{ width: '100%', boxSizing: 'border-box', padding: '9px 11px', borderRadius: 9, border: `1px solid ${C.border}`, background: 'rgba(255,255,255,0.04)', color: C.text, fontFamily: 'inherit', fontSize: 13 }} />
        </div>
      )}
    </div>
  );
}
