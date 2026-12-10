-- =============================================================================
-- OSMS — Tugasan: kategori, template (termasuk berulang), tugasan, bukti,
-- sejarah, notifikasi dan aliran kelulusan.
-- =============================================================================

create type public.task_priority as enum ('low', 'medium', 'high', 'urgent');
create type public.task_status as enum (
  'not_started',     -- Belum dimulakan
  'in_progress',     -- Sedang dilakukan
  'pending_review',  -- Menunggu semakan
  'completed',       -- Selesai (diluluskan)
  'needs_revision',  -- Perlu pembetulan
  'on_hold'          -- Tergendala / dihentikan sementara
);
-- Nota: "Lewat" ialah keadaan terbitan (tarikh akhir telah berlalu dan belum
-- dihantar), supaya ia sentiasa tepat tanpa kerja berjadual.

create table public.task_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(name) between 1 and 80),
  name_en text,
  color text,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Jenis tugasan mengikut master prompt (idle / sop disediakan untuk Bahagian B)
create domain public.task_type as text check (value in (
  'daily', 'weekly', 'monthly', 'individual', 'group', 'department',
  'recurring', 'special', 'emergency', 'idle', 'sop'
));

-- -----------------------------------------------------------------------------
-- Task Template: tugasan yang sama tidak perlu dicipta semula setiap hari.
-- recurrence = none   → template biasa (guna untuk cipta tugasan dengan pantas)
-- recurrence = daily  → dijana setiap hari (recurrence_days = hari dalam minggu, 0=Ahad; kosong = setiap hari)
-- recurrence = weekly → dijana pada hari dalam minggu tertentu (recurrence_days)
-- recurrence = monthly→ dijana pada tarikh tertentu setiap bulan (recurrence_days = 1..31)
-- -----------------------------------------------------------------------------
create table public.task_templates (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid references public.branches (id) on delete set null,
  title text not null check (char_length(btrim(title)) between 2 and 160),
  description text,
  category_id uuid references public.task_categories (id) on delete set null,
  task_type public.task_type not null default 'daily',
  priority public.task_priority not null default 'medium',
  difficulty smallint not null default 2 check (difficulty between 1 and 3),
  points int not null default 10 check (points between 0 and 1000),
  estimated_minutes int check (estimated_minutes between 1 and 10080),
  checklist jsonb not null default '[]' check (jsonb_typeof(checklist) = 'array'),
  requires_proof boolean not null default false,
  assign_mode text not null default 'individual' check (assign_mode in ('individual', 'department', 'all')),
  assignee_ids uuid[] not null default '{}',
  department_id uuid references public.departments (id) on delete set null,
  recurrence text not null default 'none' check (recurrence in ('none', 'daily', 'weekly', 'monthly')),
  recurrence_days int[] not null default '{}',
  due_time time not null default '18:00',
  due_offset_days int not null default 0 check (due_offset_days between 0 and 31),
  starts_on date,
  ends_on date,
  is_active boolean not null default true,
  created_by uuid references public.staff (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (assign_mode <> 'department' or department_id is not null),
  check (recurrence <> 'monthly' or recurrence_days <@ array[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31]),
  check (recurrence not in ('daily', 'weekly') or recurrence_days <@ array[0,1,2,3,4,5,6])
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid references public.branches (id) on delete set null,
  template_id uuid references public.task_templates (id) on delete set null,
  group_id uuid,
  title text not null check (char_length(btrim(title)) between 2 and 160),
  description text,
  category_id uuid references public.task_categories (id) on delete set null,
  task_type public.task_type not null default 'individual',
  priority public.task_priority not null default 'medium',
  difficulty smallint not null default 2 check (difficulty between 1 and 3),
  points int not null default 10 check (points between 0 and 1000),
  estimated_minutes int check (estimated_minutes between 1 and 10080),
  assignee_id uuid not null references public.staff (id) on delete cascade,
  department_id uuid references public.departments (id) on delete set null,
  assigned_by uuid references public.staff (id) on delete set null,
  assigned_date date not null default public.kl_today(),
  occurrence_date date,
  due_at timestamptz,
  status public.task_status not null default 'not_started',
  checklist jsonb not null default '[]' check (jsonb_typeof(checklist) = 'array'),
  requires_proof boolean not null default false,
  staff_note text,
  admin_note text,
  hold_reason text,
  started_at timestamptz,
  active_since timestamptz,
  time_spent_seconds int not null default 0,
  submitted_at timestamptz,
  submitted_late boolean not null default false,
  completed_at timestamptz,
  reviewed_by uuid references public.staff (id) on delete set null,
  reviewed_at timestamptz,
  quality_rating smallint check (quality_rating between 1 and 5),
  points_awarded int,
  revision_count int not null default 0,
  excused boolean not null default false,
  excuse_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (not excused or char_length(btrim(coalesce(excuse_reason, ''))) > 0)
);
create unique index tasks_recurring_once on public.tasks (template_id, assignee_id, occurrence_date)
  where template_id is not null and occurrence_date is not null;
create index tasks_assignee_date_idx on public.tasks (assignee_id, assigned_date desc);
create index tasks_status_idx on public.tasks (status);
create index tasks_date_idx on public.tasks (assigned_date desc);
create index tasks_group_idx on public.tasks (group_id);

create table public.task_proofs (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  storage_path text not null unique,
  file_name text,
  mime_type text,
  note text,
  uploaded_by uuid references public.staff (id) on delete set null,
  created_at timestamptz not null default now()
);
create index task_proofs_task_idx on public.task_proofs (task_id);

-- Sejarah setiap tugasan (juga sumber "Aktiviti terkini")
create table public.task_events (
  id bigint generated always as identity primary key,
  task_id uuid not null references public.tasks (id) on delete cascade,
  actor_id uuid references public.staff (id) on delete set null,
  action text not null,
  from_status public.task_status,
  to_status public.task_status,
  note text,
  created_at timestamptz not null default now()
);
create index task_events_task_idx on public.task_events (task_id, created_at);
create index task_events_created_idx on public.task_events (created_at desc);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.staff (id) on delete cascade,
  type text not null,
  title text not null,
  body text,
  link text,
  data jsonb not null default '{}',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_recipient_idx on public.notifications (recipient_id, created_at desc);

create trigger task_categories_touch before update on public.task_categories for each row execute function public.touch_updated_at();
create trigger task_templates_touch before update on public.task_templates for each row execute function public.touch_updated_at();
create trigger tasks_touch before update on public.tasks for each row execute function public.touch_updated_at();

create trigger audit_task_categories after insert or update or delete on public.task_categories for each row execute function public.audit_row();
create trigger audit_task_templates after insert or update or delete on public.task_templates for each row execute function public.audit_row();
create trigger audit_tasks after insert or update or delete on public.tasks for each row execute function public.audit_row();

-- -----------------------------------------------------------------------------
-- Bantuan
-- -----------------------------------------------------------------------------
create or replace function public.can_view_task(p_assignee uuid, p_assigned_by uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_assignee = public.auth_staff_id()
      or p_assigned_by = public.auth_staff_id()
      or public.can_manage_staff(p_assignee);
$$;

-- Boleh menyemak / meluluskan tugasan pekerja ini?
create or replace function public.can_review_staff(p_assignee uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when public.is_owner() then true
    when public.auth_role() = 'supervisor' then
      p_assignee <> public.auth_staff_id()
      and public.can_manage_staff(p_assignee)
      and coalesce((select (value ->> 'supervisor_can_approve')::boolean
                    from public.app_settings where key = 'tasks'), true)
    else false
  end;
$$;

create or replace function public.notify(p_recipient uuid, p_type text, p_title text, p_body text, p_link text, p_data jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_recipient is null then
    return;
  end if;
  insert into public.notifications (recipient_id, type, title, body, link, data)
  values (p_recipient, p_type, p_title, p_body, p_link, coalesce(p_data, '{}'));
end;
$$;
revoke execute on function public.notify(uuid, text, text, text, text, jsonb) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Pengesahan & sejarah pada setiap tugasan
-- -----------------------------------------------------------------------------
create or replace function public.tasks_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_items jsonb := '[]';
  v_item jsonb;
  i int := 0;
begin
  -- Normalisasi checklist: setiap item ada id, text, done
  for v_item in select * from jsonb_array_elements(coalesce(new.checklist, '[]')) loop
    i := i + 1;
    if jsonb_typeof(v_item) = 'string' then
      v_item := jsonb_build_object('text', v_item #>> '{}');
    end if;
    if char_length(btrim(coalesce(v_item ->> 'text', ''))) = 0 then
      continue;
    end if;
    v_items := v_items || jsonb_build_object(
      'id', coalesce(v_item ->> 'id', gen_random_uuid()::text),
      'text', btrim(v_item ->> 'text'),
      'done', coalesce((v_item ->> 'done')::boolean, false),
      'done_at', v_item -> 'done_at'
    );
  end loop;
  new.checklist := v_items;

  if tg_op = 'INSERT' then
    new.assigned_by := coalesce(new.assigned_by, public.auth_staff_id());
    if new.branch_id is null then
      select s.branch_id into new.branch_id from public.staff s where s.id = new.assignee_id;
    end if;
  end if;
  return new;
end;
$$;

create trigger tasks_before_write
  before insert or update on public.tasks
  for each row execute function public.tasks_before_write();

create or replace function public.tasks_after_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := public.auth_staff_id();
  v_link text := '/tasks/view/?id=' || new.id;
  v_data jsonb := jsonb_build_object('task_id', new.id, 'title', new.title);
  v_reviewer uuid;
begin
  if tg_op = 'INSERT' then
    insert into public.task_events (task_id, actor_id, action, to_status)
    values (new.id, v_actor, 'created', new.status);
    if new.assignee_id is distinct from v_actor then
      perform public.notify(new.assignee_id, 'task_assigned', new.title, null, v_link, v_data);
    end if;
    return new;
  end if;

  if new.status is distinct from old.status then
    insert into public.task_events (task_id, actor_id, action, from_status, to_status, note)
    values (new.id, v_actor, 'status', old.status, new.status,
            case new.status
              when 'needs_revision' then new.admin_note
              when 'on_hold' then new.hold_reason
              when 'completed' then new.admin_note
              else null end);

    if new.status = 'pending_review' then
      -- Maklumkan penyelia pekerja dan semua pemilik
      for v_reviewer in
        select s.id from public.staff s
        where s.employment_status in ('active', 'on_leave') and s.user_id is not null
          and s.id <> new.assignee_id
          and (s.role = 'owner'
               or s.id = (select a.supervisor_id from public.staff a where a.id = new.assignee_id))
      loop
        perform public.notify(v_reviewer, 'task_submitted', new.title, null, v_link,
                              v_data || jsonb_build_object('staff_id', new.assignee_id));
      end loop;
    elsif new.status = 'completed' and new.assignee_id is distinct from v_actor then
      perform public.notify(new.assignee_id, 'task_approved', new.title, null, v_link,
                            v_data || jsonb_build_object('points', new.points_awarded));
    elsif new.status = 'needs_revision' then
      perform public.notify(new.assignee_id, 'task_revision', new.title, new.admin_note, v_link, v_data);
    end if;
  elsif new.assignee_id is distinct from old.assignee_id then
    insert into public.task_events (task_id, actor_id, action, note)
    values (new.id, v_actor, 'reassigned', null);
    perform public.notify(new.assignee_id, 'task_assigned', new.title, null, v_link, v_data);
  elsif new.excused is distinct from old.excused then
    insert into public.task_events (task_id, actor_id, action, note)
    values (new.id, v_actor, case when new.excused then 'excused' else 'unexcused' end, new.excuse_reason);
  end if;
  return new;
end;
$$;

create trigger tasks_after_write
  after insert or update on public.tasks
  for each row execute function public.tasks_after_write();

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.task_categories enable row level security;
alter table public.task_templates enable row level security;
alter table public.tasks enable row level security;
alter table public.task_proofs enable row level security;
alter table public.task_events enable row level security;
alter table public.notifications enable row level security;

create policy "categories read" on public.task_categories for select to authenticated using (public.auth_staff_id() is not null);
create policy "categories write" on public.task_categories for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- Template: pengurus (pemilik / supervisor) boleh baca & urus.
-- Supervisor hanya boleh membuat template untuk pekerja di bawah seliaannya.
create or replace function public.template_allowed(p_mode text, p_assignees uuid[], p_created_by uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select public.is_owner()
    or (public.auth_role() = 'supervisor'
        and p_created_by = public.auth_staff_id()
        and p_mode = 'individual'
        and not exists (
          select 1 from unnest(p_assignees) a
          where a = public.auth_staff_id() or not public.can_manage_staff(a)));
$$;

create policy "templates read" on public.task_templates for select to authenticated using (public.is_manager());
create policy "templates insert" on public.task_templates for insert to authenticated
  with check (public.template_allowed(assign_mode, assignee_ids, created_by));
create policy "templates update" on public.task_templates for update to authenticated
  using (public.is_owner() or (public.is_manager() and created_by = public.auth_staff_id()))
  with check (public.template_allowed(assign_mode, assignee_ids, created_by));
create policy "templates delete" on public.task_templates for delete to authenticated
  using (public.is_owner() or (public.is_manager() and created_by = public.auth_staff_id()));

-- Tugasan: pekerja nampak tugasan sendiri; pengurus nampak pekerja di bawahnya.
-- Pekerja TIDAK boleh mengemas kini terus — hanya melalui fungsi task_* di bawah,
-- supaya markah / status tidak boleh diubah sendiri.
create policy "tasks read" on public.tasks for select to authenticated
  using (public.can_view_task(assignee_id, assigned_by));
create policy "tasks insert" on public.tasks for insert to authenticated
  with check (public.can_manage_staff(assignee_id) and (public.is_owner() or assignee_id <> public.auth_staff_id()));
create policy "tasks update" on public.tasks for update to authenticated
  using (public.is_owner() or (public.can_manage_staff(assignee_id) and assignee_id <> public.auth_staff_id()))
  with check (public.is_owner() or (public.can_manage_staff(assignee_id) and assignee_id <> public.auth_staff_id()));
create policy "tasks delete" on public.tasks for delete to authenticated
  using (public.is_owner());

create policy "proofs read" on public.task_proofs for select to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_id and public.can_view_task(t.assignee_id, t.assigned_by)));
create policy "proofs insert" on public.task_proofs for insert to authenticated
  with check (
    uploaded_by = public.auth_staff_id()
    and exists (select 1 from public.tasks t where t.id = task_id
                and ((t.assignee_id = public.auth_staff_id() and t.status in ('not_started', 'in_progress', 'needs_revision', 'on_hold'))
                     or public.can_manage_staff(t.assignee_id))));
create policy "proofs delete" on public.task_proofs for delete to authenticated
  using (
    public.is_owner()
    or (uploaded_by = public.auth_staff_id()
        and exists (select 1 from public.tasks t where t.id = task_id
                    and t.status in ('not_started', 'in_progress', 'needs_revision', 'on_hold'))));

create policy "events read" on public.task_events for select to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_id and public.can_view_task(t.assignee_id, t.assigned_by)));

create policy "notifications read" on public.notifications for select to authenticated
  using (recipient_id = public.auth_staff_id());
create policy "notifications update" on public.notifications for update to authenticated
  using (recipient_id = public.auth_staff_id()) with check (recipient_id = public.auth_staff_id());
create policy "notifications delete" on public.notifications for delete to authenticated
  using (recipient_id = public.auth_staff_id());

-- Pekerja hanya boleh tandakan notifikasi sebagai dibaca
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;
revoke insert on public.notifications from authenticated, anon;
revoke insert, update, delete on public.task_events from authenticated, anon;

-- -----------------------------------------------------------------------------
-- Tindakan pekerja (melalui fungsi supaya peraturan aliran sentiasa dipatuhi)
-- -----------------------------------------------------------------------------
create or replace function public.task_for_actor(p_task uuid)
returns public.tasks
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tasks;
begin
  select * into t from public.tasks where id = p_task for update;
  if not found then
    raise exception 'OSMS_TASK_NOT_FOUND' using errcode = 'P0002';
  end if;
  if t.assignee_id is distinct from public.auth_staff_id() then
    raise exception 'OSMS_NOT_YOUR_TASK' using errcode = '42501';
  end if;
  return t;
end;
$$;
revoke execute on function public.task_for_actor(uuid) from public, anon, authenticated;

create or replace function public.task_start(p_task uuid)
returns public.tasks
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tasks := public.task_for_actor(p_task);
begin
  if t.status not in ('not_started', 'on_hold', 'needs_revision') then
    raise exception 'OSMS_BAD_STATUS' using errcode = 'P0001';
  end if;
  update public.tasks set
    status = 'in_progress',
    started_at = coalesce(started_at, now()),
    active_since = now(),
    hold_reason = null
  where id = p_task
  returning * into t;
  return t;
end;
$$;

create or replace function public.task_hold(p_task uuid, p_reason text)
returns public.tasks
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tasks := public.task_for_actor(p_task);
begin
  if t.status <> 'in_progress' then
    raise exception 'OSMS_BAD_STATUS' using errcode = 'P0001';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'OSMS_REASON_REQUIRED' using errcode = 'P0001';
  end if;
  update public.tasks set
    status = 'on_hold',
    hold_reason = btrim(p_reason),
    time_spent_seconds = time_spent_seconds + coalesce(extract(epoch from now() - active_since)::int, 0),
    active_since = null
  where id = p_task
  returning * into t;
  return t;
end;
$$;

-- Simpan kemajuan: tandakan item checklist & catatan pekerja.
-- Pekerja tidak boleh menambah / membuang / menukar teks item checklist.
create or replace function public.task_save_progress(p_task uuid, p_done_ids text[], p_staff_note text)
returns public.tasks
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tasks := public.task_for_actor(p_task);
  v_items jsonb := '[]';
  v_item jsonb;
  v_done boolean;
begin
  if t.status not in ('not_started', 'in_progress', 'needs_revision', 'on_hold') then
    raise exception 'OSMS_BAD_STATUS' using errcode = 'P0001';
  end if;
  for v_item in select * from jsonb_array_elements(t.checklist) loop
    v_done := (v_item ->> 'id') = any (coalesce(p_done_ids, '{}'));
    v_items := v_items || jsonb_set(
      jsonb_set(v_item, '{done}', to_jsonb(v_done)),
      '{done_at}',
      case
        when v_done and coalesce((v_item ->> 'done')::boolean, false) then coalesce(v_item -> 'done_at', to_jsonb(now()))
        when v_done then to_jsonb(now())
        else 'null'::jsonb
      end);
  end loop;
  update public.tasks set
    checklist = v_items,
    staff_note = nullif(btrim(coalesce(p_staff_note, '')), '')
  where id = p_task
  returning * into t;
  return t;
end;
$$;

create or replace function public.task_submit(p_task uuid, p_staff_note text)
returns public.tasks
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tasks := public.task_for_actor(p_task);
  v_require_all boolean;
begin
  if t.status not in ('in_progress', 'needs_revision', 'on_hold') then
    raise exception 'OSMS_BAD_STATUS' using errcode = 'P0001';
  end if;
  select coalesce((value ->> 'require_checklist_complete')::boolean, true) into v_require_all
  from public.app_settings where key = 'tasks';
  if coalesce(v_require_all, true) and exists (
    select 1 from jsonb_array_elements(t.checklist) e where not coalesce((e ->> 'done')::boolean, false)
  ) then
    raise exception 'OSMS_CHECKLIST_INCOMPLETE' using errcode = 'P0001';
  end if;
  if t.requires_proof and not exists (select 1 from public.task_proofs p where p.task_id = t.id) then
    raise exception 'OSMS_PROOF_REQUIRED' using errcode = 'P0001';
  end if;
  update public.tasks set
    status = 'pending_review',
    submitted_at = now(),
    submitted_late = (due_at is not null and now() > due_at),
    time_spent_seconds = time_spent_seconds + coalesce(extract(epoch from now() - active_since)::int, 0),
    active_since = null,
    staff_note = coalesce(nullif(btrim(coalesce(p_staff_note, '')), ''), staff_note)
  where id = p_task
  returning * into t;
  return t;
end;
$$;

-- Semakan oleh pemilik / supervisor: luluskan atau minta pembetulan.
-- Mata KPI diberi hanya selepas diluluskan: mata × (kualiti / 5).
create or replace function public.task_review(p_task uuid, p_approve boolean, p_quality smallint, p_admin_note text)
returns public.tasks
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tasks;
  v_me uuid := public.auth_staff_id();
begin
  select * into t from public.tasks where id = p_task for update;
  if not found then
    raise exception 'OSMS_TASK_NOT_FOUND' using errcode = 'P0002';
  end if;
  if not public.can_review_staff(t.assignee_id) then
    raise exception 'OSMS_FORBIDDEN' using errcode = '42501';
  end if;
  if t.status <> 'pending_review' then
    raise exception 'OSMS_BAD_STATUS' using errcode = 'P0001';
  end if;

  if p_approve then
    if p_quality is null or p_quality not between 1 and 5 then
      raise exception 'OSMS_QUALITY_REQUIRED' using errcode = 'P0001';
    end if;
    update public.tasks set
      status = 'completed',
      completed_at = now(),
      reviewed_by = v_me,
      reviewed_at = now(),
      quality_rating = p_quality,
      points_awarded = round(points * p_quality / 5.0)::int,
      admin_note = nullif(btrim(coalesce(p_admin_note, '')), '')
    where id = p_task
    returning * into t;
  else
    if char_length(btrim(coalesce(p_admin_note, ''))) = 0 then
      raise exception 'OSMS_REASON_REQUIRED' using errcode = 'P0001';
    end if;
    update public.tasks set
      status = 'needs_revision',
      reviewed_by = v_me,
      reviewed_at = now(),
      revision_count = revision_count + 1,
      admin_note = btrim(p_admin_note)
    where id = p_task
    returning * into t;
  end if;
  return t;
end;
$$;

-- Kecualikan tugasan daripada KPI (cuti diluluskan, tiada stok, luar kawalan).
create or replace function public.task_set_excused(p_task uuid, p_excused boolean, p_reason text)
returns public.tasks
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tasks;
begin
  select * into t from public.tasks where id = p_task for update;
  if not found then
    raise exception 'OSMS_TASK_NOT_FOUND' using errcode = 'P0002';
  end if;
  if not public.can_review_staff(t.assignee_id) then
    raise exception 'OSMS_FORBIDDEN' using errcode = '42501';
  end if;
  if p_excused and char_length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'OSMS_REASON_REQUIRED' using errcode = 'P0001';
  end if;
  update public.tasks set
    excused = p_excused,
    excuse_reason = case when p_excused then btrim(p_reason) else null end
  where id = p_task
  returning * into t;
  return t;
end;
$$;

-- -----------------------------------------------------------------------------
-- Jana tugasan berulang daripada template (idempotent: selamat dipanggil berkali-kali).
-- Dipanggil automatik apabila aplikasi dibuka, dan oleh pg_cron setiap hari (jika ada).
-- Pekerja yang bercuti (on_leave) tidak diberi tugasan berulang.
-- -----------------------------------------------------------------------------
create or replace function public.generate_recurring_tasks(p_date date default null)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_date date := coalesce(p_date, public.kl_today());
  v_dow int := extract(dow from v_date)::int;
  v_dom int := extract(day from v_date)::int;
  v_last_dom int := extract(day from (date_trunc('month', v_date) + interval '1 month - 1 day'))::int;
  v_count int := 0;
  v_rows int;
  tpl public.task_templates;
begin
  -- Pengguna biasa hanya boleh menjana untuk tempoh berhampiran hari ini
  if auth.uid() is not null then
    if public.auth_staff_id() is null then
      raise exception 'OSMS_FORBIDDEN' using errcode = '42501';
    end if;
    if v_date not between public.kl_today() - 7 and public.kl_today() + 1 then
      raise exception 'OSMS_BAD_DATE' using errcode = 'P0001';
    end if;
  end if;

  for tpl in
    select * from public.task_templates t
    where t.is_active
      and t.recurrence <> 'none'
      and t.task_type not in ('idle')
      and (t.starts_on is null or t.starts_on <= v_date)
      and (t.ends_on is null or t.ends_on >= v_date)
      and case t.recurrence
            when 'daily' then cardinality(t.recurrence_days) = 0 or v_dow = any (t.recurrence_days)
            when 'weekly' then v_dow = any (case when cardinality(t.recurrence_days) = 0 then array[1] else t.recurrence_days end)
            when 'monthly' then v_dom = any (case when cardinality(t.recurrence_days) = 0 then array[1] else t.recurrence_days end)
                                or (v_dom = v_last_dom and exists (select 1 from unnest(t.recurrence_days) d where d > v_last_dom))
          end
  loop
    insert into public.tasks (
      branch_id, template_id, group_id, title, description, category_id, task_type, priority,
      difficulty, points, estimated_minutes, assignee_id, department_id, assigned_by,
      assigned_date, occurrence_date, due_at, checklist, requires_proof)
    select
      coalesce(tpl.branch_id, s.branch_id), tpl.id,
      case when count(*) over () > 1
           then (md5(tpl.id::text || v_date::text))::uuid end,
      tpl.title, tpl.description, tpl.category_id, tpl.task_type, tpl.priority,
      tpl.difficulty, tpl.points, tpl.estimated_minutes, s.id, tpl.department_id, tpl.created_by,
      v_date, v_date,
      ((v_date + tpl.due_offset_days) + tpl.due_time) at time zone 'Asia/Kuala_Lumpur',
      (select coalesce(jsonb_agg(jsonb_build_object('text', coalesce(e ->> 'text', e #>> '{}'), 'done', false)), '[]')
       from jsonb_array_elements(tpl.checklist) e),
      tpl.requires_proof
    from public.staff s
    where s.employment_status = 'active'
      and (tpl.branch_id is null or s.branch_id is null or s.branch_id = tpl.branch_id)
      and case tpl.assign_mode
            when 'individual' then s.id = any (tpl.assignee_ids)
            when 'department' then exists (select 1 from public.staff_departments d
                                           where d.staff_id = s.id and d.department_id = tpl.department_id)
            when 'all' then s.role <> 'owner'
          end
      -- Template oleh supervisor: hanya untuk pekerja yang masih di bawah seliaannya
      and (tpl.created_by is null
           or exists (select 1 from public.staff o where o.id = tpl.created_by and o.role = 'owner')
           or s.supervisor_id = tpl.created_by)
    on conflict (template_id, assignee_id, occurrence_date)
      where template_id is not null and occurrence_date is not null
      do nothing;
    get diagnostics v_rows = row_count;
    v_count := v_count + v_rows;
  end loop;
  return v_count;
end;
$$;

revoke execute on function public.generate_recurring_tasks(date) from anon;

-- Jadual harian 00:05 waktu Malaysia (16:05 UTC) jika pg_cron tersedia.
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('osms-recurring-tasks', '5 16 * * *', 'select public.generate_recurring_tasks(((now() at time zone ''Asia/Kuala_Lumpur'')::date + 1))');
exception when others then
  raise notice 'pg_cron tidak tersedia: tugasan berulang akan dijana apabila aplikasi dibuka.';
end;
$$;

-- -----------------------------------------------------------------------------
-- Storan: bukti tugasan (peribadi) & gambar profil
-- Laluan bukti: <task_id>/<nama-fail>
-- Laluan avatar: <staff_id>/<nama-fail>
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('task-proofs', 'task-proofs', false, 10485760,
   array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf']),
  ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create or replace function public.storage_path_uuid(p_name text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  return split_part(p_name, '/', 1)::uuid;
exception when others then
  return null;
end;
$$;

create policy "proof files read" on storage.objects for select to authenticated
  using (bucket_id = 'task-proofs' and exists (
    select 1 from public.tasks t where t.id = public.storage_path_uuid(name)
      and public.can_view_task(t.assignee_id, t.assigned_by)));
create policy "proof files upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'task-proofs' and exists (
    select 1 from public.tasks t where t.id = public.storage_path_uuid(name)
      and ((t.assignee_id = public.auth_staff_id() and t.status in ('not_started', 'in_progress', 'needs_revision', 'on_hold'))
           or public.can_manage_staff(t.assignee_id))));
create policy "proof files delete" on storage.objects for delete to authenticated
  using (bucket_id = 'task-proofs' and (public.is_owner() or (owner_id = auth.uid()::text and exists (
    select 1 from public.tasks t where t.id = public.storage_path_uuid(name)
      and t.status in ('not_started', 'in_progress', 'needs_revision', 'on_hold')))));

create policy "avatar upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (public.is_owner()
    or public.storage_path_uuid(name) = public.auth_staff_id()));
create policy "avatar update" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (public.is_owner() or public.storage_path_uuid(name) = public.auth_staff_id()));
create policy "avatar delete" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (public.is_owner() or public.storage_path_uuid(name) = public.auth_staff_id()));

-- -----------------------------------------------------------------------------
-- Data awal
-- -----------------------------------------------------------------------------
insert into public.task_categories (name, name_en, color, sort_order) values
  ('Operasi Kedai', 'Store Operations', '#123E30', 1),
  ('Pelanggan', 'Customer', '#2563EB', 2),
  ('Repair', 'Repair', '#7C3AED', 3),
  ('Jualan', 'Sales', '#D97706', 4),
  ('Pemasaran', 'Marketing', '#DB2777', 5),
  ('Stok', 'Stock', '#0891B2', 6),
  ('Kebersihan', 'Cleanliness', '#16A34A', 7),
  ('Pembelajaran', 'Learning', '#4F46E5', 8),
  ('Admin', 'Admin', '#475569', 9);
