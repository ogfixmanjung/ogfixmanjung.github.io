// Ujian database modul operasi (Misha): hari cuti, status item checklist, susulan,
// auto-selesai, notifikasi lewat, roster, supplier, payroll, idle task & KPI.
// Jalankan selepas: npx supabase db reset && psql -f akaun ujian (kata laluan ujian)
import { createClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';

const URL = process.env.SB_URL || 'http://127.0.0.1:54321';
const KEY = process.env.SB_KEY || 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH';
const PW = { owner: process.env.PW_OWNER || 'owner12345', supervisor: process.env.PW_SUPERVISOR || 'super12345', staff: process.env.PW_STAFF || 'staff12345' };

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log('  ✓', name);
  } catch (e) {
    console.error('  ✗', name, '\n   ', e.message);
    process.exitCode = 1;
  }
}
async function login(who) {
  const c = createClient(URL, KEY, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email: `${who}.ujian@ogfix.test`, password: PW[who] });
  if (error) throw error;
  return c;
}
const ok = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};
const fails = async (p, re) => {
  const { error } = await p;
  assert.ok(error, 'sepatutnya gagal');
  if (re) assert.match(error.message, re);
};
const kl = (offset = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).format(new Date(Date.now() + offset * 86400000));
const today = kl();
const uniq = Date.now().toString(36);

const owner = await login('owner');
const other = await login('supervisor'); // pekerja lain tanpa tanggungjawab khas
const misha = await login('staff'); // diberi tanggungjawab roster/supplier/payroll/frontdesk
const me = async (c) => ok(await c.rpc('auth_staff_id'));
const ownerId = await me(owner);
const otherId = await me(other);
const mishaId = await me(misha);

console.log('Tanggungjawab & akses');
await test('pekerja tidak boleh beri diri sendiri akses payroll', async () => {
  await fails(misha.from('staff').update({ responsibilities: ['payroll'] }).eq('id', mishaId));
});
await test('pemilik beri tanggungjawab roster, supplier, payroll & frontdesk', async () => {
  ok(await owner.from('staff').update({ responsibilities: ['roster', 'supplier', 'payroll', 'frontdesk'] }).eq('id', mishaId).select('id'));
});
await test('pemilik daftar pekerja tanpa akaun (Hakim) untuk roster & payroll', async () => {
  ok(await owner.from('staff').insert({ email: `hakim.${uniq}@ogfix.test`, full_name: `Hakim ${uniq}`, role: 'staff', employment_type: 'full_time' }).select('id'));
});
const hakimId = ok(await owner.from('staff').select('id').eq('full_name', `Hakim ${uniq}`).single()).id;

console.log('Hari cuti & tugasan harian');
let dailyTpl;
await test('pemilik cipta template harian (auto-selesai, langkau hari cuti)', async () => {
  dailyTpl = ok(
    await owner
      .from('task_templates')
      .insert({
        title: `Daily Task Misha ${uniq}`,
        task_type: 'daily',
        recurrence: 'daily',
        assign_mode: 'individual',
        assignee_ids: [mishaId],
        due_time: '21:00',
        requires_review: false,
        skip_off_days: true,
        kpi_key: 'daily_checklist',
        checklist: [
          { text: 'A. Mula shift', kind: 'heading' },
          { text: 'Kaunter bersih' },
          { text: 'Rekod stok masuk', conditional: true },
          { text: 'Follow-up quotation' },
        ],
        created_by: ownerId,
      })
      .select('*')
      .single(),
  );
});
await test('pekerja tidak boleh tanda hari cuti untuk diri sendiri', async () => {
  await fails(misha.from('staff_off_days').insert({ staff_id: mishaId, off_date: today, kind: 'off' }));
});
await test('hari cuti: tugasan harian TIDAK dijana', async () => {
  ok(await owner.from('staff_off_days').insert({ staff_id: mishaId, off_date: today, kind: 'off' }).select('id'));
  ok(await owner.rpc('generate_recurring_tasks', { p_date: today }));
  const rows = ok(await owner.from('tasks').select('id').eq('template_id', dailyTpl.id));
  assert.equal(rows.length, 0);
});
let daily;
await test('buang hari cuti → tugasan dijana sekali sahaja (tiada pendua)', async () => {
  ok(await owner.from('staff_off_days').delete().eq('staff_id', mishaId).eq('off_date', today).select('id'));
  ok(await owner.rpc('generate_recurring_tasks', { p_date: today }));
  ok(await misha.rpc('generate_recurring_tasks'));
  const rows = ok(await owner.from('tasks').select('*').eq('template_id', dailyTpl.id));
  assert.equal(rows.length, 1);
  daily = rows[0];
  assert.equal(daily.requires_review, false);
  assert.equal(daily.checklist[0].kind, 'heading');
  assert.equal(daily.checklist[2].conditional, true);
});
await test('hari cuti ditanda selepas tugasan dijana → tugasan dikecualikan (tidak dipadam)', async () => {
  ok(await owner.from('staff_off_days').insert({ staff_id: mishaId, off_date: today, kind: 'mc' }).select('id'));
  let t = ok(await owner.from('tasks').select('excused, excused_auto').eq('id', daily.id).single());
  assert.equal(t.excused, true);
  ok(await owner.from('staff_off_days').delete().eq('staff_id', mishaId).eq('off_date', today).select('id'));
  t = ok(await owner.from('tasks').select('excused').eq('id', daily.id).single());
  assert.equal(t.excused, false);
});

console.log('Status item checklist');
const items = () => daily.checklist.filter((c) => c.kind === 'item');
await test('N/A tanpa sebab ditolak', async () => {
  await fails(misha.rpc('task_item_update', { p_task: daily.id, p_item: items()[1].id, p_status: 'na', p_reason: '', p_follow_up: null, p_note: null }), /OSMS_REASON_REQUIRED/);
});
await test('Tertangguh tanpa tarikh susulan ditolak', async () => {
  await fails(misha.rpc('task_item_update', { p_task: daily.id, p_item: items()[2].id, p_status: 'deferred', p_reason: 'Pelanggan belum jawab', p_follow_up: null, p_note: null }), /OSMS_FOLLOWUP_REQUIRED/);
});
await test('pekerja lain tidak boleh kemas kini item tugasan Misha', async () => {
  await fails(other.rpc('task_item_update', { p_task: daily.id, p_item: items()[0].id, p_status: 'done', p_reason: null, p_follow_up: null, p_note: null }));
});
await test('Selesai merekod tarikh, masa & pengguna; tugasan bertukar Dalam Proses', async () => {
  const t = ok(await misha.rpc('task_item_update', { p_task: daily.id, p_item: items()[0].id, p_status: 'done', p_reason: null, p_follow_up: null, p_note: 'JOB-1001' }));
  const it = t.checklist.find((c) => c.id === items()[0].id);
  assert.equal(it.status, 'done');
  assert.equal(it.done_by, mishaId);
  assert.ok(it.done_at);
  assert.equal(it.note, 'JOB-1001');
  assert.equal(t.status, 'in_progress');
});
await test('hantar ditolak jika masih ada item Belum Mula', async () => {
  await fails(misha.rpc('task_submit', { p_task: daily.id, p_staff_note: null }), /OSMS_CHECKLIST_INCOMPLETE/);
});
await test('N/A (tiada kejadian) & Tertangguh → masuk senarai susulan', async () => {
  ok(await misha.rpc('task_item_update', { p_task: daily.id, p_item: items()[1].id, p_status: 'na', p_reason: 'Tiada stok masuk hari ini', p_follow_up: null, p_note: null }));
  ok(await misha.rpc('task_item_update', { p_task: daily.id, p_item: items()[2].id, p_status: 'deferred', p_reason: 'Pelanggan belum jawab', p_follow_up: kl(1), p_note: null }));
  const f = ok(await misha.from('task_followups').select('*').eq('task_id', daily.id));
  assert.equal(f.length, 1);
  assert.equal(f[0].status, 'open');
  assert.equal(f[0].follow_up_date, kl(1));
});
await test('hantar tugasan harian → terus Selesai (auto), mata penuh', async () => {
  const t = ok(await misha.rpc('task_submit', { p_task: daily.id, p_staff_note: 'OK' }));
  assert.equal(t.status, 'completed');
  assert.equal(t.points_awarded, t.points);
});
await test('susulan kekal selepas tugasan selesai & boleh diselesaikan dengan catatan', async () => {
  const f = ok(await misha.from('task_followups').select('*').eq('task_id', daily.id).single());
  await fails(misha.rpc('followup_update', { p_id: f.id, p_action: 'resolve', p_note: '', p_date: null }), /OSMS_REASON_REQUIRED/);
  const r = ok(await misha.rpc('followup_update', { p_id: f.id, p_action: 'resolve', p_note: 'Pelanggan setuju quotation', p_date: null }));
  assert.equal(r.status, 'resolved');
  const t = ok(await owner.from('tasks').select('checklist').eq('id', daily.id).single());
  assert.equal(t.checklist.find((c) => c.id === items()[2].id).status, 'deferred', 'sejarah asal kekal');
});
await test('pemilik boleh komen & minta pembetulan pada tugasan auto-selesai', async () => {
  ok(await owner.rpc('task_comment', { p_task: daily.id, p_text: 'Sila lampirkan Job ID' }));
  const t = ok(await owner.rpc('task_review', { p_task: daily.id, p_approve: false, p_quality: null, p_admin_note: 'Lengkapkan catatan' }));
  assert.equal(t.status, 'needs_revision');
  const ev = ok(await owner.from('task_events').select('action').eq('task_id', daily.id));
  assert.ok(ev.some((e) => e.action === 'comment'));
  assert.ok(ev.some((e) => e.action === 'item_done'));
});

console.log('Deadline & notifikasi');
await test('tugasan lewat: notifikasi dihantar SEKALI sahaja kepada pekerja & pemilik', async () => {
  const t = ok(
    await owner
      .from('tasks')
      .insert({ title: `Lewat ${uniq}`, assignee_id: mishaId, due_at: new Date(Date.now() - 3600e3).toISOString() })
      .select('id')
      .single(),
  );
  ok(await misha.rpc('osms_tick'));
  ok(await owner.rpc('osms_tick'));
  const mine = ok(await misha.from('notifications').select('type').eq('type', 'task_overdue').contains('data', { task_id: t.id }));
  const own = ok(await owner.from('notifications').select('type').eq('type', 'task_overdue_staff').contains('data', { task_id: t.id }));
  assert.equal(mine.length, 1);
  assert.equal(own.length, 1);
});
await test('peringatan hampir tamat tempoh dihantar sekali', async () => {
  const t = ok(await owner.from('tasks').insert({ title: `Hampir ${uniq}`, assignee_id: mishaId, due_at: new Date(Date.now() + 3600e3).toISOString() }).select('id').single());
  ok(await misha.rpc('osms_tick'));
  ok(await misha.rpc('osms_tick'));
  const n = ok(await misha.from('notifications').select('id').eq('type', 'task_due_soon').contains('data', { task_id: t.id }));
  assert.equal(n.length, 1);
});

console.log('Roster');
const monday = (() => {
  const d = new Date(Date.UTC(2031, 0, 6) + (Date.now() % 500) * 7 * 86400e3);
  return d.toISOString().slice(0, 10);
})();
const addDays = (iso, n) => new Date(Date.parse(iso) + n * 86400e3).toISOString().slice(0, 10);
let roster;
await test('pekerja tanpa akses roster tidak boleh cipta roster', async () => {
  await fails(other.from('rosters').insert({ week_start: monday }));
});
await test('Misha cipta roster & syif (termasuk cuti Hakim)', async () => {
  roster = ok(await misha.from('rosters').insert({ week_start: monday }).select('*').single());
  ok(
    await misha
      .from('roster_shifts')
      .insert([
        { roster_id: roster.id, staff_id: hakimId, work_date: monday, kind: 'work', start_time: '10:00', end_time: '19:00', break_minutes: 60, ot_hours: 1 },
        { roster_id: roster.id, staff_id: hakimId, work_date: addDays(monday, 1), kind: 'off' },
      ])
      .select('id'),
  );
});
await test('syif di luar minggu roster ditolak', async () => {
  await fails(misha.from('roster_shifts').insert({ roster_id: roster.id, staff_id: hakimId, work_date: addDays(monday, 9), kind: 'off' }));
});
await test('tidak boleh edar sebelum diluluskan', async () => {
  await fails(misha.rpc('roster_publish', { p_id: roster.id }), /OSMS_NOT_APPROVED/);
});
await test('hantar → Menunggu Kelulusan; pemilik dimaklumkan', async () => {
  const r = ok(await misha.rpc('roster_submit', { p_id: roster.id }));
  assert.equal(r.status, 'pending_approval');
  const n = ok(await owner.from('notifications').select('id').eq('type', 'roster_submitted').contains('data', { roster_id: roster.id }));
  assert.equal(n.length, 1);
});
await test('Misha tidak boleh luluskan roster / tukar status terus', async () => {
  await fails(misha.rpc('roster_review', { p_id: roster.id, p_approve: true, p_note: null }));
  await misha.from('rosters').update({ status: 'approved' }).eq('id', roster.id);
  assert.equal(ok(await owner.from('rosters').select('status').eq('id', roster.id).single()).status, 'pending_approval');
});
await test('syif dikunci semasa menunggu kelulusan', async () => {
  await fails(misha.from('roster_shifts').update({ ot_hours: 3 }).eq('roster_id', roster.id).eq('kind', 'work').select('id').then((r) => (r.data?.length ? r : { error: r.error || { message: 'tiada baris dikemas kini' } })));
});
await test('pemilik tolak tanpa sebab ditolak; lulus → hari cuti disegerakkan', async () => {
  await fails(owner.rpc('roster_review', { p_id: roster.id, p_approve: false, p_note: '' }), /OSMS_REASON_REQUIRED/);
  const r = ok(await owner.rpc('roster_review', { p_id: roster.id, p_approve: true, p_note: null }));
  assert.equal(r.status, 'approved');
  const off = ok(await owner.from('staff_off_days').select('*').eq('roster_id', roster.id));
  assert.equal(off.length, 1);
  assert.equal(off[0].staff_id, hakimId);
});
await test('pekerja lain belum nampak roster sebelum diedarkan; selepas edar boleh nampak', async () => {
  assert.equal(ok(await other.from('rosters').select('id').eq('id', roster.id)).length, 0);
  ok(await misha.rpc('roster_publish', { p_id: roster.id }));
  assert.equal(ok(await other.from('rosters').select('id').eq('id', roster.id)).length, 1);
});

console.log('Supplier');
let sup, ret;
await test('pekerja tanpa akses supplier tidak nampak data supplier', async () => {
  sup = ok(await misha.from('suppliers').insert({ name: `Supplier ${uniq}` }).select('*').single());
  assert.equal(ok(await other.from('suppliers').select('id')).length, 0);
});
await test('return: tidak boleh Selesai semasa menunggu supplier', async () => {
  ret = ok(await misha.from('supplier_returns').insert({ supplier_id: sup.id, product_name: 'Casing A10', quantity: 2, reason: 'rosak' }).select('*').single());
  ok(await misha.from('supplier_returns').update({ status: 'menunggu_supplier' }).eq('id', ret.id).select('id'));
  await fails(misha.from('supplier_returns').update({ status: 'selesai' }).eq('id', ret.id).select('id'), /OSMS_(BAD_TRANSITION|RETURN_NOT_READY)/);
});
await test('return: Selesai memerlukan rekod refund / credit note', async () => {
  ok(await misha.from('supplier_returns').update({ status: 'diluluskan' }).eq('id', ret.id).select('id'));
  await fails(misha.from('supplier_returns').update({ status: 'selesai' }).eq('id', ret.id).select('id'), /OSMS_RETURN_RESOLUTION/);
  const r = ok(await misha.from('supplier_returns').update({ status: 'selesai', resolution: 'refund', refund_amount: 40 }).eq('id', ret.id).select('*').single());
  assert.ok(r.closed_at);
});
const period = `${today.slice(0, 7)}-01`;
await test('penyata supplier: baki dikira; laporan dihantar; Misha tidak boleh luluskan', async () => {
  const st = ok(await misha.from('supplier_statements').insert({ supplier_id: sup.id, period }).select('*').single());
  ok(await misha.from('supplier_statement_lines').insert({ statement_id: st.id, invoice_no: 'INV-1', invoice_amount: 1000, paid_amount: 300, credit_amount: 50 }).select('id'));
  const rep = ok(await misha.rpc('supplier_report_submit', { p_period: period, p_notes: null }));
  assert.equal(rep.status, 'pending_approval');
  assert.equal(Number(rep.total_outstanding), 650);
  await fails(misha.rpc('supplier_report_review', { p_id: rep.id, p_approve: true, p_note: null }));
  await fails(misha.from('supplier_statement_lines').insert({ statement_id: st.id, invoice_no: 'INV-2', invoice_amount: 1 }), /OSMS_LOCKED/);
  const ap = ok(await owner.rpc('supplier_report_review', { p_id: rep.id, p_approve: true, p_note: null }));
  assert.equal(ap.status, 'approved');
});

console.log('Payroll');
let run;
await test('tanpa tarikh cut-off: payroll tidak boleh dicipta', async () => {
  await fails(misha.rpc('payroll_run_create', { p_period: period }), /OSMS_PAYROLL_NOT_CONFIGURED/);
});
await test('pemilik tetapkan cut-off; Misha cipta draf payroll', async () => {
  ok(await owner.from('app_settings').upsert({ key: 'payroll', value: { cutoff_day: 25, submit_days: 3 } }).select('key'));
  run = ok(await misha.rpc('payroll_run_create', { p_period: period }));
  assert.equal(run.status, 'draft');
  assert.equal(run.period_end, `${today.slice(0, 7)}-25`);
});
await test('payroll sulit: pekerja lain tidak nampak gaji', async () => {
  assert.equal(ok(await other.from('payroll_items').select('id')).length, 0);
  assert.equal(ok(await other.from('staff_pay').select('staff_id')).length, 0);
  await fails(other.rpc('payroll_item_save', { p_item: '00000000-0000-0000-0000-000000000000', p_data: {}, p_reason: 'x' }));
});
await test('Misha tidak boleh ubah item payroll terus (tanpa sebab)', async () => {
  const it = ok(await misha.from('payroll_items').select('id').eq('run_id', run.id).eq('staff_id', hakimId).single());
  await fails(misha.from('payroll_items').update({ basic_pay: 9999 }).eq('id', it.id).select('id').then((r) => (r.data?.length ? r : { error: r.error || { message: 'tiada baris' } })));
  await fails(misha.rpc('payroll_item_save', { p_item: it.id, p_data: { basic_pay: 1800 }, p_reason: '' }), /OSMS_REASON_REQUIRED/);
});
await test('hantar payroll tidak lengkap (caruman belum diisi) ditolak', async () => {
  await fails(misha.rpc('payroll_run_submit', { p_run: run.id }), /OSMS_PAYROLL_INCOMPLETE/);
});
await test('isi payroll (sebab direkod), jumlah dikira, hantar → pemilik luluskan → dikunci', async () => {
  const its = ok(await misha.from('payroll_items').select('*').eq('run_id', run.id));
  for (const it of its) {
    ok(
      await misha.rpc('payroll_item_save', {
        p_item: it.id,
        p_data: { basic_pay: 1800, ot_hours: 2, ot_rate: 15, allowances: [{ name: 'Insentif', amount: 100 }], epf_employee: 0, epf_employer: 0, socso_employee: 0, socso_employer: 0, eis_employee: 0, eis_employer: 0, pcb: 0 },
        p_reason: 'Kemasukan awal',
      }),
    );
  }
  const it = ok(await misha.from('payroll_items').select('*').eq('run_id', run.id).eq('staff_id', hakimId).single());
  assert.equal(Number(it.gross_pay), 1930);
  assert.equal(Number(it.net_pay), 1930);
  const ch = ok(await misha.from('payroll_changes').select('*').eq('item_id', it.id));
  assert.ok(ch.some((c) => c.reason === 'Kemasukan awal' && c.actor_id === mishaId));
  ok(await misha.rpc('payroll_run_submit', { p_run: run.id }));
  await fails(misha.rpc('payroll_run_review', { p_run: run.id, p_approve: true, p_note: null }));
  const ap = ok(await owner.rpc('payroll_run_review', { p_run: run.id, p_approve: true, p_note: null }));
  assert.equal(ap.status, 'approved');
  await fails(misha.rpc('payroll_item_save', { p_item: it.id, p_data: { basic_pay: 1 }, p_reason: 'cuba' }), /OSMS_LOCKED/);
});

console.log('Template ikut cut-off payroll');
await test('tugasan payroll dijana sehari selepas tarikh cut-off', async () => {
  const yesterday = kl(-1);
  const dom = Number(yesterday.slice(8, 10));
  ok(await owner.from('app_settings').upsert({ key: 'payroll', value: { cutoff_day: dom, submit_days: 3 } }).select('key'));
  const tpl = ok(
    await owner
      .from('task_templates')
      .insert({ title: `Payroll ${uniq}`, task_type: 'monthly', recurrence: 'monthly', anchor: 'payroll_cutoff', kpi_key: 'payroll', assign_mode: 'individual', assignee_ids: [mishaId], skip_off_days: false, created_by: ownerId })
      .select('id')
      .single(),
  );
  ok(await owner.rpc('generate_recurring_tasks', { p_date: today }));
  assert.equal(ok(await owner.from('tasks').select('id').eq('template_id', tpl.id)).length, 1);
});

console.log('Idle task & KPI');
await test('idle task: pekerja boleh rekod, tidak wajib', async () => {
  const it = ok(await owner.from('idle_tasks').insert({ title: 'Susun aksesori' }).select('id').single());
  ok(await misha.from('idle_task_logs').insert({ idle_task_id: it.id, note: 'Rak 2 siap' }).select('id'));
  assert.equal(ok(await misha.from('idle_task_logs').select('id')).length, 1);
});
await test('KPI Misha: dikira daripada data sebenar; KPI POS/job = tiada data', async () => {
  ok(await misha.rpc('task_start', { p_task: daily.id }));
  assert.equal(ok(await misha.rpc('task_submit', { p_task: daily.id, p_staff_note: 'Dibetulkan' })).status, 'completed');
  const k = ok(await misha.rpc('kpi_staff', { p_staff: mishaId, p_from: kl(-30), p_to: today }));
  const by = Object.fromEntries(k.map((x) => [x.key, x]));
  for (const key of ['checklist', 'on_time', 'pos_records', 'job_registration', 'roster_on_time', 'supplier_return', 'supplier_statement', 'payroll']) assert.ok(by[key], key);
  assert.equal(by.pos_records.status, 'no_data');
  assert.equal(by.pos_records.value, null);
  assert.equal(by.checklist.detail.na, 1, 'N/A dikira berasingan');
  assert.equal(by.checklist.den, 2, 'N/A tidak masuk pembahagi');
});
await test('pekerja tidak boleh lihat KPI pekerja lain', async () => {
  await fails(other.rpc('kpi_staff', { p_staff: mishaId, p_from: kl(-30), p_to: today }));
});

console.log(`\n${passed} ujian lulus.`);
