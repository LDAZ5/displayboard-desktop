// ── ROTATING WIDGET ──
// One widget slot that cycles through other widgets on a timer.
// Per dashboard (Home or a tab) settings live in state.rotators[<dashboard>]:
//   { interval: seconds, widgets: [widgetId...] (in display order), pauseHover: bool }
// The widget's size is set the normal way (drag the edges / handle). Whatever it is showing is
// rendered at that widget's own design size and scaled to fit, same as every other widget.
// Must load AFTER widgets.js and BEFORE screens.js (screens.js registers renderRotatorWidget).

const ROT_MIN_SEC = 3;
const ROT_DEFAULT_IDS = ['clock', 'weather', 'stocks', 'heatmap'];
const _rotTimers = {};   // dashboard key -> timeout id
const _rotIdx = {};      // dashboard key -> index being shown (survives re-renders)
let _rotEditKey = 'home';
let _rotDraft = null;

(function injectRotatorCSS() {
  const s = document.createElement('style');
  s.textContent = `
  .rot-host { position:absolute; inset:0; overflow:hidden; border-radius:inherit; transition:opacity .22s ease; }
  .rot-host > .w-inner { position:absolute; top:0; left:0; padding:16px; box-sizing:border-box; transform-origin:0 0; }
  .rot-host[data-widget="weather"] { background:var(--bg); }
  .rot-host[data-widget="weather"] > .w-inner { padding:14px; background:var(--bg); border-radius:14px; }
  .rot-msg { padding:18px; font-size:12px; color:var(--muted); line-height:1.6; }
  .rot-ctl { position:absolute; z-index:24; display:flex; align-items:center; gap:6px; }
  .rot-dots { left:50%; bottom:8px; transform:translateX(-50%); padding:4px 8px; border-radius:999px; background:rgba(0,0,0,.35); }
  .rot-dot { width:7px; height:7px; border-radius:50%; background:var(--muted); opacity:.55; border:0; padding:0; cursor:pointer; }
  .rot-dot.on { background:var(--accent); opacity:1; }
  .rot-gear { left:8px; bottom:6px; width:26px; height:26px; justify-content:center; border-radius:8px; border:0; cursor:pointer;
    background:rgba(0,0,0,.35); color:var(--text2, var(--text)); opacity:0; transition:opacity .15s; padding:0; }
  .rot-gear svg { width:15px; height:15px; }
  .widget:hover .rot-gear, .rot-gear:focus-visible { opacity:1; }
  @media (hover:none) { .rot-gear { opacity:.7; } }
  .rot-row { display:flex; align-items:center; gap:8px; padding:7px 8px; border:0.5px solid var(--border2); border-radius:8px; margin-bottom:6px; background:var(--surface2); }
  .rot-row.off { opacity:.55; }
  .rot-row input[type=checkbox] { width:auto; margin:0; accent-color:var(--accent); }
  .rot-row .rot-name { flex:1; font-size:13px; color:var(--text); }
  .rot-mv { background:transparent; border:0.5px solid var(--border2); color:var(--muted); border-radius:6px; width:26px; height:26px; cursor:pointer; font-size:12px; }
  .rot-mv:disabled { opacity:.3; cursor:default; }
  .rot-time { display:flex; gap:8px; }
  .rot-time input { flex:1; } .rot-time select { width:110px; }
  .rot-chk { display:flex; align-items:center; gap:8px; font-size:12px; color:var(--text2, var(--text)); margin:2px 0 14px; text-transform:none; letter-spacing:0; }
  .rot-chk input { width:auto; margin:0; accent-color:var(--accent); }
  `;
  document.head.appendChild(s);
})();

// Which dashboard a rotator element sits on: 'home' or 'dash-<tabId>'
function _rotKey(el) {
  const id = (el && el.parentElement && el.parentElement.id) || '';
  return id === 'widget-grid' ? 'home' : id.replace(/^grid-/, '') || 'home';
}
function _rotChoices() { return WIDGET_DEFS.filter(d => d.id !== 'rotator'); }
function _rotCfg(key) {
  const c = (state.rotators && state.rotators[key]) || {};
  const valid = new Set(_rotChoices().map(d => d.id));
  const widgets = (Array.isArray(c.widgets) ? c.widgets : ROT_DEFAULT_IDS).filter(id => valid.has(id));
  return {
    interval: Math.max(ROT_MIN_SEC, Number(c.interval) || 10),
    widgets,
    pauseHover: c.pauseHover !== false,
  };
}

// ── RENDER ──
function renderRotatorWidget(el) {
  const key = _rotKey(el);
  clearTimeout(_rotTimers[key]);
  const inner = _wInner(el);
  inner.innerHTML = '';

  if (!el.querySelector(':scope > .rot-ctl.rot-gear')) {
    const gear = document.createElement('button');
    gear.type = 'button';
    gear.className = 'rot-ctl rot-gear';
    gear.title = 'Rotation settings';
    gear.setAttribute('aria-label', 'Rotation settings');
    gear.innerHTML = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="10" cy="10" r="2.6"/><path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4"/></svg>';
    gear.addEventListener('pointerdown', e => e.stopPropagation());
    gear.addEventListener('click', e => { e.stopPropagation(); openRotatorSettings(key); });
    el.appendChild(gear);
    el.addEventListener('pointerenter', () => { el._rotHold = true; });
    el.addEventListener('pointerleave', () => { el._rotHold = false; });
  }
  el.querySelector(':scope > .rot-dots')?.remove();

  const cfg = _rotCfg(key);
  if (!cfg.widgets.length) {
    inner.innerHTML = `<div class="rot-msg">Rotating widget: nothing selected yet.<br>Hover and click the gear (bottom left) to choose widgets and the interval.</div>`;
    return;
  }
  const dots = document.createElement('div');
  dots.className = 'rot-ctl rot-dots';
  dots.innerHTML = cfg.widgets.length > 1
    ? cfg.widgets.map((id, i) => `<button type="button" class="rot-dot" aria-label="Show ${escHtml(id)}" onclick="rotatorJump('${key}',${i},this)"></button>`).join('')
    : '';
  dots.addEventListener('pointerdown', e => e.stopPropagation());
  el.appendChild(dots);

  _rotShow(key, el, _rotIdx[key] || 0, true);
}

function _rotShow(key, el, i, instant) {
  const cfg = _rotCfg(key);
  const n = cfg.widgets.length;
  if (!n) return;
  i = ((i % n) + n) % n;
  _rotIdx[key] = i;
  const inner = _wInner(el);
  const token = (el._rotTok = (el._rotTok || 0) + 1);

  el.querySelectorAll(':scope > .rot-dots .rot-dot').forEach((d, k) => d.classList.toggle('on', k === i));

  const build = () => {
    if (el._rotTok !== token || !el.isConnected) return;
    inner.querySelectorAll('.rot-host').forEach(h => h.remove());   // frees fixed element ids before the next widget draws
    const def = WIDGET_DEFS.find(d => d.id === cfg.widgets[i]);
    if (!def) return;
    const host = document.createElement('div');
    host.className = 'rot-host';
    host.setAttribute('data-widget', def.id);   // so global refreshers that look up [data-widget=...] still find it
    host.style.opacity = '0';
    const hin = document.createElement('div');
    hin.className = 'w-inner';
    host.appendChild(hin);
    inner.appendChild(host);                    // in the DOM before rendering: widgets look up their parts by id
    try { def.fn(host); }
    catch (e) {
      console.error('Rotator: widget failed', def.id, e);
      hin.innerHTML = `<div class="rot-msg">${escHtml(def.name)} could not load.</div>`;
    }
    _watchScale(host, def.id);
    requestAnimationFrame(() => { host.style.opacity = '1'; });
  };

  const old = inner.querySelector('.rot-host');
  if (old && !instant) { old.style.opacity = '0'; setTimeout(build, 230); }
  else build();

  _rotArm(key, el);
}

function _rotArm(key, el) {
  clearTimeout(_rotTimers[key]);
  const cfg = _rotCfg(key);
  if (cfg.widgets.length < 2) return;
  _rotTimers[key] = setTimeout(function tick() {
    if (!el.isConnected) return;                                   // dashboard was re-rendered or left
    if (cfg.pauseHover && el._rotHold) { _rotTimers[key] = setTimeout(tick, 1000); return; }
    _rotShow(key, el, (_rotIdx[key] || 0) + 1);
  }, cfg.interval * 1000);
}

function rotatorJump(key, i, btn) {
  const el = btn.closest('.widget');
  if (el) _rotShow(key, el, i);
}

function _rotLiveEl(key) {
  const grid = _gridEl(key);
  return grid && grid.querySelector(':scope > .widget[data-widget="rotator"]');
}

// ── SETTINGS MODAL ──
function openRotatorSettings(key) {
  _rotEditKey = key || 'home';
  const cfg = _rotCfg(_rotEditKey);
  const all = _rotChoices().map(d => d.id);
  _rotDraft = {
    interval: cfg.interval,
    pauseHover: cfg.pauseHover,
    order: [...cfg.widgets, ...all.filter(id => !cfg.widgets.includes(id))],
    on: new Set(cfg.widgets),
  };
  let ov = document.getElementById('rot-overlay');
  if (!ov) {
    ov = document.createElement('div');
    ov.id = 'rot-overlay';
    ov.className = 'overlay';
    ov.onclick = closeRotatorSettings;
    document.body.appendChild(ov);
    const m = document.createElement('div');
    m.id = 'rot-modal';
    m.className = 'modal';
    document.body.appendChild(m);
  }
  _rotDrawModal();
  ov.classList.add('open');
  document.getElementById('rot-modal').classList.add('open');
}
function closeRotatorSettings() {
  document.getElementById('rot-overlay')?.classList.remove('open');
  document.getElementById('rot-modal')?.classList.remove('open');
}
function _rotDrawModal() {
  const d = _rotDraft;
  const m = document.getElementById('rot-modal');
  if (!m || !d) return;
  const useMin = d.interval >= 60 && d.interval % 60 === 0;
  const val = useMin ? d.interval / 60 : d.interval;
  const rows = d.order.map((id, i) => {
    const def = WIDGET_DEFS.find(x => x.id === id);
    if (!def) return '';
    const on = d.on.has(id);
    return `<div class="rot-row${on ? '' : ' off'}">
      <input type="checkbox" ${on ? 'checked' : ''} onchange="rotToggle('${id}')" aria-label="Include ${escHtml(def.name)}"/>
      <span class="rot-name">${escHtml(def.name)}</span>
      <button type="button" class="rot-mv" onclick="rotMove(${i},-1)" ${i === 0 ? 'disabled' : ''} aria-label="Move up">▲</button>
      <button type="button" class="rot-mv" onclick="rotMove(${i},1)" ${i === d.order.length - 1 ? 'disabled' : ''} aria-label="Move down">▼</button>
    </div>`;
  }).join('');
  m.innerHTML = `<h3>Rotating widget</h3>
    <label>Change every</label>
    <div class="rot-time">
      <input type="number" id="rot-int-val" min="1" step="1" value="${val}"/>
      <select id="rot-int-unit"><option value="1"${useMin ? '' : ' selected'}>seconds</option><option value="60"${useMin ? ' selected' : ''}>minutes</option></select>
    </div>
    <label>Widgets to show (top to bottom is the order)</label>
    <div style="max-height:38vh;overflow-y:auto;margin-bottom:12px">${rows}</div>
    <label class="rot-chk"><input type="checkbox" id="rot-pause" ${d.pauseHover ? 'checked' : ''}/> Pause while the pointer is over it</label>
    <div class="modal-btns">
      <button class="btn-cancel" onclick="closeRotatorSettings()">Cancel</button>
      <button class="btn-primary" onclick="saveRotatorSettings()">Save</button>
    </div>`;
}
function _rotReadForm() {
  const v = parseFloat(document.getElementById('rot-int-val')?.value);
  const u = parseInt(document.getElementById('rot-int-unit')?.value, 10) || 1;
  if (v > 0) _rotDraft.interval = Math.max(ROT_MIN_SEC, Math.round(v * u));
  _rotDraft.pauseHover = !!document.getElementById('rot-pause')?.checked;
}
function rotToggle(id) {
  _rotReadForm();
  if (_rotDraft.on.has(id)) _rotDraft.on.delete(id); else _rotDraft.on.add(id);
  _rotDrawModal();
}
function rotMove(i, dir) {
  _rotReadForm();
  const o = _rotDraft.order, j = i + dir;
  if (j < 0 || j >= o.length) return;
  [o[i], o[j]] = [o[j], o[i]];
  _rotDrawModal();
}
function saveRotatorSettings() {
  _rotReadForm();
  const d = _rotDraft;
  state.rotators = state.rotators || {};
  state.rotators[_rotEditKey] = {
    interval: d.interval,
    widgets: d.order.filter(id => d.on.has(id)),
    pauseHover: d.pauseHover,
  };
  _rotIdx[_rotEditKey] = 0;
  saveState();
  closeRotatorSettings();
  const el = _rotLiveEl(_rotEditKey);
  if (el) renderRotatorWidget(el);
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && document.getElementById('rot-modal')?.classList.contains('open')) closeRotatorSettings();
});
