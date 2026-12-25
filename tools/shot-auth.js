/* Screenshot helper: sign out, then capture the sign-in screen. */
'use strict';
const PORT = Number(process.env.MONETA_CDP_PORT || 9223);
const fs = require('fs');
const path = require('path');
const OUT = process.env.MONETA_OUT ? path.resolve(process.env.MONETA_OUT) : path.join(__dirname, '..', 'dist', 'shot-auth.png');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  let page;
  for (let i = 0; i < 60 && !page; i++) {
    try {
      page = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json())
        .find((t) => t.type === 'page' && /index\.html/.test(t.url));
    } catch (e) { /* starting */ }
    if (!page) await sleep(500);
  }
  if (!page) throw new Error('no page');

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  let id = 1;
  const pending = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(String(e.data));
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); }
  });
  const send = (method, params) => new Promise((res) => { const i = id++; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });

  await send('Page.enable');
  const width = Number(process.env.MONETA_W || 0);
  const height = Number(process.env.MONETA_H || 0);
  if (width && height) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  }
  await send('Runtime.evaluate', { expression: `M.Auth.signOut()` });
  await sleep(900);
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: process.env.MONETA_FULL === '1' });
  fs.writeFileSync(OUT, Buffer.from(shot.data, 'base64'));
  console.log(OUT);
  ws.close();
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });