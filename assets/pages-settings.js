/**
 * Moneta — settings and data management
 * @module pages-settings
 * @description Settings pages with sync diagnostics, biometric, notifications, and data management
 * 
 * Notification settings are per-device (a display preference, like the theme),
 * so they live in localStorage rather than the synced ledger.
 */
window.M = window.M || {};
(function (M) {
  'use strict';
  const U = M.U, S = M.Store, I = M.Icon, UI = M.UI, PH = M.PH;
  const money = U.fmtMoney;

  /* ---- recurring entries ------------------------------------------------ */

  /**
   * Creates recurring entries card for settings
   * @returns {object} Card config
   */
  function recurringCard() {
    if (!M.Recurring) return '';
    const list = M.Recurring.rules();
    const t = M.Recurring.totals();
    const rows = list.map((r) => {
      const next = M.Recurring.nextDate(r);
      const thisMonth = U.currentMonthKey();
      const alreadyRun = r.lastRun === thisMonth;
      return `<tr data-entity-id="${U.esc(r.id)}">
      <td><div class="cell-main" data-keep-language>${U.esc(r.name || 'Untitled')}</div>
          <div class="cell-sub">${r.kind === 'income' ? 'Money in' : 'Money out'} · day ${Number(r.day) || 1}${r.active ? '' : ' · paused'}${r.skipMonth === thisMonth ? ' · skipped this month' : ''}${next ? ` · next ${U.fmtDate(next, 'short')}` : ''}</div></td>
      <td class="num">${U.fmtMoney(Number(r.amount) || 0)}</td>
      <td>${r.lastRun ? U.fmtDate(r.lastRun + '-01', 'short') : 'not yet added'}</td>
      <td><div class="row-actions">
        <button class="icon-btn sm" data-action="edit-recurring" data-id="${U.esc(r.id)}" title="Edit">${I('edit', 15)}</button>
        <button class="icon-btn sm" data-action="clone-recurring" data-id="${U.esc(r.id)}" title="Clone rule">${I('copy', 15)}</button>
        <button class="icon-btn sm" data-action="toggle-recurring" data-id="${U.esc(r.id)}" title="${r.active ? 'Pause' : 'Resume'}">${I(r.active ? 'eyeOff' : 'eye', 15)}</button>
        <button class="icon-btn sm" data-action="skip-recurring" data-id="${U.esc(r.id)}" title="Skip this month">${I('pause', 15)}</button>
        <button class="icon-btn sm" data-action="run-recurring-now" data-id="${U.esc(r.id)}" title="Add this month now"${alreadyRun ? ' disabled' : ''}>${I('plus', 15)}</button>
        <button class="icon-btn sm danger" data-action="delete-recurring" data-id="${U.esc(r.id)}" title="Delete">${I('trash', 15)}</button>
      </div></td>
    </tr>`;
    }).join('');
    return UI.card({
      title: 'Recurring entries',
      sub: t.count
        ? `${t.count} active · ${U.fmtMoney(t.in)} in and ${U.fmtMoney(t.out)} out every month`
        : 'Nothing recurring yet. Add rent, salary or a subscription and it will appear on its own.',
      actions: `<button class="btn ghost sm" data-action="add-recurring">${I('plus', 14)} Add one</button>
        <button class="btn ghost sm" data-action="run-recurring">${I('refresh', 14)} Add this month's now</button>`,
      body: `<div class="table-wrap"><table class="data-table">
          <thead><tr><th>Entry</th><th class="num">Amount</th><th>Last added</th><th></th></tr></thead>
          <tbody>${rows || PH.tableEmpty(4, 'No recurring entries', 'Add rent, salary or a subscription and Moneta enters it for you each month.')}</tbody>
        </table></div>
        <p class="form-note">Each rule is added once, on its day, in the month it falls due. A rule can be paused without removing what it already made.</p>`,
    });
  }

  /**
   * Opens recurring entry form modal
   * @param {object|null} existing - Existing rule to edit, or null for new
   */
  function openRecurringForm(existing) {
    const rule = existing || M.Recurring.blank('spending');
    const s = S.get();
    UI.openModal({
      title: existing ? 'Change this recurring entry' : 'Add a recurring entry',
      sub: 'Moneta enters it for you, on its day, once a month.',
      size: 'modal-sm',
      body: `<form id="recurringForm" class="settings-form">
        <div class="form-grid">
          <div class="field"><label>What is it?</label>
            <input class="input" name="name" value="${U.esc(rule.name)}" placeholder="Rent, Salary, School fees…" required></div>
          <div class="field"><label>Money in or out?</label>
            <select class="input" name="kind">
              <option value="spending"${rule.kind !== 'income' ? ' selected' : ''}>Going out</option>
              <option value="income"${rule.kind === 'income' ? ' selected' : ''}>Coming in</option>
            </select></div>
          <div class="field"><label>Amount (${U.esc(s.config.currency || '')})</label>
            <input class="input" type="number" name="amount" min="0" step="0.01" value="${Number(rule.amount) || ''}" placeholder="0" required></div>
          <div class="field"><label>Day of the month</label>
            <input class="input" type="number" name="day" min="1" max="28" value="${Number(rule.day) || 1}">
            <span class="hint">Up to 28, so it works in every month.</span></div>
          <div class="field" data-when="income"><label>Source</label>${UI.picker({ name: 'source', value: rule.source, kind: 'source' })}</div>
          <div class="field" data-when="spending"><label>Category</label>${UI.picker({ name: 'category', value: rule.category, kind: 'category' })}</div>
          <div class="field"><label>Account</label>${UI.picker({ name: 'account', value: rule.account, kind: 'account' })}</div>
          <div class="field" data-when="spending"><label>Paid to</label><input class="input" name="paidTo" value="${U.esc(rule.paidTo || '')}" placeholder="Landlord, school…"></div>
          <div class="field"><label>Note (optional)</label><input class="input" name="notes" value="${U.esc(rule.notes || '')}" placeholder="Shown on the entry"></div>
        </div>
        <p class="form-error" id="recurringError" hidden></p>
      </form>`,
      footer: `<button class="btn ghost" data-action="close-modal">Cancel</button>
        <button class="btn primary" data-action="save-recurring">${existing ? 'Save changes' : 'Add rule'}</button>`,
      onMount(modal) {
        const kind = modal.querySelector('[name="kind"]');
        const syncFields = () => {
          const mode = kind.value;
          modal.querySelectorAll('[data-when]').forEach((el) => { el.hidden = el.dataset.when !== mode; });
        };
        kind.addEventListener('change', syncFields);
        syncFields();
        UI.bindPickers(modal);
        modal.querySelector('[data-action="save-recurring"]').addEventListener('click', () => {
          const data = Object.fromEntries(new FormData(modal.querySelector('#recurringForm')).entries());
          const err = modal.querySelector('#recurringError');
          const show = (msg) => { err.textContent = msg; err.hidden = !msg; };
          show('');
          if (!data.name || !data.name.trim()) { show('Give it a name so you recognise it.'); return; }
          const amount = Number(data.amount) || 0;
          if (amount <= 0) { show('The amount must be more than zero.'); return; }
          const patch = {
            name: data.name.trim(),
            kind: data.kind === 'income' ? 'income' : 'spending',
            amount,
            day: Math.max(1, Math.min(28, Number(data.day) || 1)),
            source: (data.source || '').trim(),
            category: (data.category || '').trim(),
            account: (data.account || '').trim(),
            paidTo: (data.paidTo || '').trim(),
            notes: (data.notes || '').trim(),
          };
          if (existing) M.Recurring.update(existing.id, patch);
          else M.Recurring.add(patch);
          UI.closeModal();
          UI.refresh();
          UI.toast(existing ? 'Recurring entry updated' : 'Recurring entry added');
        });
      },
    });
  }

  /**
   * Binds biometric fingerprint unlock UI
   * @returns {Promise<void>}
   */
  async function bindBiometric() {
    if (!M.Biometric) return;
    const row = document.getElementById('bioRow');
    const note = document.getElementById('bioNote');
    const switchEl = document.getElementById('bioSwitch');
    if (!row || !note || !switchEl) return;
    const state = await M.Biometric.availability();
    const on = M.Biometric.isEnabled();
    const paint = (enabled) => {
      row.hidden = false;
      switchEl.classList.toggle('on', enabled);
      switchEl.setAttribute('aria-checked', String(enabled));
    };
    if (state === 'available') {
      paint(on);
      note.textContent = M.I18n.say('Only this device holds the sealed secret, and only a fingerprint opens it. Cloud sync still needs your password.');
      switchEl.addEventListener('click', async () => {
        if (switchEl.classList.contains('on')) {
          M.Biometric.disable();
          paint(false);
          UI.toast('Fingerprint unlock off');
          return;
        }
        switchEl.disabled = true;
        try {
          await M.Biometric.enable();
          paint(true);
          UI.toast('Fingerprint unlock on');
        } catch (error) {
          UI.toast(M.I18n.say(error && error.message ? error.message : 'That fingerprint was not saved'), 'error');
        } finally {
          switchEl.disabled = false;
        }
      });
    } else if (state === 'not-enrolled') {
      row.hidden = true;
      note.textContent = M.I18n.say('No fingerprint is set up in this device\'s settings yet — add one and it appears here.');
    } else {
      row.hidden = true;
      note.textContent = M.I18n.say('This device has no fingerprint reader Moneta can use.');
    }
  }

  /**
   * Binds notification settings UI
   */
  function bindNotifications() {
    if (!M.Notify) return;
    const on = M.Notify.settings();
    /* Exact-alarm status line (Android only; harmless elsewhere). */
    const exactNote = document.getElementById('exactAlarmNote');
    const alarmsPlugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.MonetaAlarms;
    if (exactNote && alarmsPlugin && alarmsPlugin.canScheduleExact) {
      alarmsPlugin.canScheduleExact()
        .then((r) => { exactNote.textContent = r && r.allowed ? 'On — payment alarms fire at the scheduled minute' : 'Off — Android may deliver payment reminders a little late'; })
        .catch(() => {});
    }
    const paint = (el, state) => {
      el.classList.toggle('on', !!state);
      el.setAttribute('aria-checked', String(!!state));
    };

    document.querySelectorAll('[data-notify-toggle]').forEach((el) => {
      el.addEventListener('click', async () => {
        const key = el.getAttribute('data-notify-toggle');
        const next = !M.Notify.settings()[key];
        if (key === 'enabled') {
          if (next) {
            const result = await M.Notify.enable();
            if (result.permission === 'denied') {
              UI.toast('Your browser is blocking system notifications — in-app alerts still work', 'error');
            } else if (result.permission === 'unsupported') {
              UI.toast('System notifications are not available here — in-app alerts still work', 'info');
            }
            M.Notify.start();
          } else {
            M.Notify.disable();
            UI.toast('Notifications off');
          }
        } else {
          M.Notify.saveSettings({ [key]: next });
        }
        paint(el, next);
        if (key === 'sound' && next) M.Notify.preview('info');
      });
    });

    document.querySelectorAll('[data-notify-rule]').forEach((el) => {
      el.addEventListener('click', () => {
        const key = el.getAttribute('data-notify-rule');
        const rules = Object.assign({}, on.rules);
        rules[key] = !rules[key];
        M.Notify.saveSettings({ rules });
        paint(el, rules[key]);
        UI.refresh();
      });
    });

    document.querySelectorAll('[data-notify-sound]').forEach((el) => {
      el.addEventListener('click', () => {
        const style = el.getAttribute('data-notify-sound');
        M.Notify.saveSettings({ soundStyle: style });
        document.querySelectorAll('[data-notify-sound]').forEach((other) => other.classList.remove('on'));
        el.classList.add('on');
        M.Notify.preview('info');
      });
    });

    const num = (id, key, min, max) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('change', () => {
        const v = Math.max(min, Math.min(max, Number(el.value) || min));
        el.value = String(v);
        M.Notify.saveSettings({ [key]: v });
        if (key === 'leadDays') M.Notify.scheduleNativeSoon(500);
      });
    };
    num('notifyLead', 'leadDays', 0, 30);

    const time = (id, key) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('change', () => {
        M.Notify.saveSettings({ [key]: el.value });
        M.Notify.scheduleNativeSoon(500);
      });
    };
    time('notifyDailyAfter', 'dailyAfter');
    time('notifyInsightAt', 'insightAt');
    M.Notify.scheduleNativeSoon(500);
    time('notifyQuietFrom', 'quietFrom');
    time('notifyQuietTo', 'quietTo');

    const volume = document.getElementById('notifyVolume');
    if (volume) {
      volume.addEventListener('change', () => {
        M.Notify.saveSettings({ volume: Number(volume.value) });
        M.Notify.preview('info');
      });
    }
  }

  /**
   * Creates chip list for settings lists
   * @param {string[]} items - List items
   * @param {string} kind - List kind ('incomeSources', 'accounts', 'groups', 'funds')
   * @returns {string} Chip list HTML
   */
  function chipList(items, kind) {
    if (!items.length) return '<span class="muted small">Nothing yet — add one below.</span>';
    const removeAction = { incomeSources: 'remove-source', accounts: 'remove-account', groups: 'remove-group', funds: 'remove-fund' }[kind];
    const renameAction = { incomeSources: 'rename-source', accounts: 'rename-account', groups: 'rename-group', funds: 'rename-fund' }[kind];
    return items.map((x) => `<span class="chip"><span data-keep-language>${U.esc(x)}</span>
      <button class="chip-x" data-action="${renameAction}" data-value="${U.esc(x)}" title="Rename ${U.esc(x)}">${I('edit', 12)}</button>
      <button class="chip-x" data-action="${removeAction}" data-value="${U.esc(x)}" title="Remove ${U.esc(x)}">${I('close', 12)}</button>
    </span>`).join('');
  }

  /**
   * Settings page with all configuration sections
   * @returns {object} Page render result
   */
  M.Pages.settings = function () {
    const s = S.get();
    const cfg = s.config;
    const SYNC = M.Sync;
    const cloud = (SYNC && SYNC.config()) || {};
    const connected = !!(SYNC && SYNC.isConfigured());
    const username = (M.Auth && M.Auth.current()) || '';
    const user = (M.Auth && M.Auth.findUser(username)) || null;
    const syncState = (SYNC && SYNC.status) || {};
    const lastSync = username ? SYNC.lastSyncFor(username) : null;
    const backups = (SYNC && SYNC.backups && username) ? SYNC.backups(username) : [];
    /* When a JSON backup last left this device, so "download a copy first"
       comes with an answer to "how old is mine?". */
    let lastBackup = null;
    try { lastBackup = localStorage.getItem('moneta.backup.last.v1'); } catch (e) { lastBackup = null; }
    const backupList = backups.length ? `<div class="chip-list">${backups.map((b, i) => `
        <span class="chip">${U.esc(String(b.label || 'Backup'))} · ${U.fmtDate(String(b.at).slice(0, 10), 'short')}
          <button class="chip-x" data-action="restore-backup" data-index="${i}" title="Restore this copy">${I('refresh', 12)}</button>
        </span>`).join('')}</div>`
      : '<span class="muted small">No backups yet. One is kept every time a cloud copy replaces this one.</span>';

    const accountCard = UI.card({
      title: 'Your account', sub: 'Signed in on this device',
      body: `<div class="account-row">
          ${UI.avatar((user && user.display) || username, true)}
          <div class="account-copy">
            <strong id="accountName">${U.esc((user && user.display) || username || '—')}</strong>
            <span>${M.I18n.say('@<' + U.esc(username || 'Moneta') + '> · the same sign-in works on your other devices')}</span>
          </div>
          ${username.toLowerCase() === 'admin' ? PH.badge('Workbook data', 'teal') : ''}
        </div>
        <div class="data-actions row">
          <button class="btn ghost" data-action="rename-account">${I('user', 16)} Change username</button>
          <button class="btn ghost" data-action="change-password">${I('key', 16)} Change password</button>
          <button class="btn ghost" data-action="logout">${I('logout', 16)} Sign out</button>
          <button class="btn ghost danger" data-action="delete-account">${I('trash', 16)} Delete account</button>
        </div>
        <div class="form-grid" style="margin-top:10px">
          <div class="field"><label>Lock Moneta after</label>
            <select class="input" id="lockAfter">${[['0', 'Never'], ['1', '1 minute'], ['2', '2 minutes'], ['3', '3 minutes'], ['5', '5 minutes'], ['15', '15 minutes'], ['30', '30 minutes'], ['60', '1 hour']]
              .map(([v, l]) => `<option value="${v}"${Number((M.Lock ? M.Lock.settings() : {}).after || 0) === Number(v) ? ' selected' : ''}>${M.I18n ? M.I18n.say(l) : l}</option>`).join('')}</select>
            <span class="hint">After this long without touching Moneta, the quick unlock screen appears — password or fingerprint, no full sign-in.</span></div>
          <div class="field"><label>Then sign out after</label>
            <select class="input" id="lockGrace">${[['0', 'Immediately'], ['5', '5 minutes'], ['10', '10 minutes'], ['15', '15 minutes'], ['30', '30 minutes'], ['60', '1 hour']]
              .map(([v, l]) => `<option value="${v}"${Number((M.Lock ? M.Lock.settings() : {}).grace ?? 10) === Number(v) ? ' selected' : ''}>${M.I18n ? M.I18n.say(l) : l}</option>`).join('')}</select>
            <span class="hint">How long the unlock screen stays up for an easy return before Moneta signs you out fully and returns to the normal login screen.</span></div>
          <div class="field"><label>When the window is hidden</label>
            <label class="checkline"><input type="checkbox" id="lockOnHide"${M.Lock && M.Lock.settings().onHide ? ' checked' : ''}> Lock as soon as Moneta is minimised or switched away from</label>
            <span class="hint">The moment the window is out of sight, not after the idle window.</span></div>
        </div>
        ${(() => {
          const rs = (M.Auth && M.Auth.recoveryStatus) ? M.Auth.recoveryStatus() : { local: false, cloud: false };
          const status = rs.local
            ? (rs.cloud ? 'Set up — saved on this device and in your encrypted cloud vault. It works from any device.'
                        : 'Set up on this device only. Link it to your cloud vault so it works from any device too.')
            : 'Not set up yet. If you forget your password, this account cannot be opened — create your one-time recovery code now and store it safely.';
          return `<div class="field" style="grid-column:1/-1;margin-top:4px"><label>Recovery code</label>
            <span class="hint">${status}</span>
            <div class="data-actions row" style="margin-top:8px">
              <button class="btn ghost" type="button" data-action="recovery-setup">${I('key', 16)} ${rs.local ? 'Regenerate recovery code' : 'Create recovery code'}</button>
              ${rs.local && !rs.cloud ? `<button class="btn ghost" type="button" data-action="recovery-link">${I('cloud', 16)} Link code to cloud vault</button>` : ''}
            </div>
            <span class="hint">A one-time code shown once, to store somewhere safe. Losing it and your password means the account cannot be recovered — Moneta has no copy and cannot reset it for you.</span></div>`;
        })()}
        <p class="form-note">Your password also unlocks the encrypted cloud vault. If you forget it, the recovery code above is the only way back in — that is what keeps the cloud copy both private and recoverable.</p>`,
    });

    const bioAvailable = (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.MonetaBiometric)
      || (window.MonetaDesktop && window.MonetaDesktop.biometric);
    const bioCard = bioAvailable ? UI.card({
      title: 'Fingerprint unlock', sub: 'Open your ledger without typing the password',
      body: `<div class="notify-rule" id="bioRow" hidden>
          <div class="notify-rule-copy"><strong>Use my fingerprint</strong><small>This device asks once, and only this device</small></div>
          <button type="button" class="switch" id="bioSwitch" role="switch" aria-checked="false" aria-label="Use my fingerprint"></button>
        </div>
        <p class="form-note" id="bioNote">${M.I18n.say('Checking this device for a fingerprint reader…')}</p>`,
    }) : '';

    const diagSession = (SYNC && SYNC.currentSession) ? SYNC.currentSession() : null;
    const diagDirty = username && SYNC && SYNC.stateFor ? !!SYNC.stateFor(username).dirty : false;

    const syncCard = connected
      ? UI.card({
        title: 'Cloud sync', target: 'cloud', sub: 'Encrypted before it leaves this device',
        actions: `<button class="btn ghost sm" data-action="cloud-sync">${I('refresh', 14)} Sync now</button>
          <button class="btn ghost sm" data-action="cloud-restore">${I('download', 14)} Restore from cloud</button>
          <button class="btn ghost sm" data-action="cloud-disconnect">${I('cloudOff', 14)} Disconnect</button>`,
        body: `<div class="data-stats">
            <div><span>Vault</span><strong>Private</strong></div>
            <div><span>Status</span><strong id="syncStatus">${syncState.state || 'idle'}</strong></div>
            <div><strong>Account</strong><span>${username || '—'}</span></div>
            <div><strong>Vault ID</strong><span>${diagSession && diagSession.id ? U.esc(String(diagSession.id).slice(0, 10)) + '…' : 'Not linked'}</span></div>
            <div><strong>Last sync</strong><span>${lastSync ? U.fmtDate(String(lastSync).slice(0, 10), 'long') : 'Never'}</span></div>
            <div><strong>Hash</strong><span>${syncState.lastHash ? U.esc(syncState.lastHash.slice(0, 16)) + '…' : '—'}</span></div>
            <div><strong>Encryption</strong><span>AES-256-GCM</span></div>
            <div><strong>Pending</strong><span>${diagDirty ? 'Waiting to sync' : 'All saved'}</span></div>
          </div>
          <p class="form-note">Edits push about a second after you make them, and the vault is checked when the app opens and when you come back online. Nothing readable is stored on the server: the key is derived from your password and never leaves this device. Recurring entries are included in the sync.</p>
          ${syncState.error ? `<p class="form-note danger-text">${U.esc(syncState.error)}</p>` : ''}
          <div class="settings-sub">Device backups</div>
          ${backupList}`,
      })
      : UI.card({
        title: 'Cloud sync', target: 'cloud', sub: 'One vault for your phone and your laptop',
        actions: `<button class="btn primary sm" data-action="cloud-connect">${I('cloud', 14)} Connect vault</button>`,
        body: `<p class="form-note">Connect a Supabase vault to sync this account across your devices. The vault holds ciphertext only, encrypted with a key derived from your password.</p>
          <div class="data-stats">
            <div><span>Vault</span><strong>Not connected</strong></div>
            <div><span>Status</span><strong>Local only</strong></div>
            <div><span>Encryption</span><strong>AES-256-GCM</strong></div>
            <div><span>Accounts</span><strong>Keep working offline</strong></div>
          </div>`,
      });

    const categoryRows = cfg.categories.map((c) => `<tr>
      <td><div class="cell-main">${U.esc(c.name)}</div><div class="cell-sub">${c.asset ? 'Counts as an asset' : 'Spending only'}${c.rollover ? ' · wraps to next month' : ''}</div></td>
      <td>${PH.badge(c.group, 'gray')}</td>
      <td class="num">${c.budget ? money(c.budget) : '—'}</td>
      <td>${c.rollover ? 'Wraps rollover' : '<span class="muted">—</span>'}</td>
      <td>${c.asset ? PH.badge('Asset', 'teal') : '<span class="muted">—</span>'}</td>
      <td><div class="row-actions">
        <button class="icon-btn sm" data-action="edit-category" data-name="${U.esc(c.name)}" title="Edit">${I('edit', 15)}</button>
        <button class="icon-btn sm danger" data-action="delete-category" data-name="${U.esc(c.name)}" title="Delete">${I('trash', 15)}</button>
      </div></td>
    </tr>`).join('');

    const activeTheme = M.Theme.current();
    const themeCards = M.Theme.LIST.map((t) => `<button type="button" class="theme-card${t.id === activeTheme ? ' on' : ''}" data-action="set-theme" data-theme="${t.id}" aria-pressed="${t.id === activeTheme}">
      <span class="theme-swatch">${t.swatch.map((c) => `<span style="background:${c}"></span>`).join('')}</span>
      <strong>${U.esc(t.name)}</strong>
      <small>${U.esc(t.note)}</small>
    </button>`).join('');

    const nc = (M.Notify && M.Notify.settings()) || {};
    const ruleRow = (key, title, note) => `<div class="notify-rule">
      <div class="notify-rule-copy"><strong>${title}</strong><small>${note}</small></div>
      <button type="button" class="switch${nc.rules[key] ? ' on' : ''}" data-notify-rule="${key}" role="switch" aria-checked="${!!nc.rules[key]}" aria-label="${title}"></button>
    </div>`;

    const baseCur = M.Rates.base();
    const showCur = M.Rates.display();
    const converting = showCur !== baseCur;
    const pairRate = M.Rates.rate(baseCur, showCur);
    const src = M.Rates.source();
    const rateSourceLabel = src.kind === 'live'
      ? `Live rates · ${U.fmtDate(src.asOf.slice(0, 10), 'short')}`
      : `Bundled table · ${U.fmtDate(M.Rates.AS_OF, 'short')}`;
    const rateNoteText = src.kind === 'live'
      ? `Live rates, last updated ${U.fmtDate(src.asOf.slice(0, 10), 'medium')}. The app is offline-first, so if the network is unavailable it falls back to its bundled table and says so. A rate you type below overrides everything.`
      : `Offline: using the bundled table from ${U.fmtDate(M.Rates.AS_OF, 'medium')}. Tap <strong>Update from live rates</strong> when you have a connection and today's numbers are used instead. A rate you type below always wins.`;

    const moneyCard = UI.card({
      title: 'Currency & conversion', sub: 'The country you picked sets the currency. The calculator turns the ledger into it.',
      body: `<form id="moneyForm" class="settings-form">
        <div class="form-grid">
          <div class="field"><label>Ledger currency</label>
            <input class="input" value="${baseCur}" disabled>
            <span class="hint">What your entries are stored in. Set by the country above, and never changed retroactively — a typed KES 5,000 stays KES 5,000.</span></div>
          <div class="field"><label>Reading in</label>
            <input class="input" value="${showCur}${converting ? ' · converting' : ''}" disabled>
            <span class="hint">${converting
              ? `Every figure is being converted from ${baseCur} at 1 ${baseCur} ≈ ${pairRate ? pairRate.toFixed(4) : '?'} ${showCur}.`
              : `Same as the ledger, so nothing is being converted. Change the country above and this converts.`}</span></div>
        </div>
        <div class="currency-summary${converting ? ' on' : ''}" id="currencySummary">
          ${converting
            ? `${U.fmtMoney(1)} reads as <strong>${U.fmtMoney(1, { currency: showCur })}</strong> — worth in ${showCur}. Change the rate below if yours differs.`
            : `No conversion right now. Pick a country that spends another currency and the calculator does the rest — nothing you typed changes.`}
        </div>
        <div class="form-actions">${converting ? `<button class="btn ghost" type="button" data-action="reset-currency">Show in the ledger currency</button>` : ''}
        </div>
      </form>`,
    });

    const calcRow = (code) => {
      const known = M.Rates.known(code);
      const r = known ? M.Rates.rate(baseCur, code) : null;
      return { code, known, r };
    };
    const popular = ['USD', 'EUR', 'GBP', 'KES', 'TZS', 'UGX', 'NGN', 'ZAR', 'INR', 'CNY', 'JPY', 'AED']
      .filter((c) => M.Rates.known(c) && c !== baseCur);
    const rateCard = UI.card({
      title: 'Currency calculator', sub: 'Convert any amount between the ledger currency and the ones you care about',
      actions: `<span class="card-pill" id="rateSource">${I('refresh', 14)} ${rateSourceLabel}</span>`,
      body: `<form id="calcForm" class="calc-form">
          <div class="calc-row">
            <div class="field"><label>Amount</label>
              <input class="input" type="number" id="calcAmount" step="any" value="1000"></div>
            <div class="field"><label>From</label>
              <select class="input" id="calcFrom">${M.Currency.options(baseCur)}</select></div>
            <div class="field"><label>To</label>
              <select class="input" id="calcTo">${M.Currency.options(showCur)}</select></div>
            <div class="field calc-out"><label>Equals</label>
              <output class="calc-result" id="calcResult">—</output></div>
          </div>
        </form>
        <p class="form-note" id="calcNote"></p>
        <p class="form-note" id="rateNote">${rateNoteText}</p>
        <div class="rate-grid">
          ${popular.map((c) => calcRow(c)).map((row) => `
            <div class="rate-item">
              <span class="rate-code">${row.code}</span>
              <input class="input rate-input" type="number" step="any" min="0" id="rate-${row.code}"
                value="${row.r ? Number(row.r.toFixed(6)) : ''}" data-rate="${row.code}"
                aria-label="${row.code} per ${baseCur}" placeholder="—">
              <span class="rate-hint">${M.I18n.say(`per 1 <${baseCur}>`)}</span>
            </div>`).join('')}
        </div>
        <div class="form-actions"><button class="btn primary" type="button" data-action="rate-refresh">${I('refresh', 15)} Update from live rates</button>
          <button class="btn ghost" type="button" data-action="rate-save">${I('check', 15)} Save my rates</button>
          <button class="btn ghost" type="button" data-action="rate-reset">Use the bundled table</button></div>`,
    });

    const notifyCard = UI.card({
      title: 'Alerts', sub: 'Warnings for due payments, budgets and daily nudges — with a sound that works on every device',
      actions: `<button class="btn ghost sm" data-action="notify-test">${I('sparkles', 14)} Test</button>`,
      body: `
        <div class="notify-rule">
          <div class="notify-rule-copy"><strong>All notifications</strong><small>Turn everything off and Moneta goes quiet</small></div>
          <button type="button" class="switch${nc.enabled ? ' on' : ''}" data-notify-toggle="enabled" role="switch" aria-checked="${!!nc.enabled}" aria-label="All notifications"></button>
        </div>
        <div class="notify-rule">
          <div class="notify-rule-copy"><strong>Exact payment alarms</strong><small id="exactAlarmNote">On-time device alarms for payroll, loans and recurring payments</small></div>
          <button type="button" class="btn ghost sm" data-action="exact-alarm-request">Set up</button>
        </div>
        <div class="form-grid" style="margin-top:10px">
          <div class="field"><label>Warn me this many days before a due date</label>
            <input class="input" type="number" id="notifyLead" min="0" max="30" value="${Number(nc.leadDays)}"></div>
          <div class="field"><label>Remind me about an empty day after</label>
            <input class="input" type="time" id="notifyDailyAfter" value="${U.esc(nc.dailyAfter)}"></div>
          <div class="field"><label>Daily money insight at</label>
            <input class="input" type="time" id="notifyInsightAt" value="${U.esc(nc.insightAt || '08:00')}"></div>
          <div class="field"><label>Quiet hours from</label><input class="input" type="time" id="notifyQuietFrom" value="${U.esc(nc.quietFrom)}"></div>
          <div class="field"><label>Quiet hours to</label><input class="input" type="time" id="notifyQuietTo" value="${U.esc(nc.quietTo)}"></div>
        </div>

        <p class="form-note" style="margin-top:12px">Alert sound</p>
        <div class="notify-rule">
          <div class="notify-rule-copy"><strong>Play a sound</strong><small>Synthesised in the app, so nothing extra to download</small></div>
          <button type="button" class="switch${nc.sound ? ' on' : ''}" data-notify-toggle="sound" role="switch" aria-checked="${!!nc.sound}" aria-label="Play a sound"></button>
        </div>
        <div class="sound-pills" style="margin:8px 0 4px">
          ${((M.Notify && M.Notify.STYLES) || ['chime']).map((style) => `<button type="button" class="sound-pill${nc.soundStyle === style ? ' on' : ''}" data-notify-sound="${style}">${U.esc(style)}</button>`).join('')}
        </div>
        <div class="notify-rule">
          <div class="notify-rule-copy"><strong>Volume</strong><small>Kept modest so it never startles</small></div>
          <input type="range" id="notifyVolume" min="0" max="1" step="0.05" value="${Number(nc.volume)}" style="flex:0 0 130px">
        </div>
        <div class="notify-rule">
          <div class="notify-rule-copy"><strong>Vibrate on urgent alerts</strong><small>Your phone, when it has a motor</small></div>
          <button type="button" class="switch${nc.vibrate ? ' on' : ''}" data-notify-toggle="vibrate" role="switch" aria-checked="${!!nc.vibrate}" aria-label="Vibrate on urgent alerts"></button>
        </div>
        <div class="notify-rule">
          <div class="notify-rule-copy"><strong>Also show as a system notification</strong><small>Appears outside the app — useful when Moneta is in the background</small></div>
          <button type="button" class="switch${nc.os ? ' on' : ''}" data-notify-toggle="os" role="switch" aria-checked="${!!nc.os}" aria-label="Also show as a system notification"></button>
        </div>
        <div class="notify-rule">
          <div class="notify-rule-copy"><strong>Only interrupt for urgent things</strong><small>Warnings and urgent alerts pop up; everything else waits quietly in the bell</small></div>
          <button type="button" class="switch${nc.criticalOnly ? ' on' : ''}" data-notify-toggle="criticalOnly" role="switch" aria-checked="${!!nc.criticalOnly}" aria-label="Only interrupt for urgent things"></button>
        </div>
        <div class="notify-rule">
          <div class="notify-rule-copy"><strong>Summarise batches</strong><small>When several alerts arrive at once, say how many more were filed</small></div>
          <button type="button" class="switch${nc.digest ? ' on' : ''}" data-notify-toggle="digest" role="switch" aria-checked="${!!nc.digest}" aria-label="Summarise batches"></button>
        </div>

        <p class="form-note" style="margin-top:12px">What notifies you</p>
        ${ruleRow('overdue', 'Overdue loans', 'Someone is late paying you back, or you are late paying')}
        ${ruleRow('dueToday', 'Due today', 'A repayment falls on today')}
        ${ruleRow('dueSoon', 'Approaching due dates', `A repayment is within your ${Number(nc.leadDays)}-day window`)}
        ${ruleRow('recurring', 'Recurring reminders', 'Rent, salary or a subscription is approaching')}
        ${ruleRow('budget', 'Category over budget', 'Monthly spending passes a category limit')}
        ${ruleRow('essentials', 'Essentials not covered', "This month's income falls short of your essentials")}
        ${ruleRow('milestone', 'Savings milestones', 'Each 25% step toward your goal')}
        ${ruleRow('daily', 'Daily nudge', 'A reminder when nothing has been logged today')}
        ${ruleRow('insight', 'Daily money insight', 'A short read on net worth and the month, once a day')}
        ${ruleRow('sync', 'Sync problems', 'When the vault needs your password again')}
        ${ruleRow('backup', 'Backup reminder', 'When your last JSON backup is a month old')}
        <p class="form-note">Each alert is remembered, so a late loan tells you once — not every time you open the app. Past alerts stay in the bell menu.</p>`,
    });

    const html = `
      ${UI.pageHead({
        eyebrow: 'WORKSPACE', title: 'Settings',
        subtitle: 'Tune the tracker to your life. Every change flows through the whole app.',
        actions: `<button class="btn ghost" data-action="shortcuts-help">${I('info', 16)} Shortcuts</button>
          <button class="btn ghost" data-action="export-json">${I('download', 16)} Backup</button>
          <button class="btn primary" data-action="open-import">${I('upload', 16)} Import spreadsheet</button>`,
      })}

      <div class="settings-sections">
        ${UI.section({
          open: true, icon: 'user', title: 'Your account',
          sub: 'Who you are on this device and how the vault is reached',
          body: `<div class="settings-grid-2">${accountCard}${syncCard}</div>
            ${bioCard}`,
        })}

        ${UI.section({
          icon: 'settings', title: 'Your details',
          sub: 'Name, currency, essentials and the savings goal',
          body: UI.card({
            title: 'Your details', sub: 'Used on the dashboard and in the currency label',
            body: `<form id="settingsForm" class="settings-form">
              <div class="form-grid">
                <div class="field"><label>Your name (optional)</label><input class="input" name="name" value="${U.esc(cfg.name || (M.Auth && M.Auth.accountDisplayName ? M.Auth.accountDisplayName() : ''))}" placeholder="e.g. Alex"></div>
                <div class="field"><label>Country</label>
                <div class="country-pick">
                  <select class="input" name="country" id="countrySelect">${M.Countries.options(cfg.country || M.Countries.guess() || '')}</select>
                  <span class="country-symbol" id="countrySymbol">${U.esc(M.Currency.symbol(cfg.currency))}</span>
                </div>
                <span class="country-hint" id="countryHint">Sets the currency, its symbol and its decimals. ${M.Countries.guess() ? 'Detected from your device.' : 'Pick from the list.'}</span></div>
                <div class="field"><label>Currency</label>
                <div class="currency-field">${M.Currency.picker(cfg.currency)}</div>
                <span class="hint">Pick from the list or type any code. Every figure in the app uses it. Change the country above to set it automatically.</span></div>
                <div class="field"><label>Tracking started on</label><input class="input" type="date" name="trackingStart" value="${U.esc(cfg.trackingStart || '')}"></div>
                <div class="field"><label>Grace days for late borrowers</label><input class="input" type="number" name="graceDays" min="0" max="60" value="${Number(cfg.graceDays) || 3}"></div>
                <div class="field" data-target="essentials"><label>Monthly essentials</label><input class="input" type="number" name="essentials" id="essentialsInput" min="0" step="100" value="${Number(cfg.essentials) || ''}" placeholder="Rent, food, fees…"><span class="hint">Used to check whether this month's income already covers them.</span></div>
                <div class="field" data-target="goal"><label>Savings goal — what for?</label><input class="input" name="goalPurpose" value="${U.esc(cfg.goalPurpose || '')}" placeholder="e.g. Rent deposit, new motorbike"></div>
                <div class="field"><label>Goal amount</label><input class="input" type="number" name="goal" id="goalInput" min="0" step="1000" value="${Number(cfg.goal) || ''}" placeholder="e.g. 400000"><span class="hint">Counts money you have actually kept — income minus spending. Assets and loans count towards net worth, not this goal.</span></div>
                <div class="field"><label>Goal starts</label><input class="input" type="date" name="goalStart" value="${U.esc(cfg.goalStart || '')}"></div>
                <div class="field"><label>Goal target date</label><input class="input" type="date" name="goalEnd" value="${U.esc(cfg.goalEnd || '')}"><span class="hint">The date you want it done by. Moneta works out the monthly amount needed.</span></div>
              </div>
              <div class="form-actions"><button class="btn primary" type="submit">${I('check', 16)} Save changes</button></div>
            </form>`,
          }),
        })}

        ${UI.section({
        open: false, icon: 'sparkles', title: 'Walkthrough',
        sub: 'The six-card tour of where everything lives',
        body: UI.card({
          title: 'Walkthrough', sub: 'For you, or anyone you hand the app to',
          actions: `<button class="btn ghost sm" data-action="walkthrough-open">${I('sparkles', 14)} Start the tour</button>`,
          body: `<p class="form-note">Six cards that point at the real pages: Today, Money flow, entries, savings, and how to find anything. It runs once after setup and can be reopened here whenever you like.</p>`,
        }),
      })}

        ${UI.section({
          icon: 'user', title: 'Language',
          sub: 'Separate from country — pick whichever language you read',
          body: UI.card({
            title: 'Language', sub: 'Your entries are never translated. Only the menus, buttons and page titles are.',
            body: `<div class="form-grid">
                <div class="field"><label>Speak to me in</label>
                  <select class="input" name="language" id="languageSelect">${M.I18n.options(cfg.language || M.I18n.get())}</select>
                  <span class="hint">The percentage is how much of the menu this language covers today. The rest reads in English rather than in a guess.</span></div>
              </div>
              <div class="lang-preview" id="langPreview">
                ${M.I18n.t('nav.today')} · ${M.I18n.t('nav.flow')} · ${M.I18n.t('nav.in')} · ${M.I18n.t('nav.out')} · ${M.I18n.t('nav.savings')}
              </div>`,
          }),
        })}

        ${UI.section({
          icon: 'banknote',
            title: 'Money & currency',
            sub: 'What the ledger is written in, what you want to read it in, and the rate between them',
            body: `<div class="settings-grid-2">${moneyCard}${rateCard}</div>`,
        })}

        ${UI.section({
          icon: 'database', title: 'Reminders & alerts',
          sub: 'Due payments, budgets, the daily insight and the sound',
          body: notifyCard,
        })}

        ${UI.section({
          icon: 'sparkles', title: 'Appearance',
          sub: 'Pick the palette that suits you — it changes instantly',
          body: UI.card({
            title: 'Appearance', sub: 'Remembered on this device',
            body: `<div class="theme-grid">${themeCards}</div>`,
          }),
        })}

        ${UI.section({
          icon: 'layers', title: 'Your lists',
          sub: 'Sources, accounts, categories and groups — every dropdown draws from these',
          body: `<div class="grid-2">
              ${UI.card({
                title: 'Income sources', sub: 'Used in the income form and source breakdown',
                body: `<div class="chip-list">${chipList(cfg.incomeSources, 'incomeSources')}</div>
                  <form class="inline-form" id="sourceForm"><input class="input" id="newSource" placeholder="Add an income source"><button class="btn ghost sm" type="submit">${I('plus', 14)} Add</button></form>`,
              })}
              ${UI.card({
                title: 'Accounts & wallets', sub: 'M-Pesa, bank accounts, cash — wherever money sits',
                body: `<div class="chip-list">${chipList(cfg.accounts, 'remove-account')}</div>
                  <form class="inline-form" id="accountForm"><input class="input" id="newAccount" placeholder="Add an account"><button class="btn ghost sm" type="submit">${I('plus', 14)} Add</button></form>`,
              })}
            </div>
            <div class="grid-2">
              ${UI.card({
                title: 'Group funds', sub: 'A loan can be funded from one of these instead of your own money',
                body: `<div class="chip-list">${chipList(cfg.funds || [], 'funds')}</div>
                  <form class="inline-form" id="fundForm"><input class="input" id="newFund" placeholder="Add a fund, e.g. Kachieng"><button class="btn ghost sm" type="submit">${I('plus', 14)} Add</button></form>
                  ${(cfg.funds || []).length ? `<div class="fund-shares">
                    ${(cfg.funds || []).map((f) => `
                      <label class="fund-share-row">
                        <span data-keep-language>${U.esc(f)}</span>
                        <input class="input fund-share-input" type="number" min="0" max="100" step="1"
                          value="${Number((cfg.fundShares || {})[f]) || 0}" data-fund="${U.esc(f)}" aria-label="Your share of ${U.esc(f)} interest">
                        <em>% mine</em>
                      </label>`).join('')}
                    </div>
                    <p class="form-note">Your share of the interest a fund's loans earn. The rest is owed back to the fund.</p>` : ''}`,
              })}
            </div>
            ${UI.card({
              title: 'Spending categories', sub: 'Each category belongs to one group and can count as an asset',
              actions: `<button class="btn ghost sm" data-action="add-category">${I('plus', 14)} Add category</button>`,
              body: `<div class="table-wrap"><table class="data-table">
                <thead><tr><th>Category</th><th>Group</th><th class="num">Monthly budget</th><th>Asset?</th><th></th></tr></thead>
                <tbody>${categoryRows || PH.tableEmpty(5, 'No categories yet', 'Add one to start classifying spending.')}</tbody>
              </table></div>`,
            })}
            ${UI.card({
              title: 'Spending groups', sub: 'The buckets used by the monthly, dashboard and people views',
              body: `<div class="chip-list">${chipList(cfg.groups, 'remove-group')}</div>
                <form class="inline-form" id="groupForm"><input class="input" id="newGroup" placeholder="Add a spending group"><button class="btn ghost sm" type="submit">${I('plus', 14)} Add</button></form>
                <p class="form-note">A group can only be removed when no category belongs to it.</p>`,
            })}`,
        })}

        ${UI.section({
          icon: 'calendarDays', title: 'Recurring entries', key: 'recurring',
          open: !!(((UI.state && UI.state.query) || {}).section === 'recurring'),
          sub: 'Rent, salary, fees — added for you each month',
          body: recurringCard(),
        })}

        ${UI.section({
          icon: 'refresh', title: 'Updates',
          sub: 'Check for a newer version without leaving the app',
          body: UI.card({
            title: 'Check for updates',
            sub: 'Moneta looks on launch and every six hours. Check now if you like.',
            body: `<div class="update-status" id="updateStatus">
                <div class="data-stats">
                  <div><span>This version</span><strong id="updateCurrent">${U.esc(M.AppUpdater && M.AppUpdater.installed ? '' : '')}…</strong></div>
                  <div><span>Published</span><strong id="updateLatest">reading the feed…</strong></div>
                  <div><span>Phone updates</span><strong id="updateApk">—</strong></div>
                </div>
                <div class="data-actions">
                  <button class="btn primary" data-action="check-updates">${I('refresh', 16)} Check now</button>
                  <button class="btn ghost" data-action="update-history">${I('fileText', 16)} What changed</button>
                </div>
                <p class="form-note" id="updateNote">On a phone, an update arrives as a notification: tap it and Android installs the new build. Your ledger is never touched.</p>
              </div>`,
          }),
        })}

        ${UI.section({
          icon: 'info', title: 'About Moneta',
          sub: 'Version, release notes, privacy and terms',
          body: UI.card({
            title: 'About Moneta',
            sub: 'Kept on the website so this page stays uncluttered — one tap away, always current',
            body: `<div class="data-stats">
                <div><span>Version</span><strong id="aboutVersion">…</strong></div>
                <div><span>Platforms</span><strong>Web · Windows · Linux · macOS · Android · iOS</strong></div>
                <div><span>Your data</span><strong>On your device · encrypted sync optional</strong></div>
              </div>
              <div class="data-actions">
                <a class="btn ghost" href="https://stackpillar.github.io/moneta/releases.html" target="_blank" rel="noopener">Release notes</a>
                <a class="btn ghost" href="https://stackpillar.github.io/moneta/privacy.html" target="_blank" rel="noopener">Privacy policy</a>
                <a class="btn ghost" href="https://stackpillar.github.io/moneta/terms.html" target="_blank" rel="noopener">Terms of use</a>
                <a class="btn ghost" href="https://stackpillar.github.io/moneta/download.html" target="_blank" rel="noopener">Download page</a>
              </div>
              <p class="form-note">Links open in your browser and always show the current published versions. The newest release notes also live under Settings → Updates → “What changed”.</p>`,
          }),
        })}

        ${UI.section({
          icon: 'sparkles', title: 'Aura & referrals',
          sub: 'Moneta Aura Points — earned for trustworthy habits, spent on nothing but pride',
          body: UI.card({
            title: 'Your Aura',
            sub: 'Points for backups, reports and invites. Tiers: Spark · Glow · Radiant · Luminous · Halo · AUREA — the Definitive Aura',
            body: (() => {
              const av = M.Aura ? M.Aura.view(s) : { points: 0, tier: 'Spark', tierIndex: 0, nextTier: null, toNext: 0, progress: 0, link: '', referredBy: '', events: [] };
              return `<div class="data-stats">
                <div><span>Aura points</span><strong>${av.points}</strong></div>
                <div><span>Current tier</span><strong>${U.esc(av.tier)}</strong></div>
                <div><span>Next tier</span><strong>${av.nextTier ? `${U.esc(av.nextTier)} · ${av.toNext} pts to go` : 'AUREA — the Definitive Aura'}</strong></div>
              </div>
              ${UI.progress(av.progress)}
              <p class="form-note" style="margin-top:12px">Earn points by downloading a backup (+25) or a PDF report (+15), sharing your invite link below (+5 a day), and joining via a friend&rsquo;s invite (+50). Points sync with your encrypted vault.</p>
              <div class="field" style="margin-top:10px"><label>Your invite link</label>
                <div class="input-suffix"><input class="input" id="auraLink" readonly value="${U.esc(av.link)}">
                <button class="btn ghost sm" data-action="aura-copy" type="button">Copy link</button></div>
              </div>
              ${av.referredBy ? `<p class="form-note">You joined via invite code <strong>${U.esc(av.referredBy)}</strong> — welcome points already credited.</p>` : ''}
              ${av.events.length ? `<div class="settings-sub" style="margin-top:14px">Recent Aura</div>${av.events.map((ev) => `<div class="pace-row"><span>${U.esc(ev.label)} <span class="muted">· ${U.fmtDate(ev.date, 'short')}</span></span><span class="amount-pos">+${ev.points}</span></div>`).join('')}` : ''}`;
            })(),
          }),
        })}

        ${UI.section({
          icon: 'shield', title: 'Data & backup', key: 'data',
          open: !!(((UI.state && UI.state.query) || {}).section === 'data'),
          sub: 'Saved on this device, mirrored to your encrypted vault',
          body: UI.card({
            title: 'Data & backup', sub: 'Download a copy before clearing browser data',
            body: `<div class="data-stats">
              <div><span><a href="#/income" title="Open the income ledger">Income entries</a></span><strong>${s.income.length}</strong></div>
              <div><span><a href="#/spending" title="Open the spending ledger">Spending entries</a></span><strong>${s.spending.length}</strong></div>
              <div><span><a href="#/loans" title="Open loans">Loans</a></span><strong>${s.loans.length}</strong></div>
              <div><span><a href="#/assets" title="Open assets">Assets</a></span><strong>${(s.assets || []).length}</strong></div>
              <div><span>Last manual backup</span><strong>${lastBackup ? U.fmtDate(String(lastBackup).slice(0, 10), 'long') : 'Never'}</strong></div>
            </div>
            <div class="data-actions">
              <button class="btn ghost" data-action="data-health">${I('shield', 16)} Check my data</button>
              <button class="btn ghost" data-action="export-json">${I('download', 16)} Download JSON backup</button>
              <button class="btn ghost" data-action="export-workbook">${I('layers', 16)} Export as an Excel workbook</button>
              <button class="btn ghost" data-action="import-json-trigger">${I('upload', 16)} Restore from backup</button>
              <button class="btn ghost" data-action="reset-data">${I('refresh', 16)} Reset to Excel data</button>
              <button class="btn ghost danger" data-action="clear-data">${I('trash', 16)} Clear all entries</button>
            </div>
            <input type="file" id="importFile" accept=".json,application/json" hidden>
            <p class="form-note">A JSON backup contains your settings, income, spending, loans, savings and plan. Importing it replaces the current data. Every count above opens its ledger.</p>`,
          }) +
          `<div class="callout">
            <span class="callout-icon">${I('shield', 18)}</span>
            <div><strong>Your data is yours.</strong><p>Moneta runs entirely on your device, encrypts anything it sends to the cloud, and saves to local storage on this PC. Download a JSON backup before clearing browser data or moving to another computer.</p></div>
          </div>`,
        })}
      </div>`;

    return {
      html,
      after() {
        bindNotifications();
        bindBiometric();

        /* Deep-link focus: ?focus=goal|essentials|biometric lands on the
           field (opening its section first); ?section=<key> is honoured by
           the section builders above. */
        const focusKey = ((UI.state.query || {}).focus || '').toLowerCase();
        if (focusKey) {
          const aliases = { goal: 'goal', essentials: 'essentials', biometric: 'bioSwitch' };
          const target = document.querySelector(`[data-target="${focusKey}"]`) || (aliases[focusKey] ? document.getElementById(aliases[focusKey]) : null);
          if (target) {
            let sec = target.closest('.set-section');
            if (sec && !sec.classList.contains('open')) {
              const head = sec.querySelector('.set-head');
              if (head) head.click();
            }
            setTimeout(() => {
              try { target.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { target.scrollIntoView(); }
              target.classList.add('target-flash');
              setTimeout(() => target.classList.remove('target-flash'), 4000);
            }, 120);
          }
        }

        const aboutVer = document.getElementById('aboutVersion');
        if (aboutVer && M.AppUpdater && M.AppUpdater.installed) {
          M.AppUpdater.installed()
            .then((here) => { aboutVer.textContent = here && here.version ? here.version : 'Web version'; })
            .catch(() => { aboutVer.textContent = 'Web version'; });
        }

        /* Hovering (or tabbing to) a card previews its palette without
           saving it; leaving puts the saved theme back. The preview paints
           only — the 'on' marker stays on the saved card until a click
           (the set-theme action) actually chooses. */
        if (M.Theme && M.Theme.preview && M.Theme.apply && M.Theme.current) {
          document.querySelectorAll('.theme-card[data-action="set-theme"]').forEach((card) => {
            const id = card.getAttribute('data-theme');
            const restore = () => M.Theme.apply(M.Theme.current());
            card.addEventListener('mouseenter', () => M.Theme.preview(id));
            card.addEventListener('focus', () => M.Theme.preview(id));
            card.addEventListener('mouseleave', restore);
            card.addEventListener('blur', restore);
          });
        }

        const sayLock = (s) => (M.I18n && M.I18n.say) ? M.I18n.say(s) : s;
        const lockAfter = document.getElementById('lockAfter');
        if (lockAfter && M.Lock) {
          lockAfter.addEventListener('change', () => {
            const minutes = Number(lockAfter.value) || 0;
            M.Lock.save({ after: minutes });
            UI.toast(minutes
              ? sayLock(`Moneta will lock after ${minutes} minute${minutes === 1 ? '' : 's'} of no activity`)
              : sayLock('Idle lock off'));
          });
        }
        const lockGrace = document.getElementById('lockGrace');
        if (lockGrace && M.Lock) {
          lockGrace.addEventListener('change', () => {
            const minutes = Number(lockGrace.value) || 0;
            M.Lock.save({ grace: minutes });
            UI.toast(minutes
              ? sayLock(`The unlock screen stays up for ${minutes} minute${minutes === 1 ? '' : 's'} before full sign-out`)
              : sayLock('Locked screen signs out immediately'));
          });
        }
        const lockOnHide = document.getElementById('lockOnHide');
        if (lockOnHide && M.Lock) {
          lockOnHide.addEventListener('change', () => {
            M.Lock.save({ onHide: lockOnHide.checked });
            UI.toast(lockOnHide.checked ? 'Moneta will lock when hidden' : 'No lock when hidden');
          });
        }

        const form = document.getElementById('settingsForm');
        const languageSelect = document.getElementById('languageSelect');
        if (languageSelect) {
          languageSelect.addEventListener('change', () => {
            const lang = M.I18n.pick(languageSelect.value);
            const preview = document.getElementById('langPreview');
            if (preview) {
              preview.textContent = [M.I18n.t('nav.today'), M.I18n.t('nav.flow'),
                M.I18n.t('nav.in'), M.I18n.t('nav.out'), M.I18n.t('nav.savings')].join(' · ');
            }
            UI.toast(`Language: ${M.I18n.NAMES[lang] || lang}`);
          });
        }

        const calcForm = document.getElementById('calcForm');
        if (calcForm) {
          const paint = () => {
            const amount = Number(document.getElementById('calcAmount').value);
            const from = document.getElementById('calcFrom').value;
            const to = document.getElementById('calcTo').value;
            const out = M.Rates.calculate(amount, from, to);
            const box = document.getElementById('calcResult');
            const note = document.getElementById('calcNote');
            if (!out || out.rate == null) {
              box.textContent = '—';
              if (note) note.textContent = `No rate between ${from} and ${to} is bundled. Type one in below and it will be used.`;
              return;
            }
            box.textContent = `${M.U.fmtMoney(out.result, { currency: out.to, decimals: M.U.currencyDecimals(out.to) })}`;
            if (note) {
              const c = (x) => '<' + String(x).toUpperCase() + '>';
              note.textContent = M.I18n.say(`1 ${c(out.from)} buys ${out.rate.toFixed(6)} ${c(out.to)} · 1 ${c(out.to)} buys ${out.inverse.toFixed(6)} ${c(out.from)}`);
            }
          };
          ['calcAmount', 'calcFrom', 'calcTo'].forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('input', paint);
            if (el) el.addEventListener('change', paint);
          });
          paint();
        }

        UI.action('rate-save', () => {
          const typed = {};
          document.querySelectorAll('[data-rate]').forEach((el) => {
            const value = Number(el.value);
            if (value > 0) typed[el.dataset.rate] = value;
          });
          Object.keys(typed).forEach((code) => M.Rates.setOverride(code, typed[code]));
          M.UI.refresh();
          UI.toast('Rates saved — they override the bundled table from now on');
        });
        UI.action('rate-reset', () => {
          M.Store.commit((st) => { st.config.rateOverrides = {}; });
          M.UI.refresh();
          UI.toast('Back to the bundled rates');
        });
        UI.action('rate-refresh', async () => {
          const pill = document.getElementById('rateSource');
          if (pill) pill.textContent = 'Fetching…';
          const result = await M.Rates.refresh();
          if (!result.ok) {
            UI.toast(`No live rates — ${result.reason || 'no connection'}. Using what is on the device.`, 'error');
          } else {
            UI.toast(`Rates updated — ${M.Rates.source().kind === 'live' ? 'live' : 'bundled'}`);
          }
          M.UI.refresh();
        });
        UI.action('reset-currency', () => {
          M.Store.commit((st) => {
            st.config.currency = st.config.baseCurrency || st.config.currency;
            st.config.displayCurrency = st.config.currency;
          });
          M.UI.refresh();
          UI.toast('Showing everything in the ledger currency');
        });
        const countrySelect = document.getElementById('countrySelect');
        const currencyField = form.querySelector('input[name="currency"]');
        const symbol = document.getElementById('countrySymbol');
        const hint = document.getElementById('countryHint');
        if (countrySelect && currencyField) {
          countrySelect.addEventListener('change', () => {
            const fund = M.Countries.currencyFor(countrySelect.value);
            if (!fund) return;
            currencyField.value = fund.code;
            if (symbol) symbol.textContent = fund.symbol || fund.code;
            if (hint) {
              hint.innerHTML = `<strong>${fund.country}</strong> uses <strong>${fund.code}</strong> — ${fund.name}, written with ${fund.decimals} decimal${fund.decimals === 1 ? '' : 's'}.`;
            }
          });
        }
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const d = Object.fromEntries(new FormData(form).entries());
          S.commit((st) => {
            st.config.name = (d.name || '').trim();
            st.config.country = (d.country || st.config.country || '').trim().toUpperCase();
            const picked = M.Countries.currencyFor(st.config.country);
            if (picked) st.config.currency = picked.code;
            else if (d.currency) st.config.currency = d.currency.trim().toUpperCase();
            st.config.trackingStart = d.trackingStart || '';
            st.config.graceDays = Number(d.graceDays) || 3;
            st.config.essentials = Number(d.essentials) || 0;
            st.config.goal = Number(d.goal) || 0;
            st.config.goalPurpose = String(d.goalPurpose || '').trim();
            st.config.goalStart = String(d.goalStart || '');
            st.config.goalEnd = String(d.goalEnd || '');
            st.config.language = (d.language || st.config.language || 'en');
          });
          /* The greeting name lives on the account too, so every device
             (and the sign-in screen) reads the same name. */
          if (M.Auth && M.Auth.setDisplayName) M.Auth.setDisplayName((d.name || '').trim());
          UI.refresh();
          UI.toast('Settings saved — dashboard updated');
        });

        const sourceForm = document.getElementById('sourceForm');
        sourceForm.addEventListener('submit', (e) => {
          e.preventDefault();
          const input = document.getElementById('newSource');
          const value = input.value.trim();
          if (!value) return;
          if (S.get().config.incomeSources.includes(value)) { UI.toast('That source already exists.', 'error'); return; }
          S.commit((st) => st.config.incomeSources.push(value));
          UI.refresh(); UI.toast('Income source added');
        });

        const accountForm = document.getElementById('accountForm');
        accountForm.addEventListener('submit', (e) => {
          e.preventDefault();
          const input = document.getElementById('newAccount');
          const value = input.value.trim();
          if (!value) return;
          if (S.get().config.accounts.includes(value)) { UI.toast('That account already exists.', 'error'); return; }
          S.commit((st) => st.config.accounts.push(value));
          UI.refresh(); UI.toast('Account added');
        });

        const groupForm = document.getElementById('groupForm');
        groupForm.addEventListener('submit', (e) => {
          e.preventDefault();
          const input = document.getElementById('newGroup');
          const value = input.value.trim();
          if (!value) return;
          if (S.get().config.groups.includes(value)) { UI.toast('That group already exists.', 'error'); return; }
          S.commit((st) => st.config.groups.push(value));
          UI.refresh(); UI.toast('Spending group added');
        });

        const fundForm = document.getElementById('fundForm');
        if (fundForm) fundForm.addEventListener('submit', (e) => {
          e.preventDefault();
          const input = document.getElementById('newFund');
          const value = input.value.trim();
          if (!value) return;
          if (value === 'Mine') { UI.toast('"Mine" is your own money — pick another name.', 'error'); return; }
          if ((S.get().config.funds || []).includes(value)) { UI.toast('That fund already exists.', 'error'); return; }
          S.commit((st) => {
            st.config.funds.push(value);
            st.config.fundShares[value] = 0;
          });
          UI.refresh(); UI.toast('Fund added');
        });

        document.querySelectorAll('.fund-share-input').forEach((input) => {
          const save = () => {
            const fund = input.dataset.fund;
            const raw = Number(input.value);
            const pct = isFinite(raw) ? Math.max(0, Math.min(100, Math.round(raw))) : 0;
            S.commit((st) => { st.config.fundShares[fund] = pct; });
          };
          input.addEventListener('change', save);
        });

        const importFile = document.getElementById('importFile');
        importFile.addEventListener('change', () => {
          if (importFile.files && importFile.files[0]) UI.importJSON(importFile.files[0]);
        });
      },
    };
  };

  UI.action('export-json', () => UI.exportJSON());

  UI.action('export-workbook', async () => {
    try {
      const tabs = await M.XlsxWorkbook.download(`Moneta-${U.todayISO()}.xlsx`);
      if (tabs) {
        UI.toast(`Excel workbook exported — ${tabs} sheets, with charts`);
        if (M.Aura) M.Aura.award('report', 'Excel workbook exported', 15);
      }
    } catch (error) {
      UI.toast(error.message || 'Could not build the workbook', 'error');
    }
  });
  UI.action('open-import', () => M.Import.open());
  UI.action('open-projects', () => { UI.state.projects.current = null; UI.go('projects'); });
  UI.action('projects-open', () => { UI.state.projects.current = null; UI.go('projects'); });
  UI.action('import-json-trigger', () => {
    const input = document.getElementById('importFile');
    if (input) input.click();
  });
  UI.action('reset-data', async () => {
    const ok = await UI.confirmDialog({
      title: 'Reset to the Excel data?',
      message: 'This replaces your current entries and settings with the original data extracted from your workbook.',
      confirmLabel: 'Reset everything', tone: 'danger',
    });
    if (!ok) return;
    S.reset(); UI.refresh(); UI.toast('Reset to the Excel data');
  });
  UI.action('clear-data', async () => {
    const ok = await UI.confirmDialog({
      title: 'Clear all entries?',
      message: 'Income, spending, loans and assets will be deleted, and the opening balance reset. Settings and category lists stay.',
      confirmLabel: 'Continue', tone: 'danger',
    });
    if (!ok) return;
    const snapshot = S.get();
    const confirmed = await new Promise((resolve) => {
      UI.openModal({
        title: 'This empties your whole ledger',
        sub: 'Type CLEAR below to confirm there is no going back after the undo window.',
        size: 'modal-sm',
        body: `<form class="settings-form" id="clearDataForm">
        <div class="field"><label>Type CLEAR to confirm</label><input class="input" name="word" autocapitalize="characters" spellcheck="false" autocomplete="off" required></div>
        <p class="form-note">A JSON backup of everything is strongly recommended first.</p>
      </form>`,
        footer: `<button class="btn ghost" data-action="close-modal">Keep my data</button>
        <button class="btn danger" type="submit" form="clearDataForm">Clear everything</button>`,
        onMount(modal) {
          modal.querySelector('#clearDataForm').addEventListener('submit', (e) => {
            e.preventDefault();
            const word = new FormData(e.target).get('word');
            resolve(String(word || '').trim().toUpperCase() === 'CLEAR');
            UI.closeModal();
          });
        },
      });
    });
    if (!confirmed) {
      UI.toast('That did not match — nothing was cleared.', 'info');
      return;
    }
    S.commit((st) => {
      st.income = [];
      st.spending = [];
      st.loans = [];
      st.assets = [];
      st.savings.openingDate = U.todayISO();
      st.savings.openingBalance = 0;
    });
    UI.closeModal();
    UI.refresh();
    confirmWithUndo('All entries cleared', (st) => {
      st.income = snapshot.income;
      st.spending = snapshot.spending;
      st.loans = snapshot.loans;
      st.assets = snapshot.assets;
      st.savings = snapshot.savings;
    });
  });

  /**
   * Scans the current ledger for entries that need a second look
   * @param {object} s - Ledger state
   * @returns {{checked: number, issues: Array<{kind: string, tone: string, detail: string, count: number, target: ?{route: string, query: string, id: string}}>}}
   */
  function scanDataHealth(s) {
    s = s || {};
    const cfg = s.config || {};
    const today = U.todayISO();
    const start = cfg.trackingStart || '';
    const issues = [];
    const note = (kind, tone, detail, count, target) => issues.push({ kind, tone, detail, count: count || 1, target: target || null });
    /* Where a flagged entry lives, so the report can jump straight to it
       instead of only describing it. An entry with no id has nowhere to land. */
    const jump = (route, t) => (t && t.id ? { route, query: 'row=' + encodeURIComponent(t.id), id: t.id } : null);
    /* The year stays on every date: a health report is exactly where 2026
       and 2027 entries must not read the same. */
    const when = (t) => U.fmtDate(t.date);
    const howMuch = (t) => U.fmtMoney(Number(t.amount) || 0, { currency: t.currency || cfg.currency });
    const called = (t, name) => String(name || '').trim() || 'Untitled';

    /* Every list reads the same way: what it is called, when it happened and
       how much moved. */
    const lists = [
      { route: 'income', rows: s.income || [], name: (t) => t.source },
      { route: 'spending', rows: s.spending || [], name: (t) => t.category },
      { route: 'loans', rows: s.loans || [], name: (t) => t.person },
    ];
    const checked = lists.reduce((n, list) => n + list.rows.length, 0);

    /* (a) the same entry twice: one date, one amount, one source or category */
    [['income', 'Income'], ['spending', 'Spending']].forEach(([key, kind]) => {
      const seen = new Map();
      (s[key] || []).forEach((t) => {
        const name = key === 'income' ? t.source : t.category;
        const twin = [t.date, Number(t.amount), name].join('|');
        if (!seen.has(twin)) seen.set(twin, []);
        seen.get(twin).push(t);
      });
      seen.forEach((group) => {
        if (group.length < 2) return;
        const t = group[0];
        const name = key === 'income' ? t.source : t.category;
        note('Duplicate', 'orange', `${kind} · ${when(t)} · ${howMuch(t)}${name ? ' · ' + name : ''}`, group.length, jump(key, t));
      });
    });

    lists.forEach((list) => {
      list.rows.forEach((t) => {
        const amount = Number(t.amount) || 0;
        const line = `${when(t)} · ${howMuch(t)} · ${called(t, list.name(t))}`;
        /* (b) a date the ledger cannot really hold */
        if (t.date && today && t.date > today) note('Date', 'red', `In the future · ${line}`, 1, jump(list.route, t));
        else if (t.date && start && t.date < start) note('Date', 'red', `Before tracking started · ${line}`, 1, jump(list.route, t));
        /* (c) an amount that moves nothing, or the wrong way */
        if (amount <= 0) note('Amount', 'red', `${amount < 0 ? 'Negative' : 'Zero'} amount · ${line}`, 1, jump(list.route, t));
      });
    });

    /* (d) spending filed under a category the app no longer knows */
    const known = new Set((cfg.categories || []).map((c) => c.name));
    (s.spending || []).forEach((t) => {
      if (!t.category || known.has(t.category)) return;
      note('Category', 'purple', `${when(t)} · ${howMuch(t)} · "${t.category}" is not in your category list`, 1, jump('spending', t));
    });

    /* Grouped by kind, so a long report reads as sections, not a jumble. */
    const order = ['Duplicate', 'Date', 'Amount', 'Category'];
    issues.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
    return { checked, issues };
  }

  UI.action('data-health', () => {
    const report = scanDataHealth(S.get());
    const rows = report.issues.map((issue) => `<tr>
      <td>${PH.badge(issue.kind, issue.tone)}</td>
      <td>${U.esc(issue.detail)}</td>
      <td class="num">${issue.count}</td>
      <td class="num">${issue.target ? `<button class="btn ghost sm" data-action="data-health-open" data-route="${U.esc(issue.target.route)}" data-query="${U.esc(issue.target.query)}">Open</button>` : ''}</td>
    </tr>`).join('');
    UI.openModal({
      title: 'Data health check',
      sub: 'A read-only look at the entries on this device right now.',
      body: report.issues.length
        ? `<p class="form-note">Checked ${report.checked} ${report.checked === 1 ? 'entry' : 'entries'} · ${report.issues.length} ${report.issues.length === 1 ? 'issue' : 'issues'} found. Nothing has been changed.</p>
           <div class="table-wrap"><table class="data-table">
             <thead><tr><th>Kind</th><th>What needs a look</th><th class="num">Count</th><th></th></tr></thead>
             <tbody>${rows}</tbody>
           </table></div>`
        : `<p class="form-note">Checked ${report.checked} ${report.checked === 1 ? 'entry' : 'entries'} and found nothing out of place. Your ledger is clean.</p>`,
      footer: `<button class="btn ghost" data-action="close-modal">Close</button>`,
    });
  });

  /* The report stays read-only: Open only moves the reader to the flagged
     entry (closing this modal first), never edits it. */
  UI.action('data-health-open', (el) => {
    UI.closeModal();
    UI.go(el.dataset.route, el.dataset.query || undefined);
  });

  /* Every row names a handler that is actually wired — palette.js, ui.js,
     privacy.js, print.js and lock.js — so the list cannot drift into fiction. */
  UI.action('shortcuts-help', () => {
    const rows = [
      ['Ctrl/⌘+K', 'Open or close the Find anything palette'],
      ['/', 'Open the palette, or jump to the page’s search box'],
      ['↑ / ↓', 'Move through the palette results'],
      ['Enter', 'Open the highlighted palette result'],
      ['Esc', 'Close the palette or a dialog, or close the sidebar'],
      ['n', 'Add an entry (when you are not typing)'],
      ['h', 'Hide or show amounts (when you are not typing)'],
      ['Ctrl/⌘+P', 'Print this page'],
      ['Ctrl/⌘+B', 'Download a JSON backup'],
      ['Ctrl/⌘+E', 'Export the ledger as an Excel workbook'],
      ['Ctrl/⌘+I', 'Import a spreadsheet'],
      ['Ctrl/⌘+M', 'Hide or show amounts'],
      ['Ctrl/⌘+,', 'Open the command palette'],
      ['Ctrl+Shift+L', 'Lock Moneta now'],
    ].map(([keys, what]) => `<tr><td>${U.esc(keys)}</td><td>${U.esc(what)}</td></tr>`).join('');
    UI.openModal({
      title: 'Keyboard shortcuts',
      sub: 'The keys Moneta actually listens for, anywhere in the app.',
      body: `<div class="table-wrap"><table class="data-table">
          <thead><tr><th>Shortcut</th><th>What it does</th></tr></thead>
          <tbody>${rows}</tbody>
        </table></div>`,
      footer: `<button class="btn ghost" data-action="close-modal">Close</button>`,
    });
  });

  /* A toast that offers an undo for a bulk action. Named for what it does:
     nothing here belongs to the PH page helpers it was once filed under. */
  function confirmWithUndo(message, undoCommit) {
    const row = document.getElementById('toastRoot');
    if (!row) { M.UI.toast(message); return; }
    const el = document.createElement('div');
    el.className = 'toast show undo-toast';
    el.innerHTML = `<span>${U.esc(message)}</span>`;
    const undo = document.createElement('button');
    undo.className = 'toast-undo';
    undo.type = 'button';
    undo.textContent = 'Undo';
    undo.addEventListener('click', () => {
      S.commit(undoCommit);
      UI.refresh();
      UI.toast('Restored');
      el.remove();
    });
    el.appendChild(undo);
    row.appendChild(el);
    setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 250); }, 9000);
  }

  UI.action('remove-source', async (el) => {
    const value = el.dataset.value;
    const used = S.get().income.filter((t) => t.source === value).length;
    if (used) { UI.toast(`"${value}" is used by ${used} income entries. Reassign them first.`, 'error'); return; }
    S.commit((st) => { st.config.incomeSources = st.config.incomeSources.filter((x) => x !== value); });
    UI.refresh(); UI.toast('Income source removed');
  });

  UI.action('remove-account', async (el) => {
    const value = el.dataset.value;
    const used = S.get().income.concat(S.get().spending).filter((t) => t.account === value).length;
    if (used) { UI.toast(`"${value}" is used by ${used} entries. Reassign them first.`, 'error'); return; }
    S.commit((st) => { st.config.accounts = st.config.accounts.filter((x) => x !== value); });
    UI.refresh(); UI.toast('Account removed');
  });

  UI.action('change-password', () => {
    UI.openModal({
      title: 'Change password',
      sub: 'Your cloud vault is re-encrypted under the new password.',
      size: 'modal-sm',
      body: `<form class="settings-form" id="passwordForm">
        <div class="field"><label>Current password</label><input class="input" type="password" name="old" autocomplete="current-password" required></div>
        <div class="field"><label>New password</label><input class="input" type="password" name="new" autocomplete="new-password" required>
          <div class="pw-meter" id="newPwMeter" hidden>
            <span class="pw-meter-bar"><span class="pw-meter-fill"></span></span>
            <span class="pw-meter-text">Password strength: weak</span>
          </div>
        </div>
        <div class="field"><label>Confirm new password</label><input class="input" type="password" name="confirm" autocomplete="new-password" required></div>
        <p class="form-note">At least 4 characters. A longer password protects the vault much better.</p>
      </form>`,
      footer: `<button class="btn primary" data-action="save-password">Update password</button>
        <button class="btn ghost" data-action="close-modal">Cancel</button>`,
      onMount(modal) {
        const input = modal.querySelector('input[name="new"]');
        const meter = modal.querySelector('#newPwMeter');
        if (!input || !meter) return;
        input.addEventListener('input', () => {
          const value = input.value || '';
          if (!value) { meter.hidden = true; return; }
          const level = M.Auth.passwordStrength(value);
          meter.hidden = false;
          meter.className = 'pw-meter is-' + level;
          const fill = meter.querySelector('.pw-meter-fill');
          const text = meter.querySelector('.pw-meter-text');
          if (fill) fill.style.width = level === 'strong' ? '100%' : level === 'fair' ? '62%' : '28%';
          if (text) text.textContent = 'Password strength: ' + level;
        });
      },
    });
  });

  UI.action('save-password', async () => {
    const form = document.getElementById('passwordForm');
    const data = Object.fromEntries(new FormData(form).entries());
    try {
      if (data.new !== data.confirm) throw new Error('The two new passwords do not match.');
      await M.Auth.changePassword(data.old, data.new);
      UI.closeModal();
      UI.toast('Password updated — the cloud vault was re-encrypted');
    } catch (error) {
      UI.toast(error.message || 'Could not change the password.', 'error');
    }
  });

  UI.action('cloud-connect', () => {
    const cfg = window.MONETA_CLOUD || {};
    UI.openModal({
      title: 'Connect cloud sync',
      sub: 'Only needed if you run your own vault. The published app already has one.',
      size: 'modal-sm',
      body: `<form class="settings-form" id="cloudConnectForm">
        <div class="field"><label>Project URL</label><input class="input" name="url" autocapitalize="none" spellcheck="false" placeholder="https://your-project.supabase.co" value="${U.esc(cfg.url || '')}"></div>
        <div class="field"><label>Publishable (anon) key</label><input class="input" name="key" autocapitalize="none" spellcheck="false" placeholder="sb_publishable_…" value="${U.esc(cfg.anonKey || '')}"></div>
        <div class="field"><label>Your password</label><input class="input" type="password" name="password" autocomplete="current-password" placeholder="Encrypts the vault on this device"></div>
        <p class="form-note" id="cloudConnectError" hidden></p>
      </form>`,
      footer: `<button class="btn primary" data-action="cloud-save">Connect and sync</button>
        <button class="btn ghost" data-action="close-modal">Cancel</button>`,
    });
  });

  UI.action('cloud-save', async () => {
    const form = document.getElementById('cloudConnectForm');
    const data = Object.fromEntries(new FormData(form).entries());
    const error = document.getElementById('cloudConnectError');
    const show = (msg) => { if (error) { error.hidden = false; error.textContent = msg; } };
    try {
      const url = (data.url || '').trim();
      const key = (data.key || '').trim();
      M.Sync.connect(url, key);
      const test = await M.Sync.testConnection(url, key);
      if (!test.ok) throw new Error(test.message || 'The vault table could not be reached.');
      const username = M.Auth.current();
      const linked = await M.Sync.login(username, data.password);
      if (!linked.ok) throw new Error(linked.message || 'Could not open the vault for this account.');
      if (linked.vault) {
        const syncState = M.Sync.stateFor(username);
        if (!syncState.dirty) {
          M.Sync.applyRemote(linked.vault, username);
          M.Sync.setState(username, { lastSync: linked.vault.updatedAt, dirty: false, lastCipher: linked.cipher });
        } else {
          await M.Sync.push(username.toLowerCase());
        }
      } else {
        await M.Sync.push(username.toLowerCase());
      }
      M.Sync.start(username);
      UI.closeModal();
      UI.refresh();
      UI.toast('Cloud sync connected — this account is now encrypted in your vault');
    } catch (err) {
      show(err.message || 'Could not connect cloud sync.');
      UI.toast(err.message || 'Could not connect cloud sync.', 'error');
    }
  });

  UI.action('cloud-sync', async () => {
    const result = await M.Sync.syncNow();
    if (result.state === 'idle' || result.state === 'syncing') {
      UI.toast('Sync complete');
      UI.refresh();
    } else if (result.state === 'setup') {
      UI.toast('The vault table is missing — run the setup SQL in Settings', 'error');
    } else {
      UI.toast(M.Sync.status.error || 'Nothing to sync yet', 'info');
    }
  });

  UI.action('run-onboarding', () => M.UI.openOnboarding());

  UI.action('notify-test', () => { if (M.Notify) M.Notify.preview('warn'); });

  UI.action('add-recurring', () => openRecurringForm(null));
  UI.action('edit-recurring', (el) => {
    const rule = M.Recurring.rules().find((r) => r.id === el.dataset.id);
    if (rule) openRecurringForm(rule);
  });
  UI.action('clone-recurring', (el) => {
    const rule = M.Recurring.rules().find((r) => r.id === el.dataset.id);
    if (!rule) return;
    /* A copy starts fresh: it has not run for any month yet, and it is not
       carrying this month's skip. Everything that says what the rule is —
       kind, amount, day, destination and notes — comes along as it was. */
    const copy = JSON.parse(JSON.stringify(rule));
    delete copy.id;
    delete copy.lastRun;
    delete copy.skipMonth;
    copy.name = String(copy.name || '');
    if (!copy.name.endsWith(' copy')) copy.name += ' copy';
    const added = M.Recurring.add(copy);
    /* add() starts every new rule active; a copy of a paused rule stays paused. */
    if (added && rule.active === false) M.Recurring.update(added.id, { active: false });
    UI.refresh();
    UI.toast('Recurring entry cloned');
  });
  UI.action('toggle-recurring', (el) => {
    const rule = M.Recurring.rules().find((r) => r.id === el.dataset.id);
    if (!rule) return;
    M.Recurring.update(rule.id, { active: !rule.active });
    UI.refresh();
    UI.toast(rule.active ? 'Rule resumed' : 'Rule paused');
  });
  UI.action('skip-recurring', (el) => {
    const rule = M.Recurring.rules().find((r) => r.id === el.dataset.id);
    if (!rule) return;
    M.Recurring.update(rule.id, { skipMonth: U.currentMonthKey() });
    UI.refresh();
    UI.toast('Skipped this month');
  });
  UI.action('delete-recurring', async (el) => {
    const rule = M.Recurring.rules().find((r) => r.id === el.dataset.id);
    if (!rule) return;
    const ok = await UI.confirmDialog({
      title: `Delete "${rule.name}"?`,
      message: 'Entries it already added stay where they are. This only stops future ones.',
      confirmLabel: 'Delete rule', tone: 'danger',
    });
    if (!ok) return;
    M.Recurring.remove(rule.id);
    UI.refresh();
    UI.toast('Recurring entry deleted');
  });
  UI.action('run-recurring', () => {
    const made = M.Recurring.runDue(new Date());
    if (!made.length) { UI.toast('Nothing is due this month', 'info'); return; }
    UI.refresh();
    UI.toast(`Added ${made.length} recurring ${made.length === 1 ? 'entry' : 'entries'}`);
  });

  UI.action('run-recurring-now', (el) => {
    const id = el.dataset.id;
    const result = M.Recurring.runNow(id);
    if (result === false) { UI.toast('Already added this month', 'info'); return; }
    if (result === null) { UI.toast('Nothing to add — check the rule', 'error'); return; }
    UI.refresh();
    UI.toast('Added this month');
  });

  UI.action('check-updates', async (el) => {
    if (!M.AppUpdater) { UI.toast('Updates are unavailable in this build', 'error'); return; }
    const btn = el || document.querySelector('[data-action="check-updates"]');
    const original = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.innerHTML = `${I('refresh', 16)} Checking…`; }
    try {
      const result = await M.AppUpdater.check(true);
      const feed = await M.AppUpdater.manifest().catch(() => null);
      const here = await M.AppUpdater.installed().catch(() => null);
      const cur = document.getElementById('updateCurrent');
      const latest = document.getElementById('updateLatest');
      const apk = document.getElementById('updateApk');
      if (cur && here) cur.textContent = here.version || '—';
      if (latest && feed) latest.textContent = feed.version || '—';
      if (apk && feed) apk.textContent = feed.apkUrl ? (feed.apkVersion || feed.version) : 'not published';
      if (result.offered || result.upToDate || result.deferred) {
        if (result.upToDate) UI.toast(`You are on the latest version (${here ? here.version : ''})`);
        return;
      }
      if (result.skipped && result.reason === 'not-android') {
        UI.toast('The desktop app updates itself from GitHub Releases', 'info');
        return;
      }
      if (result.skipped && result.reason === 'no-apk-manifest') {
        UI.toast('No Android update has been published yet', 'info');
        return;
      }
      UI.toast(feed && feed.version ? 'No newer version than ' + feed.version : 'Could not reach the update feed');
    } catch (error) {
      UI.toast(error.message || 'Could not check for updates', 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = original; }
    }
  });

  UI.action('aura-copy', async () => {
    const link = M.Aura ? M.Aura.referralLink(S.get()) : '';
    try {
      await navigator.clipboard.writeText(link);
      UI.toast('Invite link copied');
    } catch (e) {
      UI.toast('Copy this link: ' + link, 'info');
    }
    if (M.Aura) {
      const today = U.todayISO();
      const sharedToday = M.Aura.view().events.some((ev) => ev.kind === 'share' && ev.date === today);
      if (!sharedToday) {
        M.Aura.award('share', 'Invite link shared', 5);
        UI.toast('+5 Aura for spreading the word');
      }
    }
  });

  UI.action('update-history', () => {
    UI.openModal({
      title: 'What changed',
      sub: 'Notes from the published release.',
      size: 'modal-sm',
      body: `<div id="updateNotesBody"><p class="form-note">Reading the published notes…</p></div>`,
      onMount: async (modal) => {
        const box = modal.querySelector('#updateNotesBody');
        try {
          const feed = await M.AppUpdater.manifest();
          box.innerHTML = feed && feed.notes
            ? `${feed.version ? `<p class="form-note">Latest published release: <strong>v${U.esc(feed.version)}</strong> · ${U.fmtDate(U.todayISO(), 'long')}</p>` : ''}<p class="update-notes">${U.esc(feed.notes)}</p>`
            : '<p class="form-note">No published notes yet.</p>';
        } catch (e) {
          box.innerHTML = '<p class="form-note">The feed could not be reached.</p>';
        }
      },
      footer: `<a class="btn ghost" href="https://stackpillar.github.io/moneta/releases.html" target="_blank" rel="noopener">Full release history</a><button class="btn primary" data-action="close-modal">Close</button>`,
    });
  });

  UI.action('notify-enable', async () => {
    const result = await M.Notify.enable();
    if (result.permission === 'denied') {
      UI.toast('Your browser is blocking system notifications — in-app alerts still work', 'error');
    } else if (result.permission === 'unsupported') {
      UI.toast('System notifications are not available here — in-app alerts still work', 'info');
    } else if (result.permission === 'granted') {
      UI.toast('Notifications on — alerts can reach you outside the app');
    }
    UI.refresh();
  });

  UI.action('recovery-setup', async () => {
    if (!M.Auth || !M.Auth.generateRecoveryCode) return;
    UI.openModal({
      title: 'Create a new recovery code',
      sub: 'Confirm your current password first. The old code stops working the moment the new one is created.',
      body: `<form id="recoveryPwForm" class="settings-form">
        <div class="field"><label>Current password</label><input class="input" type="password" id="recoveryPw" autocomplete="current-password"></div>
        <p class="form-error" id="recoveryPwError" hidden></p>
      </form>`,
      footer: `<button class="btn ghost" data-action="close-modal">Cancel</button><button class="btn primary" id="recoveryPwGo">Create code</button>`,
      onMount(modal) {
        const go = async () => {
          const pw = modal.querySelector('#recoveryPw').value;
          const err = modal.querySelector('#recoveryPwError');
          if (!pw || !(await M.Auth.checkPassword(pw))) {
            err.textContent = (M.I18n && M.I18n.say) ? M.I18n.say('That password does not match.') : 'That password does not match.';
            err.hidden = false;
            return;
          }
          const name = M.Auth.current();
          const code = M.Auth.generateRecoveryCode();
          const r = await M.Auth.setupRecoveryCode(name, pw, code);
          UI.closeModal();
          UI.refresh();
          await M.Auth.showRecoveryGate(code, { mandatory: true, cloud: r.cloud, username: name });
          UI.refresh();
        };
        modal.querySelector('#recoveryPwGo').addEventListener('click', go);
        modal.querySelector('#recoveryPwForm').addEventListener('submit', (e) => { e.preventDefault(); go(); });
      },
    });
  });

  UI.action('recovery-link', async () => {
    if (!M.Auth || !M.Auth.passwordFromRecoveryCode) return;
    UI.openModal({
      title: 'Link recovery code to your cloud vault',
      sub: 'Enter the recovery code you stored, and your current password. The code is verified on this device, then an encrypted copy goes to your vault so it works from any device.',
      body: `<form id="recoveryLinkForm" class="settings-form">
        <div class="field"><label>Recovery code</label><input class="input" id="recoveryLinkCode" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-…"></div>
        <div class="field"><label>Current password</label><input class="input" type="password" id="recoveryLinkPw" autocomplete="current-password"></div>
        <p class="form-error" id="recoveryLinkError" hidden></p>
      </form>`,
      footer: `<button class="btn ghost" data-action="close-modal">Cancel</button><button class="btn primary" id="recoveryLinkGo">Link to cloud</button>`,
      onMount(modal) {
        const go = async () => {
          const code = modal.querySelector('#recoveryLinkCode').value;
          const pw = modal.querySelector('#recoveryLinkPw').value;
          const err = modal.querySelector('#recoveryLinkError');
          const fail = (m) => { err.textContent = (M.I18n && M.I18n.say) ? M.I18n.say(m) : m; err.hidden = false; };
          let recovered;
          try { recovered = await M.Auth.passwordFromRecoveryCode(M.Auth.current(), code); }
          catch (e) { fail(e.message || 'That recovery code does not match.'); return; }
          if (recovered !== pw) { fail('That password does not match the recovery code.'); return; }
          const r = await M.Auth.setupRecoveryCode(M.Auth.current(), pw, code);
          UI.closeModal();
          UI.toast(r.cloud ? 'Recovery code linked to your cloud vault' : 'Saved on this device — link again when you are online', r.cloud ? undefined : 'error');
          UI.refresh();
        };
        modal.querySelector('#recoveryLinkGo').addEventListener('click', go);
        modal.querySelector('#recoveryLinkForm').addEventListener('submit', (e) => { e.preventDefault(); go(); });
      },
    });
  });

  UI.action('exact-alarm-request', async () => {
    const plugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.MonetaAlarms;
    if (!plugin) { UI.toast('Exact alarms are not available in this build', 'info'); return; }
    const res = await plugin.requestExact().catch(() => null);
    UI.toast(res && res.allowed ? 'Exact payment alarms on' : 'Exact alarms still off — Android may deliver reminders a little late');
    UI.refresh();
  });

  UI.action('notify-disable', () => {
    M.Notify.disable();
    UI.refresh();
    UI.toast('Notifications off');
  });

  UI.action('set-theme', (el) => {
    const applied = M.Theme.apply(el.getAttribute('data-theme'));
    document.querySelectorAll('.theme-card').forEach((card) => {
      const on = card.getAttribute('data-theme') === applied;
      card.classList.toggle('on', on);
      card.setAttribute('aria-pressed', String(on));
    });
    UI.toast('Theme applied');
  });

  UI.action('rename-account', () => {
    const username = M.Auth.current();
    UI.openModal({
      title: 'Change username',
      sub: 'Your ledger, settings and cloud vault all move with you. Other devices will ask you to sign in again with the new name.',
      size: 'modal-sm',
      body: `<form class="settings-form" id="renameForm">
        <div class="field"><label>Current username</label><input class="input" value="${U.esc(username)}" disabled></div>
        <div class="field"><label>New username</label><input class="input" name="username" autocapitalize="none" spellcheck="false" autocomplete="off" placeholder="3–24 letters, numbers, . _ -" required></div>
        <p class="form-note">You will sign in with this from now on, on every device.</p>
        <p class="form-note" id="renameError" hidden></p>
      </form>`,
      footer: `<button class="btn ghost" data-action="close-modal">Cancel</button>
        <button class="btn primary" data-action="rename-confirm">Change username</button>`,
      onMount(modal) {
        modal.querySelector('[data-action="rename-confirm"]').addEventListener('click', async () => {
          const value = modal.querySelector('[name="username"]').value.trim();
          const error = modal.querySelector('#renameError');
          const show = (msg) => { error.textContent = msg; error.hidden = !msg; };
          show('');
          try {
            await M.Auth.renameAccount(value);
            UI.closeModal();
            UI.toast('Username changed — your other devices will follow');
          } catch (err) {
            show(err.message || 'Could not change the username.');
          }
        });
      },
    });
  });

  UI.action('open-import', () => M.Import.open());

  UI.action('restore-backup', async (el) => {
    const ok = await UI.confirmDialog({
      title: 'Restore this backup?',
      message: 'It replaces what this device currently holds. Your other devices are not affected, and the next sync uploads this copy.',
      confirmLabel: 'Restore backup', tone: 'danger',
    });
    if (!ok) return;
    const index = Number(el.dataset.index);
    if (M.Sync.restoreBackup(M.Auth.current(), index)) {
      UI.refresh();
      UI.toast('Backup restored');
    } else {
      UI.toast('That backup is no longer available.', 'error');
    }
  });

  UI.action('cloud-restore', async () => {
    const ok = await UI.confirmDialog({
      title: 'Restore this account from the cloud?',
      message: 'Whatever this device holds now is replaced by the encrypted copy in your vault. A backup is kept first.',
      confirmLabel: 'Restore', tone: 'danger',
    });
    if (!ok) return;
    try {
      const result = await M.Sync.restoreFromCloud(M.Auth.current());
      if (!result.ok) {
        UI.toast('No cloud copy found for this account.', 'error');
        return;
      }
      UI.refresh();
      UI.toast(`Restored ${result.entries} entries from the cloud`);
    } catch (error) {
      UI.toast(error.message || 'Could not read the cloud copy.', 'error');
    }
  });

  UI.action('cloud-disconnect', async () => {
    const ok = await UI.confirmDialog({
      title: 'Disconnect cloud sync?',
      message: 'Your ledger stays on this device. It will stop updating your other devices until you connect again.',
      confirmLabel: 'Disconnect', tone: 'danger',
    });
    if (!ok) return;
    M.Sync.disconnect();
    UI.refresh();
    UI.toast('Cloud sync disconnected');
  });

  UI.action('delete-account', async () => {
    const ok = await UI.confirmDialog({
      title: 'Delete this account?',
      message: 'Your ledger, settings and the encrypted cloud copy are erased permanently. Download a JSON backup first if you are not certain.',
      confirmLabel: 'I understand', tone: 'danger',
    });
    if (!ok) return;
    const username = M.Auth.current();
    UI.openModal({
      title: 'Delete this account for good',
      sub: `Type "${username}" and your password to wipe this account and its cloud vault.`,
      size: 'modal-sm',
      body: `<form class="settings-form" id="deleteAccountForm">
        <div class="field"><label>Username</label><input class="input" name="username" autocapitalize="none" spellcheck="false" autocomplete="off" required></div>
        <div class="field"><label>Password</label><input class="input" type="password" name="password" autocomplete="current-password" required></div>
        <p class="form-note">There is no undo for this one. It cannot be recovered by us or by anyone else.</p>
      </form>`,
      footer: `<button class="btn danger" data-action="delete-account-confirm">Delete forever</button>
        <button class="btn ghost" data-action="close-modal">Keep it</button>`,
    });
  });

  UI.action('delete-account-confirm', async () => {
    const form = document.getElementById('deleteAccountForm');
    const data = Object.fromEntries(new FormData(form).entries());
    try {
      await M.Auth.deleteAccount(data.username, data.password);
    } catch (error) {
      UI.toast(error.message || 'Could not delete the account.', 'error');
    }
  });

  UI.action('remove-group', async (el) => {
    const value = el.dataset.value;
    const used = S.get().config.categories.filter((c) => c.group === value).length;
    if (used) { UI.toast(`Move the ${used} categor${used === 1 ? 'y' : 'ies'} in "${value}" to another group first.`, 'error'); return; }
    S.commit((st) => { st.config.groups = st.config.groups.filter((x) => x !== value); });
    UI.refresh(); UI.toast('Spending group removed');
  });

  UI.action('remove-fund', (el) => {
    const value = el.dataset.value;
    const used = (S.get().loans || []).filter((l) => l.fundedBy === value).length;
    if (used) { UI.toast(`Move the ${used} loan${used === 1 ? '' : 's'} funded by "${value}" to another fund first.`, 'error'); return; }
    S.commit((st) => {
      st.config.funds = st.config.funds.filter((x) => x !== value);
      delete st.config.fundShares[value];
    });
    UI.refresh(); UI.toast('Fund removed');
  });

  UI.action('rename-fund', (el) => {
    const value = el.dataset.value;
    UI.prompt(`Rename "${value}"`, value, (next) => {
      const clean = String(next || '').trim();
      if (!clean || clean === value) return;
      if (clean === 'Mine') { UI.toast('"Mine" is your own money — pick another name.', 'error'); return; }
      if ((S.get().config.funds || []).includes(clean)) { UI.toast('A fund with that name already exists.', 'error'); return; }
      S.commit((st) => {
        st.config.funds = st.config.funds.map((x) => (x === value ? clean : x));
        st.loans.forEach((l) => { if (l.fundedBy === value) l.fundedBy = clean; });
        const share = st.config.fundShares[value] || 0;
        delete st.config.fundShares[value];
        st.config.fundShares[clean] = share;
      });
      UI.refresh(); UI.toast('Fund renamed');
    });
  });
})(window.M);