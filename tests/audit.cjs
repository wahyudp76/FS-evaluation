// Regression tests for parsing and sync identity. Run: node tests/audit.cjs
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const store = new Map();
const context = { console, performance, Intl, URLSearchParams, setTimeout, clearTimeout,
  localStorage: {getItem:k => store.get(k) || null, setItem:(k,v) => store.set(k,v)},
  window: {matchMedia: () => ({matches:false}), addEventListener() {}},
  document: {addEventListener(){}, querySelector(){return null}, querySelectorAll(){return []}},
  navigator: {} };
vm.createContext(context);
vm.runInContext(fs.readFileSync('app.js','utf8'), context);
const run = code => vm.runInContext(code, context);
const wrap = rows => 'google.visualization.Query.setResponse(' + JSON.stringify({table:{rows}}) + ');';
context.exact = wrap([{c:[{v:18.5}]},{c:[null]},{c:[{v:0}]}]);
assert.equal(run('parseExactColumn(exact)'), '18.5,,0');
assert.notEqual(run("payloadSignature('csv','dates','index','18')"),run("payloadSignature('csv','dates','index','18.5')"));
assert.notEqual(run("payloadSignature('csv','2026','index','18')"),run("payloadSignature('csv','2027','index','18')"));
const head = ['R Bulan','Date','Wilayah','Lokasi','Engine','Irigator','Jenis Irigator','Plan Time','Luas Siram','Kecepatan Rata-rata','Tebal Siram','Prepare Time','Operating Time','Biaya Total'];
const row = (wil, loc, op) => ['Okt','27-Okt',wil,loc,'SPC01','ITI01','ITI','11','1','30','18','1',op,'100'];
context.csv = [head,row('AW1','A','19'),row('AW2','A','10'),row('','A','5'),row('AW1','B','4'),row('','B','3')].map(a=>a.join(',')).join('\n');
context.overlay = '18.5,10,5,4,3';
run('globalThis.result = buildRows(csv, null, overlay)');
assert.equal(context.result[0].operatingTime,18.5);
assert.equal(context.result[2].wilayah,'');
assert.equal(context.result[4].wilayah,'AW1');
context.overlay = ',10,5,4,3';
run('globalThis.result = buildRows(csv, null, overlay)');
assert.equal(context.result[0].operatingTime,19);
// Header moves Operating Time away from M: reject positional overlay.
const swapped = head.slice(); [swapped[12],swapped[13]]=[swapped[13],swapped[12]];
const moved = row('AW1','C','19'); [moved[12],moved[13]]=[moved[13],moved[12]];
context.csv = [swapped,moved].map(a=>a.join(',')).join('\n'); context.overlay='999';
run('globalThis.result = buildRows(csv, null, overlay)');
assert.equal(context.result[0].operatingTime,19);
console.log('OK: exact values, payload signatures, ambiguous locations, shifted column');
// Compare the full bundled CSV with an independent Python CSV reader. This checks
// fixture parity, not the live spreadsheet or the optional unrounded JSON overlay.
const {execFileSync} = require('node:child_process');
const py = `import csv,json
from decimal import Decimal
with open('assets/sample-data.csv',encoding='utf-8',newline='') as f:
 rows=list(csv.DictReader(f))
def n(s):
 s=(s or '0').replace('Rp','').replace('.','').replace(',','.').strip()
 try: return Decimal(s or '0')
 except: return Decimal(0)
print(json.dumps({'rows':len(rows),'area':float(sum(n(x['Luas Siram']) for x in rows)),'solar':float(sum(n(x['Solar Terpakai (ltr)']) for x in rows))}))`;
const expected = JSON.parse(execFileSync('python3',['-c',py],{encoding:'utf8'}));
context.csv=fs.readFileSync('assets/sample-data.csv','utf8');
run('globalThis.result=buildRows(csv,null,null)');
const close = (a,b) => assert.ok(Math.abs(a-b)<1e-5, `${a} != ${b}`);
assert.equal(context.result.length,expected.rows);
close(context.result.reduce((a,r)=>a+r.luasSiram,0),expected.area);
close(context.result.reduce((a,r)=>a+r.solarTerpakai,0),expected.solar);
console.log(`OK: ${expected.rows} fixture rows, area and diesel totals agree with independent CSV reader`);
