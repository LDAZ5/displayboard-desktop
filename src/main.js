// Display Board desktop shell.
// The bundled site is served from app://board/ so the absolute paths in index.html
// (/css/main.css, /js/app.js, /manifest.json) work unchanged. KEEP THAT ORIGIN STABLE:
// localStorage (the login session) is keyed to it, and changing it logs everyone out.

const { app, BrowserWindow, Menu, protocol, net, shell, session, ipcMain, dialog, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { autoUpdater } = require('electron-updater');
const config = require('./config');
const { createStateStore } = require('./localstate');
const { createYahoo } = require('./yahoo');
const { createOutlook } = require('./outlook');

const APP_ORIGIN = 'app://board';
const APP_DIR = path.join(__dirname, '..', 'app');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

if (!app.requestSingleInstanceLock()) { app.quit(); }

let win = null;
let manualCheck = false;

// ── STANDALONE BACKEND (replaces the Cloudflare Worker) ──
// state: one JSON file per OS user in the app data folder. quotes/history: Yahoo. calendar: Microsoft Graph.
let stateStore, yahoo, outlook;
function setupBackend() {
  const dir = app.getPath('userData');
  stateStore = createStateStore(dir);
  yahoo = createYahoo((u, o) => net.fetch(u, o));

  // The Outlook refresh token is encrypted with the OS keychain (Keychain / DPAPI). If the OS can't encrypt,
  // it is kept in memory only, so you sign in again after each launch rather than storing it unprotected.
  const tokFile = path.join(dir, 'outlook.bin');
  outlook = createOutlook({
    clientId: config.MS_CLIENT_ID,
    tenant: config.MS_TENANT,
    fetch: (u, o) => net.fetch(u, o),
    openExternal: url => shell.openExternal(url),
    store: {
      read() { try { return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(fs.readFileSync(tokFile)) : null; } catch { return null; } },
      write(v) { try { if (safeStorage.isEncryptionAvailable()) fs.writeFileSync(tokFile, safeStorage.encryptString(v)); } catch (e) { console.error('Token store:', e.message); } },
      clear() { try { fs.unlinkSync(tokFile); } catch {} },
    },
  });

  ipcMain.handle('state-load', () => stateStore.load());
  ipcMain.handle('state-save', (_e, obj) => stateStore.save(obj));
  ipcMain.handle('quote', (_e, sym) => yahoo.quote(sym));
  ipcMain.handle('history', (_e, sym, tier) => yahoo.history(sym, tier));
  ipcMain.handle('outlook-status', () => outlook.status());
  ipcMain.handle('outlook-connect', () => outlook.connect());
  ipcMain.handle('outlook-disconnect', () => outlook.disconnect());
  ipcMain.handle('outlook-calendars', () => outlook.calendars().catch(e => ({ connected: true, calendars: [], error: e.message })));
  ipcMain.handle('outlook-events', (_e, args) => outlook.events(args || {}));
}

// Move the board between computers (there is no sync any more)
async function exportSetup() {
  const r = await dialog.showSaveDialog(win, { title: 'Export setup', defaultPath: 'display-board-setup.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return;
  const data = stateStore.load();
  if (!data) { dialog.showErrorBox('Nothing to export', 'No board has been saved yet.'); return; }
  fs.writeFileSync(r.filePath, JSON.stringify(data, null, 2));
}
async function importSetup() {
  const r = await dialog.showOpenDialog(win, { title: 'Import setup', properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled || !r.filePaths[0]) return;
  let obj;
  try { obj = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')); } catch { obj = null; }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || !obj.widgets) { dialog.showErrorBox('Not a Display Board setup', 'That file could not be read as a setup export.'); return; }
  const c = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Replace my setup', 'Cancel'], defaultId: 1, cancelId: 1, message: 'Replace this computer\'s setup with the imported one?', detail: 'The current setup is kept as a backup file in the app data folder.' });
  if (c.response !== 0) return;
  stateStore.save(obj);
  win.webContents.reload();
}

// ── WINDOW ──
function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 480, minHeight: 360,
    backgroundColor: '#0d0f14',
    title: 'Display Board',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      additionalArguments: ['--app-version=' + app.getVersion()],
    },
  });
  win.loadURL(APP_ORIGIN + '/');

  // Links / window.open / the Outlook sign-in redirect go to the system browser, never inside the app
  const external = url => { if (/^https?:/i.test(url)) shell.openExternal(url); };
  win.webContents.setWindowOpenHandler(({ url }) => { external(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(APP_ORIGIN)) { e.preventDefault(); external(url); }
  });

  win.on('closed', () => { win = null; });
}

// ── NETWORK ──
function setupProtocol() {
  protocol.handle('app', req => {
    const u = new URL(req.url);
    let p = decodeURIComponent(u.pathname);
    if (p === '/' || p === '') p = '/index.html';
    const file = path.normalize(path.join(APP_DIR, p));
    if (!file.startsWith(APP_DIR + path.sep)) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });

  // Electron grants every permission by default. Allow only what the board uses.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => {
    cb(['fullscreen', 'clipboard-sanitized-write'].includes(permission));
  });
}

// ── AUTO UPDATE ──
function setupUpdater() {
  if (!app.isPackaged) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('update-downloaded', info => {
    if (win) win.webContents.send('update-ready', info.version);
    manualCheck = false;
  });
  autoUpdater.on('update-not-available', () => {
    if (manualCheck) dialog.showMessageBox({ message: `You're up to date (v${app.getVersion()}).` });
    manualCheck = false;
  });
  autoUpdater.on('update-available', info => {
    if (manualCheck) dialog.showMessageBox({ message: `Version ${info.version} is downloading. You'll be asked to restart when it's ready.` });
  });
  autoUpdater.on('error', err => {
    console.error('Updater:', err && err.message);
    if (manualCheck) dialog.showErrorBox('Update check failed', String((err && err.message) || err));
    manualCheck = false;
  });

  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  check();
  setInterval(check, 4 * 60 * 60 * 1000);
}

function checkForUpdatesManually() {
  if (!app.isPackaged) { dialog.showMessageBox({ message: 'Updates are only checked in the installed app.' }); return; }
  manualCheck = true;
  autoUpdater.checkForUpdates().catch(() => { manualCheck = false; });
}

ipcMain.handle('check-for-updates', () => checkForUpdatesManually());
ipcMain.handle('install-update', () => autoUpdater.quitAndInstall());

// ── MENU ──
function buildMenu() {
  const isMac = process.platform === 'darwin';
  const loginItem = () => app.getLoginItemSettings().openAtLogin;
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'Board',
      submenu: [
        { label: 'Check for Updates…', click: checkForUpdatesManually },
        { label: 'Export Setup…', click: exportSetup },
        { label: 'Import Setup…', click: importSetup },
        { type: 'separator' },
        {
          label: 'Launch at Login', type: 'checkbox', checked: loginItem(),
          click: item => app.setLoginItemSettings({ openAtLogin: item.checked }),
        },
        {
          label: 'Always on Top', type: 'checkbox', checked: false,
          click: item => win && win.setAlwaysOnTop(item.checked),
        },
        { type: 'separator' },
        ...(isMac ? [] : [{ role: 'quit' }]),
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [{ role: 'reload' }, { role: 'forceReload' }, { role: 'togglefullscreen' }, { type: 'separator' },
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'toggleDevTools' }],
    },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ── LIFECYCLE ──
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => {
  setupProtocol();
  setupBackend();
  buildMenu();
  createWindow();
  setupUpdater();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
