/* Projects navigation: once a sheet is open you must be able to get back to
   the sheets-and-layouts overview and start another one.
   Run with: electron tools/projects-test.js */
'use strict';

const { app, BrowserWindow } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const consoleErrors = [];
const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROFILE = path.join(os.tmpdir(), 'moneta-proj-' + Date.now());
fs.mkdirSync(PROFILE, { recursive: true });
app.setPath('userData', PROFILE);

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 1440, height: 900,
    webPreferences: { sandbox: true, contextIsolation: true },
  });
  win.webContents.on('console-message', (event) => {
    const text = String((event && event.message) || '');
    const level = event && event.level;
    if (level === 'error' || (level == null && /error/i.test(text))) consoleErrors.push(text);
  });

  const username = 'pj' + Math.random().toString(36).slice(2, 7);
  try {
    await win.loadFile(path.join(ROOT, 'index.html'));
    for (let i = 0; i < 100; i++) {
      if (await win.webContents.executeJavaScript(`!!document.getElementById('authForm')`).catch(() => false)) break;
      await sleep(120);
    }
    await win.webContents.executeJavaScript(`(() => {
      document.getElementById('authUsername').value = ${JSON.stringify(username)};
      document.getElementById('authPassword').value = 'project-pass-1';
      document.getElementById('authConfirm').value = 'project-pass-1';
      document.querySelector('[data-mode="signup"]').click();
      document.getElementById('authForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      return true;
    })()`);
    for (let i = 0; i < 160; i++) {
      if (await win.webContents.executeJavaScript(`!!document.querySelector('.app-shell') && !!M.Store.get()`).catch(() => false)) break;
      await sleep(150);
    }
    await win.webContents.executeJavaScript(`(() => { const s=document.querySelector('[data-action="onboarding-skip"]'); if(s) s.click(); return true; })()`);
    await sleep(400);
    await win.webContents.executeJavaScript(`(() => { location.hash = '#/projects'; return true; })()`);
    await sleep(800);

    const probe = `(() => ({
      onOverview: !!document.querySelector('.template-grid') && !document.querySelector('.sheet-table'),
      sheets: document.querySelectorAll('.project-row').length,
      layouts: document.querySelectorAll('.template-card').length,
      hasBack: !!document.querySelector('[data-action="projects-back"]'),
      hasNewLayout: !!document.querySelector('[data-action="template-new"]'),
    }))()`;

    /* 1. the overview opens with layouts and no sheets */
    const first = await win.webContents.executeJavaScript(probe);
    check('overview opens with layouts', first.onOverview && first.layouts >= 6, first);

    /* 2. pick a layout → it starts straight away, with that layout's columns */
    await win.webContents.executeJavaScript(`(() => { document.querySelector('.template-main').click(); return true; })()`);
    await sleep(900);
    const asked = await win.webContents.executeJavaScript(`(() => ({
      /* No name prompt any more: a layout is one click. */
      asked: !!document.querySelector('#newSheetForm'),
    }))()`);
    check('a layout starts without a name prompt', asked.asked === false, asked);
    const opened = await win.webContents.executeJavaScript(`(() => ({
      onSheet: !!document.querySelector('.sheet-table'),
      hasBack: !!document.querySelector('[data-action="projects-back"]'),
      hasAddRow: !!document.querySelector('[data-action="project-add-row"]'),
      hasNewLayout: !!document.querySelector('[data-action="template-new"]'),
      sheets: M.Store.get().projects.length,
      firstName: M.Store.get().projects[0] ? M.Store.get().projects[0].name : '',
      columnCount: M.Store.get().projects[0] ? M.Store.get().projects[0].columns.length : 0,
      /* The clicked layout is the first card on the page, which is 'chama'. */
      isChama: (M.Store.get().projects[0] || {}).name === 'Chama / merry-go-round',
    }))()`);
    check('picking a layout opens a sheet', opened.onSheet, opened);
    check('and it uses that layout, not the default three columns', opened.isChama === true, opened);
    check('the sheet is named after the layout', opened.firstName === 'Chama / merry-go-round', opened);

    /* 3. the back button must return to the overview */
    await win.webContents.executeJavaScript(`(() => { document.querySelector('[data-action="projects-back"]').click(); return true; })()`);
    await sleep(700);
    const back = await win.webContents.executeJavaScript(probe);
    check('“All sheets & layouts” returns to the overview', back.onOverview, back);
    check('the one sheet just made is listed', back.sheets === 1, back);

    /* 4. a second layout can be picked from there — a layout now starts on click.
        A single-sheet layout is chosen: the last card is the multi-sheet
        workbook, which asks for the first sheet's name by design. */
    await win.webContents.executeJavaScript(`(() => { document.querySelector('[data-action="projects-back"]').click(); return true; })()`);
    await sleep(700);
    await win.webContents.executeJavaScript(`(() => {
      const cards = document.querySelectorAll('.template-main');
      /* index 6 is the trucking log: one sheet, its own columns. */
      cards[6].click();
      return { picked: cards.length };
    })()`);
    await sleep(900);
    const second = await win.webContents.executeJavaScript(`(() => ({ onSheet: !!document.querySelector('.sheet-table'), sheets: M.Store.get().projects.length }))()`);
    check('a second layout can be picked', second.onSheet && second.sheets === 2, second);

    /* 5. and a new layout can be built from the overview */
    await win.webContents.executeJavaScript(`(() => { document.querySelector('[data-action="projects-back"]').click(); return true; })()`);
    await sleep(600);
    await win.webContents.executeJavaScript(`(() => { document.querySelector('[data-action="template-new"]').click(); return true; })()`);
    await sleep(600);
    const editor = await win.webContents.executeJavaScript(`(() => ({
      hasModal: !!document.getElementById('templateForm'),
      rows: document.querySelectorAll('#templateColumns .column-row').length,
    }))()`);
    check('a new layout can be created from the overview', editor.hasModal && editor.rows >= 1, editor);

    /* 6. build it and see it appear in the list */
    await win.webContents.executeJavaScript(`(() => {
      const form = document.querySelector('#templateForm');
      form.querySelector('[name="name"]').value = 'My SACCO book';
      form.querySelector('[name="note"]').value = 'Monthly contributions';
      form.querySelector('[data-action="template-column-add"]').click();
      document.querySelector('[data-action="template-save"]').click();
      return true;
    })()`);
    await sleep(900);
    const created = await win.webContents.executeJavaScript(`(() => ({
      layouts: M.Store.get().projectTemplates.length,
      hasMine: M.Store.get().projectTemplates.some((t) => t.name === 'My SACCO book'),
      noModal: !document.querySelector('#templateForm'),
    }))()`);
    check('the new layout is saved and appears', created.hasMine && created.noModal, created);

    /* 7. editing a layout's name */
    await win.webContents.executeJavaScript(`(() => { document.querySelectorAll('[data-action="template-edit"]')[0].click(); return true; })()`);
    await sleep(600);
    await win.webContents.executeJavaScript(`(() => {
      document.querySelector('#templateForm [name="name"]').value = 'Chama (renamed)';
      document.querySelector('[data-action="template-save"]').click();
      return true;
    })()`);
    await sleep(800);
    const renamed = await win.webContents.executeJavaScript(`M.Store.get().projectTemplates.some((t) => t.name === 'Chama (renamed)')`);
    check('a layout can be renamed', renamed === true, { renamed });

    /* 8. rename the open sheet */
    await win.webContents.executeJavaScript(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      if (!document.querySelector('.sheet-table')) {
        /* A layout starts straight away, so the sheet is open on click. */
        document.querySelector('.template-main').click();
        await sleep(900);
      }
      return true;
    })()`);
    await sleep(500);
    await win.webContents.executeJavaScript(`(() => { document.querySelector('[data-action="project-rename"]').click(); return true; })()`);
    await sleep(600);
    await win.webContents.executeJavaScript(`(() => {
      document.querySelector('#sheetForm [name="name"]').value = 'November chama';
      document.querySelector('#sheetForm [name="note"]').value = 'Payouts for the month';
      document.querySelector('[data-action="sheet-save"]').click();
      return true;
    })()`);
    await sleep(800);
    const sheetRenamed = await win.webContents.executeJavaScript(`(() => {
      const p = M.Store.get().projects[M.Store.get().projects.length - 1];
      return { name: p.name, note: p.notes, header: document.querySelector('.sheet-name-btn') ? document.querySelector('.sheet-name-btn').textContent.trim() : '' };
    })()`);
    check('the open sheet can be renamed', sheetRenamed.name === 'November chama' && sheetRenamed.note === 'Payouts for the month', sheetRenamed);
    check('the new name shows in the header', /November chama/.test(sheetRenamed.header), sheetRenamed);

    /* 9. rename and delete from the sheets list */
    await win.webContents.executeJavaScript(`(() => { document.querySelector('[data-action="projects-back"]').click(); return true; })()`);
    await sleep(600);
    const listHasTools = await win.webContents.executeJavaScript(`(() => ({
      editButtons: document.querySelectorAll('[data-action="sheet-edit-from-list"]').length,
      deleteButtons: document.querySelectorAll('[data-action="sheet-delete-from-list"]').length,
      names: [...document.querySelectorAll('.project-row strong')].map((n) => n.textContent),
    }))()`);
    check('each sheet can be renamed from the list', listHasTools.editButtons >= 2 && listHasTools.names.includes('November chama'), listHasTools);

    await win.webContents.executeJavaScript(`(() => { document.querySelector('[data-action="sheet-edit-from-list"]').click(); return true; })()`);
    await sleep(600);
    await win.webContents.executeJavaScript(`(() => {
      document.querySelector('#sheetForm [name="name"]').value = 'December chama';
      document.querySelector('[data-action="sheet-save"]').click();
      return true;
    })()`);
    await sleep(700);
    const listedRename = await win.webContents.executeJavaScript(`[...document.querySelectorAll('.project-row strong')].map((n) => n.textContent)`);
    check('renaming from the list updates the row', listedRename.includes('December chama'), { listedRename });

    check('no console errors', consoleErrors.length === 0, consoleErrors);
    console.log(JSON.stringify({ ok: failures.length === 0, failures, first, opened, back, second, editor, created, renamed, consoleErrors }, null, 2));
  } catch (error) {
    failures.push({ name: 'uncaught', detail: String((error && error.stack) || error) });
    console.log(JSON.stringify({ ok: false, failures, consoleErrors }, null, 2));
  }

  app.exit(failures.length === 0 ? 0 : 1);
});