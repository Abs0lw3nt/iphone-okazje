// Prosta trwała baza w pliku JSON (folder danych aplikacji).
const fs = require('fs');
const path = require('path');

const { DEFAULT_FEES } = require('./money');

const DEFAULT_SETTINGS = {
  autoRefresh: true,
  intervalMin: 5,
  olxPages: 3,
  vintedPages: 2,
  minProfit: 120, // minimalny zarobek na czysto, żeby uznać za okazję
  budget: null, // "do ilu zł szukam" — ustawiane na ekranie głównym
  showRepair: true, // okazje do naprawy (zbity ekran, bateria…)
  showParts: false, // okazje "na części"
  notify: true,
  watchModels: [],
  keepDays: 120,
  ...DEFAULT_FEES,
};

class Store {
  constructor(dir) {
    this.file = path.join(dir, 'data.json');
    this.data = { listings: {}, snapshots: [], settings: { ...DEFAULT_SETTINGS }, meta: {} };
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.data = {
        listings: raw.listings || {},
        snapshots: raw.snapshots || [],
        settings: { ...DEFAULT_SETTINGS, ...(raw.settings || {}) },
        meta: raw.meta || {},
      };
    } catch {}
    this._timer = null;
  }

  get settings() {
    return this.data.settings;
  }

  setSettings(patch) {
    this.data.settings = { ...this.data.settings, ...patch };
    this.save();
    return this.data.settings;
  }

  // Dodaje/aktualizuje ogłoszenia. Zwraca listę nowych (pierwszy raz widzianych).
  upsert(items) {
    const now = Date.now();
    const fresh = [];
    const L = this.data.listings;
    for (const it of items) {
      if (!it || !it.id) continue;
      const prev = L[it.id];
      if (!prev) {
        L[it.id] = {
          ...it,
          firstSeen: now,
          lastSeen: now,
          priceHistory: it.price != null ? [{ t: now, p: it.price }] : [],
          favorite: false,
          hidden: false,
          viewed: false,
        };
        fresh.push(L[it.id]);
      } else {
        const keep = {
          firstSeen: prev.firstSeen,
          checkedAt: prev.checkedAt,
          detailsAt: prev.detailsAt,
          priceHistory: prev.priceHistory || [],
          favorite: prev.favorite,
          hidden: prev.hidden,
          viewed: prev.viewed,
          note: prev.note,
        };
        if (it.price != null && prev.price != null && it.price !== prev.price) {
          keep.priceHistory = [...keep.priceHistory, { t: now, p: it.price }];
          keep.prevPrice = prev.price;
          keep.priceDropAt = it.price < prev.price ? now : prev.priceDropAt;
        } else {
          keep.prevPrice = prev.prevPrice;
          keep.priceDropAt = prev.priceDropAt;
        }
        // Vinted nie zwraca opisu w liście — nie nadpisuj pustym
        if (!it.description && prev.description) it.description = prev.description;
        if (it.createdApprox && prev.created) it.created = prev.created;
        if (prev.detailsAt) { it.photoCount = prev.photoCount; if (!it.seller) it.seller = prev.seller; }
        L[it.id] = { ...prev, ...it, ...keep, lastSeen: now, goneAt: null };
      }
    }
    this.save();
    return fresh;
  }

  patchListing(id, patch) {
    const l = this.data.listings[id];
    if (!l) return null;
    Object.assign(l, patch);
    this.save();
    return l;
  }

  allSince(ms) {
    const cut = Date.now() - ms;
    return Object.values(this.data.listings).filter((l) => l.favorite || (l.lastSeen || 0) >= cut);
  }

  all() {
    return Object.values(this.data.listings);
  }

  addSnapshots(rows) {
    const day = new Date().toISOString().slice(0, 10);
    // jedna migawka na grupę na dzień (nadpisuje dzisiejszą)
    this.data.snapshots = this.data.snapshots.filter((s) => !(s.d === day && rows.some((r) => r.key === s.key)));
    for (const r of rows) this.data.snapshots.push({ d: day, key: r.key, median: r.median, fair: r.fair, n: r.n });
    this.save();
  }

  prune() {
    const cut = Date.now() - this.data.settings.keepDays * 86400000;
    for (const [id, l] of Object.entries(this.data.listings)) {
      if (!l.favorite && l.lastSeen < cut) delete this.data.listings[id];
    }
    const dcut = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10);
    this.data.snapshots = this.data.snapshots.filter((s) => s.d >= dcut);
    this.save();
  }

  save() {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.flush(), 800);
  }

  flush() {
    clearTimeout(this._timer);
    const tmp = this.file + '.tmp';
    this.data.meta.savedAt = Date.now();
    const json = JSON.stringify(this.data);
    fs.writeFileSync(tmp, json);
    fs.renameSync(tmp, this.file);
    if (this.onFlush) this.onFlush(json);
  }
}

module.exports = { Store, DEFAULT_SETTINGS };
