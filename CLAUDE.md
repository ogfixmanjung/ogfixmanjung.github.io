# Panduan untuk Claude (dan sesiapa yang menyelenggara repo ini)

App **Terima Device OGFIX** ialah PWA statik untuk kedai repair phone: resit digital, status repair, serahan, waranti, kutipan harian dan komisen. Ia di-host di GitHub Pages: https://ogfixmanjung.github.io/

> Fail ini awam (repo dan GitHub Pages). **Jangan** tulis email, password, nombor telefon atau data pelanggan sebenar di sini.

## 1. Cara bekerja dengan owner (WAJIB)

- Balas dalam **Bahasa Melayu santai**, ringkas dan jelas. Owner bukan programmer.
- **Bincang dulu, jangan terus buat.** Bila owner bertanya ("boleh tak…", "macam mana…"), terangkan pilihan, beri cadangan, dan tanya apa yang perlu diputuskan.
- **Bina hanya selepas owner kata "ok buat"** (atau setuju dengan jelas). Kalau jawapan owner kabur, tanya semula.
- Selepas bina: uji, commit, push ke branch kerja, buka PR, kemudian tunggu.
- **Merge hanya bila owner kata "ok merge"** (atau "merge"). Selepas merge, sahkan `version.json` live menunjukkan versi baru.
- Repo lama `asyrafwork54-oss/SYSTEM-TERIMA-DEVICE-OGFIX` ialah repo redirect. **Jangan padam.**
- Folder `osms/` dan `osms-src/` ialah sistem berasingan (OSMS, pengurusan pekerja). Jangan ubah folder ini kecuali owner minta.

## 2. Struktur fail

| Fail | Isi |
|---|---|
| `index.html` | Kerangka app dan menu (`.nav`) |
| `resit.html` | Resit untuk pelanggan (link `resit.html?id=TOKEN` atau `#r=...`) |
| `kad.html` | Kad Waranti Digital untuk pelanggan (link `kad.html?id=TOKEN`, ada QR) |
| `waranti.html` | App mini **OGFIX Waranti** untuk staff (scan QR, semak, claim). Guna `js/app.js` dengan `data-mode="waranti"` |
| `waranti.webmanifest` | Manifest app Waranti (ikon `img/waranti-*.png`) |
| `js/vendor/qrcode.min.js`, `js/vendor/jsQR.min.js` | Jana QR (MIT) dan baca QR (Apache-2.0) |
| `js/app.js` | Hampir semua logik: router, borang, status, serahan, waranti, Kerja saya, Kutipan, Laporan, Tetapan |
| `js/render.js` | `STATUS`, terma lalai, `money`, `fmtDate`, `renderReceipt`, `customerLink` |
| `js/db-cloud.js` | Mod cloud (Firebase Auth + Firestore, compat SDK 10.14.1) |
| `js/db-local.js` | Mod tempatan (IndexedDB), digunakan untuk ujian |
| `js/db.js` | Pilih mod: `FIREBASE_CONFIG` ada → cloud, `null` → tempatan |
| `js/config.js` | Konfigurasi Firebase awam (bukan rahsia) |
| `js/export.js`, `js/viewer.js`, `js/logo.js` | Simpan resit (PNG/PDF), pemapar gambar, logo `ogfix.` (`OGFIX_LOGO()`) |
| `css/style.css` | Semua gaya, termasuk `@media print` |
| `sw.js` | Service worker (cache offline) |
| `firestore.rules` | Peraturan keselamatan Firestore (**templat**, lihat seksyen 4) |

## 3. Naik versi (setiap perubahan yang dikeluarkan)

Tukar **ketujuh-tujuh** tempat ini kepada nombor yang sama (contoh 27 → 28):

1. `js/app.js`: `const APP_VERSION = '28';`
2. `version.json`: `{ "v": "28" }`
3. `index.html`: semua `?v=28`
4. `resit.html`: semua `?v=28`
5. `waranti.html`: semua `?v=28`
6. `kad.html`: semua `?v=28`
7. `sw.js`: `const CACHE = 'ogfix-v28';`

App menyemak `version.json` dan memaparkan bar kemas kini kepada pengguna.

## 4. Firestore rules (owner publish sendiri)

- `firestore.rules` dalam repo menggunakan **placeholder** `EMAIL_OWNER@gmail.com`. Jangan commit email owner sebenar.
- Rules **tidak** dideploy secara automatik. Bila rules berubah, berikan owner **teks rules penuh** dengan email owner sudah diisi (owner beri email jika perlu), kemudian bimbing owner: Firebase Console → Firestore Database → Rules → padam semua → tampal → **Publish**.
- Ingatkan owner untuk semak dulu email owner dalam rules sedia ada sebelum memadam.
- Prinsip: staff yang diluluskan boleh baca dan tulis, tetapi setiap kemas kini mesti **menambah tepat satu log** atas nama sendiri (`logAppendedByMe`). Owner sahaja boleh padam dan ubah tetapan.

## 5. Data (Firestore)

| Koleksi | Isi |
|---|---|
| `jobs/{id}` | Satu device. Medan penting: `status`, `customer`, `device`, `pic`, `pickupCode`, `history[]`, `log[]`, `pickup{at, finalPrice, paid, method, warrantyDays, warrantyEnd}`, `warrantyOf`, `receiptToken`, `active` |
| `photos/{id}__{i}` | Gambar device (dataURL) |
| `receipts/{token}` | Salinan resit awam (tanpa passcode, gambar atau tandatangan) |
| `counters/{prefix}` | Nombor resit seterusnya |
| `config/shop` | Tetapan kedai |
| `config/staff` | `owner` + senarai `emails` staff yang diluluskan |
| `kutipan/{YYYY-MM-DD}` | Kutipan sehari: `cash, qr, tng, transfer, card, niagawan, note, month, date, log[]` |
| `kutipanSah/{YYYY-MM}` | Pengesahan bulan oleh owner. Bila wujud, bulan **dikunci** untuk staff. |

## 6. Peraturan perniagaan penting

- **Status:** diterima → diperiksa → menunggu_part → dibaiki → siap → diambil (atau batal).
- **WhatsApp:** `window.open` mesti dipanggil **terus dalam klik** (sebelum sebarang `await`), kerana iPhone menyekat tetingkap yang dibuka selepas proses async. Guna `waOpen()` (link `api.whatsapp.com/send`).
- **Tukar status:** simpan **dahulu**, kemudian papar `waPrompt()` (butang hijau untuk buka WhatsApp). Jangan buka WhatsApp sebelum simpan.
- **Data terkini:** sebelum ubah & simpan job, ambil salinan terkini dengan `freshJob()`. Halaman yang lama terbuka pegang log lama, dan rules akan tolak simpanan itu.
- **Simpanan tahan konflik (v38):** `freshJob()` / `freshById()` ambil salinan dari **server** (`DB.getJobFresh`, tunggu 3 saat, kalau offline guna cache; simpanan sendiri yang belum sampai server diutamakan). Kalau server tolak simpanan (`permission-denied`, sebab phone pegang salinan lama), `putJob` ambil versi server, gabung (medan yang staff ini ubah + log/sejarah baru), dan simpan semula (maks 3 kali). Serahan yang dah direkod oleh staff lain tidak ditindih (`ogfix/sudah-diambil`). Kalau tetap gagal, paparan dikembalikan kepada data server dan amaran "BELUM tersimpan" keluar. Resit pelanggan dihantar sebagai fungsi `(j) => R.publicPayload(j, settings)` supaya dijana dari versi akhir.
- **Jimat bacaan (v40):** Firebase percuma = 50,000 bacaan sehari (bila habis, app, kad dan resit tak boleh dimuat sampai kira-kira 4 petang waktu Malaysia). Jangan tambah kod yang baca banyak dokumen dari server berulang kali. Cara sekarang (`db-cloud.js`):
  - Job aktif: listener biasa.
  - Job 60 hari: dari cache phone + server `updatedAt > sync terakhir − 20 minit` (`changedSince`). Sync penuh dari server seminggu sekali. Rekod sync disimpan dalam `localStorage` `ogfixSync:UID`.
  - Perubahan semasa app dibuka: listener `changedSince(masa buka)`.
  - Job keluar dari senarai aktif: `refetch` (1 bacaan) supaya salinan lama tidak muncul balik.
  - Refresh / balik ke app: `resync` ambil perubahan sahaja.
  - Semua rekod (`allJobs({full})`): dari cache bila lengkap (`fullCount`) dan disync penuh < 7 hari; muatan serentak dikongsi (`fullLoading`).
  - Cache Firestore 250MB.
  - `kad.html` / `resit.html`: HTTP 429 → mesej "Server sibuk".
- **Kad Waranti:** dihantar selepas serahan (butang dalam notis serahan) atau dari kad Waranti di halaman job / app Waranti. QR = link `kad.html?id=TOKEN`. App Waranti cari job ikut `receiptToken`.
- **Mesej Siap:** templat `settings.siapMsg` dengan `{salam} {nama} {device} {resit} {kod} {harga} {link} {kedai} {nota}`. Baris yang kosong dibuang.
- **Kod ambil (v39/v40):** rawak, **tidak berulang** (termasuk job yang dah diambil) supaya carian kod hanya jumpa satu phone. Mod cloud: `newPickupCode()` tanya database untuk kod itu sahaja (`DB.codeTaken`, ~1 bacaan; offline = semak dalam phone sahaja). 4 digit; bila 8 kod 4 digit berturut-turut dah diguna, tukar ke 5 digit. Kod lama yang dah sama sebelum v39 kekal. Carian tetap boleh cari kod lama dan memaparkannya sebagai "kod lama".
- **Carian Senarai:** bila ada teks carian dan tapisan "Aktif", app cari dalam **semua rekod**.
- **Claim waranti:** job claim ada `warrantyOf`. Semasa serahan, "Sambung waranti asal" menyimpan `pickup.warrantyEnd`.
- **Waranti diasingkan (v30):** claim waranti dibuat dalam app Waranti sahaja (`waranti.html`). App utama tiada lagi halaman Claim, tapisan "Waranti aktif" atau butang Claim dalam borang Terima. Ia hanya ada link "🛡 App Waranti" / "Buka dalam app Waranti". Link lama `#/claim` dan `#/baru?claim=ID` dihala ke app Waranti. **Kekal dalam app utama:** pilih tempoh waranti semasa serahan, butang Hantar Kad Waranti, Tetapan waranti, dan job claim dalam Senarai / Kerja saya (technician repair macam biasa). Senarai "Waranti aktif" ada di halaman utama app Waranti.
- **Masalah pantas (v32):** butang dari `settings.quickProblems` mengisi ruang Masalah (dipisah koma). Harga **tidak** diisi auto. "Harga kali lepas" hanya rujukan: harga akhir job diambil yang lalu untuk model sama, dengan job yang buat kerja itu sahaja diutamakan. Claim dan RM0 tidak dikira.
- **Ujian device (v32):** masa terima sahaja (bukan serahan). Semua item `settings.testItems` dianggap OK, dan staff tekan yang rosak sahaja. Disimpan sebagai `job.test = { items, bad, dead }` dan dipapar dalam resit. Job lama tanpa `test` tidak dipaparkan checklist semasa edit, supaya tiada rekod "semua OK" palsu.
- **Job lambat (v32):** status Diterima / Diperiksa / Menunggu part / Dalam pembaikan yang tidak bertukar ≥ `settings.lateDays` (lalai 2) hari ditanda merah dalam Senarai dan Kerja saya. Siap dan Batal guna kad "Belum Diambil".
- **Semak rak (v33):** kad "📦 Semak Rak Hari Ini" (Senarai) menyenaraikan semua job Siap/Batal. Staff tekan "📦 Ada dalam rak", yang menyimpan `job.rackCheck = { at, by }` dan log `rak`. Butang "🤝 Dah diambil" membuka Rekod serahan. Semakan dikira untuk hari itu sahaja, dan esoknya perlu disemak semula.
- **Peringatan Kutipan (v33):** halaman Kutipan untuk hari ini memaparkan "Serahan hari ini" (bilangan dan bayaran direkod) dan kad semak rak. Selepas simpan kutipan, kad itu dibuka dan diserlahkan jika masih ada device belum disemak.
- **Tolak claim (v34, app Waranti):** butang "❌ Tolak claim" (waranti aktif). Wajib diisi: masalah yang customer bawa, sekurang-kurangnya satu sebab (`REJECT_REASONS`; Lain-lain wajib nota) dan sekurang-kurangnya 1 gambar bukti. Rekod ditambah pada **job asal** dalam `job.claimRejects[] = { at, by, reasons, problem, note, photoKey, photoCount }` beserta log `tolak`. Gambar disimpan di `photos/{photoKey}__{i}` (`photoKey = ID__tolakN`), dan dipadam bersama job. Selepas simpan, `waPrompt` menghantar sebab kepada customer. Status dan waranti job asal tidak berubah.
- **Pengesahan pemilik (v37, app Waranti):** butang Claim / Tolak claim hanya keluar selepas pemilik disahkan. Dibuka melalui scan QR (`#/t/TOKEN` atau QR resit) = disahkan `QR`. Dibuka melalui carian manual = staff minta customer sebut no. telefon dan taip, dan app semak sama dengan rekod (`normPhone`, min 9 digit) = `No. telefon`. Carian guna no. telefon penuh yang sama juga dikira disahkan. Disimpan dalam `sessionStorage` (`wVerify`). Selagi belum disahkan, no. telefon waranti aktif disembunyikan (`maskPhone`), dan `#/wclaim` / `#/wtolak` dihala balik ke `#/w/ID`. Direkod sebagai `job.claimVerify` (job claim, + log) dan `claimRejects[].verify`.
- **Gambar wajib claim (v34):** borang claim app Waranti wajib minimum `MIN_CLAIM_PHOTOS` (2) gambar.
- **Hubungi pelanggan (v35):** `contactBtns(job)` memaparkan "💬 WhatsApp" (chat kosong `waUrl(phone, '')`) dan "📞 Call" (`tel:+60…`) dalam halaman job (kad Hubungi Pelanggan) dan dalam setiap kad Kerja saya. Kedua-duanya ialah `<a>` biasa, tanpa `await`, supaya iPhone tidak menyekat. WhatsApp tiada link rasmi untuk terus call, jadi staff tekan 📞 dalam chat.
- **Kad Waranti auto selepas serahan (v36, app utama):** selepas Sahkan Serahan (`#/job/ID?serah=1`), jika waranti aktif dan kad belum pernah dihantar, `waPrompt` keluar sendiri dengan butang hijau "Hantar Kad Waranti ke WhatsApp". Tekan butang → `waOpen` (dalam klik) → `recordKad(job)` rekod `kadSent` + log `kad`, dan tetingkap ditutup. Bila ditutup, `?serah` dibuang dari URL supaya tidak keluar lagi. Staff masih perlu tekan Send dalam WhatsApp.
- **Mesej Kad Waranti (v36):** templat `settings.kadMsg` (Tetapan, ada butang "Guna semula ayat asal") dengan `{salam} {nama} {device} {resit} {kerja} {tempoh} {tamat} {link} {kedai}`. Ayat lalai bertajuk "INI RESIT WARANTI ANDA". Baris kosong dibuang (`fillTpl`, dikongsi dengan Mesej Siap). Jika `{link}` dipadam dari templat, link kad tetap ditambah di hujung.
- **Repair Terus (v41):** butang "⚡ Repair Terus" (`#/terus`, `viewTerus`) di Senarai app utama dan halaman utama app Waranti. Untuk kerja yang siap masa customer tunggu. Borang pendek: nama, telefon, jenama/model, kerja (kerja pantas), harga, cara bayar, waranti, PIC. Tiada tandatangan, kod ambil, ujian device atau serahan.
  - Job terus `status: 'diambil'`, `walkIn: true`, `pickup` diisi (dibayar penuh, `note` = kerja), `history` diterima → diambil.
  - Selepas simpan: app utama → `#/job/ID?serah=1`; app Waranti → `#/w/ID?terus=1` (pemilik disahkan "Kaunter"). `sendAfterPrompt` papar butang hijau Kad Waranti, atau resit (`walkInMsg`) jika tiada waranti.
  - Resit `walkIn` = "RESIT REPAIR" ringkas (kerja, bayaran, waranti). Dikira dalam Kutipan, Laporan dan Komisen macam biasa.
- **Kotak amaran (v41):** `settings.warnMsg` (Tetapan, ada "Guna semula ayat asal"), lalai `R.DEFAULT_WARN` "⚠️ JANGAN BAGI JATUH, PECAH, CALAR DAN MASUK AIR" + ayat waranti terbatal. Baris pertama tajuk besar. Dipapar dalam resit (bawah kepala) dan Kad Waranti (bawah baki hari). Kosong = tiada kotak. Resit awam lama tanpa medan ini guna ayat lalai.
- **Kutipan harian:** Jumlah = Cash + QR + QR TNG + Transfer + Card. Beza = Jumlah − Total Niagawan. Staff boleh isi dan nampak semua. Owner sahkan bulan untuk mengunci, dan boleh buka kunci. Tarikh akan datang tidak boleh diisi. Cetak ikut borang kertas (A4).
- **Komisen:** kedai mesti capai sasaran (`settings.commissionTarget`, lalai RM50,000) daripada **Jumlah Kutipan terkumpul ikut hari**. Bermula **hari** sasaran dicapai, setiap phone yang **dibayar (diambil) pada hari itu dan selepasnya** memberi PIC `commissionRate`% (lalai 10%) × harga akhir, dikira penuh. Claim RM0 dan job tanpa PIC tidak dikira. Technician boleh nampak progres kedai.

## 7. Ujian

- **Mod tempatan:** layan repo (`python3 -m http.server 8765`), dan dalam Playwright gantikan `js/config.js` dengan `window.FIREBASE_CONFIG = null;`. Data diisi melalui `LocalDB`.
- **Mod cloud:** Firebase emulator (`firebase-tools`, `--only auth,firestore --project demo-ogfix`) dengan `firestore.rules` (email owner ditukar kepada akaun ujian). App guna emulator bila `projectId` bermula dengan `demo-`.
- Uji dua pengguna (owner + staff), termasuk cubaan staff menulis terus ke database yang mesti **ditolak**.
- Gunakan **data rekaan sahaja** dalam ujian, screenshot dan video.
