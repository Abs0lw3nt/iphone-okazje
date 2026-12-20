// Składa moduły rdzenia (bez fs/sieci) w jeden plik dla przeglądarki: web/core.bundle.js -> window.Core
const fs = require('fs');
const path = require('path');
const MODS = ['parse', 'scam', 'repair', 'money', 'settings', 'stats', 'view'];
let out = '/* wygenerowane przez tools/build-web.js — nie edytuj */\n(function () {\n  var defs = {}, cache = {};\n  function req(n) { n = n.replace(/^\\.\\//, "").replace(/\\.js$/, ""); if (cache[n]) return cache[n].exports; var m = { exports: {} }; cache[n] = m; defs[n](m, m.exports, req); return m.exports; }\n';
for (const m of MODS) {
  const src = fs.readFileSync(path.join(__dirname, '..', 'core', m + '.js'), 'utf8');
  out += `  defs[${JSON.stringify(m)}] = function (module, exports, require) {\n${src}\n};\n`;
}
out += '  window.Core = Object.assign({}, req("parse"), req("stats"), req("view"), req("settings"), req("money"));\n})();\n';
fs.writeFileSync(path.join(__dirname, '..', 'web', 'core.bundle.js'), out);
console.log('web/core.bundle.js', Math.round(out.length / 1024) + ' KB');
