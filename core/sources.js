// Źródła ogłoszeń. OLX: publiczne API (zwykły fetch, działa na serwerze i w aplikacji).
// Vinted: strona katalogu czytana przez "sterownik przeglądarki" (ukryte okno Electron
// albo Playwright na serwerze), bo API Vinted odrzuca zapytania spoza przeglądarki.

const { classify, detectModel } = require('./parse');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = (a, b) => a + Math.random() * (b - a);

// ---------------- OLX ----------------
// Zapytanie wykonywane z wnętrza strony olx.pl w przeglądarce (ciasteczka i zabezpieczenia jak u zwykłego użytkownika)
async function olxGet(driver, url) {
  if (!driver) throw new Error('OLX: brak przeglądarki (na serwerze zainstaluj Playwright — patrz README)');
  await driver.ensure('https://www.olx.pl/elektronika/telefony/smartfony-telefony-komorkowe/iphone/');
  const res = await driver.eval(
    `fetch(${JSON.stringify(url)}, {credentials:'include', headers:{Accept:'application/json'}}).then(async r => ({status:r.status, body: await r.text()})).catch(e => ({status:0, body:String(e)}))`
  );
  if (res.status === 404 || res.status === 410) return { gone: true };
  if (res.status !== 200) throw new Error(`OLX: HTTP ${res.status}`);
  return JSON.parse(res.body);
}

const olxParam = (o, key) => (o.params || []).find((p) => p.key === key)?.value;

function mapOlx(o) {
  const priceV = olxParam(o, 'price');
  const price = priceV && typeof priceV.value === 'number' ? priceV.value : null;
  const modelV = olxParam(o, 'phonemodel');
  const memV = olxParam(o, 'builtinmemory_phones');
  const stateV = olxParam(o, 'state');
  let storage = null;
  if (memV?.key) {
    const m = memV.key.match(/(\d+)\s*(gb|tb)/i);
    if (m) storage = parseInt(m[1], 10) * (m[2].toLowerCase() === 'tb' ? 1024 : 1);
  }
  const description = String(o.description || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ');
  const c = classify({
    title: o.title,
    description,
    modelHint: modelV?.label,
    storageHint: storage,
    condHint: stateV?.key === 'new' ? 'new' : stateV?.key === 'used' ? 'used' : null,
    price,
    strict: false,
  });
  return {
    id: `olx:${o.id}`,
    source: 'olx',
    title: o.title,
    url: o.url,
    price,
    currency: priceV?.currency || 'PLN',
    negotiable: !!priceV?.negotiable,
    created: Date.parse(o.created_time) || Date.now(),
    refreshed: Date.parse(o.last_refresh_time) || null,
    city: o.location?.city?.name || '',
    region: o.location?.region?.name || '',
    business: !!o.business,
    seller: o.user?.name || '',
    sellerSince: Date.parse(o.user?.created) || null,
    photo: o.photos?.[0]?.link?.replace('{width}', '400').replace('{height}', '400') || null,
    photos: (o.photos || []).slice(0, 8).map((p) => p.link.replace('{width}', '1000').replace('{height}', '1000')),
    photoCount: (o.photos || []).length,
    delivery: !!(o.delivery?.rock?.active || o.delivery?.active),
    description: description.slice(0, 2000),
    ...c,
  };
}

async function scanOlx(driver, { query = '', pages = 3 } = {}) {
  const out = [];
  const limit = 50;
  for (let p = 0; p < pages; p++) {
    const params = new URLSearchParams({ offset: String(p * limit), limit: String(limit), category_id: '2298', sort_by: 'created_at:desc' });
    if (query) params.set('query', query);
    const data = await olxGet(driver, `https://www.olx.pl/api/v1/offers/?${params}`);
    const items = (data.data || []).map(mapOlx);
    out.push(...items);
    if (!data.links?.next || !items.length) break;
    await sleep(jitter(600, 1200));
  }
  return out;
}

// Czy ogłoszenie OLX nadal wisi? (do licznika popytu i ukrywania sprzedanych)
async function checkOlx(driver, id) {
  const data = await olxGet(driver, `https://www.olx.pl/api/v2/offers/${String(id).replace('olx:', '')}/`);
  if (data.gone) return { gone: true };
  const o = data.data;
  if (!o || (o.status && o.status !== 'active')) return { gone: true };
  return { gone: false, item: mapOlx(o) };
}

// ---------------- Vinted ----------------
function parseVintedLabel(label) {
  const L = String(label || '');
  const prices = [...L.matchAll(/(\d[\d\s]*[.,]\d{2})\s*zł/g)].map((m) => parseFloat(m[1].replace(/\s/g, '').replace(',', '.')));
  const cut = L.search(/,\s*(marka|model|stan|rozmiar):/);
  const title = cut > 0 ? L.slice(0, cut) : L.replace(/,\s*\d[\d\s]*[.,]\d{2}\s*zł.*$/, '');
  return {
    title: title.trim(),
    price: prices.length ? prices[0] : null,
    total: prices.length > 1 ? prices[1] : null,
    modelHint: (L.match(/model:\s*([^,]+)/) || [])[1] || null,
    status: (L.match(/stan:\s*([^,]+)/) || [])[1] || '',
  };
}

function mapVinted(raw) {
  const p = parseVintedLabel(raw.label);
  const condHint = p.status.toLowerCase().startsWith('nowy') ? 'new' : 'used';
  const titleModel = detectModel(p.title);
  const price = p.price != null ? Math.round(p.price) : null;
  const c = classify({ title: p.title, modelHint: titleModel ? null : p.modelHint, price, condHint, strict: true });
  const ts = (String(raw.img).match(/\/(\d{10})\.(?:jpe?g|webp|png)/) || [])[1];
  return {
    id: `vinted:${raw.id}`,
    source: 'vinted',
    title: p.title,
    url: raw.href.split('?')[0],
    price,
    // suma z Ochroną Kupujących, tak jak pokazuje Vinted
    totalPrice: p.total != null && p.price != null ? Math.round((p.total - p.price + price) * 100) / 100 : null,
    currency: 'PLN',
    negotiable: true,
    created: ts ? parseInt(ts, 10) * 1000 : Date.now(),
    createdApprox: !ts,
    city: '',
    region: '',
    business: false,
    seller: '',
    photo: raw.img || null,
    description: '',
    vintedStatus: p.status,
    ...c,
  };
}

const VINTED_EXTRACT = `(() => [...document.querySelectorAll('[data-testid$="--overlay-link"]')].map(a => {
  const id = (a.dataset.testid.match(/product-item-id-(\\d+)/) || [])[1];
  const t = a.querySelector('[title]');
  const img = document.querySelector('[data-testid="product-item-id-' + id + '--image--img"]');
  return { id, href: a.href, label: (t && t.getAttribute('title')) || a.textContent, img: img ? (img.currentSrc || img.src || '') : '' };
}).filter(x => x.id))()`;

const VINTED_DETAILS = `(() => {
  const q = (s) => document.querySelector(s);
  const d = q('[itemprop="description"]') || q('[data-testid*="item-description"]') || q('[data-testid*="description"]');
  const imgs = [...new Set([...document.querySelectorAll('[data-testid^="item-photo"] img, figure img')].map(i => i.src).filter(Boolean))];
  const seller = q('[data-testid="profile-username"]') || q('[data-testid*="username"]');
  const sold = /sprzedane|sold/i.test((q('[data-testid*="status"]') || {}).innerText || '') || !!q('[data-testid="item-sold-badge"]');
  return { description: d ? d.innerText.slice(0, 2000) : '', photos: imgs.slice(0, 8), photoCount: imgs.length || null, seller: seller ? seller.innerText.trim() : '', sold };
})()`;

async function scanVinted(driver, { query = 'iphone', pages = 2 } = {}) {
  if (!driver) throw new Error('Vinted: brak przeglądarki (na serwerze zainstaluj Playwright — patrz README)');
  const out = [];
  for (let p = 1; p <= pages; p++) {
    const params = new URLSearchParams({ search_text: query || 'iphone', order: 'newest_first', page: String(p) });
    await driver.load(`https://www.vinted.pl/catalog?${params}`);
    let raw = [];
    for (let i = 0; i < 20; i++) {
      await sleep(500);
      raw = (await driver.eval(VINTED_EXTRACT).catch(() => [])) || [];
      if (raw.length) break;
    }
    if (!raw.length) {
      if (p === 1) throw new Error('Vinted: brak wyników — możliwa weryfikacja „czy jesteś człowiekiem” (na komputerze kliknij Vinted i przejdź ją w okienku)');
      break;
    }
    await driver.eval('window.scrollTo(0, document.body.scrollHeight)').catch(() => {});
    await sleep(800);
    raw = (await driver.eval(VINTED_EXTRACT).catch(() => raw)) || raw;
    out.push(...raw.map(mapVinted).filter((x) => x.price != null));
    if (raw.length < 40) break;
    await sleep(jitter(1200, 2200));
  }
  return out;
}

async function vintedDetails(driver, url) {
  if (!driver) return null;
  await driver.load(url);
  await sleep(1200);
  return driver.eval(VINTED_DETAILS).catch(() => null);
}

module.exports = { scanOlx, checkOlx, scanVinted, vintedDetails, UA };
