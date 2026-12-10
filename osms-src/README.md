# OGFIX Staff Management System (OSMS)

Sistem pengurusan pekerja OGFIX MANJUNG. Ia dibuka di **https://ogfixmanjung.github.io/osms/** dan berasingan sepenuhnya daripada app Terima Device yang sedia ada (di `/`).

> **Status: Fasa 1, Bahagian A**: log masuk, peranan, pengurusan pekerja, dashboard pemilik dan pekerja, Daily Task, tugasan berulang, bukti tugasan, aliran kelulusan dan notifikasi.
> **Bahagian B (seterusnya)**: Idle Task, Checklist SOP, Daily Report dan Basic KPI.

---

## Kandungan

1. [Struktur projek](#1-struktur-projek)
2. [Teknologi](#2-teknologi)
3. [Panduan pemasangan (sekali sahaja)](#3-panduan-pemasangan-sekali-sahaja)
4. [Akaun ujian](#4-akaun-ujian)
5. [Panduan penggunaan](#5-panduan-penggunaan)
6. [Struktur database](#6-struktur-database)
7. [Keselamatan](#7-keselamatan)
8. [Pembangunan & ujian](#8-pembangunan--ujian)

---

## 1. Struktur projek

```
ogfixmanjung.github.io/
├── index.html, js/, css/ …   ← app Terima Device (TIDAK diubah)
├── .nojekyll                 ← supaya GitHub Pages hidang folder osms/_next
├── osms/                     ← hasil build OSMS (dihoskan di /osms/)
│   └── config.js             ← tetapan sambungan Supabase (isi sekali)
└── osms-src/                 ← kod sumber OSMS
    ├── src/app/              ← halaman (Next.js App Router)
    ├── src/components/       ← komponen UI
    ├── src/lib/              ← sambungan Supabase, bahasa, format tarikh
    ├── supabase/migrations/  ← struktur database + RLS
    ├── supabase/*.sql        ← skrip pemilik & akaun ujian
    ├── scripts/deploy.mjs    ← bina & salin ke ../osms
    └── tests/                ← ujian database & ujian browser
```

## 2. Teknologi

| Bahagian | Teknologi |
|---|---|
| Antara muka | Next.js 15 (eksport statik), TypeScript, Tailwind CSS 4 |
| Database | Supabase (PostgreSQL) dengan Row-Level Security |
| Log masuk | Supabase Auth (email + kata laluan, set semula kata laluan) |
| Fail / gambar | Supabase Storage (bukti tugasan peribadi, gambar profil) |
| Hosting | GitHub Pages (percuma) |

Tetapan sistem: Bahasa Melayu (pilihan Inggeris), RM, zon waktu Asia/Kuala_Lumpur, tarikh DD/MM/YYYY, masa 12 atau 24 jam, mod cerah, gelap atau ikut peranti.

---

## 3. Panduan pemasangan (sekali sahaja)

### 3.1 Cipta projek Supabase

1. Buka <https://supabase.com>, kemudian **Start your project** dan log masuk dengan akaun GitHub atau Google kedai.
2. Tekan **New project**:
   - Name: `ogfix-osms`
   - Database password: simpan di tempat selamat
   - Region: **Southeast Asia (Singapore)**
3. Tunggu 1–2 minit sehingga projek siap.

### 3.2 Pasang struktur database

1. Supabase Dashboard → **SQL Editor** → **New query**.
2. Salin seluruh isi [`supabase/migrations/20261210000001_osms_core.sql`](supabase/migrations/20261210000001_osms_core.sql), tampal, kemudian tekan **Run**.
3. Ulang langkah yang sama, **mengikut turutan**, untuk:
   - [`supabase/migrations/20261210000002_osms_tasks.sql`](supabase/migrations/20261210000002_osms_tasks.sql)
   - [`supabase/migrations/20261211000001_osms_task_ops.sql`](supabase/migrations/20261211000001_osms_task_ops.sql) — status item checklist, hari off, susulan, peringatan
   - [`supabase/migrations/20261211000002_osms_modules.sql`](supabase/migrations/20261211000002_osms_modules.sql) — roster, supplier, payroll, idle task, KPI

> Kalau ada mesej *"pg_cron tidak tersedia"*, itu bukan ralat. Tugasan berulang tetap dijana setiap kali sistem dibuka.

### 3.3 Tetapan log masuk (Authentication)

Supabase Dashboard → **Authentication**:

1. **URL Configuration**:
   - Site URL: `https://ogfixmanjung.github.io/osms/`
   - Redirect URLs: tambah `https://ogfixmanjung.github.io/osms/**`
2. **Sign In / Providers → Email**:
   - Pastikan *Email* dihidupkan.
   - *Minimum password length*: `8`.
   - *Confirm email*: boleh kekal hidup (disyorkan). Pekerja akan klik pautan dalam email selepas mendaftar.

> Perkhidmatan email percuma Supabase menghadkan bilangan email sejam. Jika ramai pekerja mendaftar serentak, minta mereka mendaftar berselang beberapa minit, atau sambungkan SMTP sendiri di **Authentication → Emails → SMTP Settings**.

### 3.4 Sambungkan aplikasi

1. Supabase Dashboard → **Project Settings → API** (atau **API Keys**).
2. Salin **Project URL** dan **anon / publishable key**. Jangan guna *service_role* atau *secret key*.
3. Buka fail [`../osms/config.js`](../osms/config.js) dan isi kedua-duanya:
   ```js
   window.OSMS_CONFIG = {
     supabaseUrl: 'https://xxxxxxxx.supabase.co',
     supabaseAnonKey: 'eyJ… atau sb_publishable_…',
   };
   ```
4. Commit ke branch `main`. Selepas 1–2 minit, buka <https://ogfixmanjung.github.io/osms/>.

### 3.5 Daftar akaun Pemilik

1. Buka [`supabase/daftar-pemilik.sql`](supabase/daftar-pemilik.sql), tukar email dan nama, kemudian jalankan di **SQL Editor**.
2. Buka `https://ogfixmanjung.github.io/osms/register/` dan daftar menggunakan email yang sama.
3. Log masuk. Anda akan masuk sebagai **Pemilik**.

### 3.6 Tambah pekerja

1. Log masuk sebagai Pemilik, kemudian **Pekerja → Tambah pekerja**.
2. Isi nama, **email** pekerja, jawatan dan akses sistem (Pekerja / Pemilik).
3. Minta pekerja buka sistem, tekan **Daftar akaun** dan guna email yang sama. Akaun dipautkan secara automatik.

> Hanya email yang telah ditambah oleh Pemilik boleh mendaftar. Orang luar tidak boleh membuka akaun.

---

## 4. Akaun ujian

Untuk menguji sebelum digunakan secara rasmi:

1. Buka [`supabase/akaun-ujian.sql`](supabase/akaun-ujian.sql) dan **tukar dua kata laluan** di bahagian atas (minimum 8 aksara).
2. Jalankan di **SQL Editor**. Dua akaun akan dicipta (email sudah disahkan):

| Akaun | Email | Peranan |
|---|---|---|
| Owner | `owner.ujian@ogfix.test` | Pemilik: akses penuh |
| Staff | `staff.ujian@ogfix.test` | Pekerja (Technician) |

3. Sebelum sistem digunakan secara rasmi, jalankan [`supabase/buang-akaun-ujian.sql`](supabase/buang-akaun-ujian.sql). Semua akaun `@ogfix.test` dan data ujiannya akan dibuang. Akaun sebenar tidak disentuh.

> Jangan simpan kata laluan sebenar dalam GitHub. Repo ini boleh dilihat oleh umum.

---

## 5. Panduan penggunaan

### Pemilik

| Tugas | Cara |
|---|---|
| Lihat prestasi | **Dashboard**: tapis ikut tarikh, pekerja dan cawangan. Klik mana-mana kad untuk lihat senarai. |
| Beri tugasan | **Tugasan baharu**: pilih seorang atau ramai pekerja, isi tajuk, keutamaan, mata, tarikh akhir, checklist, dan tanda *Perlu bukti* jika mahu gambar. |
| Tugasan berulang | **Template & Berulang → Template baharu**: pilih *Setiap hari / minggu / bulan*, hari, masa akhir dan kepada siapa (pekerja tertentu atau semua pekerja). Tugasan dijana secara automatik setiap hari. |
| Guna template | Semasa cipta tugasan, pilih **Guna template**, atau tekan **Guna sekarang** pada kad template. |
| Semak & luluskan | **Kelulusan**: buka tugasan, lihat checklist, bukti dan catatan, kemudian **Luluskan** (pilih kualiti 1–5) atau **Minta pembetulan** (wajib nyatakan sebab). |
| Pengecualian KPI | Dalam tugasan, pilih **Kecualikan daripada KPI** untuk cuti diluluskan, tiada stok atau faktor luar kawalan. Sebab wajib diisi. |
| Urus pekerja | **Pekerja**: profil, jawatan, status (Aktif / Bercuti / Tidak aktif / Berhenti), job scope dan jadual kerja. |
| Tetapan (Pemilik) | **Tetapan**: nama syarikat, format masa, peraturan tugasan, jawatan, kategori tugasan, cawangan dan log audit. |

| Hari off pekerja | **Pekerja → profil → Tanda hari off**. Tugasan harian tidak dijana pada hari tersebut. Roster yang diluluskan juga menanda hari off secara automatik. |
| Tanggungjawab khas | **Pekerja → Ubah → Tanggungjawab khas**: Roster, Supplier, Payroll (sulit), Frontdesk. Hanya pemegang Payroll dan pemilik boleh melihat gaji. |
| Roster | **Roster**: luluskan / tolak roster yang dihantar, atau buka semula dengan sebab. |
| Supplier | **Supplier → Penyata**: semak laporan bulanan dan luluskan. Sistem tidak membuat bayaran. |
| Payroll | **Tetapan → Payroll**: tetapkan hari cut-off. **Payroll → Maklumat gaji**: gaji asas, kadar OT, elaun tetap. Luluskan draf payroll dalam **Payroll**. |
| KPI | **KPI**: pilih pekerja dan tempoh. Setiap KPI menunjukkan formula; KPI tanpa data sebenar dipaparkan *Tiada data*. |
| Idle task | **Tetapan → Idle Task**: senarai kerja pilihan semasa masa lapang (tidak wajib). |

Mata tugasan diberi **hanya selepas diluluskan**, dengan formula `mata tugasan × (kualiti ÷ 5)`.

### Pekerja (paling mudah di telefon)

1. Buka sistem. **Dashboard** terus menunjukkan tugasan hari ini, disusun ikut keutamaan.
2. Tekan tugasan, kemudian **Mula Tugasan**.
3. Tanda status setiap item checklist: **Belum Mula, Dalam Proses, Selesai, N/A** (wajib sebab) atau **Tertangguh** (wajib sebab + tarikh susulan). Item tertangguh muncul dalam **Susulan**.
4. Tekan **Tambah gambar / fail** jika tugasan perlu bukti.
5. Tekan **Hantar untuk semakan**.
6. Jika pelanggan datang, tekan **Henti sementara** dan tulis sebab. Selepas itu tekan **Sambung Tugasan**.
7. Jika diminta pembetulan, sebab akan dipaparkan. Betulkan dan hantar semula.

### Persediaan tugasan Misha

1. Tambah Misha, Hakim, Acap, Azim dan Iqbal melalui **Pekerja → Tambah pekerja** (email dimasukkan di skrin, bukan dalam GitHub).
2. Jalankan [`supabase/misha-setup.sql`](supabase/misha-setup.sql) di SQL Editor. Ia memberi tanggungjawab Roster/Supplier/Payroll/Frontdesk kepada Misha, dan mencipta:
   - **Checklist Harian Misha** (A–D, 20 item; due 21:00; terus Selesai bila dihantar; tidak dijana pada hari off)
   - **Semakan Mingguan (Jumaat)** dan **Roster Minggu Berikutnya (Sabtu, sebelum 6:00 petang)**
   - **Return Barang Supplier (25hb)**, **Penyata Bayaran Supplier (26hb)** dan **Payroll Bulanan** (sehari selepas cut-off)
   - 8 Idle Task
3. Tetapkan hari cut-off dalam **Tetapan → Payroll** dan maklumat gaji dalam **Payroll → Maklumat gaji**.

Fail ini selamat dijalankan semula (templat dikemas kini, bukan diduplikasi).

Untuk "install" di telefon: buka link, kemudian **Add to Home Screen**.

---

## 6. Struktur database

Semua jadual mempunyai `branch_id` atau dipautkan kepada pekerja, jadi multi-cawangan (Fasa 3) boleh diaktifkan tanpa bina semula.

| Jadual | Kegunaan |
|---|---|
| `branches` | Cawangan (sedia untuk multi-branch) |
| `departments`, `positions` | Jabatan & jawatan (boleh diubah oleh Pemilik) |
| `staff` | Profil pekerja, peranan (`owner` / `supervisor` / `staff`), penyelia, status |
| `staff_departments` | Pekerja ↔ jabatan (struktur disimpan; pilihan jabatan & supervisor kini disembunyikan daripada skrin) |
| `app_settings` | Tetapan sistem (nama syarikat, format masa, peraturan tugasan) |
| `task_categories` | Kategori tugasan |
| `task_templates` | Template & tugasan berulang (harian / mingguan / bulanan) |
| `tasks` | Tugasan: status, keutamaan, kesukaran, mata, checklist, masa mula/selesai, masa digunakan, penilaian, pengecualian |
| `task_proofs` | Bukti tugasan (fail dalam storan peribadi `task-proofs`) |
| `task_events` | Sejarah setiap tugasan & aktiviti terkini |
| `notifications` | Notifikasi dalam sistem |
| `audit_log` | Rekod setiap perubahan (siapa, bila, apa) |
| `staff_off_days` | Hari off / cuti pekerja (manual atau daripada roster diluluskan) |
| `task_followups`, `task_reminders` | Susulan item tertangguh; rekod peringatan (supaya tidak berulang) |
| `rosters`, `roster_shifts` | Roster mingguan & syif (Draf → Menunggu Kelulusan → Diluluskan → Diedarkan) |
| `suppliers`, `supplier_returns` | Supplier & return barang (aliran status dikawal) |
| `supplier_statements`, `supplier_statement_lines`, `supplier_reports` | Penyata bayaran & laporan bulanan untuk kelulusan pemilik |
| `staff_pay`, `payroll_runs`, `payroll_items`, `payroll_changes` | Payroll (sulit; setiap perubahan direkod bersama sebab) |
| `idle_tasks`, `idle_task_logs` | Idle task pilihan & rekod |

**Status tugasan**: Belum dimulakan → Sedang dilakukan → Menunggu semakan → Selesai, ditambah *Perlu pembetulan* dan *Tergendala*. **Lewat** dikira secara automatik apabila tarikh akhir berlalu dan tugasan belum dihantar.

**Disediakan untuk fasa seterusnya:** jenis tugasan `idle` dan `sop`, tahap kemahiran (0–5), kualiti dan kesukaran tugasan (untuk KPI berpemberat), dan pengecualian KPI yang adil.

## 7. Keselamatan

- **Row-Level Security** pada setiap jadual:
  - Pekerja hanya nampak profil dan tugasan sendiri.
  - Supervisor hanya nampak pekerja di bawah seliaannya.
  - Pemilik nampak semua.
- Pekerja **tidak boleh** mengubah status, mata atau markah secara terus. Semua tindakan (mula, simpan, hantar, henti) melalui fungsi database yang menyemak aliran kerja.
- Hanya pemilik boleh menukar peranan, status, email dan penyelia, dan pemilik tidak boleh menurunkan peranannya sendiri.
- Hanya email yang didaftarkan oleh pemilik boleh membuka akaun.
- Bukti tugasan disimpan dalam storan **peribadi** dengan pautan sementara (1 jam).
- Log audit merekod setiap perubahan, dan hanya pemilik boleh membacanya.
- Maklumat gaji hanya boleh dibaca oleh pemilik dan pemegang tanggungjawab **Payroll**. Semua perubahan payroll melalui fungsi database yang mewajibkan sebab.
- Roster, laporan supplier dan payroll dikunci semasa menunggu kelulusan; hanya pemilik boleh meluluskan.
- `config.js` hanya mengandungi *anon key*, yang memang direka untuk didedahkan. Jangan sekali-kali letak *service_role key* di mana-mana fail.

## 8. Pembangunan & ujian

Keperluan: Node.js 20+ dan Docker (untuk Supabase lokal).

```bash
cd osms-src
npm install
npm run db:start          # Supabase lokal (Docker)
npm run db:reset          # pasang migrasi
```

Cipta akaun ujian lokal: jalankan `supabase/akaun-ujian.sql` dengan kata laluan `owner12345`, `super12345` dan `staff12345` (ini yang dijangka oleh ujian):

```bash
npm run test:db           # 36 ujian keselamatan & aliran tugasan
npm run test:ops          # 42 ujian modul operasi (checklist, hari off, roster, supplier, payroll, KPI)
npm run build             # bina ke out-build/
npm run test:e2e          # 28 langkah ujian browser (perlu out-build dihidang di http://127.0.0.1:3000/osms/)
```

Untuk terbitkan versi baharu: `npm run deploy`. Ia membina dan menyalin ke `../osms/`, dan `config.js` dikekalkan. Kemudian commit dan merge ke `main`.

Jika menambah perubahan database, cipta fail migrasi baharu dalam `supabase/migrations/` dan jalankan di SQL Editor Supabase. Jangan ubah fail migrasi lama yang sudah dijalankan.
