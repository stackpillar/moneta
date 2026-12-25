/* Opens the packaged Moneta.exe, signs in, and reports what actually renders:
   the notification centre, the dropdowns, the themes, and any console error.
   Run with: npx electron tools/check-app.js */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { spawn, execSync } = require('child_process');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const EXE = 'D:/opencode/money-app/dist/Moneta-win32-x64/Moneta.exe';
const PORT = 9241;

/* A running Moneta holds the single-instance lock, so a second launch would
   quit before opening a page. Close what is already open first. */
try { execSync('powershell -NoProfile -Command "Get-Process Moneta -ErrorAction SilentlyContinue | Stop-Process -Force"', { stdio: 'ignore' }); } catch (e) { /* none running */ }
sleep(1200).then(() => run());

async function run() {
  const proc = spawn(EXE, ['--remote-debugging-port=' + PORT], { stdio: 'ignore' });
  proc.on('error', (e) => console.log('launch error', String(e)));

  /* List every debugger target so we can see what the app actually opened. */
  let target = null;
  const seen = [];
  for (let i = 0; i < 80 && !target; i++) {
    try {
      const list = await (await fetch('http://127.0.0.1:' + PORT + '/json')).json();
      list.forEach((t) => seen.push(t.type + ' ' + String(t.url).slice(0, 60)));
      target = list.find((t) => t.type === 'page' && /index\.html|file:/.test(t.url));
    } catch (e) { /* starting up */ }
    if (!target) await sleep(500);
  }
  if (!target) {
    console.log('NO PAGE. Debugger reported:', JSON.stringify(seen.slice(0, 8), null, 2));
    try { proc.kill(); } catch (e) {}
    app.exit(1);
    return;
  }

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  let id = 1;
  const pending = new Map();
  const consoleErrors = [];
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(String(e.data));
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); }
    if (m.method === 'Runtime.consoleAPICalled' && m.params && m.params.type === 'error') {
      consoleErrors.push((m.params.args || []).map((a) => a.value || a.description || '').join(' '));
    }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails || {};
      consoleErrors.push('EXCEPTION: ' + String((d.exception && d.exception.description) || d.text || ''));
    }
  });
  const send = (method, params) => new Promise((res) => { const i = id++; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const js = (expression) => send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }).then((r) => (r && r.result ? r.result.value : undefined));

  await send('Runtime.enable', {});
  await send('Page.enable', {});

  /* Wait for the app to finish booting. */
  let ready = false;
  for (let i = 0; i < 120 && !ready; i++) {
    ready = await js(`!!(window.M && M.Auth && M.UI && document.getElementById('authForm'))`).catch(() => false);
    if (!ready) await sleep(250);
  }

  const boot = await js(`(() => ({
    url: location.href.slice(0, 60),
    hasNotify: !!window.M.Notify,
    notifyRules: window.M.Notify ? Object.keys(M.Notify.DEFAULTS.rules) : null,
    hasTheme: !!(window.M.Theme && M.Theme.LIST && M.Theme.LIST.length),
    themeCount: window.M.Theme ? M.Theme.LIST.length : 0,
    pickerAccounts: (window.M.UI && M.UI.pickerOptions) ? M.UI.pickerOptions('account').length : -1,
    pickerCategories: (window.M.UI && M.UI.pickerOptions) ? M.UI.pickerOptions('category').length : -1,
    hasSection: !!(window.M.UI && M.UI.section),
    scriptCount: document.scripts.length,
    authForm: !!document.getElementById('authForm'),
  }))()`);
  console.log('BOOT', JSON.stringify(boot, null, 2));

  /* Sign in as Admin. */
  await js(`(() => {
    const f = document.getElementById('authForm');
    if (f) {
      document.getElementById('authUsername').value = 'admin';
      document.getElementById('authPassword').value = 'admin';
      f.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    }
    return true;
  })()`);
  for (let i = 0; i < 120; i++) {
    const ok = await js(`!!document.querySelector('.app-shell')`).catch(() => false);
    if (ok) break;
    await sleep(250);
  }

  const shell = await js(`(() => ({
    shell: !!document.querySelector('.app-shell'),
    bell: !!document.getElementById('notifyBell'),
    navCount: document.querySelectorAll('.nav-item').length,
    topTitle: (document.getElementById('topbarTitle') || {}).textContent || '',
    crumb: (document.getElementById('crumb') || {}).textContent || '',
    kpis: Array.from(document.querySelectorAll('.kpi-value')).map((e) => e.textContent).slice(0, 4),
  }))()`);
  console.log('SHELL', JSON.stringify(shell, null, 2));

  /* Every page, looking for render errors. */
  const pages = ['dashboard', 'income', 'spending', 'savings', 'loans', 'assets', 'monthly', 'daily', 'yearly', 'people', 'plan', 'projects', 'settings'];
  const pageReport = {};
  for (const route of pages) {
    await js(`location.hash = '#/${route}'`);
    await sleep(700);
    pageReport[route] = await js(`(() => {
      const t = (document.querySelector('.page-title') || {}).textContent || '';
      const cards = document.querySelectorAll('.card').length;
      const kpis = document.querySelectorAll('.kpi-card').length;
      const empty = !!document.querySelector('.empty-state');
      const bodyLen = (document.getElementById('content') || {}).innerText.length || 0;
      return { title: t, cards, kpis, empty, bodyLen };
    })()`);
  }
  console.log('PAGES', JSON.stringify(pageReport, null, 2));

  /* Settings specifics. */
  const settings = await js(`(() => ({
    notifyToggles: document.querySelectorAll('[data-notify-toggle]').length,
    notifyRules: document.querySelectorAll('[data-notify-rule]').length,
    soundPills: document.querySelectorAll('[data-notify-sound]').length,
    themeCards: document.querySelectorAll('.theme-card').length,
    sections: document.querySelectorAll('.set-section').length,
    insightField: !!document.getElementById('notifyInsightAt'),
  }))()`);
  console.log('SETTINGS', JSON.stringify(settings, null, 2));

  /* The income form dropdowns. */
  await js(`location.hash = '#/income'`);
  await sleep(1000);
  const clicked = await js(`(() => {
    const b = document.querySelector('[data-action="add-income"]');
    if (b) b.click();
    return !!b;
  })()`);
  await sleep(900);
  const form = await js(`(() => {
    const inputs = Array.from(document.querySelectorAll('#entryForm .picker-input'));
    const lists = {};
    inputs.forEach((i) => {
      const l = document.getElementById(i.getAttribute('list'));
      lists[i.name] = l ? l.querySelectorAll('option').length : 0;
    });
    return { clicked: ${JSON.stringify(clicked)}, pickers: inputs.length, lists };
  })()`);
  console.log('FORM', JSON.stringify(form, null, 2));

  console.log('CONSOLE ERRORS', JSON.stringify(consoleErrors.slice(0, 12), null, 2));

  try { ws.close(); } catch (e) {}
  try { proc.kill(); } catch (e) {}
  app.exit(0);
}