// Jeden przebieg skanu na GitHub Actions. Pełna baza: DATA_DIR/data.json (przechowywana w cache Actions).
// Publiczny wynik dla strony: DATA_DIR/public.json + status.json (bez nazw sprzedających).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Engine } = require('../core/engine');
const { createPlaywrightDrivers } = require('../core/browser-playwright');

const DAY = 86400000;
const dataDir = path.resolve(process.env.DATA_DIR || '.data');
fs.mkdirSync(dataDir, { recursive: true });

async function seedFromPages() {
  // pierwszy przebieg albo utracony cache: wystartuj z tego, co już jest opublikowane
  if (fs.existsSync(path.join(dataDir, 'data.json')) || !process.env.PAGES_URL) return;
  try {
    const r = await fetch(process.env.PAGES_URL.replace(/\/?$/, '/') + 'public.json');
    if (!r.ok) return;
    const pub = await r.json();
    const listings = {};
    for (const l of pub.listings || []) listings[l.id] = l;
    fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify({ listings, snapshots: pub.snapshots || [], settings: {}, meta: pub.meta || {} }));
    console.log('Start z opublikowanych danych:', Object.keys(listings).length, 'ogłoszeń');
  } catch (e) {
    console.log('Brak opublikowanych danych:', e.message);
  }
}

(async () => {
  await seedFromPages();
  const drivers = await createPlaywrightDrivers(fs.mkdtempSync(path.join(os.tmpdir(), 'okazje-')));
  const engine = new Engine({ dataDir, drivers });
  const meta = engine.store.data.meta;
  const kind = process.env.SCAN_KIND || (Date.now() - (meta.deepAt || 0) > DAY ? 'deep' : 'quick');
  console.log('Skan:', kind);
  engine.on('status', (s) => s.text && console.log('·', s.text));
  const res = await engine.runScan(kind);
  console.log('Wynik:', JSON.stringify(res), 'błędy:', JSON.stringify(engine.errors));
  engine.shutdown();
  await drivers?.close?.().catch(() => {});

  // publiczny eksport
  const cut = Date.now() - 21 * DAY;
  const listings = engine.store
    .all()
    .filter((l) => (l.lastSeen || 0) >= cut)
    .map((l) => {
      const o = { ...l, description: (l.description || '').slice(0, 900) };
      delete o.seller;
      delete o.sellerId;
      delete o.favorite;
      delete o.hidden;
      delete o.viewed;
      delete o.note;
      return o;
    });
  const pubMeta = { lastRun: meta.lastRun || Date.now(), deepAt: meta.deepAt || null, errors: engine.errors, count: listings.length };
  fs.writeFileSync(path.join(dataDir, 'public.json'), JSON.stringify({ meta: pubMeta, listings, snapshots: engine.store.data.snapshots }));
  fs.writeFileSync(path.join(dataDir, 'status.json'), JSON.stringify(pubMeta));
  console.log('public.json:', listings.length, 'ogłoszeń,', Math.round(fs.statSync(path.join(dataDir, 'public.json')).size / 1024), 'KB');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
