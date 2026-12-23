import { app, BrowserWindow, Menu, ipcMain, dialog, shell } from 'electron';
import { spawn } from 'child_process';
import path from 'path';
import net from 'net';
import http from 'http';
import { fileURLToPath } from 'url';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, createWriteStream } from 'fs';

// Riseframe Desktop: sobe o servidor do Riseframe (o mesmo do site) em segundo plano e
// abre a janela apontando para ele. Não precisa de Node.js instalado: o servidor roda
// com o próprio Node embutido no Electron (ELECTRON_RUN_AS_NODE).

const isDev = !app.isPackaged;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const userDataPath = app.getPath('userData');
// Dados (vídeos, contas) ficam fora da pasta do programa: sobrevivem a reinstalações.
const dataDir = path.join(userDataPath, 'riseframe-data');
const logsDir = path.join(userDataPath, 'logs');
const logFile = path.join(logsDir, 'server.log');
// Chaves de API do usuário (Deepgram, Pexels, Anthropic...). Menu → Configurar chaves.
const keysFile = path.join(userDataPath, 'chaves.env');

// Referências de motion: vídeos/imagens de motions de que a pessoa gosta (o Claude aprende o
// estilo). A pasta já nasce com o app, com um LEIA-ME, para a pessoa achar sem procurar.
const motionRefsDir = path.join(dataDir, 'referencias-motion');

for (const dir of [dataDir, logsDir, motionRefsDir]) mkdirSync(dir, { recursive: true });
try {
  const readme = path.join(motionRefsDir, 'LEIA-ME.txt');
  if (!existsSync(readme)) {
    writeFileSync(readme, [
      'PASTA DE REFERÊNCIAS DE MOTION DO RISEFRAME',
      '',
      'Coloque aqui vídeos (.mp4 .mov .webm .mkv .m4v) e imagens (.png .jpg .webp .gif)',
      'de motions de que você gosta: prints, Reels baixados, trabalhos de referência.',
      '3 a 10 referências do mesmo estilo já bastam; vídeos curtos (5 a 30 s) funcionam melhor.',
      '',
      'Depois, no editor: Motion tipográfico → "✨ Premium com IA (Claude)" →',
      'painel "Referências de motion" → Atualizar → Aprender o estilo.',
      '(precisa da chave do Claude: menu Arquivo → Configurar chaves)',
      '',
    ].join('\r\n'));
  }
} catch { /* sem LEIA-ME não tem problema */ }

const KEYS_TEMPLATE = `# Chaves do Riseframe (este arquivo fica só no seu computador).
# Preencha depois do "=" e salve. Depois feche e abra o Riseframe de novo.

# Transcrição (legendas) e correção da fala: SEM chave nenhuma o app usa a sua conta
# (internet) — não precisa preencher nada. As chaves abaixo são opcionais.
# Com a chave da Deepgram a transcrição roda direto daqui.
DEEPGRAM_API_KEY=

# Alternativa mais barata (tem plano grátis): chave da Groq em console.groq.com → API Keys.
GROQ_API_KEY=

# B-roll automático (vídeos do Pexels)
PEXELS_API_KEY=

# Mais vídeos e fotos livres no B-roll (Pixabay, chave grátis em pixabay.com/api/docs)
PIXABAY_API_KEY=

# IA: análise do vídeo, escolha de B-roll e correção de fala (Claude)
ANTHROPIC_API_KEY=

# Criar imagens com o Gemini no B-roll (aistudio.google.com/apikey; também dá para colar no editor)
GEMINI_API_KEY=

# Imagens do Google no B-roll (opcional)
GOOGLE_CSE_KEY=
GOOGLE_CSE_ID=
`;

// Versões novas são publicadas pelo GitHub Actions em Releases (tag riseframe-vX.Y.Z).
const RELEASES_API = 'https://api.github.com/repos/GustavoAgrico/riseflow-app/releases?per_page=30';
const RELEASES_PAGE = 'https://github.com/GustavoAgrico/riseflow-app/releases';

let mainWindow = null;
let serverProcess = null;
let serverPort = 0;

/** Lê um arquivo KEY=valor (ignora comentários e linhas vazias). */
function readEnvFile(file) {
  const out = {};
  if (!existsSync(file)) return out;
  for (const raw of readFileSync(file, 'utf-8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    val = val.replace(/\s+#.*$/, '').replace(/^["']|["']$/g, '');
    if (val) out[key] = val;
  }
  return out;
}

function ensureKeysFile() {
  if (!existsSync(keysFile)) writeFileSync(keysFile, KEYS_TEMPLATE, 'utf-8');
}

// Porta fixa: o login fica salvo por endereço, então mudar de porta a cada abertura
// deslogaria o usuário. Só cai para uma porta livre se esta estiver ocupada.
const PREFERRED_PORT = 47321;

function listenOn(port) {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(port, '127.0.0.1', () => {
      const { port: got } = srv.address();
      srv.close(() => resolve(got));
    });
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** /api/health de quem está na porta (ou null se não for um servidor do Riseframe). */
function healthAt(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/health', timeout: 2500 }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { body += c; });
      res.on('end', () => {
        try {
          const d = JSON.parse(body);
          resolve(d?.service === 'riseframe' ? d : null);
        } catch {
          resolve(null);
        }
      });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}

/** PID de quem escuta na porta (Windows). */
function windowsPidOn(port) {
  return new Promise((resolve) => {
    const ps = spawn('powershell', ['-NoProfile', '-Command', `(Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess`], { windowsHide: true });
    let out = '';
    ps.stdout.on('data', (c) => { out += c; });
    ps.on('error', () => resolve(0));
    ps.on('close', () => resolve(Number.parseInt(out.trim(), 10) || 0));
  });
}

/**
 * A porta de sempre está ocupada por um servidor do Riseframe que ficou para trás (ex.:
 * o instalador fechou o app e o servidor antigo continuou rodando). Encerra ele para o app
 * abrir no MESMO endereço — senão login, Brand Kit e modelos pareciam ter sumido.
 */
async function reclaimPort(port) {
  const h = await healthAt(port);
  if (!h) return false;
  const pid = Number(h.pid) || (process.platform === 'win32' ? await windowsPidOn(port) : 0);
  if (!pid || pid === process.pid) return false;
  try {
    process.kill(pid);
  } catch {
    return false;
  }
  for (let i = 0; i < 25; i++) {
    await sleep(200);
    try {
      return (await listenOn(port)) === port;
    } catch {
      /* ainda fechando */
    }
  }
  return false;
}

async function freePort() {
  try {
    return await listenOn(PREFERRED_PORT);
  } catch {
    if (await reclaimPort(PREFERRED_PORT).catch(() => false)) return PREFERRED_PORT;
    return listenOn(0);
  }
}

/** Espera o servidor responder em /api/health (ou falha se ele cair antes). */
function waitForServer(port, timeoutMs = 90_000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (!serverProcess || serverProcess.exitCode !== null) {
        reject(new Error('o servidor fechou logo ao iniciar'));
        return;
      }
      const req = http.get({ host: '127.0.0.1', port, path: '/api/health', timeout: 2000 }, (res) => {
        res.resume();
        if (res.statusCode === 200) resolve();
        else retry();
      });
      req.on('error', retry);
      req.on('timeout', () => { req.destroy(); retry(); });
    };
    const retry = () => {
      if (Date.now() - started > timeoutMs) reject(new Error('o servidor demorou demais para responder'));
      else setTimeout(tick, 400);
    };
    tick();
  });
}

/** Servidor da conta (site). RISEFRAME_ACCOUNT_SERVER=off: só para desenvolvimento. */
function accountServer() {
  const v = String(process.env.RISEFRAME_ACCOUNT_SERVER || '').trim();
  if (v.toLowerCase() === 'off') return '';
  return (v || 'https://www.riseframe.com.br').replace(/\/+$/, '');
}

async function startServer() {
  const serverPath = path.join(projectRoot, 'server', 'src', 'index.js');
  if (!existsSync(serverPath)) throw new Error(`arquivo do servidor não encontrado: ${serverPath}`);

  serverPort = await freePort();
  const keys = readEnvFile(keysFile);
  const origin = `http://127.0.0.1:${serverPort}`;
  const env = {
    ...process.env,
    ...keys,
    ELECTRON_RUN_AS_NODE: '1', // roda o Electron como Node puro (sem instalar Node.js)
    NODE_ENV: 'production',
    PORT: String(serverPort),
    CORS_ORIGIN: `${origin},http://localhost:${serverPort}`,
    APP_URL: origin,
    DATA_DIR: dataDir,
    // Conta central: login, planos e créditos são os da conta do site (uma assinatura vale
    // no site, no PC e no Mac); o vídeo é processado aqui no computador. Fica DEPOIS das
    // chaves do chaves.env de propósito (não dá para desligar por lá).
    ACCOUNT_SERVER: accountServer(),
    BILLING_MODE: 'off', // a cobrança é feita na conta do site, não aqui
    CLOUD_SYNC: 'off', // dados do app local NUNCA vão para a nuvem do site
    // App de PC: as mídias do projeto podem apontar para o arquivo original no computador
    // (como no CapCut) — se ele for apagado/movido, a mídia fica offline e pede para localizar.
    RISEFRAME_DESKTOP: '1',
    TRANSCRIBE_PROVIDER: keys.TRANSCRIBE_PROVIDER || (keys.DEEPGRAM_API_KEY ? 'deepgram' : keys.GROQ_API_KEY ? 'groq' : 'whisper-local'),
  };

  const log = createWriteStream(logFile, { flags: 'w' });
  log.write(`Riseframe ${app.getVersion()} · ${new Date().toISOString()}\nservidor: ${serverPath}\nporta: ${serverPort}\ndados: ${dataDir}\n\n`);

  serverProcess = spawn(process.execPath, [serverPath], {
    cwd: path.join(projectRoot, 'server'),
    env,
    windowsHide: true,
    // canal 'ipc': se o app fechar de repente, o servidor percebe e encerra junto
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  serverProcess.stdout.pipe(log, { end: false });
  serverProcess.stderr.pipe(log, { end: false });
  if (isDev) {
    serverProcess.stdout.pipe(process.stdout);
    serverProcess.stderr.pipe(process.stderr);
  }
  serverProcess.on('exit', (code) => log.write(`\n[servidor encerrado · código ${code}]\n`));

  await waitForServer(serverPort);
}

function lastLogLines(n = 12) {
  try {
    return readFileSync(logFile, 'utf-8').trim().split(/\r?\n/).slice(-n).join('\n');
  } catch {
    return '';
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1000,
    minHeight: 700,
    backgroundColor: '#0b0b10',
    icon: path.join(projectRoot, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });
  // Links externos (pagamento, ajuda) abrem no navegador, não dentro do app.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  // Em desenvolvimento (npm run dev:all) o Vite serve o site em :5174 com o servidor em :4000.
  hookExportDownloads(mainWindow);
  mainWindow.loadURL(isDev && !serverProcess ? 'http://localhost:5174' : `http://127.0.0.1:${serverPort}`);
  mainWindow.on('closed', () => { mainWindow = null; });
}

/** "0.63.0" > "0.62.1"? */
function isNewer(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  }
  return false;
}

/** Procura uma versão mais nova em Releases e oferece o download. */
async function checkForUpdate({ manual = false } = {}) {
  try {
    const res = await fetch(RELEASES_API, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Riseframe-Desktop' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`GitHub ${res.status}`);
    const latest = (await res.json()).find((r) => !r.draft && !r.prerelease && /^riseframe-v\d/.test(r.tag_name));
    const version = latest?.tag_name.replace(/^riseframe-v/, '');
    if (!latest || !isNewer(version, app.getVersion())) {
      if (manual) dialog.showMessageBox(mainWindow, { type: 'info', message: `Você já está na versão mais recente (${app.getVersion()}).` });
      return;
    }
    const pattern = process.platform === 'win32' ? /Setup.*\.exe$/i : process.platform === 'darwin' ? /\.dmg$/i : /\.AppImage$/i;
    const asset = (latest.assets || []).find((a) => pattern.test(a.name));
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'info',
      buttons: ['Baixar agora', 'Depois'],
      defaultId: 0,
      cancelId: 1,
      message: `Nova versão do Riseframe: ${version}`,
      detail: `Você está usando a ${app.getVersion()}. Baixe o instalador novo e instale por cima — suas chaves e vídeos continuam.`,
    });
    if (response === 0) shell.openExternal(asset?.browser_download_url || latest.html_url || RELEASES_PAGE);
  } catch (error) {
    if (manual) {
      dialog.showMessageBox(mainWindow, {
        type: 'warning',
        message: 'Não consegui verificar atualizações agora.',
        detail: `${error.message}\n\nVocê pode baixar a versão mais nova em:\n${RELEASES_PAGE}`,
      });
    }
  }
}

function stopServer() {
  if (serverProcess && serverProcess.exitCode === null) serverProcess.kill();
  serverProcess = null;
}

// Uma cópia só do app: abrir de novo só traz a janela que já está aberta. Duas cópias = dois
// servidores na mesma pasta de dados (a fila era processada em dobro, avisos repetidos e
// erro de porta no registro).
const gotLock = isDev || app.requestSingleInstanceLock();
if (!gotLock) app.quit();
app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
});

app.on('ready', async () => {
  if (!gotLock) return;
  ensureKeysFile();
  buildMenu();
  // Em dev, o `npm run dev:all` já sobe o servidor; só abrimos a janela.
  if (isDev && process.env.RISEFRAME_SPAWN_SERVER !== '1') {
    createWindow();
    return;
  }
  try {
    await startServer();
    createWindow();
    setTimeout(() => checkForUpdate(), 5000);
  } catch (error) {
    stopServer();
    const tail = lastLogLines();
    dialog.showErrorBox(
      'Não foi possível iniciar o Riseframe',
      `Erro: ${error.message}\n\n${tail ? `Últimas linhas do registro:\n${tail}\n\n` : ''}` +
        `Registro completo: ${logFile}\nMande um print desta mensagem para o suporte.`,
    );
    app.quit();
  }
});

app.on('window-all-closed', () => {
  stopServer();
  if (process.platform !== 'darwin') app.quit();
});
app.on('before-quit', stopServer);

app.on('activate', () => {
  if (mainWindow === null && serverPort) createWindow();
});

// Abas do editor (Projeto, Enquadramento, Texto…): o editor manda quais existem e quais
// estão ocultas; o menu Ver › Abas do editor mostra/oculta cada uma (como Janela no Premiere).
let editorTabs = { all: [], hidden: [], format: 'original' };
const OUTPUT_FORMATS = [['original', 'Original (como foi gravado)'], ['9:16', '9:16 — Reels, Shorts, TikTok'], ['1:1', '1:1 — Feed quadrado'], ['16:9', '16:9 — YouTube']];
/** Menu Exportar: abre a janela de exportação do editor e escolhe o formato de saída. */
function exportMenu() {
  const on = editorTabs.all.length > 0;
  const send = (cmd) => mainWindow?.webContents.send('editor-command', cmd);
  return [
    { label: 'Exportar vídeo…', accelerator: 'CmdOrCtrl+M', enabled: on, click: () => send('export') },
    { type: 'separator' },
    { label: 'Formato de saída', enabled: false },
    ...OUTPUT_FORMATS.map(([id, label]) => ({ label, type: 'radio', enabled: on, checked: editorTabs.format === id, click: () => send(`format:${id}`) })),
  ];
}
// Menu Atalhos (barra de cima do app): só mostra/oculta o painel de atalhos do editor.
function shortcutsMenu() {
  return [
    { label: 'Mostrar / ocultar o painel de atalhos', accelerator: 'F1', enabled: editorTabs.all.length > 0, click: () => mainWindow?.webContents.send('editor-command', 'shortcuts') },
  ];
}
function editorTabsMenu() {
  if (!editorTabs.all.length) return [{ label: 'Abra um vídeo no editor para escolher as abas', enabled: false }];
  return [
    ...editorTabs.all.map((t) => ({
      label: t.label, type: 'checkbox', checked: !editorTabs.hidden.includes(t.id),
      click: () => mainWindow?.webContents.send('editor-tab-toggle', t.id),
    })),
    { type: 'separator' },
    { label: 'Mostrar todas as abas', enabled: editorTabs.hidden.length > 0, click: () => mainWindow?.webContents.send('editor-tab-toggle', '*all') },
  ];
}
ipcMain.on('editor-tabs-state', (_e, state) => {
  const all = Array.isArray(state?.all) ? state.all.filter((t) => t && typeof t.id === 'string' && typeof t.label === 'string').slice(0, 40) : [];
  const hidden = Array.isArray(state?.hidden) ? state.hidden.filter((id) => typeof id === 'string') : [];
  const format = typeof state?.format === 'string' ? state.format.slice(0, 12) : 'original';
  editorTabs = { all: all.map(({ id, label }) => ({ id, label: label.slice(0, 60) })), hidden, format };
  buildMenu();
});

function buildMenu() {
  const template = [
    {
      label: 'Arquivo',
      submenu: [
        {
          label: 'Configurar chaves (Deepgram, Pexels, IA)…',
          click: async () => {
            ensureKeysFile();
            await shell.openPath(keysFile);
            dialog.showMessageBox({
              type: 'info',
              message: 'Preencha as chaves no arquivo que abriu, salve e depois feche e abra o Riseframe de novo.',
            });
          },
        },
        { label: 'Abrir pasta dos vídeos e dados', click: () => shell.openPath(dataDir) },
        { label: 'Abrir pasta de referências de motion', click: () => { mkdirSync(motionRefsDir, { recursive: true }); shell.openPath(motionRefsDir); } },
        { label: 'Abrir registro do servidor (log)', click: () => shell.openPath(logFile) },
        { type: 'separator' },
        { label: 'Sair', accelerator: 'CmdOrCtrl+Q', click: () => app.quit() },
      ],
    },
    {
      label: 'Editar',
      submenu: [
        { role: 'undo' }, { role: 'redo' }, { type: 'separator' },
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
      ],
    },
    {
      label: 'Ver',
      submenu: [
        { label: 'Abas do editor', submenu: editorTabsMenu() },
        { type: 'separator' },
        { role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' }, { type: 'separator' },
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { label: 'Exportar', submenu: exportMenu() },
    { label: 'Atalhos', submenu: shortcutsMenu() },
    {
      label: 'Ajuda',
      submenu: [
        { label: 'Verificar atualizações…', click: () => checkForUpdate({ manual: true }) },
        { label: 'Baixar versões (página do GitHub)', click: () => shell.openExternal(RELEASES_PAGE) },
        { type: 'separator' },
        { label: `Versão ${app.getVersion()}`, enabled: false },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// Exportar direto para a pasta escolhida (como no Premiere): o caminho vem SÓ da janela
// "Salvar como" do sistema (o editor não escolhe caminhos sozinho).
let lastExportDir = null;
const approvedSaves = new Set();
const pendingSaves = new Map(); // url → { path, resolve }
ipcMain.handle('choose-save-path', async (_e, opts) => {
  const ext = opts?.ext === 'mp3' ? 'mp3' : 'mp4';
  const name = path.basename(String(opts?.defaultName || `video.${ext}`)).replace(/[\\/:*?"<>|]+/g, ' ');
  const r = await dialog.showSaveDialog(mainWindow, {
    title: 'Exportar — onde salvar',
    buttonLabel: 'Exportar',
    defaultPath: path.join(lastExportDir || app.getPath('videos'), name),
    filters: [ext === 'mp3' ? { name: 'Áudio MP3', extensions: ['mp3'] } : { name: 'Vídeo MP4', extensions: ['mp4'] }],
  });
  if (r.canceled || !r.filePath) return null;
  lastExportDir = path.dirname(r.filePath);
  approvedSaves.add(r.filePath);
  return r.filePath;
});
ipcMain.handle('save-download', (_e, opts) => new Promise((resolve) => {
  const url = String(opts?.url || '');
  const filePath = String(opts?.path || '');
  if (!approvedSaves.has(filePath) || !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/api\/jobs\//.test(url) || !mainWindow) return resolve('refused');
  pendingSaves.set(url, { path: filePath, resolve });
  mainWindow.webContents.downloadURL(url);
}));
ipcMain.handle('show-in-folder', (_e, p) => { if (approvedSaves.has(String(p))) shell.showItemInFolder(String(p)); });
let exportHooked = false;
function hookExportDownloads(win) {
  if (exportHooked) return;
  exportHooked = true;
  win.webContents.session.on('will-download', (_e, item) => {
    const url = item.getURLChain?.()[0] || item.getURL();
    const job = pendingSaves.get(url);
    if (!job) return; // outros downloads seguem o normal
    pendingSaves.delete(url);
    item.setSavePath(job.path);
    item.once('done', (_ev, state) => job.resolve(state));
  });
}

ipcMain.handle('get-data-dir', () => dataDir);
// Pasta de referências de motion: a pessoa solta ali vídeos/imagens de motions de que gosta
// (o Claude aprende o estilo). Abre no Explorer/Finder; cria se ainda não existir.
ipcMain.handle('open-motion-refs', async () => {
  const dir = motionRefsDir;
  mkdirSync(dir, { recursive: true });
  const err = await shell.openPath(dir);
  return err ? { ok: false, error: err, dir } : { ok: true, dir };
});
ipcMain.handle('get-version', () => app.getVersion());
// Cópia das preferências do navegador interno (Brand Kit, modelos do assistente, login…):
// o navegador guarda por endereço; com esta cópia elas voltam mesmo se a porta mudar.
const storageFile = path.join(userDataPath, 'navegador.json');
ipcMain.on('storage-load', (e) => {
  try {
    e.returnValue = JSON.parse(readFileSync(storageFile, 'utf8'));
  } catch {
    e.returnValue = null;
  }
});
ipcMain.on('storage-save', (_e, json) => {
  try {
    if (typeof json !== 'string' || json.length > 16 * 1024 * 1024) return;
    JSON.parse(json);
    writeFileSync(`${storageFile}.tmp`, json);
    renameSync(`${storageFile}.tmp`, storageFile);
  } catch {
    /* tenta na próxima */
  }
});
