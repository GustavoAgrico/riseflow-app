import React, { useEffect, useRef, useState } from 'react';
import { brollPhoto } from '../api.js';
import { drawPhoto, photoCss, softDepth } from '../../../shared/photoMove.js';

// A foto do B-roll na prévia com a mesma conta do vídeo final (shared/photoMove.js): a câmera anda e a frente
// anda mais que o fundo. Enquanto a profundidade não chega, a mesma câmera em CSS (a foto anda plana).
const cache = new Map(); // foto → { src, depth } | Promise

async function pixels(url, w, h) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0, w, h);
  return x.getImageData(0, 0, w, h).data;
}
async function load(key, from) {
  const hit = cache.get(key);
  if (hit) return hit;
  const job = (async () => {
    const r = await brollPhoto(from);
    const src = { w: r.w, h: r.h, data: await pixels(r.img, r.w, r.h) };
    if (!r.depth) { cache.delete(key); return { src: null, wait: r.wait }; }
    const g = await pixels(r.depth.png, r.depth.w, r.depth.h);
    const d = { w: r.depth.w, h: r.depth.h, data: softDepth(Uint8Array.from({ length: r.depth.w * r.depth.h }, (_, i) => g[i * 4]), r.depth.w, r.depth.h) };
    const v = { src, depth: d };
    cache.set(key, v);
    if (cache.size > 24) cache.delete(cache.keys().next().value);
    return v;
  })();
  cache.set(key, job);
  job.catch(() => cache.delete(key));
  return job;
}

/** `from`: { url } ou { mediaId }; `p`: 0–1 do momento; `deep`: com profundidade. */
export default function BrollPhoto({ thumb, from, move, p, fx, fy, zoom = 1, deep = true, filter, onError }) {
  const key = from?.element ? `e:${from.element}` : from?.mediaId ? `m:${from.mediaId}` : from?.url || '';
  const [pic, setPic] = useState(null);
  const ref = useRef(null);
  useEffect(() => {
    setPic(null);
    if (!deep || !key || move === 'still') return undefined;
    let off = false;
    let timer;
    const ask = (n) => load(key, from).then((v) => {
      if (off) return;
      if (v.src) setPic(v); else if (v.wait && n < 12) timer = setTimeout(() => ask(n + 1), 5000);
    }).catch(() => {});
    ask(0);
    return () => { off = true; clearTimeout(timer); };
  }, [key, deep, move === 'still']);
  useEffect(() => {
    const c = ref.current;
    if (!c || !pic) return;
    const box = c.parentElement.getBoundingClientRect();
    const W = Math.max(2, Math.min(420, Math.round(c.parentElement.offsetWidth || box.width)));
    const H = Math.max(2, Math.round(W * ((c.parentElement.offsetHeight || box.height) / (c.parentElement.offsetWidth || box.width || 1))));
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const x = c.getContext('2d');
    const im = x.createImageData(W, H);
    drawPhoto(im.data, W, H, pic.src, pic.depth, { move, p, fx, fy, zoom });
    x.putImageData(im, 0, 0);
  }, [pic, move, p, fx, fy, zoom]);
  const css = photoCss(move, p, { zoom, fx, fy });
  return (
    <>
      <img src={thumb} alt="" draggable={false} onError={onError} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', objectPosition: `${fx * 100}% ${fy * 100}%`, display: 'block', filter, visibility: pic ? 'hidden' : 'visible', ...css }} />
      <canvas ref={ref} data-broll-photo={pic ? 'viva' : 'plana'} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: pic ? 'block' : 'none', filter }} />
    </>
  );
}
