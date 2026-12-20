// Trwały zapis bazy poza dyskiem serwera (który na darmowych hostingach znika po restarcie).
//  - Hugging Face: zmienne HF_TOKEN + HF_DATASET (np. "user/iphone-okazje-data")
//  - Replit: App Storage (Object Storage)
const fs = require('fs');
const path = require('path');

const KEY = 'data.json';

function hfBackend() {
  const token = process.env.HF_TOKEN;
  const repo = process.env.HF_DATASET;
  if (!token || !repo) return null;
  const H = { Authorization: 'Bearer ' + token };
  return {
    name: 'Hugging Face (' + repo + ')',
    async download() {
      const r = await fetch(`https://huggingface.co/datasets/${repo}/resolve/main/${KEY}?t=${Date.now()}`, { headers: H });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    },
    async upload(json) {
      const body =
        JSON.stringify({ key: 'header', value: { summary: 'Zapis bazy' } }) +
        '\n' +
        JSON.stringify({ key: 'file', value: { path: KEY, encoding: 'base64', content: Buffer.from(json).toString('base64') } }) +
        '\n';
      const r = await fetch(`https://huggingface.co/api/datasets/${repo}/commit/main`, {
        method: 'POST',
        headers: { ...H, 'Content-Type': 'application/x-ndjson' },
        body,
      });
      if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + (await r.text()).slice(0, 200));
    },
  };
}

function replitBackend() {
  if (!process.env.REPL_ID && !process.env.REPLIT_DEPLOYMENT) return null;
  try {
    const { Client } = require('@replit/object-storage');
    const c = new Client();
    return {
      name: 'Replit App Storage',
      async download() {
        const r = await c.downloadAsText(KEY);
        return r.ok ? r.value : null;
      },
      async upload(json) {
        const r = await c.uploadFromText(KEY, json);
        if (!r.ok) throw new Error(String(r.error?.message || r.error));
      },
    };
  } catch {
    return null;
  }
}

function getBackend() {
  return hfBackend() || replitBackend();
}

// Pobiera data.json z chmury przed startem silnika
async function restore(dataDir) {
  const b = getBackend();
  if (!b) return null;
  try {
    const remote = await b.download();
    if (remote) {
      const file = path.join(dataDir, KEY);
      let localTs = 0;
      try {
        localTs = JSON.parse(fs.readFileSync(file, 'utf8')).meta?.savedAt || 0;
      } catch {}
      if ((JSON.parse(remote).meta?.savedAt || 0) >= localTs) fs.writeFileSync(file, remote);
      console.log(`${b.name}: wczytano bazę (${Math.round(remote.length / 1024)} KB)`);
    } else console.log(`${b.name}: brak zapisanej bazy — start od zera`);
  } catch (e) {
    console.warn(`[!] ${b.name} niedostępny:`, e.message);
  }
  return b;
}

// Wysyła bazę do chmury najwyżej co `everyMs`
function uploader(b, everyMs = Number(process.env.CLOUD_SAVE_MS || 10 * 60000)) {
  if (!b) return { push() {}, flushNow: async () => {} };
  let pending = null;
  let timer = null;
  let last = 0;
  const send = async () => {
    timer = null;
    const json = pending;
    pending = null;
    if (!json) return;
    last = Date.now();
    try {
      await b.upload(json);
    } catch (e) {
      console.warn(`[!] ${b.name}: zapis nieudany`, e.message);
    }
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
