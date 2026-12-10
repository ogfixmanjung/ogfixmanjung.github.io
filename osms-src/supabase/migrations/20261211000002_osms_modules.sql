-- =============================================================================
-- OSMS — Modul operasi (modul Misha, bahagian 2)
--   • Roster mingguan dengan kelulusan pemilik
--   • Supplier: senarai supplier, return barang, penyata bayaran & laporan
--   • Payroll: maklumat gaji (sulit), draf payroll, kelulusan pemilik, log perubahan
--   • Idle Task (pilihan masa lapang)
--   • KPI berdasarkan data sebenar
-- Akses dikawal melalui public.has_resp('roster' | 'supplier' | 'payroll').
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Bantuan: maklumkan semua pemilik
-- -----------------------------------------------------------------------------
create or replace function public.notify_owners(p_type text, p_title text, p_body text, p_link text, p_data jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  for r in select s.id from public.staff s
           where s.role = 'owner' and s.user_id is not null and s.employment_status in ('active', 'on_leave')
             and s.id is distinct from public.auth_staff_id()
  loop
    perform public.notify(r.id, p_type, p_title, p_body, p_link, p_data);
  end loop;
end;
$$;
revoke execute on function public.notify_owners(text, text, text, text, jsonb) from public, anon, authenticated;

-- Halang kemas kini terus pada lajur aliran kerja (hanya melalui fungsi)
create or replace function public.guard_workflow_cols()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_setting('osms.workflow', true) = 'on' or auth.uid() is null then
    return new;
  end if;
  if to_jsonb(new) ->> 'status' is distinct from to_jsonb(old) ->> 'status'
     or to_jsonb(new) ->> 'submitted_at' is distinct from to_jsonb(old) ->> 'submitted_at'
     or to_jsonb(new) ->> 'reviewed_by' is distinct from to_jsonb(old) ->> 'reviewed_by'
     or to_jsonb(new) ->> 'reviewed_at' is distinct from to_jsonb(old) ->> 'reviewed_at' then
    raise exception 'OSMS_FORBIDDEN_FIELD' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- =============================================================================
-- ROSTER
-- =============================================================================
create table public.rosters (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid references public.branches (id) on delete set null,
  week_start date not null check (extract(isodow from week_start) = 1),
  status text not null default 'draft'
    check (status in ('draft', 'pending_approval', 'approved', 'rejected', 'published')),
  notes text,
  prepared_by uuid references public.staff (id) on delete set null default public.auth_staff_id(),
  submitted_at timestamptz,
  reviewed_by uuid references public.staff (id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  published_by uuid references public.staff (id) on delete set null,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index rosters_week_branch on public.rosters (week_start, coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table public.roster_shifts (
  id uuid primary key default gen_random_uuid(),
  roster_id uuid not null references public.rosters (id) on delete cascade,
  staff_id uuid not null references public.staff (id) on delete cascade,
  work_date date not null,
  kind text not null default 'work' check (kind in ('work', 'off', 'annual', 'mc', 'emergency', 'unpaid', 'other')),
  start_time time,
  end_time time,
  break_minutes int not null default 0 check (break_minutes between 0 and 600),
  ot_hours numeric(4, 2) not null default 0 check (ot_hours between 0 and 24),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (roster_id, staff_id, work_date),
  check (kind <> 'work' or (start_time is not null and end_time is not null))
);
create index roster_shifts_staff_idx on public.roster_shifts (staff_id, work_date);

alter table public.staff_off_days
  add constraint staff_off_days_roster_fk foreign key (roster_id) references public.rosters (id) on delete cascade;

create trigger rosters_touch before update on public.rosters for each row execute function public.touch_updated_at();
create trigger roster_shifts_touch before update on public.roster_shifts for each row execute function public.touch_updated_at();
create trigger rosters_guard before update on public.rosters for each row execute function public.guard_workflow_cols();
create trigger audit_rosters after insert or update or delete on public.rosters for each row execute function public.audit_row();
create trigger audit_roster_shifts after insert or update or delete on public.roster_shifts for each row execute function public.audit_row();

-- Jam bekerja bagi satu syif (syif melepasi tengah malam disokong)
create or replace function public.shift_hours(p_start time, p_end time, p_break int)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case when p_start is null or p_end is null then 0
    else greatest(0, round(((extract(epoch from (p_end - p_start)) / 3600.0
                             + case when p_end <= p_start then 24 else 0 end)
                            - coalesce(p_break, 0) / 60.0)::numeric, 2))
  end;
$$;

-- Syif hanya boleh diubah semasa draf / perlu pembetulan, dan dalam minggu roster
create or replace function public.roster_shifts_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.rosters;
begin
  select * into r from public.rosters where id = coalesce(new.roster_id, old.roster_id);
  if r.status not in ('draft', 'rejected') and current_setting('osms.workflow', true) is distinct from 'on' then
    raise exception 'OSMS_LOCKED' using errcode = 'P0001';
  end if;
  if tg_op <> 'DELETE' then
    if new.work_date not between r.week_start and r.week_start + 6 then
      raise exception 'OSMS_BAD_DATE' using errcode = 'P0001';
    end if;
    if new.kind <> 'work' then
      new.start_time := null;
      new.end_time := null;
      new.break_minutes := 0;
      new.ot_hours := 0;
    end if;
    return new;
  end if;
  return old;
end;
$$;
create trigger roster_shifts_check before insert or update or delete on public.roster_shifts
  for each row execute function public.roster_shifts_check();

alter table public.rosters enable row level security;
alter table public.roster_shifts enable row level security;

create policy "rosters read" on public.rosters for select to authenticated
  using (public.has_resp('roster') or (status = 'published' and public.auth_staff_id() is not null));
create policy "rosters insert" on public.rosters for insert to authenticated
  with check (public.has_resp('roster') and status = 'draft');
create policy "rosters update" on public.rosters for update to authenticated
  using (public.has_resp('roster') and status in ('draft', 'rejected'))
  with check (public.has_resp('roster'));
create policy "rosters delete" on public.rosters for delete to authenticated
  using (public.is_owner() or (public.has_resp('roster') and status = 'draft'));

create policy "shifts read" on public.roster_shifts for select to authenticated
  using (public.has_resp('roster') or exists (
    select 1 from public.rosters r where r.id = roster_id and r.status = 'published' and public.auth_staff_id() is not null));
create policy "shifts write" on public.roster_shifts for all to authenticated
  using (public.has_resp('roster')) with check (public.has_resp('roster'));

-- Hantar roster untuk kelulusan
create or replace function public.roster_submit(p_id uuid)
returns public.rosters
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.rosters;
begin
  if not public.has_resp('roster') then
    raise exception 'OSMS_FORBIDDEN' using errcode = '42501';
  end if;
  select * into r from public.rosters where id = p_id for update;
  if not found then
    raise exception 'OSMS_TASK_NOT_FOUND' using errcode = 'P0002';
  end if;
  if r.status not in ('draft', 'rejected') then
    raise exception 'OSMS_BAD_STATUS' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.roster_shifts s where s.roster_id = p_id) then
    raise exception 'OSMS_ROSTER_EMPTY' using errcode = 'P0001';
  end if;
  perform set_config('osms.workflow', 'on', true);
  update public.rosters set status = 'pending_approval', submitted_at = now(),
    prepared_by = public.auth_staff_id(), review_note = null
  where id = p_id returning * into r;
  perform set_config('osms.workflow', 'off', true);
  perform public.notify_owners('roster_submitted', 'Roster ' || to_char(r.week_start, 'DD/MM/YYYY'), null,
                               '/roster/edit/?id=' || r.id, jsonb_build_object('roster_id', r.id, 'staff_id', r.prepared_by));
  return r;
end;
$$;

-- Kelulusan pemilik. Lulus → hari cuti dalam roster disegerakkan ke staff_off_days.
create or replace function public.roster_review(p_id uuid, p_approve boolean, p_note text)
returns public.rosters
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.rosters;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_owner() then
    raise exception 'OSMS_FORBIDDEN' using errcode = '42501';
  end if;
  select * into r from public.rosters where id = p_id for update;
  if not found then
    raise exception 'OSMS_TASK_NOT_FOUND' using errcode = 'P0002';
  end if;
  if r.status <> 'pending_approval' then
    raise exception 'OSMS_BAD_STATUS' using errcode = 'P0001';
  end if;
  if not p_approve and v_note is null then
    raise exception 'OSMS_REASON_REQUIRED' using errcode = 'P0001';
  end if;
  perform set_config('osms.workflow', 'on', true);
  update public.rosters set
    status = case when p_approve then 'approved' else 'rejected' end,
    reviewed_by = public.auth_staff_id(), reviewed_at = now(), review_note = v_note
  where id = p_id returning * into r;
  if p_approve then
    delete from public.staff_off_days where roster_id = r.id;
    insert into public.staff_off_days (staff_id, off_date, kind, note, source, roster_id, created_by)
    select s.staff_id, s.work_date, s.kind, s.note, 'roster', r.id, public.auth_staff_id()
    from public.roster_shifts s where s.roster_id = r.id and s.kind <> 'work'
    on conflict (staff_id, off_date) do nothing;
  end if;
  perform set_config('osms.workflow', 'off', true);
  perform public.notify(r.prepared_by, case when p_approve then 'roster_approved' else 'roster_rejected' end,
                        'Roster ' || to_char(r.week_start, 'DD/MM/YYYY'), v_note,
                        '/roster/edit/?id=' || r.id, jsonb_build_object('roster_id', r.id));
  return r;
end;
$$;

-- Edarkan roster yang telah diluluskan
create or replace function public.roster_publish(p_id uuid)
returns public.rosters
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.rosters;
  x record;
begin
  if not public.has_resp('roster') then
    raise exception 'OSMS_FORBIDDEN' using errcode = '42501';
  end if;
  select * into r from public.rosters where id = p_id for update;
  if not found then
    raise exception 'OSMS_TASK_NOT_FOUND' using errcode = 'P0002';
  end if;
  if r.status <> 'approved' then
    raise exception 'OSMS_NOT_APPROVED' using errcode = 'P0001';
  end if;
  perform set_config('osms.workflow', 'on', true);
  update public.rosters set status = 'published', published_at = now(), published_by = public.auth_staff_id()
  where id = p_id returning * into r;
  perform set_config('osms.workflow', 'off', true);
  for x in select distinct s.staff_id from public.roster_shifts s where s.roster_id = r.id loop
    perform public.notify(x.staff_id, 'roster_published', 'Roster ' || to_char(r.week_start, 'DD/MM/YYYY'), null,
                          '/roster/edit/?id=' || r.id, jsonb_build_object('roster_id', r.id));
  end loop;
  return r;
end;
$$;

-- Pemilik buka semula roster (kembali ke draf) dengan sebab
create or replace function public.roster_reopen(p_id uuid, p_reason text)
returns public.rosters
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.rosters;
  v_note text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not public.is_owner() then
    raise exception 'OSMS_FORBIDDEN' using errcode = '42501';
  end if;
  if v_note is null then
    raise exception 'OSMS_REASON_REQUIRED' using errcode = 'P0001';
  end if;
  select * into r from public.rosters where id = p_id for update;
  if not found or r.status not in ('approved', 'published', 'pending_approval') then
    raise exception 'OSMS_BAD_STATUS' using errcode = 'P0001';
  end if;
  perform set_config('osms.workflow', 'on', true);
  update public.rosters set status = 'draft', review_note = v_note, reviewed_by = public.auth_staff_id(), reviewed_at = now()
  where id = p_id returning * into r;
  delete from public.staff_off_days where roster_id = r.id;
  perform set_config('osms.workflow', 'off', true);
  perform public.notify(r.prepared_by, 'roster_reopened', 'Roster ' || to_char(r.week_start, 'DD/MM/YYYY'), v_note,
                        '/roster/edit/?id=' || r.id, jsonb_build_object('roster_id', r.id));
  return r;
end;
$$;

-- =============================================================================
-- SUPPLIER
-- =============================================================================
create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(btrim(name)) between 1 and 120),
  contact_person text,
  phone text,
  email text,
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.supplier_returns (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers (id) on delete restrict,
  period date not null default date_trunc('month', public.kl_today())::date check (extract(day from period) = 1),
  product_name text not null check (char_length(btrim(product_name)) between 1 and 200),
  quantity int not null check (quantity > 0),
  reason text not null check (reason in ('rosak', 'salah_item', 'lain')),
  reason_note text,
  status text not null default 'belum_diproses' check (status in (
    'belum_diproses', 'menunggu_supplier', 'diluluskan', 'ditolak', 'dalam_penghantaran', 'selesai')),
  contacted_on date,
  supplier_ref text,
  tracking_no text,
  resolution text check (resolution in ('refund', 'credit_note', 'ganti', 'tiada')),
  refund_amount numeric(12, 2) check (refund_amount >= 0),
  credit_note_no text,
  credit_amount numeric(12, 2) check (credit_amount >= 0),
  photo_paths text[] not null default '{}',
  notes text,
  created_by uuid references public.staff (id) on delete set null default public.auth_staff_id(),
  updated_by uuid references public.staff (id) on delete set null,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index supplier_returns_period_idx on public.supplier_returns (period, status);

-- Aliran status return: tidak boleh "Selesai" selagi menunggu tindakan supplier
create or replace function public.supplier_returns_check()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_by := coalesce(public.auth_staff_id(), new.updated_by);
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    if not (
      (old.status = 'belum_diproses' and new.status in ('menunggu_supplier'))
      or (old.status = 'menunggu_supplier' and new.status in ('diluluskan', 'ditolak'))
      or (old.status = 'diluluskan' and new.status in ('dalam_penghantaran', 'selesai'))
      or (old.status = 'dalam_penghantaran' and new.status in ('selesai'))
      or (old.status = 'ditolak' and new.status in ('selesai'))
      or public.is_owner()
    ) then
      raise exception 'OSMS_BAD_TRANSITION' using errcode = 'P0001';
    end if;
  end if;
  if new.status = 'selesai' then
    if tg_op = 'INSERT' or old.status not in ('diluluskan', 'dalam_penghantaran', 'ditolak', 'selesai') then
      raise exception 'OSMS_RETURN_NOT_READY' using errcode = 'P0001';
    end if;
    if old.status <> 'ditolak' and (
         new.resolution is null
         or (new.resolution = 'refund' and new.refund_amount is null)
         or (new.resolution = 'credit_note' and nullif(btrim(coalesce(new.credit_note_no, '')), '') is null)) then
      raise exception 'OSMS_RETURN_RESOLUTION' using errcode = 'P0001';
    end if;
    new.closed_at := coalesce(new.closed_at, now());
  else
    new.closed_at := null;
  end if;
  if tg_op = 'INSERT' and new.status <> 'belum_diproses' and not public.is_owner() then
    new.status := 'belum_diproses';
  end if;
  return new;
end;
$$;
create trigger supplier_returns_check before insert or update on public.supplier_returns
  for each row execute function public.supplier_returns_check();

create table public.supplier_statements (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers (id) on delete restrict,
  period date not null check (extract(day from period) = 1),
  received_on date,
  notes text,
  created_by uuid references public.staff (id) on delete set null default public.auth_staff_id(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (supplier_id, period)
);

create table public.supplier_statement_lines (
  id uuid primary key default gen_random_uuid(),
  statement_id uuid not null references public.supplier_statements (id) on delete cascade,
  invoice_no text not null check (char_length(btrim(invoice_no)) between 1 and 80),
  invoice_date date,
  invoice_amount numeric(12, 2) not null check (invoice_amount >= 0),
  paid_amount numeric(12, 2) not null default 0 check (paid_amount >= 0),
  credit_amount numeric(12, 2) not null default 0 check (credit_amount >= 0),
  due_date date,
  verification text not null default 'belum_disemak' check (verification in ('belum_disemak', 'disahkan', 'tidak_sepadan')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index supplier_statement_lines_stmt_idx on public.supplier_statement_lines (statement_id);

create table public.supplier_reports (
  id uuid primary key default gen_random_uuid(),
  period date not null unique check (extract(day from period) = 1),
  status text not null default 'draft' check (status in ('draft', 'pending_approval', 'approved', 'rejected')),
  total_outstanding numeric(14, 2),
  notes text,
  submitted_by uuid references public.staff (id) on delete set null,
  submitted_at timestamptz,
  reviewed_by uuid references public.staff (id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger suppliers_touch before update on public.suppliers for each row execute function public.touch_updated_at();
create trigger supplier_returns_touch before update on public.supplier_returns for each row execute function public.touch_updated_at();
create trigger supplier_statements_touch before update on public.supplier_statements for each row execute function public.touch_updated_at();
create trigger supplier_statement_lines_touch before update on public.supplier_statement_lines for each row execute function public.touch_updated_at();
create trigger supplier_reports_touch before update on public.supplier_reports for each row execute function public.touch_updated_at();
create trigger supplier_reports_guard before update on public.supplier_reports for each row execute function public.guard_workflow_cols();
create trigger audit_suppliers after insert or update or delete on public.suppliers for each row execute function public.audit_row();
create trigger audit_supplier_returns after insert or update or delete on public.supplier_returns for each row execute function public.audit_row();
create trigger audit_supplier_statements after insert or update or delete on public.supplier_statements for each row execute function public.audit_row();
create trigger audit_supplier_statement_lines after insert or update or delete on public.supplier_statement_lines for each row execute function public.audit_row();
create trigger audit_supplier_reports after insert or update or delete on public.supplier_reports for each row execute function public.audit_row();

-- Penyata dikunci semasa laporan bulan itu menunggu kelulusan / telah diluluskan
create or replace function public.supplier_statement_lock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_period date;
begin
  if tg_table_name = 'supplier_statements' then
    v_period := coalesce(new.period, old.period);
  else
    select s.period into v_period from public.supplier_statements s
    where s.id = coalesce(new.statement_id, old.statement_id);
  end if;
  if exists (select 1 from public.supplier_reports r where r.period = v_period and r.status in ('pending_approval', 'approved')) then
    raise exception 'OSMS_LOCKED' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger supplier_statements_lock before insert or update or delete on public.supplier_statements
  for each row execute function public.supplier_statement_lock();
create trigger supplier_statement_lines_lock before insert or update or delete on public.supplier_statement_lines
  for each row execute function public.supplier_statement_lock();

alter table public.suppliers enable row level security;
alter table public.supplier_returns enable row level security;
alter table public.supplier_statements enable row level security;
alter table public.supplier_statement_lines enable row level security;
alter table public.supplier_reports enable row level security;

create policy "suppliers rw" on public.suppliers for all to authenticated
  using (public.has_resp('supplier')) with check (public.has_resp('supplier'));
create policy "returns read" on public.supplier_returns for select to authenticated using (public.has_resp('supplier'));
create policy "returns insert" on public.supplier_returns for insert to authenticated with check (public.has_resp('supplier'));
create policy "returns update" on public.supplier_returns for update to authenticated
  using (public.has_resp('supplier')) with check (public.has_resp('supplier'));
create policy "returns delete" on public.supplier_returns for delete to authenticated
  using (public.is_owner() or (public.has_resp('supplier') and status = 'belum_diproses'));
create policy "statements rw" on public.supplier_statements for all to authenticated
  using (public.has_resp('supplier')) with check (public.has_resp('supplier'));
create policy "statement lines rw" on public.supplier_statement_lines for all to authenticated
  using (public.has_resp('supplier')) with check (public.has_resp('supplier'));
create policy "reports read" on public.supplier_reports for select to authenticated using (public.has_resp('supplier'));
create policy "reports write" on public.supplier_reports for update to authenticated
  using (public.has_resp('supplier') and status in ('draft', 'rejected')) with check (public.has_resp('supplier'));
revoke insert, delete on public.supplier_reports from authenticated;

-- Jumlah tertunggak bagi satu bulan
create or replace function public.supplier_outstanding(p_period date)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(greatest(l.invoice_amount - l.paid_amount - l.credit_amount, 0)), 0)
  from public.supplier_statement_lines l
  join public.supplier_statements s on s.id = l.statement_id
  where s.period = p_period;
$$;

-- Hantar laporan bayaran supplier kepada pemilik (Misha tidak boleh meluluskan / membayar)
create or replace function public.supplier_report_submit(p_period date, p_notes text)
returns public.supplier_reports
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.supplier_reports;
  v_period date := date_trunc('month', p_period)::date;
begin
  if not public.has_resp('supplier') then
    raise exception 'OSMS_FORBIDDEN' using errcode = '42501';
  end if;
  if not exists (select 1 from public.supplier_statements s where s.period = v_period) then
    raise exception 'OSMS_REPORT_EMPTY' using errcode = 'P0001';
  end if;
  perform set_config('osms.workflow', 'on', true);
  insert into public.supplier_reports (period) values (v_period) on conflict (period) do nothing;
  select * into r from public.supplier_reports where period = v_period for update;
  if r.status not in ('draft', 'rejected') then
    raise exception 'OSMS_BAD_STATUS' using errcode = 'P0001';
  end if;
  update public.supplier_reports set status = 'pending_approval', submitted_by = public.auth_staff_id(), submitted_at = now(),
    total_outstanding = public.supplier_outstanding(v_period),
    notes = coalesce(nullif(btrim(coalesce(p_notes, '')), ''), notes), review_note = null
  where id = r.id returning * into r;
  perform set_config('osms.workflow', 'off', true);
  perform public.notify_owners('supplier_report_submitted', 'Laporan supplier ' || to_char(v_period, 'MM/YYYY'), null,
                               '/suppliers/?tab=statements&period=' || v_period, jsonb_build_object('report_id', r.id, 'staff_id', r.submitted_by));
  return r;
end;
$$;

create or replace function public.supplier_report_review(p_id uuid, p_approve boolean, p_note text)
returns public.supplier_reports
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.supplier_reports;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_owner() then
    raise exception 'OSMS_FORBIDDEN' using errcode = '42501';
  end if;
  select * into r from public.supplier_reports where id = p_id for update;
  if not found then
    raise exception 'OSMS_TASK_NOT_FOUND' using errcode = 'P0002';
  end if;
  if r.status <> 'pending_approval' and not (not p_approve and r.status = 'approved') then
    raise exception 'OSMS_BAD_STATUS' using errcode = 'P0001';
  end if;
  if not p_approve and v_note is null then
    raise exception 'OSMS_REASON_REQUIRED' using errcode = 'P0001';
  end if;
  perform set_config('osms.workflow', 'on', true);
  update public.supplier_reports set status = case when p_approve then 'approved' else 'rejected' end,
    reviewed_by = public.auth_staff_id(), reviewed_at = now(), review_note = v_note
  where id = p_id returning * into r;
  perform set_config('osms.workflow', 'off', true);
  perform public.notify(r.submitted_by, case when p_approve then 'supplier_report_approved' else 'supplier_report_rejected' end,
                        'Laporan supplier ' || to_char(r.period, 'MM/YYYY'), v_note,
                        '/suppliers/?tab=statements&period=' || r.period, jsonb_build_object('report_id', r.id));
  return r;
end;
$$;

-- Storan lampiran supplier (gambar barang return). Laluan: <return_id>/<fail>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('supplier-files', 'supplier-files', false, 10485760,
   array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'])
on conflict (id) do nothing;
create policy "supplier files read" on storage.objects for select to authenticated
  using (bucket_id = 'supplier-files' and public.has_resp('supplier'));
create policy "supplier files upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'supplier-files' and public.has_resp('supplier'));
create policy "supplier files delete" on storage.objects for delete to authenticated
  using (bucket_id = 'supplier-files' and public.has_resp('supplier'));

-- =============================================================================
-- PAYROLL (sulit: hanya pemilik & pemegang tanggungjawab 'payroll')
-- Kadar OT dan caruman berkanun TIDAK dianggar oleh sistem: nilai diisi
-- mengikut konfigurasi / jadual rasmi semasa. Draf tidak boleh dihantar
-- selagi maklumat wajib belum lengkap.
-- =============================================================================
create table public.staff_pay (
  staff_id uuid primary key references public.staff (id) on delete cascade,
  pay_type text not null default 'monthly' check (pay_type in ('monthly', 'hourly')),
  basic_salary numeric(12, 2) check (basic_salary >= 0),
  hourly_rate numeric(10, 2) check (hourly_rate >= 0),
  ot_rate numeric(10, 2) check (ot_rate >= 0),
  fixed_allowance numeric(12, 2) not null default 0 check (fixed_allowance >= 0),
  notes text,
  updated_by uuid references public.staff (id) on delete set null,
  updated_at timestamptz not null default now()
);

create table public.payroll_runs (
  id uuid primary key default gen_random_uuid(),
  period date not null unique check (extract(day from period) = 1),
  period_start date not null,
  period_end date not null,
  status text not null default 'draft' check (status in ('draft', 'pending_approval', 'approved', 'rejected')),
  notes text,
  created_by uuid references public.staff (id) on delete set null default public.auth_staff_id(),
  submitted_by uuid references public.staff (id) on delete set null,
  submitted_at timestamptz,
  reviewed_by uuid references public.staff (id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (period_end >= period_start)
);

create table public.payroll_items (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.payroll_runs (id) on delete cascade,
  staff_id uuid not null references public.staff (id) on delete cascade,
  pay_type text not null default 'monthly' check (pay_type in ('monthly', 'hourly')),
  hourly_rate numeric(10, 2),
  planned_hours numeric(7, 2),
  planned_ot_hours numeric(6, 2),
  days_worked numeric(5, 1),
  hours_worked numeric(7, 2),
  leave_days numeric(4, 1) not null default 0,
  mc_days numeric(4, 1) not null default 0,
  absent_days numeric(4, 1) not null default 0,
  unpaid_leave_days numeric(4, 1) not null default 0,
  basic_pay numeric(12, 2),
  ot_hours numeric(6, 2) not null default 0 check (ot_hours >= 0),
  ot_rate numeric(10, 2),
  ot_amount numeric(12, 2) not null default 0,
  allowances jsonb not null default '[]' check (jsonb_typeof(allowances) = 'array'),
  deductions jsonb not null default '[]' check (jsonb_typeof(deductions) = 'array'),
  epf_employee numeric(10, 2),
  epf_employer numeric(10, 2),
  socso_employee numeric(10, 2),
  socso_employer numeric(10, 2),
  eis_employee numeric(10, 2),
  eis_employer numeric(10, 2),
  pcb numeric(10, 2),
  gross_pay numeric(12, 2) not null default 0,
  total_deductions numeric(12, 2) not null default 0,
  net_pay numeric(12, 2) not null default 0,
  notes text,
  updated_by uuid references public.staff (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (run_id, staff_id)
);

create table public.payroll_changes (
  id bigint generated always as identity primary key,
  run_id uuid references public.payroll_runs (id) on delete cascade,
  item_id uuid references public.payroll_items (id) on delete cascade,
  staff_id uuid references public.staff (id) on delete set null,
  actor_id uuid references public.staff (id) on delete set null,
  action text not null,
  reason text not null,
  changes jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index payroll_changes_run_idx on public.payroll_changes (run_id, created_at desc);

create trigger payroll_runs_touch before update on public.payroll_runs for each row execute function public.touch_updated_at();
create trigger payroll_items_touch before update on public.payroll_items for each row execute function public.touch_updated_at();
create trigger audit_payroll_runs after insert or update or delete on public.payroll_runs for each row execute function public.audit_row();
create trigger audit_staff_pay after insert or update or delete on public.staff_pay for each row execute function public.audit_row();

-- Kira jumlah (OT, kasar, potongan, bersih) setiap kali item disimpan
create or replace function public.payroll_items_calc()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  select status into v_status from public.payroll_runs where id = new.run_id;
  if v_status in ('pending_approval', 'approved') and current_setting('osms.workflow', true) is distinct from 'on' then
    raise exception 'OSMS_LOCKED' using errcode = 'P0001';
  end if;
  if new.pay_type = 'hourly' and new.hourly_rate is not null and new.hours_worked is not null then
    new.basic_pay := round(new.hours_worked * new.hourly_rate, 2);
  end if;
  new.ot_amount := case when new.ot_rate is null then 0 else round(new.ot_hours * new.ot_rate, 2) end;
  new.gross_pay := coalesce(new.basic_pay, 0) + new.ot_amount
    + coalesce((select sum((a ->> 'amount')::numeric) from jsonb_array_elements(new.allowances) a), 0);
  new.total_deductions := coalesce((select sum((d ->> 'amount')::numeric) from jsonb_array_elements(new.deductions) d), 0)
    + coalesce(new.epf_employee, 0) + coalesce(new.socso_employee, 0) + coalesce(new.eis_employee, 0) + coalesce(new.pcb, 0);
  new.net_pay := new.gross_pay - new.total_deductions;
  return new;
end;
$$;
create trigger payroll_items_calc before insert or update on public.payroll_items
  for each row execute function public.payroll_items_calc();

alter table public.staff_pay enable row level security;
alter table public.payroll_runs enable row level security;
alter table public.payroll_items enable row level security;
alter table public.payroll_changes enable row level security;

create policy "pay read" on public.staff_pay for select to authenticated using (public.has_resp('payroll'));
create policy "runs read" on public.payroll_runs for select to authenticated using (public.has_resp('payroll'));
create policy "items read" on public.payroll_items for select to authenticated using (public.has_resp('payroll'));
create policy "changes read" on public.payroll_changes for select to authenticated using (public.has_resp('payroll'));
-- Semua tulisan melalui fungsi di bawah (supaya sebab perubahan sentiasa direkod)
revoke insert, update, delete on public.staff_pay, public.payroll_runs, public.payroll_items, public.payroll_changes
  from anon, authenticated;

-- Beza ringkas lama → baharu (untuk log perubahan)
create or replace function public.jsonb_diff(p_old jsonb, p_new jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(k, jsonb_build_object('from', p_old -> k, 'to', p_new -> k)), '{}')
  from jsonb_object_keys(p_new) k
  where k not in ('updated_at', 'updated_by', 'created_at', 'gross_pay', 'total_deductions', 'net_pay', 'ot_amount')
    and (p_old -> k) is distinct from (p_new -> k);
$$;

-- Maklumat gaji asas pekerja
create or replace function public.staff_pay_save(p_staff uuid, p_data jsonb, p_reason text)
returns public.staff_pay
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.staff_pay;
  v_new public.staff_pay;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not public.has_resp('payroll') then
    raise exception 'OSMS_FORBIDDEN' using errcode = '42501';
  end if;
  if v_reason is null then
    raise exception 'OSMS_REASON_REQUIRED' using errcode = 'P0001';
  end if;
  select * into v_old from public.staff_pay where staff_id = p_staff;
  insert into public.staff_pay (staff_id, pay_type, basic_salary, hourly_rate, ot_rate, fixed_allowance, notes, updated_by, updated_at)
  values (p_staff,
          coalesce(p_data ->> 'pay_type', 'monthly'),
          nullif(p_data ->> 'basic_salary', '')::numeric,
          nullif(p_data ->> 'hourly_rate', '')::numeric,
          nullif(p_data ->> 'ot_rate', '')::numeric,
          coalesce(nullif(p_data ->> 'fixed_allowance', '')::numeric, 0),
          nullif(btrim(coalesce(p_data ->> 'notes', '')), ''),
          public.auth_staff_id(), now())
  on conflict (staff_id) do update set
    pay_type = excluded.pay_type, basic_salary = excluded.basic_salary, hourly_rate = excluded.hourly_rate,
    ot_rate = excluded.ot_rate, fixed_allowance = excluded.fixed_allowance, notes = excluded.notes,
    updated_by = excluded.updated_by, updated_at = now()
  returning * into v_new;
  insert into public.payroll_changes (staff_id, actor_id, action, reason, changes)
  values (p_staff, public.auth_staff_id(), 'staff_pay', v_reason,
          public.jsonb_diff(coalesce(to_jsonb(v_old), '{}'), to_jsonb(v_new)));
  return v_new;
end;
$$;

-- Cipta draf payroll bagi bulan (cut-off mengikut tetapan)
create or replace function public.payroll_run_create(p_period date)
returns public.payroll_runs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_period date := date_trunc('month', p_period)::date;
  v_end date := public.payroll_cutoff_date(v_period);
  v_start date := public.payroll_cutoff_date((v_period - interval '1 month')::date) + 1;
  r public.payroll_runs;
begin
  if not public.has_resp('payroll') then
    raise exception 'OSMS_FORBIDDEN' using errcode = '42501';
  end if;
  if v_end is null then
    raise exception 'OSMS_PAYROLL_NOT_CONFIGURED' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.payroll_runs where period = v_period) then
    raise exception 'OSMS_DUPLICATE' using errcode = 'P0001';
  end if;
  insert into public.payroll_runs (period, period_start, period_end) values (v_period, v_start, v_end) returning * into r;

  insert into public.payroll_items (run_id, staff_id, pay_type, hourly_rate, basic_pay, ot_rate, allowances,
                                    planned_hours, planned_ot_hours, leave_days, mc_days, unpaid_leave_days, updated_by)
  select r.id, s.id, coalesce(p.pay_type, 'monthly'), p.hourly_rate,
         case when coalesce(p.pay_type, 'monthly') = 'monthly' then p.basic_salary end,
         p.ot_rate,
         case when coalesce(p.fixed_allowance, 0) > 0
              then jsonb_build_array(jsonb_build_object('name', 'Elaun tetap', 'amount', p.fixed_allowance)) else '[]' end,
         (select sum(public.shift_hours(sh.start_time, sh.end_time, sh.break_minutes))
            from public.roster_shifts sh join public.rosters ro on ro.id = sh.roster_id
           where sh.staff_id = s.id and sh.kind = 'work' and ro.status in ('approved', 'published')
             and sh.work_date between v_start and v_end),
         (select sum(sh.ot_hours)
            from public.roster_shifts sh join public.rosters ro on ro.id = sh.roster_id
           where sh.staff_id = s.id and sh.kind = 'work' and ro.status in ('approved', 'published')
             and sh.work_date between v_start and v_end),
         (select count(*) from public.staff_off_days o where o.staff_id = s.id and o.kind = 'annual' and o.off_date between v_start and v_end),
         (select count(*) from public.staff_off_days o where o.staff_id = s.id and o.kind = 'mc' and o.off_date between v_start and v_end),
         (select count(*) from public.staff_off_days o where o.staff_id = s.id and o.kind = 'unpaid' and o.off_date between v_start and v_end),
         public.auth_staff_id()
  from public.staff s
  left join public.staff_pay p on p.staff_id = s.id
  where s.role <> 'owner' and s.employment_status in ('active', 'on_leave');

  insert into public.payroll_changes (run_id, actor_id, action, reason)
  values (r.id, public.auth_staff_id(), 'run_create', 'Draf payroll dicipta');
  return r;
end;
$$;

-- Simpan satu item payroll (sebab perubahan wajib)
create or replace function public.payroll_item_save(p_item uuid, p_data jsonb, p_reason text)
returns public.payroll_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.payroll_items;
  v_new public.payroll_items;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_num text[] := array['hourly_rate', 'days_worked', 'hours_worked', 'leave_days', 'mc_days', 'absent_days',
                        'unpaid_leave_days', 'basic_pay', 'ot_hours', 'ot_rate', 'epf_employee', 'epf_employer',
                        'socso_employee', 'socso_employer', 'eis_employee', 'eis_employer', 'pcb'];
  k text;
  v_row jsonb;
begin
  if not public.has_resp('payroll') then
    raise exception 'OSMS_FORBIDDEN' using errcode = '42501';
  end if;
  if v_reason is null then
    raise exception 'OSMS_REASON_REQUIRED' using errcode = 'P0001';
  end if;
  select * into v_old from public.payroll_items where id = p_item for update;
  if not found then
    raise exception 'OSMS_TASK_NOT_FOUND' using errcode = 'P0002';
  end if;
  v_row := to_jsonb(v_old);
  foreach k in array v_num loop
    if p_data ? k then
      v_row := jsonb_set(v_row, array[k], coalesce(to_jsonb(nullif(p_data ->> k, '')::numeric), 'null'::jsonb));
    end if;
  end loop;
  if p_data ? 'pay_type' then v_row := jsonb_set(v_row, '{pay_type}', p_data -> 'pay_type'); end if;
  if p_data ? 'allowances' then v_row := jsonb_set(v_row, '{allowances}', coalesce(p_data -> 'allowances', '[]')); end if;
  if p_data ? 'deductions' then v_row := jsonb_set(v_row, '{deductions}', coalesce(p_data -> 'deductions', '[]')); end if;
  if p_data ? 'notes' then v_row := jsonb_set(v_row, '{notes}', to_jsonb(nullif(btrim(coalesce(p_data ->> 'notes', '')), ''))); end if;
  -- Pengesahan senarai elaun / potongan
  if exists (select 1 from jsonb_array_elements(v_row -> 'allowances') a
             where char_length(btrim(coalesce(a ->> 'name', ''))) = 0 or (a ->> 'amount') is null or (a ->> 'amount')::numeric < 0)
     or exists (select 1 from jsonb_array_elements(v_row -> 'deductions') d
                where char_length(btrim(coalesce(d ->> 'name', ''))) = 0 or (d ->> 'amount') is null or (d ->> 'amount')::numeric < 0) then
    raise exception 'OSMS_BAD_VALUE' using errcode = 'P0001';
  end if;

  update public.payroll_items set
    pay_type = v_row ->> 'pay_type',
    hourly_rate = (v_row ->> 'hourly_rate')::numeric,
    days_worked = (v_row ->> 'days_worked')::numeric,
    hours_worked = (v_row ->> 'hours_worked')::numeric,
    leave_days = coalesce((v_row ->> 'leave_days')::numeric, 0),
    mc_days = coalesce((v_row ->> 'mc_days')::numeric, 0),
    absent_days = coalesce((v_row ->> 'absent_days')::numeric, 0),
    unpaid_leave_days = coalesce((v_row ->> 'unpaid_leave_days')::numeric, 0),
    basic_pay = (v_row ->> 'basic_pay')::numeric,
    ot_hours = coalesce((v_row ->> 'ot_hours')::numeric, 0),
    ot_rate = (v_row ->> 'ot_rate')::numeric,
    allowances = v_row -> 'allowances',
    deductions = v_row -> 'deductions',
    epf_employee = (v_row ->> 'epf_employee')::numeric,
    epf_employer = (v_row ->> 'epf_employer')::numeric,
    socso_employee = (v_row ->> 'socso_employee')::numeric,
    socso_employer = (v_row ->> 'socso_employer')::numeric,
    eis_employee = (v_row ->> 'eis_employee')::numeric,
    eis_employer = (v_row ->> 'eis_employer')::numeric,
    pcb = (v_row ->> 'pcb')::numeric,
    notes = v_row ->> 'notes',
    updated_by = public.auth_staff_id()
  where id = p_item
  returning * into v_new;

  insert into public.payroll_changes (run_id, item_id, staff_id, actor_id, action, reason, changes)
  values (v_new.run_id, v_new.id, v_new.staff_id, public.auth_staff_id(), 'item_update', v_reason,
          public.jsonb_diff(to_jsonb(v_old), to_jsonb(v_new)));
  return v_new;
end;
$$;

-- Senarai medan yang belum lengkap bagi satu item (kosong = lengkap)
create or replace function public.payroll_item_missing(i public.payroll_items)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array_remove(array[
    case when i.basic_pay is null then 'basic_pay' end,
    case when i.ot_hours > 0 and i.ot_rate is null then 'ot_rate' end,
    case when i.epf_employee is null or i.epf_employer is null then 'epf' end,
    case when i.socso_employee is null or i.socso_employer is null then 'socso' end,
    case when i.eis_employee is null or i.eis_employer is null then 'eis' end,
    case when i.pcb is null then 'pcb' end
  ], null);
$$;

create or replace function public.payroll_run_submit(p_run uuid)
returns public.payroll_runs
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.payroll_runs;
begin
  if not public.has_resp('payroll') then
    raise exception 'OSMS_FORBIDDEN' using errcode = '42501';
  end if;
  select * into r from public.payroll_runs where id = p_run for update;
  if not found then
    raise exception 'OSMS_TASK_NOT_FOUND' using errcode = 'P0002';
  end if;
  if r.status not in ('draft', 'rejected') then
    raise exception 'OSMS_BAD_STATUS' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.payroll_items i where i.run_id = p_run)
     or exists (select 1 from public.payroll_items i where i.run_id = p_run and cardinality(public.payroll_item_missing(i)) > 0) then
    raise exception 'OSMS_PAYROLL_INCOMPLETE' using errcode = 'P0001';
  end if;
  update public.payroll_runs set status = 'pending_approval', submitted_by = public.auth_staff_id(), submitted_at = now(), review_note = null
  where id = p_run returning * into r;
  insert into public.payroll_changes (run_id, actor_id, action, reason) values (r.id, public.auth_staff_id(), 'run_submit', 'Dihantar kepada pemilik');
  perform public.notify_owners('payroll_submitted', 'Payroll ' || to_char(r.period, 'MM/YYYY'), null,
                               '/payroll/run/?id=' || r.id, jsonb_build_object('run_id', r.id, 'staff_id', r.submitted_by));
  return r;
end;
$$;

create or replace function public.payroll_run_review(p_run uuid, p_approve boolean, p_note text)
returns public.payroll_runs
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.payroll_runs;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_owner() then
    raise exception 'OSMS_FORBIDDEN' using errcode = '42501';
  end if;
  select * into r from public.payroll_runs where id = p_run for update;
  if not found then
    raise exception 'OSMS_TASK_NOT_FOUND' using errcode = 'P0002';
  end if;
  if r.status <> 'pending_approval' then
    raise exception 'OSMS_BAD_STATUS' using errcode = 'P0001';
  end if;
  if not p_approve and v_note is null then
    raise exception 'OSMS_REASON_REQUIRED' using errcode = 'P0001';
  end if;
  update public.payroll_runs set status = case when p_approve then 'approved' else 'rejected' end,
    reviewed_by = public.auth_staff_id(), reviewed_at = now(), review_note = v_note
  where id = p_run returning * into r;
  insert into public.payroll_changes (run_id, actor_id, action, reason)
  values (r.id, public.auth_staff_id(), case when p_approve then 'run_approve' else 'run_reject' end,
          coalesce(v_note, 'Diluluskan'));
  perform public.notify(r.submitted_by, case when p_approve then 'payroll_approved' else 'payroll_rejected' end,
                        'Payroll ' || to_char(r.period, 'MM/YYYY'), v_note, '/payroll/run/?id=' || r.id,
                        jsonb_build_object('run_id', r.id));
  return r;
end;
$$;

create or replace function public.payroll_run_reopen(p_run uuid, p_reason text)
returns public.payroll_runs
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.payroll_runs;
  v_note text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not public.is_owner() then
    raise exception 'OSMS_FORBIDDEN' using errcode = '42501';
  end if;
  if v_note is null then
    raise exception 'OSMS_REASON_REQUIRED' using errcode = 'P0001';
  end if;
  select * into r from public.payroll_runs where id = p_run for update;
  if not found or r.status not in ('approved', 'pending_approval') then
    raise exception 'OSMS_BAD_STATUS' using errcode = 'P0001';
  end if;
  update public.payroll_runs set status = 'draft', review_note = v_note, reviewed_by = public.auth_staff_id(), reviewed_at = now()
  where id = p_run returning * into r;
  insert into public.payroll_changes (run_id, actor_id, action, reason) values (r.id, public.auth_staff_id(), 'run_reopen', v_note);
  perform public.notify(r.submitted_by, 'payroll_reopened', 'Payroll ' || to_char(r.period, 'MM/YYYY'), v_note,
                        '/payroll/run/?id=' || r.id, jsonb_build_object('run_id', r.id));
  return r;
end;
$$;

-- Tambah pekerja yang tertinggal ke dalam draf payroll
create or replace function public.payroll_item_add(p_run uuid, p_staff uuid)
returns public.payroll_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.payroll_runs;
  i public.payroll_items;
  p public.staff_pay;
begin
  if not public.has_resp('payroll') then
    raise exception 'OSMS_FORBIDDEN' using errcode = '42501';
  end if;
  select * into r from public.payroll_runs where id = p_run;
  if not found or r.status not in ('draft', 'rejected') then
    raise exception 'OSMS_BAD_STATUS' using errcode = 'P0001';
  end if;
  select * into p from public.staff_pay where staff_id = p_staff;
  insert into public.payroll_items (run_id, staff_id, pay_type, hourly_rate, basic_pay, ot_rate, updated_by)
  values (p_run, p_staff, coalesce(p.pay_type, 'monthly'), p.hourly_rate,
          case when coalesce(p.pay_type, 'monthly') = 'monthly' then p.basic_salary end, p.ot_rate, public.auth_staff_id())
  returning * into i;
  insert into public.payroll_changes (run_id, item_id, staff_id, actor_id, action, reason)
  values (p_run, i.id, p_staff, public.auth_staff_id(), 'item_add', 'Pekerja ditambah ke payroll');
  return i;
end;
$$;

-- =============================================================================
-- IDLE TASK
-- =============================================================================
create table public.idle_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 2 and 160),
  description text,
  assignee_ids uuid[] not null default '{}',   -- kosong = semua pekerja
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.idle_task_logs (
  id uuid primary key default gen_random_uuid(),
  idle_task_id uuid not null references public.idle_tasks (id) on delete cascade,
  staff_id uuid not null references public.staff (id) on delete cascade default public.auth_staff_id(),
  log_date date not null default public.kl_today(),
  note text,
  created_at timestamptz not null default now()
);
create index idle_task_logs_staff_idx on public.idle_task_logs (staff_id, log_date desc);
create trigger idle_tasks_touch before update on public.idle_tasks for each row execute function public.touch_updated_at();
create trigger audit_idle_tasks after insert or update or delete on public.idle_tasks for each row execute function public.audit_row();

alter table public.idle_tasks enable row level security;
alter table public.idle_task_logs enable row level security;
create policy "idle read" on public.idle_tasks for select to authenticated
  using (public.is_owner() or (is_active and public.auth_staff_id() is not null
         and (cardinality(assignee_ids) = 0 or public.auth_staff_id() = any (assignee_ids))));
create policy "idle write" on public.idle_tasks for all to authenticated using (public.is_owner()) with check (public.is_owner());
create policy "idle logs read" on public.idle_task_logs for select to authenticated
  using (staff_id = public.auth_staff_id() or public.can_manage_staff(staff_id));
create policy "idle logs insert" on public.idle_task_logs for insert to authenticated
  with check (staff_id = public.auth_staff_id() and log_date = public.kl_today());
create policy "idle logs delete" on public.idle_task_logs for delete to authenticated
  using (staff_id = public.auth_staff_id() and log_date = public.kl_today());

-- =============================================================================
-- KPI (dikira daripada rekod sebenar; tiada nilai rekaan)
-- Pulangan: senarai KPI { key, target, value, num, den, status, detail }
--   status: ok | below | pending (menunggu pemilik / supplier) | no_data
-- =============================================================================
create or replace function public.kpi_staff(p_staff uuid, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_resp text[];
  v_out jsonb := '[]';
  v_now timestamptz := now();
  v_items int; v_done int; v_na int; v_deferred int;
  v_due int; v_ontime int; v_waiting int;
  v_num int; v_den int; v_pending int;
  v_detail jsonb;
  w date;
begin
  if not (p_staff = public.auth_staff_id() or public.is_owner()) then
    raise exception 'OSMS_FORBIDDEN' using errcode = '42501';
  end if;
  select coalesce(s.responsibilities, '{}') into v_resp from public.staff s where s.id = p_staff;

  -- 1) Pematuhan checklist (N/A tidak dikira dalam pembahagi)
  select
    count(*) filter (where e ->> 'status' is not null),
    count(*) filter (where e ->> 'status' = 'done'),
    count(*) filter (where e ->> 'status' = 'na'),
    count(*) filter (where e ->> 'status' = 'deferred')
  into v_items, v_done, v_na, v_deferred
  from public.tasks t, jsonb_array_elements(t.checklist) e
  where t.assignee_id = p_staff and t.assigned_date between p_from and p_to and not t.excused
    and coalesce(e ->> 'kind', 'item') = 'item'
    and (t.status in ('pending_review', 'completed') or t.due_at < v_now);
  v_out := v_out || jsonb_build_object('key', 'checklist', 'target', 100,
    'value', case when v_items - v_na > 0 then round(100.0 * v_done / (v_items - v_na), 1) end,
    'num', v_done, 'den', v_items - v_na,
    'status', case when v_items - v_na = 0 then 'no_data' when v_done = v_items - v_na then 'ok' else 'below' end,
    'detail', jsonb_build_object('done', v_done, 'na', v_na, 'deferred', v_deferred, 'total', v_items));

  -- 2) Tugasan dihantar sebelum tarikh akhir (menunggu kelulusan ≠ gagal)
  select
    count(*),
    count(*) filter (where t.submitted_at is not null and t.submitted_at <= t.due_at),
    count(*) filter (where t.status = 'pending_review')
  into v_due, v_ontime, v_waiting
  from public.tasks t
  where t.assignee_id = p_staff and not t.excused and t.due_at is not null
    and (t.due_at at time zone 'Asia/Kuala_Lumpur')::date between p_from and p_to
    and (t.due_at < v_now or t.submitted_at is not null);
  v_out := v_out || jsonb_build_object('key', 'on_time', 'target', 100,
    'value', case when v_due > 0 then round(100.0 * v_ontime / v_due, 1) end,
    'num', v_ontime, 'den', v_due,
    'status', case when v_due = 0 then 'no_data' when v_ontime = v_due then 'ok' else 'below' end,
    'detail', jsonb_build_object('waiting_owner', v_waiting));

  -- 3) KPI frontdesk: memerlukan data POS / sistem job (belum disambungkan)
  if 'frontdesk' = any (v_resp) then
    v_out := v_out
      || jsonb_build_object('key', 'pos_records', 'target', 100, 'value', null, 'status', 'no_data', 'detail', jsonb_build_object('source', 'pos'))
      || jsonb_build_object('key', 'job_registration', 'target', 98, 'value', null, 'status', 'no_data', 'detail', jsonb_build_object('source', 'job'))
      || jsonb_build_object('key', 'followup_sop', 'target', 90, 'value', null, 'status', 'no_data', 'detail', jsonb_build_object('source', 'job'))
      || jsonb_build_object('key', 'stock_accuracy', 'target', 98, 'value', null, 'status', 'no_data', 'detail', jsonb_build_object('source', 'stock'));
  end if;

  -- 4) Roster disiapkan sebelum Sabtu 6:00 petang (bagi minggu yang tarikh akhirnya dalam tempoh)
  if 'roster' = any (v_resp) then
    v_num := 0; v_den := 0; v_pending := 0; v_detail := '[]';
    for w in
      select d::date from generate_series(p_from, p_to, interval '1 day') d
      where extract(isodow from d) = 6 and ((d::date + time '18:00') at time zone 'Asia/Kuala_Lumpur') < v_now
    loop
      v_den := v_den + 1;
      if exists (select 1 from public.rosters r where r.week_start = w + 2 and r.submitted_at is not null
                 and r.submitted_at <= ((w + time '18:00') at time zone 'Asia/Kuala_Lumpur')) then
        v_num := v_num + 1;
      end if;
      if exists (select 1 from public.rosters r where r.week_start = w + 2 and r.status = 'pending_approval') then
        v_pending := v_pending + 1;
      end if;
      v_detail := v_detail || jsonb_build_object('week_start', w + 2,
        'status', (select r.status from public.rosters r where r.week_start = w + 2 limit 1),
        'submitted_at', (select r.submitted_at from public.rosters r where r.week_start = w + 2 limit 1));
    end loop;
    v_out := v_out || jsonb_build_object('key', 'roster_on_time', 'target', 100,
      'value', case when v_den > 0 then round(100.0 * v_num / v_den, 1) end, 'num', v_num, 'den', v_den,
      'status', case when v_den = 0 then 'no_data' when v_num = v_den then 'ok' else 'below' end,
      'detail', jsonb_build_object('weeks', v_detail, 'waiting_owner', v_pending));
  end if;

  -- 5) Supplier (return & penyata) dan payroll: ikut tugasan bulanan berkunci kpi_key
  return v_out || public.kpi_monthly_tasks(p_staff, p_from, p_to, v_resp);
end;
$$;

-- KPI bulanan berasaskan tugasan berkunci kpi_key (return / penyata / payroll)
create or replace function public.kpi_monthly_tasks(p_staff uuid, p_from date, p_to date, p_resp text[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_out jsonb := '[]';
  k text;
  v_need text;
  v_due int; v_ok int; v_wait int;
begin
  foreach k in array array['supplier_return', 'supplier_statement', 'payroll'] loop
    v_need := case k when 'payroll' then 'payroll' else 'supplier' end;
    continue when not (v_need = any (p_resp));
    select count(*),
           count(*) filter (where t.submitted_at is not null and t.submitted_at <= t.due_at),
           count(*) filter (where t.status = 'pending_review')
    into v_due, v_ok, v_wait
    from public.tasks t
    where t.assignee_id = p_staff and t.kpi_key = k and not t.excused
      and t.assigned_date between p_from and p_to
      and (t.due_at < now() or t.submitted_at is not null);
    v_out := v_out || jsonb_build_object('key', k, 'target', 100,
      'value', case when v_due > 0 then round(100.0 * v_ok / v_due, 1) end, 'num', v_ok, 'den', v_due,
      'status', case when v_due = 0 then 'no_data' when v_ok = v_due then 'ok' else 'below' end,
      'detail', jsonb_build_object('waiting_owner', v_wait));
  end loop;
  return v_out;
end;
$$;
revoke execute on function public.kpi_monthly_tasks(uuid, date, date, text[]) from public, anon, authenticated;
revoke execute on function public.kpi_staff(uuid, date, date) from anon;
