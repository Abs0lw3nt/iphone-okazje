/* wygenerowane przez tools/build-web.js — nie edytuj */
(function () {
  var defs = {}, cache = {};
  function req(n) { n = n.replace(/^\.\//, "").replace(/\.js$/, ""); if (cache[n]) return cache[n].exports; var m = { exports: {} }; cache[n] = m; defs[n](m, m.exports, req); return m.exports; }
  defs["parse"] = function (module, exports, require) {
// Rozpoznawanie modelu, pamięci, stanu i "śmieciowych" ogłoszeń z tytułu/parametrów.

const STORAGES = [16, 32, 64, 128, 256, 512, 1024, 2048];
const LETTERS = 'a-ząćęłńóśźż';
const W = (body) => new RegExp(`(?<![${LETTERS}0-9])(?:${body})(?![${LETTERS}])`, 'i');
const ANY = `[${LETTERS}]*`;

// Modele, które śledzimy (ludzie je jeszcze kupują). Starsze = flaga 'old' i są pomijane.
const MODELS = [
  'iPhone 8', 'iPhone 8 Plus', 'iPhone X', 'iPhone XR', 'iPhone XS', 'iPhone XS Max',
  'iPhone SE 2020', 'iPhone SE 2022',
  'iPhone 11', 'iPhone 11 Pro', 'iPhone 11 Pro Max',
  'iPhone 12 Mini', 'iPhone 12', 'iPhone 12 Pro', 'iPhone 12 Pro Max',
  'iPhone 13 Mini', 'iPhone 13', 'iPhone 13 Pro', 'iPhone 13 Pro Max',
  'iPhone 14', 'iPhone 14 Plus', 'iPhone 14 Pro', 'iPhone 14 Pro Max',
  'iPhone 15', 'iPhone 15 Plus', 'iPhone 15 Pro', 'iPhone 15 Pro Max',
  'iPhone 16e', 'iPhone 16', 'iPhone 16 Plus', 'iPhone 16 Pro', 'iPhone 16 Pro Max',
  'iPhone 17', 'iPhone Air', 'iPhone 17 Pro', 'iPhone 17 Pro Max',
  'iPhone 17e', 'iPhone 18', 'iPhone 18 Pro', 'iPhone 18 Pro Max',
];

const ACCESSORY_RE = W(String.raw`etui|case|szk[łl]o|folia|[łl]adowark${ANY}|kabel|obudow${ANY}|plecki|pokrowiec|atrapa|uchwyt|airpods|apple watch|ipad|macbook|imac|wy[sś]wietlacz do|ekran do|bateria do|p[łl]yta g[łl]${ANY}|klapka|tylna szyba do|naklejk${ANY}|magsafe|powerbank|stacja|g[łl]o[sś]nik|s[łl]uchawk${ANY}|pude[łl]ko po|karton po`);
const STARTS_ACC = /^\s*(etui|case|szk[łl]o|folia|[łl]adowark|kabel|obudow|plecki|pokrowiec|atrapa|uchwyt|airpods|apple watch|ipad|macbook|pude[łl]ko|karton|wy[sś]wietlacz|ekran|bateria|p[łl]yta|aparat|ta[śs]ma)/i;
const BROKEN_RE = /(uszkodzon|zepsut|na cz[eę][sś]ci|zbit|p[eę]kni[eę]t|p[eę]k[łl]|rozbit|icloud\s*lock|blokad\w*\s*icloud|zablokowan|nie dzia[łl]a|nie w[łl][aą]cza|bootloop|niesprawn|do naprawy|face ?id nie|bez face ?id|brak face ?id|zalan|zielon\w* (lini|pas)|pask\w* na ekran|martwe piksel)/i;
const WANTED_RE = W(String.raw`kupi[eę]|skup${ANY}|zamieni[eę] na|poszukuj${ANY}`);
const NEW_RE = W(String.raw`nowy|nowe|zaplombowan${ANY}|nieu[żz]ywan${ANY}|nieaktywowan${ANY}|sealed|new`);
const REFURB_RE = /(odnowion|refurb|outlet)/i;

const NEG_BEFORE = /(bez|brak|nie ma|nie posiada|nie jest|nie by[łl]\w*|wolny od|nigdy nie|zero|ani|nie)\s*([^\s.,;!]+\s+){0,2}$/i;
// czy w tekście jest dopasowanie, które NIE jest zaprzeczone ("bez zbitego ekranu", "nie był naprawiany")
function hasUnnegated(re, text) {
  const g = new RegExp(re.source, re.flags.replace('g', '') + 'g');
  for (const m of String(text || '').matchAll(g)) {
    if (!NEG_BEFORE.test(text.slice(Math.max(0, m.index - 28), m.index))) return true;
  }
  return false;
}

function normSpaces(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

// Zwraca nazwę modelu z listy MODELS, nazwę starego modelu (flaga old) albo null.
function detectModel(text) {
  const t = normSpaces(text).toLowerCase().replace(/i\s*phone/g, 'iphone').replace(/\(|\)/g, ' ');
  if (/iphone\s*air\b/.test(t) || /iphone\s*17\s*air\b/.test(t)) return 'iPhone Air';
  const se = t.match(/iphone\s*se\b\s*(2020|2022|2016|2\b|3\b|ii\b|iii\b|2\.?\s*gen|3\.?\s*gen|\(?2nd|\(?3rd|1\b|1\.?\s*gen)?/);
  if (se) {
    const g = se[1] || '';
    if (/2022|3|iii/.test(g)) return 'iPhone SE 2022';
    if (/2020|2|ii/.test(g)) return 'iPhone SE 2020';
    if (/2016|1/.test(g)) return 'iPhone SE (1. gen)';
    return 'iPhone SE 2020'; // najczęściej sprzedawany wariant; 1. generacja jest rzadka
  }
  const m = t.match(/iphone\s*(\d{1,2}|xs|xr|x)\s*(e\b)?\s*(pro\s*max|promax|pro|plus|\+|max|mini)?/);
  if (!m) return null;
  const base = m[1];
  const label = { xs: 'XS', xr: 'XR', x: 'X' }[base] || base;
  if (/^\d+$/.test(base)) {
    const n = parseInt(base, 10);
    if (n < 4 || n > 20) return null;
    if (m[2]) return `iPhone ${label}e`;
  }
  let variant = (m[3] || '').replace(/\s+/g, ' ');
  if (variant === 'promax') variant = 'pro max';
  if (variant === '+') variant = 'plus';
  if (label === 'XS' && /max/.test(variant)) return 'iPhone XS Max';
  if (variant === 'max') variant = 'pro max';
  if (['XR', 'X'].includes(label)) return `iPhone ${label}`;
  const V = { 'pro max': 'Pro Max', pro: 'Pro', plus: 'Plus', mini: 'Mini' }[variant];
  if ((label === '8' || label === '7' || label === '6') && V && V !== 'Plus') return `iPhone ${label} Plus`;
  return V ? `iPhone ${label} ${V}` : `iPhone ${label}`;
}

function isOldModel(model) {
  return !!model && !MODELS.includes(model);
}

function detectStorage(text) {
  const t = normSpaces(text).toLowerCase();
  const tb = t.match(/\b([12])\s*tb\b/);
  if (tb) return parseInt(tb[1], 10) * 1024;
  const re = /\b(\d{2,4})\s*(gb|g\b|giga)/g;
  let m, best = null;
  while ((m = re.exec(t))) {
    const v = parseInt(m[1], 10);
    if (STORAGES.includes(v) && v >= 32) best = Math.max(best || 0, v);
  }
  if (best) return best;
  const bare = t.match(/iphone[^,|]{0,20}?\b(64|128|256|512)\b/);
  return bare ? parseInt(bare[1], 10) : null;
}

function detectBattery(text) {
  const t = normSpaces(text).toLowerCase();
  const m = t.match(/(?:bat\w*|kondycj\w*|bh|żywotno\w*|zywotno\w*)[^0-9%]{0,25}(\d{2,3})\s*%/) || t.match(/(\d{2,3})\s*%\s*(?:bat\w*|kondycj\w*|bh)/);
  if (!m) return null;
  const v = parseInt(m[1], 10);
  return v >= 50 && v <= 100 ? v : null;
}

function storageLabel(gb) {
  if (!gb) return '?';
  return gb >= 1024 ? `${gb / 1024}TB` : `${gb}GB`;
}

// Klasyfikacja ogłoszenia. strict=true dla źródeł bez kategorii (Vinted).
function classify({ title, description = '', modelHint, storageHint, condHint, price, strict }) {
  const desc = description || '';
  const text = `${title} ${desc.slice(0, 800)}`;
  const model = detectModel(title) || detectModel(modelHint || '') || null;
  const storage = storageHint || detectStorage(title) || detectStorage(desc) || null;
  const flags = [];
  if (hasUnnegated(BROKEN_RE, title) || hasUnnegated(BROKEN_RE, desc.slice(0, 600))) flags.push('broken');
  if (WANTED_RE.test(title)) flags.push('wanted');
  const startsAcc = STARTS_ACC.test(title);
  if (strict && ACCESSORY_RE.test(title) && (startsAcc || price == null || price < 300)) flags.push('accessory');
  if (!strict && startsAcc && (price == null || price < 400)) flags.push('accessory');
  if (price != null && price < 60) flags.push('accessory');
  if (isOldModel(model)) flags.push('old');
  let cond = condHint || null;
  if (!cond) cond = NEW_RE.test(title) && !/jak nowy|jak nówka|jak nowka/i.test(title) ? 'new' : 'used';
  if (REFURB_RE.test(title)) flags.push('refurb');
  return { model, storage, cond, battery: detectBattery(text), flags };
}

module.exports = { hasUnnegated, NEG_BEFORE, classify, detectModel, detectStorage, detectBattery, storageLabel, isOldModel, MODELS, W, ANY };

};
  defs["scam"] = function (module, exports, require) {
// Ocena ryzyka oszustwa. Zwraca { score 0-100, level 'ok'|'warn'|'scam', reasons[] }.
// To heurystyka — ma ostrzec, a nie wydać wyrok.

const L = 'a-ząćęłńóśźż';
const W = (body) => new RegExp(`(?<![${L}0-9])(?:${body})(?![${L}])`, 'i');

// "Sprzedaję zdjęcie iPhone'a" — klasyczny numer: w tytule/opisie słowo zdjęcie, obraz, plakat…
const PHOTO_TITLE = W(String.raw`zdj[eę]ci[ea]|zdjecie|fotografi[a-ząćęłńóśźż]*|foto|obraz[a-ząćęłńóśźż]*|plakat|wydruk|grafik[a-ząćęłńóśźż]*|rysun[a-ząćęłńóśźż]*|print|poster|picture|photo|image|naklejk[a-ząćęłńóśźż]*|pocztówk[a-ząćęłńóśźż]*|kartk[a-ząćęłńóśźż]*`);
const PHOTO_DESC = /(sprzedaj[eę]\s+(tylko\s+)?(zdj[eę]ci|fotografi|obraz|plakat|wydruk)|przedmiotem\s+(sprzeda[żz]y|aukcji|og[łl]oszenia)\s+jest\s+(zdj[eę]ci|fotografi|obraz|wydruk)|kupujesz\s+(zdj[eę]ci|fotografi|obraz|wydruk)|(jest|to)\s+(tylko\s+)?(zdj[eę]cie|fotografia|obraz|wydruk)\b|tylko\s+zdj[eę]cie|nie\s+(jest\s+to|sprzedaj[eę])\s+(prawdziw|telefon)|wydrukowan|na\s+papierze|w\s+formie\s+(papierowej|fizycznej|wydruku)|format\s+a4|sprzedaj[eę]\s+(samo\s+)?(pude[łl]ko|opakowanie)|pude[łl]ko\s+po\s+telefonie|samo\s+pude[łl]ko)/i;
const PHOTO_OK = /(zdj[eę]ci[ea]?\s+(s[aą]\s+)?(w[łl]asn|rzeczywist|orygina|pogl[aą]dow|prawdziw|realn|aktualn)|wi[eę]cej\s+zdj|zdj[eę]cia\s+w\s+opisie|jak\s+na\s+zdj|na\s+zdj[eę]ci)/i;
const REPLICA = W(String.raw`atrapa|makieta|replika|kopia|klon|podr[oó]bk[a-ząćęłńóśźż]*|zabawk[a-ząćęłńóśźż]*|1:1|dummy|fake|hiphone`);
const BOX_ONLY = W(String.raw`pude[łl]ko|opakowanie|karton|box`);
const OFF_PLATFORM = /(whats\s?app|telegram|signal|western\s*union|moneygram|przedp[łl]at|przelew\s+na\s+konto|tylko\s+przelew|blik\s+na\s+(numer|telefon)|napisz\s+(na\s+)?(maila|e-?mail)|kontakt\s+(mailowy|tylko\s+mail)|wy[sś]l[eę]\s+z\s+(anglii|niemiec|uk|zagranicy)|jestem\s+za\s+granic|dpd\s+link|link\s+do\s+p[łl]atno[sś]ci|bitcoin|crypto)/i;
const LOCKED = /(zablokowan\w*|icloud\s*lock|blokad\w*\s+(icloud|aktywacji)|icloud\s+zablokowan|na\s+operatora|simlock|sim\s*lock|blacklist|czarn\w+\s+li[sś]c\w*|kradzion\w*|bez\s+dokument[oó]w)/gi;
const { hasUnnegated } = require('./parse');
const lockedMention = (text) => hasUnnegated(LOCKED, text);

function assessScam(l, market) {
  const reasons = [];
  let score = 0;
  const title = l.title || '';
  const desc = l.description || '';
  const add = (pts, why) => {
    score += pts;
    reasons.push(why);
  };

  if (PHOTO_TITLE.test(title.replace(PHOTO_OK, ''))) add(70, 'W tytule jest „zdjęcie/obraz/plakat” — może to być sprzedaż samego zdjęcia telefonu');
  if (PHOTO_DESC.test(desc) || PHOTO_DESC.test(title)) add(80, 'Opis sugeruje, że sprzedawane jest zdjęcie / wydruk / samo pudełko, a nie telefon');
  if (REPLICA.test(title) || REPLICA.test(desc.slice(0, 500))) add(60, 'Możliwa atrapa / kopia / podróbka');
  if (BOX_ONLY.test(title) && l.price != null && l.price < 300) add(50, 'Wygląda na samo pudełko');
  if (OFF_PLATFORM.test(desc) || OFF_PLATFORM.test(title)) add(30, 'Kontakt lub płatność poza serwisem (WhatsApp, przedpłata, link do płatności…)');
  if (lockedMention(desc.slice(0, 1200)) && !(l.flags || []).includes('broken')) add(15, 'W opisie wzmianka o blokadzie iCloud / operatora — dopytaj');

  if (market && l.price != null) {
    const d = (market - l.price) / market;
    if (d >= 0.6) add(50, `Cena aż ${Math.round(d * 100)}% poniżej rynku`);
    else if (d >= 0.45) add(30, `Cena ${Math.round(d * 100)}% poniżej rynku — podejrzanie tanio`);
    else if (d >= 0.35) add(10, `Cena ${Math.round(d * 100)}% poniżej rynku`);
  }
  if (l.sellerSince) {
    const days = (Date.now() - l.sellerSince) / 86400000;
    if (days < 7) add(30, `Konto sprzedającego założone ${Math.max(0, Math.round(days))} dni temu`);
    else if (days < 30) add(15, `Nowe konto sprzedającego (${Math.round(days)} dni)`);
  }
  if (l.source === 'olx' && l.photoCount != null && l.photoCount <= 1) add(10, l.photoCount ? 'Tylko jedno zdjęcie' : 'Brak zdjęć');
  if (l.price != null && l.price > 0 && l.price < 150 && l.model && !(l.flags || []).includes('accessory')) add(40, 'Telefon za mniej niż 150 zł');

  score = Math.min(100, score);
  const level = score >= 60 ? 'scam' : score >= 30 ? 'warn' : 'ok';
  return { score, level, reasons };
}

module.exports = { assessScam };

};
  defs["repair"] = function (module, exports, require) {
// Uszkodzone telefony: co jest zepsute, ile kosztuje naprawa, czy to egzemplarz "na części".
// Ceny napraw to szacunki rynkowe (część dobrej jakości + usługa w PL); można je skorygować
// mnożnikiem w ustawieniach (repairFactor).

function gen(model) {
  const m = String(model || '').match(/iPhone (\d+|SE|XS|XR|X|Air)/);
  if (!m) return 11;
  return { SE: 9, X: 10, XR: 10, XS: 10, Air: 17 }[m[1]] ?? parseInt(m[1], 10);
}
const isPro = (model) => /Pro/.test(model);
const isMax = (model) => /Max|Plus/.test(model);
const isMini = (model) => /Mini|SE/.test(model);

// Koszt naprawy (zł) dla danej części i modelu
function partCost(part, model) {
  const g = gen(model);
  const step = (table) => {
    const keys = Object.keys(table).map(Number).sort((a, b) => a - b);
    let v = table[keys[0]];
    for (const k of keys) if (g >= k) v = table[k];
    return v;
  };
  let c = 0;
  switch (part) {
    case 'screen':
      c = step({ 8: 160, 10: 230, 11: 260, 12: 330, 13: 380, 14: 450, 15: 550, 16: 650, 17: 750, 18: 850 });
      if (isPro(model)) c += 90;
      if (isMax(model)) c += 70;
      if (isMini(model)) c -= 40;
      break;
    case 'glass': // sama szybka (bez wyświetlacza) — zwykle wymiana z regeneracją
      c = step({ 8: 120, 11: 170, 13: 220, 15: 280, 17: 330 });
      break;
    case 'battery':
      c = step({ 8: 110, 11: 140, 13: 170, 14: 200, 16: 240, 18: 270 });
      break;
    case 'back':
      c = step({ 8: 160, 11: 220, 12: 260, 14: 230, 15: 240, 16: 260 }); // od 14 tył jest łatwiej wymienny
      if (isPro(model)) c += 120;
      break;
    case 'camera':
      c = step({ 8: 150, 11: 230, 13: 290, 14: 350, 16: 450 });
      if (isPro(model)) c += 150;
      break;
    case 'port':
      c = step({ 8: 120, 13: 160, 15: 200 });
      break;
    case 'speaker':
      c = 130;
      break;
    case 'buttons':
      c = 140;
      break;
    default:
      c = 0;
  }
  return Math.max(60, c);
}

const PART_LABEL = {
  screen: 'wyświetlacz',
  glass: 'szybka',
  battery: 'bateria',
  back: 'tył (plecki)',
  camera: 'aparat',
  port: 'złącze ładowania',
  speaker: 'głośnik / mikrofon',
  buttons: 'przyciski',
  faceid: 'Face ID',
};

// Rzeczy, których nie da się sensownie naprawić -> "na części"
const PARTS_ONLY = /(icloud\s*lock|blokad\w* (aktywacji|icloud)|zablokowan\w* (na )?(icloud|konto|apple)|icloud\s+zablokowan|konto apple|nie w[łl][aą]cza|nie odpala|martwy|brak obrazu|zalan|po zalaniu|wod[aą]|bootloop|p[eę]tla|na cz[eę][sś]ci|p[łl]yta (g[łl][oó]wna )?(uszkodz|spalon)|bez p[łl]yty|kradzion|blacklist|czarn\w+ li[sś]c)/i;
const { NEG_BEFORE } = require('./parse');
const NEG = NEG_BEFORE;

const DAMAGE = [
  ['screen', /(zbit\w*|p[eę]kni[eę]\w*|p[eę]k[łl]\w*|rozbit\w*|uszkodzon\w*|porysowan\w* mocno)\s+(\w+\s+)?(ekran\w*|wy[sś]wietlacz\w*|lcd|oled|dotyk\w*)|(ekran\w*|wy[sś]wietlacz\w*|dotyk)\s+(\w+\s+)?(zbit|p[eę]k|rozbit|uszkodz|nie dzia[łl]a|do wymiany|mruga|miga)|zielon\w* (lini|pas|kresk)|pask\w* na ekran|martwe piksel|plam\w* na ekran|ghost ?touch|nie dzia[łl]a dotyk/i],
  ['glass', /(zbit\w*|p[eę]kni[eę]\w*|p[eę]k[łl]\w*)\s+(?!tyln)(\w+\s+)?(szybk\w*|szk[łl]o\s+(ekranu|z przodu))|(szybk\w*)\s+(zbit|p[eę]k)/i],
  ['back', /(zbit\w*|p[eę]kni[eę]\w*|p[eę]k[łl]\w*|rozbit\w*)\s+(\w+\s+)?(ty[łl]\w*|plecki|plecy|tyln\w*|obudow\w*)|(ty[łl]|plecki|tylna szyba|tylna klapka)\s+(\w+\s+)?(zbit|p[eę]k|rozbit)/i],
  ['battery', /(bateri\w*|akumulator\w*)\s+(\w+\s+)?(do wymiany|serwis|s[łl]ab\w*|trzyma s[łl]abo|nie trzyma|spuchni[eę]t\w*)|serwis baterii|wymagany serwis/i],
  ['camera', /(aparat\w*|kamer\w*|obiektyw\w*)\s+(\w+\s+)?(nie dzia[łl]a|uszkodz|zbit|p[eę]k|rozmazan|drga|trzęsie|nie ostrzy)|(zbit\w*|p[eę]kni[eę]\w*|uszkodzon\w*)\s+(\w+\s+)?(aparat|obiektyw|oczko|szkie[łl]ko aparatu)/i],
  ['port', /(z[łl][aą]cz\w*|gniazd\w*|port\w*|lightning)\s+(\w+\s+)?(nie dzia[łl]a|uszkodz|nie [łl]aduje)|nie [łl]aduje|nie chce si[eę] [łl]adowa/i],
  ['speaker', /(g[łl]o[sś]nik\w*|mikrofon\w*|s[łl]uchawk\w* rozm)\s+(\w+\s+)?(nie dzia[łl]a|uszkodz|cicho|charczy|trzeszczy)/i],
  ['buttons', /(przycisk\w*|klawisz\w*|power|g[łl]o[sś]no[sś]ci)\s+(\w+\s+)?(nie dzia[łl]a|uszkodz|zaci)/i],
  ['faceid', /(face ?id|faceid)\s+(\w+\s+)?(nie dzia[łl]a|uszkodz|niedost[eę]pn|brak|nie aktyw)|(bez|brak)\s+face ?id/i],
];

function negated(text, index) {
  return NEG.test(text.slice(Math.max(0, index - 25), index));
}

function findAll(re, text) {
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  return [...text.matchAll(g)];
}

// Zwraca { partsOnly, damages:[part], cost, label }
function assessDamage(listing, opts = {}) {
  const text = `${listing.title || ''}. ${(listing.description || '').slice(0, 1500)}`.toLowerCase();
  const factor = opts.repairFactor || 1;
  const partsOnly = findAll(PARTS_ONLY, text).some((m) => !negated(text, m.index));
  const damages = [];
  for (const [part, re] of DAMAGE) {
    if (findAll(re, text).some((m) => !negated(text, m.index))) damages.push(part);
  }
  // bateria poniżej 80% = serwis baterii
  if (listing.battery && listing.battery < 80 && !damages.includes('battery')) damages.push('battery');
  if (damages.includes('screen') && damages.includes('glass')) damages.splice(damages.indexOf('glass'), 1);
  const repairable = damages.filter((d) => d !== 'faceid');
  const cost = Math.round(repairable.reduce((a, d) => a + partCost(d, listing.model), 0) * factor);
  const broken = (listing.flags || []).includes('broken');
  // uszkodzony, ale nie wiadomo co -> traktuj jak na części
  const unknown = broken && !damages.length;
  return {
    partsOnly: partsOnly || unknown,
    unknown,
    damages,
    faceIdBroken: damages.includes('faceid'),
    cost,
    label: damages.map((d) => PART_LABEL[d]).join(', '),
  };
}

module.exports = { assessDamage, partCost, PART_LABEL };

};
  defs["money"] = function (module, exports, require) {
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

};
  defs["settings"] = function (module, exports, require) {
// Ustawienia domyślne (wspólne dla serwera i przeglądarki)
const { DEFAULT_FEES } = require('./money');

const DEFAULT_SETTINGS = {
  autoRefresh: true,
  intervalMin: 5,
  olxPages: 3,
  vintedPages: 2,
  minProfit: 120, // minimalny zarobek na czysto, żeby uznać za okazję
  budget: null, // "do ilu zł szukam" — ustawiane na ekranie głównym
  vintedFirst: true, // Vinted na górze listy, OLX drugorzędnie
  showRepair: true, // okazje do naprawy (zbity ekran, bateria…)
  showParts: false, // okazje "na części"
  notify: true,
  watchModels: [],
  keepDays: 120,
  ...DEFAULT_FEES,
};

module.exports = { DEFAULT_SETTINGS };

};
  defs["stats"] = function (module, exports, require) {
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

};
  defs["view"] = function (module, exports, require) {
// Budowanie stanu dla interfejsu — wspólne dla serwera (Engine) i wersji statycznej w przeglądarce.
const { computeMarket, computeParts, computeDemand, annotate, MODEL_ORDER } = require('./stats');
const { MODELS } = require('./parse');

const DAY = 86400000;
const LIGHT_DROP = ['description', 'priceHistory', 'photos', 'offerWhy'];

function makeContext(all, snapshots) {
  const market = computeMarket(all, snapshots);
  return {
    market,
    ctx: {
      marketByKey: new Map(market.map((m) => [m.key, m])),
      partsByModel: computeParts(all),
      demandByModel: computeDemand(all),
    },
  };
}

function light(a) {
  const o = { ...a };
  for (const k of LIGHT_DROP) delete o[k];
  if (o.verdict) o.verdict = { score: o.verdict.score, headline: o.verdict.headline };
  if (o.scam) o.scam = { level: o.scam.level, score: o.scam.score };
  return o;
}

function buildState({ all, market, ctx, settings, extra = {} }) {
  const cut = Date.now() - 21 * DAY;
  const listings = all
    .filter((l) => l.favorite || (l.lastSeen || 0) >= cut)
    .filter((l) => !l.hidden || l.favorite)
    .map((l) => light(annotate(l, ctx, settings)));
  const models = [...new Set(all.map((l) => l.model).filter(Boolean))].filter((m) => MODELS.includes(m)).sort((a, b) => MODEL_ORDER(b) - MODEL_ORDER(a));
  return {
    listings,
    market,
    demand: [...ctx.demandByModel.values()],
    models,
    settings,
    hiddenCount: all.filter((l) => l.hidden).length,
    total: all.length,
    ...extra,
  };
}

module.exports = { makeContext, buildState, light, annotate };

};
  window.Core = Object.assign({}, req("parse"), req("stats"), req("view"), req("settings"), req("money"));
})();
