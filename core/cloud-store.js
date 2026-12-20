// Trwały zapis bazy w Replit App Storage (Object Storage).
// Na Replicie pliki na dysku znikają po ponownym wdrożeniu, więc kopia data.json
// jest trzymana w zasobniku i pobierana przy starcie.
const fs = require('fs');
const path = require('path');

const KEY = 'data.json';

function getClient() {
  if (!process.env.REPL_ID && !process.env.REPLIT_DEPLOYMENT) return null;
  try {
    const { Client } = require('@replit/object-storage');
    return new Client();
  } catch (e) {
    console.warn('[!] Brak @replit/object-storage:', e.message);
    return null;
  }
}

// Pobiera data.json z chmury przed startem silnika (jeśli lokalnie go nie ma albo jest starszy)
async function restore(dataDir) {
  const client = getClient();
  if (!client) return null;
  try {
    const r = await client.downloadAsText(KEY);
    if (r.ok && r.value) {
      const file = path.join(dataDir, KEY);
      let localTs = 0;
      try {
        localTs = JSON.parse(fs.readFileSync(file, 'utf8')).meta?.savedAt || 0;
      } catch {}
      const remoteTs = JSON.parse(r.value).meta?.savedAt || 0;
      if (remoteTs >= localTs) fs.writeFileSync(file, r.value);
      console.log('App Storage: wczytano bazę (' + Math.round(r.value.length / 1024) + ' KB)');
    } else console.log('App Storage: brak zapisanej bazy — start od zera');
  } catch (e) {
    console.warn('[!] App Storage niedostępny (utwórz zasobnik w zakładce App Storage):', e.message);
  }
  return client;
}

// Zwraca funkcję zapisu: wysyła do chmury najwyżej co `everyMs`
function uploader(client, everyMs = 60000) {
  if (!client) return { push() {}, flushNow: async () => {} };
  let pending = null;
  let timer = null;
  let last = 0;
  const send = async () => {
    timer = null;
    const json = pending;
    pending = null;
    if (!json) return;
    last = Date.now();
    const r = await client.uploadFromText(KEY, json).catch((e) => ({ ok: false, error: e }));
    if (!r.ok) console.warn('[!] App Storage: zapis nieudany', r.error?.message || r.error);
  };
  return {
    push(json) {
      pending = json;
      if (!timer) timer = setTimeout(send, Math.max(0, everyMs - (Date.now() - last)));
    },
    async flushNow() {
      clearTimeout(timer);
      await send();
    },
  };
}

module.exports = { restore, uploader };
