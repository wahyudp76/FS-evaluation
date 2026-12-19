# Rencana Migrasi Data PG2 dari Google Sheets ke Supabase

**Status:** migrasi awal sudah diterapkan di proyek Supabase. Dua snapshot penuh sudah aktif; Edge Function manual sudah diuji dan job harian pukul 01.00 WIB sudah dijadwalkan. Perubahan source web masih berada di branch ini dan perlu uji browser serta deploy web sebelum semua pengguna memakai dashboard Supabase.

## 1. Ringkasan kondisi saat ini

- Sebelum migrasi, dashboard membaca sheet `ZPAS637` dan `Index Solar` langsung. Pada branch ini dashboard membaca snapshot Supabase; Google Sheets tetap sumber data utama yang diperbarui manual.
- Data contoh di repository berisi **17.131** baris `ZPAS637`; ini fixture untuk pengujian, bukan jaminan jumlah data live.
- Catatan audit live tanggal **13 Desember 2026** menyebut 19.858 record `ZPAS637`. Angka dan agregat dari audit itu hanya baseline historis untuk dibandingkan setelah membaca snapshot baru; bukan angka live per tanggal rencana ini.
- Proyek Supabase dari tautan pengguna teridentifikasi sebagai `FS-evaluation` (`vtcspvbmlpfmbouzwyfv`), region `ap-southeast-1`, PostgreSQL 17.12, status `ACTIVE_HEALTHY`.
- Supabase kini memiliki schema privat `irrigation_stage` untuk snapshot mentah dan `irrigation_private` untuk lock/riwayat. View `public.irrigation_activities`, `public.solar_index`, dan `public.irrigation_sync_status` menjadi read model read-only bagi web.
- Snapshot penuh yang aktif: **19.858** baris `ZPAS637` dan **151** baris `Index Solar`. Edge Function menarik data dari endpoint GViz yang sudah dipakai dashboard; service account Google tidak diperlukan selama spreadsheet tetap dapat dibaca melalui endpoint tersebut.
- Pengujian sync manual berhasil. Agregat aktivitas cocok dengan baseline audit: 68.424,26 Ha; 2.356.094,47 L solar; 273.884,4 jam operasi; Rp106.888.159.183; dan 11.703.074 m³ air. Pada 29 November 2026, 6 record cocok: 5,58 Ha, 209 L, 22 jam, Rp8.654.948, 880 m³.
- Google Sheets connector tidak menampilkan spreadsheet dalam daftar, tetapi Edge Function berhasil membaca feed GViz. Kolom dan nilai yang masuk sudah cocok dengan header/sampel yang tersedia; pemeriksaan formula/sel tambahan tetap terbatas pada data yang digunakan dashboard.

## 2. Sasaran dan prinsip

1. Google Sheets tetap menjadi **sumber data utama** dan tetap diisi/diperbarui manual oleh operator.
2. Supabase menjadi salinan data terstruktur untuk dibaca dashboard/clone web; arah sinkronisasi hanya **Sheets → Supabase**.
3. Sediakan tombol **Sync** untuk memulai penarikan snapshot terbaru dan jadwal sinkronisasi otomatis sekali sehari. Keduanya memakai proses backend yang sama.
4. Pertahankan perilaku enam tab dan definisi KPI yang ada; jangan mengubah definisi perhitungan bersamaan dengan migrasi.
5. Buat impor berulang yang aman dan idempotent, dengan staging, validasi, riwayat run, serta promosi snapshot lengkap saja.
6. Terapkan RLS/akses minimum sesuai audiens. Tombol Sync tidak boleh memberikan kredensial tulis database ke browser.

## 3. Alur target yang disepakati

```text
Operator memperbarui Google Sheets secara manual
                    │
          ┌─────────┴──────────┐
          │                   │
   Tombol Sync di web     Jadwal harian
          └─────────┬─────────┘
                    ▼
      Backend sync tepercaya (satu pipeline)
       baca ZPAS637 + Index Solar dari Sheets
                    ▼
       staging → validasi → promosi atomik
                    ▼
     Supabase menjadi read model dashboard
                    ▼
       Web/clone web membaca dari Supabase
```

Tidak ada penulisan balik dari Supabase ke spreadsheet, dan tombol Sync tidak mengubah isi sheet. Tombol memulai proses server-side; browser lalu membaca status serta snapshot aktif dari view Supabase. Job harian memanggil pipeline yang sama tanpa interaksi pengguna.

**Implementasi yang sudah dipasang:** Supabase Edge Function `irrigation-sync` membaca dua sheet lewat endpoint GViz yang memang sudah digunakan dashboard, lalu menulis snapshot mentah ke schema staging memakai kredensial server-side Supabase. Browser hanya memiliki publishable key untuk membaca view dan memanggil function; kredensial tulis tidak dikirim ke web.

Semua pengunjung boleh meminta sync tanpa CAPTCHA. Lock dan cooldown global 5 menit ditegakkan di database, bukan hanya pada tombol; hanya satu run dapat aktif. Karena batas bersifat global, banyak pengguna berbagi cooldown yang sama. Saat ini request terjadwal juga memakai lock/cooldown tersebut; jika ada manual sync beberapa menit sebelum 01.00, job harian bisa mendapat respons cooldown, tetapi sync manual itu sudah menarik snapshot terbaru saat dijalankan.

Jadwal aktif: **setiap hari pukul 01.00 WIB (`Asia/Jakarta`)**, setara dengan **18.00 UTC pada hari sebelumnya**. Supabase Cron memanggil Edge Function yang sama. Tidak ada CAPTCHA atau limit harian tambahan.

## 4. Model data yang disarankan

### A. `irrigation_activities`

Satu baris per aktivitas di `ZPAS637`. Simpan kolom sumber utama dengan nama `snake_case` dan tipe yang jelas. Kolom kandidat dari parser:

| Kelompok | Kolom kandidat | Tipe yang disarankan |
|---|---|---|
| Identitas sumber | `id`, `source_row_number`, `source_row_key`, `import_batch_id`, `source_payload` | UUID PK; nomor baris dan JSONB untuk jejak migrasi; key stabil perlu diputuskan |
| Tanggal/lokasi | `activity_date`, `source_date_text`, `bulan_r`, `wilayah`, `lokasi` | DATE, TEXT nullable |
| Mesin/operator | `engine_code`, `irigator_code`, `jenis_irigator`, `jenis_engine`, `power_engine` | TEXT untuk kode/kategori; tipe numerik kecil untuk power jika definisinya konsisten |
| Aktivitas | `plan_time_hours`, `area_ha`, `average_speed`, `spray_thickness`, `prepare_hours`, `operating_hours`, `waiting_hours`, `repair_hours`, `down_hours`, `standby_hours`, `off_hours` | NUMERIC; jam disimpan sebagai jam desimal |
| Waktu turunan | `total_operating_hours`, `total_available_hours`, `total_time_hours`, `availability_pct`, `utilization_pct` | NUMERIC; nilai yang kosong tetap NULL kecuali aturan bisnis secara eksplisit menyatakan nol |
| Air/solar/biaya | `water_m3`, `diesel_liters`, `diesel_cost`, `labor_cost`, `equipment_cost`, `total_cost`, `cost_per_ha`, `kwh` | NUMERIC; air dalam m³ dan solar dalam liter sesuai catatan parser |
| Rasio | `ha_per_day`, `ha_per_hour`, `diesel_liters_per_hour`, `diesel_liters_per_ha` | NUMERIC |
| Audit | `created_at`, `updated_at`, `source_updated_at` | TIMESTAMPTZ; gunakan UTC untuk timestamp sistem |

Catatan:
- `source_payload` dapat menyimpan objek JSON kolom sumber pada impor awal agar nilai asli tetap dapat ditelusuri saat normalisasi diperbaiki. Jangan menjadikannya pengganti kolom bertipe untuk query dashboard.
- Jangan gunakan `source_row_number` sebagai identitas permanen untuk sinkronisasi jangka panjang: penyisipan, pengurutan, atau penghapusan baris menggeser nomor baris.
- Kolom sumber yang merupakan formula atau hasil perhitungan perlu dipetakan eksplisit. Pada fase awal, utamakan menyimpan nilai hasil spreadsheet dan buat view untuk rumus turunan yang sudah disepakati. Jangan menghitung ulang KPI selama validasi tanpa uji kesetaraan.

### B. `solar_index`

Satu baris per catatan pada sheet `Index Solar`:

- Identitas dan sumber: `id`, `source_row_key`, `source_row_number`, `import_batch_id`, `source_payload`.
- Operasional: `engine_code`, `activity_date`, `wilayah`, `lokasi`, `irigator_code`, `jenis_irigator`, `jenis_engine`.
- Evaluasi: `diesel_liters`, `operating_hours`, `liters_per_hour_sheet`, `calibration_liters_per_hour`, `justification_sheet`, `deviation_liters_per_hour_sheet`, `difference_text`, `reason_text`.
- `activity_date` DATE; nilai perbandingan numerik NUMERIC. Simpan `difference_text` sebagai teks bila sumber berisi label seperti `3 Liter`.
- Simpan nilai sumber dan hasil normalisasi/perhitungan secara terpisah, misalnya `justification_sheet` versus `justification_normalized`, karena parser sekarang dapat menentukan justifikasi saat kolom sumber kosong.

### C. `sync_runs` dan staging (wajib)

Catat setiap sync manual/terjadwal: `id`, pemicu (`manual`/`daily`), pemohon (nullable untuk job otomatis), waktu mulai/selesai, jumlah baris per sheet, checksum, status (`running`, `validated`, `promoted`, `failed`), dan ringkasan/error. Data tiap run masuk staging dengan `sync_run_id`. Hanya run lengkap yang lulus validasi boleh dipromosikan. Pertahankan versi snapshot aktif sebelumnya agar sync gagal tidak mengosongkan dashboard.

### D. View agregasi

Setelah data mentah cocok, buat view untuk query agregat yang berat atau stabil, contohnya agregat per periode/wilayah/jenis engine. Jangan memigrasikan hasil KPI kartu/chart sebagai tabel denormalisasi dulu; biarkan KPI tetap dihitung oleh aplikasi pada tahap awal agar perbandingan satu-ke-satu lebih mudah.

## 5. Kunci dan strategi idempotensi

Karena Sheets tetap dapat diurutkan/disisipkan baris dan belum ada ID baris stabil yang terverifikasi, gunakan **snapshot penuh berversi** untuk fase awal:

1. Setiap sync membuat `sync_run_id` baru dan menulis seluruh isi kedua sheet ke tabel staging.
2. Periksa bahwa kedua sheet selesai dibaca, jumlah baris masuk akal, tanggal/angka terparse, dan checksum dihitung.
3. Jika valid, tandai run sebagai aktif dalam satu transaksi atau ubah pointer `active_sync_run_id` secara atomik. Dashboard membaca hanya run aktif.
4. Jika gagal, tandai run gagal dan biarkan snapshot aktif sebelumnya tetap tersedia.
5. Simpan beberapa snapshot terakhir untuk audit/rollback; tetapkan retensi setelah ukuran data diketahui.

Dengan pola ini, nomor baris hanya metadata diagnostik, bukan kunci permanen. UUID database tetap primary key. Jangan memakai hash nilai sebagai satu-satunya unique key karena duplikasi baris yang sah dan koreksi nilai dapat membuat identitas salah.

Jika kelak perlu sinkronisasi delta, tambahkan ID sumber UUID yang immutable pada sheet setelah disetujui operator; baru setelah itu gunakan upsert per baris. Jangan menambahkan kolom atau mengubah spreadsheet tanpa persetujuan.

## 6. Implementasi yang sudah ada

- Migration SQL membuat staging privat, kontrol sync dan riwayat run; read model memublikasikan view read-only `irrigation_activities`, `solar_index`, dan `irrigation_sync_status`.
- Snapshot penuh aktif terakhir: `ZPAS637` ID 13 (19.858 baris) dan `Index Solar` ID 14 (151 baris). Promosi kedua snapshot berjalan atomik; kegagalan tidak mengganti snapshot aktif sebelumnya.
- Edge Function `irrigation-sync` berstatus ACTIVE versi 3. Ia membaca Google GViz di server, menulis staging melalui service-role secret, mempromosikan snapshot setelah validasi jumlah baris, dan mencatat durasi tiap fase serta total. Service-role key tidak ada di browser.
- Semua pengunjung dapat meminta sync manual tanpa CAPTCHA. Database menegakkan satu run aktif, lease 15 menit, dan cooldown global 5 menit; tidak ada limit harian tambahan.
- Supabase Cron `irrigation-sheet-sync-daily` aktif dengan jadwal `0 18 * * *` (01.00 WIB). Manual dan terjadwal menggunakan lock/cooldown yang sama; bila manual sync baru saja dijalankan, Cron dapat tertolak cooldown. Sync tersebut tetap sudah mengambil snapshot terbaru.

## 7. Perubahan dashboard pada branch ini

- `app.js` membaca status dan dua view Supabase, melakukan pagination 1.000 baris dengan empat rentang `source_row_number` paralel, serta mem-pin setiap query ke snapshot ID dari status supaya halaman data tidak mencampur dua snapshot. Tidak memakai OFFSET.
- Heartbeat 5-menit hanya membaca status; jika kedua snapshot ID tidak berubah, browser melewati unduhan ulang puluhan ribu baris.
- Adapter mempertahankan format CSV internal agar parser, KPI, filter, dan grafik lama tetap digunakan. Index Solar juga dipetakan ke parser yang sama.
- Edge Function mengimpor hingga 500 baris per RPC dengan tiga batch paralel per sheet (RPC SQL membatasi 500 baris).
- Tombol Sync memanggil Edge Function. Browser menggunakan publishable key, bukan service-role key.
- Permintaan GViz awal dari `index.html` telah dihapus agar browser tidak lagi mengambil data operasional langsung dari Google Sheets. Versi aplikasi dan service worker dinaikkan ke `v1.23.40` untuk memuat perubahan ini tanpa cache lama.
- View `irrigation_dashboard_summary` menyediakan agregat snapshot ringkas untuk ditampilkan ketika detail 20 ribu baris sedang dimuat.
- Snapshot Supabase terakhir disimpan sebagai cache lokal IndexedDB. Browser menampilkan snapshot terakhir sambil memvalidasi ID aktif; kegagalan jaringan tidak langsung menggantinya dengan data contoh.
- Jika Supabase tidak dapat dibaca saat pertama kali dimuat, aplikasi masih menyediakan data contoh dengan label yang jelas.

## 8. Verifikasi dan status rilis

- Lulus: `node --check app.js`.
- Lulus: `node tests/supabase-adapter.cjs` — pemetaan activity dan Index Solar cocok dengan parser lama; paging paralel mempertahankan urutan dan filter snapshot.
- View `irrigation_dashboard_summary` live telah direkonsiliasi: 19.858 aktivitas; 68.424,26 Ha; 2.356.094,47 L; 273.884,4 jam; Rp106.888.159.183; dan 11.703.074 m³ air.
- Lulus: `node tests/audit.cjs` — fixture 17.131 baris dan audit snapshot historis. Audit mengeluarkan stderr `Kolom tidak ditemukan: Biaya Total`, tetapi proses selesai dengan exit code 0.
- Lulus: `git diff --check`.
- Investigasi 500: PostgREST mengembalikan SQLSTATE `57014` (statement timeout) untuk halaman OFFSET di sekitar baris 7.000; rentang berindeks `source_row_number` pada baris 7.002 dan 19.002 terbukti HTTP 200. Pagination telah dialihkan ke rentang keyset.
- Browser end-to-end belum lulus/terkonfirmasi: Chromium yang dipasang untuk uji tidak dapat start karena `libnss3.so`, `libnssutil3.so`, dan `libnspr4.so` tidak tersedia di environment. QA visual tab, filter, ekspor, dan mobile harus dijalankan setelah deploy.
- Workflow GitHub Pages hanya deploy pada push ke `main`; web belum dideploy dari branch ini.

## 9. Langkah terakhir sebelum merge/deploy

1. Jalankan uji browser end-to-end pada environment dengan Chromium beserta library sistem yang diperlukan; cek semua enam tab, filter, ekspor CSV, tampilan mobile, dan alur pemuatan Supabase.
2. Pastikan deployment preview menampilkan snapshot Supabase (bukan fixture), badge sumber benar, dan tombol Sync memberi respons yang sesuai untuk berhasil/cooldown/sedang berjalan.
3. Setelah QA disetujui, merge branch ke `main`; workflow GitHub Pages akan deploy otomatis. Pertahankan spreadsheet sebagai sumber utama dan hindari perubahan kredensial server-side di web.
