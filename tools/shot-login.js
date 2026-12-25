/* Screenshot the sign-in screen at desktop and phone widths. */
'use strict';
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const OUT = (name) => path.join(ROOT, 'dist', name);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 1280, height: 760,
    webPreferences: { sandbox: true, contextIsolation: true },
  });
  await win.loadFile(path.join(ROOT, 'Moneta.html'));
  await sleep(2200);

  const shots = [];
  const sizes = [
    { w: 1280, h: 760, name: 'login-desktop.png' },
    { w: 430, h: 932, name: 'login-mobile.png' },
  ];
  for (const size of sizes) {
    win.setContentSize(size.w, size.h);
    await sleep(400);
    /* Force the auth screen and make sure nothing is scrolled away. */
    await win.webContents.executeJavaScript(`(() => {
      if (window.M && M.Auth) M.Auth.renderAuth('signin');
      window.scrollTo(0, 0);
      return true;
    })()`);
    await sleep(600);
    const geometry = await win.webContents.executeJavaScript(`(() => {
      const card = document.querySelector('.auth-card');
      const r = card ? card.getBoundingClientRect() : null;
      return {
        cardTop: r ? Math.round(r.top) : null,
        cardHeight: r ? Math.round(r.height) : null,
        viewport: { w: window.innerWidth, h: window.innerHeight },
        scrollY: Math.round(window.scrollY),
        tabsVisible: !!document.querySelector('.auth-tabs'),
        heading: (document.getElementById('authHeading') || {}).textContent,
      };
    })()`);
    const image = await win.webContents.capturePage();
    fs.writeFileSync(OUT(size.name), image.toPNG());
    shots.push({ size: size.name, ...geometry });
  }
  console.log(JSON.stringify(shots, null, 2));
  app.exit(0);
});