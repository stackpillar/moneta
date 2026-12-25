/* Verify the packaged Moneta.exe through Chrome DevTools Protocol.
   Run while the app is open with --remote-debugging-port=9223.
   Signs in as Admin, checks the workspace, persistence and cloud sync status. */
'use strict';

const PORT = Number(process.env.MONETA_CDP_PORT || 9223);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function findPage() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === 'page' && /index\.html/.test(t.url));
      if (page) return page;
    } catch (e) { /* app still starting */ }
    await sleep(500);
  }
  throw new Error('No Moneta page found on the debugging port');
}

async function main() {
  const page = await findPage();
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
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  });

  function send(method, params) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params: params || {} }));
      setTimeout(() => {
        if (pending.has(id)) { pending.delete(id); reject(new Error(`${method} timed out`)); }
      }, 20000);
    });
  }

  const signIn = `(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    if (document.getElementById('authForm')) {
      document.getElementById('authUsername').value = 'admin';
      document.getElementById('authPassword').value = 'admin';
      document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    }
    for (let i = 0; i < 100; i++) {
      if (document.querySelector('.app-shell') && window.M && M.Store && M.Store.get()) break;
      await sleep(150);
    }
    return true;
  })()`;

  await send('Runtime.evaluate', { expression: signIn, returnByValue: true, awaitPromise: true });
  await sleep(1500);

  const expression = `(() => {
    const sync = M.Sync;
    return {
      title: document.title,
      page: document.querySelector('.page-title')?.textContent,
      greeting: document.querySelector('.page-title')?.textContent,
      kpis: [...document.querySelectorAll('.kpi-value')].map((e) => e.textContent),
      cloudConfigured: sync.isConfigured(),
      cloudStatus: sync.status.state,
      account: M.Auth.current(),
      counts: {
        income: M.Store.get().income.length,
        spending: M.Store.get().spending.length,
        loans: M.Store.get().loans.length,
      },
      assetValue: M.Store.assetsSummary().counted,
      netWorth: M.Store.netWorthBreakdown().total,
      renderer: navigator.userAgent.includes('Electron') ? 'electron' : 'browser',
    };
  })()`;

  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  ws.close();

  const value = result && result.result && result.result.value;
  const checks = {
    signedIn: !!value && /^Good (morning|afternoon|evening)$/.test(value.page || ''),
    workbookData: !!value && value.netWorth > 350000 && value.counts.income === 14,
    cloudConnected: !!value && value.cloudConfigured,
    electron: !!value && value.renderer === 'electron',
  };
  const ok = Object.values(checks).every(Boolean);
  console.log(JSON.stringify({ ok, checks, value }, null, 2));
  process.exit(ok ? 0 : 1);
}

main().catch((error) => {
  console.log(JSON.stringify({ ok: false, error: String((error && error.stack) || error) }, null, 2));
  process.exit(1);
});