/* Capture the packaged app's current viewport for a visual check. */
'use strict';

const fs = require('fs');
const path = require('path');
const PORT = Number(process.env.MONETA_CDP_PORT || 9223);
const OUT = path.join(__dirname, '..', 'dist', 'moneta-dashboard.png');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  let page;
  for (let i = 0; i < 40 && !page; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json`);
      const targets = await res.json();
      page = targets.find((t) => t.type === 'page' && /index\.html/.test(t.url));
    } catch (e) { /* starting */ }
    if (!page) await sleep(500);
  }
  if (!page) throw new Error('No Moneta page found');

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  let nextId = 1;
  const pending = new Map();
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(String(event.data));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
    }
  });
  function send(method, params) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }

  await send('Page.enable');

  const width = Number(process.env.MONETA_W || 0);
  const height = Number(process.env.MONETA_H || 0);
  if (width && height) {
    await send('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: 1, mobile: false,
    });
  }
  if (process.env.MONETA_ROUTE) {
    await send('Runtime.evaluate', {
      expression: `location.hash = '#/${process.env.MONETA_ROUTE}'`,
    });
  }
  if (process.env.MONETA_HASH) {
    await send('Runtime.evaluate', {
      expression: `location.hash = ${JSON.stringify(process.env.MONETA_HASH)}`,
    });
  }
  await sleep(700);

  const full = process.env.MONETA_FULL === '1';
  const shot = await send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: full,
  });
  const out = process.env.MONETA_OUT ? path.resolve(process.env.MONETA_OUT) : OUT;
  fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
  console.log(out);
  ws.close();
  process.exit(0);
}

main().catch((error) => { console.error(error); process.exit(1); });
