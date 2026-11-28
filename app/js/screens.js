// SCREEN RENDERERS

// Dashboards = Home + any tab from state.tabs ('dash-<id>'). Widgets use fixed element ids,
// so only the visible dashboard keeps live widgets; the others are emptied and rebuilt on visit.
let _curScreen = 'home';
function _isDash(n) { return n === 'home' || String(n).startsWith('dash-'); }
function _gridEl(n) {
  if (n === 'home') return document.getElementById('widget-grid');
  if (String(n).startsWith('dash-')) return document.getElementById('grid-' + n);
  return null;
}
function _tabById(id) { return (state.tabs || []).find(t => t.id === id) || null; }
// Layout store for a dashboard: Home keeps it on `state`, other tabs on the tab object (same key names).
// Freeform positions and stacking are stored per SCREEN PROFILE (phone / tablet / laptop / desktop / large),
// so each kind of screen keeps its own arrangement instead of one proportional layout stretched to all of them.
// The first time a profile is used on a dashboard it starts from the old shared layout (phone and tablet
// start from the default arrangement instead), then it is edited on its own.
// The profile is the DEVICE, worked out from the hardware (screen size, pixel ratio, platform) instead of
// from anything saved in the browser, so it survives cleared cookies, private windows and blocked storage.
// Rotating a tablet does not change it. Two computers with identical screens and platform share a layout.
function _deviceId() {
  const s = window.screen || {};
  const a = Math.max(s.width || 0, s.height || 0), b = Math.min(s.width || 0, s.height || 0);
  let plat = '';
  try { plat = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || ''; } catch {}
  return ('fp-' + a + 'x' + b + '@' + (window.devicePixelRatio || 1) + '-' + plat).replace(/[^a-zA-Z0-9@._-]/g, '');
}
function _profile() {
  return { id: _deviceId(), label: 'This device' };
}
function _profData(L) {
  const id = _profile().id;
  L.freeformProfiles = L.freeformProfiles || {};
  if (!L.freeformProfiles[id]) {
    // Drop layouts left by the earlier versions (per screen width, or random per-browser ids)
    Object.keys(L.freeformProfiles).forEach(k => { if (!k.startsWith('fp-')) delete L.freeformProfiles[k]; });
    // New device: start from the old shared layout on a big screen, from the defaults on a small one
    const seed = (window.innerWidth || 1200) < 1000;
    L.freeformProfiles[id] = {
      pos: seed ? {} : JSON.parse(JSON.stringify(L.freeformPositions || {})),
      z:   seed ? {} : JSON.parse(JSON.stringify(L.zOrder || {})),
    };
  }
  return L.freeformProfiles[id];
}
function _L(n) {
  n = n || _curScreen;
  const L = (n === 'home' ? state : _tabById(String(n).slice(5))) || state;
  L.gridOrder = L.gridOrder || [];
  L.gridSpans = L.gridSpans || {};
  L.freeformPositions = L.freeformPositions || {};
  L.zOrder = L.zOrder || {};
  // View onto the dashboard where freeformPositions / zOrder resolve to the current screen profile
  return new Proxy(L, {
    get(t, k) {
      if (k === 'freeformPositions') return _profData(t).pos;
      if (k === 'zOrder') return _profData(t).z;
      return t[k];
    },
  });
}

// Clear the arrangement of the current screen profile on the dashboard being viewed
function resetScreenLayout() {
  const p = _profile();
  if (!confirm('Reset this tab to the default arrangement on this device? Your other devices are not changed.')) return;
  const L = _L();
  const d = _profData(L);
  d.pos = {}; d.z = {};
  saveState();
  renderActiveDash();
}

function switchScreen(name, btn) {
  _curScreen = name;
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('.nav-btn[data-screen]').forEach(b => b.classList.remove('active'));
  const screen = document.getElementById('screen-' + name);
  if (screen) screen.classList.add('active');
  if (btn) btn.classList.add('active');
  const keepGrid = _gridEl(name);
  document.querySelectorAll('.screen .widget-grid').forEach(g => { if (g !== keepGrid) g.innerHTML = ''; });
  if (_isDash(name)) renderDash(name);
}

// GLOBAL DRAG/RESIZE
let _op = null;

function _clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function _getFreeformCanvas() {
  return _gridEl(_curScreen);
}

function _getFreeformWidth() {
  const grid = _getFreeformCanvas();
  return Math.max(180, grid?.clientWidth || window.innerWidth || 0);
}

function _updateFreeformCanvasSize() {
  if (state.layout !== 'freeform') return;
  const grid = _getFreeformCanvas();
  if (!grid) return;

  let maxBottom = grid.parentElement?.clientHeight || window.innerHeight;
  grid.querySelectorAll('.widget').forEach(el => {
    const top = parseInt(el.style.top) || 0;
    maxBottom = Math.max(maxBottom, top + (el.offsetHeight || 0) + 28);
  });
  grid.style.minHeight = maxBottom + 'px';
}

function _onPointerMove(e) {
  if (!_op) return;
  if (_op.pointerId != null && e.pointerId !== _op.pointerId) return;

  const dx = e.clientX - _op.sx;
  const dy = e.clientY - _op.sy;

  if (state.layout !== 'freeform') { _gridMove(e, dx, dy); return; }

  if (_op.type === 'drag') {
    const maxLeft = Math.max(0, _getFreeformWidth() - (_op.el.offsetWidth || _op.sw || 0));
    _op.el.style.left = _clamp(_op.sl + dx, 0, maxLeft) + 'px';
    _op.el.style.top = Math.max(0, _op.st + dy) + 'px';
  } else {
    const dir = _op.dir;
    const gridWidth = _getFreeformWidth();
    let nw = _op.sw;
    let nh = _op.sh;
    let nl = _op.sl;
    let nt = _op.st;

    if (dir.includes('e')) nw = _clamp(_op.sw + dx, 180, Math.max(180, gridWidth - _op.sl));
    if (dir.includes('s')) nh = Math.max(140, _op.sh + dy);
    if (dir.includes('w')) {
      const right = _op.sl + _op.sw;
      nl = _clamp(_op.sl + dx, 0, Math.max(0, right - 180));
      nw = right - nl;
    }
    if (dir.includes('n')) {
      const bottom = _op.st + _op.sh;
      nt = _clamp(_op.st + dy, 0, Math.max(0, bottom - 140));
      nh = bottom - nt;
    }

    if (nl + nw > gridWidth) nw = Math.max(180, gridWidth - nl);

    _op.el.style.width = nw + 'px';
    _op.el.style.height = nh + 'px';
    _op.el.style.left = nl + 'px';
    _op.el.style.top = nt + 'px';
  }

  _updateFreeformCanvasSize();
}

function _onPointerUp(e) {
  if (!_op) return;
  if (_op.pointerId != null && e.pointerId !== _op.pointerId) return;

  _op.el.classList.remove('dragging');
  document.body.style.userSelect = '';
  document.body.style.cursor = '';

  if (state.layout !== 'freeform') { _gridUp(); return; }

  const L = _L();
  const dropped = _clampRect({
    left: parseInt(_op.el.style.left) || 0,
    top: parseInt(_op.el.style.top) || 0,
    width: _op.el.offsetWidth || 280,
    height: _op.el.offsetHeight || 200,
  });
  // Overlap is allowed: the widget stays exactly where it was dropped or resized (kept inside the canvas).
  const fitted = dropped;
  _op.el.style.left = fitted.left + 'px';
  _op.el.style.top = fitted.top + 'px';
  _op.el.style.width = fitted.width + 'px';
  _op.el.style.height = fitted.height + 'px';
  L.freeformPositions[_op.widgetId] = _serializePos(fitted);
  saveState();
  try { _op.el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch {}
  _op = null;
  _updateFreeformCanvasSize();
}

// GRID MODE: drag = reorder, resize = change column/row span
function _gridMove(e, dx, dy) {
  const el = _op.el;
  const grid = el.parentElement;
  if (_op.type === 'drag') {
    el.style.pointerEvents = 'none';
    const under = document.elementFromPoint(e.clientX, e.clientY)?.closest('.widget');
    el.style.pointerEvents = '';
    if (under && under !== el && under.parentElement === grid) {
      const r = under.getBoundingClientRect();
      const after = (e.clientY - r.top) / r.height + (e.clientX - r.left) / r.width > 1;
      grid.insertBefore(el, after ? under.nextSibling : under);
    }
    return;
  }
  const cols = _gridCols(grid);
  const cs = getComputedStyle(grid);
  const gap = parseFloat(cs.columnGap) || 12;
  const colW = (grid.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - gap * (cols - 1)) / cols;
  const rowH = 200 + gap;
  let c = Math.round((_op.sw + (_op.dir.includes('e') ? dx : 0) + gap) / (colW + gap));
  let r = Math.round((_op.sh + (_op.dir.includes('s') ? dy : 0) + gap) / rowH);
  c = _clamp(c, 1, cols);
  r = _clamp(r, 1, 4);
  el.style.gridColumn = `span ${c}`;
  el.style.gridRow = `span ${r}`;
  _op.span = { c, r };
}

function _gridUp() {
  const el = _op.el;
  const L = _L();
  if (_op.type === 'drag') {
    L.gridOrder = [...el.parentElement.querySelectorAll(':scope > .widget')].map(w => w.dataset.widget);
  } else if (_op.span) {
    L.gridSpans[_op.widgetId] = _op.span;
  }
  saveState();
  _op = null;
}

let _rzTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(_rzTimer);
  _rzTimer = setTimeout(() => {
    if (_op || state.layout !== 'freeform') return;
    if (_isDash(_curScreen)) renderDash(_curScreen);
  }, 200);
});

window.addEventListener('pointermove', _onPointerMove);
window.addEventListener('pointerup', _onPointerUp);
window.addEventListener('pointercancel', _onPointerUp);

// HOME / DASHBOARD TABS
// Widget registry. The widget library (library.js) lists whatever is in here:
// to add a widget, add one entry plus a _WIDGET_BASE / _DEF_POS size, and a DEFAULT_STATE.widgets key.
// Each entry has preview(): a miniature of the widget used as the default library tile image.
const WIDGET_DEFS = [
  { id: 'clock',     name: 'Clock',               desc: 'Time, seconds and date',                          cls: '',      fn: renderClockWidget,
    preview: () => `<div class="lp lp-c"><div class="lp-time">10:42</div><div class="lp-sub">Saturday, Oct 10</div></div>` },
  { id: 'weather',   name: 'Weather',             desc: 'Current conditions, hourly and 5-day forecast',   cls: 'w4 h3', fn: renderWeatherWidget,
    preview: () => `<div class="lp lp-c"><div class="lp-ico">${typeof _wxIcon === 'function' ? _wxIcon(2, 1) : ''}</div><div class="lp-time lp-sm">72°F</div></div>` },
  { id: 'countdown', name: 'Exam countdown',      desc: 'Days left until each exam date',                  cls: '',      fn: renderCountdownWidget,
    preview: () => `<div class="lp lp-c"><div class="lp-time lp-amber">14</div><div class="lp-sub">days left</div></div>` },
  { id: 'reading',   name: 'Reading progress',    desc: 'Chapter checklist and progress by exam',          cls: 'h2',    fn: renderReadingWidget,
    preview: () => `<div class="lp"><div class="lp-bar"><i style="width:60%"></i></div>
      <div class="lp-row"><b class="on"></b><span></span></div><div class="lp-row"><b class="on"></b><span></span></div><div class="lp-row"><b></b><span></span></div></div>` },
  { id: 'stocks',    name: 'Stocks & ETFs',       desc: 'Watchlist with prices, sparklines and volume',    cls: 'w4 h2', fn: renderStocksWidget,
    preview: () => `<div class="lp lp-c"><svg class="lp-spark" viewBox="0 0 64 24" preserveAspectRatio="none"><polyline points="0,19 10,15 18,17 28,9 38,12 48,5 64,7" fill="none" stroke="#22c55e" stroke-width="1.8" stroke-linejoin="round"/></svg><div class="lp-sub"><b style="color:#22c55e">+0.8%</b></div></div>` },
  { id: 'schedule',  name: 'Outlook calendar',    desc: 'Outlook calendar: month, 3-day and 7-day views with a scrolling 24-hour day', cls: 'w4 h3',      fn: renderScheduleMini,
    preview: () => `<div class="lp"><div class="lp-ev"><i></i><span></span></div><div class="lp-ev"><i></i><span style="width:70%"></span></div><div class="lp-ev"><i></i><span style="width:85%"></span></div></div>` },
  { id: 'heatmap',   name: 'Market heat map',     desc: 'Heat map of US stocks by market cap and 1-day move; switch to any sector', cls: 'w4 h3', fn: renderHeatmapWidget,
    preview: () => `<div class="lp lp-hm"><i style="grid-area:a;background:#2f9e4f"></i><i style="grid-area:b;background:#f63538"></i><i style="grid-area:c;background:#414554"></i><i style="grid-area:d;background:#30cc5a"></i><i style="grid-area:e;background:#8b444e"></i><i style="grid-area:f;background:#3a6b50"></i></div>` },
  { id: 'portfolio', name: 'My portfolio',       desc: 'Your holdings as a heat map sized by value, coloured by gain or loss; hover for the 3-day chart', cls: 'w4 h3', fn: renderPortfolioWidget,
    preview: () => `<div class="lp lp-hm"><i style="grid-area:a;background:#30cc5a"></i><i style="grid-area:b;background:#2f9e4f"></i><i style="grid-area:c;background:#8b444e"></i><i style="grid-area:d;background:#3a6b50"></i><i style="grid-area:e;background:#f63538"></i><i style="grid-area:f;background:#414554"></i></div>` },
  { id: 'gym',        name: 'Gym days',            desc: 'Gym days from Garmin Connect (or tap to mark): month grid, weekly goal and week streak', cls: 'w2 h3', fn: renderGymWidget,
    preview: () => `<div class="lp lp-hm"><i style="grid-area:a;background:#2f9e4f"></i><i style="grid-area:b;background:#414554"></i><i style="grid-area:c;background:#2f9e4f"></i><i style="grid-area:d;background:#414554"></i><i style="grid-area:e;background:#30cc5a"></i><i style="grid-area:f;background:#414554"></i></div>` },
  { id: 'grocery',   name: 'Grocery / inventory', desc: 'Low-stock alerts across both stores. Coming soon.', cls: '',    fn: renderGroceryWidget,
    preview: () => `<div class="lp lp-c"><div class="lp-ico"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h2l2 9h9l2-6H5"/><circle cx="8" cy="16" r="1"/><circle cx="14" cy="16" r="1"/></svg></div></div>` },
  { id: 'rotator',   name: 'Rotating widget',     desc: 'Cycles through the widgets you pick, changing at an interval you set', cls: 'w2 h2', fn: renderRotatorWidget,
    preview: () => `<div class="lp lp-c"><div class="lp-ico"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M16.5 8A6.5 6.5 0 005 5.5L3.5 7M3.5 3.5V7H7M3.5 12A6.5 6.5 0 0015 14.5l1.5-1.5M16.5 16.5V13H13"/></svg></div><div class="lp-sub">rotates</div></div>` },
];

function _dashDefs(name) {
  if (name === 'home') return WIDGET_DEFS.filter(d => state.widgets?.[d.id]?.enabled);
  const t = _tabById(String(name).slice(5));
  if (!t) return [];
  return (t.widgets || []).map(id => WIDGET_DEFS.find(d => d.id === id)).filter(Boolean);
}

// Kept for older call sites; always means "redraw whichever dashboard is showing"
function renderHome() { renderActiveDash(); }
function renderActiveDash() { if (_isDash(_curScreen)) renderDash(_curScreen); }

function renderDash(name) {
  name = name || _curScreen;
  if (!_isDash(name)) return;
  const grid = _gridEl(name);
  if (!grid) return;
  const L = _L(name);
  const home = name === 'home';
  grid.innerHTML = '';
  const freeform = state.layout === 'freeform';
  grid.className = 'widget-grid' + (freeform ? ' freeform' : '');
  if (freeform) {
    grid.style.cssText = 'display:block;position:relative;width:100%;height:100%;min-height:100%;overflow-x:hidden;overflow-y:auto;';
  } else {
    grid.style.cssText = '';
  }

  let defs = _dashDefs(name);
  if (!freeform) {
    const order = L.gridOrder || [];
    defs = defs.map((d, i) => [d, i]).sort(([a, ia], [b, ib]) => {
      const oa = order.indexOf(a.id), ob = order.indexOf(b.id);
      return ((oa < 0 ? 999 : oa) - (ob < 0 ? 999 : ob)) || (ia - ib);
    }).map(x => x[0]);
  }

  if (!defs.length) {
    grid.innerHTML = `<div class="dash-empty">
      <div class="dash-empty-t">Nothing on this tab yet</div>
      <div class="dash-empty-s">Add widgets from the library to build it.</div>
      <button class="btn-primary" onclick="openLibrary()">Open widget library</button>
    </div>`;
    return;
  }

  const _placed = [];
  let _migrated = false;
  defs.forEach(def => {
    const div = document.createElement('div');
    div.className = `widget scaled ${def.cls}`;
    div.setAttribute('data-widget', def.id);
    const inner = document.createElement('div');
    inner.className = 'w-inner';
    div.appendChild(inner);
    if (freeform) {
      const saved = L.freeformPositions[def.id];
      const base = saved ? _resolvePos(saved) : (home ? _defPos(def.id) : _autoPos(_defPos(def.id), _placed));
      let pos = saved ? _clampRect(base) : _fitPos(base, _placed);   // saved layouts may overlap
      if (saved && saved.hf == null) { L.freeformPositions[def.id] = _serializePos(pos); _migrated = true; }
      if (!saved) {
        // A widget with no saved spot (just added, or new on this device) must never start off screen
        const v = _inView(pos, grid, _placed);
        if (v !== pos) { pos = v; L.freeformPositions[def.id] = _serializePos(pos); _migrated = true; }
      }
      _placed.push(pos);
      div.style.cssText = `position:absolute;left:${pos.left}px;top:${pos.top}px;width:${pos.width}px;height:${pos.height}px;box-sizing:border-box;`;
      if (L.zOrder[def.id]) div.style.zIndex = L.zOrder[def.id];
      div.addEventListener('pointerdown', () => _raiseWidget(div, def.id), true);   // last one touched sits on top
    } else {
      _applySpan(div, def, grid, L);
    }

    grid.appendChild(div);
    try {
      def.fn(div);
    } catch (e) {
      console.error(`Widget render failed: ${def.id}`, e);
      inner.innerHTML = `<div class="widget-label"><span class="dot"></span>${def.id}</div>
        <div style="font-size:12px;color:var(--muted);margin-top:10px">This widget could not load.</div>`;
    }
    _watchScale(div, def.id);
    // Renderers replace innerHTML, which destroys handles. Attach AFTER render and
    // re-attach whenever a later re-render (countdown, stocks, schedule, ...) wipes them.
    _ensureChrome(div, def.id);
    new MutationObserver(() => _ensureChrome(div, def.id)).observe(div, { childList: true });
  });

  if (freeform) _updateFreeformCanvasSize();
  if (_migrated) saveState();
}

// PROPORTIONAL SCALING
// Each widget is laid out at a fixed "design size" (_WIDGET_BASE). Whatever size the widget
// actually is, its content is rendered at that design size and uniformly scaled to fit, so
// shrinking a widget shrinks everything inside it (text, icons, spacing) in the same proportion.
const _WIDGET_BASE = {
  clock:     { w: 260, h: 200 },
  weather:   { w: 960, h: 620 },
  countdown: { w: 280, h: 200 },
  reading:   { w: 280, h: 420 },
  stocks:    { w: 760, h: 360 },
  schedule:  { w: 1000, h: 560 },
  grocery:   { w: 260, h: 200 },
  heatmap:   { w: 900, h: 560 },
  portfolio: { w: 900, h: 560 },
  gym:       { w: 440, h: 520 },
  rotator:   { w: 400, h: 300 },   // the widget it shows is scaled separately inside it
};

function _applyScale(el, id) {
  const inner = el.querySelector(':scope > .w-inner');
  if (!inner) return;
  const W = el.clientWidth, H = el.clientHeight;
  if (!W || !H) return;
  const b = _WIDGET_BASE[id] || { w: 280, h: 200 };
  const s = _clamp(Math.min(W / b.w, H / b.h), 0.15, 6);
  inner.style.width = (W / s) + 'px';
  inner.style.height = (H / s) + 'px';
  inner.style.transform = `scale(${s})`;
}

function _watchScale(el, id) {
  _applyScale(el, id);
  if (typeof ResizeObserver === 'undefined') return;
  new ResizeObserver(() => _applyScale(el, id)).observe(el);
}

const _DEF_POS = {
  weather:   { left: 14,  top: 14,  width: 960, height: 620 },
  clock:     { left: 14,  top: 650, width: 260, height: 200 },
  countdown: { left: 290, top: 650, width: 280, height: 200 },
  grocery:   { left: 586, top: 650, width: 260, height: 200 },
  reading:   { left: 14,  top: 866, width: 280, height: 420 },
  stocks:    { left: 310, top: 866, width: 760, height: 360 },
  schedule:  { left: 310, top: 1242, width: 760, height: 440 },
  heatmap:   { left: 14,  top: 1560, width: 1060, height: 600 },
  portfolio: { left: 14,  top: 2176, width: 1060, height: 600 },
  gym:       { left: 1086, top: 866, width: 400, height: 470 },
  rotator:   { left: 120, top: 80,   width: 560,  height: 400 },
};

const _FREE_REF_W = 1100;   // canvas width the default positions above were laid out for
function _defPos(id) {
  const p = _DEF_POS[id] || { left: 20, top: 20, width: 280, height: 200 };
  const k = _getFreeformWidth() / _FREE_REF_W;
  return { left: Math.round(p.left * k), top: Math.round(p.top * k), width: Math.round(p.width * k), height: Math.round(p.height * k) };
}

// Freeform default for tabs other than Home: Home's _DEF_POS coordinates assume all seven widgets
// are present, so a smaller set would float with gaps. Place each at the first free spot instead.
function _autoPos(size, placed) {
  const W = _getFreeformWidth() - 28;
  const w = Math.min(size.width, W);
  const cands = [{ left: 14, top: 14 }];
  placed.forEach(p => {
    cands.push({ left: p.left + p.width + 12, top: p.top });
    cands.push({ left: 14, top: p.top + p.height + 12 });
  });
  cands.sort((a, b) => a.top - b.top || a.left - b.left);
  for (const c of cands) {
    const pos = { left: c.left, top: c.top, width: w, height: size.height };
    if (pos.left + pos.width > W + 14) continue;
    if (!placed.some(o => _rectsOverlap(pos, o))) return pos;
  }
  const bottom = placed.reduce((m, p) => Math.max(m, p.top + p.height + 12), 14);
  return { left: 14, top: bottom, width: w, height: size.height };
}

function _ensureChrome(el, widgetId) {
  if (el.querySelector(':scope > .widget-drag-handle')) return;
  const hide = document.createElement('button');
  hide.className = 'widget-hide-btn';
  hide.type = 'button';
  hide.title = 'Hide widget (bring it back from the widget library)';
  hide.setAttribute('aria-label', 'Hide widget');
  hide.innerHTML = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
  hide.addEventListener('pointerdown', e => e.stopPropagation());
  hide.addEventListener('click', e => { e.stopPropagation(); hideWidget(widgetId); });
  el.appendChild(hide);
  const handle = document.createElement('div');
  handle.className = 'widget-drag-handle';
  handle.innerHTML = '<svg viewBox="0 0 16 16" fill="none"><circle cx="5" cy="5" r="1.2" fill="currentColor"/><circle cx="11" cy="5" r="1.2" fill="currentColor"/><circle cx="5" cy="8" r="1.2" fill="currentColor"/><circle cx="11" cy="8" r="1.2" fill="currentColor"/><circle cx="5" cy="11" r="1.2" fill="currentColor"/><circle cx="11" cy="11" r="1.2" fill="currentColor"/></svg>';
  el.appendChild(handle);
  _bindDrag(el, handle, widgetId);
  _bindResize(el, widgetId);
}

// STACKING: whichever widget you touched last is on top. Order is saved per dashboard.
function _raiseWidget(el, id) {
  if (state.layout !== 'freeform') return;
  const z = _L().zOrder;
  const max = Math.max(0, ...Object.values(z));
  if (z[id] && z[id] === max) return;
  z[id] = max + 1;
  _compactZ(el.parentElement, _L());
  el.style.zIndex = z[id];
  saveState();
}
// Keep stack numbers small (they must stay below the sidebar and modals): renumber 1..n in the same order
function _compactZ(grid, L) {
  const z = (L || _L()).zOrder;
  if (Math.max(0, ...Object.values(z)) <= 30) return;
  Object.keys(z).sort((a, b) => z[a] - z[b]).forEach((k, i) => {
    z[k] = i + 1;
    const w = grid && grid.querySelector(`:scope > .widget[data-widget="${k}"]`);
    if (w) w.style.zIndex = z[k];
  });
}

// BRING A WIDGET BACK TO THE CENTER (used from the widget library, with a confirmation window)
// tid = dashboard the library is editing: 'home' or a tab id.
function centerWidgetPrompt(wid, tid) {
  closeCenterPrompt();
  const def = WIDGET_DEFS.find(d => d.id === wid);
  const name = def ? def.name : 'this widget';
  const tabName = tid === 'home' ? 'Home' : (_tabById(tid)?.name || 'this tab');
  const ov = document.createElement('div');
  ov.id = 'cc-overlay';
  ov.className = 'cc-overlay';
  ov.innerHTML = `<div class="cc-modal" role="dialog" aria-modal="true" aria-labelledby="cc-title">
    <div class="cc-title" id="cc-title">Move to center?</div>
    <div class="cc-text">Move <b>${escHtml(name)}</b> to the center of the <b>${escHtml(tabName)}</b> tab. It is raised on top of anything already there.</div>
    <div class="cc-actions">
      <button type="button" class="cc-btn" data-act="cancel">Cancel</button>
      <button type="button" class="cc-btn cc-primary" data-act="ok">Move to center</button>
    </div>
  </div>`;
  ov.addEventListener('click', e => {
    if (e.target === ov || e.target.dataset.act === 'cancel') closeCenterPrompt();
    else if (e.target.dataset.act === 'ok') { closeCenterPrompt(); centerWidget(wid, tid); }
  });
  document.body.appendChild(ov);
  ov.querySelector('.cc-primary').focus();
}
function closeCenterPrompt() { document.getElementById('cc-overlay')?.remove(); }
document.addEventListener('keydown', e => {
  if (!document.getElementById('cc-overlay')) return;
  if (e.key === 'Escape') { e.stopPropagation(); closeCenterPrompt(); }
}, true);

function centerWidget(wid, tid) {
  if (state.layout !== 'freeform') return;
  const name = !tid ? _curScreen : (tid === 'home' ? 'home' : 'dash-' + tid);
  if (!_isDash(name)) return;
  const L = _L(name);
  const onTab = _dashDefs(name).map(d => d.id);
  if (!onTab.includes(wid)) return;
  const grid = name === _curScreen ? _gridEl(name) : null;       // live only if that tab is showing
  const el = grid && grid.querySelector(`:scope > .widget[data-widget="${wid}"]`);
  const saved = L.freeformPositions[wid];
  const size = el ? { width: el.offsetWidth, height: el.offsetHeight } : (saved ? _resolvePos(saved) : _defPos(wid));
  const w = size.width, h = size.height;
  const target = _clampRect({
    left: (_getFreeformWidth() - w) / 2,
    top: grid ? (grid.scrollTop || 0) + (grid.clientHeight - h) / 2 : (window.innerHeight - h) / 2,
    width: w, height: h,
  });
  const fitted = target;   // overlap is allowed, so it goes exactly to the center
  L.freeformPositions[wid] = _serializePos(fitted);
  const zmax = Math.max(0, ...Object.values(L.zOrder));
  L.zOrder[wid] = zmax + 1;
  _compactZ(grid, L);
  saveState();
  if (el) {
    el.style.zIndex = L.zOrder[wid];
    el.style.transition = 'left 0.25s ease, top 0.25s ease';
    el.style.left = fitted.left + 'px';
    el.style.top = fitted.top + 'px';
    setTimeout(() => { el.style.transition = ''; }, 300);
    _updateFreeformCanvasSize();
  }
}

// PROPORTIONAL LAYOUT: every position and size is stored as a fraction of the canvas WIDTH
// (lf, tf, wf, hf), so the whole board keeps its shape and scales with the screen. Older entries
// (px top/height, or px only) still load; they are converted to fractions at the current screen
// size the first time the dashboard renders.
function _resolvePos(p) {
  const W = _getFreeformWidth();
  if (p.hf != null) return { left: Math.round(p.lf * W), top: Math.round(p.tf * W), width: Math.round(p.wf * W), height: Math.round(p.hf * W) };
  if (p.wf == null) return { ...p };
  return { left: Math.round(p.lf * W), top: p.top, width: Math.round(p.wf * W), height: p.height };
}

function _serializePos(p) {
  const W = _getFreeformWidth();
  return { lf: +(p.left / W).toFixed(5), tf: +(p.top / W).toFixed(5), wf: +(p.width / W).toFixed(5), hf: +(p.height / W).toFixed(5) };
}

function _rectsOverlap(a, b) {
  return a.left < b.left + b.width + 12 && a.left + a.width + 12 > b.left &&
         a.top < b.top + b.height + 12 && a.top + a.height + 12 > b.top;
}

// Keep a rect inside the canvas (no collision handling)
function _clampRect(p) {
  const W = _getFreeformWidth() - 28;
  const pos = { ...p };
  pos.width = _clamp(pos.width || 280, 60, W);
  pos.height = Math.max(60, pos.height || 200);
  pos.left = _clamp(pos.left || 0, 0, Math.max(0, W + 14 - pos.width));
  pos.top = Math.max(0, pos.top || 0);
  return pos;
}

// Nearest non-overlapping spot to p: tries the sides of every other widget (and the spot the drag
// started from) and takes the closest one. Falls back to the start spot, then to pushing below.
function _fitNearest(p, others, start) {
  if (!others.some(o => _rectsOverlap(p, o))) return p;
  const cands = [];
  const add = (l, t) => cands.push(_clampRect({ left: l, top: t, width: p.width, height: p.height }));
  others.forEach(o => {
    const g = 12;
    add(o.left + o.width + g, p.top); add(o.left - p.width - g, p.top);
    add(p.left, o.top + o.height + g); add(p.left, o.top - p.height - g);
    add(o.left + o.width + g, o.top); add(o.left - p.width - g, o.top);
  });
  if (start) cands.push(_clampRect(start));
  const free = cands.filter(c => !others.some(o => _rectsOverlap(c, o)));
  if (free.length) {
    const d = c => Math.hypot(c.left - p.left, c.top - p.top);
    return free.reduce((a, b) => (d(b) < d(a) ? b : a));
  }
  return _fitPos(p, others);
}

// Keep a first-time widget inside the part of the canvas you can see right now.
// Returns p itself when it already is; otherwise a spot in view (free if there is one, else overlapping).
function _inView(p, grid, placed) {
  const vTop = (grid && grid.scrollTop) || 0;
  const vH = (grid && grid.clientHeight) || window.innerHeight || 600;
  const vBot = vTop + vH - 12;
  if (p.top >= vTop && p.top + Math.min(p.height, vH * 0.5) <= vBot) return p;
  const h = Math.min(p.height, Math.max(120, vH - 24));
  const base = { left: p.left, top: vTop + 12, width: p.width, height: h };
  const cands = [base];
  placed.forEach(o => {
    cands.push({ ...base, left: o.left + o.width + 12, top: Math.max(vTop + 12, o.top) });
    cands.push({ ...base, left: o.left, top: o.top + o.height + 12 });
    cands.push({ ...base, left: o.left - p.width - 12, top: Math.max(vTop + 12, o.top) });
  });
  for (const c0 of cands) {
    const c = _clampRect(c0);
    if (c.top >= vTop && c.top + Math.min(c.height, vH * 0.5) <= vBot && !placed.some(o => _rectsOverlap(c, o))) return c;
  }
  // No free spot in view: center it in view (overlap is allowed; drag it wherever you like)
  return _clampRect({ left: (_getFreeformWidth() - base.width) / 2, top: vTop + Math.max(12, (vH - h) / 2), width: base.width, height: h });
}

// Clamp to canvas width and push below anything it collides with
function _fitPos(p, placed) {
  const W = _getFreeformWidth() - 28;
  const pos = { ...p };
  pos.width = _clamp(pos.width || 280, 60, W);
  pos.height = Math.max(60, pos.height || 200);
  pos.left = _clamp(pos.left || 0, 0, Math.max(0, W + 14 - pos.width));
  pos.top = Math.max(0, pos.top || 0);
  let hit;
  while ((hit = placed.find(o => _rectsOverlap(pos, o)))) pos.top = hit.top + hit.height + 12;
  return pos;
}

function _gridCols(grid) {
  return Math.max(1, getComputedStyle(grid).gridTemplateColumns.split(' ').length);
}

function _defSpan(def) {
  return { c: def.cls.includes('w4') ? 4 : def.cls.includes('w2') ? 2 : 1, r: def.cls.includes('h3') ? 3 : def.cls.includes('h2') ? 2 : 1 };
}

function _applySpan(el, def, grid, L) {
  const sp = (L || state).gridSpans?.[def.id] || _defSpan(def);
  const cols = grid ? _gridCols(grid) : 4;
  el.style.gridColumn = `span ${Math.min(sp.c, cols)}`;
  el.style.gridRow = `span ${sp.r}`;
}

function _bindDrag(el, handle, widgetId) {
  handle.style.cursor = 'grab';
  handle.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch' && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    try { handle.setPointerCapture(e.pointerId); } catch {}
    el.classList.add('dragging');
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'grabbing';
    _op = {
      type: 'drag', el, widgetId, pointerId: e.pointerId,
      sx: e.clientX, sy: e.clientY,
      sl: parseInt(el.style.left) || 0, st: parseInt(el.style.top) || 0,
      sw: el.offsetWidth, sh: el.offsetHeight,
    };
  });
}

function _bindResize(el, widgetId) {
  const cursors = { n:'n-resize', s:'s-resize', e:'e-resize', w:'w-resize', ne:'ne-resize', nw:'nw-resize', se:'se-resize', sw:'sw-resize' };
  Object.keys(cursors).forEach(dir => {
    const h = document.createElement('div');
    h.className = `rh rh-${dir}`;
    el.appendChild(h);
    h.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'touch' && e.button !== 0) return;
      if (state.layout !== 'freeform' && !['e', 's', 'se'].includes(dir)) return;
      e.preventDefault();
      e.stopPropagation();
      try { h.setPointerCapture(e.pointerId); } catch {}
      el.classList.add('dragging');
      document.body.style.userSelect = 'none';
      document.body.style.cursor = cursors[dir];
      _op = {
        type: 'resize', el, widgetId, dir, pointerId: e.pointerId,
        sx: e.clientX, sy: e.clientY,
        sw: el.offsetWidth, sh: el.offsetHeight,
        sl: parseInt(el.style.left) || 0, st: parseInt(el.style.top) || 0,
      };
    });
  });
}
