/**
 * MetalForge de escritorio: una ventana de Electron con el juego compilado (`npm run build` -> dist, copiado a desktop/web).
 *
 * El juego se sirve desde un servidor HTTP propio en 127.0.0.1 con un puerto FIJO: el origen tiene que ser siempre el mismo
 * para que IndexedDB (perfil y progreso) sobreviva entre aperturas, y un origen http://127.0.0.1 es «seguro» para el navegador,
 * así que el micrófono, el AudioWorklet y los Web Workers funcionan igual que en `npm run dev`. Solo se permite una instancia.
 */
const { app, BrowserWindow, session, systemPreferences, shell } = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = 47615;
const ROOT = path.join(__dirname, 'web');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
  '.sf2': 'application/octet-stream',
  '.wasm': 'application/wasm',
  '.ico': 'image/x-icon',
};

function startServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      let p;
      try {
        p = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      } catch {
        res.writeHead(400).end();
        return;
      }
      if (p.endsWith('/')) p += 'index.html';
      const file = path.normalize(path.join(ROOT, p));
      if (!file.startsWith(ROOT + path.sep)) {
        res.writeHead(403).end();
        return;
      }
      fs.readFile(file, (err, data) => {
        if (err) {
          res.writeHead(404).end();
          return;
        }
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
        res.end(data);
      });
    });
    server.once('error', reject);
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });
}

async function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 760,
    minWidth: 640,
    minHeight: 400,
    backgroundColor: '#05070f',
    title: 'MetalForge',
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  // Los enlaces externos se abren en el navegador del sistema, no dentro del juego.
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });
  await win.loadURL(`http://127.0.0.1:${PORT}/`);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(async () => {
    // Solo el micrófono (y nada más) para nuestro propio origen.
    const ours = (url) => typeof url === 'string' && url.startsWith(`http://127.0.0.1:${PORT}`);
    session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
      callback(permission === 'media' && ours(details.requestingUrl ?? wc.getURL()));
    });
    session.defaultSession.setPermissionCheckHandler((wc, permission, origin) => permission === 'media' && ours(origin));
    // macOS pide permiso de micrófono a nivel de sistema (texto en NSMicrophoneUsageDescription).
    if (process.platform === 'darwin') await systemPreferences.askForMediaAccess('microphone').catch(() => false);
    try {
      await startServer();
    } catch (err) {
      const { dialog } = require('electron');
      dialog.showErrorBox('MetalForge', `No se pudo abrir el puerto ${PORT}. ¿Hay otra copia del juego abierta?\n\n${err}`);
      app.quit();
      return;
    }
    await createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) void createWindow();
    });
  });

  app.on('window-all-closed', () => app.quit());
}
