// Narração pelo VoiceStudio: o Riseframe conversa com a API local dele (porta 3900).
// Aqui um servidor falso imita /health, /profiles e /generate (multipart → WAV).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { voiceStudioStatus, listVoiceProfiles, generateVoice, cleanNarration, wavDuration, explainFailure } from '../src/pipeline/voiceStudio.js';

function wav(seconds = 1, sr = 24000) {
  const n = Math.round(seconds * sr);
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8);
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  return b;
}

async function fakeStudio(handler) {
  const seen = [];
  const srv = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    seen.push({ method: req.method, url: req.url, headers: req.headers, body });
    handler(req, res, body);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}`;
  return { url, seen, close: () => new Promise((r) => srv.close(r)) };
}

const okHandler = (req, res, body) => {
  if (req.url === '/health') return res.end(JSON.stringify({ status: 'ok', engine: 'omnivoice', device: 'cpu', version: '1.2.3' }));
  if (req.url === '/profiles') return res.end(JSON.stringify([{ id: 'ab12cd34', name: 'Narrador', language: 'pt-BR', kind: 'clone' }, { id: '../x', name: 'ruim' }]));
  if (req.url === '/generate' && req.method === 'POST') { res.setHeader('Content-Type', 'audio/wav'); return res.end(wav(2)); }
  res.statusCode = 404; res.end('{}');
};

test('texto da narração limpo e duração do WAV pelo cabeçalho', () => {
  assert.equal(cleanNarration('  Olá   mundo\r\n\n\n\nfim  '), 'Olá mundo\n\nfim');
  assert.equal(cleanNarration('x'.repeat(5000)).length, 3000);
  assert.equal(wavDuration(wav(2.5)), 2.5);
  assert.equal(wavDuration(Buffer.from('nada')), null);
});

test('situação, vozes e geração com voz salva (multipart, pt-BR, chave Bearer)', async () => {
  const s = await fakeStudio(okHandler);
  process.env.VOICESTUDIO_URL = s.url;
  process.env.VOICESTUDIO_KEY = 'segredo';
  try {
    const st = await voiceStudioStatus();
    assert.equal(st.ok, true);
    assert.equal(st.engine, 'omnivoice');
    const voices = await listVoiceProfiles();
    assert.deepEqual(voices.map((v) => v.id), ['ab12cd34'], 'id estranho descartado');
    const buf = await generateVoice({ text: 'Olá, tudo bem?', profileId: 'ab12cd34', speed: 1.1 });
    assert.equal(wavDuration(buf), 2);
    const g = s.seen.find((x) => x.url === '/generate');
    assert.equal(g.headers.authorization, 'Bearer segredo');
    assert.match(g.headers['content-type'], /^multipart\/form-data/);
    const form = g.body.toString('utf8');
    for (const [k, v] of [['text', 'Olá, tudo bem?'], ['language', 'pt-BR'], ['profile_id', 'ab12cd34'], ['speed', '1.1']]) {
      assert.match(form, new RegExp(`name="${k}"\\r\\n\\r\\n${v.replace(/[?.]/g, '\\$&')}\\r\\n`), k);
    }
    assert.ok(!/name="ref_audio"/.test(form));
  } finally {
    delete process.env.VOICESTUDIO_KEY;
    await s.close();
  }
});

test('clonar: manda o trecho de referência como ref_audio', async () => {
  const s = await fakeStudio(okHandler);
  process.env.VOICESTUDIO_URL = s.url;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vs-'));
  try {
    const ref = path.join(dir, 'ref.wav');
    await fs.writeFile(ref, wav(5));
    await generateVoice({ text: 'Teste de clonagem.', refFile: ref, refText: 'fala de referência' });
    const form = s.seen.find((x) => x.url === '/generate').body.toString('latin1');
    assert.match(form, /name="ref_audio"; filename="ref.wav"/);
    assert.match(form, /name="ref_text"/);
    assert.ok(!/name="profile_id"/.test(form));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await s.close();
  }
});

test('falhas com mensagem clara: fechado, chave, carregando, resposta que não é WAV', async () => {
  process.env.VOICESTUDIO_URL = 'http://127.0.0.1:1';
  const st = await voiceStudioStatus();
  assert.equal(st.ok, false);
  assert.match(st.error, /não está aberto/);
  await assert.rejects(generateVoice({ text: 'oi' }), /não está aberto/);
  await assert.rejects(generateVoice({ text: '   ' }), /Escreva o texto/);
  assert.match(explainFailure(null, { status: 401 }).message, /VOICESTUDIO_KEY/);
  assert.match(explainFailure(null, { status: 503 }).message, /carregando/);
  const s = await fakeStudio((req, res) => { res.end('{"oops":true}'); });
  process.env.VOICESTUDIO_URL = s.url;
  try {
    await assert.rejects(generateVoice({ text: 'oi' }), /não devolveu um áudio WAV/);
  } finally {
    await s.close();
    delete process.env.VOICESTUDIO_URL;
  }
});
