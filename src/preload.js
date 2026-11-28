// Exposes a tiny bridge to the page and draws the "update ready" banner.
// The page itself (app.js etc.) needs no changes for updates to work.
const { contextBridge, ipcRenderer } = require('electron');

const version = (process.argv.find(a => a.startsWith('--app-version=')) || '').split('=')[1] || '';

const inv = (ch, ...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('dbDesktop', {
  version,
  standalone: true,   // the page runs with no Worker: everything below is done by the app itself
  checkForUpdates: () => inv('check-for-updates'),
  installUpdate: () => inv('install-update'),
  state: { load: () => inv('state-load'), save: s => inv('state-save', s) },
  quote: sym => inv('quote', sym),
  history: (sym, tier) => inv('history', sym, tier),
  outlook: {
    status: () => inv('outlook-status'),
    connect: () => inv('outlook-connect'),
    disconnect: () => inv('outlook-disconnect'),
    calendars: () => inv('outlook-calendars'),
    events: args => inv('outlook-events', args),
  },
});

function showBanner(v) {
  if (document.getElementById('db-update-banner')) return;
  const b = document.createElement('div');
  b.id = 'db-update-banner';
  b.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:99998;display:flex;gap:12px;align-items:center;' +
    'padding:10px 14px;border-radius:12px;background:#1a1d27;color:#e8eaf0;border:1px solid #4ade80;' +
    'font:500 13px Inter,system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.4)';
  const t = document.createElement('span');
  t.textContent = 'Update ' + v + ' is ready.';
  const go = document.createElement('button');
  go.textContent = 'Restart';
  go.style.cssText = 'border:0;border-radius:8px;padding:6px 12px;background:#4ade80;color:#000;font:600 12px inherit;cursor:pointer';
  go.onclick = () => ipcRenderer.invoke('install-update');
  const later = document.createElement('button');
  later.textContent = 'Later';
  later.style.cssText = 'border:0;background:transparent;color:#9aa0b0;font:500 12px inherit;cursor:pointer';
  later.onclick = () => b.remove();
  b.append(t, go, later);
  document.body.appendChild(b);
}

ipcRenderer.on('update-ready', (_e, v) => {
  if (document.body) showBanner(v);
  else window.addEventListener('DOMContentLoaded', () => showBanner(v), { once: true });
});
