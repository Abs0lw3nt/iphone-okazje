// Silnik: skanowanie, harmonogram, sprawdzanie sprzedanych (popyt), budowanie stanu dla UI.
const { EventEmitter } = require('events');
const { Store } = require('./store');
const { scanOlx, checkOlx, scanVinted, vintedDetails } = require('./sources');
const { computeMarket, computeParts, computeDemand, annotate, isEligible, MODEL_ORDER } = require('./stats');
const { MODELS } = require('./parse');

const DAY = 86400000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// zapytania dla pełnego skanu rynku (każdy model osobno)
const DEEP_QUERIES = MODELS.map((m) => m.toLowerCase().replace('iphone se 2020', 'iphone se 2020').replace(' mini', ' mini'));

// pola wysyłane do listy (bez ciężkich opisów)
const LIGHT_DROP = ['description', 'priceHistory', 'photos', 'offerWhy'];

class Engine extends EventEmitter {
  constructor({ dataDir, drivers }) {
    super();
    this.store = new Store(dataDir);
    this.drivers = drivers || null; // { olx, vinted }
    this.busy = null;
    this.cancelFlag = false;
    this.errors = {};
    this.lastRun = this.store.data.meta.lastRun || null;
    this.nextRunAt = null;
    this.progress = null;
    this.statusText = '—';
    this.store.prune();
    this.recompute();
    this.scheduleNext();
    this._timer = setInterval(() => this.tick(), 10000);
  }

  get settings() {
    return this.store.settings;
  }

  recompute() {
    const all = this.store.all();
    this.market = computeMarket(all, this.store.data.snapshots);
    this.ctx = {
      marketByKey: new Map(this.market.map((m) => [m.key, m])),
      partsByModel: computeParts(all),
      demandByModel: computeDemand(all),
    };
  }

  annotate(l) {
    return annotate(l, this.ctx, this.settings);
  }

  status(text, extra = {}) {
    this.statusText = text;
    if ('progress' in extra) this.progress = extra.progress;
    this.emit('status', this.statusPayload());
  }

  statusPayload() {
    return { text: this.statusText, busy: this.busy, lastRun: this.lastRun, nextRunAt: this.nextRunAt, errors: this.errors, progress: this.progress };
  }

  scheduleNext() {
    const s = this.settings;
    this.nextRunAt = s.autoRefresh ? Date.now() + Math.max(1, s.intervalMin) * 60000 : null;
  }

  tick() {
    if (this.busy || !this.drivers) return;
    const meta = this.store.data.meta;
    if (this.settings.autoRefresh && meta.initialized && Date.now() - (meta.deepAt || 0) > DAY) this.runScan('deep');
    else if (this.nextRunAt && Date.now() >= this.nextRunAt) this.runScan('quick');
  }

  async runScan(kind = 'quick') {
    if (this.busy) return { ok: false, reason: 'busy' };
    if (!this.drivers) {
      this.errors = { app: 'Brak przeglądarki do skanowania (zainstaluj Playwright na serwerze)' };
      this.status('Skanowanie niedostępne');
      return { ok: false };
    }
    this.busy = kind;
    this.cancelFlag = false;
    this.errors = {};
    const s = this.settings;
    const fresh = [];
    let fetched = 0;
    const tasks = [];
    if (kind === 'quick') {
      tasks.push({ src: 'olx', label: 'OLX — najnowsze iPhone’y', fn: () => scanOlx(this.drivers.olx, { pages: s.olxPages }) });
      tasks.push({ src: 'vinted', label: 'Vinted — najnowsze iPhone’y', fn: () => scanVinted(this.drivers.vinted, { query: 'iphone', pages: s.vintedPages }) });
    } else {
      for (const q of DEEP_QUERIES) {
        tasks.push({ src: 'olx', label: `OLX — ${q}`, fn: () => scanOlx(this.drivers.olx, { query: q, pages: 2 }) });
        tasks.push({ src: 'vinted', label: `Vinted — ${q}`, fn: () => scanVinted(this.drivers.vinted, { query: q, pages: 1 }) });
      }
    }
    try {
      for (let i = 0; i < tasks.length && !this.cancelFlag; i++) {
        const t = tasks[i];
        if (kind === 'deep' && this.errors[t.src] && /weryfikac|HTTP 403|przeglądarki/.test(this.errors[t.src])) continue;
        this.status(t.label, { progress: i / tasks.length });
        try {
          const items = await t.fn();
          fetched += items.length;
          fresh.push(...this.store.upsert(items));
        } catch (e) {
          this.errors[t.src] = e.message;
        }
      }
      this.recompute();
      await this.enrichVinted(kind);
      await this.checkGone(kind === 'deep' ? 120 : 15);
      this.recompute();
      this.store.addSnapshots(this.market);
      const meta = this.store.data.meta;
      meta.lastRun = this.lastRun = Date.now();
      if (kind === 'quick' && meta.initialized) this.notifyDeals(fresh);
      meta.initialized = true;
      if (kind === 'deep' && !this.cancelFlag) meta.deepAt = Date.now();
      this.store.save();
    } finally {
      this.busy = null;
      this.scheduleNext();
      this.status(`Gotowe: ${fetched} ogłoszeń, nowych ${fresh.length}${Object.keys(this.errors).length ? ' (z błędami)' : ''}`, { progress: null });
      this.emit('updated', { fresh: fresh.length });
    }
    return { ok: true, fetched, fresh: fresh.length };
  }

  // Vinted nie podaje opisu na liście — dociągamy go dla kandydatów na okazję (scam, uszkodzenia)
  async enrichVinted(kind) {
    const cands = this.store
      .all()
      .filter((l) => l.source === 'vinted' && !l.detailsAt && !l.goneAt && Date.now() - l.firstSeen < DAY)
      .map((l) => this.annotate(l))
      .filter((l) => (l.profit ?? -1) >= Math.min(50, this.settings.minProfit) || (l.discount ?? 0) >= 25)
      .sort((a, b) => (b.profit ?? 0) - (a.profit ?? 0))
      .slice(0, kind === 'deep' ? 25 : 10);
    for (let i = 0; i < cands.length && !this.cancelFlag; i++) {
      this.status(`Vinted — czytam opis okazji ${i + 1}/${cands.length}`);
      const d = await vintedDetails(this.drivers.vinted, cands[i].url).catch(() => null);
      const patch = { detailsAt: Date.now() };
      if (d) {
        Object.assign(patch, { description: d.description, photos: d.photos, photoCount: d.photoCount, seller: d.seller || cands[i].seller });
        if (d.sold) patch.goneAt = Date.now();
        // ponowna klasyfikacja z opisem (uszkodzenia, bateria)
        const { classify } = require('./parse');
        const c = classify({ title: cands[i].title, description: d.description, price: cands[i].price, condHint: cands[i].cond, strict: true });
        Object.assign(patch, { flags: c.flags, battery: c.battery || cands[i].battery, storage: cands[i].storage || c.storage });
      }
      this.store.patchListing(cands[i].id, patch);
      await sleep(600 + Math.random() * 800);
    }
  }

  // Sprawdza, czy starsze ogłoszenia OLX jeszcze wiszą -> popyt (jak szybko schodzi) + chowanie sprzedanych
  async checkGone(limit) {
    const now = Date.now();
    const cands = this.store
      .all()
      .filter((l) => l.source === 'olx' && !l.goneAt && isEligible(l) && now - l.created > 2 * DAY && now - l.created < 45 * DAY && now - (l.checkedAt || 0) > 2 * DAY)
      .sort((a, b) => (a.checkedAt || 0) - (b.checkedAt || 0) || b.created - a.created)
      .slice(0, limit);
    for (let i = 0; i < cands.length && !this.cancelFlag; i++) {
      if (i % 5 === 0) this.status(`Sprawdzam popyt (czy ogłoszenia zniknęły) ${i + 1}/${cands.length}`);
      try {
        const r = await checkOlx(this.drivers.olx, cands[i].id);
        const patch = { checkedAt: Date.now() };
        if (r.gone) patch.goneAt = Date.now();
        else if (r.item) {
          if (r.item.price != null && r.item.price !== cands[i].price) this.store.upsert([r.item]);
        }
        this.store.patchListing(cands[i].id, patch);
      } catch (e) {
        this.errors.olx = e.message;
        break;
      }
      await sleep(400 + Math.random() * 500);
    }
  }

  notifyDeals(fresh) {
    if (!this.settings.notify) return;
    const s = this.settings;
    const deals = fresh
      .map((l) => this.annotate(l))
      .filter((l) => l.deal && l.scam.level === 'ok' && (!s.watchModels?.length || s.watchModels.includes(l.model)) && (!s.budget || l.price <= s.budget))
      .sort((a, b) => b.profit - a.profit);
    if (deals.length) this.emit('deals', deals);
  }

  cancel() {
    this.cancelFlag = true;
  }

  setSettings(patch) {
    const s = this.store.setSettings(patch);
    if ('autoRefresh' in patch || 'intervalMin' in patch) this.scheduleNext();
    this.emit('updated', {});
    return s;
  }

  patchListing(id, patch) {
    const allowed = {};
    for (const k of ['favorite', 'hidden', 'viewed', 'note']) if (k in patch) allowed[k] = patch[k];
    return this.store.patchListing(id, allowed);
  }

  light(a) {
    const o = { ...a };
    for (const k of LIGHT_DROP) delete o[k];
    if (o.verdict) o.verdict = { score: o.verdict.score, headline: o.verdict.headline };
    if (o.scam) o.scam = { level: o.scam.level, score: o.scam.score };
    return o;
  }

  state() {
    const all = this.store.all();
    const listings = this.store
      .allSince(21 * DAY)
      .filter((l) => !l.hidden || l.favorite)
      .map((l) => this.light(this.annotate(l)));
    const models = [...new Set(all.map((l) => l.model).filter((m) => m && !/1\. gen/.test(m)))]
      .filter((m) => MODELS.includes(m))
      .sort((a, b) => MODEL_ORDER(b) - MODEL_ORDER(a));
    return {
      listings,
      market: this.market,
      demand: [...this.ctx.demandByModel.values()],
      models,
      settings: this.settings,
      hiddenCount: all.filter((l) => l.hidden).length,
      total: all.length,
      deepAt: this.store.data.meta.deepAt || null,
      ...this.statusPayload(),
    };
  }

  detail(id) {
    const l = this.store.data.listings[id];
    return l ? this.annotate(l) : null;
  }

  markAllViewed() {
    for (const l of this.store.all()) l.viewed = true;
    this.store.save();
  }
  unhideAll() {
    for (const l of this.store.all()) l.hidden = false;
    this.store.save();
  }
  clearData() {
    for (const [id, l] of Object.entries(this.store.data.listings)) if (!l.favorite) delete this.store.data.listings[id];
    this.store.data.snapshots = [];
    this.store.save();
    this.recompute();
  }
  shutdown() {
    clearInterval(this._timer);
    this.store.flush();
  }
}

module.exports = { Engine };
