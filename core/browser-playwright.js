// Sterownik przeglądarki dla serwera (Replit / VPS) — Chromium bez okna przez Playwright.
// Replit: Chromium z pakietów systemowych (replit.nix) + playwright-core.
// VPS:    npm i playwright && npx playwright install --with-deps chromium
const path = require('path');
const { execSync } = require('child_process');
const { UA } = require('./sources');

function findChromium() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  for (const bin of ['chromium', 'chromium-browser', 'google-chrome-stable', 'google-chrome']) {
    try {
      const p = execSync(`command -v ${bin}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
      if (p) return p;
    } catch {}
  }
  return null;
}

function loadPlaywright() {
  for (const name of ['playwright', 'playwright-core']) {
    try {
      return require(name).chromium;
    } catch {}
  }
  return null;
}

async function createPlaywrightDrivers(dataDir) {
  const chromium = loadPlaywright();
  if (!chromium) {
    console.warn('[!] Brak playwright / playwright-core — skanowanie wyłączone.');
    return null;
  }
  const executablePath = findChromium() || undefined;
  console.log('Chromium:', executablePath || '(wbudowany w Playwright)');
  let ctx;
  try {
    ctx = await chromium.launchPersistentContext(path.join(dataDir, 'browser-profile'), {
      headless: true,
      executablePath,
      userAgent: UA,
      locale: 'pl-PL',
      viewport: { width: 1300, height: 1000 },
      args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
    });
  } catch (e) {
    console.error('[!] Nie udało się uruchomić Chromium:', e.message);
    return null;
  }
  const make = () => {
    let page = null;
    const getPage = async () => {
      if (!page || page.isClosed()) {
        page = await ctx.newPage();
        // nie pobieraj obrazków/fontów — szybciej i mniej transferu
        await page.route('**/*', (route) => (['image', 'font', 'media'].includes(route.request().resourceType()) ? route.abort() : route.continue()));
      }
      return page;
    };
    return {
      async load(url) {
        const p = await getPage();
        await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
      },
      async ensure(url) {
        const p = await getPage();
        if (!p.url().startsWith(new URL(url).origin)) {
          await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
          await p.waitForTimeout(1500);
        }
      },
      async eval(js) {
        const p = await getPage();
        return p.evaluate(js);
      },
      async reset() {
        if (page && !page.isClosed()) await page.close().catch(() => {});
        page = null;
      },
    };
  };
  return { olx: make(), vinted: make(), close: () => ctx.close() };
}

module.exports = { createPlaywrightDrivers };
