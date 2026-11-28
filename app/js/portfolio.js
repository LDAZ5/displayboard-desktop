// ── PORTFOLIO HEAT MAP ──
// Your own holdings as a treemap. Tile area = position value (shares x price), colour = gain or loss.
// Hover a tile for a quick price chart with the price you paid drawn as a dashed line.
// Click (or tap) a tile to pin the card: it gets a drag bar to choose the time horizon, 1 to 60 trading days.
// Saved in state.portfolio = { mode: 'total' | 'today', days: 3, holdings: [{ id, sym, shares, cost }] }
//   total = colour by return since you bought it   today = colour by today's move
// Must load AFTER widgets.js (uses _hmTreemap, fetchQuote, _wInner, _wGear) and BEFORE screens.js
// (screens.js registers renderPortfolioWidget).
//
// History comes from the Worker route GET /history/<SYM>?tier=d|m|y (see worker-history-route.js):
//   d = 30-min bars, last 5 trading days   m = 1-hour bars, last 20   y = daily bars, last 60
// The widget fetches one tier and slices it to the chosen number of days, so dragging inside a tier is instant.
// (/quote's sparkline is a single intraday day with no timestamps, so it is deliberately not used as a stand-in.)

const PF_MAX = { total: 15, today: 3 };   // % at which the colour is fully saturated
const _pfQ = {};          // sym -> { price, prev, at }
const _pfH = {};          // 'SYM|tier' -> { pts: [{t, c}], at }
const _pfHP = {};         // 'SYM|tier' -> in-flight history promise
const _PF_STOPS = [1, 2, 3, 5, 7, 10, 15, 20, 30, 45, 60];   // trading days the drag bar steps through
let _pfPinned = false;
let _pfLoading = false;
let _pfTipSym = null;
let _pfRaf = 0;

(function injectPortfolioCSS() {
  const s = document.createElement('style');
  s.textContent = `
  .pf-wrap { display:flex; flex-direction:column; height:100%; min-height:0; }
  .pf-sum { display:flex; align-items:baseline; gap:18px; flex-wrap:wrap; margin:2px 0 8px; font-family:'DM Mono',monospace; }
  .pf-sum-v { font-size:22px; font-weight:600; color:var(--text); letter-spacing:-0.01em; }
  .pf-sum-i { font-size:11px; color:var(--text2); }
  .pf-sum-i b { font-weight:600; }
  .pf-up { color:#4ade80; } .pf-down { color:#f87171; }
  .pf-bar { display:flex; align-items:center; gap:4px; margin-bottom:8px; }
  .pf-chip { padding:3px 10px; border-radius:5px; border:0.5px solid var(--border2); background:var(--surface2); color:var(--text2); font-size:10px; font-family:inherit; cursor:pointer; }
  .pf-chip:hover { color:var(--text); }
  .pf-chip.active { background:var(--accent-dim); border-color:var(--accent); color:var(--accent); }
  .pf-chip:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
  .pf-status { margin-left:auto; font-family:'DM Mono',monospace; font-size:9px; color:var(--muted); }
  .pf-map { position:relative; flex:1; min-height:0; background:#0b0d12; border-radius:6px; overflow:hidden; }
  .pf-tile { position:absolute; box-sizing:border-box; overflow:hidden; display:flex; flex-direction:column; align-items:center; justify-content:center; color:#fff; text-align:center; line-height:1.15; cursor:default; transition:background .3s; }
  .pf-tile:hover { outline:1.5px solid #fff; outline-offset:-1.5px; z-index:2; }
  .pf-sym { font-weight:700; letter-spacing:.01em; }
  .pf-pct { opacity:.92; font-family:'DM Mono',monospace; }
  .pf-amt { opacity:.7; font-family:'DM Mono',monospace; }
  .pf-empty { position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:10px; padding:20px; text-align:center; color:var(--text2); font-size:13px; line-height:1.5; }
  .pf-empty button { background:var(--accent); color:var(--accent-text,#000); border:0; border-radius:8px; padding:8px 16px; font-size:12px; font-weight:600; cursor:pointer; font-family:inherit; }
  .pf-legend { display:flex; justify-content:center; margin-top:8px; }
  .pf-legend span { min-width:42px; text-align:center; padding:3px 6px; font-size:9px; color:#fff; font-family:'DM Mono',monospace; }

  #pf-tip { position:fixed; z-index:10000; display:none; pointer-events:none; box-sizing:border-box; width:252px; padding:10px 12px 11px; background:#12141b; border:0.5px solid var(--border2,#2a2e39); border-radius:10px; box-shadow:0 8px 28px rgba(0,0,0,.55); color:#fff; font-family:'Inter',sans-serif; }
  .pf-tip-top { display:flex; align-items:baseline; justify-content:space-between; gap:8px; }
  .pf-tip-sym { font-size:14px; font-weight:700; }
  .pf-tip-px { font-family:'DM Mono',monospace; font-size:13px; }
  .pf-tip-name { display:flex; justify-content:space-between; gap:8px; font-size:10px; color:#9aa0ae; margin:1px 0 6px; white-space:nowrap; }
  .pf-tip-name > span:first-child { overflow:hidden; text-overflow:ellipsis; }
  .pf-tip-hz { flex:none; font-family:'DM Mono',monospace; }
  #pf-tip.pinned { pointer-events:auto; border-color:var(--accent,#4ade80); }
  .pf-tip-x { position:absolute; top:6px; right:6px; width:20px; height:20px; padding:0; border:0; border-radius:5px; background:transparent; color:#7c8393; font-size:11px; cursor:pointer; }
  .pf-tip-x:hover { color:#fff; background:rgba(255,255,255,.08); }
  #pf-tip.pinned .pf-tip-top { padding-right:22px; }
  .pf-tip-hint { margin-top:9px; font-size:10px; color:#6b7384; text-align:center; }
  .pf-tip-sl { margin-top:11px; padding-top:9px; border-top:0.5px solid rgba(255,255,255,.1); }
  .pf-tip-slh { display:flex; justify-content:space-between; font-size:10px; color:#9aa0ae; }
  .pf-tip-slh b { color:#fff; font-weight:600; font-family:'DM Mono',monospace; }
  .pf-days { width:100%; margin:7px 0 0; accent-color:var(--accent,#4ade80); cursor:pointer; touch-action:none; }
  .pf-tip-ticks { position:relative; height:12px; font-size:9px; color:#6b7384; font-family:'DM Mono',monospace; }
  .pf-tip-ticks span { position:absolute; top:0; transform:translateX(-50%); }
  .pf-tip-ticks span:first-child { transform:none; } .pf-tip-ticks span:last-child { transform:translateX(-100%); }
  .pf-tip-chart { display:block; width:100%; height:86px; }
  .pf-tip-days { position:relative; height:12px; margin:2px 0 8px; font-size:9px; color:#7c8393; font-family:'DM Mono',monospace; }
  .pf-tip-days span { position:absolute; top:0; transform:translateX(-50%); white-space:nowrap; }
  .pf-tip-msg { height:86px; display:flex; align-items:center; justify-content:center; font-size:11px; color:#7c8393; text-align:center; }
  .pf-tip-rows { display:grid; grid-template-columns:auto 1fr; gap:3px 12px; font-size:11px; }
  .pf-tip-rows dt { color:#9aa0ae; } .pf-tip-rows dd { margin:0; text-align:right; font-family:'DM Mono',monospace; }

  .pf-row { display:flex; align-items:flex-end; gap:8px; padding:8px; border:0.5px solid var(--border2); border-radius:8px; margin-bottom:6px; background:var(--surface2); }
  .pf-row-sym { flex:1; font-weight:700; font-size:14px; color:var(--text); padding-bottom:9px; }
  .pf-fld { width:96px; margin:0; }
  .pf-fld .pf-in { margin-bottom:0; padding:7px 9px; }
  .pf-del { width:30px; height:34px; background:transparent; border:0.5px solid var(--border2); color:var(--muted); border-radius:6px; cursor:pointer; font-size:12px; }
  .pf-del:hover { color:#f87171; border-color:#f87171; }
  .pf-form { display:flex; gap:8px; align-items:flex-end; margin-top:14px; }
  .pf-form .pf-fld { flex:1; width:auto; }
  .pf-form .pf-in { margin-bottom:0; }
  .pf-form button { flex:none; padding:9px 16px; }
  .pf-err { min-height:16px; margin:8px 0 12px; font-size:12px; color:#f87171; }
  .pf-hint { font-size:11px; color:var(--muted); line-height:1.5; margin:4px 0 0; }
  `;
  document.head.appendChild(s);
})();

// ── DATA ──
function _pfList() {
  state.portfolio = state.portfolio || {};
  if (!Array.isArray(state.portfolio.holdings)) state.portfolio.holdings = [];
  return state.portfolio.holdings;
}
function _pfMode() { return state.portfolio && state.portfolio.mode === 'today' ? 'today' : 'total'; }

// One row of numbers per holding. price is null until the quote arrives.
function _pfCalc(h) {
  const q = _pfQ[h.sym];
  const price = q ? q.price : null;
  const basis = h.shares * h.cost;
  const value = h.shares * (price != null ? price : h.cost);
  return {
    h, price, basis, value,
    totalAmt: price != null ? value - basis : null,
    totalPct: price != null ? (price / h.cost - 1) * 100 : null,
    dayAmt: q && q.prev ? h.shares * (q.price - q.prev) : null,
    dayPct: q && q.prev ? (q.price / q.prev - 1) * 100 : null,
  };
}
function _pfMoney(v, signed) {
  if (v == null || isNaN(v)) return '--';
  const a = Math.abs(v);
  const txt = '$' + a.toLocaleString('en-US', a >= 100 ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (signed ? (v >= 0 ? '+' : '-') : (v < 0 ? '-' : '')) + txt;
}
function _pfPct(p) { return p == null ? '--' : (p >= 0 ? '+' : '') + p.toFixed(2) + '%'; }

function _pfColor(p, max) {
  if (p == null) return '#2a2e39';
  if (Math.abs(p) < max * 0.02) return '#414554';
  const t = Math.min(1, Math.abs(p) / max);
  const a = [65, 69, 84], b = p > 0 ? [48, 204, 90] : [246, 53, 56];
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')})`;
}

// ── QUOTES + HISTORY ──
async function _pfLoad(force) {
  if (_pfLoading) return;
  const now = Date.now();
  const syms = [...new Set(_pfList().map(h => h.sym))].filter(s => force || !_pfQ[s] || now - _pfQ[s].at > 840000);
  if (!syms.length) { _pfRepaint(); return; }
  _pfLoading = true;
  _pfStatus('Loading…');
  let i = 0, ok = 0;
  const worker = async () => {
    while (i < syms.length) {
      const s = syms[i++];
      const r = await fetchQuote(s);
      if (r && r.price && r.prev) { _pfQ[s] = { price: r.price, prev: r.prev, name: r.name || r.shortName || r.longName || '', at: Date.now() }; ok++; _pfSchedule(); }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  _pfLoading = false;
  _pfRepaint();
  _pfStatus(ok ? 'Updated ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' · ~15 min delay' : 'Could not load quotes');
  syms.forEach(s => _pfHistory(s, _pfTier(_pfDays())));   // warm the hover charts in the background
}

function _pfDays() {
  const d = Number(state.portfolio && state.portfolio.days);
  return _PF_STOPS.includes(d) ? d : 3;
}
function _pfTier(days) { return days <= 5 ? 'd' : days <= 20 ? 'm' : 'y'; }

// Accepts [numbers], [[t, close]...] or [{t|time|ts, c|close|price}...]
function _pfNorm(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map(p => {
    let t = null, c = null;
    if (typeof p === 'number') c = p;
    else if (Array.isArray(p)) { t = p[0]; c = p[1]; }
    else if (p && typeof p === 'object') { t = p.t ?? p.time ?? p.ts ?? p.date ?? null; c = p.c ?? p.close ?? p.price ?? p.v ?? null; }
    if (typeof t === 'string') t = Date.parse(t);
    if (typeof t === 'number' && t < 1e12) t *= 1000;
    return { t: typeof t === 'number' && isFinite(t) ? t : null, c: Number(c) };
  }).filter(p => isFinite(p.c) && p.c > 0);
}
// Last N trading days of a series
function _pfSlice(pts, days) {
  if (!pts.length || !pts.every(p => p.t != null)) return pts;
  const keep = [...new Set(pts.map(p => new Date(p.t).toDateString()))].slice(-days);
  return pts.filter(p => keep.includes(new Date(p.t).toDateString()));
}
function _pfHistory(sym, tier) {
  const key = sym + '|' + tier;
  const c = _pfH[key];
  if (c && Date.now() - c.at < (c.pts.length > 1 ? 900000 : 60000)) return Promise.resolve(c.pts);
  if (_pfHP[key]) return _pfHP[key];
  _pfHP[key] = (async () => {
    let pts = [];
    try {
      if (window.dbDesktop && window.dbDesktop.standalone) {
        const d = await window.dbDesktop.history(sym, tier);
        if (d && !d.error) pts = _pfNorm(d.points);
        throw new Error('done');   // skip the Worker path below
      }
      if (!getToken()) throw new Error('guest');   // guest mode: history needs an account
      const res = await fetch(`${WORKER_URL}/history/${encodeURIComponent(sym)}?tier=${tier}`, { cache: 'no-store', headers: { Accept: 'application/json', Authorization: `Bearer ${getToken()}` } });
      if (res.ok) { const d = await res.json(); pts = _pfNorm(d.points); }
    } catch (e) { /* route not deployed yet: the card says so */ }
    _pfH[key] = { pts, at: Date.now() };
    delete _pfHP[key];
    if (_pfTipSym === sym) _pfTipChart();
    return pts;
  })();
  return _pfHP[key];
}

// ── LAYOUT ──
function _pfTileHTML(c, r, mode) {
  const w = Math.max(0, r.w - 1), h = Math.max(0, r.h - 1);
  const pct = mode === 'today' ? c.dayPct : c.totalPct;
  const amt = mode === 'today' ? c.dayAmt : c.totalAmt;
  let inner = '';
  if (w >= 22 && h >= 14) {
    const fs = Math.max(7, Math.min(28, Math.min(w / (c.h.sym.length * 0.66), h * 0.4)));
    inner = `<div class="pf-sym" style="font-size:${fs.toFixed(1)}px">${escHtml(c.h.sym)}</div>`;
    if (h >= 34 && w >= 40) inner += `<div class="pf-pct" style="font-size:${Math.max(7, fs * 0.6).toFixed(1)}px">${_pfPct(pct)}</div>`;
    if (h >= 62 && w >= 80) inner += `<div class="pf-amt" style="font-size:${Math.max(7, fs * 0.45).toFixed(1)}px">${_pfMoney(amt, true)}</div>`;
  }
  return `<div class="pf-tile" data-sym="${escHtml(c.h.sym)}" style="left:${r.x.toFixed(1)}px;top:${r.y.toFixed(1)}px;width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;background:${_pfColor(pct, PF_MAX[mode])}">${inner}</div>`;
}
function _pfLayout(map) {
  const W = map.clientWidth, H = map.clientHeight;
  if (W < 20 || H < 20) return;
  const rows = _pfList().map(_pfCalc).filter(c => c.value > 0);
  if (!rows.length) {
    map.innerHTML = `<div class="pf-empty"><div>No holdings yet.<br>Add a stock and the price you paid for it.</div><button type="button" onclick="openPortfolioEditor()">Add holdings</button></div>`;
    return;
  }
  const mode = _pfMode();
  map.innerHTML = _hmTreemap(rows.map(c => ({ v: c.value, c })), 0, 0, W, H).map(r => _pfTileHTML(r.item.c, r, mode)).join('');
}
function _pfStatus(t) { document.querySelectorAll('.pf-status').forEach(e => { e.textContent = t; }); }

function _pfRepaint() {
  const mode = _pfMode(), max = PF_MAX[mode];
  const rows = _pfList().map(_pfCalc);
  const priced = rows.filter(c => c.price != null);
  let sum = '<div class="pf-sum-i">Add holdings with the gear to get started.</div>';
  if (rows.length) {
    if (!priced.length) sum = '<div class="pf-sum-i">Loading quotes…</div>';
    else {
      const val = priced.reduce((a, c) => a + c.value, 0);
      const basis = priced.reduce((a, c) => a + c.basis, 0);
      const tot = val - basis;
      const dayAmt = priced.reduce((a, c) => a + (c.dayAmt || 0), 0);
      const dayBase = priced.reduce((a, c) => a + (c.dayAmt != null ? c.value - c.dayAmt : 0), 0);
      const cls = v => (v >= 0 ? 'pf-up' : 'pf-down');
      sum = `<div class="pf-sum-v">${_pfMoney(val)}</div>
        <div class="pf-sum-i">Total <b class="${cls(tot)}">${_pfMoney(tot, true)} (${_pfPct(basis ? tot / basis * 100 : 0)})</b></div>
        <div class="pf-sum-i">Today <b class="${cls(dayAmt)}">${_pfMoney(dayAmt, true)} (${_pfPct(dayBase ? dayAmt / dayBase * 100 : 0)})</b></div>`;
    }
  }
  const legend = [-3, -2, -1, 0, 1, 2, 3].map(k => {
    const p = k * max / 3;
    return `<span style="background:${_pfColor(p, max)}">${p > 0 ? '+' : ''}${Math.round(p)}%</span>`;
  }).join('');
  document.querySelectorAll('.pf-wrap').forEach(w => {
    const s = w.querySelector('.pf-sum'); if (s) s.innerHTML = sum;
    const l = w.querySelector('.pf-legend'); if (l) l.innerHTML = legend;
    w.querySelectorAll('.pf-chip').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
    const m = w.querySelector('.pf-map'); if (m) _pfLayout(m);
  });
}
function _pfSchedule() { cancelAnimationFrame(_pfRaf); _pfRaf = requestAnimationFrame(_pfRepaint); }

function setPortfolioMode(m, e) {
  if (e) e.stopPropagation();
  _pfList();
  state.portfolio.mode = m === 'today' ? 'today' : 'total';
  saveState();
  _pfRepaint();
}

// ── RENDER ──
function renderPortfolioWidget(el) {
  el = _wInner(el);
  if (!el) return;
  const chip = (m, label) => `<button type="button" class="pf-chip" data-mode="${m}" onclick="setPortfolioMode('${m}',event)">${label}</button>`;
  el.innerHTML = `<div class="pf-wrap">
    <div class="widget-label"><span class="dot"></span>Portfolio${_wGear('openPortfolioEditor()', 'Edit holdings')}</div>
    <div class="pf-sum"></div>
    <div class="pf-bar">${chip('total', 'Since bought')}${chip('today', 'Today')}<span class="pf-status"></span></div>
    <div class="pf-map"></div>
    <div class="pf-legend"></div>
  </div>`;
  const map = el.querySelector('.pf-map');
  let raf = 0;
  const relayout = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => _pfLayout(map)); };
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(relayout).observe(map);
  _pfRepaint();
  _pfLoad(false);
}
// Quotes are ~15 min delayed: refresh at that pace, only while a portfolio widget is on screen
setInterval(() => { if (!document.hidden && document.querySelector('.pf-wrap')) _pfLoad(true); }, 900000);

// ── HOVER / PINNED CARD ──
// One floating element on <body> (position:fixed inside a scaled widget would be offset by the transform).
// Hover = quick look that follows the pointer. Click or tap = pinned beside the tile with the range bar.
function _pfTipEl() {
  let t = document.getElementById('pf-tip');
  if (!t) { t = document.createElement('div'); t.id = 'pf-tip'; document.body.appendChild(t); }
  return t;
}
function _pfChart(pts, c, days) {
  const W = 228, H = 86, P = 3;
  const vals = pts.map(p => p.c);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = ((hi - lo) || hi * 0.01) * 0.12;
  lo -= pad; hi += pad;
  const X = i => P + i / (pts.length - 1) * (W - P * 2);
  const Y = v => P + (1 - (v - lo) / (hi - lo)) * (H - P * 2);
  const up = vals[vals.length - 1] >= vals[0];
  const col = up ? '#22c55e' : '#ef4444';
  const line = pts.map((p, i) => `${X(i).toFixed(1)},${Y(p.c).toFixed(1)}`).join(' ');
  // Day boundaries and labels (x by sample index, so overnight gaps leave no blank space)
  let seps = '', labels = '';
  if (pts.every(p => p.t != null)) {
    const keys = pts.map(p => new Date(p.t).toDateString());
    const starts = [];
    keys.forEach((k, i) => { if (i === 0 || k !== keys[i - 1]) starts.push(i); });
    if (days <= 5) {
      starts.forEach((s, n) => {
        const e = n + 1 < starts.length ? starts[n + 1] - 1 : pts.length - 1;
        if (n > 0) seps += `<line x1="${X(s).toFixed(1)}" x2="${X(s).toFixed(1)}" y1="0" y2="${H}" stroke="#fff" stroke-opacity=".09"/>`;
        const mid = (X(s) + X(e)) / 2 / W * 100;
        labels += `<span style="left:${mid.toFixed(1)}%">${new Date(pts[s].t).toLocaleDateString('en-US', { weekday: 'short' })}</span>`;
      });
    } else {
      const k = Math.ceil(starts.length / 4);
      starts.forEach((s, n) => {
        if (n % k) return;
        const pc = Math.min(90, Math.max(10, X(s) / W * 100));
        labels += `<span style="left:${pc.toFixed(1)}%">${new Date(pts[s].t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>`;
      });
    }
  }
  const paid = c.h.cost >= lo && c.h.cost <= hi
    ? `<line x1="0" x2="${W}" y1="${Y(c.h.cost).toFixed(1)}" y2="${Y(c.h.cost).toFixed(1)}" stroke="#fbbf24" stroke-opacity=".8" stroke-dasharray="3 3"/>` : '';
  const sid = 'pfg' + Math.random().toString(36).slice(2, 7);
  return `<svg class="pf-tip-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="${sid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".35"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>
      ${seps}${paid}
      <polygon points="0,${H} ${line} ${W},${H}" fill="url(#${sid})"/>
      <polyline points="${line}" fill="none" stroke="${col}" stroke-width="1.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
    </svg>
    <div class="pf-tip-days">${labels}</div>`;
}

// Builds the whole card once per tile. Only the chart box is redrawn afterwards, so a slider
// being dragged is never replaced under the pointer.
function _pfTipBuild(sym) {
  const t = _pfTipEl();
  const h = _pfList().find(x => x.sym === sym);
  if (!h) return;
  const c = _pfCalc(h), q = _pfQ[sym];
  const cls = v => (v >= 0 ? '#4ade80' : '#f87171');
  const idx = Math.max(0, _PF_STOPS.indexOf(_pfDays()));
  const top = _PF_STOPS.length - 1;
  const ticks = [[0, '1D'], [3, '1W'], [7, '1M'], [10, '3M']].map(([i, l]) => `<span style="left:${(i / top * 100).toFixed(1)}%">${l}</span>`).join('');
  const ctl = _pfPinned
    ? `<div class="pf-tip-sl">
        <div class="pf-tip-slh"><span>Time range</span><b class="pf-days-l"></b></div>
        <input type="range" class="pf-days" min="0" max="${top}" step="1" value="${idx}" aria-label="Time range in trading days" oninput="pfSetDays(this.value,false)" onchange="pfSetDays(this.value,true)"/>
        <div class="pf-tip-ticks">${ticks}</div>
      </div>`
    : `<div class="pf-tip-hint">Click the tile to change the time range</div>`;
  t.innerHTML = `${_pfPinned ? '<button type="button" class="pf-tip-x" aria-label="Close" onclick="_pfTipHide()">✕</button>' : ''}
    <div class="pf-tip-top"><span class="pf-tip-sym">${escHtml(sym)}</span><span class="pf-tip-px">${c.price != null ? '$' + c.price.toFixed(2) : '--'}${c.dayPct != null ? ` <span style="color:${cls(c.dayPct)};font-size:11px">${_pfPct(c.dayPct)}</span>` : ''}</span></div>
    <div class="pf-tip-name"><span>${escHtml((q && q.name) || (typeof _skName === 'function' ? _skName(sym) : '') || '')}</span><span class="pf-tip-hz"></span></div>
    <div class="pf-tip-cb"></div>
    <dl class="pf-tip-rows">
      <dt>You paid</dt><dd>$${h.cost.toFixed(2)} × ${+h.shares.toFixed(4)}</dd>
      <dt>Value</dt><dd>${_pfMoney(c.value)}</dd>
      <dt>Gain / loss</dt><dd style="color:${c.totalAmt != null ? cls(c.totalAmt) : '#fff'}">${_pfMoney(c.totalAmt, true)} (${_pfPct(c.totalPct)})</dd>
    </dl>${ctl}`;
  _pfTipChart();
}
function _pfTipChart() {
  const t = document.getElementById('pf-tip');
  const sym = _pfTipSym;
  if (!t || !sym) return;
  const cb = t.querySelector('.pf-tip-cb'), hz = t.querySelector('.pf-tip-hz'), lab = t.querySelector('.pf-days-l');
  const h = _pfList().find(x => x.sym === sym);
  if (!cb || !h) return;
  const days = _pfDays(), tier = _pfTier(days);
  if (lab) lab.textContent = days === 1 ? '1 day' : days + ' days';
  const msg = m => { cb.innerHTML = `<div class="pf-tip-msg">${m}</div><div class="pf-tip-days"></div>`; hz.textContent = ''; };
  const hist = _pfH[sym + '|' + tier];
  if (!hist) { msg('Loading chart…'); _pfHistory(sym, tier); return; }
  const pts = _pfSlice(hist.pts, days);
  if (pts.length < 2) {
    msg(tier === 'd' ? 'Chart unavailable.<br>Deploy the updated worker.js.' : 'Could not load this range.<br>Check the Worker has /history.');
    return;
  }
  cb.innerHTML = _pfChart(pts, _pfCalc(h), days);
  const chg = (pts[pts.length - 1].c / pts[0].c - 1) * 100;
  hz.innerHTML = `<span style="color:${chg >= 0 ? '#4ade80' : '#f87171'}">${_pfPct(chg)}</span> over ${days === 1 ? '1 day' : days + ' days'}`;
}
function pfSetDays(idx, commit) {
  const d = _PF_STOPS[Math.max(0, Math.min(_PF_STOPS.length - 1, parseInt(idx, 10) || 0))];
  _pfList();
  state.portfolio.days = d;
  if (commit) saveState();
  _pfTipChart();
}

function _pfTipShow(sym) {
  _pfTipSym = sym;
  _pfTipBuild(sym);
  _pfTipEl().style.display = 'block';
}
function _pfTipMove(x, y) {
  const t = _pfTipEl(), w = t.offsetWidth, h = t.offsetHeight, g = 16;
  let l = x + g, tp = y + g;
  if (l + w > innerWidth - 8) l = x - w - g;
  if (tp + h > innerHeight - 8) tp = y - h - g;
  t.style.left = Math.max(8, l) + 'px';
  t.style.top = Math.max(8, tp) + 'px';
}
// Pinned: sits beside the tile (so the pointer can reach it), stays until you click elsewhere or press Esc
function _pfPin(tile) {
  const sym = tile.dataset.sym;
  _pfPinned = true;
  _pfTipSym = sym;
  const t = _pfTipEl();
  t.classList.add('pinned');
  _pfTipBuild(sym);
  t.style.display = 'block';
  const r = tile.getBoundingClientRect(), w = t.offsetWidth, h = t.offsetHeight, g = 8;
  let x = r.right + g;
  if (x + w > innerWidth - 8) x = r.left - w - g;
  if (x < 8) x = r.left + (r.width - w) / 2;
  const y = Math.min(Math.max(8, r.top), innerHeight - h - 8);
  t.style.left = Math.min(Math.max(8, x), innerWidth - w - 8) + 'px';
  t.style.top = y + 'px';
}
function _pfTipHide() {
  _pfTipSym = null;
  _pfPinned = false;
  const t = document.getElementById('pf-tip');
  if (t) { t.style.display = 'none'; t.classList.remove('pinned'); }
}
document.addEventListener('mousemove', e => {
  if (_pfPinned) return;
  const tile = e.target.closest && e.target.closest('.pf-tile');
  if (!tile) { if (_pfTipSym) _pfTipHide(); return; }
  if (tile.dataset.sym !== _pfTipSym) _pfTipShow(tile.dataset.sym);
  _pfTipMove(e.clientX, e.clientY);
});
document.addEventListener('click', e => {
  if (e.target.closest && e.target.closest('#pf-tip')) return;
  const tile = e.target.closest && e.target.closest('.pf-tile');
  if (tile) { _pfPin(tile); return; }
  if (_pfPinned) _pfTipHide();
});
document.addEventListener('mouseleave', () => { if (!_pfPinned) _pfTipHide(); });
window.addEventListener('blur', () => { if (!_pfPinned) _pfTipHide(); });

// ── HOLDINGS EDITOR ──
function openPortfolioEditor() {
  let ov = document.getElementById('pf-overlay');
  if (!ov) {
    ov = document.createElement('div');
    ov.id = 'pf-overlay';
    ov.className = 'overlay';
    ov.onclick = closePortfolioEditor;
    document.body.appendChild(ov);
    const m = document.createElement('div');
    m.id = 'pf-modal';
    m.className = 'modal modal-lg';
    document.body.appendChild(m);
  }
  _pfDrawEditor('', true);
  ov.classList.add('open');
  document.getElementById('pf-modal').classList.add('open');
}
function closePortfolioEditor() {
  document.getElementById('pf-overlay')?.classList.remove('open');
  document.getElementById('pf-modal')?.classList.remove('open');
}
function _pfDrawEditor(err, focus) {
  const m = document.getElementById('pf-modal');
  if (!m) return;
  const rows = _pfList().map(h => `<div class="pf-row">
      <div class="pf-row-sym">${escHtml(h.sym)}</div>
      <label class="pf-fld">Shares<input class="pf-in" type="number" min="0" step="any" value="${h.shares}" onchange="pfEditHolding('${h.id}','shares',this.value)"/></label>
      <label class="pf-fld">Paid per share<input class="pf-in" type="number" min="0" step="any" value="${h.cost}" onchange="pfEditHolding('${h.id}','cost',this.value)"/></label>
      <button type="button" class="pf-del" onclick="pfRemoveHolding('${h.id}')" aria-label="Remove ${escHtml(h.sym)}" title="Remove">✕</button>
    </div>`).join('');
  m.innerHTML = `<h3>My portfolio</h3>
    <div style="max-height:40vh;overflow-y:auto">${rows || '<div class="pf-hint">Nothing here yet.</div>'}</div>
    <div class="pf-form" onkeydown="if(event.key==='Enter')pfAddHolding()">
      <label class="pf-fld" style="flex:.9">Ticker<input class="pf-in" id="pf-sym" type="text" placeholder="AAPL" autocomplete="off" style="text-transform:uppercase" oninput="this.value=this.value.toUpperCase()"/></label>
      <label class="pf-fld">Shares<input class="pf-in" id="pf-shares" type="number" min="0" step="any" placeholder="1"/></label>
      <label class="pf-fld">Paid per share<input class="pf-in" id="pf-cost" type="number" min="0" step="any" placeholder="0.00"/></label>
      <button type="button" class="btn-primary" onclick="pfAddHolding()">Add</button>
    </div>
    <div class="pf-err" id="pf-err">${escHtml(err || '')}</div>
    <div class="pf-hint" style="margin:-4px 0 14px">Adding a ticker you already hold combines the lots at your average price.</div>
    <div class="modal-btns"><button class="btn-primary" onclick="closePortfolioEditor()">Done</button></div>`;
  if (focus) document.getElementById('pf-sym')?.focus();
}
function pfAddHolding() {
  const sym = (document.getElementById('pf-sym')?.value || '').trim().toUpperCase();
  const shares = parseFloat(document.getElementById('pf-shares')?.value || '1');
  const cost = parseFloat(document.getElementById('pf-cost')?.value);
  if (!/^[A-Z0-9.\-=^]{1,12}$/.test(sym)) { _pfDrawEditor('Enter a ticker, like AAPL or BRK-B.'); return; }
  if (!(shares > 0)) { _pfDrawEditor('Shares must be more than 0.'); return; }
  if (!(cost > 0)) { _pfDrawEditor('Enter the price you paid per share.'); return; }
  const list = _pfList();
  const ex = list.find(h => h.sym === sym);
  if (ex) {
    const n = ex.shares + shares;
    ex.cost = (ex.shares * ex.cost + shares * cost) / n;
    ex.shares = n;
  } else list.push({ id: uid(), sym, shares, cost });
  saveState();
  _pfDrawEditor('', true);
  _pfRepaint();
  _pfLoad(false);
}
function pfEditHolding(id, field, val) {
  const h = _pfList().find(x => x.id === id);
  const v = parseFloat(val);
  if (h && v > 0) { h[field] = v; saveState(); _pfRepaint(); return; }
  _pfDrawEditor('Enter a number above 0, or use ✕ to remove it.');
}
function pfRemoveHolding(id) {
  state.portfolio.holdings = _pfList().filter(h => h.id !== id);
  saveState();
  _pfDrawEditor('');
  _pfRepaint();
}
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (_pfPinned) _pfTipHide();
  if (document.getElementById('pf-modal')?.classList.contains('open')) closePortfolioEditor();
});
