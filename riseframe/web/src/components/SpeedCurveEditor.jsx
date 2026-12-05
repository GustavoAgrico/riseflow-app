import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { C } from '../theme.js';
import { SPEED_PRESETS, speedCurveAt } from '../../../shared/layerKeys.js';

// área do gráfico: x (tempo do trecho) 0–1; y (quanto do caminho) de −0,6 a 1,6 para caber
// as curvas que passam do ponto e voltam
const GW = 260;
const GH = 220;
const PAD = 14;
const Y0 = -0.6;
const Y1 = 1.6;
const sx = (x) => PAD + x * (GW - 2 * PAD);
const sy = (y) => PAD + ((Y1 - y) / (Y1 - Y0)) * (GH - 2 * PAD);
const ux = (px) => (px - PAD) / (GW - 2 * PAD);
const uy = (py) => Y1 - ((py - PAD) / (GH - 2 * PAD)) * (Y1 - Y0);
const r3 = (v) => +v.toFixed(3);

/**
 * Gráfico de velocidade do trecho entre dois quadros-chave (como o Editor de gráfico do
 * After Effects): a curva de valor com duas alças arrastáveis, o gráfico da velocidade
 * embaixo e uma bolinha mostrando o ritmo. Muda ao vivo (onChange a cada arrasto).
 */
export default function SpeedCurveEditor({ value, title, onChange, onClose }) {
  const [cb, setCb] = useState(value || [0.42, 0, 0.58, 1]);
  const svgRef = useRef(null);
  const dragRef = useRef(null);
  const [ball, setBall] = useState(0);
  const set = (n) => { setCb(n); onChange(n); };

  useEffect(() => {
    let id;
    const t0 = performance.now();
    const loop = (now) => {
      const p = ((now - t0) / 1400) % 1.35; // 1,4 s andando + pausa
      setBall(Math.min(1, p));
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, []);
  useEffect(() => {
    // na captura: os atalhos do editor (Esc tira a seleção etc.) não pegam a tecla antes
    const k = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [onClose]);

  const move = (e) => {
    const d = dragRef.current;
    if (!d) return;
    const r = svgRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, ux(e.clientX - r.left)));
    const y = Math.max(-1, Math.min(2, uy(e.clientY - r.top)));
    const n = [...cb];
    if (d === 1) { n[0] = r3(x); n[1] = r3(y); } else { n[2] = r3(x); n[3] = r3(y); }
    set(n);
  };

  // amostras: curva de valor e velocidade (derivada), normalizada para o gráfico de baixo
  const N = 60;
  const ys = Array.from({ length: N + 1 }, (_, i) => speedCurveAt(cb, i / N));
  const vel = ys.slice(1).map((y, i) => (y - ys[i]) * N);
  const vMax = Math.max(1.2, ...vel.map(Math.abs));
  const VH = 64;
  const velPts = vel.map((v, i) => `${sx((i + 0.5) / N).toFixed(1)},${(VH / 2 - (v / vMax) * (VH / 2 - 4)).toFixed(1)}`).join(' ');
  const yb = speedCurveAt(cb, ball);
  const active = SPEED_PRESETS.find((p) => p.cb.every((v, i) => Math.abs(v - cb[i]) < 1e-3));

  return createPortal(
    <>
      <div onMouseDown={onClose} style={{ position: 'fixed', inset: 0, zIndex: 980, background: 'rgba(0,0,0,0.45)' }} />
      <div role="dialog" aria-label="Gráfico de velocidade" data-speed-editor
        style={{ position: 'fixed', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', zIndex: 981, width: GW + 36, padding: 16, borderRadius: 12, background: '#1A1A22', border: `1px solid ${C.border}`, boxShadow: '0 24px 60px -12px rgba(0,0,0,0.9)', color: C.text, fontSize: 12.5 }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 4 }}>
          <b style={{ fontSize: 14 }}>Gráfico de velocidade</b>
          <span style={{ flex: 1 }} />
          <button onClick={onClose} aria-label="Fechar" style={{ background: 'none', border: 'none', color: C.muted, fontSize: 18, cursor: 'pointer' }}>×</button>
        </div>
        <div style={{ fontSize: 11, color: C.faint, marginBottom: 8 }}>{title} · arraste as alças: curva mais em pé = mais rápido</div>
        <svg ref={svgRef} width={GW} height={GH} style={{ display: 'block', background: '#101016', borderRadius: 8, touchAction: 'none' }}
          onPointerMove={move} onPointerUp={() => { dragRef.current = null; }} onPointerLeave={() => { dragRef.current = null; }}>
          <line x1={sx(0)} x2={sx(1)} y1={sy(0)} y2={sy(0)} stroke="rgba(255,255,255,0.15)" />
          <line x1={sx(0)} x2={sx(1)} y1={sy(1)} y2={sy(1)} stroke="rgba(255,255,255,0.15)" />
          <text x={sx(0) + 2} y={sy(0) - 4} fill={C.faint} fontSize="9">quadro A</text>
          <text x={sx(1) - 2} y={sy(1) - 4} fill={C.faint} fontSize="9" textAnchor="end">quadro B</text>
          <line x1={sx(0)} y1={sy(0)} x2={sx(cb[0])} y2={sy(cb[1])} stroke="#22D3EE" />
          <line x1={sx(1)} y1={sy(1)} x2={sx(cb[2])} y2={sy(cb[3])} stroke="#22D3EE" />
          <path d={`M${sx(0)},${sy(0)} C${sx(cb[0])},${sy(cb[1])} ${sx(cb[2])},${sy(cb[3])} ${sx(1)},${sy(1)}`} fill="none" stroke="#E8A020" strokeWidth="2.5" />
          <circle cx={sx(ball)} cy={sy(yb)} r="3.5" fill="#fff" />
          {[1, 2].map((h) => (
            <circle key={h} data-speed-handle={h} cx={sx(cb[h === 1 ? 0 : 2])} cy={sy(cb[h === 1 ? 1 : 3])} r="7" fill="#22D3EE" stroke="#fff" strokeWidth="2" style={{ cursor: 'grab' }}
              onPointerDown={(e) => { e.preventDefault(); svgRef.current.setPointerCapture?.(e.pointerId); dragRef.current = h; }} />
          ))}
        </svg>
        <div style={{ fontSize: 10.5, color: C.faint, margin: '8px 0 3px' }}>Velocidade</div>
        <svg width={GW} height={VH} style={{ display: 'block', background: '#101016', borderRadius: 8 }}>
          <line x1={sx(0)} x2={sx(1)} y1={VH / 2} y2={VH / 2} stroke="rgba(255,255,255,0.15)" />
          <polyline points={velPts} fill="none" stroke="#22D3EE" strokeWidth="2" />
        </svg>
        <div style={{ position: 'relative', height: 14, margin: '10px 2px 4px', borderRadius: 7, background: '#101016' }}>
          <div style={{ position: 'absolute', top: 2, width: 10, height: 10, borderRadius: 5, background: '#E8A020', left: `calc(${Math.max(-0.1, Math.min(1.1, yb)) * 100}% * 0.94)` }} />
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 8 }}>
          {SPEED_PRESETS.map((p) => (
            <button key={p.id} data-speed-preset={p.id} onClick={() => set(p.cb)}
              style={{ padding: '4px 8px', borderRadius: 6, border: `1px solid ${active?.id === p.id ? '#E8A020' : C.border}`, background: active?.id === p.id ? 'rgba(232,160,32,0.18)' : 'transparent', color: C.text, fontSize: 11.5, fontFamily: 'inherit', cursor: 'pointer' }}>{p.label}</button>
          ))}
        </div>
      </div>
    </>,
    document.body,
  );
}
