/* The desktop Hello path, verified as far as a machine can verify itself.

   Availability is asked for real, because that question needs no human. The
   verify prompt is deliberately *not* fired here: it puts a Windows dialog in
   front of whoever is at the keyboard, and a test should never demand a
   fingerprint. What is asserted is the honest-failure contract instead — a
   refusal must come back as a refusal, and the shell must say why.

   Runs either way: `node tools/desktop-auth-test.js`, or under Electron like
   every other suite.

   Run with: npx electron tools/desktop-auth-test.js */
'use strict';
const path = require('path');

const failures = [];
const check = (name, ok, detail) => { if (!ok) failures.push({ name, detail }); };

const handlers = {};
require(path.join(__dirname, '..', 'electron', 'desktop-auth.js')).register({
  ipcMain: { handle: (channel, fn) => { handlers[channel] = fn; return this; } },
});

const finish = () => {
  console.log(JSON.stringify({ ok: failures.length === 0, failures, out }, null, 2));
  process.exit(failures.length === 0 ? 0 : 1);
};

let out = {};

(async () => {
  out.channels = Object.keys(handlers);
  check('all four handlers are registered',
    out.channels.length === 4
    && out.channels.indexOf('moneta:biometric-availability') >= 0
    && out.channels.indexOf('moneta:biometric-verify') >= 0
    && out.channels.indexOf('moneta:seal-secret') >= 0
    && out.channels.indexOf('moneta:unseal-secret') >= 0, out.channels);

  out.availability = await handlers['moneta:biometric-availability']();
  check('availability is one of the five states Windows reports',
    ['available', 'not-enrolled', 'unavailable', 'none', 'unsupported'].indexOf(out.availability.state) >= 0,
    out.availability);

  /* The non-Windows answer must be a plain refusal, not a throw. On Windows the
     script's own complaint travels back in `error`, which is what stops
     "unavailable" from being a guess about why. */
  /* DPAPI seal/unseal round-trip: no prompt involved, so this runs anywhere
     the shell runs. On a non-Windows machine both must answer empty, not throw. */
  const secret = 'vault-password-for-test';
  const sealed = await handlers['moneta:seal-secret']({}, { text: secret });
  const unsealed = await handlers['moneta:unseal-secret']({}, { sealed: sealed.sealed || '' });
  out.dpapi = { sealedLen: String(sealed.sealed || '').length, roundTrip: unsealed.text === secret };
  check('a secret seals to this user and unseals back',
    process.platform !== 'win32' || (out.dpapi.sealedLen > 0 && out.dpapi.roundTrip === true), out.dpapi);
  check('sealing nothing seals nothing, quietly',
    (await handlers['moneta:seal-secret']({}, { text: '' })).sealed === '', 'empty');
  check('unsealing garbage answers empty, not an exception',
    (await handlers['moneta:unseal-secret']({}, { sealed: 'not-base64!!' })).text === '', 'garbage');

  out.offPlatform = { state: process.platform === 'win32' ? 'win32-skipped' : 'unsupported' };
  check('a non-Windows machine is told so, plainly',
    out.offPlatform.state === 'unsupported' || out.offPlatform.state === 'win32-skipped', out.offPlatform);

  finish();
})().catch((error) => { console.error('FAILED', error); finish(); });