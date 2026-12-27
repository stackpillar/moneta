/**
 * Moneta — native file saving.
 *
 * On the web and desktop, a Blob + anchor download is the right tool. Inside
 * the phone apps it is not: a WebView has no download manager behind the
 * anchor, so the tap politely does nothing while the UI claims success.
 * There, files are handed to the native side — the app's own MonetaFiles
 * plugin on Android (writes to the Downloads folder, opens/shares/prints
 * natively), or Capacitor's Filesystem + Share where that is what is
 * registered (the iOS build). A save resolves only once the file is
 * confirmed on disk; callers toast “downloaded” from that point, never
 * before.
 */
window.M = window.M || {};
(function (M) {
  'use strict';

  function cap() { return window.Capacitor || null; }
  function isNative() {
    const c = cap();
    return !!(c && c.isNativePlatform && c.isNativePlatform());
  }
  function customPlugin() {
    const c = cap();
    const p = c && c.Plugins && c.Plugins.MonetaFiles;
    return p && typeof p.save === 'function' ? p : null;
  }
  function fsPlugin() {
    const c = cap();
    const p = c && c.Plugins && c.Plugins.Filesystem;
    return p && typeof p.writeFile === 'function' ? p : null;
  }
  function sharePlugin() {
    const c = cap();
    const p = c && c.Plugins && c.Plugins.Share;
    return p && typeof p.share === 'function' ? p : null;
  }

  async function toBytes(content) {
    if (content instanceof Blob) return new Uint8Array(await content.arrayBuffer());
    if (content instanceof Uint8Array) return content;
    if (content instanceof ArrayBuffer) return new Uint8Array(content);
    return new TextEncoder().encode(String(content == null ? '' : content));
  }
  function toBase64(bytes) {
    let bin = '';
    const CH = 8192;
    for (let i = 0; i < bytes.length; i += CH) {
      bin += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + CH)));
    }
    return btoa(bin);
  }

  async function save(name, content, mime) {
    const bytes = await toBytes(content);
    const base64 = toBase64(bytes);
    const custom = customPlugin();
    if (custom) {
      const res = await custom.save({ name, base64, mime: mime || '' });
      return { path: res.path, label: res.label || res.path, bytes: res.bytes != null ? res.bytes : bytes.length };
    }
    const fs = fsPlugin();
    if (fs) {
      const res = await fs.writeFile({ path: name, data: base64, directory: 'DOCUMENTS' });
      const uri = res.uri || res.path || name;
      return { path: uri, label: `Documents/${name}`, bytes: bytes.length };
    }
    throw new Error('No native file storage is available in this build');
  }

  async function open(path) {
    const custom = customPlugin();
    if (custom && custom.open) { await custom.open({ path }); return; }
    /* No direct opener registered (iOS): the share sheet's viewer apps are
       the open path there. */
    await share(path, 'Open with…');
  }
  async function share(path, title) {
    const custom = customPlugin();
    if (custom && custom.share) { await custom.share({ path, title: title || 'Share file' }); return; }
    const sh = sharePlugin();
    if (sh) { await sh.share({ title: title || 'Share file', url: path }); return; }
    throw new Error('Sharing is not available in this build');
  }
  async function print(name) {
    const custom = customPlugin();
    if (custom && custom.print) { await custom.print({ name: name || 'Moneta report' }); return true; }
    return false;
  }

  M.NativeFiles = { isNative, save, open, share, print };
})(window.M);
