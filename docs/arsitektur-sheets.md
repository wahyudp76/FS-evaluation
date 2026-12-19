# Arsitektur aktif: Google Sheets langsung

## Keputusan

Dashboard membaca `ZPAS637` dan `Index Solar` langsung dari spreadsheet melalui endpoint Google Visualization (GViz). Tidak ada request aplikasi ke Supabase dan tidak ada salinan data Supabase yang menjadi dependensi dashboard.

Google Sheets tetap sumber data utama. Apps Script `apps-script/RepairAll.gs` dipakai hanya untuk proses repair spreadsheet yang dipicu dari UI; browser tidak menulis langsung ke sel. Alur repair tetap menampilkan pratinjau dan membutuhkan konfirmasi sebelum menerapkan perubahan.

## Strategi performa

- **Jalur kritis dipersempit:** hanya CSV utama `ZPAS637` yang ditunggu sebelum dashboard bisa diproses. Index Solar, peta tahun/tanggal, dan Operating Time presisi diminta paralel sebagai overlay, lalu diterapkan di latar belakang. Lambatnya query overlay tidak menahan tampilan utama.
- **Data tersimpan tampil lebih dulu:** Cache Storage menyimpan CSV dan overlay terakhir. Saat kunjungan ulang, cache dapat mengisi dashboard sementara request spreadsheet berjalan.
- **Sync ringan lebih sering:** probe perubahan dijalankan tiap sekitar lima menit; unduhan penuh maksimum tiap tiga puluh menit kecuali tombol Sync ditekan atau probe mendeteksi perubahan.
- **Konsistensi overlay:** hasil background hanya diterapkan untuk generasi sync yang masih terbaru, agar respons terlambat tidak menimpa sync yang lebih baru.
- **Toleransi gagal:** bila Google tidak dapat dihubungi, dashboard mempertahankan cache terakhir; data contoh lokal hanya digunakan bila belum ada data tersimpan.

Cold start tetap harus mengunduh CSV utama dari Google. Optimasi ini menghilangkan waktu tunggu overlay yang sebelumnya ikut memblokir dan membuat kunjungan berulang langsung memakai cache; kecepatan jaringan ke Google dan ukuran CSV tetap menjadi batas cold start.

## Konfigurasi sumber

ID spreadsheet, nama sheet, URL GViz, serta endpoint Apps Script repair berada di `app.js`. Spreadsheet harus dapat dibaca oleh endpoint GViz. Untuk mengubah deployment Apps Script repair, samakan endpoint di `app.js` dengan deployment Web App yang benar dan ikuti `apps-script/README.md`.

## Pemeriksaan lokal

```sh
node --check app.js
node --check sw.js
node tests/audit.cjs
node tests/sheets-loader.cjs
```

Tes `sheets-loader.cjs` mensimulasikan CSV utama yang cepat dan overlay yang lambat; tes ini memastikan jalur utama tidak menunggu overlay. Ia tidak mengukur latensi Google live. QA browser lintas ukuran layar dan uji sync live tetap perlu dilakukan setelah deploy.
