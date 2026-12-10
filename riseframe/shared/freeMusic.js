// Música do ACERVO LIVRE (Openverse — openverse.org, da fundação WordPress): busca gratuita,
// sem chave, em Jamendo, ccMixter, Freesound e Wikimedia, só com licença que permite uso
// comercial e edição (CC0, CC BY, CC BY-SA). O app escolhe faixas instrumentais com duração
// para o vídeo, começa onde a música já tem energia e mostra o crédito para a descrição.
// Puro: a busca e o download ficam no servidor (server/src/pipeline/music.js).

export const MUSIC_MOODS = {
  cinematico: { label: 'Cinematográfico', q: ['cinematic', 'epic cinematic', 'trailer'] },
  motivacional: { label: 'Motivacional', q: ['inspiring', 'motivational', 'uplifting'] },
  corporativo: { label: 'Negócios', q: ['corporate', 'business', 'technology'] },
  lofi: { label: 'Lo-fi', q: ['lofi', 'chillhop', 'lo-fi hip hop'] },
  energia: { label: 'Energia', q: ['energetic', 'upbeat', 'electronic dance'] },
  emocional: { label: 'Emocional', q: ['emotional piano', 'sad piano', 'ambient piano'] },
  suspense: { label: 'Suspense', q: ['suspense', 'dark ambient', 'tension'] },
  hiphop: { label: 'Hip hop', q: ['hip hop beat', 'trap beat', 'boom bap'] },
};
export const isFreeMusicChoice = (v) => typeof v === 'string' && /^livre:/.test(v) && Object.hasOwn(MUSIC_MOODS, v.slice(6));

const LICENSES = { cc0: 'CC0', pdm: 'Domínio público', by: 'CC BY', 'by-sa': 'CC BY-SA' };
const VOCAL = /\b(vocals?|voice|singer|song with lyrics|rap|feat\.?|ft\.)\b/i;

/** Faixa do Openverse no formato do app (só o que interessa). Puro. */
export function cleanTrack(r) {
  if (!r?.id || !r?.url || !Object.hasOwn(LICENSES, r.license)) return null;
  const tags = (r.tags || []).map((t) => String(t?.name || t).toLowerCase()).filter(Boolean).slice(0, 12);
  const dur = Number(r.duration) > 0 ? Math.round(Number(r.duration) / 100) / 10 : null; // ms → s
  return {
    id: String(r.id), title: String(r.title || 'Sem título').slice(0, 90), creator: String(r.creator || 'autor desconhecido').slice(0, 60),
    duration: dur, license: r.license, licenseVersion: r.license_version || '', licenseUrl: r.license_url || '',
    source: String(r.source || r.provider || ''), url: String(r.url), page: String(r.foreign_landing_url || ''), tags,
    instrumental: tags.includes('instrumental') || (!VOCAL.test(`${r.title} ${tags.join(' ')}`) && !tags.includes('vocal')),
  };
}

/**
 * Ordena as faixas para o vídeo: instrumental primeiro (não briga com a voz), duração que cobre o
 * vídeo (sem ser longa demais), fontes mais confiáveis. Puro.
 */
export function rankTracks(tracks, { dur = 30 } = {}) {
  const need = Math.max(10, Number(dur) || 30);
  const score = (t) => {
    let s = 0;
    if (t.instrumental) s += 5;
    if (t.duration) {
      if (t.duration >= need + 6) s += 4; // cobre o vídeo inteiro (e sobra para pular a introdução)
      else if (t.duration >= need) s += 2;
      else s -= 3 * (1 - t.duration / need);
      if (t.duration > 600) s -= 2;
    } else s -= 1;
    if (t.source === 'jamendo' || t.source === 'ccmixter') s += 1;
    if (/remix|karaoke|cover|loop \d|sample pack/i.test(t.title)) s -= 2;
    return s;
  };
  return (tracks || []).filter(Boolean).map((t, i) => ({ t, i, s: score(t) })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => ({ ...x.t, score: +x.s.toFixed(2) }));
}

/** Crédito para a descrição do vídeo (CC BY/BY-SA exigem). Puro. */
export function musicCredit(t) {
  if (!t) return '';
  const lic = `${LICENSES[t.license] || t.license}${t.licenseVersion && t.license !== 'cc0' && t.license !== 'pdm' ? ` ${t.licenseVersion}` : ''}`;
  const src = t.source ? ` · ${t.source.charAt(0).toUpperCase()}${t.source.slice(1)}` : '';
  return `Música: "${t.title}" — ${t.creator} (${lic}${src})${t.page ? ` ${t.page}` : ''}`;
}

/**
 * Onde a música entra: pula a introdução parada — o primeiro ponto em que a energia (RMS em janelas
 * de `step` s) chega a 60 % do nível típico da faixa e fica ali — sem passar de 25 s nem deixar
 * a faixa curta demais para o vídeo. `env` = RMS por janela. Puro.
 */
export function musicEntryOffset(env, { step = 0.5, trackDur = null, dur = 30 } = {}) {
  const e = (env || []).map(Number).filter((v) => Number.isFinite(v));
  if (e.length < 8) return 0;
  const sorted = [...e].sort((a, b) => a - b);
  const typical = sorted[Math.floor(sorted.length * 0.7)];
  if (!(typical > 0)) return 0;
  const room = trackDur ? Math.max(0, trackDur - dur - 2) : Infinity; // tem que sobrar música para o vídeo
  for (let i = 0; i + 3 < e.length; i++) {
    const t = i * step;
    if (t > 25 || t > room) break;
    if (e[i] >= typical * 0.6 && e[i + 1] >= typical * 0.6 && e[i + 2] >= typical * 0.5) return +Math.max(0, t - step).toFixed(2);
  }
  return 0;
}

/**
 * Batidas da trilha de acervo nos momentos do motion (a música não muda, então os sons de subida e
 * impacto fazem a "virada" na entrada das cenas). Puro.
 */
export function musicHitSfx(hits, { dur = 0, available = null } = {}) {
  const has = (x) => !available || available.has(x);
  const riser = ['pr-rise', 'riser'].find(has);
  const hit = ['pr-hit', 'impact', 'boom'].find(has);
  const out = [];
  let last = -Infinity;
  for (const h of [...(hits || [])].map(Number).filter((t) => Number.isFinite(t)).sort((a, b) => a - b)) {
    if (h < 1.5 || (dur && h > dur - 0.5) || h - last < 3) continue;
    if (riser) out.push({ t: +Math.max(0, h - 1.1).toFixed(2), type: riser, volume: 0.35, why: 'subida para a cena' });
    if (hit) out.push({ t: +h.toFixed(2), type: hit, volume: 0.55, why: 'batida na entrada da cena' });
    last = h;
  }
  return out;
}
