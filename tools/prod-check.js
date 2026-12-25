/* Inspect what the running packaged app actually has locally and in the vault. */
'use strict';
const PORT = Number(process.env.MONETA_CDP_PORT || 9234);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  let page;
  for (let i = 0; i < 40 && !page; i++) {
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

  const out = await send('Runtime.evaluate', {
    returnByValue: true,
    expression: `(async () => {
      const keys = Object.keys(localStorage).filter((k) => k.indexOf('moneta') === 0);
      const adminRaw = localStorage.getItem('moneta.data.v1.admin');
      const legacy = localStorage.getItem('moneta.v1');
      const vaultId = M.Sync._internals ? await M.Sync._internals.vaultIdFor('admin', 'admin') : null;
      return {
        user: M.Auth.current(),
        keys,
        adminLength: adminRaw ? adminRaw.length : 0,
        adminIncome: adminRaw ? JSON.parse(adminRaw).income.length : null,
        legacyLength: legacy ? legacy.length : 0,
        vaultId,
        incomeNow: M.Store.get() ? M.Store.get().income.length : null,
        syncState: M.Sync.status.state,
        lastSync: M.Sync.lastSyncFor('admin'),
      };
    })()`,
  });
  console.log(JSON.stringify(out.result.value, null, 2));
  ws.close();
  process.exit(0);
}
main().catch((e) => { console.error(String(e)); process.exit(1); });