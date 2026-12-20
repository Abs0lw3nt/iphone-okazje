// Aplikacja na komputer: ten sam serwer i interfejs co wersja WWW + logowanie do OLX/Vinted,
// pisanie/propozycje cen na Twoim koncie i powiadomienia systemowe.
const { app, BrowserWindow, ipcMain, shell, Notification, session, Menu, clipboard } = require('electron');
const path = require('path');
const { Engine } = require('./core/engine');
const { createServer } = require('./server');
const { UA } = require('./core/sources');

app.setName('iPhone Okazje');
if (!app.requestSingleInstanceLock()) app.quit();

const PARTITION = 'persist:market';
let win = null;
let engine = null;
let baseUrl = null;
const workers = {};

// ---------- sterownik przeglądarki: ukryte okna z Twoją sesją ----------
function electronDriver(name) {
  const get = () => {
    let w = workers[name];
    if (!w || w.isDestroyed()) {
      w = new BrowserWindow({ show: false, width: 1300, height: 1000, webPreferences: { partition: PARTITION, contextIsolation: true, sandbox: true } });
      w.webContents.setUserAgent(UA);
      w.webContents.setAudioMuted(true);
      workers[name] = w;
    }
    return w;
  };
  return {
    async load(url) {
      await get().loadURL(url).catch(() => {});
    },
    async ensure(url) {
      const w = get();
      const cur = w.webContents.getURL();
      if (!cur || !cur.startsWith(new URL(url).origin)) {
        await w.loadURL(url).catch(() => {});
        await new Promise((r) => setTimeout(r, 1500));
      }
    },
    async eval(js) {
      return get().webContents.executeJavaScript(js, true);
    },
    async reset() {
      if (workers[name] && !workers[name].isDestroyed()) workers[name].destroy();
      delete workers[name];
    },
  };
}
const destroyWorkers = () =>
  Object.keys(workers).forEach((k) => {
    if (workers[k] && !workers[k].isDestroyed()) workers[k].destroy();
    delete workers[k];
  });

// ---------- okna ogłoszeń (zalogowane) ----------
function openListingWindow(url) {
  const w = new BrowserWindow({ width: 1150, height: 900, autoHideMenuBar: true, webPreferences: { partition: PARTITION, contextIsolation: true, sandbox: true } });
  w.webContents.setUserAgent(UA);
  w.webContents.setWindowOpenHandler(({ url: u }) => {
    w.loadURL(u);
    return { action: 'deny' };
  });
  w.loadURL(url);
  return w;
}

// Otwiera ogłoszenie, klika "Zaproponuj cenę"/"Wyślij wiadomość" i wpisuje tekst. Wysyłasz sam.
function contactScript(kind, text, offer) {
  return `(async () => {
    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
    const kind = ${JSON.stringify(kind)}, text = ${JSON.stringify(text)}, offer = ${JSON.stringify(offer)};
    const visible = (el) => el && el.offsetParent !== null;
    const findBtn = (re) => [...document.querySelectorAll('button, a, [role=button]')].filter(visible).find(b => re.test((b.innerText || b.getAttribute('aria-label') || '').trim()));
    const findAny = (list) => { for (const re of list) { const b = findBtn(re); if (b) return b; } return null; };
    const setVal = (el, v) => {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const offerRe = [/^zaproponuj cen/i, /z[łl]ó[żz] ofert|negocjuj|zaproponuj/i];
    const msgRe = [/^wy[śs]lij wiadomo/i, /^napisz/i, /^zapytaj/i, /wiadomo[śs][ćc]/i];
    let btn = null;
    for (let i = 0; i < 20 && !btn; i++) { btn = findAny(kind === 'offer' ? [...offerRe, ...msgRe] : msgRe); if (!btn) await sleep(500); }
    if (!btn) return 'nobutton';
    btn.click();
    let done = false;
    for (let i = 0; i < 20 && !done; i++) {
      await sleep(500);
      if (kind === 'offer' && offer) {
        const inp = [...document.querySelectorAll('input')].filter(visible).find(x => /price|cena|offer|kwot/i.test((x.name || '') + (x.id || '') + (x.placeholder || '') + (x.getAttribute('aria-label') || '') + (x.dataset.testid || '')) || x.inputMode === 'decimal');
        if (inp) { setVal(inp, String(offer)); done = true; }
      }
      const ta = [...document.querySelectorAll('textarea, [contenteditable=true]')].filter(visible)[0];
      if (ta && text) {
        if (ta.tagName === 'TEXTAREA') setVal(ta, text); else { ta.focus(); document.execCommand('insertText', false, text); }
        done = true;
      }
    }
    return done ? 'filled' : 'opened';
  })()`;
}

const SAFE_URL = /^https:\/\/(www\.)?(olx\.pl|vinted\.pl)\//;

async function contactSeller({ url, kind, text, offer }) {
  if (!SAFE_URL.test(url)) return { ok: false };
  if (text) clipboard.writeText(text);
  const w = openListingWindow(url);
  await new Promise((r) => w.webContents.once('did-finish-load', r));
  await new Promise((r) => setTimeout(r, 1500));
  const result = await w.webContents.executeJavaScript(contactScript(kind, text, offer), true).catch(() => 'error');
  return { ok: true, result };
}

async function sessionStatus() {
  const ses = session.fromPartition(PARTITION);
  const olx = await ses.cookies.get({ domain: 'olx.pl' }).catch(() => []);
  const vin = await ses.cookies.get({ domain: 'vinted.pl' }).catch(() => []);
  return {
    olx: olx.some((c) => /^(access_token|refresh_token)$/.test(c.name) && c.value),
    vinted: vin.some((c) => c.name === 'v_uid' && c.value && c.value !== '0'),
  };
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 380,
    minHeight: 600,
    backgroundColor: '#0b0d12',
    title: 'iPhone Okazje',
    icon: path.join(__dirname, 'web', 'icon-512.png'),
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false },
  });
  win.on('closed', () => {
    win = null;
    destroyWorkers();
    app.quit();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (SAFE_URL.test(url)) openListingWindow(url);
    else shell.openExternal(url);
    return { action: 'deny' };
  });
  win.loadURL(baseUrl);
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  engine = new Engine({ dataDir: app.getPath('userData'), drivers: { olx: electronDriver('olx'), vinted: electronDriver('vinted') } });
  const server = createServer({ engine, desktop: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${server.address().port}/`;

  engine.on('deals', (deals) => {
    if (!engine.settings.notify || !Notification.isSupported()) return;
    const top = deals[0];
    const n = new Notification({
      title: deals.length > 1 ? `${deals.length} nowe okazje!` : 'Nowa okazja!',
      body: `${top.title}\n${top.price} zł → ok. ${top.profit} zł na czysto · ${top.source.toUpperCase()}`,
    });
    n.on('click', () => openListingWindow(top.url));
    n.show();
  });

  ipcMain.handle('contact', (_e, opts) => contactSeller(opts));
  ipcMain.handle('open', (_e, url) => (SAFE_URL.test(url) ? (openListingWindow(url), true) : false));
  ipcMain.handle('login', (_e, source) => {
    const w = openListingWindow(source === 'olx' ? 'https://www.olx.pl/konto/' : 'https://www.vinted.pl/');
    w.on('closed', async () => {
      destroyWorkers();
      win?.webContents.send('session', await sessionStatus());
    });
    return true;
  });
  ipcMain.handle('inbox', () => {
    openListingWindow('https://www.olx.pl/d/mojolx/wiadomosci/');
    openListingWindow('https://www.vinted.pl/inbox');
    return true;
  });
  ipcMain.handle('session-status', () => sessionStatus());
  ipcMain.handle('logout', async () => {
    await session.fromPartition(PARTITION).clearStorageData();
    destroyWorkers();
    return sessionStatus();
  });

  createWindow();
  if (process.env.SHOT) require('./tools/shot')(win, app);
  win.webContents.once('did-finish-load', () => setTimeout(() => engine.runScan('quick'), 1500));
});

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});
app.on('before-quit', () => {
  try {
    engine?.shutdown();
  } catch {}
});
app.on('window-all-closed', () => app.quit());
