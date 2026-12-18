// Sound Design Engine (1.149): detecção de eventos, licenças, ranking, plano, composição,
// provedores (respostas no formato documentado das APIs — sem rede), fila de jobs (novas
// tentativas e retomada depois de reiniciar) e autorização das rotas (cada conta só vê o seu).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { tmpDir } from '../testkit/tmp.js';

process.env.DATA_DIR = tmpDir('rf-sound-');
delete process.env.FREESOUND_COMMERCIAL_APPROVED;
const { visualEvents, buildEventTimeline, editorEvents, speechSpans } = await import('../../shared/soundEvents.js');
const { validateLicense, licenseCode, attributionText, compositionCredits } = await import('../../shared/soundLicense.js');
const { rankAssets } = await import('../../shared/soundRank.js');
const { planSoundDesign, DENSITY } = await import('../../shared/soundPlan.js');
const { composeSoundDesign, bedSegments, beatAlignOffset, resolveCollisions, clipGainDb } = await import('../../shared/soundCompose.js');
const { openverse, normalize: ovNormalize } = await import('../src/sound/providers/openverse.js');
const { freesound } = await import('../src/sound/providers/freesound.js');
const { ingestRecord, mixkit } = await import('../src/sound/providers/ingested.js');
const { ProviderError, request } = await import('../src/sound/providers/http.js');
const { SoundJobs, isRetryable, retryDelayMs, publicJob } = await import('../src/sound/jobs.js');
const store = await import('../src/sound/store.js');
const { checkLicenses, mixGraph } = await import('../src/sound/render.js');
const { signToken } = await import('../src/auth/tokens.js');

const near = (a, b, eps = 1e-3) => Math.abs(a - b) <= eps;
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

// ── 1. eventos ──────────────────────────────────────────────────────────────
test('eventos visuais: corte (pico de histograma), fade para o preto, pan e zoom com duração mínima', () => {
  const fps = 6;
  const samples = [];
  for (let i = 0; i < 6 * 12; i += 1) {
    const t = +(i / fps).toFixed(3);
    samples.push({
      t, luma: t >= 6 && t < 6.6 ? 0.02 : 0.5, diff: Math.abs(t - 3) < 0.01 ? 0.9 : 0.03, mag: 0.05,
      pan: t >= 8 && t < 9.5 ? 0.3 : 0, zoom: t >= 10 && t < 11 ? 0.1 : 0, chg: 0,
    });
  }
  const ev = visualEvents({ samples, duration: 12, sampleFps: fps });
  const cut = ev.find((e) => e.type === 'cut');
  assert.ok(cut && near(cut.t, 3), 'corte no pico de diferença');
  assert.ok(ev.some((e) => e.type === 'fade' && near(e.t, 6, 0.2)), 'fade para o preto no meio');
  const pan = ev.find((e) => e.type === 'pan');
  assert.ok(pan && pan.dur >= 0.4 && pan.meta.dir === 1, 'pan para a direita');
  assert.ok(ev.some((e) => e.type === 'zoom_in' && near(e.t, 10, 0.4)), 'zoom de entrada');
  // com o PySceneDetect, os cortes vêm das cenas
  const ev2 = visualEvents({ samples, scenes: [{ start: 0, end: 4 }, { start: 4, end: 12 }], duration: 12, sampleFps: fps });
  assert.deepEqual(ev2.filter((e) => e.type === 'cut').map((e) => e.t), [4]);
});

test('linha do tempo de eventos: editor + imagem sem duplicar, fala e silêncio longo, ids estáveis', () => {
  const segments = [{ start: 0, end: 3, text: 'oi' }, { start: 5, end: 9, text: 'tudo bem' }];
  const ed = editorEvents([{ t: 4.1, type: 'transition' }, { t: 1, type: 'text_in', dur: 2, label: 'Título' }, { t: -1, type: 'logo' }, { t: 2, type: 'desconhecido' }]);
  assert.equal(ed.length, 2, 'tempo negativo e tipo desconhecido ficam de fora');
  const ev = buildEventTimeline({ visual: [{ t: 4, type: 'cut', intensity: 0.8, confidence: 0.9, source: 'vision', meta: {} }], editor: ed, segments, duration: 12 });
  const trans = ev.filter((e) => ['cut', 'transition'].includes(e.type));
  assert.equal(trans.length, 1, 'corte da imagem e transição do editor no mesmo ponto viram um evento');
  assert.equal(trans[0].source, 'editor');
  assert.ok(ev.some((e) => e.type === 'silence' && near(e.t, 9) && near(e.dur, 3)), 'silêncio do fim');
  assert.ok(ev.filter((e) => e.type === 'speech').length === 2);
  assert.deepEqual(ev.map((e) => e.id), ev.map((_, i) => `ev_${i + 1}`));
  assert.deepEqual(speechSpans(segments), [[0, 3], [5, 9]]);
});

// ── 2. licenças ─────────────────────────────────────────────────────────────
test('licença: comercial só CC0/PDM/BY (e importados confirmados); ND nunca; Freesound comercial só com aprovação', () => {
  const a = (code, extra = {}) => ({ provider: 'openverse', title: 'Som', creator: 'Autor', license: { code }, ...extra });
  for (const c of ['cc0', 'pdm', 'by']) assert.equal(validateLicense(a(c)).eligible, true, c);
  for (const c of ['by-sa', 'by-nc', 'by-nc-sa', 'sampling+']) {
    assert.equal(validateLicense(a(c)).eligible, false, `${c} fora do comercial`);
    assert.equal(validateLicense(a(c), { use: 'personal' }).eligible, true, `${c} ok no pessoal`);
  }
  assert.equal(validateLicense(a('by-nd'), { use: 'personal' }).eligible, false, 'ND não deixa cortar/mixar');
  assert.equal(validateLicense(a('by-nd'), { use: 'preview' }).eligible, true, 'ouvir a prévia pode');
  assert.equal(validateLicense(a('xyz')).eligible, false, 'licença desconhecida não entra');
  assert.equal(validateLicense(a('by', { creator: '' })).eligible, false, 'BY sem autor não dá crédito');
  // nomes do Freesound e URLs
  assert.equal(licenseCode('Creative Commons 0'), 'cc0');
  assert.equal(licenseCode('Attribution NonCommercial'), 'by-nc');
  assert.equal(licenseCode('http://creativecommons.org/licenses/by/4.0/'), 'by');
  // Freesound: comercial bloqueado até a aprovação
  const fs1 = { provider: 'freesound', title: 'x', creator: 'y', license: { code: 'Creative Commons 0' } };
  assert.equal(validateLicense(fs1).eligible, false);
  assert.match(validateLicense(fs1).reasons.join(' '), /Freesound/);
  assert.equal(validateLicense(fs1, { flags: { freesoundCommercial: true } }).eligible, true);
  assert.equal(validateLicense(fs1, { use: 'personal' }).eligible, true);
  // importados sem confirmação não passam
  assert.equal(validateLicense({ provider: 'mixkit', title: 'x', license: { code: 'mixkit-sfx' } }).eligible, false);
  assert.equal(validateLicense({ provider: 'mixkit', title: 'x', license: { code: 'mixkit-sfx' }, ingest: { confirmed: true } }).eligible, true);
  // crédito
  assert.match(attributionText(a('by', { sourceUrl: 'https://freesound.org/s/1/' })), /"Som" por Autor \(CC BY\)/);
  assert.equal(attributionText(a('cc0')), '');
  assert.equal(compositionCredits([a('by'), a('by'), a('cc0')]).length, 1);
});

test('importação Pixabay/Mixkit: só a página https do site e com confirmação (sem raspar o site)', async () => {
  assert.throws(() => ingestRecord({ provider: 'mixkit', sourceUrl: 'https://mixkit.co/free-sound-effects/whoosh/', title: 'W' }), /confirme/);
  assert.throws(() => ingestRecord({ provider: 'mixkit', sourceUrl: 'http://mixkit.co/x', title: 'W', confirmed: true }), /mixkit/);
  assert.throws(() => ingestRecord({ provider: 'pixabay', sourceUrl: 'https://evil.example/pixabay.com', title: 'W', confirmed: true }), /pixabay/);
  assert.throws(() => ingestRecord({ provider: 'outro', sourceUrl: 'https://x.com', confirmed: true }), /Pixabay ou Mixkit/);
  const r = ingestRecord({ provider: 'pixabay', sourceUrl: 'https://pixabay.com/sound-effects/whoosh-123/', title: 'W', kind: 'music', confirmed: true });
  assert.equal(r.license.code, 'pixabay');
  assert.equal(r.ingest.confirmed, true);
  await assert.rejects(mixkit.getDownloadUrl(), /não baixa do site/);
});

// ── 3. ranking ──────────────────────────────────────────────────────────────
test('ranking: elegibilidade antes de tudo; depois duração/timbre/qualidade/relevância', () => {
  const base = { provider: 'openverse', creator: 'A', license: { code: 'cc0' } };
  const good = { ...base, id: 'g', title: 'fast whoosh swoosh', analysis: { duration: 0.9, peakAt: 0.45, lufs: -18, truePeak: -2, centroid: 3500, flatness: 0.3, dynamicRangeDb: 18 } };
  const long = { ...base, id: 'l', title: 'whoosh', analysis: { duration: 9, peakAt: 4, lufs: -18, truePeak: -2, centroid: 3500, flatness: 0.3, dynamicRangeDb: 18 } };
  const clipped = { ...base, id: 'c', title: 'whoosh', analysis: { duration: 0.9, peakAt: 0.45, lufs: -6, truePeak: 0.5, centroid: 3500, flatness: 0.3, dynamicRangeDb: 3 } };
  const nc = { ...good, id: 'nc', license: { code: 'by-nc' } };
  const { ranked, ineligible } = rankAssets([long, clipped, nc, good], { category: 'whoosh', query: 'fast whoosh' });
  assert.equal(ranked[0].asset.id, 'g');
  assert.deepEqual(ineligible.map((x) => x.asset.id), ['nc']);
  assert.ok(ranked.find((r) => r.asset.id === 'c').issues.length > 0, 'clipado aparece com problema');
  // no uso pessoal o NC entra
  assert.equal(rankAssets([nc], { category: 'whoosh', use: 'personal' }).ranked.length, 1);
});

// ── 4. plano e composição ───────────────────────────────────────────────────
const SEG = [{ start: 0.5, end: 3.5, text: 'Olá' }, { start: 5, end: 9, text: 'segunda frase' }];
const EVENTS = buildEventTimeline({
  visual: [{ t: 4, type: 'cut', intensity: 0.8, confidence: 0.9, source: 'vision', meta: {} }, { t: 7, type: 'zoom_in', dur: 0.3, intensity: 0.7, confidence: 0.7, source: 'vision', meta: {} }],
  editor: editorEvents([{ t: 1, type: 'text_in', dur: 2 }, { t: 11, type: 'logo' }]), segments: SEG, duration: 12,
});

test('plano: evento → categoria, efeito mais baixo em cima da fala, desligar evento, teto por densidade', () => {
  const plan = planSoundDesign({ events: EVENTS, speech: speechSpans(SEG), duration: 12, text: 'Olá' });
  const byType = Object.fromEntries(plan.cues.map((c) => [c.eventType, c]));
  assert.equal(byType.cut.category, 'transition');
  assert.equal(byType.logo.category, 'logo');
  assert.equal(byType.zoom_in.category, 'impact', 'zoom curto vira impacto');
  assert.equal(byType.zoom_in.underSpeech, true);
  assert.ok(byType.zoom_in.gainDb < 0, 'em cima da fala fica mais baixo');
  assert.equal(plan.music.enabled, true);
  const off = planSoundDesign({ events: EVENTS, speech: speechSpans(SEG), duration: 12 }, { overrides: { disabled: [byType.cut.eventId] } });
  assert.ok(!off.cues.some((c) => c.eventId === byType.cut.eventId));
  assert.ok(off.dropped.some((d) => d.reason === 'desligado à mão'));
  // muitos eventos: o teto por minuto vale
  const many = Array.from({ length: 120 }, (_, i) => ({ id: `e${i}`, t: i * 0.5, type: 'cut', intensity: 0.9, confidence: 0.9 }));
  const p2 = planSoundDesign({ events: many, speech: [], duration: 60 }, { density: 'sutil' });
  assert.ok(p2.cues.length <= Math.round(DENSITY.sutil.perMin), `${p2.cues.length} efeitos em 1 min no sutil`);
  // só as trilhas pedidas
  const p3 = planSoundDesign({ events: EVENTS, speech: [], duration: 12 }, { tracks: ['logo'] });
  assert.deepEqual([...new Set(p3.cues.map((c) => c.track))], ['logo']);
  assert.equal(p3.music.enabled, false);
});

test('composição: o pico do efeito cai no instante do evento; música com batida e crossfade; trilhas separadas', () => {
  const plan = planSoundDesign({ events: EVENTS, speech: speechSpans(SEG), duration: 12 });
  const sfx = (id, peakAt, duration) => ({ id, analysis: { duration, peakAt, attackSec: peakAt, lufs: -16, truePeak: -1 } });
  const cues = Object.fromEntries(plan.cues.map((c) => [c.id, sfx(`a_${c.category}`, c.category === 'impact' ? 0.02 : 0.6, 1.4)]));
  const beats = Array.from({ length: 20 }, (_, i) => +(i * 0.5).toFixed(2));
  const music = { id: 'mus', analysis: { duration: 10, beats, lufs: -14, bpm: 120 } };
  const comp = composeSoundDesign(plan, { cues, music }, { duration: 12, speech: speechSpans(SEG) });
  for (const c of comp.clips.filter((x) => x.sync)) assert.ok(near(c.sync.lands, c.sync.eventT, 0.002), `${c.category} bate em ${c.sync.eventT}`);
  const mus = comp.clips.filter((c) => c.track === 'music');
  assert.ok(mus.length >= 2, 'faixa de 10 s cobre 12 s repetindo');
  assert.ok(mus[1].start < mus[0].start + mus[0].duration, 'o segundo trecho entra antes (crossfade)');
  assert.ok(mus.every((c) => c.duck) && comp.clips.filter((c) => c.sync).every((c) => !c.duck), 'música abaixa na fala; efeito não');
  assert.ok(comp.tracks.some((t) => t.key === 'voice'));
  assert.equal(new Set(comp.clips.map((c) => c.id)).size, comp.clips.length, 'cada clipe com id próprio (editável sozinho)');
  // cama monotônica e sem buracos
  const segs = bedSegments({ start: 0, end: 30, fileDur: 7, xfade: 1.5 });
  for (let i = 1; i < segs.length; i += 1) assert.ok(segs[i].start > segs[i - 1].start && segs[i].start <= segs[i - 1].start + segs[i - 1].duration);
  assert.ok(near(segs.at(-1).start + segs.at(-1).duration, 30));
  // alinhamento na batida: hits a cada 1 s caem nas batidas de 0,5 s
  const ba = beatAlignOffset({ beats, hits: [2.13, 3.13, 4.13], trackDur: 10, need: 5 });
  assert.equal(ba.onBeat, 3);
});

test('colisões: mesma trilha não sobrepõe; no máximo 3 efeitos juntos; ganho limitado', () => {
  const c = (id, track, category, start, duration) => ({ id, track, category, start, duration, fadeOut: 0 });
  const out = resolveCollisions([c('a', 'whoosh', 'whoosh', 1, 1), c('b', 'whoosh', 'transition', 1.5, 1), c('d', 'impact', 'impact', 1.6, 0.5), c('e', 'logo', 'logo', 1.6, 1), c('f', 'foley', 'foley_click', 1.7, 0.3)]);
  const w = out.clips.filter((x) => x.track === 'whoosh').sort((x, y) => x.start - y.start);
  for (let i = 1; i < w.length; i += 1) assert.ok(w[i - 1].start + w[i - 1].duration <= w[i].start + 0.021);
  const at = (t) => out.clips.filter((x) => x.start <= t && x.start + x.duration > t).length;
  assert.ok(at(1.75) <= 3);
  assert.ok(out.collisions >= 1);
  assert.ok(clipGainDb('impact', { lufs: -60 }) <= 12 && clipGainDb('impact', { lufs: 10 }) >= -30);
});

// ── 5. provedores (formato documentado das APIs, sem rede) ─────────────────
const OV_RESULT = {
  id: '2f3c4d5e-1111-4222-8333-944455556666', title: 'Whoosh 01', creator: 'sounduser', creator_url: 'https://freesound.org/people/sounduser/',
  url: 'https://cdn.freesound.org/previews/123/123456_1234-hq.mp3', foreign_landing_url: 'https://freesound.org/people/sounduser/sounds/123456/',
  license: 'by', license_version: '4.0', license_url: 'https://creativecommons.org/licenses/by/4.0/', source: 'freesound', provider: 'freesound',
  duration: 1250, tags: [{ name: 'whoosh' }, { name: 'swoosh' }], attribution: '"Whoosh 01" by sounduser is licensed under CC BY 4.0.',
};

test('Openverse: busca por categoria e licença, normaliza, URL de download só de hosts conhecidos', async () => {
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).includes('/audio/?')) return json({ result_count: 1, page_count: 1, results: [OV_RESULT, { id: 'sem-url' }] });
    if (String(url).includes(`/audio/${OV_RESULT.id}/`)) return json(OV_RESULT);
    if (String(url).includes('/audio/bbbbbbbb-1111-4222-8333-944455556666/')) return json({ ...OV_RESULT, id: 'bbbbbbbb-1111-4222-8333-944455556666', url: 'https://evil.example/x.mp3' });
    return json({}, 404);
  };
  const list = await openverse.search({ query: 'whoosh', kind: 'sfx', fetchFn });
  assert.equal(list.length, 1, 'resultado sem arquivo fica de fora');
  const u = new URL(calls[0].url);
  assert.equal(u.searchParams.get('category'), 'sound_effect');
  assert.ok(!u.searchParams.get('license').split(',').some((l) => l.endsWith('nd')), 'não pede ND');
  assert.equal(list[0].duration, 1.25, 'ms → s');
  assert.equal(list[0].license.code, 'by');
  assert.equal(openverse.validateLicense(list[0]).eligible, true);
  assert.match(openverse.getAttribution(list[0]), /sounduser/);
  assert.equal(await openverse.getDownloadUrl(OV_RESULT.id, { fetchFn }), OV_RESULT.url);
  await assert.rejects(openverse.getDownloadUrl('bbbbbbbb-1111-4222-8333-944455556666', { fetchFn }), /não permitido/);
  await assert.rejects(openverse.getMetadata('../../etc', { fetchFn }), /inválido/);
  assert.equal(ovNormalize({ id: 'x' }), null);
});

test('Freesound: chave só no cabeçalho (nunca em URL ou erro), prévia HQ, comercial bloqueado sem aprovação', async () => {
  const saved = process.env.FREESOUND_API_KEY;
  delete process.env.FREESOUND_API_KEY;
  await assert.rejects(freesound.search({ query: 'x', fetchFn: async () => json({}) }), (e) => e.code === 'config');
  process.env.FREESOUND_API_KEY = 'chave-de-teste-123';
  try {
    const seen = [];
    const fetchFn = async (url, init) => {
      seen.push({ url: String(url), auth: init.headers.Authorization });
      if (String(url).includes('/search/text/')) {
        return json({ count: 1, results: [{ id: 98765, name: 'Impact boom', username: 'artist', duration: 1.2, license: 'http://creativecommons.org/publicdomain/zero/1.0/', previews: { 'preview-hq-mp3': 'https://cdn.freesound.org/previews/98/98765_111-hq.mp3' }, tags: ['impact'], url: 'https://freesound.org/people/artist/sounds/98765/' }] });
      }
      if (String(url).includes('/sounds/98765/')) return json({ id: 98765, name: 'Impact boom', username: 'artist', license: 'Creative Commons 0', previews: { 'preview-hq-mp3': 'https://cdn.freesound.org/previews/98/98765_111-hq.mp3' } });
      if (String(url).includes('/sounds/111/')) return json({}, 401);
      return json({}, 404);
    };
    const list = await freesound.search({ query: 'impact', fetchFn });
    assert.equal(seen[0].auth, 'Token chave-de-teste-123');
    assert.ok(!seen.some((s) => s.url.includes('chave-de-teste')), 'a chave não vai na URL');
    assert.equal(freesound.validateLicense(list[0]).eligible, false, 'sem aprovação comercial');
    assert.equal(freesound.validateLicense(list[0], { use: 'personal' }).eligible, true);
    assert.equal(await freesound.getDownloadUrl('98765', { fetchFn }), 'https://cdn.freesound.org/previews/98/98765_111-hq.mp3');
    const err = await freesound.getMetadata('111', { fetchFn }).catch((e) => e);
    assert.equal(err.code, 'auth');
    assert.ok(!String(err.message).includes('chave-de-teste'), 'a chave não aparece no erro');
    process.env.FREESOUND_COMMERCIAL_APPROVED = '1';
    assert.equal(freesound.validateLicense(list[0]).eligible, true, 'com a aprovação, comercial liberado');
  } finally {
    delete process.env.FREESOUND_COMMERCIAL_APPROVED;
    if (saved) process.env.FREESOUND_API_KEY = saved; else delete process.env.FREESOUND_API_KEY;
  }
});

test('HTTP dos provedores: 429 com Retry-After longo vira erro "rate_limit" que a fila tenta mais tarde', async () => {
  let n = 0;
  const fetchFn = async () => { n += 1; return json({ detail: 'throttled' }, 429, { 'retry-after': '56305' }); };
  const err = await request('teste-429', 'https://api.example/x', { fetchFn, minIntervalMs: 0 }).catch((e) => e);
  assert.ok(err instanceof ProviderError);
  assert.equal(err.code, 'rate_limit');
  assert.equal(err.retryAfter, 56305);
  assert.equal(err.retryable, true);
  assert.equal(n, 1, 'espera longa: não fica tentando na hora');
  assert.equal(retryDelayMs(1, err), 600_000, 'a fila espera no máximo 10 min');
  // 503 curto: tenta de novo e passa
  let k = 0;
  const flaky = async () => { k += 1; return k < 2 ? json({}, 503, { 'retry-after': '0' }) : json({ ok: true }); };
  assert.deepEqual((await request('teste-503', 'https://api.example/y', { fetchFn: flaky, minIntervalMs: 0 })).json, { ok: true });
  assert.equal(isRetryable(new ProviderError('x', 'auth', 'no')), false);
  assert.equal(isRetryable(new Error('socket hang up')), true);
});

// ── 6. fila de jobs ─────────────────────────────────────────────────────────
const waitFor = async (fn, ms = 5000) => {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error('tempo esgotado');
    await new Promise((r) => setTimeout(r, 20));
  }
};

test('jobs: erro passageiro tenta de novo; definitivo para com a causa; caminhos de arquivo não vazam', async () => {
  const q = new SoundJobs({ retryDelay: () => 10 });
  let tries = 0;
  q.handle('compose', async () => { tries += 1; if (tries < 3) throw new ProviderError('openverse', 'rate_limit', 'limite'); return { clips: 4 }; });
  q.handle('render', async () => { throw new ProviderError('freesound', 'auth', 'chave recusada'); });
  const j1 = await q.enqueue({ ownerId: 'u1', projectId: 'projjobs1', kind: 'compose', input: { file: '/segredo/video.mp4', mode: 'commercial' } });
  assert.equal(j1.input.file, undefined, 'o navegador não vê caminhos do servidor');
  assert.equal(j1.input.mode, 'commercial');
  const done = await waitFor(async () => { const j = await q.get(j1.id, 'u1'); return j.status === 'done' ? j : null; });
  assert.equal(done.attempts, 3);
  assert.deepEqual(done.result, { clips: 4 });
  const j2 = await q.enqueue({ ownerId: 'u1', projectId: 'projjobs1', kind: 'render' });
  const bad = await waitFor(async () => { const j = await q.get(j2.id, 'u1'); return j.status === 'error' ? j : null; });
  assert.equal(bad.attempts, 1, 'erro de chave não repete');
  assert.match(bad.error, /chave recusada/);
  assert.equal(await q.get(j1.id, 'outra-conta'), null, 'outra conta não vê o job');
  await assert.rejects(q.enqueue({ ownerId: 'u1', projectId: 'projjobs1', kind: 'xpto' }), /inválido/);
  assert.deepEqual(Object.keys(publicJob({ id: 'x', input: { inputPath: '/a', filePath: '/b', ok: 1 } }).input), ['ok']);
  q.stop();
});

test('jobs: reiniciar o servidor retoma o que estava na fila/rodando; esgotado vira erro', async () => {
  await store.updateProject('u2', 'projrecover', (doc) => {
    doc.jobs.push({ id: 'j-fila', kind: 'analyze', status: 'queued', attempts: 0, maxAttempts: 3, input: {} });
    doc.jobs.push({ id: 'j-rodando', kind: 'analyze', status: 'running', attempts: 1, maxAttempts: 3, input: {} });
    doc.jobs.push({ id: 'j-esgotado', kind: 'analyze', status: 'running', attempts: 3, maxAttempts: 3, input: {} });
    doc.jobs.push({ id: 'j-pronto', kind: 'analyze', status: 'done', attempts: 1, maxAttempts: 3, input: {}, result: { ok: 1 } });
  });
  const q = new SoundJobs();
  const ran = [];
  q.handle('analyze', async (job) => { ran.push(job.id); return { ok: true }; });
  const n = await q.recover();
  assert.equal(n, 2);
  await waitFor(async () => ran.length === 2);
  assert.deepEqual(ran.sort(), ['j-fila', 'j-rodando']);
  await waitFor(async () => (await store.loadProject('u2', 'projrecover')).jobs.filter((j) => j.status === 'done').length === 3);
  const st = Object.fromEntries((await store.loadProject('u2', 'projrecover')).jobs.map((j) => [j.id, j.status]));
  assert.equal(st['j-esgotado'], 'error');
  assert.equal((await q.get('j-pronto', 'u2')).status, 'done', 'o índice conhece os jobs antigos');
  q.stop();
});

// ── 7. render: licença e grafo de mixagem ──────────────────────────────────
test('render: export comercial recusa som sem licença comercial; grafo com ducking só em música/ambiente', () => {
  const assets = { ok: { id: 'ok', provider: 'openverse', title: 'a', creator: 'b', license: { code: 'cc0' } }, nc: { id: 'nc', provider: 'openverse', title: 'a', creator: 'b', license: { code: 'by-nc' } } };
  const clips = [{ id: 'c1', assetId: 'ok' }, { id: 'c2', assetId: 'nc' }];
  const bad = checkLicenses(clips, assets, { use: 'commercial' });
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.problems.map((p) => p.assetId), ['nc']);
  assert.equal(checkLicenses(clips, assets, { use: 'personal' }).ok, true);
  assert.equal(checkLicenses([{ id: 'c3', assetId: 'sumiu' }], assets).ok, false, 'som que saiu da biblioteca não exporta');
  const g = mixGraph({
    clips: [
      { id: 'm', track: 'music', start: 0, offset: 0, duration: 10, gainDb: -6, fadeIn: 1, fadeOut: 2, duck: true, _in: 1 },
      { id: 'w', track: 'whoosh', start: 2.5, offset: 0, duration: 1, gainDb: -3, fadeIn: 0, fadeOut: 0, duck: false, _in: 2 },
    ],
    tracks: [{ key: 'voice', gainDb: 0 }, { key: 'music', gainDb: 0 }, { key: 'whoosh', gainDb: 0 }], duration: 10, hasVoice: true,
  });
  const txt = g.graph.join(';');
  assert.match(txt, /adelay=2500/);
  assert.equal((txt.match(/sidechaincompress/g) || []).length, 1, 'só a música abaixa');
  assert.deepEqual(g.stems.map((s) => s.key).sort(), ['music', 'voice', 'whoosh']);
});

// ── 8. autorização das rotas ────────────────────────────────────────────────
test('rotas: sem login 401; outra conta não vê projeto, análise, licença nem render', async () => {
  const { soundRouter } = await import('../src/routes/soundDesign.js');
  const app = express();
  app.use(express.json());
  app.use('/api', soundRouter);
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}/api`;
  const tA = signToken({ id: 'conta-a', email: 'a@x.test', name: 'A' });
  const tB = signToken({ id: 'conta-b', email: 'b@x.test', name: 'B' });
  await store.updateProject('conta-a', 'projeto-a1', (doc) => {
    doc.analyses = { an1: { id: 'an1', events: [] } };
    doc.timeline = { version: 1, tracks: [{ key: 'voice', gainDb: 0 }], clips: [], assets: {}, credits: [] };
    doc.renders = [{ id: 'r1', dir: 'x' }];
  });
  const assetA = await store.updateLibrary('conta-a', (lib) => store.upsertAsset(lib, { provider: 'openverse', providerId: 'x1', title: 't', creator: 'c', license: { code: 'cc0' } }).id);
  const get = (p, t) => fetch(`${base}${p}`, { headers: t ? { Authorization: `Bearer ${t}` } : {} });
  try {
    assert.equal((await get('/sound-design/projects/projeto-a1/timeline')).status, 401);
    assert.equal((await get('/sound-design/projects/projeto-a1/timeline', tA)).status, 200);
    assert.equal((await get('/sound-design/projects/projeto-a1/timeline', tB)).status, 404, 'B não vê a timeline de A');
    assert.equal((await get('/sound-design/analysis/an1?projectId=projeto-a1', tA)).status, 200);
    assert.equal((await get('/sound-design/analysis/an1?projectId=projeto-a1', tB)).status, 404);
    assert.equal((await get(`/sound-design/assets/${assetA}/license`, tA)).status, 200);
    assert.equal((await get(`/sound-design/assets/${assetA}/license`, tB)).status, 404);
    assert.equal((await get('/sound-design/renders/projeto-a1/r1/mix.wav', tB)).status, 404);
    assert.equal((await get('/sound-design/projects/..%2F..%2Fetc/timeline', tA)).status, 400, 'id de projeto com caminho é recusado');
    const pB = await fetch(`${base}/sound-design/projects/projeto-a1/timeline`, { method: 'PATCH', headers: { Authorization: `Bearer ${tB}`, 'content-type': 'application/json' }, body: JSON.stringify({ version: 1, ops: [] }) });
    assert.ok([403, 404].includes(pB.status), `B não edita a timeline de A (${pB.status})`);
    const lic = await (await get(`/sound-design/assets/${assetA}/license`, tA)).json();
    assert.equal(lic.commercial.eligible, true);
  } finally {
    srv.close();
    const { soundJobs } = await import('../src/sound/jobs.js');
    soundJobs.stop();
  }
});

test('armazenamento: dados de cada conta em pasta própria, ids seguros, gravação atômica', async () => {
  assert.equal(store.validProject('abc12345'), true);
  assert.equal(store.validProject('../x'), false);
  assert.equal(store.validProject('a/b'), false);
  await store.updateProject('conta-x', 'projx0001', (d) => { d.timeline = { version: 7 }; });
  assert.equal((await store.loadProject('conta-y', 'projx0001')).timeline, null, 'outra conta começa vazia');
  assert.equal((await store.loadProject('conta-x', 'projx0001')).timeline.version, 7);
  const files = store.allProjectFiles().map((f) => f.file);
  assert.ok(files.every((f) => path.resolve(f).startsWith(path.resolve(process.env.DATA_DIR))));
  assert.ok(!fs.readdirSync(path.dirname(files[0])).some((n) => n.endsWith('.tmp')), 'sem arquivo temporário sobrando');
});
