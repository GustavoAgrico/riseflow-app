import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pixabayCandidates, wikimediaCandidates, brollCandidates, resolveSource, extOf } from '../src/pipeline/broll.js';
import { cleanupLater } from '../testkit/tmp.js';

const json = (d) => ({ ok: true, json: async () => d });
async function withFetch(fn, body) {
  const real = globalThis.fetch;
  globalThis.fetch = fn;
  try { await body(); } finally { globalThis.fetch = real; }
}

test('Pixabay: vídeos (tamanho próximo do alvo) e fotos, com crédito', async () => {
  await withFetch(async (url) => {
    const u = String(url);
    if (u.includes('/api/videos/')) {
      return json({ hits: [{ id: 7, user: 'ana', videos: {
        tiny: { url: 'https://cdn/t.mp4', width: 640, height: 360, thumbnail: 'https://cdn/t.jpg' },
        medium: { url: 'https://cdn/m.mp4', width: 1920, height: 1080, thumbnail: 'https://cdn/m.jpg' },
      } }] });
    }
    if (u.includes('pixabay.com/api/?')) {
      assert.match(u, /orientation=vertical/);
      return json({ hits: [{ id: 9, user: 'bia', largeImageURL: 'https://cdn/big.jpg', webformatURL: 'https://cdn/web.jpg' }] });
    }
    return { ok: false };
  }, async () => {
    const c = await pixabayCandidates('coffee', { key: 'k', orientation: 'portrait', targetH: 1280 });
    assert.deepEqual(c.map((x) => [x.kind, x.link]), [['video', 'https://cdn/m.mp4'], ['image', 'https://cdn/big.jpg']]);
    assert.equal(c[0].thumb, 'https://cdn/m.jpg');
    assert.match(c[0].credit, /Pixabay · ana/);
    assert.deepEqual(await pixabayCandidates('x', {}), [], 'sem chave não busca');
  });
});

test('Wikimedia Commons: só licenças livres para uso comercial, sem imagens pequenas', async () => {
  await withFetch(async (url) => {
    assert.match(String(url), /commons\.wikimedia\.org/);
    const ii = (o) => [{ url: o.url, thumburl: `${o.url}.thumb.jpg`, mime: o.mime, width: o.w ?? 2000, extmetadata: { LicenseShortName: { value: o.lic }, Artist: { value: '<a>Fulano</a>' } } }];
    return json({ query: { pages: [
      { pageid: 1, index: 1, imageinfo: ii({ url: 'https://up/a.jpg', mime: 'image/jpeg', lic: 'CC BY-SA 4.0' }) },
      { pageid: 2, index: 2, imageinfo: ii({ url: 'https://up/b.jpg', mime: 'image/jpeg', lic: 'CC BY-NC 2.0' }) },
      { pageid: 3, index: 3, imageinfo: ii({ url: 'https://up/c.svg', mime: 'image/svg+xml', lic: 'CC0' }) },
      { pageid: 4, index: 4, imageinfo: ii({ url: 'https://up/d.jpg', mime: 'image/jpeg', lic: 'Public domain', w: 300 }) },
      { pageid: 5, index: 5, imageinfo: ii({ url: 'https://up/e.png', mime: 'image/png', lic: 'Public domain' }) },
    ] } });
  }, async () => {
    const c = await wikimediaCandidates('market', { kind: 'image', limit: 6 });
    // foto: a versão de 1600 px (a original pode ter dezenas de MB)
    assert.deepEqual(c.map((x) => x.link), ['https://up/a.jpg.thumb.jpg', 'https://up/e.png.thumb.jpg']);
    assert.match(c[0].credit, /CC BY-SA 4\.0 · Fulano · Wikimedia Commons/);
  });
});

test("'mix' junta Pixabay e Wikimedia aos demais; fonte indisponível cai para a mistura", async () => {
  await withFetch(async (url) => {
    const u = String(url);
    if (u.includes('/api/videos/')) return json({ hits: [{ id: 1, videos: { medium: { url: 'https://p/1.mp4', height: 1080, thumbnail: 't' } } }] });
    if (u.includes('pixabay.com/api/?')) return json({ hits: [] });
    if (u.includes('commons.wikimedia.org')) return json({ query: { pages: [{ pageid: 9, imageinfo: [{ url: 'https://w/9.jpg', mime: 'image/jpeg', width: 2000, extmetadata: { LicenseShortName: { value: 'CC0' } } }] }] } });
    return { ok: false, json: async () => ({}) };
  }, async () => {
    const c = await brollCandidates('trabalho', { source: 'mix', pixabayKey: 'k', google: {}, limit: 6 });
    const srcs = new Set(c.map((x) => x.source));
    assert.ok(srcs.has('pixabay') && srcs.has('wikimedia') && !srcs.has('openverse'), [...srcs].join(','));
    assert.equal(c[0].source, 'pixabay', 'vídeo primeiro');
  });
  assert.equal(resolveSource('pexels', {}), 'mix');
  assert.equal(resolveSource('pixabay', { pixabayKey: 'k' }), 'pixabay');
  assert.equal(resolveSource('wikimedia', {}), 'wikimedia');
  assert.equal(resolveSource('youtube', {}), 'youtube', 'cenas com licença livre (v1.152)');
  assert.equal(resolveSource('vimeo', {}), 'mix', 'fonte que não existe');
  assert.equal(resolveSource('nasa', {}), 'mix', 'NASA saiu');
  assert.equal(resolveSource('openverse', {}), 'mix', 'Openverse saiu');
  assert.equal(extOf('https://x/a.webm', false), 'webm');
  assert.equal(extOf('https://x/a.png?x=1', true), 'png');
  assert.equal(extOf('https://x/video', false), 'mp4');
});

test('Wikimedia Commons: vídeo original enorme (4K) fica de fora', async () => {
  await withFetch(async () => json({ query: { pages: [
    { pageid: 1, index: 1, imageinfo: [{ url: 'https://up/big.webm', mime: 'video/webm', size: 400e6, extmetadata: { LicenseShortName: { value: 'CC BY 4.0' } } }] },
    { pageid: 2, index: 2, imageinfo: [{ url: 'https://up/ok.webm', mime: 'video/webm', size: 20e6, extmetadata: { LicenseShortName: { value: 'CC BY 4.0' } } }] },
  ] } }), async () => {
    const c = await wikimediaCandidates('city', { kind: 'video', limit: 3 });
    assert.deepEqual(c.map((x) => x.link), ['https://up/ok.webm']);
  });
});

test('download de B-roll: recusa arquivo acima do teto e não deixa lixo', async () => {
  const { download } = await import('../src/pipeline/broll.js');
  const os = await import('node:os');
  const path = await import('node:path');
  const fs = await import('node:fs');
  const dest = cleanupLater(path.join(os.tmpdir(), `rf-dl-${Date.now()}.mp4`));
  await withFetch(async () => new Response(new Uint8Array(5000), { headers: { 'content-length': '5000' } }), async () => {
    await assert.rejects(download('https://x/v.mp4', dest, { maxBytes: 1000 }), /grande demais/);
    assert.equal(fs.existsSync(dest), false);
    await download('https://x/v.mp4', dest, { maxBytes: 10000 });
    assert.equal(fs.statSync(dest).size, 5000);
  });
  fs.rmSync(dest, { force: true });
});

test('app de PC sem chaves: a fonte escolhida vai para o site (que tem as chaves)', async () => {
  const { config } = await import('../src/config.js');
  const before = config.account.server;
  config.account.server = 'https://site.exemplo';
  try {
    assert.equal(resolveSource('pexels', {}), 'pexels');
    assert.equal(resolveSource('pixabay', {}), 'pixabay');
    assert.equal(resolveSource('google', {}), 'google');
    assert.equal(resolveSource('youtube', {}), 'youtube', 'cenas com licença livre (v1.152)');
    assert.equal(resolveSource('vimeo', {}), 'mix', 'fonte que não existe');
    // com a chave do Pexels aqui mas sem a do Google: "Google" continua SÓ Google (pelo site)
    assert.equal(resolveSource('google', { apiKey: 'k' }), 'google');
    assert.equal(resolveSource('pexels', { googleReady: true }), 'pexels');
  } finally {
    config.account.server = before;
  }
});

test('"Google" escolhido sem chave em lugar nenhum (sem site): cai na mistura', () => {
  assert.equal(resolveSource('google', { apiKey: 'k' }), 'mix');
  assert.equal(resolveSource('google', { googleReady: true }), 'google');
});

test('needsSite: só a fonte que falta aqui vai pela conta do site', async () => {
  const { needsSite } = await import('../src/pipeline/broll.js');
  assert.equal(needsSite('google', { apiKey: 'k', google: {} }), true);
  assert.equal(needsSite('google', { google: { serperKey: 's' } }), false);
  assert.equal(needsSite('pexels', { apiKey: 'k', google: {} }), false);
  assert.equal(needsSite('mix', { apiKey: 'k', google: {} }), false);
  assert.equal(needsSite('mix', { google: {} }), true);
  assert.equal(needsSite('wikimedia', { google: {} }), false);
});

test('Google escolhido: só resultados do Google (nada de Pexels/Wikimedia), inclusive para marca', async () => {
  const { brollCandidates, shorterQuery } = await import('../src/pipeline/broll.js');
  assert.equal(shorterQuery('carro elétrico na estrada'), 'carro elétrico');
  assert.equal(shorterQuery('carro'), '');
  const realFetch = globalThis.fetch;
  const hosts = [];
  globalThis.fetch = async (url) => {
    const u = String(url);
    hosts.push(new URL(u).host);
    if (u.includes('serper.dev')) {
      return new Response(JSON.stringify({ images: [{ imageUrl: 'https://img.exemplo/a.jpg', thumbnailUrl: 'https://img.exemplo/a_t.jpg', imageWidth: 1200, imageHeight: 1600 }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify({ videos: [{ id: 1, image: 'x', video_files: [{ link: 'https://pexels/v.mp4', width: 720, height: 1280, quality: 'hd', file_type: 'video/mp4' }] }], photos: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const google = { serperKey: 's' };
    const generic = await brollCandidates('carro elétrico', { source: 'google', apiKey: 'pexels-key', google, limit: 6 });
    assert.ok(generic.length > 0);
    assert.ok(generic.every((c) => c.source === 'google'));
    const brand = await brollCandidates('Nike logo', { source: 'google', apiKey: 'pexels-key', google, limit: 6, entity: 'brand' });
    assert.ok(brand.every((c) => c.source === 'google'));
    assert.ok(!hosts.some((h) => /pexels|wikimedia|pixabay/.test(h)), `buscou fora do Google: ${hosts.join(', ')}`);
  } finally {
    globalThis.fetch = realFetch;
  }
});
