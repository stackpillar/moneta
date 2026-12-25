/* Check the account action buttons render with visible labels. */
'use strict';
const PORT = Number(process.env.MONETA_CDP_PORT || 9223);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  let page;
  for (let i = 0; i < 60 && !page; i++) {
    try {
      page = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json())
        .find((t) => t.type === 'page' && /index\.html/.test(t.url));
    } catch (e) {}
    if (!page) await sleep(500);
  }
  if (!page) throw new Error('no page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  let id = 1; const pending = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(String(e.data)); if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); } });
  const send = (method, params) => new Promise((res) => { const i = id++; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });

  const out = await send('Runtime.evaluate', { returnByValue: true, expression: `(() => {
    const btns = [...document.querySelectorAll('[data-action="change-password"], [data-action="logout"], [data-action="delete-account"], [data-action="cloud-disconnect"], [data-action="restore-backup"]')];
    return {
      hash: location.hash,
      buttons: btns.map((b) => {
        const r = b.getBoundingClientRect();
        const cs = getComputedStyle(b);
        return {
          action: b.dataset.action,
          text: b.textContent.trim().slice(0, 22),
          w: Math.round(r.width), h: Math.round(r.height),
          color: cs.color, bg: cs.backgroundColor,
          visible: r.width > 0 && r.height > 0,
        };
      }),
    };
  })()` });
  console.log(JSON.stringify(out.result.value, null, 2));
  ws.close(); process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });