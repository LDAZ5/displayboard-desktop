// ── DASHBOARD TABS + WIDGET LIBRARY ──
// Home keeps its legacy data (state.widgets / gridOrder / gridSpans / freeformPositions).
// Every extra tab lives in state.tabs as:
//   { id, name, widgets: [widgetId...], gridOrder: [], gridSpans: {}, freeformPositions: {} }
// Screens are created on demand: #screen-dash-<id> > #grid-dash-<id>.
// Rendering and layout code is in screens.js (renderDash, _L, _gridEl).

let _libTarget = 'home';   // tab being edited in the library: 'home' or a tab id
let _libDirty  = false;    // library changed something -> re-render the visible dashboard on close
let _libJustAdded = null;  // last widget switched on; scrolled into view when the library closes

// ── SIDEBAR + SCREENS ──
// ── SIDEBAR + SCREENS ──
function renderSidebarDashTabs() {
  const tabs = state.tabs || [];

  const c = document.getElementById('dash-tab-buttons');
  if (c) {
    c.innerHTML = tabs.map(t => {
      const ch = ([...String(t.name).trim()][0] || '#').toUpperCase();
      const on = _curScreen === 'dash-' + t.id;
      return `<div class="nav-btn nav-btn-letter${on ? ' active' : ''}" data-screen="dash-${t.id}" title="${escHtml(t.name)}" onclick="switchScreen('dash-${t.id}',this)"><span>${escHtml(ch)}</span></div>`;
    }).join('');
  }

  const main = document.querySelector('.main-content');
  if (!main) return;
  const keep = new Set(tabs.map(t => 'screen-dash-' + t.id));
  main.querySelectorAll(':scope > .screen[data-dash]').forEach(s => { if (!keep.has(s.id)) s.remove(); });
  tabs.forEach(t => {
    const sid = 'screen-dash-' + t.id;
    if (document.getElementById(sid)) return;
    const div = document.createElement('div');
    div.className = 'screen';
    div.id = sid;
    div.setAttribute('data-dash', '1');
    div.innerHTML = `<div class="widget-grid" id="grid-dash-${t.id}"></div>`;
    main.appendChild(div);
  });

  // The tab being viewed was deleted (here or on another device)
  if (String(_curScreen).startsWith('dash-') && !tabs.some(t => 'dash-' + t.id === _curScreen)) {
    switchScreen('home', document.querySelector('[data-screen="home"]'));
  }
}

// ── TAB MODAL (create / rename) ──
function openTabModal(editId) {
  const modal = document.getElementById('tab-modal');
  const input = document.getElementById('tab-name-input');
  if (!modal || !input) return;
  if (editId) {
    const t = _tabById(editId);
    if (!t) return;
    input.value = t.name;
    modal.dataset.editId = editId;
    document.getElementById('tab-modal-title').textContent = 'Rename tab';
    document.getElementById('tab-save-btn').textContent = 'Save';
  } else {
    input.value = '';
    delete modal.dataset.editId;
    document.getElementById('tab-modal-title').textContent = 'New tab';
    document.getElementById('tab-save-btn').textContent = 'Create tab';
  }
  document.getElementById('tab-overlay').classList.add('open');
  modal.classList.add('open');
  setTimeout(() => input.focus(), 30);
}
function closeTabModal() {
  document.getElementById('tab-overlay')?.classList.remove('open');
  document.getElementById('tab-modal')?.classList.remove('open');
}
function saveTab() {
  const input = document.getElementById('tab-name-input');
  const name = input.value.trim().slice(0, 24);
  if (!name) { input.focus(); return; }
  const editId = document.getElementById('tab-modal').dataset.editId;
  state.tabs = state.tabs || [];

  if (editId) {
    const t = _tabById(editId);
    if (t) t.name = name;
    saveState(); renderSidebarDashTabs(); renderDashTabsCP(); closeTabModal();
    return;
  }

  const t = { id: uid(), name, widgets: [], gridOrder: [], gridSpans: {}, freeformPositions: {} };
  state.tabs.push(t);
  saveState(); renderSidebarDashTabs(); renderDashTabsCP(); closeTabModal();
  // Go straight to the new tab and offer the library: an empty tab is no use
  switchScreen('dash-' + t.id, document.querySelector(`[data-screen="dash-${t.id}"]`));
  openLibrary(t.id);
}
function deleteTab(id) {
  const t = _tabById(id);
  if (!t) return;
  if (!confirm(`Delete tab "${t.name}"? Its widget layout will be lost.`)) return;
  state.tabs = state.tabs.filter(x => x.id !== id);
  saveState(); renderSidebarDashTabs(); renderDashTabsCP();
}
function renderDashTabsCP() {
  const el = document.getElementById('dashtabs-list-cp');
  if (!el) return;
  const tabs = state.tabs || [];
  if (!tabs.length) { el.innerHTML = '<div style="font-size:11px;color:var(--muted)">No extra tabs yet.</div>'; return; }
  el.innerHTML = tabs.map(t => {
    const n = (t.widgets || []).length;
    return `<div class="exam-cp-item">
      <div><div class="exam-cp-name">${escHtml(t.name)}</div><div class="exam-cp-meta">${n} widget${n === 1 ? '' : 's'}</div></div>
      <div style="display:flex;gap:4px">
        <button class="exam-cp-del" onclick="openTabModal('${t.id}')" title="Rename">✎</button>
        <button class="exam-cp-del" onclick="deleteTab('${t.id}')" title="Delete">✕</button>
      </div>
    </div>`;
  }).join('');
}

// ── WIDGET LIBRARY ──
function _libTabs() {
  return [{ id: 'home', name: 'Home' }, ...(state.tabs || []).map(t => ({ id: t.id, name: t.name }))];
}
function _libHas(tid, wid) {
  if (tid === 'home') return !!state.widgets?.[wid]?.enabled;
  const t = _tabById(tid);
  return !!t && (t.widgets || []).includes(wid);
}

function openLibrary(tid) {
  _libView = 'mine';
  closeCustomize();
  if (!tid) tid = String(_curScreen).startsWith('dash-') ? _curScreen.slice(5) : 'home';
  _libTarget = tid;
  _libDirty = false;
  renderLibrary();
  document.getElementById('lib-overlay').classList.add('open');
  document.getElementById('lib-modal').classList.add('open');
}
function closeLibrary() {
  document.getElementById('lib-overlay')?.classList.remove('open');
  document.getElementById('lib-modal')?.classList.remove('open');
  if (_libDirty) {
    _libDirty = false;
    renderActiveDash();
    if (_libJustAdded) {
      const g = _isDash(_curScreen) ? _gridEl(_curScreen) : null;
      const w = g && g.querySelector(`:scope > .widget[data-widget="${_libJustAdded}"]`);
      if (w) try { w.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }); } catch {}
    }
  }
  _libJustAdded = null;
}
function libSetTarget(tid) { _libTarget = tid; renderLibrary(); }
function libNewTab() { closeLibrary(); openTabModal(); }

// Master list = WIDGET_DEFS. A widget is "shown" on a dashboard (Home or a tab) or hidden.
// Hiding only flips that flag: its saved size/position (gridSpans, gridOrder, freeformPositions)
// is kept, so bringing it back from the library puts it where it was.
function _setWidgetOn(tid, wid, on) {
  if (!WIDGET_DEFS.some(d => d.id === wid)) return false;
  if (tid === 'home') {
    state.widgets[wid] = state.widgets[wid] || { enabled: false };
    state.widgets[wid].enabled = on;
  } else {
    const t = _tabById(tid);
    if (!t) return false;
    t.widgets = t.widgets || [];
    const i = t.widgets.indexOf(wid);
    if (on && i < 0) t.widgets.push(wid);
    if (!on && i >= 0) t.widgets.splice(i, 1);
  }
  return true;
}

function libToggle(wid) {
  const turnOn = !_libHas(_libTarget, wid);
  if (!_setWidgetOn(_libTarget, wid, turnOn)) return;
  _libJustAdded = turnOn ? wid : null;
  _libDirty = true;
  saveState();
  renderLibrary();
  renderDashTabsCP();
}

// X button on a widget: hide it from the dashboard being viewed
function hideWidget(wid) {
  const tid = String(_curScreen).startsWith('dash-') ? _curScreen.slice(5) : 'home';
  if (!_setWidgetOn(tid, wid, false)) return;
  saveState();
  renderDashTabsCP();
  renderActiveDash();
}

// ── MY LIBRARY (favorites) vs MASTER LIBRARY ──
// Master library = every widget in WIDGET_DEFS. "My library" = the favorites list the picker shows
// day to day. Hiding a tile only removes it from the favorites list (it stays in the master library,
// and anything already placed on a dashboard stays put). Until the list is first edited it defaults
// to the widgets that existed before this feature, so newer widgets start out in the master library.
const LIB_DEFAULT_FAVS = ['clock', 'weather', 'countdown', 'reading', 'stocks', 'schedule', 'grocery', 'heatmap'];
let _libView = 'mine';   // 'mine' | 'master'
function _libFavs() {
  if (Array.isArray(state.libFavs)) return state.libFavs;
  return LIB_DEFAULT_FAVS.filter(id => WIDGET_DEFS.some(d => d.id === id));
}
function _isFav(wid) { return _libFavs().includes(wid); }
function libSetView(v) { _libView = v; renderLibrary(); }
function libToggleFav(wid) {
  if (!WIDGET_DEFS.some(d => d.id === wid)) return;
  const favs = [..._libFavs()];
  const i = favs.indexOf(wid);
  if (i >= 0) favs.splice(i, 1); else favs.push(wid);
  state.libFavs = favs;
  saveState();
  renderLibrary();
}

function renderLibrary() {
  const body = document.getElementById('lib-body');
  if (!body) return;
  if (!_libTabs().some(t => t.id === _libTarget)) _libTarget = 'home';
  const master = _libView === 'master';
  const imgs = state.widgetImages || {};
  const camera = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4.5" width="15" height="11" rx="2"/><circle cx="7.5" cy="9" r="1.4"/><path d="M3 14.5l4.5-3.5 3 2.2 3-3 3.5 3.3"/></svg>';
  const undo = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 5l10 10M15 5L5 15"/></svg>';
  const eyeOff = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 10s2.8-5 7.5-5 7.5 5 7.5 5-2.8 5-7.5 5-7.5-5-7.5-5z"/><circle cx="10" cy="10" r="2.2"/><path d="M3.5 3.5l13 13"/></svg>';
  const crosshair = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="10" cy="10" r="2.6"/><path d="M10 2v4M10 14v4M2 10h4M14 10h4"/></svg>';
  const thumbOf = d => imgs[d.id] ? `<img src="${escHtml(imgs[d.id])}" alt="" draggable="false"/>` : (d.preview ? d.preview() : '');
  const imgTools = d => `<button class="lib-tool" title="Set image" aria-label="Set image for ${escHtml(d.name)}" onclick="libPickImage('${d.id}')">${camera}</button>` +
    (imgs[d.id] ? `<button class="lib-tool" title="Use preview" aria-label="Use preview for ${escHtml(d.name)}" onclick="libStoreImage('${d.id}', null)">${undo}</button>` : '');

  const switcher = `<div class="lib-views">
    <button class="lib-view${master ? '' : ' active'}" onclick="libSetView('mine')">My library <span class="lib-count">${WIDGET_DEFS.filter(d => _isFav(d.id)).length}</span></button>
    <button class="lib-view${master ? ' active' : ''}" onclick="libSetView('master')">Master library <span class="lib-count">${WIDGET_DEFS.length}</span></button>
  </div>`;

  if (master) {
    const tiles = WIDGET_DEFS.map(d => {
      const fav = _isFav(d.id);
      return `<div class="lib-tile-wrap">
        <button class="lib-tile${fav ? ' on' : ''}" aria-pressed="${fav}" title="${escHtml(d.name)}: ${escHtml(d.desc || '')}" onclick="libToggleFav('${d.id}')">
          <div class="lib-thumb">${thumbOf(d)}</div>
          <span class="lib-check">✓</span>
          <div class="lib-scrim"><div class="lib-tname">${escHtml(d.name)}</div></div>
        </button>
        <div class="lib-tools">${imgTools(d)}</div>
      </div>`;
    }).join('');
    body.innerHTML = `${switcher}
      <div class="lib-sub">Every widget available. Tick one to add it to My library, untick to take it out. Dashboards are not changed.</div>
      <div class="lib-grid">${tiles}</div>`;
    return;
  }

  const chips = _libTabs().map(t =>
    `<button class="lib-tab${t.id === _libTarget ? ' active' : ''}" onclick="libSetTarget('${t.id}')">${escHtml(t.name)}</button>`
  ).join('') + `<button class="lib-tab lib-tab-new" onclick="libNewTab()">+ New tab</button>`;
  const favDefs = WIDGET_DEFS.filter(d => _isFav(d.id));
  const onCount = WIDGET_DEFS.filter(d => _libHas(_libTarget, d.id)).length;
  const hiddenN = WIDGET_DEFS.length - favDefs.length;

  const tiles = favDefs.map(d => {
    const on = _libHas(_libTarget, d.id);
    return `<div class="lib-tile-wrap">
      <button class="lib-tile${on ? ' on' : ''}" aria-pressed="${on}" title="${escHtml(d.name)}: ${escHtml(d.desc || '')}" onclick="libToggle('${d.id}')">
        <div class="lib-thumb">${thumbOf(d)}</div>
        <span class="lib-check">✓</span>
        <div class="lib-scrim"><div class="lib-tname">${escHtml(d.name)}</div></div>
      </button>
      <div class="lib-tools">
        ${imgTools(d)}
        ${on && state.layout === 'freeform' ? `<button class="lib-tool" title="Bring to center of this tab" aria-label="Bring ${escHtml(d.name)} to center" onclick="centerWidgetPrompt('${d.id}', '${_libTarget}')">${crosshair}</button>` : ''}
        <button class="lib-tool" title="Hide from My library" aria-label="Hide ${escHtml(d.name)} from My library" onclick="libToggleFav('${d.id}')">${eyeOff}</button>
      </div>
    </div>`;
  }).join('');
  const empty = `<div class="lib-empty">Nothing in My library. <button class="lib-link" onclick="libSetView('master')">Open the master library</button> to add widgets.</div>`;

  body.innerHTML = `${switcher}
    <div class="lib-tabs">${chips}</div>
    <div class="lib-sub">${onCount} widget${onCount === 1 ? '' : 's'} on this tab. Click a tile to add or remove it.${hiddenN ? ` <button class="lib-link" onclick="libSetView('master')">${hiddenN} more in the master library</button>` : ''}</div>
    <div class="lib-grid">${favDefs.length ? tiles : empty}</div>`;
}

// ── TILE IMAGES ──
// Default tile image is the widget's own preview(). A picked image is cropped to a square,
// shrunk to 192px and stored as a small JPEG in state.widgetImages so it syncs with the rest.
function libPickImage(wid) {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = 'image/*';
  inp.onchange = async () => {
    const f = inp.files && inp.files[0];
    if (!f) return;
    try { libStoreImage(wid, await _libResizeImage(f)); }
    catch { alert('Could not read that image. Try a JPG or PNG.'); }
  };
  inp.click();
}
function _libResizeImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const S = 192, c = document.createElement('canvas');
      c.width = c.height = S;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, S, S);
      const m = Math.min(img.width, img.height);
      ctx.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, S, S);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad image')); };
    img.src = url;
  });
}
function libStoreImage(wid, data) {
  state.widgetImages = state.widgetImages || {};
  if (data) state.widgetImages[wid] = data; else delete state.widgetImages[wid];
  saveState();
  renderLibrary();
}
