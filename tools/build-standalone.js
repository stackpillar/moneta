/* Build a single-file, double-clickable Moneta.html.
   Inlines every stylesheet and script so the app runs from any folder with no server. */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const appEntry = path.join(ROOT, 'app.html');
const indexPath = fs.existsSync(appEntry) ? appEntry : path.join(ROOT, 'index.html');
let html = fs.readFileSync(indexPath, 'utf8');

html = html.replace(/<link rel="stylesheet" href="([^"]+)">/g, (match, href) => {
  const file = path.join(ROOT, href);
  if (!fs.existsSync(file)) throw new Error(`Missing stylesheet: ${href}`);
  return `<style>\n${fs.readFileSync(file, 'utf8')}\n</style>`;
});

html = html.replace(/<script src="([^"]+)"><\/script>/g, (match, src) => {
  const file = path.join(ROOT, src);
  if (!fs.existsSync(file)) throw new Error(`Missing script: ${src}`);
  const code = fs.readFileSync(file, 'utf8').replace(/<\/script/gi, '<\\/script');
  return `<script>\n${code}\n</script>`;
});

html = html.replace('<title>Moneta · Personal finance</title>', '<title>Moneta · Personal finance</title>\n  <meta name="application-name" content="Moneta">');
html = html.replace('</head>', `  <style>
    /* standalone: hide the browser's file context, keep the app canvas */
    html { background: #F4F7FA; }
  </style>
</head>`);

const out = path.join(ROOT, 'Moneta.html');
fs.writeFileSync(out, html, 'utf8');
const kb = (fs.statSync(out).size / 1024).toFixed(0);
console.log(`Wrote ${out} (${kb} KB)`);
