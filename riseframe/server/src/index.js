import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config, capabilities, APP_VERSION } from './config.js';
import { ensureDirs, startCleanupTimer, formatBytes } from './storage.js';
import { ensureDemoSample } from './demo.js';
import { jobsRouter } from './routes/jobs.js';
import { projectsRouter } from './routes/projects.js';
import { queue } from './queue.js';
import { optionsRouter } from './routes/options.js';
import { authRouter } from './routes/auth.js';
import { remoteAccount, accountProxy } from './account.js';
import { appCapabilities } from './appCaps.js';
import { settingsRouter } from './routes/settings.js';
import { billingRouter } from './routes/billing.js';
import { publicRouter } from './routes/public.js';
import { styleRouter } from './routes/style.js';
import { motionRouter } from './routes/motion.js';
import { soundRouter, startSoundDesign } from './routes/soundDesign.js';
import { startRenewTimer } from './auth/billing.js';
import { ffmpegPath, detectHwEncoder } from './pipeline/ffmpeg.js';
import { resolveYtDlp, ytdlpStatus } from './pipeline/youtube.js';
import { whisperLocalAvailable } from './pipeline/transcribe/providers.js';
import { checkTranscribeKey } from './pipeline/transcribe/index.js';
import { log } from './logger.js';
import { cloudStatus, flushCloud, restoreFromCloud } from './cloudSync.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Antes de tudo: traz contas/planos/configurações do Supabase (servidor sem disco
// permanente). Se o Supabase não responder, é melhor não subir do que subir vazio.
try {
  await restoreFromCloud();
} catch (err) {
  log.error(`${err.message} — encerrando para tentar de novo`);
  process.exit(1);
}
await ensureDirs();
await queue.restore(); // reabre na timeline vídeos processados antes deste restart
startCleanupTimer();
// Sound Design: retoma os jobs (análise/composição/render) que ficaram no meio
startSoundDesign();
startRenewTimer(); // renovação automática dos planos com assinatura
ensureDemoSample().catch(() => {}); // gera o vídeo de exemplo em segundo plano
resolveYtDlp().catch(() => {}); // vídeo pelo link do YouTube: confere o yt-dlp em segundo plano

// Autoteste do whisper-local: roda em SEGUNDO PLANO (não bloqueia o app.listen).
// Importar faster-whisper leva alguns segundos (mais ainda no Windows); se isto
// travasse a subida do servidor, o frontend pediria /api/options antes da porta
// abrir e mostraria "falha ao carregar opções". Reflete no /api/health quando ficar pronto.
function probeWhisper() {
  if (config.transcribe.provider !== 'whisper-local') return;
  whisperLocalAvailable()
    .then((ok) => {
      config.transcribe.whisperReady = ok;
      if (ok) log.ok('whisper-local disponível (o modelo é baixado no 1º job, se ainda não estiver em cache)');
      else log.warn('whisper-local indisponível (falta faster-whisper) — jobs cairão para o modo mock');
    })
    .catch(() => {
      config.transcribe.whisperReady = false;
    });
}

const app = express();
// Atrás do proxy do Render/Caddy: req.ip = IP real do cliente (limite de cadastros por IP).
app.set('trust proxy', 1);
// CORS: '*' vira `origin: true` (reflete qualquer origem); senão, a lista explícita.
const corsOrigin = config.corsOrigin.includes('*') ? true : config.corsOrigin;
app.use(cors({ origin: corsOrigin }));
// Projetos do editor: corpo JSON maior (transcrição longa) — antes do limite geral.
app.use('/api', (req, res, next) => (req.method === 'PUT' && req.path.startsWith('/projects/') ? projectsRouter(req, res, next) : next()));
// 25 MB: a edição de um vídeo longo (YouTube de 1 h+) manda a transcrição inteira com os
// cortes — com 1 MB os vídeos maiores davam erro ao gerar/remontar.
app.use(express.json({ limit: '25mb' }));

app.get('/api/health', async (_req, res) => {
  res.json({
    ok: true,
    service: 'riseframe',
    version: APP_VERSION,
    // app de PC: o Electron encerra um servidor antigo que ficou preso na porta
    ...(process.env.ELECTRON_RUN_AS_NODE === '1' ? { pid: process.pid } : {}),
    ffmpeg: Boolean(ffmpegPath),
    capabilities: await appCapabilities(),
    // link do YouTube: { ready, how (como chama o yt-dlp), error }
    youtube: ytdlpStatus(),
    cloud: cloudStatus().enabled ? (cloudStatus().ok ? 'ok' : 'erro') : 'off',
    // App de PC/Mac: a conta (login/planos) é a do site.
    account: remoteAccount() ? { remote: true, server: config.account.server } : { remote: false },
    time: new Date().toISOString(),
  });
});

// Auth opcional por token (defina API_TOKEN). Quando definido, todas as rotas /api
// (exceto /health) exigem `Authorization: Bearer <token>`. Sem API_TOKEN, a API fica
// aberta (modo dev / atrás de um gateway). NÃO substitui auth por usuário: veja as
// notas de segurança no README — um deploy multiusuário real precisa de login/tenant.
if (config.apiToken) {
  app.use('/api', (req, res, next) => {
    if (req.path === '/health' || req.path === '/billing/webhook' || req.path === '/billing/pix/email-action') return next();
    const hdr = req.get('authorization') || '';
    const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : '';
    if (token && token === config.apiToken) return next();
    return res.status(401).json({ error: 'não autorizado' });
  });
}

// Vídeo de exemplo (modo demo) — o frontend baixa e usa como arquivo.
app.get('/api/sample', async (_req, res) => {
  const p = await ensureDemoSample();
  if (!p) return res.status(503).json({ error: 'exemplo indisponível' });
  res.type('video/mp4').set('Content-Disposition', 'inline; filename="riseframe-exemplo.mp4"').sendFile(p);
});

// Fontes das legendas (para a prévia no navegador via @font-face). Público e cacheável.
app.use('/api/fonts', express.static(path.join(__dirname, '..', 'assets', 'fonts'), { maxAge: '7d', immutable: true }));
// objetos 3D e rabiscos das cenas de motion (prévia do editor)
app.use('/api/elements', express.static(path.join(__dirname, '..', 'assets', 'elements'), { maxAge: '7d', immutable: true }));

// App de PC/Mac com conta central: login, cadastro e planos são os da conta do site.
if (remoteAccount()) app.use('/api', accountProxy());
app.use('/api', authRouter);
app.use('/api', settingsRouter);
app.use('/api', billingRouter);
app.use('/api', publicRouter);
app.use('/api', optionsRouter);
app.use('/api', jobsRouter);
app.use('/api', styleRouter);
app.use('/api', motionRouter);
app.use('/api', soundRouter);
app.use('/api', projectsRouter);

// Em produção, serve o build do frontend (mesma origem).
const distDir = path.resolve(__dirname, '..', '..', 'web', 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

// Erros (inclui limites do multer)
app.use((err, _req, res, _next) => {
  if (err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: `arquivo maior que o limite (${formatBytes(config.maxUploadBytes)})` });
  }
  log.error(`erro: ${err?.message || err}`);
  res.status(400).json({ error: err?.message || 'erro interno' });
});

const server = app.listen(config.port, () => {
  log.ok(`==== Riseframe ${APP_VERSION} rodando em http://localhost:${config.port} ====`);
  log.info(`transcrição: ${config.transcribe.provider} · B-roll: ${config.broll.pexelsKey ? 'Pexels' : 'off'}`);
  log.info(`CORS: ${config.corsOrigin.join(', ')}`);
  probeWhisper(); // teste do Whisper em segundo plano, sem atrasar a abertura da porta
  checkTranscribeKey().catch(() => {}); // a chave da Deepgram funciona? (avisa o admin se não)
  // App de PC/Mac: usa a placa de vídeo nas etapas intermediárias, se houver (em segundo plano)
  if (process.env.RISEFRAME_DESKTOP === '1' || process.env.FFMPEG_HWENC) detectHwEncoder().catch(() => {});
});
// App de PC: o Electron abre o servidor com um canal 'ipc'. Se o app fechar de repente
// (instalador da atualização, Gerenciador de Tarefas), o canal cai e o servidor encerra
// junto — senão ficava preso na porta e o app novo abria em outro endereço.
if (typeof process.send === 'function') process.on('disconnect', () => process.exit(0));
// Vídeos grandes (até dezenas de GB) levam bem mais que os 5 min padrão do Node para
// subir: sem isto a conexão cai no meio do upload.
server.requestTimeout = 0;
server.timeout = 0;

// Ao desligar (deploy/reinício), sobe para a nuvem o que ainda estiver pendente.
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.once(sig, async () => {
    await flushCloud();
    process.exit(0);
  });
}
