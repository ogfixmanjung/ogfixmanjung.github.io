-- =============================================================================
-- OGFIX Staff Management System (OSMS) — Fasa 1, Bahagian A
-- Struktur teras: cawangan, jabatan, jawatan, pekerja, tetapan, log audit.
-- Direka supaya modul Fasa 2 & 3 boleh ditambah tanpa bina semula.
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;

-- -----------------------------------------------------------------------------
-- Jenis data
-- -----------------------------------------------------------------------------
create type public.app_role as enum ('owner', 'supervisor', 'staff');
create type public.employment_status as enum ('active', 'on_leave', 'inactive', 'resigned');
create type public.employment_type as enum ('full_time', 'part_time', 'contract', 'intern');

-- Tarikh "hari ini" ikut zon waktu Malaysia
create or replace function public.kl_today()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'Asia/Kuala_Lumpur')::date;
$$;

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Cawangan (multi-branch: struktur sedia, fungsi penuh pada Fasa 3)
-- -----------------------------------------------------------------------------
create table public.branches (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (char_length(code) between 1 and 20),
  name text not null check (char_length(name) between 1 and 120),
  address text,
  phone text,
  manager_id uuid, -- FK ditambah selepas jadual staff
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.departments (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(name) between 1 and 80),
  name_en text,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.positions (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(name) between 1 and 80),
  name_en text,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Pekerja. Rekod dicipta oleh pemilik dahulu (pra-daftar email); apabila
-- pekerja mendaftar akaun dengan email yang sama, akaun dipautkan automatik.
-- -----------------------------------------------------------------------------
create sequence public.staff_code_seq start 1;

create table public.staff (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users (id) on delete set null,
  email text not null check (email = lower(btrim(email)) and email like '%_@_%'),
  full_name text not null check (char_length(btrim(full_name)) between 2 and 120),
  display_name text,
  employee_code text not null unique
    default ('OGF-' || lpad(nextval('public.staff_code_seq')::text, 3, '0')),
  role public.app_role not null default 'staff',
  position_id uuid references public.positions (id) on delete set null,
  branch_id uuid references public.branches (id) on delete set null,
  supervisor_id uuid references public.staff (id) on delete set null,
  phone text,
  start_date date,
  employment_status public.employment_status not null default 'active',
  employment_type public.employment_type not null default 'full_time',
  job_scope text,
  work_schedule text,
  skill_level smallint check (skill_level between 0 and 5),
  avatar_path text,
  language text not null default 'ms' check (language in ('ms', 'en')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (supervisor_id is null or supervisor_id <> id)
);
create unique index staff_email_key on public.staff (email);
create index staff_supervisor_idx on public.staff (supervisor_id);
create index staff_branch_idx on public.staff (branch_id);

alter table public.branches
  add constraint branches_manager_fk foreign key (manager_id) references public.staff (id) on delete set null;

-- Seorang pekerja boleh berada dalam lebih daripada satu jabatan
create table public.staff_departments (
  staff_id uuid not null references public.staff (id) on delete cascade,
  department_id uuid not null references public.departments (id) on delete cascade,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (staff_id, department_id)
);
create index staff_departments_dept_idx on public.staff_departments (department_id);

-- Tetapan sistem (diubah oleh pemilik tanpa ubah kod)
create table public.app_settings (
  key text primary key check (key ~ '^[a-z0-9_]+$'),
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.staff (id) on delete set null
);

create trigger branches_touch before update on public.branches for each row execute function public.touch_updated_at();
create trigger departments_touch before update on public.departments for each row execute function public.touch_updated_at();
create trigger positions_touch before update on public.positions for each row execute function public.touch_updated_at();
create trigger staff_touch before update on public.staff for each row execute function public.touch_updated_at();

-- -----------------------------------------------------------------------------
-- Fungsi bantuan kebenaran (dipakai oleh RLS)
-- -----------------------------------------------------------------------------

-- ID pekerja bagi pengguna yang log masuk (hanya akaun aktif / bercuti)
create or replace function public.auth_staff_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.id from public.staff s
  where s.user_id = auth.uid()
    and s.employment_status in ('active', 'on_leave');
$$;

create or replace function public.auth_role()
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select s.role from public.staff s
  where s.user_id = auth.uid()
    and s.employment_status in ('active', 'on_leave');
$$;

create or replace function public.is_owner()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(public.auth_role() = 'owner', false);
$$;

create or replace function public.is_manager()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(public.auth_role() in ('owner', 'supervisor'), false);
$$;

-- Adakah pengguna semasa boleh mengurus (memantau / beri tugasan) pekerja ini?
-- Pemilik: semua. Supervisor: pekerja yang diselia secara langsung.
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
-- Pautan akaun log masuk ↔ rekod pekerja
-- Hanya email yang telah didaftarkan oleh pemilik boleh membuka akaun.
-- -----------------------------------------------------------------------------
create or replace function public.guard_auth_signup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.staff s
    where s.email = lower(new.email)
      and s.user_id is null
      and s.employment_status in ('active', 'on_leave')
  ) then
    raise exception 'OSMS_EMAIL_NOT_REGISTERED' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create or replace function public.link_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.staff set user_id = new.id
  where email = lower(new.email) and user_id is null;
  return new;
end;
$$;

create trigger osms_guard_signup
  before insert on auth.users
  for each row execute function public.guard_auth_signup();

create trigger osms_link_user
  after insert on auth.users
  for each row execute function public.link_auth_user();

-- Jika email ditukar oleh pemilik sebelum pekerja daftar, tiada apa perlu dibuat.
-- Jika rekod pekerja dicipta selepas akaun wujud, pautkan terus.
create or replace function public.link_existing_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.user_id is null then
    select u.id into new.user_id from auth.users u
    where lower(u.email) = new.email
      and not exists (select 1 from public.staff s where s.user_id = u.id);
  end if;
  return new;
end;
$$;

create trigger staff_link_existing_user
  before insert on public.staff
  for each row execute function public.link_existing_user();

-- Lindungi medan sensitif: hanya pemilik boleh tukar peranan / status / email / akaun
create or replace function public.guard_staff_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Pemanggil pelayan (SQL Editor / service role) tidak disekat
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
      or new.full_name is distinct from old.full_name then
      raise exception 'OSMS_FORBIDDEN_FIELD' using errcode = '42501';
    end if;
  else
    -- Pemilik tidak boleh menurunkan / menyahaktifkan dirinya sendiri (elak terkunci)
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

create trigger staff_guard_update
  before update on public.staff
  for each row execute function public.guard_staff_update();

-- Senarai nama pekerja (tanpa maklumat sulit) untuk paparan nama dalam sistem
create view public.staff_directory
with (security_invoker = false) as
  select s.id, s.full_name, s.display_name, s.employee_code, s.role, s.branch_id,
         s.avatar_path, s.employment_status, s.supervisor_id, s.position_id
  from public.staff s
  where public.auth_staff_id() is not null;

-- -----------------------------------------------------------------------------
-- Log audit: setiap perubahan pada jadual penting direkodkan
-- -----------------------------------------------------------------------------
create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references public.staff (id) on delete set null,
  actor_user uuid,
  table_name text not null,
  record_id text,
  action text not null,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_table_idx on public.audit_log (table_name, record_id);
create index audit_log_created_idx on public.audit_log (created_at desc);

create or replace function public.audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_id text := coalesce(v_new ->> 'id', v_old ->> 'id', v_new ->> 'key', v_old ->> 'key',
                        concat_ws(':', v_new ->> 'staff_id', v_new ->> 'department_id'),
                        concat_ws(':', v_old ->> 'staff_id', v_old ->> 'department_id'));
begin
  if tg_op = 'UPDATE' and v_old = v_new then
    return new;
  end if;
  insert into public.audit_log (actor_id, actor_user, table_name, record_id, action, old_data, new_data)
  values (public.auth_staff_id(), auth.uid(), tg_table_name, v_id, lower(tg_op), v_old, v_new);
  return coalesce(new, old);
end;
$$;

create trigger audit_branches after insert or update or delete on public.branches for each row execute function public.audit_row();
create trigger audit_departments after insert or update or delete on public.departments for each row execute function public.audit_row();
create trigger audit_positions after insert or update or delete on public.positions for each row execute function public.audit_row();
create trigger audit_staff after insert or update or delete on public.staff for each row execute function public.audit_row();
create trigger audit_staff_departments after insert or update or delete on public.staff_departments for each row execute function public.audit_row();
create trigger audit_app_settings after insert or update or delete on public.app_settings for each row execute function public.audit_row();

-- -----------------------------------------------------------------------------
-- Row-Level Security
-- -----------------------------------------------------------------------------
alter table public.branches enable row level security;
alter table public.departments enable row level security;
alter table public.positions enable row level security;
alter table public.staff enable row level security;
alter table public.staff_departments enable row level security;
alter table public.app_settings enable row level security;
alter table public.audit_log enable row level security;

-- Data rujukan: semua pekerja aktif boleh baca; pemilik sahaja boleh ubah
create policy "branches read" on public.branches for select to authenticated using (public.auth_staff_id() is not null);
create policy "branches write" on public.branches for all to authenticated using (public.is_owner()) with check (public.is_owner());
create policy "departments read" on public.departments for select to authenticated using (public.auth_staff_id() is not null);
create policy "departments write" on public.departments for all to authenticated using (public.is_owner()) with check (public.is_owner());
create policy "positions read" on public.positions for select to authenticated using (public.auth_staff_id() is not null);
create policy "positions write" on public.positions for all to authenticated using (public.is_owner()) with check (public.is_owner());
create policy "settings read" on public.app_settings for select to authenticated using (public.auth_staff_id() is not null);
create policy "settings write" on public.app_settings for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- Profil pekerja: diri sendiri, pemilik (semua), supervisor (pekerja seliaan)
create policy "staff read" on public.staff for select to authenticated
  using (id = public.auth_staff_id() or public.can_manage_staff(id));
create policy "staff insert" on public.staff for insert to authenticated
  with check (public.is_owner());
create policy "staff update" on public.staff for update to authenticated
  using (public.is_owner() or id = public.auth_staff_id())
  with check (public.is_owner() or id = public.auth_staff_id());
create policy "staff delete" on public.staff for delete to authenticated
  using (public.is_owner() and id <> public.auth_staff_id());

create policy "staff_departments read" on public.staff_departments for select to authenticated
  using (public.auth_staff_id() is not null);
create policy "staff_departments write" on public.staff_departments for all to authenticated
  using (public.is_owner()) with check (public.is_owner());

create policy "audit read" on public.audit_log for select to authenticated using (public.is_owner());

grant select on public.staff_directory to authenticated;
revoke all on public.staff_directory from anon;
revoke all on public.audit_log from anon;

-- -----------------------------------------------------------------------------
-- Data awal
-- -----------------------------------------------------------------------------
insert into public.branches (code, name, address) values
  ('MJG', 'OGFIX Manjung', 'Manjung, Perak');

insert into public.departments (name, name_en, sort_order) values
  ('Pengurusan', 'Management', 1),
  ('Admin dan Customer Service', 'Admin & Customer Service', 2),
  ('Phone Repair', 'Phone Repair', 3),
  ('Laptop & Computer Repair', 'Laptop & Computer Repair', 4),
  ('Sales', 'Sales', 5),
  ('Marketing', 'Marketing', 6);

insert into public.positions (name, name_en, sort_order) values
  ('Pemilik', 'Owner', 1),
  ('Supervisor', 'Supervisor', 2),
  ('Technician', 'Technician', 3),
  ('Customer Service', 'Customer Service', 4),
  ('Sales Executive', 'Sales Executive', 5),
  ('Marketing Executive', 'Marketing Executive', 6);

insert into public.app_settings (key, value) values
  ('company', '{"name": "OGFIX MANJUNG", "system_name": "OGFIX Staff Management System"}'),
  ('locale', '{"default_language": "ms", "time_format": "24h", "timezone": "Asia/Kuala_Lumpur", "currency": "RM"}'),
  ('tasks', '{"supervisor_can_approve": true, "require_checklist_complete": true}');
