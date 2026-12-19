// Supabase read-model -> legacy parser parity test. Run: node tests/supabase-adapter.cjs
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const values = new Map();
const context = {
  console, performance, Intl, URL, URLSearchParams, AbortSignal, setTimeout, clearTimeout,
  localStorage: { getItem: key => values.get(key) || null, setItem: (key, value) => values.set(key, value) },
  window: { matchMedia: () => ({ matches: false }), addEventListener() {} },
  document: { addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; } },
  navigator: {}
};
vm.createContext(context);
vm.runInContext(fs.readFileSync('app.js', 'utf8'), context);
const run = code => vm.runInContext(code, context);

context.activity = {
  source_row_number: 2, source_snapshot_id: 4, month_label: 'Nov', activity_date: '2026-11-29',
  wilayah: 'AW11', lokasi: '137B', engine_code: 'DEC0033', irigator_code: 'BTI0037', jenis_irigator: 'BTI',
  plan_time_hours: '11', area_ha: '0.63', average_speed: '30', spray_thickness: '17', prepare_hours: '9',
  operating_hours: '3', waiting_hours: '0', repair_hours: '0', down_hours: '0', standby_hours: '0', off_hours: '0',
  total_operating_hours: '12', total_available_hours: '12', total_time_hours: '12', availability_pct: '100',
  utilization_pct: '25', water_m3: '110', diesel_liters: '29', diesel_cost: '313029', labor_cost: '400891',
  equipment_cost: '330699', total_cost: '1044619', cost_per_ha: '1658125', kwh: '0', ha_per_day: '0.63',
  ha_per_hour: '0.21', diesel_liters_per_hour: '9.6666666667', diesel_liters_per_ha: '46.0317460317',
  jenis_engine: 'DEC', source_lokasi: '137B', source_irigator: 'BTI0037', power_engine: '220'
};
context.indexRow = {
  source_row_number: 2, source_snapshot_id: 3, engine_code: 'DEC0004', jenis_engine: 'DEC', activity_date: '2026-08-20',
  wilayah: 'AW08', lokasi: '112A', irigator_code: 'ITI0186', jenis_irigator: 'ITI', diesel_liters: 170,
  operating_hours: 13, liters_per_hour_sheet: 13.0769230769, calibration_liters_per_hour: 16,
  justification_sheet: 'Hemat', deviation_liters_per_hour_sheet: -2.9230769231, difference_text: '3 Liter', reason_text: ' Aman'
};
// Match PostgREST's JSON types: numeric database columns arrive as JavaScript numbers.
for (const key of ['plan_time_hours','area_ha','average_speed','spray_thickness','prepare_hours','operating_hours',
  'waiting_hours','repair_hours','down_hours','standby_hours','off_hours','total_operating_hours','total_available_hours',
  'total_time_hours','availability_pct','utilization_pct','water_m3','diesel_liters','diesel_cost','labor_cost',
  'equipment_cost','total_cost','cost_per_ha','kwh','ha_per_day','ha_per_hour','diesel_liters_per_hour',
  'diesel_liters_per_ha','power_engine']) context.activity[key] = Number(context.activity[key]);
run('globalThis.csvActivities = activitiesToCsv([activity]); globalThis.parsedActivities = buildRows(csvActivities, null, null);');
assert.equal(context.parsedActivities.length, 1);
assert.match(context.csvActivities, /"0,63"/);
assert.match(context.csvActivities, /"46,0317460317"/);
assert.equal(run('dqRingkasan.total'), 0, 'Supabase decimals must not be reported as malformed sheet values');
assert.equal(run('csvSerializeSupabaseValue(1e-7)'), '"0,0000001"');
assert.equal(context.parsedActivities[0].engine, 'DEC0033');
assert.equal(context.parsedActivities[0].wilayah, 'AW11');
assert.equal(context.parsedActivities[0].date.toISOString().slice(0, 10), '2026-11-29');
assert.equal(context.parsedActivities[0].operatingTime, 3);
assert.equal(context.parsedActivities[0].solarTerpakai, 29);
assert.equal(context.parsedActivities[0].biayaTotal, 1044619);
assert.ok(Math.abs(context.parsedActivities[0].solarPerHa - 46.0317460317) < 1e-10);
run('globalThis.csvIndex = solarIndexToCsv([indexRow]); globalThis.parsedIndex = parseIndexSolar(csvIndex);');
assert.equal(context.parsedIndex.length, 1);
assert.equal(context.parsedIndex[0].engine, 'DEC0004');
assert.equal(context.parsedIndex[0].date.toISOString().slice(0, 10), '2026-08-20');
assert.equal(context.parsedIndex[0].solar, 170);
assert.equal(context.parsedIndex[0].selisih, 3);
assert.match(context.csvIndex, /"13,0769230769"/);
assert.equal(run('dqRingkasan.total'), 0, 'Supabase decimal strings must not create index audit findings');

// Pagination keeps snapshot filters and overlaps page requests to reduce round trips.
(async () => {
const requestedOffsets = [];
let concurrentRequests = 0;
let maxConcurrentRequests = 0;
context.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  const publicKey = run('SUPABASE_PUBLISHABLE_KEY');
  assert.equal(init.headers.apikey, publicKey);
  assert.equal(init.headers.Authorization, `Bearer ${publicKey}`);
  assert.equal(url.searchParams.get('source_snapshot_id'), 'eq.44');
  const rowFilters = url.searchParams.getAll('source_row_number');
  assert.equal(rowFilters.length, 2);
  const startRow = Number(rowFilters[0].split('.')[1]);
  const endRow = Number(rowFilters[1].split('.')[1]);
  const offset = startRow - 2;
  assert.equal(endRow - startRow, 1000);
  requestedOffsets.push(startRow);
  concurrentRequests++;
  maxConcurrentRequests = Math.max(maxConcurrentRequests, concurrentRequests);
  await new Promise(resolve => setTimeout(resolve, 2));
  concurrentRequests--;
  return {
    ok: true,
    json: async () => Array.from({ length: Math.max(0, Math.min(1000, 2501 - offset)) }, (_, i) => ({ source_row_number: offset + i + 2 }))
  };
};
const pages = await run("fetchSupabaseTable('irrigation_activities', 44)");
assert.equal(pages.length, 2501);
assert.deepEqual(Array.from(pages, row => row.source_row_number), Array.from({ length: 2501 }, (_, i) => i + 2));
assert.ok(maxConcurrentRequests > 1, 'page fetches should overlap');
assert.deepEqual(requestedOffsets, [2, 1002, 2002, 3002, 4002]);

// Minimal IndexedDB test double verifies last-good snapshot persistence and recovery.
const localSnapshots = new Map();
const fakeDb = {
  objectStoreNames: { contains: name => name === 'snapshots' },
  close() {},
  transaction() {
    const tx = {};
    tx.objectStore = () => ({
      get(key) {
        const request = {};
        queueMicrotask(() => { request.result = localSnapshots.get(key); request.onsuccess?.(); queueMicrotask(() => tx.oncomplete?.()); });
        return request;
      },
      put(value) { localSnapshots.set(value.key, value); queueMicrotask(() => tx.oncomplete?.()); },
      clear() { localSnapshots.clear(); queueMicrotask(() => tx.oncomplete?.()); }
    });
    return tx;
  }
};
context.indexedDB = { open() { const request = {}; queueMicrotask(() => { request.result = fakeDb; request.onsuccess?.(); }); return request; } };
localSnapshots.set('latest', { key: 'latest', signature: 'supabase:old', activityCsv: 'old-dot-decimal-cache', indexCsv: null, ts: 122 });
const stale = await run('readSupabaseSnapshotCache()');
assert.equal(stale, null, 'pre-fix IndexedDB snapshot must be ignored');
await run("writeSupabaseSnapshotCache({ signature: 'supabase:44:45', activityCsv: 'activities', indexCsv: 'index', ts: 123 })");
const cached = await run('readSupabaseSnapshotCache()');
assert.equal(cached.activityCsv, 'activities');
assert.equal(cached.indexCsv, 'index');
assert.equal(cached.signature, 'supabase:44:45');
await run('clearSupabaseSnapshotCache()');
assert.equal(localSnapshots.size, 0);
console.log('OK: Supabase pagination, last-good IndexedDB cache, and view adapters');
})().catch(error => { console.error(error); process.exitCode = 1; });
