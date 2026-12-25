/* Replaces the theme palette block with six visually distinct ones.
   Each theme now also defines its own background "glow" so the page texture
   differs, not just the accent colour. */
'use strict';
const fs = require('fs');
const p = 'D:/opencode/money-app/assets/styles.css';
let s = fs.readFileSync(p, 'utf8');

const startMarker = '/* 1 · Midnight Navy (default) */';
const endMarker = '/* The dark theme needs the light art direction painted back in. */';
const start = s.indexOf(startMarker);
const end = s.indexOf(endMarker);
if (start < 0 || end < 0 || end <= start) {
  console.log('theme block markers not found');
  process.exit(1);
}

const themes = `/* ==========================================================================
   Themes — every palette is one block of CSS variables, so switching theme is
   a single attribute on <html> and the whole app follows. Each one also sets
   its own background glow, so the texture of the page changes with the colour
   rather than six near-identical pale greys.
   ========================================================================== */
:root {
  --shadow: 0 1px 2px rgba(16, 24, 40, .04), 0 10px 30px -18px rgba(16, 24, 40, .25);
  --shadow-lg: 0 24px 50px -30px rgba(16, 24, 40, .45);
  /* Overridden per theme: the two washes behind the page. */
  --glow-a: rgba(14, 159, 154, .07);
  --glow-b: rgba(124, 92, 252, .045);
}

/* 1 · Midnight Navy — cool, calm, the fintech default. */
html[data-theme="navy"] {
  --bg: #EDF3F9; --surface: #FFFFFF; --surface-2: #F5F9FC;
  --ink: #0F1E33; --muted: #64798F; --line: #DCE6F0;
  --navy: #0C1C33; --navy-2: #16345C;
  --teal: #0B93A8; --teal-dark: #076E80; --teal-soft: #DDF3F7;
  --orange: #EE8A3C; --green: #1E9E5E; --red: #DC3F4B; --purple: #6A4FD6; --amber: #E8B93A;
  --glow-a: rgba(11, 147, 168, .10);
  --glow-b: rgba(106, 79, 214, .05);
}

/* 2 · Ivory — warm paper, copper accents, an editorial feel. */
html[data-theme="ivory"] {
  --bg: #FAF4EA; --surface: #FFFDF9; --surface-2: #F7F0E4;
  --ink: #2A2115; --muted: #8A7658;
  --line: #EADCC9;
  --navy: #241B10; --navy-2: #4A3620;
  --teal: #B5732A; --teal-dark: #8E5718; --teal-soft: #F8EBD8;
  --orange: #D2822E; --green: #3F8452; --red: #BE4138; --purple: #7E5AA8; --amber: #D9A233;
  --glow-a: rgba(181, 115, 42, .09);
  --glow-b: rgba(126, 90, 168, .04);
}

/* 3 · Forest — sage and deep green, quiet and grounded. */
html[data-theme="forest"] {
  --bg: #EAF3EC; --surface: #FFFFFF; --surface-2: #F1F8F3;
  --ink: #10241B; --muted: #5B7869; --line: #D6E7DC;
  --navy: #0C2419; --navy-2: #173D2A;
  --teal: #0E8F63; --teal-dark: #076745; --teal-soft: #D8F0E4;
  --orange: #DD8430; --green: #179253; --red: #C9423C; --purple: #61549F; --amber: #D9A93A;
  --glow-a: rgba(14, 143, 99, .10);
  --glow-b: rgba(97, 84, 159, .04);
}

/* 4 · Plum — lavender paper, violet accents, premium. */
html[data-theme="plum"] {
  --bg: #F3EEFA; --surface: #FFFFFF; --surface-2: #F8F3FC;
  --ink: #1E1733; --muted: #6B6089; --line: #E4DAF2;
  --navy: #1A1230; --navy-2: #372564;
  --teal: #6A46D6; --teal-dark: #5232B4; --teal-soft: #EAE2FC;
  --orange: #E27E3E; --green: #1B9A62; --red: #D43F63; --purple: #8250F0; --amber: #E3B23C;
  --glow-a: rgba(106, 70, 214, .09);
  --glow-b: rgba(226, 126, 62, .045);
}

/* 5 · Slate — blue-grey and precise, a corporate calm. */
html[data-theme="slate"] {
  --bg: #E9EEF4; --surface: #FFFFFF; --surface-2: #F2F6FA;
  --ink: #101922; --muted: #586675; --line: #D5DEE8;
  --navy: #0E1720; --navy-2: #1E3346;
  --teal: #1F66C9; --teal-dark: #154A98; --teal-soft: #DCEBFA;
  --orange: #D0802F; --green: #248A5E; --red: #C93B45; --purple: #6154D6; --amber: #D3A238;
  --glow-a: rgba(31, 102, 201, .09);
  --glow-b: rgba(201, 59, 69, .035);
}

/* 6 · Obsidian — a true dark theme, cyan on near-black. */
html[data-theme="obsidian"] {
  --bg: #0E1216; --surface: #161C23; --surface-2: #1C242D;
  --ink: #E8EEF5; --muted: #8D9cad;
  --line: #28323D;
  --navy: #080C10; --navy-2: #131C25;
  --teal: #29C2C8; --teal-dark: #1E9BA1; --teal-soft: #14303A;
  --orange: #E28F4E; --green: #3BAE70; --red: #E85C63; --purple: #8E7BE8; --amber: #DFB44E;
  --glow-a: rgba(41, 194, 200, .10);
  --glow-b: rgba(142, 123, 232, .06);
}

`;

s = s.slice(0, start) + themes + s.slice(end);

/* The body wash now follows the theme instead of one fixed pair of colours. */
const oldBody = `background:
    radial-gradient(1100px 600px at 88% -10%, rgba(14, 159, 154, .07), transparent 60%),
    radial-gradient(900px 500px at 0% 100%, rgba(124, 92, 252, .045), transparent 60%),
    var(--bg);`;
const newBody = `background:
    radial-gradient(1100px 600px at 88% -10%, var(--glow-a), transparent 60%),
    radial-gradient(900px 500px at 0% 100%, var(--glow-b), transparent 60%),
    var(--bg);`;
if (s.includes(oldBody)) {
  s = s.replace(oldBody, newBody);
} else {
  console.log('WARNING: body background block not found — left unchanged');
}

fs.writeFileSync(p, s);
console.log('themes rewritten: 6 distinct palettes with per-theme page texture');