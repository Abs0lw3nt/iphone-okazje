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
