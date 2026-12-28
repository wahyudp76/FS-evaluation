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
// Every detail header must map to the same real field as DETAIL_COLS (not sheet positions).
const html = fs.readFileSync('index.html','utf8');
const tableStart = html.indexOf('<table class="w-full text-left text-[12px]">', html.indexOf('id="tab-data"'));
const tableHead = html.slice(tableStart, html.indexOf('</thead>', tableStart));
const htmlSortKeys = [...tableHead.matchAll(/<th\b[^>]*data-sort="([^"]+)"/g)].map(m=>m[1]);
const detailSortKeys = run('JSON.stringify(DETAIL_COLS.map(c => c.s))');
assert.deepEqual(htmlSortKeys, JSON.parse(detailSortKeys));
assert.equal(htmlSortKeys.length, 37);
console.log('OK: all 37 detail-table sort headers map to the matching data field');
// PWA shortcuts must resolve to an actual dashboard tab, not an obsolete hash.
const manifest = JSON.parse(fs.readFileSync('manifest.json','utf8'));
for (const shortcut of manifest.shortcuts || []) {
  const hash = new URL(shortcut.url, 'https://example.invalid/').hash.slice(1);
  assert.ok(html.includes('id="tabbtn-' + hash + '"'), `shortcut ${shortcut.name} has invalid tab hash: ${hash}`);
}
console.log('OK: PWA shortcuts target existing dashboard tabs');
// Audit-status copy must distinguish dashboard fallback from a sheet repair.
const appSource = fs.readFileSync('app.js','utf8');
const swSource = fs.readFileSync('sw.js','utf8');
const appVersion = html.match(/<meta name="app-version" content="v([^\"]+)"/)?.[1];
const swVersion = swSource.match(/const VERSION = 'v([^']+)'/)?.[1];
assert.ok(appVersion, 'HTML must declare the app version');
assert.equal(swVersion, appVersion, 'service-worker cache version must match app version');
assert.equal(html.split(`app.js?v=${appVersion}`).length - 1, 2, 'preload and app script cache-bust versions must match');
assert.match(appSource, new RegExp('v' + appVersion + ' —'));
assert.deepEqual(JSON.parse(run(`JSON.stringify([
  _dqStatusPenanganan({autoHealed:false,autoHealedDesc:'Data wajib tidak terisi'}),
  _dqStatusPenanganan({autoHealed:'Tetap dimuat dengan penandaan anomali batas wajar.',autoHealedDesc:'Tetap dimuat dengan penandaan anomali batas wajar.'}),
  _dqStatusPenanganan({autoHealed:true,autoHealedDesc:'Dinilai sebagai 0 oleh parser.'})
])`)),[
  {label:'Perlu perbaikan sheet',cls:'bg-amber-100 text-amber-800'},
  {label:'Ditandai; nilai asli dipakai',cls:'bg-purple-100 text-purple-800'},
  {label:'Fallback dashboard; sheet tetap',cls:'bg-sky-100 text-sky-800'}
]);
assert.doesNotMatch(appSource, /100% Auto-healed di Dashboard|Seluruh data telah di-autoheal oleh dashboard|seluruh metrik KPI, chart, dan analisa biaya tetap 100% akurat/);
assert.match(appSource,/Spreadsheet sumber tidak diubah/);
assert.doesNotMatch(appSource,/Mulai Dicatat Okt 2026/);
assert.match(appSource,/Belum tercatat/);
assert.doesNotMatch(appSource, /scheduleIdlePrefetch/);
assert.match(appSource, /raf\(\(\)=>\{\s*renderTab\(tab\);/);
assert.match(appSource, /async function refreshIndexSolarIfChanged\(\)/);
assert.match(appSource, /await refreshIndexSolarIfChanged\(\);/);
assert.doesNotMatch(appSource.slice(appSource.indexOf('async function fetchProbeSig'), appSource.indexOf('function fingerprint')), /INDEX_URL/);
assert.match(appSource, /const FULL_REFRESH_MS = 30 \* 60 \* 1000/);
console.log('OK: inactive tabs stay deferred; Index Solar check is separate and historical refresh remains bounded');
// Scroll-to-top control appears after scrolling and honors reduced-motion preferences.
const topState = { visible:false, attributes:{}, handlers:{} };
const topButton = {
  classList:{ toggle(name,value){ if(name==='is-visible') topState.visible=value; } },
  setAttribute(name,value){ topState.attributes[name]=value; },
  addEventListener(name,handler){ topState.handlers[name]=handler; }, tabIndex:-1
};
context.document.getElementById = id => id === 'scrollToTopBtn' ? topButton : null;
let pendingFrames=[], scrollHandler=null, scrollRequest=null, reduceMotion=false;
Object.assign(context.window,{
  scrollY:0, requestAnimationFrame:cb=>{pendingFrames.push(cb);return pendingFrames.length;},
  addEventListener:(name,handler)=>{if(name==='scroll')scrollHandler=handler;},
  scrollTo:options=>{scrollRequest=options;},
  matchMedia:()=>({matches:reduceMotion})
});
run('initScrollToTop()');
assert.equal(topState.visible,false); assert.equal(topButton.tabIndex,-1);
context.window.scrollY=500; scrollHandler(); pendingFrames.shift()();
assert.equal(topState.visible,true); assert.equal(topState.attributes['aria-hidden'],'false'); assert.equal(topButton.tabIndex,0);
topState.handlers.click(); assert.deepEqual(JSON.parse(JSON.stringify(scrollRequest)),{top:0,behavior:'smooth'});
reduceMotion=true; topState.handlers.click(); assert.equal(scrollRequest.behavior,'auto');
console.log('OK: scroll-to-top visibility, activation, and reduced-motion behavior');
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
// Current production headers use Ltr/Jam and Ltr/Ha, not Solar Ltr/jam/Ha.
const liveHead = ['R Bulan','Date','Wilayah','Lokasi','Engine','Irigator','Jenis Irigator','Plan Time','Luas Siram','Kecepatan Rata-rata','Tebal Siram','Prepare Time','Operating Time','Solar Terpakai (ltr)','Ltr/Jam','Ltr/Ha'];
const liveRow = ['Nov','29-Nov','AW11','137B','DEC0033','BTI0037','BTI','11','0,63','30','17','9','3','29','9,67','46,03'];
const csvField = x => '"'+x.replaceAll('"','""')+'"';
context.csv=[liveHead,liveRow].map(r=>r.map(csvField).join(',')).join('\n');
run('globalThis.result=buildRows(csv,null,null)');
close(context.result[0].solarPerJam,29/3);
close(context.result[0].solarPerHa,29/0.63);
const cols=liveHead.map(label=>({label}));
const vals=liveRow.map((v,i)=>({v:i===1?'Date(2026,10,29)':([7,8,9,10,11,12,13,14,15].includes(i)?Number(v.replace(',','.')):v)}));
context.gviz='google.visualization.Query.setResponse('+JSON.stringify({table:{cols,rows:[{c:vals}]}})+');';
run('globalThis.result=parseGvizJSON(gviz)');
close(context.result[0].solarPerJam,9.67);
close(context.result[0].solarPerHa,46.03);
console.log('OK: current sheet solar ratio headers parsed by CSV and JSON');
// Real read-only source row from ZPAS637!A2:AM2 (39 columns; two reference fields are intentionally omitted from the 37-field UI).
const liveSourceHead = ['R Bulan','Date','Wilayah','Lokasi','Engine','Irigator','Jenis Irigator','Plan Time','Luas Siram','Kecepatan Rata-rata','Tebal Siram','Prepare Time','Operating Time','Waiting Time','Repair','Down Time','Standby','Off Time','Tot, Oper, Time','Total Avail','Total Time','% Availability','% Utilization','Air','Solar Terpakai (ltr)','Biaya Solar (Std)','Biaya Upah','Biaya Alat','Biaya Total','Rp/Ha','Kosumsi kWh','Ha/Hari','Ha/Jam','Ltr/Jam','Ltr/Ha','Jenis Engine','R Lokasi','R Irigator','Power Engine'];
const liveSourceRow = ['Nov','29-Nov','AW11','137B','DEC0033','BTI0037','BTI','11,00','0,63','30,00','17,00','9,00','3','0,00','0,00','0,00','0,00','0,00','12,00','12,00','12,00','100,00','25,00','110,00','29,00','Rp313.029','Rp400.891','Rp330.699','Rp1.044.619','Rp1.658.125','0,00','0,63','0,21','9,67','46,03','DEC','137B','BTI0037','220'];
context.csv = [liveSourceHead,liveSourceRow].map(r=>r.map(csvField).join(',')).join('\n');
run('globalThis.result=buildRows(csv,null,null)');
assert.equal(context.result.length,1);
assert.equal(context.result[0].date.getMonth(),10);
assert.equal(context.result[0].wilayah,'AW11');
assert.equal(context.result[0].powerEngine,'220');
assert.equal(context.result[0].kwhRecorded,true);
close(context.result[0].luasSiram,0.63); close(context.result[0].solarTerpakai,29);
close(context.result[0].biayaSolar,313029); close(context.result[0].biayaUpah,400891);
close(context.result[0].biayaAlat,330699); close(context.result[0].biayaTotal,1044619);
console.log('OK: live 39-column Sheets row maps into the dashboard fields and Indonesian currency/numbers parse correctly');
const blankKwhRow = [...liveSourceRow]; blankKwhRow[30] = '';
context.csv = [liveSourceHead,blankKwhRow].map(r=>r.map(csvField).join(',')).join('\n');
run('globalThis.blankKwhResult=buildRows(csv,null,null)');
assert.equal(context.blankKwhResult[0].kwh,0);
assert.equal(context.blankKwhResult[0].kwhRecorded,false);
assert.equal(run("EXPORT_COLS.find(c=>c[0]==='Kosumsi kWh')[1](blankKwhResult[0])"),'');
assert.equal(run("EXPORT_COLS.find(c=>c[0]==='Kosumsi kWh')[1](result[0])"),0);
assert.equal(run("detailCell(DETAIL_COLS.find(c=>c.s==='kwh'), blankKwhResult[0])"),'<span class="text-slate-300">—</span>');
assert.equal(run("detailCell(DETAIL_COLS.find(c=>c.s==='kwh'), result[0])"),'0,0');
console.log('OK: empty source kWh stays blank in details/export while a recorded zero remains zero');
// Non-SPE rows with kWh exist in the live sheet. They must not enter SPE metrics.
run(`filteredData = [
 {wilayah:'AW1',engine:'SPE001',jenisEngine:'SPE',kwh:100,kwhRecorded:true,operatingTime:10,luasSiram:5},
 {wilayah:'AW1',engine:'SPE002',jenisEngine:'SPE',kwh:0,kwhRecorded:false,operatingTime:30,luasSiram:15},
 {wilayah:'AW1',engine:'SPC001',jenisEngine:'SPC',kwh:200,operatingTime:20,luasSiram:10},
 {wilayah:'AW2',engine:'SPC002',jenisEngine:'SPC',kwh:300,operatingTime:30,luasSiram:15}
]; wilayahSort='totalKwh'; globalThis.stats=getWilayahStatsRaw();`);
assert.equal(context.stats.find(x=>x.wilayah==='AW1').speKwh,100);
assert.equal(context.stats.find(x=>x.wilayah==='AW1').totalKwh,300);
assert.equal(context.stats.find(x=>x.wilayah==='AW1').kwhPerJam,10);
assert.equal(context.stats.find(x=>x.wilayah==='AW1').speCount,2);
assert.equal(context.stats.find(x=>x.wilayah==='AW1').speKwhCount,1);
assert.equal(context.stats.find(x=>x.wilayah==='AW1').speKwhOperating,10);
assert.equal(context.stats.find(x=>x.wilayah==='AW1').kwhPerHa,20);
const nodes={'#speWilayahKpis':{innerHTML:''},'#speWilayahBody':{innerHTML:''}};
context.document.querySelector=s=>nodes[s]||null;
run('renderSpeWilayah(stats)');
assert.match(nodes['#speWilayahKpis'].innerHTML,/>100 </);
assert.doesNotMatch(nodes['#speWilayahBody'].innerHTML,/AW2/);
assert.match(nodes['#speWilayahBody'].innerHTML,/>100</);
assert.match(nodes['#speWilayahBody'].innerHTML,/Parsial \(1\/2 tercatat\)/);
assert.match(nodes['#speWilayahKpis'].innerHTML,/tercatat pada 1 dari 2 aktivitas SPE/);
console.log('OK: SPE kWh coverage excludes missing readings from intensity ratios and labels partial coverage');
// Read-only sheet reconciliation snapshot, 29 Nov 2026 (six rows).
// Reduced to KPI inputs; source aggregate independently queried from Sheets.
const snapshotHead = ['R Bulan','Date','Wilayah','Lokasi','Engine','Irigator','Jenis Irigator','Plan Time','Luas Siram','Kecepatan Rata-rata','Tebal Siram','Prepare Time','Operating Time','Air','Solar Terpakai (ltr)','Biaya Total','Ltr/Jam','Ltr/Ha','Jenis Engine'];
const snapshotRows = [
 ['AW11','137B','DEC0033','0,63','3','110','29','Rp1.044.619','9,67','46,03','DEC'],
 ['AW14','161H','DEC0027','0,90','3','150','38','Rp1.379.046','12,67','42,22','DEC'],
 ['AW14','161H','DEC0027','1,35','5','200','43','Rp1.765.948','8,60','31,85','DEC'],
 ['AW14','163C','DEC0025','1,50','5','200','52','Rp1.910.375','10,40','34,67','DEC'],
 ['AW14','163B','DEM0046','0,60','2','90','31','Rp697.352','15,50','51,67','DEM'],
 ['AW14','150A','SPC0226','0,60','4','130','16','Rp1.857.608','4,00','26,67','SPC']
].map(([wil,loc,eng,area,hours,water,fuel,cost,lh,lha,kind]) => ['Nov','29-Nov',wil,loc,eng,'ITI','ITI','11',area,'40','18','1',hours,water,fuel,cost,lh,lha,kind]);
context.csv=[snapshotHead,...snapshotRows].map(r=>r.map(csvField).join(',')).join('\n');
run('filteredData=buildRows(csv,null,null); globalThis.snapshot=calculateKPIsRaw()');
assert.equal(context.snapshot.totalRecords,6);
close(context.snapshot.totalLuasSiram,5.58);
close(context.snapshot.avgOperating*6,22);
close(context.snapshot.totalSolar,209);
close(context.snapshot.totalBiaya,8654948);
close(context.snapshot.totalAir,880);
console.log('OK: 29-Nov-2026 six-row sheet snapshot matches dashboard KPI calculations');
// Overlay completeness: grouped-date response counts must match the primary CSV month distribution.
context.dateOverlay = wrap([{c:[{v:2026},{v:10},{v:2}]}]);
context.monthCounts = Array(12).fill(0); context.monthCounts[10] = 2;
assert.ok(run('parseDatesJSON(dateOverlay, monthCounts)'));
context.monthCounts[10] = 3;
assert.equal(run('parseDatesJSON(dateOverlay, monthCounts)'), null);
console.log('OK: inconsistent month/year overlay coverage is rejected instead of applied');
// Saved filter presets are local-device state (not URL state) and round-trip the relevant filters.
run(`filters.start=parseLocalDate('2026-11-01'); filters.end=parseLocalDate('2026-11-30');
  filters.months=new Set([10]); filters.year='2026'; filters.wilayah=new Set(['AW1']);
  filters.jenisEngine=new Set(['SPE']); filters.powerEngine=new Set(['220']); filters.search='engine 7';
  globalThis.savedViewOk=saveCurrentView();`);
assert.equal(context.savedViewOk, true);
run(`filters.start=null; filters.end=null; filters.months.clear(); filters.year='all'; filters.wilayah.clear();
  filters.jenisEngine.clear(); filters.powerEngine.clear(); filters.search=''; globalThis.restoredViewOk=restoreSavedView();`);
assert.equal(context.restoredViewOk, true);
assert.deepEqual(JSON.parse(run('JSON.stringify(snapshotFilters())')), {
  start:'2026-11-01', end:'2026-11-30', months:[10], year:'2026', wilayah:['AW1'], jenisEngine:['SPE'], powerEngine:['220'], search:'engine 7'
});
assert.equal(store.has('pg2-saved-view-v1'), true);
console.log('OK: saved filter views round-trip from local storage without URL sharing');
// Export includes reproducible source/filter provenance in regular rectangular CSV columns.
context.exportHeader = run('buildExportCSV([]).split("\\r\\n")[0]');
for (const label of ['Ekspor dibuat (UTC)','Rentang tanggal filter','Filter aktif','Sumber data','Data diperbarui (UTC)']) {
  assert.ok(context.exportHeader.includes(label), `missing export metadata column: ${label}`);
}
console.log('OK: CSV export contains timestamp, active filters, source, and source update metadata');
// Per-source freshness is visible separately from the primary sheet status.
const healthNodes = {'#lastSync':{title:''}, '#overlayHealth':{title:'',textContent:''}};
context.document.querySelector = selector => healthNodes[selector] || null;
run("setSourceHealth('main','ready'); setSourceHealth('dates','ready'); setSourceHealth('exact','unavailable'); setSourceHealth('index','cache')");
assert.equal(healthNodes['#overlayHealth'].textContent,'2/3 data pendukung');
assert.match(healthNodes['#overlayHealth'].title,/Operating Time eksak: tidak tersedia/);
assert.match(healthNodes['#lastSync'].title,/utama siap/);
assert.match(html,/id="btnSaveView"/); assert.match(html,/id="btnRestoreView"/); assert.match(html,/id="overlayHealth"/);
console.log('OK: main/overlay health are independent and local saved-view controls are present');
// Even equal-length operating-time overlays are rejected if row values no longer line up.
context.overlay = Array(6).fill('999').join(',');
run('globalThis.misalignedRows=buildRows(csv,null,overlay)');
assert.equal(context.misalignedRows[0].operatingTime,3);
console.log('OK: equal-length but misaligned Operating Time overlay falls back to aligned CSV values');
