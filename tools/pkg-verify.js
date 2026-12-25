/* Verify the packaged exe: no toast spam, auto-sync after an edit, and the
   cloud copy taking the change. Run with the exe on --remote-debugging-port. */
'use strict';

const PORT = Number(process.env.MONETA_CDP_PORT || 9250);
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
  const js = (expression) => send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }).then((r) => r.result.value);

  /* already signed in from cdp-signin */
  const before = await js(`({
    toastCount: document.querySelectorAll('.toast').length,
    toasts: [...document.querySelectorAll('.toast')].map((t) => t.textContent),
    syncState: M.Sync.status.state,
    session: !!M.Sync.session,
    netWorth: M.Store.netWorthBreakdown().total,
  })`);

  /* click the cloud button — the fix for the spam */
  await js(`document.querySelector('[data-action="cloud-sync"]').click(); true`);
  await sleep(1500);
  const afterClick = await js(`({
    toasts: [...document.querySelectorAll('.toast')].map((t) => t.textContent),
    syncState: M.Sync.status.state,
  })`);

  /* edit an entry and watch auto-sync carry it */
  await js(`(() => {
    M.Store.commit((st) => st.income.push({
      id: 'autosync-check', date: '2026-11-29', amount: 11,
      source: 'Salary', account: 'M-Pesa', notes: 'autosync check',
    }));
    M.UI.refresh();
    return true;
  })()`);
  await sleep(5000);
  const afterEdit = await js(`({
    hasEntry: M.Store.get().income.some((t) => t.id === 'autosync-check'),
    syncState: M.Sync.status.state,
    inVault: (async () => null)(),
  })`);

  /* read the vault directly */
  const vault = await js(`(async () => {
    const c = M.Sync.config();
    const url = c.url + '/rest/v1/moneta_vaults?id=eq.' + M.Sync.session.id + '&select=cipher,iv,updated_at';
    const r = await fetch(url, { headers: { apikey: c.anonKey, Authorization: 'Bearer ' + c.anonKey } });
    const rows = await r.json();
    if (!rows.length) return { inVault: false };
    const raw = await M.Sync._internals.decryptData(M.Sync.session.key, rows[0].iv, rows[0].cipher);
    return { inVault: true, income: (raw.ledger || raw).income.some((t) => t.id === 'autosync-check'), updatedAt: rows[0].updated_at };
  })()`);

  /* clean up */
  await js(`(() => {
    M.Store.commit((st) => { st.income = st.income.filter((t) => t.id !== 'autosync-check'); });
    M.UI.refresh();
    return true;
  })()`);
  await sleep(3000);
  const cleaned = await js(`({ back: !M.Store.get().income.some((t) => t.id === 'autosync-check'), syncState: M.Sync.status.state })`);

  const out = { before, afterClick, afterEdit, vault, cleaned };
  const spam = (out.before.toastCount > 0) || out.afterClick.toasts.some((t) => /not-signed-in-to-cloud|not-configured|bad-password/.test(t));
  console.log(JSON.stringify({
    ok: !spam && vault && vault.inVault && vault.income === true && cleaned.back,
    spam,
    out,
  }, null, 2));
  ws.close();
  process.exit(0);
}

main().catch((e) => { console.error(String(e)); process.exit(1); });