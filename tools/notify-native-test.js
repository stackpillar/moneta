/* The Android side of notifications, without a phone: a fake Capacitor bridge
   proves the channel exists before anything is posted, the permission is asked
   for, scheduled reminders use that channel, and the badge plugin is called.
   Run with: npx electron tools/notify-native-test.js */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PROFILE = path.join(os.tmpdir(), 'moneta-notify-native-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });

process.on('unhandledRejection', (error) => {
  console.error('unhandled rejection:', error && error.stack || error);
  app.exit(2);
});

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 1200, height: 820,
    webPreferences: { sandbox: true, contextIsolation: true, partition: 'notify-native-' + Date.now() },
  });
  const errors = [];
  win.webContents.on('console-message', (e) => {
    const message = String(e.message);
    /* Chromium refuses vibration without a user gesture; the fake bridge makes
       the app think it is a phone, so this one is a test artefact. */
    if (e.level === 'error' && !/navigator\.vibrate/.test(message)) errors.push(message);
  });
  const ev = async (code, label) => {
    try {
      return await win.webContents.executeJavaScript(code);
    } catch (error) {
      console.error('script failed at ' + label + ': ' + (error && error.message));
      throw error;
    }
  };
  const out = {};

  try {
    await win.loadFile(path.join(ROOT, 'index.html'));
    for (let i = 0; i < 100 && !(await ev(`!!document.getElementById('authUsername')`, 'wait for auth')); i++) await sleep(100);

    await ev(`(() => {
      document.getElementById('authUsername').value = 'admin';
      document.getElementById('authPassword').value = 'admin';
      document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    })()`, 'sign in');
    for (let i = 0; i < 90 && !(await ev(`!!document.querySelector('.app-shell')`, 'wait for shell')); i++) await sleep(150);
    out.shell = await ev(`!!document.querySelector('.app-shell')`, 'read shell');

    /* Replace the bridge with one that records what the web layer asks Android
       to do. It is injected after sign-in so the boot path is untouched. */
    out.injected = await ev(`(() => {
      const calls = window.__nativeCalls = {
        channels: [], schedules: [], cancels: [], pending: 0, checks: 0, requests: 0, badge: [],
        removedIds: [], removedAll: 0,
      };
      window.__delivered = [
        {
          id: 42, title: 'Loan from <Amina> is overdue', body: 'KES 2,000.00 owed to you',
          extra: { alertId: 'test-os-alert', kind: 'urgent', icon: 'alert', route: 'loans', action: 'Review loans' },
        },
        {
          id: 999990, title: '3 new in Moneta', body: 'Open Moneta to see what changed', extra: {},
        },
      ];
      let granted = false;
      window.Capacitor = {
        isNativePlatform: () => true,
        getPlatform: () => 'android',
        Plugins: {
          LocalNotifications: {
            checkPermissions: async () => { calls.checks += 1; return { display: granted ? 'granted' : 'prompt' }; },
            requestPermissions: async () => { calls.requests += 1; granted = true; return { display: 'granted' }; },
            createChannel: async (channel) => { calls.channels.push(channel); },
            getPending: async () => { calls.pending += 1; return { notifications: [] }; },
            cancel: async (arg) => { calls.cancels.push(arg); },
            schedule: async (arg) => {
              calls.schedules.push(arg);
              return { notifications: (arg.notifications || []).map((n) => ({ id: n.id })) };
            },
            getDeliveredNotifications: async () => ({ notifications: window.__delivered }),
            removeDeliveredNotificationsById: async (arg) => { calls.removedIds.push(...(arg.ids || [])); },
            removeAllDeliveredNotifications: async () => { calls.removedAll += 1; },
          },
          MonetaBadge: {
            set: async (arg) => { calls.badge.push(arg); },
          },
        },
      };
      M.Notify.saveSettings({ enabled: true, os: true, quietFrom: '21:30', quietTo: '07:00' });
      return { native: M.Notify.isNative() };
    })()`, 'inject bridge');

    /* Enabling from Settings must ask the plugin, not the WebView. */
    out.enable = await ev(`(async () => {
      const result = await M.Notify.enable();
      return { permission: result.permission, os: M.Notify.settings().os, requests: window.__nativeCalls.requests };
    })()`, 'enable');

    /* A future loan is queued for its own morning; an already-overdue one is
       never posted a few seconds after the app opens. */
    out.schedule = await ev(`(async () => {
      const calls = window.__nativeCalls;
      const real = M.Store.loansSummary;
      const today = M.U.todayISO();
      const future = M.U.addDaysISO(today, 10);
      M.Store.loansSummary = () => ({ rows: [{
        id: 'test-loan', person: 'Test Person', type: 'I lent', balance: 1000,
        dueDate: future, status: 'Due soon',
      }] });
      M.Notify.saveSettings({ rules: { dueSoon: true, dueToday: true, overdue: true, insight: false } });
      calls.schedules.length = 0;
      await M.Notify.scheduleNative();
      const notes = calls.schedules.flatMap((s) => s.notifications || []);
      const soon = notes.filter((n) => String(n.title).indexOf('is due in') >= 0);
      calls.schedules.length = 0;
      M.Store.loansSummary = () => ({ rows: [{
        id: 'late-loan', person: 'Late Person', type: 'I borrowed', balance: 500,
        dueDate: M.U.addDaysISO(today, -4), status: 'Overdue',
      }] });
      await M.Notify.scheduleNative();
      const late = calls.schedules.flatMap((s) => s.notifications || []);

      /* A recurring date is scheduled on the same lead day the panel uses. */
      const nowD = new Date();
      const lastDay = new Date(nowD.getFullYear(), nowD.getMonth() + 1, 0).getDate();
      /* The reminder is queued on the lead day (due date − leadDays), so the
         due date has to sit far enough ahead for that morning to be future. */
      const rDay = Math.min(nowD.getDate() + 5, lastDay);
      let recurring = [];
      let recurringRoom = rDay >= nowD.getDate() + 5;
      if (recurringRoom) {
        const rule = M.Recurring.add({ kind: 'spending', name: 'Rent Native', amount: 3000, day: rDay });
        calls.schedules.length = 0;
        await M.Notify.scheduleNative();
        recurring = calls.schedules.flatMap((s) => s.notifications || [])
          .filter((n) => String((n.extra && n.extra.alertId) || '').indexOf('recurring-') === 0);
        M.Recurring.remove(rule.id);
      }

      M.Store.loansSummary = real;
      return {
        channels: calls.channels,
        pendingReads: calls.pending,
        futureCount: notes.length,
        soonCount: soon.length,
        lateCount: late.length,
        channelIds: [...new Set(notes.map((n) => n.channelId))],
        hasMarkup: notes.some((n) => /[<>]/.test(String(n.title || '') + String(n.body || ''))),
        smallIcons: [...new Set(notes.map((n) => n.smallIcon))],
        futureOnly: notes.every((n) => new Date(n.schedule.at).getTime() > Date.now() + 59000),
        first: soon.slice(0, 1).map((n) => ({ title: n.title, body: n.body, at: n.schedule && n.schedule.at })),
        recurringCount: recurring.length,
        recurringFuture: recurring.every((n) => new Date(n.schedule.at).getTime() > Date.now() - 60000),
        recurringFirst: recurring.slice(0, 1).map((n) => ({ title: n.title, body: n.body, route: n.extra && n.extra.route })),
        recurringRoom,
      };
    })()`, 'schedule');

    /* The badge is the unread count, and zero clears it. */
    out.badge = await ev(`(async () => {
      await M.Notify.setBadge(3);
      await M.Notify.setBadge(0);
      return window.__nativeCalls.badge;
    })()`, 'badge');

    /* Starting the engine must rebuild the OS schedule even before an edit. */
    out.beforeStart = await ev(`window.__nativeCalls.pending`, 'before start');
    await ev(`M.Notify.start()`, 'start');
    await sleep(3200);
    out.afterStart = await ev(`window.__nativeCalls.pending`, 'after start');

    /* Preview forces a status-bar notification even in the foreground. */
    const beforePreview = await ev(`window.__nativeCalls.schedules.length`, 'before preview');
    await ev(`M.Notify.preview('warn')`, 'preview');
    await sleep(500);
    out.preview = await ev(`(() => {
      const calls = window.__nativeCalls;
      const last = calls.schedules[calls.schedules.length - 1];
      return {
        count: calls.schedules.length,
        lastChannel: last && last.notifications && last.notifications[0].channelId,
      };
    })()`, 'read preview');
    out.preview.added = out.preview.count - beforePreview;

    /* A second check is silent: only an id never delivered may pop. */
    out.newOnly = await ev(`(() => {
      const first = M.Notify.checkNow();
      const second = M.Notify.checkNow();
      return { first: first.length, second: second.length };
    })()`, 'new only');

    /* A notification that arrived while the app was closed is filed in the
       panel and removed from the tray, but the quiet count badge survives. */
    out.adopt = await ev(`(() => {
      const calls = window.__nativeCalls;
      const known = M.Notify.deliveredMap();
      return {
        inHistory: M.Notify.history().some((h) => h.id === 'test-os-alert'),
        known: !!known['test-os-alert'],
        removedIds: calls.removedIds,
        removedAll: calls.removedAll,
      };
    })()`, 'adopt');

    out.errors = errors;
    check('signs in', out.shell === true, out.shell);
    check('the bridge reports native', out.injected && out.injected.native === true, out.injected);
    check('enabling asks the plugin for permission', out.enable.requests >= 1 && out.enable.permission === 'granted', out.enable);
    check('a channel is created before scheduling', out.schedule.channels.length >= 1 && out.schedule.channels[0].id === 'moneta-alerts', out.schedule.channels);
    check('a future loan is scheduled on its own morning',
      out.schedule.futureCount >= 2 && out.schedule.soonCount === 1, out.schedule);
    check('an overdue loan is not posted a few seconds after opening',
      out.schedule.lateCount === 0, out.schedule);
    check('scheduled reminders are all in the future', out.schedule.futureOnly === true, out.schedule.first);
    check('scheduled reminders use the created channel',
      out.schedule.futureCount > 0 && out.schedule.channelIds.length === 1 && out.schedule.channelIds[0] === 'moneta-alerts', out.schedule);
    check('scheduled copy has no <name> markup', out.schedule.hasMarkup === false, out.schedule.first);
    check('scheduled reminders carry the small icon', out.schedule.smallIcons.length === 1 && out.schedule.smallIcons[0] === 'ic_stat_moneta', out.schedule.smallIcons);
    check('a recurring date is scheduled on its lead day',
      !out.schedule.recurringRoom || out.schedule.recurringCount === 1,
      { room: out.schedule.recurringRoom, count: out.schedule.recurringCount, first: out.schedule.recurringFirst });
    check('a recurring reminder is queued for the future and opens its settings page',
      !out.schedule.recurringRoom || (out.schedule.recurringCount === 1
        && out.schedule.recurringFuture === true && out.schedule.recurringFirst[0].route === 'settings'),
      { room: out.schedule.recurringRoom, first: out.schedule.recurringFirst });
    check('the badge plugin receives the count',
      out.badge.length === 2 && out.badge[0].count === 3 && out.badge[1].count === 0, out.badge);
    check('starting rebuilds the OS schedule', out.afterStart > out.beforeStart, { before: out.beforeStart, after: out.afterStart });
    check('preview posts a status-bar notification',
      out.preview.added >= 1 && out.preview.lastChannel === 'moneta-alerts', out.preview);
    check('a repeat check is silent', out.newOnly.second === 0, out.newOnly);
    check('a tray alert is filed into the panel once',
      out.adopt.inHistory === true && out.adopt.known === true, out.adopt);
    check('filing tray alerts leaves the count badge alone',
      out.adopt.removedIds.indexOf(42) >= 0 && out.adopt.removedIds.indexOf(999990) < 0 && out.adopt.removedAll === 0,
      out.adopt);
    check('no console errors', errors.length === 0, errors);

    console.log(JSON.stringify({ ok: failures.length === 0, failures, out }, null, 2));
    app.exit(failures.length === 0 ? 0 : 1);
  } catch (error) {
    console.error('test crashed:', error && error.stack || error);
    console.log(JSON.stringify({ ok: false, failures, out, errors }, null, 2));
    app.exit(2);
  }
});
