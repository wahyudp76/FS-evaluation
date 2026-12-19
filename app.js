// PG2 Irrigation Evaluation Dashboard - ZPAS637
// Auto-sync to Google Sheets ID: 1mhXxr7cfdnS-A_gJ6E4aixGRSzINdGP94orr-2lL45o
// v1.23.31 — Audit putaran 3: (1) deep link hidup — mengganti/menempel hash (#utilisasi,
//            #biaya, ...) pada tab yang sudah terbuka kini benar-benar memindahkan tab
//            (dulu hash hanya dibaca sekali saat muat, lalu diabaikan); hash asing
//            dinormalkan. (2) Klik tab menambah entri riwayat, sehingga tombol Back
//            kembali ke tab sebelumnya, bukan keluar dari aplikasi. (3) Target sentuh:
//            chip filter di tablet sentuh >=1024px dinaikkan ke 40px (dulu 23-36px).
// v1.23.30 — Audit putaran 2 (lanjutan): ticker header tidak lagi menampilkan angka
//            lama saat filter menyisakan 0 baris (dulu tampak bertentangan dengan tabel).
// v1.23.29 — Audit putaran 2: rentang tanggal "Dari" sesudah "Sampai" kini dibetulkan
//            otomatis (dulu dashboard kosong 0 records tanpa penjelasan).
// v1.23.28 — Audit menyeluruh: (1) hilangkan Uncaught TypeError "Failed to fetch" saat offline
//            (netPromise ditangani sebelum ditunggu), (2) tombol "Terapkan perbaikan" tetap
//            terkunci saat daftar kosong (dulu aktif lagi setelah repairBusy(false)),
//            (3) cache-bust index.html disamakan dengan versi aplikasi.
// v1.23.16 — Operating Time eksak dari gviz JSON (koreksi pembulatan CSV)
// v1.23.26 — Koreksi satuan: kolom "Air" = m³ (bukan liter). Debit air = m³/jam;
//            "Ltr/jam" tetap khusus bahan bakar solar. Bukti: (Air/Luas)/Tebal = 9,92 ~ 10
//            (1 mm air pada 1 Ha = 10 m³), sedangkan skala liter menghasilkan 1.000.000.
// Updated: sheet ZPAS637 = 38 kolom A..AL (kolom bantu 'R ...' di A + 3 di ujung), parsing berbasis label
const SPREADSHEET_ID = '1mhXxr7cfdnS-A_gJ6E4aixGRSzINdGP94orr-2lL45o';
// Dashboard membaca snapshot dari Supabase; tombol Sync memanggil Edge Function yang menarik Sheets.
const DATA_BACKEND = 'supabase';
const SUPABASE_URL = 'https://vtcspvbmlpfmbouzwyfv.supabase.co';
// Publishable key untuk request browser (bukan service-role secret).
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_A17AA1snnBFHtLUA-tZ7Pg__dXFNCKu';
function supabaseHeaders(extra = {}) {
  // The publishable key identifies the project; Authorization establishes the anon role
  // for direct REST/Edge Function requests (matching supabase-js client behavior).
  return { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`, ...extra };
}
const SHEET_NAME = 'ZPAS637';
const GVIZ_BASE = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq`;
// CSV = sumber data utama (payload ~46% lebih kecil dari JSON gviz)
const CSV_URL = `${GVIZ_BASE}?tqx=out:csv&sheet=${SHEET_NAME}`;
// Tahun akurat untuk kolom "Date" sheet ZPAS637 (kolom B) tanpa mengunduh satu baris per
// aktivitas. v1.23.1: dulu `select B` mengirim SEMUA baris (17.660 x ~44 B = 784 KB, ~2,7 s).
// Yang benar-benar dibutuhkan hanya peta (tahun, bulan) -> tahun, karena CSV sudah memuat
// tanggal tanpa tahun ("31-Okt"). `group by year(B), month(B)` menghasilkan < 1 KB (583 B,
// terbukti identik: 17.660 baris, 6 bulan cocok 1:1 dengan CSV).
const DATE_COL = 'B';
// Huruf kolom Date terakhir yang terdeteksi (tersimpan agar probe sync tidak salah kolom)
function dateLetter() { try { return localStorage.getItem('pg2-datecol') || DATE_COL; } catch (e) { return DATE_COL; } }
// gviz menolak `group by` tanpa fungsi agregat (INVALID_QUERY), jadi count() disertakan.
const dateGroupQuery = (letter) =>
  `select year(${letter}), month(${letter}), count(${letter}) group by year(${letter}), month(${letter})`;
const datesUrlFor = (letter) => `${GVIZ_BASE}?tq=${encodeURIComponent(dateGroupQuery(letter))}&tqx=out:json&sheet=${SHEET_NAME}`;
const DATES_URL = datesUrlFor(DATE_COL);
// JSON penuh dipakai hanya sebagai fallback bila CSV bermasalah
const GVIZ_URL = `${GVIZ_BASE}?tqx=out:json&sheet=${SHEET_NAME}`;
// v1.23.16: kolom "Operating Time" TIDAK bisa diambil dari CSV.
// gviz CSV mengirim angka TERFORMAT, jadi 18,5 jam terkirim sebagai "19" (dibulatkan
// tanpa desimal). Terukur: 700 baris berbeda, akumulasi +346,10 jam, dan setiap baris
// 18,5 jam terbaca 19 (error 2,6% pada perhitungan per-baris).
// Perbaikan: ambil NILAI ASLI kolom M lewat gviz JSON (V = nilai mentah), lalu pakai
// nilainya untuk mengganti angka yang dibulatkan. Payload 511 KB -> dienkode menjadi
// ~93 KB (hanya angka, dipisah koma) dan di-cache terpisah.
const EXACT_OPER_COL = 'M';
const EXACT_URL = `${GVIZ_BASE}?tqx=out:json&sheet=${SHEET_NAME}&tq=${encodeURIComponent('select ' + EXACT_OPER_COL)}`;
const INDEX_SHEET = 'Index Solar';
const INDEX_URL = `${GVIZ_BASE}?tqx=out:csv&sheet=${encodeURIComponent(INDEX_SHEET)}`;
const SAMPLE_URL = './assets/sample-data.csv';
const SAMPLE_INDEX_URL = './assets/sample-index.csv';
const DATA_CACHE = 'pg2-data-v2';   // v1.23.1: format payload tanggal berubah (peta bulan->tahun)
const META_KEY = 'pg2-meta-v1';
const AUTO_SYNC_MS = 5 * 60 * 1000;
const FULL_REFRESH_MS = 30 * 60 * 1000;   // unduhan penuh dipaksa maks. tiap 30 mnt (tangkap edit baris lama)
const REQ_TIMEOUT_MS = 25000;
const EARLY_GRACE_MS = 120000;  // v1.23.21: payload 6,2 MB; 45 s terlalu cepat untuk jaringan HP lambat

// State
let rawData = [];
let filteredData = [];
let rawDataMinDate = null;
let rawDataMaxDate = null;
let charts = {};
let granularity = 'daily';
// Mode tampilan waktu pada tab "Waktu & Utilisasi": rata-rata per aktivitas (bawaan),
// rata-rata per hari, atau total. Dipakai kartu, tabel per wilayah, dan chart komposisi.
let waktuMode = 'avgAkt';
let waktuMetric = 'operating';
const WAKTU_MODES = {
  // v1.23.26: kolom "Air" pada sheet ZPAS637 bersatuan m³ (bukan liter) — lihat catatan satuan di getWilayahStatsRaw().
  avgAkt: { id:'avgAkt', label:'Rata-rata / Aktivitas', satJam:'jam/aktivitas', satAir:'m³/aktivitas', satPendek:'jam/akt',  nilai:g => g.count || 1 },
  avgHari:{ id:'avgHari',label:'Rata-rata / Hari',      satJam:'jam/hari',      satAir:'m³/hari',      satPendek:'jam/hari', nilai:g => g.hari || 1 },
  total:  { id:'total',  label:'Total',                 satJam:'jam',           satAir:'m³',           satPendek:'jam',      nilai:()=>1 }
};
const modeWaktu = () => WAKTU_MODES[waktuMode] || WAKTU_MODES.avgAkt;
// Mode tampilan biaya pada tab "Analisa Biaya": total (bawaan), rata-rata per aktivitas, rata-rata per hari.
// Rasio (Rp/Ha, Rp/Jam, Rp/Liter, % komposisi) tidak ikut dibagi.
let biayaMode = 'total';
let biayaMetric = 'avgTotal';   // v1.11.0: bawaan = rata-rata per aktivitas
const BIAYA_MODES = {
  total:  { id:'total',  label:'Total',                satRp:'Rp',            satPendek:'Rp',           nilai:()=>1 },
  avgAkt: { id:'avgAkt', label:'Rata-rata / Aktivitas', satRp:'Rp/aktivitas',  satPendek:'Rp/akt',       nilai:g => g.count || 1 },
  avgHari:{ id:'avgHari',label:'Rata-rata / Hari',      satRp:'Rp/hari',       satPendek:'Rp/hari',      nilai:g => g.hari || 1 }
};
const modeBiaya = () => BIAYA_MODES[biayaMode] || BIAYA_MODES.total;
function bagiBiaya(g) {
  const f = modeBiaya().nilai(g);
  return f > 0 ? f : 1;
}
function satuanMetrikBiaya(m) {
  if (m.tipe === 'rp')  return modeBiaya().satPendek;   // Rp | Rp/akt | Rp/hari
  if (m.tipe === 'ra')  return 'Rp/aktivitas';            // rata-rata per aktivitas (tetap, tak ikut mode)
  if (m.tipe === 'rr')  return m.unit || 'Rp';          // rasio rupiah: Rp/Ha, Rp/Jam, Rp/Liter, Rp/Record
  if (m.tipe === 'vol') return m.satVol;                // Ha | L
  return '%';                                           // persentase (komposisi)
}
// Metrik nominal/volume ikut mode tampilan; rasio (Rp/Ha, %, dst) selalu tetap
const ikutModeBiaya = (m) => (m.tipe === 'rp' || m.tipe === 'vol');
let sortField = 'date';
let sortDir = 'desc';
let currentPage = 1;
let pageSize = 15;
let wilayahMetric = 'luas'; // metric for wilayah chart
let wilayahSort = 'totalLuas';
let biayaGran = 'monthly'; // granularity for biaya period table
let biayaSort = 'totalBiaya'; // sort for biaya wilayah table
let currentTab = 'overview'; // active tab
const TAB_IDS = ['overview','wilayah','biaya','utilisasi','indexsolar','data'];
// --- performa & stabilitas ---
let dataVersion = 0;                 // naik setiap filteredData berubah -> invalidasi memo
const memoStore = new Map();
let dirtyTabs = new Set(TAB_IDS);    // tab yang perlu render ulang
let lastMeta = null;                 // {sig, ts, rows}
let syncTimer = null, syncFailures = 0, isSyncing = false;
let dataSource = 'live';             // live | cache | sample
let filtersUIReady = false;
// --- sheet "Index Solar" (evaluasi pemakaian solar per engine) ---
let indexData = [];                  // baris hasil parsing sheet Index Solar
let indexVersion = 0;                // naik saat indexData berubah
let indexPage = 1;
let indexSort = 'selisih';
let indexSearch = '';
let indexJust = 'all';               // all | Hemat | Boros | anomali
let indexPageSize = 12;
let appliedSig = null;                // sidik jari payload yang sedang tampil (hindari render ganda)
let _pendingProbe = null;             // sidik jari probe ringan untuk meta sync berikutnya
let wasOffline = false;               // agar event 'online' bawaan browser tidak memicu sync ganda
let filters = {
  start: null,
  end: null,
  wilayah: new Set(),
  months: new Set(),
  year: 'all',
  jenisEngine: new Set(),   // v1.18.0: multi-pilih per tipe (dulu dropdown tunggal)
  powerEngine: new Set(),   // v1.23.22: multi-pilih Power Engine (kolom AM sheet ZPAS637)
  search: '',
  tableSearch: ''
};
// v1.15.0 — mode mengikuti: selama true, rentang tanggal otomatis mengikuti tanggal
// paling awal & terbaru dari data (di-refresh tiap payload jaringan baru). Mati saat
// pengguna mengubah tanggal manual; hidup lagi via tombol "Semua"/"Reset". Sync tidak
// pernah mengubah filter — hanya memperbarui data (ikuti rentang bila mode mengikuti).
let _tglIkutiLive = true;

// DOM helpers
const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);

// Utilities
function parseGvizDate(v) {
  if (!v) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'string') {
    const m = v.match(/Date\((\d+),(\d+),(\d+)(?:,(\d+),(\d+),(\d+))?\)/);
    if (m) {
      const y = parseInt(m[1]), mo = parseInt(m[2]), d = parseInt(m[3]);
      const h = m[4] ? parseInt(m[4]) : 0;
      const mi = m[5] ? parseInt(m[5]) : 0;
      const se = m[6] ? parseInt(m[6]) : 0;
      return new Date(y, mo, d, h, mi, se);
    }
    return new Date(v);
  }
  return null;
}
// Intl.NumberFormat mahal (~0,1 ms per instansiasi). Simpan per jumlah desimal.
const _nfCache = new Map();
function _nf(decimals) {
  let f = _nfCache.get(decimals);
  if (!f) { f = new Intl.NumberFormat('id-ID', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }); _nfCache.set(decimals, f); }
  return f;
}
const _nfIntFmt = new Intl.NumberFormat('id-ID');
function formatNumber(n, decimals = 2) {
  if (n == null || isNaN(n)) return '-';
  return _nf(decimals).format(n);
}
function formatInt(n) {
  if (n == null || isNaN(n)) return '-';
  return _nfIntFmt.format(Math.round(n));
}
// Debounce untuk input pencarian agar tidak re-render tiap ketikan
function debounce(fn, wait = 220) {
  let t = null;
  return function (...args) {
    if (t) clearTimeout(t);
    t = setTimeout(() => { t = null; fn.apply(this, args); }, wait);
  };
}
// Escape nilai dari spreadsheet sebelum dimasukkan ke innerHTML
const _escMap = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
function esc(v) {
  if (v === null || v === undefined) return '';
  return String(v).replace(/[&<>"']/g, c => _escMap[c]);
}
// ===== Offset header & panel filter =====
// Tinggi header diukur runtime (bisa berubah: ticker, tombol install, zoom, font) lalu
// dibagikan ke CSS lewat --header-h supaya panel filter & tab bar tidak pernah tertutup header.
// v1.23.1: hasil ukur di-cache. getBoundingClientRect() memicu forced reflow, dan
// sebelumnya dipanggil pada setiap ResizeObserver, resize, & fonts.ready — cukup
// sekali diukur lalu dipakai ulang sampai benar-benar berubah.
let _headerH = 0;
function headerHeight() {
  if (_headerH) return _headerH;
  const h = document.querySelector('header');
  _headerH = Math.max(64, Math.round(h ? h.getBoundingClientRect().height : 112));
  return _headerH;
}
function syncHeaderOffset(force) {
  if (force) _headerH = 0;
  const h = headerHeight();
  document.documentElement.style.setProperty('--header-h', h + 'px');
  return h;
}
const MOBILE_FILTER_MQ = window.matchMedia ? window.matchMedia('(max-width: 1023.98px)') : null;
function filtersAreMobile() { return MOBILE_FILTER_MQ ? MOBILE_FILTER_MQ.matches : window.innerWidth < 1024; }
function filtersOpen() { const p = document.getElementById('filterPanel'); return !!(p && p.classList.contains('is-open')); }
function openFilters() {
  const panel = document.getElementById('filterPanel');
  if (!panel) return;
  closeNavSheet(false);
  syncHeaderOffset();
  panel.classList.add('is-open');
  const bd = document.getElementById('filterBackdrop'); if (bd) bd.classList.add('is-open');
  document.body.classList.add('filter-open');
  const btn = document.getElementById('btnFilters'); if (btn) btn.setAttribute('aria-expanded', 'true');
  const body = panel.querySelector('.filter-sheet-body'); if (body) body.scrollTop = 0;
  const close = document.getElementById('btnCloseFilters'); if (close) close.focus({ preventScroll: true });
  refreshIcons();
}
function closeFilters(restoreFocus = true) {
  const panel = document.getElementById('filterPanel');
  if (!panel || !panel.classList.contains('is-open')) return;
  panel.classList.remove('is-open');
  const bd = document.getElementById('filterBackdrop'); if (bd) bd.classList.remove('is-open');
  document.body.classList.remove('filter-open');
  const btn = document.getElementById('btnFilters');
  if (btn) {
    btn.setAttribute('aria-expanded', 'false');
    if (restoreFocus) btn.focus({ preventScroll: true });
  }
}
function toggleFilters() { filtersOpen() ? closeFilters() : openFilters(); }

// Ikon: panggil sekali per frame (dulu bisa 3-4x dalam satu alur render)
let _iconHandle = null;
function refreshIcons() {
  if (!window.lucide) return;
  if (_iconHandle !== null) return;
  const raf = window.requestAnimationFrame || function (cb) { return setTimeout(cb, 16); };
  _iconHandle = raf(() => {
    _iconHandle = null;
    try { window.lucide.createIcons(); } catch (e) {}
  });
}
// Bungkus render agar satu error tidak mematikan seluruh dashboard
function safeRender(name, fn) {
  try { return fn(); } catch (e) { console.error('[render:' + name + ']', e); }
}
// requestIdleCallback dengan fallback
const idle = window.requestIdleCallback || function (cb) { return setTimeout(() => cb({ timeRemaining: () => 0 }), 1); };
// Tanggal lokal dari string 'YYYY-MM-DD' (hindari pergeseran zona waktu UTC)
function parseLocalDate(str) {
  if (!str) return null;
  const [y, m, d] = String(str).split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}
function formatDate(d) {
  if (!d) return '-';
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
}
function formatDateISO(d) {
  if (!d) return '';
  const y = d.getFullYear(), m = String(d.getMonth()+1).padStart(2,'0'), day = String(d.getDate()).padStart(2,'0');
  return `${y}-${m}-${day}`;
}
function getWeekNumber(d) {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(),0,1));
  const weekNo = Math.ceil((((date - yearStart) / 86400000) + 1)/7);
  return [date.getUTCFullYear(), weekNo];
}
function getWeekLabel(d) {
  const [y,w] = getWeekNumber(d);
  return `${y}-W${String(w).padStart(2,'0')}`;
}
function getMonthLabel(d) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
}

// ============================================================
// LAPISAN DATA
// - CSV sebagai sumber utama (lebih ringan dari JSON gviz)
// - Query kecil khusus kolom tanggal untuk tahun yang akurat
// - Cache Storage: muat instan saat kunjungan berikutnya
// ============================================================

// CSV parser satu lintasan (RFC4180: kutip ganda + escape "")
function parseCSVFast(text) {
  const rows = [];
  let field = '', row = [], inQ = false;
  const n = text.length;
  for (let i = 0; i < n; i++) {
    const c = text.charCodeAt(i);
    if (inQ) {
      if (c === 34) {                       // '"'
        if (text.charCodeAt(i + 1) === 34) { field += '"'; i++; }
        else inQ = false;
      } else field += text[i];
      continue;
    }
    if (c === 34) { inQ = true; continue; }
    if (c === 44) { row.push(field); field = ''; continue; }   // ','
    if (c === 13) continue;                                    // CR
    if (c === 10) { row.push(field); rows.push(row); row = []; field = ''; continue; }
    field += text[i];
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// Huruf kolom gaya spreadsheet: 0 -> A, 1 -> B, ... 26 -> AA
function colLetter(i) {
  let s = '', n = i + 1;
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}
// Cari huruf kolom "Date" dari header CSV (hanya baris pertama) untuk penyesuaian otomatis
function csvDateLetter(csv) {
  try {
    const nl = csv.indexOf('\n');
    const head = parseCSVFast(nl === -1 ? csv : csv.slice(0, nl))[0] || [];
    for (let i = 0; i < head.length; i++) if (head[i].trim() === 'Date') return colLetter(i);
  } catch (e) {}
  return null;
}

// ===== PERINGATAN KUALITAS DATA (v1.10.0) =====
// Nilai bertitik ("21.08") terdeteksi saat parse; diringkas per kolom lalu ditampilkan
// sebagai badge + panel rincian agar salah format di sheet cepat diperbaiki.
let _dqCtx = null;        // konteks sel aktif {baris, kolom, huruf}
let _dqSheet = '';        // sheet yang sedang di-parse
let _dqHitung = {};       // hitungan error per kolom {namaKolom: n}
let _dqHuruf = {};        // huruf kolom spreadsheet {namaKolom: 'H'}
// ===== BATAS WAjar NILAI PER KOLOM (v1.14.0) =====
// Jaring pengaman kedua bila bukti titik hilang karena normalisasi Sheets — mis. ketikan
// "40.00" di kolom Kecepatan tersimpan sebagai 4.000 (100x lipat) tanpa jejak titik.
// Batas longgar dari sebaran data aktual (Okt 2026); hanya kesalahan besar yang ditandai.
const DQ_BATAS = {
  'Plan Time': [0, 100], 'Luas Siram': [0, 20], 'Kecepatan Rata-rata': [0, 200],
  'Tebal Siram': [0, 500], 'Prepare Time': [0, 48], 'Operating Time': [0, 100],
  'Waiting Time': [0, 48], 'Repair': [0, 48], 'Down Time': [0, 48],
  'Standby': [0, 48], 'Off Time': [0, 48], 'Tot, Oper, Time': [0, 100],
  'Tot. Oper. Time': [0, 100], 'Total Avail': [0, 100], 'Total Time': [0, 100],
  '% Availability': [0, 100], '% Utilization': [0, 100], 'Air': [0, 10000],
  'Solar Terpakai (ltr)': [0, 2000], 'Biaya Solar (Std)': [0, 50000000],
  'Biaya Upah': [0, 10000000], 'Biaya Alat': [0, 50000000], 'Biaya Total': [0, 100000000],
  'Rp/Ha': [0, 30000000], 'Kosumsi kWh': [0, 5000], 'Konsumsi kWh': [0, 5000], 'kwh': [0, 5000],
  'Ha/Hari': [0, 50], 'Ha/Jam': [0, 5],
  'Solar Ltr/jam': [0, 100], 'Solar Ltr/Ha': [0, 1000],
  // sheet Index Solar (kunci berawalan nama sheet agar tak bentrok)
  'Index Solar|Pemakaian Solar': [0, 5000], 'Index Solar|Jam Operaton': [0, 500],
  'Index Solar|Jam Operasi': [0, 500], 'Index Solar|Jam Operation': [0, 500],
  'Index Solar|Jam': [0, 500], 'Index Solar|Liter/jam': [0, 200],
  'Index Solar|Kalibrasi': [0, 100], 'Index Solar|Selisih': [-100000, 100000],
  'Index Solar|Deviasi L/jam': [-200, 200], 'Index Solar|Deviasi': [-200, 200], 'Index Solar|Deviasi L/j': [-200, 200]
};

let _dqContoh = {};       // contoh nilai berbeda per kolom {namaKolom: [{nilai, baris}]}, maks 5
let _dqLHitung = {};      // hitungan luar-batas per kolom
let _dqLHuruf = {};       // huruf kolom luar-batas
let _dqLContoh = {};      // contoh luar-batas {namaKolom: [{nilai, baris}]}, maks 3
let _dqRumusHitung = {};  // hitungan rumus kosong per kolom
let _dqRumusHuruf = {};   // huruf kolom rumus kosong
let _dqRumusContoh = {};  // contoh rumus kosong
let _dqKosongHitung = {}; // hitungan kolom wajib kosong
let _dqKosongHuruf = {};  // huruf kolom wajib kosong
let _dqKosongContoh = {}; // contoh kolom wajib kosong
let _dqFormatHitung = {}; // hitungan format tidak sesuai
let _dqFormatHuruf = {};  // huruf kolom format tidak sesuai
let _dqFormatContoh = {}; // contoh format tidak sesuai
let _dqIssues = [];       // daftar objek isu terperinci untuk dialog audit & export
let dqRingkasan = null;   // {total, sheet: {...titik...}, luar: {total, sheet: {...}}, rumus: {...}, kosong: {...}, format: {...}, issues: [...]}

function _dqMulai(sheet) {
  _dqSheet = sheet;
  _dqHitung = {}; _dqHuruf = {}; _dqContoh = {};
  _dqLHitung = {}; _dqLHuruf = {}; _dqLContoh = {};
  _dqRumusHitung = {}; _dqRumusHuruf = {}; _dqRumusContoh = {};
  _dqKosongHitung = {}; _dqKosongHuruf = {}; _dqKosongContoh = {};
  _dqFormatHitung = {}; _dqFormatHuruf = {}; _dqFormatContoh = {};
  _dqIssues = [];
  _dqCtx = null;
}

function _dqCatatRumus({ sheet, baris, kolom, huruf, nilai, konteks, autoHealed, rekomendasi }) {
  const s = sheet || _dqSheet || 'ZPAS637';
  const k = kolom || '?';
  const h = huruf || '?';
  _dqRumusHitung[k] = (_dqRumusHitung[k] || 0) + 1;
  if (!_dqRumusHuruf[k]) _dqRumusHuruf[k] = h;
  let c = _dqRumusContoh[k];
  if (!c) c = _dqRumusContoh[k] = [];
  if (c.length < 5) c.push({ nilai: nilai || '(rumus kosong)', baris, konteks });

  _dqIssues.push({
    id: 'iss_' + (_dqIssues.length + 1),
    tipe: 'rumus',
    tipeLabel: 'Rumus Kosong',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
    sheet: s,
    baris,
    kolom: k,
    huruf: h,
    nilai: nilai || '(rumus kosong)',
    konteks: konteks || '',
    autoHealed: autoHealed || true,
    autoHealedDesc: typeof autoHealed === 'string' ? autoHealed : 'Otomatis dihitung ulang oleh formula dashboard sehingga seluruh analisa dan metrik biaya tetap akurat.',
    kesalahan: `Rumus pada kolom ${k} kosong atau tidak ada di Google Sheets padahal komponen data terisi.`,
    rekomendasi: rekomendasi || `Buka sel ${h}${baris} pada sheet ${s} dan tarik rumus (fill down) dari baris atasnya.`
  });
}

function _dqCatatKosong({ sheet, baris, kolom, huruf, nilai, konteks, autoHealed, kesalahan, rekomendasi }) {
  const s = sheet || _dqSheet || 'ZPAS637';
  const k = kolom || '?';
  const h = huruf || '?';
  _dqKosongHitung[k] = (_dqKosongHitung[k] || 0) + 1;
  if (!_dqKosongHuruf[k]) _dqKosongHuruf[k] = h;
  let c = _dqKosongContoh[k];
  if (!c) c = _dqKosongContoh[k] = [];
  if (c.length < 5) c.push({ nilai: nilai || '(kosong)', baris, konteks });

  _dqIssues.push({
    id: 'iss_' + (_dqIssues.length + 1),
    tipe: 'kosong',
    tipeLabel: 'Kolom Wajib Kosong',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    sheet: s,
    baris,
    kolom: k,
    huruf: h,
    nilai: nilai || '(kosong)',
    konteks: konteks || '',
    autoHealed: autoHealed || false,
    autoHealedDesc: typeof autoHealed === 'string' ? autoHealed : 'Data wajib tidak terisi; periksa sumber sheet.',
    kesalahan: kesalahan || `Kolom wajib "${k}" tidak diisi / kosong pada aktivitas irigasi.`,
    rekomendasi: rekomendasi || `Lengkapi nilai pada sel ${h}${baris} di sheet ${s}.`
  });
}

function _dqCatatFormat({ sheet, baris, kolom, huruf, nilai, konteks, autoHealed, kesalahan, rekomendasi }) {
  const s = sheet || _dqSheet || 'ZPAS637';
  const k = kolom || (_dqCtx ? _dqCtx.kolom : '?');
  const h = huruf || (_dqCtx ? _dqCtx.huruf : '?');
  const b = baris || (_dqCtx ? _dqCtx.baris : 0);
  _dqFormatHitung[k] = (_dqFormatHitung[k] || 0) + 1;
  if (!_dqFormatHuruf[k]) _dqFormatHuruf[k] = h;
  let c = _dqFormatContoh[k];
  if (!c) c = _dqFormatContoh[k] = [];
  if (c.length < 5) c.push({ nilai: String(nilai), baris: b, konteks });

  _dqIssues.push({
    id: 'iss_' + (_dqIssues.length + 1),
    tipe: 'format',
    tipeLabel: 'Format Tidak Sesuai',
    badgeClass: 'bg-orange-100 text-orange-800 border-orange-200',
    sheet: s,
    baris: b,
    kolom: k,
    huruf: h,
    nilai: String(nilai),
    konteks: konteks || '',
    autoHealed: autoHealed || true,
    autoHealedDesc: typeof autoHealed === 'string' ? autoHealed : 'Dinormalisasi otomatis oleh parser agar kalkulasi tidak crash/NaN.',
    kesalahan: kesalahan || `Format nilai "${nilai}" pada kolom ${k} tidak sesuai konvensi angka sheet.`,
    rekomendasi: rekomendasi || `Perbaiki format angka pada sel ${h}${b} di sheet ${s}.`
  });
}

function _dqCekBatas(nilai) {
  if (!_dqCtx || typeof nilai !== 'number' || isNaN(nilai)) return;
  const b = DQ_BATAS[_dqCtx.kolom] || DQ_BATAS[_dqSheet + '|' + _dqCtx.kolom];
  if (!b || (nilai >= b[0] && nilai <= b[1])) return;
  const k = _dqCtx.kolom || '?';
  const h = _dqCtx.huruf || '?';
  const r = _dqCtx.baris || 0;
  _dqLHitung[k] = (_dqLHitung[k] || 0) + 1;
  if (_dqLHuruf[k] === undefined) _dqLHuruf[k] = h;
  let c = _dqLContoh[k];
  if (!c) c = _dqLContoh[k] = [];
  if (c.length < 3) c.push({ nilai, baris: r, batas: b });

  _dqIssues.push({
    id: 'iss_' + (_dqIssues.length + 1),
    tipe: 'luar',
    tipeLabel: 'Di Luar Batas Wajar',
    badgeClass: 'bg-purple-100 text-purple-800 border-purple-200',
    sheet: _dqSheet,
    baris: r,
    kolom: k,
    huruf: h,
    nilai,
    batas: b,
    autoHealed: 'Tetap dimuat dengan penandaan anomali batas wajar.',
    autoHealedDesc: 'Tetap dimuat dengan penandaan anomali batas wajar.',
    kesalahan: `Nilai ${nilai} pada kolom ${k} berada di luar batas wajar logis [${b[0]} s.d. ${b[1]}].`,
    rekomendasi: `Periksa sel ${h}${r} di sheet ${_dqSheet}, kemungkinan salah ketik atau salah desimal.`
  });
}

function _dqCatat(nilai) {
  if (!_dqCtx) return;
  const k = _dqCtx.kolom || '?';
  const h = _dqCtx.huruf || '?';
  const r = _dqCtx.baris || 0;
  _dqHitung[k] = (_dqHitung[k] || 0) + 1;
  if (_dqHuruf[k] === undefined) _dqHuruf[k] = h;
  let c = _dqContoh[k];
  if (!c) c = _dqContoh[k] = [];
  const v = String(nilai).trim();
  let ada = false;
  for (let i = 0; i < c.length; i++) if (c[i].nilai === v) { ada = true; break; }
  if (!ada && c.length < 5) c.push({ nilai: v, baris: r });

  _dqIssues.push({
    id: 'iss_' + (_dqIssues.length + 1),
    tipe: 'format',
    tipeLabel: 'Nilai Bertitik (Desimal)',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    sheet: _dqSheet,
    baris: r,
    kolom: k,
    huruf: h,
    nilai: v,
    autoHealed: 'Otomatis dibaca sebagai desimal (koma id-ID) agar tidak terbaca ribuan.',
    autoHealedDesc: 'Otomatis dibaca sebagai desimal (koma id-ID) agar tidak terbaca ribuan.',
    kesalahan: `Memakai titik sebagai pemisah desimal — seharusnya koma.`,
    rekomendasi: `Ganti titik menjadi koma pada sel ${h}${r} di sheet ${_dqSheet}.`
  });
}

function _dqSelesai() {
  _dqCtx = null;
  if (!dqRingkasan) {
    dqRingkasan = {
      total: 0,
      sheet: {},
      luar: { total: 0, sheet: {} },
      rumus: { total: 0, sheet: {} },
      kosong: { total: 0, sheet: {} },
      format: { total: 0, sheet: {} },
      issues: []
    };
  }
  if (!dqRingkasan.luar) dqRingkasan.luar = { total: 0, sheet: {} };
  if (!dqRingkasan.rumus) dqRingkasan.rumus = { total: 0, sheet: {} };
  if (!dqRingkasan.kosong) dqRingkasan.kosong = { total: 0, sheet: {} };
  if (!dqRingkasan.format) dqRingkasan.format = { total: 0, sheet: {} };
  if (!dqRingkasan.issues) dqRingkasan.issues = [];

  const keys = Object.keys(_dqHitung), keysL = Object.keys(_dqLHitung);
  const keysR = Object.keys(_dqRumusHitung), keysK = Object.keys(_dqKosongHitung), keysF = Object.keys(_dqFormatHitung);

  if (keys.length) {
    let S = dqRingkasan.sheet[_dqSheet];
    if (!S) S = dqRingkasan.sheet[_dqSheet] = { total: 0, kolom: {} };
    for (const k of keys) {
      S.kolom[k] = { n: _dqHitung[k], huruf: _dqHuruf[k] || '?', contoh: _dqContoh[k] || [] };
      S.total += _dqHitung[k];
    }
  }
  if (keysL.length) {
    let L = dqRingkasan.luar.sheet[_dqSheet];
    if (!L) L = dqRingkasan.luar.sheet[_dqSheet] = { total: 0, kolom: {} };
    for (const k of keysL) {
      const c0 = (_dqLContoh[k] || [])[0];
      L.kolom[k] = { n: _dqLHitung[k], huruf: _dqLHuruf[k] || '?', batas: (c0 && c0.batas) || null, contoh: _dqLContoh[k] || [] };
      L.total += _dqLHitung[k];
      dqRingkasan.luar.total += _dqLHitung[k];
    }
  }
  if (keysR.length) {
    let R = dqRingkasan.rumus.sheet[_dqSheet];
    if (!R) R = dqRingkasan.rumus.sheet[_dqSheet] = { total: 0, kolom: {} };
    for (const k of keysR) {
      R.kolom[k] = { n: _dqRumusHitung[k], huruf: _dqRumusHuruf[k] || '?', contoh: _dqRumusContoh[k] || [] };
      R.total += _dqRumusHitung[k];
      dqRingkasan.rumus.total += _dqRumusHitung[k];
    }
  }
  if (keysK.length) {
    let K = dqRingkasan.kosong.sheet[_dqSheet];
    if (!K) K = dqRingkasan.kosong.sheet[_dqSheet] = { total: 0, kolom: {} };
    for (const k of keysK) {
      K.kolom[k] = { n: _dqKosongHitung[k], huruf: _dqKosongHuruf[k] || '?', contoh: _dqKosongContoh[k] || [] };
      K.total += _dqKosongHitung[k];
      dqRingkasan.kosong.total += _dqKosongHitung[k];
    }
  }
  if (keysF.length) {
    let F = dqRingkasan.format.sheet[_dqSheet];
    if (!F) F = dqRingkasan.format.sheet[_dqSheet] = { total: 0, kolom: {} };
    for (const k of keysF) {
      F.kolom[k] = { n: _dqFormatHitung[k], huruf: _dqFormatHuruf[k] || '?', contoh: _dqFormatContoh[k] || [] };
      F.total += _dqFormatHitung[k];
      dqRingkasan.format.total += _dqFormatHitung[k];
    }
  }

  if (_dqIssues.length) {
    dqRingkasan.issues.push(..._dqIssues);
  }

  let t = (dqRingkasan.luar.total || 0) + (dqRingkasan.rumus.total || 0) + (dqRingkasan.kosong.total || 0) + (dqRingkasan.format.total || 0);
  for (const s of Object.keys(dqRingkasan.sheet)) t += dqRingkasan.sheet[s].total;
  dqRingkasan.total = t;

  _dqHitung = {}; _dqHuruf = {}; _dqContoh = {};
  _dqLHitung = {}; _dqLHuruf = {}; _dqLContoh = {};
  _dqRumusHitung = {}; _dqRumusHuruf = {}; _dqRumusContoh = {};
  _dqKosongHitung = {}; _dqKosongHuruf = {}; _dqKosongContoh = {};
  _dqFormatHitung = {}; _dqFormatHuruf = {}; _dqFormatContoh = {};
  _dqIssues = [];
}

// Angka gaya id-ID: "Rp2.332.240" -> 2332240 ; "2,05" -> 2.05 ; "1.234,5" -> 1234.5.
// Sel pengecualian gaya EN ("21.08" jam, "16.5" liter) dibaca sebagai desimal (v1.9.0).
// Dibuat manual (tanpa regex/replace/parseFloat) karena dipanggil >400.000x saat load.
function toNumFast(v) {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') return v;
  const n = v.length;
  if (n === 0) return 0;
  let i = 0;
  while (i < n && v.charCodeAt(i) === 32) i++; // lewati spasi di awal
  // lewati awalan "Rp"
  if (i + 1 < n && v.charCodeAt(i) === 82 /* R */ && v.charCodeAt(i + 1) === 112 /* p */) {
    i += 2;
    while (i < n && v.charCodeAt(i) === 32) i++; // lewati spasi setelah "Rp"
  }
  let sign = 1;
  let c = v.charCodeAt(i);
  if (c === 45) { sign = -1; i++; }        // '-'
  else if (c === 43) { i++; }              // '+'

  // Deteksi error formula spreadsheet (#VALUE!, #REF!, #DIV/0!, #N/A, #NAME?, #NUM!, NaN)
  if (c === 35 /* '#' */ || (i + 2 < n && v.charCodeAt(i) === 78 && v.charCodeAt(i + 1) === 97 && v.charCodeAt(i + 2) === 78 /* NaN */)) {
    if (_dqCtx) {
      _dqCatatFormat({
        sheet: _dqSheet,
        baris: _dqCtx.baris,
        kolom: _dqCtx.kolom,
        huruf: _dqCtx.huruf,
        nilai: v,
        kesalahan: `Sel spreadsheet mengembalikan error formula "${v.trim()}".`,
        autoHealed: 'Dinilai sebagai 0 oleh parser agar analisa tidak terganggu.',
        rekomendasi: `Perbaiki formula yang rusak pada sel ${_dqCtx.huruf}${_dqCtx.baris} di sheet ${_dqSheet}.`
      });
    }
    return 0;
  }

  // Desimal gaya EN ("21.08", "16.5", "02.04"): tepat satu titik, tanpa koma, dan
  // 1-2 digit setelah titik hingga akhir nilai -> titik adalah pemisah desimal.
  // (v1.9.0: sebelumnya "21.08" terbaca 2108 sehingga rata-rata Plan 7x lipat.)
  // "1.234" (3 digit) tetap dibaca 1234 mengikuti konvensi id-ID.
  let decDot = -1;
  if (v.indexOf(',', i) === -1) {
    const d1 = v.indexOf('.', i);
    if (d1 !== -1 && v.indexOf('.', d1 + 1) === -1) {
      let digits = 0, j = d1 + 1;
      while (j < n) { const cc = v.charCodeAt(j); if (cc < 48 || cc > 57) break; digits++; j++; }
      if (digits === 1 || digits === 2) {
        // Terima akhiran non-angka ("21.08 L"): selama tak ada digit lagi setelahnya,
        // 1-2 digit itu adalah desimal. (v1.14.0: dulu hanya spasi akhir.)
        let k = j, adaDigit = false;
        while (k < n) { const ck = v.charCodeAt(k); if (ck >= 48 && ck <= 57) { adaDigit = true; break; } k++; }
        if (!adaDigit) decDot = d1;
      }
    }
  }
  let int = 0, frac = 0, scale = 0, sawDigit = false, sawDec = false;
  for (; i < n; i++) {
    c = v.charCodeAt(i);
    if (c >= 48 && c <= 57) {
      sawDigit = true;
      const dgt = c - 48;
      if (sawDec) { scale++; frac = frac + dgt / Math.pow(10, scale); }
      else int = int * 10 + dgt;
    } else if (c === 44) {                 // ',' = pemisah desimal (id-ID)
      if (!sawDec) sawDec = true;
    } else if (c === 46) {                 // '.' = pemisah ribuan -> diabaikan,
      if (i === decDot && !sawDec) sawDec = true;  // kecuali desimal EN (terdeteksi di atas)
      continue;
    } else if (c === 32) {                 // spasi -> diabaikan
      continue;
    } else {
      // karakter lain (mis. '%', 'Ha') -> berhenti membaca angka
      break;
    }
  }
  if (!sawDigit) {
    if (_dqCtx && n > 0) {
      const s = v.trim();
      if (s !== '' && s !== '-' && s !== '—' && s !== '–' && s !== '0' && s !== 'N/A' && s !== 'n/a') {
        _dqCatatFormat({
          sheet: _dqSheet,
          baris: _dqCtx.baris,
          kolom: _dqCtx.kolom,
          huruf: _dqCtx.huruf,
          nilai: v,
          kesalahan: `Kolom numerik "${_dqCtx.kolom}" berisi teks non-angka "${s}".`,
          autoHealed: 'Dibaca sebagai 0 oleh dashboard.',
          rekomendasi: `Ubah teks menjadi nilai numerik pada sel ${_dqCtx.huruf}${_dqCtx.baris}.`
        });
      }
    }
    return 0;
  }
  if (decDot !== -1 && _dqCtx) _dqCatat(v);
  return sign * (int + frac);
}

// Peta (bulan -> tahun) dari query `group by year(B), month(B)`.
// gviz memakai bulan 0-based: Date(2026,9,31) = 31 Okt 2026.
// Hasil: [Tahun, Tahun, ...] berindeks bulan 0..11; null bila tidak ada data.
function parseDatesJSON(text) {
  const m = text.match(/setResponse\(([\s\S]+)\)/);
  if (!m) return null;
  let j;
  try { j = JSON.parse(m[1]); } catch (e) { return null; }
  const rows = (j.table && j.table.rows) || [];
  const peta = new Array(12).fill(null);
  for (let i = 0; i < rows.length; i++) {
    const c = rows[i].c || [];
    const th = c[0] && typeof c[0].v === 'number' ? c[0].v : null;
    const bl = c[1] && typeof c[1].v === 'number' ? c[1].v : null;   // 0-based
    if (th === null || bl === null || bl < 0 || bl > 11) continue;
    // bila satu bulan punya >1 tahun, ambil tahun terbesar (data terbaru)
    if (peta[bl] === null || th > peta[bl]) peta[bl] = th;
  }
  return peta.some(v => v !== null) ? peta : null;
}

// Tanggal cadangan bila overlay kolom "Date" tidak tersedia: "29-Mei" (tanpa tahun)
const _months = { 'Jan':0,'Feb':1,'Mar':2,'Apr':3,'Mei':4,'Jun':5,'Jul':6,'Ags':7,'Agu':7,'Sep':8,'Okt':9,'Nov':10,'Des':11,
                  'Januari':0,'Februari':1,'Maret':2,'April':3,'Juni':5,'Juli':6,'Agustus':7,'September':8,'Oktober':9,'November':10,'Desember':11 };
function parseShortDate(str, fallbackYear) {
  if (!str) return null;
  const p = String(str).split('-');
  if (p.length >= 2) {
    const d = parseInt(p[0], 10);
    const mon = _months[p[1]] !== undefined ? _months[p[1]] : _months[String(p[1]).substring(0, 3)];
    if (!isNaN(d) && mon !== undefined) return new Date(fallbackYear, mon, d);
  }
  const dt = new Date(str);
  return isNaN(dt) ? null : dt;
}

// Susun objek baris dari CSV + overlay tanggal akurat
// v1.23.16: ubah respons gviz JSON satu kolom menjadi deretan angka ringkas
// ("8,7,18.5,..."). Hanya angka; sel kosong menjadi 0. Null bila respons tidak sah.
function parseExactColumn(jsonText) {
  const m = /setResponse\(([\s\S]*)\)\s*;\s*$/.exec(String(jsonText || '').trim());
  if (!m) return null;
  let obj;
  try { obj = JSON.parse(m[1]); } catch (e) { return null; }
  const t = obj && obj.table;
  if (!t || !t.rows) return null;
  const out = new Array(t.rows.length);
  for (let i = 0; i < t.rows.length; i++) {
    const r = t.rows[i];
    const c = r && r.c && r.c[0];
    const v = c ? c.v : null;
    out[i] = (typeof v === 'number' && isFinite(v)) ? v : ''; // kosong bukan nol
  }
  return out.join(',');
}

/* v1.23.23 — cadangan bila query "group by tahun, bulan" gagal/timeout.
   Query itu dihitung ulang Google untuk SELURUH sheet (terukur 1,8-5,2 detik,
   jadi kalau lambat seluruh dashboard ikut tertahan di layar "Syncing..."),
   padahal jawabannya sudah ada di CSV: kolom A "R Bulan" (Mei..Des) + tanggal
   "25-Nov" di kolom B. Dengan ini dashboard tetap punya tahun yang benar. */
const NAMA_BULAN = { jan:0, feb:1, mar:2, apr:3, mei:4, may:4, jun:5, jul:6, agu:7, agt:7, aug:7, sep:8, okt:9, oct:9, nov:10, des:11, dec:11 };
function petaTahunDariCsv(rows, header, tahunAcuan) {
  const peta = new Array(12).fill(null);
  const iA = header.indexOf('R Bulan');
  if (iA < 0) return null;
  for (let r = 1; r < rows.length; r++) {
    const x = rows[r]; if (!x) continue;
    const kode = String(x[iA] || '').trim().slice(0, 3).toLowerCase();
    const bl = NAMA_BULAN[kode];
    if (bl === undefined) continue;
    if (peta[bl] === null) peta[bl] = tahunAcuan;
  }
  let ada = false;
  for (let i = 0; i < 12; i++) if (peta[i] !== null) { ada = true; break; }
  return ada ? peta : null;
}

function buildRows(csvText, datesText, exactOper) {
  const t0 = performance.now();
  const rows = parseCSVFast(csvText);
  if (rows.length < 2) throw new Error('CSV kosong / format tidak dikenal');
  _dqMulai('ZPAS637');
  const header = rows[0].map(h => h.trim());
  const idx = {};
  for (let i = 0; i < header.length; i++) idx[header[i]] = i;
  const need = (label) => { if (idx[label] === undefined) console.warn('Kolom tidak ditemukan:', label); };

  // tahun cadangan dari data tanggal yang sudah ada (agar filter tahun tetap waras)
  let fallbackYear = 2026;
  try { const y = localStorage.getItem('pg2-year'); if (y) fallbackYear = parseInt(y, 10) || 2026; } catch (e) {}

  // Peta (bulan -> tahun) untuk memberi tahun pada tanggal CSV ("31-Okt").
  // v1.23.1: query `group by` hanya < 1 KB dan tidak lagi bergantung pada jumlah baris.
  let yearOfMonth = null;
  if (datesText) { try { yearOfMonth = parseDatesJSON(datesText); } catch (e) { console.warn('parse tanggal gagal', e); } }
  if (yearOfMonth) {
    let adaTahun = false;
    for (let i = 0; i < 12; i++) if (yearOfMonth[i]) { adaTahun = true; break; }
    if (!adaTahun) yearOfMonth = null;
  }
  if (!yearOfMonth) {
    // v1.23.23: jangan biarkan seluruh baris berstatus "tahun cadangan".
    // Tahun acuan: tahun terbesar yang pernah terbaca (disimpan saat muat sukses),
    // kecuali sudah kedaluwarsa > 1 tahun -> pakai tahun berjalan.
    let acuan = new Date().getFullYear();
    try {
      const tersimpan = parseInt(localStorage.getItem('pg2-year'), 10);
      if (tersimpan && tersimpan >= acuan - 1) acuan = tersimpan;
    } catch (e) {}
    const peta = petaTahunDariCsv(rows, header, acuan);
    if (peta) {
      yearOfMonth = peta;
      console.info('[data] peta tahun-bulan dihitung dari kolom bulan CSV (query tanggal tidak dipakai)');
    }
  }

  // v1.23.16: deretan nilai Operating Time yang tepat (bila tersedia).
  let exactArr = null;
  if (exactOper) {
    const parts = String(exactOper).split(',');
    if (parts.length === rows.length - 1) exactArr = parts;
    else console.warn('[data] panjang kolom eksak tidak cocok:', parts.length, 'vs', rows.length - 1);
  }
  let _exactDipakai = 0;

  const I = (label) => idx[label];
  const cDate = I('Date'), cWil = I('Wilayah'), cLok = I('Lokasi'), cEng = I('Engine'), cIri = I('Irigator'),
        cJIri = I('Jenis Irigator'), cPlan = I('Plan Time'), cLuas = I('Luas Siram'), cKec = I('Kecepatan Rata-rata'),
        cTebal = I('Tebal Siram'), cPrep = I('Prepare Time'), cOper = I('Operating Time'), cWait = I('Waiting Time'),
        cRep = I('Repair'), cDown = I('Down Time'), cStand = I('Standby'), cOff = I('Off Time'),
        cTotOper = (I('Tot, Oper, Time') !== undefined ? I('Tot, Oper, Time') : I('Tot. Oper. Time')),
        cTotAvail = I('Total Avail'), cTotTime = I('Total Time'), cAvail = I('% Availability'), cUtil = I('% Utilization'),
        cAir = I('Air'), cSolar = I('Solar Terpakai (ltr)'), cBSolar = I('Biaya Solar (Std)'), cBUpah = I('Biaya Upah'),
        cBAlat = I('Biaya Alat'), cBTotal = I('Biaya Total'), cRpHa = I('Rp/Ha'),
        cKwh = (I('Kosumsi kWh') !== undefined ? I('Kosumsi kWh') : (I('Konsumsi kWh') !== undefined ? I('Konsumsi kWh') : I('kwh'))),
        cHaHari = I('Ha/Hari'),
        cHaJam = I('Ha/Jam'),
        cSolarJam = I('Solar Ltr/jam') !== undefined ? I('Solar Ltr/jam') : I('Ltr/Jam'),
        cSolarHa = I('Solar Ltr/Ha') !== undefined ? I('Solar Ltr/Ha') : I('Ltr/Ha'), cJEng = I('Jenis Engine'),
        cBulan = I('R Bulan');
  need('Date'); need('Wilayah'); need('Luas Siram'); need('Biaya Total');

  const out = [];
  let badOverlay = 0;
  const lokasiToWil = {};
  if (cWil !== undefined && cLok !== undefined) {
    for (let r = 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row) continue;
      const w = String(row[cWil] || '').trim();
      const l = String(row[cLok] || '').trim();
      if (w && l) {
        if (!(l in lokasiToWil)) lokasiToWil[l] = w;
        else if (lokasiToWil[l] !== w) lokasiToWil[l] = null; // lokasi ambigu: jangan menebak
      }
    }
  }
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.length < 3) continue;
    const sheetRow = r + 1;
    const rawDate = cDate !== undefined ? row[cDate] : '';
    // Overlay tanggal (kolom B) dipakai hanya bila valid; kalau tidak (mis. susunan kolom sheet
    // berubah) baris ini jatuh ke tanggal dari CSV supaya tidak ada baris yang hilang.
    // Tanggal dari CSV ("31-Okt") + tahun dari peta bulan->tahun.
    const baseDate = parseShortDate(rawDate, fallbackYear);
    let date = baseDate;
    if (baseDate && yearOfMonth) {
      const th = yearOfMonth[baseDate.getMonth()];
      if (th && th !== baseDate.getFullYear()) {
        const d2 = new Date(th, baseDate.getMonth(), baseDate.getDate());
        if (!isNaN(d2)) date = d2;
      }
    }
    if (date && !yearOfMonth) badOverlay++;
    if (!date || isNaN(date)) {
      _dqCatatKosong({
        sheet: 'ZPAS637',
        baris: sheetRow,
        kolom: 'Date',
        huruf: cDate !== undefined ? colLetter(cDate) : 'B',
        nilai: String(rawDate || '(kosong)'),
        konteks: `Baris ${sheetRow}`,
        kesalahan: 'Tanggal aktivitas siram kosong atau format tanggal tidak valid.',
        autoHealed: false,
        rekomendasi: `Isi tanggal yang valid pada sel ${cDate !== undefined ? colLetter(cDate) : 'B'}${sheetRow}`
      });
      continue;
    }
    // v1.23.16: Operating Time memakai nilai ASLI (bukan CSV yang sudah dibulatkan).
    // Overlay memakai kolom M; jangan terapkan bila header telah bergeser.
    const exactOperRow = exactArr && cOper === 12 ? parseFloat(exactArr[r - 1]) : NaN;
    const g = (i) => (i === undefined || i < 0 || row[i] === undefined ? '' : row[i]);
    const num = (i) => {
      if (i === undefined || i < 0) return 0;
      if (_dqCtx) { _dqCtx.kolom = header[i] || ('kolom ' + (i + 1)); _dqCtx.huruf = colLetter(i); }
      const v = toNumFast(row[i]);
      _dqCekBatas(v);
      return v;
    };
    let wilayah = g(cWil).trim();
    const engine = g(cEng).trim(), irigator = g(cIri).trim(), lokasi = g(cLok).trim();
    let wilayahAutoHealed = false;
    if (!wilayah) {
      if (lokasi && lokasiToWil[lokasi]) {
        wilayah = lokasiToWil[lokasi];
        wilayahAutoHealed = true;
        _dqCatatKosong({
          sheet: 'ZPAS637',
          baris: sheetRow,
          kolom: 'Wilayah',
          huruf: colLetter(cWil),
          nilai: '(kosong)',
          konteks: `Lokasi: ${lokasi}, Engine: ${engine || '-'}, Tanggal: ${rawDate}`,
          autoHealed: `Dipulihkan otomatis ke wilayah "${wilayah}" berdasarkan histori petak ${lokasi}`,
          rekomendasi: `Isi sel ${colLetter(cWil)}${sheetRow} dengan "${wilayah}"`
        });
      } else {
        _dqCatatKosong({
          sheet: 'ZPAS637',
          baris: sheetRow,
          kolom: 'Wilayah',
          huruf: colLetter(cWil),
          nilai: '(kosong)',
          konteks: `Lokasi: ${lokasi || '-'}, Engine: ${engine || '-'}, Tanggal: ${rawDate}`,
          autoHealed: false,
          rekomendasi: `Lengkapi wilayah pada sel ${colLetter(cWil)}${sheetRow}`
        });
      }
    }
    if (!lokasi) {
      _dqCatatKosong({
        sheet: 'ZPAS637',
        baris: sheetRow,
        kolom: 'Lokasi',
        huruf: colLetter(cLok),
        nilai: '(kosong)',
        konteks: `Wilayah: ${wilayah || '-'}, Engine: ${engine || '-'}, Tanggal: ${rawDate}`,
        autoHealed: false,
        rekomendasi: `Lengkapi lokasi petak pada sel ${colLetter(cLok)}${sheetRow}`
      });
    }
    if (!engine) {
      _dqCatatKosong({
        sheet: 'ZPAS637',
        baris: sheetRow,
        kolom: 'Engine',
        huruf: colLetter(cEng),
        nilai: '(kosong)',
        konteks: `Wilayah: ${wilayah || '-'}, Lokasi: ${lokasi || '-'}, Tanggal: ${rawDate}`,
        autoHealed: false,
        rekomendasi: `Lengkapi kode engine pada sel ${colLetter(cEng)}${sheetRow}`
      });
    }

    _dqCtx = { baris: sheetRow, kolom: '', huruf: '' };
    const yr = date.getFullYear(), mo = date.getMonth();
    const rowBSolar = num(cBSolar), rowBUpah = num(cBUpah), rowBAlat = num(cBAlat);
    const rowSolarVal = num(cSolar);          // v1.23.16: dasar hitung ulang AG/AH/AI
    const rowBTotRaw = num(cBTotal);
    const rawBTotStr = g(cBTotal).trim();
    let rowBTotal = rowBTotRaw;
    let bTotalAutoHealed = false;
    if (!rawBTotStr && (rowBSolar > 0 || rowBUpah > 0 || rowBAlat > 0)) {
      rowBTotal = rowBSolar + rowBUpah + rowBAlat;
      bTotalAutoHealed = true;
      const hSolar = colLetter(cBSolar), hUpah = colLetter(cBUpah), hAlat = colLetter(cBAlat), hTot = colLetter(cBTotal);
      _dqCatatRumus({
        sheet: 'ZPAS637',
        baris: sheetRow,
        kolom: 'Biaya Total',
        huruf: hTot,
        nilai: '(rumus kosong)',
        konteks: `Lokasi: ${lokasi}, Engine: ${engine}, Tanggal: ${rawDate}`,
        autoHealed: `Dihitung otomatis: Biaya Solar (${formatRupiah(rowBSolar)}) + Upah (${formatRupiah(rowBUpah)}) + Alat (${formatRupiah(rowBAlat)}) = ${formatRupiah(rowBTotal)}`,
        rekomendasi: `Tarik rumus pada sel ${hTot}${sheetRow}: =${hSolar}${sheetRow}+${hUpah}${sheetRow}+${hAlat}${sheetRow}`
      });
    }
    const rowLuas = num(cLuas);
    const rowRpHaRaw = num(cRpHa);
    const rawRpHaStr = g(cRpHa).trim();
    let rowRpHa = (rowRpHaRaw > 0) ? rowRpHaRaw : (rowLuas > 0 ? rowBTotal / rowLuas : 0);
    if (!rawRpHaStr && rowLuas > 0 && rowBTotal > 0 && cRpHa !== undefined) {
      _dqCatatRumus({
        sheet: 'ZPAS637',
        baris: sheetRow,
        kolom: 'Rp/Ha',
        huruf: colLetter(cRpHa),
        nilai: '(rumus kosong)',
        konteks: `Lokasi: ${lokasi}, Luas: ${formatNumber(rowLuas, 2)} Ha, Biaya: ${formatRupiah(rowBTotal)}`,
        autoHealed: `Dihitung otomatis: Biaya Total / Luas Siram = ${formatRupiah(rowRpHa)}/Ha`,
        rekomendasi: `Tarik rumus pada sel ${colLetter(cRpHa)}${sheetRow}: =${colLetter(cBTotal)}${sheetRow}/${colLetter(cLuas)}${sheetRow}`
      });
    }

    const rawTotOperStr = g(cTotOper).trim();
    let rowPrep = num(cPrep), rowOper = num(cOper);
    // Koreksi pembulatan CSV dengan nilai asli dari sheet (hanya bila berbeda).
    if (cOper !== undefined && isFinite(exactOperRow) && exactOperRow !== rowOper) {
      _exactDipakai++;
      rowOper = exactOperRow;
    }
    const rowTotOperRaw = num(cTotOper);
    // "Tot. Oper. Time" TIDAK dilaporkan sebagai rumus kosong lagi (v1.23.2).
    // Audit data 17.660 baris: kolom ini bukan rumus melainkan angka waktu terpakai yang
    // diisi manual dan memang boleh lebih kecil dari Prepare+Operating (mis. Oper 17 +
    // Prep 1,5 = 18,5, sheet mencatat 18 karena alat berhenti lebih awal). Dashboard hanya
    // memakai nilai yang ada; bila kosong, dipakai Prepare+Operating sebagai perkiraan
    // tanpa diklaim sebagai "koreksi pasti".
    let rowTotOper = rowTotOperRaw;
    if (!rawTotOperStr && (rowPrep > 0 || rowOper > 0) && cTotOper !== undefined) {
      rowTotOper = rowPrep + rowOper;
    }

    // v1.23.16: kolom turunan murni (tanpa ROUND di sheet) dihitung ulang dari nilai eksak.
    // CSV membulatkan AG/AH/AI ke 2 desimal (0,1875 -> "0,19"), sehingga akumulasi meleset
    // +3,84 Ha/Jam dan -1,71 L/Ha. Karena rumus sheet-nya =I/M, =Y/M, =Y/I (tanpa ROUND),
    // hasil hitung ulang IDENTIK dengan spreadsheet. Penjagaan: hanya dipakai bila nilai
    // CSV memang cocok dengan hasil hitung dalam toleransi pembulatan; bila tidak cocok
    // (sel diisi manual), nilai CSV dipertahankan apa adanya.
    let rowHaJam = num(cHaJam), rowSolarJam = num(cSolarJam), rowSolarHa = num(cSolarHa);
    // Kolom yang selnya kosong di sheet jangan diisi hasil hitung (biar tetap 0/kosong).
    const dekat = (kolomIdx, csvVal, hitung) => {
      if (kolomIdx === undefined || kolomIdx < 0) return false;
      const mentah = g(kolomIdx);
      if (mentah === '' || mentah === undefined || mentah === null) return false;
      // Toleransi = galat pembulatan 2 desimal DI CSV (0,005) + galat pembulatan
      // hasil hitung kita sendiri (0,0005), ditambah sedikit kelonggaran relatif.
      // Di luar toleransi ini nilainya dianggap diisi manual -> tidak ditimpa.
      return Math.abs(csvVal - hitung) <= Math.max(0.0056, Math.abs(hitung) * 0.001);
    };
    if (rowOper > 0) {
      const hHa = rowLuas / rowOper, hAh = rowSolarVal / rowOper;
      if (dekat(cHaJam, rowHaJam, hHa)) rowHaJam = hHa;
      if (dekat(cSolarJam, rowSolarJam, hAh)) rowSolarJam = hAh;
    }
    if (rowLuas > 0) {
      const hAi = rowSolarVal / rowLuas;
      if (dekat(cSolarHa, rowSolarHa, hAi)) rowSolarHa = hAi;
    }

    const d = {
      date,
      dateLabel: rawDate,
      wilayah, lokasi, engine, irigator,
      jenisIrigator: g(cJIri).trim(),
      planTime: num(cPlan), luasSiram: rowLuas, luasCek: 0,
      kecepatan: num(cKec), tebalSiram: num(cTebal),
      prepareTime: rowPrep, operatingTime: rowOper, waitingTime: num(cWait),
      repair: num(cRep), downTime: num(cDown), standby: num(cStand), offTime: num(cOff),
      totOperTime: rowTotOper, totalAvail: num(cTotAvail), totalTime: num(cTotTime),
      availability: num(cAvail), utilization: num(cUtil), air: num(cAir),
      solarTerpakai: num(cSolar),
      biayaSolar: rowBSolar, biayaUpah: rowBUpah, biayaAlat: rowBAlat, biayaTotal: rowBTotal,
      rpPerHa: rowRpHa, kwh: num(cKwh), haPerHari: num(cHaHari), haPerJam: rowHaJam,
      solarPerJam: rowSolarJam, solarPerHa: rowSolarHa,
      jenisEngine: g(cJEng).trim(),
      // v1.23.22: kolom AM "Power Engine" (45 / 75 / 130 / 150 / 220 / 260)
      powerEngine: powerEngineBersih(g(I('Power Engine'))),
      bulanR: g(cBulan).trim(),          // kolom A sheet: bantu bulan (Mei..Sep)
      _y: yr, _m: mo,
      _hasIssue: wilayahAutoHealed || bTotalAutoHealed,
      _bTotalAutoHealed: bTotalAutoHealed,
      _wilayahAutoHealed: wilayahAutoHealed,
      _s: ''   // indeks pencarian, diisi di bawah
    };
    d._s = (lokasi + ' ' + engine + ' ' + irigator + ' ' + wilayah + ' ' + d.jenisIrigator + ' ' + d.jenisEngine + ' ' +
            (d.kwh ? 'kwh ' + d.kwh + ' ' : '') + formatDateISO(date) + ' ' + rawDate).toLowerCase();
    out.push(d);
  }

  if (badOverlay) console.warn('[data] peta tahun-bulan tidak tersedia untuk ' + badOverlay + ' baris -> memakai tahun cadangan ' + fallbackYear);
  if (out.length) {
    try {
      let maxY = out[0]._y;
      for (let i = 1; i < out.length; i++) if (out[i]._y > maxY) maxY = out[i]._y;
      localStorage.setItem('pg2-year', String(maxY));
    } catch (e) {}
  }
  _dqSelesai();
  console.debug('[data] CSV', rows.length - 1, 'baris ->', out.length, 'dipakai dalam', Math.round(performance.now() - t0), 'ms');
  return out;
}

// ============================================================
// SHEET "INDEX SOLAR" - evaluasi pemakaian solar per engine
// Kolom: Kode Engine, Tanggal Siram, Wilayah, Lokasi, Kode Irrigator, Jenis Engine,
//        Pemakaian Solar, Jam Operaton, Liter/jam, Kalibrasi, Justifikasi, Selisih
// ============================================================
const _norm = (h) => String(h || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function colIndex(headers, candidates) {
  const map = {};
  for (let i = 0; i < headers.length; i++) map[_norm(headers[i])] = i;
  for (let i = 0; i < candidates.length; i++) {
    const k = _norm(candidates[i]);
    if (map[k] !== undefined) return map[k];
  }
  return -1;
}
// "9/21/2026" (bulan/tanggal/tahun gaya sheet) -> "21-Sep" + objek Date
function parseIndexDate(str, fallbackYear) {
  const t = String(str || '').trim();
  if (!t) return { label: '', date: null };
  const m = t.match(/^\s*(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/);
  if (m) {
    let a = parseInt(m[1], 10), b = parseInt(m[2], 10), y = parseInt(m[3], 10);
    if (y < 100) y += 2000;
    let day = a, mon = b;
    if (a > 12) { day = a; mon = b; }          // pasti tanggal/bulan
    else if (b > 12) { day = b; mon = a; }     // bulan/tanggal
    else { day = b; mon = a; }                 // gaya default sheet: bulan/tanggal
    const NAMA = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
    const mon0 = Math.min(11, Math.max(0, mon - 1));
    return { label: `${day}-${NAMA[mon0]}`, date: new Date(y, mon0, day) };
  }
  const fallback = parseShortDate(t, fallbackYear);
  return { label: t, date: fallback };
}
// Buang satuan "Liter" pada kolom Selisih -> angka
function parseSelisih(v, i, headers) {
  if (_dqCtx) { _dqCtx.kolom = (i >= 0 && headers[i]) ? headers[i] : '?'; _dqCtx.huruf = i >= 0 ? colLetter(i) : '?'; }
  if (v === null || v === undefined || v === '') return 0;
  const t = String(v).replace(/[^0-9,.-]/g, '').trim();
  const vNum = toNumFast(t);
  _dqCekBatas(vNum);
  return vNum;
}
function parseIndexSolar(csvText) {
  if (!csvText) return [];
  const rows = parseCSVFast(csvText);
  if (rows.length < 2) return [];
  const headers = rows[0].map(h => h.trim());
  const cEngine = colIndex(headers, ['Kode Engine', 'Engine']);
  const cDate = colIndex(headers, ['Tanggal Siram', 'Tanggal']);
  const cWil = colIndex(headers, ['Wilayah']);
  const cLok = colIndex(headers, ['Lokasi']);
  const cIri = colIndex(headers, ['Kode Irrigator', 'Kode Irigator', 'Irigator']);
  const cJenis = colIndex(headers, ['Jenis Engine', 'Jenis Engine (Kategori)']);
  const cJIri = colIndex(headers, ['Jenis Irrigator', 'Jenis Irigator']);
  const cSolar = colIndex(headers, ['Pemakaian Solar', 'Solar Terpakai']);
  const cJam = colIndex(headers, ['Jam Operaton', 'Jam Operation', 'Jam Operasi', 'Jam']);
  const cLpj = colIndex(headers, ['Liter/jam', 'Liter per jam']);
  const cKal = colIndex(headers, ['Kalibrasi']);
  const cJust = colIndex(headers, ['Justifikasi']);
  const cDev = colIndex(headers, ['Deviasi L/jam', 'Deviasi', 'Deviasi L/j']);
  const cSel = colIndex(headers, ['Selisih']);
  const cReason = colIndex(headers, ['Reason', 'Alasan', 'Rekomendasi', 'Keterangan']);
  if (cEngine < 0) { console.warn('[index solar] kolom "Kode Engine" tidak ditemukan'); return []; }
  _dqMulai('Index Solar');

  let fallbackYear = new Date().getFullYear();
  try { const y = parseInt(localStorage.getItem('pg2-year'), 10); if (y) fallbackYear = y; } catch (e) {}

  const out = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || !row.length) continue;
    const g = (i) => (i < 0 || row[i] === undefined ? '' : String(row[i]).trim());
    const numI = (i) => { if (_dqCtx) { _dqCtx.kolom = (i >= 0 && headers[i]) ? headers[i] : '?'; _dqCtx.huruf = i >= 0 ? colLetter(i) : '?'; } const v = toNumFast(g(i)); _dqCekBatas(v); return v; };
    const engine = g(cEngine);
    if (!engine) continue;
    _dqCtx = { baris: r + 1, kolom: '', huruf: '' };
    const solar = numI(cSolar);
    const jam = numI(cJam);
    const kalibrasi = numI(cKal);
    const justifikasiRaw = g(cJust);
    const wilayah = g(cWil);
    const tgl = parseIndexDate(g(cDate), fallbackYear);
    const lpjSheet = numI(cLpj);
    const isSpe = (g(cJenis) === 'SPE') || (engine && engine.startsWith('SPE'));
    const lpjAktual = (!isSpe && jam > 0) ? solar / jam : 0;          // dihitung sendiri agar akurat
    const aktif = !/tidak/i.test(wilayah) && !/^tid$/i.test(g(cJenis)) && jam > 0;
    // Anomali: pemakaian jauh di atas kalibrasi (khusus mesin diesel dengan kalibrasi)
    const anomali = aktif && !isSpe && kalibrasi > 0 && lpjAktual > kalibrasi * 5;
    let justifikasi;
    if (!aktif) {
      justifikasi = 'Tidak Ada Siram';
    } else if (isSpe) {
      justifikasi = 'SPE'; // Mesin Elektrik PLN (100% Listrik, Bebas Solar)
    } else if (/boros/i.test(justifikasiRaw)) {
      justifikasi = 'Boros';
    } else if (/hemat/i.test(justifikasiRaw)) {
      justifikasi = 'Hemat';
    } else if (kalibrasi > 0 && lpjAktual > kalibrasi) {
      justifikasi = 'Boros';
    } else {
      justifikasi = 'Hemat';
    }
    const deviasiRaw = g(cDev);
    const deviasiSheet = (cDev >= 0 && deviasiRaw !== '' && !isNaN(toNumFast(deviasiRaw))) ? toNumFast(deviasiRaw) : null;
    if (deviasiSheet !== null && _dqCtx) {
      _dqCtx.kolom = (cDev >= 0 && headers[cDev]) ? headers[cDev] : 'Deviasi L/jam';
      _dqCtx.huruf = cDev >= 0 ? colLetter(cDev) : '?';
      _dqCekBatas(deviasiSheet);
    } else if (aktif && !isSpe && kalibrasi > 0 && cDev >= 0 && deviasiRaw === '') {
      const devCalc = lpjAktual - kalibrasi;
      _dqCatatRumus({
        sheet: 'Index Solar',
        baris: r + 1,
        kolom: 'Deviasi L/jam',
        huruf: colLetter(cDev),
        nilai: '(rumus kosong)',
        konteks: `Engine: ${engine}, Kalibrasi: ${kalibrasi}, Aktual: ${formatNumber(lpjAktual, 1)}`,
        autoHealed: `Dihitung otomatis: Aktual (${formatNumber(lpjAktual, 1)}) - Kalibrasi (${kalibrasi}) = ${formatNumber(devCalc, 1)} L/jam`,
        rekomendasi: `Tarik rumus sel ${colLetter(cDev)}${r + 1} di sheet Index Solar`
      });
    }

    if (aktif && (!wilayah || wilayah === '-')) {
      _dqCatatKosong({
        sheet: 'Index Solar',
        baris: r + 1,
        kolom: 'Wilayah',
        huruf: cWil >= 0 ? colLetter(cWil) : 'D',
        nilai: '(kosong)',
        konteks: `Engine: ${engine}, Tanggal: ${tgl.label}`,
        autoHealed: false,
        rekomendasi: `Isi wilayah operasi pada sel ${cWil >= 0 ? colLetter(cWil) : 'D'}${r + 1} di sheet Index Solar`
      });
    }

    const reasonRaw = g(cReason);
    const reason = reasonRaw ? reasonRaw.trim() : (justifikasi === 'Hemat' ? 'Aman' : 'Kalibrasi Ulang');
    const selisihRaw = g(cSel);
    out.push({
      engine,
      tanggalLabel: tgl.label,
      date: tgl.date,
      _y: tgl.date ? tgl.date.getFullYear() : 0,
      _m: tgl.date ? tgl.date.getMonth() : -1,
      wilayah: aktif ? wilayah : 'Tidak Ada Siram',
      lokasi: g(cLok),
      irigator: g(cIri),
      jenis: g(cJenis) || '-',
      powerEngine: '-',                 // v1.23.22: sheet Index Solar tidak punya kolom Power Engine
      jenisIrigator: g(cJIri) || '-',
      solar, jam, kalibrasi, lpjSheet, lpjAktual,
      selisihRaw,
      selisih: parseSelisih(selisihRaw, cSel, headers),
      deviasiSheet,
      deviasi: (deviasiSheet !== null) ? deviasiSheet : (kalibrasi > 0 ? lpjAktual - kalibrasi : 0),
      deviasiAktual: (kalibrasi > 0 ? lpjAktual - kalibrasi : 0),
      justifikasi,
      justifikasiSheet: justifikasiRaw,
      reason,
      aktif, anomali,
      _s: (engine + ' ' + g(cLok) + ' ' + g(cIri) + ' ' + g(cJIri) + ' ' + wilayah + ' ' + g(cJenis) + ' ' + tgl.label + ' ' + reason + ' ' + justifikasi).toLowerCase()
    });
  }
  _dqSelesai();
  console.debug('[index solar]', out.length, 'engine dibaca (', out.filter(x => x.aktif).length, 'aktif )');
  return out;
}

// Parser JSON gviz penuh (fallback) - satu lintasan, tanpa closure per baris
function parseGvizJSON(text) {
  const m = text.match(/setResponse\(([\s\S]+)\)/);
  if (!m) throw new Error('Respons gviz tidak valid');
  const data = JSON.parse(m[1]);
  const cols = data.table.cols.map(c => c.label);
  const idx = {};
  for (let i = 0; i < cols.length; i++) idx[cols[i]] = i;
  const rows = data.table.rows;
  const out = [];
  const lokasiToWil = {};
  const iWil = idx['Wilayah'], iLok = idx['Lokasi'];
  if (iWil !== undefined && iLok !== undefined) {
    for (let r = 0; r < rows.length; r++) {
      const c = rows[r].c;
      if (c && c[iWil] && c[iLok] && c[iWil].v && c[iLok].v) {
        const w = String(c[iWil].v).trim(), l = String(c[iLok].v).trim();
        if (w && l) {
          if (!(l in lokasiToWil)) lokasiToWil[l] = w;
          else if (lokasiToWil[l] !== w) lokasiToWil[l] = null; // lokasi ambigu: jangan menebak
        }
      }
    }
  }
  for (let r = 0; r < rows.length; r++) {
    const c = rows[r].c; if (!c) continue;
    const val = (label) => { const i = idx[label]; return i === undefined || !c[i] ? null : c[i].v; };
    const str = (label) => { const v = val(label); return v ? String(v).trim() : ''; };
    const num = (label) => { const n = Number(val(label)); return isNaN(n) ? 0 : n; };
    const date = parseGvizDate(val('Date')) || parseGvizDate(c[idx['Date']] && c[idx['Date']].f);
    if (!date || isNaN(date)) continue;
    const rowBSolar = num('Biaya Solar (Std)'), rowBUpah = num('Biaya Upah'), rowBAlat = num('Biaya Alat');
    const rowBTotRaw = num('Biaya Total');
    const rowBTotal = (rowBTotRaw > 0) ? rowBTotRaw : (rowBSolar + rowBUpah + rowBAlat);
    const rowLuas = num('Luas Siram');
    const rowRpHaRaw = num('Rp/Ha');
    const rowRpHa = (rowRpHaRaw > 0) ? rowRpHaRaw : (rowLuas > 0 ? rowBTotal / rowLuas : 0);
    let wilayah = str('Wilayah');
    const lokasi = str('Lokasi');
    if (!wilayah && lokasi && lokasiToWil[lokasi]) wilayah = lokasiToWil[lokasi];
    const d = {
      date, dateLabel: '',
      wilayah, lokasi, engine: str('Engine'), irigator: str('Irigator'),
      jenisIrigator: str('Jenis Irigator'),
      planTime: num('Plan Time'), luasSiram: rowLuas,
      luasCek: idx['Luas Cek'] !== undefined ? num('Luas Cek') : 0,
      kecepatan: num('Kecepatan Rata-rata'), tebalSiram: num('Tebal Siram'),
      prepareTime: num('Prepare Time'), operatingTime: num('Operating Time'), waitingTime: num('Waiting Time'),
      repair: num('Repair'), downTime: num('Down Time'), standby: num('Standby'), offTime: num('Off Time'),
      totOperTime: num(idx['Tot, Oper, Time'] !== undefined ? 'Tot, Oper, Time' : 'Tot. Oper. Time'), totalAvail: num('Total Avail'), totalTime: num('Total Time'),
      availability: num('% Availability'), utilization: num('% Utilization'), air: num('Air'),
      solarTerpakai: num('Solar Terpakai (ltr)'),
      biayaSolar: rowBSolar, biayaUpah: rowBUpah, biayaAlat: rowBAlat,
      biayaTotal: rowBTotal, rpPerHa: rowRpHa,
      kwh: num('Kosumsi kWh') || num('Konsumsi kWh') || num('kwh'),
      haPerHari: num('Ha/Hari'), haPerJam: num('Ha/Jam'),
      solarPerJam: num(idx['Solar Ltr/jam'] !== undefined ? 'Solar Ltr/jam' : 'Ltr/Jam'),
      solarPerHa: num(idx['Solar Ltr/Ha'] !== undefined ? 'Solar Ltr/Ha' : 'Ltr/Ha'), jenisEngine: str('Jenis Engine'),
      // v1.23.22: kolom AM "Power Engine" (45 / 75 / 130 / 150 / 220 / 260)
      powerEngine: powerEngineBersih(str('Power Engine')),
      bulanR: str('R Bulan'),
      _y: date.getFullYear(), _m: date.getMonth(), _s: ''
    };
    d._s = (d.lokasi + ' ' + d.engine + ' ' + d.irigator + ' ' + d.wilayah + ' ' + d.jenisIrigator + ' ' + d.jenisEngine + ' ' +
            (d.powerEngine && d.powerEngine !== '-' ? d.powerEngine + ' hp ' : '') +
            (d.kwh ? 'kwh ' + d.kwh + ' ' : '') + formatDateISO(date)).toLowerCase();
    out.push(d);
  }
  return out;
}

// Batas waktu untuk janji fetch (supaya unduhan awal yang menggantung tidak memblokir dashboard)
function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout ' + (label || ''))), ms))
  ]);
}

// --- fetch dengan timeout + retry ---
async function fetchText(url, timeoutMs = REQ_TIMEOUT_MS) {
  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.text();
  } finally { clearTimeout(tid); }
}

// --- Cache Storage untuk payload mentah (muat instan di kunjungan berikutnya) ---
async function cacheGet(key) {
  try { const c = await caches.open(DATA_CACHE); const r = await c.match(key); return r ? await r.text() : null; } catch (e) { return null; }
}
async function cachePut(key, text) {
  if (!text) return;
  try {
    const c = await caches.open(DATA_CACHE);
    await c.put(new Request(key), new Response(text, { headers: { 'content-type': 'text/plain' } }));
  } catch (e) { console.debug('[cache] gagal simpan', e && e.message); }
}
function readMeta() {
  try { const m = JSON.parse(localStorage.getItem(META_KEY) || 'null'); return (m && m.sig) ? m : null; } catch (e) { return null; }
}
function writeMeta(meta) { try { localStorage.setItem(META_KEY, JSON.stringify(meta)); } catch (e) {} }
// Probe ringan (3 kueri paralel + CSV Index Solar ~16 KB): jumlah baris + 3 baris teratas + 3 baris terbawah
// kolom tanggal. Baris teratas statis (data lama), baris terbawah menangkap data baru.
// Dipakai sync otomatis agar unduhan penuh 4-5 MB dilewati bila data tidak berubah.
// Gagal probe = lanjut unduhan penuh.
const probeUrlFor = (q) => `${GVIZ_BASE}?tq=${encodeURIComponent(q)}&tqx=out:json&sheet=${SHEET_NAME}`;
async function fetchProbeSig(letter) {
  try {
    const col = letter || DATE_COL;
    const [a, b, c, idx] = await Promise.all([
      fetchText(probeUrlFor(`select count(${col})`), 12000),
      fetchText(probeUrlFor(`select ${col} limit 3`), 12000),
      fetchText(probeUrlFor(`select ${col} order by ${col} desc limit 3`), 12000),
      fetchText(INDEX_URL, 12000).catch(() => null)   // v1.16.0: edit Index Solar ikut memicu sync
    ]);
    if (!a || !b || !c) return null;
    return fingerprint(a + '|' + b + '|' + c + '|' + (idx ? fingerprint(idx) : '-'));
  } catch (e) { return null; }
}

// Sidik jari FNV-1a penuh atas seluruh isi: setiap perubahan 1 karakter terdeteksi.
// (v1.9.0: sampling ~2.048 titik sebelumnya membuat koreksi kecil tak terdeteksi dan
// tak pernah tampil; pindai penuh 4 MB hanya ~10-30 ms sekali per sync.)
function fingerprint(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return text.length + ':' + h.toString(36);
}

// Semua input yang mempengaruhi hasil harus ikut sidik jari.
function payloadSignature(csv, dates, index, exact) {
  return [csv, dates, index, exact].map(v => v ? fingerprint(v) : '-').join('|');
}

// Ambil payload (CSV + tanggal) - CSV utama, JSON penuh bila gagal
async function fetchPayload({ preferCache = false } = {}) {
  if (preferCache) {
    const [csv, dates, index, exact] = await Promise.all([cacheGet(CSV_URL), cacheGet(datesUrlFor(dateLetter())), cacheGet(INDEX_URL), cacheGet(EXACT_URL)]);
    if (csv && csv.length > 1000) {
      const meta = readMeta();
      // v1.23.21 — PERBAIKAN PENTING (akar masalah "sync tidak mengubah tanggal"):
      // dulu sig payload cache diambil dari meta.sig (sidik jari unduhan TERAKHIR),
      // padahal isi cache bisa BERBEDA dari itu (mis. cache tertinggal beberapa hari).
      // Akibatnya saat Sync mengunduh data baru, sidik jarinya kebetulan sama dengan
      // meta.sig lama -> dianggap "tidak berubah" -> payload baru DIBUANG dan yang
      // tampil tetap data basi selamanya. Sekarang sig dihitung dari ISI cache
      // yang benar-benar dipakai, sehingga data baru selalu terdeteksi berbeda.
      const sigCache = payloadSignature(csv, dates, index, exact);
      return { csv, dates, index, exact, sig: sigCache, ts: meta ? meta.ts : Date.now(), fromCache: true };
    }
    return null;   // cache kosong / belum ada: jangan unduh ulang dari jaringan di sini (sudah ditangani netPromise)
  }
  // paralel: CSV (sumber utama) + kolom tanggal (~3 KB) + Index Solar (~16 KB).
  // Kalau index.html sudah memulai unduhan lebih awal, hasilnya dipakai ulang di sini.
  let csv = null, dates = null, index = null, exact = null;
  const earlyCsv = window.__pgCsvEarly, earlyDates = window.__pgDatesEarly, earlyIndex = window.__pgIndexEarly;
  if (earlyCsv || earlyDates || earlyIndex) {
    // v1.23.21: unduhan awal TIDAK dibatalkan lagi.
    // Dulu: bila lewat tenggang 45 s, unduhan 6,2 MB di-abort lalu diunduh ULANG dari
    // nol. Di jaringan lambat (<=500 KB/s) ini berujung dashboard berhenti di
    // "Syncing..." lebih dari 80 detik, dan bila pengguna menutup aplikasi -> data
    // baru tidak pernah tersimpan. Sekarang: tunggu lebih sabar (120 s) dan bila
    // memang belum selesai, biarkan unduhan awal jalan terus (tidak dibatalkan)
    // sementara satu percobaan ulang dijalankan; mana pun yang siap duluan dipakai.
    const pakaiAwal = (p, nama) => p ? withTimeout(p, EARLY_GRACE_MS, nama).catch(() => null) : Promise.resolve(null);
    const [c, d, idx] = await Promise.all([pakaiAwal(earlyCsv, 'csv'), pakaiAwal(earlyDates, 'dates'), pakaiAwal(earlyIndex, 'index')]);
    csv = c; dates = d; index = idx;
    window.__pgCsvEarly = null; window.__pgDatesEarly = null; window.__pgIndexEarly = null;   // lepas teks dari memori
  }
  const indexPromise = index ? Promise.resolve(index) : fetchText(INDEX_URL).catch(() => null);   // ~16 KB, dijalankan paralel
  // v1.23.16: nilai asli Operating Time (~93 KB setelah dirapikan). Opsional: bila gagal,
  // dashboard tetap jalan memakai CSV (angka lama, sedikit dibulatkan).
  const exactPromise = fetchText(EXACT_URL, 20000)
    .then(t => parseExactColumn(t))
    .catch(() => null);
  // v1.23.23 — kolom tanggal hanya DIPAKAI kalau cepat (maks 6 detik).
  // Query "group by tahun, bulan" dihitung ulang Google untuk seluruh sheet dan
  // terukur butuh 1,8-5,2 detik; sementara jawabannya sebenarnya sudah ada di CSV
  // (kolom "R Bulan" + tanggal "25-Nov"), lihat petaTahunDariCsv(). Dulu query ini
  // ditunggu tanpa batas -> pada koneksi lambat seluruh dashboard tertahan.
  // Sekarang: tunggu sebentar; bila lewat, dashboard langsung jalan tanpa menggantung,
  // dan hasil query tetap disimpan ke cache untuk muat berikutnya.
  const datesWaitMs = 6000;
  if (!csv) {
    csv = await fetchText(CSV_URL).catch(() => null);
  }
  if (!dates) {
    let selesai = false;
    const pDate = fetchText(DATES_URL).then(v => { selesai = true; return v; }).catch(() => { selesai = true; return null; });
    dates = await withTimeout(pDate, datesWaitMs, 'dates').catch(() => null);
    if (dates === null && !selesai) {
      // biarkan unduhan berjalan di latar; hasilnya masuk cache untuk muat berikutnya
      pDate.then(v => { if (v) cachePut(DATES_URL, v).catch(() => {}); }).catch(() => {});
      console.info('[data] query tahun-bulan lambat -> memakai kolom bulan dari CSV');
    }
  }
  index = await indexPromise;
  exact = await exactPromise;
  const ts = Date.now();
  if (csv && csv.length > 1000) {
    return { csv, dates, index, exact,
             sig: payloadSignature(csv, dates, index, exact), ts, fromCache: false };
  }
  // CSV bermasalah -> baru ambil JSON gviz penuh (jauh lebih besar, hanya sebagai cadangan)
  console.warn('[data] CSV gagal, memakai fallback JSON gviz');
  const json = await fetchText(GVIZ_URL);
  if (json) return { csv: null, dates, json, sig: fingerprint(json), ts, fromCache: false };
  throw new Error('Semua sumber data gagal dimuat');
}

// Kompatibilitas: parser lama (dipakai harness/testing) kini memakai parser cepat buildRows()
function parseCSVText(csvText, datesText) { return buildRows(csvText, datesText); }

// Kolom angka yang bisa dicari di kotak pencarian tabel (perilaku lama dipertahankan)
const NUM_SEARCH_FIELDS = ['luasSiram','solarTerpakai','biayaTotal','solarPerHa','solarPerJam','kecepatan','tebalSiram','utilization','availability','rpPerHa','operatingTime','kwh'];
function rowNumericMatch(d, q) {
  for (let i = 0; i < NUM_SEARCH_FIELDS.length; i++) {
    const v = d[NUM_SEARCH_FIELDS[i]];
    if (v && String(v).indexOf(q) !== -1) return true;
  }
  return false;
}

// Filtering
/* v1.23.22 — kolom AM "Power Engine" berisi teks seperti '130', '45', dan 6 baris '#N/A'.
   Nilai dibersihkan jadi teks tanpa desimal agar cocok saat dicentang/diurutkan:
   '130' -> '130', '130.0' -> '130', '#N/A' / kosong -> '-'. */
function powerEngineBersih(nilai) {
  const v = String(nilai == null ? '' : nilai).trim();
  if (!v || v.indexOf('#') === 0 || /^(n\/a|na|null|undefined)$/i.test(v)) return '-';
  const n = parseFloat(v.replace(',', '.'));
  if (isFinite(n) && n > 0) return String(Math.round(n * 10) / 10);
  return '-';
}

function applyFilters() {
  // Satu lintasan untuk semua kondisi (jauh lebih cepat dari berantai .filter())
  const t0 = performance.now();
  const startMs = filters.start ? filters.start.getTime() : null;
  const endMs = filters.end ? (filters.end.getTime() + 86399999) : null;
  const fMonths = filters.months, fWilayah = filters.wilayah, fJenis = filters.jenisEngine, fPower = filters.powerEngine;
  const y = (filters.year !== 'all') ? parseInt(filters.year, 10) : null;
  const q1 = filters.search ? filters.search.toLowerCase() : null;
  // v1.16.0: tableSearch pindah ke renderTable (lokal tabel; dulu mati & bocor ke filter global)

  const out = [];
  for (let i = 0; i < rawData.length; i++) {
    const d = rawData[i];
    const t = d.date.getTime();
    if (startMs !== null && t < startMs) continue;
    if (endMs !== null && t > endMs) continue;
    if (fMonths.size && !fMonths.has(d._m)) continue;
    if (y !== null && !isNaN(y) && d._y !== y) continue;
    if (fWilayah.size && !fWilayah.has(d.wilayah)) continue;
    if (fJenis.size && !fJenis.has(d.jenisEngine)) continue;   // v1.18.0: filter jenis engine multi-pilih
    if (fPower.size && !fPower.has(d.powerEngine || '-')) continue;   // v1.23.22: filter Power Engine
    if (q1 && d._s.indexOf(q1) === -1) continue;
    out.push(d);
  }
  // rawData sudah terurut kronologis sejak muat -> out otomatis terurut tanpa sort ulang
  filteredData = out;
  // filter berubah -> semua hasil turunan (agregasi, statistik, KPI) dihitung ulang
  dataVersion++;
  memoStore.clear();
  dirtyTabs = new Set(TAB_IDS);
  console.debug('[filter]', rawData.length, '->', out.length, 'baris dalam', Math.round(performance.now() - t0), 'ms');
}

// Cache hasil turunan per-versi data (memoization)
function memo(key, fn) {
  const k = key + '@' + dataVersion;
  let v = memoStore.get(k);
  if (v === undefined) { v = fn(); memoStore.set(k, v); }
  return v;
}

function getAggregated(gran) {
  return memo('agg:' + gran, () => getAggregatedRaw(gran));
}
function getAggregatedRaw(gran) {
  // Satu lintasan: kelompokkan + akumulasi semua metrik sekaligus
  const groups = {};
  const keysInOrder = [];
  for (let i = 0; i < filteredData.length; i++) {
    const d = filteredData[i];
    let key;
    if (gran === 'daily') key = formatDateISO(d.date);
    else if (gran === 'weekly') key = getWeekLabel(d.date);
    else key = getMonthLabel(d.date);
    let g = groups[key];
    if (!g) {
      g = groups[key] = {
        key, label: key, date: d.date, count: 0,
        luasSiram: 0, solarTerpakai: 0, solarPerJam: 0, solarPerHa: 0, operatingTime: 0,
        prepareTime: 0, waitingTime: 0, kecepatan: 0, tebalSiram: 0, availability: 0,
        utilization: 0, haPerJam: 0, haPerHari: 0, biayaTotal: 0, rpPerHa: 0, planTime: 0
      };
      keysInOrder.push(key);
    }
    g.count++;
    g.luasSiram += d.luasSiram || 0;
    g.solarTerpakai += d.solarTerpakai || 0;
    g.solarPerJam += d.solarPerJam || 0;
    g.solarPerHa += d.solarPerHa || 0;
    g.operatingTime += d.operatingTime || 0;
    g.prepareTime += d.prepareTime || 0;
    g.waitingTime += d.waitingTime || 0;
    g.kecepatan += d.kecepatan || 0;
    g.tebalSiram += d.tebalSiram || 0;
    g.availability += d.availability || 0;
    g.utilization += d.utilization || 0;
    g.haPerJam += d.haPerJam || 0;
    g.haPerHari += d.haPerHari || 0;
    g.biayaTotal += d.biayaTotal || ((d.biayaSolar||0)+(d.biayaUpah||0)+(d.biayaAlat||0));   // v1.16.0: fallback per baris, konsisten antar tab
    g.rpPerHa += d.rpPerHa || 0;
    g.planTime += d.planTime || 0;
  }
  keysInOrder.sort();   // label 'YYYY-MM' / 'YYYY-Www' / 'YYYY-MM-DD' -> urut otomatis benar
  const result = new Array(keysInOrder.length);
  for (let i = 0; i < keysInOrder.length; i++) {
    const g = groups[keysInOrder[i]];
    const n = g.count || 1;
    result[i] = {
      key: g.key,
      label: g.label,
      date: g.date,
      count: g.count,
      totalLuasSiram: g.luasSiram,
      totalSolar: g.solarTerpakai,
      avgSolarPerJam: g.solarPerJam / n,
      avgSolarPerHa: g.solarPerHa / n,
      avgOperating: g.operatingTime / n,
      avgPrepare: g.prepareTime / n,
      avgWaiting: g.waitingTime / n,
      totalOperating: g.operatingTime,
      avgKecepatan: g.kecepatan / n,
      avgTebal: g.tebalSiram / n,
      avgAvailability: g.availability / n,
      avgUtilization: g.utilization / n,
      avgHaPerJam: g.haPerJam / n,
      avgHaPerHari: g.haPerHari / n,
      totalBiaya: g.biayaTotal,
      avgRpPerHa: g.rpPerHa / n,
      avgPlan: g.planTime / n,
      // Rasio tertimbang (total : total) — benar untuk agregasi lintas aktivitas.
      // Rata-rata baris (avg*) dipertahankan untuk kompatibilitas, tapi tampilan memakai rasio ini.
      ratioSolarPerHa: g.luasSiram ? g.solarTerpakai / g.luasSiram : 0,
      ratioHaPerJam: g.operatingTime ? g.luasSiram / g.operatingTime : 0,
      ratioSolarPerJam: g.operatingTime ? g.solarTerpakai / g.operatingTime : 0,
      ratioRpPerHa: g.luasSiram ? g.biayaTotal / g.luasSiram : 0,
    };
  }
  return result;
}

function getWilayahStats() {
  return memo('wil:' + wilayahSort, () => getWilayahStatsRaw());
}
function getWilayahStatsRaw() {
  // Satu lintasan: akumulasi semua field yang dibutuhkan per wilayah (tanpa reduce berulang)
  const groups = {};
  for (let i = 0; i < filteredData.length; i++) {
    const d = filteredData[i];
    let g = groups[d.wilayah];
    if (!g) g = groups[d.wilayah] = {
      wilayah: d.wilayah, count: 0,
      luasSiram: 0, solarTerpakai: 0, haPerJam: 0, haPerHari: 0, solarPerHa: 0, solarPerJam: 0,
      operatingTime: 0, prepareTime: 0, waitingTime: 0, kecepatan: 0, tebalSiram: 0,
      availability: 0, utilization: 0, rpPerHa: 0, biayaTotal: 0, air: 0,
      biayaSolar: 0, biayaUpah: 0, biayaAlat: 0,
      // Pemisahan mesin diesel vs mesin elektrik (SPE)
      dieselCount: 0, dieselLuas: 0, dieselOperating: 0, dieselSolar: 0,
      kwh: 0, speKwh: 0, speCount: 0, speOperating: 0, speLuas: 0, speEngines: new Set()
    };
    g.count++;
    // Produktivitas, Waktu & Utilisasi: SEMUA ENGINE TERHITUNG (DIESEL + SPE)
    g.luasSiram += d.luasSiram || 0;
    g.operatingTime += d.operatingTime || 0;
    g.prepareTime += d.prepareTime || 0;
    g.waitingTime += d.waitingTime || 0;
    g.kecepatan += d.kecepatan || 0;
    g.tebalSiram += d.tebalSiram || 0;
    g.availability += d.availability || 0;
    g.utilization += d.utilization || 0;
    g.haPerJam += d.haPerJam || 0;
    g.haPerHari += d.haPerHari || 0;
    g.biayaTotal += d.biayaTotal || ((d.biayaSolar||0)+(d.biayaUpah||0)+(d.biayaAlat||0));
    g.air += d.air || 0;
    g.biayaSolar += d.biayaSolar || 0;
    g.biayaUpah += d.biayaUpah || 0;
    g.biayaAlat += d.biayaAlat || 0;
    g.kwh += d.kwh || 0;

    const isSpe = d.jenisEngine === 'SPE' || (d.engine && d.engine.startsWith('SPE'));
    if (isSpe) {
      g.speCount++;
      g.speKwh += d.kwh || 0;
      g.speOperating += d.operatingTime || 0;
      g.speLuas += d.luasSiram || 0;
      if (d.engine) g.speEngines.add(d.engine);
    } else {
      // Khusus mesin diesel (solar)
      g.dieselCount++;
      g.dieselLuas += d.luasSiram || 0;
      g.dieselOperating += d.operatingTime || 0;
      g.dieselSolar += d.solarTerpakai || 0;
      g.solarTerpakai += d.solarTerpakai || 0;
      g.solarPerHa += d.solarPerHa || 0;
      g.solarPerJam += d.solarPerJam || 0;
    }
  }
  const stats = [];
  for (const w in groups) {
    const g = groups[w];
    const n = g.count || 1;
    const avgHaPerJam = g.haPerJam / n, avgSolarPerHa = g.solarPerHa / n;
    // Rasio operasional produktivitas (semua engine)
    const opsHaPerJam = g.operatingTime ? g.luasSiram / g.operatingTime : 0;
    // Rasio operasional bahan bakar (khusus mesin diesel agar tidak terdistorsi 0 L pompa listrik)
    const dieselLtrPerHa = g.dieselLuas ? g.dieselSolar / g.dieselLuas : (g.luasSiram ? g.solarTerpakai / g.luasSiram : 0);
    const dieselLtrPerJam = g.dieselOperating ? g.dieselSolar / g.dieselOperating : (g.operatingTime ? g.solarTerpakai / g.operatingTime : 0);
    const avgDieselSolar = g.dieselCount ? g.dieselSolar / g.dieselCount : (g.solarTerpakai / n);
    stats.push({
      wilayah: g.wilayah,
      count: g.count,
      totalLuas: g.luasSiram,
      avgLuas: g.luasSiram / n,
      totalSolar: g.solarTerpakai,
      avgSolar: avgDieselSolar,
      avgHaPerJam,
      avgHaPerHari: g.haPerHari / n,
      avgSolarPerHa,
      avgSolarPerJam: g.solarPerJam / n,
      avgOperating: g.operatingTime / n,
      avgPrepare: g.prepareTime / n,
      avgWaiting: g.waitingTime / n,
      avgKecepatan: g.kecepatan / n,
      avgTebal: g.tebalSiram / n,
      avgAvailability: g.availability / n,
      avgUtilization: g.utilization / n,
      avgRpPerHa: g.rpPerHa / n,
      haPerJam: opsHaPerJam,
      ltrPerHa: dieselLtrPerHa,
      ltrPerJam: dieselLtrPerJam,
      dieselLuas: g.dieselLuas,
      dieselOperating: g.dieselOperating,
      dieselCount: g.dieselCount,
      totalBiaya: g.biayaTotal,
      totalAir: g.air,
      // BIAYA: rincian pemakaian biaya selama irigasi per wilayah
      biayaSolar: g.biayaSolar,
      biayaUpah: g.biayaUpah,
      biayaAlat: g.biayaAlat,
      totalOperating: g.operatingTime,
      // ===== AIR (kolom "Air" ZPAS637 bersatuan m³, BUKAN liter) =====
      // Debit air = total air (m³) ÷ total jam operasi (jam) -> m³/jam (rasio total:total).
      // Membedakan dari "Ltr/jam" yang KHUSUS bahan bakar solar (mesin diesel).
      airPerJam: g.operatingTime ? g.air / g.operatingTime : 0,
      // Intensitas air per hektar: m³/Ha (dulu salah dilabeli "L/Ha air").
      airPerHa: g.luasSiram ? g.air / g.luasSiram : 0,
      // Air per luas siram operasional — padanan "L/Ha" tetapi dalam m³.
      m3PerHa: g.luasSiram ? g.air / g.luasSiram : 0,
      // perhitungan rasio biaya (bukan rata-rata baris, agar lebih akurat)
      rpPerHa: g.luasSiram ? g.biayaTotal / g.luasSiram : 0,
      rpPerJam: g.operatingTime ? g.biayaTotal / g.operatingTime : 0,
      rpPerLiter: g.solarTerpakai ? g.biayaTotal / g.solarTerpakai : 0,
      avgBiayaPerRec: g.biayaTotal / n,
      // LISTRIK (SPE)
      totalKwh: g.kwh,
      speKwh: g.speKwh,
      speCount: g.speCount,
      speOperating: g.speOperating,
      speLuas: g.speLuas,
      speEngines: Array.from(g.speEngines).sort(),
      kwhPerJam: g.speOperating ? g.speKwh / g.speOperating : 0,
      kwhPerHa: g.speLuas ? g.speKwh / g.speLuas : 0,
      // efisiensi score: higher Ha/Jam and lower Ltr/Ha is better (memakai rasio operasional diesel murni)
      efisiensiScore: opsHaPerJam / (dieselLtrPerHa || 1) * 100,
    });
  }
  // sort by selected wilayahSort
  stats.sort((a,b)=>{
    if (wilayahSort==='totalLuas') return b.totalLuas - a.totalLuas;
    if (wilayahSort==='avgHaPerJam') return b.haPerJam - a.haPerJam;
    if (wilayahSort==='avgSolarPerHa') return a.ltrPerHa - b.ltrPerHa; // lower is better
    if (wilayahSort==='totalSolar') return b.totalSolar - a.totalSolar;
    if (wilayahSort==='avgUtil') return b.avgUtilization - a.avgUtilization;
    if (wilayahSort==='avgRpPerHa') return a.rpPerHa - b.rpPerHa; // lower is better (rasio total:total)
    if (wilayahSort==='totalKwh') return b.speKwh - a.speKwh;
    if (wilayahSort==='kwhPerJam') return b.kwhPerJam - a.kwhPerJam;
    if (wilayahSort==='airPerJam') return b.airPerJam - a.airPerJam;   // v1.23.26: debit air m³/jam
    if (wilayahSort==='airPerHa') return b.airPerHa - a.airPerHa;      // v1.23.26: intensitas air m³/Ha
    return b.totalLuas - a.totalLuas;
  });
  return stats;
}

// ===== ANALISA BIAYA IRIGASI =====
// Total biaya, biaya solar/upah/alat, Rp/Ha & Rp/Jam - total maupun per wilayah
// ===== WAKTU & KETERSEDIAAN (kolom Plan/Prepare/Operating/Waiting/Repair/Down/Standby/Off/dst.) =====
// Diringkas per bulan (untuk chart komposisi) dan per wilayah (untuk tabel ringkas)
function getWaktuBulanan() {
  return memo('waktuBulanan', () => {
    const groups = {};
    const keys = [];
    for (let i = 0; i < filteredData.length; i++) {
      const d = filteredData[i];
      const key = getMonthLabel(d.date);
      let g = groups[key];
      if (!g) {
        g = groups[key] = { key, count: 0, plan: 0, prepare: 0, operating: 0, waiting: 0, repair: 0, down: 0, standby: 0, off: 0, totOper: 0, totalAvail: 0, totalTime: 0, air: 0, luas: 0, solar: 0, avail: 0, util: 0, _hari: new Set() };
        keys.push(key);
      }
      g.count++;
      if (d.date) g._hari.add(d.date.getTime());
      g.plan += d.planTime || 0; g.prepare += d.prepareTime || 0; g.operating += d.operatingTime || 0;
      g.waiting += d.waitingTime || 0; g.repair += d.repair || 0; g.down += d.downTime || 0;
      g.standby += d.standby || 0; g.off += d.offTime || 0; g.totOper += d.totOperTime || 0;
      g.totalAvail += d.totalAvail || 0; g.totalTime += d.totalTime || 0; g.air += d.air || 0;
      g.luas += d.luasSiram || 0; g.solar += d.solarTerpakai || 0;
      g.avail += d.availability || 0; g.util += d.utilization || 0;
    }
    keys.sort();
    return keys.map(k => {
      const g = groups[k], n = g.count || 1;
      return {
        key: g.key, label: g.key, count: g.count,
        plan: g.plan, prepare: g.prepare, operating: g.operating, waiting: g.waiting,
        repair: g.repair, down: g.down, standby: g.standby, off: g.off,
        totOper: g.totOper, totalAvail: g.totalAvail, totalTime: g.totalTime,
        air: g.air, luas: g.luas, solar: g.solar,
        hari: g._hari ? g._hari.size : 0,
        avgAvail: g.avail / n, avgUtil: g.util / n
      };
    });
  });
}
// Pembagi nilai waktu sesuai mode aktif untuk satu kelompok (wilayah/bulan/total)
function bagiWaktu(g) {
  const f = modeWaktu().nilai(g);
  return f > 0 ? f : 1;
}

function getWaktuWilayah() {
  return memo('waktuWilayah', () => {
    const groups = {};
    for (let i = 0; i < filteredData.length; i++) {
      const d = filteredData[i];
      let g = groups[d.wilayah];
      if (!g) g = groups[d.wilayah] = { wilayah: d.wilayah, count: 0, plan: 0, prepare: 0, operating: 0, waiting: 0, repair: 0, down: 0, standby: 0, off: 0, totOper: 0, totalAvail: 0, totalTime: 0, air: 0, luas: 0, solar: 0, avail: 0, util: 0, _hari: new Set() };
      g.count++;
      if (d.date) g._hari.add(d.date.getTime());
      g.plan += d.planTime || 0; g.prepare += d.prepareTime || 0; g.operating += d.operatingTime || 0;
      g.waiting += d.waitingTime || 0; g.repair += d.repair || 0; g.down += d.downTime || 0;
      g.standby += d.standby || 0; g.off += d.offTime || 0; g.totOper += d.totOperTime || 0;
      g.totalAvail += d.totalAvail || 0; g.totalTime += d.totalTime || 0; g.air += d.air || 0;
      g.luas += d.luasSiram || 0; g.solar += d.solarTerpakai || 0;
      g.avail += d.availability || 0; g.util += d.utilization || 0;
    }
    const out = Object.keys(groups).map(w => {
      const g = groups[w], n = g.count || 1;
      g.avgAvail = g.avail / n; g.avgUtil = g.util / n;
      g.m3PerHa = g.luas ? g.air / g.luas : 0;             // v1.23.26: air (m³) ÷ luas siram -> m³/Ha
      g.airPerJam = g.operating ? g.air / g.operating : 0; // v1.23.26: debit air m³/jam (bukan Ltr/jam solar)
      g.hari = g._hari ? g._hari.size : 0;
      delete g._hari;
      return g;
    });
    out.sort((a, b) => b.air - a.air);
    return out;
  });
}
// Agregasi kolom waktu per JENIS ENGINE (SPC/DEC/DED/DEM/SPE) - gaya sama dengan per wilayah
function getWaktuPerJenis() {
  return memo('waktuJenis', () => {
    const groups = {};
    for (let i = 0; i < filteredData.length; i++) {
      const d = filteredData[i];
      const key = d.jenisEngine || '-';
      let g = groups[key];
      if (!g) g = groups[key] = { nama: key, count: 0, plan: 0, prepare: 0, operating: 0, waiting: 0, repair: 0, down: 0, standby: 0, off: 0, totOper: 0, totalAvail: 0, totalTime: 0, air: 0, luas: 0, solar: 0, avail: 0, util: 0, _hari: new Set() };
      g.count++;
      if (d.date) g._hari.add(d.date.getTime());
      g.plan += d.planTime || 0; g.prepare += d.prepareTime || 0; g.operating += d.operatingTime || 0;
      g.waiting += d.waitingTime || 0; g.repair += d.repair || 0; g.down += d.downTime || 0;
      g.standby += d.standby || 0; g.off += d.offTime || 0; g.totOper += d.totOperTime || 0;
      g.totalAvail += d.totalAvail || 0; g.totalTime += d.totalTime || 0; g.air += d.air || 0;
      g.luas += d.luasSiram || 0; g.solar += d.solarTerpakai || 0;
      g.avail += d.availability || 0; g.util += d.utilization || 0;
    }
    const out = Object.keys(groups).map(k => {
      const g = groups[k], n = g.count || 1;
      g.avgAvail = g.avail / n; g.avgUtil = g.util / n;
      g.m3PerHa = g.luas ? g.air / g.luas : 0;             // v1.23.26: air (m³) ÷ luas siram -> m³/Ha
      g.airPerJam = g.operating ? g.air / g.operating : 0; // v1.23.26: debit air m³/jam (bukan Ltr/jam solar)
      g.hari = g._hari ? g._hari.size : 0;
      delete g._hari;
      return g;
    });
    out.sort((a, b) => b.operating - a.operating);
    return out;
  });
}

// Total waktu pemakaian alat (untuk kartu ringkas) - satu lintasan
function getWaktuTotal() {
  return memo('waktuTotal', () => {
    const t = { plan: 0, prepare: 0, operating: 0, waiting: 0, repair: 0, down: 0, standby: 0, off: 0, totOper: 0, totalAvail: 0, totalTime: 0, air: 0, count: 0, hari: 0 };
    const setHari = new Set();
    for (let i = 0; i < filteredData.length; i++) {
      const d = filteredData[i];
      t.count++;
      if (d.date) setHari.add(d.date.getTime());
      t.plan += d.planTime || 0; t.prepare += d.prepareTime || 0; t.operating += d.operatingTime || 0;
      t.waiting += d.waitingTime || 0; t.repair += d.repair || 0; t.down += d.downTime || 0;
      t.standby += d.standby || 0; t.off += d.offTime || 0; t.totOper += d.totOperTime || 0;
      t.totalAvail += d.totalAvail || 0; t.totalTime += d.totalTime || 0; t.air += d.air || 0;
    }
    t.hari = setHari.size;
    return t;
  });
}

// ===== INDEX SOLAR: agregasi per engine (digabung dengan data ZPAS637) =====
// Hasil: daftar engine dengan pemakaian solar aktual vs kalibrasi + rekap wilayah/jenis engine
function getIndexSolarView() {
  const jKey = [...filters.jenisEngine].sort().join(',');
  return memo('indexSolar:' + indexJust + ':' + indexSort + ':' + indexSearch + ':' + jKey, () => {
    const wFilter = filters.wilayah;
    const jFilter = filters.jenisEngine;
    const q = indexSearch ? indexSearch.toLowerCase() : null;
    // v1.9.0: tab Index mengikuti filter tahun & bulan sidebar (rentang tanggal harian
    // tidak diterapkan: baris Index adalah snapshot per engine, bukan aktivitas harian).
    const yF = (filters.year !== 'all') ? parseInt(filters.year, 10) : null;
    const mF = filters.months;
    const peta = petaJenisEngine();
    const rows = [];
    // ringkasan aktivitas ZPAS637 per engine (mengikuti filter sidebar)
    const zp = {};
    for (let i = 0; i < filteredData.length; i++) {
      const d = filteredData[i];
      let a = zp[d.engine];
      if (!a) a = zp[d.engine] = { n: 0, jam: 0, solar: 0, luas: 0, kwh: 0 };
      a.n++; a.jam += d.operatingTime || 0; a.solar += d.solarTerpakai || 0; a.luas += d.luasSiram || 0;
      a.kwh += d.kwh || 0;
    }
    for (let i = 0; i < indexData.length; i++) {
      const r = indexData[i];
      if (wFilter.size && !wFilter.has(r.wilayah)) continue;
      if (yF !== null && !isNaN(yF) && r._y !== yF) continue;
      if (mF.size && !mF.has(r._m)) continue;
      if (jFilter.size && !jFilter.has(kategoriJenisEngine(r, peta))) continue;
      if (q && r._s.indexOf(q) === -1) continue;
      const isSpe = r.jenis === 'SPE' || (r.engine && r.engine.startsWith('SPE'));
      if (indexJust === 'Hemat' && !(r.aktif && !isSpe && r.justifikasi === 'Hemat' && !r.anomali)) continue;
      if (indexJust === 'Boros' && !(r.aktif && !isSpe && r.justifikasi === 'Boros' && !r.anomali)) continue;
      if (indexJust === 'aman' && !(/aman/i.test(r.reason))) continue;
      if (indexJust === 'kalibrasiUlang' && !(/kalibrasi ulang/i.test(r.reason))) continue;
      if (indexJust === 'diesel' && isSpe) continue;
      if (indexJust === 'spe' && !isSpe) continue;
      if (indexJust === 'aktif' && !r.aktif) continue;
      if (indexJust === 'anomali' && !r.anomali) continue;
      const z = zp[r.engine] || null;
      rows.push(Object.assign({}, r, {
        isSpe,
        zpN: z ? z.n : 0,
        zpJam: z ? z.jam : 0,
        zpSolar: z ? z.solar : 0,
        zpLuas: z ? z.luas : 0,
        zpKwh: z ? z.kwh : 0,
        zpLtrPerJam: z && z.jam ? z.solar / z.jam : 0,
        zpLtrPerHa: z && z.luas ? z.solar / z.luas : 0,
        zpKwhPerJam: z && z.jam ? z.kwh / z.jam : 0,
        zpKwhPerHa: z && z.luas ? z.kwh / z.luas : 0
      }));
    }
    const sorters = {
      selisih: (a, b) => b.selisih - a.selisih,
      deviasi: (a, b) => Math.abs(b.deviasi) - Math.abs(a.deviasi),
      solar: (a, b) => b.solar - a.solar,
      jam: (a, b) => b.jam - a.jam,
      lpj: (a, b) => b.lpjAktual - a.lpjAktual,
      ltrPerHa: (a, b) => b.zpLtrPerHa - a.zpLtrPerHa,
      engine: (a, b) => a.engine.localeCompare(b.engine),
      reason: (a, b) => (a.reason || '').localeCompare(b.reason || ''),
      irigator: (a, b) => (a.irigator || '').localeCompare(b.irigator || '')
    };
    rows.sort(sorters[indexSort] || sorters.selisih);

    const aktif = rows.filter(r => r.aktif && !r.anomali);
    const aktifDiesel = aktif.filter(r => !r.isSpe);
    const terukur = aktifDiesel.filter(r => r.solar > 0);
    const nolSolar = aktifDiesel.filter(r => r.solar === 0);
    const speEngines = rows.filter(r => r.isSpe);
    const speAktif = speEngines.filter(r => r.aktif);
    const ringkas = {
      total: rows.length,
      aktifAll: rows.filter(r => r.aktif).length,
      aktif: aktifDiesel.length,
      aktifDiesel: aktifDiesel.length,
      terukur: terukur.length,
      nol: nolSolar.length,
      speCount: speEngines.length,
      speAktif: speAktif.length,
      speKwh: speEngines.reduce((a, r) => a + (r.zpKwh || 0), 0),
      speLuas: speEngines.reduce((a, r) => a + (r.zpLuas || 0), 0),
      speJam: speEngines.reduce((a, r) => a + (r.zpJam || 0), 0),
      hemat: terukur.filter(r => r.justifikasi === 'Hemat').length,
      boros: terukur.filter(r => r.justifikasi === 'Boros').length,
      aman: terukur.filter(r => /aman/i.test(r.reason)).length,
      kalibrasiUlang: terukur.filter(r => /kalibrasi ulang/i.test(r.reason)).length,
      anomaly: rows.filter(r => r.anomali).length,
      tanpaSiram: rows.filter(r => !r.aktif).length,
      solar: aktifDiesel.reduce((a, r) => a + r.solar, 0),
      jam: aktifDiesel.reduce((a, r) => a + r.jam, 0),
      selisih: terukur.reduce((a, r) => a + r.selisih, 0),
      selisihAbs: terukur.reduce((a, r) => a + Math.abs(r.selisih), 0),
      selisihAnomali: rows.filter(r => r.anomali).reduce((a, r) => a + r.selisih, 0),
      kalibrasi: aktifDiesel.filter(r => r.kalibrasi > 0).reduce((a, r) => a + r.kalibrasi, 0),
      kalibrasiN: aktifDiesel.filter(r => r.kalibrasi > 0).length,
      // rekap per jenis (kolom "Jenis Engine" pada sheet Index Solar)
      perJenisRingkas: {}
    };
    const jamTerukur = terukur.reduce((a, r) => a + r.jam, 0);
    ringkas.ltrPerJam = jamTerukur ? terukur.reduce((a, r) => a + r.solar, 0) / jamTerukur : 0;
    // L/Ha operasional tertimbang khusus mesin diesel (ZPAS637, periode & filter aktif)
    let _zpS = 0, _zpL = 0, _zpN = 0;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!r.isSpe && r.zpLuas > 0) { _zpS += r.zpSolar; _zpL += r.zpLuas; _zpN++; }
    }
    ringkas.zpSolar = _zpS; ringkas.zpLuas = _zpL; ringkas.zpN = _zpN;
    ringkas.ltrPerHa = _zpL ? _zpS / _zpL : 0;
    ringkas.kalibrasiAvg = ringkas.kalibrasiN ? ringkas.kalibrasi / ringkas.kalibrasiN : 0;
    // rekap per wilayah & per jenis engine
    const perWilayah = {}, perJenis = {};
    aktif.forEach(r => {
      if (!r.isSpe) {
        const w = perWilayah[r.wilayah] || (perWilayah[r.wilayah] = { wilayah: r.wilayah, hemat: 0, boros: 0, solar: 0, jam: 0, selisih: 0 });
        w.hemat += r.justifikasi === 'Hemat' ? 1 : 0;
        w.boros += r.justifikasi === 'Boros' ? 1 : 0;
        w.solar += r.solar; w.jam += r.jam; w.selisih += r.selisih;
      }
      const j = perJenis[r.jenis] || (perJenis[r.jenis] = { jenis: r.jenis, hemat: 0, boros: 0, solar: 0, jam: 0, n: 0, isSpe: r.isSpe });
      j.n++;
      if (!r.isSpe && r.solar > 0) {
        j.hemat += r.justifikasi === 'Hemat' ? 1 : 0;
        j.boros += r.justifikasi === 'Boros' ? 1 : 0;
      }
      j.solar += r.solar; j.jam += r.jam;
    });
    Object.keys(perJenis).forEach(k => { ringkas.perJenisRingkas[k] = perJenis[k]; });
    return {
      rows,
      ringkas,
      perWilayah: Object.keys(perWilayah).map(k => perWilayah[k]).sort((a, b) => (b.hemat + b.boros) - (a.hemat + a.boros)),
      perJenis: Object.keys(perJenis).map(k => perJenis[k]).sort((a, b) => b.n - a.n)
    };
  });
}

// Kategori jenis engine dari kode engine: 3 huruf awal (SPC0138 -> SPC)
function jenisEngineDariKode(kode) {
  const k = String(kode || '').trim().toUpperCase();
  const m = k.match(/^[A-Z]{3}/);
  return m ? m[0] : (k || '-');
}
// Peta kode engine -> jenis engine menurut sheet ZPAS637 (dipakai bila kodenya tidak berpola 3 huruf)
function petaJenisEngine() {
  return memo('petaJenisEngine', () => {
    const m = {};
    for (let i = 0; i < rawData.length; i++) {
      const d = rawData[i];
      if (d.engine) m[d.engine] = d.jenisEngine || jenisEngineDariKode(d.engine);
    }
    return m;
  });
}

// Kategori jenis engine untuk satu baris sheet Index Solar.
// Diutamakan kolom "Jenis Engine" resmi dari sheet (DEC/DED/SPC/DEM/SPE/SPM);
// bila kosong dipakai peta dari sheet ZPAS637, lalu 3 huruf awal kode engine.
function kategoriJenisEngine(r, peta) {
  const dariSheet = String(r.jenis || '').trim();
  if (dariSheet && dariSheet !== '-') return dariSheet.toUpperCase();
  return peta[r.engine] || jenisEngineDariKode(r.engine);
}

// Agregasi sheet Index Solar per JENIS ENGINE (mengikuti filter tab Index Solar)
function getIndexPerJenis() {
  const jKey = [...filters.jenisEngine].sort().join(',');
  return memo('indexJenis:' + indexJust + ':' + indexSearch + ':' + jKey, () => {
    const iv = getIndexSolarView();
    const peta = petaJenisEngine();
    const groups = {};
    iv.rows.forEach(r => {
      const key = kategoriJenisEngine(r, peta);
      let g = groups[key];
      if (!g) g = groups[key] = { nama: key, n: 0, aktif: 0, terukur: 0, hemat: 0, boros: 0, nol: 0, anomali: 0, solar: 0, jam: 0, selisih: 0, isSpe: r.isSpe, _kal: 0, _kalN: 0, _solarTerukur: 0, _jamTerukur: 0, _zpSolar: 0, _zpLuas: 0 };
      g.n++;
      if (r.anomali) g.anomali++;
      if (!r.aktif) return;
      g.aktif++;
      if (r.isSpe) {
        g.nol++;
        return; // Mesin elektrik: pemakaian solar = 0 L, dievaluasi terpisah berdasarkan kWh
      }
      g.solar += r.solar; g.jam += r.jam; g.selisih += r.selisih;
      if (r.kalibrasi > 0) { g._kal += r.kalibrasi; g._kalN++; }
      // L/Ha operasional: KHUSUS mesin diesel
      if (!r.anomali && r.zpLuas > 0) { g._zpSolar += r.zpSolar; g._zpLuas += r.zpLuas; }
      if (r.solar > 0 && !r.anomali) {
        g.terukur++;
        g._solarTerukur += r.solar; g._jamTerukur += r.jam;
        if (r.justifikasi === 'Boros') g.boros++; else g.hemat++;
      } else if (r.solar === 0) g.nol++;
    });
    return Object.keys(groups).map(k => {
      const g = groups[k];
      g.ltrPerJam = g._jamTerukur ? g._solarTerukur / g._jamTerukur : 0;   // L/jam tertimbang (aktual)
      g.kalibrasiAvg = g._kalN ? g._kal / g._kalN : 0;                     // rata-rata kalibrasi per engine
      g.deviasi = g.kalibrasiAvg ? g.ltrPerJam - g.kalibrasiAvg : 0;       // + = boros, - = hemat
      g.devPct = g.kalibrasiAvg ? g.deviasi / g.kalibrasiAvg * 100 : 0;
      g.pctHemat = (g.hemat + g.boros) ? g.hemat / (g.hemat + g.boros) * 100 : 0;
      g.solarPerEngine = (g.aktif && !g.isSpe) ? g.solar / g.aktif : 0;
      g.ltrPerHa = g._zpLuas ? g._zpSolar / g._zpLuas : 0;   // L/Ha operasional tertimbang (ZPAS637)
      delete g._kal; delete g._kalN; delete g._solarTerukur; delete g._jamTerukur; delete g._zpSolar; delete g._zpLuas;
      return g;
    }).sort((a, b) => b.solar - a.solar);
  });
}

function getBiayaWilayahStats() {
  return memo('biaya:' + biayaSort, () => getBiayaWilayahStatsRaw());
}
function getBiayaWilayahStatsRaw() {
  const groups = {};
  filteredData.forEach(d => {
    if (!groups[d.wilayah]) groups[d.wilayah] = {
      wilayah: d.wilayah, count: 0, luas: 0, biayaSolar: 0, biayaUpah: 0, biayaAlat: 0,
      biayaTotal: 0, solar: 0, operating: 0, air: 0, _hari: new Set()
    };
    const g = groups[d.wilayah];
    g.count++;
    if (d.date) g._hari.add(d.date.getTime());
    g.luas += d.luasSiram||0;
    g.biayaSolar += d.biayaSolar||0;
    g.biayaUpah += d.biayaUpah||0;
    g.biayaAlat += d.biayaAlat||0;
    g.biayaTotal += d.biayaTotal || ((d.biayaSolar||0)+(d.biayaUpah||0)+(d.biayaAlat||0));   // v1.16.0: fallback per baris, konsisten antar tab
    g.solar += d.solarTerpakai||0;
    g.operating += d.operatingTime||0;
    g.air += d.air||0;
  });
  const list = Object.values(groups).map(g=>{
    // Jika kolom Biaya Total kosong di sheet, hitung dari komponen
    const total = g.biayaTotal || (g.biayaSolar + g.biayaUpah + g.biayaAlat);
    g.hari = g._hari ? g._hari.size : 0;
    delete g._hari;
    return Object.assign(g, {
      biayaTotal: total,
      rpPerHa: g.luas ? total/g.luas : 0,
      rpPerJam: g.operating ? total/g.operating : 0,
      rpPerLiter: g.solar ? total/g.solar : 0,
      rpPerRec: g.count ? total/g.count : 0,
      avgLuas: g.count ? g.luas/g.count : 0,
      avgBiayaTotal: g.count ? total/g.count : 0,
      avgBiayaSolar: g.count ? g.biayaSolar/g.count : 0,
      avgBiayaUpah: g.count ? g.biayaUpah/g.count : 0,
      avgBiayaAlat: g.count ? g.biayaAlat/g.count : 0,
      pctSolar: total ? g.biayaSolar/total*100 : 0,
      pctUpah: total ? g.biayaUpah/total*100 : 0,
      pctAlat: total ? g.biayaAlat/total*100 : 0,
      share: 0, // diisi setelah total diketahui
    });
  });
  const grandTotal = list.reduce((s,x)=>s+x.biayaTotal,0);
  const grandLuas = list.reduce((s,x)=>s+x.luas,0);
  const grandOperating = list.reduce((s,x)=>s+x.operating,0);
  const grandSolar = list.reduce((s,x)=>s+x.solar,0);
  list.forEach(x=>{ x.share = grandTotal ? x.biayaTotal/grandTotal*100 : 0; });
  // sort
  list.sort((a,b)=>{
    if (biayaSort==='totalBiaya') return b.biayaTotal - a.biayaTotal;
    if (biayaSort==='rpPerHa') return b.rpPerHa - a.rpPerHa;
    if (biayaSort==='rpPerHaAsc') return a.rpPerHa - b.rpPerHa;
    if (biayaSort==='biayaSolar') return b.biayaSolar - a.biayaSolar;
    if (biayaSort==='biayaUpah') return b.biayaUpah - a.biayaUpah;
    if (biayaSort==='biayaAlat') return b.biayaAlat - a.biayaAlat;
    if (biayaSort==='totalLuas') return b.luas - a.luas;
    return b.biayaTotal - a.biayaTotal;
  });
  const totals = {
    wilayahCount: list.length,
    count: list.reduce((s,x)=>s+x.count,0),
    hari: getBiayaTotal().hari,
    luas: grandLuas,
    biayaSolar: list.reduce((s,x)=>s+x.biayaSolar,0),
    biayaUpah: list.reduce((s,x)=>s+x.biayaUpah,0),
    biayaAlat: list.reduce((s,x)=>s+x.biayaAlat,0),
    biayaTotal: grandTotal,
    solar: grandSolar,
    operating: grandOperating,
    rpPerHa: grandLuas ? grandTotal/grandLuas : 0,
    rpPerJam: grandOperating ? grandTotal/grandOperating : 0,
    rpPerLiter: grandSolar ? grandTotal/grandSolar : 0,
  };
  totals.pctSolar = grandTotal ? totals.biayaSolar/grandTotal*100 : 0;
  totals.pctUpah = grandTotal ? totals.biayaUpah/grandTotal*100 : 0;
  totals.pctAlat = grandTotal ? totals.biayaAlat/grandTotal*100 : 0;
  totals.pctLuas = grandLuas ? 100 : 0;
  return { list, totals };
}

// Agregasi biaya per JENIS ENGINE - gaya sama dengan per wilayah (dipakai chart Performa Biaya per Jenis Engine)
function getBiayaPerJenisRaw() {
  const groups = {};
  filteredData.forEach(d => {
    const key = d.jenisEngine || '-';
    if (!groups[key]) groups[key] = {
      nama: key, count: 0, hari: 0, luas: 0, biayaSolar: 0, biayaUpah: 0, biayaAlat: 0,
      biayaTotal: 0, solar: 0, operating: 0, air: 0, _hari: new Set()
    };
    const g = groups[key];
    g.count++;
    if (d.date) g._hari.add(d.date.getTime());
    g.luas += d.luasSiram || 0;
    g.biayaSolar += d.biayaSolar || 0;
    g.biayaUpah += d.biayaUpah || 0;
    g.biayaAlat += d.biayaAlat || 0;
    g.biayaTotal += d.biayaTotal || ((d.biayaSolar||0) + (d.biayaUpah||0) + (d.biayaAlat||0));
    g.solar += d.solarTerpakai || 0;
    g.operating += d.operatingTime || 0;
    g.air += d.air || 0;
  });
  const list = Object.values(groups).map(g => {
    const total = g.biayaTotal || (g.biayaSolar + g.biayaUpah + g.biayaAlat);
    g.hari = g._hari ? g._hari.size : 0;
    delete g._hari;
    return Object.assign(g, {
      biayaTotal: total,
      rpPerHa: g.luas ? total / g.luas : 0,
      rpPerJam: g.operating ? total / g.operating : 0,
      rpPerLiter: g.solar ? total / g.solar : 0,
      rpPerRec: g.count ? total / g.count : 0,
      avgBiayaTotal: g.count ? total / g.count : 0,
      avgBiayaSolar: g.count ? g.biayaSolar / g.count : 0,
      avgBiayaUpah: g.count ? g.biayaUpah / g.count : 0,
      avgBiayaAlat: g.count ? g.biayaAlat / g.count : 0,
      pctSolar: total ? g.biayaSolar / total * 100 : 0,
      pctUpah: total ? g.biayaUpah / total * 100 : 0,
      pctAlat: total ? g.biayaAlat / total * 100 : 0,
      share: 0
    });
  });
  const grandTotal = list.reduce((s, x) => s + x.biayaTotal, 0);
  list.forEach(x => { x.share = grandTotal ? x.biayaTotal / grandTotal * 100 : 0; });
  list.sort((a, b) => b.biayaTotal - a.biayaTotal);
  return list;
}
function getBiayaPerJenis() { return memo('biayaJenis', () => getBiayaPerJenisRaw()); }

// Total biaya seluruh periode terpilih (untuk kartu biaya & pembagi mode) - satu lintasan
function getBiayaTotal() {
  return memo('biayaTotal', () => {
    const t = { count: 0, hari: 0, luas: 0, solar: 0, air: 0, operating: 0, biayaSolar: 0, biayaUpah: 0, biayaAlat: 0, biayaTotal: 0 };
    const setHari = new Set();
    for (let i = 0; i < filteredData.length; i++) {
      const d = filteredData[i];
      t.count++;
      if (d.date) setHari.add(d.date.getTime());
      t.luas += d.luasSiram||0; t.solar += d.solarTerpakai||0; t.air += d.air||0;
      t.operating += d.operatingTime||0;
      t.biayaSolar += d.biayaSolar||0; t.biayaUpah += d.biayaUpah||0; t.biayaAlat += d.biayaAlat||0;
      t.biayaTotal += (d.biayaTotal || ((d.biayaSolar||0)+(d.biayaUpah||0)+(d.biayaAlat||0)));
    }
    t.hari = setHari.size;
    if (!t.biayaTotal) t.biayaTotal = t.biayaSolar + t.biayaUpah + t.biayaAlat;
    t.rpPerHa = t.luas ? t.biayaTotal/t.luas : 0;
    t.rpPerJam = t.operating ? t.biayaTotal/t.operating : 0;
    t.rpPerLiter = t.solar ? t.biayaTotal/t.solar : 0;
    t.rpPerRec = t.count ? t.biayaTotal/t.count : 0;
    t.pctSolar = t.biayaTotal ? t.biayaSolar/t.biayaTotal*100 : 0;
    t.pctUpah = t.biayaTotal ? t.biayaUpah/t.biayaTotal*100 : 0;
    t.pctAlat = t.biayaTotal ? t.biayaAlat/t.biayaTotal*100 : 0;
    return t;
  });
}

// Biaya per periode (harian/mingguan/bulanan) - total wilayah
function getBiayaPeriodStats() {
  return memo('bperiod:' + biayaGran, () => getBiayaPeriodStatsRaw());
}
function getBiayaPeriodStatsRaw() {
  if (biayaGran === 'all') {
    const { totals } = getBiayaWilayahStats();
    return [Object.assign({ label: 'Seluruh Periode', key: 'all', date: null }, totals)];
  }
  const groups = {};
  filteredData.forEach(d=>{
    let key;
    if (biayaGran === 'daily') key = formatDateISO(d.date);
    else if (biayaGran === 'weekly') key = getWeekLabel(d.date);
    else key = getMonthLabel(d.date);
    if (!groups[key]) groups[key] = { label:key, key, date:d.date, count:0, hari:0, luas:0, biayaSolar:0, biayaUpah:0, biayaAlat:0, biayaTotal:0, operating:0, solar:0, _hari:new Set() };
    const g = groups[key];
    g.count++;
    if (d.date) g._hari.add(d.date.getTime());
    g.luas += d.luasSiram||0;
    g.biayaSolar += d.biayaSolar||0;
    g.biayaUpah += d.biayaUpah||0;
    g.biayaAlat += d.biayaAlat||0;
    g.biayaTotal += d.biayaTotal || ((d.biayaSolar||0)+(d.biayaUpah||0)+(d.biayaAlat||0));   // v1.16.0: fallback per baris, konsisten antar tab
    g.operating += d.operatingTime||0;
    g.solar += d.solarTerpakai||0;
    g.date = d.date;
  });
  const rows = Object.keys(groups).sort().map(k=>{
    const g = groups[k];
    const total = g.biayaTotal || (g.biayaSolar + g.biayaUpah + g.biayaAlat);
    g.hari = g._hari ? g._hari.size : 0;
    delete g._hari;
    return Object.assign(g, {
      biayaTotal: total,
      rpPerHa: g.luas ? total/g.luas : 0,
      rpPerJam: g.operating ? total/g.operating : 0,
      rpPerLiter: g.solar ? total/g.solar : 0,
      pctSolar: total ? g.biayaSolar/total*100 : 0,
      pctUpah: total ? g.biayaUpah/total*100 : 0,
      pctAlat: total ? g.biayaAlat/total*100 : 0,
    });
  });
  return rows;
}

const _rpFmt = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });
function formatRupiah(n) {
  if (n == null || isNaN(n)) return '-';
  return 'Rp ' + _rpFmt.format(Math.round(n));   // v1.16.0: formatter dipakai ulang (dulu dibuat tiap panggil)
}
function formatRupiahShort(n) {
  if (n == null || isNaN(n)) return '-';
  const abs = Math.abs(n);
  if (abs >= 1000000000) return 'Rp ' + formatNumber(n/1000000000, 2) + ' M';
  if (abs >= 1000000) return 'Rp ' + formatNumber(n/1000000, 1) + ' Jt';
  if (abs >= 1000) return 'Rp ' + formatInt(n/1000) + ' Rb';
  return 'Rp ' + formatInt(n);
}

// ===== KARTU BIAYA (gaya sama dengan kartu waktu pada tab Waktu & Utilisasi) =====
// Nominal (biaya) & volume ikut mode; rasio (Rp/Ha, Rp/Jam, Rp/Liter, % ) tetap.
const BIAYA_CARDS = [
  { k:'biayaTotal', label:'Biaya Total',        desc:'Solar+Upah+Alat', tipe:'rp',   icon:'wallet',        color:'amber' },
  { k:'biayaSolar', label:'Biaya Solar',        desc:'Komponen 1',      tipe:'rp',   icon:'fuel',          color:'amber' },
  { k:'biayaUpah',  label:'Biaya Upah',         desc:'Komponen 2',      tipe:'rp',   icon:'users',         color:'blue' },
  { k:'biayaAlat',  label:'Biaya Alat',         desc:'Komponen 3',      tipe:'rp',   icon:'truck',         color:'violet' },
  { k:'rpPerHa',    label:'Rp/Ha',              desc:'Efisiensi lahan', tipe:'rasio',icon:'land-plot',     color:'emerald' },
  { k:'rpPerJam',   label:'Rp/Jam Operasi',     desc:'Efisiensi alat',  tipe:'rasio',icon:'timer',         color:'sky' },
  { k:'rpPerLiter', label:'Rp/Liter Solar',     desc:'Efisiensi bahan', tipe:'rasio',icon:'droplet',       color:'rose' },
  { k:'rpPerRec',   label:'Rp/Record',          desc:'Per aktivitas',   tipe:'rasio',icon:'list-checks',   color:'teal' },
  { k:'luas',       label:'Luas Siram',         desc:'Volume kerja',    tipe:'vol',  icon:'sprout',        color:'emerald', satVol:'Ha' },
  { k:'solar',      label:'Solar Terpakai',     desc:'Volume bahan',    tipe:'vol',  icon:'fuel',          color:'amber',   satVol:'L' },
  { k:'komposisi',  label:'Komponen Terbesar',  desc:'Komposisi biaya', tipe:'share',icon:'pie-chart',     color:'slate' },
  { k:'wilayahMahal', label:'Wilayah Termahal', desc:'Rp/Ha tertinggi',  tipe:'wil',  icon:'arrow-up-right', color:'red' }
];

function renderBiayaCards() {
  const host = $('#biayaCards');
  if (!host) return;
  const t = getBiayaTotal();
  if (!t.count) { host.innerHTML = '<div class="col-span-12 text-center py-6 text-[12px] text-slate-400">Tidak ada data untuk filter ini</div>'; return; }
  const mode = modeBiaya();
  const bagi = bagiBiaya(t);
  const nAkt = t.count || 1, nHari = t.hari || 1;

  const subRupiah = (total) => {
    const bagian = [];
    if (biayaMode !== 'total')  bagian.push('total ' + formatRupiah(total));
    if (biayaMode !== 'avgAkt') bagian.push(formatRupiah(total / nAkt) + '/aktivitas');
    if (biayaMode !== 'avgHari')bagian.push(formatRupiah(total / nHari) + '/hari');
    return bagian.join(' • ');
  };
  const subVolume = (total, sat, des) => {
    const bagian = [];
    if (biayaMode !== 'total')  bagian.push('total ' + formatNumber(total, des) + ' ' + sat);
    if (biayaMode !== 'avgAkt') bagian.push(formatNumber(total / nAkt, des) + ' ' + sat + '/aktivitas');
    if (biayaMode !== 'avgHari')bagian.push(formatNumber(total / nHari, des) + ' ' + sat + '/hari');
    return bagian.join(' • ');
  };

  const noteMode = $('#biayaModeNote');
  if (noteMode) {
    noteMode.textContent = biayaMode === 'total'
      ? `Total seluruh komponen biaya pada periode terpilih (${formatInt(t.count)} aktivitas, ${formatInt(t.hari)} hari) & rasio efisiensi biaya.`
      : (biayaMode === 'avgAkt'
        ? `Biaya dibagi jumlah AKTIVITAS (${formatInt(t.count)} baris data, mencakup ${formatInt(t.hari)} hari). Rasio Rp/Ha, Rp/Jam, Rp/Liter tetap.`
        : `Biaya dibagi jumlah HARI operasi (${formatInt(t.hari)} hari, dari ${formatInt(t.count)} aktivitas). Rasio Rp/Ha, Rp/Jam, Rp/Liter tetap.`);
  }

  // wilayah termahal/termurah menurut Rp/Ha (dipakai kartu ke-12)
  const { list } = getBiayaWilayahStats();
  const berLahan = list.filter(x => x.luas > 0);
  const termahal = berLahan.slice().sort((a, b) => b.rpPerHa - a.rpPerHa)[0];
  const termurah = berLahan.slice().sort((a, b) => a.rpPerHa - b.rpPerHa)[0];

  host.innerHTML = BIAYA_CARDS.map(c => {
    const isRasio = c.tipe === 'rasio';
    let utama, sub;

    if (c.tipe === 'wil') {
      utama = termahal
        ? `${esc(termahal.wilayah)} <span class="text-[10px] font-medium text-slate-400">${formatRupiahShort(termahal.rpPerHa)}/Ha</span>`
        : '-';
      sub = termurah && termahal && termurah.wilayah !== termahal.wilayah
        ? `termurah ${esc(termurah.wilayah)} ${formatRupiahShort(termurah.rpPerHa)}/Ha • selisih ${formatNumber(termurah.rpPerHa ? (termahal.rpPerHa - termurah.rpPerHa) / termurah.rpPerHa * 100 : 0, 1)}%`
        : '\u00a0';
    } else if (c.tipe === 'share') {
      const komp = [
        { n:'Solar', v:t.pctSolar }, { n:'Upah', v:t.pctUpah }, { n:'Alat', v:t.pctAlat }
      ].sort((a, b) => b.v - a.v);
      utama = komp[0] ? `${esc(komp[0].n)} ${formatNumber(komp[0].v, 1)}<span class="text-[10px] font-medium text-slate-400">%</span>` : '-';
      sub = komp.map(x => `${x.n} ${formatNumber(x.v, 0)}%`).join(' • ');
    } else if (c.tipe === 'vol') {
      const total = t[c.k] || 0;
      const nilai = total / bagi;
      const des = c.k === 'luas' ? 2 : 0;
      utama = `${formatNumber(nilai, des)} <span class="text-[10px] font-medium text-slate-400">${esc(c.satVol)}</span>`;
      sub = subVolume(total, c.satVol, des);
    } else if (isRasio) {
      utama = `${formatRupiah(t[c.k] || 0)}`;
      sub = c.k === 'rpPerRec'
        ? `${formatInt(t.count)} aktivitas • ${formatInt(t.hari)} hari`
        : (c.k === 'rpPerHa' ? `${formatNumber(t.luas, 1)} Ha tersiram` : (c.k === 'rpPerJam' ? `${formatNumber(t.operating, 0)} jam operasi` : `${formatInt(t.solar)} L solar`));
    } else {
      const total = t[c.k] || 0;
      const nilai = total / bagi;
      const unit = biayaMode === 'total' ? '' : (biayaMode === 'avgHari' ? ' / hari' : ' / aktivitas');
      utama = `${biayaMode === 'total' ? formatRupiahShort(nilai) : formatRupiah(nilai)}` +
              (unit ? `<span class="text-[10px] font-medium text-slate-400">${unit}</span>` : '');
      sub = subRupiah(total);
    }

    const labelSatuan = '';

    return `
      <div class="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-soft transition hover:border-slate-300">
        <div class="flex items-center justify-between gap-2">
          <span class="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-${c.color}-50 text-${c.color}-600 ring-1 ring-${c.color}-100"><i data-lucide="${c.icon}" class="h-4 w-4"></i></span>
          <span class="text-[10px] uppercase tracking-wider text-slate-400">${esc(c.desc)}</span>
        </div>
        <div class="mt-2.5 text-[16px] font-bold leading-tight tracking-tight text-slate-900">${utama}${labelSatuan}</div>
        <div class="mt-0.5 text-[11px] font-medium text-slate-500">${esc(c.label)}</div>
        <div class="mt-1 text-[10px] leading-relaxed text-slate-400">${esc(sub || '\u00a0')}</div>
      </div>`;
  }).join('');
  refreshIcons();
}

// ===== Chart bar "Performa Biaya per Wilayah" (gaya sama dengan Performa Waktu / Performance Wilayah) =====
// rp & vol: ikut mode (total / Rp per aktivitas / Rp per hari) • rasio (Rp/Ha, %, dst) tetap
const BIAYA_METRIC = {
  total:      { label:'Biaya Total',        k:'biayaTotal', tipe:'rp',   fmt:'rpshort', warna:'rgba(245,158,11,0.85)', color:'#b45309' },
  solar:      { label:'Biaya Solar',        k:'biayaSolar', tipe:'rp',   fmt:'rpshort', warna:'rgba(251,191,36,0.85)', color:'#92400e' },
  upah:       { label:'Biaya Upah',         k:'biayaUpah',  tipe:'rp',   fmt:'rpshort', warna:'rgba(59,130,246,0.8)',  color:'#1d4ed8' },
  alat:       { label:'Biaya Alat',         k:'biayaAlat',  tipe:'rp',   fmt:'rpshort', warna:'rgba(139,92,246,0.75)', color:'#6d28d9' },
  avgTotal:   { label:'Rata-rata Biaya Total', k:'avgBiayaTotal', tipe:'ra', fmt:'rpshort', warna:'rgba(234,88,12,0.85)', color:'#c2410c' },
  avgSolar:   { label:'Rata-rata Biaya Solar', k:'avgBiayaSolar', tipe:'ra', fmt:'rpshort', warna:'rgba(202,138,4,0.85)', color:'#a16207' },
  avgUpah:    { label:'Rata-rata Biaya Upah',  k:'avgBiayaUpah',  tipe:'ra', fmt:'rpshort', warna:'rgba(37,99,235,0.8)',  color:'#1e40af' },
  avgAlat:    { label:'Rata-rata Biaya Alat',  k:'avgBiayaAlat',  tipe:'ra', fmt:'rpshort', warna:'rgba(126,34,206,0.75)', color:'#6d28d9' },
  rpPerHa:    { label:'Rp/Ha (efisiensi)',  k:'rpPerHa',    tipe:'rr',   unit:'Rp/Ha',    fmt:'rpshort', warna:'rgba(16,185,129,0.85)', color:'#047857' },
  rpPerJam:   { label:'Rp/Jam Operasi',     k:'rpPerJam',   tipe:'rr',   unit:'Rp/Jam',   fmt:'rpshort', warna:'rgba(14,165,233,0.85)', color:'#0369a1' },
  rpPerLiter: { label:'Rp/Liter Solar',     k:'rpPerLiter', tipe:'rr',   unit:'Rp/Liter', fmt:'rpshort', warna:'rgba(244,63,94,0.8)',  color:'#be123c' },
  rpPerRec:   { label:'Rp/Record',          k:'rpPerRec',   tipe:'rr',   unit:'Rp/Record',fmt:'rpshort', warna:'rgba(20,184,166,0.85)',color:'#0f766e' },
  share:      { label:'% dari Total Biaya', k:'share',      tipe:'pct',  fmt:'pct1',    warna:'rgba(15,23,42,0.75)',  color:'#0f172a' },
  solarL:     { label:'Solar Terpakai',     k:'solar',      tipe:'vol',  satVol:'L', fmt:'int', warna:'rgba(245,158,11,0.8)', color:'#b45309' }
};
const BIAYA_METRIC_CEPAT = ['avgTotal', 'avgSolar', 'avgUpah', 'avgAlat', 'total', 'solar', 'alat', 'rpPerHa', 'rpPerJam', 'share'];

function renderBiayaPerformaChart() {
  const cv = document.getElementById('chartBiayaPerforma');
  if (!cv) return;
  const { list } = getBiayaWilayahStats();
  if (!list.length) { ensureChart('chartBiayaPerforma', { type:'bar', data:{ labels:[], datasets:[] }, options:{ responsive:true, maintainAspectRatio:false } }); return; }
  const m = BIAYA_METRIC[biayaMetric] || BIAYA_METRIC.total;
  const f = (w) => (ikutModeBiaya(m) ? bagiBiaya(w) : 1);
  const data = list.map(w => ({ w, v: (w[m.k] || 0) / f(w) })).sort((a, b) => b.v - a.v);
  const satuan = satuanMetrikBiaya(m);
  // label batang: rupiah ringkas (Rp 1,2 M / Rp 350 Rb), persen 1 desimal, atau angka
  // label batang: rupiah selalu ringkas (Rp 1,2 M / Rp 422 Rb) supaya tidak terpotong pada batang pendek
  const fmtLabel = m.fmt || 'rpshort';
  const satVolMode = m.tipe === 'vol' ? m.satVol + (biayaMode === 'avgAkt' ? '/aktivitas' : (biayaMode === 'avgHari' ? '/hari' : '')) : '';
  const judulMetrik = m.label + ((m.tipe === 'rp' || m.tipe === 'ra') ? ' (' + satuan + ')' : (m.tipe === 'vol' ? ' (' + satVolMode + ')' : (m.tipe === 'pct' ? ' (%)' : '')));

  ensureChart('chartBiayaPerforma', {
    type: 'bar',
    data: {
      labels: data.map(d => d.w.wilayah),
      datasets: [{
        label: judulMetrik,
        data: data.map(d => d.v),
        backgroundColor: m.warna,
        borderRadius: 8,
        borderSkipped: false
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      indexAxis: 'y',
      layout: { padding: { right: 84 } },
      plugins: {
        legend: { display: false },
        barLabels: { display: true, fmt: fmtLabel, color: m.color, maxBars: 45 },
        avgLine: { fmt: fmtLabel, color: '#0f172a' },
        tooltip: {
          backgroundColor: '#0f172a', cornerRadius: 12,
          callbacks: {
            label: (ctx) => {
              const d = data[ctx.dataIndex];
              const nilai = (m.tipe === 'rp' || m.tipe === 'ra' || m.tipe === 'rr') ? formatRupiah(d.v) : (m.tipe === 'pct' ? formatNumber(d.v, 1) + '%' : formatNumber(d.v, 2) + ' ' + (m.tipe === 'vol' ? (satVolMode || m.satVol) : ''));
              const komposisi = m.k === 'biayaTotal' ? ` • solar ${formatRupiahShort(d.w.biayaSolar)} + upah ${formatRupiahShort(d.w.biayaUpah)} + alat ${formatRupiahShort(d.w.biayaAlat)}`
                : (m.k === 'avgBiayaTotal' ? ` • solar ${formatRupiahShort(d.w.avgBiayaSolar)} + upah ${formatRupiahShort(d.w.avgBiayaUpah)} + alat ${formatRupiahShort(d.w.avgBiayaAlat)}` : '');
              return `${m.label}: ${nilai}${komposisi} • ${formatInt(d.w.count)} rec, ${formatInt(d.w.hari)} hari`;
            }
          }
        }
      },
      scales: {
        x: { beginAtZero: true, grace: '18%', grid: { color: '#f1f5f9' },
             ticks: { font: { size: 10 }, maxTicksLimit: 5, callback: v => ((m.tipe === 'rp' || m.tipe === 'ra' || m.tipe === 'rr') ? formatRupiahShort(v) : (m.tipe === 'pct' ? v + '%' : v)) },
             title: { display: true, text: ((m.tipe === 'rp' || m.tipe === 'ra') ? satuan : (m.tipe === 'rr' ? m.unit : (m.tipe === 'vol' ? (satVolMode || m.satVol) : '% dari total'))), font: { size: 10 } } },
        y: { grid: { display: false }, ticks: { font: { size: 11 } } }
      }
    }
  });

  // kontrol metrik (dropdown + tombol cepat) — dipasang sekali
  const sel = document.getElementById('biayaMetric');
  if (sel && !sel.dataset.bound) {
    sel.dataset.bound = '1';
    sel.innerHTML = Object.keys(BIAYA_METRIC).map(k => `<option value="${k}">${esc(BIAYA_METRIC[k].label)}</option>`).join('');
    sel.value = biayaMetric;
    sel.addEventListener('change', (e) => { biayaMetric = e.target.value; renderBiayaPerformaChart(); });
  } else if (sel) { sel.value = biayaMetric; }

  const chips = document.getElementById('biayaMetricChips');
  if (chips && !chips.dataset.bound) {
    chips.dataset.bound = '1';
    chips.innerHTML = BIAYA_METRIC_CEPAT.map(k =>
      `<button type="button" data-biaya-metric="${k}" class="rounded-full border border-slate-200 bg-white px-3 py-1 text-[10px] font-semibold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50">${esc(BIAYA_METRIC[k].label)}</button>`).join('');
    chips.addEventListener('click', (e) => {
      const b = e.target.closest('[data-biaya-metric]');
      if (!b) return;
      biayaMetric = b.dataset.biayaMetric;
      if (sel) sel.value = biayaMetric;
      renderBiayaPerformaChart();
    });
  }
  if (chips) {
    chips.querySelectorAll('[data-biaya-metric]').forEach(b => {
      const aktif = b.dataset.biayaMetric === biayaMetric;
      b.className = aktif
        ? 'rounded-full border border-slate-900 bg-slate-900 px-3 py-1 text-[10px] font-semibold text-white transition'
        : 'rounded-full border border-slate-200 bg-white px-3 py-1 text-[10px] font-semibold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50';
      b.setAttribute('aria-pressed', aktif ? 'true' : 'false');
    });
  }

  const note = document.getElementById('chartBiayaPerformaNote');
  if (note) {
    const tertinggi = data[0], terendah = data[data.length - 1];
    const tulis = (d) => ((m.tipe === 'rp' || m.tipe === 'ra' || m.tipe === 'rr') ? formatRupiah(d.v) : (m.tipe === 'pct' ? formatNumber(d.v, 1) + '%' : formatNumber(d.v, 2) + ' ' + (m.tipe === 'vol' ? (satVolMode || m.satVol) : '')));
    note.textContent = (m.tipe === 'ra'
      ? 'Rata-rata per aktivitas (total ÷ jumlah aktivitas per wilayah). Tidak mengikuti tombol mode. '
      : (!ikutModeBiaya(m)
        ? 'Rasio per wilayah (tidak mengikuti mode rata-rata/total). '
        : (biayaMode === 'total' ? 'Nilai = total per wilayah. ' : `Nilai = rata-rata ${satuan} per wilayah (dibagi data wilayah itu sendiri). `))) +
      (tertinggi ? `Tertinggi: ${tertinggi.w.wilayah} — ${tulis(tertinggi)}` : '') +
      (terendah && terendah !== tertinggi ? ` • Terendah: ${terendah.w.wilayah} — ${tulis(terendah)}.` : '.');
  }
}

// ===== CHART BAR PER JENIS ENGINE (SPC/DEC/DED/DEM/SPE) =====
// Dipakai tab Analisa Biaya, Waktu & Utilisasi, dan Index Solar.
// Satu fungsi gambar yang sama supaya gaya, label angka, kontrol metrik, dan catatannya konsisten.
function gambarBarEngine(cfg) {
  const cv = document.getElementById(cfg.canvasId);
  if (!cv) return;
  const rows = cfg.rows();
  const map = cfg.metrik;
  const kunci = cfg.getKey();
  const m = map[kunci] || map[cfg.bawaan];

  const gambarKontrol = () => {
    const sel = document.getElementById(cfg.selectId);
    if (sel && !sel.dataset.bound) {
      sel.dataset.bound = '1';
      sel.innerHTML = Object.keys(map).map(k => `<option value="${k}">${esc(map[k].label)}</option>`).join('');
      sel.value = cfg.getKey();
      sel.addEventListener('change', (e) => { cfg.setKey(e.target.value); gambarBarEngine(cfg); });
    } else if (sel) sel.value = cfg.getKey();

    const chips = document.getElementById(cfg.chipsId);
    if (chips && !chips.dataset.bound) {
      chips.dataset.bound = '1';
      chips.innerHTML = cfg.cepat.map(k =>
        `<button type="button" data-engine-metric="${k}" class="rounded-full border border-slate-200 bg-white px-3 py-1 text-[10px] font-semibold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50">${esc(map[k].label)}</button>`).join('');
      chips.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-engine-metric]');
        if (!btn) return;
        cfg.setKey(btn.dataset.engineMetric);
        gambarBarEngine(cfg);
      });
    }
    if (chips) {
      chips.querySelectorAll('[data-engine-metric]').forEach(btn => {
        const aktif = btn.dataset.engineMetric === cfg.getKey();
        btn.className = aktif
          ? 'rounded-full border border-slate-900 bg-slate-900 px-3 py-1 text-[10px] font-semibold text-white transition'
          : 'rounded-full border border-slate-200 bg-white px-3 py-1 text-[10px] font-semibold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50';
        btn.setAttribute('aria-pressed', aktif ? 'true' : 'false');
      });
    }
  };

  if (!rows.length) {
    ensureChart(cfg.canvasId, { type: 'bar', data: { labels: [], datasets: [] }, options: { responsive: true, maintainAspectRatio: false } });
    gambarKontrol();
    const n0 = document.getElementById(cfg.noteId); if (n0) n0.textContent = 'Belum ada data untuk filter ini.';
    return;
  }

  const data = rows.map(r => ({ r, v: (r[m.k] || 0) / (cfg.bagi ? cfg.bagi(r, m) : 1) }))
                   .filter(d => isFinite(d.v))
                   .sort((a, b) => b.v - a.v);
  const satuan = cfg.satuan(m);
  const fmtLabel = m.fmt || 'num1';
  ensureChart(cfg.canvasId, {
    type: 'bar',
    data: {
      labels: data.map(d => d.r.nama),
      datasets: [{
        label: cfg.judul(m, satuan),
        data: data.map(d => d.v),
        backgroundColor: m.warna,
        borderRadius: 8,
        borderSkipped: false
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      indexAxis: 'y',
      layout: { padding: { right: 96 } },
      plugins: {
        legend: { display: false },
        barLabels: { display: true, fmt: fmtLabel, color: m.color || '#0f172a', maxBars: 45 },
        avgLine: { fmt: fmtLabel, color: '#0f172a' },
        tooltip: {
          backgroundColor: '#0f172a', cornerRadius: 12,
          callbacks: { label: (ctx) => cfg.tooltip(data[ctx.dataIndex], m, satuan) }
        }
      },
      scales: {
        x: { beginAtZero: true, grace: '18%', grid: { color: '#f1f5f9' },
             ticks: { font: { size: 10 }, maxTicksLimit: 5, callback: v => cfg.tick(v, m) },
             title: { display: true, text: cfg.xtitle(m, satuan), font: { size: 10 } } },
        y: { grid: { display: false }, ticks: { font: { size: 12 } } }
      }
    }
  });

  gambarKontrol();
  const note = document.getElementById(cfg.noteId);
  if (note) note.textContent = cfg.note(m, satuan, data);
}

// --- tab Waktu & Utilisasi: performa waktu per jenis engine (pakai metrik & mode yang sama) ---
let waktuEngineMetric = 'operating';
function renderWaktuEngineChart() {
  gambarBarEngine({
    canvasId: 'chartWaktuEngine', selectId: 'waktuEngineMetric', chipsId: 'waktuEngineChips', noteId: 'chartWaktuEngineNote',
    metrik: WAKTU_METRIC, bawaan: 'operating',
    cepat: ['operating', 'util', 'avail', 'waiting', 'air', 'airPerJam', 'm3PerHa'],
    getKey: () => waktuEngineMetric,
    setKey: (k) => { waktuEngineMetric = k; },
    rows: getWaktuPerJenis,
    bagi: (r, m) => (m.tipe === 'rasio' || m.tipe === 'debit' ? 1 : bagiWaktu(r)),
    satuan: satuanMetrikWaktu,
    judul: (m, satuan) => m.label + ' (' + satuan + ')',
    tick: (v, m) => (m.tipe === 'rasio' ? v + '%' : (m.tipe === 'debit' ? formatNumber(v, 2) : (m.tipe === 'air' ? formatInt(v) : formatNumber(v, 0)))),
    xtitle: (m, satuan) => satuan,
    tooltip: (d, m, satuan) => {
      const nilai = tulisMetrikWaktu(m, d.v, satuan);
      return `${m.label}: ${nilai} • ${formatInt(d.r.count)} rec, ${formatInt(d.r.hari)} hari, ${formatInt(d.r.operating)} jam operasi`;
    },
    note: (m, satuan, data) => {
      const atas = data[0], bawah = data[data.length - 1];
      const tulis = (d) => tulisMetrikWaktu(m, d.v, satuan);
      const awalan = ((m.tipe === 'rasio' || m.tipe === 'debit')
        ? 'Rasio per jenis engine (tidak mengikuti mode rata-rata/total). '
        : (waktuMode === 'total' ? 'Nilai = total per jenis engine. ' : `Nilai = rata-rata ${satuan} per jenis engine (dibagi data jenis engine itu sendiri). `));
      return awalan + (atas ? `Tertinggi: ${atas.r.nama} — ${tulis(atas)}` : '') + (bawah && bawah !== atas ? ` • Terendah: ${bawah.r.nama} — ${tulis(bawah)}.` : '.');
    }
  });
}

// --- tab Analisa Biaya: performa biaya per jenis engine (nominal ikut mode biaya) ---
let biayaEngineMetric = 'avgTotal';
function renderBiayaEngineChart() {
  gambarBarEngine({
    canvasId: 'chartBiayaEngine', selectId: 'biayaEngineMetric', chipsId: 'biayaEngineChips', noteId: 'chartBiayaEngineNote',
    metrik: BIAYA_METRIC, bawaan: 'avgTotal',
    cepat: ['avgTotal', 'avgSolar', 'avgUpah', 'avgAlat', 'total', 'solar', 'upah', 'alat', 'rpPerHa', 'rpPerJam'],
    getKey: () => biayaEngineMetric,
    setKey: (k) => { biayaEngineMetric = k; },
    rows: getBiayaPerJenis,
    bagi: (r, m) => (ikutModeBiaya(m) ? bagiBiaya(r) : 1),
    satuan: satuanMetrikBiaya,
    judul: (m, satuan) => {
      if (m.tipe === 'rp' || m.tipe === 'ra') return m.label + ' (' + satuan + ')';
      if (m.tipe === 'rr') return m.label;
      if (m.tipe === 'vol') return m.label + ' (' + m.satVol + ')';
      return m.label + ' (%)';
    },
    tick: (v, m) => ((m.tipe === 'rp' || m.tipe === 'ra' || m.tipe === 'rr') ? formatRupiahShort(v) : (m.tipe === 'pct' ? v + '%' : formatNumber(v, 2))),
    xtitle: (m) => ((m.tipe === 'rp' || m.tipe === 'ra') ? satuanMetrikBiaya(m) : (m.tipe === 'rr' ? m.unit : (m.tipe === 'vol' ? m.satVol : '% dari total'))),
    tooltip: (d, m, satuan) => {
      const nilai = (m.tipe === 'rp' || m.tipe === 'ra' || m.tipe === 'rr') ? formatRupiah(d.v) : (m.tipe === 'pct' ? formatNumber(d.v, 1) + '%' : formatNumber(d.v, 2) + ' ' + m.satVol);
      const komp = m.k === 'biayaTotal' ? ` • solar ${formatRupiahShort(d.r.biayaSolar)} + upah ${formatRupiahShort(d.r.biayaUpah)} + alat ${formatRupiahShort(d.r.biayaAlat)}`
        : (m.k === 'avgBiayaTotal' ? ` • solar ${formatRupiahShort(d.r.avgBiayaSolar)} + upah ${formatRupiahShort(d.r.avgBiayaUpah)} + alat ${formatRupiahShort(d.r.avgBiayaAlat)}` : '');
      return `${m.label}: ${nilai}${komp} • ${formatInt(d.r.count)} rec, ${formatInt(d.r.hari)} hari`;
    },
    note: (m, satuan, data) => {
      const atas = data[0], bawah = data[data.length - 1];
      const tulis = (d) => ((m.tipe === 'rp' || m.tipe === 'ra' || m.tipe === 'rr') ? formatRupiah(d.v) : (m.tipe === 'pct' ? formatNumber(d.v, 1) + '%' : formatNumber(d.v, 2) + ' ' + m.satVol));
      const awalan = (m.tipe === 'ra'
        ? 'Rata-rata per aktivitas (total ÷ jumlah aktivitas per jenis engine). Tidak mengikuti tombol mode. '
        : (!ikutModeBiaya(m)
          ? 'Rasio per jenis engine (tidak mengikuti mode rata-rata/total). '
          : (biayaMode === 'total' ? 'Nilai = total per jenis engine. ' : `Nilai = rata-rata ${satuan} per jenis engine (dibagi data jenis engine itu sendiri). `)));
      return awalan + (atas ? `Tertinggi: ${atas.r.nama} — ${tulis(atas)}` : '') + (bawah && bawah !== atas ? ` • Terendah: ${bawah.r.nama} — ${tulis(bawah)}.` : '.');
    }
  });
}

// --- tab Index Solar: performa aktual vs kalibrasi per jenis engine ---
const INDEX_ENGINE_METRIC = {
  ltrPerJam:  { label:'L/jam Aktual',      k:'ltrPerJam',     fmt:'num2',    warna:'rgba(245,158,11,0.85)', color:'#b45309', sat:'L/jam' },
  kalibrasi:  { label:'Kalibrasi (L/jam)', k:'kalibrasiAvg',  fmt:'num2',    warna:'rgba(100,116,139,0.8)', color:'#475569', sat:'L/jam' },
  deviasi:    { label:'Deviasi (L/jam)',   k:'deviasi',       fmt:'signed2', warna:'rgba(239,68,68,0.8)',   color:'#b91c1c', sat:'L/jam' },
  devPct:     { label:'% Deviasi',         k:'devPct',        fmt:'signed2', warna:'rgba(217,70,239,0.7)',  color:'#a21caf', sat:'%' },
  pctHemat:   { label:'% Engine Hemat',    k:'pctHemat',      fmt:'pct1',    warna:'rgba(16,185,129,0.8)',  color:'#047857', sat:'%' },
  hemat:      { label:'Jumlah Hemat',      k:'hemat',         fmt:'int',     warna:'rgba(52,211,153,0.85)', color:'#047857', sat:'engine' },
  boros:      { label:'Jumlah Boros',      k:'boros',         fmt:'int',     warna:'rgba(248,113,113,0.85)',color:'#b91c1c', sat:'engine' },
  n:          { label:'Jumlah Engine',     k:'n',             fmt:'int',     warna:'rgba(148,163,184,0.9)', color:'#475569', sat:'engine' },
  solar:      { label:'Pemakaian Solar',   k:'solar',         fmt:'Lint',    warna:'rgba(251,191,36,0.85)', color:'#92400e', sat:'L' },
  jam:        { label:'Jam Operasi',       k:'jam',           fmt:'num1',    warna:'rgba(59,130,246,0.8)',  color:'#1d4ed8', sat:'jam' },
  selisih:    { label:'Total Selisih',     k:'selisih',       fmt:'Lint',    warna:'rgba(244,63,94,0.8)',   color:'#be123c', sat:'L' },
  solarPerEngine: { label:'Solar per Engine', k:'solarPerEngine', fmt:'Lint', warna:'rgba(14,165,233,0.8)', color:'#0369a1', sat:'L' },
  ltrPerHa: { label:'L/Ha Operasional', k:'ltrPerHa', fmt:'num1', warna:'rgba(16,185,129,0.8)', color:'#047857', sat:'L/Ha' }
};
let indexEngineMetric = 'ltrPerJam';
function renderIndexEngineChart() {
  gambarBarEngine({
    canvasId: 'chartIndexEngine', selectId: 'indexEngineMetric', chipsId: 'indexEngineChips', noteId: 'chartIndexEngineNote',
    metrik: INDEX_ENGINE_METRIC, bawaan: 'ltrPerJam',
    cepat: ['ltrPerJam', 'kalibrasi', 'deviasi', 'pctHemat', 'solar', 'n'],
    getKey: () => indexEngineMetric,
    setKey: (k) => { indexEngineMetric = k; },
    rows: getIndexPerJenis,
    bagi: null,
    satuan: (m) => m.sat,
    judul: (m, satuan) => m.label + (satuan && satuan !== '%' ? ' (' + satuan + ')' : ''),
    tick: (v, m) => (m.sat === '%' ? formatNumber(v, 1) + '%' : (m.sat === 'L' ? formatInt(v) : formatNumber(v, m.fmt === 'int' ? 0 : 2))),
    xtitle: (m, satuan) => satuan,
    tooltip: (d, m, satuan) => `${m.label}: ${formatNumber(d.v, 2)} ${satuan} • ${formatInt(d.r.aktif)} engine aktif • ${formatInt(d.r.hemat)} hemat / ${formatInt(d.r.boros)} boros`,
    note: (m, satuan, data) => {
      const atas = data[0], bawah = data[data.length - 1];
      const bulat = (m.k === 'n' || m.k === 'hemat' || m.k === 'boros');
      const tulis = (d) => (satuan === '%' ? formatNumber(d.v, 2) + '%' : (bulat ? `${formatInt(d.v)} ${satuan}` : `${formatNumber(d.v, 2)} ${satuan}`));
      const adaNol = data.some(d => !d.v);
      const awalan = (m.k === 'kalibrasiAvg'
        ? 'Kalibrasi rata-rata per engine pada setiap jenis (acuan, bukan capaian aktual). '
        : (m.k === 'n' ? 'Jumlah engine pada setiap jenis kategori (mengikuti filter tab Index Solar). '
          : (m.k === 'hemat' || m.k === 'boros' ? 'Jumlah engine hasil evaluasi Hemat / Boros per jenis kategori. '
            : (m.k === 'pctHemat' ? 'Persentase engine kategori Hemat dari engine terukur pada jenis itu. '
              : (m.k === 'deviasi' || m.k === 'devPct'
                ? 'Nilai positif = pemakaian di atas kalibrasi (boros), negatif = di bawah kalibrasi (hemat). '
                : (m.k === 'selisih' || m.k === 'solar' || m.k === 'solarPerEngine'
                  ? 'Nilai akumulasi pemakaian solar pada jenis engine tersebut. '
                  : (m.k === 'ltrPerHa'
                    ? 'Solar ÷ luas siram operasional dari sheet ZPAS637 (total ÷ total per jenis engine, mengikuti filter periode & wilayah). ' + (adaNol ? 'Nilai 0 = tidak ada pemakaian solar tercatat pada jenis itu dalam filter aktif. ' : '')
                    : 'Nilai L/jam dihitung tertimbang (total solar ÷ total jam) per jenis engine' + (adaNol ? '; nilai 0,00 = belum ada pemakaian solar terukur pada jenis itu. ' : '. '))))))));
      return awalan + (atas ? `Tertinggi: ${atas.r.nama} — ${tulis(atas)}` : '') +
        (bawah && bawah !== atas ? ` • Terendah: ${bawah.r.nama} — ${tulis(bawah)}.` : '.') +
        ' Kategori mengikuti kolom "Jenis Engine" pada sheet Index Solar.';
    }
  });
}

// ===== TABEL "Rincian Biaya per Wilayah" (kolom Wilayah beku, gaya tabel waktu) ====
function renderBiayaWilayahTable() {
  const tbody = $('#biayaWilayahBody');
  if (!tbody) return;
  const { list, totals } = getBiayaWilayahStats();
  const foot = $('#biayaWilayahFoot');
  const mode = modeBiaya();
  if (!list.length) {
    tbody.innerHTML = '<tr><td colspan="15" class="px-4 py-8 text-center text-slate-400">Tidak ada data biaya untuk filter ini</td></tr>';
    if (foot) foot.innerHTML = '';
    return;
  }
  // rata-rata Rp/Ha untuk badge efisiensi (rasio, tidak ikut mode)
  const rpHa = list.map(x => x.rpPerHa).filter(v => v > 0);
  const avgRpHa = rpHa.length ? rpHa.reduce((a, b) => a + b, 0) / rpHa.length : 0;

  // judul kolom nominal menyebut satuan mode aktif
  document.querySelectorAll('#biayaWilayahHead th[data-unit]').forEach(th => {
    if (!th.dataset.label) th.dataset.label = th.textContent.trim().replace(/\s*\([^)]*\)$/, '');
    const sat = th.dataset.unit === 'rr' ? 'Rp' : modeBiaya().satPendek;   // kolom rasio tetap Rp
    th.textContent = th.dataset.label + ' (' + sat + ')';
  });

  tbody.innerHTML = list.map(x => {
    const f = bagiBiaya(x);
    let badge;
    if (avgRpHa && x.rpPerHa <= avgRpHa * 0.9) badge = '<span class="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 ring-1 ring-emerald-200">Hemat</span>';
    else if (avgRpHa && x.rpPerHa <= avgRpHa * 1.1) badge = '<span class="inline-flex rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-medium text-sky-700 ring-1 ring-sky-200">Normal</span>';
    else badge = '<span class="inline-flex rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-medium text-red-700 ring-1 ring-red-200">Mahal</span>';
    return `
    <tr class="hover:bg-amber-50/40 transition">
      <td class="px-3 py-2.5 whitespace-nowrap font-semibold text-slate-900">${esc(x.wilayah)}</td>
      <td class="px-3 py-2.5 text-right">${formatInt(x.count)}</td>
      <td class="px-3 py-2.5 text-right">${formatInt(x.hari)}</td>
      <td class="px-3 py-2.5 text-right">${formatNumber(x.luas, 2)}</td>
      <td class="px-3 py-2.5 text-right">${formatInt(x.biayaSolar / f)}</td>
      <td class="px-3 py-2.5 text-right">${formatInt(x.biayaUpah / f)}</td>
      <td class="px-3 py-2.5 text-right">${formatInt(x.biayaAlat / f)}</td>
      <td class="px-3 py-2.5 text-right font-bold text-amber-700">${formatInt(x.biayaTotal / f)}</td>
      <td class="px-3 py-2.5 text-right">
        <span class="inline-flex items-center gap-1.5"><span class="hidden h-1.5 w-10 overflow-hidden rounded-full bg-slate-100 sm:inline-flex"><span class="h-full rounded-full bg-amber-400" style="width:${Math.min(100, x.share)}%"></span></span><span class="text-[10px] text-slate-500">${formatNumber(x.share, 1)}%</span></span>
      </td>
      <td class="px-3 py-2.5 text-right font-semibold text-slate-900">${formatInt(x.rpPerHa)}</td>
      <td class="px-3 py-2.5 text-right">${formatInt(x.rpPerJam)}</td>
      <td class="px-3 py-2.5 text-right">${formatInt(x.rpPerLiter)}</td>
      <td class="px-3 py-2.5 text-right">${formatInt(x.count ? x.biayaTotal / x.count : 0)}</td>
      <td class="px-3 py-2.5 text-right">${formatNumber(x.solar && x.luas ? x.solar / x.luas : 0, 1)}</td>
      <td class="px-3 py-2.5 text-center">${badge}</td>
    </tr>`;
  }).join('');

  if (foot) {
    const t = getBiayaTotal();
    const f = bagiBiaya(t);
    const labelFoot = biayaMode === 'total' ? 'TOTAL' : (biayaMode === 'avgHari' ? 'RATA-RATA / HARI' : 'RATA-RATA / AKTIVITAS');
    foot.innerHTML = `
      <tr class="bg-slate-50 font-semibold text-slate-900">
        <td class="px-3 py-3 whitespace-nowrap">${labelFoot}</td>
        <td class="px-3 py-3 text-right">${formatInt(t.count)}</td>
        <td class="px-3 py-3 text-right">${formatInt(t.hari)}</td>
        <td class="px-3 py-3 text-right">${formatNumber(t.luas, 2)}</td>
        <td class="px-3 py-3 text-right">${formatInt(t.biayaSolar / f)}</td>
        <td class="px-3 py-3 text-right">${formatInt(t.biayaUpah / f)}</td>
        <td class="px-3 py-3 text-right">${formatInt(t.biayaAlat / f)}</td>
        <td class="px-3 py-3 text-right text-amber-700">${formatInt(t.biayaTotal / f)}</td>
        <td class="px-3 py-3 text-right">100%</td>
        <td class="px-3 py-3 text-right text-emerald-700">${formatInt(t.rpPerHa)}</td>
        <td class="px-3 py-3 text-right">${formatInt(t.rpPerJam)}</td>
        <td class="px-3 py-3 text-right">${formatInt(t.rpPerLiter)}</td>
        <td class="px-3 py-3 text-right">${formatInt(t.count ? t.biayaTotal / t.count : 0)}</td>
        <td class="px-3 py-3 text-right">${formatNumber(t.solar && t.luas ? t.solar / t.luas : 0, 1)}</td>
        <td class="px-3 py-3 text-center">-</td>
      </tr>`;
  }

  const note = $('#biayaWilayahNote');
  if (note) {
    note.textContent = biayaMode === 'total'
      ? 'Nilai = akumulasi seluruh aktivitas pada periode & filter aktif. Kolom % dr Total, Rp/Ha, Rp/Jam, Rp/Liter, L/Ha tetap rasio.'
      : (biayaMode === 'avgAkt'
        ? `Nilai biaya = rata-rata per AKTIVITAS (dibagi jumlah baris data). Kolom % dr Total, Rp/Ha, Rp/Jam, Rp/Liter, L/Ha tetap rasio.`
        : `Nilai biaya = rata-rata per HARI (dibagi hari operasi; kolom Hari per wilayah bisa berbeda). Kolom % dr Total, Rp/Ha, Rp/Jam, Rp/Liter, L/Ha tetap rasio.`);
  }
}

// Tombol mode biaya (total / rata-rata per aktivitas / per hari) pada tab Analisa Biaya
function bindBiayaModeButtons() {
  document.querySelectorAll('[data-biaya]').forEach(btn => {
    const set = () => {
      biayaMode = btn.dataset.biaya;
      document.querySelectorAll('[data-biaya]').forEach(x => {
        const aktif = x.dataset.biaya === biayaMode;
        x.className = aktif
          ? 'rounded-full bg-slate-900 px-3 py-1 text-[10px] font-semibold text-white transition'
          : 'rounded-full px-3 py-1 text-[10px] font-semibold text-slate-600 transition hover:bg-white';
        x.setAttribute('aria-pressed', aktif ? 'true' : 'false');
      });
      // renderBiaya() sudah mencakup kartu, chart Performa Biaya, tabel wilayah & tabel periode
      safeRender('biaya', renderBiaya);
    };
    if (btn.dataset.biayaBound === '1') return;
    btn.dataset.biayaBound = '1';
    btn.addEventListener('click', set);
  });
}

function renderBiaya() {
  const { list, totals } = getBiayaWilayahStats();

  // Kartu biaya (gaya tab Waktu & Utilisasi), chart Performa Biaya, & tabel per wilayah (kolom beku)
  safeRender('biayaCards', renderBiayaCards);
  safeRender('chartBiayaPerforma', renderBiayaPerformaChart);
  safeRender('chartBiayaEngine', renderBiayaEngineChart);
  safeRender('biayaWilayah', renderBiayaWilayahTable);
  if (!list.length) return;

  // Chart: total biaya per wilayah (stacked komponen + line Rp/Ha)
  const fBiaya = (x) => bagiBiaya(x);
  ensureChart('chartBiayaWilayah', {
    type: 'bar',
    data: {
      labels: list.map(x=>x.wilayah),
      datasets: [
        { label:'Biaya Solar', data:list.map(x=>x.biayaSolar/fBiaya(x)), backgroundColor:'rgba(245,158,11,0.85)', borderRadius:4, stack:'biaya', yAxisID:'y' },
        { label:'Biaya Upah', data:list.map(x=>x.biayaUpah/fBiaya(x)), backgroundColor:'rgba(59,130,246,0.75)', borderRadius:4, stack:'biaya', yAxisID:'y' },
        { label:'Biaya Alat', data:list.map(x=>x.biayaAlat/fBiaya(x)), backgroundColor:'rgba(139,92,246,0.7)', borderRadius:4, stack:'biaya', yAxisID:'y' },
        { type:'line', label:'Rp/Ha', data:list.map(x=>x.rpPerHa), borderColor:'#0f172a', backgroundColor:'#0f172a', borderWidth:2, pointRadius:3, tension:0.35, yAxisID:'y1' }
      ]
    },
    options:{
      responsive:true, maintainAspectRatio:false,
      interaction:{mode:'index',intersect:false},
      plugins:{
        legend:{position:'bottom', labels:{usePointStyle:true,font:{size:10}}},
        tooltip:{ backgroundColor:'#0f172a', cornerRadius:12, callbacks:{
          label: ctx => `${ctx.dataset.label}: ${formatRupiah(ctx.raw)}`
        }}
      },
      scales:{
        x:{ stacked:true, grid:{display:false}, ticks:{font:{size:10}} },
        y:{ stacked:true, beginAtZero:true, grid:{color:'#f1f5f9'}, ticks:{font:{size:10}, callback:v=>formatRupiahShort(v)}, title:{display:true,text:(biayaMode === 'total' ? 'Total Biaya' : 'Biaya ' + modeBiaya().satPendek),font:{size:10}} },
        y1:{ position:'right', beginAtZero:true, grid:{display:false}, ticks:{font:{size:10}, callback:v=>formatInt(v/1000)+'rb'}, title:{display:true,text:'Rp/Ha',font:{size:10}} }
      }
    }
  });

  // Chart: komposisi biaya total
  ensureChart('chartBiayaKomposisi', {
    type: 'doughnut',
    data: {
      labels: ['Solar','Upah','Alat'],
      datasets: [{ data:[totals.biayaSolar, totals.biayaUpah, totals.biayaAlat], backgroundColor:['#f59e0b','#3b82f6','#8b5cf6'], borderWidth:2, borderColor:'#fff', hoverOffset:6 }]
    },
    options:{
      responsive:true, maintainAspectRatio:false, cutout:'62%',
      plugins:{
        legend:{position:'bottom', labels:{usePointStyle:true,font:{size:10}}},
        tooltip:{ backgroundColor:'#0f172a', cornerRadius:12, callbacks:{
          label: ctx => `${ctx.label}: ${formatRupiah(ctx.raw)} (${formatNumber(totals.biayaTotal?ctx.raw/totals.biayaTotal*100:0,1)}%)`
        }}
      }
    }
  });

  // Chart: tren biaya per periode
  const periodRows = getBiayaPeriodStats();
  const dailyAgg = getAggregated('daily');
  ensureChart('chartBiayaTrend', {
    type: 'line',
    data: {
      labels: dailyAgg.map(r=>r.label),
      datasets: [
        { label:'Biaya Total', data:dailyAgg.map(r=>r.totalBiaya), borderColor:'#f59e0b', backgroundColor:'rgba(245,158,11,0.15)', fill:true, tension:0.35, pointRadius:0, borderWidth:2, yAxisID:'y' },
        { label:'Rp/Ha', data:dailyAgg.map(r=>r.ratioRpPerHa), borderColor:'#0f172a', backgroundColor:'rgba(15,23,42,0.05)', fill:false, tension:0.35, pointRadius:0, borderWidth:1.5, borderDash:[4,3], yAxisID:'y1' }
      ]
    },
    options:{
      responsive:true, maintainAspectRatio:false,
      interaction:{mode:'index',intersect:false},
      plugins:{
        legend:{position:'bottom', labels:{usePointStyle:true,font:{size:10}}},
        tooltip:{ backgroundColor:'#0f172a', cornerRadius:12, callbacks:{ label: ctx => `${ctx.dataset.label}: ${formatRupiah(ctx.raw)}` }}
      },
      scales:{
        x:{ grid:{display:false}, ticks:{font:{size:9}, maxRotation:0, autoSkip:true, maxTicksLimit:6} },
        y:{ beginAtZero:true, grid:{color:'#f1f5f9'}, ticks:{font:{size:10}, callback:v=>formatRupiahShort(v)} },
        y1:{ position:'right', beginAtZero:true, grid:{display:false}, ticks:{font:{size:10}, callback:v=>formatInt(v/1000)+'rb'} }
      }
    }
  });

  // Chart: Total Biaya & Rp/Ha per granularitas terpilih (selaras tabel di samping)
  ensureChart('chartBiayaGran', {
    type: 'bar',
    data: {
      labels: periodRows.map(r=>r.label),
      datasets: [
        { type:'bar', label: (biayaMode === 'total' ? 'Biaya' : 'Biaya (' + modeBiaya().satPendek + ')'), data: periodRows.map(r=>r.biayaTotal/bagiBiaya(r)), backgroundColor:'rgba(245,158,11,0.85)', borderRadius:5, yAxisID:'y' },
        { type:'line', label:'Rp/Ha', data: periodRows.map(r=>r.rpPerHa), borderColor:'#0f172a', backgroundColor:'#0f172a', borderWidth:2, pointRadius: periodRows.length>40?0:3, tension:0.35, yAxisID:'y1' }
      ]
    },
    options:{
      responsive:true, maintainAspectRatio:false,
      interaction:{mode:'index',intersect:false},
      plugins:{
        legend:{position:'bottom', labels:{usePointStyle:true,font:{size:10}}},
        // angka biaya ditulis ringkas (Rp 1,2 M / Rp 350 Rb) agar muat di atas batang
        barLabels:{ display:true, fmt:'rpshort', color:'#b45309' },
        avgLine:{ fmt:'rpshort', color:'#b45309' },
        title:{ display: biayaMode !== 'total', text: 'Nilai dibagi sesuai mode ' + modeBiaya().label, font:{size:10}, color:'#94a3b8', padding:{bottom:4} },
        tooltip:{backgroundColor:'#0f172a',cornerRadius:12, callbacks:{ label: ctx=> `${ctx.dataset.label}: ${formatRupiah(ctx.raw)}` }}
      },
      scales:{
        x:{grid:{display:false}, ticks:{font:{size:9}, maxRotation:0, autoSkip:true, maxTicksLimit:8}},
        y:{beginAtZero:true, grid:{color:'#f1f5f9'}, ticks:{font:{size:10}, callback:v=>formatRupiahShort(v)}, title:{display:true,text:(biayaMode === 'total' ? 'Total Biaya' : 'Biaya ' + modeBiaya().satPendek),font:{size:9}}},
        y1:{position:'right', beginAtZero:true, grid:{display:false}, ticks:{font:{size:10}, callback:v=>formatInt(v/1000)+'rb'}, title:{display:true,text:'Rp/Ha',font:{size:9}}}
      }
    }
  });

  // Tabel biaya per periode (nominal mengikuti mode tampilan biaya)
  const pbody = $('#biayaPeriodeBody');
  const periodoInfo = $('#biayaPeriodeInfo');
  const granLabel = biayaGran==='all' ? 'seluruh periode' : biayaGran==='daily' ? 'harian' : biayaGran==='weekly' ? 'mingguan' : 'bulanan';
  if (periodoInfo) periodoInfo.textContent = `Granularitas: ${granLabel} • ${periodRows.length} periode • mode ${modeBiaya().label}`;
  const trendLabel = $('#biayaTrendGranLabel');
  if (trendLabel) trendLabel.textContent = '(harian)';   // v1.16.0: chart tren selalu harian (dulu salah label granularitas)
  const judulGran = $('#biayaGranJudul');
  if (judulGran) judulGran.textContent = (biayaMode === 'total' ? 'Total' : 'Rata-rata') + ' Biaya & Rp/Ha per Periode';
  document.querySelectorAll('#biayaPeriodeHead th[data-unit]').forEach(th => {
    if (!th.dataset.label) th.dataset.label = th.textContent.trim().replace(/\s*\([^)]*\)$/, '');
    th.textContent = th.dataset.label + ' (' + modeBiaya().satPendek + ')';
  });
  if (pbody) {
    pbody.innerHTML = periodRows.map(r=>{
      const f = bagiBiaya(r);
      return `
      <tr class="hover:bg-amber-50/40 transition">
        <td class="px-4 py-2.5 whitespace-nowrap font-medium text-slate-900">${esc(r.label)}</td>
        <td class="px-4 py-2.5 whitespace-nowrap text-center text-slate-500">${formatInt(r.count)}<span class="ml-1 text-[9px] text-slate-400">${formatInt(r.hari)}h</span></td>
        <td class="px-4 py-2.5 whitespace-nowrap text-right">${formatNumber(r.luas,2)}</td>
        <td class="px-4 py-2.5 whitespace-nowrap text-right">${formatInt(r.biayaSolar/f)}</td>
        <td class="px-4 py-2.5 whitespace-nowrap text-right">${formatInt(r.biayaUpah/f)}</td>
        <td class="px-4 py-2.5 whitespace-nowrap text-right">${formatInt(r.biayaAlat/f)}</td>
        <td class="px-4 py-2.5 whitespace-nowrap text-right font-bold text-amber-700">${formatInt(r.biayaTotal/f)}</td>
        <td class="px-4 py-2.5 whitespace-nowrap text-right font-semibold text-slate-900">${formatInt(r.rpPerHa)}</td>
      </tr>`;
    }).join('') || '<tr><td colspan="8" class="px-4 py-8 text-center text-slate-400">Tidak ada data</td></tr>';
  }

  // Insight biaya
  const ins = $('#biayaInsights');
  if (ins) {
    const insights = [];
    if (list.length) {
      const termurah = [...list].filter(x=>x.luas>0).sort((a,b)=>a.rpPerHa-b.rpPerHa)[0];
      const termahal = [...list].filter(x=>x.luas>0).sort((a,b)=>b.rpPerHa-a.rpPerHa)[0];
      const terbesar = [...list].sort((a,b)=>b.biayaTotal-a.biayaTotal)[0];
      if (termurah && termahal) {
        insights.push(`Biaya termurah <b>${esc(termurah.wilayah)}</b> ${formatRupiah(termurah.rpPerHa)}/Ha, termahal <b>${esc(termahal.wilayah)}</b> ${formatRupiah(termahal.rpPerHa)}/Ha (selisih ${formatNumber(termurah.rpPerHa ? (termahal.rpPerHa-termurah.rpPerHa)/termurah.rpPerHa*100 : 0,1)}%).`);
      }
      if (terbesar) {
        insights.push(`Wilayah biaya terbesar: <b>${esc(terbesar.wilayah)}</b> ${formatRupiah(terbesar.biayaTotal)} (${formatNumber(terbesar.share,1)}% dari total) untuk ${formatNumber(terbesar.luas,1)} Ha.`);
      }
    }
    // komponen biaya dominan
    const comp = [
      {label:'Solar', v:totals.biayaSolar, p:totals.pctSolar},
      {label:'Upah', v:totals.biayaUpah, p:totals.pctUpah},
      {label:'Alat', v:totals.biayaAlat, p:totals.pctAlat},
    ].sort((a,b)=>b.v-a.v);
    if (comp[0] && comp[0].v>0) {
      insights.push(`Komponen biaya terbesar: <b>${comp[0].label}</b> ${formatRupiah(comp[0].v)} (${formatNumber(comp[0].p,1)}% dari total ${formatRupiah(totals.biayaTotal)}).`);
      insights.push(`Rata-rata biaya irigasi <b>${formatRupiah(totals.rpPerHa)}/Ha</b> • ${formatRupiah(totals.rpPerJam)}/jam operasi • ${formatRupiah(totals.rpPerLiter)}/liter solar.`);
    }
    // trend periode
    if (periodRows.length > 1) {
      const last = periodRows[periodRows.length-1], prev = periodRows[periodRows.length-2];
      const diff = last.biayaTotal - prev.biayaTotal;
      const pct = prev.biayaTotal ? diff/prev.biayaTotal*100 : 0;
      insights.push(`Periode terakhir (${last.label}): ${formatRupiah(last.biayaTotal)} Rp • <b>${pct>=0?'+':''}${formatNumber(pct,1)}%</b> vs periode sebelumnya (${formatRupiah(last.rpPerHa)}/Ha).`);
    }
    ins.innerHTML = insights.map(t=>`<div class="flex gap-2 rounded-xl border border-slate-200/70 bg-white px-3 py-2.5"><span class="mt-1 h-1.5 w-1.5 flex-shrink-0 rounded-full bg-amber-500"></span><span class="leading-relaxed">${t}</span></div>`).join('');
  }

  refreshIcons();
}


function renderWilayahDetail() {
  const stats = getWilayahStats();
  const tbody = $('#wilayahDetailBody');
  const miniCardsContainer = $('#wilayahMiniCards');
  if (!stats.length) {
    if (tbody) tbody.innerHTML = '<tr><td colspan="17" class="px-4 py-8 text-center text-slate-400">Tidak ada data wilayah</td></tr>';
    if (miniCardsContainer) miniCardsContainer.innerHTML = '';
    return;
  }

  // Mini cards - top 6 wilayah with key avg metrics
  if (miniCardsContainer) {
    miniCardsContainer.innerHTML = stats.slice(0,6).map(s=>`
      <div class="rounded-xl border border-slate-200 bg-slate-50/50 p-3">
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-bold text-slate-900">${esc(s.wilayah)}</span>
          <span class="rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 ring-1 ring-slate-200">${s.count} rec</span>
        </div>
        <div class="mt-2 grid grid-cols-2 gap-2 text-[10px]">
          <div><span class="text-slate-400">Avg Luas</span><div class="font-semibold text-slate-900">${formatNumber(s.avgLuas,2)} Ha</div></div>
          <div><span class="text-slate-400">Avg Solar</span><div class="font-semibold text-amber-700">${formatInt(s.avgSolar)} L</div></div>
          <div><span class="text-slate-400">Ha/Jam</span><div class="font-semibold text-emerald-700">${formatNumber(s.haPerJam,3)}</div></div>
          <div><span class="text-slate-400">Ltr/Ha</span><div class="font-semibold text-slate-900">${formatNumber(s.ltrPerHa,1)}</div></div>
          <div><span class="text-slate-400">Debit Air</span><div class="font-semibold text-cyan-700">${formatNumber(s.airPerJam,2)} <span class="text-[9px] font-medium text-slate-400">m³/jam</span></div></div>
          <div><span class="text-slate-400">Ltr/Jam (solar)</span><div class="font-semibold text-amber-700">${formatNumber(s.ltrPerJam,2)} <span class="text-[9px] font-medium text-slate-400">Ltr/jam</span></div></div>
          <div><span class="text-slate-400">Jam Op</span><div class="font-medium">${formatNumber(s.avgOperating,1)}h</div></div>
          <div><span class="text-slate-400">Util</span><div class="font-medium ${s.avgUtilization>=70?'text-emerald-600':'text-amber-600'}">${formatNumber(s.avgUtilization,1)}%</div></div>
        </div>
        ${s.speCount ? `<div class="mt-2 pt-2 border-t border-slate-200/60 flex items-center justify-between text-[10px] text-purple-700 font-medium"><span>Listrik SPE (${s.speCount} unit)</span><span>${formatInt(s.speKwh)} kWh • ${formatNumber(s.kwhPerJam, 2)} kWh/j</span></div>` : ''}
      </div>
    `).join('');
  }

  // Detailed table
  if (tbody) {
    // v1.16.0: ambang relatif thd rata-rata (ambang mati 0,5/0,2 membuat semua wilayah selalu "Efisien")
    const _avgSkor = stats.length ? stats.reduce((a, s) => a + (s.efisiensiScore || 0), 0) / stats.length : 0;
    tbody.innerHTML = stats.map(s=>{
      let effBadge = '';
      if (_avgSkor > 0 && s.efisiensiScore > _avgSkor * 1.1) effBadge = '<span class="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 ring-1 ring-emerald-200">Efisien</span>';
      else if (_avgSkor > 0 && s.efisiensiScore >= _avgSkor * 0.9) effBadge = '<span class="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-700 ring-1 ring-amber-200">Cukup</span>';
      else effBadge = '<span class="inline-flex rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-medium text-red-700 ring-1 ring-red-200">Boros</span>';
      return `
        <tr class="hover:bg-slate-50/80 transition">
          <td class="px-4 py-2.5 whitespace-nowrap"><span class="inline-flex items-center gap-1.5"><span class="h-2 w-2 rounded-full bg-emerald-500"></span><span class="font-semibold text-slate-900">${esc(s.wilayah)}</span></span></td>
          <td class="px-4 py-2.5 whitespace-nowrap text-center"><span class="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium">${s.count}</span></td>
          <td class="px-4 py-2.5 whitespace-nowrap text-right font-bold text-emerald-700">${formatNumber(s.totalLuas,2)}</td>
          <td class="px-4 py-2.5 whitespace-nowrap text-right">${formatNumber(s.avgLuas,2)}</td>
          <td class="px-4 py-2.5 whitespace-nowrap text-right font-medium text-amber-700">${formatInt(s.totalSolar)}</td>
          <td class="px-4 py-2.5 whitespace-nowrap text-right">${formatInt(s.avgSolar)}</td>
          <td class="px-4 py-2.5 whitespace-nowrap text-right font-bold text-emerald-700">${formatNumber(s.haPerJam,3)}</td>
          <td class="px-4 py-2.5 whitespace-nowrap text-right">${formatNumber(s.ltrPerHa,1)}</td>
          <td class="px-4 py-2.5 whitespace-nowrap text-right">${formatNumber(s.ltrPerJam,2)}</td>
          <td class="px-4 py-2.5 whitespace-nowrap text-right font-semibold text-cyan-700">${formatNumber(s.airPerJam,2)}</td>
          <td class="px-4 py-2.5 whitespace-nowrap text-right">${formatNumber(s.airPerHa,1)}</td>
          <td class="px-4 py-2.5 whitespace-nowrap text-right">${formatNumber(s.avgOperating,1)}</td>
          <td class="px-4 py-2.5 whitespace-nowrap text-right">${formatNumber(s.avgKecepatan,1)}</td>
          <td class="px-4 py-2.5 whitespace-nowrap text-right">${formatNumber(s.avgTebal,1)}</td>
          <td class="px-4 py-2.5 whitespace-nowrap text-right"><span class="inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium ${s.avgUtilization>=70?'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200':'bg-amber-50 text-amber-700 ring-1 ring-amber-200'}">${formatNumber(s.avgUtilization,1)}%</span></td>
          <td class="px-4 py-2.5 whitespace-nowrap text-right">${formatInt(s.rpPerHa)}</td>
          <td class="px-4 py-2.5 whitespace-nowrap text-center">${effBadge}</td>
        </tr>
      `;
    }).join('');
  }

  // Bubble chart: efisiensi per wilayah
  const maxLuas = Math.max(...stats.map(s=>s.totalLuas)) || 1;
  const bubbleData = stats.map(s=>({
    x: s.haPerJam,
    y: s.ltrPerHa,
    r: Math.sqrt(s.totalLuas / maxLuas) * 24 + 9, // proporsional, max ~33px
    wilayah: s.wilayah
  }));
  const colors = ['#10b981','#3b82f6','#f59e0b','#8b5cf6','#06b6d4','#ef4444','#64748b','#ec4899'];
  ensureChart('chartWilayahEff', {
    type: 'bubble',
    data: {
      datasets: bubbleData.map((d,i)=>({
        label: d.wilayah,
        data: [{x:d.x, y:d.y, r:d.r}],
        backgroundColor: colors[i%colors.length]+'99',
        borderColor: colors[i%colors.length],
        borderWidth: 1
      }))
    },
    options: {
      responsive:true, maintainAspectRatio:false,
      plugins:{
        legend:{position:'bottom', labels:{usePointStyle:true,font:{size:10}}},
        tooltip:{
          backgroundColor:'#0f172a', cornerRadius:12,
          callbacks:{
            label: ctx=> `${ctx.dataset.label}: ${formatNumber(ctx.raw.x,3)} Ha/Jam (Semua Engine), ${formatNumber(ctx.raw.y,1)} L/Ha (Mesin Diesel), Total ${formatNumber(stats.find(s=>s.wilayah===ctx.dataset.label)?.totalLuas||0,1)} Ha`
          }
        }
      },
      scales:{
        x:{ title:{display:true,text:'Ha/Jam (Produktivitas) →',font:{size:10}}, grid:{color:'#f1f5f9'}, ticks:{font:{size:10}} },
        y:{ title:{display:true,text:'Ltr/Ha (BBM Diesel) → ideal rendah',font:{size:10}}, grid:{color:'#f1f5f9'}, ticks:{font:{size:10}} }
      }
    }
  });

  // Compare chart: pemakaian vs hasil rata-rata per wilayah
  ensureChart('chartWilayahCompare', {
    type: 'bar',
    data: {
      labels: stats.map(s=>s.wilayah),
      datasets: [
        { label: 'Avg Luas Ha', data: stats.map(s=>s.avgLuas), backgroundColor: 'rgba(16,185,129,0.85)', borderRadius:6, yAxisID:'y' },
        { label: 'Avg Solar L', data: stats.map(s=>s.avgSolar), backgroundColor: 'rgba(245,158,11,0.65)', borderRadius:6, yAxisID:'y1' },
        { type:'line', label: 'Ha/Jam', data: stats.map(s=>s.haPerJam), borderColor:'#0f172a', backgroundColor:'#0f172a', tension:0.4, pointRadius:3, borderWidth:2, yAxisID:'y' }
      ]
    },
    options:{
      responsive:true, maintainAspectRatio:false,
      interaction:{mode:'index',intersect:false},
      layout:{ padding:{ top: 34 } },
      plugins:{
        legend:{position:'bottom', labels:{usePointStyle:true,font:{size:10}}},
        barLabels:{
          display:true,
          skipZero:true,
          // tiap batang memakai satuannya sendiri: Ha (kiri) vs Solar L (kanan)
          // satuan tidak ditulis (sumbu kiri 'Ha', kanan 'Solar L') agar label tidak bertabrakan
          fmtBySeries:{ y:'num2', y1:'int' },
          colorBySeries:{ y:'#047857', y1:'#b45309' },
          // label L ditulis di tengah batang (putih), label Ha di atas batang
          posBySeries:{ y:'outside', y1:'inside' },
          rotateBySeries:{ y:true },
          font:'600 9px Inter, system-ui, -apple-system, sans-serif'
        },
        tooltip:{backgroundColor:'#0f172a',cornerRadius:12}
      },
      scales:{
        x:{ grid:{display:false}, ticks:{font:{size:10}} },
        y:{ beginAtZero:true, grid:{color:'#f1f5f9'}, ticks:{font:{size:10}}, title:{display:true,text:'Ha',font:{size:10}} },
        y1:{ beginAtZero:true, position:'right', grid:{display:false}, ticks:{font:{size:10}}, title:{display:true,text:'Solar L',font:{size:10}} }
      }
    }
  });

  safeRender('speWilayah', () => renderSpeWilayah(stats));
}

function renderSpeWilayah(stats) {
  const kpiEl = $('#speWilayahKpis');
  const tbody = $('#speWilayahBody');
  if (!kpiEl && !tbody) return;

  const speStats = stats.filter(s => s.speCount > 0).sort((a, b) => b.speKwh - a.speKwh);
  const totalKwh = speStats.reduce((a, s) => a + (s.speKwh || 0), 0);
  const totalSpeOperating = speStats.reduce((a, s) => a + (s.speOperating || 0), 0);
  const totalSpeLuas = speStats.reduce((a, s) => a + (s.speLuas || 0), 0);
  const totalSpeCount = speStats.reduce((a, s) => a + (s.speCount || 0), 0);
  const uniqueEngines = new Set();
  speStats.forEach(s => (s.speEngines || []).forEach(e => uniqueEngines.add(e)));

  const overallKwhPerJam = totalSpeOperating ? totalKwh / totalSpeOperating : 0;
  const overallKwhPerHa = totalSpeLuas ? totalKwh / totalSpeLuas : 0;

  if (kpiEl) {
    kpiEl.innerHTML = `
      <div class="rounded-xl border border-purple-100 bg-white p-3.5 shadow-sm">
        <div class="text-[10px] font-semibold uppercase tracking-wider text-purple-700">Total Konsumsi Listrik</div>
        <div class="mt-1 text-[18px] font-bold text-slate-900">${formatInt(totalKwh)} <span class="text-[11px] font-medium text-purple-600">kWh</span></div>
        <div class="mt-1 text-[10px] text-slate-500">dari ${formatInt(totalSpeCount)} record aktivitas SPE</div>
      </div>
      <div class="rounded-xl border border-purple-100 bg-white p-3.5 shadow-sm">
        <div class="text-[10px] font-semibold uppercase tracking-wider text-purple-700">Konsumsi per Jam Op</div>
        <div class="mt-1 text-[18px] font-bold text-slate-900">${formatNumber(overallKwhPerJam, 2)} <span class="text-[11px] font-medium text-purple-600">kWh/jam</span></div>
        <div class="mt-1 text-[10px] text-slate-500">total ${formatNumber(totalSpeOperating, 1)} jam operasi SPE</div>
      </div>
      <div class="rounded-xl border border-purple-100 bg-white p-3.5 shadow-sm">
        <div class="text-[10px] font-semibold uppercase tracking-wider text-purple-700">Intensitas Listrik / Ha</div>
        <div class="mt-1 text-[18px] font-bold text-slate-900">${formatNumber(overallKwhPerHa, 2)} <span class="text-[11px] font-medium text-purple-600">kWh/Ha</span></div>
        <div class="mt-1 text-[10px] text-slate-500">luas siram ${formatNumber(totalSpeLuas, 1)} Ha</div>
      </div>
      <div class="rounded-xl border border-purple-100 bg-white p-3.5 shadow-sm">
        <div class="text-[10px] font-semibold uppercase tracking-wider text-purple-700">Unit SPE Terpasang</div>
        <div class="mt-1 text-[18px] font-bold text-slate-900">${uniqueEngines.size} <span class="text-[11px] font-medium text-purple-600">unit</span></div>
        <div class="mt-1 text-[10px] text-slate-500">di ${speStats.length} afdeling aktif</div>
      </div>
    `;
  }

  if (tbody) {
    if (!speStats.length) {
      tbody.innerHTML = '<tr><td colspan="9" class="px-4 py-6 text-center text-slate-400">Tidak ada data pompa elektrik SPE pada filter ini</td></tr>';
      return;
    }
    tbody.innerHTML = speStats.map(s => {
      let statusBadge = '';
      if (s.speKwh > 0 && s.kwhPerJam > 1.0) {
        statusBadge = '<span class="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-700 ring-1 ring-amber-200">Tinggi (Beban Puncak)</span>';
      } else if (s.speKwh > 0) {
        statusBadge = '<span class="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 ring-1 ring-emerald-200">Normal Operasional</span>';
      } else {
        statusBadge = '<span class="inline-flex rounded-full bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-500 ring-1 ring-slate-200">kWh Belum Tercatat</span>';
      }
      return `
        <tr class="hover:bg-purple-50/40 transition">
          <td class="px-4 py-2.5 whitespace-nowrap font-semibold text-slate-900">${esc(s.wilayah)}</td>
          <td class="px-4 py-2.5 text-slate-600 font-mono text-[10px]">${(s.speEngines && s.speEngines.length) ? esc(s.speEngines.join(', ')) : '-'}</td>
          <td class="px-4 py-2.5 text-center"><span class="rounded-full bg-purple-50 px-2 py-0.5 font-medium text-purple-700">${formatInt(s.speCount || 0)}</span></td>
          <td class="px-4 py-2.5 text-right text-slate-700">${formatNumber(s.speOperating || 0, 1)}</td>
          <td class="px-4 py-2.5 text-right font-medium text-slate-800">${formatNumber(s.speLuas || 0, 2)}</td>
          <td class="px-4 py-2.5 text-right font-bold text-purple-700">${formatInt(s.speKwh || 0)}</td>
          <td class="px-4 py-2.5 text-right font-semibold ${s.kwhPerJam > 1 ? 'text-amber-700' : 'text-slate-800'}">${s.kwhPerJam ? formatNumber(s.kwhPerJam, 2) : '-'}</td>
          <td class="px-4 py-2.5 text-right text-slate-800">${s.kwhPerHa ? formatNumber(s.kwhPerHa, 2) : '-'}</td>
          <td class="px-4 py-2.5 text-center">${statusBadge}</td>
        </tr>
      `;
    }).join('');
  }
}

function calculateKPIs() {
  return memo('kpi', calculateKPIsRaw);
}
function calculateKPIsRaw() {
  const data = filteredData;
  const n = data.length;
  if (n === 0) return null;
  // satu lintasan untuk semua akumulasi
  let luas = 0, solar = 0, oper = 0, solarJam = 0, solarHa = 0, kec = 0, tebal = 0, avail = 0, util = 0,
      biaya = 0, biayaSolar = 0, biayaUpah = 0, biayaAlat = 0, rpHaSum = 0, haHari = 0, haJam = 0,
      plan = 0, prep = 0, wait = 0, air = 0,
      dieselCount = 0, dieselLuas = 0, dieselOper = 0,
      speCount = 0, speLuas = 0, speOper = 0, speKwh = 0;
  for (let i = 0; i < n; i++) {
    const d = data[i];
    // PRODUKTIVITAS, WAKTU & UTILISASI: SEMUA ENGINE TERHITUNG (DIESEL + ELEKTRIK SPE)
    luas += d.luasSiram || 0; oper += d.operatingTime || 0;
    kec += d.kecepatan || 0; tebal += d.tebalSiram || 0;
    avail += d.availability || 0; util += d.utilization || 0;
    biaya += d.biayaTotal || ((d.biayaSolar||0)+(d.biayaUpah||0)+(d.biayaAlat||0));   // v1.16.0: fallback per baris
    biayaSolar += d.biayaSolar || 0;
    biayaUpah += d.biayaUpah || 0;
    biayaAlat += d.biayaAlat || 0; rpHaSum += d.rpPerHa || 0; haHari += d.haPerHari || 0;
    haJam += d.haPerJam || 0; plan += d.planTime || 0; prep += d.prepareTime || 0;
    wait += d.waitingTime || 0; air += d.air || 0;

    const isSpe = d.jenisEngine === 'SPE' || (d.engine && d.engine.startsWith('SPE'));
    if (isSpe) {
      speCount++;
      speKwh += d.kwh || 0;
      speLuas += d.luasSiram || 0;
      speOper += d.operatingTime || 0;
    } else {
      dieselCount++;
      dieselLuas += d.luasSiram || 0;
      dieselOper += d.operatingTime || 0;
      solar += d.solarTerpakai || 0;
      solarJam += d.solarPerJam || 0;
      solarHa += d.solarPerHa || 0;
    }
  }
  const avg = (tot) => tot / n;
  // Rasio bahan bakar solar khusus mesin diesel (agar tidak terdistorsi areal/jam pompa elektrik)
  const dieselSolarPerJam = dieselOper ? solar / dieselOper : 0;
  const dieselSolarPerHa = dieselLuas ? solar / dieselLuas : 0;
  return {
    totalLuasSiram: luas,
    totalSolar: solar,
    avgOperating: avg(oper),
    avgSolarPerJam: avg(solarJam),
    avgSolarPerHa: avg(solarHa),
    avgKecepatan: avg(kec),
    avgTebal: avg(tebal),
    avgAvailability: avg(avail),
    avgUtilization: avg(util),
    totalBiaya: biaya,
    totalBiayaSolar: biayaSolar,
    totalBiayaUpah: biayaUpah,
    totalBiayaAlat: biayaAlat,
    avgRpPerHa: avg(rpHaSum),
    rpPerHaOps: luas ? biaya / luas : 0,
    rpPerJamOps: oper ? biaya / oper : 0,
    rpPerLiterSolar: solar ? biaya / solar : 0,
    avgHaPerHari: avg(haHari),
    avgHaPerJam: avg(haJam),
    // Rasio operasional tertimbang: produktivitas semua engine, solar khusus diesel
    opsHaPerJam: oper ? luas / oper : 0,
    opsSolarPerHa: dieselSolarPerHa || (luas ? solar / luas : 0),
    opsSolarPerJam: dieselSolarPerJam || (oper ? solar / oper : 0),
    dieselCount,
    dieselLuas,
    dieselOper,
    dieselSolarPerJam,
    dieselSolarPerHa,
    speCount,
    speLuas,
    speOper,
    speKwh,
    speKwhPerJam: speOper ? speKwh / speOper : 0,
    speKwhPerHa: speLuas ? speKwh / speLuas : 0,
    avgPlan: avg(plan),
    avgPrepare: avg(prep),
    avgWaiting: avg(wait),
    totalRecords: n,
    totalAir: air,
  };
}

function renderKPIs() {
  const kpi = calculateKPIs();
  const grid = $('#kpiGrid');
  const secondary = $('#kpiSecondary');
  if (!kpi) {
    grid.innerHTML = '<div class="col-span-4 text-center py-8 text-slate-400 text-[13px]">Tidak ada data untuk filter ini</div>';
    secondary.innerHTML = '';
    // v1.23.30 — angka ringkas solar & rata-rata waktu juga harus dikosongkan; dulu
    // dibiarkan berisi nilai filter sebelumnya sehingga tampak bertentangan.
    ['#solarTotal','#solarAvg','#avgPrepare','#avgOperating','#avgWaiting','#avgKec','#avgTebal'].forEach((sel) => {
      const el = $(sel);
      if (el) el.textContent = '–';
    });
    updateTicker();
    return;
  }
  const cards = [
    { label: 'Total Luas Siram', value: `${formatNumber(kpi.totalLuasSiram,2)} Ha`, sub: `${kpi.totalRecords} aktivitas (${kpi.dieselCount} diesel • ${kpi.speCount} SPE) • ${formatNumber(kpi.avgHaPerHari,2)} Ha/hari avg`, icon: 'map', color: 'emerald', trend: `${formatNumber(kpi.opsHaPerJam,3)} Ha/Jam` },
    { label: 'Total Solar Terpakai', value: `${formatInt(kpi.totalSolar)} L`, sub: `${formatNumber(kpi.opsSolarPerJam,2)} L/jam • ${formatNumber(kpi.opsSolarPerHa,2)} L/Ha (mesin diesel)`, icon: 'fuel', color: 'amber', trend: `${formatNumber(kpi.totalAir,0)} m³ air` },
    { label: 'Jam Efektif Siram', value: `${formatNumber(kpi.avgOperating,2)} Jam`, sub: `Plan avg ${formatNumber(kpi.avgPlan,2)} Jam • Prepare ${formatNumber(kpi.avgPrepare,2)}`, icon: 'clock-3', color: 'blue', trend: `Util ${formatNumber(kpi.avgUtilization,1)}%` },
    { label: 'Efisiensi Operasional', value: `${formatNumber(kpi.opsHaPerJam,3)} Ha/Jam`, sub: `${formatNumber(kpi.avgHaPerHari,2)} Ha/Hari • Rp ${formatInt(kpi.rpPerHaOps)}/Ha`, icon: 'trending-up', color: 'violet', trend: `Avail ${formatNumber(kpi.avgAvailability,1)}%` },
  ];
  grid.innerHTML = cards.map(c => `
    <div class="group rounded-[18px] border border-slate-200/70 bg-white p-4 shadow-soft card-hover">
      <div class="flex items-start justify-between">
        <div class="flex h-9 w-9 items-center justify-center rounded-xl bg-${c.color}-50 text-${c.color}-600 ring-1 ring-${c.color}-200/50"><i data-lucide="${c.icon}" class="h-4 w-4"></i></div>
        <span class="rounded-full bg-slate-50 px-2.5 py-1 text-[10px] font-medium text-slate-600 ring-1 ring-slate-200">${c.trend}</span>
      </div>
      <div class="mt-3">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-500">${c.label}</div>
        <div class="mt-1 text-[20px] font-bold tracking-tight text-slate-900">${c.value}</div>
        <div class="mt-1 text-[11px] text-slate-500 leading-relaxed">${c.sub}</div>
      </div>
    </div>
  `).join('');

  const secCards = [
    { label: 'Kecepatan Rata-rata', value: `${formatNumber(kpi.avgKecepatan,1)}`, unit: 'm/menit', icon: 'gauge' },
    { label: 'Tebal Siram', value: `${formatNumber(kpi.avgTebal,1)}`, unit: 'mm', icon: 'layers' },
    { label: 'Availability', value: `${formatNumber(kpi.avgAvailability,1)}%`, unit: '', icon: 'shield-check' },
    { label: 'Utilization', value: `${formatNumber(kpi.avgUtilization,1)}%`, unit: '', icon: 'activity' },
    { label: 'Total Biaya Irigasi', value: `${formatInt(kpi.totalBiaya/1000000)}`, unit: 'Jt Rp', icon: 'wallet' },
    { label: 'Biaya Solar', value: `${formatInt(kpi.totalBiayaSolar/1000000)}`, unit: `Jt Rp • ${formatNumber(kpi.totalBiaya?kpi.totalBiayaSolar/kpi.totalBiaya*100:0,0)}%`, icon: 'fuel' },
    { label: 'Biaya Upah', value: `${formatInt(kpi.totalBiayaUpah/1000000)}`, unit: `Jt Rp • ${formatNumber(kpi.totalBiaya?kpi.totalBiayaUpah/kpi.totalBiaya*100:0,0)}%`, icon: 'users' },
    { label: 'Biaya Alat', value: `${formatInt(kpi.totalBiayaAlat/1000000)}`, unit: `Jt Rp • ${formatNumber(kpi.totalBiaya?kpi.totalBiayaAlat/kpi.totalBiaya*100:0,0)}%`, icon: 'settings' },
    { label: 'Biaya Rp/Ha', value: `${formatInt(kpi.rpPerHaOps)}`, unit: `Rp/Ha • ${formatNumber(kpi.totalLuasSiram,0)} Ha`, icon: 'calculator' },
    { label: 'Solar Ltr/Ha', value: `${formatNumber(kpi.opsSolarPerHa,1)}`, unit: 'L/Ha (Diesel)', icon: 'droplet' },
    { label: 'Listrik Pompa SPE', value: `${formatInt(kpi.speKwh)}`, unit: `kWh • ${formatNumber(kpi.speKwhPerJam,2)} kWh/j`, icon: 'zap' },
    { label: 'Air Terpakai', value: `${formatInt(kpi.totalAir)}`, unit: 'm³', icon: 'waves' },
  ];
  secondary.innerHTML = secCards.map(c => `
    <div class="rounded-[16px] border border-slate-200/60 bg-white px-4 py-3 shadow-soft flex items-center justify-between">
      <div>
        <div class="text-[10px] font-semibold uppercase tracking-wider text-slate-400">${c.label}</div>
        <div class="mt-1 flex items-baseline gap-1"><span class="text-[16px] font-bold text-slate-900">${c.value}</span><span class="text-[11px] text-slate-500">${c.unit}</span></div>
      </div>
      <div class="flex h-8 w-8 items-center justify-center rounded-full bg-slate-50 text-slate-500"><i data-lucide="${c.icon}" class="h-4 w-4"></i></div>
    </div>
  `).join('');
  refreshIcons();
  updateTicker();
  $('#solarTotal').textContent = formatInt(kpi.totalSolar);
  $('#solarAvg').textContent = formatNumber(kpi.opsSolarPerJam,2);
  $('#avgPrepare').textContent = formatNumber(kpi.avgPrepare,2)+'h';
  $('#avgOperating').textContent = formatNumber(kpi.avgOperating,2)+'h';
  $('#avgWaiting').textContent = formatNumber(kpi.avgWaiting,2)+'h';
  $('#avgKec').textContent = formatNumber(kpi.avgKecepatan,1);
  $('#avgTebal').textContent = formatNumber(kpi.avgTebal,1);
}

// Ticker header: ringkas, selalu tampil di semua tab
function updateTicker() {
  const ticker = $('#headerTicker');
  if (!ticker) return;
  const kpi = calculateKPIs();
  // v1.23.30 — dulu `if (!kpi) return;` membuat ticker mempertahankan angka LAMA saat
  // filter tidak menyisakan data: header bisa menampilkan "LUAS SIRAM 427,6 Ha" padahal
  // tabel di bawahnya sudah "0 dari 0 records". Sekarang dikosongkan dengan penjelasan.
  if (!kpi) {
    ticker.innerHTML = '<span class="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-400"><i data-lucide="filter-x" class="h-3.5 w-3.5"></i>Tidak ada aktivitas pada filter ini</span>';
    refreshIcons();
    return;
  }
  const items = [
    { l:'Luas Siram', v:`${formatNumber(kpi.totalLuasSiram,1)} Ha`, c:'text-emerald-600' },
    { l:'Solar', v:`${formatInt(kpi.totalSolar)} L`, c:'text-amber-600' },
    { l:'Total Biaya', v:formatRupiahShort(kpi.totalBiaya), c:'text-slate-900' },
    { l:'Rp/Ha', v:`Rp ${formatInt(kpi.rpPerHaOps)}`, c:'text-slate-900' },
    { l:'Ha/Jam', v:formatNumber(kpi.opsHaPerJam,3), c:'text-emerald-600' },
    { l:'Ltr/Ha', v:formatNumber(kpi.opsSolarPerHa,1), c:'text-amber-600' },
    { l:'Util', v:`${formatNumber(kpi.avgUtilization,1)}%`, c:'text-slate-900' },
    { l:'Avail', v:`${formatNumber(kpi.avgAvailability,1)}%`, c:'text-slate-900' }
  ];
  ticker.innerHTML = items.map(i=>`<span class="inline-flex items-center gap-1.5"><span class="text-[10px] uppercase tracking-wider text-slate-400">${i.l}</span><span class="font-semibold ${i.c}">${i.v}</span></span>`).join('<span class="h-3 w-px flex-shrink-0 bg-slate-200"></span>');
}

// ===== OVERVIEW: ringkasan garis besar semua wilayah =====
function renderOverviewWilayah() {
  const cont = $('#overviewWilayahCards');
  if (!cont) return;
  const stats = getWilayahStats();
  const meta = $('#overviewWilayahMeta');
  if (!stats.length) {
    cont.innerHTML = '<div class="col-span-2 md:col-span-4 py-6 text-center text-[12px] text-slate-400">Tidak ada data wilayah untuk filter ini</div>';
    if (meta) meta.textContent = '-';
    return;
  }
  const maxLuas = Math.max(...stats.map(x=>x.totalLuas)) || 1;
  const totalRec = stats.reduce((a,b)=>a+b.count,0);
  if (meta) meta.textContent = `${stats.length} wilayah • ${formatInt(totalRec)} aktivitas`;
  cont.innerHTML = stats.map(x=>{
    const pct = Math.max(2, x.totalLuas/maxLuas*100);
    const rpHa = x.rpPerHa !== undefined ? x.rpPerHa : (x.totalLuas ? x.totalBiaya/x.totalLuas : 0);
    return `
      <div class="group rounded-xl border border-slate-200 bg-slate-50/40 p-3 transition hover:border-emerald-300 hover:bg-white">
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-bold text-slate-900">${esc(x.wilayah)}</span>
          <span class="rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-slate-500 ring-1 ring-slate-200">${formatInt(x.count)} rec</span>
        </div>
        <div class="mt-2 text-[17px] font-bold tracking-tight text-slate-900">${formatNumber(x.totalLuas,1)} <span class="text-[10px] font-medium text-slate-400">Ha</span></div>
        <div class="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/70"><div class="h-full rounded-full bg-emerald-500" style="width:${pct}%"></div></div>
        <div class="mt-2 grid grid-cols-2 gap-1.5 text-[10px]">
          <div class="rounded-lg bg-white px-2 py-1.5 ring-1 ring-slate-100"><div class="text-slate-400">Solar</div><div class="font-semibold text-amber-700">${formatInt(x.totalSolar)} L</div></div>
          <div class="rounded-lg bg-white px-2 py-1.5 ring-1 ring-slate-100"><div class="text-slate-400">Rp/Ha</div><div class="font-semibold text-slate-900">${formatInt(rpHa)}</div></div>
          <div class="rounded-lg bg-white px-2 py-1.5 ring-1 ring-slate-100"><div class="text-slate-400">Ha/Jam</div><div class="font-semibold text-emerald-700">${formatNumber(x.haPerJam,3)}</div></div>
          <div class="rounded-lg bg-white px-2 py-1.5 ring-1 ring-slate-100"><div class="text-slate-400">Ltr/Ha</div><div class="font-semibold text-slate-900">${formatNumber(x.ltrPerHa,1)}</div></div>
        </div>
      </div>
    `;
  }).join('');
}

// ===== OVERVIEW: Resume Waktu Operasional & Utilisasi Alat =====
function renderOverviewWaktuResume() {
  const host = $('#overviewWaktuResume');
  if (!host) return;
  const t = getWaktuTotal();
  const kpi = calculateKPIs();
  const meta = $('#overviewWaktuMeta');
  if (!t.count || !kpi) {   // sudah menampilkan pesan kosong — aman
    host.innerHTML = '<div class="py-6 text-center text-[12px] text-slate-400">Tidak ada data waktu untuk filter ini</div>';
    if (meta) meta.textContent = '-';
    return;
  }
  const nAkt = t.count || 1;
  const nHari = t.hari || 1;
  if (meta) meta.textContent = `${formatInt(nAkt)} aktivitas • ${formatInt(nHari)} hari operasi`;

  const totTime = t.totalTime || (t.operating + t.prepare + t.waiting + t.repair + t.down + t.standby + t.off) || 1;
  const pctOper = Math.min(100, (t.operating / totTime) * 100);
  const pctPrep = Math.min(100, (t.prepare / totTime) * 100);
  const pctWait = Math.min(100, (t.waiting / totTime) * 100);
  const troubleJam = t.repair + t.down;
  const pctTrouble = Math.min(100, (troubleJam / totTime) * 100);
  const standbyOffJam = t.standby + t.off;
  const pctStandbyOff = Math.max(0, 100 - (pctOper + pctPrep + pctWait + pctTrouble));

  const wStats = getWilayahStats();
  const sortedUtil = [...wStats].sort((a, b) => b.avgUtilization - a.avgUtilization);
  const bestUtil = sortedUtil[0] || { wilayah: '-', avgUtilization: 0, avgOperating: 0 };
  const lowestUtil = sortedUtil[sortedUtil.length - 1] || { wilayah: '-', avgUtilization: 0, avgOperating: 0 };

  const utilBadge = kpi.avgUtilization >= 80
    ? '<span class="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200"><i data-lucide="check-circle-2" class="h-3 w-3"></i> Optimal (≥70%)</span>'
    : (kpi.avgUtilization >= 70
      ? '<span class="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 text-[10px] font-semibold text-blue-700 ring-1 ring-blue-200"><i data-lucide="check-circle-2" class="h-3 w-3"></i> Cukup Baik</span>'
      : '<span class="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[10px] font-semibold text-amber-700 ring-1 ring-amber-200"><i data-lucide="alert-triangle" class="h-3 w-3"></i> Perlu Peningkatan</span>');

  const availBadge = kpi.avgAvailability >= 95
    ? '<span class="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200"><i data-lucide="shield-check" class="h-3 w-3"></i> Kesiapan Prima</span>'
    : '<span class="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[10px] font-semibold text-amber-700 ring-1 ring-amber-200"><i data-lucide="alert-triangle" class="h-3 w-3"></i> Perlu Perawatan</span>';

  let html = `
    <!-- Top 4 KPI Metrics -->
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
      <!-- 1. % Utilization -->
      <div class="rounded-2xl border border-slate-200/80 bg-gradient-to-br from-emerald-50/40 via-white to-white p-4 shadow-sm">
        <div class="flex items-center justify-between gap-1.5">
          <span class="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Tingkat Utilisasi</span>
          ${utilBadge}
        </div>
        <div class="mt-2 text-[26px] font-extrabold tracking-tight text-slate-900">${formatNumber(kpi.avgUtilization, 1)}<span class="text-[14px] font-bold text-emerald-600">%</span></div>
        <div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/70">
          <div class="h-full rounded-full bg-emerald-500 transition-all duration-500" style="width:${Math.min(100, Math.max(0, kpi.avgUtilization))}%"></div>
        </div>
        <div class="mt-2.5 flex items-center justify-between text-[10px] text-slate-500">
          <span>Tertinggi: <b class="text-slate-800">${esc(bestUtil.wilayah)}</b> (${formatNumber(bestUtil.avgUtilization, 1)}%)</span>
          <span>Terendah: <b class="text-slate-800">${esc(lowestUtil.wilayah)}</b> (${formatNumber(lowestUtil.avgUtilization, 1)}%)</span>
        </div>
      </div>

      <!-- 2. % Availability -->
      <div class="rounded-2xl border border-slate-200/80 bg-gradient-to-br from-blue-50/40 via-white to-white p-4 shadow-sm">
        <div class="flex items-center justify-between gap-1.5">
          <span class="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Kesiapan Alat</span>
          ${availBadge}
        </div>
        <div class="mt-2 text-[26px] font-extrabold tracking-tight text-slate-900">${formatNumber(kpi.avgAvailability, 1)}<span class="text-[14px] font-bold text-blue-600">%</span></div>
        <div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/70">
          <div class="h-full rounded-full bg-blue-500 transition-all duration-500" style="width:${Math.min(100, Math.max(0, kpi.avgAvailability))}%"></div>
        </div>
        <div class="mt-2.5 flex items-center justify-between text-[10px] text-slate-500">
          <span>Waktu Siap: <b class="text-slate-800">${formatNumber(t.totalAvail, 1)} jam</b></span>
          <span class="text-slate-400">Loss: ${formatNumber(troubleJam, 1)} jam</span>
        </div>
      </div>

      <!-- 3. Jam Operasi Produktif -->
      <div class="rounded-2xl border border-slate-200/80 bg-gradient-to-br from-indigo-50/40 via-white to-white p-4 shadow-sm">
        <div class="flex items-center justify-between gap-1.5">
          <span class="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Jam Operasi (Aktif)</span>
          <span class="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-700 ring-1 ring-indigo-200">${formatNumber((t.operating / (t.plan || 1)) * 100, 1)}% Plan</span>
        </div>
        <div class="mt-2 text-[26px] font-extrabold tracking-tight text-slate-900">${formatNumber(t.operating, 1)} <span class="text-[13px] font-medium text-slate-400">jam</span></div>
        <div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/70">
          <div class="h-full rounded-full bg-indigo-500 transition-all duration-500" style="width:${Math.min(100, (t.operating / (t.plan || 1)) * 100)}%"></div>
        </div>
        <div class="mt-2.5 flex items-center justify-between text-[10px] text-slate-500">
          <span>Rata-rata: <b class="text-slate-800">${formatNumber(t.operating / nAkt, 2)} j/akt</b></span>
          <span><b class="text-slate-800">${formatNumber(t.operating / nHari, 1)} j/hari</b></span>
        </div>
      </div>

      <!-- 4. Rencana Kerja & Total Operasional -->
      <div class="rounded-2xl border border-slate-200/80 bg-gradient-to-br from-slate-50 via-white to-white p-4 shadow-sm">
        <div class="flex items-center justify-between gap-1.5">
          <span class="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Rencana Jam Kerja</span>
          <span class="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 ring-1 ring-slate-200">${formatInt(nHari)} hari</span>
        </div>
        <div class="mt-2 text-[26px] font-extrabold tracking-tight text-slate-900">${formatNumber(t.plan, 1)} <span class="text-[13px] font-medium text-slate-400">jam</span></div>
        <div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/70">
          <div class="h-full rounded-full bg-slate-700 transition-all duration-500" style="width:100%"></div>
        </div>
        <div class="mt-2.5 flex items-center justify-between text-[10px] text-slate-500">
          <span>Plan: <b class="text-slate-800">${formatNumber(t.plan / nAkt, 2)} j/akt</b></span>
          <span>Tot Oper: <b class="text-blue-700">${formatNumber(t.totOper, 1)} jam</b></span>
        </div>
      </div>
    </div>

    <!-- Visual Stacked Bar Alokasi Waktu -->
    <div class="rounded-2xl border border-slate-200/80 bg-slate-50/50 p-4">
      <div class="flex flex-wrap items-center justify-between gap-2 mb-2 text-[11px]">
        <span class="font-bold text-slate-800 flex items-center gap-1.5">
          <i data-lucide="bar-chart-2" class="h-3.5 w-3.5 text-blue-600"></i> Proporsi Alokasi Total Waktu (${formatNumber(totTime, 1)} jam = 100%)
        </span>
        <span class="text-slate-500">Operasi: <b class="text-blue-600">${formatNumber(pctOper, 1)}%</b> • Persiapan: <b class="text-teal-600">${formatNumber(pctPrep, 1)}%</b> • Non-produktif: <b class="text-amber-600">${formatNumber(pctWait + pctTrouble, 1)}%</b></span>
      </div>
      <div class="h-3 w-full overflow-hidden rounded-full bg-slate-200 flex shadow-inner">
        <div style="width:${pctOper}%" class="bg-blue-600 transition-all" title="Operating: ${formatNumber(t.operating, 1)} jam (${formatNumber(pctOper, 1)}%)"></div>
        <div style="width:${pctPrep}%" class="bg-teal-500 transition-all" title="Prepare: ${formatNumber(t.prepare, 1)} jam (${formatNumber(pctPrep, 1)}%)"></div>
        <div style="width:${pctWait}%" class="bg-amber-400 transition-all" title="Waiting: ${formatNumber(t.waiting, 1)} jam (${formatNumber(pctWait, 1)}%)"></div>
        <div style="width:${pctTrouble}%" class="bg-rose-500 transition-all" title="Repair & Down: ${formatNumber(troubleJam, 1)} jam (${formatNumber(pctTrouble, 1)}%)"></div>
        <div style="width:${pctStandbyOff}%" class="bg-slate-400 transition-all" title="Standby & Off: ${formatNumber(standbyOffJam, 1)} jam (${formatNumber(pctStandbyOff, 1)}%)"></div>
      </div>

      <!-- 6 Mini Detail Cards -->
      <div class="mt-3.5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        <div class="rounded-xl border border-blue-200/70 bg-white p-2.5 shadow-sm">
          <div class="flex items-center gap-1 text-[10px] font-semibold text-blue-700">
            <span class="h-2 w-2 rounded-full bg-blue-600"></span> Operating Time
          </div>
          <div class="mt-1 font-bold text-[13px] text-slate-900">${formatNumber(t.operating, 1)} <span class="text-[10px] font-normal text-slate-400">jam</span></div>
          <div class="mt-0.5 text-[10px] text-slate-500">${formatNumber(t.operating / nAkt, 2)} j/akt • ${formatNumber(pctOper, 1)}%</div>
        </div>

        <div class="rounded-xl border border-teal-200/70 bg-white p-2.5 shadow-sm">
          <div class="flex items-center gap-1 text-[10px] font-semibold text-teal-700">
            <span class="h-2 w-2 rounded-full bg-teal-500"></span> Prepare Time
          </div>
          <div class="mt-1 font-bold text-[13px] text-slate-900">${formatNumber(t.prepare, 1)} <span class="text-[10px] font-normal text-slate-400">jam</span></div>
          <div class="mt-0.5 text-[10px] text-slate-500">${formatNumber(t.prepare / nAkt, 2)} j/akt • ${formatNumber(pctPrep, 1)}%</div>
        </div>

        <div class="rounded-xl border border-amber-200/70 bg-white p-2.5 shadow-sm">
          <div class="flex items-center gap-1 text-[10px] font-semibold text-amber-700">
            <span class="h-2 w-2 rounded-full bg-amber-400"></span> Waiting Time
          </div>
          <div class="mt-1 font-bold text-[13px] text-slate-900">${formatNumber(t.waiting, 1)} <span class="text-[10px] font-normal text-slate-400">jam</span></div>
          <div class="mt-0.5 text-[10px] text-slate-500">${formatNumber(t.waiting / nAkt, 2)} j/akt • ${formatNumber(pctWait, 1)}%</div>
        </div>

        <div class="rounded-xl border border-rose-200/70 bg-white p-2.5 shadow-sm">
          <div class="flex items-center gap-1 text-[10px] font-semibold text-rose-700">
            <span class="h-2 w-2 rounded-full bg-rose-500"></span> Repair &amp; Down
          </div>
          <div class="mt-1 font-bold text-[13px] text-slate-900">${formatNumber(troubleJam, 1)} <span class="text-[10px] font-normal text-slate-400">jam</span></div>
          <div class="mt-0.5 text-[10px] text-slate-500">Rep ${formatNumber(t.repair, 1)} • Dn ${formatNumber(t.down, 1)}</div>
        </div>

        <div class="rounded-xl border border-slate-200 bg-white p-2.5 shadow-sm">
          <div class="flex items-center gap-1 text-[10px] font-semibold text-slate-700">
            <span class="h-2 w-2 rounded-full bg-violet-400"></span> Standby Time
          </div>
          <div class="mt-1 font-bold text-[13px] text-slate-900">${formatNumber(t.standby, 1)} <span class="text-[10px] font-normal text-slate-400">jam</span></div>
          <div class="mt-0.5 text-[10px] text-slate-500">${formatNumber(t.standby / nAkt, 2)} j/akt • ${formatNumber((t.standby / totTime) * 100, 1)}%</div>
        </div>

        <div class="rounded-xl border border-slate-200 bg-white p-2.5 shadow-sm">
          <div class="flex items-center gap-1 text-[10px] font-semibold text-slate-600">
            <span class="h-2 w-2 rounded-full bg-slate-400"></span> Off Time
          </div>
          <div class="mt-1 font-bold text-[13px] text-slate-900">${formatNumber(t.off, 1)} <span class="text-[10px] font-normal text-slate-400">jam</span></div>
          <div class="mt-0.5 text-[10px] text-slate-500">${formatNumber(t.off / nAkt, 2)} j/akt • ${formatNumber((t.off / totTime) * 100, 1)}%</div>
        </div>
      </div>
    </div>

    <!-- Sebaran Utilisasi per Afdeling (Chips) -->
    <div class="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-sm">
      <div class="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <span class="text-[11px] font-bold text-slate-800 flex items-center gap-1.5">
          <i data-lucide="gauge" class="h-3.5 w-3.5 text-emerald-600"></i> Sebaran Tingkat Utilisasi per Wilayah
        </span>
        <span class="text-[10px] text-slate-400">Diurutkan dari utilisasi tertinggi ke terendah</span>
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
        ${sortedUtil.map(w => {
          const isHigh = w.avgUtilization >= 82;
          const isMed = w.avgUtilization >= 80;
          const bgBadge = isHigh ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : (isMed ? 'bg-blue-50 text-blue-800 border-blue-200' : 'bg-slate-50 text-slate-800 border-slate-200');
          const barColor = isHigh ? 'bg-emerald-500' : (isMed ? 'bg-blue-500' : 'bg-slate-500');
          return `
            <div class="rounded-xl border ${bgBadge} p-2 text-center transition hover:shadow-sm">
              <div class="text-[11px] font-bold">${esc(w.wilayah)}</div>
              <div class="mt-1 text-[13px] font-extrabold">${formatNumber(w.avgUtilization, 1)}%</div>
              <div class="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-200">
                <div class="h-full ${barColor}" style="width:${Math.min(100, Math.max(0, w.avgUtilization))}%"></div>
              </div>
              <div class="mt-1 text-[9px] text-slate-500">${formatNumber(w.avgOperating, 1)} j/akt</div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;

  host.innerHTML = html;
  refreshIcons();
}

// ===== TAB UTILISASI: kartu waktu alat + tabel ringkas per wilayah =====
const WAKTU_CARDS = [
  { k:'plan',      label:'Plan Time',      icon:'calendar-clock', color:'slate',   fmt:'jam', desc:'Rencana jam kerja' },
  { k:'prepare',   label:'Prepare Time',   icon:'wrench',         color:'slate',   fmt:'jam', desc:'Persiapan sebelum operasi' },
  { k:'operating', label:'Operating Time', icon:'activity',       color:'blue',    fmt:'jam', desc:'Jam operasi efektif' },
  { k:'waiting',   label:'Waiting Time',   icon:'hourglass',      color:'amber',   fmt:'jam', desc:'Menunggu (cuaca/teknis)' },
  { k:'repair',    label:'Repair',         icon:'hammer',         color:'red',     fmt:'jam', desc:'Waktu perbaikan' },
  { k:'down',      label:'Down Time',      icon:'alert-octagon',  color:'red',     fmt:'jam', desc:'Alat berhenti (breakdown)' },
  { k:'standby',   label:'Standby',        icon:'pause-circle',   color:'violet',  fmt:'jam', desc:'Siaga tanpa operasi' },
  { k:'off',       label:'Off Time',       icon:'moon',           color:'slate',   fmt:'jam', desc:'Di luar jam kerja' },
  { k:'totOper',   label:'Tot. Oper. Time',icon:'timer',          color:'blue',    fmt:'jam', desc:'Total waktu operasional' },
  { k:'totalAvail',label:'Total Avail',    icon:'shield-check',   color:'emerald', fmt:'jam', desc:'Waktu tersedia' },
  { k:'totalTime', label:'Total Time',     icon:'clock',          color:'slate',   fmt:'jam', desc:'Total seluruh waktu' },
  { k:'air',       label:'Air Terpakai',   icon:'droplets',       color:'sky',     fmt:'air', desc:'Volume air (m³)' }
];
function renderWaktuCards() {
  const host = $('#waktuCards');
  if (!host) return;
  const t = getWaktuTotal();
  if (!t.count) { host.innerHTML = '<div class="col-span-12 text-center py-6 text-[12px] text-slate-400">Tidak ada data untuk filter ini</div>'; return; }
  const mode = modeWaktu();
  const bagi = bagiWaktu(t);
  const nAkt = t.count || 1, nHari = t.hari || 1;

  // angka pendukung: selalu tampilkan total, per aktivitas, dan per hari sekaligus
  const angka = (v, isAir, des) => (isAir ? formatInt(v) : formatNumber(v, des)) + (isAir ? ' m³' : ' jam');
  const subUntuk = (total, isAir) => {
    const bagian = [];
    if (waktuMode !== 'total') bagian.push('total ' + angka(total, isAir, 1));
    if (waktuMode !== 'avgAkt') bagian.push(angka(total / nAkt, isAir, isAir ? 0 : 2) + '/aktivitas');
    if (waktuMode !== 'avgHari') bagian.push(angka(total / nHari, isAir, isAir ? 0 : 2) + '/hari');
    return bagian.join(' • ');
  };

  const noteMode = $('#waktuModeNote');
  if (noteMode) {
    noteMode.textContent = waktuMode === 'total'
      ? `Total seluruh kolom waktu pada periode terpilih (${formatInt(t.count)} aktivitas, ${formatInt(t.hari)} hari) & volume air terpakai.`
      : (waktuMode === 'avgHari'
        ? `Rata-rata per HARI seluruh kolom waktu (dibagi ${formatInt(t.hari)} hari operasi, dari ${formatInt(t.count)} aktivitas).`
        : `Rata-rata per AKTIVITAS seluruh kolom waktu (dibagi ${formatInt(t.count)} baris data, mencakup ${formatInt(t.hari)} hari).`);
  }

  host.innerHTML = WAKTU_CARDS.map(c => {
    const total = t[c.k] || 0;
    const isAir = c.fmt === 'air';
    const nilai = total / bagi;
    const utama = (isAir ? formatInt(nilai) : formatNumber(nilai, waktuMode === 'total' ? 1 : 2)) +
      ` <span class="text-[10px] font-medium text-slate-400">${esc(isAir ? mode.satAir : mode.satJam)}</span>`;
    return `
      <div class="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-soft transition hover:border-slate-300">
        <div class="flex items-center justify-between gap-2">
          <span class="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-${c.color}-50 text-${c.color}-600 ring-1 ring-${c.color}-100"><i data-lucide="${c.icon}" class="h-4 w-4"></i></span>
          <span class="text-[10px] uppercase tracking-wider text-slate-400">${esc(c.desc)}</span>
        </div>
        <div class="mt-2.5 text-[16px] font-bold leading-tight tracking-tight text-slate-900">${utama}</div>
        <div class="mt-0.5 text-[11px] font-medium text-slate-500">${esc(c.label)}</div>
        <div class="mt-1 text-[10px] leading-relaxed text-slate-400">${esc(subUntuk(total, isAir))}</div>
      </div>`;
  }).join('');
  refreshIcons();
}

function renderWaktuWilayahTable() {
  const tbody = $('#waktuWilayahBody');
  if (!tbody) return;
  const rows = getWaktuWilayah();
  const foot = $('#waktuWilayahFoot');
  const mode = modeWaktu();
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="18" class="px-4 py-10 text-center text-slate-400">Tidak ada data</td></tr>';
    if (foot) foot.innerHTML = '';
    return;
  }
  const d = (v, des = 1) => formatNumber(v, des);

  // judul kolom ikut menyebut satuannya (jam/aktivitas, jam/hari, atau jam)
  const ths = document.querySelectorAll('#waktuWilayahHead th[data-unit]');
  ths.forEach(th => {
    const asli = th.dataset.label || th.textContent.trim();
    if (!th.dataset.label) th.dataset.label = asli.replace(/\s*\([^)]*\)$/, '');
    // v1.23.26: kolom Air memakai satuan m³ (bukan liter) -> ikut satAir (m³/aktivitas | m³/hari | m³)
    th.textContent = th.dataset.label + ' (' + (th.dataset.unit === 'm3' ? mode.satAir : mode.satPendek) + ')';
  });

  tbody.innerHTML = rows.map(w => {
    const f = bagiWaktu(w);
    const jam = k => d(w[k] / f);
    return `
    <tr class="hover:bg-slate-50/80 transition">
      <td class="px-3 py-2.5 whitespace-nowrap font-semibold text-slate-900">${esc(w.wilayah)}</td>
      <td class="px-3 py-2.5 text-right">${formatInt(w.count)}</td>
      <td class="px-3 py-2.5 text-right">${formatInt(w.hari)}</td>
      <td class="px-3 py-2.5 text-right">${jam('plan')}</td>
      <td class="px-3 py-2.5 text-right">${jam('prepare')}</td>
      <td class="px-3 py-2.5 text-right font-medium text-blue-700">${jam('operating')}</td>
      <td class="px-3 py-2.5 text-right">${jam('waiting')}</td>
      <td class="px-3 py-2.5 text-right">${d(w.repair / f, 2)}</td>
      <td class="px-3 py-2.5 text-right">${d(w.down / f, 2)}</td>
      <td class="px-3 py-2.5 text-right">${jam('standby')}</td>
      <td class="px-3 py-2.5 text-right">${jam('off')}</td>
      <td class="px-3 py-2.5 text-right">${jam('totOper')}</td>
      <td class="px-3 py-2.5 text-right">${jam('totalAvail')}</td>
      <td class="px-3 py-2.5 text-right">${jam('totalTime')}</td>
      <td class="px-3 py-2.5 text-right font-medium text-sky-700">${w.air ? formatInt(w.air / f) : '0'}</td>
      <td class="px-3 py-2.5 text-right">${formatNumber(w.m3PerHa, 1)}</td>
      <td class="px-3 py-2.5 text-right">${formatNumber(w.avgAvail, 1)}%</td>
      <td class="px-3 py-2.5 text-right">${formatNumber(w.avgUtil, 1)}%</td>
    </tr>`;
  }).join('');

  if (foot) {
    const t = getWaktuTotal();
    const f = bagiWaktu(t);
    const jam = k => d(t[k] / f);
    // baris ringkasan: pada mode rata-rata nilainya rata-rata keseluruhan (bukan penjumlahan kolom)
    const labelFoot = waktuMode === 'total' ? 'TOTAL' : (waktuMode === 'avgHari' ? 'RATA-RATA / HARI' : 'RATA-RATA / AKTIVITAS');
    foot.innerHTML = `
      <tr class="bg-slate-50 font-semibold text-slate-900">
        <td class="px-3 py-3 whitespace-nowrap">${labelFoot}</td>
        <td class="px-3 py-3 text-right">${formatInt(t.count)}</td>
        <td class="px-3 py-3 text-right">${formatInt(t.hari)}</td>
        <td class="px-3 py-3 text-right">${jam('plan')}</td>
        <td class="px-3 py-3 text-right">${jam('prepare')}</td>
        <td class="px-3 py-3 text-right text-blue-700">${jam('operating')}</td>
        <td class="px-3 py-3 text-right">${jam('waiting')}</td>
        <td class="px-3 py-3 text-right">${d(t.repair / f, 2)}</td>
        <td class="px-3 py-3 text-right">${d(t.down / f, 2)}</td>
        <td class="px-3 py-3 text-right">${jam('standby')}</td>
        <td class="px-3 py-3 text-right">${jam('off')}</td>
        <td class="px-3 py-3 text-right">${jam('totOper')}</td>
        <td class="px-3 py-3 text-right">${jam('totalAvail')}</td>
        <td class="px-3 py-3 text-right">${jam('totalTime')}</td>
        <td class="px-3 py-3 text-right text-sky-700">${formatInt(t.air / f)}</td>
        <td class="px-3 py-3 text-right">${formatNumber(t.air / (rows.reduce((a, w) => a + w.luas, 0) || 1), 0)}</td>
        <td class="px-3 py-3 text-right">-</td>
        <td class="px-3 py-3 text-right">-</td>
      </tr>`;
  }

  // keterangan mode di bawah/judul tabel
  const note = $('#waktuWilayahNote');
  if (note) {
    const nHari = getWaktuTotal().hari;
    note.textContent = waktuMode === 'total'
      ? 'Nilai = akumulasi seluruh aktivitas pada periode & filter aktif.'
      : (waktuMode === 'avgHari'
        ? `Nilai = rata-rata per HARI (total dibagi ${formatInt(nHari)} hari operasi pada periode ini; kolom Hari per wilayah bisa berbeda). Kolom L/Ha, % Avail, % Util tetap rasio.`
        : 'Nilai = rata-rata per AKTIVITAS (total dibagi jumlah baris data). Kolom L/Ha, % Avail, % Util tetap rasio.');
  }
}

// ===== Chart bar "Performa Waktu per Wilayah" (gaya sama dengan tab Performance Wilayah) =====
// jam: ikut mode (per aktivitas / per hari / total) • rasio (L/Ha, %Avail, %Util) tetap
// fmt = format label batang (dipakai plugin barLabels) • sat = satuan tetap untuk metrik rasio non-persen
const WAKTU_METRIC = {
  operating:  { label:'Jam Operasi',        k:'operating',  tipe:'jam',  fmt:'num1', ich:'activity',     warna:'rgba(59,130,246,0.85)',  color:'#1d4ed8' },
  plan:       { label:'Plan Time',          k:'plan',       tipe:'jam',  fmt:'num1', ich:'calendar-clock',warna:'rgba(100,116,139,0.85)', color:'#475569' },
  prepare:    { label:'Prepare Time',       k:'prepare',    tipe:'jam',  fmt:'num1', ich:'wrench',       warna:'rgba(148,163,184,0.85)', color:'#475569' },
  waiting:    { label:'Waiting Time',       k:'waiting',    tipe:'jam',  fmt:'num1', ich:'hourglass',    warna:'rgba(245,158,11,0.85)',  color:'#b45309' },
  repair:     { label:'Repair',             k:'repair',     tipe:'jam',  fmt:'num2', ich:'hammer',       warna:'rgba(239,68,68,0.8)',    color:'#b91c1c' },
  down:       { label:'Down Time',          k:'down',       tipe:'jam',  fmt:'num2', ich:'alert-octagon', warna:'rgba(220,38,38,0.75)',  color:'#991b1b' },
  standby:    { label:'Standby',            k:'standby',    tipe:'jam',  fmt:'num1', ich:'pause-circle', warna:'rgba(139,92,246,0.8)',   color:'#6d28d9' },
  off:        { label:'Off Time',           k:'off',        tipe:'jam',  fmt:'num1', ich:'moon',         warna:'rgba(203,213,225,0.95)', color:'#475569' },
  totOper:    { label:'Tot. Oper. Time',    k:'totOper',    tipe:'jam',  fmt:'num1', ich:'timer',        warna:'rgba(37,99,235,0.8)',     color:'#1e40af' },
  totalAvail: { label:'Total Avail',        k:'totalAvail', tipe:'jam',  fmt:'num1', ich:'shield-check', warna:'rgba(16,185,129,0.8)',   color:'#047857' },
  totalTime:  { label:'Total Time',         k:'totalTime',  tipe:'jam',  fmt:'num1', ich:'clock',        warna:'rgba(71,85,105,0.8)',    color:'#334155' },
  air:        { label:'Air Terpakai',       k:'air',        tipe:'air',  fmt:'int',  ich:'droplets',     warna:'rgba(14,165,233,0.85)',  color:'#0369a1' },
  airPerJam:  { label:'Debit Air',           k:'airPerJam', tipe:'debit',fmt:'num2', sat:'m³/jam', ich:'waves',  warna:'rgba(6,182,212,0.85)', color:'#0e7490' },
  m3PerHa:    { label:'m³/Ha (efisiensi air)',k:'m3PerHa',  tipe:'rasio',fmt:'num1', sat:'m³/Ha', ich:'gauge',  warna:'rgba(14,165,233,0.7)', color:'#0369a1' },
  avail:      { label:'% Availability',     k:'avgAvail',  tipe:'rasio',fmt:'pct1', sat:'%',    ich:'check-circle', warna:'rgba(16,185,129,0.85)', color:'#047857' },
  util:       { label:'% Utilization',      k:'avgUtil',   tipe:'rasio',fmt:'pct1', sat:'%',    ich:'trending-up', warna:'rgba(15,23,42,0.75)', color:'#0f172a' }
};
// Nilai satu metrik waktu/air/rasio ditulis dalam teks (tooltip & catatan)
function tulisMetrikWaktu(m, v, satuan) {
  if (m.tipe === 'jam') return formatNumber(v, m.fmt === 'num2' ? 2 : 1) + ' ' + satuan;
  if (m.tipe === 'air') return formatInt(v) + ' ' + satuan;
  if (m.tipe === 'debit') return formatNumber(v, 2) + ' ' + satuan;
  return formatNumber(v, m.fmt === 'num2' ? 2 : 1) + ' ' + (m.sat || '%');
}
const WAKTU_METRIC_CEPAT = ['operating', 'waiting', 'air', 'airPerJam', 'totalAvail', 'util', 'm3PerHa'];

function satuanMetrikWaktu(m) {
  if (m.tipe === 'jam')  return modeWaktu().satPendek;   // jam/akt | jam/hari | jam
  if (m.tipe === 'air')  return modeWaktu().satAir;                     // m³/aktivitas | m³/hari | m³
  if (m.tipe === 'debit') return 'm³/jam';                              // debit air: tidak ikut mode waktu
  return m.sat || '%';                                   // L/Ha atau %
}

function renderWaktuWilayahChart() {
  const cv = document.getElementById('chartWaktuWilayah');
  if (!cv) return;
  const rows = getWaktuWilayah();
  if (!rows.length) { ensureChart('chartWaktuWilayah', { type:'bar', data:{ labels:[], datasets:[] }, options:{ responsive:true, maintainAspectRatio:false } }); return; }
  const m = WAKTU_METRIC[waktuMetric] || WAKTU_METRIC.operating;
  const f = (w) => (m.tipe === 'rasio' || m.tipe === 'debit' ? 1 : bagiWaktu(w));
  const nilai = (w) => (w[m.k] || 0) / f(w);
  const data = rows.map(w => ({ w, v: nilai(w) })).sort((a, b) => b.v - a.v);
  const satuan = satuanMetrikWaktu(m);
  const fmtLabel = m.fmt || 'num1';

  ensureChart('chartWaktuWilayah', {
    type: 'bar',
    data: {
      labels: data.map(d => d.w.wilayah),
      datasets: [{
        label: m.label + ' (' + satuan + ')',
        data: data.map(d => d.v),
        backgroundColor: m.warna,
        borderRadius: 8,
        borderSkipped: false
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      indexAxis: 'y',
      layout: { padding: { right: 64 } },
      plugins: {
        legend: { display: false },
        barLabels: { display: true, fmt: fmtLabel, color: m.color, maxBars: 45 },
        avgLine: { fmt: fmtLabel, color: '#0f172a' },
        tooltip: {
          backgroundColor: '#0f172a', cornerRadius: 12,
          callbacks: {
            label: (ctx) => {
              const d = data[ctx.dataIndex];
              return `${m.label}: ${tulisMetrikWaktu(m, d.v, satuan)} • ${formatInt(d.w.count)} rec, ${formatInt(d.w.hari)} hari`;
            }
          }
        }
      },
      scales: {
        x: { beginAtZero: true, grace: '18%', grid: { color: '#f1f5f9' }, ticks: { font: { size: 10 } }, title: { display: true, text: satuan, font: { size: 10 } } },
        y: { grid: { display: false }, ticks: { font: { size: 11 } } }
      }
    }
  });

  // kontrol metrik (dropdown + chip cepat) sekali saja
  const sel = document.getElementById('waktuMetric');
  if (sel && !sel.dataset.bound) {
    sel.dataset.bound = '1';
    sel.innerHTML = Object.keys(WAKTU_METRIC).map(k => `<option value="${k}">${esc(WAKTU_METRIC[k].label)}</option>`).join('');
    sel.value = waktuMetric;
    sel.addEventListener('change', (e) => { waktuMetric = e.target.value; renderWaktuWilayahChart(); });
  } else if (sel) {
    sel.value = waktuMetric;
  }
  const chips = document.getElementById('waktuMetricChips');
  if (chips && !chips.dataset.bound) {
    chips.dataset.bound = '1';
    chips.innerHTML = WAKTU_METRIC_CEPAT.map(k =>
      `<button type="button" data-waktu-metric="${k}" class="rounded-full border border-slate-200 bg-white px-3 py-1 text-[10px] font-semibold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50">${esc(WAKTU_METRIC[k].label)}</button>`).join('');
    chips.addEventListener('click', (e) => {
      const b = e.target.closest('[data-waktu-metric]');
      if (!b) return;
      waktuMetric = b.dataset.waktuMetric;
      if (sel) sel.value = waktuMetric;
      renderWaktuWilayahChart();
    });
  }
  if (chips) {
    chips.querySelectorAll('[data-waktu-metric]').forEach(b => {
      const aktif = b.dataset.waktuMetric === waktuMetric;
      b.className = aktif
        ? 'rounded-full border border-slate-900 bg-slate-900 px-3 py-1 text-[10px] font-semibold text-white transition'
        : 'rounded-full border border-slate-200 bg-white px-3 py-1 text-[10px] font-semibold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50';
      b.setAttribute('aria-pressed', aktif ? 'true' : 'false');
    });
  }
  const note = document.getElementById('chartWaktuWilayahNote');
  if (note) {
    const nilaiTertinggi = data[0];
    note.textContent = ((m.tipe === 'rasio' || m.tipe === 'debit')
      ? `Rasio per wilayah (tidak mengikuti mode rata-rata/total). `
      : (waktuMode === 'total' ? `Nilai = total ${modeWaktu().satJam} per wilayah. `
        : `Nilai = rata-rata ${satuan} per wilayah (dibagi data wilayah itu sendiri). `)) +
      (nilaiTertinggi ? `Tertinggi: ${nilaiTertinggi.w.wilayah} — ${tulisMetrikWaktu(m, nilaiTertinggi.v, satuan)}` : '') +
      (data.length > 1 ? ` • Terendah: ${data[data.length - 1].w.wilayah} — ${tulisMetrikWaktu(m, data[data.length - 1].v, satuan)}.` : '.');
  }
}

function renderUtilisasiTab() {
  safeRender('charts-util', () => renderCharts('utilisasi'));
  safeRender('waktuCards', renderWaktuCards);
  safeRender('chartWaktuWilayah', renderWaktuWilayahChart);
  safeRender('chartWaktuEngine', renderWaktuEngineChart);
  safeRender('waktuWilayah', renderWaktuWilayahTable);
}

// Tombol mode waktu (rata-rata/aktivitas, rata-rata/hari, total) pada tab Waktu & Utilisasi
function bindWaktuModeButtons() {
  document.querySelectorAll('[data-waktu]').forEach(btn => {
    const set = () => {
      waktuMode = btn.dataset.waktu;
      document.querySelectorAll('[data-waktu]').forEach(x => {
        const aktif = x.dataset.waktu === waktuMode;
        x.className = aktif
          ? 'rounded-full bg-slate-900 px-3 py-1 text-[10px] font-semibold text-white transition'
          : 'rounded-full px-3 py-1 text-[10px] font-semibold text-slate-600 transition hover:bg-white';
        x.setAttribute('aria-pressed', aktif ? 'true' : 'false');
      });
      safeRender('waktuCards', renderWaktuCards);
      safeRender('chartWaktuWilayah', renderWaktuWilayahChart);
      safeRender('chartWaktuEngine', renderWaktuEngineChart);
      safeRender('waktuWilayah', renderWaktuWilayahTable);
      safeRender('charts-util', () => renderCharts('utilisasi'));
    };
    if (btn.dataset.waktuBound === '1') return;
    btn.dataset.waktuBound = '1';
    btn.addEventListener('click', set);
  });
}

// ===== TAB INDEX SOLAR =====
function renderIndexKPI() {
  const host = $('#indexKpiGrid');
  if (!host) return;
  const iv = getIndexSolarView();
  if (!iv.rows.length) {
    host.innerHTML = '<div class="col-span-12 rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-[12px] text-slate-400">Data "Index Solar" belum tersedia atau tidak ada yang cocok dengan filter.</div>';
    return;
  }
  const r = iv.ringkas;
  const nol = r.nol;
  const selisihTotal = r.selisih + r.selisihAnomali;
  const deviasiPct = r.kalibrasiAvg ? ((r.ltrPerJam - r.kalibrasiAvg) / r.kalibrasiAvg) * 100 : 0;
  const cards = [
    { label:'Engine Dievaluasi', value:`${formatInt(r.aktifDiesel || r.terukur)}`, unit:'engine diesel', sub:`${formatInt(r.hemat)} hemat • ${formatInt(r.boros)} boros (${formatInt(r.speCount || 0)} SPE listrik dianalisa terpisah)`, icon:'cpu', color:'slate' },
    { label:'Pemakaian Solar (Index)', value:formatInt(r.solar), unit:'L', sub:`${formatNumber(r.jam,1)} jam operasi mesin diesel`, icon:'fuel', color:'amber' },
    { label:'Aktual vs Kalibrasi', value:`${formatNumber(r.ltrPerJam,2)}`, unit:'L/jam',
      sub:`kalibrasi rata-rata ${formatNumber(r.kalibrasiAvg,2)} L/jam (${deviasiPct>=0?'+':''}${formatNumber(deviasiPct,1)}%)`, icon:'gauge', color: deviasiPct<=0 ? 'emerald' : 'red' },
    { label:'Hasil Evaluasi', value:`${formatInt(r.hemat)} / ${formatInt(r.boros)}`, unit:'hemat / boros',
      sub:`${formatInt(r.aman || r.hemat)} aman • ${formatInt(r.kalibrasiUlang || r.boros)} kalibrasi ulang (${formatNumber(r.terukur ? r.hemat / r.terukur * 100 : 0, 0)}% hemat)`, icon:'clipboard-check', color:'emerald' },
    { label:'Total Selisih', value:formatInt(r.selisih), unit:'L',
      sub: selisihTotal > r.selisih ? `+${formatInt(selisihTotal - r.selisih)} L dari ${formatInt(r.anomaly)} data anomali` : 'selisih diesel terhadap kalibrasi', icon:'scale', color:'red' },
    { label:'Solar per Hektare', value:`${formatNumber(r.ltrPerHa,1)}`, unit:'L/Ha',
      sub:`operasional mesin diesel ZPAS637 • ${formatInt(r.zpN)} engine • ${formatInt(r.zpSolar)} L ÷ ${formatNumber(r.zpLuas,1)} Ha`, icon:'droplet', color:'sky' }
  ];
  host.innerHTML = cards.map(c => `
    <div class="rounded-[18px] border border-slate-200/70 bg-white p-4 shadow-soft">
      <div class="flex items-start justify-between">
        <span class="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-${c.color}-50 text-${c.color}-600 ring-1 ring-${c.color}-200/50"><i data-lucide="${c.icon}" class="h-4 w-4"></i></span>
      </div>
      <div class="mt-3 text-[11px] font-medium uppercase tracking-wide text-slate-500">${esc(c.label)}</div>
      <div class="mt-1 text-[20px] font-bold leading-tight tracking-tight text-slate-900">${c.value} <span class="text-[11px] font-medium text-slate-400">${c.unit}</span></div>
      <div class="mt-1 text-[11px] text-slate-500">${c.sub}</div>
    </div>`).join('');
  refreshIcons();
}
// Offset kolom beku tabel Index Solar: ukur lebar aktual 4 kolom pertama lalu simpan
// sebagai --fz1..--fz3 pada <table> agar sel sticky menempel berurutan tanpa celah.
let _indexFreezeBound = false;
function syncIndexFreeze() {
  if (!_indexFreezeBound) {
    _indexFreezeBound = true;
    window.addEventListener('resize', debounce(syncIndexFreeze, 200));
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => syncIndexFreeze()).catch(() => {});
  }
  const table = document.getElementById('indexTable');
  if (!table || !table.offsetWidth) return;   // tab tersembunyi -> pertahankan offset lama
  const ths = table.querySelectorAll('thead th');
  if (ths.length < 4) return;
  // Dalam auto-layout, offsetWidth sel = lebar kolomnya; pakai maks header & baris pertama.
  // Abaikan baris colspan (status kosong) agar tidak mengacaukan pengukuran.
  const firstCells = table.querySelectorAll('tbody tr:first-child td');
  const pakaiBody = firstCells.length >= 4;
  const widths = [];
  for (let i = 0; i < 4; i++) {
    const wTh = ths[i] ? ths[i].offsetWidth : 0;
    const wTd = pakaiBody && firstCells[i] ? firstCells[i].offsetWidth : 0;
    widths.push(Math.max(wTh, wTd));
  }
  if (!widths[0]) return;
  let acc = 0;
  for (let i = 0; i < 4; i++) {
    if (i > 0) table.style.setProperty('--fz' + i, acc + 'px');
    acc += widths[i];
  }
}
function renderIndexTable() {
  const tbody = $('#indexTableBody');
  if (!tbody) return;
  const iv = getIndexSolarView();
  const rows = iv.rows;
  const totalPages = Math.max(1, Math.ceil(rows.length / indexPageSize));
  if (indexPage > totalPages) indexPage = totalPages;
  const start = (indexPage - 1) * indexPageSize;
  const pageRows = rows.slice(start, start + indexPageSize);
  const info = $('#indexPageInfo'); if (info) info.textContent = `Page ${indexPage} / ${totalPages}`;
  const cnt = $('#indexCount'); if (cnt) cnt.textContent = formatInt(rows.length);
  const prev = $('#indexPrevPage'); if (prev) prev.disabled = indexPage <= 1;
  const next = $('#indexNextPage'); if (next) next.disabled = indexPage >= totalPages;

  if (!pageRows.length) {
    tbody.innerHTML = '<tr><td colspan="16" class="px-4 py-10 text-center text-slate-400">Tidak ada engine yang cocok</td></tr>';
    syncIndexFreeze();
    return;
  }
  const badge = (r) => {
    if (r.anomali) return '<span class="inline-flex whitespace-nowrap rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-medium text-violet-700 ring-1 ring-violet-200">Anomali</span>';
    if (!r.aktif) return '<span class="inline-flex whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500 ring-1 ring-slate-200">Tidak ada siram</span>';
    if (r.isSpe) return '<span class="inline-flex whitespace-nowrap rounded-full bg-purple-50 px-2 py-0.5 text-[10px] font-semibold text-purple-700 ring-1 ring-purple-200">100% Listrik (SPE)</span>';
    if (r.solar === 0) return '<span class="inline-flex whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 ring-1 ring-slate-200">Solar 0 L</span>';
    return r.justifikasi === 'Boros'
      ? '<span class="inline-flex whitespace-nowrap rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-medium text-red-700 ring-1 ring-red-200">Boros</span>'
      : '<span class="inline-flex whitespace-nowrap rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 ring-1 ring-emerald-200">Hemat</span>';
  };
  const badgeReason = (r) => {
    if (r.isSpe || !r.aktif) return '<span class="text-slate-400 font-normal">-</span>';
    if (/aman/i.test(r.reason)) {
      return '<span class="inline-flex whitespace-nowrap rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200">Aman</span>';
    }
    if (/kalibrasi ulang/i.test(r.reason)) {
      return '<span class="inline-flex whitespace-nowrap rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-rose-200">Kalibrasi Ulang</span>';
    }
    return r.reason ? `<span class="inline-flex whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700">${esc(r.reason)}</span>` : '<span class="text-slate-400 font-normal">-</span>';
  };
  tbody.innerHTML = pageRows.map(r => {
    const devWarna = !r.kalibrasi ? 'text-slate-400' : (r.deviasi > 0 ? 'text-red-600' : 'text-emerald-600');
    const colZp = r.isSpe
      ? (r.zpN ? `<span class="text-purple-700 font-semibold">${formatInt(r.zpN)} act • ${formatInt(r.zpKwh)} kWh (${formatNumber(r.zpKwhPerJam, 2)} kWh/j)</span>` : '-')
      : (r.zpN ? formatInt(r.zpN) + ' act • ' + formatNumber(r.zpLtrPerJam, 1) + ' L/j' : '-');
    const lpjTulis = r.isSpe ? '<span class="text-slate-400 font-normal">-</span>' : formatNumber(r.lpjAktual, 1);
    const kalTulis = (r.isSpe || !r.kalibrasi) ? '<span class="text-slate-400 font-normal">-</span>' : formatNumber(r.kalibrasi, 2);
    const devTulis = (r.isSpe || !r.kalibrasi) ? '<span class="text-slate-400 font-normal">-</span>' : (r.deviasi > 0 ? '+' : '') + formatNumber(r.deviasi, 1);
    const selTulis = (r.isSpe || !r.selisih) ? '<span class="text-slate-400 font-normal">-</span>' : formatNumber(r.selisih, 0);
    const lhaTulis = (r.isSpe || !r.zpLuas) ? '<span class="text-slate-400 font-normal">-</span>' : formatNumber(r.zpLtrPerHa, 1);
    const iriTulis = (r.irigator && r.irigator !== '-')
      ? `<div class="font-medium text-slate-800">${esc(r.irigator)}</div>${r.jenisIrigator && r.jenisIrigator !== '-' ? `<div class="text-[10px] text-slate-400">${esc(r.jenisIrigator)}</div>` : ''}`
      : '<span class="text-slate-400 font-normal">-</span>';
    return `
    <tr class="hover:bg-slate-50/80 transition">
      <td class="px-3 py-2.5 whitespace-nowrap font-mono text-[11px] font-semibold text-slate-900 fz fz0">${esc(r.engine)}</td>
      <td class="px-3 py-2.5 whitespace-nowrap fz fz1"><span class="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium">${esc(r.wilayah)}</span></td>
      <td class="px-3 py-2.5 whitespace-nowrap font-mono text-[11px] text-slate-600 fz fz2">${esc(r.lokasi)}</td>
      <td class="px-3 py-2.5 whitespace-nowrap text-[11px] text-slate-600 fz fz3">${esc(r.jenis)}</td>
      <td class="px-3 py-2.5 whitespace-nowrap text-[11px] text-slate-600">${esc(r.tanggalLabel || '-')}</td>
      <td class="px-3 py-2.5 whitespace-nowrap text-[11px]">${iriTulis}</td>
      <td class="px-3 py-2.5 text-right font-medium">${r.isSpe ? '<span class="text-purple-700 font-semibold">0 L</span>' : formatInt(r.solar)}</td>
      <td class="px-3 py-2.5 text-right">${formatNumber(r.jam, 1)}</td>
      <td class="px-3 py-2.5 text-right font-semibold">${lpjTulis}</td>
      <td class="px-3 py-2.5 text-right text-slate-500">${kalTulis}</td>
      <td class="px-3 py-2.5 text-right ${r.isSpe ? 'text-slate-400' : devWarna}">${devTulis}</td>
      <td class="px-3 py-2.5 text-right font-medium text-slate-700">${selTulis}</td>
      <td class="px-3 py-2.5 text-right font-medium text-emerald-700">${lhaTulis}</td>
      <td class="px-3 py-2.5 whitespace-nowrap text-center">${badge(r)}</td>
      <td class="px-3 py-2.5 whitespace-nowrap text-center">${badgeReason(r)}</td>
      <td class="px-3 py-2.5 text-right text-[11px] text-slate-500">${colZp}</td>
    </tr>`;
  }).join('');
  syncIndexFreeze();
}

function renderSpeIndex(iv) {
  const badgeEl = $('#speIndexBadge');
  const kpiEl = $('#speIndexKpis');
  const tbody = $('#speIndexTableBody');
  if (!kpiEl && !tbody) return;

  const rows = (iv && iv.rows) || [];
  const speRows = rows.filter(r => r.isSpe).sort((a, b) => (b.zpKwh || 0) - (a.zpKwh || 0));

  const totalSpeUnits = speRows.length;
  const speAktif = speRows.filter(r => r.aktif || (r.zpN && r.zpN > 0));
  const totalKwh = speRows.reduce((a, r) => a + (r.zpKwh || 0), 0);
  const totalSpeJam = speRows.reduce((a, r) => a + (r.zpJam || 0), 0);
  const totalSpeLuas = speRows.reduce((a, r) => a + (r.zpLuas || 0), 0);
  const totalSpeAct = speRows.reduce((a, r) => a + (r.zpN || 0), 0);

  const avgKwhPerJam = totalSpeJam ? totalKwh / totalSpeJam : 0;
  const avgKwhPerHa = totalSpeLuas ? totalKwh / totalSpeLuas : 0;

  if (badgeEl) {
    badgeEl.textContent = `${totalSpeUnits} Unit SPE Terdaftar (${speAktif.length} Beroperasi)`;
  }

  if (kpiEl) {
    kpiEl.innerHTML = `
      <div class="rounded-xl border border-purple-100 bg-white p-3.5 shadow-sm">
        <div class="text-[10px] font-semibold uppercase tracking-wider text-purple-700">Total Konsumsi Listrik</div>
        <div class="mt-1 text-[18px] font-bold text-slate-900">${formatInt(totalKwh)} <span class="text-[11px] font-medium text-purple-600">kWh</span></div>
        <div class="mt-1 text-[10px] text-slate-500">dari ${formatInt(totalSpeAct)} aktivitas ZPAS637</div>
      </div>
      <div class="rounded-xl border border-purple-100 bg-white p-3.5 shadow-sm">
        <div class="text-[10px] font-semibold uppercase tracking-wider text-purple-700">Rata-rata kWh / Jam</div>
        <div class="mt-1 text-[18px] font-bold text-slate-900">${formatNumber(avgKwhPerJam, 2)} <span class="text-[11px] font-medium text-purple-600">kWh/jam</span></div>
        <div class="mt-1 text-[10px] text-slate-500">total ${formatNumber(totalSpeJam, 1)} jam kerja pompa</div>
      </div>
      <div class="rounded-xl border border-purple-100 bg-white p-3.5 shadow-sm">
        <div class="text-[10px] font-semibold uppercase tracking-wider text-purple-700">Intensitas Listrik / Ha</div>
        <div class="mt-1 text-[18px] font-bold text-slate-900">${formatNumber(avgKwhPerHa, 2)} <span class="text-[11px] font-medium text-purple-600">kWh/Ha</span></div>
        <div class="mt-1 text-[10px] text-slate-500">total ${formatNumber(totalSpeLuas, 1)} Ha tersiram</div>
      </div>
      <div class="rounded-xl border border-purple-100 bg-white p-3.5 shadow-sm">
        <div class="text-[10px] font-semibold uppercase tracking-wider text-purple-700">Status Bahan Bakar</div>
        <div class="mt-1 text-[18px] font-bold text-emerald-700">0 L <span class="text-[11px] font-medium text-slate-500">(100% Listrik)</span></div>
        <div class="mt-1 text-[10px] text-slate-500">Submersible Pump Electric</div>
      </div>
    `;
  }

  if (tbody) {
    if (!speRows.length) {
      tbody.innerHTML = '<tr><td colspan="11" class="px-4 py-6 text-center text-slate-400">Tidak ada engine SPE yang sesuai dengan filter</td></tr>';
      return;
    }
    tbody.innerHTML = speRows.map(r => {
      let statusCatatan = '';
      if (!r.aktif && (!r.zpN || r.zpN === 0)) {
        statusCatatan = '<span class="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500">Standby / Tidak ada siram</span>';
      } else if (r.zpKwh > 0) {
        statusCatatan = `<span class="inline-flex rounded-full bg-purple-50 px-2 py-0.5 text-[10px] font-semibold text-purple-700 ring-1 ring-purple-200">Terukur (${formatNumber(r.zpKwhPerJam, 2)} kWh/j)</span>`;
      } else {
        statusCatatan = '<span class="inline-flex rounded-full bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-600">Mulai Dicatat Okt 2026</span>';
      }

      return `
        <tr class="hover:bg-purple-50/40 transition">
          <td class="px-3 py-2.5 whitespace-nowrap font-mono font-semibold text-slate-900">${esc(r.engine)}</td>
          <td class="px-3 py-2.5 whitespace-nowrap"><span class="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700">${esc(r.wilayah)}</span></td>
          <td class="px-3 py-2.5 whitespace-nowrap font-mono text-slate-600">${esc(r.lokasi || '-')}</td>
          <td class="px-3 py-2.5 whitespace-nowrap text-center"><span class="rounded-full bg-purple-50 px-2 py-0.5 text-[10px] font-medium text-purple-700">${r.solar === 0 ? 'Solar 0 L (SPE)' : formatInt(r.solar) + ' L'}</span></td>
          <td class="px-3 py-2.5 whitespace-nowrap text-right font-medium">${formatInt(r.zpN || 0)} act</td>
          <td class="px-3 py-2.5 whitespace-nowrap text-right text-slate-700">${formatNumber(r.zpJam || 0, 1)}</td>
          <td class="px-3 py-2.5 whitespace-nowrap text-right text-slate-700">${formatNumber(r.zpLuas || 0, 2)}</td>
          <td class="px-3 py-2.5 whitespace-nowrap text-right font-bold text-purple-700">${formatInt(r.zpKwh || 0)}</td>
          <td class="px-3 py-2.5 whitespace-nowrap text-right font-semibold ${r.zpKwhPerJam > 1.0 ? 'text-amber-700' : 'text-slate-800'}">${r.zpKwhPerJam ? formatNumber(r.zpKwhPerJam, 2) : '-'}</td>
          <td class="px-3 py-2.5 whitespace-nowrap text-right text-slate-700">${r.zpKwhPerHa ? formatNumber(r.zpKwhPerHa, 2) : '-'}</td>
          <td class="px-3 py-2.5 whitespace-nowrap text-center">${statusCatatan}</td>
        </tr>
      `;
    }).join('');
  }
}

function renderIndexSolar() {
  safeRender('indexKpi', renderIndexKPI);
  safeRender('charts-index', () => renderCharts('indexsolar'));
  safeRender('chartIndexEngine', renderIndexEngineChart);
  safeRender('indexTable', renderIndexTable);
  safeRender('speIndex', () => renderSpeIndex(getIndexSolarView()));
}

// Render isi satu tab saja (dipakai oleh updateAll & activateTab)
function renderTab(tab) {
  if (!rawData.length) return;
  if (tab === 'overview') {
    safeRender('kpi', renderKPIs);
    safeRender('overviewWilayah', renderOverviewWilayah);
    safeRender('overviewWaktu', renderOverviewWaktuResume);
    safeRender('charts-ovw', () => renderCharts('overview'));
  }
  else if (tab === 'wilayah') { safeRender('charts-wil', () => renderCharts('wilayah')); safeRender('wilayahDetail', renderWilayahDetail); }
  else if (tab === 'biaya') { safeRender('biaya', renderBiaya); }
  else if (tab === 'utilisasi') { renderUtilisasiTab(); }
  else if (tab === 'indexsolar') { renderIndexSolar(); }
  else if (tab === 'data') { safeRender('table', renderTable); }
  dirtyTabs.delete(tab);
}

// ===== DASHBOARD NAVIGATION =====
function closeNavSheet(restoreFocus = true) {
  const sheet = document.getElementById('navSheet');
  if (!sheet || sheet.hidden) return;
  sheet.hidden = true;
  const scrim = document.getElementById('navScrim'); if (scrim) scrim.hidden = true;
  document.body.classList.remove('nav-open');
  const more = document.getElementById('navMore');
  if (more) { more.setAttribute('aria-expanded', 'false'); if (restoreFocus) more.focus({ preventScroll: true }); }
}
function openNavSheet() {
  const sheet = document.getElementById('navSheet');
  if (!sheet) return;
  closeFilters(false);
  sheet.hidden = false;
  const scrim = document.getElementById('navScrim'); if (scrim) scrim.hidden = false;
  document.body.classList.add('nav-open');
  const more = document.getElementById('navMore'); if (more) more.setAttribute('aria-expanded', 'true');
  const close = document.getElementById('navSheetClose'); if (close) close.focus({ preventScroll: true });
}

function activateTab(tab, skipScroll, push) {
  if (TAB_IDS.indexOf(tab) === -1) tab = 'overview';
  $$('.tab-panel').forEach(p=>{ p.classList.toggle('hidden', p.id !== 'tab-'+tab); });
  $$('.tab-btn').forEach(b=>{
    const on = b.dataset.tab === tab;
    b.className = 'tab-btn inline-flex flex-shrink-0 items-center gap-2 rounded-full px-4 py-2 text-[12px] font-medium transition ' +
      (on ? 'bg-slate-900 text-white shadow-soft' : 'text-slate-600 hover:bg-slate-100');
    b.setAttribute('aria-selected', on ? 'true' : 'false');
    b.setAttribute('tabindex', on ? '0' : '-1');
    if (on && b.scrollIntoView) {
      try { b.scrollIntoView({ block:'nearest', inline:'center', behavior:'smooth' }); } catch(e) {}
    }
  });
  $$('[data-nav-tab]').forEach(b => {
    if (b.dataset.navTab === tab) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  const more = document.getElementById('navMore');
  if (more) more.classList.toggle('is-active', tab === 'utilisasi' || tab === 'indexsolar');
  currentTab = tab;
  try { localStorage.setItem('pg2-tab', tab); } catch(e) {}
  // v1.23.31 — klik tab kini menghasilkan entri riwayat (pushState), sehingga
  // tombol Back browser kembali ke tab SEBELUMNYA, bukan keluar dari aplikasi.
  // Inisialisasi & hashchange tetap replaceState supaya tidak ada entri ganda.
  try {
    const mauHash = '#' + tab;
    if (push && mauHash !== location.hash && history.pushState) history.pushState(null, '', mauHash);
    else if (history.replaceState) history.replaceState(null, '', mauHash);
  } catch(e) {}

  if (!rawData.length) return;
  const raf = (window.requestAnimationFrame || function(cb){ setTimeout(cb,16); });
  raf(()=>{
    renderTab(tab);
    // resize hanya chart milik tab aktif (chart di panel tersembunyi berukuran 0)
    const panel = document.getElementById('tab-' + tab);
    if (panel) panel.querySelectorAll('canvas').forEach(cv => { const ch = charts[cv.id]; if (ch) { try { ch.resize(); } catch(e) {} } });
    refreshIcons();
    if (!skipScroll) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
}

function initTabNav() {
  const btns = Array.from($$('.tab-btn'));
  btns.forEach(b=>{
    if (b.dataset.bound) return;
    b.dataset.bound = '1';
    b.addEventListener('click', ()=> activateTab(b.dataset.tab, false, true));
    // Navigasi keyboard: panah kiri/kanan, Home/End (standar tab ARIA)
    b.addEventListener('keydown', (e)=>{
      const i = btns.indexOf(b);
      let next = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = btns[(i + 1) % btns.length];
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = btns[(i - 1 + btns.length) % btns.length];
      else if (e.key === 'Home') next = btns[0];
      else if (e.key === 'End') next = btns[btns.length - 1];
      if (next) { e.preventDefault(); activateTab(next.dataset.tab, true, true); next.focus(); }
    });
  });
  $$('[data-nav-tab]').forEach(b => b.addEventListener('click', () => {
    const tab = b.dataset.navTab;
    const fromSheet = !!b.closest('#navSheet');
    closeNavSheet(false);
    activateTab(tab, false, true);
    if (fromSheet) {
      const dock = document.querySelector('.mobile-bottom-nav [data-nav-tab="' + tab + '"]') || document.getElementById('navMore');
      if (dock) dock.focus({ preventScroll: true });
    }
  }));
  const more = document.getElementById('navMore');
  if (more) more.addEventListener('click', openNavSheet);
  const close = document.getElementById('navSheetClose');
  if (close) close.addEventListener('click', () => closeNavSheet());
  const scrim = document.getElementById('navScrim');
  if (scrim) scrim.addEventListener('click', () => closeNavSheet());
  document.addEventListener('keydown', e => {
    const sheet = document.getElementById('navSheet');
    if (!sheet || sheet.hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); closeNavSheet(); }
    if (e.key === 'Tab') {
      const controls = Array.from(sheet.querySelectorAll('button'));
      const first = controls[0], last = controls[controls.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  window.addEventListener('resize', debounce(() => { if (!filtersAreMobile()) closeNavSheet(false); }, 200));
  let saved = '';
  try { saved = (location.hash||'').replace('#','') || localStorage.getItem('pg2-tab') || ''; } catch(e) { saved = ''; }
  const awalTab = TAB_IDS.indexOf(saved) !== -1 ? saved : 'overview';
  activateTab(awalTab, true);

  // v1.23.31 — deep link hidup: dulu hash HANYA dibaca sekali saat init, sehingga
  // menempel/mengubah URL (#utilisasi, #biaya, ...) pada tab yang sudah terbuka
  // tidak berpindah apa pun, dan hash asing dibiarkan menggantung di address bar.
  // Sekarang hashchange menyalakan tab terkait; hash tak dikenal dinormalkan ke
  // tab aktif supaya URL selalu mencerminkan apa yang terlihat.
  const sinkronHash = ()=>{
    const nama = String(location.hash||'').replace(/^#/,'').replace(/^tab-/,'');
    if (TAB_IDS.indexOf(nama) === -1) {
      try { if (history.replaceState) history.replaceState(null, '', '#'+currentTab); } catch(e) {}
      return;
    }
    if (nama === currentTab) return;
    activateTab(nama);
    showToast('Pindah ke tab ' + nama, 'info');
  };
  window.addEventListener('hashchange', sinkronHash);
  // pushState tidak memicu hashchange, sedangkan Back/Forward memicu popstate
  // (dan hashchange bila fragmennya berbeda) — dua-duanya aman karena idempoten.
  window.addEventListener('popstate', sinkronHash);
}

// ---------------------------------------------------------------- plugin label bar
// Menuliskan nilai langsung di atas batang (bar vertikal) atau di ujung batang
// (bar horizontal / indexAxis 'y') supaya angka bisa dibaca tanpa tooltip.
//
// PENTING: konfigurasi hanya boleh berisi nilai primitif (string/angka/boolean).
// Chart.js me-resolve nilai fungsi di dalam options.plugins.* sebagai "scriptable
// option" dan memanggilnya dengan objek konteks internal (bukan angka), sehingga
// formatter berbentuk fungsi akan error. Karena itu format dipilih lewat kode teks
// ('ha', 'l', 'rp', ...) yang dipetakan di BAR_LABEL_FMT.
const BAR_LABEL_FMT = {
  ha:   v => formatNumber(v, 2) + ' Ha',
  l:    v => formatInt(v) + ' L',
  rp:   v => formatRupiah(v),
  pct:  v => formatNumber(v, 1) + '%',
  num1: v => formatNumber(v, 1),
  num2: v => formatNumber(v, 2),
  num3: v => formatNumber(v, 3),
  int:  v => formatInt(v),
  'ha0': v => formatInt(v) + ' Ha',
  'ha1': v => formatNumber(v, 1) + ' Ha',
  'Lint': v => formatInt(Math.round(v)) + ' L',
  'rpshort': v => formatRupiahShort(v),
  'signed2': v => (v > 0 ? '+' : '') + formatNumber(v, 2),
  'pct1': v => formatNumber(v, 1) + '%',   // v1.16.0: dulu hilang -> label % tampil tanpa satuan
  'kwh': v => formatInt(Math.round(v)) + ' kWh',
  'kwh1': v => formatNumber(v, 1) + ' kWh',
  // v1.23.26: bedakan satuan — Ltr/jam = solar (liter), m³/jam = debit air
  'lj':   v => formatNumber(v, 2) + ' Ltr/jam',
  'm3j':  v => formatNumber(v, 2) + ' m³/jam',
  'm3ha': v => formatNumber(v, 1) + ' m³/Ha'
};

let barLabelsRegistered = false;
const BAR_LABELS = {
  id: 'barLabels',
  afterDatasetsDraw(chart) {
    const cfg = chart.$barLabels;                 // objek asli (bukan proxy Chart.js)
    // $labelInfo selalu di-reset supaya informasi dari render sebelumnya tidak tertinggal
    chart.$labelInfo = { tertulis: 0, kandidat: 0, batang: chart.data.datasets.reduce((a, d) => a + (d.data ? d.data.length : 0), 0) };
    if (!cfg || cfg.display === false) return;
    const ctx = chart.ctx;
    const area = chart.chartArea;
    if (!area) return;
    const horizontal = chart.options.indexAxis === 'y';
    ctx.save();
    ctx.font = cfg.font || '600 10px Inter, system-ui, -apple-system, sans-serif';
    ctx.lineWidth = 3;
    ctx.strokeStyle = cfg.halo || 'rgba(255,255,255,0.9)';
    ctx.lineJoin = 'round';
    const kotakTerpakai = [];                       // label yang sudah tertulis, agar tidak bertumpuk
    let jumlahKandidat = 0, jumlahTertulis = 0;     // untuk diagnosa/skrip uji
    const tumpangTindih = (r) => kotakTerpakai.some(k => !(r.x1 < k.x0 || r.x0 > k.x1 || r.y1 < k.y0 || r.y0 > k.y1));

    // Rintangan: titik & ruas garis dari dataset garis/scatter. Label dihindarkan dari garis tren
    // agar angkanya tidak tertimpa (mis. garis "Avg Ltr/Jam" pada chart Solar).
    const rintangan = [];
    chart.data.datasets.forEach((ds, di) => {
      const tipe = ds.type || chart.config.type;
      if (tipe === 'bar' || tipe === 'doughnut' || tipe === 'pie') return;
      const m = chart.getDatasetMeta(di);
      if (!m || m.hidden) return;
      const titik = m.data.filter(el => el && isFinite(el.x) && isFinite(el.y)).map(el => ({ x: el.x, y: el.y }));
      titik.forEach(t => rintangan.push({ x0: t.x - 6, x1: t.x + 6, y0: t.y - 6, y1: t.y + 6 }));
      for (let i = 1; i < titik.length; i++) {
        const a = titik[i - 1], b = titik[i];
        [0.25, 0.5, 0.75].forEach(t => {
          const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
          rintangan.push({ x0: x - 5, x1: x + 5, y0: y - 5, y1: y + 5 });
        });
      }
    });
    const kenaRintangan = (r) => rintangan.some(k => !(r.x1 < k.x0 || r.x0 > k.x1 || r.y1 < k.y0 || r.y0 > k.y1));

    chart.data.datasets.forEach((ds, di) => {
      if (ds.barLabels === false) return;
      const tipe = ds.type || chart.config.type;
      if (tipe !== 'bar') return;                   // lewati garis/scatter/bubble/doughnut
      // terlalu banyak batang (mis. tampilan Harian) -> angka tidak akan terbaca, lebih baik tidak ditulis
      if (cfg.maxBars && ds.data.length > cfg.maxBars) return;
      const meta = chart.getDatasetMeta(di);
      if (!meta || meta.hidden) return;
      const kunci = (cfg.fmtBySeries && ds.yAxisID && cfg.fmtBySeries[ds.yAxisID]) || cfg.fmt || 'num1';
      const format = BAR_LABEL_FMT[kunci] || BAR_LABEL_FMT.num1;
      const warna = (cfg.colorBySeries && ds.yAxisID && cfg.colorBySeries[ds.yAxisID]) || cfg.color || '#334155';
      const posisi = (cfg.posBySeries && ds.yAxisID && cfg.posBySeries[ds.yAxisID]) || 'outside';
      const rotate = !!(cfg.rotateBySeries ? (ds.yAxisID && cfg.rotateBySeries[ds.yAxisID]) : cfg.rotate);
      const warnaIsi = (cfg.insideColorBySeries && ds.yAxisID && cfg.insideColorBySeries[ds.yAxisID]) || cfg.insideColor || '#ffffff';
      const fontDasar = cfg.font || '600 10px Inter, system-ui, -apple-system, sans-serif';
      // ukuran huruf alternatif (mengecil) untuk label yang harus masuk ke dalam batang
      const fontKecil = [fontDasar, fontDasar.replace(/\b(\d+)px\b/, (m, n) => Math.max(8, n - 1) + 'px'), fontDasar.replace(/\b(\d+)px\b/, (m, n) => Math.max(8, n - 2) + 'px')]
        .filter((f, i, a) => a.indexOf(f) === i);

      // kandidat label: hanya nilai angka yang valid
      const kandidat = [];
      meta.data.forEach((el, i) => {
        const v = ds.data[i];
        if (typeof v !== 'number' || !isFinite(v)) return;
        if (cfg.skipZero && v === 0) return;
        const teks = format(v);
        if (teks) kandidat.push({ el, i, v, teks });
      });

      // Batang rapat (mis. granularitas harian): tulis angka sebisanya saja, tapi
      // diprioritaskan untuk nilai terbesar supaya yang tampil tetap yang penting.
      // jarak minimum antar batang (dipakai untuk ukuran huruf label yang ditulis di dalam batang)
      let jarakMin = Infinity;
      for (let i = 1; i < meta.data.length; i++) {
        const a = meta.data[i - 1], b = meta.data[i];
        if (!a || !b) continue;
        const d = horizontal ? Math.abs(b.y - a.y) : Math.abs(b.x - a.x);
        if (d > 1) jarakMin = Math.min(jarakMin, d);
      }
      if (!isFinite(jarakMin)) jarakMin = 999;

      // batang terpanjang/tertinggi paling sulit mendapat ruang di luar batang -> didahulukan
      kandidat.sort((x, y) => Math.abs(y.v) - Math.abs(x.v));
      if (cfg.maxLabels && kandidat.length > cfg.maxLabels) kandidat.length = cfg.maxLabels;

      kandidat.forEach(({ el, v, teks }) => {
        const lebar = ctx.measureText(teks).width;
        const tinggi = 11;
        const opsi = [];                 // beberapa alternatif posisi; dipakai yang pertama tidak bertabrakan

        if (horizontal) {
          const cx = el.base !== undefined ? el.base + (el.x - el.base) / 2 : el.x;
          const muatDiLuar = v >= 0 && el.x + 6 + lebar <= area.right - 2;
          if (posisi === 'inside' || (v >= 0 && !muatDiLuar)) {
            // coba ukuran huruf penuh dulu, lalu mengecil supaya muat di dalam batang
            fontKecil.forEach(f => {
              ctx.font = f;
              const lw = ctx.measureText(teks).width;
              ctx.font = fontDasar;
              opsi.push({
                rect: { x0: cx - lw / 2 - 1, x1: cx + lw / 2 + 1, y0: el.y - tinggi, y1: el.y + tinggi },
                gambar: () => { ctx.save(); ctx.font = f; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = warnaIsi; ctx.fillText(teks, cx, el.y); ctx.restore(); }
              });
            });
          } else if (v < 0) {
            const x = el.x - 6;
            opsi.push({
              rect: { x0: x - lebar - 2, x1: x + 2, y0: el.y - tinggi, y1: el.y + tinggi },
              gambar: () => { ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillStyle = warna; ctx.strokeText(teks, x, el.y); ctx.fillText(teks, x, el.y); }
            });
          } else {
            const tinggiBatang = el.height || 12;
            [0, -(tinggiBatang / 2 + 3), (tinggiBatang / 2 + 3)].forEach(dy => {
              const x = el.x + 6, y = el.y + dy;
              opsi.push({
                rect: { x0: x - 2, x1: x + lebar + 2, y0: y - tinggi, y1: y + tinggi },
                gambar: () => { ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = warna; ctx.strokeText(teks, x, y); ctx.fillText(teks, x, y); }
              });
            });
          }
        } else {
          const x = Math.max(area.left + 2, Math.min(el.x, area.right - 2));
          if (rotate) {
            // label diputar 90°; ukuran huruf dipilih agar tetap muat di lebar batang
            const lebarBatang = el.width || 12;
            let fPutar = fontKecil[fontKecil.length - 1];
            for (const f of fontKecil) {
              ctx.font = f;
              const th = ctx.measureText('0').width;   // tinggi huruf saat diputar
              if (th <= lebarBatang - 2) { fPutar = f; break; }
            }
            ctx.font = fPutar;
            const lebarTeks = ctx.measureText(teks).width;
            ctx.font = fontDasar;
            const dasar = el.y - 4;
            const mode = [];
            if (dasar - lebarTeks >= area.top + 2) mode.push({ y: dasar, tandai: 'luar' });      // di atas batang
            if (el.base !== undefined && el.base - el.y > lebarTeks + 16) mode.push({ y: el.y + 6, tandai: 'dalam' });  // di dalam batang
            mode.forEach(m => {
              const yTeks = m.tandai === 'luar' ? m.y : m.y + lebarTeks;   // gambar dari bawah ke atas
              opsi.push({
                rect: { x0: x - 6, x1: x + 6, y0: yTeks - lebarTeks - 2, y1: (m.tandai === 'luar' ? m.y : m.y + lebarTeks) + 2 },
                gambar: () => {
                  ctx.save(); ctx.translate(x, yTeks); ctx.rotate(-Math.PI / 2);
                  ctx.font = fPutar; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
                  ctx.fillStyle = m.tandai === 'luar' ? warna : warnaIsi;
                  if (m.tandai === 'luar') ctx.strokeText(teks, 0, 0);
                  ctx.fillText(teks, 0, 0); ctx.restore();
                }
              });
            });
          } else if (posisi === 'inside') {
            const tengahY = el.base !== undefined ? el.y + (el.base - el.y) / 2 : el.y + 10;
            opsi.push({
              rect: { x0: x - lebar / 2 - 2, x1: x + lebar / 2 + 2, y0: tengahY - tinggi, y1: tengahY + tinggi },
              gambar: () => { ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = warnaIsi; ctx.fillText(teks, x, tengahY); }
            });
          } else if (v < 0) {
            [el.y + 5, el.y + 17].forEach(y => {
              opsi.push({
                rect: { x0: x - lebar / 2 - 2, x1: x + lebar / 2 + 2, y0: y - 2, y1: y + tinggi + 2 },
                gambar: () => { ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = warna; ctx.strokeText(teks, x, y); ctx.fillText(teks, x, y); }
              });
            });
          } else {
            // di atas batang; kalau bertabrakan dicoba naik lebih tinggi, terakhir ke dalam batang
            const dasar = el.y - 5;
            [0, 12, 24].forEach(naik => {
              const y = dasar - naik;
              if (y - tinggi < area.top + 2) return;      // bisa dicoba berikutnya
              opsi.push({
                rect: { x0: x - lebar / 2 - 2, x1: x + lebar / 2 + 2, y0: y - tinggi - 2, y1: y + 2 },
                gambar: () => { ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillStyle = warna; ctx.strokeText(teks, x, y); ctx.fillText(teks, x, y); }
              });
            });
            if (el.base !== undefined && el.base - el.y > tinggi + 20) {   // batang tinggi -> boleh di dalam
              const y = el.y + 14;                                        // agak ke bawah agar tidak menyentuh ujung batang
              // pilih satu ukuran huruf terbesar yang masih muat pada jarak antar batang
              let fTerpilih = fontKecil[fontKecil.length - 1];
              for (const f of fontKecil) {
                ctx.font = f;
                const lw0 = ctx.measureText(teks).width;
                if (lw0 <= jarakMin - 2 || f === fontKecil[fontKecil.length - 1]) { fTerpilih = f; break; }
              }
              ctx.font = fTerpilih;
              const lw = ctx.measureText(teks).width;
              ctx.font = fontDasar;
              const lebarBatang = el.width || 20;
              if (lw <= lebarBatang - 3) {
                // muat mendatar di dalam batang
                opsi.push({
                  rect: { x0: x - lw / 2 - 1, x1: x + lw / 2 + 1, y0: y - 2, y1: y + tinggi + 2 },
                  gambar: () => { ctx.save(); ctx.font = fTerpilih; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = warnaIsi; ctx.fillText(teks, x, y); ctx.restore(); }
                });
              }
              // batang sempit -> tulis angka diputar 90° di dalam batang (tetap terbaca, tidak terpotong)
              const yPutar = el.y + 14 + lw;
              if (el.base !== undefined && el.base - el.y > lw + 26) {
                opsi.push({
                  rect: { x0: x - 7, x1: x + 7, y0: el.y + 12, y1: yPutar + 2 },
                  gambar: () => {
                    ctx.save(); ctx.translate(x, yPutar); ctx.rotate(-Math.PI / 2);
                    ctx.font = fTerpilih; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
                    ctx.fillStyle = warnaIsi;
                    ctx.fillText(teks, 0, 0); ctx.restore();
                  }
                });
              }
            }
          }
        }

        if (!opsi.length) return;
        jumlahKandidat++;
        for (const o of opsi) {
          if (tumpangTindih(o.rect) || kenaRintangan(o.rect)) continue;
          o.gambar();
          kotakTerpakai.push(o.rect);
          jumlahTertulis++;
          return;
        }
      });
    });
    chart.$labelInfo = { tertulis: jumlahTertulis, kandidat: jumlahKandidat, batang: chart.$labelInfo.batang };
    // v1.23.27: bagikan kotak label batang ke plugin garis rata-rata (hindari tumpang tindih).
    if (!chart.$barLabelBoxes) chart.$barLabelBoxes = [];
    chart.$barLabelBoxes = kotakTerpakai.slice();
    ctx.restore();
  }
};

// ===== v1.23.27: GARIS RATA-RATA OTOMATIS pada SETIAP grafik batang =====
// Berlaku untuk semua tab: chart batang tunggal, batang bertumpuk (stack), maupun
// batang yang digabung dengan garis. Nilai rata-rata dihitung dari batang yang SEDANG
// TAMPIL, sehingga otomatis mengikuti filter/kategori aktif di tiap tab.
//  - Batang bertumpuk: yang dirata-rata adalah tinggi total tumpukan (bukan tiap komponen).
//  - Dua sumbu nilai: satu garis per sumbu, memakai skala sumbu masing-masing.
//  - Chart bisa mematikan lewat options.plugins.avgLine = { display:false }.
const AVG_LINE_DEFAULT_COLOR = 'rgba(15,23,42,0.55)';

// Kumpulkan kelompok batang -> nilai rata-ratanya (satu entri per sumbu/tumpukan).
function kumpulkanGarisRata(chart) {
  const horizontal = chart.options.indexAxis === 'y';
  const dasar = chart.config.type;
  const grup = new Map();
  chart.data.datasets.forEach((ds, i) => {
    const tipe = ds.type || dasar;
    if (tipe !== 'bar') return;                 // garis/scatter/doughnut tidak dihitung
    if (ds.avgLine === false) return;           // bisa dimatikan per dataset
    if (chart.isDatasetVisible && !chart.isDatasetVisible(i)) return;
    const meta = chart.getDatasetMeta(i);
    if (!meta || meta.hidden) return;
    const axisId = horizontal ? (ds.xAxisID || 'x') : (ds.yAxisID || 'y');
    const kunci = axisId + '|' + (ds.stack || '');
    let g = grup.get(kunci);
    if (!g) { g = { axisId, nama: ds.label || '', jumlahSeri: 0, total: [] }; grup.set(kunci, g); }
    g.jumlahSeri++;
    const data = ds.data || [];
    for (let j = 0; j < data.length; j++) {
      const v = data[j];
      if (typeof v !== 'number' || !isFinite(v)) continue;
      g.total[j] = (g.total[j] || 0) + v;
    }
  });
  const hasil = [];
  grup.forEach(g => {
    const nilai = g.total.filter(v => typeof v === 'number' && isFinite(v));
    if (!nilai.length) return;
    const rata = nilai.reduce((a, b) => a + b, 0) / nilai.length;
    if (!isFinite(rata)) return;
    // Nama kelompok: kalau bertumpuk (lebih dari satu seri) sebut "Total"
    // Buang awalan "Avg " pada nama seri agar label tidak menjadi "Avg Avg Solar L".
    const namaBersih = String(g.nama || '').replace(/^Avg\s+/i, '').trim();
    hasil.push({ axisId: g.axisId, rata, jumlahSeri: g.jumlahSeri, nama: g.jumlahSeri > 1 ? 'Total' : namaBersih });
  });
  return hasil;
}

// Format angka garis rata-rata: ikuti format label batang chart tsb, kalau tidak ada pakai ringkas.
function formatGarisRata(chart, axisId, cfg, v) {
  if (cfg && typeof cfg.fmt === 'function') return cfg.fmt(v);
  if (cfg && typeof cfg.fmt === 'string' && BAR_LABEL_FMT[cfg.fmt]) return BAR_LABEL_FMT[cfg.fmt](v);
  const bl = chart.options.plugins && chart.options.plugins.barLabels;
  if (bl) {
    const kunci = (bl.fmtBySeries && bl.fmtBySeries[axisId]) || (typeof bl.fmt === 'string' ? bl.fmt : null);
    if (kunci && BAR_LABEL_FMT[kunci]) return BAR_LABEL_FMT[kunci](v);
  }
  const a = Math.abs(v);
  return a >= 100 ? formatInt(Math.round(v)) : (a >= 10 ? formatNumber(v, 1) : formatNumber(v, 2));
}

// Kotak yang sudah dipakai label batang pada render terakhir (dipakai agar label rata-rata
// tidak menimpa angka batang). Diisi oleh plugin BAR_LABELS.
function kenaLabelBatang(chart, x, y, w, h) {
  const kotak = (chart && chart.$barLabelBoxes) || [];
  return kotak.some(k => !(x + w < k.x0 || x > k.x1 || y + h < k.y0 || y > k.y1));
}

const BAR_AVG_LINE = {
  id: 'barAvgLine',
  afterDatasetsDraw(chart) {
    const cfg = chart.$avgLine;
    chart.$avgInfo = [];
    if (cfg && cfg.display === false) return;
    const area = chart.chartArea;
    if (!area) return;
    const daftar = kumpulkanGarisRata(chart);
    if (!daftar.length) return;
    const horizontal = chart.options.indexAxis === 'y';
    const ctx = chart.ctx;
    let tertulis = 0;
    ctx.save();
    daftar.forEach((d, idx) => {
      const skala = chart.scales[d.axisId];
      if (!skala) return;
      const px = skala.getPixelForValue(d.rata);
      if (!isFinite(px)) return;
      const warna = (cfg && cfg.color) || AVG_LINE_DEFAULT_COLOR;

      // --- garis putus-putus (dipotong di sekitar label batang agar angka tetap terbaca) ---
      const kotakLabel = (chart.$barLabelBoxes || []);
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = warna;
      const pad = 3;
      if (horizontal) {
        // garis vertikal: jalan dari atas ke bawah, lewati area label batang
        let mulai = area.top;
        const halangan = kotakLabel
          .filter(k => px >= k.x0 - pad && px <= k.x1 + pad && k.y1 > area.top && k.y0 < area.bottom)
          .map(k => ({ a: Math.max(area.top, k.y0 - pad), b: Math.min(area.bottom, k.y1 + pad) }))
          .sort((m, n) => m.a - n.a);
        halangan.forEach(h => {
          if (h.a > mulai) { ctx.beginPath(); ctx.moveTo(px, mulai); ctx.lineTo(px, h.a); ctx.stroke(); }
          mulai = Math.max(mulai, h.b);
        });
        if (mulai < area.bottom) { ctx.beginPath(); ctx.moveTo(px, mulai); ctx.lineTo(px, area.bottom); ctx.stroke(); }
      } else {
        // garis horizontal: jalan dari kiri ke kanan, lewati area label batang
        let mulai = area.left;
        const halangan = kotakLabel
          .filter(k => px >= k.y0 - pad && px <= k.y1 + pad && k.x1 > area.left && k.x0 < area.right)
          .map(k => ({ a: Math.max(area.left, k.x0 - pad), b: Math.min(area.right, k.x1 + pad) }))
          .sort((m, n) => m.a - n.a);
        halangan.forEach(h => {
          if (h.a > mulai) { ctx.beginPath(); ctx.moveTo(mulai, px); ctx.lineTo(h.a, px); ctx.stroke(); }
          mulai = Math.max(mulai, h.b);
        });
        if (mulai < area.right) { ctx.beginPath(); ctx.moveTo(mulai, px); ctx.lineTo(area.right, px); ctx.stroke(); }
      }
      ctx.restore();

      // --- teks "Avg <nilai>" dengan latar putih agar terbaca di atas batang ---
      const namaSeri = (daftar.length > 1 && d.nama) ? d.nama + ' ' : '';
      const teks = 'Avg ' + namaSeri + formatGarisRata(chart, d.axisId, cfg, d.rata);
      ctx.font = '700 9px Inter, system-ui, -apple-system, sans-serif';
      const tw = ctx.measureText(teks).width, th = 11;
      let bx, by, tx, ty;
      // Label diletakkan di ujung garis, tetapi digeser bila berbenturan dengan label batang
      // atau dengan label rata-rata sumbu lain, supaya angka tetap terbaca.
      if (horizontal) {
        // garis vertikal: taruh di bagian bawah; kalau ada label batang di situ, geser ke atas
        const kandidat = [area.bottom - 8, area.top + 12, area.bottom - 8 - (th + 6) * (idx + 1)];
        ty = kandidat[0];
        for (const k of kandidat) {
          bx = px + 5; by = k - th / 2 - 1;
          if (bx + tw + 6 > area.right) bx = px - 5 - tw - 6;   // jangan lewat tepi kanan
          if (!kenaLabelBatang(chart, bx, by, tw + 6, th + 2)) { ty = k; break; }
          ty = k;
        }
        // perhitungan ulang kotak akhir
        tx = px + 5;
        if (tx + tw + 4 > area.right) tx = px - 5 - tw;
        bx = tx - 3; by = ty - th / 2 - 1;
      } else {
        tx = area.right - 4;
        ty = px - 8 - idx * (th + 2);
        if (ty - th / 2 < area.top) ty = px + 8 + idx * (th + 2);
        bx = tx - tw - 3; by = ty - th / 2 - 1;
        // kalau menempel label batang, naikkan sedikit
        for (let geser = 0; geser < 4 && kenaLabelBatang(chart, bx, by, tw + 6, th + 2); geser++) {
          ty += (th + 3);
          by = ty - th / 2 - 1;
        }
      }
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.fillRect(bx, by, tw + 6, th + 2);
      ctx.strokeStyle = 'rgba(226,232,240,0.9)';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, by, tw + 6, th + 2);
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = horizontal ? 'left' : 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(teks, tx, ty);
      ctx.restore();
      tertulis++;
    });
    ctx.restore();
    chart.$avgInfo = daftar;
    chart.$avgTertulis = tertulis;
  }
};

function ensureChart(id, config) {
  const ctx = document.getElementById(id);
  if (!ctx) return null;
  if (!barLabelsRegistered && typeof Chart !== 'undefined' && Chart.register) {
    Chart.register(BAR_LABELS);
    Chart.register(BAR_AVG_LINE);   // v1.23.27: garis rata-rata otomatis pada semua grafik batang
    barLabelsRegistered = true;
  }
  // simpan konfigurasi label bar sebagai objek biasa (hindari proxy scriptable Chart.js)
  const cfgLabel = config && config.options && config.options.plugins && config.options.plugins.barLabels;
  // v1.23.27: konfigurasi garis rata-rata (opsional) disimpan sebagai objek biasa,
  // karena opsi plugin berupa proxy dan tidak boleh dibaca ulang dari chart.
  const cfgAvg = config && config.options && config.options.plugins && config.options.plugins.avgLine;
  // Dataset besar (>60 titik): matikan animasi agar ganti filter/tab terasa instan.
  // Chart kecil tetap beranimasi seperti biasa.
  let _pts = 0;
  try {
    const _ds = (config.data && config.data.datasets) || [];
    for (let i = 0; i < _ds.length; i++) _pts += ((_ds[i] && _ds[i].data && _ds[i].data.length) || 0);
  } catch (_e) {}
  const _big = _pts > 60;
  if (_big && config.options) config.options.animation = false;
  if (charts[id]) {
    charts[id].data = config.data;
    charts[id].options = config.options;
    charts[id].$barLabels = cfgLabel || null;
    charts[id].$avgLine = cfgAvg || null;
    charts[id].update(_big ? 'none' : undefined);
    return charts[id];
  } else {
    const chart = new Chart(ctx, config);
    chart.$barLabels = cfgLabel || null;
    chart.$avgLine = cfgAvg || null;
    charts[id] = chart;
    return chart;
  }
}

// Peta chart -> tab pemiliknya, agar hanya chart pada tab aktif yang dirender
const CHART_TAB_OF = {
  chartSolar:'overview', chartLuas:'overview', chartJam:'overview', chartKecepatan:'overview',
  chartEfisiensi:'overview', chartWilayah:'wilayah', chartWilayahEff:'wilayah', chartWilayahCompare:'wilayah',
  chartJenisEngine:'utilisasi', chartAvail:'utilisasi', chartScatter:'utilisasi',
  chartWaktuKomposisi:'utilisasi', chartAir:'utilisasi', chartWaktuWilayah:'utilisasi',
  chartIndexBoros:'indexsolar', chartIndexHasil:'indexsolar', chartIndexWilayah:'indexsolar', chartIndexScatter:'indexsolar',
  chartBiayaWilayah:'biaya', chartBiayaKomposisi:'biaya', chartBiayaTrend:'biaya', chartBiayaGran:'biaya', chartBiayaPerforma:'biaya',
  chartBiayaEngine:'biaya', chartWaktuEngine:'utilisasi', chartIndexEngine:'indexsolar'
};
// Keterangan kecil di bawah chart: menjelaskan kapan angka pada batang tampil
function renderBarLabelNotes() {
  const nLuas = document.getElementById('chartLuasNote');
  const nSolar = document.getElementById('chartSolarNote');
  const teks = granularity === 'daily'
    ? 'Angka pada batang tidak ditampilkan pada tampilan Harian (terlalu rapat) — pilih Mingguan atau Bulanan.'
    : 'Angka pada setiap batang menunjukkan nilainya.';
  if (nLuas) nLuas.textContent = teks;
  if (nSolar) nSolar.textContent = teks;
}

function renderCharts(tab) {
  const want = (id) => !tab || !CHART_TAB_OF[id] || CHART_TAB_OF[id] === tab;

  const agg = getAggregated(granularity);
  const labels = agg.map(a=>a.label);
  if (want('chartSolar')) ensureChart('chartSolar', {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { type: 'bar', label: 'Solar Terpakai (L)', data: agg.map(a=>a.totalSolar), backgroundColor: 'rgba(245,158,11,0.85)', borderRadius: 8, borderSkipped: false, yAxisID: 'y' },
        { type: 'line', label: 'Ltr/Jam', data: agg.map(a=>a.ratioSolarPerJam), borderColor: '#0f172a', backgroundColor: '#0f172a', tension: 0.4, pointRadius: 0, borderWidth: 2, yAxisID: 'y1' }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: true, position: 'bottom', labels: { usePointStyle: true, font:{size:11}}},
        barLabels: { display:true, fmt:'Lint', color:'#b45309', maxBars:45, rotate:true },
        avgLine: { color:'#b45309', fmt: (v, ax) => ax === 'y1' ? BAR_LABEL_FMT.lj(v) : BAR_LABEL_FMT.Lint(v) },
        tooltip: { backgroundColor: '#0f172a', titleFont:{size:11}, bodyFont:{size:11}, padding:10, cornerRadius:12 }
      },
      scales: {
        x: { beginAtZero:true, grid:{display:false}, ticks:{font:{size:10}, maxRotation:45, autoSkip:true, maxTicksLimit:12} },
        y: { beginAtZero:true, grid:{color:'#f1f5f9'}, ticks:{font:{size:10}} , title:{display:true,text:'Total Solar (L)',font:{size:10}} },
        y1: { beginAtZero:true, position:'right', grid:{display:false}, ticks:{font:{size:10}}, title:{display:true,text:'Ltr/Jam',font:{size:10}} }
      }
    }
  });

  // Luas Siram - now single dataset (Luas Cek removed)
  if (want('chartLuas')) ensureChart('chartLuas', {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label: 'Luas Siram (Ha)', data: agg.map(a=>a.totalLuasSiram), backgroundColor: 'rgba(16,185,129,0.85)', borderRadius: 8, borderSkipped: false },
      ]
    },
    options: {
      responsive:true, maintainAspectRatio:false,
      plugins:{
        legend:{position:'bottom', labels:{usePointStyle:true,font:{size:11}}},
        // angka di atas batang; otomatis disembunyikan bila batang terlalu rapat (harian)
        barLabels:{ display:true, fmt:'ha0', color:'#047857', maxBars:45, rotate:true },
        tooltip:{backgroundColor:'#0f172a',cornerRadius:12}
      },
      scales:{ x:{grid:{display:false}, ticks:{font:{size:10}, maxTicksLimit:10}}, y:{beginAtZero:true, grid:{color:'#f1f5f9'}, ticks:{font:{size:10}}, title:{display:true,text:'Ha',font:{size:10}}} }
    }
  });

  if (want('chartJam')) ensureChart('chartJam', {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label: 'Prepare', data: agg.map(a=>a.avgPrepare), backgroundColor: '#e2e8f0', stack:'time', borderRadius:4 },
        { label: 'Operating', data: agg.map(a=>a.avgOperating), backgroundColor: '#3b82f6', stack:'time', borderRadius:4 },
        { label: 'Waiting', data: agg.map(a=>a.avgWaiting), backgroundColor: '#f59e0b', stack:'time', borderRadius:4 },
      ]
    },
    options: {
      responsive:true, maintainAspectRatio:false,
      plugins:{ legend:{position:'bottom', labels:{usePointStyle:true,font:{size:10}}}, tooltip:{backgroundColor:'#0f172a',cornerRadius:12} },
      scales:{ x:{stacked:true, grid:{display:false}, ticks:{font:{size:9}, maxTicksLimit:8}}, y:{stacked:true, beginAtZero:true, grid:{color:'#f1f5f9'}, ticks:{font:{size:10}}, title:{display:true,text:'Jam',font:{size:10}}} }
    }
  });

  if (want('chartKecepatan')) ensureChart('chartKecepatan', {
    type: 'line',
    data: {
      labels,
      datasets: [
        { label: 'Kecepatan', data: agg.map(a=>a.avgKecepatan), borderColor:'#8b5cf6', backgroundColor:'rgba(139,92,246,0.1)', tension:0.4, fill:true, pointRadius:0, borderWidth:2 },
        { label: 'Tebal Siram', data: agg.map(a=>a.avgTebal), borderColor:'#06b6d4', backgroundColor:'rgba(6,182,214,0.1)', tension:0.4, fill:true, pointRadius:0, borderWidth:2, yAxisID:'y1' }
      ]
    },
    options:{
      responsive:true, maintainAspectRatio:false,
      interaction:{mode:'index',intersect:false},
      plugins:{ legend:{position:'bottom', labels:{usePointStyle:true,font:{size:10}}}, tooltip:{backgroundColor:'#0f172a',cornerRadius:12} },
      scales:{ x:{grid:{display:false}, ticks:{font:{size:9}, maxTicksLimit:8}}, y:{beginAtZero:false, grid:{color:'#f1f5f9'}, ticks:{font:{size:10}}}, y1:{position:'right', grid:{display:false}, ticks:{font:{size:10}}} }
    }
  });

  if (want('chartEfisiensi')) ensureChart('chartEfisiensi', {
    type: 'line',
    data: {
      labels,
      datasets: [
        { label:'Ha/Jam', data: agg.map(a=>a.ratioHaPerJam), borderColor:'#10b981', backgroundColor:'#10b981', tension:0.4, pointRadius:0, borderWidth:2, yAxisID:'y' },
        { label:'Solar Ltr/Ha', data: agg.map(a=>a.ratioSolarPerHa), borderColor:'#f59e0b', backgroundColor:'#f59e0b', tension:0.4, pointRadius:0, borderWidth:2, yAxisID:'y1' },
        { label:'Rp/Ha', data: agg.map(a=>a.ratioRpPerHa), borderColor:'#0f172a', backgroundColor:'#0f172a', tension:0.4, pointRadius:0, borderWidth:1.5, borderDash:[5,3], yAxisID:'y2', hidden:true }
      ]
    },
    options:{
      responsive:true, maintainAspectRatio:false,
      interaction:{mode:'index',intersect:false},
      plugins:{
        legend:{position:'bottom', labels:{usePointStyle:true,font:{size:9},boxWidth:8}},
        tooltip:{backgroundColor:'#0f172a',cornerRadius:12, callbacks:{ label: ctx=> `${ctx.dataset.label}: ${ctx.dataset.label==='Rp/Ha' ? formatRupiah(ctx.raw) : formatNumber(ctx.raw, ctx.dataset.label==='Ha/Jam'?3:2)}` }}
      },
      scales:{
        x:{grid:{display:false}, ticks:{font:{size:9}, maxTicksLimit:8}},
        y:{grid:{color:'#f1f5f9'}, ticks:{font:{size:10}}, title:{display:true,text:'Ha/Jam',font:{size:9}}},
        y1:{position:'right', grid:{display:false}, ticks:{font:{size:10}}, title:{display:true,text:'Ltr/Ha',font:{size:9}}},
        y2:{display:false, beginAtZero:true}
      }
    }
  });

  // keterangan label angka pada chart Overview
  renderBarLabelNotes();

  // Performa per Wilayah - dynamic metric focused on pemakaian & hasil rata-rata
  const wilayahStatsForChart = getWilayahStats();
  const wilayahLabels = wilayahStatsForChart.map(s=>s.wilayah);
  // Determine data based on wilayahMetric (termasuk analisa biaya)
  const WMETRIC = {
    luas:      { get:s=>s.totalLuas,      label:'Total Luas Siram (Ha)',        color:'rgba(16,185,129,0.85)', fmt:'ha' },
    solar:     { get:s=>s.totalSolar,     label:'Total Solar (L)',              color:'rgba(245,158,11,0.85)', fmt:'l' },
    avgLuas:   { get:s=>s.avgLuas,        label:'Avg Luas / Aktivitas (Ha)',   color:'rgba(16,185,129,0.65)', fmt:'ha' },
    avgSolar:  { get:s=>s.avgSolar,       label:'Avg Solar / Aktivitas (L)',   color:'rgba(245,158,11,0.65)', fmt:'l' },
    haPerJam:  { get:s=>s.haPerJam,       label:'Ha/Jam (Produktivitas)',        color:'rgba(16,185,129,0.95)', fmt:'num3' },
    ltrPerHa:  { get:s=>s.ltrPerHa,       label:'Ltr/Ha (Efisiensi)',            color:'rgba(239,68,68,0.75)',  fmt:'num1' },
    ltrPerJam: { get:s=>s.ltrPerJam,      label:'Ltr/Jam (Solar)',               color:'rgba(245,158,11,0.75)', fmt:'lj' },
    // v1.23.26: debit air (kolom Air = m³) — beda satuan dari Ltr/Jam milik solar
    airPerJam: { get:s=>s.airPerJam,      label:'Debit Air (m³/Jam)',            color:'rgba(6,182,212,0.85)', fmt:'m3j' },
    airPerHa:  { get:s=>s.airPerHa,       label:'Intensitas Air (m³/Ha)',         color:'rgba(14,165,233,0.75)', fmt:'m3ha' },
    operating: { get:s=>s.avgOperating,   label:'Avg Jam Operasi (Jam)',       color:'rgba(59,130,246,0.85)', fmt:'num1' },
    kecepatan: { get:s=>s.avgKecepatan,   label:'Avg Kecepatan (m/menit)',     color:'rgba(139,92,246,0.85)', fmt:'num1' },
    tebal:     { get:s=>s.avgTebal,       label:'Avg Tebal Siram (mm)',        color:'rgba(6,182,214,0.85)',  fmt:'num1' },
    util:      { get:s=>s.avgUtilization, label:'Avg % Utilization',           color:'rgba(15,23,42,0.75)',   fmt:'pct' },
    rpPerHa:   { get:s=>s.rpPerHa,         label:'Rp/Ha (Biaya)',                 color:'rgba(100,116,139,0.85)',fmt:'rp' },
    totalBiaya:{ get:s=>s.biayaTotal||s.totalBiaya, label:'Total Biaya Irigasi (Rp)', color:'rgba(245,158,11,0.9)', fmt:'rp' },
    biayaSolar:{ get:s=>(s.biayaSolar||0),  label:'Biaya Solar (Rp)',          color:'rgba(245,158,11,0.85)', fmt:'rp' },
    biayaUpah: { get:s=>(s.biayaUpah||0),   label:'Biaya Upah (Rp)',           color:'rgba(59,130,246,0.8)',  fmt:'rp' },
    biayaAlat: { get:s=>(s.biayaAlat||0),   label:'Biaya Alat (Rp)',           color:'rgba(139,92,246,0.8)',  fmt:'rp' },
    rpPerJam:  { get:s=>(s.rpPerJam!==undefined?s.rpPerJam:(s.totalOperating?s.totalBiaya/s.totalOperating:0)), label:'Biaya Rp/Jam Operasi', color:'rgba(14,116,144,0.85)', fmt:'rp' },
    rpPerLiter:{ get:s=>(s.rpPerLiter!==undefined?s.rpPerLiter:0), label:'Biaya Rp/Liter Solar', color:'rgba(190,24,93,0.8)', fmt:'rp' },
    kwh:       { get:s=>s.speKwh,    label:'Total Listrik SPE (kWh)',        color:'rgba(168,85,247,0.85)', fmt:'kwh' },
    kwhPerJam: { get:s=>s.kwhPerJam, label:'Konsumsi Listrik SPE (kWh/Jam)', color:'rgba(147,51,234,0.85)', fmt:'num2' },
    kwhPerHa:  { get:s=>s.kwhPerHa,  label:'Intensitas Listrik SPE (kWh/Ha)', color:'rgba(126,34,206,0.85)', fmt:'num2' }
  };
  const wm = WMETRIC[wilayahMetric] || WMETRIC.luas;
  const fmtVal = (v) => wm.fmt==='ha' ? formatNumber(v,2)+' Ha'
    : wm.fmt==='l' ? formatInt(v)+' L'
    : wm.fmt==='lj' ? formatNumber(v,2)+' Ltr/jam'    // solar (liter)
    : wm.fmt==='m3j' ? formatNumber(v,2)+' m³/jam'    // debit air (meter kubik)
    : wm.fmt==='m3ha' ? formatNumber(v,1)+' m³/Ha'
    : wm.fmt==='kwh' ? formatInt(v)+' kWh'
    : wm.fmt==='rp' ? formatRupiah(v)
    : wm.fmt==='pct' ? formatNumber(v,1)+'%'
    : wm.fmt==='num3' ? formatNumber(v,3)
    : formatNumber(v,2);
  const wilayahData = wilayahStatsForChart.map(wm.get);
  const wilayahLabel = wm.label;
  const wilayahColor = wm.color;

  if (want('chartWilayah')) ensureChart('chartWilayah', {
    type: 'bar',
    data: {
      labels: wilayahLabels,
      datasets: [
        { label: wilayahLabel, data: wilayahData, backgroundColor: wilayahColor, borderRadius: 8, borderSkipped:false }
      ]
    },
    options:{
      responsive:true, maintainAspectRatio:false, indexAxis:'y',
      layout:{ padding:{ right: wm.fmt==='rp' || wm.fmt==='l' ? 84 : (wm.fmt==='lj' || wm.fmt==='m3j' || wm.fmt==='m3ha' ? 96 : 58) } },
      plugins:{
        legend:{display:false},
        // angka langsung di ujung batang supaya terbaca tanpa hover
        // fmt memakai kunci teks (bukan fungsi) + mengikuti satuan metrik terpilih
        barLabels:{
          display:true,
          fmt: wm.fmt,
          color: wm.fmt==='pct' ? '#0f172a' : '#1e293b',
          font:'600 10px Inter, system-ui, -apple-system, sans-serif'
        },
        tooltip:{
          backgroundColor:'#0f172a', cornerRadius:12,
          callbacks:{
            label: ctx=> `${ctx.dataset.label}: ${fmtVal(ctx.raw)}`
          }
        }
      },
      scales:{ x:{beginAtZero:true, grace:'18%', grid:{color:'#f1f5f9'}, ticks:{font:{size:10}}}, y:{grid:{display:false}, ticks:{font:{size:11}}} }
    }
  });

  // Render detailed wilayah analysis (table + bubble + compare)
  renderWilayahDetail();

  const jenisGroups = {};
  filteredData.forEach(d=>{
    const k = d.jenisEngine || 'Unknown';
    if (!jenisGroups[k]) jenisGroups[k] = { luas: 0, count: 0, _hari: new Set() };
    const g = jenisGroups[k];
    g.luas += d.luasSiram || 0; g.count++;
    if (d.date) g._hari.add(d.date.getTime());
  });
  const jenisLabels = Object.keys(jenisGroups);
  // Donat mengikuti mode tab: rata-rata per aktivitas / per hari / total (v1.8.8)
  const mwJenis = modeWaktu();
  const sufJenis = mwJenis.id === 'total' ? '' : (mwJenis.id === 'avgHari' ? '/hari' : '/aktivitas');
  const satJenis = 'Ha' + sufJenis;
  const jenisValues = jenisLabels.map(k => {
    const g = jenisGroups[k];
    const f = mwJenis.id === 'total' ? 1 : (mwJenis.id === 'avgHari' ? (g._hari.size || 1) : (g.count || 1));
    return g.luas / f;
  });
  const colors = ['#10b981','#3b82f6','#f59e0b','#8b5cf6','#06b6d4','#ef4444','#64748b'];
  if (want('chartJenisEngine')) ensureChart('chartJenisEngine', {
    type: 'doughnut',
    data: {
      labels: jenisLabels,
      datasets: [{ data: jenisValues, backgroundColor: jenisLabels.map((_,i)=>colors[i%colors.length]), borderWidth:0, hoverOffset:8 }]
    },
    options:{
      responsive:true, maintainAspectRatio:false, cutout:'68%',
      plugins:{ legend:{display:false}, tooltip:{backgroundColor:'#0f172a',cornerRadius:12, callbacks:{ label: (ctx) => {
        const tot = jenisValues.reduce((a,b)=>a+b,0) || 1;
        return `${ctx.label}: ${formatNumber(ctx.raw,2)} ${satJenis} (${formatNumber(ctx.raw/tot*100,1)}%)`;
      } } } }
    }
  });
  const subJenis = $('#jenisEngineSub');
  if (subJenis) subJenis.textContent = mwJenis.id === 'total'
    ? 'Kontribusi luas siram per jenis engine'
    : (mwJenis.id === 'avgHari'
      ? 'Rata-rata luas siram per hari per jenis engine'
      : 'Rata-rata luas siram per aktivitas per jenis engine');
  $('#jenisEngineLegend').innerHTML = jenisLabels.map((l,i)=>{
    const pct = jenisValues[i]/ (jenisValues.reduce((a,b)=>a+b,0) ||1) *100;
    return `<div class="flex items-center justify-between text-[11px]"><div class="flex items-center gap-2"><span class="h-2.5 w-2.5 rounded-full" style="background:${colors[i%colors.length]}"></span><span class="font-medium text-slate-700">${esc(l)}</span></div><span class="font-mono text-slate-500">${formatNumber(pct,1)}%</span></div>`;
  }).join('');

  const engineMap = {};
  const irigatorMap = {};
  filteredData.forEach(d=>{
    if (!engineMap[d.engine]) engineMap[d.engine] = { luas: 0, n: 0 };
    engineMap[d.engine].luas += d.luasSiram || 0; engineMap[d.engine].n++;
    if (!irigatorMap[d.irigator]) irigatorMap[d.irigator] = { luas: 0, n: 0 };
    irigatorMap[d.irigator].luas += d.luasSiram || 0; irigatorMap[d.irigator].n++;
  });
  // Peringkat tetap by TOTAL (makna "Top"), tetapi tiap baris menampilkan rata-rata/aktivitas (v1.8.8)
  const topEngine = Object.entries(engineMap).sort((a,b)=>b[1].luas-a[1].luas).slice(0,5);
  const topIrigator = Object.entries(irigatorMap).sort((a,b)=>b[1].luas-a[1].luas).slice(0,5);
  const tulisTop = (v) => `${formatNumber(v.luas,2)} Ha <span class="text-[10px] font-normal text-slate-400">(\u00f8${formatNumber(v.luas/(v.n||1),2)}/akt)</span>`;
  $('#topEngine').innerHTML = topEngine.map(([k,v],i)=>`
    <div class="flex items-center justify-between gap-2 min-w-0">
      <div class="flex min-w-0 items-center gap-2.5"><span class="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-slate-100 text-[10px] font-bold text-slate-600">${i+1}</span><span class="truncate text-[12px] font-medium text-slate-800 font-mono">${esc(k)}</span></div>
      <span class="text-[12px] font-semibold text-slate-900 whitespace-nowrap">${tulisTop(v)}</span>
    </div>
  `).join('') || '<div class="text-[11px] text-slate-400">No data</div>';
  $('#topIrigator').innerHTML = topIrigator.map(([k,v],i)=>`
    <div class="flex items-center justify-between gap-2 min-w-0">
      <div class="flex min-w-0 items-center gap-2.5"><span class="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-emerald-50 text-[10px] font-bold text-emerald-700">${i+1}</span><span class="truncate text-[12px] font-medium text-slate-800 font-mono">${esc(k)}</span></div>
      <span class="text-[12px] font-semibold text-slate-900 whitespace-nowrap">${tulisTop(v)}</span>
    </div>
  `).join('') || '<div class="text-[11px] text-slate-400">No data</div>';

  if (want('chartAvail')) ensureChart('chartAvail', {
    type: 'line',
    data: {
      labels,
      datasets: [
        { label:'% Availability', data: agg.map(a=>a.avgAvailability), borderColor:'#10b981', backgroundColor:'rgba(16,185,129,0.08)', fill:true, tension:0.4, pointRadius:0, borderWidth:2 },
        { label:'% Utilization', data: agg.map(a=>a.avgUtilization), borderColor:'#0f172a', backgroundColor:'rgba(15,23,42,0.06)', fill:true, tension:0.4, pointRadius:0, borderWidth:2 }
      ]
    },
    options:{
      responsive:true, maintainAspectRatio:false,
      interaction:{mode:'index',intersect:false},
      plugins:{ legend:{position:'bottom', labels:{usePointStyle:true,font:{size:10}}}, tooltip:{backgroundColor:'#0f172a',cornerRadius:12} },
      scales:{ x:{grid:{display:false}, ticks:{font:{size:9}, maxTicksLimit:8}}, y:{min:0,max:100, grid:{color:'#f1f5f9'}, ticks:{font:{size:10}, callback:v=>v+'%'}} }
    }
  });

  // Sampel merata (stride) maks 800 titik + buang artefak sumbu-Y (sheet memuat 12 nilai
  // L/Ha >500 hingga 109.971 akibat pembagi ~nol; p99 hanya 66,7).
  const scatterData = [];
  const _scN = filteredData.length, _scStep = Math.max(1, Math.floor(_scN / 800));
  for (let i = 0; i < _scN && scatterData.length < 800; i += _scStep) {
    const d = filteredData[i];
    if (d.solarPerHa > 500 || d.haPerJam > 5) continue;
    scatterData.push({ x: d.haPerJam, y: d.solarPerHa, wilayah: d.wilayah });
  }
  const wilayahColorMap = {};
  wilayahLabels.forEach((w,i)=>wilayahColorMap[w]=colors[i%colors.length]);
  if (want('chartScatter')) ensureChart('chartScatter', {
    type: 'scatter',
    data: {
      datasets: Object.keys(wilayahColorMap).map(w=>{
        const pts = scatterData.filter(p=>p.wilayah===w).map(p=>({x:p.x,y:p.y}));
        return { label:w, data:pts, backgroundColor:wilayahColorMap[w]+'CC', pointRadius:4, pointHoverRadius:6 };
      })
    },
    options:{
      responsive:true, maintainAspectRatio:false,
      plugins:{ legend:{position:'bottom', labels:{usePointStyle:true,font:{size:10}}}, tooltip:{backgroundColor:'#0f172a',cornerRadius:12, callbacks:{ label: ctx=> `${ctx.dataset.label}: ${formatNumber(ctx.parsed.x,3)} Ha/Jam, ${formatNumber(ctx.parsed.y,1)} L/Ha` } } },
      scales:{ x:{ title:{display:true,text:'Ha/Jam (Produktivitas)',font:{size:10}}, grid:{color:'#f1f5f9'}, ticks:{font:{size:10}} }, y:{ title:{display:true,text:'Solar Ltr/Ha (Efisiensi)',font:{size:10}}, grid:{color:'#f1f5f9'}, ticks:{font:{size:10}} } }
    }
  });

  // ===== TAB UTILISASI: komposisi waktu alat (kolom Plan..Off, Tot Oper, Total Avail, Total Time) =====
  if (want('chartWaktuKomposisi')) {
    const wb = getWaktuBulanan();
    const modeW = modeWaktu();
    // nilai tiap bulan dibagi sesuai mode (total / rata-rata per aktivitas / rata-rata per hari)
    const bagiBulan = (w) => bagiWaktu(w);
    const seri = (k) => wb.map(w => w[k] / bagiBulan(w));
    const satuanY = modeW.id === 'total' ? 'Jam' : (modeW.id === 'avgHari' ? 'Jam/hari' : 'Jam/aktivitas');
    ensureChart('chartWaktuKomposisi', {
      type: 'bar',
      data: {
        labels: wb.map(w => w.label),
        datasets: [
          { label:'Operating', data: seri('operating'), backgroundColor:'#3b82f6', stack:'waktu' },
          { label:'Waiting', data: seri('waiting'), backgroundColor:'#f59e0b', stack:'waktu' },
          { label:'Prepare', data: seri('prepare'), backgroundColor:'#94a3b8', stack:'waktu' },
          { label:'Standby', data: seri('standby'), backgroundColor:'#8b5cf6', stack:'waktu' },
          { label:'Repair', data: seri('repair'), backgroundColor:'#ef4444', stack:'waktu' },
          { label:'Down Time', data: seri('down'), backgroundColor:'#dc2626', stack:'waktu' },
          { label:'Off Time', data: seri('off'), backgroundColor:'#cbd5e1', stack:'waktu' }
        ]
      },
      options: {
        responsive:true, maintainAspectRatio:false,
        interaction:{ mode:'index', intersect:false },
        plugins:{ legend:{ position:'bottom', labels:{ usePointStyle:true, font:{size:10}, boxWidth:8 }}, tooltip:{ backgroundColor:'#0f172a', cornerRadius:12, callbacks:{ label: ctx=> `${ctx.dataset.label}: ${formatNumber(ctx.raw,1)} ${modeW.satPendek}` } } },
        scales:{ x:{ stacked:true, grid:{display:false}, ticks:{font:{size:9}, maxTicksLimit:10} }, y:{ stacked:true, beginAtZero:true, grid:{color:'#f1f5f9'}, ticks:{font:{size:10}} , title:{display:true,text:satuanY,font:{size:10}}} }
      }
    });
    const noteW = $('#chartWaktuNote');
    if (noteW) noteW.textContent = modeW.id === 'total'
      ? 'Nilai = total jam setiap bulan.'
      : (modeW.id === 'avgHari'
        ? 'Nilai = rata-rata jam per HARI pada setiap bulan.'
        : 'Nilai = rata-rata jam per AKTIVITAS pada setiap bulan.');
  }
  if (want('chartAir')) {
    const wb = getWaktuBulanan();
    // Ikuti mode tab: rata-rata per aktivitas / per hari / total (v1.8.8)
    const mwAir = modeWaktu();
    const sufAir = mwAir.id === 'total' ? '' : (mwAir.id === 'avgHari' ? '/hari' : '/aktivitas');
    const bagiAir = (w) => bagiWaktu(w);
    ensureChart('chartAir', {
      type: 'line',
      data: {
        labels: wb.map(w=>w.label),
        datasets: [
          { label:'Air Terpakai (m³' + sufAir + ')', data: wb.map(w=>w.air/bagiAir(w)), borderColor:'#0ea5e9', backgroundColor:'rgba(14,165,233,0.12)', fill:true, tension:0.35, pointRadius:0, borderWidth:2, yAxisID:'y' },
          { label:'Luas Siram (Ha' + sufAir + ')', data: wb.map(w=>w.luas/bagiAir(w)), borderColor:'#10b981', backgroundColor:'transparent', tension:0.35, pointRadius:0, borderWidth:2, yAxisID:'y1' },
          { label:'Solar (ribu L' + sufAir + ')', data: wb.map(w=>(w.solar/1000)/bagiAir(w)), borderColor:'#f59e0b', borderDash:[4,4], tension:0.35, pointRadius:0, borderWidth:1.5, yAxisID:'y1' }
        ]
      },
      options: {
        responsive:true, maintainAspectRatio:false,
        interaction:{ mode:'index', intersect:false },
        plugins:{ legend:{ position:'bottom', labels:{ usePointStyle:true, font:{size:10} }}, tooltip:{ backgroundColor:'#0f172a', cornerRadius:12, callbacks:{ label: (ctx) => {
          const unit = ctx.datasetIndex === 0 ? 'm³' + sufAir : (ctx.datasetIndex === 1 ? 'Ha' + sufAir : 'ribu L' + sufAir);
          return `${ctx.dataset.label}: ${formatNumber(ctx.raw, ctx.datasetIndex === 1 ? 2 : 1)} ${unit}`;
        } } } },
        scales:{ x:{ grid:{display:false}, ticks:{font:{size:9}, maxTicksLimit:10} },
                 y:{ beginAtZero:true, grid:{color:'#f1f5f9'}, ticks:{font:{size:10}}, title:{display:true,text:'Air (m³' + sufAir + ')',font:{size:10}} },
                 y1:{ beginAtZero:true, position:'right', grid:{display:false}, ticks:{font:{size:10}}, title:{display:true,text:'Ha / ribu L solar' + sufAir,font:{size:10}} } }
      }
    });
    const noteAir = $('#chartAirNote');
    if (noteAir) noteAir.textContent = mwAir.id === 'total'
      ? 'Nilai = total volume setiap bulan.'
      : (mwAir.id === 'avgHari'
        ? 'Nilai = rata-rata volume per HARI pada setiap bulan.'
        : 'Nilai = rata-rata volume per AKTIVITAS pada setiap bulan.');
  }

  // ===== TAB INDEX SOLAR: pemakaian solar per engine vs kalibrasi =====
  if (want('chartIndexBoros') || want('chartIndexHasil') || want('chartIndexWilayah') || want('chartIndexScatter')) {
    const iv = getIndexSolarView();
    if (want('chartIndexBoros')) {
      // 10 penyimpangan terbesar (|deviasi| L/jam) supaya engine Boros & Hemat paling menyimpang
      // sama-sama terlihat - bukan hanya yang selisihnya kecil.
      // hanya engine dengan pemakaian terukur (solar > 0) supaya batang tidak didominasi
      // engine yang belum ada catatan solar (selisihnya = -kalibrasi, bukan penyimpangan nyata)
      const top = iv.rows
        .filter(r => r.aktif && !r.anomali && r.kalibrasi > 0 && r.solar > 0)
        .sort((a, b) => Math.abs(b.deviasi) - Math.abs(a.deviasi))
        .slice(0, 10)
        .sort((a, b) => Math.abs(a.deviasi) - Math.abs(b.deviasi));
      ensureChart('chartIndexBoros', {
        type: 'bar',
        data: {
          labels: top.map(r => r.engine + ' • ' + r.wilayah),
          datasets: [{ label:'Deviasi L/jam', data: top.map(r=>r.deviasi),
            backgroundColor: top.map(r=> r.justifikasi==='Boros' ? 'rgba(239,68,68,0.85)' : 'rgba(16,185,129,0.85)'), borderRadius:6, borderSkipped:false }]
        },
        options:{ responsive:true, maintainAspectRatio:false, indexAxis:'y',
          layout:{ padding:{ left: 46, right: 52 } },
          plugins:{ legend:{display:false},
            // +7,13 (boros) / -8,19 (hemat) di ujung batang
            barLabels:{ display:true, fmt:'signed2', font:'600 9px Inter, system-ui, -apple-system, sans-serif' },
            tooltip:{ backgroundColor:'#0f172a', cornerRadius:12,
            callbacks:{ label: ctx=> `${top[ctx.dataIndex].justifikasi} • aktual ${formatNumber(top[ctx.dataIndex].lpjAktual,2)} L/j vs kalibrasi ${formatNumber(top[ctx.dataIndex].kalibrasi,2)} L/j (${ctx.raw>0?'+':''}${formatNumber(ctx.raw,2)})` } } },
          scales:{ x:{ beginAtZero:true, grid:{color:'#f1f5f9'}, ticks:{font:{size:10}} }, y:{ grid:{display:false}, ticks:{font:{size:10}} } } }
      });
    }
    if (want('chartIndexHasil')) {
      const r = iv.ringkas;
      const nol = r.nol;
      ensureChart('chartIndexHasil', {
        type: 'doughnut',
        data: { labels:['Hemat (Diesel)','Boros (Diesel)','Mesin Elektrik (SPE)','Tanpa catatan solar','Anomali','Tidak ada siram'],
          datasets:[{ data:[ r.hemat, r.boros, r.speCount || 0, nol, r.anomaly, r.tanpaSiram ],
            backgroundColor:['#10b981','#ef4444','#a855f7','#cbd5e1','#8b5cf6','#e2e8f0'], borderWidth:0, hoverOffset:8 }] },
        options:{ responsive:true, maintainAspectRatio:false, cutout:'66%',
          plugins:{ legend:{display:false}, tooltip:{ backgroundColor:'#0f172a', cornerRadius:12 } } }
      });
      const legend = $('#indexHasilLegend');
      if (legend) {
        const items = [
          ['Hemat', r.hemat, '#10b981'], ['Boros', r.boros, '#ef4444'],
          ['Mesin Elektrik (SPE)', r.speCount || 0, '#a855f7'],
          ['Tanpa catatan solar', nol, '#cbd5e1'],
          ['Anomali', r.anomaly, '#8b5cf6'], ['Tidak ada siram', r.tanpaSiram, '#e2e8f0']
        ];
        const perJenis = Object.keys(r.perJenisRingkas || {}).map(k => {
          const j = r.perJenisRingkas[k];
          const isSpeType = k === 'SPE';
          const statText = isSpeType
            ? `<div class="mt-1 flex items-center justify-between text-[11px]"><span class="text-slate-600">Status Energi</span><span class="font-semibold text-purple-700">100% Listrik (0 L Solar)</span></div>
               <div class="flex items-center justify-between text-[11px]"><span class="text-slate-600">Total Daya Listrik</span><span class="font-mono text-purple-700 font-semibold">${formatInt(r.speKwh || 0)} kWh</span></div>`
            : `<div class="mt-1 flex items-center justify-between text-[11px]"><span class="text-slate-600">Hemat / Boros</span><span class="font-mono text-slate-500">${formatInt(j.hemat)} / ${formatInt(j.boros)}</span></div>
               <div class="flex items-center justify-between text-[11px]"><span class="text-slate-600">L/jam tertimbang</span><span class="font-mono text-slate-500">${j.jam ? formatNumber(j.solar / j.jam, 2) : '-'}</span></div>`;
          return `<div class="mt-2 border-t border-slate-100 pt-2">
            <div class="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Jenis ${esc(k)} • ${formatInt(j.n)} engine ${isSpeType ? '(Elektrik)' : '(Diesel)'}</div>
            ${statText}
          </div>`;
        }).join('');
        legend.innerHTML = items.map(([l, v, c]) =>
          `<div class="flex items-center justify-between text-[11px]"><div class="flex items-center gap-2"><span class="h-2.5 w-2.5 rounded-full" style="background:${c}"></span><span class="font-medium text-slate-700">${esc(l)}</span></div><span class="font-mono text-slate-500">${formatInt(v)} engine</span></div>`
        ).join('') + perJenis;
      }
    }
    if (want('chartIndexWilayah')) {
      ensureChart('chartIndexWilayah', {
        type: 'bar',
        data: { labels: iv.perWilayah.map(w=>w.wilayah),
          datasets:[
            { label:'Hemat', data: iv.perWilayah.map(w=>w.hemat), backgroundColor:'rgba(16,185,129,0.85)', stack:'hasil', borderRadius:6 },
            { label:'Boros', data: iv.perWilayah.map(w=>w.boros), backgroundColor:'rgba(239,68,68,0.85)', stack:'hasil', borderRadius:6 }
          ] },
        options:{ responsive:true, maintainAspectRatio:false,
          plugins:{ legend:{ position:'bottom', labels:{ usePointStyle:true, font:{size:10} }}, tooltip:{ backgroundColor:'#0f172a', cornerRadius:12,
            callbacks:{ label: ctx=> `${ctx.dataset.label}: ${formatInt(ctx.raw)} engine` } } },
          scales:{ x:{ stacked:true, grid:{display:false}, ticks:{font:{size:10}} }, y:{ stacked:true, beginAtZero:true, grid:{color:'#f1f5f9'}, ticks:{font:{size:10}, precision:0}, title:{display:true,text:'Jumlah engine',font:{size:10}} } } }
      });
    }
    if (want('chartIndexScatter')) {
      // Anomali dikeluarkan dari scatter (nilainya 100x lipat dan membuat skala tidak terbaca);
      // anomali tetap tampil di kartu KPI, tabel, dan dapat disaring lewat "Hanya anomali".
      const grup = { Hemat:[], Boros:[], Nol:[] };
      let outlier = 0, tanpaKal = 0;
      iv.rows.forEach(r => {
        if (!r.aktif) return;
        if (r.anomali) { outlier++; return; }
        if (r.kalibrasi <= 0) { tanpaKal++; return; }
        const key = r.solar === 0 ? 'Nol' : r.justifikasi;
        (grup[key] || grup.Nol).push({ x: r.kalibrasi, y: r.lpjAktual, engine: r.engine });
      });
      const warna = { Hemat:'#10b981', Boros:'#ef4444', Nol:'#cbd5e1' };
      let maxV = 20;
      iv.rows.forEach(r => { if (r.aktif && !r.anomali) maxV = Math.max(maxV, r.kalibrasi, r.lpjAktual); });
      const catatan = $('#chartIndexScatterNote');
      if (catatan) {
        const pesan = [];
        if (outlier) pesan.push(`${outlier} engine anomali tidak ditampilkan (skala terlalu jauh) — lihat filter "Hanya anomali"`);
        if (tanpaKal) pesan.push(`${tanpaKal} engine tanpa angka kalibrasi di sheet`);
        catatan.textContent = pesan.length ? '• ' + pesan.join(' • ') : '';
      }
      ensureChart('chartIndexScatter', {
        type: 'scatter',
        data: { datasets: Object.keys(grup).filter(k=>grup[k].length).map(k => ({
            label: k, data: grup[k], backgroundColor: warna[k] + 'CC', pointRadius: 5, pointHoverRadius: 7, showLine:false
          })).concat([{ label:'Garis kalibrasi (ideal)', data:[{x:0,y:0},{x:Math.ceil(maxV),y:Math.ceil(maxV)}], type:'line', borderColor:'#94a3b8', borderDash:[5,5], borderWidth:1.5, pointRadius:0, fill:false }]) },
        options:{ responsive:true, maintainAspectRatio:false,
          plugins:{ legend:{ position:'bottom', labels:{ usePointStyle:true, font:{size:10} }},
            tooltip:{ backgroundColor:'#0f172a', cornerRadius:12, callbacks:{ label: ctx=> ctx.raw.engine ? `${ctx.raw.engine}: kalibrasi ${formatNumber(ctx.parsed.x,1)} L/j, aktual ${formatNumber(ctx.parsed.y,1)} L/j` : 'Garis kalibrasi' } } },
          scales:{ x:{ beginAtZero:true, title:{display:true,text:'Kalibrasi standar (L/jam)',font:{size:10}}, grid:{color:'#f1f5f9'}, ticks:{font:{size:10}} },
                   y:{ beginAtZero:true, suggestedMax: Math.ceil(maxV * 1.15), title:{display:true,text:'Aktual (L/jam)',font:{size:10}}, grid:{color:'#f1f5f9'}, ticks:{font:{size:10}} } } }
      });
    }
  }
}

function renderInsights() {
  const kpi = calculateKPIs();
  const container = $('#insights');
  if (!kpi) { container.innerHTML = '<div class="text-slate-400">Tidak ada data</div>'; return; }
  const agg = getAggregated(granularity);
  const { worstSolar, worstRasio, bestEff } = memo('insightExtremes', () => {
    let w = null, wR = -1, b = null;
    // "Boros" dihitung ulang (solar : luas): kolom L/Ha sheet memuat artefak puluhan
    // ribu akibat pembagi ~nol (mis. 109.971 L/Ha pada luas 0,42 Ha). Baris kecil diabaikan.
    for (let i = 0; i < filteredData.length; i++) {
      const d = filteredData[i];
      if (d.luasSiram >= 0.5 && d.solarTerpakai > 0) {
        const rasio = d.solarTerpakai / d.luasSiram;
        if (rasio > wR) { w = d; wR = rasio; }
      }
      if (d.operatingTime >= 1 && (!b || d.haPerJam > b.haPerJam)) b = d;
    }
    return { worstSolar: w, worstRasio: wR, bestEff: b };
  });
  const insights = [];
  insights.push(`Total <b>${formatNumber(kpi.totalLuasSiram,1)} Ha</b> disiram dengan <b>${formatInt(kpi.totalSolar)} L</b> solar dalam ${kpi.totalRecords} aktivitas.`);
  if (kpi.avgUtilization < 70) insights.push(`Utilisasi rendah <b>${formatNumber(kpi.avgUtilization,1)}%</b> - cek waiting & downtime.`);
  else insights.push(`Utilisasi baik <b>${formatNumber(kpi.avgUtilization,1)}%</b> dengan availability <b>${formatNumber(kpi.avgAvailability,1)}%</b>.`);
  if (worstSolar) insights.push(`Boros tertinggi: <b>${esc(worstSolar.engine)}</b> di ${esc(worstSolar.lokasi)} dengan ${formatNumber(worstRasio,1)} L/Ha.`);
  if (bestEff) insights.push(`Produktif tertinggi: <b>${esc(bestEff.engine)}</b> ${formatNumber(bestEff.haPerJam,3)} Ha/Jam pada ${formatDate(bestEff.date)}.`);
  if (agg.length >=2) {
    const last = agg[agg.length-1], prev = agg[agg.length-2];
    const diff = last.totalSolar - prev.totalSolar;
    const pct = prev.totalSolar ? diff/prev.totalSolar*100 : 0;
    insights.push(`Trend solar ${granularity}: <b>${pct>=0?'+':''}${formatNumber(pct,1)}%</b> vs periode sebelumnya.`);
  }
  container.innerHTML = insights.map(t=>`<div class="flex gap-2"><span class="mt-1 h-1.5 w-1.5 flex-shrink-0 rounded-full bg-emerald-500"></span><span>${t}</span></div>`).join('');
}

// ===== TAB DETAIL: seluruh kolom sheet ZPAS637 (A..AI = 35 kolom) =====
// Urutan kolom mengikuti urutan sheet agar mudah dicocokkan saat verifikasi data.
const DETAIL_COLS = [
  { h:'Tanggal',            s:'date',          get:d=>d.date,                        fmt:'date',  align:'left',  sort:true },
  { h:'Bulan',              s:'bulanR',        get:d=>d.bulanR,                      fmt:'text',  align:'left',  sort:true },
  { h:'Wilayah',            s:'wilayah',       get:d=>d.wilayah,                     fmt:'text',  align:'left',  sort:true, badge:true },
  { h:'Lokasi',             s:'lokasi',        get:d=>d.lokasi,                      fmt:'mono',  align:'left',  sort:true },
  { h:'Engine',             s:'engine',        get:d=>d.engine,                      fmt:'monoB', align:'left',  sort:true },
  { h:'Irigator',           s:'irigator',      get:d=>d.irigator,                    fmt:'mono',  align:'left',  sort:true },
  { h:'Jenis Irigator',     s:'jenisIrigator', get:d=>d.jenisIrigator,               fmt:'text',  align:'left',  sort:true },
  { h:'Plan Time',          s:'planTime',      get:d=>d.planTime,                    fmt:'n1',    align:'right' },
  { h:'Luas Siram',         s:'luasSiram',     get:d=>d.luasSiram,                   fmt:'n2b',   align:'right', sort:true },
  { h:'Kecepatan',          s:'kecepatan',     get:d=>d.kecepatan,                   fmt:'n1',    align:'right' },
  { h:'Tebal Siram',        s:'tebalSiram',    get:d=>d.tebalSiram,                  fmt:'n1',    align:'right' },
  { h:'Prepare',            s:'prepareTime',   get:d=>d.prepareTime,                 fmt:'n1',    align:'right' },
  { h:'Operating',          s:'operatingTime', get:d=>d.operatingTime,               fmt:'n1',    align:'right', sort:true, cls:'text-blue-700' },
  { h:'Waiting',            s:'waitingTime',   get:d=>d.waitingTime,                 fmt:'n1',    align:'right' },
  { h:'Repair',             s:'repair',        get:d=>d.repair,                      fmt:'n2',    align:'right' },
  { h:'Down Time',          s:'downTime',      get:d=>d.downTime,                    fmt:'n2',    align:'right' },
  { h:'Standby',            s:'standby',       get:d=>d.standby,                     fmt:'n1',    align:'right' },
  { h:'Off Time',           s:'offTime',       get:d=>d.offTime,                     fmt:'n1',    align:'right' },
  { h:'Tot. Oper. Time',    s:'totOperTime',   get:d=>d.totOperTime,                 fmt:'n1',    align:'right' },
  { h:'Total Avail',        s:'totalAvail',    get:d=>d.totalAvail,                  fmt:'n1',    align:'right' },
  { h:'Total Time',         s:'totalTime',     get:d=>d.totalTime,                   fmt:'n1',    align:'right' },
  { h:'% Availability',     s:'availability',  get:d=>d.availability,                fmt:'pct',   align:'right' },
  { h:'% Utilization',      s:'utilization',   get:d=>d.utilization,                 fmt:'util',  align:'right', sort:true },
  { h:'Air (m³)',           s:'air',           get:d=>d.air,                         fmt:'i0',    align:'right', sort:true, cls:'text-sky-700' },
  { h:'Solar L',            s:'solarTerpakai', get:d=>d.solarTerpakai,               fmt:'i0',    align:'right', sort:true, cls:'text-amber-700' },
  { h:'Biaya Solar',        s:'biayaSolar',    get:d=>d.biayaSolar,                  fmt:'rp',    align:'right' },
  { h:'Biaya Upah',         s:'biayaUpah',     get:d=>d.biayaUpah,                   fmt:'rp',    align:'right' },
  { h:'Biaya Alat',         s:'biayaAlat',     get:d=>d.biayaAlat,                   fmt:'rp',    align:'right' },
  { h:'Biaya Total',        s:'biayaTotal',    get:d=>d.biayaTotal,                  fmt:'rp',    align:'right', sort:true },
  { h:'Rp/Ha',              s:'rpPerHa',       get:d=>d.rpPerHa,                     fmt:'i0',    align:'right' },
  { h:'Kosumsi kWh',        s:'kwh',           get:d=>d.kwh,                         fmt:'kwh',   align:'right', sort:true, cls:'text-purple-700 font-medium' },
  { h:'Ha/Hari',            s:'haPerHari',     get:d=>d.haPerHari,                   fmt:'n2',    align:'right' },
  { h:'Ha/Jam',             s:'haPerJam',      get:d=>d.haPerJam,                    fmt:'n3',    align:'right', sort:true, cls:'text-emerald-700 font-medium' },
  { h:'Solar Ltr/jam',      s:'solarPerJam',   get:d=>d.solarPerJam,                 fmt:'n1',    align:'right' },
  { h:'Solar Ltr/Ha',       s:'solarPerHa',    get:d=>d.solarPerHa,                  fmt:'n1',    align:'right' },
  { h:'Jenis Engine',       s:'jenisEngine',   get:d=>d.jenisEngine,                 fmt:'text',  align:'left',  sort:true },
  // v1.23.23: kolom AM "Power Engine" sebelumnya tidak ada di tabel maupun export.
  { h:'Power Engine',       s:'powerEngine',   get:d=>d.powerEngine,                 fmt:'hp',    align:'right', sort:true }
];
function detailCell(col, d) {
  const v = col.get(d);
  if (col.fmt === 'hp') return (v && v !== '-') ? esc(v) + ' hp' : '<span class="text-slate-300">—</span>';
  switch (col.fmt) {
    case 'date': return formatDate(v);
    case 'text': return v === '' || v === null || v === undefined ? '-' : esc(v);
    case 'mono': return esc(v || '-');
    case 'monoB': return esc(v || '-');
    case 'n1': return formatNumber(v, 1);
    case 'n2': return formatNumber(v, 2);
    case 'n3': return formatNumber(v, 3);
    case 'n2b': return formatNumber(v, 2);
    case 'i0': return formatInt(v);
    case 'kwh': return (v !== undefined && v !== null && v > 0) ? formatNumber(v, 1) : (d.jenisEngine === 'SPE' ? '0,0' : '-');
    case 'pct': return formatNumber(v, 1) + '%';
    case 'rp': return formatRupiah(v);
    case 'util': {
      const w = v >= 70 ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-amber-50 text-amber-700 ring-amber-200';
      return `<span class="inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium ${w}">${formatNumber(v, 1)}%</span>`;
    }
    default: return v === '' || v === null || v === undefined ? '-' : String(v);
  }
}
/** v1.23.28 — Umpan balik sort: header aktif diberi warna + panah arah.
 *  Sebelumnya mengklik header mengubah urutan baris tanpa petunjuk visual apa pun,
 *  sehingga terasa seperti tombol yang tidak berfungsi. */
function tandaiSortTabel() {
  const ths = document.querySelectorAll('th[data-sort]');
  for (let i = 0; i < ths.length; i++) {
    const th = ths[i];
    const aktif = th.dataset.sort === sortField;
    th.setAttribute('aria-sort', aktif ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none');
    th.classList.toggle('sort-aktif', aktif);
    const ic = th.querySelector('i[data-lucide], svg');
    if (ic) ic.classList.toggle('opacity-100', aktif);
  }
}

function renderTable() {
  const tbody = $('#dataTableBody');
  if (!tbody) return;
  // Urutan di-memo per (kolom, arah, versi data): ganti halaman tidak menyortir ulang 13 rb baris.
  const q2 = filters.tableSearch ? filters.tableSearch.toLowerCase() : null;
  const data = memo('tableSort:' + sortField + ':' + sortDir + ':' + (q2 || ''), () => {
    let arr = filteredData.slice();
    if (q2) arr = arr.filter(d => d._s.indexOf(q2) !== -1 || rowNumericMatch(d, q2));
    arr.sort((a, b) => {
      let av = a[sortField], bv = b[sortField];
      if (sortField === 'date') { av = a.date; bv = b.date; }
      if (av == null) av = ''; if (bv == null) bv = '';
      if (typeof av === 'string') { av = av.toLowerCase(); bv = String(bv).toLowerCase(); }
      if (av < bv) return sortDir === 'asc' ? -1 : 1;
      if (av > bv) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });
    return arr;
  });
  const total = data.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (currentPage > totalPages) currentPage = totalPages;
  const start = (currentPage - 1) * pageSize;
  const pageData = data.slice(start, start + pageSize);
  const tc = $('#tableCount'); if (tc) tc.textContent = formatInt(pageData.length);
  const tt = $('#tableTotal'); if (tt) tt.textContent = formatInt(total);
  const pi = $('#pageInfo'); if (pi) pi.textContent = `Page ${currentPage} / ${totalPages}`;
  tandaiSortTabel();   // v1.23.28: penanda ▲/▼ pada header yang sedang dipakai mengurutkan
  const bp = $('#btnPrevPage'); if (bp) bp.disabled = currentPage <= 1;
  const bn = $('#btnNextPage'); if (bn) bn.disabled = currentPage >= totalPages;
  if (!pageData.length) {
    tbody.innerHTML = `<tr><td colspan="${DETAIL_COLS.length}" class="px-4 py-10 text-center text-slate-400">Tidak ada data</td></tr>`;
    return;
  }
  const cellCls = (col) => `px-3 py-2.5 whitespace-nowrap ${col.align === 'right' ? 'text-right' : ''} ${col.cls || ''}`;
  tbody.innerHTML = pageData.map(d => {
    let html = '<tr class="hover:bg-slate-50/80 transition">';
    for (let i = 0; i < DETAIL_COLS.length; i++) {
      const col = DETAIL_COLS[i];
      const isSticky = i === 0;
      const val = detailCell(col, d);
      if (col.badge) html += `<td class="px-3 py-2.5 whitespace-nowrap"><span class="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium">${val}</span></td>`;
      else html += `<td class="${cellCls(col)}${isSticky ? ' font-medium text-slate-900' : ''}">${val}</td>`;
    }
    return html + '</tr>';
  }).join('');
}

// Teks ringkas di kepala laci filter: berapa filter aktif & berapa record tampil
function updateFilterSheetMeta() {
  const el = $('#filterSheetMeta');
  if (!el) return;
  let n = 0;
  if (filters.wilayah.size) n++;
  if (filters.months.size) n++;
  if (filters.year !== 'all') n++;
  if (filters.jenisEngine.size) n++;
  if (filters.powerEngine.size) n++;   // v1.23.22
  if (filters.search) n++;
  if (rawData.length && filters.start && filters.end && rawDataMinDate && rawDataMaxDate) {
    const full = filters.start.getTime() <= rawDataMinDate.getTime() && filters.end.getTime() >= rawDataMaxDate.getTime();
    if (!full) n++;
  }
  el.textContent = n
    ? `${n} filter aktif • ${formatInt(filteredData.length)} dari ${formatInt(rawData.length)} records`
    : `Semua data • ${formatInt(rawData.length)} records`;
  // v1.23.29 — beri tanda merah saat kombinasi filter tidak menyisakan satu baris pun,
  // supaya pengguna tidak mengira dashboard rusak. Warna dipasang inline karena kelas
  // `text-slate-400` bawaan elemen ini menang atas utilitas warna lain.
  const kosong = rawData.length > 0 && filteredData.length === 0;
  if (kosong) {
    el.style.color = '#e11d48';
    el.style.fontWeight = '600';
    el.textContent = `Tidak ada data untuk filter ini — longgarkan filter atau tekan Reset. (${formatInt(rawData.length)} records tersedia)`;
  } else {
    el.style.color = '';
    el.style.fontWeight = '';
  }
}

function updateAll() {
  applyFilters();
  updateTicker();
  safeRender('insights', renderInsights);
  renderTab(currentTab);          // hanya tab yang sedang dilihat
  $('#rowCount').textContent = `${formatInt(filteredData.length)} / ${formatInt(rawData.length)} records`;
  updateFilterSheetMeta();
  scheduleIdlePrefetch();         // sisanya disiapkan saat browser menganggur
}

// Siapkan tab lain di waktu luang agar perpindahan tab terasa instan
let _idlePrefetchHandle = null;
function scheduleIdlePrefetch() {
  if (_idlePrefetchHandle) { if (window.cancelIdleCallback) cancelIdleCallback(_idlePrefetchHandle); }
  _idlePrefetchHandle = idle(() => {
    _idlePrefetchHandle = null;
    TAB_IDS.forEach(t => { if (t !== currentTab && dirtyTabs.has(t)) renderTab(t); });
  }, { timeout: 2500 });
}

function refreshFilterOptions() {
  if (!rawData.length || !$('#wilayahCheckboxes')) return;
  // Satu lintasan: kumpulkan nama wilayah + jumlah recordnya (dulu filter() per wilayah)
  const wilayahCount = {};
  for (let i = 0; i < rawData.length; i++) {
    const w = rawData[i].wilayah;
    wilayahCount[w] = (wilayahCount[w] || 0) + 1;
  }
  const wilayahSet = [...new Set([...Object.keys(wilayahCount), ...filters.wilayah])].sort();
  const wilayahContainer = $('#wilayahCheckboxes');
  wilayahContainer.innerHTML = wilayahSet.map(w=>`
    <label class="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white cursor-pointer transition">
      <input type="checkbox" value="${esc(w)}" class="wilayah-cb h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500">
      <span class="text-[12px] font-medium text-slate-700">${esc(w)}</span>
      <span class="ml-auto text-[10px] font-mono text-slate-400">${formatInt(wilayahCount[w] || 0)}</span>
    </label>
  `).join('');
  wilayahContainer.querySelectorAll('.wilayah-cb').forEach(cb=>{
    cb.checked = filters.wilayah.has(cb.value);
    cb.addEventListener('change', (e)=>{
      if (e.target.checked) filters.wilayah.add(e.target.value);
      else filters.wilayah.delete(e.target.value);
      currentPage=1; updateAll();
    });
  });
  // v1.18.0: dropdown tunggal -> checkbox multi-pilih per tipe (DEM/DED/DEC/dll)
  const jenisCount = {};
  for (let i = 0; i < rawData.length; i++) {
    const j = rawData[i].jenisEngine;
    if (j) jenisCount[j] = (jenisCount[j] || 0) + 1;
  }
  const jenisSet = [...new Set([...Object.keys(jenisCount), ...filters.jenisEngine])].sort();
  const jenisContainer = $('#jenisCheckboxes');
  if (jenisContainer) {
    jenisContainer.innerHTML = jenisSet.map(j=>`
    <label class="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white cursor-pointer transition">
      <input type="checkbox" value="${esc(j)}" class="jenis-cb h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500">
      <span class="text-[12px] font-medium text-slate-700 font-mono">${esc(j)}</span>
      <span class="ml-auto text-[10px] font-mono text-slate-400">${formatInt(jenisCount[j] || 0)}</span>
    </label>
  `).join('') || '<div class="px-2 py-3 text-center text-[11px] text-slate-400">Tidak ada data jenis engine</div>';
    jenisContainer.querySelectorAll('.jenis-cb').forEach(cb=>{
      cb.checked = filters.jenisEngine.has(cb.value);
      cb.addEventListener('change', (ev)=>{
        if (ev.target.checked) filters.jenisEngine.add(ev.target.value);
        else filters.jenisEngine.delete(ev.target.value);
        currentPage=1; updateAll();
      });
    });
  }
  // v1.23.22: Power Engine (kolom AM) -> daftar centang, gaya sama dengan
  // Wilayah & Jenis Engine. Isinya mengikuti data yang sedang dimuat.
  const powerCount = {};
  for (let i = 0; i < rawData.length; i++) {
    const pw = rawData[i].powerEngine || '-';
    powerCount[pw] = (powerCount[pw] || 0) + 1;
  }
  const powerSet = [...new Set([...Object.keys(powerCount), ...filters.powerEngine])].sort((a, b) => {
    const na = parseFloat(a), nb = parseFloat(b);
    if (isFinite(na) && isFinite(nb)) return na - nb;      // urut angka: 45, 75, 130, ...
    if (isFinite(na)) return -1;
    if (isFinite(nb)) return 1;
    return a.localeCompare(b);
  });
  const powerContainer = $('#powerCheckboxes');
  if (powerContainer) {
    powerContainer.innerHTML = powerSet.map(pw=>`
    <label class="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white cursor-pointer transition">
      <input type="checkbox" value="${esc(pw)}" class="power-cb h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500">
      <span class="text-[12px] font-medium text-slate-700">${pw === '-' ? 'Tanpa data' : esc(pw) + ' hp'}</span>
      <span class="ml-auto text-[10px] font-mono text-slate-400">${formatInt(powerCount[pw] || 0)}</span>
    </label>
  `).join('') || '<div class="px-2 py-3 text-center text-[11px] text-slate-400">Tidak ada data Power Engine</div>';
    powerContainer.querySelectorAll('.power-cb').forEach(cb=>{
      cb.checked = filters.powerEngine.has(cb.value);          // pertahankan pilihan saat data diperbarui
      cb.addEventListener('change', (ev)=>{
        if (ev.target.checked) filters.powerEngine.add(ev.target.value);
        else filters.powerEngine.delete(ev.target.value);
        currentPage=1; updateAll();
      });
    });
  }
  // Dropdown tahun (dulu ada tepat setelah blok Jenis Engine; dipulihkan lagi)
  const yearsSet = [...new Set([...rawData.map(d=>String(d.date.getFullYear())), ...(filters.year === 'all' ? [] : [filters.year])])].sort();
  const yearSel = $('#filterYear');
  if (yearSel) {
    yearSel.innerHTML = '<option value="all">Semua Tahun</option>' + yearsSet.map(y=>`<option value="${y}">${y}</option>`).join('');
    yearSel.value = filters.year;
  }
}

function initFiltersUI() {
  if (rawData.length===0) return;
  if (!$('#filterStart') || !$('#wilayahCheckboxes')) return;   // HTML tak lengkap -> pakai bawaan
  const minDate = rawDataMinDate || rawData[0].date;
  const maxDate = rawDataMaxDate || rawData[rawData.length-1].date;
  $('#filterStart').value = formatDateISO(minDate);
  $('#filterEnd').value = formatDateISO(maxDate);
  filters.start = minDate;
  filters.end = maxDate;
  refreshFilterOptions();
  const yearSel = $('#filterYear');
  const shortNames = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
  function renderMonthChips() {
    const container = $('#activeMonthChips');
    if (!container) return;
    if (filters.months.size===0 && filters.year==='all') {
      container.innerHTML = '<span class="text-[10px] text-slate-400">Semua bulan & tahun</span>';
      return;
    }
    let chips = [];
    if (filters.months.size>0) {
      filters.months.forEach(m=>{
        chips.push(`<span class="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-medium text-emerald-700 ring-1 ring-emerald-200">${shortNames[m]} <button data-remove-month="${m}" class="ml-1 rounded-full hover:bg-emerald-100 px-0.5">×</button></span>`);
      });
    }
    if (filters.year!=='all') {
      chips.push(`<span class="inline-flex items-center gap-1 rounded-full bg-slate-900 px-2.5 py-1 text-[10px] font-medium text-white">${filters.year} <button data-remove-year class="ml-1 rounded-full hover:bg-slate-800 px-0.5">×</button></span>`);
    }
    container.innerHTML = chips.join('');
    container.querySelectorAll('[data-remove-month]').forEach(btn=>{
      btn.addEventListener('click', ()=>{
        const m = parseInt(btn.dataset.removeMonth);
        filters.months.delete(m);
        document.querySelectorAll('.month-btn').forEach(b=>{
          if (parseInt(b.dataset.month)===m) {
            b.classList.remove('bg-emerald-600','text-white','border-emerald-600','ring-2','ring-emerald-100');
            b.classList.add('bg-white','text-slate-600','border-slate-200');
          }
        });
        if ($('#filterMonthDropdown')) $('#filterMonthDropdown').value = 'all';
        currentPage=1; updateAll(); renderMonthChips();
      });
    });
    const rmYear = container.querySelector('[data-remove-year]');
    if (rmYear) rmYear.addEventListener('click', ()=>{
      filters.year='all';
      if ($('#filterYear')) $('#filterYear').value='all';
      currentPage=1; updateAll(); renderMonthChips();
    });
  }
  $$('.month-btn').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      const m = parseInt(btn.dataset.month);
      if (filters.months.has(m)) {
        filters.months.delete(m);
        btn.classList.remove('bg-emerald-600','text-white','border-emerald-600','ring-2','ring-emerald-100');
        btn.classList.add('bg-white','text-slate-600','border-slate-200');
      } else {
        filters.months.add(m);
        btn.classList.remove('bg-white','text-slate-600','border-slate-200');
        btn.classList.add('bg-emerald-600','text-white','border-emerald-600','ring-2','ring-emerald-100');
      }
      currentPage=1; updateAll(); renderMonthChips();
    });
  });
  const monthDropdown = $('#filterMonthDropdown');
  if (monthDropdown) {
    monthDropdown.addEventListener('change', (e)=>{
      const v = e.target.value;
      if (v==='all') {
        filters.months.clear();
        $$('.month-btn').forEach(b=>{
          b.classList.remove('bg-emerald-600','text-white','border-emerald-600','ring-2','ring-emerald-100');
          b.classList.add('bg-white','text-slate-600','border-slate-200');
        });
      } else {
        const m = parseInt(v);
        filters.months.add(m);
        document.querySelectorAll('.month-btn').forEach(b=>{
          if (parseInt(b.dataset.month)===m) {
            b.classList.remove('bg-white','text-slate-600','border-slate-200');
            b.classList.add('bg-emerald-600','text-white','border-emerald-600','ring-2','ring-emerald-100');
          }
        });
      }
      currentPage=1; updateAll(); renderMonthChips();
    });
  }
  if (yearSel) {
    yearSel.addEventListener('change', (e)=>{
      filters.year = e.target.value;
      currentPage=1; updateAll(); renderMonthChips();
    });
  }
  const btnClearMonth = $('#btnClearMonth');
  if (btnClearMonth) {
    btnClearMonth.addEventListener('click', ()=>{
      filters.months.clear();
      filters.year='all';
      $$('.month-btn').forEach(b=>{
        b.classList.remove('bg-emerald-600','text-white','border-emerald-600','ring-2','ring-emerald-100');
        b.classList.add('bg-white','text-slate-600','border-slate-200');
      });
      if ($('#filterMonthDropdown')) $('#filterMonthDropdown').value='all';
      if ($('#filterYear')) $('#filterYear').value='all';
      currentPage=1; updateAll(); renderMonthChips();
    });
  }
  // Wilayah metric & sort - fokus pemakaian & hasil rata-rata
  const wilayahMetricSel = $('#wilayahMetric');
  if (wilayahMetricSel) {
    wilayahMetricSel.addEventListener('change', (e)=>{
      wilayahMetric = e.target.value;
      $$('.wm-chip').forEach(c=>{
        const on = c.dataset.metric === wilayahMetric;
        c.className = 'wm-chip flex-shrink-0 rounded-full px-3 py-1.5 text-[11px] font-medium transition ' + (on ? 'bg-slate-900 text-white shadow-soft' : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50');
      });
      renderCharts();
    });
  }
  // Quick metric chips untuk chart wilayah
  $$('.wm-chip').forEach(chip=>{
    chip.addEventListener('click', ()=>{
      const sel = $('#wilayahMetric');
      if (sel) sel.value = chip.dataset.metric;
      wilayahMetric = chip.dataset.metric;
      $$('.wm-chip').forEach(c=>{
        const on = c.dataset.metric === wilayahMetric;
        c.className = 'wm-chip flex-shrink-0 rounded-full px-3 py-1.5 text-[11px] font-medium transition ' + (on ? 'bg-slate-900 text-white shadow-soft' : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50');
      });
      renderCharts();
    });
  });
  const wilayahSortSel = $('#wilayahSort');
  if (wilayahSortSel) {
    wilayahSortSel.addEventListener('change', (e)=>{
      wilayahSort = e.target.value;
      renderWilayahDetail();
      renderCharts();
    });
  }
  // Biaya irigasi: granularitas periode & sort wilayah
  const biayaGranSel = $('#biayaGran');
  if (biayaGranSel) {
    biayaGranSel.value = biayaGran;
    biayaGranSel.addEventListener('change', (e)=>{
      biayaGran = e.target.value;
      renderCharts();
      renderBiaya();
    });
  }
  const biayaSortSel = $('#biayaSort');
  if (biayaSortSel) {
    biayaSortSel.value = biayaSort;
    biayaSortSel.addEventListener('change', (e)=>{
      biayaSort = e.target.value;
      renderBiaya();
    });
  }
  renderMonthChips();
  // v1.23.29 — Tanggal "Dari" sesudah "Sampai" membuat dashboard kosong tanpa penjelasan
  // (semua baris tersaring keluar, dan pengguna tidak tahu mengapa). Sekarang tanggal
  // pasangannya ikut digeser agar rentangnya selalu sah, disertai pemberitahuan.
  $('#filterStart').addEventListener('change', e=>{
    filters.start = parseLocalDate(e.target.value); _tglIkutiLive = false; currentPage = 1;
    _jagaRentangTanggal('start'); updateAll();
  });
  $('#filterEnd').addEventListener('change', e=>{
    filters.end = parseLocalDate(e.target.value); _tglIkutiLive = false; currentPage = 1;
    _jagaRentangTanggal('end'); updateAll();
  });
  // v1.23.29 — Jaga agar "Dari" <= "Sampai". Bila pengguna membalik urutannya, tanggal
// pasangan digeser ke nilai yang baru dipilih sehingga hasilnya tidak pernah kosong
// tanpa sebab (dulu: 0 records + dashboard kosong, tanpa pesan apa pun).
function _jagaRentangTanggal(sumber) {
  const s = filters.start, e = filters.end;
  if (!s || !e || s.getTime() <= e.getTime()) return false;
  const elS = $('#filterStart'), elE = $('#filterEnd');
  if (sumber === 'start') {
    filters.end = new Date(s.getTime());
    if (elE) elE.value = formatDateISO(filters.end);
  } else {
    filters.start = new Date(e.getTime());
    if (elS) elS.value = formatDateISO(filters.start);
  }
  showToast(`Rentang tanggal dibetulkan — tanggal "${sumber === 'start' ? 'Sampai' : 'Dari'}" ikut digeser agar urutannya sah (Dari ≤ Sampai).`, 'info', 7000);
  return true;
}

// Kembalikan periode tanggal ke seluruh rentang data (pengganti tombol 7H/30H/90H)
  const btnRangeAll = $('#btnRangeAll');
  if (btnRangeAll) {
    btnRangeAll.addEventListener('click', ()=>{
      if (!rawData.length || !rawDataMinDate || !rawDataMaxDate) return;
      $('#filterStart').value = formatDateISO(rawDataMinDate);
      $('#filterEnd').value = formatDateISO(rawDataMaxDate);
      filters.start = rawDataMinDate; filters.end = rawDataMaxDate; _tglIkutiLive = true;
      currentPage=1; updateAll();
    });
  }
  $$('.gran-btn').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      $$('.gran-btn').forEach(b=>{ b.className='gran-btn rounded-lg px-2 py-2 text-[12px] font-medium text-slate-500 hover:text-slate-700'; });
      btn.className='gran-btn rounded-lg bg-white px-2 py-2 text-[12px] font-semibold shadow-sm text-slate-900';
      granularity = btn.dataset.gran;
      $('#solarGranLabel').textContent = granularity==='daily'?'harian':granularity==='weekly'?'mingguan':'bulanan';
      updateAll();
    });
  });
  // Debounce: tidak re-render tiap ketikan (hemat CPU di mobile)
  const onFilterSearch = debounce(e=>{ filters.search = e.target.value.trim(); currentPage=1; updateAll(); }, 220);
  $('#filterSearch').addEventListener('input', onFilterSearch);
  $('#filterSearch').addEventListener('search', onFilterSearch);
  const onTableSearch = debounce(e=>{
    const v = e.target.value.trim();
    // hindari filter 1 huruf (menghasilkan ribuan baris & re-render berat)
    filters.tableSearch = (v.length === 1) ? '' : v;
    currentPage = 1;
    renderTable();
  }, 200);
  $('#tableSearch').addEventListener('input', onTableSearch);
  $('#tableSearch').addEventListener('search', onTableSearch);
  $('#btnClearFilters').addEventListener('click', ()=>{
    filters.wilayah.clear(); filters.months.clear(); filters.year='all'; filters.jenisEngine.clear(); filters.search=''; filters.tableSearch='';
    filters.powerEngine.clear();                                   // v1.23.22
    $$('.wilayah-cb').forEach(cb=>cb.checked=false);
    $$('.jenis-cb').forEach(cb=>cb.checked=false);
    $$('.power-cb').forEach(cb=>cb.checked=false);                  // v1.23.22
    $$('.month-btn').forEach(b=>{ b.classList.remove('bg-emerald-600','text-white','border-emerald-600','ring-2','ring-emerald-100'); b.classList.add('bg-white','text-slate-600','border-slate-200'); });
    if ($('#filterYear')) $('#filterYear').value='all';
    if ($('#filterMonthDropdown')) $('#filterMonthDropdown').value='all';
    $('#filterSearch').value=''; $('#tableSearch').value='';
    if ($('#indexSearch')) $('#indexSearch').value='';
    indexSearch=''; indexJust='all'; indexPage=1;
    if ($('#indexJustifikasi')) $('#indexJustifikasi').value='all';
    const minDate = rawDataMinDate || (rawData[0] && rawData[0].date);
    const maxDate = rawDataMaxDate || (rawData[rawData.length - 1] && rawData[rawData.length - 1].date);
    if (minDate && maxDate) {
      $('#filterStart').value = formatDateISO(minDate); $('#filterEnd').value = formatDateISO(maxDate);
      filters.start = minDate; filters.end = maxDate; _tglIkutiLive = true;
    }
    currentPage=1; updateAll(); renderMonthChips();
  });
  // --- kontrol tab Waktu & Utilisasi (mode rata-rata/total) ---
  bindWaktuModeButtons();
  // --- kontrol tab Analisa Biaya (mode total / rata-rata per aktivitas / per hari) ---
  bindBiayaModeButtons();

  // --- kontrol tab Index Solar ---
  const idxSearch = $('#indexSearch');
  if (idxSearch && !idxSearch.dataset.bound) {
    idxSearch.dataset.bound = '1';
    idxSearch.addEventListener('input', debounce(e => { indexSearch = e.target.value.trim(); indexPage = 1; renderIndexSolar(); }, 220));
  }
  const idxJust = $('#indexJustifikasi');
  if (idxJust && !idxJust.dataset.bound) {
    idxJust.dataset.bound = '1';
    idxJust.addEventListener('change', e => { indexJust = e.target.value; indexPage = 1; renderIndexSolar(); });
  }
  const idxSort = $('#indexSort');
  if (idxSort && !idxSort.dataset.bound) {
    idxSort.dataset.bound = '1';
    idxSort.addEventListener('change', e => { indexSort = e.target.value; indexPage = 1; renderIndexSolar(); });
  }
  const idxPrev = $('#indexPrevPage');
  if (idxPrev && !idxPrev.dataset.bound) {
    idxPrev.dataset.bound = '1';
    idxPrev.addEventListener('click', () => { if (indexPage > 1) { indexPage--; renderIndexTable(); } });
  }
  const idxNext = $('#indexNextPage');
  if (idxNext && !idxNext.dataset.bound) {
    idxNext.dataset.bound = '1';
    idxNext.addEventListener('click', () => {
      const iv = getIndexSolarView();
      const totalPages = Math.max(1, Math.ceil(iv.rows.length / indexPageSize));
      if (indexPage < totalPages) { indexPage++; renderIndexTable(); }
    });
  }

  $('#btnPrevPage').addEventListener('click', ()=>{ if (currentPage>1){ currentPage--; renderTable(); } });
  $('#btnNextPage').addEventListener('click', ()=>{
    const totalPages = Math.max(1, Math.ceil(filteredData.length / pageSize));
    if (currentPage < totalPages) { currentPage++; renderTable(); }
  });
  const psSelect = $('#pageSizeSelect');
  if (psSelect) {
    psSelect.addEventListener('change', (e)=>{
      const newSize = parseInt(e.target.value);
      if (!isNaN(newSize) && newSize>0) {
        pageSize = newSize; currentPage = 1; renderTable();
        const info = $('#pageSizeInfo'); if (info) info.textContent = `• ${pageSize} per halaman`;
      }
    });
  }
  $$('th[data-sort]').forEach(th=>{
    th.addEventListener('click', ()=>{
      const field = th.dataset.sort;
      if (sortField===field) sortDir = sortDir==='asc'?'desc':'asc';
      else { sortField=field; sortDir='asc'; }
      renderTable();
    });
  });
  $('#btnExport').addEventListener('click', ()=>{
    const csv = buildExportCSV(filteredData);
    const blob = new Blob(['\ufeff' + csv], {type:'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href=url; a.download=`PG2-ZPAS637-${formatDateISO(new Date())}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url), 1000);
  });
  // v1.23.21: klik biasa = sync; TEKAN LAMA 1,2 detik = paksa muat ulang bersih
  // (hapus cache lokal + service worker lalu unduh ulang dari spreadsheet).
  (function () {
    const btn = $('#btnSync');
    if (!btn) return;
    let tahan = null, panjang = false;
    const mulai = () => {
      panjang = false;
      clearTimeout(tahan);
      tahan = setTimeout(() => {
        panjang = true;
        if (navigator.vibrate) { try { navigator.vibrate(30); } catch (e) {} }
        pulihkanData(true);
      }, 1200);
    };
    const selesai = () => clearTimeout(tahan);
    btn.addEventListener('pointerdown', mulai);
    btn.addEventListener('pointerup', selesai);
    btn.addEventListener('pointerleave', selesai);
    btn.addEventListener('pointercancel', selesai);
    btn.addEventListener('click', (ev) => {
      if (panjang) { ev.preventDefault(); ev.stopPropagation(); panjang = false; return; }
      loadData({ manual: true });
    });
    btn.title = 'Klik: sync • Tahan 1,2 detik: paksa muat ulang bersih';
  })();
  // Panel filter: laci penuh (mobile/tablet) atau kolom sticky (desktop)
  const btnFilters = $('#btnFilters');
  if (btnFilters && !btnFilters.dataset.bound) {
    btnFilters.dataset.bound = '1';
    btnFilters.addEventListener('click', toggleFilters);
  }
  const btnCloseFilters = $('#btnCloseFilters');
  if (btnCloseFilters && !btnCloseFilters.dataset.bound) {
    btnCloseFilters.dataset.bound = '1';
    btnCloseFilters.addEventListener('click', () => closeFilters());
  }
  const backdrop = $('#filterBackdrop');
  if (backdrop && !backdrop.dataset.bound) {
    backdrop.dataset.bound = '1';
    backdrop.addEventListener('click', () => closeFilters());
  }
  if (!window.__filterKeysBound) {
    window.__filterKeysBound = true;
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && filtersOpen()) closeFilters();       // Esc menutup laci
    });
    window.addEventListener('resize', debounce(() => {
      syncHeaderOffset();
      if (!filtersAreMobile()) closeFilters(false);                   // kembali ke desktop
    }, 200));
  }
}

// Export CSV internal (pengganti papaparse): escape kutip ganda & pemisah
const EXPORT_COLS = [
  ['R Bulan', d=>d.bulanR], ['Date', d=>formatDateISO(d.date)], ['Wilayah', d=>d.wilayah], ['Lokasi', d=>d.lokasi],
  ['Engine', d=>d.engine], ['Irigator', d=>d.irigator], ['Jenis Irigator', d=>d.jenisIrigator],
  ['Plan Time', d=>d.planTime], ['Luas Siram', d=>d.luasSiram], ['Kecepatan Rata-rata', d=>d.kecepatan],
  ['Tebal Siram', d=>d.tebalSiram], ['Prepare Time', d=>d.prepareTime], ['Operating Time', d=>d.operatingTime],
  ['Waiting Time', d=>d.waitingTime], ['Repair', d=>d.repair], ['Down Time', d=>d.downTime],
  ['Standby', d=>d.standby], ['Off Time', d=>d.offTime], ['Tot. Oper. Time', d=>d.totOperTime],
  ['Total Avail', d=>d.totalAvail], ['Total Time', d=>d.totalTime], ['% Availability', d=>d.availability],
  ['% Utilization', d=>d.utilization], ['Air', d=>d.air], ['Solar Terpakai (ltr)', d=>d.solarTerpakai],
  ['Biaya Solar (Std)', d=>d.biayaSolar], ['Biaya Upah', d=>d.biayaUpah], ['Biaya Alat', d=>d.biayaAlat],
  ['Biaya Total', d=>d.biayaTotal], ['Rp/Ha', d=>d.rpPerHa], ['Kosumsi kWh', d=>d.kwh], ['Ha/Hari', d=>d.haPerHari],
  ['Ha/Jam', d=>d.haPerJam], ['Solar Ltr/jam', d=>d.solarPerJam], ['Solar Ltr/Ha', d=>d.solarPerHa],
  ['Jenis Engine', d=>d.jenisEngine],
  ['Power Engine', d=>d.powerEngine]   // v1.23.23
];
function csvCell(v) {
  const s = (v === null || v === undefined) ? '' : String(v);
  return (s.indexOf(',') !== -1 || s.indexOf('"') !== -1 || s.indexOf('\n') !== -1 || s.indexOf(';') !== -1)
    ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function buildExportCSV(rows) {
  const parts = [EXPORT_COLS.map(c=>csvCell(c[0])).join(',')];
  for (let i = 0; i < rows.length; i++) {
    const d = rows[i], line = new Array(EXPORT_COLS.length);
    for (let j = 0; j < EXPORT_COLS.length; j++) line[j] = csvCell(EXPORT_COLS[j][1](d));
    parts.push(line.join(','));
  }
  return parts.join('\r\n');
}

// ===== UI PERINGATAN KUALITAS DATA & PUSAT AUDIT ERROR (v1.22.0) =====
let _dqToastSig = null;
let _dqActiveCat = 'all';
let _dqSearchQuery = '';

function renderDQBADGE() {
  const badge = document.getElementById('dqBadge');
  if (!badge) return;
  if (!badge.dataset.bound) { badge.dataset.bound = '1'; badge.addEventListener('click', openDQPanel); }
  const total = dqRingkasan ? dqRingkasan.total : 0;
  if (!total) { badge.classList.add('hidden'); badge.classList.remove('inline-flex'); return; }
  badge.classList.remove('hidden'); badge.classList.add('inline-flex');
  const t = document.getElementById('dqBadgeText');
  // v1.23.17: teks panjang membuat badge meluber di HP (142x19 px, menabrak tombol Sync).
  // Di layar sempit cukup angka + kata pendek; rincian tetap ada di panel audit.
  if (t) {
    const sempit = window.matchMedia ? window.matchMedia('(max-width: 639.98px)').matches : window.innerWidth < 640;
    t.textContent = sempit ? formatInt(total) + ' error' : formatInt(total) + ' data janggal / error';
  }
  try {
    const rincian = [];
    if (dqRingkasan.rumus && dqRingkasan.rumus.total) rincian.push(`${formatInt(dqRingkasan.rumus.total)} rumus kosong`);
    if (dqRingkasan.kosong && dqRingkasan.kosong.total) rincian.push(`${formatInt(dqRingkasan.kosong.total)} kolom kosong`);
    let totTitik = 0;
    for (const s of Object.keys(dqRingkasan.sheet || {})) totTitik += dqRingkasan.sheet[s].total || 0;
    if (totTitik > 0) rincian.push(`${formatInt(totTitik)} nilai titik`);
    if (dqRingkasan.luar && dqRingkasan.luar.total) rincian.push(`${formatInt(dqRingkasan.luar.total)} di luar batas`);
    badge.title = `Audit Kualitas Data: ${formatInt(total)} data error / janggal (${rincian.join(', ')}). Seluruh data telah di-autoheal oleh dashboard. Klik untuk rincian & rekomendasi perbaikan sheet.`;
  } catch (e) {}
  refreshIcons();

  // Banner di Tab Data jika ada
  const dbBanner = document.getElementById('dataTabAuditBanner');
  const dbCount = document.getElementById('dataTabAuditCount');
  if (dbBanner && dbCount) {
    dbCount.textContent = `${formatInt(total)} isu data`;
    dbBanner.classList.remove('hidden');
    dbBanner.classList.add('flex');
    const openBtn = document.getElementById('btnOpenAuditModal');
    if (openBtn && !openBtn.dataset.bound) {
      openBtn.dataset.bound = '1';
      openBtn.addEventListener('click', openDQPanel);
    }
    const repairBtn = document.getElementById('btnRepairFromBanner');
    if (repairBtn && !repairBtn.dataset.bound) {
      repairBtn.dataset.bound = '1';
      repairBtn.addEventListener('click', () => bukaRepairPanel());
    }
  }
}

function closeDQPanel() { const ov = document.getElementById('dqOverlay'); if (ov) ov.classList.add('hidden'); }

function copyDQIssues() {
  if (!dqRingkasan || !dqRingkasan.issues || !dqRingkasan.issues.length) return;
  const issues = dqRingkasan.issues;
  let md = `# LAPORAN AUDIT KUALITAS DATA SPREADSHEET PG2\n`;
  md += `Waktu Audit: ${new Date().toLocaleString('id-ID')}\n`;
  md += `Total Temuan: ${issues.length} data error / janggal (Seluruhnya telah di-autoheal oleh dashboard)\n\n`;
  md += `| No | Sheet | Sel | Kolom | Kategori | Kesalahan | Nilai di Sheet | Status Dashboard | Rekomendasi PIC Spreadsheet |\n`;
  md += `|:--:|:-----:|:---:|:-----:|:--------:|:----------|:--------------:|:-----------------|:----------------------------|\n`;
  issues.forEach((iss, i) => {
    md += `| ${i + 1} | ${iss.sheet} | ${iss.huruf}${iss.baris} | ${iss.kolom} (${iss.huruf}) | ${iss.tipeLabel} | ${iss.kesalahan.replace(/\|/g, '/')} | ${iss.nilai} | ${iss.autoHealedDesc.replace(/\|/g, '/')} | ${iss.rekomendasi.replace(/\|/g, '/')} |\n`;
  });
  md += `\n*Catatan: Nilai-nilai di atas telah otomatis dinormalisasi / di-autoheal oleh engine dashboard PG2 Irrigation sehingga seluruh metrik KPI, chart, dan analisa biaya tetap 100% akurat.*`;

  const fallbackCopy = (text, count) => {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast(`Daftar ${count} error berhasil disalin ke clipboard!`, 'success', 4000);
    } catch (e) {
      showToast('Gagal menyalin otomatis, silakan unduh file CSV.', 'error', 4000);
    }
    ta.remove();
  };

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(md).then(() => {
      showToast(`Daftar ${issues.length} error berhasil disalin ke clipboard! Siap dikirim ke operator sheet.`, 'success', 4000);
    }).catch(() => fallbackCopy(md, issues.length));
  } else {
    fallbackCopy(md, issues.length);
  }
}

function downloadDQCsv() {
  if (!dqRingkasan || !dqRingkasan.issues || !dqRingkasan.issues.length) return;
  const issues = dqRingkasan.issues;
  const headers = ['No', 'Sheet', 'Baris', 'Kolom', 'Huruf Kolom', 'Sel', 'Kategori', 'Nilai Aktual', 'Kesalahan', 'Auto Healing Dashboard', 'Rekomendasi PIC Sheet', 'Konteks'];
  const escCsv = (v) => {
    const s = String(v == null ? '' : v);
    if (s.includes('"') || s.includes(',') || s.includes('\n')) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  };
  let csv = headers.join(',') + '\n';
  issues.forEach((iss, i) => {
    csv += [
      i + 1,
      escCsv(iss.sheet),
      iss.baris,
      escCsv(iss.kolom),
      iss.huruf,
      `${iss.huruf}${iss.baris}`,
      escCsv(iss.tipeLabel),
      escCsv(iss.nilai),
      escCsv(iss.kesalahan),
      escCsv(iss.autoHealedDesc),
      escCsv(iss.rekomendasi),
      escCsv(iss.konteks)
    ].join(',') + '\n';
  });
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Audit-Kualitas-Data-PG2-${formatDateISO(new Date())}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  showToast('File audit CSV berhasil diunduh.', 'success', 3000);
}

function renderDQCards(container, cat, query) {
  if (!container || !dqRingkasan) return;
  const issues = dqRingkasan.issues || [];
  const q = (query || '').toLowerCase().trim();
  const filtered = issues.filter(iss => {
    if (cat !== 'all' && iss.tipe !== cat) return false;
    if (q) {
      const matchBaris = String(iss.baris).indexOf(q) !== -1;
      const matchKolom = (iss.kolom || '').toLowerCase().indexOf(q) !== -1;
      const matchHuruf = (iss.huruf || '').toLowerCase() === q;
      const matchKonteks = (iss.konteks || '').toLowerCase().indexOf(q) !== -1;
      const matchKet = (iss.kesalahan || '').toLowerCase().indexOf(q) !== -1;
      const matchSheet = (iss.sheet || '').toLowerCase().indexOf(q) !== -1;
      return matchBaris || matchKolom || matchHuruf || matchKonteks || matchKet || matchSheet;
    }
    return true;
  });

  if (!filtered.length) {
    container.innerHTML = `<div class="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 py-12 text-center text-[12px] text-slate-500">
      <i data-lucide="check-circle" class="mx-auto mb-2 h-6 w-6 text-emerald-500 opacity-60"></i>
      Tidak ada data error yang cocok dengan filter atau kata kunci "${esc(query || cat)}".
    </div>`;
    refreshIcons();
    return;
  }

  const tulisAngka = (v) => (Math.round(v) === v ? formatInt(v) : formatNumber(v, 2));

  let html = '';
  filtered.forEach((iss) => {
    const isOutlier = iss.tipe === 'luar';
    const isRumus = iss.tipe === 'rumus';
    const isKosong = iss.tipe === 'kosong';
    const borderCls = isRumus ? 'border-rose-200/80 bg-rose-50/40' : (isKosong ? 'border-amber-200/80 bg-amber-50/40' : (isOutlier ? 'border-purple-200/80 bg-purple-50/40' : 'border-orange-200/80 bg-orange-50/40'));
    const badgeColor = isRumus ? 'bg-rose-100 text-rose-800' : (isKosong ? 'bg-amber-100 text-amber-800' : (isOutlier ? 'bg-purple-100 text-purple-800' : 'bg-orange-100 text-orange-800'));

    html += `<div class="rounded-xl border ${borderCls} p-3.5 shadow-xs transition hover:shadow-soft">
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/60 pb-2">
        <div class="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <span class="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">Sheet ${esc(iss.sheet)}</span>
          <span class="text-slate-300">•</span>
          <span class="text-[12px] text-slate-700">Kolom <span class="font-mono font-bold text-slate-900">${esc(iss.huruf)}</span> <span class="text-slate-500">(${esc(iss.kolom)})</span></span>
          <span class="text-slate-300">•</span>
          <span class="font-mono text-[11px] font-semibold text-slate-700">Sel ${esc(iss.huruf)}${iss.baris}</span>
        </div>
        <div class="flex items-center gap-1.5">
          <span class="rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${badgeColor}">${esc(iss.tipeLabel)}</span>
          <span class="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">🛡️ Auto-healed</span>
        </div>
      </div>
      <div class="mt-2.5 space-y-2 text-[11px]">
        <div class="leading-relaxed text-slate-700">
          <span class="font-semibold text-slate-900">Kesalahan:</span> ${esc(iss.kesalahan)}
        </div>
        <div class="text-slate-600">
          <span class="font-semibold text-slate-800">Contoh:</span> <span class="font-mono font-bold text-rose-700">${esc(String(iss.nilai))}</span> (baris ${iss.baris}${iss.konteks ? ' • ' + esc(iss.konteks) : ''})
        </div>
        ${iss.batas ? `<div class="leading-relaxed text-slate-600"><span class="font-semibold text-slate-800">Batas wajar:</span> ${formatInt(iss.batas[0])}&ndash;${formatInt(iss.batas[1])}. Nilai terdeteksi: <span class="font-mono font-bold text-rose-700">${esc(tulisAngka(iss.nilai))}</span>.</div>` : ''}
        <div class="rounded-lg border border-emerald-200/70 bg-emerald-50/80 p-2 text-emerald-950">
          <div class="font-bold flex items-center gap-1 text-emerald-900"><i data-lucide="shield-check" class="h-3.5 w-3.5 text-emerald-600"></i> Auto-healing Dashboard:</div>
          <div class="mt-0.5 leading-relaxed text-emerald-900/90">${esc(iss.autoHealedDesc)}</div>
        </div>
        <div class="rounded-lg border border-indigo-200/70 bg-indigo-50/80 p-2 text-indigo-950">
          <div class="font-bold flex items-center gap-1 text-indigo-900"><i data-lucide="wrench" class="h-3.5 w-3.5 text-indigo-600"></i> Rekomendasi Perbaikan PIC Sheet:</div>
          <div class="mt-0.5 font-mono text-[11px] leading-relaxed text-indigo-950 select-all font-semibold">${esc(iss.rekomendasi)}</div>
        </div>
      </div>
    </div>`;
  });

  container.innerHTML = html;
  refreshIcons();
}

function openDQPanel() {
  if (!dqRingkasan || !dqRingkasan.total) return;
  let ov = document.getElementById('dqOverlay');
  if (!ov) {
    ov = document.createElement('div');
    ov.id = 'dqOverlay';
    ov.className = 'fixed inset-0 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-sm';
    ov.style.zIndex = '70';
    ov.innerHTML = `
      <div class="flex w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl ring-1 ring-slate-900/10" style="max-height: 88vh;" role="dialog" aria-modal="true" aria-label="Audit Kualitas Data & Error Spreadsheet">
        <div class="flex items-start justify-between gap-4 border-b border-slate-100 bg-slate-50/70 px-5 py-4">
          <div class="flex items-start gap-3">
            <div class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 ring-1 ring-amber-500/20">
              <i data-lucide="shield-alert" class="h-5 w-5"></i>
            </div>
            <div>
              <div class="flex items-center gap-2">
                <h2 class="text-[15px] font-bold text-slate-900">Pusat Notifikasi & Audit Kualitas Data</h2>
                <span id="dqModalHeaderBadge" class="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">0 Isu</span>
              </div>
              <p class="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                Pemeriksaan otomatis sel kosong, rumus yang belum dihitung, format angka tidak sesuai, dan anomali nilai. Seluruh data otomatis di-<b>Autoheal</b> oleh dashboard agar analisa &amp; biaya tetap akurat.
              </p>
            </div>
          </div>
          <button id="dqClose" type="button" aria-label="Tutup" class="rounded-full p-2 text-slate-400 transition hover:bg-slate-200/60 hover:text-slate-700">
            <i data-lucide="x" class="h-4 w-4"></i>
          </button>
        </div>

        <div id="dqSummaryGrid" class="grid grid-cols-2 gap-2 border-b border-slate-100 bg-white p-3.5 sm:grid-cols-4 sm:gap-3"></div>

        <div class="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-100 bg-slate-50/50 px-5 py-2.5">
          <div id="dqCategoryTabs" class="flex flex-wrap items-center gap-1.5"></div>
          <div class="flex items-center gap-2">
            <div class="relative">
              <i data-lucide="search" class="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"></i>
              <input id="dqSearchInput" type="text" placeholder="Cari baris, kolom, engine..." class="h-8 w-44 rounded-full border border-slate-200 bg-white pl-8 pr-3 text-[11px] outline-none transition focus:border-amber-400 focus:ring-2 focus:ring-amber-100 sm:w-56">
            </div>
            <button id="dqCopyBtn" type="button" title="Salin seluruh daftar error format Markdown" class="inline-flex h-8 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 text-[11px] font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 active:scale-95">
              <i data-lucide="copy" class="h-3.5 w-3.5 text-slate-500"></i>
              <span>Salin</span>
            </button>
            <button id="dqDownloadBtn" type="button" title="Unduh laporan audit (.csv)" class="inline-flex h-8 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 text-[11px] font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 active:scale-95">
              <i data-lucide="download" class="h-3.5 w-3.5 text-slate-500"></i>
              <span>CSV</span>
            </button>
            <button id="dqRepairBtn" type="button" title="Pindai spreadsheet lalu perbaiki sel data error secara otomatis" class="inline-flex h-8 items-center gap-1.5 rounded-full bg-amber-600 px-3 text-[11px] font-bold text-white shadow-xs transition hover:bg-amber-700 active:scale-95">
              <i data-lucide="wrench" class="h-3.5 w-3.5"></i>
              <span>Repair</span>
            </button>
            <button id="dqRepairConsoleBtn" type="button" title="Buka konsol perbaikan penuh di tab baru" class="inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 shadow-xs transition hover:bg-slate-50 active:scale-95">
              <i data-lucide="external-link" class="h-3.5 w-3.5"></i>
            </button>
          </div>
        </div>

        <div id="dqBody" class="flex-1 overflow-y-auto px-5 py-4" style="max-height: 52vh;"></div>

        <div class="flex items-center justify-between border-t border-slate-100 bg-slate-50/80 px-5 py-2.5 text-[11px] text-slate-500">
          <div class="flex items-center gap-2">
            <span class="inline-flex h-2 w-2 rounded-full bg-emerald-500"></span>
            <span>Perbaikan pada spreadsheet akan langsung tersinkronisasi saat tombol <b>Sync Now</b> ditekan.</span>
          </div>
          <button id="dqFooterClose" type="button" class="rounded-full bg-slate-900 px-4 py-1 text-[11px] font-medium text-white transition hover:bg-slate-800">Tutup</button>
        </div>
      </div>
    `;
    document.body.appendChild(ov);
    document.getElementById('dqClose').addEventListener('click', closeDQPanel);
    const fc = document.getElementById('dqFooterClose');
    if (fc) fc.addEventListener('click', closeDQPanel);
    ov.addEventListener('click', (e) => { if (e.target === ov) closeDQPanel(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDQPanel(); });

    document.getElementById('dqCopyBtn').addEventListener('click', copyDQIssues);
    document.getElementById('dqDownloadBtn').addEventListener('click', downloadDQCsv);
    document.getElementById('dqRepairBtn').addEventListener('click', () => bukaRepairPanel());
    const rcBtn = document.getElementById('dqRepairConsoleBtn');
    if (rcBtn) rcBtn.addEventListener('click', bukaKonsolRepair);
    document.getElementById('dqSearchInput').addEventListener('input', debounce((e) => {
      _dqSearchQuery = e.target.value.trim();
      const cont = document.getElementById('dqCardsContainer');
      renderDQCards(cont, _dqActiveCat, _dqSearchQuery);
    }, 180));
  }

  // Isi summary grid
  const nRumus = (dqRingkasan.rumus && dqRingkasan.rumus.total) || 0;
  const nKosong = (dqRingkasan.kosong && dqRingkasan.kosong.total) || 0;
  let nTitik = 0;
  for (const s of Object.keys(dqRingkasan.sheet || {})) nTitik += dqRingkasan.sheet[s].total || 0;
  const nFormat = ((dqRingkasan.format && dqRingkasan.format.total) || 0) + nTitik;
  const nLuar = (dqRingkasan.luar && dqRingkasan.luar.total) || 0;
  const nTot = dqRingkasan.total || 0;

  const hb = document.getElementById('dqModalHeaderBadge');
  if (hb) hb.textContent = `${formatInt(nTot)} Isu`;

  const sg = document.getElementById('dqSummaryGrid');
  if (sg) {
    sg.innerHTML = `
      <div class="rounded-xl border border-rose-200/70 bg-rose-50/50 p-2.5">
        <div class="flex items-center justify-between"><span class="text-[10px] font-bold uppercase tracking-wider text-rose-700">Rumus Kosong</span><span class="rounded-full bg-rose-200/80 px-1.5 py-0.2 font-mono text-[10px] font-bold text-rose-900">${formatInt(nRumus)}</span></div>
        <div class="mt-1 text-[13px] font-extrabold text-slate-900">${formatInt(nRumus)} sel</div>
        <div class="text-[10px] text-slate-500">Formula tidak ada di sheet</div>
      </div>
      <div class="rounded-xl border border-amber-200/70 bg-amber-50/50 p-2.5">
        <div class="flex items-center justify-between"><span class="text-[10px] font-bold uppercase tracking-wider text-amber-700">Kolom Kosong</span><span class="rounded-full bg-amber-200/80 px-1.5 py-0.2 font-mono text-[10px] font-bold text-amber-900">${formatInt(nKosong)}</span></div>
        <div class="mt-1 text-[13px] font-extrabold text-slate-900">${formatInt(nKosong)} sel</div>
        <div class="text-[10px] text-slate-500">Data wajib belum diisi</div>
      </div>
      <div class="rounded-xl border border-orange-200/70 bg-orange-50/50 p-2.5">
        <div class="flex items-center justify-between"><span class="text-[10px] font-bold uppercase tracking-wider text-orange-700">Format Angka</span><span class="rounded-full bg-orange-200/80 px-1.5 py-0.2 font-mono text-[10px] font-bold text-orange-900">${formatInt(nFormat)}</span></div>
        <div class="mt-1 text-[13px] font-extrabold text-slate-900">${formatInt(nFormat)} sel</div>
        <div class="text-[10px] text-slate-500">Titik desimal / teks / #VAL</div>
      </div>
      <div class="rounded-xl border border-purple-200/70 bg-purple-50/50 p-2.5">
        <div class="flex items-center justify-between"><span class="text-[10px] font-bold uppercase tracking-wider text-purple-700">Di Luar Batas</span><span class="rounded-full bg-purple-200/80 px-1.5 py-0.2 font-mono text-[10px] font-bold text-purple-900">${formatInt(nLuar)}</span></div>
        <div class="mt-1 text-[13px] font-extrabold text-slate-900">${formatInt(nLuar)} sel</div>
        <div class="text-[10px] text-slate-500">Anomali nilai operasional</div>
      </div>
    `;
  }

  // Isi category tabs
  const ct = document.getElementById('dqCategoryTabs');
  if (ct) {
    const cats = [
      { id: 'all', label: `Semua (${formatInt(nTot)})` },
      { id: 'rumus', label: `Rumus Kosong (${formatInt(nRumus)})` },
      { id: 'kosong', label: `Kolom Kosong (${formatInt(nKosong)})` },
      { id: 'format', label: `Format Angka (${formatInt(nFormat)})` },
      { id: 'luar', label: `Di Luar Batas (${formatInt(nLuar)})` }
    ];
    ct.innerHTML = cats.map(c => `
      <button type="button" data-cat="${c.id}" class="dq-tab-btn rounded-full px-2.5 py-1 text-[11px] font-medium transition ${c.id === _dqActiveCat ? 'bg-slate-900 text-white shadow-xs' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'}">
        ${c.label}
      </button>
    `).join('');
    ct.querySelectorAll('.dq-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        _dqActiveCat = btn.dataset.cat;
        ct.querySelectorAll('.dq-tab-btn').forEach(b => {
          const active = b.dataset.cat === _dqActiveCat;
          b.className = `dq-tab-btn rounded-full px-2.5 py-1 text-[11px] font-medium transition ${active ? 'bg-slate-900 text-white shadow-xs' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'}`;
        });
        const cont = document.getElementById('dqCardsContainer');
        renderDQCards(cont, _dqActiveCat, _dqSearchQuery);
      });
    });
  }

  // Bangun kontainer di dalam dqBody
  const body = document.getElementById('dqBody');
  const rincianParts = [];
  if (nRumus) rincianParts.push(`${formatInt(nRumus)} rumus kosong`);
  if (nKosong) rincianParts.push(`${formatInt(nKosong)} kolom wajib kosong`);
  if (nTitik) rincianParts.push(`${formatInt(nTitik)} nilai titik`);
  if (nLuar) rincianParts.push(`${formatInt(nLuar)} di luar batas wajar`);

  let bodyHtml = `
    <div class="mb-4 rounded-xl border border-amber-200/80 bg-amber-50/60 p-4 shadow-xs">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="text-[13px] font-bold text-slate-900">Sheet ZPAS637 &bull; ${formatInt(nTot)} data bermasalah terdeteksi</span>
        <span class="rounded-full bg-emerald-100 px-2.5 py-0.5 font-mono text-[10px] font-bold text-emerald-800">100% Auto-healed di Dashboard</span>
      </div>
      <div class="mt-1 text-[11px] text-slate-600 leading-relaxed">
        ${rincianParts.join(' • ')}. Seluruh nilai telah dipulihkan otomatis sehingga metrik tetap akurat. Klik tombol <b>Salin</b> untuk membagikan daftar sel yang perlu diperbaiki ke PIC spreadsheet.
      </div>
    </div>
    <div id="dqCardsContainer" class="space-y-3"></div>
  `;
  body.innerHTML = bodyHtml;

  const cont = document.getElementById('dqCardsContainer');
  renderDQCards(cont, _dqActiveCat, _dqSearchQuery);

  ov.classList.remove('hidden');
  refreshIcons();
}

function _dqSetelahParse(fromCache, awal) {
  renderDQBADGE();
  if (!dqRingkasan || !dqRingkasan.total) { _dqToastSig = '0'; return; }
  const sig = dqRingkasan.total + '|' + Object.keys(dqRingkasan.sheet).map(s => s + ':' + dqRingkasan.sheet[s].total).join(',') + '|' + ((dqRingkasan.luar && dqRingkasan.luar.total) || 0) + '|' + ((dqRingkasan.rumus && dqRingkasan.rumus.total) || 0) + '|' + ((dqRingkasan.kosong && dqRingkasan.kosong.total) || 0);
  if (sig === _dqToastSig) return;   // temuan sama -> jangan toast berulang
  _dqToastSig = sig;
  if (!fromCache || awal) {
    const parts = [];
    if (dqRingkasan.rumus && dqRingkasan.rumus.total) parts.push(`${formatInt(dqRingkasan.rumus.total)} rumus kosong`);
    if (dqRingkasan.kosong && dqRingkasan.kosong.total) parts.push(`${formatInt(dqRingkasan.kosong.total)} kolom kosong`);
    let totTitik = 0;
    for (const s of Object.keys(dqRingkasan.sheet || {})) totTitik += dqRingkasan.sheet[s].total || 0;
    if (totTitik > 0) parts.push(`${formatInt(totTitik)} nilai titik`);
    if (dqRingkasan.luar && dqRingkasan.luar.total) parts.push(`${formatInt(dqRingkasan.luar.total)} di luar batas`);
    showToast(`Pusat Audit Data: Ditemukan ${formatInt(dqRingkasan.total)} data error / janggal (${parts.join(', ')}). Seluruh data telah di-autoheal oleh dashboard. Klik badge header untuk detail perbaikan sheet.`, 'warn', 10000, {
      aksi: [
        { label: 'Repair spreadsheet', ikon: 'wrench', run: () => bukaRepairPanel() },
        { label: 'Lihat rincian', ikon: 'clipboard-list', run: () => openDQPanel() }
      ]
    });
  }
}

// Notifikasi ringan (tidak menutupi dashboard seperti overlay error)
// opts.aksi = [{ label, ikon, run }] -> tombol tindakan cepat di dalam toast
function showToast(message, type = 'info', ms = 6000, opts) {
  let host = $('#toastHost');
  if (!host) {
    host = document.createElement('div');
    host.id = 'toastHost';
    // v1.23.17: pointer-events-none pada wadah + pointer-events-auto pada tiap toast.
    // Sebelumnya wadah setinggi 251px (33% layar HP) menangkap sentuhan sehingga konten
    // di bawahnya tidak bisa diklik, meski tombolnya hanya memakai sebagian area.
    host.className = 'pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(92vw,380px)] flex-col gap-2';
    document.body.appendChild(host);
  }
  // Saat panel (audit/repair) terbuka, geser notifikasi ke bawah agar tombol
  // panel tidak tertutup. Panel memakai max-height 88vh dan rata tengah.
  const panelTerbuka = ['repairOverlay', 'dqOverlay'].some((id) => {
    const el = document.getElementById(id);
    return el && !el.classList.contains('hidden') && el.style.display !== 'none';
  });
  host.style.bottom = panelTerbuka ? '8px' : '';
  // Toast informatif panjang di HP menutupi 33% layar dan tidak hilang sendiri.
  // Batasi tinggi tiap toast + beri batas jumlah agar konten selalu terlihat.
  // v1.23.20: 2 notifikasi sekaligus (dulu 3) supaya tidak menumpuk menutupi layar.
  // Notifikasi lama (mis. "sync gagal" yang sudah tidak relevan) dibuang lebih dulu.
  while (host.children.length >= 2) host.removeChild(host.firstElementChild);
  const styles = {
    info:    { bg:'bg-slate-900',  icon:'info' },
    success: { bg:'bg-emerald-600',icon:'check-circle-2' },
    warn:    { bg:'bg-amber-500',  icon:'alert-triangle' },
    error:   { bg:'bg-red-600',    icon:'alert-octagon' }
  }[type] || { bg:'bg-slate-900', icon:'info' };
  const el = document.createElement('div');
  el.className = `${styles.bg} pointer-events-auto flex items-start gap-2.5 rounded-2xl px-4 py-3 text-[12px] font-medium text-white shadow-soft-lg opacity-0 transition-opacity duration-300`;
  // v1.23.20: pesan panjang di HP membuat notifikasi setinggi 180-240px (30-40%
  // layar) sehingga menutupi KPI. Di HP teks dipotong ke 2 baris dan bisa
  // dibuka-tutup dengan mengetuk teksnya; teks utuh tetap ada di DOM.
  el.innerHTML = `<i data-lucide="${styles.icon}" class="mt-0.5 h-4 w-4 flex-shrink-0"></i>`
    + `<span class="js-toast-teks cursor-pointer leading-relaxed" title="Ketuk untuk lihat seluruh pesan"></span>`
    + `<button type="button" class="js-toast-tutup -mr-1.5 -mt-1 ml-0.5 inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-white/70 transition hover:bg-white/15 hover:text-white" aria-label="Tutup notifikasi">&times;</button>`;
  el.querySelector('.js-toast-teks').textContent = message;
  el.querySelector('.js-toast-tutup').addEventListener('click', () => {
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 350);
  });
  host.appendChild(el);
  refreshIcons();
  requestAnimationFrame(()=>{ el.style.opacity = '1'; });

  // Ketuk teks = buka/tutup seluruh pesan (HP). Klik juga menghentikan hitung
  // mundur otomatis supaya pesan panjang sempat dibaca.
  const spanTeks = el.querySelector('.js-toast-teks');
  spanTeks.addEventListener('click', () => {
    const terbuka = spanTeks.classList.toggle('is-buka');
    if (terbuka) el.dataset.hover = '1'; else delete el.dataset.hover;
  });

  // Tombol tindakan (mis. Repair) di dalam notifikasi
  const aksi = (opts && opts.aksi) || null;
  let sisaMs = ms;
  if (aksi && aksi.length) {
    const bar = document.createElement('div');
    bar.className = 'mt-2.5 flex flex-wrap items-center gap-1.5';
    aksi.forEach((a) => {
      const b = document.createElement('button');
      b.type = 'button';
      // v1.23.17: 25px terlalu kecil untuk jari; dinaikkan ke 36px (HP) / 32px (desktop).
      b.className = 'inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-[11px] font-bold text-slate-900 shadow-xs transition hover:bg-slate-100 active:scale-95 sm:min-h-[32px]';
      b.innerHTML = `<i data-lucide="${a.ikon || 'wrench'}" class="h-3.5 w-3.5"></i><span></span>`;
      b.querySelector('span').textContent = a.label;
      b.addEventListener('click', () => {
        el.style.opacity = '0';
        setTimeout(() => el.remove(), 300);
        try { a.run(); } catch (e) { console.error('[toast] aksi gagal', e); }
      });
      bar.appendChild(b);
    });
    const tutup = document.createElement('button');
    tutup.type = 'button';
    tutup.className = 'ml-auto inline-flex min-h-[36px] min-w-[44px] items-center justify-center rounded-full px-2 py-1 text-[11px] font-semibold text-white/70 transition hover:text-white sm:min-h-[32px]';
    tutup.textContent = 'Nanti';
    tutup.addEventListener('click', () => { el.style.opacity = '0'; setTimeout(() => el.remove(), 350); });
    bar.appendChild(tutup);
    el.appendChild(bar);
    el.style.pointerEvents = 'auto';
    sisaMs = Math.max(ms, 15000);   // beri waktu membaca & menekan
    el.addEventListener('mouseenter', () => { el.dataset.hover = '1'; });
    el.addEventListener('mouseleave', () => { delete el.dataset.hover; });
    refreshIcons();
  }

  setTimeout(()=>{ if (el.dataset.hover === '1') return; el.style.opacity = '0'; setTimeout(()=> el.remove(), 350); }, sisaMs);
}

function setSyncLabel(ts, fromCache) {
  const el = $('#lastSync'); if (!el) return;
  const jam = new Date(ts).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  // v1.23.21: data contoh harus diberi label 'contoh' walau dimuat dari cache lokal,
  // supaya tidak tertukar dengan data spreadsheet sungguhan.
  const src = dataSource === 'sample' ? 'contoh' : (dataSource === 'supabase' ? (fromCache ? 'Supabase cache' : 'Supabase') : (fromCache ? 'cache' : 'live'));
  // v1.23.21: sertakan TANGGAL DATA TERAKHIR. Dulu label hanya "Sync 13.05 • 19.273
  // records" sehingga pengguna tidak tahu sampai tanggal berapa data yang tampil.
  const tgl = rawDataMaxDate
    ? ' • s.d. ' + rawDataMaxDate.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }).replace(/\./g, '')
    : '';
  el.textContent = `Sync ${jam} • ${formatInt(rawData.length)} records${tgl} • ${src}`;
  el.title = `Terakhir ambil data: ${new Date(ts).toLocaleString('id-ID')}`;
}

// v1.15.0 — samakan rentang tanggal dengan ujung data live (paling awal s.d.
// paling terbaru). Hanya berjalan dalam mode mengikuti; pilihan manual pengguna
// tidak pernah diubah (sync hanya menarik data, bukan me-reset filter).
function _ikutiRentangLive() {
  if (!_tglIkutiLive || !rawData.length || !rawDataMinDate || !rawDataMaxDate) return;
  const elS = $('#filterStart'), elE = $('#filterEnd');
  const lo = rawDataMinDate, hi = rawDataMaxDate;
  if (!filters.start || filters.start.getTime() !== lo.getTime() || !filters.end || filters.end.getTime() !== hi.getTime()) {
    filters.start = lo; filters.end = hi;
    if (elS) elS.value = formatDateISO(lo);
    if (elE) elE.value = formatDateISO(hi);
  }
}

// v1.23.21 — Pemulihan mandiri untuk kasus "sudah sync tapi tanggal tidak berubah".
// Penyebab yang mungkin: payload lama tersimpan di Cache Storage, app.js/index.html
// versi lawas masih dipegang service worker, atau localStorage menyimpan meta basi.
// Diuji: setelah pemulihan, dashboard memakai data terbaru dari spreadsheet.
async function pulihkanData(manual = true) {
  if (isSyncing) return;
  try {
    // 1) hapus payload data + cache shell (BUKAN localStorage preferensi pengguna)
    try {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith('pg2-data') || n.startsWith('pg2-irrigation') || n.startsWith('pg2-runtime')).map((n) => caches.delete(n)));
    } catch (e) { console.debug('[pulih] hapus cache gagal', e && e.message); }
    await clearSupabaseSnapshotCache();
    // 2) lepas service worker lama supaya berkas terbaru benar-benar diambil
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    } catch (e) {}
    // 3) meta sync lama dibuang agar unduhan penuh benar-benar dijalankan
    try { localStorage.removeItem(META_KEY); } catch (e) {}
    appliedSig = '';
    showToast('Cache lokal dibersihkan — mengunduh data terbaru dari spreadsheet…', 'info', 5000);
    await loadData({ manual: true });
  } catch (e) {
    showToast('Pemulihan gagal: ' + (e && e.message ? e.message : 'tidak diketahui'), 'error', 7000);
  }
}

// Terapkan payload ke dashboard: parse (sekali) + filter + render tab aktif// Terapkan payload ke dashboard: parse (sekali) + filter + render tab aktif
function applyPayload(payload, { fromCache = false } = {}) {
  const t0 = performance.now();
  const _awal = rawData.length === 0;
  dqRingkasan = null;   // dihitung ulang tiap parse (peringatan kualitas data)
  let rows;
  if (payload.csv) { rows = buildRows(payload.csv, payload.dates, payload.exact); payload.csv = null; payload.dates = null; payload.exact = null; }
  else { rows = parseGvizJSON(payload.json); payload.json = null; }
  if (!rows.length) throw new Error('Tidak ada baris data yang bisa dibaca (periksa kolom Date/Wilayah pada sheet)');
  rows.sort((a, b) => a.date - b.date);
  rawData = rows;
  rawDataMinDate = rawData[0].date;
  rawDataMaxDate = rawData[rawData.length - 1].date;
  // sheet Index Solar (opsional: kalau gagal, dashboard utama tetap jalan)
  if (payload.index) {
    try { indexData = parseIndexSolar(payload.index); indexVersion++; }
    catch (e) { console.warn('[index solar] gagal parse', e); }
  }
  payload.index = null;
  appliedSig = payload.sig;
  _dqSetelahParse(fromCache, _awal);
  if (!filtersUIReady) { initFiltersUI(); initTabNav(); filtersUIReady = true; }
  else refreshFilterOptions();
  lastMeta = { sig: payload.sig, ts: payload.ts, rows: rows.length, probe: payload.probe || null, fullTs: payload.ts };
  writeMeta(lastMeta);
  _ikutiRentangLive();   // v1.15.0: default selalu awal–akhir data live; pilihan manual tak tersentuh
  applyFilters();
  updateTicker();
  safeRender('insights', renderInsights);
  renderTab(currentTab);
  $('#rowCount').textContent = `${formatInt(filteredData.length)} / ${formatInt(rawData.length)} records`;
  setSyncLabel(payload.ts, fromCache);
  console.debug('[data] siap dalam', Math.round(performance.now() - t0), 'ms (', fromCache ? 'cache' : 'jaringan', ')');
}

// Kalau kolom "Date" di sheet tidak lagi di kolom B, ambil ulang overlay tanggal memakai huruf
// kolom yang benar (dibaca dari header CSV) supaya dashboard tidak jatuh ke data contoh.
async function fixDatesColumn(payload) {
  if (!payload || !payload.csv) return;
  const letter = csvDateLetter(payload.csv);
  if (letter) { try { localStorage.setItem('pg2-datecol', letter); } catch (e) {} }
  if (!letter || letter === DATE_COL) return;
  payload.datesKey = datesUrlFor(letter);
  const t = await fetchText(payload.datesKey).catch(() => null);
  if (t) { payload.dates = t; console.warn('[data] kolom Date ada di kolom ' + letter + ' (bukan ' + DATE_COL + ') — overlay tanggal disesuaikan'); }
}

// Adapter Supabase -> bentuk CSV lama agar parser, audit kualitas, dan model KPI tetap dipakai.
const SUPABASE_ACTIVITIES_TABLE = 'irrigation_activities';
const SUPABASE_INDEX_TABLE = 'solar_index';
const SUPABASE_PAGE_SIZE = 1000;
const SUPABASE_PAGE_CONCURRENCY = 4;
const SUPABASE_CACHE_DB = 'pg2-supabase-snapshot-v1';
const SUPABASE_CACHE_STORE = 'snapshots';
// v2 ignores pre-fix CSV caches that serialized numeric JSON with decimal dots.
const SUPABASE_CACHE_KEY = 'latest-v2';
function openSupabaseCache() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('indexeddb_unavailable'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(SUPABASE_CACHE_DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SUPABASE_CACHE_STORE)) db.createObjectStore(SUPABASE_CACHE_STORE, { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('indexeddb_open_failed'));
    request.onblocked = () => reject(new Error('indexeddb_open_blocked'));
  });
}
async function readSupabaseSnapshotCache() {
  const db = await openSupabaseCache();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SUPABASE_CACHE_STORE, 'readonly');
    const request = tx.objectStore(SUPABASE_CACHE_STORE).get(SUPABASE_CACHE_KEY);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error || new Error('indexeddb_read_failed'));
    tx.oncomplete = () => db.close();
    tx.onerror = () => { db.close(); reject(tx.error || new Error('indexeddb_read_failed')); };
  });
}
async function writeSupabaseSnapshotCache(entry) {
  const db = await openSupabaseCache();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SUPABASE_CACHE_STORE, 'readwrite');
    const store = tx.objectStore(SUPABASE_CACHE_STORE);
    const current = store.get(SUPABASE_CACHE_KEY);
    current.onsuccess = () => {
      if (current.result?.ts > entry.ts) return; // don't let a slower tab replace a newer snapshot
      store.put({ ...entry, key: SUPABASE_CACHE_KEY, cachedAt: Date.now() });
    };
    current.onerror = () => tx.abort();
    tx.oncomplete = () => { db.close(); resolve(true); };
    tx.onerror = () => { db.close(); reject(tx.error || new Error('indexeddb_write_failed')); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error('indexeddb_write_aborted')); };
  });
}
async function clearSupabaseSnapshotCache() {
  try {
    const db = await openSupabaseCache();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(SUPABASE_CACHE_STORE, 'readwrite');
      tx.objectStore(SUPABASE_CACHE_STORE).clear();
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error || new Error('indexeddb_clear_failed'));
    });
    db.close();
  } catch (error) { console.debug('[supabase-cache] clear skipped', error?.message || error); }
}
function csvSerializeValue(value) {
  if (value === null || value === undefined) return '';
  const text = String(value);
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}
// Supabase returns numeric JSON values, while the legacy CSV parser expects the
// spreadsheet's id-ID decimal convention. Keep decimal numbers comma-formatted so
// toNumFast does not mistake them for malformed sheet text or parse them as thousands.
const SUPABASE_NUMBER_FORMAT = new Intl.NumberFormat('id-ID', { useGrouping: false, maximumSignificantDigits: 17 });
function csvSerializeSupabaseValue(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const text = String(value);
    // Preserve the exact shortest JS representation for ordinary values; use Intl
    // only for exponent notation, which the legacy parser does not understand.
    value = /[eE]/.test(text) ? SUPABASE_NUMBER_FORMAT.format(value) : text.replace('.', ',');
  }
  return csvSerializeValue(value);
}
function isoToUsDate(value) {
  const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[2]}/${m[3]}/${m[1]}` : (value || '');
}
async function fetchSupabasePage(table, snapshotId, startRowNumber) {
  const startedAt = performance.now();
  const url = new URL(`${SUPABASE_URL}/rest/v1/${table}`);
  const columns = table === SUPABASE_ACTIVITIES_TABLE
    ? 'source_row_number,month_label,activity_date,wilayah,lokasi,engine_code,irigator_code,jenis_irigator,plan_time_hours,area_ha,average_speed,spray_thickness,prepare_hours,operating_hours,waiting_hours,repair_hours,down_hours,standby_hours,off_hours,total_operating_hours,total_available_hours,total_time_hours,availability_pct,utilization_pct,water_m3,diesel_liters,diesel_cost,labor_cost,equipment_cost,total_cost,cost_per_ha,kwh,ha_per_day,ha_per_hour,diesel_liters_per_hour,diesel_liters_per_ha,jenis_engine,source_lokasi,source_irigator,power_engine'
    : 'source_row_number,engine_code,jenis_engine,activity_date,wilayah,lokasi,irigator_code,jenis_irigator,diesel_liters,operating_hours,liters_per_hour_sheet,calibration_liters_per_hour,justification_sheet,deviation_liters_per_hour_sheet,difference_text,reason_text';
  url.searchParams.set('select', columns);
  url.searchParams.set('order', 'source_row_number.asc');
  url.searchParams.set('source_snapshot_id', `eq.${snapshotId}`);
  // Use indexed key ranges instead of OFFSET: large offsets on this computed view time out.
  url.searchParams.append('source_row_number', `gte.${startRowNumber}`);
  url.searchParams.append('source_row_number', `lt.${startRowNumber + SUPABASE_PAGE_SIZE}`);
  url.searchParams.set('limit', String(SUPABASE_PAGE_SIZE));
  let response;
  try {
    response = await fetch(url, {
      cache: 'no-store',
      headers: supabaseHeaders({ Accept: 'application/json' }),
      signal: AbortSignal.timeout ? AbortSignal.timeout(45000) : undefined
    });
  } catch (error) {
    console.error('[supabase-load] page request failed', { table, snapshotId, startRowNumber, elapsedMs: Math.round(performance.now() - startedAt), error: error?.message || String(error) });
    throw error;
  }
  if (!response.ok) {
    let detail = null;
    try { detail = await response.clone().json(); } catch (e) {}
    console.error('[supabase-load] page response failed', { table, snapshotId, startRowNumber, status: response.status, code: detail?.code || null, message: String(detail?.message || '').slice(0, 180), elapsedMs: Math.round(performance.now() - startedAt) });
    throw new Error(`Supabase ${table}: HTTP ${response.status}${detail?.code ? ` (${detail.code})` : ''}`);
  }
  const page = await response.json();
  if (!Array.isArray(page)) throw new Error(`Respons Supabase ${table} tidak valid`);
  console.debug('[supabase-load] page', { table, startRowNumber, rows: page.length, elapsedMs: Math.round(performance.now() - startedAt) });
  return page;
}
async function fetchSupabaseTable(table, snapshotId) {
  const all = [];
  let pageIndex = 0;
  // Source row numbers are assigned sequentially when a full snapshot is staged.
  // Key ranges use the composite (snapshot_id, source_row_number) index and avoid
  // the increasingly expensive OFFSET scan that timed out around page 7.
  let page = await fetchSupabasePage(table, snapshotId, 2);
  all.push(...page);
  if (page.length < SUPABASE_PAGE_SIZE) return all;
  pageIndex++;

  // Immutable snapshot ranges are disjoint, so adjacent ranges remain safe in parallel.
  while (page.length === SUPABASE_PAGE_SIZE) {
    const starts = Array.from({ length: SUPABASE_PAGE_CONCURRENCY }, (_, i) => 2 + (pageIndex + i) * SUPABASE_PAGE_SIZE);
    const pages = await Promise.all(starts.map((startRow) => fetchSupabasePage(table, snapshotId, startRow)));
    for (let i = 0; i < pages.length; i++) {
      page = pages[i];
      all.push(...page);
      pageIndex++;
      if (page.length < SUPABASE_PAGE_SIZE) return all;
    }
  }
  return all;
}
async function fetchSupabaseSyncStatus() {
  const startedAt = performance.now();
  const url = `${SUPABASE_URL}/rest/v1/irrigation_sync_status?select=*&limit=1`;
  const response = await fetch(url, { cache: 'no-store', headers: supabaseHeaders({ Accept: 'application/json' }), signal: AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined });
  if (!response.ok) {
    let detail = null;
    try { detail = await response.clone().json(); } catch (e) {}
    console.error('[supabase-load] status response failed', {
      status: response.status, code: detail?.code || null,
      message: String(detail?.message || '').slice(0, 180),
      elapsedMs: Math.round(performance.now() - startedAt)
    });
    throw new Error(`Status Supabase: HTTP ${response.status}${detail?.code ? ` (${detail.code})` : ''}`);
  }
  const rows = await response.json();
  console.debug('[supabase-load] status', { elapsedMs: Math.round(performance.now() - startedAt) });
  return Array.isArray(rows) ? rows[0] || null : null;
}
async function fetchSupabaseSummary(snapshotId) {
  const url = new URL(`${SUPABASE_URL}/rest/v1/irrigation_dashboard_summary`);
  url.searchParams.set('select', '*');
  url.searchParams.set('source_snapshot_id', `eq.${snapshotId}`);
  url.searchParams.set('limit', '1');
  const response = await fetch(url, { cache: 'no-store', headers: supabaseHeaders({ Accept: 'application/json' }), signal: AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined });
  if (!response.ok) throw new Error(`Ringkasan Supabase: HTTP ${response.status}`);
  const rows = await response.json();
  return Array.isArray(rows) ? rows[0] || null : null;
}
function showSupabaseLoadSummary(summary) {
  const target = document.querySelector('[data-load-summary]');
  if (!target || !summary) return;
  target.textContent = `${formatInt(Number(summary.activity_count) || 0)} aktivitas · ${formatNumber(Number(summary.total_area_ha) || 0, 2)} Ha · ${formatInt(Number(summary.total_diesel_liters) || 0)} L solar. Memuat detail…`;
  target.classList.remove('hidden');
}
function activitiesToCsv(items) {
  const columns = [
    ['R Bulan','month_label'],['Date','activity_date'],['Wilayah','wilayah'],['Lokasi','lokasi'],['Engine','engine_code'],
    ['Irigator','irigator_code'],['Jenis Irigator','jenis_irigator'],['Plan Time','plan_time_hours'],['Luas Siram','area_ha'],
    ['Kecepatan Rata-rata','average_speed'],['Tebal Siram','spray_thickness'],['Prepare Time','prepare_hours'],
    ['Operating Time','operating_hours'],['Waiting Time','waiting_hours'],['Repair','repair_hours'],['Down Time','down_hours'],
    ['Standby','standby_hours'],['Off Time','off_hours'],['Tot, Oper, Time','total_operating_hours'],['Total Avail','total_available_hours'],
    ['Total Time','total_time_hours'],['% Availability','availability_pct'],['% Utilization','utilization_pct'],['Air','water_m3'],
    ['Solar Terpakai (ltr)','diesel_liters'],['Biaya Solar (Std)','diesel_cost'],['Biaya Upah','labor_cost'],['Biaya Alat','equipment_cost'],
    ['Biaya Total','total_cost'],['Rp/Ha','cost_per_ha'],['Kosumsi kWh','kwh'],['Ha/Hari','ha_per_day'],['Ha/Jam','ha_per_hour'],
    ['Ltr/Jam','diesel_liters_per_hour'],['Ltr/Ha','diesel_liters_per_ha'],['Jenis Engine','jenis_engine'],['R Lokasi','source_lokasi'],
    ['R Irigator','source_irigator'],['Power Engine','power_engine']
  ];
  return [columns.map(([label]) => csvSerializeValue(label)).join(','), ...items.map(row => columns.map(([, key]) => csvSerializeSupabaseValue(row[key])).join(','))].join('\n');
}
function solarIndexToCsv(items) {
  const columns = [
    ['Kode Engine','engine_code'],['Jenis Engine','jenis_engine'],['Tanggal Siram','activity_date'],['Wilayah','wilayah'],
    ['Lokasi','lokasi'],['Kode Irrigator','irigator_code'],['Jenis Irrigator','jenis_irigator'],['Pemakaian Solar','diesel_liters'],
    ['Jam Operaton','operating_hours'],['Liter/jam','liters_per_hour_sheet'],['Kalibrasi','calibration_liters_per_hour'],
    ['Justifikasi','justification_sheet'],['Deviasi L/jam','deviation_liters_per_hour_sheet'],['Selisih','difference_text'],['Reason','reason_text']
  ];
  return [columns.map(([label]) => csvSerializeValue(label)).join(','), ...items.map(row => columns.map(([, key]) => {
    const value = key === 'activity_date' ? isoToUsDate(row[key]) : row[key];
    return csvSerializeSupabaseValue(value);
  }).join(','))].join('\n');
}
async function triggerSupabaseSync() {
  const response = await fetch(`${SUPABASE_URL}/functions/v1/irrigation-sync`, {
    method: 'POST', cache: 'no-store',
    headers: supabaseHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ trigger: 'manual' }),
    signal: AbortSignal.timeout ? AbortSignal.timeout(150000) : undefined
  });
  let result = {};
  try { result = await response.json(); } catch (e) {}
  if (response.status === 429 || response.status === 409) {
    const sisa = Math.max(1, Math.ceil(Number(result.retry_after_seconds || 300) / 60));
    showToast(response.status === 429 ? `Sync dibatasi. Coba lagi sekitar ${sisa} menit.` : 'Sync sedang berjalan. Dashboard memuat snapshot terakhir.', 'warn', 6500);
    return { accepted: false, result };
  }
  if (!response.ok || result.status !== 'promoted') throw new Error(`Sync Supabase gagal (${result.error_code || response.status})`);
  const durasi = Number(result.timings_ms?.total);
  const durasiLabel = Number.isFinite(durasi) && durasi > 0 ? ` dalam ${(durasi / 1000).toFixed(1)} dtk` : '';
  showToast(`Sync selesai${durasiLabel} — ${formatInt(Number(result.activity_rows) || 0)} aktivitas diperbarui`, 'success', 5000);
  return { accepted: true, result };
}
async function loadDataFromSupabase({ manual = false, silent = false } = {}) {
  if (isSyncing) { if (manual) showToast('Sinkronisasi sedang berjalan…', 'info', 2500); return; }
  isSyncing = true;
  const loadStartedAt = performance.now();
  const first = rawData.length === 0;
  const overlay = $('#loadingOverlay');
  if (first && !silent && overlay) overlay.style.display = 'flex';
  const btn = manual ? $('#btnSync') : null;
  if (btn) { btn.innerHTML = '<i data-lucide="loader-2" class="h-4 w-4 animate-spin"></i> Syncing'; refreshIcons(); }
  let usedSnapshotCache = false;
  try {
    // Warm the UI from the last good local snapshot while the status request checks for a newer ID.
    if (first && !manual) {
      try {
        const cached = await readSupabaseSnapshotCache();
        if (cached?.activityCsv && cached?.signature && rawData.length === 0) {
          dataSource = 'supabase';
          applyPayload({ csv: cached.activityCsv, dates: null, exact: null, index: cached.indexCsv || null, sig: cached.signature, ts: cached.ts || Date.now() }, { fromCache: true });
          usedSnapshotCache = true;
          console.info('[supabase-load] restored last-good snapshot from IndexedDB', { rows: rawData.length, elapsedMs: Math.round(performance.now() - loadStartedAt) });
        }
      } catch (cacheError) {
        console.warn('[supabase-cache] restore failed; fetching from network', cacheError?.message || cacheError);
      }
    }
    if (manual) {
      // Tombol hanya memicu backend; Sheets tetap sumber utama dan browser tidak punya kredensial tulis.
      try { await triggerSupabaseSync(); }
      catch (syncError) { showToast(esc(syncError.message || 'Sync gagal') + ' — memuat snapshot Supabase terakhir', 'warn', 7000); }
    }
    const status = await fetchSupabaseSyncStatus();
    if (!status?.active_activity_snapshot_id || !status?.active_index_snapshot_id) throw new Error('Snapshot Supabase belum tersedia');
    const activitySnapshot = status.active_activity_snapshot_id;
    const indexSnapshot = status.active_index_snapshot_id;
    const signature = `supabase:${activitySnapshot}:${indexSnapshot}`;
    dataSource = 'supabase';
    // The 5-minute heartbeat only checks for a new promoted snapshot. Avoid downloading
    // ~20k unchanged rows again when both active snapshot IDs are identical.
    if (signature === appliedSig && rawData.length) {
      setSyncLabel(status?.last_success_at ? new Date(status.last_success_at).getTime() : Date.now(), usedSnapshotCache);
      console.info('[supabase-load] unchanged snapshot; skipped row downloads', { signature, elapsedMs: Math.round(performance.now() - loadStartedAt) });
      return;
    }
    // Fetch the compact server-side rollup first so the loading overlay can show true snapshot totals.
    fetchSupabaseSummary(activitySnapshot)
      .then((summary) => { if (first && overlay) showSupabaseLoadSummary(summary); })
      .catch((summaryError) => { console.warn('[supabase-summary] unavailable; continuing with detail rows', summaryError?.message || summaryError); });
    // Pin both tables to the status snapshot IDs so parallel pagination cannot mix runs.
    const [activities, solarIndex] = await Promise.all([
      fetchSupabaseTable(SUPABASE_ACTIVITIES_TABLE, activitySnapshot),
      fetchSupabaseTable(SUPABASE_INDEX_TABLE, indexSnapshot)
    ]);
    if (!activities.length) throw new Error('Snapshot Supabase belum tersedia');
    const activityCsv = activitiesToCsv(activities);
    const indexCsv = solarIndex.length ? solarIndexToCsv(solarIndex) : null;
    const timestamp = status?.last_success_at ? new Date(status.last_success_at).getTime() : Date.now();
    applyPayload({ csv: activityCsv, dates: null, exact: null, index: indexCsv, sig: signature, ts: timestamp });
    // Cache only a fully parsed/promoted snapshot. Storage failure must not block the live UI.
    writeSupabaseSnapshotCache({ signature, activitySnapshot, indexSnapshot, activityCsv, indexCsv, ts: timestamp })
      .catch((cacheError) => console.warn('[supabase-cache] write failed', cacheError?.message || cacheError));
    console.info('[supabase-load] snapshot loaded', { signature, activityRows: activities.length, indexRows: solarIndex.length, elapsedMs: Math.round(performance.now() - loadStartedAt) });
    if (!first && !silent && !manual) showToast(`Snapshot Supabase diperbarui — ${formatInt(rawData.length)} records`, 'success', 4000);
  } catch (error) {
    console.error('[supabase-load] failed', { elapsedMs: Math.round(performance.now() - loadStartedAt), message: error?.message || String(error), name: error?.name || 'Error' });
    if (first && rawData.length === 0) {
      try {
        const [csv, indexCsv] = await Promise.all([fetchText(SAMPLE_URL), fetchText(SAMPLE_INDEX_URL).catch(() => null)]);
        dataSource = 'sample';
        applyPayload({ csv, dates: null, exact: null, index: indexCsv, sig: 'sample', ts: Date.now() }, { fromCache: true });
        showToast(`Supabase gagal dimuat (${esc(error.message || 'jaringan')}). Data contoh ditampilkan.`, 'warn', 12000);
      } catch (sampleError) {
        if (overlay) {
          overlay.style.display = 'flex';
          overlay.innerHTML = `<div class="text-center p-6 max-w-[420px]"><div class="mt-4 text-[13px] font-medium text-slate-900">Gagal memuat data Supabase</div><div class="mt-1 text-[11px] text-slate-500">${esc(error.message || 'Supabase tidak dapat dihubungi')}</div><button id="btnRetryLoadSupabase" class="mt-4 rounded-full bg-slate-900 px-4 py-2 text-[12px] font-medium text-white">Coba lagi</button></div>`;
          const retry = $('#btnRetryLoadSupabase');
          if (retry) retry.addEventListener('click', () => loadData({ manual: true }));
        }
      }
    } else {
      showToast(`Snapshot Supabase belum diperbarui (${esc(error.message || 'jaringan')}). Data terakhir tetap ditampilkan.`, 'warn', 9000);
    }
  } finally {
    isSyncing = false;
    if (overlay && rawData.length) overlay.style.display = 'none';
    if (btn) { btn.innerHTML = '<i data-lucide="refresh-cw" class="h-4 w-4"></i> Sync'; refreshIcons(); }
  }
}

async function loadData(opts = {}) {
  const parsedOpts = (typeof opts === 'boolean') ? { manual: opts } : opts;
  if (DATA_BACKEND === 'supabase') return loadDataFromSupabase(parsedOpts);
  const { manual = false, silent = false } = parsedOpts;
  if (isSyncing) {                     // hindari dua unduhan spreadsheet bersamaan
    if (manual) showToast('Sinkronisasi sedang berjalan…', 'info', 2500);
    return;
  }
  isSyncing = true;
  const first = rawData.length === 0;
  const overlay = $('#loadingOverlay');
  if (overlay && first && !silent) overlay.style.display = 'flex';
  if (manual) {
    const btn = $('#btnSync');
    if (btn) { btn.innerHTML = '<i data-lucide="loader-2" class="h-4 w-4 animate-spin"></i> Syncing'; refreshIcons(); }
  }
  try {
    const firstLoad = (rawData.length === 0);
    // v1.23.21: beri tahu pengguna bila unduhan lama. Dulu layar hanya diam di
    // "Syncing..." tanpa keterangan sehingga terlihat seperti macet.
    if (manual) {
      clearTimeout(loadData._lama);
      loadData._lama = setTimeout(() => {
        if (isSyncing) showToast('Masih mengunduh data spreadsheet (jaringan lambat)…', 'info', 6000);
      }, 12000);
    }
    // Probe ringan: mulai paralel sejak awal. Sync otomatis melewati unduhan penuh bila
    // probe sama; sync manual tetap mengunduh tapi menyimpan probe agar sync otomatis
    // berikutnya bisa melewati unduhan (v1.9.0: dulu probe manual = null).
    _pendingProbe = null;
    let probePromise = firstLoad ? null : fetchProbeSig(dateLetter());
    if (!firstLoad && !manual) {
      try {
        const probe = await probePromise;
        probePromise = null;
        const meta = readMeta();
        if (probe) {
          _pendingProbe = probe;
          if (dataSource === 'live' && meta && meta.probe === probe && (Date.now() - (meta.fullTs || 0)) < FULL_REFRESH_MS) {
            // Probe hanya memeriksa sebagian data; jangan tampilkan sebagai unduhan penuh baru.
            setSyncLabel(meta.fullTs || meta.ts, false);
            syncFailures = 0;   // probe berhasil = endpoint reachable
            console.debug('[sync] probe sama — unduhan penuh dilewati');
            return;
          }
        }
      } catch (e) { /* abaikan — lanjut unduhan penuh */ }
    }
    // Mulai unduhan dari jaringan lebih dulu, lalu baca cache secara paralel:
    // mana pun yang siap duluan langsung dipakai (tidak saling menunggu).
    const netPromise = fetchPayload();
    // v1.23.28 — Cegah "Uncaught (in promise) TypeError: Failed to fetch" di konsol saat
    // offline. Unduhan jaringan dimulai lebih dulu agar paralel dengan baca cache, tetapi
    // baru ditunggu beberapa baris kemudian; bila gagal sebelum sempat ditunggu, promise
    // itu dilaporkan sebagai unhandled rejection. catch() kosong menyenyapkan laporan itu
    // tanpa mengubah nilai yang diterima `await netPromise` di bawah.
    netPromise.catch(() => {});
    if (first) {
      try {
        const tCache = performance.now();
        const cached = await fetchPayload({ preferCache: true });
        console.debug('[data] cache dibaca dalam', Math.round(performance.now() - tCache), 'ms');
        // hanya dipakai kalau memang belum ada data tampil (jangan menimpa data jaringan yang lebih baru)
        if (cached && cached.fromCache && rawData.length === 0) {
          dataSource = 'cache';
          applyPayload(cached, { fromCache: true });
          overlay.style.display = 'none';
        }
      } catch (e) { console.debug('cache tidak tersedia', e); }
    }
    // 2) Data terbaru dari spreadsheet
    const payload = await netPromise;
    if (probePromise) { try { _pendingProbe = await probePromise; } catch (e) {} probePromise = null; }
    await fixDatesColumn(payload);
    if (payload.csv) payload.sig = payloadSignature(payload.csv, payload.dates, payload.index, payload.exact);
    const changed = payload.sig !== appliedSig;
    if (changed) {
      dataSource = 'live';
      payload.probe = _pendingProbe;
      // Jangan timpa cache sehat dengan payload yang gagal divalidasi/parse.
      const savedPayload = { ...payload };
      applyPayload(payload);
      if (savedPayload.csv) { cachePut(CSV_URL, savedPayload.csv); if (savedPayload.dates) cachePut(savedPayload.datesKey || DATES_URL, savedPayload.dates); }
      if (savedPayload.index) cachePut(INDEX_URL, savedPayload.index);
      if (savedPayload.exact) cachePut(EXACT_URL, savedPayload.exact);
      if (!first && !silent) showToast(`Data diperbarui — ${formatInt(rawData.length)} records`, 'success');
    } else {
      // Isi sama persis — fetch penuh berhasil, jadi sumber kini live.
      dataSource = 'live';
      try {
        const m = readMeta();
        if (m) { m.ts = Date.now(); m.fullTs = Date.now(); if (_pendingProbe) m.probe = _pendingProbe; writeMeta(m); lastMeta = m; }
      } catch (e) {}
      setSyncLabel(Date.now(), false);
      if (manual) {
        // v1.23.21: banyak kasus "sudah sync tapi tanggal tidak berubah" ternyata
        // berasal dari berkas/cache lokal yang basi, bukan dari spreadsheet.
        // Beri satu tombol pemulihan supaya tidak perlu minta bantuan teknis.
        showToast(`Data di spreadsheet sama dengan yang tampil (${formatInt(rawData.length)} records). Kalau seharusnya lebih baru, bersihkan cache lokal.`, 'info', 9000, {
          aksi: [{ label: 'Muat ulang bersih', ikon: 'rotate-cw', run: () => pulihkanData(true) }]
        });
      }
    }
    syncFailures = 0;
  } catch (e) {
    console.error('[sync]', e);
    syncFailures++;
    if (first && rawData.length === 0) {
      // belum ada data sama sekali -> coba file contoh lokal
      try {
        const [txt, idxTxt] = await Promise.all([
          fetchText(SAMPLE_URL),
          fetchText(SAMPLE_INDEX_URL).catch(() => null)
        ]);
        dataSource = 'sample';
        applyPayload({ csv: txt, dates: null, index: idxTxt, sig: 'sample', ts: Date.now() }, { fromCache: true });
        showToast('Live sync gagal — memakai data contoh (offline)', 'warn', 9000);
        syncFailures = 0;
      } catch (e2) {
        overlay.innerHTML = `<div class="text-center p-6 max-w-[420px]"><div class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600"><i data-lucide="alert-triangle" class="h-6 w-6"></i></div><div class="mt-4 text-[13px] font-medium text-slate-900">Gagal memuat data</div><div class="mt-1 text-[11px] text-slate-500">${esc(e.message || 'Tidak dapat menghubungi Google Sheets')}</div><button id="btnRetryLoad" class="mt-4 rounded-full bg-slate-900 px-4 py-2 text-[12px] font-medium text-white">Coba lagi</button></div>`;
        refreshIcons();
        const rb = $('#btnRetryLoad');
        if (rb) rb.addEventListener('click', () => loadData({ manual: true }));
      }
    } else if (first) {
      // v1.16.0: cache sudah tampil tapi jaringan gagal -> pertahankan data tersimpan
      try { const m = readMeta(); if (m) setSyncLabel(m.ts || Date.now(), true); } catch (_e) {}
      showToast('Offline — menampilkan data tersimpan terakhir', 'warn', 6000);
    } else if (rawData.length === 0) {
      // v1.23.21: BELUM ADA DATA SAMA SEKARL dan file contoh juga tidak tersedia.
      // Dulu cabang ini tidak ada: layar tetap kosong tanpa pesan apa pun dan
      // tombol Sync kembali diam, sehingga tampak "tidak terjadi apa-apa".
      const alasan = e && e.message ? esc(e.message) : 'jaringan';
      overlay.style.display = 'flex';
      overlay.innerHTML = `<div class="text-center p-6 max-w-[420px]"><div class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600"><i data-lucide="alert-triangle" class="h-6 w-6"></i></div>`
        + `<div class="mt-4 text-[13px] font-medium text-slate-900">Gagal memuat data</div>`
        + `<div class="mt-1 text-[11px] text-slate-500">Tidak dapat menghubungi Google Sheets (${alasan}). Periksa koneksi lalu coba lagi.</div>`
        + `<button id="btnRetryLoad2" class="mt-4 rounded-full bg-slate-900 px-4 py-2 text-[12px] font-medium text-white">Coba lagi</button></div>`;
      refreshIcons();
      const rb2 = $('#btnRetryLoad2');
      if (rb2) rb2.addEventListener('click', () => { overlay.style.display = 'none'; loadData({ manual: true }); });
      showToast(`Sync gagal (${alasan}) — data belum bisa dimuat`, 'error', 9000);
    } else {
      // sudah ada data tampil -> jangan tutupi dashboard, cukup beri tahu
      // (jadwal ulang ditangani di finally agar tidak ganda)
      showToast(`Sinkron gagal (${esc(e.message || 'jaringan')}) — mencoba lagi otomatis`, 'warn', 7000);
    }
  } finally {
    isSyncing = false;
    clearTimeout(loadData._lama);
    // Jaga agar sync otomatis BERULANG tiap 5 menit (dulu: timer tidak pernah dipasang ulang
    // setelah sync pertama sehingga auto-sync mati total). Gagal = backoff progresif.
    try { scheduleSync(syncFailures > 0); } catch (e) {}
    if (overlay && rawData.length) overlay.style.display = 'none';
    if (manual) {
      const btn = $('#btnSync');
      if (btn) { btn.innerHTML = '<i data-lucide="refresh-cw" class="h-4 w-4"></i> Sync'; refreshIcons(); }
    }
  }
}

// Penjadwalan sync: normal 5 menit, atau backoff progresif saat gagal
function scheduleSync(isRetry = false) {
  if (syncTimer) clearTimeout(syncTimer);
  const delay = isRetry ? Math.min(30000 * Math.pow(2, Math.max(0, syncFailures - 1)), AUTO_SYNC_MS) : AUTO_SYNC_MS;
  syncTimer = setTimeout(() => { if (document.visibilityState === 'visible' || isRetry) loadData({ silent: true }); else scheduleSync(); }, delay);
}

// ============================================================
// REPAIR SPREADSHEET (v1.23.0)
// Tombol Repair pada notifikasi data error menjalankan alur:
//   1. kumpulkan sel yang AMAN diperbaiki dari hasil audit dashboard
//   2. minta konfirmasi (tinjau daftar sel + nilai/rumus barunya)
//   3. kirim ke Apps Script Web App (RepairAll.gs) -> menulis ke spreadsheet
//   4. verifikasi hasil, lalu Sync Now otomatis agar dashboard ikut berubah
// Penulisan ke spreadsheet TIDAK pernah dilakukan dari JavaScript publik;
// kode tulis hanya ada di Apps Script yang berjalan sebagai pemilik sheet.
// ============================================================

// URL deployment Web App (Deploy -> Manage deployments -> Web app /exec)
// v1.23.2: deployment Web App diperbarui (URL /exec berubah setiap kali deploy ulang)
const REPAIR_ENDPOINT = 'https://script.google.com/macros/s/AKfycbzbYiFhvPaQ3cDUgVyNqtX5HqY1EG7Spsfto_AaSvAf39ZLCfw76JDBIUmpflaUE6g5/exec';
const REPAIR_PAGE_URL = REPAIR_ENDPOINT;                 // konsol penuh di tab baru
// Harus sama dengan CFG.TOKEN pada RepairAll.gs
const REPAIR_TOKEN = 'pg2-repair-2026';
const REPAIR_TIMEOUT_MS = 150000;  // v1.23.25: pindai ~48-58 dtk + tulis + verifikasi + log
// v1.23.24: build Apps Script terendah yang mengenali perbaikan Wilayah di luar blok sampel.
// Diperiksa dari respons "preview" agar build lama TIDAK tampil seolah semua beres.
const REPAIR_BUILD_MIN = 'b18';

const REPAIR_TIPE = {
  rumus:   { label: 'Rumus Kosong',   ikon: 'sigma',        cls: 'bg-rose-100 text-rose-800' },
  error:   { label: 'Sel Error',      ikon: 'alert-octagon', cls: 'bg-rose-100 text-rose-800' },
  nilai:   { label: 'Nilai Kosong',   ikon: 'calculator',   cls: 'bg-amber-100 text-amber-800' },
  wilayah: { label: 'Wilayah Kosong', ikon: 'map-pin',      cls: 'bg-amber-100 text-amber-800' },
  format:  { label: 'Format Angka',   ikon: 'type',         cls: 'bg-orange-100 text-orange-800' }
};

let _repairBusy = false;
let _repairKunciTerapkan = false;   // v1.23.24: build server terlalu lama -> tombol Terapkan dikunci
let _repairJumlahSiap = 0;          // v1.23.28: jumlah sel siap tulis dari pratinjau terakhir
let _repairHasil = null;   // hasil apply terakhir (untuk panel audit)

/* ---------------------------------------------------------- */
/* 1. Kumpulkan rencana perbaikan dari hasil audit dashboard    */
/* ---------------------------------------------------------- */

/**
 * Mengubah daftar isu audit (dqRingkasan.issues) menjadi rencana perbaikan yang
 * bisa dikirim ke Apps Script. Setiap item wajib punya "nilaiBaru" yang pasti —
 * isu tanpa nilai pasti tidak ikut, sesuai prinsip tidak menebak data.
 */
function kumpulkanRencanaRepair() {
  const issues = (dqRingkasan && dqRingkasan.issues) || [];
  const peta = new Map();   // kunci sel -> item rencana

  for (const iss of issues) {
    const kunci = `${iss.sheet}!${iss.huruf}${iss.baris}`;
    if (!iss.huruf || iss.huruf === '?' || !iss.baris) continue;
    if (peta.has(kunci)) continue;

    let item = null;

    if (iss.tipe === 'format' && iss.autoHealed && /^\d+[,.]\d+$/.test(String(iss.nilai).trim())) {
      // label otomatis berisi nilai baru setelah "=": "... = 21,08 L/jam"
      const m = String(iss.autoHealed).match(/=\s*(-?\d+(?:[.,]\d+)?)\s*([A-Za-z%]*)\s*$/);
      if (m) {
        const baru = Number(String(m[1]).replace('.', '').replace(',', '.'));
        if (isFinite(baru) && baru !== Number(iss.nilai)) {
          item = {
            kunci, sheet: iss.sheet, baris: iss.baris, huruf: iss.huruf, kolom: iss.kolom,
            tipe: 'format', mode: 'value', nilaiSekarang: iss.nilai,
            nilaiBaru: String(baru), alasan: 'Teks angka dijadikan angka murni (dashboard sudah membaca ' + formatAngkaRepair(baru) + ').'
          };
        }
      }
    }

    if (!item && iss.tipe === 'kosong' && iss.kolom === 'Wilayah' && iss.autoHealed && /"([^"]+)"/.test(String(iss.autoHealed))) {
      const m = String(iss.autoHealed).match(/"([^"]+)"/);
      item = {
        kunci, sheet: iss.sheet, baris: iss.baris, huruf: iss.huruf, kolom: iss.kolom,
        tipe: 'wilayah', mode: 'value', nilaiSekarang: '',
        nilaiBaru: m[1], alasan: 'Wilayah diturunkan dari riwayat lokasi petak (sama dengan auto-heal dashboard).'
      };
    }

    if (item) peta.set(kunci, item);
  }
  return Array.from(peta.values());
}

function formatAngkaRepair(n) {
  return new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(n);
}

/* ---------------------------------------------------------- */
/* 2. Panggilan ke Apps Script                                  */
/* ---------------------------------------------------------- */

function repairUrl(aksi) {
  return REPAIR_ENDPOINT + (REPAIR_ENDPOINT.indexOf('?') === -1 ? '?' : '&') + 'action=' + aksi;
}

/**
 * Alamat GET dengan token di QUERY STRING.
 * b10: POST ke Apps Script dibalas 302 ke script.googleusercontent.com. Body POST tidak
 * selalu ikut melewati redirect -> token dan action HILANG, dan server menjawab
 * "Permintaan tidak membawa token". Parameter di URL tidak mengalami masalah ini.
 */
function repairUrlGet(aksi, keys) {
  const q = new URLSearchParams({ action: aksi, token: REPAIR_TOKEN });
  if (keys && keys.length) q.set('keys', keys.join('|'));
  return REPAIR_ENDPOINT + '?' + q.toString();
}

/** Panggil Apps Script. Baca-saja memakai GET dulu; tulis (apply) memakai POST dulu. */
async function panggilRepair(aksi, keys) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REPAIR_TIMEOUT_MS);

  const viaGet = () => fetch(repairUrlGet(aksi, keys), {
    method: 'GET', redirect: 'follow', cache: 'no-store', signal: ctrl.signal
  }).then(bacaJsonRepair);

  const viaPost = () => {
    const body = { action: aksi, token: REPAIR_TOKEN };
    if (keys && keys.length) body.keys = keys;
    return fetch(repairUrl(aksi), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },   // hindari preflight CORS
      body: JSON.stringify(body),
      redirect: 'follow',
      signal: ctrl.signal
    }).then(bacaJsonRepair);
  };

  const tokenHilang = (d) => !!(d && d.ok === false && /tidak membawa token|Token tidak cocok/i.test(String(d.error || '')));
  // Gagal sesaat (jaringan/timeout) memang layak dicoba sekali lagi; penolakan sah tidak.
  const sesaat = (e) => {
    const n = (e && e.name) || '';
    return n === 'AbortError' || n === 'TypeError' || /Failed to fetch|network|load failed/i.test(String((e && e.message) || ''));
  };
  // Boleh diulang? token hilang = perlu jalur lain; gagal sesaat = layak ulang.
  const bolehUlang = (e) => !!(e && (e.tokenHilang || sesaat(e))) || !(e && e.dariServer);

  try {
    if (aksi === 'apply') {
      // Menulis: POST dulu (GET bisa di-prefetch proxy). Bila token hilang -> ulangi GET.
      try {
        const d = await viaPost();
        return tokenHilang(d) ? await viaGet() : d;
      } catch (e) {
        if (!bolehUlang(e)) throw e;   // v1.23.25: jangan menulis dua kali
        return await viaGet();
      }
    }
    // Baca saja: GET dulu -- paling andal, tidak bergantung pada body melewati redirect.
    try {
      const d = await viaGet();
      return tokenHilang(d) ? await viaPost() : d;
    } catch (e) {
      if (!bolehUlang(e)) throw e;
      return await viaPost();
    }
  } finally {
    clearTimeout(timer);
  }
}

async function bacaJsonRepair(res) {
  const teks = await res.text();
  const mulai = teks.indexOf('{');
  const akhir = teks.lastIndexOf('}');
  if (mulai === -1 || akhir === -1) {
    // v1.23.24: Apps Script melaporkan error sebagai HALAMAN HTML, bukan JSON. Dulu pesannya
    // hanya "bukan JSON" sehingga penyebabnya tak pernah terlihat. Ambil inti pesannya.
    let inti = '';
    const mErr = /(?:Error Exception|Exception|Error):\s*([^<\n]{0,160})/i.exec(teks)
      || /<title>([^<]{0,160})<\/title>/i.exec(teks);
    if (mErr) inti = String(mErr[1]).replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim();
    throw new Error(inti
      ? 'Apps Script menolak permintaan: ' + inti + '. Periksa berkas di proyek Apps Script (RepairAll.gs / Repair.html).'
      : 'Respons Apps Script bukan JSON — kemungkinan kode di Web App belum ter-deploy dengan versi baru.');
  }
  const data = JSON.parse(teks.slice(mulai, akhir + 1));
  if (data && data.ok === false) {
    // v1.23.25: bedakan "server menjawab lalu menolak" dari "gagal menghubungi server".
    // Tanpa penanda ini, penolakan sah (mis. spreadsheet terkunci) diulang lewat GET sehingga
    // perintah apply berjalan DUA kali dan pesan aslinya tertutup pesan jaringan.
    const err = new Error(data.error || 'Apps Script menolak permintaan.');
    err.dariServer = true;
    err.tokenHilang = /tidak membawa token|Token tidak cocok/i.test(String(data.error || ''));
    throw err;
  }
  return data;
}

/* ---------------------------------------------------------- */
/* 3. Panel perbaikan (buka -> tinjau -> terapkan -> sync)       */
/* ---------------------------------------------------------- */

function bukaRepairPanel() {
  let ov = document.getElementById('repairOverlay');
  if (!ov) {
    ov = document.createElement('div');
    ov.id = 'repairOverlay';
    ov.className = 'fixed inset-0 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-sm sm:p-4';
    ov.style.zIndex = '80';
    ov.innerHTML = `
      <div class="flex w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl ring-1 ring-slate-900/10" style="max-height:88vh" role="dialog" aria-modal="true" aria-label="Repair data spreadsheet">
        <div class="flex items-start justify-between gap-4 border-b border-slate-100 bg-slate-50/70 px-5 py-4">
          <div class="flex items-start gap-3">
            <div class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 ring-1 ring-amber-500/20">
              <i data-lucide="wrench" class="h-5 w-5"></i>
            </div>
            <div>
              <h2 class="text-[15px] font-bold text-slate-900">Repair data spreadsheet</h2>
              <p class="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                Perbaikan ditulis langsung ke Google Sheets oleh Apps Script, lalu dashboard
                menyinkronkan ulang datanya secara otomatis.
              </p>
            </div>
          </div>
          <button id="repairClose" type="button" aria-label="Tutup" class="rounded-full p-2 text-slate-400 transition hover:bg-slate-200/60 hover:text-slate-700">
            <i data-lucide="x" class="h-4 w-4"></i>
          </button>
        </div>

        <div id="repairStatus" class="border-b border-slate-100 bg-white px-5 py-3 text-[12px]"></div>
        <div id="repairBody" class="flex-1 overflow-y-auto px-5 py-4 text-[12px]" style="max-height:52vh"></div>

        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/80 px-5 py-2.5">
          <div class="flex items-center gap-2 text-[11px] text-slate-500">
            <i data-lucide="shield-check" class="h-3.5 w-3.5 text-emerald-600"></i>
            <span>Sel yang sudah berubah sejak pemindaian tidak akan ditimpa.</span>
          </div>
          <div class="flex items-center gap-2">
            <button id="repairRetry" type="button" class="hidden rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-50">
              Periksa ulang
            </button>
            <button id="repairApply" type="button" disabled class="inline-flex items-center gap-1.5 rounded-full bg-amber-600 px-4 py-1.5 text-[11px] font-bold text-white shadow-xs transition hover:bg-amber-700 disabled:opacity-50">
              <i data-lucide="wand-2" class="h-3.5 w-3.5"></i><span id="repairApplyText">Terapkan perbaikan</span>
            </button>
            <button id="repairFooterClose" type="button" class="rounded-full bg-slate-900 px-4 py-1.5 text-[11px] font-medium text-white transition hover:bg-slate-800">Tutup</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(ov);
    ov.addEventListener('click', (e) => { if (e.target === ov) tutupRepairPanel(); });
    document.getElementById('repairClose').addEventListener('click', tutupRepairPanel);
    document.getElementById('repairFooterClose').addEventListener('click', tutupRepairPanel);
    document.getElementById('repairApply').addEventListener('click', terapkanRepair);
    document.getElementById('repairRetry').addEventListener('click', () => mulaiRepair({ ulang: true }));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') tutupRepairPanel(); });
  }

  // Tutup panel audit supaya tidak bertumpuk.
  const dq = document.getElementById('dqOverlay');
  if (dq) dq.classList.add('hidden');

  // v1.23.24: notifikasi "2 data error" biasanya tampil TEPAT sebelum panel ini dibuka dan
  // menutupi tombol Terapkan/Tutup di HP. Pengguna sudah memilih tindakan, jadi tiriskan.
  const host = document.getElementById('toastHost');
  if (host) host.innerHTML = '';

  ov.classList.remove('hidden');
  ov.style.display = 'flex';
  mulaiRepair({});
}

function tutupRepairPanel() {
  if (_repairBusy) return;
  const ov = document.getElementById('repairOverlay');
  if (ov) { ov.classList.add('hidden'); ov.style.display = 'none'; }
}

function repairStatus(html, tipe) {
  const el = document.getElementById('repairStatus');
  if (!el) return;
  const warna = tipe === 'error' ? 'bg-rose-50 text-rose-800'
    : tipe === 'ok' ? 'bg-emerald-50 text-emerald-800'
    : tipe === 'warn' ? 'bg-amber-50 text-amber-900'
    : 'bg-slate-50 text-slate-700';
  el.className = 'border-b border-slate-100 px-5 py-3 text-[12px] ' + warna;
  el.innerHTML = html;
  refreshIcons();
}

function repairBusy(v) {
  _repairBusy = v;
  ['repairApply', 'repairRetry', 'repairClose', 'repairFooterClose'].forEach((id) => {
    const b = document.getElementById(id);
    if (!b) return;
    // v1.23.24: jangan aktifkan kembali tombol Terapkan bila build server masih terlalu lama.
    if (!v && id === 'repairApply' && _repairKunciTerapkan) { b.disabled = true; return; }
    b.disabled = v;
  });
}

let _repairTick = null;

/** v1.23.24: Apps Script butuh ~58 dtk untuk memindai 19.744 baris. Tanpa penghitung,
 *  panel terlihat macet ("Mohon tunggu…" diam saja) sehingga pengguna menutupnya. */
function mulaiHitungRepair(pesanAwal) {
  hentikanHitungRepair();
  const t0 = Date.now();
  const tulis = () => {
    const s = Math.round((Date.now() - t0) / 1000);
    const el = document.getElementById('repairElapsed');
    if (el) el.textContent = s + ' dtk';
    const sub = document.getElementById('repairSub');
    if (sub) {
      sub.textContent = s < 20
        ? pesanAwal
        : 'Masih memeriksa ' + formatInt(19744) + ' baris di kedua sheet — pemindaian penuh biasanya 50–70 detik. Jangan tutup panel ini.';
    }
  };
  tulis();
  _repairTick = setInterval(tulis, 1000);
}

function hentikanHitungRepair() {
  if (_repairTick) { clearInterval(_repairTick); _repairTick = null; }
}

/** Langkah 1: minta pratinjau ke Apps Script lalu tampilkan. */
async function mulaiRepair(opts) {
  if (_repairBusy) return;
  const body = document.getElementById('repairBody');
  _repairKunciTerapkan = false;
  _repairJumlahSiap = 0;                 // v1.23.28: reset tiap pemeriksaan baru
  repairBusy(true);
  document.getElementById('repairApply').disabled = true;
  document.getElementById('repairRetry').classList.add('hidden');

  const adaIsuLokal = !!kumpulkanRencanaRepair().length;
  repairStatus(`
    <div class="flex items-center gap-2 font-semibold text-slate-800">
      <i data-lucide="loader-2" class="h-4 w-4 animate-spin text-amber-600"></i>
      Memeriksa spreadsheet — mencari sel yang bisa diperbaiki dengan pasti…
      <span id="repairElapsed" class="whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-800">0 dtk</span>
    </div>
    <div id="repairSub" class="mt-1 text-[11px] text-slate-500">
      ${adaIsuLokal
        ? 'Dashboard juga menemukan ' + formatInt(kumpulkanRencanaRepair().length) + ' sel yang bisa diperbaiki dari hasil audit lokal.'
        : 'Daftar diambil langsung dari spreadsheet agar selalu sama dengan kondisi terkini.'}
    </div>`);
  if (body) body.innerHTML = '<div class="py-8 text-center text-[12px] text-slate-400">Mohon tunggu — pemeriksaan pertama bisa sampai 1 menit…</div>';
  mulaiHitungRepair(adaIsuLokal
    ? 'Dashboard juga menemukan ' + formatInt(kumpulkanRencanaRepair().length) + ' sel yang bisa diperbaiki dari hasil audit lokal.'
    : 'Daftar diambil langsung dari spreadsheet agar selalu sama dengan kondisi terkini.');

  try {
    const data = await panggilRepair('preview');
    tampilkanPratinjauRepair(data);
  } catch (err) {
    tampilkanRepairGagal(err);
  } finally {
    hentikanHitungRepair();
    repairBusy(false);
  }
}

function tampilkanPratinjauRepair(data) {
  const items = (data.items || []).slice();
  const skipped = data.skipped || [];
  const body = document.getElementById('repairBody');
  const btn = document.getElementById('repairApply');
  const txt = document.getElementById('repairApplyText');
  const retry = document.getElementById('repairRetry');
  if (retry) retry.classList.remove('hidden');

  // v1.23.24: build server lebih lama -> tombol Repair akan terus menampilkan "tidak ada
  // yang bisa diperbaiki" walau dashboard masih melihat 2 sel kosong. Katakan apa adanya.
  const buildServer = String((data && data.build) || '');
  const buildLama = !!buildServer && buildServer < REPAIR_BUILD_MIN;
  if (buildLama) {
    repairStatus(`
      <div class="flex items-center gap-2 font-semibold text-amber-800">
        <i data-lucide="triangle-alert" class="h-4 w-4 text-amber-600"></i>
        Kode Apps Script masih ${esc(buildServer)} — perlu ${esc(REPAIR_BUILD_MIN)}
      </div>
      <div class="mt-1 text-[11px] leading-relaxed text-amber-950">
        Versi yang ter-deploy belum mengenali perbaikan <b>Wilayah kosong</b> di luar 300 baris awal & akhir,
        jadi sel seperti <span class="font-mono">C705</span> dan <span class="font-mono">C1791</span> tidak pernah ditawarkan.
        Tempel ulang <code class="rounded bg-white px-1">apps-script/RepairAll.gs</code> terbaru ke proyek Apps Script,
        lalu <b>Deploy → Manage deployments → Edit → New version → Deploy</b>.
      </div>`, 'warn');
    if (body) body.innerHTML = daftarDilewatiHtml(skipped);
    btn.disabled = true;
    _repairKunciTerapkan = true;
    if (txt) txt.textContent = 'Perbarui Apps Script dulu';
    refreshIcons();
    return;
  }

  if (!items.length) {
    repairStatus(`
      <div class="flex items-center gap-2 font-semibold text-emerald-800">
        <i data-lucide="check-circle-2" class="h-4 w-4 text-emerald-600"></i>
        Tidak ada sel yang perlu diperbaiki di spreadsheet.
      </div>
      <div class="mt-1 text-[11px] text-emerald-900/80">
        ${skipped.length
          ? formatInt(skipped.length) + ' temuan sengaja tidak diperbaiki otomatis (lihat daftar di bawah).'
          : 'Semua sel yang terdeteksi dashboard sudah sesuai.'}
      </div>`, 'ok');
    if (body) body.innerHTML = daftarDilewatiHtml(skipped);
    btn.disabled = true;
    // v1.23.28 — Kunci tetap berlaku setelah `repairBusy(false)` di blok finally
    // `mulaiRepair()`. Sebelumnya tombol aktif lagi dengan label "Terapkan perbaikan"
    // padahal daftar kosong; penekanannya mengirim POST tulis ke spreadsheet tanpa
    // apa pun yang perlu ditulis.
    _repairKunciTerapkan = true;
    if (txt) txt.textContent = 'Tidak ada yang bisa diperbaiki';
    refreshIcons();
    return;
  }

  const perTipe = {};
  items.forEach((it) => { perTipe[it.tipe] = (perTipe[it.tipe] || 0) + 1; });
  const ringkasTipe = Object.keys(perTipe)
    .map((t) => `${formatInt(perTipe[t])} ${(REPAIR_TIPE[t] || {}).label || t}`).join(' • ');

  repairStatus(`
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2 font-semibold text-slate-900">
        <i data-lucide="search-check" class="h-4 w-4 text-amber-600"></i>
        ${formatInt(items.length)} sel siap diperbaiki
      </div>
      <span class="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">Nilai sudah pasti</span>
    </div>
    <div class="mt-1 text-[11px] text-slate-600">${esc(ringkasTipe)}${skipped.length ? ' • ' + formatInt(skipped.length) + ' dilewati' : ''}. Tinjau daftarnya di bawah sebelum menekan <b>Terapkan</b>.</div>`, 'warn');

  if (body) body.innerHTML = daftarRepairHtml(items, skipped);
  btn.disabled = false;
  _repairJumlahSiap = items.length;      // v1.23.28
  if (txt) txt.textContent = `Terapkan ${formatInt(items.length)} perbaikan`;
  refreshIcons();
}

function tampilkanRepairGagal(err) {
  const pesan = (err && err.message) ? err.message : String(err);
  repairStatus(`
    <div class="flex items-center gap-2 font-semibold text-rose-800">
      <i data-lucide="plug-zap" class="h-4 w-4 text-rose-600"></i>
      Tidak bisa menghubungi layanan perbaikan
    </div>
    <div class="mt-1 text-[11px] text-rose-900/90">${esc(pesan)}</div>`, 'error');

  const body = document.getElementById('repairBody');
  // Kode di Apps Script belum ikut diperbarui (versi deployment lama) -> beri jalan pintas.
  const kodeLama = /tryLock|getDocumentLock|null/i.test(pesan) && /null|tryLock/i.test(pesan);

  const ditolakServer = /Apps Script menolak permintaan/i.test(pesan);
  const terkunci = /locked|dipakai proses lain/i.test(pesan);
  if (body) {
    body.innerHTML = `
      ${terkunci ? `
      <div class="rounded-xl border border-amber-300 bg-amber-50 p-3 text-[11px] leading-relaxed text-amber-950">
        <div class="font-bold">Spreadsheet sedang dipakai proses lain</div>
        <div class="mt-1">Ini bukan kegagalan perbaikan. Apps Script menolak memulai penulisan karena
        spreadsheet masih dipakai (sisa pemeriksaan sebelumnya, perbaikan lain, atau Anda sedang menyunting sel).</div>
        <div class="mt-1.5"><b>Yang perlu dilakukan:</b></div>
        <ol class="mt-1 list-decimal space-y-0.5 pl-4">
          <li>Tutup tab spreadsheet lain bila ada.</li>
          <li>Tunggu ±1 menit, lalu tekan <b>Periksa ulang</b>.</li>
          <li>Bila perbaikan sebelumnya sebenarnya sudah berhasil, daftarnya akan kosong (0 sel) — artinya sudah selesai.</li>
        </ol>
      </div>` : ditolakServer ? `
      <div class="rounded-xl border border-rose-300 bg-rose-50 p-3 text-[11px] leading-relaxed text-rose-950">
        <div class="font-bold">Apps Script gagal menjalankan perbaikan</div>
        <div class="mt-1">Penyebabnya dilaporkan langsung oleh Apps Script (lihat pesan di atas). Yang paling sering:</div>
        <ul class="mt-1 list-disc space-y-0.5 pl-4">
          <li>File <code class="rounded bg-white px-1">Repair.html</code> belum ada di proyek Apps Script, padahal kode memanggilnya.</li>
          <li>Tempelan <code class="rounded bg-white px-1">RepairAll.gs</code> terpotong.</li>
          <li>Deployment masih versi lama.</li>
        </ul>
        <div class="mt-1.5">Perbaiki di spreadsheet → <b>Extensions → Apps Script</b>, lalu ulangi.</div>
      </div>` : kodeLama ? `
      <div class="rounded-xl border border-amber-300 bg-amber-50 p-3 text-[11px] leading-relaxed text-amber-950">
        <div class="font-bold">Kode di Apps Script masih versi lama</div>
        <div class="mt-1">Pesan di atas muncul karena kode <code class="rounded bg-white px-1">RepairAll.gs</code> yang ter-deploy belum memuat perbaikan terbaru.
        Ada dua cara menyelesaikannya — pilih yang paling mudah:</div>

        <div class="mt-2.5 rounded-lg bg-white/70 p-2.5">
          <div class="font-bold text-slate-900">Cara A — tanpa deploy (paling cepat)</div>
          <ol class="mt-1 list-decimal space-y-0.5 pl-4">
            <li>Buka spreadsheet → <b>Extensions → Apps Script</b></li>
            <li>Tempel isi <code class="rounded bg-white px-1">apps-script/RepairAll.gs</code> yang terbaru</li>
            <li>Di daftar fungsi, pilih <b><code class="rounded bg-white px-1">perbaikiSekarang</code></b> lalu tekan <b>Run</b></li>
            <li>Perbaikan langsung jalan; hasilnya ada di panel <b>Execution log</b></li>
          </ol>
        </div>

        <div class="mt-2 rounded-lg bg-white/70 p-2.5">
          <div class="font-bold text-slate-900">Cara B — perbarui deployment</div>
          <ol class="mt-1 list-decimal space-y-0.5 pl-4">
            <li>Tempel isi <code class="rounded bg-white px-1">apps-script/RepairAll.gs</code> yang terbaru</li>
            <li><b>Deploy → Manage deployments → Edit → New version → Deploy</b></li>
            <li>Pastikan <code class="rounded bg-white px-1">?action=ping</code> menampilkan <code class="rounded bg-white px-1">"build":"b2"</code></li>
          </ol>
        </div>
      </div>` : `
      <div class="rounded-xl border border-rose-200 bg-rose-50/60 p-3 text-[11px] leading-relaxed text-rose-950">
        <div class="font-bold">Cara mengaktifkan tombol Repair:</div>
        <ol class="mt-1 list-decimal space-y-1 pl-4">
          <li>Buka spreadsheet → <b>Extensions → Apps Script</b>.</li>
          <li>Pastikan file <code class="rounded bg-white px-1">RepairAll.gs</code> dan <code class="rounded bg-white px-1">Repair.html</code> sudah dipasang (lihat <code>apps-script/README.md</code>).</li>
          <li><b>Deploy → Manage deployments → Edit → New version → Deploy</b>, dan izinkan akses Google saat diminta.</li>
          <li>Pastikan <code>REPAIR_TOKEN</code> di <code>app.js</code> sama dengan <code>CFG.TOKEN</code> di Apps Script.</li>
        </ol>
      </div>`}
      <div class="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-700">
        <div class="font-semibold text-slate-900">Sementara itu</div>
        <div class="mt-1">Anda tetap bisa memperbaiki manual: buka konsol perbaikan, salin daftar sel dari panel audit, atau unduh CSV audit lalu kirim ke PIC spreadsheet.</div>
      </div>
      <div class="mt-3 flex flex-wrap gap-2">
        <button type="button" id="repairOpenPage" class="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-50">
          <i data-lucide="external-link" class="h-3.5 w-3.5"></i>Buka konsol Apps Script
        </button>
        <button type="button" id="repairOpenAudit" class="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-50">
          <i data-lucide="clipboard-list" class="h-3.5 w-3.5"></i>Kembali ke audit
        </button>
      </div>`;
    const b1 = document.getElementById('repairOpenPage');
    if (b1) b1.addEventListener('click', () => window.open(REPAIR_PAGE_URL, '_blank', 'noopener,noreferrer'));
    const b2 = document.getElementById('repairOpenAudit');
    if (b2) b2.addEventListener('click', () => { tutupRepairPanel(); openDQPanel(); });
  }
  const retry = document.getElementById('repairRetry');
  if (retry) retry.classList.remove('hidden');
  const btn = document.getElementById('repairApply');
  if (btn) btn.disabled = true;
  refreshIcons();
}

function daftarRepairHtml(items, skipped) {
  const baris = items.map((it) => {
    const meta = REPAIR_TIPE[it.tipe] || { label: it.tipe, cls: 'bg-slate-100 text-slate-700', ikon: 'wrench' };
    const baru = it.mode === 'formula'
      ? `<code class="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">${esc(it.rumus)}</code>`
      : `<span class="font-mono font-bold text-emerald-700">${esc(it.nilaiBaru)}</span>`;
    const lama = it.nilaiSekarang && it.nilaiSekarang !== '0'
      ? `<span class="font-mono text-rose-600">${esc(it.nilaiSekarang)}</span> → `
      : '';
    return `<div class="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">${esc(it.sheet)}</span>
          <span class="font-mono text-[11px] font-bold text-slate-900">${esc(it.huruf)}${it.baris}</span>
          <span class="text-[11px] text-slate-500">${esc(it.kolom)}</span>
        </div>
        <div class="mt-1 text-[11px] leading-relaxed text-slate-600">${lama}${baru}</div>
        <div class="mt-0.5 text-[10px] leading-relaxed text-slate-500">${esc(it.alasan || '')}${it.catatan ? ' ' + esc(it.catatan) : ''}</div>
      </div>
      <span class="rounded-full px-2 py-0.5 text-[10px] font-semibold ${meta.cls}">${esc(meta.label)}</span>
    </div>`;
  }).join('');

  return `<div class="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Akan diperbaiki</div>
    <div class="space-y-1.5">${baris}</div>
    ${daftarDilewatiHtml(skipped)}`;
}

function daftarDilewatiHtml(skipped) {
  if (!skipped || !skipped.length) return '';
  const li = skipped.slice(0, 40).map((s) => `
    <li class="flex flex-wrap items-baseline gap-1.5">
      <span class="font-mono text-[10px] font-bold text-slate-700">${esc(s.kunci || s.sheet)}</span>
      <span class="text-[10px] text-slate-500">${esc(s.alasan)}</span>
    </li>`).join('');
  return `<div class="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
    <div class="text-[11px] font-semibold text-slate-700">Sengaja tidak diperbaiki otomatis (${formatInt(skipped.length)})</div>
    <ul class="mt-1.5 space-y-1">${li}</ul>
    ${skipped.length > 40 ? `<div class="mt-1 text-[10px] text-slate-500">…dan ${formatInt(skipped.length - 40)} lainnya.</div>` : ''}
  </div>`;
}

/** Langkah 2: terapkan perbaikan, verifikasi, lalu sinkronkan dashboard. */
async function terapkanRepair() {
  if (_repairBusy) return;
  // v1.23.28 — jaring pengaman: jangan pernah mengirim aksi tulis bila tidak ada sel
  // yang lolos pratinjau (mis. tombol lama yang masih aktif sebelum kunci terpasang).
  if (_repairKunciTerapkan || !_repairJumlahSiap) return;
  const body = document.getElementById('repairBody');
  const btn = document.getElementById('repairApply');
  const txt = document.getElementById('repairApplyText');

  repairBusy(true);
  if (btn) btn.disabled = true;
  if (txt) txt.textContent = 'Menulis…';
  repairStatus(`
    <div class="flex items-center gap-2 font-semibold text-slate-800">
      <i data-lucide="loader-2" class="h-4 w-4 animate-spin text-amber-600"></i>
      Menulis perbaikan ke spreadsheet…
    </div>
    <div class="mt-1 text-[11px] text-slate-500">Apps Script memeriksa ulang setiap sel sebelum menulis agar tidak menimpa perubahan terbaru.</div>`);
  if (body) body.innerHTML = '<div class="py-8 text-center text-[12px] text-slate-400">Mohon tunggu, jangan tutup halaman ini…</div>';

  let hasil;
  try {
    hasil = await panggilRepair('apply');
  } catch (err) {
    tampilkanRepairGagal(err);
    _repairKunciTerapkan = true;      // v1.23.28: cegah kiriman ganda; "Periksa ulang" tetap tersedia
    repairBusy(false);
    const retryBtns = document.getElementById('repairRetry');
    if (retryBtns) retryBtns.classList.remove('hidden');
    if (txt) txt.textContent = 'Periksa ulang dulu';
    return;
  }

  _repairHasil = hasil;
  const ditulis = hasil.applied || 0;
  const terverifikasi = hasil.verified || 0;
  const gagal = hasil.gagal || [];

  if (ditulis) {
    repairStatus(`
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2 font-semibold text-emerald-800">
          <i data-lucide="check-circle-2" class="h-4 w-4 text-emerald-600"></i>
          ${formatInt(ditulis)} sel berhasil diperbaiki (${formatInt(terverifikasi)} terverifikasi)
        </div>
        <span class="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">Sheet diperbarui</span>
      </div>
      <div class="mt-1 flex items-center gap-1.5 text-[11px] text-emerald-900/90">
        <i data-lucide="refresh-cw" class="h-3.5 w-3.5 animate-spin"></i>
        Menyinkronkan dashboard dengan spreadsheet…
      </div>`, 'ok');
  } else {
    repairStatus(`
      <div class="flex items-center gap-2 font-semibold text-amber-800">
        <i data-lucide="info" class="h-4 w-4 text-amber-600"></i>
        Tidak ada sel yang ditulis — kondisi sheet sudah berubah sejak pemindaian.
      </div>`, 'warn');
  }

  if (body) {
    body.innerHTML = `
      ${daftarHasilHtml(hasil.items || [], ditulis)}
      ${gagal.length ? `<div class="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3">
        <div class="text-[11px] font-semibold text-amber-900">Dilewati saat penulisan (${formatInt(gagal.length)})</div>
        <ul class="mt-1.5 space-y-1">${gagal.slice(0, 30).map((g) => `<li class="text-[10px] text-amber-900/90"><span class="font-mono font-bold">${esc(g.kunci)}</span> — ${esc(g.alasan)}</li>`).join('')}</ul>
      </div>` : ''}`;
    refreshIcons();
  }

  // Sinkronkan dashboard tanpa menunggu interaksi pengguna.
  if (ditulis) {
    try {
      await muatUlangSetelahRepair();
      const sisa = dqRingkasan ? dqRingkasan.total : 0;

      // Pisahkan temuan yang benar-benar tersisa dari sel yang baru diperbaiki
      // tetapi belum terbaca berubah (Google Sheets belum selesai menghitung ulang).
      const kunciDiperbaiki = new Set((hasil.items || []).map((it) => `${it.sheet}!${it.huruf}${it.baris}`));
      const masihTerbaca = ((dqRingkasan && dqRingkasan.issues) || [])
        .filter((i) => kunciDiperbaiki.has(`${i.sheet}!${i.huruf}${i.baris}`));
      const lain = sisa - masihTerbaca.length;

      let keterangan;
      if (masihTerbaca.length) {
        keterangan = `${formatInt(ditulis)} sel sudah ditulis ke spreadsheet, tetapi ${formatInt(masihTerbaca.length)} sel masih terbaca bermasalah saat dashboard menyegarkan data. Google Sheets kadang butuh beberapa detik untuk menghitung ulang — tekan <b>Sync Now</b> sekali lagi.`;
      } else if (lain > 0) {
        keterangan = `Spreadsheet sudah diperbarui dan dashboard memuat data terbaru. Masih ada ${formatInt(lain)} temuan lain yang sengaja tidak diubah otomatis karena nilainya tidak bisa dipastikan (lihat panel audit).`;
      } else {
        keterangan = 'Tidak ada lagi data error yang terdeteksi di spreadsheet.';
      }

      repairStatus(`
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2 font-semibold ${masihTerbaca.length ? 'text-amber-800' : 'text-emerald-800'}">
            <i data-lucide="${masihTerbaca.length ? 'refresh-cw' : 'check-circle-2'}" class="h-4 w-4 ${masihTerbaca.length ? 'text-amber-600' : 'text-emerald-600'}"></i>
            Selesai — ${formatInt(ditulis)} sel diperbaiki dan dashboard sudah disinkronkan
          </div>
          <span class="rounded-full px-2 py-0.5 text-[10px] font-bold ${masihTerbaca.length ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}">${formatInt(sisa)} isu tersisa</span>
        </div>
        <div class="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] ${masihTerbaca.length ? 'text-amber-900/90' : 'text-emerald-900/90'}">
          <span class="min-w-0 flex-1">${keterangan}</span>
          ${masihTerbaca.length ? '<button type="button" id="repairSyncNow" class="rounded-full bg-slate-900 px-3 py-1 text-[11px] font-semibold text-white transition hover:bg-slate-800">Sync Now</button>' : ''}
        </div>`, masihTerbaca.length ? 'warn' : 'ok');

      const sn = document.getElementById('repairSyncNow');
      if (sn) sn.addEventListener('click', () => { loadData({ manual: true }); });

      showToast(`Repair selesai: ${formatInt(ditulis)} sel spreadsheet diperbaiki.`, 'success', 6000);
    } catch (err) {
      repairStatus(`
        <div class="flex items-center gap-2 font-semibold text-amber-800">
          <i data-lucide="alert-triangle" class="h-4 w-4 text-amber-600"></i>
          ${formatInt(ditulis)} sel sudah diperbaiki, tetapi sinkronisasi otomatis gagal
        </div>
        <div class="mt-1 text-[11px] text-amber-900/90">${esc((err && err.message) || err)}. Tekan <b>Sync Now</b> untuk memuat ulang data.</div>`, 'warn');
    }
  }

  const b = document.getElementById('repairApply');
  if (b) { b.disabled = true; }
  if (txt) txt.textContent = 'Selesai';
  const retry = document.getElementById('repairRetry');
  if (retry) retry.classList.remove('hidden');
  // v1.23.28 — kunci tombol sebelum repairBusy(false), kalau tidak tombol aktif lagi
  // (kasus "Tidak ada sel yang ditulis") dan bisa dikirim ulang tanpa guna.
  _repairKunciTerapkan = true;
  _repairJumlahSiap = 0;
  repairBusy(false);
  renderDQBADGE();
}

function daftarHasilHtml(items, jumlah) {
  if (!items.length) return '';
  return `<div class="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Sudah diperbaiki</div>
    <div class="space-y-1.5">${items.slice(0, 60).map((it) => {
      const isi = it.mode === 'formula'
        ? `<code class="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">${esc(it.hasil || it.rumus)}</code>`
        : `<span class="font-mono font-bold text-emerald-700">${esc(it.nilaiBaru)}</span>`;
      return `<div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200/70 bg-emerald-50/50 px-3 py-1.5">
        <div class="flex items-center gap-1.5 text-[11px]">
          <i data-lucide="check" class="h-3 w-3 text-emerald-600"></i>
          <span class="font-mono font-bold text-slate-900">${esc(it.sheet)}!${esc(it.huruf)}${it.baris}</span>
          <span class="text-slate-500">${esc(it.kolom)}</span>
        </div>
        <div class="text-[11px]">${isi}</div>
      </div>`;
    }).join('')}</div>
    ${items.length > 60 ? `<div class="mt-1 text-[10px] text-slate-500">…dan ${formatInt(items.length - 60)} sel lainnya (semua sudah ditulis).</div>` : ''}`;
}

/** Paksa unduhan ulang dari jaringan lalu render ulang seluruh dashboard. */
async function muatUlangSetelahRepair() {
  // Buang cache payload agar data benar-benar diambil ulang dari spreadsheet.
  try {
    if (window.caches && caches.keys) {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.indexOf('pg2-data') === 0).map((k) => caches.delete(k)));
    }
  } catch (e) { /* cache opsional */ }
  try { appliedSig = null; } catch (e) {}

  // Tunggu sampai tidak ada sinkronisasi lain yang berjalan (maks ~30 detik).
  const mulai = Date.now();
  while (isSyncing && Date.now() - mulai < 30000) {
    await new Promise((r) => setTimeout(r, 400));
  }

  await loadData({ manual: true, silent: true });

  // Kalau payload ternyata identik (mis. Google belum menghitung ulang rumus),
  // paksa render ulang supaya angka terbaru tetap tampil.
  renderDQBADGE();
  safeRender('insights', renderInsights);
  renderTab(currentTab);
}

/* ---------------------------------------------------------- */
/* 4. Pintasan dari luar panel                                   */
/* ---------------------------------------------------------- */

/** Buka konsol perbaikan penuh di tab baru (semua sheet & aturan). */
function bukaKonsolRepair() {
  window.open(REPAIR_PAGE_URL, '_blank', 'noopener,noreferrer');
}

document.addEventListener('DOMContentLoaded', () => {
  syncHeaderOffset();
  // Tombol "lihat detail" berbasis atribut (pengganti onclick inline, karena skrip
  // berjalan sebagai ES module sehingga fungsinya tidak ada di window).
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab-jump]');
    if (t) { e.preventDefault(); activateTab(t.getAttribute('data-tab-jump'), false, true); }
  });
  // Tinggi header bisa berubah (ticker terisi, tombol Install muncul, font selesai dimuat)
  // -> ukur ulang supaya offset panel filter & tab bar selalu pas.
  const headerEl = document.querySelector('header');
  if (headerEl && window.ResizeObserver) {
    try {
      let raf = 0;
      new ResizeObserver((entries) => {
        const t = entries[0] && entries[0].target;
        if (!t) return;
        const tinggi = Math.round(t.getBoundingClientRect().height);
        if (Math.abs(tinggi - _headerH) < 1) return;   // tidak berubah: jangan sentuh layout
        if (raf) return;
        raf = requestAnimationFrame(() => { raf = 0; syncHeaderOffset(true); });
      }).observe(headerEl);
    } catch (e) {}
  }
  window.addEventListener('resize', debounce(syncHeaderOffset, 200));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(syncHeaderOffset).catch(() => {});

  loadData({ manual: false });
  scheduleSync();
  // hemat baterai & bandwidth: jeda saat tab tidak terlihat, sinkron saat kembali aktif
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      const meta = readMeta();
      if (meta && Date.now() - meta.ts > AUTO_SYNC_MS - 30000) loadData({ silent: true });
    }
  });
  window.addEventListener('online', () => {
    if (!wasOffline) return;            // browser kadang memicu 'online' saat halaman baru dibuka
    wasOffline = false;
    showToast('Kembali online — menyinkronkan data', 'info', 4000);
    loadData({ silent: true });
  });
  window.addEventListener('offline', () => { wasOffline = true; showToast('Koneksi terputus — menampilkan data terakhir', 'warn', 6000); });
});
