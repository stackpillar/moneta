/* Unwrap v2 envelopes everywhere the sync engine decrypts a vault row. */
'use strict';
const fs = require('fs');
const p = 'D:/opencode/money-app/assets/sync.js';
let s = fs.readFileSync(p, 'utf8');

const patterns = [
  [
    'const data = await decryptData(session.key, row.iv, row.cipher);',
    `const raw = await decryptData(session.key, row.iv, row.cipher);
        const data = raw && raw.kind === 'moneta.envelope.v2' ? raw.ledger : raw;`,
  ],
  [
    'const env = await decryptData(session.key, row.iv, row.cipher);',
    `const raw = await decryptData(session.key, row.iv, row.cipher);
    const env = raw;`,
  ],
];

let count = 0;
patterns.forEach(([from, to]) => {
  const parts = s.split(from);
  if (parts.length > 1) {
    count += parts.length - 1;
    s = parts.join(to);
  }
});

/* peekRemote returns the whole payload so callers can inspect emptiness. */
s = s.replace(
  'try { return await decryptData(session.key, row.iv, row.cipher); } catch (e) { return null; }',
  'try { const raw = await decryptData(session.key, row.iv, row.cipher); return raw && raw.kind === \'moneta.envelope.v2\' ? raw.ledger : raw; } catch (e) { return null; }',
);

fs.writeFileSync(p, s);
console.log('unwrapped', count, 'decrypt sites');