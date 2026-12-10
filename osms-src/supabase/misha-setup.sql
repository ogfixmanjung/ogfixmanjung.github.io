-- =============================================================================
-- OSMS — Persediaan tugasan MISHA (Admin, Frontdesk & Operations Coordinator)
--
-- Prasyarat:
--   1. Migrasi 20261211000001_osms_task_ops.sql dan 20261211000002_osms_modules.sql
--      telah dijalankan.
--   2. Akaun Misha telah ditambah melalui skrin Pekerja (nama penuh mesti
--      mengandungi perkataan di bawah — tukar jika nama penuh berbeza).
--
-- Cara guna: Supabase Dashboard → SQL Editor → tampal fail ini → Run.
-- Selamat dijalankan semula: templat sedia ada (tajuk sama) dikemas kini,
-- bukan diduplikasi. Tiada data / tugasan sedia ada dipadam.
-- Tiada email atau maklumat gaji dalam fail ini.
-- =============================================================================

do $$
declare
  -- ▼▼▼ Nama penuh Misha seperti dalam skrin Pekerja (padanan tanpa kira huruf besar/kecil) ▼▼▼
  v_name     text := 'Misha';
  -- ▲▲▲ ------------------------------------------------------------------------ ▲▲▲

  v_misha    uuid;
  v_count    int;
  v_owner    uuid := (select id from public.staff where role = 'owner' and employment_status = 'active' order by created_at limit 1);
  v_submit   int := coalesce((select (value ->> 'submit_days')::int from public.app_settings where key = 'payroll'), 3);
  v_cat_ops  uuid := (select id from public.task_categories where name = 'Operasi Kedai' limit 1);
  v_cat_stok uuid := (select id from public.task_categories where name = 'Stok' limit 1);
begin
  select count(*), min(id::text)::uuid into v_count, v_misha
  from public.staff
  where lower(full_name) = lower(v_name) or lower(coalesce(display_name, '')) = lower(v_name)
     or lower(full_name) like lower(v_name) || ' %';
  if v_count = 0 then
    raise exception 'Pekerja "%" tidak dijumpai. Tambah Misha melalui skrin Pekerja dahulu.', v_name;
  elsif v_count > 1 then
    raise exception 'Lebih daripada seorang pekerja sepadan dengan "%". Tukar v_name kepada nama penuh yang tepat.', v_name;
  end if;
  if v_owner is null then
    raise exception 'Tiada akaun pemilik aktif.';
  end if;

  -- 1) Profil & tanggungjawab khas
  update public.staff set
    responsibilities = array['roster', 'supplier', 'payroll', 'frontdesk'],
    work_schedule = '12:00 – 21:00'
  where id = v_misha;

  -- 2) Templat tugasan (dikemas kini jika tajuk sama sudah wujud untuk Misha)
  --    Roster, penyata supplier dan payroll diluluskan dalam modul masing-masing,
  --    jadi tugasannya tidak perlu kelulusan kali kedua.
  create temp table if not exists _osms_tpl (
    title text, description text, category_id uuid, task_type text, priority text, points int,
    estimated_minutes int, checklist jsonb, recurrence text, recurrence_days int[], due_time time,
    due_offset_days int, requires_review boolean, skip_off_days boolean, anchor text, kpi_key text
  ) on commit drop;
  truncate _osms_tpl;

  insert into _osms_tpl values
  ('Checklist Harian Misha',
   'Checklist setiap hari bekerja (12:00 – 21:00). Item bersyarat boleh ditanda N/A jika tiada kes. Tertangguh perlu sebab dan tarikh susulan.',
   v_cat_ops, 'daily', 'high', 10, 540,
   jsonb_build_array(
     jsonb_build_object('text', 'A. Mula Shift', 'kind', 'heading'),
     jsonb_build_object('text', 'Pastikan kaunter dan ruang pelanggan bersih serta kemas'),
     jsonb_build_object('text', 'Semak WhatsApp dan pertanyaan pelanggan yang belum dijawab'),
     jsonb_build_object('text', 'Semak senarai job repair pending dan peranti yang telah siap'),
     jsonb_build_object('text', 'Semak quotation yang masih menunggu keputusan pelanggan', 'conditional', true),
     jsonb_build_object('text', 'B. Customer Service & Admin', 'kind', 'heading'),
     jsonb_build_object('text', 'Layan pelanggan walk-in dan pertanyaan WhatsApp', 'conditional', true),
     jsonb_build_object('text', 'Daftarkan setiap job repair yang diterima ke dalam sistem', 'conditional', true),
     jsonb_build_object('text', 'Sediakan dan kemas kini quotation pelanggan', 'conditional', true),
     jsonb_build_object('text', 'Follow-up pelanggan yang belum membuat keputusan quotation', 'conditional', true),
     jsonb_build_object('text', 'Maklumkan pelanggan apabila peranti siap dibaiki', 'conditional', true),
     jsonb_build_object('text', 'Rekod setiap jualan yang dikendalikan dalam POS', 'conditional', true),
     jsonb_build_object('text', 'Pastikan butiran job dan pembayaran betul sebelum menyerahkan peranti', 'conditional', true),
     jsonb_build_object('text', 'Maklumkan technician tentang job atau pelanggan yang memerlukan tindakan', 'conditional', true),
     jsonb_build_object('text', 'C. Pengurusan Stok', 'kind', 'heading'),
     jsonb_build_object('text', 'Pastikan aksesori dan produk pada display tersusun'),
     jsonb_build_object('text', 'Rekod semua stok masuk dan stok keluar semasa bertugas', 'conditional', true),
     jsonb_build_object('text', 'Kenal pasti stok yang hampir habis dan laporkan kepada owner', 'conditional', true),
     jsonb_build_object('text', 'Asingkan serta rekod barang rosak, salah item atau barang untuk return supplier', 'conditional', true),
     jsonb_build_object('text', 'Pastikan label harga produk betul dan jelas'),
     jsonb_build_object('text', 'D. Sebelum Tamat Shift', 'kind', 'heading'),
     jsonb_build_object('text', 'Kemas kaunter dan kawasan kerja'),
     jsonb_build_object('text', 'Kemas kini status job pending dan perkara yang belum selesai'),
     jsonb_build_object('text', 'Serahkan maklumat penting kepada staf closing atau owner')),
   'daily', '{}', '21:00', 0, false, true, null, 'daily_checklist'),

  ('Semakan Mingguan (Jumaat)',
   'Semakan stok, audit job pending dan peranti belum diambil. Hantar laporan isu kepada owner.',
   v_cat_stok, 'weekly', 'high', 20, 180,
   jsonb_build_array(
     jsonb_build_object('text', 'Semak stok fizikal mengikut kategori dan padankan dengan rekod sistem'),
     jsonb_build_object('text', 'Audit job repair pending'),
     jsonb_build_object('text', 'Semak peranti yang belum diambil pelanggan'),
     jsonb_build_object('text', 'Sediakan laporan isu stok, supplier dan operasi')),
   'weekly', '{5}', '21:00', 0, true, false, null, 'weekly_stock'),

  ('Roster Minggu Berikutnya (Sabtu)',
   'Sediakan roster dalam modul Roster dan hantar kepada owner sebelum Sabtu 6:00 petang. Selepas diluluskan, edarkan roster melalui butang "Edarkan kepada pekerja".',
   v_cat_ops, 'weekly', 'urgent', 20, 90,
   jsonb_build_array(
     jsonb_build_object('text', 'Sediakan jadual kerja Hakim, Acap dan Azim untuk minggu berikutnya'),
     jsonb_build_object('text', 'Susun rotation shift dan cuti secara adil'),
     jsonb_build_object('text', 'Semak jumlah jam bekerja dan OT yang dirancang'),
     jsonb_build_object('text', 'Semak jadual Iqbal (part-time)'),
     jsonb_build_object('text', 'Hantar roster kepada owner untuk kelulusan')),
   'weekly', '{6}', '18:00', 0, false, false, null, 'roster'),

  ('Return Barang Supplier (25hb)',
   'Rekod setiap return dalam modul Supplier → Return. Jangan tandakan Selesai jika masih menunggu tindakan supplier.',
   v_cat_stok, 'monthly', 'high', 30, 120,
   jsonb_build_array(
     jsonb_build_object('text', 'Senaraikan barang rosak, salah item atau barang yang perlu dipulangkan'),
     jsonb_build_object('text', 'Rekod nama supplier, produk, kuantiti dan sebab return'),
     jsonb_build_object('text', 'Lampirkan gambar barang jika perlu', 'conditional', true),
     jsonb_build_object('text', 'Hubungi supplier untuk permohonan return'),
     jsonb_build_object('text', 'Rekod status kelulusan supplier'),
     jsonb_build_object('text', 'Urus penghantaran barang yang diluluskan', 'conditional', true),
     jsonb_build_object('text', 'Rekod tracking number, refund atau credit note', 'conditional', true)),
   'monthly', '{25}', '21:00', 0, true, false, null, 'supplier_return'),

  ('Penyata Bayaran Supplier (26hb)',
   'Rekod penyata dalam modul Supplier → Penyata dan hantar laporan kepada owner. Misha tidak meluluskan atau membuat bayaran.',
   v_cat_ops, 'monthly', 'high', 30, 180,
   jsonb_build_array(
     jsonb_build_object('text', 'Minta penyata baki bayaran daripada setiap supplier aktif'),
     jsonb_build_object('text', 'Rekod jumlah invoice'),
     jsonb_build_object('text', 'Semak bayaran terdahulu'),
     jsonb_build_object('text', 'Semak credit note dan pelarasan'),
     jsonb_build_object('text', 'Kira baki perlu dibayar'),
     jsonb_build_object('text', 'Semak tarikh akhir pembayaran'),
     jsonb_build_object('text', 'Sediakan laporan jumlah perlu dibayar mengikut supplier'),
     jsonb_build_object('text', 'Hantar laporan kepada owner untuk kelulusan')),
   'monthly', '{26}', '21:00', 3, false, false, null, 'supplier_statement'),

  ('Payroll Bulanan',
   'Dijana sehari selepas tarikh cut-off payroll (Tetapan → Payroll). Sediakan draf dalam modul Payroll untuk Misha, Hakim, Acap, Azim dan Iqbal, kemudian hantar kepada owner.',
   v_cat_ops, 'monthly', 'urgent', 40, 240,
   jsonb_build_array(
     jsonb_build_object('text', 'Semak rekod attendance semua pekerja'),
     jsonb_build_object('text', 'Semak cuti, MC dan ketidakhadiran'),
     jsonb_build_object('text', 'Semak jumlah jam bekerja'),
     jsonb_build_object('text', 'Kira OT menggunakan kadar yang ditetapkan'),
     jsonb_build_object('text', 'Masukkan gaji pokok'),
     jsonb_build_object('text', 'Masukkan elaun dan insentif yang diluluskan', 'conditional', true),
     jsonb_build_object('text', 'Kira potongan dan caruman berkanun berdasarkan jadual semasa'),
     jsonb_build_object('text', 'Sediakan payroll summary'),
     jsonb_build_object('text', 'Sediakan draf payslip'),
     jsonb_build_object('text', 'Hantar payroll kepada owner untuk semakan dan kelulusan')),
   'monthly', '{}', '21:00', v_submit, false, false, 'payroll_cutoff', 'payroll');

  -- Kemas kini templat sedia ada (tajuk sama, untuk Misha)
  update public.task_templates t set
    description = s.description, category_id = coalesce(s.category_id, t.category_id), task_type = s.task_type,
    priority = s.priority::public.task_priority, points = s.points, estimated_minutes = s.estimated_minutes,
    checklist = s.checklist, recurrence = s.recurrence, recurrence_days = s.recurrence_days, due_time = s.due_time,
    due_offset_days = s.due_offset_days, requires_review = s.requires_review, skip_off_days = s.skip_off_days,
    anchor = s.anchor, kpi_key = s.kpi_key, is_active = true
  from _osms_tpl s
  where t.title = s.title and t.assign_mode = 'individual' and t.assignee_ids = array[v_misha];

  -- Cipta templat yang belum wujud
  insert into public.task_templates (title, description, category_id, task_type, priority, points, estimated_minutes,
    checklist, assign_mode, assignee_ids, recurrence, recurrence_days, due_time, due_offset_days,
    requires_review, skip_off_days, anchor, kpi_key, starts_on, created_by)
  select s.title, s.description, s.category_id, s.task_type, s.priority::public.task_priority, s.points, s.estimated_minutes,
    s.checklist, 'individual', array[v_misha], s.recurrence, s.recurrence_days, s.due_time, s.due_offset_days,
    s.requires_review, s.skip_off_days, s.anchor, s.kpi_key, public.kl_today(), v_owner
  from _osms_tpl s
  where not exists (select 1 from public.task_templates t
                    where t.title = s.title and t.assign_mode = 'individual' and t.assignee_ids = array[v_misha]);

  -- 3) Idle Time Task (pilihan; tidak wajib). Ditambah jika belum wujud.
  insert into public.idle_tasks (title, assignee_ids, sort_order)
  select x.title, array[v_misha], x.ord
  from (values
    ('Susun aksesori dan produk display', 1),
    ('Semak label harga', 2),
    ('Semak stok yang hampir habis', 3),
    ('Semak stok slow-moving', 4),
    ('Follow-up quotation tertunggak', 5),
    ('Semak pelanggan yang belum mengambil peranti', 6),
    ('Belajar pengetahuan asas laptop dan PC', 7),
    ('Cadangkan penambahbaikan operasi kaunter', 8)
  ) as x(title, ord)
  where not exists (select 1 from public.idle_tasks i where i.title = x.title);

  raise notice 'Siap: tanggungjawab, 6 templat dan 8 idle task untuk Misha (%).', v_misha;
end;
$$;

-- Jana tugasan hari ini dengan segera (jika hari ini bukan hari off Misha)
select public.generate_recurring_tasks(public.kl_today()) as tugasan_dijana;
