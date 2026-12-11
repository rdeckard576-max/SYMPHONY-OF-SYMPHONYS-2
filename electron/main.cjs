const { app, BrowserWindow, powerMonitor, session, shell } = require('electron');
const fs = require('fs');
const http = require('http');
const path = require('path');

const APP_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(APP_ROOT, 'dist');
const ICON_PATH = path.join(__dirname, 'icon.png');
const PREFERRED_PORT = 45909;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

let mainWindow = null;
let localServer = null;
let serverUrl = '';

function resolveFfmpegRoots() {
  const roots = [];
  if (process.resourcesPath) {
    const resFfmpeg = path.join(process.resourcesPath, 'ffmpeg');
    if (fs.existsSync(resFfmpeg)) roots.push(resFfmpeg);
  }
  const modFfmpeg = path.join(APP_ROOT, 'node_modules', '@ffmpeg', 'ffmpeg', 'dist', 'esm');
  const modCore = path.join(APP_ROOT, 'node_modules', '@ffmpeg', 'core', 'dist', 'esm');
  if (fs.existsSync(modFfmpeg)) roots.push(modFfmpeg);
  if (fs.existsSync(modCore)) roots.push(modCore);
  return roots;
}

function sendFile(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=86400',
  });
  fs.createReadStream(filePath).pipe(res);
}

function safeJoin(baseDir, relPath) {
  const normalized = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const resolved = path.join(baseDir, normalized);
  if (!resolved.startsWith(baseDir)) return null;
  return resolved;
}

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const ffmpegRoots = resolveFfmpegRoots();

    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      let pathname = decodeURIComponent(reqUrl.pathname || '/');

      if (pathname === '/api/health') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, offlineDesktop: true }));
        return;
      }

      if (pathname.startsWith('/ffmpeg/')) {
        const sub = pathname.slice('/ffmpeg/'.length);
        for (const rootDir of ffmpegRoots) {
          const candidate = safeJoin(rootDir, sub);
          if (candidate && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
            sendFile(res, candidate);
            return;
          }
        }
        res.writeHead(404);
        res.end('Not found');
        return;
      }

      if (pathname === '/' || pathname === '') pathname = '/index.html';
      const target = safeJoin(DIST_DIR, pathname.slice(1));
      if (target && fs.existsSync(target) && fs.statSync(target).isFile()) {
        sendFile(res, target);
        return;
      }

      const fallback = path.join(DIST_DIR, 'index.html');
      if (fs.existsSync(fallback)) {
        sendFile(res, fallback);
        return;
      }

      res.writeHead(404);
      res.end('Build output not found');
    });

    server.on('error', (err) => {
      if (err && err.code === 'EADDRINUSE') {
        server.listen(0, '127.0.0.1', () => {
          const addr = server.address();
          resolve({ server, url: `http://127.0.0.1:${addr.port}` });
        });
      } else {
        reject(err);
      }
    });

    server.listen(PREFERRED_PORT, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function emitPowerState(screenOn, idleMs) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('symphony-power-state', {
      screenOn,
      idleMs: typeof idleMs === 'number' ? idleMs : 0,
    });
  }
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 820,
    minHeight: 580,
    title: 'Fang of Justice',
    icon: fs.existsSync(ICON_PATH) ? ICON_PATH : undefined,
    backgroundColor: '#09090b',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url && /^https?:\/\//i.test(url) && !url.startsWith(serverUrl)) {
      shell.openExternal(url).catch(() => {});
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadURL(serverUrl).catch(() => {});
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.setAppUserModelId('com.symphonynine.player');

  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
      const allowed = ['media', 'fullscreen', 'notifications', 'clipboard-sanitized-write'];
      callback(allowed.includes(permission));
    });

    const started = await startStaticServer();
    localServer = started.server;
    serverUrl = started.url;

    createMainWindow();

    powerMonitor.on('lock-screen', () => emitPowerState(false, powerMonitor.getSystemIdleTime() * 1000));
    powerMonitor.on('suspend', () => emitPowerState(false, powerMonitor.getSystemIdleTime() * 1000));
    powerMonitor.on('unlock-screen', () => emitPowerState(true, 0));
    powerMonitor.on('resume', () => emitPowerState(true, 0));

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('will-quit', () => {
    if (localServer) {
      try {
        localServer.close();
      } catch {
        // Ignore server close errors
      }
      localServer = null;
    }
  });
}
