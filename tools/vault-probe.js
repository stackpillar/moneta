/* Check whether an account's vault opens with a given password. */
'use strict';
const crypto = require('crypto');
const KEY = 'sb_publishable_s0ely2dm6vZKqjAyDe6NCg_A1-tK1th';
const accountId = process.argv[2];
const passwords = process.argv.slice(3);

const id = crypto.createHash('sha256').update(`moneta:vault:v2:${accountId}`).digest('hex');
const url = `https://zbteladefqmskfecyexw.supabase.co/rest/v1/moneta_vaults?id=eq.${id}&select=cipher,iv,updated_at`;

fetch(url, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } })
  .then((r) => r.json())
  .then((rows) => {
    if (!rows.length) { console.log('VAULT MISSING'); process.exit(0); }
    const row = rows[0];
    console.log('vault updated_at:', row.updated_at);
    const salt = crypto.createHash('sha256').update(`moneta:salt:v2:${accountId}`).digest().slice(0, 16);
    passwords.forEach((pw) => {
      const key = crypto.pbkdf2Sync(pw, salt, 250000, 32, 'sha256');
      const iv = Buffer.from(row.iv, 'base64');
      const buf = Buffer.from(row.cipher, 'base64');
      try {
        const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
        d.setAuthTag(buf.slice(buf.length - 16));
        const out = Buffer.concat([d.update(buf.slice(0, buf.length - 16)), d.final()]);
        console.log('OPENS with', pw, '->', out.toString('utf8').slice(0, 80));
      } catch (e) {
        console.log('does NOT open with', pw);
      }
    });
    process.exit(0);
  })
  .catch((e) => { console.error(String(e)); process.exit(1); });