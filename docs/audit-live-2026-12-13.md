# Audit lanjutan sumber live — 13 Desember 2026

Pemeriksaan read-only memakai Google Sheets connector, sheet ZPAS637 dan Index Solar.
Hasil adalah snapshot saat kueri, bukan jaminan nilai berikutnya. Dashboard browser
belum bisa dibuka dalam lingkungan pengujian (dependensi Chromium tidak tersedia),
jadi ini bukan rekonsiliasi penuh layar produksi terhadap spreadsheet.

## Nilai referensi spreadsheet

Kueri pada baris dengan Date tidak kosong: 19.858 record, 68.424,26 Ha,
273.884,4 jam operasi, 2.356.094,47 L solar, Rp106.888.159.183 biaya total,
dan 11.703.074 m³ air. Tanggal terbaru hasil kueri: 29 November 2026,
6 record, 5,58 Ha, 22 jam operasi, 209 L solar dan Rp8.654.948 biaya total.
Kueri kelompok tanggal menunjukkan Mei–November 2026 saja; risiko salah tahun
lintas tahun pada desain parser tetap ada bila data ditambah pada tahun lain.
Nilai kueri agregat spreadsheet adalah nilai sumber; normalisasi/autoheal di
browser dapat menghasilkan perbedaan sehingga belum dianggap hasil rekonsiliasi.

## Temuan dan perbaikan pada branch

1. Header aktual `Ltr/Jam` dan `Ltr/Ha` tidak cocok dengan label lama
   `Solar Ltr/jam` dan `Solar Ltr/Ha` pada parser. Akibatnya kedua nilai per
   record bisa menjadi 0 pada tabel/detail dan scatter walaupun sheet berisi
   angka. Alias ditambahkan pada parser CSV dan fallback JSON, tanpa membuang
   dukungan header lama. Tes mencakup kedua jalur.
2. Ringkasan SPE per wilayah memakai kWh seluruh jenis mesin sebagai pembilang,
   walaupun penyebutnya hanya jam/luas SPE. Kueri sumber menemukan 32.568 kWh
   pada SPE dan 26.138 kWh pada 214 record berjenis non-SPE; total campuran
   58.706 kWh tidak boleh dilabeli sebagai listrik SPE. Grafik, urutan, kartu,
   dan tabel SPE diperbaiki untuk menggunakan kWh SPE saja. Tes memakai contoh
   sintetis campuran. Nilai non-SPE tidak dihapus dari data sumber.

## Isu data untuk investigasi operator

- 214 record non-SPE memiliki kWh positif (DEC 25, DED 32, DEM 30, SPC 127).
  Ini indikasi yang perlu diperiksa, bukan bukti kesalahan; bisa saja ada
  pengukuran atau penggolongan operasional lain. Tidak dilakukan perubahan sel.
- Dua record 6 Juli 2026 di AW11 memiliki Operating Time 0 dan luas positif:
  SPC0188/lokasi 139N (3,08 Ha) dan DED0028/lokasi 142D (2,42 Ha), solar 0.
  Perlu konfirmasi sumber sebelum memperbaiki atau mengeluarkan dari KPI.

## Verifikasi dan batas

`node tests/audit.cjs`, `node --check app.js`, `node --check sw.js` dan
`git diff --check` lulus. Tes tidak menghubungi sumber live dan tidak menguji
layout atau interaksi browser. Belum diuji seluruh KPI, perbandingan semua
record, konsistensi snapshot paralel, tombol, layar mobile/desktop, atau tulis
repair. Tidak ada perubahan pada spreadsheet atau deployment dalam audit lanjutan.

## Rekonsiliasi lanjutan: sampel hari terakhir

Enam record tanggal 29 November 2026 dibaca dari spreadsheet (nilai terformat),
lalu kolom KPI-nya dimasukkan ke pengujian parser CSV dan fungsi `calculateKPIsRaw`.
Hasil cocok dengan query agregat spreadsheet: 6 record, 5,58 Ha, 22 jam operasi,
209 L solar, Rp8.654.948 dan 880 m³ air. Ini hanya uji fungsi pada satu hari,
tanpa browser, dan tidak membuktikan kesesuaian seluruh filter maupun data live
pada setiap saat. Fixture menggunakan nilai kolom yang relevan saja.

## Uji browser lanjutan dan perbaikan opsi filter

Chromium headless dijalankan lokal dengan data contoh 17.131 baris pada viewport
1440×900 dan 390×844. Enam tab, pencarian engine, filter bulan, reset, unduh
CSV, laci filter mobile dan overflow horizontal pada kedua viewport lulus uji;
tidak ada error JavaScript yang terdeteksi pada skenario tersebut. Ketergantungan
Chart.js/Lucide disediakan lokal, permintaan Google Sheets diblokir, dan service
worker dinonaktifkan. Karenanya ini bukan uji koneksi live, PWA/offline, semua
kontrol, semua perangkat atau audit visual manual.

Ditemukan bahwa setelah payload berikutnya dimuat, daftar wilayah, jenis engine,
power engine dan tahun tetap menggunakan data pertama. Diperbaiki agar opsi
mengikuti payload baru dan pilihan aktif tetap terlihat, termasuk bila nilainya
sudah tidak ada dalam data baru. Skenario browser menyuntikkan payload sintetis
melalui `applyPayload` dan memverifikasi opsi baru serta pilihan sebelumnya.
Tes ada di `tests/browser-audit.cjs`; membutuhkan server lokal dan dependensi
Playwright/Chromium, Chart.js serta Lucide yang dipasang terpisah. Eksekusi
fungsi internal diekspos khusus dalam respons JavaScript tes, bukan di produksi.

Belum terverifikasi: rekonsiliasi seluruh dataset live dan semua filter, sync
jaringan nyata serta cache/service worker, tombol lainnya, aksesibilitas lengkap,
performa lintas perangkat dan otorisasi server-side endpoint perbaikan. Risiko
pemetaan tahun CSV yang ambigu dan respons CSV/overlay yang tidak atomik tetap ada.
