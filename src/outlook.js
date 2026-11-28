// Outlook calendar, straight from Microsoft Graph. Sign-in is OAuth authorization-code + PKCE through the
// system browser with a one-shot loopback redirect, so the app holds no client secret. The refresh token is
// kept by the caller-supplied `store` (the app encrypts it with the OS keychain).
const crypto = require('crypto');
const http = require('http');

const GRAPH = 'https://graph.microsoft.com/v1.0';
const SCOPE = 'offline_access Calendars.Read';
const b64url = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function createOutlook({ clientId, tenant = 'common', fetch, openExternal, store, timeoutMs = 5 * 60 * 1000 }) {
  const AUTH = `https://login.microsoftonline.com/${tenant}/oauth2/v2.0`;
  let refresh = store.read() || null;
  let access = null, accessExp = 0, connecting = null;
  const configured = () => !!clientId && !/^PASTE/.test(clientId);

  async function tokenRequest(params) {
    const r = await fetch(`${AUTH}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, scope: SCOPE, ...params }).toString(),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error_description || j.error || 'HTTP ' + r.status); e.code = j.error; throw e; }
    access = j.access_token;
    accessExp = Date.now() + Math.max(60, (j.expires_in || 3600) - 120) * 1000;
    if (j.refresh_token) { refresh = j.refresh_token; store.write(refresh); }
    return access;
  }

  function disconnect() { refresh = null; access = null; accessExp = 0; store.clear(); return { ok: true }; }

  async function getAccess() {
    if (access && Date.now() < accessExp) return access;
    if (!refresh) return null;
    try { return await tokenRequest({ grant_type: 'refresh_token', refresh_token: refresh }); }
    catch (e) {
      if (e.code === 'invalid_grant' || e.code === 'interaction_required') { disconnect(); return null; }   // revoked or expired
      throw e;
    }
  }

  function connect() {
    if (!configured()) return Promise.resolve({ ok: false, error: 'Outlook is not set up in this build (no Azure client ID in src/config.js).' });
    if (connecting) return connecting;
    connecting = new Promise(resolve => {
      const verifier = b64url(crypto.randomBytes(32));
      const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
      const state = b64url(crypto.randomBytes(16));
      let redirect = '', done = false, timer = null;
      const page = (t, m) => `<!doctype html><meta charset="utf-8"><title>Display Board</title><body style="font:16px system-ui;background:#0d0f14;color:#e8eaf0;display:grid;place-items:center;height:100vh;margin:0"><div style="text-align:center"><h2>${t}</h2><p>${m}</p></div>`;
      const server = http.createServer(async (req, res) => {
        const u = new URL(req.url, 'http://localhost');
        if (u.pathname !== '/') { res.writeHead(404).end(); return; }
        const code = u.searchParams.get('code'), err = u.searchParams.get('error');
        if (!code && !err) { res.writeHead(204).end(); return; }
        if (u.searchParams.get('state') !== state) { res.writeHead(400).end('State mismatch'); return; }
        let result;
        if (err) result = { ok: false, error: u.searchParams.get('error_description') || err };
        else {
          try { await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirect, code_verifier: verifier }); result = { ok: true }; }
          catch (e) { result = { ok: false, error: e.message }; }
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(result.ok ? page('Outlook connected', 'You can close this tab and go back to Display Board.') : page('Sign-in did not finish', String(result.error).replace(/</g, '&lt;')));
        finish(result);
      });
      function finish(r) {
        if (done) return; done = true;
        clearTimeout(timer);
        try { server.close(); if (server.closeAllConnections) server.closeAllConnections(); } catch {}
        resolve(r);
      }
      server.on('error', e => finish({ ok: false, error: e.message }));
      server.listen(0, '127.0.0.1', () => {
        redirect = `http://localhost:${server.address().port}`;
        const url = `${AUTH}/authorize?` + new URLSearchParams({
          client_id: clientId, response_type: 'code', redirect_uri: redirect, response_mode: 'query',
          scope: SCOPE, state, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account',
        }).toString();
        timer = setTimeout(() => finish({ ok: false, error: 'Sign-in timed out. Try again.' }), timeoutMs);
        try { openExternal(url); } catch (e) { finish({ ok: false, error: e.message }); }
      });
    }).finally(() => { connecting = null; });
    return connecting;
  }

  async function graph(path, tz) {
    const token = await getAccess();
    if (!token) return { connected: false };
    const r = await fetch(path.startsWith('http') ? path : GRAPH + path, { headers: { Authorization: 'Bearer ' + token, Prefer: `outlook.timezone="${tz}"` } });
    if (r.status === 401) { access = null; accessExp = 0; }
    if (!r.ok) { const e = new Error('Graph HTTP ' + r.status); e.status = r.status; throw e; }
    return { connected: true, json: await r.json() };
  }

  async function calendars() {
    const g = await graph('/me/calendars?$select=id,name,hexColor,isDefaultCalendar&$top=50', 'UTC');
    if (!g.connected) return { connected: false, calendars: [] };
    return {
      connected: true,
      calendars: (g.json.value || []).map(c => ({ id: c.id, name: c.name, color: c.hexColor || null, isDefault: !!c.isDefaultCalendar })),
    };
  }

  async function eventsFor(calId, start, end, tz) {
    const base = calId ? `/me/calendars/${encodeURIComponent(calId)}/calendarView` : '/me/calendarView';
    let url = `${base}?` + new URLSearchParams({
      startDateTime: start, endDateTime: end, $top: '250', $orderby: 'start/dateTime',
      $select: 'id,subject,start,end,isAllDay,isCancelled,location',
    }).toString();
    const out = [];
    for (let page = 0; url && page < 6; page++) {
      const g = await graph(url, tz);
      if (!g.connected) return null;
      for (const e of g.json.value || []) {
        if (e.isCancelled) continue;
        out.push({
          id: e.id, cal: calId || null, title: e.subject || '(no title)',
          sub: (e.location && e.location.displayName) || '', allDay: !!e.isAllDay,
          start: e.start.dateTime, end: e.end.dateTime,
        });
      }
      url = g.json['@odata.nextLink'] || null;
    }
    return out;
  }

  async function events({ start, end, tz, cals }) {
    if (!refresh && !access) return { connected: false, events: [] };
    const ids = Array.isArray(cals) && cals.length ? cals : [null];
    const run = async zone => {
      const events = []; let error = null;
      for (const id of ids) {
        try {
          const list = await eventsFor(id, start, end, zone);
          if (list === null) return { connected: false, events: [] };
          events.push(...list);
        } catch (e) { if (e.status === 400 && zone !== 'UTC') throw e; error = e.message; }
      }
      return { connected: true, tz: zone, events, ...(error ? { error } : {}) };
    };
    try { return await run(tz || 'UTC'); }
    catch (e) { if (e.status === 400) return run('UTC'); return { connected: true, events: [], error: e.message }; }   // unknown time zone name: Graph answers in UTC
  }

  return { status: () => ({ connected: !!refresh, configured: configured() }), connect, disconnect, calendars, events };
}
module.exports = { createOutlook };
