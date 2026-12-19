// Verifies cold-load critical path: large ZPAS637 CSV is returned before optional overlays finish.
// Run: node tests/sheets-loader.cjs
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const stored = new Map();
const requested = [];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const csv = `Date,Wilayah\n${'2026-11-29,AW11\n'.repeat(100)}`;
const response = text => ({ ok: true, text: async () => text });
const context = {
  console, performance, Intl, URL, URLSearchParams, AbortController, AbortSignal,
  setTimeout, clearTimeout,
  localStorage: { getItem: key => stored.get(key) || null, setItem: (key, value) => stored.set(key, value) },
  window: { __pgCsvEarly: null, matchMedia: () => ({ matches: false }), addEventListener() {} },
  document: { addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; } },
  navigator: {},
  fetch: async input => {
    const url = String(input);
    requested.push(url);
    const parsed = new URL(url);
    const sheet = parsed.searchParams.get('sheet');
    if (parsed.searchParams.get('tqx') === 'out:csv' && sheet === 'ZPAS637') return response(csv);
    if (parsed.searchParams.get('tqx') === 'out:csv' && sheet === 'Index Solar') { await delay(250); return response('Index Solar\n' + 'x'.repeat(1100)); }
    await delay(250);
    if (parsed.searchParams.get('tq') === 'select M') return response('google.visualization.Query.setResponse({"table":{"rows":[{"c":[{"v":1}]}]}});');
    return response('google.visualization.Query.setResponse({"table":{"rows":[{"c":[{"v":2026},{"v":10}]}]}});');
  }
};
vm.createContext(context);
vm.runInContext(fs.readFileSync('app.js', 'utf8'), context);
(async () => {
  const started = Date.now();
  const payload = await vm.runInContext('fetchPayload()', context);
  const elapsed = Date.now() - started;
  assert.equal(payload.csv, csv);
  assert.ok(elapsed < 200, `critical CSV path waited for optional calls (${elapsed}ms)`);
  assert.ok(payload.overlays && payload.overlays.index && payload.overlays.dates && payload.overlays.exact);
  assert.ok(requested.every(url => url.startsWith('https://docs.google.com/spreadsheets/')));
  assert.equal(requested.some(url => url.includes('supabase.co')), false);
  const [index, dates, exact] = await Promise.all(Object.values(payload.overlays));
  assert.ok(index && dates && exact);
  assert.ok(Date.now() - started >= 200, 'fixture overlay calls should be slower than the critical path');
  console.log(`OK: direct Google Sheets load returned primary CSV in ${elapsed}ms; optional overlays completed asynchronously`);
})().catch(error => { console.error(error); process.exitCode = 1; });
