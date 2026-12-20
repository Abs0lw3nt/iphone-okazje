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
