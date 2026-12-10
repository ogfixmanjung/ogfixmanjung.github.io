// Ujian hujung-ke-hujung OSMS dalam browser sebenar (Playwright) terhadap Supabase lokal.
// Prasyarat: Supabase lokal hidup, akaun ujian dicipta, aplikasi dihidangkan di BASE.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const BASE = process.env.BASE || 'http://127.0.0.1:3000/osms';
const SHOTS = process.env.SHOTS || '/tmp/osms-shots';
const PW = { owner: 'owner12345', supervisor: 'super12345', staff: 'staff12345' };
fs.mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch();
const errors = [];
let passed = 0;

async function session(who, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, ...opts });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`[${who}] ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource|P0001/.test(m.text())) errors.push(`[${who}] ${m.text()}`);
  });
  await page.goto(`${BASE}/login/`);
  await page.getByLabel('Email').fill(`${who}.ujian@ogfix.test`);
  await page.getByLabel('Kata laluan').fill(PW[who]);
  await page.getByRole('button', { name: 'Log Masuk' }).click();
  await page.waitForURL(`${BASE}/`);
  await page.getByRole('heading', { level: 1 }).waitFor();
  return { ctx, page };
}

async function step(name, fn) {
  try {
    await fn();
    passed++;
    console.log('  ✓', name);
  } catch (e) {
    console.error('  ✗', name, '\n   ', e.message.split('\n')[0]);
    for (const x of [owner, staff]) if (x) await x.page.screenshot({ path: `${SHOTS}/FAIL-${name.slice(0, 20).replace(/\W+/g, '_')}-${x.page.context()._who || ''}${Math.random().toString(36).slice(2, 5)}.png` }).catch(() => {});
    process.exitCode = 1;
  }
}

const addDaysIso = (n) => new Date(Date.now() + 8 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
const shot = (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });

// ---------------------------------------------------------------------------
console.log('Log masuk');
await step('kata laluan salah menunjukkan mesej', async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login/`);
  await page.getByLabel('Email').fill('owner.ujian@ogfix.test');
  await page.getByLabel('Kata laluan').fill('salah-salah');
  await page.getByRole('button', { name: 'Log Masuk' }).click();
  await page.getByRole('alert').getByText('Email atau kata laluan salah.').waitFor();
  await ctx.close();
});
await step('halaman dilindungi dialih ke log masuk', async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/tasks/`);
  await page.waitForURL(`${BASE}/login/`);
  await ctx.close();
});
await step('daftar dengan email tidak berdaftar ditolak', async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/register/`);
  await page.getByLabel('Email').fill('orang.luar@contoh.com');
  await page.getByLabel('Kata laluan', { exact: true }).fill('abcdefgh1');
  await page.getByLabel('Sahkan kata laluan').fill('abcdefgh1');
  await page.getByRole('button', { name: 'Daftar akaun' }).click();
  await page.getByRole('alert').getByText(/belum didaftarkan oleh pemilik/).waitFor();
  await ctx.close();
});

var owner, staff;
const sup = { get page() { return owner.page; } };
owner = await session('owner');
staff = await session('staff', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

console.log('Pemilik');
await step('dashboard pemilik dipaparkan', async () => {
  await owner.page.getByText('Ringkasan operasi pekerja').waitFor();
  await owner.page.getByText('Pekerja aktif').waitFor();
  await shot(owner.page, '01-owner-dashboard');
});

let newStaffEmail = `baharu${Date.now()}@ogfix.test`;
await step('pemilik tambah pekerja baharu', async () => {
  const p = owner.page;
  await p.goto(`${BASE}/staff/new/`);
  await p.getByLabel('Nama penuh').fill('Aiman Baharu');
  await p.getByLabel('Email log masuk').fill(newStaffEmail);
  await p.getByLabel('Jawatan').selectOption({ label: 'Sales Executive' });
  if (await p.getByLabel('Penyelia').count()) throw new Error('medan Penyelia masih ada');
  const roles = await p.getByLabel('Akses sistem').locator('option').allTextContents();
  assert.deepEqual(roles, ['Pekerja', 'Pemilik']);
  await shot(p, '02-staff-form');
  await p.getByRole('button', { name: 'Simpan' }).click();
  await p.waitForURL(/\/staff\/view\/\?id=/);
  await p.getByText('Belum mendaftar').first().waitFor();
  await p.getByText('Sales Executive').first().waitFor();
  await shot(p, '03-staff-profile');
});

await step('pekerja baharu boleh daftar akaun sendiri', async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/register/`);
  await page.getByLabel('Email').fill(newStaffEmail);
  await page.getByLabel('Kata laluan', { exact: true }).fill('baharu12345');
  await page.getByLabel('Sahkan kata laluan').fill('baharu12345');
  await page.getByRole('button', { name: 'Daftar akaun' }).click();
  // Pengesahan email dimatikan di Supabase lokal: terus log masuk
  await page.waitForURL(`${BASE}/`);
  await page.getByText('Apa perlu dibuat hari ini').waitFor();
  await ctx.close();
});

let taskUrl;
await step('pemilik beri tugasan kepada staff (checklist + perlu bukti)', async () => {
  const p = owner.page;
  await p.goto(`${BASE}/tasks/new/`);
  await p.getByLabel('Tajuk tugasan').fill('Kemas & susun rak aksesori');
  await p.getByLabel('Penerangan').fill('Susun ikut jenama. Ambil gambar sebelum & selepas.');
  await p.getByRole('button', { name: /Staff Ujian/ }).click();
  await p.getByLabel('Keutamaan').selectOption('high');
  await p.getByLabel('Mata tugasan').fill('20');
  const item = p.getByLabel('Tambah item');
  for (const txt of ['Lap rak', 'Susun casing ikut jenama', 'Label harga']) {
    await item.fill(txt);
    await item.press('Enter');
  }
  await p.getByText('Perlu bukti (gambar / fail)').click();
  await shot(p, '04-task-form');
  await p.getByRole('button', { name: 'Beri tugasan' }).click();
  await p.waitForURL(/\/tasks\/view\/\?id=/);
  taskUrl = p.url();
  await p.getByRole('heading', { name: 'Kemas & susun rak aksesori' }).waitFor();
});

console.log('Pekerja (telefon)');
await step('dashboard pekerja menunjukkan tugasan hari ini', async () => {
  const p = staff.page;
  await p.reload();
  await p.getByText('Kemas & susun rak aksesori').first().waitFor();
  await shot(p, '05-staff-dashboard-mobile');
});
await step('notifikasi tugasan baharu diterima', async () => {
  const p = staff.page;
  await p.goto(`${BASE}/notifications/`);
  await p.getByText('Tugasan baharu').first().waitFor();
  await shot(p, '06-staff-notifications');
});
await step('pekerja mula, tanda checklist, muat naik bukti dan hantar', async () => {
  const p = staff.page;
  await p.goto(taskUrl);
  await p.getByRole('button', { name: 'Mula Tugasan' }).click();
  await p.getByText('Tugasan dimulakan').waitFor();
  // Cubaan hantar tanpa lengkap → mesej ralat
  await p.getByRole('button', { name: 'Hantar untuk semakan' }).click();
  await p.getByText('Lengkapkan semua item checklist sebelum menghantar.').waitFor();
  for (const txt of ['Lap rak', 'Susun casing ikut jenama']) {
    const g = p.getByRole('radiogroup', { name: txt });
    await g.getByRole('radio', { name: 'Selesai' }).click();
    await g.getByRole('radio', { name: 'Selesai', checked: true }).waitFor();
  }
  // N/A wajib sebab
  await p.getByRole('radiogroup', { name: 'Label harga' }).getByRole('radio', { name: 'N/A' }).click();
  const na = p.getByRole('dialog');
  assert.equal(await na.getByRole('button', { name: 'Simpan' }).isDisabled(), true);
  await na.getByRole('button', { name: 'Tiada kes hari ini' }).click();
  await na.getByRole('button', { name: 'Simpan' }).click();
  await p.getByRole('radiogroup', { name: 'Label harga' }).getByRole('radio', { name: 'N/A', checked: true }).waitFor();
  await p.getByText('“Tiada kes hari ini”').waitFor();
  await p.getByRole('button', { name: 'Hantar untuk semakan' }).click();
  await p.getByText(/memerlukan bukti/).waitFor();
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  await p.locator('input[type=file]').setInputFiles({ name: 'rak.png', mimeType: 'image/png', buffer: png });
  await p.locator('img[alt="rak.png"]').waitFor();
  await p.getByLabel('Catatan pekerja').fill('Rak dah kemas, gambar dilampirkan.');
  await shot(p, '07-staff-task-in-progress');
  await p.getByRole('button', { name: 'Hantar untuk semakan' }).click();
  await p.getByText('Tugasan dihantar untuk semakan').waitFor();
  await p.getByText('Tugasan anda sedang menunggu semakan.').waitFor();
});

console.log('Semakan oleh pemilik');
await step('pemilik nampak tugasan dalam senarai kelulusan', async () => {
  const p = sup.page;
  await p.goto(`${BASE}/approvals/`);
  await p.getByText('Kemas & susun rak aksesori').waitFor();
  await shot(p, '08-approvals');
});
await step('pemilik minta pembetulan (perlu sebab)', async () => {
  const p = sup.page;
  await p.getByText('Kemas & susun rak aksesori').click();
  await p.getByRole('button', { name: 'Minta pembetulan' }).click();
  const dialog = p.getByRole('dialog');
  await assert.equal(await dialog.getByRole('button', { name: 'Minta pembetulan' }).isDisabled(), true);
  await dialog.getByLabel(/Apa yang perlu dibetulkan/).fill('Label harga belum lengkap untuk casing Samsung.');
  await dialog.getByRole('button', { name: 'Minta pembetulan' }).click();
  await p.getByText('Permintaan pembetulan dihantar').waitFor();
});
await step('pekerja nampak sebab pembetulan, sambung dan hantar semula', async () => {
  const p = staff.page;
  await p.goto(taskUrl);
  await p.getByText('Label harga belum lengkap untuk casing Samsung.').first().waitFor();
  await p.getByRole('button', { name: 'Sambung Tugasan' }).click();
  await p.getByText('Tugasan dimulakan').waitFor();
  await p.getByRole('button', { name: 'Hantar untuk semakan' }).click();
  await p.getByText('Tugasan dihantar untuk semakan').waitFor();
});
await step('pemilik luluskan dengan penilaian kualiti 4 → 16 mata', async () => {
  const p = sup.page;
  await p.goto(taskUrl);
  await p.getByRole('button', { name: 'Luluskan' }).click();
  const dialog = p.getByRole('dialog');
  await dialog.getByRole('radio', { name: '4' }).click();
  await dialog.getByText('→ 16 mata').waitFor();
  await dialog.getByRole('button', { name: 'Luluskan' }).click();
  await p.getByText('Tugasan diluluskan').waitFor();
  await p.getByText('Mata diperoleh').waitFor();
  await shot(p, '09-task-approved');
});
await step('pekerja nampak tugasan selesai & mata bulan ini', async () => {
  const p = staff.page;
  await p.goto(`${BASE}/`);
  await p.getByText('Mata bulan ini').waitFor();
  await p.getByRole('link', { name: /Mata bulan ini\s*16/ }).waitFor();
  await p.getByText('2/2 selesai').first().waitFor(); // item N/A tidak dikira
});

console.log('Template & tugasan berulang');
await step('pemilik cipta tugasan berulang harian untuk pekerja tertentu', async () => {
  const p = owner.page;
  await p.goto(`${BASE}/templates/edit/`);
  await p.getByLabel('Tajuk tugasan').fill('Semak & cas alat repair');
  await p.getByRole('tab', { name: 'Setiap hari' }).click();
  await p.getByRole('tab', { name: 'Pekerja tertentu' }).click();
  await p.getByRole('button', { name: /Staff Ujian/ }).click();
  const item = p.getByLabel('Tambah item');
  await item.fill('Cas soldering station');
  await item.press('Enter');
  await shot(p, '10-template-form');
  await p.getByRole('button', { name: 'Simpan' }).click();
  await p.waitForURL(`${BASE}/templates/`);
  await p.getByText('Semak & cas alat repair').waitFor();
  await shot(p, '11-templates');
});
await step('tugasan berulang dijana untuk pekerja dipilih', async () => {
  const p = staff.page;
  await p.goto(`${BASE}/tasks/`);
  await p.getByRole('tab', { name: 'Hari ini' }).click();
  await p.getByText('Semak & cas alat repair').waitFor();
});


console.log('Modul operasi (roster, supplier, payroll, KPI)');
await step('pemilik beri tanggungjawab Roster/Supplier/Payroll kepada staff & tanda hari off', async () => {
  const p = owner.page;
  await p.goto(`${BASE}/staff/`);
  await p.getByText('Staff Ujian').first().click();
  await p.waitForURL(/\/staff\/view\/\?id=/);
  await p.getByRole('button', { name: 'Tanda hari off' }).click();
  const d = p.getByRole('dialog');
  await d.getByLabel('Dari').fill(addDaysIso(3));
  await d.getByLabel('Jenis').selectOption('annual');
  await d.getByRole('button', { name: 'Simpan' }).click();
  await p.getByText('Cuti tahunan').first().waitFor();
  await p.getByRole('button', { name: 'Ubah' }).click();
  for (const r of ['Roster', 'Supplier', 'Payroll (sulit)']) await p.getByRole('button', { name: r, exact: true }).click();
  await p.getByRole('button', { name: 'Simpan' }).click();
  await p.getByText('Payroll (sulit)').first().waitFor();
  await shot(p, '15-staff-responsibilities');
});
await step('staff sediakan roster minggu depan dan hantar → Menunggu Kelulusan', async () => {
  const p = staff.page;
  await p.goto(`${BASE}/`);
  await p.goto(`${BASE}/roster/`);
  await p.getByRole('button', { name: 'Roster baharu' }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Teruskan' }).click();
  await p.getByRole('button', { name: 'Cipta roster' }).click();
  await p.waitForURL(/\/roster\/edit\/\?id=/);
  await p.getByRole('button', { name: /^Staff Ujian / }).first().click();
  await p.getByRole('dialog').getByRole('button', { name: 'Simpan' }).click();
  await p.getByText('12:00–21:00').first().waitFor();
  await shot(p, '16-roster-edit');
  await p.getByRole('button', { name: 'Hantar untuk kelulusan' }).click();
  await p.getByText('Roster dihantar kepada pemilik.').waitFor();
  await p.getByText('Menunggu Kelulusan').first().waitFor();
});
await step('pemilik luluskan roster; staff edarkan', async () => {
  const p = owner.page;
  await p.goto(`${BASE}/`);
  await p.getByText('Menunggu tindakan anda').waitFor();
  await p.goto(`${BASE}/roster/`);
  await p.getByText('Menunggu Kelulusan').first().click();
  await p.getByRole('button', { name: 'Luluskan' }).click();
  await p.getByText('Diluluskan').first().waitFor();
  const s = staff.page;
  await s.reload();
  await s.getByRole('button', { name: 'Edarkan kepada pekerja' }).click();
  await s.getByText('Diedarkan').first().waitFor();
});
await step('supplier: return tidak boleh Selesai terus; penyata & laporan dihantar', async () => {
  const p = staff.page;
  await p.goto(`${BASE}/suppliers/?tab=list`);
  await p.getByRole('button', { name: 'Supplier baharu' }).click();
  await p.getByRole('dialog').getByLabel(/Nama supplier/).fill('Supplier Ujian');
  await p.getByRole('dialog').getByRole('button', { name: 'Simpan' }).click();
  await p.getByText('Supplier Ujian').waitFor();
  await p.getByRole('tab', { name: 'Return' }).click();
  await p.getByRole('button', { name: 'Return baharu' }).click();
  let d = p.getByRole('dialog');
  await d.getByLabel(/Produk/).fill('Casing iPhone 15 retak');
  await d.getByRole('button', { name: 'Simpan' }).click();
  await p.getByText('Casing iPhone 15 retak').click();
  d = p.getByRole('dialog');
  const opts = await d.getByLabel('Status').locator('option').allTextContents();
  assert.deepEqual(opts, ['Belum Diproses', 'Menunggu Supplier'], 'tidak boleh lompat ke Selesai');
  await d.getByLabel('Status').selectOption('menunggu_supplier');
  await d.getByRole('button', { name: 'Simpan' }).click();
  await p.getByText('Menunggu Supplier: 1').waitFor();
  await p.getByRole('tab', { name: 'Penyata' }).click();
  await p.getByRole('button', { name: 'Penyata baharu' }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Simpan' }).click();
  await p.getByRole('button', { name: 'Tambah invois' }).click();
  d = p.getByRole('dialog');
  await d.getByLabel(/No. invois/).fill('INV-001');
  await d.getByLabel(/^Jumlah/).fill('500');
  await d.getByLabel(/^Dibayar/).fill('200');
  await d.getByText('RM 300.00').waitFor();
  await d.getByRole('button', { name: 'Simpan' }).click();
  await p.getByText('INV-001').waitFor();
  await shot(p, '17-supplier-statement');
  await p.getByRole('button', { name: 'Hantar laporan kepada pemilik' }).click();
  await p.getByText('Laporan dihantar kepada pemilik.').waitFor();
  await p.getByText(/dikunci/).first().waitFor();
});
await step('payroll: tiada cut-off → disekat; pemilik tetapkan; draf tidak lengkap tidak boleh dihantar', async () => {
  const p = staff.page;
  await p.goto(`${BASE}/payroll/`);
  await p.getByText('Tarikh cut-off payroll belum ditetapkan.').waitFor();
  const o = owner.page;
  await o.goto(`${BASE}/settings/?tab=payroll`);
  await o.getByLabel('Hari cut-off payroll').selectOption('0');
  await o.getByRole('button', { name: 'Simpan' }).click();
  await o.getByText('Berjaya disimpan').first().waitFor();
  await p.reload();
  await p.getByRole('button', { name: 'Cipta draf' }).click();
  await p.waitForURL(/\/payroll\/run\/\?id=/);
  await p.getByText(/pekerja masih mempunyai maklumat yang belum lengkap/).waitFor();
  await p.getByRole('cell', { name: /Staff Ujian/ }).waitFor();
  await shot(p, '18-payroll-draft');
  await p.getByRole('button', { name: 'Hantar kepada pemilik' }).click();
  await p.getByText(/Maklumat payroll belum lengkap\. Lengkapkan/).waitFor();
});
await step('pekerja tanpa akses payroll tidak nampak menu Payroll', async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login/`);
  await page.getByLabel('Email').fill(newStaffEmail);
  await page.getByLabel('Kata laluan').fill('baharu12345');
  await page.getByRole('button', { name: 'Log Masuk' }).click();
  await page.waitForURL(`${BASE}/`);
  await page.getByText('Apa perlu dibuat hari ini').waitFor();
  assert.equal(await page.getByRole('link', { name: 'Payroll' }).count(), 0);
  await page.goto(`${BASE}/payroll/`);
  await page.getByText('Anda tidak mempunyai kebenaran').waitFor();
  await ctx.close();
});
await step('KPI staff dikira daripada data sebenar', async () => {
  const p = staff.page;
  await p.goto(`${BASE}/kpi/`);
  await p.getByText('Pematuhan checklist').waitFor();
  await p.getByText('Roster siap sebelum Sabtu 6 PTG').waitFor();
  await shot(p, '19-kpi');
});

console.log('Lain-lain');
await step('pekerja tidak boleh buka halaman tetapan / pekerja', async () => {
  const p = staff.page;
  await p.goto(`${BASE}/settings/`);
  await p.getByText('Anda tidak mempunyai kebenaran').waitFor();
});
await step('tetapan: tambah jawatan baharu & tiada tab jabatan', async () => {
  const p = owner.page;
  await p.goto(`${BASE}/settings/`);
  if (await p.getByRole('tab', { name: 'Jabatan' }).count()) throw new Error('tab Jabatan masih ada');
  await p.getByRole('tab', { name: 'Jawatan' }).click();
  await p.getByRole('button', { name: 'Tambah baharu' }).click();
  await p.getByRole('dialog').getByLabel(/^Nama\*?$/).fill('Penyelaras Stok');
  await p.getByRole('dialog').getByRole('button', { name: 'Simpan' }).click();
  await p.getByText('Penyelaras Stok').waitFor();
  await p.getByRole('tab', { name: 'Log audit' }).click();
  await p.getByText('Penyelaras Stok').first().waitFor();
  await shot(p, '12-audit');
});
await step('tukar bahasa ke English & mod gelap', async () => {
  const p = owner.page;
  await p.goto(`${BASE}/profile/`);
  await p.getByRole('tab', { name: 'English' }).click();
  await p.getByRole('heading', { name: 'My Profile' }).waitFor();
  await p.getByRole('tab', { name: 'Dark' }).click();
  await p.goto(`${BASE}/`);
  await p.getByText('Staff operations overview').waitFor();
  await shot(p, '13-owner-dashboard-dark-en');
  // kembalikan
  await p.goto(`${BASE}/profile/`);
  await p.getByRole('tab', { name: 'Bahasa Melayu' }).click();
  await p.getByRole('tab', { name: 'Cerah' }).click();
});
await step('dashboard pemilik mengira tugasan', async () => {
  const p = owner.page;
  await p.goto(`${BASE}/`);
  await p.getByText('Prestasi mengikut pekerja').waitFor();
  await p.getByRole('table').getByText('Staff Ujian').waitFor();
  await shot(p, '14-owner-dashboard-final');
});

await browser.close();
if (errors.length) {
  console.error('\nRalat konsol:\n' + errors.join('\n'));
  process.exitCode = 1;
}
console.log(`\n${passed} langkah lulus${process.exitCode ? ', ada yang GAGAL' : ''}. Tangkapan skrin: ${SHOTS}`);
