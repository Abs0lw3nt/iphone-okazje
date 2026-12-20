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
