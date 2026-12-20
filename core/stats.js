// Cena rynkowa, trend, popyt i pełna ocena ogłoszenia (zarobek, oferty, werdykt asystenta).
const { storageLabel } = require('./parse');
const { assessScam } = require('./scam');
const { assessDamage } = require('./repair');
const { buyCost, sellNet, suggestOffers } = require('./money');

const DAY = 86400000;

function quantile(sorted, q) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function trimmed(prices) {
  const s = [...prices].sort((a, b) => a - b);
  if (s.length < 4) return s;
  const q1 = quantile(s, 0.25);
  const q3 = quantile(s, 0.75);
  const iqr = q3 - q1;
  const med = quantile(s, 0.5);
  const lo = Math.max(q1 - 1.5 * iqr, med * 0.4);
  const hi = q3 + 1.5 * iqr;
  return s.filter((p) => p >= lo && p <= hi);
}

const BAD = ['broken', 'wanted', 'accessory', 'old'];
function isBase(l) {
  return l.price != null && l.price > 0 && l.model && (l.currency || 'PLN') === 'PLN' && !(l.flags || []).some((f) => f === 'wanted' || f === 'accessory' || f === 'old');
}
function isEligible(l) {
  return isBase(l) && l.storage && !(l.flags || []).some((f) => BAD.includes(f));
}
const condOf = (l) => (l.cond === 'new' ? 'new' : 'used');
function groupKey(l) {
  return `${l.model}|${l.storage}|${condOf(l)}`;
}

function slopePct(points) {
  if (points.length < 2) return null;
  const n = points.length;
  const mx = points.reduce((a, p) => a + p.t, 0) / n;
  const my = points.reduce((a, p) => a + p.v, 0) / n;
  let num = 0,
    den = 0;
  for (const p of points) {
    num += (p.t - mx) * (p.v - my);
    den += (p.t - mx) ** 2;
  }
  if (!den || !my) return null;
  return ((num / den) * DAY * 30 * 100) / my;
}

const MODEL_ORDER = (model) => {
  const m = String(model).match(/iPhone (\d+|SE|XS|XR|X|Air)(e)?\s*(.*)$/);
  if (!m) return 0;
  let gen = { SE: 9, X: 10, XR: 10.2, XS: 10.4, Air: 17.5 }[m[1]] ?? parseInt(m[1], 10);
  if (m[1] === 'SE') gen = /2022/.test(m[3]) ? 10.9 : 9.5;
  const v = { '': 0, Mini: -0.1, Plus: 0.1, Pro: 0.2, 'Pro Max': 0.3, Max: 0.3 }[m[3]] ?? 0;
  return gen + v + (m[2] ? -0.05 : 0);
};

const recentL = (l, now) => now - (l.lastSeen || 0) < 30 * DAY || now - (l.created || 0) < 30 * DAY;

function computeMarket(listings, snapshots = []) {
  const now = Date.now();
  const groups = new Map();
  for (const l of listings) {
    if (!isEligible(l) || l.goneAt || !recentL(l, now)) continue;
    const k = groupKey(l);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(l);
  }
  const snapByKey = new Map();
  for (const s of snapshots) {
    if (!snapByKey.has(s.key)) snapByKey.set(s.key, []);
    snapByKey.get(s.key).push(s);
  }

  const rows = [];
  for (const [key, ls] of groups) {
    const active = ls.filter((l) => now - (l.lastSeen || 0) < 14 * DAY);
    const base = active.length >= 3 ? active : ls;
    const t = trimmed(base.map((l) => l.price));
    if (t.length < 3) continue;
    const [model, storage, cond] = key.split('|');

    let trend = null;
    const snaps = (snapByKey.get(key) || []).filter((s) => now - Date.parse(s.d) < 31 * DAY && s.n >= 3).sort((a, b) => a.d.localeCompare(b.d));
    const span = snaps.length >= 2 ? (Date.parse(snaps.at(-1).d) - Date.parse(snaps[0].d)) / DAY : 0;
    if (snaps.length >= 3 && span >= 6) {
      const pts = snaps.map((s) => ({ t: Date.parse(s.d), v: s.median }));
      trend = { pct: slopePct(pts), method: 'snapshots', points: pts };
    } else {
      const byWeek = [[], [], [], [], []];
      for (const l of ls) {
        if (l.createdApprox) continue;
        const age = (now - l.created) / DAY;
        if (age < 0 || age >= 35) continue;
        byWeek[Math.floor(age / 7)].push(l.price);
      }
      const pts = [];
      byWeek.forEach((arr, i) => {
        const tt = trimmed(arr);
        if (tt.length >= 2) pts.push({ t: now - (i * 7 + 3.5) * DAY, v: quantile(tt, 0.5), n: tt.length });
      });
      pts.sort((a, b) => a.t - b.t);
      if (pts.length >= 2) trend = { pct: slopePct(pts), method: 'listings', points: pts };
    }

    rows.push({
      key,
      model,
      storage: Number(storage),
      storageLabel: storageLabel(Number(storage)),
      cond,
      n: t.length,
      median: Math.round(quantile(t, 0.5)),
      fair: Math.round(quantile(t, 0.35)),
      p25: Math.round(quantile(t, 0.25)),
      min: t[0],
      max: t.at(-1),
      trend,
      order: MODEL_ORDER(model),
    });
  }
  rows.sort((a, b) => b.order - a.order || a.storage - b.storage || a.cond.localeCompare(b.cond));
  return rows;
}

// Ceny egzemplarzy "na części" per model (pamięć nie ma tu dużego znaczenia)
function computeParts(listings) {
  const now = Date.now();
  const by = new Map();
  for (const l of listings) {
    if (!isBase(l) || !(l.flags || []).includes('broken') || l.goneAt || !recentL(l, now)) continue;
    const d = assessDamage(l);
    if (!d.partsOnly) continue;
    if (!by.has(l.model)) by.set(l.model, []);
    by.get(l.model).push(l.price);
  }
  const out = new Map();
  for (const [model, prices] of by) {
    const t = trimmed(prices);
    if (t.length >= 3) out.set(model, { n: t.length, median: Math.round(quantile(t, 0.5)) });
  }
  return out;
}

// Popyt na model: jaka część ogłoszeń znika (sprzedane/zdjęte) i jak szybko + ile nowych dziennie
function computeDemand(listings) {
  const now = Date.now();
  const by = new Map();
  for (const l of listings) {
    if (!isEligible(l)) continue;
    const g = by.get(l.model) || { checked: 0, gone: 0, days: [], fresh7: 0, active: 0 };
    if (!l.createdApprox && now - l.created < 7 * DAY) g.fresh7++;
    if (!l.goneAt && now - (l.lastSeen || 0) < 7 * DAY) g.active++;
    if (l.source === 'olx' && l.checkedAt && now - l.created < 60 * DAY) {
      const ageAtCheck = ((l.goneAt || l.checkedAt) - l.created) / DAY;
      if (l.goneAt) {
        g.checked++;
        g.gone++;
        g.days.push(Math.max(0.2, ageAtCheck));
      } else if (ageAtCheck >= 3) g.checked++;
    }
    by.set(l.model, g);
  }
  const out = new Map();
  for (const [model, g] of by) {
    const perDay = g.fresh7 / 7;
    let level = null,
      index = null,
      sellShare = null,
      sellDays = null;
    if (g.checked >= 5) {
      sellShare = g.gone / g.checked;
      sellDays = g.days.length ? quantile([...g.days].sort((a, b) => a - b), 0.5) : null;
      const speed = sellDays ? Math.max(0, 1 - Math.min(sellDays, 30) / 30) : 0.3;
      index = Math.round(100 * (0.65 * sellShare + 0.35 * speed));
      level = index >= 55 ? 'high' : index >= 30 ? 'mid' : 'low';
    }
    out.set(model, { model, level, index, sellShare, sellDays, checked: g.checked, perDay: Math.round(perDay * 10) / 10, active: g.active });
  }
  return out;
}

function confidenceOf(n) {
  return n >= 20 ? 'wysoka' : n >= 10 ? 'średnia' : 'niska';
}

const zl = (n) => Math.round(n).toLocaleString('pl-PL') + ' zł';

// Werdykt "asystenta" — ocena 0-100 i zdania po ludzku
function verdict(a, s) {
  const bullets = [];
  let score = 50;
  if (a.profit != null) {
    const pct = a.profit / Math.max(1, a.buy.total + (a.repairCost || 0));
    score += Math.max(-40, Math.min(35, pct * 140));
    if (a.profit > 0) bullets.push(`Na czysto ok. ${zl(a.profit)} (${Math.round(pct * 100)}% na zainwestowanej kwocie).`);
    else bullets.push(`Przy tej cenie nie ma zarobku (${zl(a.profit)}).`);
  } else {
    score -= 15;
    bullets.push('Za mało porównywalnych ofert, by wycenić — kliknij „Skan rynku”.');
  }
  if (a.discount != null && a.discount > 0 && a.kind === 'resell') bullets.push(`${a.discount}% poniżej mediany ofert tego modelu (${zl(a.market)}).`);
  if (a.kind === 'repair') bullets.push(`Do naprawy: ${a.damage.label} — szacunkowo ${zl(a.repairCost)}. Po naprawie sprzedasz za ok. ${zl(a.resale)}.`);
  if (a.kind === 'faceid') bullets.push('Niedziałające Face ID — tego się nie naprawia, sprzedasz taniej (ok. 60% ceny sprawnego).');
  if (a.kind === 'parts') bullets.push(`Na części — takie egzemplarze chodzą po ok. ${zl(a.resale)}.`);
  const d = a.demand;
  if (d?.level === 'high') {
    score += 8;
    bullets.push(`Popyt wysoki: ${Math.round(d.sellShare * 100)}% ofert znika, zwykle w ~${Math.round(d.sellDays || 0)} dni.`);
  } else if (d?.level === 'low') {
    score -= 8;
    bullets.push('Popyt niski — odsprzedaż może potrwać.');
  }
  if (a.marketN) {
    if (a.marketN < 8) score -= 8;
    if (a.marketN >= 20) score += 4;
  }
  if (a.battery) {
    if (a.battery >= 90) {
      score += 4;
      bullets.push(`Bateria ${a.battery}% — atut przy odsprzedaży.`);
    } else if (a.battery < 80) bullets.push(`Bateria ${a.battery}% — doliczyłem wymianę baterii.`);
  }
  if (a.scam.level === 'scam') {
    score -= 60;
    bullets.unshift('Wysokie ryzyko oszustwa — nie wysyłaj pieniędzy poza serwisem.');
  } else if (a.scam.level === 'warn') {
    score -= 22;
    bullets.push('Są sygnały ostrzegawcze — zobacz sekcję „Bezpieczeństwo”.');
  }
  if (a.kind === 'parts') score -= 10;
  if (a.kind === 'repair') score -= 4;
  const best = a.offers?.[1];
  if (best && best.profit != null) bullets.push(`Zaproponuj ${zl(best.offer)} — szansa ~${best.chance}%, zarobek ok. ${zl(best.profit)}.`);
  score = Math.round(Math.max(0, Math.min(100, score)));
  const headline = score >= 80 ? 'Świetna okazja' : score >= 65 ? 'Dobra okazja' : score >= 50 ? 'Przeciętnie' : 'Słabo / ryzykownie';
  return { score, headline, bullets };
}

// Pełna ocena ogłoszenia
function annotate(listing, ctx, s) {
  const { marketByKey, partsByModel, demandByModel } = ctx;
  const out = { ...listing };
  const broken = (listing.flags || []).includes('broken');
  const damage = assessDamage(listing, s);
  out.damage = damage;
  out.demand = demandByModel?.get(listing.model) || null;

  const usedKey = listing.model && listing.storage ? `${listing.model}|${listing.storage}|used` : null;
  const own = isEligible(listing) ? marketByKey.get(groupKey(listing)) : null;
  const ref = own && own.n >= 4 ? own : broken && usedKey ? marketByKey.get(usedKey) : null;
  const marketRef = ref && ref.n >= 4 ? ref : null;
  out.scam = assessScam(listing, marketRef && !broken ? marketRef.median : null);
  if (!isBase(listing)) return out;

  let kind = 'resell';
  let resale = null;
  let repairCost = 0;
  if (broken || damage.damages.length) {
    if (damage.partsOnly) {
      kind = 'parts';
      const pm = partsByModel?.get(listing.model);
      resale = pm ? pm.median : marketRef ? Math.round(marketRef.fair * 0.3) : null;
      out.partsN = pm?.n || 0;
    } else if (damage.faceIdBroken) {
      kind = 'faceid';
      resale = marketRef ? Math.round(marketRef.fair * 0.6) : null;
      repairCost = damage.cost;
    } else if (damage.damages.length) {
      kind = broken ? 'repair' : 'resell';
      repairCost = damage.cost;
      // nieoryginalne części iOS oznacza komunikatem — sprzedaje się nieco taniej
      resale = marketRef ? Math.round(marketRef.fair * (damage.damages.some((x) => x !== 'battery') ? 0.92 : 0.97)) : null;
    }
  } else if (marketRef) resale = marketRef.fair;

  out.kind = kind;
  out.repairCost = repairCost;
  out.buy = buyCost(listing, listing.price, s);
  if (marketRef) {
    out.market = marketRef.median;
    out.fair = marketRef.fair;
    out.marketN = marketRef.n;
    out.confidence = confidenceOf(marketRef.n);
    out.discount = Math.round(((marketRef.median - listing.price) / marketRef.median) * 100);
  }
  if (resale != null) {
    out.resale = resale;
    out.sell = sellNet(resale, s);
    out.profit = Math.round(out.sell.net - out.buy.total - repairCost);
    const sug = suggestOffers(listing, { fair: marketRef?.fair, demandLevel: out.demand?.level, resaleNet: out.sell.net, repairCost }, s);
    out.offers = sug.offers;
    out.offerWhy = sug.why;
    out.negC = sug.ctx ? Math.round(sug.ctx.c * 1000) / 1000 : 0;
  }
  const kindOk = kind === 'resell' || (s.showRepair && (kind === 'repair' || kind === 'faceid')) || (s.showParts && kind === 'parts');
  out.deal = out.profit != null && out.profit >= s.minProfit && out.scam.level !== 'scam' && (out.marketN || out.partsN || 0) >= (kind === 'parts' ? 3 : 5) && kindOk;
  out.verdict = verdict(out, s);
  return out;
}

module.exports = { computeMarket, computeParts, computeDemand, annotate, groupKey, isEligible, MODEL_ORDER, quantile };
