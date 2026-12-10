// Ujian database OSMS (RLS + aliran tugasan) terhadap Supabase lokal.
// Jalankan: npx supabase start && psql ... -f akaun-ujian (kata laluan ujian) && node tests/db.test.mjs
import { createClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';

const URL = process.env.SB_URL || 'http://127.0.0.1:54321';
const KEY = process.env.SB_KEY || 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH';
const PW = {
  owner: process.env.PW_OWNER || 'owner12345',
  supervisor: process.env.PW_SUPERVISOR || 'super12345',
  staff: process.env.PW_STAFF || 'staff12345',
};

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

const owner = await login('owner');
const sup = await login('supervisor');
const staff = await login('staff');
const me = async (c) => ok(await c.rpc('auth_staff_id'));
const ownerId = await me(owner);
const supId = await me(sup);
const staffId = await me(staff);
const anon = createClient(URL, KEY, { auth: { persistSession: false } });

console.log('Akses & profil');
await test('anon tidak boleh baca pekerja', async () => {
  const { data } = await anon.from('staff').select('id');
  assert.equal((data || []).length, 0);
});
await test('anon tidak boleh daftar email yang tidak didaftarkan pemilik', async () => {
  const { error } = await anon.auth.signUp({ email: `rawak${Date.now()}@contoh.com`, password: 'abcdef123' });
  assert.ok(error, 'sepatutnya gagal');
});
await test('staff hanya nampak profil sendiri', async () => {
  const rows = ok(await staff.from('staff').select('id'));
  assert.deepEqual(rows.map((r) => r.id), [staffId]);
});
await test('supervisor nampak diri + pekerja seliaan', async () => {
  const rows = ok(await sup.from('staff').select('id'));
  assert.deepEqual(new Set(rows.map((r) => r.id)), new Set([supId, staffId]));
});
await test('owner nampak semua pekerja', async () => {
  const rows = ok(await owner.from('staff').select('id'));
  assert.ok(rows.length >= 3);
});
await test('staff boleh nampak direktori nama (tanpa email/telefon)', async () => {
  const rows = ok(await staff.from('staff_directory').select('*'));
  assert.ok(rows.length >= 3);
  assert.equal(rows[0].email, undefined);
});
await test('staff tidak boleh tukar peranan sendiri', async () => {
  const { error } = await staff.from('staff').update({ role: 'owner' }).eq('id', staffId);
  assert.ok(error);
});
await test('staff boleh tukar nama paparan & telefon sendiri', async () => {
  ok(await staff.from('staff').update({ display_name: 'Staf', phone: '0123' }).eq('id', staffId));
});
await test('owner tidak boleh turunkan peranan sendiri', async () => {
  const { error } = await owner.from('staff').update({ role: 'staff' }).eq('id', ownerId);
  assert.ok(error);
});
await test('staff tidak boleh ubah tetapan', async () => {
  const { data } = await staff.from('app_settings').update({ value: {} }).eq('key', 'company').select();
  assert.equal((data || []).length, 0);
});

console.log('Aliran tugasan');
let taskId;
await test('staff tidak boleh cipta tugasan', async () => {
  const { error } = await staff.from('tasks').insert({ title: 'Cuba', assignee_id: staffId });
  assert.ok(error);
});
await test('supervisor cipta tugasan untuk pekerja seliaan', async () => {
  const t = ok(await sup.from('tasks').insert({
    title: 'Kemas kaunter', assignee_id: staffId, priority: 'high', points: 20, requires_proof: true,
    checklist: [{ text: 'Lap meja' }, { text: 'Susun aksesori' }],
    due_at: new Date(Date.now() + 3600e3).toISOString(),
  }).select().single());
  taskId = t.id;
  assert.equal(t.checklist.length, 2);
  assert.equal(t.assigned_by, supId);
});
await test('supervisor tidak boleh beri tugasan kepada owner', async () => {
  const { error } = await sup.from('tasks').insert({ title: 'X', assignee_id: ownerId });
  assert.ok(error);
});
await test('staff menerima notifikasi tugasan baharu', async () => {
  const n = ok(await staff.from('notifications').select('*').eq('type', 'task_assigned'));
  assert.ok(n.some((x) => x.data.task_id === taskId));
});
await test('staff tidak boleh ubah mata / status secara terus', async () => {
  const { data } = await staff.from('tasks').update({ points_awarded: 999, status: 'completed' }).eq('id', taskId).select();
  assert.equal((data || []).length, 0);
  const t = ok(await owner.from('tasks').select('status, points_awarded').eq('id', taskId).single());
  assert.equal(t.status, 'not_started');
});
await test('staff mula tugasan', async () => {
  const t = ok(await staff.rpc('task_start', { p_task: taskId }));
  assert.equal(t.status, 'in_progress');
});
await test('hantar gagal jika checklist belum lengkap', async () => {
  const { error } = await staff.rpc('task_submit', { p_task: taskId, p_staff_note: null });
  assert.match(error.message, /CHECKLIST_INCOMPLETE/);
});
await test('staff tanda checklist (tidak boleh ubah teks)', async () => {
  const t0 = ok(await staff.from('tasks').select('checklist').eq('id', taskId).single());
  const t = ok(await staff.rpc('task_save_progress', {
    p_task: taskId, p_done_ids: t0.checklist.map((i) => i.id), p_staff_note: 'Siap kemas',
  }));
  assert.ok(t.checklist.every((i) => i.done));
});
await test('hantar gagal jika tiada bukti', async () => {
  const { error } = await staff.rpc('task_submit', { p_task: taskId, p_staff_note: null });
  assert.match(error.message, /PROOF_REQUIRED/);
});
await test('staff muat naik bukti', async () => {
  const path = `${taskId}/bukti-${Date.now()}.png`;
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  ok(await staff.storage.from('task-proofs').upload(path, png, { contentType: 'image/png' }));
  ok(await staff.from('task_proofs').insert({ task_id: taskId, storage_path: path, uploaded_by: staffId, mime_type: 'image/png' }));
});
await test('owner boleh lihat bukti; anon tidak boleh', async () => {
  const p = ok(await owner.from('task_proofs').select('storage_path').eq('task_id', taskId));
  assert.equal(p.length, 1);
  const { data } = await anon.storage.from('task-proofs').download(p[0].storage_path);
  assert.equal(data, null);
});
await test('staff hantar untuk semakan', async () => {
  const t = ok(await staff.rpc('task_submit', { p_task: taskId, p_staff_note: null }));
  assert.equal(t.status, 'pending_review');
});
await test('penyemak menerima notifikasi', async () => {
  const n = ok(await sup.from('notifications').select('*').eq('type', 'task_submitted'));
  assert.ok(n.some((x) => x.data.task_id === taskId));
});
await test('staff tidak boleh luluskan tugasan sendiri', async () => {
  const { error } = await staff.rpc('task_review', { p_task: taskId, p_approve: true, p_quality: 5, p_admin_note: null });
  assert.ok(error);
});
await test('minta pembetulan perlu sebab', async () => {
  const { error } = await sup.rpc('task_review', { p_task: taskId, p_approve: false, p_quality: null, p_admin_note: '' });
  assert.match(error.message, /REASON_REQUIRED/);
});
await test('supervisor minta pembetulan', async () => {
  const t = ok(await sup.rpc('task_review', { p_task: taskId, p_approve: false, p_quality: null, p_admin_note: 'Gambar kabur' }));
  assert.equal(t.status, 'needs_revision');
  assert.equal(t.revision_count, 1);
});
await test('staff hantar semula & supervisor luluskan (mata ikut kualiti)', async () => {
  ok(await staff.rpc('task_start', { p_task: taskId }));
  ok(await staff.rpc('task_submit', { p_task: taskId, p_staff_note: 'Gambar baharu' }));
  const t = ok(await sup.rpc('task_review', { p_task: taskId, p_approve: true, p_quality: 4, p_admin_note: 'Bagus' }));
  assert.equal(t.status, 'completed');
  assert.equal(t.points_awarded, 16);
});
await test('sejarah tugasan direkod', async () => {
  const ev = ok(await staff.from('task_events').select('action, to_status').eq('task_id', taskId).order('id'));
  assert.ok(ev.length >= 6);
});
await test('log audit hanya untuk owner', async () => {
  const a = ok(await owner.from('audit_log').select('id').eq('record_id', taskId));
  assert.ok(a.length > 0);
  const b = ok(await staff.from('audit_log').select('id'));
  assert.equal(b.length, 0);
});
await test('tergendala perlu sebab, kemudian sambung semula', async () => {
  const t = ok(await owner.from('tasks').insert({ title: 'Susun stok', assignee_id: staffId }).select().single());
  ok(await staff.rpc('task_start', { p_task: t.id }));
  const { error } = await staff.rpc('task_hold', { p_task: t.id, p_reason: ' ' });
  assert.ok(error);
  const h = ok(await staff.rpc('task_hold', { p_task: t.id, p_reason: 'Pelanggan datang' }));
  assert.equal(h.status, 'on_hold');
  const r = ok(await staff.rpc('task_start', { p_task: t.id }));
  assert.equal(r.status, 'in_progress');
});
await test('kecualikan tugasan daripada KPI perlu sebab', async () => {
  const t = ok(await owner.from('tasks').insert({ title: 'Stok', assignee_id: staffId }).select().single());
  const { error } = await owner.rpc('task_set_excused', { p_task: t.id, p_excused: true, p_reason: '' });
  assert.ok(error);
  const x = ok(await owner.rpc('task_set_excused', { p_task: t.id, p_excused: true, p_reason: 'Tiada stok' }));
  assert.equal(x.excused, true);
});

console.log('Tugasan berulang');
await test('template berulang harian menjana tugasan sekali sahaja', async () => {
  const tpl = ok(await owner.from('task_templates').insert({
    title: 'Buka kedai', recurrence: 'daily', assign_mode: 'individual', assignee_ids: [staffId, supId],
    checklist: [{ text: 'Buka lampu' }], created_by: ownerId,
  }).select().single());
  const n1 = ok(await staff.rpc('generate_recurring_tasks'));
  const n2 = ok(await staff.rpc('generate_recurring_tasks'));
  assert.ok(n1 >= 2);
  assert.equal(n2, 0);
  const rows = ok(await owner.from('tasks').select('assignee_id, group_id, checklist').eq('template_id', tpl.id));
  assert.equal(rows.length, 2);
  assert.ok(rows[0].group_id && rows[0].group_id === rows[1].group_id);
  assert.equal(rows[0].checklist[0].done, false);
});
await test('template jabatan hanya untuk ahli jabatan', async () => {
  const dept = ok(await owner.from('departments').select('id').eq('name', 'Phone Repair').single());
  const tpl = ok(await owner.from('task_templates').insert({
    title: 'Semak alat repair', recurrence: 'daily', assign_mode: 'department', department_id: dept.id, created_by: ownerId,
  }).select().single());
  ok(await owner.rpc('generate_recurring_tasks'));
  const rows = ok(await owner.from('tasks').select('assignee_id').eq('template_id', tpl.id));
  assert.deepEqual(rows.map((r) => r.assignee_id), [staffId]);
});
await test('staff tidak boleh jana tarikh jauh', async () => {
  const { error } = await staff.rpc('generate_recurring_tasks', { p_date: '2030-01-01' });
  assert.ok(error);
});
await test('supervisor tidak boleh buat template untuk owner / jabatan', async () => {
  const a = await sup.from('task_templates').insert({ title: 'X1', assign_mode: 'individual', assignee_ids: [ownerId], created_by: supId });
  assert.ok(a.error);
  const dept = ok(await owner.from('departments').select('id').limit(1).single());
  const b = await sup.from('task_templates').insert({ title: 'X2', assign_mode: 'department', department_id: dept.id, created_by: supId });
  assert.ok(b.error);
  ok(await sup.from('task_templates').insert({ title: 'X3', assign_mode: 'individual', assignee_ids: [staffId], created_by: supId }));
});
await test('staff tidak nampak template', async () => {
  const rows = ok(await staff.from('task_templates').select('id'));
  assert.equal(rows.length, 0);
});

console.log(`\n${passed} ujian lulus${process.exitCode ? ', ada yang GAGAL' : ''}.`);
