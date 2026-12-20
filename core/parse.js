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
