'use strict';
/* iPhone Okazje — klient (telefon / komputer / Electron) */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const zl = (n) => (n == null || isNaN(n) ? '—' : Math.round(n).toLocaleString('pl-PL') + ' zł');
const sgn = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(Math.round(n)).toLocaleString('pl-PL') + ' zł';
const st = (gb) => (!gb ? '' : gb >= 1024 ? gb / 1024 + ' TB' : gb + ' GB');
const short = (m) => String(m || '').replace('iPhone ', '');
const DESKTOP = window.desktop || null;
const LS = {
  get(k, d) {
    try {
      const v = localStorage.getItem(k);
      return v == null ? d : JSON.parse(v);
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {}
  },
};

function ago(t) {
  const d = (Date.now() - t) / 1000;
  if (d < 60) return 'teraz';
  if (d < 3600) return Math.floor(d / 60) + ' min';
  if (d < 86400) return Math.floor(d / 3600) + ' godz.';
  const days = Math.floor(d / 86400);
  return days === 1 ? 'wczoraj' : days + ' dni';
}
const scoreColor = (v) => (v >= 80 ? '#22c55e' : v >= 65 ? '#a3e635' : v >= 50 ? '#f59e0b' : '#ef4444');
const chanceColor = (v) => (v >= 65 ? '#22c55e' : v >= 40 ? '#f59e0b' : '#ef4444');

let toastT;
function toast(msg, ms = 2800) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.add('hidden'), ms);
}

// ================= API =================
// Dwa tryby: serwer (aplikacja na komputer / VPS) albo statyczny (GitHub Pages — dane z pliku public.json,
// liczone w przeglądarce, ustawienia i ulubione zapisane w tym urządzeniu).
const STATIC = /github\.io$/.test(location.hostname) || new URLSearchParams(location.search).has('static');

const local = {
  data: null,
  ctx: null,
  settings: null,
  patches: LS.get('patches', {}),
  init() {
    this.settings = Object.assign({}, window.Core.DEFAULT_SETTINGS, LS.get('settings', {}));
  },
  async fetchData() {
    const r = await fetch('public.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    this.data = await r.json();
    this.ctx = null;
    return this.data;
  },
  all() {
    return this.data.listings.map((l) => (this.patches[l.id] ? { ...l, ...this.patches[l.id] } : l));
  },
  context() {
    if (!this.ctx) this.ctx = window.Core.makeContext(this.data.listings, this.data.snapshots || []);
    return this.ctx;
  },
  patch(id, p) {
    this.patches[id] = { ...(this.patches[id] || {}), ...p };
    LS.set('patches', this.patches);
  },
  async handle(path, body) {
    const meta = () => this.data?.meta || {};
    if (path === '/api/hello') return { needPassword: false, static: true };
    if (!this.data) await this.fetchData();
    if (path === '/api/state') {
      const c = this.context();
      const all = this.all();
      return window.Core.buildState({
        all,
        market: c.market,
        ctx: c.ctx,
        settings: this.settings,
        extra: { deepAt: meta().deepAt || null, lastRun: meta().lastRun || null, errors: meta().errors || {}, busy: null, text: '' },
      });
    }
    if (path.startsWith('/api/listing/')) {
      const id = decodeURIComponent(path.slice(13));
      const l = this.all().find((x) => x.id === id);
      return l ? window.Core.annotate(l, this.context().ctx, this.settings) : null;
    }
    switch (path) {
      case '/api/settings':
        Object.assign(this.settings, body);
        LS.set('settings', this.settings);
        return this.settings;
      case '/api/patch':
        this.patch(body.id, body.patch || {});
        return { ok: true };
      case '/api/mark-all-viewed':
        for (const l of this.data.listings) this.patch(l.id, { viewed: true });
        return { ok: true };
      case '/api/unhide-all':
        for (const id of Object.keys(this.patches)) if (this.patches[id].hidden) this.patch(id, { hidden: false });
        return { ok: true };
      case '/api/clear':
        this.patches = {};
        LS.set('patches', {});
        return { ok: true };
      case '/api/scan':
        await this.fetchData();
        return { ok: true };
    }
    return {};
  },
};

const api = {
  token: LS.get('token', ''),
  async req(path, body) {
    if (STATIC) return local.handle(path, body);
    const opt = { headers: { 'Content-Type': 'application/json' } };
    if (this.token) opt.headers.Authorization = 'Bearer ' + this.token;
    if (body !== undefined) {
      opt.method = 'POST';
      opt.body = JSON.stringify(body);
    }
    const r = await fetch(path, opt);
    if (r.status === 401) {
      showLogin();
      throw new Error('auth');
    }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  },
  get(p) {
    return this.req(p);
  },
  post(p, b = {}) {
    return this.req(p, b);
  },
};

// ================= stan =================
let S = LS.get('cache.state', null); // ostatni stan — od razu po otwarciu, bez czekania
const ui = Object.assign(
  { view: 'deals', sort: 'new', kind: 'all', models: [], storage: null, olx: true, vinted: true, showAll: false, showScam: false, age: 0, budget: null },
  LS.get('ui', {})
);
let page = 1;
const PAGE = 60;
const saveUi = () => LS.set('ui', ui);

function cacheState() {
  if (!S) return;
  // do pamięci telefonu trafia tylko to, co potrzebne na start (okazje, ulubione, najnowsze)
  const keep = S.listings.filter((l) => l.deal || l.favorite).concat(S.listings.filter((l) => !l.deal && !l.favorite).sort((a, b) => b.created - a.created).slice(0, 300));
  LS.set('cache.state', { ...S, listings: keep, cachedAt: Date.now() });
}

async function load() {
  try {
    S = await api.get('/api/state');
    if (S.settings.budget != null && ui.budget == null) ui.budget = S.settings.budget;
    cacheState();
    renderAll();
  } catch (e) {
    if (e.message !== 'auth') {
      $('#statusLine').textContent = 'Offline — pokazuję zapisane dane';
      renderAll();
    }
  }
}

let saveTimer;
function saveSettings(patch, quiet) {
  Object.assign(S.settings, patch);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      await api.post('/api/settings', S.settings);
      if (!quiet) toast('Zapisano ✓', 1200);
    } catch {}
  }, 450);
}

// ================= filtry i lista =================
function filtered(forFavs) {
  const now = Date.now();
  if (forFavs) return S.listings.filter((l) => l.favorite).sort((a, b) => b.created - a.created);
  let list = S.listings.filter((l) => {
    if (l.hidden || l.goneAt) return false;
    if (!ui.olx && l.source === 'olx') return false;
    if (!ui.vinted && l.source === 'vinted') return false;
    if (ui.budget && (l.price == null || l.price > ui.budget)) return false;
    if (ui.models.length && !ui.models.includes(l.model)) return false;
    if (ui.storage && l.storage !== ui.storage) return false;
    if (ui.age && now - l.created > ui.age * 3600000) return false;
    if ((l.flags || []).some((f) => f === 'accessory' || f === 'wanted' || f === 'old') || !l.model) return false;
    if (!ui.showScam && l.scam?.level === 'scam') return false;
    if (ui.kind !== 'all' && l.kind !== ui.kind && !(ui.kind === 'repair' && l.kind === 'faceid')) return false;
    if (!ui.showAll) {
      if (!l.deal) return false;
      if (!ui.showScam && l.scam?.level !== 'ok') return false;
      if (now - l.lastSeen > 3 * 86400000 && now - l.created > 7 * 86400000) return false;
    } else if (!ui.showScam && l.kind !== 'resell' && ui.kind === 'all' && (l.flags || []).includes('broken')) return false;
    return true;
  });
  const by = {
    new: (a, b) => b.created - a.created,
    profit: (a, b) => (b.profit ?? -1e9) - (a.profit ?? -1e9),
    score: (a, b) => (b.verdict?.score ?? 0) - (a.verdict?.score ?? 0),
    price: (a, b) => (a.price ?? 1e9) - (b.price ?? 1e9),
  }[ui.sort];
  list.sort(by);
  // Vinted najpierw; OLX niżej — chyba że to perfekcyjna okazja
  if (S.settings.vintedFirst !== false) {
    const top = [], rest = [];
    for (const l of list) (l.source === 'vinted' || isPerfect(l) ? top : rest).push(l);
    list = top.concat(rest);
  }
  return list;
}

function isPerfect(l) {
  return l.source === 'olx' && l.deal && l.scam?.level === 'ok' && (l.verdict?.score ?? 0) >= 85 && (l.profit ?? 0) >= Math.max(300, 2 * (S.settings.minProfit || 0));
}

// Link otwierający ogłoszenie w aplikacji Vinted / OLX (Android: intent z powrotem do strony, iPhone: uniwersalny link)
function appLink(l) {
  const android = /Android/i.test(navigator.userAgent);
  if (!android) return l.url;
  const pkg = l.source === 'vinted' ? 'fr.vinted' : 'pl.tablica';
  const u = new URL(l.url);
  return `intent://${u.host}${u.pathname}#Intent;scheme=https;package=${pkg};S.browser_fallback_url=${encodeURIComponent(l.url)};end`;
}

function cardHtml(l) {
  const isNew = !l.viewed && Date.now() - l.firstSeen < 3 * 3600000;
  const tl = [];
  if (isNew) tl.push('<span class="pill new">NOWE</span>');
  if (S && isPerfect(l)) tl.push('<span class="pill gold">★ PERFEKCYJNA</span>');
  if (l.discount >= 8 && l.kind === 'resell') tl.push(`<span class="pill green">−${l.discount}%</span>`);
  if (l.kind === 'repair') tl.push(`<span class="pill blue">🔧 ${esc(l.damage?.label || 'naprawa')}</span>`);
  if (l.kind === 'faceid') tl.push('<span class="pill blue">🔧 bez Face ID</span>');
  if (l.kind === 'parts') tl.push('<span class="pill gray">🧩 na części</span>');
  if (l.scam?.level === 'scam') tl.push('<span class="pill red">⚠ SCAM?</span>');
  else if (l.scam?.level === 'warn') tl.push('<span class="pill amber">⚠ uwaga</span>');
  if (l.prevPrice && l.price < l.prevPrice) tl.push('<span class="pill gray">↓ obniżka</span>');
  const v = l.verdict?.score;
  const score = v != null && l.profit != null ? `<div class="score" style="--v:${v};--c:${scoreColor(v)}" title="Ocena asystenta"><span>${v}</span></div>` : '';
  let profit = '<div class="profit none">brak wyceny rynku</div>';
  if (l.profit != null) profit = `<div class="profit ${l.profit < 0 ? 'neg' : ''}">${sgn(l.profit)} <span class="mk">na czysto</span></div>`;
  const meta = [short(l.model), st(l.storage), l.battery ? '🔋' + l.battery + '%' : '', ago(l.created)].filter(Boolean).join(' · ');
  return `<article class="card src-${l.source} ${l.deal ? 'isdeal' : ''} ${l.viewed ? 'viewed' : ''}" data-id="${esc(l.id)}">
    <div class="ph" style="background-image:url('${esc(l.photo || '')}')">
      <div class="tl">${tl.slice(0, 3).join('')}</div>
      <span class="pill src ${l.source}">${l.source === 'olx' ? 'OLX' : 'Vinted'}</span>
      <button class="fav ${l.favorite ? 'on' : ''}" data-act="fav" aria-label="Ulubione"><svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-9-9a5 5 0 0 1 9-4 5 5 0 0 1 9 4c-2 4.6-9 9-9 9Z"/></svg></button>
      ${score}
    </div>
    <div class="cb">
      <div class="price-row"><span class="price">${zl(l.price)}</span>${l.prevPrice && l.prevPrice !== l.price ? `<span class="old">${zl(l.prevPrice)}</span>` : ''}</div>
      ${profit}
      <div class="ct" title="${esc(l.title)}">${esc(l.title)}</div>
      <div class="cm">${esc(meta)}</div>
    </div>
  </article>`;
}

function renderKindChips() {
  const kinds = [
    ['all', 'Wszystko'],
    ['resell', '📦 Do odsprzedaży'],
    ['repair', '🔧 Do naprawy'],
    ['parts', '🧩 Na części'],
  ];
  $('#kindChips').innerHTML =
    kinds.map(([k, t]) => `<button class="chip small ${ui.kind === k ? 'active' : ''}" data-kind="${k}">${t}</button>`).join('') +
    `<button class="chip small ${ui.showAll ? 'active' : ''}" data-toggle="showAll">${ui.showAll ? '✓ ' : ''}Wszystkie ogłoszenia</button>`;
  $$('#sortChips .chip').forEach((c) => c.classList.toggle('active', c.dataset.sort === ui.sort));
  $('#filterDot').classList.toggle('on', !!(ui.models.length || ui.storage || !ui.olx || !ui.vinted || ui.showScam || ui.age));
}

function emptyHtml() {
  if (!S || !S.total)
    return `<div class="empty"><b>Szukam pierwszych ogłoszeń…</b>Pierwsze pobranie trwa chwilę. Ceny rynkowe uzupełnią się same w ciągu kilku minut.</div>`;
  if (ui.showAll) return `<div class="empty"><b>Nic tu nie ma</b>Zmień filtry albo budżet.</div>`;
  return `<div class="empty"><b>Teraz brak okazji${ui.budget ? ' do ' + zl(ui.budget) : ''}</b>Aplikacja sama sprawdza nowe ogłoszenia co ${S.settings.intervalMin} min i da znać, gdy coś wpadnie.${
    ui.budget || ui.models.length ? '<br><button class="btn ghost" data-act="clearFilters">Wyczyść filtry</button>' : ''
  }<br><button class="btn ghost" data-act="showAll">Pokaż wszystkie ogłoszenia</button></div>`;
}

function renderList() {
  if (!S) {
    $('#grid').innerHTML = Array.from({ length: 6 }, () => '<div class="skel"></div>').join('');
    return;
  }
  renderKindChips();
  const list = filtered(false);
  const shown = list.slice(0, page * PAGE);
  $('#listInfo').textContent = ui.showAll ? `${list.length} ogłoszeń` : `${list.length} ${list.length === 1 ? 'okazja' : list.length % 10 >= 2 && list.length % 10 <= 4 && (list.length < 10 || list.length > 20) ? 'okazje' : 'okazji'}${ui.budget ? ' do ' + zl(ui.budget) : ''}`;
  $('#grid').innerHTML = shown.length ? shown.map(cardHtml).join('') : emptyHtml();
  $('#more').classList.toggle('hidden', list.length <= shown.length);
  const favs = filtered(true);
  $('#favGrid').innerHTML = favs.length ? favs.map(cardHtml).join('') : '<div class="empty"><b>Brak ulubionych</b>Dotknij ♥ na ogłoszeniu, żeby je tu zapisać.</div>';
  const unseenDeals = S.listings.filter((l) => l.deal && !l.viewed && !l.hidden && l.scam?.level === 'ok' && (!ui.budget || l.price <= ui.budget)).length;
  $('#nbDeals').textContent = unseenDeals || '';
  $('#nbFavs').textContent = favs.length || '';
}

// ================= szczegóły =================
const TPL = {
  offer: (l, o) => `Dzień dobry, jestem zainteresowany ${short(l.model) ? 'iPhone ' + short(l.model) : 'telefonem'}${l.storage ? ' ' + st(l.storage) : ''}. Czy przyjmie Pan/Pani ${o} zł? Mogę kupić od razu${l.source === 'vinted' ? ' przez Vinted' : ' z Przesyłką OLX albo odebrać osobiście'}.`,
  ask: (l) =>
    l.kind === 'repair' || l.kind === 'parts'
      ? `Dzień dobry, co dokładnie jest uszkodzone? Czy poza tym wszystko działa (Face ID, aparaty, dotyk, ładowanie)? Czy telefon jest wylogowany z iCloud i bez simlocka?`
      : `Dzień dobry, czy ogłoszenie jest aktualne? Czy telefon jest w pełni sprawny (Face ID, aparaty, głośniki), bez blokady iCloud i simlocka? Jaka jest kondycja baterii i czy był naprawiany?`,
  quick: (l, o) => `Dzień dobry, czy aktualne? Mogę kupić dziś za ${o} zł.`,
};

function buyCostClient(l, price) {
  const s = S.settings;
  if (l.source === 'vinted') {
    const fee = l.totalPrice && price === l.price ? l.totalPrice - l.price : (price * s.vintedBuyerPct) / 100 + s.vintedBuyerFixed;
    return price + fee + s.buyShipping;
  }
  if (s.olxBuyMode === 'pickup') return price;
  return price + (price * s.olxBuyerPct) / 100 + s.olxBuyerFixed + s.buyShipping;
}
function chanceClient(l, offer) {
  if (offer >= l.price) return 97;
  const p = 1 / (1 + Math.exp(-(11 * (offer / l.price - 0.885) + (l.negC || 0))));
  return Math.round(Math.min(0.97, Math.max(0.03, p)) * 100);
}

let current = null;
async function openDetail(id, focus) {
  const base = S.listings.find((x) => x.id === id);
  if (!base) return;
  if (!base.viewed) {
    base.viewed = true;
    api.post('/api/patch', { id, patch: { viewed: true } }).catch(() => {});
  }
  current = { l: base, offer: base.offers?.[1]?.offer || base.price, tpl: focus === 'msg' ? 'ask' : 'offer' };
  renderDetail();
  openSheet('#sheet');
  try {
    const full = await api.get('/api/listing/' + encodeURIComponent(id));
    if (current && current.l.id === id) {
      current.l = { ...base, ...full };
      renderDetail();
    }
  } catch {}
  renderList();
}

function renderDetail() {
  const { l } = current;
  const v = l.verdict || {};
  const photos = l.photos?.length ? l.photos : [l.photo ? l.photo.replace('400x400', '1000x1000') : ''];
  const sc = l.scam || { level: 'ok', reasons: [] };
  const safe =
    sc.level === 'ok'
      ? `<div class="safe ok">✓ Brak sygnałów oszustwa${l.source === 'vinted' && !l.detailsAt ? ' (opis jeszcze niesprawdzony)' : ''}. Płać tylko przez system ${l.source === 'olx' ? 'OLX' : 'Vinted'}.</div>`
      : `<div class="safe ${sc.level}"><b>${sc.level === 'scam' ? '⚠ Wysokie ryzyko oszustwa' : '⚠ Zachowaj ostrożność'}</b> (${sc.score}/100)<ul>${(sc.reasons || []).map((r) => `<li>${esc(r)}</li>`).join('')}</ul>Nigdy nie płać przelewem ani przez link z wiadomości — tylko przez system serwisu.</div>`;
  const s = S.settings;
  const buy = l.buy;
  const calc =
    l.profit != null
      ? `<div class="box"><h4>💰 Zarobek na czysto</h4><div class="calc">
      <div class="sec">Kupno</div>
      <div><span>Cena</span><b>${zl(l.price)}</b></div>
      ${buy?.fee ? `<div><span>${l.source === 'vinted' ? 'Ochrona Kupujących Vinted' : 'Opłata Przesyłki OLX'} ${buy.exactFee ? '<span class="ok-tag">✓ dokładnie</span>' : '≈'}</span><b>+${zl(buy.fee)}</b></div>` : ''}
      ${buy?.shipping ? `<div><span>Paczkomat ≈</span><b>+${zl(buy.shipping)}</b></div>` : ''}
      ${l.repairCost ? `<div><span>Naprawa (${esc(l.damage?.label || '')}) ≈</span><b>+${zl(l.repairCost)}</b></div>` : ''}
      <div class="sec">Sprzedaż (${{ vinted: 'na Vinted', olx: 'na OLX', local: 'lokalnie' }[s.sellOn]})</div>
      <div><span>${l.kind === 'parts' ? 'Cena „na części”' : l.kind === 'resell' ? 'Realna cena rynkowa' : 'Cena po naprawie'}</span><b>${zl(l.resale)}</b></div>
      ${l.sell?.fee ? `<div><span>Prowizja / ogłoszenie</span><b>−${zl(l.sell.fee)}</b></div>` : ''}
      ${l.sell?.packaging ? `<div><span>Pakowanie</span><b>−${zl(l.sell.packaging)}</b></div>` : ''}
      <div class="sum"><span>Na czysto</span><b class="${l.profit >= 0 ? 'down' : 'up'}">${sgn(l.profit)}</b></div>
      <small class="hint" style="margin:0">Na podstawie ${l.marketN || l.partsN || 0} ofert · pewność ${l.confidence || 'niska'} · mediana ${zl(l.market)}. Wysyłka ± kilka zł.</small>
    </div></div>`
      : `<div class="box"><h4>💰 Zarobek</h4><span class="hint">Za mało porównywalnych ofert, żeby policzyć. Uzupełni się po skanie rynku.</span></div>`;
  const offers = l.offers?.length
    ? `<div class="box"><h4>💸 Ile zaproponować?</h4>
      <div class="offers">${l.offers
        .map(
          (o) => `<div class="offer ${current.offer === o.offer ? 'active' : ''}" data-offer="${o.offer}">
          <small>${o.name}</small><b>${zl(o.offer)}</b>
          <div class="bar"><i style="width:${o.chance}%;background:${chanceColor(o.chance)}"></i></div>
          <span class="ch" style="color:${chanceColor(o.chance)}">szansa ~${o.chance}%</span>
          <span class="pr ${o.profit < 0 ? 'up' : ''}">(${sgn(o.profit)} na czysto)</span></div>`
        )
        .join('')}</div>
      <div class="custom-offer"><input id="cOffer" type="number" inputmode="numeric" step="10" value="${current.offer}" aria-label="Twoja kwota" /><span class="info" id="cInfo"></span></div>
      ${l.offerWhy?.length ? `<div class="why">Dlaczego: ${esc(l.offerWhy.join(' · '))}</div>` : ''}
    </div>`
    : '';
  $('#sheet').innerHTML = `
    <div class="grab"></div>
    <div class="sheet-head"><button class="icon-btn" data-act="close" aria-label="Zamknij"><svg viewBox="0 0 24 24"><path d="M15 18 9 12l6-6"/></svg></button><h3>${esc(short(l.model) || 'Ogłoszenie')} ${st(l.storage)}</h3>
      <button class="icon-btn fav ${l.favorite ? 'on' : ''}" style="position:static;background:var(--s1)" data-act="fav" aria-label="Ulubione"><svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-9-9a5 5 0 0 1 9-4 5 5 0 0 1 9 4c-2 4.6-9 9-9 9Z"/></svg></button></div>
    <div class="sb">
      <div class="gallery">${photos.map((p) => `<div style="background-image:url('${esc(p)}')"></div>`).join('')}</div>
      <div>
        <div class="dprice"><b>${zl(l.price)}</b><span class="pill ${l.source}">${l.source === 'olx' ? 'OLX' : 'Vinted'}</span>${l.kind === 'repair' ? '<span class="pill blue">🔧 do naprawy</span>' : l.kind === 'parts' ? '<span class="pill gray">🧩 na części</span>' : ''}</div>
        <p class="dtitle">${esc(l.title)}</p>
        <a class="btn app-btn ${l.source}" ${DESKTOP ? 'data-act="open" href="#"' : `href="${esc(appLink(l))}" target="_blank" rel="noopener"`}>${l.source === 'vinted' ? '🟢' : '🟠'} ${DESKTOP ? 'Otwórz ogłoszenie' : 'Otwórz ogłoszenie w aplikacji'} ${l.source === 'vinted' ? 'Vinted' : 'OLX'}</a>
        <div class="cm">${esc([l.city, (l.createdApprox ? 'wykryte ' : 'dodane ') + ago(l.created) + (/^(teraz|wczoraj)$/.test(ago(l.created)) ? '' : ' temu')].filter(Boolean).join(' · '))}</div>
      </div>
      ${
        v.score != null
          ? `<div class="box ai"><div class="ai-head"><div class="ring" style="--v:${v.score};--c:${scoreColor(v.score)}"><span>${v.score}</span></div><div><small class="hint" style="margin:0">Asystent ocenia</small><b>${esc(v.headline)}</b></div></div>
             <ul>${(v.bullets || []).map((b) => `<li>${esc(b)}</li>`).join('')}</ul></div>`
          : ''
      }
      ${offers}
      ${calc}
      <div class="box"><h4>✉ Wiadomość do sprzedającego</h4>
        <div class="tpl">
          <button class="chip small ${current.tpl === 'offer' ? 'active' : ''}" data-tpl="offer">💸 Propozycja ceny</button>
          <button class="chip small ${current.tpl === 'ask' ? 'active' : ''}" data-tpl="ask">❓ Pytania o stan</button>
          <button class="chip small ${current.tpl === 'quick' ? 'active' : ''}" data-tpl="quick">⚡ Krótko</button>
        </div>
        <textarea id="cText" rows="4"></textarea>
        <div class="btnrow">
          <button class="btn primary" data-act="sendOffer">💸 Zaproponuj ${zl(current.offer)}</button>
          <button class="btn" data-act="sendMsg">✉ Napisz</button>
        </div>
        <small class="hint" style="display:block;margin:8px 0 0">${
          DESKTOP
            ? 'Otworzy się ogłoszenie na Twoim koncie z wpisanym tekstem i kwotą — wysyłasz jednym kliknięciem w okienku.'
            : 'Skopiuję tekst i otworzę ogłoszenie (w aplikacji OLX/Vinted, jeśli ją masz) — wklej i wyślij.'
        }</small>
      </div>
      <div><h4 style="margin:0 0 8px;color:var(--muted);font-size:14px">🛡 Bezpieczeństwo</h4>${safe}</div>
      <div class="box"><h4>📋 Szczegóły</h4><div class="kv">
        <div>Model</div><div>${esc(l.model || '—')} ${st(l.storage)} · ${l.cond === 'new' ? 'nowy' : 'używany'}${l.vintedStatus ? ' (' + esc(l.vintedStatus) + ')' : ''}</div>
        <div>Bateria</div><div>${l.battery ? l.battery + '%' : '—'}</div>
        ${l.damage?.label ? `<div>Uszkodzenia</div><div>${esc(l.damage.label)}</div>` : ''}
        <div>Popyt</div><div>${l.demand?.level ? { high: '🔥 wysoki', mid: 'średni', low: 'niski' }[l.demand.level] + (l.demand.sellDays ? ` · schodzi w ~${Math.round(l.demand.sellDays)} dni` : '') : 'zbieram dane'}</div>
        <div>Sprzedający</div><div>${esc(l.seller || '—')}${l.business ? ' (firma)' : ''}${l.sellerSince ? ' · od ' + new Date(l.sellerSince).toLocaleDateString('pl-PL') : ''}</div>
        <div>Historia ceny</div><div>${(l.priceHistory || []).map((h) => `${new Date(h.t).toLocaleDateString('pl-PL')}: ${zl(h.p)}`).join('<br>') || '—'}</div>
      </div></div>
      ${l.description ? `<div class="box"><h4>📝 Opis</h4><div class="desc">${esc(l.description)}</div></div>` : ''}
      <div class="btnrow">
        <button class="btn" data-act="open">↗ Otwórz ogłoszenie</button>
        <button class="btn ghost" data-act="hide">Ukryj</button>
      </div>
    </div>`;
  updateComposer();
  const inp = $('#cOffer');
  if (inp)
    inp.addEventListener('input', () => {
      current.offer = Number(inp.value) || l.price;
      $$('.offer').forEach((o) => o.classList.toggle('active', Number(o.dataset.offer) === current.offer));
      updateComposer();
    });
}

function updateComposer() {
  const { l } = current;
  const o = current.offer;
  $('#cText').value = TPL[current.tpl](l, o);
  const sendBtn = $('[data-act="sendOffer"]');
  if (sendBtn) sendBtn.textContent = '💸 Zaproponuj ' + zl(o);
  const info = $('#cInfo');
  if (info && l.sell) {
    const ch = chanceClient(l, o);
    const p = Math.round(l.sell.net - buyCostClient(l, o) - (l.repairCost || 0));
    info.innerHTML = `szansa <b style="color:${chanceColor(ch)}">~${ch}%</b> · <b class="${p >= 0 ? 'down' : 'up'}">${sgn(p)}</b> na czysto`;
  }
}

async function contact(kind) {
  const { l } = current;
  const text = $('#cText').value;
  if (DESKTOP) {
    const r = await DESKTOP.contact({ url: l.url, kind, text, offer: kind === 'offer' ? current.offer : null });
    toast(r?.result === 'filled' ? 'Wpisałem tekst w okienku ogłoszenia — sprawdź i kliknij „Wyślij”.' : 'Otworzyłem ogłoszenie. Tekst jest w schowku — wklej Ctrl+V.', 5000);
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
  } catch {}
  window.open(appLink(l), '_blank', 'noopener');
  toast('Tekst skopiowany ✓ — w ogłoszeniu kliknij „Napisz” / „Zaproponuj cenę” i wklej.', 5000);
}

// ================= arkusze =================
function openSheet(sel) {
  $('#backdrop').classList.remove('hidden');
  $(sel).classList.remove('hidden');
  $(sel).scrollTop = 0;
  document.body.style.overflow = 'hidden';
  history.pushState({ sheet: sel }, '');
}
function closeSheets(fromPop) {
  if ($('#backdrop').classList.contains('hidden')) return;
  $('#backdrop').classList.add('hidden');
  $('#sheet').classList.add('hidden');
  $('#filterSheet').classList.add('hidden');
  document.body.style.overflow = '';
  current = null;
  if (!fromPop && history.state?.sheet) history.back();
}
window.addEventListener('popstate', () => closeSheets(true));

function renderFilters() {
  const models = S?.models || [];
  const storages = [64, 128, 256, 512, 1024];
  $('#filterSheet').innerHTML = `
    <div class="grab"></div>
    <div class="sheet-head"><h3>Filtry</h3><button class="btn ghost" data-f="reset">Wyczyść</button><button class="icon-btn" data-act="close" aria-label="Zamknij"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
    <div class="sb">
      <div class="field"><span>Budżet</span><div class="budget"><input id="fBudget" type="number" inputmode="numeric" placeholder="Do ilu zł?" value="${ui.budget || ''}" /><span class="suffix">zł</span></div></div>
      <div class="field"><span>Model ${ui.models.length ? `(${ui.models.length})` : '(wszystkie)'}</span><div class="modelgrid">${models
        .map((m) => `<button class="chip small ${ui.models.includes(m) ? 'active' : ''}" data-model="${esc(m)}">${esc(short(m))}</button>`)
        .join('')}</div></div>
      <div class="field"><span>Pamięć</span><div class="seg">${['', ...storages].map((g) => `<button class="${(ui.storage || '') == g ? 'active' : ''}" data-storage="${g}">${g ? st(g).replace(' ', '') : 'Każda'}</button>`).join('')}</div></div>
      <div class="field"><span>Dodane</span><div class="seg">${[
        [0, 'Kiedykolwiek'],
        [24, '24 h'],
        [72, '3 dni'],
        [168, '7 dni'],
      ]
        .map(([h, t]) => `<button class="${ui.age == h ? 'active' : ''}" data-age="${h}">${t}</button>`)
        .join('')}</div></div>
      <div>
        <label class="switch"><span>OLX</span><input type="checkbox" data-ui="olx" ${ui.olx ? 'checked' : ''}></label>
        <label class="switch"><span>Vinted</span><input type="checkbox" data-ui="vinted" ${ui.vinted ? 'checked' : ''}></label>
        <label class="switch"><span>Wszystkie ogłoszenia<small>nie tylko okazje</small></span><input type="checkbox" data-ui="showAll" ${ui.showAll ? 'checked' : ''}></label>
        <label class="switch"><span>Pokaż podejrzane<small>możliwy scam — ostrożnie</small></span><input type="checkbox" data-ui="showScam" ${ui.showScam ? 'checked' : ''}></label>
      </div>
      <div class="field"><span>Minimalny zarobek na czysto: <b id="mpv">${zl(S.settings.minProfit)}</b></span><input type="range" id="fMinProfit" min="0" max="1000" step="10" value="${S.settings.minProfit}"></div>
      <button class="btn primary block" data-act="close">Pokaż wyniki</button>
    </div>`;
}

// ================= rynek =================
function spark(points) {
  if (!points || points.length < 2) return '';
  const w = 64, h = 22;
  const xs = points.map((p) => p.t), ys = points.map((p) => p.v);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const X = (t) => (x1 === x0 ? w / 2 : ((t - x0) / (x1 - x0)) * (w - 4) + 2);
  const Y = (v) => (y1 === y0 ? h / 2 : h - 3 - ((v - y0) / (y1 - y0)) * (h - 6));
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ');
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="width:${w}px;height:${h}px"><path d="${d}" stroke="${ys.at(-1) > ys[0] ? '#ff8a80' : '#5ee08f'}" stroke-width="2" fill="none"/></svg>`;
}

let mCond = 'used';
function renderMarket() {
  if (!S) return;
  const q = ($('#mSearch').value || '').trim().toLowerCase().replace('iphone', '').trim();
  const demand = new Map((S.demand || []).map((d) => [d.model, d]));
  const byModel = new Map();
  for (const m of S.market) {
    if (m.cond !== mCond) continue;
    if (q && !m.model.toLowerCase().includes(q)) continue;
    if (!byModel.has(m.model)) byModel.set(m.model, []);
    byModel.get(m.model).push(m);
  }
  const html = [...byModel.entries()]
    .map(([model, rows]) => {
      const d = demand.get(model);
      const lvl = d?.level;
      const dcol = lvl === 'high' ? '#22c55e' : lvl === 'mid' ? '#f59e0b' : '#ef4444';
      const dtxt = lvl
        ? `<span class="demand" title="${Math.round((d.sellShare || 0) * 100)}% sprawdzonych ofert zniknęło (${d.checked} spr.)">Popyt: <b style="color:${dcol}">${{ high: 'wysoki', mid: 'średni', low: 'niski' }[lvl]}</b><span class="dmeter"><i style="width:${d.index}%;background:${dcol}"></i></span>${d.sellDays ? `~${Math.round(d.sellDays)} dni` : ''}</span>`
        : `<span class="demand">Popyt: zbieram dane${d?.perDay ? ` · ${d.perDay} nowych/dzień` : ''}</span>`;
      return `<div class="mcard"><div class="mhead"><b>${esc(model)}</b>${dtxt}</div>${rows
        .map((r) => {
          const t = r.trend;
          let tr = '<span class="flat">—</span>';
          if (t && t.pct != null && isFinite(t.pct)) {
            const p = t.pct;
            const cls = Math.abs(p) < 2 ? 'flat' : p > 0 ? 'up' : 'down';
            tr = `<span class="${cls}">${Math.abs(p) < 2 ? '→' : p > 0 ? '▲' : '▼'} ${p > 0 ? '+' : ''}${p.toFixed(1)}%</span>${spark(t.points)}`;
          }
          return `<div class="mrow" data-model="${esc(model)}" data-storage="${r.storage}"><span class="st">${r.storageLabel}</span><span class="pr"><b>${zl(r.fair)}</b><small>mediana ${zl(r.median)} · od ${zl(r.min)} · ${r.n} ofert</small></span><span class="tr">${tr}</span></div>`;
        })
        .join('')}</div>`;
    })
    .join('');
  $('#marketList').innerHTML =
    html ||
    `<div class="empty"><b>Brak danych rynku</b>Ceny zbierają się automatycznie (pełny skan raz dziennie).<br><button class="btn primary" data-act="deep">📊 Skanuj rynek teraz</button></div>`;
}

// ================= ustawienia =================
function renderSettings() {
  if (!S) return;
  const s = S.settings;
  const seg = (key, opts) => `<div class="seg" data-seg="${key}">${opts.map(([v, t]) => `<button class="${s[key] == v ? 'active' : ''}" data-v="${v}">${t}</button>`).join('')}</div>`;
  const num = (key, step = 1) => `<input type="number" inputmode="decimal" step="${step}" data-set="${key}" value="${s[key] ?? ''}">`;
  const sw = (key, title, sub) => `<label class="switch"><span>${title}${sub ? `<small>${sub}</small>` : ''}</span><input type="checkbox" data-set="${key}" ${s[key] ? 'checked' : ''}></label>`;
  $('#settingsBox').innerHTML = `
    <div class="group"><h4>Okazje</h4>
      <div class="srow"><span>Budżet<small>pokazuj telefony do tej kwoty (puste = bez limitu)</small></span>${num('budget', 50)}</div>
      <div class="srow"><span>Minimalny zarobek na czysto (zł)</span>${num('minProfit', 10)}</div>
      ${sw('vintedFirst', '🟢 Vinted na górze', 'OLX niżej — chyba że trafi się perfekcyjna okazja')}
      ${sw('showRepair', '🔧 Okazje do naprawy', 'zbity ekran, bateria, tył — z kosztem naprawy')}
      ${sw('showParts', '🧩 Okazje na części', 'iCloud, zalane, niewłączające się')}
    </div>
    <div class="group"><h4>Gdzie odsprzedajesz</h4>
      <div class="srow"><span>Sprzedaż</span>${seg('sellOn', [['vinted', 'Vinted'], ['olx', 'OLX'], ['local', 'Lokalnie']])}</div>
      <div class="srow"><span>Kupując na OLX</span>${seg('olxBuyMode', [['ship', 'Przesyłka OLX'], ['pickup', 'Odbiór osobisty']])}</div>
      <details class="adv"><summary>Opłaty i koszty (zaawansowane) ▾</summary>
        <div class="srow"><span>Paczkomat przy zakupie (zł)</span>${num('buyShipping', 0.5)}</div>
        <div class="srow"><span>Pakowanie przy sprzedaży (zł)</span>${num('packaging', 1)}</div>
        <div class="srow"><span>Vinted — ochrona kupującego (%)<small>dokładna kwota brana z ogłoszenia, gdy dostępna</small></span>${num('vintedBuyerPct', 0.1)}</div>
        <div class="srow"><span>Vinted — ochrona, część stała (zł)</span>${num('vintedBuyerFixed', 0.01)}</div>
        <div class="srow"><span>OLX — opłata kupującego (%)<small>sprawdź aktualną stawkę Przesyłki OLX</small></span>${num('olxBuyerPct', 0.1)}</div>
        <div class="srow"><span>OLX — opłata stała (zł)</span>${num('olxBuyerFixed', 0.01)}</div>
        <div class="srow"><span>Prowizja przy sprzedaży (%)</span>${num('sellFeePct', 0.1)}</div>
        <div class="srow"><span>Opłata za ogłoszenie (zł)</span>${num('sellFeeFixed', 1)}</div>
        <div class="srow"><span>Ceny napraw ×<small>1 = średnie ceny serwisów; 0,7 = naprawiasz sam</small></span>${num('repairFactor', 0.05)}</div>
      </details>
    </div>
    <div class="group"><h4>Odświeżanie</h4>
      ${STATIC ? `<div class="srow"><span>Skanowanie<small>automatycznie co ~15 min na serwerach GitHuba${S.lastRun ? ' · ostatnio ' + new Date(S.lastRun).toLocaleString('pl-PL') : ''}</small></span></div>` : `${sw('autoRefresh', 'Automatyczne odświeżanie', 'nowe ogłoszenia + pełny skan rynku raz dziennie')}
      <div class="srow"><span>Co ile minut</span>${seg('intervalMin', [[2, '2'], [5, '5'], [10, '10'], [30, '30']])}</div>`}
      ${sw('notify', 'Powiadomienia o okazjach', STATIC ? 'gdy aplikacja jest otwarta lub w tle' : '')}
      <div class="srow"><span>Pełny skan rynku<small>${S.deepAt ? 'ostatnio ' + new Date(S.deepAt).toLocaleString('pl-PL') : 'jeszcze nie było'}${STATIC ? ' · robi się sam raz na dobę' : ''}</small></span>${STATIC ? '' : '<button class="btn" data-act="deep">📊 Skanuj</button>'}</div>
    </div>
    ${
      DESKTOP
        ? `<div class="group"><h4>Konta (do pisania i ofert)</h4>
      <div class="srow"><span>OLX<small id="sessOlx">…</small></span><button class="btn" data-act="loginOlx">Zaloguj</button></div>
      <div class="srow"><span>Vinted<small id="sessVinted">…</small></span><button class="btn" data-act="loginVinted">Zaloguj</button></div>
      <div class="srow"><span>Wiadomości</span><button class="btn" data-act="inbox">✉ Otwórz skrzynki</button></div>
      <div class="srow"><span>Wyloguj wszędzie</span><button class="btn danger" data-act="logout">Wyloguj</button></div></div>`
        : ''
    }
    <div class="group"><h4>Dane</h4>
      <div class="srow"><span>Ogłoszeń w bazie<small>${STATIC ? 'ulubione, ukryte i ustawienia zapisują się w tym urządzeniu' : 'zapisuje się na bieżąco — nic nie ginie po zamknięciu'}</small></span><b>${S.total}</b></div>
      <div class="srow"><span>Ukryte (${S.hiddenCount})</span><button class="btn" data-act="unhide">Przywróć</button></div>
      <div class="srow"><span>Oznacz wszystko jako przejrzane</span><button class="btn" data-act="allViewed">OK</button></div>
      <div class="srow"><span>${STATIC ? 'Wyczyść ulubione i ukryte' : 'Usuń zebrane dane'}</span><button class="btn danger" data-act="clear">Usuń</button></div>
      ${api.token ? '<div class="srow"><span>Wyloguj z aplikacji</span><button class="btn" data-act="appLogout">Wyloguj</button></div>' : ''}
    </div>`;
  if (DESKTOP)
    DESKTOP.sessionStatus().then((x) => {
      $('#sessOlx') && ($('#sessOlx').textContent = x.olx ? '✓ zalogowano' : 'niezalogowano');
      $('#sessVinted') && ($('#sessVinted').textContent = x.vinted ? '✓ zalogowano' : 'niezalogowano');
    });
}

// ================= status =================
let status = {};
function renderStatus() {
  const s = status;
  const parts = [];
  if (s.busy) parts.push(s.text);
  else if (s.lastRun) parts.push('Odświeżono ' + ago(s.lastRun) + (Date.now() - s.lastRun < 60000 ? '' : ' temu'));
  const errs = Object.values(s.errors || {});
  if (errs.length) parts.push('⚠ ' + errs[0]);
  $('#statusLine').textContent = parts.join(' · ');
  $('#navStatus').innerHTML = esc(parts.join('\n')).replace(/\n/g, '<br>');
  $('#btnRefresh').classList.toggle('spin', !!s.busy);
  const bar = $('#progressBar');
  if (s.busy) {
    if (s.busy === 'deep' && s.progress != null) {
      bar.classList.remove('indet');
      bar.style.width = Math.round(s.progress * 100) + '%';
    } else bar.classList.add('indet');
  } else {
    bar.classList.remove('indet');
    bar.style.width = '0';
  }
}

let es;
let lastSeenRun = null;
async function pollStatic() {
  try {
    const r = await fetch('status.json?t=' + Date.now(), { cache: 'no-store' });
    const s = await r.json();
    status = { lastRun: s.lastRun, errors: s.errors || {}, busy: null };
    renderStatus();
    if (lastSeenRun && s.lastRun !== lastSeenRun) {
      const before = new Set((S?.listings || []).filter((l) => l.deal).map((l) => l.id));
      await local.fetchData();
      await load();
      const fresh = S.listings.filter((l) => l.deal && l.scam?.level === 'ok' && !before.has(l.id) && (!ui.budget || l.price <= ui.budget)).sort((a, b) => b.profit - a.profit);
      if (fresh.length) {
        const d = fresh[0];
        if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
          const n = new Notification(fresh.length > 1 ? fresh.length + ' nowe okazje' : 'Nowa okazja!', { body: d.title + '\n' + zl(d.price) + ' → ' + sgn(d.profit) + ' na czysto', icon: 'icon-192.png', tag: 'deal' });
          n.onclick = () => {
            window.focus();
            openDetail(d.id);
          };
        } else toast('🔥 ' + d.title + ' — ' + sgn(d.profit) + ' na czysto', 5000);
      }
    }
    lastSeenRun = s.lastRun;
  } catch {}
}

function connectEvents() {
  if (STATIC) {
    pollStatic();
    setInterval(pollStatic, 120000);
    return;
  }
  if (es) es.close();
  es = new EventSource('/api/events' + (api.token ? '?token=' + encodeURIComponent(api.token) : ''));
  es.addEventListener('status', (e) => {
    status = JSON.parse(e.data);
    renderStatus();
  });
  let t;
  es.addEventListener('updated', () => {
    clearTimeout(t);
    t = setTimeout(load, 400);
  });
  es.addEventListener('deals', (e) => {
    const deals = JSON.parse(e.data);
    if (!deals.length || DESKTOP) return;
    const d = deals[0];
    if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
      const n = new Notification(deals.length > 1 ? `${deals.length} nowe okazje` : 'Nowa okazja!', { body: `${d.title}\n${zl(d.price)} → ${sgn(d.profit)} na czysto`, icon: 'icon-192.png', tag: 'deal' });
      n.onclick = () => {
        window.focus();
        openDetail(d.id);
      };
    } else toast(`🔥 ${d.title} — ${sgn(d.profit)} na czysto`, 5000);
  });
  es.onerror = () => {};
}

// ================= render / zdarzenia =================
const TITLES = { deals: 'Okazje', market: 'Ceny rynkowe', favs: 'Ulubione', settings: 'Ustawienia' };
function setView(v) {
  ui.view = v;
  saveUi();
  $$('.nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
  $$('.view').forEach((s) => s.classList.toggle('active', s.id === 'view-' + v));
  $('#viewTitle').textContent = TITLES[v];
  window.scrollTo({ top: 0 });
  if (v === 'settings') renderSettings();
  if (v === 'market') renderMarket();
}

function renderAll() {
  if (ui.budget && !$('#budget').matches(':focus')) $('#budget').value = ui.budget;
  renderList();
  if (ui.view === 'market') renderMarket();
  if (ui.view === 'settings' && !document.activeElement?.matches('#settingsBox input')) renderSettings();
  status = { ...status, ...(S ? { busy: S.busy, lastRun: S.lastRun, errors: S.errors, text: S.text } : {}) };
  renderStatus();
}

async function patchListing(id, patch) {
  const l = S.listings.find((x) => x.id === id);
  if (l) Object.assign(l, patch);
  renderList();
  cacheState();
  try {
    await api.post('/api/patch', { id, patch });
  } catch {}
}

async function onAct(act, el) {
  const id = el.closest('[data-id]')?.dataset.id || current?.l.id;
  switch (act) {
    case 'fav': {
      const l = S.listings.find((x) => x.id === id);
      if (!l) return;
      await patchListing(id, { favorite: !l.favorite });
      toast(l.favorite ? '♥ Zapisano w ulubionych' : 'Usunięto z ulubionych', 1500);
      if (current) {
        current.l.favorite = l.favorite;
        renderDetail();
      }
      return;
    }
    case 'hide':
      await patchListing(id, { hidden: true });
      closeSheets();
      toast('Ukryto', 1200);
      return;
    case 'close':
      return closeSheets();
    case 'open':
      return DESKTOP ? DESKTOP.open(current.l.url) : window.open(appLink(current.l), '_blank', 'noopener');
    case 'sendOffer':
      return contact('offer');
    case 'sendMsg':
      return contact('message');
    case 'deep':
      await api.post('/api/scan', { kind: 'deep' });
      return toast('Skanuję cały rynek — to potrwa kilka minut', 3000);
    case 'showAll':
      ui.showAll = true;
      saveUi();
      return renderList();
    case 'clearFilters':
      Object.assign(ui, { budget: null, models: [], storage: null, age: 0 });
      $('#budget').value = '';
      saveUi();
      saveSettings({ budget: null }, true);
      return renderList();
    case 'loginOlx':
      return DESKTOP.login('olx');
    case 'loginVinted':
      return DESKTOP.login('vinted');
    case 'inbox':
      return DESKTOP.inbox();
    case 'logout':
      if (confirm('Wylogować z OLX i Vinted?')) {
        await DESKTOP.logout();
        renderSettings();
      }
      return;
    case 'unhide':
      await api.post('/api/unhide-all');
      return load();
    case 'allViewed':
      await api.post('/api/mark-all-viewed');
      return load();
    case 'clear':
      if (confirm('Usunąć wszystkie zebrane ogłoszenia (poza ulubionymi) i historię cen?')) {
        await api.post('/api/clear');
        load();
      }
      return;
    case 'appLogout':
      api.token = '';
      LS.set('token', '');
      return location.reload();
  }
}

document.addEventListener('click', (e) => {
  const actEl = e.target.closest('[data-act]');
  if (actEl) {
    e.stopPropagation();
    return onAct(actEl.dataset.act, actEl);
  }
  const card = e.target.closest('.card');
  if (card) return openDetail(card.dataset.id);
  const nav = e.target.closest('.nav button[data-view]');
  if (nav) return setView(nav.dataset.view);
  const sort = e.target.closest('#sortChips [data-sort]');
  if (sort) {
    ui.sort = sort.dataset.sort;
    page = 1;
    saveUi();
    return renderList();
  }
  const kind = e.target.closest('#kindChips [data-kind]');
  if (kind) {
    ui.kind = kind.dataset.kind;
    page = 1;
    saveUi();
    if (ui.kind === 'repair' && !S.settings.showRepair) saveSettings({ showRepair: true }, true), setTimeout(load, 700);
    if (ui.kind === 'parts' && !S.settings.showParts) saveSettings({ showParts: true }, true), setTimeout(load, 700);
    return renderList();
  }
  const tog = e.target.closest('#kindChips [data-toggle]');
  if (tog) {
    ui.showAll = !ui.showAll;
    saveUi();
    return renderList();
  }
  const offer = e.target.closest('.offer[data-offer]');
  if (offer) {
    current.offer = Number(offer.dataset.offer);
    current.tpl = 'offer';
    $('#cOffer').value = current.offer;
    $$('.offer').forEach((o) => o.classList.toggle('active', o === offer));
    $$('[data-tpl]').forEach((b) => b.classList.toggle('active', b.dataset.tpl === 'offer'));
    return updateComposer();
  }
  const tpl = e.target.closest('[data-tpl]');
  if (tpl) {
    current.tpl = tpl.dataset.tpl;
    $$('[data-tpl]').forEach((b) => b.classList.toggle('active', b === tpl));
    return updateComposer();
  }
  const mrow = e.target.closest('.mrow');
  if (mrow) {
    Object.assign(ui, { models: [mrow.dataset.model], storage: Number(mrow.dataset.storage), showAll: true, sort: 'price', kind: 'all' });
    saveUi();
    page = 1;
    setView('deals');
    return renderList();
  }
  // filtry
  const fm = e.target.closest('#filterSheet [data-model]');
  if (fm) {
    const m = fm.dataset.model;
    ui.models = ui.models.includes(m) ? ui.models.filter((x) => x !== m) : [...ui.models, m];
    saveUi();
    renderFilters();
    return renderList();
  }
  const fs = e.target.closest('#filterSheet [data-storage]');
  if (fs) {
    ui.storage = fs.dataset.storage ? Number(fs.dataset.storage) : null;
    saveUi();
    renderFilters();
    return renderList();
  }
  const fa = e.target.closest('#filterSheet [data-age]');
  if (fa) {
    ui.age = Number(fa.dataset.age);
    saveUi();
    renderFilters();
    return renderList();
  }
  if (e.target.closest('#filterSheet [data-f="reset"]')) {
    Object.assign(ui, { models: [], storage: null, olx: true, vinted: true, showAll: false, showScam: false, age: 0 });
    saveUi();
    renderFilters();
    return renderList();
  }
  const segBtn = e.target.closest('#settingsBox [data-seg] button');
  if (segBtn) {
    const key = segBtn.parentElement.dataset.seg;
    let v = segBtn.dataset.v;
    if (key === 'intervalMin') v = Number(v);
    saveSettings({ [key]: v });
    $$('button', segBtn.parentElement).forEach((b) => b.classList.toggle('active', b === segBtn));
    setTimeout(load, 700);
  }
});

$('#backdrop').addEventListener('click', () => closeSheets());
document.addEventListener('keydown', (e) => e.key === 'Escape' && closeSheets());
$('#btnRefresh').addEventListener('click', async () => {
  try {
    await api.post('/api/scan', { kind: 'quick' });
    if (STATIC) {
      await load();
      toast('Masz najświeższe dane — serwer skanuje OLX i Vinted co ~15 min', 2500);
    } else toast('Szukam nowych ogłoszeń…', 1500);
  } catch {}
});
$('#btnFilters').addEventListener('click', () => {
  renderFilters();
  openSheet('#filterSheet');
});
$('#btnMore').addEventListener('click', () => {
  page++;
  renderList();
});

let budgetT;
$('#budget').addEventListener('input', (e) => {
  ui.budget = Number(e.target.value) || null;
  page = 1;
  saveUi();
  renderList();
  clearTimeout(budgetT);
  budgetT = setTimeout(() => saveSettings({ budget: ui.budget }, true), 600);
});
$('#mSearch').addEventListener('input', renderMarket);
$('#mUsed').addEventListener('click', () => {
  mCond = 'used';
  $('#mUsed').classList.add('active');
  $('#mNew').classList.remove('active');
  renderMarket();
});
$('#mNew').addEventListener('click', () => {
  mCond = 'new';
  $('#mNew').classList.add('active');
  $('#mUsed').classList.remove('active');
  renderMarket();
});

document.addEventListener('change', (e) => {
  const u = e.target.closest('#filterSheet [data-ui]');
  if (u) {
    ui[u.dataset.ui] = u.checked;
    saveUi();
    renderList();
    return;
  }
  const set = e.target.closest('#settingsBox [data-set]');
  if (set) {
    const key = set.dataset.set;
    let v = set.type === 'checkbox' ? set.checked : set.value === '' ? null : Number(set.value);
    if (key === 'budget') {
      ui.budget = v;
      $('#budget').value = v || '';
      saveUi();
    }
    if (key === 'notify' && v && !DESKTOP && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission();
    saveSettings({ [key]: v });
    setTimeout(load, 700);
  }
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'fMinProfit') {
    $('#mpv').textContent = zl(Number(e.target.value));
    S.settings.minProfit = Number(e.target.value);
    saveSettings({ minProfit: Number(e.target.value) }, true);
    clearTimeout(window._mpT);
    window._mpT = setTimeout(load, 700);
  }
  if (e.target.id === 'fBudget') {
    ui.budget = Number(e.target.value) || null;
    $('#budget').value = e.target.value;
    saveUi();
    renderList();
    clearTimeout(budgetT);
    budgetT = setTimeout(() => saveSettings({ budget: ui.budget }, true), 600);
  }
});

// ================= logowanie do aplikacji (hosting) =================
function showLogin() {
  $('#login').classList.remove('hidden');
  setTimeout(() => $('#loginPass').focus(), 50);
}
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#loginErr').textContent = '';
  try {
    const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: $('#loginPass').value }) });
    if (!r.ok) throw new Error();
    api.token = (await r.json()).token;
    LS.set('token', api.token);
    $('#login').classList.add('hidden');
    connectEvents();
    load();
  } catch {
    $('#loginErr').textContent = 'Złe hasło';
  }
});

// ================= start =================
(async function start() {
  if (STATIC) local.init();
  setView(ui.view);
  renderAll(); // natychmiast z pamięci
  try {
    const hello = await fetch('/api/hello').then((r) => r.json());
    if (hello.needPassword && !api.token) return showLogin();
  } catch {}
  connectEvents();
  load();
  setInterval(() => {
    renderStatus();
    if (!document.hidden && !current) renderList();
  }, 60000);
  document.addEventListener('visibilitychange', () => !document.hidden && load());
  if ('serviceWorker' in navigator && !DESKTOP && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
