/* Windows Hello, from a portable app, with nothing installed.

   Chromium refuses WebAuthn on a file:// origin, so the platform authenticator
   cannot be reached from the renderer. Windows itself, however, exposes Hello
   through WinRT's UserConsentVerifier — and the shell is allowed to call that.
   So the ask lives here, in the main process, where the OS dialog is the proof:
   the renderer only learns yes or no, and the fingerprint never leaves Windows.

   Nothing here touches the ledger. It answers one question, "is this really the
   person at the keyboard?", and nothing else. */
'use strict';

const { execFile } = require('child_process');
const os = require('os');
const path = require('path');
const fs = require('fs');

/* WinRT's async operations have to be adapted to a .NET Task before they can
   be awaited from script, which is a handful of lines that are easy to get
   subtly wrong — so they are written once, here, with the failure reported
   instead of swallowed. */
/* The WinRT call, adapted to a .NET Task. The result enum type is taken from
   the method's own return type rather than named literally: PowerShell 5.1
   cannot resolve [UserConsentVerifierVerificationResult] on its own (it threw
   TypeNotFound, the script died, and the failure surfaced only as a generic
   "failed"), while the type reached through reflection always resolves.
   Errors are written to the result file instead of being swallowed, so the
   handler can report the real reason. */
const WINRT_PRELUDE = `
$ErrorActionPreference = 'Stop'
try {
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$ucv = [Windows.Security.Credentials.UI.UserConsentVerifier, Windows.Security.Credentials.UI, ContentType = WindowsRuntime]
$ext = [System.WindowsRuntimeSystemExtensions].GetMethods() |
  Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation*' } |
  Select-Object -First 1
function Invoke-WinRT($methodName, $argument) {
  $method = $ucv.GetMethods() | Where-Object { $_.Name -eq $methodName } | Select-Object -First 1
  $resultType = $method.ReturnType.GetGenericArguments()[0]
  $ofOne = $ext.MakeGenericMethod($resultType)
  $operation = if ($null -eq $argument) { $method.Invoke($null, @()) } else { $method.Invoke($null, @($argument)) }
  return $ofOne.Invoke($null, @($operation))
}
`;

const AVAILABILITY_SCRIPT = WINRT_PRELUDE + `
$task = Invoke-WinRT 'CheckAvailabilityAsync' $null
if (-not $task.Wait(15000)) { 'TIMEOUT' | Set-Content '__OUT__'; exit 0 }
$task.Result.ToString() | Set-Content '__OUT__'
} catch { ('ERROR:' + $_.Exception.Message) | Set-Content '__OUT__' }
`;

const VERIFY_SCRIPT = WINRT_PRELUDE + `
$task = Invoke-WinRT 'RequestVerificationAsync' '__MESSAGE__'
if (-not $task.Wait(120000)) { 'TIMEOUT' | Set-Content '__OUT__'; exit 0 }
$task.Result.ToString() | Set-Content '__OUT__'
} catch { ('ERROR:' + $_.Exception.Message) | Set-Content '__OUT__' }
`;

/* DPAPI: seal a string to this Windows user, so a Hello unlock can hand back
   the vault password setup chose to keep — the desktop equivalent of the
   Keystore seal on Android. The payload travels as base64 in __MESSAGE__ (the
   placeholder runScript already escapes), never as raw text in the script. */
const SEAL_SCRIPT = `
Add-Type -AssemblyName System.Security
$plain = [Convert]::FromBase64String('__MESSAGE__')
$sealed = [System.Security.Cryptography.ProtectedData]::Protect($plain, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
[Convert]::ToBase64String($sealed) | Set-Content '__OUT__'
`;

const UNSEAL_SCRIPT = `
Add-Type -AssemblyName System.Security
$sealed = [Convert]::FromBase64String('__MESSAGE__')
$plain = [System.Security.Cryptography.ProtectedData]::Unprotect($sealed, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
[Text.Encoding]::UTF8.GetString($plain) | Set-Content '__OUT__' -Encoding UTF8
`;

/* Only answers on Windows; the renderer asks before it offers the button. */
function register(options) {
  const { ipcMain } = options;

  ipcMain.handle('moneta:biometric-availability', () => {
    if (process.platform !== 'win32') return { state: 'unsupported' };
    return runScript(AVAILABILITY_SCRIPT).then((text) => ({
      state: mapAvailability(text),
      error: String(text).indexOf('ERROR:') === 0 ? String(text).slice(6, 200) : undefined,
    })).catch((error) => ({ state: 'unavailable', error: String((error && error.message) || error) }));
  });

  ipcMain.handle('moneta:biometric-verify', (_event, payload) => {
    if (process.platform !== 'win32') return { verified: false, reason: 'unsupported' };
    const message = String((payload && payload.message) || 'Unlock Moneta').replace(/'/g, "''");
    return runScript(VERIFY_SCRIPT, message)
      .then((text) => {
        if (text === 'Verified') return { verified: true };
        if (text === 'TIMEOUT') return { verified: false, reason: 'timeout' };
        if (String(text).indexOf('ERROR:') === 0) return { verified: false, reason: String(text).slice(6, 200) };
        return { verified: false, reason: mapVerify(text) };
      })
      .catch((error) => ({ verified: false, reason: String((error && error.message) || error) }));
  });

  ipcMain.handle('moneta:seal-secret', (_event, payload) => {
    if (process.platform !== 'win32') return { sealed: '' };
    const text = String((payload && payload.text) || '');
    if (!text) return { sealed: '' };
    const b64 = Buffer.from(text, 'utf8').toString('base64');
    return runScript(SEAL_SCRIPT, b64)
      .then((sealed) => ({ sealed: String(sealed || '').trim() }))
      .catch(() => ({ sealed: '' }));
  });

  ipcMain.handle('moneta:unseal-secret', (_event, payload) => {
    if (process.platform !== 'win32') return { text: '' };
    const sealed = String((payload && payload.sealed) || '').trim();
    if (!sealed) return { text: '' };
    return runScript(UNSEAL_SCRIPT, sealed)
      .then((text) => ({ text: String(text || '') }))
      .catch(() => ({ text: '' }));
  });
}

/* The WinRT enum names as Windows reports them, mapped to the four states the
   web layer acts on. 'NotConfiguredForUser' is the common one: no Hello PIN. */
function mapAvailability(text) {
  switch (text) {
    case 'Available': return 'available';
    case 'DeviceBusy': return 'unavailable';
    case 'DeviceNotPresent': return 'none';
    case 'DisabledByPolicy': return 'none';
    case 'NotConfiguredForUser': return 'not-enrolled';
    default: return 'unavailable';
  }
}

function mapVerify(text) {
  switch (text) {
    case 'Canceled': return 'cancelled';
    case 'DeviceBusy': return 'busy';
    case 'RetryLimitExceeded': return 'retries';
    case 'NotConfiguredForUser': return 'not-enrolled';
    default: return 'failed';
  }
}

/* A temp script file and a temp output file: the shell is a child process, so
   the answer travels through disk rather than through a window nobody sees. */
function runScript(body, message) {
  return new Promise((resolve, reject) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moneta-hello-'));
    const out = path.join(dir, 'result.txt');
    const script = path.join(dir, 'ask.ps1');
    /* The message is reader-supplied, so it is escaped the way PowerShell
       itself expects: a single quote doubled, and its own two metacharacters
       backticked, so a stray dollar sign cannot change what is asked. */
    const safeMessage = String(message == null ? 'Unlock Moneta' : message)
      .replace(/'/g, "''").replace(/[`$]/g, '`$&');
    /* __OUT__ is a real path on this machine, so it is substituted first and by
     value — never the other way round, or the message text would have to be
     escaped through PowerShell itself. */
    const scriptText = body
      .replace(/__OUT__/g, out.replace(/\\/g, '\\\\'))
      .replace(/__MESSAGE__/g, safeMessage);
    fs.writeFileSync(script, scriptText, 'utf8');
    execFile('powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', script],
      { timeout: 130000, windowsHide: true },
      (error, stdout, stderr) => {
        let text = '';
        try { text = fs.existsSync(out) ? fs.readFileSync(out, 'utf8').trim() : ''; } catch (e) { /* no file */ }
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* temp only */ }
        if (!text && error) {
          const detail = String((stderr || '').trim() || error.message || error).slice(0, 200);
          reject(new Error(detail)); return;
        }
        resolve(text);
      });
  });
}

module.exports = { register };