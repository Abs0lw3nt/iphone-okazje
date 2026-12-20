// electron tools/make-icons.js  -> web/icon-192.png, web/icon-512.png
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(__dirname, '..', 'web', 'icon.svg'), 'utf8');
  for (const size of [192, 512]) {
    const w = new BrowserWindow({ show: false, width: size, height: size, useContentSize: true, frame: false, transparent: true, webPreferences: { offscreen: true } });
    await w.loadURL('data:text/html,' + encodeURIComponent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`));
    await new Promise((r) => setTimeout(r, 400));
    const img = await w.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
    fs.writeFileSync(path.join(__dirname, '..', 'web', `icon-${size}.png`), img.resize({ width: size, height: size }).toPNG());
  }
  app.quit();
});
