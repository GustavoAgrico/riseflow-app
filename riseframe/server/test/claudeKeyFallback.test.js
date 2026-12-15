import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

// Chave do Claude recusada (401) no chaves.env do app de PC: em vez de travar com
// "401 invalid x-api-key", o app usa a IA da conta do site — também para OLHAR imagens
// (aprender o estilo das referências de motion).

function listen(handler) {
  return new Promise((resolve) => {
    const srv = http.createServer(handler);
    srv.listen(0, '127.0.0.1', () => resolve({ srv, url: `http://127.0.0.1:${srv.address().port}` }));
  });
}
const readBody = (req) => new Promise((r) => { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => r(b)); });

test('cleanKey tira espaços, aspas e invisíveis; isAuthError reconhece o 401', async () => {
  const { cleanKey, isAuthError } = await import('../src/pipeline/llm.js');
  assert.equal(cleanKey(' "sk-ant-abc​" \r\n'), 'sk-ant-abc');
  assert.equal(isAuthError({ status: 401 }), true);
  assert.equal(isAuthError(new Error('401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}')), true);
  assert.equal(isAuthError({ status: 529, message: 'overloaded' }), false);
});

test('remoteContent aceita texto + imagens e recusa o que não for', async () => {
  const { remoteContent } = await import('../src/routes/jobs.js');
  const img = { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' } };
  assert.deepEqual(remoteContent([{ type: 'text', text: 'oi' }, img]), [{ type: 'text', text: 'oi' }, img]);
  assert.equal(remoteContent([{ type: 'image', source: { type: 'url', url: 'http://x' } }]), null);
  assert.equal(remoteContent([{ type: 'image', source: { type: 'base64', media_type: 'image/svg+xml', data: 'QUJD' } }]), null);
  assert.equal(remoteContent(Array.from({ length: 30 }, () => img)), null);
  assert.equal(remoteContent([]), null);
});

test('chave recusada → a pergunta (com imagens) vai para a IA da conta; a chave não é usada de novo', async () => {
  let anthropicCalls = 0;
  const anthropic = await listen(async (req, res) => {
    anthropicCalls++;
    await readBody(req);
    res.writeHead(401, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }));
  });
  let remoteBody = null;
  const site = await listen(async (req, res) => {
    remoteBody = { url: req.url, auth: req.headers.authorization, ...JSON.parse(await readBody(req)) };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ text: '{"summary":"ok"}' }));
  });
  const prev = process.env.ANTHROPIC_BASE_URL;
  process.env.ANTHROPIC_BASE_URL = anthropic.url;
  try {
    const { askClaude, llmConfig, keyRejected } = await import('../src/pipeline/llm.js');
    const content = [{ type: 'text', text: 'quadro 1' }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' } }];
    const cfg = { anthropicKey: 'sk-ant-velha-de-teste', remoteServer: site.url, remoteToken: 'tok' };
    const text = await askClaude('sistema', content, cfg, { task: 'review', maxTokens: 16000 });
    assert.equal(text, '{"summary":"ok"}');
    assert.equal(remoteBody.url, '/api/remote/llm');
    assert.equal(remoteBody.auth, 'Bearer tok');
    assert.deepEqual(remoteBody.content, content, 'as imagens vão junto');
    assert.equal(keyRejected('sk-ant-velha-de-teste'), true);
    assert.equal(llmConfig({ anthropicKey: 'sk-ant-velha-de-teste' }).anthropicKey, '', 'a chave recusada sai da configuração');
    const before = anthropicCalls;
    await askClaude('sistema', 'de novo', cfg, { task: 'chat' });
    assert.equal(anthropicCalls, before, 'não tenta a chave recusada outra vez');
  } finally {
    if (prev === undefined) delete process.env.ANTHROPIC_BASE_URL; else process.env.ANTHROPIC_BASE_URL = prev;
    anthropic.srv.close();
    site.srv.close();
  }
});

test('chave recusada e sem conta: mensagem clara em português (não o JSON do 401)', async () => {
  const anthropic = await listen(async (req, res) => {
    await readBody(req);
    res.writeHead(401, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }));
  });
  const prev = process.env.ANTHROPIC_BASE_URL;
  process.env.ANTHROPIC_BASE_URL = anthropic.url;
  try {
    const { askClaude } = await import('../src/pipeline/llm.js');
    await assert.rejects(
      askClaude('s', 'u', { anthropicKey: 'sk-ant-outra-velha' }, { task: 'chat' }),
      (err) => /Configurar chaves/.test(err.message) && !/x-api-key/.test(err.message),
    );
  } finally {
    if (prev === undefined) delete process.env.ANTHROPIC_BASE_URL; else process.env.ANTHROPIC_BASE_URL = prev;
    anthropic.srv.close();
  }
});
