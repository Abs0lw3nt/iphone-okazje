// Serwer WWW + API. Uruchomienie na hostingu (VPS / Node):
//   APP_PASSWORD=twojehaslo PORT=8080 node server.js
// Aplikacja na komputerze (Electron) uruchamia ten sam serwer lokalnie.
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function createServer({ engine, password = '', staticDir = path.join(__dirname, 'web'), desktop = false, corsOrigins = [] }) {
  const secret = password ? crypto.createHash('sha256').update('iphone-okazje:' + password).digest('hex') : null;
  const clients = new Set();

  const sse = (event, data) => {
    const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of clients) res.write(msg);
  };
  engine.on('status', (s) => sse('status', s));
  engine.on('updated', (d) => sse('updated', d));
  engine.on('deals', (deals) =>
    sse('deals', deals.slice(0, 5).map((d) => ({ id: d.id, title: d.title, price: d.price, profit: d.profit, source: d.source, url: d.url })))
  );
  setInterval(() => sse('ping', Date.now()), 25000).unref();

  function authed(req, url) {
    if (!secret) return true;
    const h = req.headers.authorization || '';
    const tok = h.startsWith('Bearer ') ? h.slice(7) : url.searchParams.get('token');
    return tok && crypto.timingSafeEqual(Buffer.from(String(tok).padEnd(64).slice(0, 64)), Buffer.from(secret));
  }

  function send(req, res, code, obj) {
    const body = Buffer.from(JSON.stringify(obj));
    const headers = { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' };
    if (/gzip/.test(req.headers['accept-encoding'] || '') && body.length > 1024) {
      headers['Content-Encoding'] = 'gzip';
      res.writeHead(code, headers);
      res.end(zlib.gzipSync(body));
    } else {
      res.writeHead(code, headers);
      res.end(body);
    }
  }

  function readBody(req) {
    return new Promise((resolve) => {
      let b = '';
      req.on('data', (d) => {
        b += d;
        if (b.length > 1e6) req.destroy();
      });
      req.on('end', () => {
        try {
          resolve(b ? JSON.parse(b) : {});
        } catch {
          resolve({});
        }
      });
    });
  }

  function serveStatic(req, res, pathname) {
    let p = decodeURIComponent(pathname);
    if (p === '/') p = '/index.html';
    const file = path.normalize(path.join(staticDir, p));
    if (!file.startsWith(staticDir)) return res.writeHead(403).end();
    fs.readFile(file, (err, data) => {
      if (err) {
        // SPA: nieznane ścieżki -> index.html
        return fs.readFile(path.join(staticDir, 'index.html'), (e2, d2) => {
          if (e2) return res.writeHead(404).end();
          res.writeHead(200, { 'Content-Type': MIME['.html'] });
          res.end(d2);
        });
      }
      const ext = path.extname(file);
      const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' || file.endsWith('sw.js') ? 'no-cache' : 'public, max-age=300' };
      if (/gzip/.test(req.headers['accept-encoding'] || '') && /\.(js|css|html|svg|json|webmanifest)$/.test(file)) {
        headers['Content-Encoding'] = 'gzip';
        res.writeHead(200, headers);
        return res.end(zlib.gzipSync(data));
      }
      res.writeHead(200, headers);
      res.end(data);
    });
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // aplikacja z GitHub Pages łączy się tu przez tunel — zezwól tylko tej domenie
    const origin = req.headers.origin;
    if (origin && corsOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Max-Age', '86400');
    }
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    if (!p.startsWith('/api/')) return serveStatic(req, res, p);

    if (p === '/api/hello') return send(req, res, 200, { needPassword: !!secret, desktop });
    if (p === '/api/login' && req.method === 'POST') {
      const b = await readBody(req);
      if (!secret) return send(req, res, 200, { token: '' });
      const tok = crypto.createHash('sha256').update('iphone-okazje:' + String(b.password || '')).digest('hex');
      await new Promise((r) => setTimeout(r, 400)); // spowolnienie zgadywania
      return tok === secret ? send(req, res, 200, { token: tok }) : send(req, res, 401, { error: 'Złe hasło' });
    }
    if (!authed(req, url)) return send(req, res, 401, { error: 'auth' });

    try {
      if (p === '/api/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
        res.write(`event: status\ndata: ${JSON.stringify(engine.statusPayload())}\n\n`);
        clients.add(res);
        req.on('close', () => clients.delete(res));
        return;
      }
      if (p === '/api/state') return send(req, res, 200, engine.state());
      if (p.startsWith('/api/listing/')) {
        const d = engine.detail(decodeURIComponent(p.slice('/api/listing/'.length)));
        return d ? send(req, res, 200, d) : send(req, res, 404, { error: 'nie ma' });
      }
      if (req.method !== 'POST') return send(req, res, 404, { error: 'nie ma' });
      const b = await readBody(req);
      switch (p) {
        case '/api/scan':
          engine.runScan(b.kind === 'deep' ? 'deep' : 'quick');
          return send(req, res, 200, { ok: true });
        case '/api/cancel':
          engine.cancel();
          return send(req, res, 200, { ok: true });
        case '/api/settings':
          return send(req, res, 200, engine.setSettings(sanitizeSettings(b)));
        case '/api/patch':
          return send(req, res, 200, { ok: !!engine.patchListing(String(b.id), b.patch || {}) });
        case '/api/mark-all-viewed':
          engine.markAllViewed();
          return send(req, res, 200, { ok: true });
        case '/api/unhide-all':
          engine.unhideAll();
          return send(req, res, 200, { ok: true });
        case '/api/clear':
          engine.clearData();
          return send(req, res, 200, { ok: true });
      }
      return send(req, res, 404, { error: 'nie ma' });
    } catch (e) {
      console.error(e);
      return send(req, res, 500, { error: e.message });
    }
  });
  return server;
}

const NUM = ['intervalMin', 'olxPages', 'vintedPages', 'minProfit', 'budget', 'keepDays', 'vintedBuyerPct', 'vintedBuyerFixed', 'olxBuyerPct', 'olxBuyerFixed', 'buyShipping', 'sellFeePct', 'sellFeeFixed', 'packaging', 'repairFactor'];
const BOOL = ['autoRefresh', 'showRepair', 'showParts', 'notify', 'vintedFirst'];
function sanitizeSettings(b) {
  const o = {};
  for (const k of NUM) if (k in b) o[k] = b[k] === null || b[k] === '' ? null : Math.max(0, Number(b[k]) || 0);
  for (const k of BOOL) if (k in b) o[k] = !!b[k];
  if ('olxBuyMode' in b) o.olxBuyMode = b.olxBuyMode === 'pickup' ? 'pickup' : 'ship';
  if ('sellOn' in b) o.sellOn = ['vinted', 'olx', 'local'].includes(b.sellOn) ? b.sellOn : 'vinted';
  if (Array.isArray(b.watchModels)) o.watchModels = b.watchModels.map(String).slice(0, 60);
  if ('intervalMin' in o) o.intervalMin = Math.max(1, o.intervalMin || 5);
  if ('olxPages' in o) o.olxPages = Math.min(20, Math.max(1, o.olxPages || 3));
  if ('vintedPages' in o) o.vintedPages = Math.min(10, Math.max(1, o.vintedPages || 2));
  return o;
}

module.exports = { createServer };

// --- tryb samodzielny (hosting) ---
if (require.main === module) {
  (async () => {
    const { Engine } = require('./core/engine');
    const { createPlaywrightDrivers } = require('./core/browser-playwright');
    const dataDir = process.env.DATA_DIR || path.join(__dirname, 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    const cloud = require('./core/cloud-store');
    const client = await cloud.restore(dataDir);
    const up = cloud.uploader(client);
    const drivers = await createPlaywrightDrivers(dataDir);
    const engine = new Engine({ dataDir, drivers });
    engine.store.onFlush = (json) => up.push(json);
    const password = process.env.APP_PASSWORD || '';
    if (!password) console.warn('[!] Brak APP_PASSWORD — każdy z linkiem zobaczy aplikację. Ustaw hasło na hostingu!');
    const port = Number(process.env.PORT || 8080);
    createServer({ engine, password }).listen(port, process.env.HOST || '0.0.0.0', () => console.log(`iPhone Okazje działa: http://localhost:${port}`));
    if (drivers) setTimeout(() => engine.runScan('quick'), 3000);
    const stop = async () => {
      engine.shutdown();
      await up.flushNow().catch(() => {});
      await drivers?.close?.().catch(() => {});
      process.exit(0);
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  })();
}
