// Koszty kupna/sprzedaży, zarobek na czysto i propozycje cen z szansą akceptacji.

const DEFAULT_FEES = {
  // Vinted, kupujący: Ochrona Kupujących = 5% ceny + 2,90 zł (zgadza się z sumą pokazywaną przez Vinted)
  vintedBuyerPct: 5,
  vintedBuyerFixed: 2.9,
  // OLX, kupujący z Przesyłką OLX: opłata za ochronę (sprawdź aktualną stawkę w OLX i popraw w ustawieniach)
  olxBuyMode: 'ship', // 'ship' | 'pickup'
  olxBuyerPct: 3.5,
  olxBuyerFixed: 1.99,
  buyShipping: 15, // paczkomat płacony przy zakupie
  // sprzedaż
  sellOn: 'vinted', // 'vinted' | 'olx' | 'local'
  sellFeePct: 0, // Vinted nie pobiera prowizji od sprzedającego
  sellFeeFixed: 0, // np. płatne ogłoszenie na OLX
  packaging: 5, // karton, folia bąbelkowa
  repairFactor: 1,
};

const r2 = (n) => Math.round(n * 100) / 100;

// Ile naprawdę zapłacisz za telefon za `price` w danym ogłoszeniu
function buyCost(listing, price, s) {
  if (listing.source === 'vinted') {
    // przy cenie z ogłoszenia Vinted podaje dokładną sumę z ochroną — użyj jej
    const fee = listing.totalPrice && price === listing.price ? listing.totalPrice - listing.price : (price * s.vintedBuyerPct) / 100 + s.vintedBuyerFixed;
    return { total: r2(price + fee + s.buyShipping), fee: r2(fee), shipping: s.buyShipping, exactFee: !!(listing.totalPrice && price === listing.price) };
  }
  if (s.olxBuyMode === 'pickup') return { total: price, fee: 0, shipping: 0, exactFee: true };
  const fee = (price * s.olxBuyerPct) / 100 + s.olxBuyerFixed;
  return { total: r2(price + fee + s.buyShipping), fee: r2(fee), shipping: s.buyShipping, exactFee: false };
}

// Ile dostaniesz na rękę, sprzedając za `price`
function sellNet(price, s) {
  const fee = (price * s.sellFeePct) / 100 + s.sellFeeFixed;
  const pack = s.sellOn === 'local' ? 0 : s.packaging;
  return { net: r2(price - fee - pack), fee: r2(fee), packaging: pack };
}

// ---------- szansa akceptacji oferty ----------
const sigmoid = (x) => 1 / (1 + Math.exp(-x));
const logit = (p) => Math.log(p / (1 - p));

// Czynniki niezależne od kwoty: jak bardzo sprzedający jest skłonny negocjować
function negotiationContext(l, fair, demandLevel) {
  const now = Date.now();
  const ageDays = Math.max(0, (now - (l.created || now)) / 86400000);
  const drops = (l.priceHistory || []).reduce((n, h, i, a) => n + (i && h.p < a[i - 1].p ? 1 : 0), 0);
  let c = 0;
  const why = [];
  if (fair) {
    const over = l.price / fair - 1;
    c += 1.8 * over;
    if (over > 0.08) why.push('cena powyżej rynku — jest z czego schodzić');
    if (over < -0.12) why.push('cena już niska — sprzedający mniej chętnie zejdzie');
  }
  if (!l.createdApprox) {
    c += 0.22 * Math.log(1 + ageDays);
    if (ageDays > 14) why.push(`ogłoszenie wisi ${Math.round(ageDays)} dni`);
    else if (ageDays < 1) why.push('świeże ogłoszenie — sprzedający jeszcze liczy na pełną cenę');
  }
  if (l.negotiable) {
    c += 0.25;
    if (l.source === 'olx') why.push('cena do negocjacji');
  }
  if (drops) {
    c += 0.3 * Math.min(drops, 2);
    why.push(`cena była już obniżana (${drops}×)`);
  }
  if (demandLevel === 'high') {
    c -= 0.3;
    why.push('model szybko schodzi — mniej miejsca na negocjacje');
  } else if (demandLevel === 'low') {
    c += 0.3;
    why.push('model słabo schodzi — łatwiej zbić cenę');
  }
  if (l.business) {
    c -= 0.6;
    why.push('firma — zwykle sztywne ceny');
  }
  return { c, why };
}

const A = 11; // czułość na wysokość rabatu
const R0 = 0.885; // przy ~11,5% rabatu i neutralnych warunkach szansa ~50%

function acceptance(l, offer, ctx) {
  const r = offer / l.price;
  if (r >= 1) return 0.97;
  return Math.min(0.97, Math.max(0.03, sigmoid(A * (r - R0) + ctx.c)));
}

function roundOffer(v, price) {
  const step = price < 300 ? 5 : price < 1500 ? 10 : 50;
  return Math.max(step, Math.floor(v / step) * step);
}

// 3 propozycje: bezpieczna / zbalansowana / agresywna
function suggestOffers(l, { fair, demandLevel, resaleNet, repairCost = 0 }, s) {
  if (!l.price || l.price < 50) return { offers: [], why: [] };
  const ctx = negotiationContext(l, fair, demandLevel);
  const targets = [
    ['bezpieczna', 0.8],
    ['zbalansowana', 0.55],
    ['agresywna', 0.3],
  ];
  const out = [];
  const used = new Set();
  for (const [name, p] of targets) {
    let r = R0 + (logit(p) - ctx.c) / A;
    r = Math.min(0.98, Math.max(0.6, r));
    let offer = roundOffer(l.price * r, l.price);
    while (used.has(offer) && offer > 10) offer = roundOffer(offer - 1, l.price);
    if (offer >= l.price) offer = roundOffer(l.price * 0.97, l.price);
    used.add(offer);
    const chance = acceptance(l, offer, ctx);
    const cost = buyCost(l, offer, s);
    const profit = resaleNet != null ? Math.round(resaleNet - cost.total - repairCost) : null;
    out.push({ name, offer, chance: Math.round(chance * 100), profit, cost: cost.total });
  }
  return { offers: out, why: ctx.why, ctx };
}

module.exports = { DEFAULT_FEES, buyCost, sellNet, suggestOffers, acceptance, negotiationContext };
