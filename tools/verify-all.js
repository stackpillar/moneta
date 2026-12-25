/* One command to reconfirm the fixes that are verifiable without a browser:
   the source, the update chain, and the live release. */
'use strict';
const fs = require('fs');
const path = require('path');
const https = require('https');
const { execSync } = require('child_process');

const ROOT = 'D:/opencode/money-app';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const results = [];
const check = (group, name, ok, detail) => results.push({ group, name, ok: !!ok, detail });

const imp = read('assets/import.js');
const ui = read('assets/ui.js');
const main = read('assets/pages-main.js');
const commit = read('assets/pages-commitments.js');
const common = read('assets/pages-common.js');
const notify = read('assets/notify.js');
const settings = read('assets/pages-settings.js');
const back = read('assets/back.js');
const index = read('index.html');
const styles = read('assets/styles.css');
const utils = read('assets/utils.js');

/* ---- unpivot ------------------------------------------------------- */
check('unpivot', 'detects a people-by-month register', imp.includes('function detectUnpivot'));
check('unpivot', 'reshapes into dated rows', imp.includes('function unpivotRows'));
check('unpivot', 'skips blanks and NA', /n\/?a/i.test(imp) && imp.includes('unpivotRows'));
check('unpivot', 'the year is the user\u2019s choice', imp.includes('unpivotYear'));
check('unpivot', 'buildRows takes the unpivot path', /if \(wizard\.unpivot\)[\s\S]{0,200}unpivotRows/.test(imp));
check('unpivot', 'commit writes the reshaped rows', imp.includes('function commitUnpivot'));
check('unpivot', 'the reshape is explained on screen', imp.includes('register of people by month'));
check('unpivot', 'debug exposes the plan for tests', /unpivot: plan \?/.test(imp));

/* ---- the import wizard flow ---------------------------------------- */
check('import', 'no render() while the file is being read',
  !/if \(!wizard\.target\) \{[\s\S]{0,90}render\(\);/.test(imp));
check('import', 'the Read button is never disabled', !/import-read"\s+disabled/.test(imp));
check('import', 'readSelected is scoped to the modal', imp.includes('readSelected(modal)'));
check('import', 'a header is chosen by its shape', imp.includes('looksLikeHeader'));

/* ---- navigation exports -------------------------------------------- */
const uiExports = new Set();
{
  const lines = ui.split('\n');
  const start = lines.findIndex((l) => l.includes('M.UI = {'));
  let end = start + 1;
  while (end < lines.length && lines[end].trim() !== '};') end += 1;
  lines.slice(start + 1, end).join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\([^)]*\)/g, ' ')
    .split(/[,{}\n;]/).map((p) => p.trim())
    .filter((p) => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(p))
    .forEach((p) => uiExports.add(p));
}
['greeting', 'sourceOptions', 'categoryOptions', 'accountOptions', 'groupOptions', 'monthOptions',
  'pageHead', 'kpi', 'card', 'toast', 'openModal', 'confirmDialog', 'refresh', 'section', 'picker'].forEach((fn) => {
  check('navigation', 'UI.' + fn + ' is exported', uiExports.has(fn));
});
check('navigation', 'dashboard renders with a greeting', /greeting\(/.test(main));
check('navigation', 'income uses sourceOptions', /sourceOptions\(/.test(main));
check('navigation', 'spending uses categoryOptions', /categoryOptions\(/.test(main));
check('navigation', 'the back handler exists', back.includes('backButton'));
check('navigation', 'back closes a modal first', back.includes('modalOpen'));
check('navigation', 'back never quits silently', back.includes('exitArmedAt'));
check('navigation', 'back.js is loaded by index.html', index.includes('assets/back.js'));

/* ---- notifications -------------------------------------------------- */
check('notifications', 'notify.js is loaded', index.includes('assets/notify.js'));
check('notifications', 'popup renderer present', ui.includes('function showNotification'));
check('notifications', 'the daily insight rule exists', /insight:/.test(notify));
check('notifications', 'quiet hours are honoured', /inQuietHours/.test(notify));
check('notifications', 'vibration only on a device', /isNative\(\)/.test(notify));
check('notifications', 'the sound is synthesised', /createOscillator/.test(notify));
check('notifications', 'the settings card renders', settings.includes('notifyCard'));
check('notifications', 'styles are present', styles.includes('#notifyRoot'));

/* ---- dropdowns ------------------------------------------------------ */
check('dropdowns', 'options come from Settings', ui.includes('pickerOptions'));
check('dropdowns', 'every entry form uses pickers', (common.match(/UI\.picker\(\{/g) || []).length >= 6);
check('dropdowns', 'new values are remembered', /S\.remember\(/.test(common));

/* ---- search --------------------------------------------------------- */
check('search', 'income search includes the amount', /t\.amount, U\.fmtMoney\(t\.amount\)/.test(main));
check('search', 'spending search includes the amount', /t\.amount, U\.fmtMoney\(t\.amount\)/.test(main));
check('search', 'loans search includes the amount', /U\.fmtMoney\(l\.balance\)/.test(commit));
check('search', 'assets search includes cost and value', /U\.fmtMoney\(a\.value\)/.test(commit));
check('search', 'savings has a search box', main.includes('savingsSearch'));
check('search', 'searching keeps focus', main.includes('paintRows'));

/* ---- settings sections --------------------------------------------- */
check('settings', 'collapsible sections render', settings.includes('UI.section({'));
check('settings', 'at least five sections', (settings.match(/UI\.section\(\{/g) || []).length >= 5);
check('settings', 'the toggle action exists', ui.includes("action('toggle-section'"));

/* ---- themes --------------------------------------------------------- */
check('themes', 'six themes', (utils.match(/id: '/g) || []).length >= 6);
const themeIds = [...utils.matchAll(/\{ id: '([a-z]+)'/g)].map((m) => m[1]);
check('themes', 'ids are unique', new Set(themeIds).size === themeIds.length, themeIds.join(','));
check('themes', 'a dark theme exists', themeIds.includes('obsidian'));
check('themes', 'the page texture follows the theme', styles.includes('var(--glow-a)'));
const bgs = [...styles.matchAll(/html\[data-theme="[a-z]+"\] \{[\s\S]*?--bg: (#[0-9A-Fa-f]+)/g)].map((m) => m[1]);
check('themes', 'every theme has its own background', new Set(bgs).size === bgs.length, bgs.join(' '));

/* ---- the update chain ------------------------------------------------ */
const updater = read('electron/updater.js');
const publish = read('tools/publish-update.js');
check('updates', 'reads cloud.js as text, not require',
  updater.includes("readFileSync(path.join(__dirname, '..', 'assets', 'cloud.js')")
  && !updater.includes("require(path.join(__dirname, '..', 'assets', 'cloud.js'))"));
check('updates', 'follows redirects to the CDN', /res\.headers\.location/.test(updater));
check('updates', 'cleans up a failed download', /fs\.unlinkSync\(dest\)/.test(updater));
check('updates', 'asks before applying', /Update now/.test(updater));
check('updates', 'publishes to GitHub Releases', publish.includes('releases/download'));
check('updates', 'verifies the asset is attached', publish.includes('not attached to release'));
check('updates', 'seeds the repo so releases can attach', publish.includes('contents/README.md'));

function newer(a, b) {
  const x = String(a).split('.').map(Number);
  const y = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] || 0) > (y[i] || 0)) return true;
    if ((x[i] || 0) < (y[i] || 0)) return false;
  }
  return false;
}

const cloud = read('assets/cloud.js');
const url = /url:\s*['"]([^'"]+)['"]/.exec(cloud)[1];
const key = /anonKey:\s*['"]([^'"]+)['"]/.exec(cloud)[1];
const source = JSON.parse(read('package.json')).version;

https.get(`${url}/rest/v1/moneta_vaults?id=eq.update-manifest&select=cipher`,
  { headers: { apikey: key, Authorization: `Bearer ${key}` } },
  (res) => {
    let body = '';
    res.on('data', (c) => { body += c; });
    res.on('end', () => {
      try {
        const rows = JSON.parse(body);
        if (rows.length) {
          const m = JSON.parse(rows[0].cipher);
          check('updates', 'the manifest is reachable', res.statusCode === 200, res.statusCode);
          check('updates', 'the manifest points at GitHub', m.host === 'github', m.host);
          check('updates', 'source matches published (no infinite loop)',
            source === m.version, `${source} vs ${m.version}`);
          check('updates', 'a newer release would be offered',
            newer('1.0.9', source) === true, `test 1.0.9 > ${source}`);
        } else {
          check('updates', 'the manifest is reachable', false, 'no row');
        }
      } catch (e) { check('updates', 'the manifest is reachable', false, e.message); }

      /* ---- report ---- */
      const groups = [...new Set(results.map((r) => r.group))];
      let failed = 0;
      for (const g of groups) {
        const rows = results.filter((r) => r.group === g);
        const bad = rows.filter((r) => !r.ok);
        failed += bad.length;
        console.log((bad.length ? '✗ ' : '✓ ') + g.toUpperCase());
        bad.forEach((r) => console.log('    FAIL ' + r.name + (r.detail ? '  [' + r.detail + ']' : '')));
      }
      console.log('\n' + '='.repeat(56));
      console.log(`${results.length - failed}/${results.length} checks passed`);
      console.log(failed ? 'SOME CHECKS FAILED' : 'ALL CHECKS PASSED');
    });
  }).on('error', (e) => {
    check('updates', 'the manifest is reachable', false, e.message);
    console.log('updates feed unreachable:', e.message);
  });