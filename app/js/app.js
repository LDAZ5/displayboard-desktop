// ── STATE ──
const WORKER_URL = 'https://displayboard-api.luis-diaz15.workers.dev';

const PRESET_STOCKS = [
  {sym:'SPY',name:'S&P 500 ETF'},{sym:'QQQ',name:'NASDAQ-100'},{sym:'DIA',name:'Dow Jones'},
  {sym:'IWM',name:'Russell 2000'},{sym:'GLD',name:'Gold ETF'},{sym:'TLT',name:'20Y Treasury'},
  {sym:'AAPL',name:'Apple'},{sym:'MSFT',name:'Microsoft'},{sym:'NVDA',name:'NVIDIA'},
  {sym:'TSLA',name:'Tesla'},{sym:'AMZN',name:'Amazon'},{sym:'GOOGL',name:'Alphabet'},
  {sym:'META',name:'Meta'},{sym:'BRK-B',name:'Berkshire B'},{sym:'JPM',name:'JP Morgan'},
  {sym:'VTI',name:'Total Mkt ETF'},{sym:'BTC-USD',name:'Bitcoin'},{sym:'ETH-USD',name:'Ethereum'},
  {sym:'CL=F',name:'Crude Oil'},{sym:'GC=F',name:'Gold Futures'},{sym:'SI=F',name:'Silver'},
];

const DEFAULT_STATE = {
  theme: 'dark', accent: 'green', layout: 'grid',
  calSettings: { defaultView: '7day', hours: 8, hidden: [], colors: {} },   // hidden = calendar ids switched off, colors = { calendarId: '#rrggbb' }
  widgets: {
    clock:     { enabled: true },
    weather:   { enabled: true },
    countdown: { enabled: true },
    reading:   { enabled: true },
    stocks:    { enabled: true },
    schedule:  { enabled: true },
    grocery:   { enabled: false },
    heatmap:   { enabled: false },
    gym:       { enabled: false },
  },
  gym: { goal: 4, types: ['strength_training', 'hiit', 'fitness_equipment', 'indoor_cardio'], manual: {} },   // manual = { 'YYYY-MM-DD': true|false } overrides Garmin
  selectedStocks: ['SPY','QQQ','DIA','IWM','GLD','TLT'],
  examDates: [],
  readingLists: [
    {
      id: 'rl1', name: 'Nursing — Spring 2025',
      exams: [
        {
          id: 'rx1', name: 'ATI Endocrine',
          units: [
            { id: 'ru1', name: 'Unit 1 — Endocrine', chapters: [
                { id: 'rc1', label: 'Ch. 1 — Pituitary disorders', done: false },
                { id: 'rc2', label: 'Ch. 2 — Thyroid disorders',   done: false },
                { id: 'rc3', label: 'Ch. 3 — Adrenal disorders',   done: false },
                { id: 'rc4', label: 'Ch. 4 — Diabetes mellitus',   done: false },
            ]},
            { id: 'ru2', name: 'Unit 2 — Immune & Hematology', chapters: [
                { id: 'rc5', label: 'Ch. 5 — Autoimmune basics', done: false },
                { id: 'rc6', label: 'Ch. 6 — HIV/AIDS',          done: false },
                { id: 'rc7', label: 'Ch. 7 — Anemia types',      done: false },
            ]},
            { id: 'ru3', name: 'Unit 3 — Pharmacology', chapters: [
                { id: 'rc8', label: 'Ch. 8 — Drug classifications', done: false },
                { id: 'rc9', label: 'Ch. 9 — ATI Pharm module 4',   done: false },
            ]},
          ]
        }
      ]
    }
  ],
  activeReadingListId: 'rl1',
  activeExamId: 'rx1',
  webTabs: [],
  tabs: [],
  widgetImages: {},
  weatherDays: 3,
  outlookConnected: false,
  freeformPositions: {},
  gridOrder: [],
  gridSpans: {},
  lastUpdated: 0,
};

let state = JSON.parse(JSON.stringify(DEFAULT_STATE));

// ── STATE SCHEMA GUARD ──
// Bump SCHEMA_VERSION whenever the saved state's shape changes in a way an older client would mangle.
// A client that finds a newer schema on the server keeps showing it but stops writing, so an outdated
// desktop app (or a stale cached tab) can never overwrite newer data.
const SCHEMA_VERSION = 1;
let _schemaBlocked = false;
function _schemaTooNew(data) {
  if (!data || !(data.schemaVersion > SCHEMA_VERSION)) return false;
  if (!_schemaBlocked) {
    _schemaBlocked = true;
    clearTimeout(_syncTimer);
    setSyncStatus('error', 'Update required');
    _showSchemaBanner();
  }
  return true;
}
function _showSchemaBanner() {
  if (document.getElementById('schema-banner')) return;
  const desktop = !!(window.dbDesktop && window.dbDesktop.checkForUpdates);
  const b = document.createElement('div');
  b.id = 'schema-banner';
  b.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99999;display:flex;gap:12px;align-items:center;justify-content:center;padding:10px 14px;background:#f87171;color:#000;font:600 13px Inter,system-ui,sans-serif';
  b.innerHTML = '<span>This version is out of date. Saving is paused so it cannot overwrite newer data.</span>' +
    '<button style="border:0;border-radius:6px;padding:5px 12px;font:inherit;cursor:pointer">' + (desktop ? 'Check for updates' : 'Reload') + '</button>';
  b.querySelector('button').onclick = () => desktop ? window.dbDesktop.checkForUpdates() : location.reload();
  document.body.appendChild(b);
}
let _syncTimer = null;
let _pollTimer = null;
let _lastKnownUpdate = 0;
let _saving = false;

// ── SESSION ──
let _session = null;

// ── GUEST MODE + LOCAL COPY PER ACCOUNT ──
// Three ways to use the board:
//   account  -> the server copy is the truth (syncs across devices); a local copy per email is kept for a fast,
//               read-only offline start.
//   guest    -> no account: the board lives only in this browser/app, under its own key. Anything that needs the
//               Worker (stocks, Outlook calendar, gym) is unavailable.
// Each account has its own local key (db_state:<email>), so two people on one computer never see each other's board.
const GUEST_FLAG = 'db_guest';
let _fromCache = false;   // the board on screen came from the local copy because the server was unreachable
// Desktop app: the shell does storage, quotes and Outlook itself (window.dbDesktop), no Worker, no account
function _standalone() { return !!(window.dbDesktop && window.dbDesktop.standalone); }
function isGuest() { if (_standalone()) return true; try { return localStorage.getItem(GUEST_FLAG) === '1' && !isLoggedIn(); } catch { return false; } }
function hasAccess() { return isLoggedIn() || isGuest(); }
function _stateKey() { const s = getSession(); return s ? 'db_state:' + String(s.email).toLowerCase() : 'db_state:guest'; }
function _readLocal(key) { try { const r = localStorage.getItem(key || _stateKey()); return r ? JSON.parse(r) : null; } catch { return null; } }
function _writeLocal(obj) { if (_standalone()) { try { window.dbDesktop.state.save(obj); } catch (e) { console.warn('Local save failed', e); } return; } try { localStorage.setItem(_stateKey(), JSON.stringify(obj)); } catch (e) { console.warn('Local save failed', e); } }
function _resetState() {
  clearTimeout(_syncTimer);
  state = JSON.parse(JSON.stringify(DEFAULT_STATE));
  _lastKnownUpdate = 0; _schemaBlocked = false; _fromCache = false;
  const b = document.getElementById('schema-banner'); if (b) b.remove();
}
function startGuest() {
  try { localStorage.setItem(GUEST_FLAG, '1'); } catch {}
  setSession(null);
  _resetState();
  showBoard();
  initBoard();
}

function _decodeJWTPayload(token) {
  try {
    const b = token.split('.')[1];
    const pad = b + '='.repeat((4 - b.length % 4) % 4);
    return JSON.parse(atob(pad.replace(/-/g,'+').replace(/_/g,'/')));
  } catch { return null; }
}

function getSession() {
  if (_session) return _session;
  try {
    const raw = localStorage.getItem('db_session');
    if (!raw) return null;
    const s = JSON.parse(raw);
    const payload = _decodeJWTPayload(s.token);
    if (!payload || (payload.exp && payload.exp < Date.now() / 1000)) {
      localStorage.removeItem('db_session');
      return null;
    }
    _session = s;
    return _session;
  } catch { return null; }
}

function setSession(s) {
  _session = s;
  if (s) localStorage.setItem('db_session', JSON.stringify(s));
  else   localStorage.removeItem('db_session');
}

function getToken()    { return getSession()?.token || null; }
function isAdmin()     { return getSession()?.admin || false; }
function isLoggedIn()  { return !!getToken(); }
function authHeaders() { return { 'Content-Type': 'application/json', 'Authorization': `Bearer ${getToken()}` }; }

// ── LOGIN / LOGOUT ──
async function login(email, password) {
  const res = await fetch(`${WORKER_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Login failed');
  setSession({ token: data.token, email: data.email, name: data.name, admin: data.admin });
  return data;
}

function logout() {
  setSession(null);
  _session = null;
  try { localStorage.removeItem(GUEST_FLAG); } catch {}
  _resetState();
  _outlookConnected = null;
  _outlookCache.clear();
  _gymCache.clear(); _outlookCals = null;
  clearInterval(_pollTimer);
  showLoginScreen();
}

// ── LOGIN SCREEN ──
function showLoginScreen() {
  document.getElementById('app').style.display = 'none';
  const ls = document.getElementById('login-screen');
  ls.style.display = 'flex';
  const el = document.getElementById('login-email');
  if (el) el.focus();
}

function showBoard() {
  try { applyTheme(); } catch {}
  document.getElementById('login-screen').style.display = 'none';
  document.getElementById('app').style.display = 'flex';
  const grid = document.getElementById('widget-grid');
  if (grid) {
    grid.innerHTML = '<div style="padding:24px;color:var(--text2);font-size:13px">Loading board...</div>';
  }
}

async function submitLogin() {
  const email    = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  const err = document.getElementById('login-error');
  const btn = document.getElementById('login-btn');
  if (!email || !password) { err.textContent = 'Enter email and password.'; return; }
  btn.textContent = 'Signing in...'; btn.disabled = true; err.textContent = '';
  try {
    await login(email, password);
    try { localStorage.removeItem(GUEST_FLAG); } catch {}
    _resetState();
    showBoard();
    await initBoard();
  } catch (e) {
    showLoginScreen();
    err.textContent = e.message || 'Login failed.';
    btn.textContent = 'Sign in'; btn.disabled = false;
  }
}

// ── OUTLOOK ──
// The Worker holds the Microsoft refresh token, so the connection stays alive across sessions and devices.
// The browser never handles a Microsoft token: it asks the Worker for calendar events.
let _outlookConnected = null;            // null = not checked yet
const _outlookCache = new Map();         // "startISO|endISO" -> { at, events }
const _OUTLOOK_CACHE_MS = 5 * 60 * 1000;

// Older versions kept a short-lived Microsoft token in localStorage; clean those up
try { Object.keys(localStorage).filter(k => k.startsWith('db_outlook_')).forEach(k => localStorage.removeItem(k)); } catch {}

async function checkOutlook(force) {
  if (_standalone()) {
    if (_outlookConnected !== null && !force) return _outlookConnected;
    try { _outlookConnected = !!(await window.dbDesktop.outlook.status()).connected; } catch { _outlookConnected = false; }
    return _outlookConnected;
  }
  if (!isLoggedIn()) return false;
  if (_outlookConnected !== null && !force) return _outlookConnected;
  try {
    const res = await fetch(`${WORKER_URL}/auth/outlook`, { headers: authHeaders(), cache: 'no-store' });
    if (!res.ok) return _outlookConnected === true;
    const d = await res.json();
    _outlookConnected = !!d.connected;
  } catch {
    return _outlookConnected === true;   // offline: don't flip the UI to "not connected"
  }
  return _outlookConnected;
}

async function connectOutlook() {
  if (_standalone()) {
    const r = await window.dbDesktop.outlook.connect().catch(e => ({ ok: false, error: e.message }));
    if (r && r.ok) {
      _outlookConnected = true; _outlookCache.clear(); _outlookCals = null;
      state.outlookConnected = true; saveState(); refreshScheduleWidget();
    } else alert('Outlook sign-in did not finish: ' + ((r && r.error) || 'unknown error'));
    return;
  }
  if (!isLoggedIn()) { alert('Sign in to an account to connect Outlook.'); return; }
  try {
    const res = await fetch(`${WORKER_URL}/auth/outlook/start`, { method: 'POST', headers: authHeaders() });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.url) throw new Error(d.error || 'Could not start Outlook sign-in');
    window.location.href = d.url;
  } catch (e) {
    alert(e.message || 'Could not start Outlook sign-in');
  }
}

// Microsoft -> Worker -> back to the board with ?outlook=connected (or ?outlook=error&reason=...)
function handleOutlookReturn() {
  const p = new URLSearchParams(window.location.search);
  const status = p.get('outlook');
  if (!status) return null;
  window.history.replaceState(null, '', window.location.pathname);
  return { status, reason: p.get('reason') || '' };
}

async function disconnectOutlook() {
  try {
    if (_standalone()) await window.dbDesktop.outlook.disconnect();
    else await fetch(`${WORKER_URL}/auth/outlook`, { method: 'DELETE', headers: authHeaders() });
  } catch {}
  _outlookConnected = false;
  _outlookCache.clear();
  _outlookCals = null;
  state.outlookConnected = false;
  saveState();
  refreshScheduleWidget();
}

function refreshScheduleWidget() {
  const mini = document.querySelector('[data-widget="schedule"]');
  if (mini) renderScheduleMini(mini);
}

// The user's Outlook calendars: [{ id, name, color, isDefault }], or null when the list is not available
// (not connected, or the Worker has no /calendars route yet: the widget then shows the default calendar only).
// ── GARMIN GYM DAYS ──
let _gymCache = new Map();               // 'start|end' -> { at, ok, data }
async function fetchGym(start, end, force) {
  const key = start + '|' + end;
  const c = _gymCache.get(key);
  if (!force && c && Date.now() - c.at < (c.ok ? 10 : 2) * 60 * 1000) return c.data;
  const none = e => ({ configured: false, days: {}, error: e, detail: '' });
  const put = (ok, data) => { if (_gymCache.size > 12) _gymCache.delete(_gymCache.keys().next().value); _gymCache.set(key, { at: Date.now(), ok, data }); return data; };
  if (_standalone()) return put(true, none(null));   // no Garmin sync in the desktop app; days are marked by hand
  try {
    const res = await fetch(`${WORKER_URL}/gym?start=${start}&end=${end}${force ? '&fresh=1' : ''}`, { headers: authHeaders(), cache: 'no-store' });
    if (res.status === 404) return put(false, none('no_worker'));
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const d = await res.json();
    const data = { configured: !!d.configured, days: d.days || {}, error: d.error || null, detail: d.detail || '' };
    return put(!data.error, data);
  } catch {
    return c ? c.data : none('network');
  }
}
let _outlookCals = null;                 // { at, list }  list is null after a failed lookup
async function fetchOutlookCalendars(force) {
  const ttl = _outlookCals && _outlookCals.list ? 30 * 60 * 1000 : 5 * 60 * 1000;   // retry a failure sooner, but not every minute
  if (!force && _outlookCals && Date.now() - _outlookCals.at < ttl) return _outlookCals.list;
  if (!(await checkOutlook())) return null;
  const prev = _outlookCals && _outlookCals.list;
  try {
    let d = null;
    if (_standalone()) d = await window.dbDesktop.outlook.calendars();
    else { const res = await fetch(`${WORKER_URL}/calendars`, { headers: authHeaders(), cache: 'no-store' }); if (res.ok) d = await res.json(); }
    if (d) {
      if (d.connected === false) { _outlookConnected = false; _outlookCache.clear(); _outlookCals = null; return null; }
      if (Array.isArray(d.calendars) && d.calendars.length) {
        _outlookCals = { at: Date.now(), list: d.calendars };
        return d.calendars;
      }
    }
  } catch {}
  _outlookCals = { at: Date.now(), list: prev || null };
  return _outlookCals.list;
}

// Events between two Dates, as { id, cal, title, sub, start, end, allDay } with Date objects.
// calIds: array of calendar ids to read, or null for the default calendar only.
async function fetchOutlookRange(start, end, force, calIds) {
  const cals = calIds && calIds.length ? [...calIds].sort() : null;
  const key = start.toISOString() + '|' + end.toISOString() + '|' + (cals ? cals.join(',') : '');
  const hit = _outlookCache.get(key);
  if (!force && hit && Date.now() - hit.at < _OUTLOOK_CACHE_MS) return hit.events;
  if (!(await checkOutlook())) return [];
  const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  try {
    let d;
    if (_standalone()) {
      d = await window.dbDesktop.outlook.events({ start: start.toISOString(), end: end.toISOString(), tz: localTz, cals });
    } else {
      const res = await fetch(
        `${WORKER_URL}/calendar?start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}&tz=${encodeURIComponent(localTz)}`
          + (cals ? `&cals=${cals.map(encodeURIComponent).join(',')}` : ''),
        { headers: authHeaders(), cache: 'no-store' }
      );
      if (!res.ok) return hit ? hit.events : [];
      d = await res.json();
    }
    if (d.connected === false) { _outlookConnected = false; _outlookCache.clear(); _outlookCals = null; return []; }
    _outlookConnected = true;
    if (d.error && !(d.events || []).length) return hit ? hit.events : [];   // keep last good data on a Graph hiccup
    const events = (d.events || []).map(e => _parseOutlookEvent(e, d.tz, localTz));
    if (!d.error) _outlookCache.set(key, { at: Date.now(), events });        // partial results (one calendar failed) are shown but not cached
    return events;
  } catch {
    return hit ? hit.events : [];
  }
}

function _parseOutlookEvent(e, tz, localTz) {
  const wall = s => String(s).slice(0, 19);                 // "2026-10-07T09:00:00"
  const asDate = s => {
    // The Worker asks Graph for times in this browser's timezone, so wall-clock strings are local time.
    // If Graph had to fall back to UTC, treat them as UTC instead.
    if (tz === 'UTC' && localTz !== 'UTC') return new Date(wall(s) + 'Z');
    return new Date(wall(s));
  };
  const dayOnly = s => { const [y, m, d] = wall(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
  return {
    id: e.id, cal: e.cal || null, title: e.title, sub: e.sub || '', allDay: !!e.allDay,
    start: e.allDay ? dayOnly(e.start) : asDate(e.start),
    end:   e.allDay ? dayOnly(e.end)   : asDate(e.end),
  };
}

// ── SYNC ──
function setSyncStatus(status, label) {
  const dot = document.getElementById('sync-dot');
  const lbl = document.getElementById('sync-label');
  if (dot) dot.className = 'sync-dot ' + status;
  if (lbl) lbl.textContent = label;
  const cp = document.getElementById('cp-last-sync');
  if (cp && status === 'synced') cp.textContent = 'Last sync: ' + new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
}

async function loadState() {
  if (isGuest()) {
    let local = null;
    if (_standalone()) { try { local = await window.dbDesktop.state.load(); } catch {} }
    if (!local) local = _readLocal();
    if (local) state = deepMerge(DEFAULT_STATE, local);
    setSyncStatus('synced', 'Saved on this device');
    applyTheme();
    return true;
  }
  setSyncStatus('syncing', 'Loading...');
  try {
    const res = await fetch(`${WORKER_URL}/state`, { cache: 'no-store', headers: authHeaders() });
    if (res.status === 401) { logout(); return false; }
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    _schemaTooNew(data);
    if (data && Object.keys(data).length > 0) {
      state = deepMerge(DEFAULT_STATE, data);
      _lastKnownUpdate = state.lastUpdated || 0;
      _fromCache = false;
      _writeLocal(state);
    } else {
      // Brand new account with nothing saved yet: offer to bring over the guest setup
      const g = _readLocal('db_state:guest');
      if (g && confirm('This account has no saved board yet. Copy the setup you made as a guest into it?')) {
        state = deepMerge(DEFAULT_STATE, g);
        saveState();
      }
    }
    if (!_schemaBlocked) setSyncStatus('synced', 'Synced');
    applyTheme();
    return true;
  } catch {
    const cached = _readLocal();
    if (cached) {
      // Show the last synced board, read-only: saving is paused so nothing can overwrite newer server data
      state = deepMerge(DEFAULT_STATE, cached);
      _lastKnownUpdate = state.lastUpdated || 0;
      _fromCache = true;
      setSyncStatus('error', 'Offline: showing last saved board');
    } else {
      setSyncStatus('error', 'Offline');
    }
    applyTheme();
    return false;
  }
}

async function saveState() {
  clearTimeout(_syncTimer);
  _syncTimer = setTimeout(async () => {
    if (isGuest()) {
      state.schemaVersion = SCHEMA_VERSION;
      _writeLocal(state);
      setSyncStatus('synced', 'Saved on this device');
      return;
    }
    if (_saving || _schemaBlocked || !isLoggedIn()) return;
    if (_fromCache) { setSyncStatus('error', 'Offline: changes are not being saved'); return; }
    _saving = true;
    setSyncStatus('syncing', 'Saving...');
    state.schemaVersion = SCHEMA_VERSION;
    try {
      const res = await fetch(`${WORKER_URL}/state`, {
        method: 'POST', headers: authHeaders(), body: JSON.stringify(state)
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      _lastKnownUpdate = data.lastUpdated || Date.now();
      state.lastUpdated = _lastKnownUpdate;
      _writeLocal(state);
      setSyncStatus('synced', 'Synced');
    } catch {
      setSyncStatus('error', 'Save failed');
      setTimeout(saveState, 5000);
    } finally { _saving = false; }
  }, 600);
}

const POLL_MS = 30000;   // was 5000 (720 requests/hour per open tab -> 120, and none while hidden)
async function _pollOnce() {
  if (!isLoggedIn() || document.hidden) return;
  try {
    const res = await fetch(`${WORKER_URL}/state`, { cache: 'no-store', headers: authHeaders() });
    if (!res.ok) return;
    const data = await res.json();
    _schemaTooNew(data);
    _fromCache = false;
    if (data.lastUpdated && data.lastUpdated > _lastKnownUpdate) {
      _lastKnownUpdate = data.lastUpdated;
      state = deepMerge(DEFAULT_STATE, data);
      _writeLocal(state);
      applyTheme();
      renderSidebarDashTabs();
      renderActiveDash();
      renderSidebarWebTabs();
      renderCountdownWidget();
      renderReadingWidget();
      if (!_schemaBlocked) setSyncStatus('synced', 'Updated from another device');
    }
  } catch {}
}
function startPolling() {
  clearInterval(_pollTimer);
  _pollTimer = setInterval(_pollOnce, POLL_MS);
}
// Catch up right away when the tab comes back to the foreground
document.addEventListener('visibilitychange', () => { if (!document.hidden) _pollOnce(); });

function deepMerge(target, source) {
  const result = JSON.parse(JSON.stringify(target));
  for (const key of Object.keys(source)) {
    if (source[key] !== null && typeof source[key] === 'object' && !Array.isArray(source[key])) {
      result[key] = deepMerge(result[key] || {}, source[key]);
    } else {
      result[key] = source[key];
    }
  }
  return result;
}

function uid() { return Math.random().toString(36).slice(2,9) + Math.random().toString(36).slice(2,5); }

// ── THEME ──
function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.theme);
  document.documentElement.setAttribute('data-accent', state.accent);
  document.querySelectorAll('.theme-swatch').forEach(s => s.classList.toggle('active', s.dataset.theme === state.theme));
  document.querySelectorAll('.accent-dot').forEach(d => d.classList.toggle('active', d.dataset.accent === state.accent));
  document.querySelectorAll('.layout-btn').forEach(b => b.classList.toggle('active', b.textContent.trim().toLowerCase() === state.layout));
}
function setTheme(t) { state.theme = t; applyTheme(); saveState(); if (typeof _wxSyncToggle === 'function') _wxSyncToggle(); }
function setAccent(a) { state.accent = a; applyTheme(); saveState(); }
function setLayout(l, btn) {
  state.layout = l;
  document.querySelectorAll('.layout-btn').forEach(b => b.classList.toggle('active', b === btn));
  saveState(); renderActiveDash();
}

// ── WIDGETS ──
// Which widgets appear on which tab is handled by the widget library (library.js).

// ── EXAM DATES ──
function openExamModal()  { renderExamList(); document.getElementById('exam-overlay').classList.add('open');    document.getElementById('exam-modal').classList.add('open'); }
function closeExamModal() { document.getElementById('exam-overlay').classList.remove('open'); document.getElementById('exam-modal').classList.remove('open'); }
function addExam() {
  const name = document.getElementById('exam-name-input').value.trim();
  const date = document.getElementById('exam-date-input').value;
  if (!name || !date) return;
  state.examDates.push({ id: uid(), name, date });
  saveState(); renderCountdownWidget(); renderExamList();
  document.getElementById('exam-name-input').value = '';
  document.getElementById('exam-date-input').value = '';
  document.getElementById('exam-name-input').focus();
}
function deleteExam(id) {
  state.examDates = state.examDates.filter(e => e.id !== id);
  saveState(); renderCountdownWidget(); renderExamList();
}
function renderExamList() {
  const el = document.getElementById('exam-list-modal'); if (!el) return;
  if (!state.examDates.length) { el.innerHTML = '<div style="font-size:11px;color:var(--muted)">No exams yet.</div>'; return; }
  const now = new Date();
  el.innerHTML = state.examDates.map(e => {
    const diff = Math.ceil((new Date(e.date+'T00:00:00') - now) / 86400000);
    return `<div class="exam-cp-item">
      <div><div class="exam-cp-name">${escHtml(e.name)}</div><div class="exam-cp-meta">${diff>0?diff+' days':'Today'} — ${e.date}</div></div>
      <button class="exam-cp-del" onclick="deleteExam('${e.id}')">✕</button>
    </div>`;
  }).join('');
}

// ── STOCKS ──
function openStocksEditor()  { renderStocksEditor(); document.getElementById('stocks-overlay').classList.add('open');    document.getElementById('stocks-modal').classList.add('open'); }
function closeStocksEditor() { document.getElementById('stocks-overlay').classList.remove('open'); document.getElementById('stocks-modal').classList.remove('open'); }
function renderStocksEditor() {
  const sel = new Set(state.selectedStocks);
  const body = document.getElementById('stocks-edit-body'); if (!body) return;
  body.innerHTML = `
    <div style="margin-bottom:14px">
      <div class="cp-label" style="margin-bottom:8px">Click to toggle</div>
      <div style="display:flex;flex-wrap:wrap;gap:6px">
        ${PRESET_STOCKS.map(s=>`<div class="stock-preset-tag ${sel.has(s.sym)?'selected':''}" onclick="togglePresetStock('${s.sym}',this)" title="${s.name}">${s.sym}</div>`).join('')}
      </div>
    </div>
    <div><div class="cp-label" style="margin-bottom:6px">Add custom ticker</div>
      <div style="display:flex;gap:8px">
        <input type="text" id="custom-ticker-input" placeholder="e.g. SOFI" style="flex:1;text-transform:uppercase" oninput="this.value=this.value.toUpperCase()" />
        <button class="btn-primary" style="flex:0;padding:8px 14px" onclick="addCustomTicker()">Add</button>
      </div>
    </div>
    <div style="margin-top:12px">
      <div class="cp-label" style="margin-bottom:6px">Selected (${sel.size})</div>
      <div style="display:flex;flex-wrap:wrap;gap:6px" id="selected-stocks-list">
        ${[...sel].map(s=>`<div class="stock-selected-tag">${s} <span onclick="removeSelectedStock('${s}')" style="cursor:pointer;margin-left:4px;opacity:0.6">✕</span></div>`).join('')}
      </div>
    </div>`;
}
function togglePresetStock(sym, el) {
  const sel = new Set(state.selectedStocks);
  if (sel.has(sym)) sel.delete(sym); else sel.add(sym);
  state.selectedStocks = [...sel];
  el.classList.toggle('selected', sel.has(sym));
  const sl = document.getElementById('selected-stocks-list');
  if (sl) sl.innerHTML = [...sel].map(s=>`<div class="stock-selected-tag">${s} <span onclick="removeSelectedStock('${s}')" style="cursor:pointer;margin-left:4px;opacity:0.6">✕</span></div>`).join('');
}
function addCustomTicker() {
  const inp = document.getElementById('custom-ticker-input');
  const sym = inp.value.trim().toUpperCase();
  if (!sym) return;
  if (!state.selectedStocks.includes(sym)) state.selectedStocks.push(sym);
  inp.value = ''; renderStocksEditor();
}
function removeSelectedStock(sym) { state.selectedStocks = state.selectedStocks.filter(s=>s!==sym); renderStocksEditor(); }
function saveStocksEditor() { saveState(); const w=document.querySelector('[data-widget="stocks"]'); if(w)renderStocksWidget(w); closeStocksEditor(); }

// ── WEB TABS ──
function renderSidebarWebTabs() {
  const container = document.getElementById('web-tab-buttons'); if (!container) return;
  container.innerHTML = (state.webTabs||[]).map(t=>`
    <div class="nav-btn" title="${t.name}" onclick="switchScreen('web-${t.id}',this)" data-screen="web-${t.id}">
      <svg viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="7" stroke="currentColor" stroke-width="1.4"/><path d="M10 3c-2 2-3 4.5-3 7s1 5 3 7M10 3c2 2 3 4.5 3 7s-1 5-3 7M3 10h14" stroke="currentColor" stroke-width="1.2"/></svg>
    </div>`).join('');
  (state.webTabs||[]).forEach(t => {
    const sid = `screen-web-${t.id}`;
    if (!document.getElementById(sid)) {
      const div = document.createElement('div');
      div.className = 'screen'; div.id = sid;
      div.innerHTML = `<div style="position:relative;width:100%;height:100dvh">
        <iframe src="${t.url}" style="width:100%;height:100%;border:none" allow="fullscreen"></iframe>
        <div class="iframe-fallback" style="display:none;position:absolute;inset:0;align-items:center;justify-content:center;flex-direction:column;gap:14px;background:var(--bg)">
          <div style="font-size:14px;color:var(--text2)">"${t.name}" can't be embedded.</div>
          <a href="${t.url}" target="_blank" style="padding:10px 20px;background:var(--accent);color:#000;border-radius:8px;text-decoration:none;font-size:13px;font-weight:600">Open in new tab →</a>
        </div>
      </div>`;
      div.querySelector('iframe').addEventListener('load', function() {
        try { const _ = this.contentWindow.location.href; }
        catch { this.nextElementSibling.style.display = 'flex'; }
      });
      document.querySelector('.main-content').appendChild(div);
    }
  });
}
function openWebTabModal(editId) {
  const modal = document.getElementById('webtab-modal');
  if (editId) {
    const t = state.webTabs.find(t=>t.id===editId);
    if (t) { document.getElementById('wt-name-input').value=t.name; document.getElementById('wt-url-input').value=t.url; modal.dataset.editId=editId; }
  } else {
    document.getElementById('wt-name-input').value=''; document.getElementById('wt-url-input').value='https://'; delete modal.dataset.editId;
  }
  document.getElementById('webtab-overlay').classList.add('open'); modal.classList.add('open');
}
function closeWebTabModal() { document.getElementById('webtab-overlay').classList.remove('open'); document.getElementById('webtab-modal').classList.remove('open'); }
function saveWebTab() {
  const name = document.getElementById('wt-name-input').value.trim();
  let url = document.getElementById('wt-url-input').value.trim();
  if (!name || !url) return;
  if (!url.startsWith('http')) url = 'https://' + url;
  const editId = document.getElementById('webtab-modal').dataset.editId;
  if (editId) { const t=state.webTabs.find(t=>t.id===editId); if(t){t.name=name;t.url=url;} }
  else state.webTabs.push({ id: uid(), name, url });
  saveState(); renderSidebarWebTabs(); renderWebTabsCP(); closeWebTabModal();
}
function deleteWebTab(id) {
  state.webTabs = state.webTabs.filter(t=>t.id!==id);
  const s = document.getElementById(`screen-web-${id}`); if(s) s.remove();
  saveState(); renderSidebarWebTabs(); renderWebTabsCP();
  switchScreen('home', document.querySelector('[data-screen="home"]'));
}
function renderWebTabsCP() {
  const el = document.getElementById('webtabs-list-cp'); if (!el) return;
  if (!state.webTabs?.length) { el.innerHTML='<div style="font-size:11px;color:var(--muted)">No tabs yet.</div>'; return; }
  el.innerHTML = state.webTabs.map(t=>`
    <div class="exam-cp-item">
      <div><div class="exam-cp-name">${t.name}</div><div class="exam-cp-meta" style="max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${t.url}</div></div>
      <div style="display:flex;gap:4px">
        <button class="exam-cp-del" onclick="openWebTabModal('${t.id}')">✎</button>
        <button class="exam-cp-del" onclick="deleteWebTab('${t.id}')">✕</button>
      </div>
    </div>`).join('');
}

// ── READING LIST MANAGEMENT ──
function getActiveList() {
  return state.readingLists?.find(l=>l.id===state.activeReadingListId) || state.readingLists?.[0] || null;
}

function openReadingEditor() {
  _editLists = JSON.parse(JSON.stringify(state.readingLists || []));
  _renderReadingEditor();
  document.getElementById('reading-overlay').classList.add('open');
  document.getElementById('reading-modal').classList.add('open');
}
function closeReadingEditor() {
  document.getElementById('reading-overlay').classList.remove('open');
  document.getElementById('reading-modal').classList.remove('open');
}

let _editLists = [];
let _editListIdx = 0;

function _renderReadingEditor() {
  const body = document.getElementById('reading-edit-body'); if (!body) return;

  const listTabs = `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px">
    ${_editLists.map((l,i)=>`<div onclick="_editListIdx=${i};_renderReadingEditor()" style="padding:5px 12px;border-radius:6px;font-size:12px;cursor:pointer;background:${i===_editListIdx?'var(--accent-dim)':'var(--surface2)'};border:0.5px solid ${i===_editListIdx?'var(--accent)':'var(--border2)'};color:${i===_editListIdx?'var(--accent)':'var(--text2)'}">${l.name}</div>`).join('')}
    <div onclick="_editLists.push({id:uid(),name:'New List',exams:[]});_editListIdx=_editLists.length-1;_renderReadingEditor()" style="padding:5px 12px;border-radius:6px;font-size:12px;cursor:pointer;background:var(--surface2);border:0.5px dashed var(--border2);color:var(--muted)">+ list</div>
  </div>`;

  const list = _editLists[_editListIdx];
  if (!list) { body.innerHTML = listTabs + '<div style="color:var(--muted);font-size:12px">No lists yet.</div>'; return; }

  const listEditor = `
    <div style="display:flex;gap:8px;margin-bottom:12px;align-items:center">
      <input type="text" value="${escHtml(list.name)}" oninput="_editLists[${_editListIdx}].name=this.value" placeholder="List name" style="flex:1;font-weight:500"/>
      <button class="icon-btn" style="border-color:#f87171;color:#f87171" onclick="_editLists.splice(${_editListIdx},1);_editListIdx=0;_renderReadingEditor()">Delete list</button>
    </div>
    ${(list.exams||[]).map((ex,ei)=>`
      <div style="border:0.5px solid var(--border2);border-radius:10px;padding:12px;margin-bottom:12px;">
        <div style="display:flex;gap:8px;margin-bottom:10px;align-items:center">
          <div style="font-size:9px;letter-spacing:0.1em;text-transform:uppercase;color:var(--accent);min-width:34px">Exam</div>
          <input type="text" value="${escHtml(ex.name)}" oninput="_editLists[${_editListIdx}].exams[${ei}].name=this.value" placeholder="Exam name" style="flex:1"/>
          <button class="icon-btn" onclick="_editLists[${_editListIdx}].exams.splice(${ei},1);_renderReadingEditor()">✕</button>
        </div>
        ${(ex.units||[]).map((u,ui)=>`
          <div style="margin-left:12px;margin-bottom:8px;border:0.5px solid var(--border);border-radius:8px;padding:10px;">
            <div style="display:flex;gap:8px;margin-bottom:8px;align-items:center">
              <div style="font-size:9px;letter-spacing:0.1em;text-transform:uppercase;color:var(--muted);min-width:34px">Unit</div>
              <input type="text" value="${escHtml(u.name)}" oninput="_editLists[${_editListIdx}].exams[${ei}].units[${ui}].name=this.value" placeholder="Unit name" style="flex:1"/>
              <button class="icon-btn" onclick="_editLists[${_editListIdx}].exams[${ei}].units.splice(${ui},1);_renderReadingEditor()">✕</button>
            </div>
            <div style="margin-left:12px;display:flex;flex-direction:column;gap:4px;margin-bottom:6px;">
              ${(u.chapters||[]).map((ch,ci)=>`
                <div style="display:flex;gap:6px;align-items:center">
                  <div style="font-size:9px;color:var(--muted);min-width:34px">Ch</div>
                  <input type="text" value="${escHtml(ch.label)}" oninput="_editLists[${_editListIdx}].exams[${ei}].units[${ui}].chapters[${ci}].label=this.value" placeholder="Chapter" style="flex:1;font-size:12px"/>
                  <button class="icon-btn" onclick="_editLists[${_editListIdx}].exams[${ei}].units[${ui}].chapters.splice(${ci},1);_renderReadingEditor()">✕</button>
                </div>`).join('')}
            </div>
            <span class="add-ch-link" style="margin-left:12px" onclick="_editLists[${_editListIdx}].exams[${ei}].units[${ui}].chapters.push({id:uid(),label:'New chapter',done:false});_renderReadingEditor()">+ chapter</span>
          </div>`).join('')}
        <button class="action-btn" style="margin-left:12px;margin-top:4px;width:calc(100% - 12px)" onclick="_editLists[${_editListIdx}].exams[${ei}].units.push({id:uid(),name:'New Unit',chapters:[]});_renderReadingEditor()">+ unit</button>
      </div>`).join('')}
    <button class="action-btn" style="margin-top:4px" onclick="_editLists[${_editListIdx}].exams.push({id:uid(),name:'New Exam',units:[]});_renderReadingEditor()">+ exam</button>`;

  body.innerHTML = listTabs + listEditor;
}

function saveReadingList() {
  state.readingLists = JSON.parse(JSON.stringify(_editLists));
  if (!state.readingLists.find(l=>l.id===state.activeReadingListId))
    state.activeReadingListId = state.readingLists[0]?.id || null;
  saveState(); renderReadingWidget(); closeReadingEditor();
}

function toggleChapter(listId, examId, unitId, chapterId) {
  const list = state.readingLists?.find(l=>l.id===listId); if (!list) return;
  const exam = list.exams?.find(e=>e.id===examId); if (!exam) return;
  const unit = exam.units?.find(u=>u.id===unitId); if (!unit) return;
  const ch   = unit.chapters?.find(c=>c.id===chapterId); if (!ch) return;
  ch.done = !ch.done;
  saveState(); renderReadingWidget();
}

// ── CUSTOMIZE PANEL ──
function openCustomize() {
  document.getElementById('customize-overlay').classList.add('open');
  document.getElementById('customize-panel').classList.add('open');
  renderDashTabsCP(); renderWebTabsCP();
  const lp = document.getElementById('layout-profile');
  if (lp) lp.textContent = 'Freeform layout is saved separately for each device, recognized by its screen size and platform (no cookies needed). Computers with identical screens share one layout.';
  const adminSection = document.getElementById('admin-section');
  if (adminSection) adminSection.style.display = isAdmin() ? 'block' : 'none';
  const userInfo = document.getElementById('user-info');
  const s = getSession();
  if (userInfo) userInfo.textContent = s ? `${s.name} (${s.email})` : (isGuest() ? 'Guest. This board is saved on this device only.' : '');
  if (_standalone()) {
    if (userInfo) userInfo.textContent = 'Saved on this computer. Board menu: Export Setup / Import Setup to move it to another one.';
    ['signout-btn', 'cp-last-sync', 'sync-note'].forEach(id => { const n = document.getElementById(id); if (n) n.style.display = 'none'; });
  }
  const so = _standalone() ? null : document.getElementById('signout-btn');
  if (so) { const g = isGuest(); so.textContent = g ? 'Sign in to sync' : 'Sign out'; so.style.color = g ? 'var(--accent)' : '#f87171'; }
}
function closeCustomize() {
  document.getElementById('customize-overlay').classList.remove('open');
  document.getElementById('customize-panel').classList.remove('open');
}

// ── ADMIN ──
async function loadAdminUsers() {
  const el = document.getElementById('admin-users-list'); if (!el) return;
  el.innerHTML = '<div style="font-size:11px;color:var(--muted)">Loading...</div>';
  const res = await fetch(`${WORKER_URL}/admin/users`, { headers: authHeaders() });
  const data = await res.json();
  el.innerHTML = (data.users||[]).map(u=>`
    <div class="exam-cp-item">
      <div><div class="exam-cp-name">${u.name}</div><div class="exam-cp-meta">${u.email}</div></div>
      <button class="exam-cp-del" onclick="deleteUser('${u.email}')">✕</button>
    </div>`).join('') || '<div style="font-size:11px;color:var(--muted)">No users.</div>';
}
async function createUser() {
  const name  = document.getElementById('new-user-name').value.trim();
  const email = document.getElementById('new-user-email').value.trim();
  const pass  = document.getElementById('new-user-pass').value.trim();
  if (!name||!email||!pass) return;
  const res = await fetch(`${WORKER_URL}/admin/users`, { method:'POST', headers: authHeaders(), body: JSON.stringify({name,email,password:pass}) });
  const data = await res.json();
  if (!res.ok) { alert(data.error); return; }
  document.getElementById('new-user-name').value='';
  document.getElementById('new-user-email').value='';
  document.getElementById('new-user-pass').value='';
  loadAdminUsers();
}
async function deleteUser(email) {
  if (!confirm(`Delete user ${email}?`)) return;
  await fetch(`${WORKER_URL}/admin/users/${encodeURIComponent(email)}`, { method:'DELETE', headers: authHeaders() });
  loadAdminUsers();
}

function escHtml(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ── SCHEDULE INTERVAL ──
setInterval(() => {
  if (typeof cal2Tick === 'function') cal2Tick();
}, 60000);

// ── APP INIT ──
async function initBoard() {
  try {
    await loadState();
    renderSidebarDashTabs();
    renderActiveDash();
    renderSidebarWebTabs();
    startPolling();
  } catch (e) {
    console.error('initBoard failed', e);
    setSyncStatus('error', 'Display error');
    applyTheme();
    const grid = document.getElementById('widget-grid');
    if (grid) {
      grid.innerHTML = `<div style="padding:24px;color:var(--text2);font-size:13px">
        We hit a display error while loading your board. Open the page again to retry.
      </div>`;
    }
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  // Apply default theme immediately so page doesn't flash unstyled
  document.documentElement.setAttribute('data-theme', 'dark');
  document.documentElement.setAttribute('data-accent', 'green');

  const outlookReturn = handleOutlookReturn();
  if (!hasAccess()) {
    showLoginScreen();
    return;
  }
  showBoard();
  await initBoard();
  if (outlookReturn) {
    if (outlookReturn.status === 'connected') {
      state.outlookConnected = true;
      saveState();
    } else {
      const why = outlookReturn.reason === 'server_not_configured' ? 'the Worker is missing MS_CLIENT_SECRET'
                : outlookReturn.reason ? outlookReturn.reason : 'unknown error';
      alert('Outlook sign-in did not finish: ' + why);
    }
    refreshScheduleWidget();
  }
});

// ── KEYBOARD SHORTCUTS ──
document.addEventListener('keydown', e => {
  const ls = document.getElementById('login-screen');
  if (ls && ls.style.display !== 'none') {
    if (e.key === 'Enter') submitLogin();
    return;
  }
  if (e.target.matches('input, textarea, select')) return;
  if (e.key === 'Escape') { closeCustomize(); closeExamModal(); closeReadingEditor(); closeWebTabModal(); closeStocksEditor(); closeTabModal(); closeLibrary(); }
  if (e.key === '1') switchScreen('home',     document.querySelector('[data-screen="home"]'));
  if (e.key === ',') openCustomize();
  if (e.key === 'w') openLibrary();
});
