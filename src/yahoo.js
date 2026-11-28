// Quotes and price history straight from Yahoo's chart endpoint (no key, unofficial: it can change or
// rate-limit without notice). Parsing is separate from fetching so it can be tested offline.
// quote   -> { sym, price, prev, name, volume, spark }
// history -> { sym, tier, points: [[unixMillis, close], ...] }

const TIERS = {
  d: { range: '5d',  interval: '30m', keep: 5 },
  m: { range: '1mo', interval: '60m', keep: 20 },
  y: { range: '6mo', interval: '1d',  keep: 60 },
};
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const r4 = n => Math.round(n * 1e4) / 1e4;

function parseQuote(j, sym) {
  const res = j && j.chart && j.chart.result && j.chart.result[0];
  if (!res || !res.meta) return { error: 'no data' };
  const m = res.meta;
  const price = m.regularMarketPrice;
  const prev = m.previousClose != null ? m.previousClose : m.chartPreviousClose;
  if (!(price > 0) || !(prev > 0)) return { error: 'no price' };
  const closes = ((res.indicators && res.indicators.quote && res.indicators.quote[0] && res.indicators.quote[0].close) || []).filter(v => v != null);
  const out = { sym: m.symbol || sym, price: r4(price), prev: r4(prev), name: m.longName || m.shortName || '' };
  if (m.regularMarketVolume != null) out.volume = m.regularMarketVolume;
  if (closes.length > 1) out.spark = closes.map(r4);
  return out;
}

function parseHistory(j, sym, tierKey) {
  const tier = TIERS[tierKey] || TIERS.d;
  const res = j && j.chart && j.chart.result && j.chart.result[0];
  if (!res || !res.timestamp) return { error: 'no data' };
  const closes = res.indicators.quote[0].close;
  const off = (res.meta && res.meta.gmtoffset) || 0;     // exchange-local dates, not UTC
  let pts = res.timestamp
    .map((t, i) => ({ t: t * 1000, c: closes[i], d: new Date((t + off) * 1000).toISOString().slice(0, 10) }))
    .filter(p => p.c != null);
  const days = [...new Set(pts.map(p => p.d))].slice(-tier.keep);
  pts = pts.filter(p => days.includes(p.d));
  return { sym, tier: TIERS[tierKey] ? tierKey : 'd', points: pts.map(p => [p.t, +p.c.toFixed(4)]) };
}

function createYahoo(fetchFn) {
  const cache = new Map();   // key -> { at, ttl, data }
  async function get(url, key, ttl) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.data;
    let lastErr;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await fetchFn(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
        if (r.status === 429) { await new Promise(s => setTimeout(s, 800)); lastErr = new Error('rate limited'); continue; }
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const data = await r.json();
        cache.set(key, { at: Date.now(), data });
        return data;
      } catch (e) { lastErr = e; }
    }
    throw lastErr;
  }
  const base = 'https://query1.finance.yahoo.com/v8/finance/chart/';
  return {
    async quote(sym) {
      sym = String(sym || '').toUpperCase().trim();
      if (!/^[A-Z0-9.\-\^=]{1,15}$/.test(sym)) return { error: 'bad symbol' };
      try { return parseQuote(await get(`${base}${encodeURIComponent(sym)}?range=1d&interval=5m&includePrePost=false`, 'q:' + sym, 60 * 1000), sym); }
      catch (e) { return { error: String(e.message || e) }; }
    },
    async history(sym, tierKey) {
      sym = String(sym || '').toUpperCase().trim();
      if (!/^[A-Z0-9.\-\^=]{1,15}$/.test(sym)) return { error: 'bad symbol' };
      const t = TIERS[tierKey] || TIERS.d;
      try { return parseHistory(await get(`${base}${encodeURIComponent(sym)}?range=${t.range}&interval=${t.interval}&includePrePost=false`, `h:${sym}:${tierKey}`, 10 * 60 * 1000), sym, tierKey); }
      catch (e) { return { error: String(e.message || e) }; }
    },
  };
}
module.exports = { createYahoo, parseQuote, parseHistory };
