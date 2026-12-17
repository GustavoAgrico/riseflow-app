import path from 'node:path';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runFfmpeg, probe } from './ffmpeg.js';
import { duckFilter } from '../../../shared/sfxSync.js';
import { makeLogger } from '../logger.js';

const log = makeLogger('sfx');

// Volume de cada tipo de efeito por intensidade (0..1). "medio" é o padrão.
const LEVELS = {
  suave: { pop: 0.18, whoosh: 0.4, tick: 0.5, click: 0.2, ding: 0.25, swipe: 0.35, impact: 0.3, riser: 0.35, thud: 0.3, sparkle: 0.2, bling: 0.2, typing: 0.25 },
  medio: { pop: 0.32, whoosh: 0.6, tick: 0.75, click: 0.35, ding: 0.4, swipe: 0.55, impact: 0.5, riser: 0.55, thud: 0.5, sparkle: 0.35, bling: 0.35, typing: 0.4 },
  forte: { pop: 0.5, whoosh: 0.85, tick: 1, click: 0.55, ding: 0.6, swipe: 0.75, impact: 0.7, riser: 0.75, thud: 0.7, sparkle: 0.55, bling: 0.55, typing: 0.6 },
};

// Batidas de teclado reais (assets/sfx/tecla-*.wav), carregadas uma vez.
const SFX_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'sfx');
let keySamples = null;
/** Lê os WAVs de tecla (16 bits mono) como Float32Array. [] se não houver. */
export async function loadKeySamples(dir = SFX_DIR) {
  if (keySamples && dir === SFX_DIR) return keySamples;
  let names = [];
  try {
    names = (await fs.readdir(dir)).filter((n) => /^tecla-\d+\.wav$/.test(n)).sort();
  } catch {
    names = [];
  }
  const out = [];
  for (const n of names) {
    const b = await fs.readFile(path.join(dir, n));
    const pos = b.indexOf('data');
    if (pos < 0 || b.readUInt16LE(22) !== 1 || b.readUInt16LE(34) !== 16) continue;
    const len = Math.floor(b.readUInt32LE(pos + 4) / 2);
    const f = new Float32Array(len);
    for (let i = 0; i < len && pos + 8 + i * 2 + 1 < b.length; i++) f[i] = b.readInt16LE(pos + 8 + i * 2) / 32768;
    out.push(f);
  }
  if (dir === SFX_DIR) keySamples = out;
  return out;
}

/**
 * Faixa com os sons de tecla das palavras da legenda. Com `samples` (as teclas gravadas
 * de assets/sfx), sorteia uma por palavra; sem elas, sintetiza um "tec" parecido (estalo
 * + ruído filtrado em ~2,4 kHz + corpo grave leve). A força varia um pouco a cada tecla
 * (soa como digitação, não como metrônomo).
 * Gerada aqui mesmo como WAV: muitas teclas viram UMA entrada no mix. Exportada para teste.
 * @returns {Buffer} WAV mono 16 bits
 */
export function tickTrackWav(times, durationSec, { rate = 44100, gain = 0.5, samples = null } = {}) {
  const total = Math.max(1, Math.ceil((durationSec + 0.1) * rate));
  const pcm = new Float32Array(total);
  const len = Math.round(0.03 * rate);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  let last = -Infinity;
  let lastKey = -1;
  for (const t of [...times].sort((a, b) => a - b)) {
    if (!Number.isFinite(t) || t < 0 || t - last < 0.09) continue; // teclas coladas viram uma só
    last = t;
    const i0 = Math.round(t * rate);
    if (samples?.length) {
      // Tecla gravada: sorteia uma (nunca a mesma duas vezes seguidas) com força variando um pouco.
      let k = Math.floor(rnd() * samples.length);
      if (k === lastKey && samples.length > 1) k = (k + 1) % samples.length;
      lastKey = k;
      const smp = samples[k];
      const g = gain * (0.88 + 0.24 * rnd());
      for (let n = 0; n < smp.length && i0 + n < total; n++) pcm[i0 + n] += g * smp[n];
      continue;
    }
    const f0 = 2400 * (0.95 + 0.1 * rnd()); // centro do "tec"
    const amp = gain * (0.85 + 0.3 * rnd());
    // passa-faixa (biquad, Q≈4) para o ruído do clique
    const w = (2 * Math.PI * f0) / rate;
    const al = Math.sin(w) / (2 * 4);
    const b0 = al / (1 + al); const a1 = (-2 * Math.cos(w)) / (1 + al); const a2 = (1 - al) / (1 + al);
    let x1 = 0; let x2 = 0; let y1 = 0; let y2 = 0;
    for (let n = 0; n < len && i0 + n < total; n++) {
      const x = n / rate;
      const nz = rnd() * 2 - 1;
      const y = b0 * nz - b0 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = nz; y2 = y1; y1 = y;
      const click = y * 4.5 * Math.exp(-x / 0.004) * (1 - Math.exp(-x / 0.0003));
      const snap = n < 4 ? (rnd() * 2 - 1) * 0.18 * (1 - n / 4) : 0; // estalo do começo
      const body = 0.07 * Math.sin(2 * Math.PI * 190 * x) * Math.exp(-x / 0.005);
      pcm[i0 + n] += amp * (click + snap + body);
    }
  }
  const buf = Buffer.alloc(44 + total * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + total * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(total * 2, 40);
  for (let i = 0; i < total; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, pcm[i])) * 32767), 44 + i * 2);
  return buf;
}

/**
 * Biblioteca de efeitos sonoros — os mais usados em edição de Reels/Shorts (riser,
 * obturador, clique, digitação...). Todos SINTETIZADOS pelo FFmpeg: sem assets de
 * terceiros, sem risco de direitos autorais.
 * - base: qual nível de LEVELS usar; gain: ajuste fino sobre ele.
 * - lead: segundos ANTES do momento em que o som começa (o riser "chega" no ponto).
 * - src/af: entrada lavfi e cadeia de filtros que geram o som.
 */
export const SFX_LIBRARY = {
  // ── Kit "bloco" (texto em blocos): impacto grave ao cair o bloco, tira de corte, varredura de faixa
  'bk-hit': {
    label: 'Bloco que cai (bloco)', base: 'thud', gain: 0.9, lead: 0, cat: 'bloco', dur: 0.4,
    src: "aevalsrc='0.9*sin(2*PI*(90+60*exp(-t*25))*t)*exp(-t*12)+0.2*(random(0)*2-1)*exp(-t*90)':d=0.4:s=44100",
    af: ['lowpass=f=700', 'volume=1.6', 'aformat=channel_layouts=stereo'],
  },
  'bk-slice': {
    label: 'Corte em tira (bloco)', base: 'click', gain: 0.9, lead: 0, cat: 'bloco', dur: 0.08,
    src: 'anoisesrc=d=0.08:c=white:a=0.7:r=44100',
    af: ['bandpass=f=4200:w=1.5', 'afade=t=out:st=0.02:d=0.05', 'volume=3', 'aformat=channel_layouts=stereo'],
  },
  'bk-swipe': {
    label: 'Varredura de bloco (bloco)', base: 'swipe', gain: 0.9, lead: 0, cat: 'bloco', dur: 0.3,
    src: 'anoisesrc=d=0.3:c=white:a=0.6:r=44100',
    af: ['highpass=f=1200', 'afade=t=in:st=0:d=0.08', 'afade=t=out:st=0.08:d=0.22:curve=exp', 'volume=2.6', 'aformat=channel_layouts=stereo'],
  },
  // ── Kit "marca" (cartão e logo) e "contador" (odômetro)
  'mk-card': {
    label: 'Cartão deslizando (marca)', base: 'whoosh', gain: 0.6, lead: 0, cat: 'marca', dur: 0.3,
    src: "aevalsrc='0.4*sin(2*PI*(500*t+400*t*t))*exp(-t*8)':d=0.3:s=44100",
    af: ['volume=1.5', 'aformat=channel_layouts=stereo'],
  },
  'mk-chime': {
    label: 'Sino de logo (marca)', base: 'ding', gain: 0.9, lead: 0, cat: 'marca', dur: 1.0,
    src: "aevalsrc='0.6*sin(2*PI*1319*t)*exp(-t*4)+0.35*sin(2*PI*1976*t)*exp(-t*6)':d=1.0:s=44100",
    af: ['aecho=0.5:0.35:50:0.2', 'volume=1.3', 'aformat=channel_layouts=stereo'],
  },
  'az-pop': {
    label: 'Destaque (azul)', base: 'pop', gain: 0.9, lead: 0, cat: 'azul', dur: 0.25,
    src: "aevalsrc='0.5*sin(2*PI*880*t)*exp(-t*18)+0.2*sin(2*PI*1320*t)*exp(-t*30)':d=0.25:s=44100",
    af: ['volume=1.4', 'aformat=channel_layouts=stereo'],
  },
  'az-stroke': {
    label: 'Traço do sublinhado (azul)', base: 'swipe', gain: 0.8, lead: 0, cat: 'azul', dur: 0.35,
    src: 'anoisesrc=d=0.35:c=white:a=0.5:r=44100',
    af: ['bandpass=f=2400:w=1.2', 'afade=t=in:st=0:d=0.1', 'afade=t=out:st=0.1:d=0.25:curve=exp', 'volume=2.2', 'aformat=channel_layouts=stereo'],
  },
  'az-ding': {
    label: 'Selo com número (azul)', base: 'ding', gain: 0.9, lead: 0, cat: 'azul', dur: 0.9,
    src: "aevalsrc='0.55*sin(2*PI*1047*t)*exp(-t*5)+0.3*sin(2*PI*1568*t)*exp(-t*7)':d=0.9:s=44100",
    af: ['volume=1.3', 'aformat=channel_layouts=stereo'],
  },
  'az-end': {
    label: 'Palavra final (azul)', base: 'bling', gain: 0.9, lead: 0, cat: 'azul', dur: 0.8,
    src: "aevalsrc='0.5*sin(2*PI*660*t)*exp(-t*6)+0.3*sin(2*PI*990*t)*exp(-t*8)':d=0.8:s=44100",
    af: ['aecho=0.4:0.3:40:0.2', 'volume=1.3', 'aformat=channel_layouts=stereo'],
  },
  'cg-whoosh': {
    label: 'Manchas na troca (colagem)', base: 'whoosh', gain: 0.8, lead: 0, cat: 'colagem', dur: 0.5,
    src: 'anoisesrc=d=0.5:c=pink:a=0.6:r=44100',
    af: ['lowpass=f=1800', 'afade=t=in:st=0:d=0.12', 'afade=t=out:st=0.15:d=0.35:curve=exp', 'volume=2.4', 'aformat=channel_layouts=stereo'],
  },
  'cg-pop': {
    label: 'Objeto entrando (colagem)', base: 'pop', gain: 0.9, lead: 0, cat: 'colagem', dur: 0.25,
    src: "aevalsrc='0.6*sin(2*PI*(300+500*exp(-t*30))*t)*exp(-t*14)':d=0.25:s=44100",
    af: ['volume=1.5', 'aformat=channel_layouts=stereo'],
  },
  'cg-click': {
    label: 'Clique do cursor (colagem)', base: 'click', gain: 1, lead: 0, cat: 'colagem', dur: 0.08,
    src: "aevalsrc='0.7*sin(2*PI*2400*t)*exp(-t*160)+0.3*(random(0)*2-1)*exp(-t*220)':d=0.08:s=44100",
    af: ['volume=1.6', 'aformat=channel_layouts=stereo'],
  },
  'cg-pen': {
    label: 'Traço de caneta (colagem)', base: 'swipe', gain: 0.7, lead: 0, cat: 'colagem', dur: 0.6,
    src: 'anoisesrc=d=0.6:c=white:a=0.4:r=44100',
    af: ['bandpass=f=3200:w=1.4', 'tremolo=f=14:d=0.6', 'afade=t=in:st=0:d=0.08', 'afade=t=out:st=0.3:d=0.3', 'volume=2', 'aformat=channel_layouts=stereo'],
  },
  'cg-ding': {
    label: 'Número no lugar (colagem)', base: 'ding', gain: 0.9, lead: 0, cat: 'colagem', dur: 0.9,
    src: "aevalsrc='0.55*sin(2*PI*880*t)*exp(-t*5)+0.3*sin(2*PI*1320*t)*exp(-t*7)':d=0.9:s=44100",
    af: ['volume=1.3', 'aformat=channel_layouts=stereo'],
  },
  'rl-tick': {
    label: 'Tique de odômetro (contador)', base: 'click', gain: 1, lead: 0, cat: 'rolagem', dur: 0.05,
    src: "aevalsrc='0.6*sin(2*PI*1800*t)*exp(-t*120)+0.25*(random(0)*2-1)*exp(-t*200)':d=0.05:s=44100",
    af: ['volume=1.6', 'aformat=channel_layouts=stereo'],
  },
  // ── Kit "cinético" (letras e câmera): tecla seca, ar de panorâmica, pop curto, impacto grave,
  // varredura de faixa. Sintetizados (sem arquivos de terceiros).
  'cn-key': {
    label: 'Tecla seca (cinético)', base: 'typing', gain: 1, lead: 0, cat: 'cinetico', dur: 0.08,
    src: 'anoisesrc=d=0.08:c=white:a=0.5:r=44100',
    af: ['bandpass=f=2800:w=1.2', 'afade=t=out:st=0.02:d=0.05', 'volume=3', 'aformat=channel_layouts=stereo'],
  },
  'cn-whoosh': {
    label: 'Panorâmica (cinético)', base: 'whoosh', gain: 0.8, lead: 0.1, cat: 'cinetico', dur: 0.6,
    src: 'anoisesrc=d=0.6:c=brown:a=0.9:r=44100',
    af: ['highpass=f=300', 'lowpass=f=2500', 'afade=t=in:st=0:d=0.3:curve=qsin', 'afade=t=out:st=0.3:d=0.3:curve=exp', 'volume=2.5', 'aformat=channel_layouts=stereo'],
  },
  'cn-pop': {
    label: 'Pop de letra (cinético)', base: 'pop', gain: 1, lead: 0, cat: 'cinetico', dur: 0.2,
    src: "aevalsrc='0.8*sin(2*PI*(900*t+500*t*t))*exp(-t*28)':d=0.2:s=44100",
    af: ['volume=1.4', 'aformat=channel_layouts=stereo'],
  },
  'cn-impact': {
    label: 'Impacto grave (cinético)', base: 'impact', gain: 0.9, lead: 0, cat: 'cinetico', dur: 0.6,
    src: "aevalsrc='0.9*sin(2*PI*(55+30*exp(-t*20))*t)*exp(-t*9)+0.15*(random(0)*2-1)*exp(-t*60)':d=0.6:s=44100",
    af: ['lowpass=f=600', 'volume=1.6', 'aformat=channel_layouts=stereo'],
  },
  'cn-swipe': {
    label: 'Varredura (cinético)', base: 'swipe', gain: 0.9, lead: 0, cat: 'cinetico', dur: 0.3,
    src: 'anoisesrc=d=0.3:c=white:a=0.7:r=44100',
    af: ['bandpass=f=3500:w=2', 'afade=t=in:st=0:d=0.1', 'afade=t=out:st=0.1:d=0.2:curve=exp', 'volume=2.8', 'aformat=channel_layouts=stereo'],
  },
  // ── Kit "minimalista" (cards e palavras): sons próprios, curtos e limpos, feitos para o motion
  // minimalista — tique de vidro na palavra da lista, pop de vidro na pílula, ar leve no cartão,
  // subida do contador, sino no resultado e brilho no botão final. Nada de efeitos de jogo.
  'mi-tick': {
    label: 'Tique de vidro (minimalista)', base: 'click', gain: 1, lead: 0, cat: 'minimalista', dur: 0.25,
    src: "aevalsrc='0.7*sin(2*PI*2600*t)*exp(-t*90)+0.25*sin(2*PI*5200*t)*exp(-t*160)':d=0.25:s=44100",
    af: ['highpass=f=700', 'volume=1.2', 'aformat=channel_layouts=stereo'],
  },
  'mi-pop': {
    label: 'Pop de vidro (minimalista)', base: 'pop', gain: 1, lead: 0, cat: 'minimalista', dur: 0.3,
    src: "aevalsrc='0.8*sin(2*PI*(700*t+800*t*t))*exp(-t*22)+0.2*sin(2*PI*1400*t)*exp(-t*40)':d=0.3:s=44100",
    af: ['aecho=0.6:0.3:30:0.15', 'volume=1.4', 'aformat=channel_layouts=stereo'],
  },
  'mi-air': {
    label: 'Ar leve no cartão (minimalista)', base: 'whoosh', gain: 0.6, lead: 0.1, cat: 'minimalista', dur: 0.5,
    src: 'anoisesrc=d=0.5:c=white:a=0.6:r=44100',
    af: ['highpass=f=900', 'lowpass=f=5000', 'afade=t=in:st=0:d=0.25:curve=qsin', 'afade=t=out:st=0.25:d=0.25:curve=exp', 'volume=2.2', 'aformat=channel_layouts=stereo'],
  },
  'mi-rise': {
    label: 'Subida do contador (minimalista)', base: 'riser', gain: 0.8, lead: 0, cat: 'minimalista', dur: 0.9,
    src: "aevalsrc='0.5*sin(2*PI*(260*t+633*t*t))*(1-t/0.9)':d=0.9:s=44100",
    af: ['volume=1.3', 'aformat=channel_layouts=stereo'],
  },
  'mi-ding': {
    label: 'Sino do resultado (minimalista)', base: 'ding', gain: 0.9, lead: 0, cat: 'minimalista', dur: 1.2,
    src: "aevalsrc='0.6*sin(2*PI*1046.5*t)*exp(-t*4)+0.3*sin(2*PI*2093*t)*exp(-t*7)+0.12*sin(2*PI*3136*t)*exp(-t*11)':d=1.2:s=44100",
    af: ['aecho=0.5:0.4:60:0.2', 'volume=1.3', 'aformat=channel_layouts=stereo'],
  },
  'mi-shine': {
    label: 'Brilho do botão (minimalista)', base: 'sparkle', gain: 0.9, lead: 0, cat: 'minimalista', dur: 0.8,
    src: "aevalsrc='0.45*sin(2*PI*1568*t)*exp(-t*10)+0.3*sin(2*PI*2349*t)*exp(-t*18)':d=0.8:s=44100",
    af: ['aecho=0.5:0.35:45:0.2', 'volume=1.5', 'aformat=channel_layouts=stereo'],
  },
  // ── Kit premium (edição de agência): sons discretos, graves e com ar, nada de "joguinho".
  // Pensados para tipografia cinética: passagem nas cenas, batida grave nas palavras-chave,
  // tecla real nas palavras pequenas, brilho suave nas conquistas.
  'pr-air': {
    label: 'Passagem de ar (premium)', base: 'whoosh', gain: 0.8, lead: 0.28,
    src: 'anoisesrc=d=0.62:c=pink:a=0.8:r=44100',
    af: ['highpass=f=260', 'lowpass=f=4200', 'equalizer=f=1400:t=q:w=1.2:g=3', 'afade=t=in:st=0:d=0.36:curve=qsin',
      'afade=t=out:st=0.36:d=0.26:curve=exp', 'aecho=0.7:0.5:28:0.2', 'volume=3.6', 'aformat=channel_layouts=stereo', 'apulsator=hz=1.4:amount=0.55'],
  },
  'pr-out': {
    label: 'Saída suave (premium)', base: 'whoosh', gain: 0.6, lead: 0,
    src: 'anoisesrc=d=0.45:c=pink:a=0.8:r=44100',
    af: ['highpass=f=500', 'lowpass=f=5200', 'afade=t=in:st=0:d=0.05', 'afade=t=out:st=0.05:d=0.4:curve=exp',
      'aecho=0.7:0.45:40:0.25', 'volume=4.5', 'aformat=channel_layouts=stereo', 'apulsator=hz=2.2:amount=0.6'],
  },
  'pr-hit': {
    label: 'Batida grave suave (premium)', base: 'pop', gain: 1.05, lead: 0,
    // sub-grave que cai de tom + corpo curto: o "tum" das edições de agência
    src: "aevalsrc='0.95*sin(2*PI*(46*t+5.5*(1-exp(-t*16))))*exp(-t*7)+0.25*sin(2*PI*110*t)*exp(-t*22)+0.08*(random(0)*2-1)*exp(-t*70)':d=0.7:s=44100",
    af: ['lowpass=f=1100', 'aecho=0.6:0.35:55:0.18', 'afade=t=out:st=0.5:d=0.2', 'volume=2.8', 'aformat=channel_layouts=stereo'],
  },
  'pr-shine': {
    label: 'Brilho suave (premium)', base: 'pop', gain: 0.6, lead: 0,
    src: "aevalsrc='0.3*sin(2*PI*1568*t)*exp(-t*5)+0.22*sin(2*PI*2093*t)*exp(-t*6)+0.16*sin(2*PI*2637*t)*exp(-t*7)+0.1*sin(2*PI*3136*t)*exp(-t*8)':d=0.9:s=44100",
    af: ['afade=t=in:st=0:d=0.012', 'aecho=0.8:0.6:70|110:0.3|0.2', 'volume=1.8', 'aformat=channel_layouts=stereo'],
  },
  'pr-rise': {
    label: 'Subida suave (premium)', base: 'whoosh', gain: 0.55, lead: 1.1,
    src: "aevalsrc='(0.6*(random(0)*2-1)+0.25*sin(2*PI*(220*t+180*t*t)))*pow(t/1.2,2.2)':d=1.2:s=44100",
    af: ['highpass=f=300', 'lowpass=f=5000', 'afade=t=out:st=1.1:d=0.1', 'aecho=0.7:0.5:35:0.25', 'volume=2', 'aformat=channel_layouts=stereo'],
  },
  whoosh: {
    label: 'Whoosh (passagem)', base: 'whoosh', gain: 1, lead: 0.3,
    // Ruído marrom (grave, macio) com subida longa e queda rápida, passando de um lado
    // para o outro no estéreo e com um pouco de ar — soa como "passagem", não chiado.
    src: 'anoisesrc=d=0.65:c=brown:a=0.9:r=44100',
    af: ['highpass=f=120', 'lowpass=f=2600', 'equalizer=f=900:t=q:w=1:g=4',
      'afade=t=in:st=0:d=0.42:curve=qsin', 'afade=t=out:st=0.42:d=0.23:curve=exp',
      'aecho=0.8:0.6:35:0.25', 'volume=1.6', 'aformat=channel_layouts=stereo', 'apulsator=hz=1.3:amount=0.7'],
  },
  swoosh: {
    label: 'Swoosh (rápido)', base: 'whoosh', gain: 0.8, lead: 0.15,
    src: 'anoisesrc=d=0.32:c=pink:a=0.9:r=44100',
    af: ['highpass=f=700', 'lowpass=f=7000', 'afade=t=in:st=0:d=0.18:curve=qsin',
      'afade=t=out:st=0.18:d=0.14:curve=exp', 'volume=1.4', 'aformat=channel_layouts=stereo', 'apulsator=hz=3:amount=0.8'],
  },
  riser: {
    label: 'Riser metálico (subida)', base: 'whoosh', gain: 0.75, lead: 1.5,
    // Tom com glissando para cima + ruído, com flanger para o brilho "metálico".
    src: "aevalsrc='0.35*sin(2*PI*(180*t+260*t*t))+0.2*sin(2*PI*(360*t+520*t*t))+0.12*(random(0)*2-1)':d=1.6:s=44100",
    af: ['highpass=f=150', 'afade=t=in:st=0:d=1.35:curve=exp', 'afade=t=out:st=1.45:d=0.15',
      'flanger=delay=2:depth=4:speed=0.6', 'aecho=0.8:0.5:40:0.3', 'aformat=channel_layouts=stereo'],
  },
  shutter: {
    label: 'Obturador de câmera', base: 'pop', gain: 1.1, lead: 0,
    // Dois estalos secos (abre/fecha), como uma câmera fotográfica.
    src: "aevalsrc='(random(0)*2-1)*(exp(-t*90)+0.75*gte(t,0.09)*exp(-(t-0.09)*70))':d=0.3:s=44100",
    af: ['highpass=f=1500', 'lowpass=f=9000', 'volume=1.3', 'aformat=channel_layouts=stereo'],
  },
  click: {
    label: 'Clique de mouse', base: 'pop', gain: 1, lead: 0,
    src: "aevalsrc='(random(0)*2-1)*exp(-t*420)+0.5*sin(2*PI*2400*t)*exp(-t*320)':d=0.06:s=44100",
    af: ['highpass=f=900', 'aformat=channel_layouts=stereo'],
  },
  typing: {
    label: 'Digitação (teclado)', base: 'pop', gain: 1.2, lead: 0,
    // Sequência irregular de teclas por ~1,2 s.
    src: "aevalsrc='(random(0)*2-1)*exp(-mod(t+0.03*sin(t*29),0.105)*260)*(0.55+0.45*sin(t*37))':d=1.2:s=44100",
    af: ['highpass=f=1200', 'lowpass=f=8000', 'afade=t=out:st=1.05:d=0.15', 'aformat=channel_layouts=stereo'],
  },
  pop: {
    label: 'Pop', base: 'pop', gain: 1, lead: 0,
    // Pop: blip curto (clique suave).
    src: 'sine=frequency=1000:duration=0.06:sample_rate=44100',
    af: ['afade=t=out:st=0.008:d=0.05', 'volume=0.8'],
  },
  impact: {
    label: 'Impacto (boom)', base: 'whoosh', gain: 0.55, lead: 0,
    src: "aevalsrc='sin(2*PI*(55-25*t)*t)*exp(-t*4)+0.3*(random(0)*2-1)*exp(-t*20)':d=1.2:s=44100",
    af: ['lowpass=f=600', 'aformat=channel_layouts=stereo'],
  },
  kick: {
    label: 'Batida (bumbo)', base: 'pop', gain: 0.8, lead: 0,
    src: "aevalsrc='sin(2*PI*(120*exp(-t*18)+45)*t)*exp(-t*9)':d=0.4:s=44100",
    af: ['lowpass=f=900', 'aformat=channel_layouts=stereo'],
  },
  glitch: {
    label: 'Glitch (digital)', base: 'pop', gain: 0.5, lead: 0,
    src: "aevalsrc='(random(0)*2-1)*lt(mod(t,0.06),0.03)*0.8+0.4*sin(2*PI*880*t)*lt(mod(t,0.09),0.02)':d=0.45:s=44100",
    af: ['highpass=f=300', 'aformat=channel_layouts=stereo'],
  },
  bling: {
    label: 'Brilho (bling)', base: 'pop', gain: 0.9, lead: 0,
    src: "aevalsrc='0.4*sin(2*PI*1760*t)*exp(-t*5)+0.3*sin(2*PI*2637*t)*exp(-t*6)*gte(t,0.08)+0.25*sin(2*PI*3520*t)*exp(-t*7)*gte(t,0.16)':d=1:s=44100",
    af: ['aecho=0.8:0.5:60:0.25', 'volume=3', 'aformat=channel_layouts=stereo'],
  },
  bubble: {
    label: 'Bolha (pop na água)', base: 'pop', gain: 1.3, lead: 0,
    src: "aevalsrc='sin(2*PI*(300+1400*t)*t)*exp(-t*25)':d=0.15:s=44100",
    af: ['aformat=channel_layouts=stereo'],
  },
  cash: {
    label: 'Dinheiro (caixa registradora)', base: 'pop', gain: 0.9, lead: 0,
    src: "aevalsrc='0.4*sin(2*PI*2093*t)*exp(-t*3)+0.3*sin(2*PI*2637*t)*exp(-t*3.5)+0.6*(random(0)*2-1)*exp(-t*120)':d=1:s=44100",
    af: ['aformat=channel_layouts=stereo'],
  },
  error: {
    label: 'Erro (buzzer)', base: 'pop', gain: 0.8, lead: 0,
    src: "aevalsrc='0.35*(gt(sin(2*PI*180*t),0)*2-1)*(lt(t,0.18)+between(t,0.25,0.43))':d=0.45:s=44100",
    af: ['lowpass=f=2200', 'aformat=channel_layouts=stereo'],
  },
  drone: {
    label: 'Suspense (tensão)', base: 'whoosh', gain: 0.8, lead: 0,
    src: "aevalsrc='0.25*sin(2*PI*65*t)+0.15*sin(2*PI*98*t)+0.08*sin(2*PI*131*t+sin(2*PI*0.5*t))':d=2.5:s=44100",
    af: ['afade=t=in:st=0:d=1', 'afade=t=out:st=1.9:d=0.6', 'aformat=channel_layouts=stereo'],
  },
  ding: {
    label: 'Ding (notificação)', base: 'pop', gain: 0.7, lead: 0,
    src: "aevalsrc='0.5*sin(2*PI*1320*t)*exp(-t*4)+0.25*sin(2*PI*2640*t)*exp(-t*6)':d=1.1:s=44100",
    af: ['aformat=channel_layouts=stereo'],
  },
  // ── mais sons (como a biblioteca do CapCut), todos sintetizados aqui ──
  whooshdown: {
    label: 'Whoosh descendo', base: 'whoosh', gain: 0.9, lead: 0.2,
    src: 'anoisesrc=d=0.7:c=pink:a=0.9:r=44100',
    af: ['highpass=f=200', 'lowpass=f=4200', 'afade=t=in:st=0:d=0.12:curve=exp', 'afade=t=out:st=0.2:d=0.5:curve=qsin', 'volume=1.4', 'aformat=channel_layouts=stereo', 'apulsator=hz=1.1:amount=0.6'],
  },
  swipe: {
    label: 'Swipe (deslizar)', base: 'whoosh', gain: 0.7, lead: 0.08,
    src: 'anoisesrc=d=0.2:c=white:a=0.8:r=44100',
    af: ['highpass=f=2200', 'lowpass=f=9000', 'afade=t=in:st=0:d=0.1:curve=qsin', 'afade=t=out:st=0.1:d=0.1', 'volume=1.3', 'aformat=channel_layouts=stereo'],
  },
  rewind: {
    label: 'Rebobinar', base: 'whoosh', gain: 0.7, lead: 0,
    src: "aevalsrc='0.35*sin(2*PI*(900-650*t)*t*(1+0.25*sin(2*PI*14*t)))+0.12*(random(0)*2-1)':d=0.8:s=44100",
    af: ['highpass=f=200', 'lowpass=f=5000', 'afade=t=out:st=0.6:d=0.2', 'aformat=channel_layouts=stereo'],
  },
  boom: {
    label: 'Explosão (boom grave)', base: 'whoosh', gain: 0.75, lead: 0,
    src: "aevalsrc='sin(2*PI*(42-14*t)*t)*exp(-t*2.5)+0.5*(random(0)*2-1)*exp(-t*7)':d=2:s=44100",
    af: ['lowpass=f=420', 'aecho=0.8:0.5:80:0.3', 'volume=1.6', 'aformat=channel_layouts=stereo'],
  },
  thud: {
    label: 'Soco (thud)', base: 'pop', gain: 1.1, lead: 0,
    src: "aevalsrc='sin(2*PI*(90*exp(-t*30)+50)*t)*exp(-t*14)+0.4*(random(0)*2-1)*exp(-t*60)':d=0.35:s=44100",
    af: ['lowpass=f=1500', 'aformat=channel_layouts=stereo'],
  },
  bassdrop: {
    label: 'Bass drop', base: 'whoosh', gain: 0.8, lead: 0,
    src: "aevalsrc='sin(2*PI*(150*exp(-t*2)+30)*t)*exp(-t*1.2)':d=2.2:s=44100",
    af: ['lowpass=f=320', 'volume=0.95', 'aformat=channel_layouts=stereo'],
  },
  notify: {
    label: 'Notificação (duas notas)', base: 'pop', gain: 0.9, lead: 0,
    src: "aevalsrc='0.4*sin(2*PI*880*t)*exp(-t*8)*lt(t,0.15)+0.4*sin(2*PI*1320*t)*exp(-(t-0.12)*6)*gte(t,0.12)':d=0.8:s=44100",
    af: ['aformat=channel_layouts=stereo'],
  },
  success: {
    label: 'Acerto (sucesso)', base: 'pop', gain: 0.9, lead: 0,
    src: "aevalsrc='0.3*sin(2*PI*523*t)*exp(-t*6)+0.3*sin(2*PI*659*t)*exp(-(t-0.1)*6)*gte(t,0.1)+0.35*sin(2*PI*784*t)*exp(-(t-0.2)*4)*gte(t,0.2)':d=1:s=44100",
    af: ['aecho=0.8:0.4:50:0.2', 'volume=2.2', 'aformat=channel_layouts=stereo'],
  },
  fail: {
    label: 'Fracasso (trombone)', base: 'pop', gain: 0.7, lead: 0,
    src: "aevalsrc='0.3*(gt(sin(2*PI*(311-gte(t,0.3)*18-gte(t,0.6)*18-gte(t,0.9)*30*(1+0.03*sin(2*PI*6*t)))*t),0)*2-1)*if(lt(t,0.9),1,exp(-(t-0.9)*2.5))':d=1.6:s=44100",
    af: ['lowpass=f=1400', 'aformat=channel_layouts=stereo'],
  },
  clock: {
    label: 'Relógio (tic-tac)', base: 'pop', gain: 1, lead: 0,
    src: "aevalsrc='(random(0)*2-1)*exp(-mod(t,0.5)*300)*(0.6+0.4*lt(mod(t,1),0.5))':d=2:s=44100",
    af: ['highpass=f=1800', 'aformat=channel_layouts=stereo'],
  },
  boing: {
    label: 'Mola (boing)', base: 'pop', gain: 0.9, lead: 0,
    src: "aevalsrc='0.5*sin(2*PI*(200+90*sin(2*PI*12*t)*exp(-t*3))*t)*exp(-t*3)':d=0.8:s=44100",
    af: ['aformat=channel_layouts=stereo'],
  },
  coin: {
    label: 'Moeda (game)', base: 'pop', gain: 0.7, lead: 0,
    src: "aevalsrc='0.35*(gt(sin(2*PI*988*t),0)*2-1)*lt(t,0.08)+0.35*(gt(sin(2*PI*1319*t),0)*2-1)*gte(t,0.08)*exp(-(t-0.08)*7)':d=0.6:s=44100",
    af: ['lowpass=f=6000', 'aformat=channel_layouts=stereo'],
  },
  laser: {
    label: 'Laser', base: 'pop', gain: 0.8, lead: 0,
    src: "aevalsrc='0.5*sin(2*PI*(1800*exp(-t*12)+220)*t)*exp(-t*5)':d=0.45:s=44100",
    af: ['aformat=channel_layouts=stereo'],
  },
  zap: {
    label: 'Choque (zap)', base: 'pop', gain: 0.6, lead: 0,
    src: "aevalsrc='(0.45*(random(0)*2-1)*lt(mod(t,0.04),0.02)+0.35*sin(2*PI*(600+400*sin(2*PI*30*t))*t))*exp(-t*4)':d=0.45:s=44100",
    af: ['highpass=f=250', 'aformat=channel_layouts=stereo'],
  },
  sparkle: {
    label: 'Brilhinho (magia)', base: 'pop', gain: 0.9, lead: 0,
    src: "aevalsrc='0.2*sin(2*PI*2093*t)*exp(-t*5)+0.2*sin(2*PI*2637*t)*exp(-(t-0.07)*5)*gte(t,0.07)+0.2*sin(2*PI*3136*t)*exp(-(t-0.14)*5)*gte(t,0.14)+0.2*sin(2*PI*4186*t)*exp(-(t-0.21)*5)*gte(t,0.21)':d=1.1:s=44100",
    af: ['aecho=0.8:0.6:45:0.35', 'volume=2', 'aformat=channel_layouts=stereo'],
  },
  magic: {
    label: 'Varinha mágica (subindo)', base: 'pop', gain: 0.8, lead: 0.4,
    src: "aevalsrc='0.3*sin(2*PI*(700+1800*t)*t)*exp(-t*1.6)':d=1:s=44100",
    af: ['aecho=0.8:0.6:60:0.4', 'volume=2.2', 'aformat=channel_layouts=stereo'],
  },
  heartbeat: {
    label: 'Batimento cardíaco', base: 'whoosh', gain: 0.9, lead: 0,
    src: "aevalsrc='sin(2*PI*55*t)*(exp(-mod(t,0.9)*12)+0.7*exp(-abs(mod(t,0.9)-0.22)*28))':d=1.8:s=44100",
    af: ['lowpass=f=220', 'volume=1.05', 'aformat=channel_layouts=stereo'],
  },
  scratch: {
    label: 'Disco arranhando', base: 'pop', gain: 0.7, lead: 0,
    src: "aevalsrc='(random(0)*2-1)*abs(sin(2*PI*7*t))':d=0.5:s=44100",
    af: ['bandpass=f=1400:w=900', 'volume=60', 'alimiter=limit=0.8', 'aformat=channel_layouts=stereo'],
  },
  // ── novos (sintetizados: nada de arquivo, sem direitos de terceiros) ──
  whip: {
    label: 'Chicote (whoosh rápido)', base: 'whoosh', gain: 1, lead: 0.12,
    src: 'anoisesrc=d=0.28:c=pink:a=0.9:r=44100',
    af: ['highpass=f=600', 'lowpass=f=7000', 'afade=t=in:st=0:d=0.18:curve=exp', 'afade=t=out:st=0.18:d=0.1', 'volume=1.4', 'aformat=channel_layouts=stereo'],
  },
  tapestop: {
    label: 'Fita parando', base: 'swipe', gain: 0.9, lead: 0,
    src: "aevalsrc='0.6*sin(2*PI*(220*(1-t/0.8)^2+30)*t)+0.25*sin(2*PI*(440*(1-t/0.8)^2+60)*t)':d=0.8:s=44100",
    af: ['lowpass=f=1800', 'afade=t=out:st=0.55:d=0.25', 'aformat=channel_layouts=stereo'],
  },
  vibrate: {
    label: 'Celular vibrando', base: 'thud', gain: 0.9, lead: 0,
    src: "aevalsrc='0.8*sin(2*PI*150*t)*lt(mod(t,0.45),0.3)':d=0.9:s=44100",
    af: ['lowpass=f=400', 'volume=1.3', 'aformat=channel_layouts=stereo'],
  },
  beep: {
    label: 'Bipe', base: 'ding', gain: 0.8, lead: 0,
    src: "aevalsrc='0.5*sin(2*PI*1000*t)':d=0.18:s=44100",
    af: ['afade=t=in:st=0:d=0.005', 'afade=t=out:st=0.14:d=0.04', 'aformat=channel_layouts=stereo'],
  },
  countdown: {
    label: 'Contagem regressiva (3 bipes)', base: 'ding', gain: 0.8, lead: 0,
    src: "aevalsrc='0.5*sin(2*PI*(880+if(gte(t,2),880,0))*t)*lt(mod(t,1),0.16)':d=2.3:s=44100",
    af: ['aformat=channel_layouts=stereo'],
  },
  alarm: {
    label: 'Alarme', base: 'ding', gain: 0.6, lead: 0,
    src: "aevalsrc='0.45*sin(2*PI*(700+300*gt(sin(2*PI*4*t),0))*t)':d=1:s=44100",
    af: ['afade=t=out:st=0.8:d=0.2', 'aformat=channel_layouts=stereo'],
  },
  levelup: {
    label: 'Subiu de nível (arpejo)', base: 'ding', gain: 0.8, lead: 0,
    src: "aevalsrc='0.4*sin(2*PI*(523.25*lt(t,0.1)+659.25*between(t,0.1,0.2)+783.99*between(t,0.2,0.3)+1046.5*gt(t,0.3))*t)*exp(-max(0,t-0.3)*5)':d=0.75:s=44100",
    af: ['aformat=channel_layouts=stereo'],
  },
  drumroll: {
    label: 'Rufar de tambor', base: 'impact', gain: 0.7, lead: 0,
    src: "aevalsrc='(random(0)*2-1)*exp(-mod(t,0.05)*60)*(0.4+0.6*t/1.6)':d=1.6:s=44100",
    af: ['bandpass=f=900:w=1200', 'volume=150', 'alimiter=limit=0.8', 'afade=t=out:st=1.45:d=0.15', 'aformat=channel_layouts=stereo'],
  },
  punch: {
    label: 'Soco', base: 'impact', gain: 1, lead: 0,
    src: "aevalsrc='0.9*sin(2*PI*(70+90*exp(-t*30))*t)*exp(-t*14)+0.5*(random(0)*2-1)*exp(-t*60)':d=0.35:s=44100",
    af: ['lowpass=f=2500', 'volume=1.4', 'alimiter=limit=0.9', 'aformat=channel_layouts=stereo'],
  },
  sweepup: {
    label: 'Varredura subindo', base: 'riser', gain: 0.8, lead: 0.6,
    src: "aevalsrc='0.35*sin(2*PI*(200+1800*(t/0.9)^2)*t)':d=0.9:s=44100",
    af: ['afade=t=in:st=0:d=0.5', 'afade=t=out:st=0.82:d=0.08', 'aformat=channel_layouts=stereo'],
  },
  sweepdown: {
    label: 'Varredura descendo', base: 'riser', gain: 0.8, lead: 0,
    src: "aevalsrc='0.35*sin(2*PI*(2000-1800*sqrt(t/0.9))*t)':d=0.9:s=44100",
    af: ['afade=t=in:st=0:d=0.03', 'afade=t=out:st=0.5:d=0.4', 'aformat=channel_layouts=stereo'],
  },
  wind: {
    label: 'Vento', base: 'whoosh', gain: 0.6, lead: 0,
    src: 'anoisesrc=d=2.2:c=brown:a=0.8:r=44100',
    af: ['bandpass=f=500:w=700', 'tremolo=f=0.8:d=0.6', 'volume=40', 'alimiter=limit=0.6', 'afade=t=in:st=0:d=0.6', 'afade=t=out:st=1.5:d=0.7', 'aformat=channel_layouts=stereo'],
  },
  camera: {
    label: 'Flash de câmera', base: 'click', gain: 0.9, lead: 0,
    src: "aevalsrc='0.7*(random(0)*2-1)*exp(-t*70)+0.25*sin(2*PI*3200*t)*exp(-t*12)*gt(t,0.04)':d=0.4:s=44100",
    af: ['highpass=f=900', 'aformat=channel_layouts=stereo'],
  },
  chime: {
    label: 'Sino suave', base: 'ding', gain: 0.8, lead: 0,
    src: "aevalsrc='0.3*(sin(2*PI*1318.5*t)+0.6*sin(2*PI*1975.5*t)+0.3*sin(2*PI*2637*t))*exp(-t*3.2)':d=1.3:s=44100",
    af: ['aformat=channel_layouts=stereo'],
  },
};

/** Categorias da biblioteca (como as do CapCut). */
// Sons dos estilos vêm do pacote enviado (uma família por estilo, para soar coerente).
// Sem o arquivo, o som sintetizado acima continua valendo como reserva.
export const STYLE_PACK_SOUNDS = {
  // minimalista: família "vidro"
  'mi-tick': 'pack/interface/select-glass.mp3',
  'mi-pop': 'pack/interface/toggle-on-glass.mp3',
  'mi-air': 'pack/transicao/swipe-glass.mp3',
  'mi-rise': 'pack/conquista/level-up-glass.mp3',
  'mi-ding': 'pack/notificacao/notification-glass.mp3',
  'mi-shine': 'pack/conquista/reward-glass.mp3',
  // câmera e letras: família "cinema"; a tecla é a gravação real
  'cn-key': 'tecla-01.wav',
  'cn-whoosh': 'pack/transicao/swipe-cinematic.mp3',
  'cn-pop': 'pack/interface/press-cinematic.mp3',
  'cn-impact': 'pack/transicao/drop-cinematic.mp3',
  'cn-swipe': 'pack/transicao/snap-cinematic.mp3',
  // blocos: família "borracha" (percussiva)
  'bk-hit': 'pack/transicao/drop-rubber.mp3',
  'bk-slice': 'pack/interface/press-rubber.mp3',
  'bk-swipe': 'pack/transicao/swipe-rubber.mp3',
  // marca: família "sonho" (suave)
  'mk-card': 'pack/transicao/swipe-dreamy.mp3',
  'mk-chime': 'pack/conquista/complete-dreamy.mp3',
  // contador: família "borracha"
  'rl-tick': 'pack/interface/select-rubber.mp3',
  // destaque azul: família "vidro"
  'az-pop': 'pack/interface/toggle-on-glass.mp3',
  'az-stroke': 'pack/transicao/swipe-glass.mp3',
  'az-ding': 'pack/notificacao/notification-glass.mp3',
  'az-end': 'pack/conquista/level-up-glass.mp3',
  // colagem editorial: família "cinema" (clique de vidro no cursor)
  'cg-whoosh': 'pack/transicao/swipe-cinematic.mp3',
  'cg-pop': 'pack/interface/toggle-on-cinematic.mp3',
  'cg-click': 'pack/interface/press-glass.mp3',
  'cg-pen': 'pack/transicao/swipe-dreamy.mp3',
  'cg-ding': 'pack/conquista/checkpoint-cinematic.mp3',
};
const PACK_DURS = (() => {
  try { return Object.fromEntries(JSON.parse(fsSync.readFileSync(path.join(SFX_DIR, 'pack', 'pack.json'), 'utf8')).sounds.map((x) => [x.file, x.dur])); } catch { return {}; }
})();
for (const [key, rel] of Object.entries(STYLE_PACK_SOUNDS)) {
  const file = path.join(SFX_DIR, rel);
  if (!SFX_LIBRARY[key] || !fsSync.existsSync(file)) continue;
  SFX_LIBRARY[key] = { ...SFX_LIBRARY[key], file, dur: PACK_DURS[rel.replace(/^pack\//, '')] || 0.1 };
}

export const SFX_CATEGORIES = {
  premium: 'Premium (agência)',
  minimalista: 'Minimalista (cards e palavras)',
  cinetico: 'Câmera e letras',
  bloco: 'Blocos e repetição',
  marca: 'Marca (cartão e logo)',
  rolagem: 'Contador em grade',
  azul: 'Destaque azul',
  colagem: 'Colagem editorial',
  cinetico: 'Câmera e letras (cinético)',
  transicao: 'Transição',
  impacto: 'Impacto',
  interface: 'Interface e redes',
  divertido: 'Divertido e games',
  clima: 'Clima e brilho',
  notificacao: 'Notificações',
  conquista: 'Conquistas e games',
  dinheiro: 'Compras e dinheiro',
};
const SFX_CAT = {
  'pr-air': 'premium', 'pr-out': 'premium', 'pr-hit': 'premium', 'pr-shine': 'premium', 'pr-rise': 'premium', 'pr-key': 'premium',
  'mi-tick': 'minimalista', 'mi-pop': 'minimalista', 'mi-air': 'minimalista', 'mi-rise': 'minimalista', 'mi-ding': 'minimalista', 'mi-shine': 'minimalista',
  'cn-key': 'cinetico', 'cn-whoosh': 'cinetico', 'cn-pop': 'cinetico', 'cn-impact': 'cinetico', 'cn-swipe': 'cinetico',
  'bk-hit': 'bloco', 'bk-slice': 'bloco', 'bk-swipe': 'bloco', 'mk-card': 'marca', 'mk-chime': 'marca', 'rl-tick': 'rolagem',
  'az-pop': 'azul', 'az-stroke': 'azul', 'az-ding': 'azul', 'az-end': 'azul',
  'cg-whoosh': 'colagem', 'cg-pop': 'colagem', 'cg-click': 'colagem', 'cg-pen': 'colagem', 'cg-ding': 'colagem',
  whoosh: 'transicao', swoosh: 'transicao', riser: 'transicao', whooshdown: 'transicao', swipe: 'transicao', rewind: 'transicao',
  impact: 'impacto', kick: 'impacto', boom: 'impacto', thud: 'impacto', bassdrop: 'impacto',
  shutter: 'interface', click: 'interface', typing: 'interface', pop: 'interface', bubble: 'interface', ding: 'interface', notify: 'interface', clock: 'interface',
  glitch: 'divertido', cash: 'divertido', error: 'divertido', success: 'divertido', fail: 'divertido', boing: 'divertido', coin: 'divertido', laser: 'divertido', zap: 'divertido', scratch: 'divertido',
  bling: 'clima', drone: 'clima', sparkle: 'clima', magic: 'clima', heartbeat: 'clima',
  whip: 'transicao', tapestop: 'transicao', sweepup: 'transicao', sweepdown: 'transicao',
  punch: 'impacto', drumroll: 'impacto',
  beep: 'interface', countdown: 'interface', vibrate: 'interface', camera: 'interface',
  alarm: 'divertido', levelup: 'divertido',
  wind: 'clima', chime: 'clima',
};
// ── Pacote de sons em arquivo (assets/sfx/pack/<categoria>/<som>.mp3) ──
// Entra no site e no app de PC. pack.json traz nome/categoria/duração; qualquer arquivo
// de áudio a mais posto numa subpasta também entra (nome = nome do arquivo, categoria =
// nome da pasta). Só sons livres (CC0/domínio público ou próprios).
export const SFX_PACK_DIR = path.join(SFX_DIR, 'pack');
const AUDIO_EXT = /\.(mp3|wav|ogg|m4a|aac|flac)$/i;
const slug = (x) => String(x).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const prettyName = (f) => { const n = path.basename(f).replace(AUDIO_EXT, '').replace(/[-_]+/g, ' ').trim(); return n.charAt(0).toUpperCase() + n.slice(1); };
export function loadSfxPack(dir = SFX_PACK_DIR) {
  const added = [];
  let listed = [];
  try { listed = JSON.parse(fsSync.readFileSync(path.join(dir, 'pack.json'), 'utf8')).sounds || []; } catch { /* sem manifesto */ }
  const known = new Set();
  const add = (rel, label, cat, dur) => {
    const file = path.join(dir, rel);
    if (!fsSync.existsSync(file)) return;
    const id = `p-${slug(rel.replace(AUDIO_EXT, ''))}`.slice(0, 64);
    if (Object.hasOwn(SFX_LIBRARY, id)) return;
    if (!Object.hasOwn(SFX_CATEGORIES, cat)) SFX_CATEGORIES[cat] = prettyName(cat);
    SFX_LIBRARY[id] = { label, file, base: 'pop', gain: 1.5, lead: 0, cat, dur: Number(dur) || 0 };
    known.add(path.normalize(rel));
    added.push(id);
  };
  for (const x of listed) if (x && typeof x.file === 'string' && !x.file.includes('..')) add(x.file, String(x.label || prettyName(x.file)).slice(0, 60), slug(x.cat || 'clima') || 'clima', x.dur);
  let dirs = [];
  try { dirs = fsSync.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()); } catch { return added; }
  for (const d of dirs) {
    for (const f of fsSync.readdirSync(path.join(dir, d.name))) {
      const rel = path.join(d.name, f);
      if (AUDIO_EXT.test(f) && !known.has(path.normalize(rel))) add(rel, prettyName(f).slice(0, 60), slug(d.name) || 'clima', 0);
    }
  }
  // duração dos arquivos sem manifesto (para a faixa S1), em segundo plano
  for (const id of added) {
    const s = SFX_LIBRARY[id];
    if (!s.dur) probe(s.file).then((m) => { s.dur = +Number(m?.format?.duration || 1).toFixed(2); }).catch(() => { s.dur = 1; });
  }
  return added;
}
// tecla de verdade (gravação), discreta — para as palavras pequenas da tipografia cinética
const PR_KEY = path.join(SFX_DIR, 'tecla-03.wav');
if (fsSync.existsSync(PR_KEY)) SFX_LIBRARY['pr-key'] = { label: 'Tecla real (premium)', file: PR_KEY, base: 'pop', gain: 1.1, lead: 0, cat: 'premium', dur: 0.12 };
const packIds = loadSfxPack();
if (packIds.length) log.info(`pacote de sons: ${packIds.length} sons em arquivo`);

/** Categoria e duração (s) de cada som, para a biblioteca e a faixa S1 do editor. */
export function sfxInfo(type) {
  const s = SFX_LIBRARY[type];
  if (!s) return null;
  if (s.file) return { cat: s.cat, dur: s.dur || 1 };
  const m = /(?:^|[:=])d(?:uration)?=([\d.]+)/.exec(s.src);
  return { cat: SFX_CAT[type] || 'clima', dur: m ? Number(m[1]) : 0.5 };
}

const isType = (type) => Object.hasOwn(SFX_LIBRARY, type);

/** Gera (uma vez por tipo) o arquivo de cada SFX da biblioteca usado. */
async function synthSfx(work, types) {
  const files = {};
  for (const type of new Set(types)) {
    if (!isType(type)) continue;
    const s = SFX_LIBRARY[type];
    if (s.file) { files[type] = s.file; continue; }
    const file = path.join(work, `sfx_${type}.wav`);
    await runFfmpeg(['-f', 'lavfi', '-i', s.src, '-af', s.af.join(','), '-ac', '2', '-y', file], { label: `sfx-${type}` });
    files[type] = file;
  }
  return files;
}

/** Arquivo do som (gerado uma vez em cache) para ouvir na prévia do editor. */
export async function sfxPreviewFile(type, cacheDir) {
  if (!isType(type)) return null;
  if (SFX_LIBRARY[type].file) return SFX_LIBRARY[type].file;
  const file = path.join(cacheDir, `sfx-preview-${type}.wav`);
  try {
    await fs.access(file);
    return file;
  } catch {
    /* ainda não gerado */
  }
  await fs.mkdir(cacheDir, { recursive: true });
  const s = SFX_LIBRARY[type];
  await runFfmpeg(['-f', 'lavfi', '-i', s.src, '-af', s.af.join(','), '-ac', '2', '-y', file], { label: `sfx-preview-${type}` });
  return file;
}

/**
 * Monta o filter_complex que mixa os SFX no áudio original nos tempos dos eventos.
 * Puro/exportado para teste. Retorna { filter, order } onde `order` são os tipos
 * de SFX na ordem dos inputs extras (input 0 = vídeo original).
 * `t` é o MOMENTO do efeito; o início do som já desconta o `lead` do tipo.
 * @param {Array<{t:number,type:string}>} events
 */
export function buildSfxMix(events, opts = {}) {
  const lv = LEVELS[opts.intensity] || LEVELS.medio;
  const list = (events || [])
    // e.file: som da biblioteca online (já baixado), sem adiantamento — ou gravação real
    // encaixada (e.lead = onde fica o pico dela: o som começa antes para o pico cair em t)
    .filter((e) => e && Number.isFinite(e.t) && e.t >= 0 && (isType(e.type) || e.file))
    .map((e) => ({ ...e, at: Math.max(0, e.t - (e.file ? Math.max(0, Number(e.lead) || 0) : SFX_LIBRARY[e.type].lead)) }))
    .sort((a, b) => a.at - b.at)
    .slice(0, opts.max ?? 150);
  // Os cliques (tick) chegam prontos numa faixa só (opts.tickTrack), como mais uma entrada.
  if (!list.length && !opts.tickTrack) return null;

  const parts = [];
  const order = [];
  list.forEach((e, i) => {
    // gravação real: volume da família do som que ela substitui (já vem com pico em −1 dBFS)
    const s = e.file ? (e.real && lv[e.base] ? { base: e.base, gain: 0.85 } : { base: 'whoosh', gain: 1.2 }) : SFX_LIBRARY[e.type];
    const fromFile = Boolean(e.file || s.file);
    // volume de cada som colocado à mão (0–2, como o do CapCut); o padrão é 1
    const vol = +((lv[s.base] ?? lv.pop) * s.gain * (Number.isFinite(Number(e.volume)) ? Math.max(0, Math.min(2, Number(e.volume))) : 1)).toFixed(3);
    const ms = Math.round(e.at * 1000);
    const idx = i + 1; // input 0 é o vídeo original
    // tom (0,5–2): o mesmo som com outra altura (sons repetidos nunca soam iguais)
    const p = Number(e.pitch);
    const pitch = Number.isFinite(p) && p > 0 && Math.abs(p - 1) > 0.005 ? `asetrate=${Math.round(44100 * Math.max(0.5, Math.min(2, p)))},aresample=44100,` : '';
    parts.push(`[${idx}:a]${fromFile || pitch ? 'aformat=sample_rates=44100:channel_layouts=stereo,' : ''}${pitch}adelay=${ms}|${ms},volume=${vol}[e${i}]`);
    order.push(e.file ? `file:${e.file}` : e.type);
  });
  const labels = list.map((_, i) => `[e${i}]`);
  if (opts.tickTrack) {
    parts.push(`[${list.length + 1}:a]aformat=channel_layouts=stereo,volume=${lv.tick}[ticks]`);
    labels.push('[ticks]');
    order.push('ticks');
  }
  const duck = duckFilter(opts.duckWindows, opts.duckDb ?? -8);
  const stemDur = Number(opts.stemDuration) > 0 ? Number(opts.stemDuration) : 0;
  if (!duck && !stemDur) {
    // normalize=0 mantém o áudio original no volume; SFX somam por cima; limiter evita clip.
    parts.push(`[0:a]${labels.join('')}amix=inputs=${labels.length + 1}:normalize=0:dropout_transition=0,alimiter=limit=0.95:latency=1[aout]`);
    return { filter: parts.join(';'), order, events: list };
  }
  // Barramento dos efeitos: soma os efeitos, abaixa onde alguém fala (o original nunca muda) e
  // sai em duas cópias — uma vai para a mistura, a outra vira o WAV só com os efeitos.
  const bus = labels.length > 1 ? `${labels.join('')}amix=inputs=${labels.length}:normalize=0:dropout_transition=0,` : labels[0];
  parts.push(`${bus}aformat=channel_layouts=stereo${duck ? `,${duck}` : ''},asplit=2[sfxa][sfxw]`);
  parts.push(`[0:a][sfxa]amix=inputs=2:normalize=0:dropout_transition=0,alimiter=limit=0.95:latency=1[aout]`);
  parts.push(stemDur ? `[sfxw]apad=whole_dur=${stemDur.toFixed(3)},atrim=0:${stemDur.toFixed(3)}[sfxout]` : '[sfxw]anullsink');
  return { filter: parts.join(';'), order, events: list, stem: Boolean(stemDur) };
}

/**
 * Aplica os efeitos sonoros ao vídeo (mantém o vídeo, remixa só o áudio).
 * @param {Array<{t:number,type:string}>} events momentos (na timeline final); 'tick' = tecla por palavra
 * @returns {Promise<{output:string, applied:boolean, count:number}>}
 */
export async function applySoundEffects(input, work, meta, events, options, onProgress) {
  if (!meta.hasAudio) {
    log.info('sem áudio; pulando efeitos sonoros');
    return { output: input, applied: false, count: 0 };
  }
  const ticks = (events || []).filter((e) => e?.type === 'tick').map((e) => e.t);
  let tickPath = null;
  if (ticks.length) {
    tickPath = path.join(work, 'sfx_ticks.wav');
    const samples = await loadKeySamples();
    await fs.writeFile(tickPath, tickTrackWav(ticks, meta.duration || Math.max(...ticks) + 1, samples.length ? { samples, gain: 0.6 } : {}));
  }
  const stemDuration = options.sfxStem === false ? 0 : Number(meta.duration) || 0;
  const mix = buildSfxMix(events, {
    intensity: options.sfxIntensity, tickTrack: !!tickPath, stemDuration,
    duckWindows: options.sfxVoiceSafe === false ? null : options.sfxDuckWindows,
  });
  if (!mix) return { output: input, applied: false, count: 0 };

  const files = await synthSfx(work, mix.order);
  const output = path.join(work, 'sfx.mp4');
  const args = ['-i', input];
  for (const type of mix.order) args.push('-i', type === 'ticks' ? tickPath : type.startsWith('file:') ? type.slice(5) : files[type]);
  args.push(
    '-filter_complex', mix.filter,
    '-map', '0:v', '-map', '[aout]',
    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-y', output,
  );
  // o WAV só com os efeitos (exatamente como entraram na mistura, do tamanho do vídeo)
  const stem = mix.stem ? path.join(work, 'sfx_efeitos.wav') : null;
  if (stem) args.push('-map', '[sfxout]', '-c:a', 'pcm_s16le', '-ar', '48000', '-y', stem);

  await runFfmpeg(args, { label: 'sfx', totalDuration: meta.duration, onProgress });
  const count = mix.order.filter((t) => t !== 'ticks').length + ticks.length;
  const byType = {};
  for (const t of mix.order) if (t !== 'ticks') { const k = t.startsWith('file:') ? 'online' : t; byType[k] = (byType[k] || 0) + 1; }
  if (ticks.length) byType.tick = ticks.length;
  log.ok(`efeitos sonoros mixados (${count}: ${Object.entries(byType).map(([t, n]) => `${n} ${t}`).join(', ')})`);
  // de onde vem cada som (para a conferência medir o pico esperado de cada um)
  const events2 = mix.events.map((e) => ({ ...e, audio: e.file || files[e.type] || null }));
  return { output, applied: true, count, byType, stem, events: events2 };
}
