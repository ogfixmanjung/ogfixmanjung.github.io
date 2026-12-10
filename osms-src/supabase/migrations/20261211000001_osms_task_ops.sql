-- =============================================================================
-- OSMS — Operasi tugasan (modul Misha, bahagian 1)
--   • Status setiap item checklist: Belum Mula / Dalam Proses / Selesai /
--     Tidak Berkaitan (N/A) / Tertangguh — dengan sebab, tarikh susulan & rekod
--     siapa / bila.
--   • Tajuk bahagian & item bersyarat dalam checklist.
--   • Tugasan auto-selesai (tanpa kelulusan) — pemilik masih boleh minta pembetulan.
--   • Hari cuti pekerja: tugasan harian tidak dijana pada hari cuti.
--   • Senarai susulan bagi item tertangguh (sejarah asal kekal).
--   • Tanggungjawab tambahan pekerja (roster / supplier / payroll / frontdesk).
--   • Peringatan hampir tamat tempoh, notifikasi lewat (sekali sahaja), komen.
--   • Template bulanan berasaskan tarikh cut-off payroll.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1) Tanggungjawab tambahan pekerja (akses khusus)
-- -----------------------------------------------------------------------------
alter table public.staff
  add column responsibilities text[] not null default '{}'
    check (responsibilities <@ array['roster', 'supplier', 'payroll', 'frontdesk']);

-- Pemilik, atau pekerja aktif yang diberi tanggungjawab ini
create or replace function public.has_resp(p text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.is_owner(), false) or exists (
    select 1 from public.staff s
    where s.user_id = auth.uid()
      and s.employment_status in ('active', 'on_leave')
      and p = any (s.responsibilities));
$$;

-- Lindungi medan sensitif (tambah: responsibilities)
create or replace function public.guard_staff_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return new;
  end if;

  if not public.is_owner() then
    if new.role is distinct from old.role
      or new.employment_status is distinct from old.employment_status
      or new.email is distinct from old.email
      or new.user_id is distinct from old.user_id
      or new.employee_code is distinct from old.employee_code
      or new.supervisor_id is distinct from old.supervisor_id
      or new.branch_id is distinct from old.branch_id
      or new.position_id is distinct from old.position_id
      or new.start_date is distinct from old.start_date
      or new.employment_type is distinct from old.employment_type
      or new.job_scope is distinct from old.job_scope
      or new.skill_level is distinct from old.skill_level
      or new.responsibilities is distinct from old.responsibilities
      or new.full_name is distinct from old.full_name then
      raise exception 'OSMS_FORBIDDEN_FIELD' using errcode = '42501';
    end if;
  else
    if old.id = public.auth_staff_id()
      and (new.role <> 'owner' or new.employment_status not in ('active', 'on_leave')) then
      raise exception 'OSMS_CANNOT_DEMOTE_SELF' using errcode = 'P0001';
    end if;
  end if;

  if new.user_id is distinct from old.user_id and auth.uid() is not null then
    raise exception 'OSMS_FORBIDDEN_FIELD' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Pemegang tanggungjawab roster / payroll perlu nampak senarai pekerja
create or replace function public.can_manage_staff(target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when target is null then false
    when public.is_owner() then true
    when public.auth_role() = 'supervisor' then exists (
      select 1 from public.staff s
      where s.id = target and s.supervisor_id = public.auth_staff_id()
    )
    else false
  end;
$$;

-- -----------------------------------------------------------------------------
-- 2) Lajur baharu template & tugasan
-- -----------------------------------------------------------------------------
alter table public.task_templates
  add column requires_review boolean not null default true,
  add column skip_off_days boolean not null default true,
  add column anchor text check (anchor in ('payroll_cutoff')),
  add column kpi_key text check (kpi_key ~ '^[a-z_]{2,40}$');

alter table public.tasks
  add column requires_review boolean not null default true,
  add column kpi_key text check (kpi_key ~ '^[a-z_]{2,40}$'),
  add column excused_auto boolean not null default false;

create index tasks_kpi_idx on public.tasks (kpi_key, assignee_id, assigned_date) where kpi_key is not null;

-- Peringatan yang telah dihantar (elak notifikasi berulang)
create table public.task_reminders (
  task_id uuid not null references public.tasks (id) on delete cascade,
  kind text not null check (kind in ('due_soon', 'overdue')),
  sent_at timestamptz not null default now(),
  primary key (task_id, kind)
);
alter table public.task_reminders enable row level security;
revoke all on public.task_reminders from anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3) Hari cuti pekerja
-- -----------------------------------------------------------------------------
create table public.staff_off_days (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff (id) on delete cascade,
  off_date date not null,
  kind text not null default 'off' check (kind in ('off', 'annual', 'mc', 'emergency', 'unpaid', 'other')),
  note text,
  source text not null default 'manual' check (source in ('manual', 'roster')),
  roster_id uuid,
  created_by uuid references public.staff (id) on delete set null default public.auth_staff_id(),
  created_at timestamptz not null default now(),
  unique (staff_id, off_date)
);
create index staff_off_days_date_idx on public.staff_off_days (off_date);

create trigger audit_staff_off_days after insert or update or delete on public.staff_off_days
  for each row execute function public.audit_row();

alter table public.staff_off_days enable row level security;
create policy "off days read" on public.staff_off_days for select to authenticated
  using (staff_id = public.auth_staff_id() or public.can_manage_staff(staff_id)
         or public.has_resp('roster') or public.has_resp('payroll'));
-- Pemilik: semua. Pemegang roster: pekerja lain sahaja (bukan diri sendiri).
create policy "off days insert" on public.staff_off_days for insert to authenticated
  with check (source = 'manual' and (public.is_owner()
              or (public.has_resp('roster') and staff_id <> public.auth_staff_id())));
create policy "off days update" on public.staff_off_days for update to authenticated
  using (source = 'manual' and (public.is_owner() or (public.has_resp('roster') and staff_id <> public.auth_staff_id())))
  with check (source = 'manual' and (public.is_owner() or (public.has_resp('roster') and staff_id <> public.auth_staff_id())));
create policy "off days delete" on public.staff_off_days for delete to authenticated
  using (public.is_owner() or (source = 'manual' and public.has_resp('roster') and staff_id <> public.auth_staff_id()));

-- Jika hari cuti ditanda selepas tugasan harian dijana: kecualikan tugasan yang
-- belum dimulakan (tidak dipadam). Jika hari cuti dibuang: pulihkan semula.
create or replace function public.off_days_sync_tasks()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    update public.tasks t set excused = false, excuse_reason = null, excused_auto = false
    where t.assignee_id = old.staff_id and t.occurrence_date = old.off_date
      and t.excused_auto and t.status = 'not_started';
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    update public.tasks t set excused = true, excuse_reason = 'Hari cuti', excused_auto = true
    where t.assignee_id = new.staff_id and t.occurrence_date = new.off_date
      and t.status = 'not_started' and not t.excused
      and exists (select 1 from public.task_templates tp where tp.id = t.template_id and tp.skip_off_days);
  end if;
  return null;
end;
$$;

create trigger staff_off_days_sync
  after insert or update or delete on public.staff_off_days
  for each row execute function public.off_days_sync_tasks();

-- -----------------------------------------------------------------------------
-- 4) Senarai susulan (item tertangguh)
-- -----------------------------------------------------------------------------
create table public.task_followups (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  item_id text not null,
  item_text text not null,
  staff_id uuid not null references public.staff (id) on delete cascade,
  reason text not null,
  follow_up_date date not null,
  status text not null default 'open' check (status in ('open', 'resolved', 'cancelled')),
  resolution text,
  resolved_by uuid references public.staff (id) on delete set null,
  resolved_at timestamptz,
  notified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (task_id, item_id)
);
create index task_followups_staff_idx on public.task_followups (staff_id, status, follow_up_date);
create trigger task_followups_touch before update on public.task_followups for each row execute function public.touch_updated_at();
create trigger audit_task_followups after insert or update or delete on public.task_followups
  for each row execute function public.audit_row();

alter table public.task_followups enable row level security;
create policy "followups read" on public.task_followups for select to authenticated
  using (staff_id = public.auth_staff_id() or public.can_manage_staff(staff_id));
revoke insert, update, delete on public.task_followups from anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5) Normalisasi checklist: item kini menyimpan status penuh
--    { id, text, kind: item|heading, conditional, status, done, done_at,
--      done_by, reason, follow_up_date, note, updated_at }
-- -----------------------------------------------------------------------------
create or replace function public.checklist_item_norm(v_item jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_kind text;
  v_status text;
begin
  if jsonb_typeof(v_item) = 'string' then
    v_item := jsonb_build_object('text', v_item #>> '{}');
  end if;
  if char_length(btrim(coalesce(v_item ->> 'text', ''))) = 0 then
    return null;
  end if;
  v_kind := case when v_item ->> 'kind' = 'heading' then 'heading' else 'item' end;
  v_status := coalesce(v_item ->> 'status',
                       case when coalesce((v_item ->> 'done')::boolean, false) then 'done' else 'not_started' end);
  if v_status not in ('not_started', 'in_progress', 'done', 'na', 'deferred') then
    v_status := 'not_started';
  end if;
  if v_kind = 'heading' then
    return jsonb_build_object('id', v_item ->> 'id', 'text', btrim(v_item ->> 'text'), 'kind', 'heading');
  end if;
  return jsonb_build_object(
    'id', v_item ->> 'id',
    'text', btrim(v_item ->> 'text'),
    'kind', 'item',
    'conditional', coalesce((v_item ->> 'conditional')::boolean, false),
    'status', v_status,
    'done', v_status = 'done',
    'done_at', case when v_status = 'done' then v_item -> 'done_at' else 'null'::jsonb end,
    'done_by', case when v_status = 'done' then v_item -> 'done_by' else 'null'::jsonb end,
    'reason', case when v_status in ('na', 'deferred') then v_item -> 'reason' else 'null'::jsonb end,
    'follow_up_date', case when v_status = 'deferred' then v_item -> 'follow_up_date' else 'null'::jsonb end,
    'note', coalesce(v_item -> 'note', 'null'::jsonb),
    'updated_at', coalesce(v_item -> 'updated_at', 'null'::jsonb));
end;
$$;

create or replace function public.tasks_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_items jsonb := '[]';
  v_item jsonb;
  v_norm jsonb;
begin
  for v_item in select * from jsonb_array_elements(coalesce(new.checklist, '[]')) loop
    v_norm := public.checklist_item_norm(v_item);
    if v_norm is null then
      continue;
    end if;
    if v_norm ->> 'id' is null then
      v_norm := jsonb_set(v_norm, '{id}', to_jsonb(gen_random_uuid()::text));
    end if;
    v_items := v_items || v_norm;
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

-- Item yang dikira "belum diurus" (menghalang hantar)
create or replace function public.checklist_open_count(p_checklist jsonb)
returns int
language sql
immutable
set search_path = ''
as $$
  select count(*)::int from jsonb_array_elements(coalesce(p_checklist, '[]')) e
  where coalesce(e ->> 'kind', 'item') <> 'heading'
    and coalesce(e ->> 'status', case when coalesce((e ->> 'done')::boolean, false) then 'done' else 'not_started' end)
        in ('not_started', 'in_progress');
$$;

-- -----------------------------------------------------------------------------
-- 6) Kemas kini satu item checklist (oleh pekerja yang ditugaskan)
-- -----------------------------------------------------------------------------
create or replace function public.task_item_update(
  p_task uuid, p_item text, p_status text, p_reason text, p_follow_up date, p_note text)
returns public.tasks
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tasks := public.task_for_actor(p_task);
  v_me uuid := public.auth_staff_id();
  v_items jsonb := '[]';
  v_item jsonb;
  v_found jsonb;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if t.status not in ('not_started', 'in_progress', 'needs_revision', 'on_hold') then
    raise exception 'OSMS_BAD_STATUS' using errcode = 'P0001';
  end if;
  if p_status not in ('not_started', 'in_progress', 'done', 'na', 'deferred') then
    raise exception 'OSMS_BAD_STATUS' using errcode = 'P0001';
  end if;
  if p_status = 'na' and v_reason is null then
    raise exception 'OSMS_REASON_REQUIRED' using errcode = 'P0001';
  end if;
  if p_status = 'deferred' and (v_reason is null or p_follow_up is null) then
    raise exception 'OSMS_FOLLOWUP_REQUIRED' using errcode = 'P0001';
  end if;
  if p_status = 'deferred' and p_follow_up < public.kl_today() then
    raise exception 'OSMS_BAD_DATE' using errcode = 'P0001';
  end if;

  for v_item in select * from jsonb_array_elements(t.checklist) loop
    if v_item ->> 'id' = p_item and coalesce(v_item ->> 'kind', 'item') <> 'heading' then
      v_item := v_item
        || jsonb_build_object(
             'status', p_status,
             'done', p_status = 'done',
             'done_at', case when p_status = 'done' then to_jsonb(now()) else 'null'::jsonb end,
             'done_by', case when p_status = 'done' then to_jsonb(v_me) else 'null'::jsonb end,
             'reason', case when p_status in ('na', 'deferred') then to_jsonb(v_reason) else 'null'::jsonb end,
             'follow_up_date', case when p_status = 'deferred' then to_jsonb(p_follow_up) else 'null'::jsonb end,
             'note', to_jsonb(v_note),
             'updated_at', to_jsonb(now()));
      v_found := v_item;
    end if;
    v_items := v_items || v_item;
  end loop;
  if v_found is null then
    raise exception 'OSMS_TASK_NOT_FOUND' using errcode = 'P0002';
  end if;

  update public.tasks set
    checklist = v_items,
    status = case when status = 'not_started' then 'in_progress'::public.task_status else status end,
    started_at = coalesce(started_at, now()),
    active_since = case when status = 'not_started' then now() else active_since end
  where id = p_task
  returning * into t;

  insert into public.task_events (task_id, actor_id, action, note)
  values (t.id, v_me, 'item_' || p_status,
          (v_found ->> 'text') || coalesce(' — ' || v_reason, '') ||
          case when p_status = 'deferred' then ' (' || to_char(p_follow_up, 'DD/MM/YYYY') || ')' else '' end);

  -- Senarai susulan
  if p_status = 'deferred' then
    insert into public.task_followups (task_id, item_id, item_text, staff_id, reason, follow_up_date)
    values (t.id, p_item, v_found ->> 'text', t.assignee_id, v_reason, p_follow_up)
    on conflict (task_id, item_id) do update set
      reason = excluded.reason, follow_up_date = excluded.follow_up_date, status = 'open',
      resolution = null, resolved_by = null, resolved_at = null, notified_at = null;
  else
    update public.task_followups set
      status = 'resolved', resolution = 'Dikemas kini dalam tugasan: ' || p_status,
      resolved_by = v_me, resolved_at = now()
    where task_id = t.id and item_id = p_item and status = 'open';
  end if;
  return t;
end;
$$;

-- Simpan catatan pekerja (p_done_ids = null → catatan sahaja)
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
  if p_done_ids is not null then
    for v_item in select * from jsonb_array_elements(t.checklist) loop
      if coalesce(v_item ->> 'kind', 'item') = 'item'
         and coalesce(v_item ->> 'status', 'not_started') in ('not_started', 'in_progress', 'done') then
        v_done := (v_item ->> 'id') = any (p_done_ids);
        if v_done and v_item ->> 'status' is distinct from 'done' then
          v_item := v_item || jsonb_build_object('status', 'done', 'done', true, 'done_at', now(), 'done_by', public.auth_staff_id());
        elsif not v_done and v_item ->> 'status' = 'done' then
          v_item := v_item || jsonb_build_object('status', 'not_started', 'done', false, 'done_at', null, 'done_by', null);
        end if;
      end if;
      v_items := v_items || v_item;
    end loop;
  else
    v_items := t.checklist;
  end if;
  update public.tasks set
    checklist = v_items,
    staff_note = nullif(btrim(coalesce(p_staff_note, '')), '')
  where id = p_task
  returning * into t;
  return t;
end;
$$;

-- Hantar: item mesti Selesai / N/A / Tertangguh. Tugasan auto-selesai terus Selesai.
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
  if coalesce(v_require_all, true) and public.checklist_open_count(t.checklist) > 0 then
    raise exception 'OSMS_CHECKLIST_INCOMPLETE' using errcode = 'P0001';
  end if;
  if t.requires_proof and not exists (select 1 from public.task_proofs p where p.task_id = t.id) then
    raise exception 'OSMS_PROOF_REQUIRED' using errcode = 'P0001';
  end if;
  update public.tasks set
    status = case when requires_review then 'pending_review'::public.task_status else 'completed'::public.task_status end,
    completed_at = case when requires_review then null else now() end,
    points_awarded = case when requires_review then null else points end,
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

-- Semakan: tambah — pemilik boleh minta pembetulan bagi tugasan auto-selesai
-- tanpa memadam rekod asal.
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
  if not (t.status = 'pending_review'
          or (not p_approve and t.status = 'completed' and not t.requires_review)) then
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
      completed_at = null,
      points_awarded = null,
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

-- Komen pada tugasan (tidak mengubah rekod asal)
create or replace function public.task_comment(p_task uuid, p_text text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tasks;
  v_me uuid := public.auth_staff_id();
  v_text text := btrim(coalesce(p_text, ''));
  r record;
begin
  select * into t from public.tasks where id = p_task;
  if not found then
    raise exception 'OSMS_TASK_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_me is null or not (t.assignee_id = v_me or t.assigned_by = v_me or public.can_manage_staff(t.assignee_id)) then
    raise exception 'OSMS_FORBIDDEN' using errcode = '42501';
  end if;
  if char_length(v_text) = 0 or char_length(v_text) > 2000 then
    raise exception 'OSMS_REASON_REQUIRED' using errcode = 'P0001';
  end if;
  insert into public.task_events (task_id, actor_id, action, note) values (t.id, v_me, 'comment', v_text);
  if t.assignee_id <> v_me then
    perform public.notify(t.assignee_id, 'task_comment', t.title, v_text, '/tasks/view/?id=' || t.id,
                          jsonb_build_object('task_id', t.id, 'staff_id', v_me));
  else
    for r in select s.id from public.staff s
             where s.role = 'owner' and s.user_id is not null and s.employment_status in ('active', 'on_leave')
               and s.id <> v_me loop
      perform public.notify(r.id, 'task_comment', t.title, v_text, '/tasks/view/?id=' || t.id,
                            jsonb_build_object('task_id', t.id, 'staff_id', v_me));
    end loop;
  end if;
end;
$$;

-- Selesaikan / jadual semula item susulan
create or replace function public.followup_update(p_id uuid, p_action text, p_note text, p_date date)
returns public.task_followups
language plpgsql
security definer
set search_path = ''
as $$
declare
  f public.task_followups;
  v_me uuid := public.auth_staff_id();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into f from public.task_followups where id = p_id for update;
  if not found then
    raise exception 'OSMS_TASK_NOT_FOUND' using errcode = 'P0002';
  end if;
  if not (f.staff_id = v_me or public.can_manage_staff(f.staff_id)) then
    raise exception 'OSMS_FORBIDDEN' using errcode = '42501';
  end if;
  if f.status <> 'open' then
    raise exception 'OSMS_BAD_STATUS' using errcode = 'P0001';
  end if;
  if v_note is null then
    raise exception 'OSMS_REASON_REQUIRED' using errcode = 'P0001';
  end if;
  if p_action = 'resolve' then
    update public.task_followups set status = 'resolved', resolution = v_note, resolved_by = v_me, resolved_at = now()
    where id = p_id returning * into f;
  elsif p_action = 'cancel' then
    update public.task_followups set status = 'cancelled', resolution = v_note, resolved_by = v_me, resolved_at = now()
    where id = p_id returning * into f;
  elsif p_action = 'reschedule' then
    if p_date is null or p_date < public.kl_today() then
      raise exception 'OSMS_BAD_DATE' using errcode = 'P0001';
    end if;
    update public.task_followups set follow_up_date = p_date, reason = f.reason || E'\n' || v_note, notified_at = null
    where id = p_id returning * into f;
  else
    raise exception 'OSMS_BAD_STATUS' using errcode = 'P0001';
  end if;
  insert into public.task_events (task_id, actor_id, action, note)
  values (f.task_id, v_me, 'followup_' || p_action, f.item_text || ' — ' || v_note);
  return f;
end;
$$;

-- -----------------------------------------------------------------------------
-- 7) Tarikh cut-off payroll (tetapan) & penjana tugasan berulang
-- -----------------------------------------------------------------------------
insert into public.app_settings (key, value)
values ('payroll', '{"cutoff_day": null, "submit_days": 3}')
on conflict (key) do nothing;

-- Tarikh cut-off bagi bulan tarikh p_date (cutoff_day 0 atau > hari terakhir = hujung bulan)
create or replace function public.payroll_cutoff_date(p_date date)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when s.cutoff_day is null then null
    when s.cutoff_day = 0 or s.cutoff_day > extract(day from (date_trunc('month', p_date) + interval '1 month - 1 day'))::int
      then (date_trunc('month', p_date) + interval '1 month - 1 day')::date
    else make_date(extract(year from p_date)::int, extract(month from p_date)::int, s.cutoff_day)
  end
  from (select nullif(value ->> 'cutoff_day', '')::int as cutoff_day
        from public.app_settings where key = 'payroll') s;
$$;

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
  v_after_cutoff boolean := (v_date - 1) = public.payroll_cutoff_date(v_date - 1);
  v_count int := 0;
  v_rows int;
  tpl public.task_templates;
begin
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
      and case
            when t.anchor = 'payroll_cutoff' then coalesce(v_after_cutoff, false)
            when t.recurrence = 'daily' then cardinality(t.recurrence_days) = 0 or v_dow = any (t.recurrence_days)
            when t.recurrence = 'weekly' then v_dow = any (case when cardinality(t.recurrence_days) = 0 then array[1] else t.recurrence_days end)
            when t.recurrence = 'monthly' then v_dom = any (case when cardinality(t.recurrence_days) = 0 then array[1] else t.recurrence_days end)
                                or (v_dom = v_last_dom and exists (select 1 from unnest(t.recurrence_days) d where d > v_last_dom))
            else false
          end
  loop
    insert into public.tasks (
      branch_id, template_id, group_id, title, description, category_id, task_type, priority,
      difficulty, points, estimated_minutes, assignee_id, department_id, assigned_by,
      assigned_date, occurrence_date, due_at, checklist, requires_proof, requires_review, kpi_key)
    select
      coalesce(tpl.branch_id, s.branch_id), tpl.id,
      case when count(*) over () > 1
           then (md5(tpl.id::text || v_date::text))::uuid end,
      tpl.title, tpl.description, tpl.category_id, tpl.task_type, tpl.priority,
      tpl.difficulty, tpl.points, tpl.estimated_minutes, s.id, tpl.department_id, tpl.created_by,
      v_date, v_date,
      ((v_date + tpl.due_offset_days) + tpl.due_time) at time zone 'Asia/Kuala_Lumpur',
      (select coalesce(jsonb_agg(jsonb_build_object(
                'text', coalesce(e ->> 'text', e #>> '{}'),
                'kind', coalesce(e ->> 'kind', 'item'),
                'conditional', coalesce((e ->> 'conditional')::boolean, false),
                'status', 'not_started')), '[]')
       from jsonb_array_elements(tpl.checklist) e),
      tpl.requires_proof, tpl.requires_review, tpl.kpi_key
    from public.staff s
    where s.employment_status = 'active'
      and (tpl.branch_id is null or s.branch_id is null or s.branch_id = tpl.branch_id)
      and case tpl.assign_mode
            when 'individual' then s.id = any (tpl.assignee_ids)
            when 'department' then exists (select 1 from public.staff_departments d
                                           where d.staff_id = s.id and d.department_id = tpl.department_id)
            when 'all' then s.role <> 'owner'
          end
      and (tpl.created_by is null
           or exists (select 1 from public.staff o where o.id = tpl.created_by and o.role = 'owner')
           or s.supervisor_id = tpl.created_by)
      -- Hari cuti: jangan jana tugasan (bagi template yang ditanda "langkau hari cuti")
      and not (tpl.skip_off_days and exists (
            select 1 from public.staff_off_days o where o.staff_id = s.id and o.off_date = v_date))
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

-- -----------------------------------------------------------------------------
-- 8) Peringatan & notifikasi lewat (sekali sahaja bagi setiap tugasan)
--    Dipanggil oleh pg_cron setiap 10 minit dan apabila aplikasi dibuka.
-- -----------------------------------------------------------------------------
create or replace function public.osms_tick()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  o record;
  v_n int := 0;
begin
  if auth.uid() is not null and public.auth_staff_id() is null then
    raise exception 'OSMS_FORBIDDEN' using errcode = '42501';
  end if;

  -- Hampir tamat tempoh (dalam 2 jam)
  for r in
    insert into public.task_reminders (task_id, kind)
    select t.id, 'due_soon' from public.tasks t
    where t.status in ('not_started', 'in_progress', 'needs_revision', 'on_hold')
      and not t.excused and t.due_at is not null
      and t.due_at > now() and t.due_at <= now() + interval '2 hours'
    on conflict do nothing
    returning task_id
  loop
    select t.id, t.title, t.assignee_id, t.due_at into o from public.tasks t where t.id = r.task_id;
    perform public.notify(o.assignee_id, 'task_due_soon', o.title, null, '/tasks/view/?id=' || o.id,
                          jsonb_build_object('task_id', o.id, 'due_at', o.due_at));
    v_n := v_n + 1;
  end loop;

  -- Terlepas tarikh akhir: maklumkan pekerja & pemilik
  for r in
    insert into public.task_reminders (task_id, kind)
    select t.id, 'overdue' from public.tasks t
    where t.status in ('not_started', 'in_progress', 'needs_revision', 'on_hold')
      and not t.excused and t.due_at is not null and t.due_at < now()
      and t.due_at > now() - interval '7 days'
    on conflict do nothing
    returning task_id
  loop
    select t.id, t.title, t.assignee_id, t.due_at into o from public.tasks t where t.id = r.task_id;
    perform public.notify(o.assignee_id, 'task_overdue', o.title, null, '/tasks/view/?id=' || o.id,
                          jsonb_build_object('task_id', o.id));
    perform public.notify(s.id, 'task_overdue_staff', o.title, null, '/tasks/view/?id=' || o.id,
                          jsonb_build_object('task_id', o.id, 'staff_id', o.assignee_id))
    from public.staff s
    where s.role = 'owner' and s.user_id is not null and s.employment_status in ('active', 'on_leave')
      and s.id <> o.assignee_id;
    v_n := v_n + 1;
  end loop;

  -- Susulan yang tiba tarikhnya
  for r in
    update public.task_followups f set notified_at = now()
    where f.status = 'open' and f.notified_at is null and f.follow_up_date <= public.kl_today()
    returning f.id, f.task_id, f.staff_id, f.item_text
  loop
    perform public.notify(r.staff_id, 'followup_due', r.item_text, null, '/followups/',
                          jsonb_build_object('task_id', r.task_id, 'followup_id', r.id));
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke execute on function public.osms_tick() from anon;

-- Jadual pg_cron: jana tugasan hari ini pada 00:05 waktu Malaysia (16:05 UTC)
-- dan semak peringatan setiap 10 minit.
do $$
begin
  begin
    perform cron.unschedule('osms-recurring-tasks');
  exception when others then null;
  end;
  perform cron.schedule('osms-recurring-tasks', '5 16 * * *',
    'select public.generate_recurring_tasks((now() at time zone ''Asia/Kuala_Lumpur'')::date)');
  perform cron.schedule('osms-tick', '*/10 * * * *', 'select public.osms_tick()');
exception when others then
  raise notice 'pg_cron tidak tersedia: peringatan disemak apabila aplikasi dibuka.';
end;
$$;

-- RPC baharu: hanya pengguna log masuk
revoke execute on function public.task_item_update(uuid, text, text, text, date, text) from anon;
revoke execute on function public.task_comment(uuid, text) from anon;
revoke execute on function public.followup_update(uuid, text, text, date) from anon;
