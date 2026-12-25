/* Preload that records every page error with its stack. */
'use strict';
window.addEventListener('error', (event) => {
  const info = {
    message: String(event.message),
    source: String(event.filename || ''),
    line: event.lineno,
    column: event.colno,
    stack: String((event.error && event.error.stack) || 'no stack'),
  };
  (window.__monetaErrors = window.__monetaErrors || []).push(info);
  console.log('PAGE ERROR ' + JSON.stringify(info));
});