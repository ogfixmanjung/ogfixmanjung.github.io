-- =============================================================================
-- OSMS — Akaun UJIAN (Owner, Supervisor, Staff)
--
-- Cara guna:
--   1. Tukar tiga kata laluan di bawah (minimum 8 aksara). JANGAN simpan kata
--      laluan sebenar dalam GitHub.
--   2. Supabase Dashboard → SQL Editor → tampal fail ini → Run.
--   3. Log masuk di https://ogfixmanjung.github.io/osms/ dengan email di bawah.
--
-- Untuk membuang akaun ujian sebelum sistem digunakan secara rasmi,
-- jalankan fail buang-akaun-ujian.sql.
-- =============================================================================

do $$
declare
  -- ▼▼▼ TUKAR KATA LALUAN DI SINI ▼▼▼
  v_owner_pw      text := 'TUKAR-kata-laluan-owner';
  v_supervisor_pw text := 'TUKAR-kata-laluan-supervisor';
  v_staff_pw      text := 'TUKAR-kata-laluan-staff';
  -- ▲▲▲ ------------------------- ▲▲▲

  v_branch uuid := (select id from public.branches order by created_at limit 1);
  v_owner uuid;
  v_sup uuid;
  v_staff uuid;
  r record;
  v_uid uuid;
begin
  if v_owner_pw like 'TUKAR-%' or v_supervisor_pw like 'TUKAR-%' or v_staff_pw like 'TUKAR-%' then
    raise exception 'Sila tukar kata laluan akaun ujian dahulu (baris 15-17).';
  end if;
  if least(length(v_owner_pw), length(v_supervisor_pw), length(v_staff_pw)) < 8 then
    raise exception 'Kata laluan mesti sekurang-kurangnya 8 aksara.';
  end if;

  -- 1) Rekod pekerja
  insert into public.staff (email, full_name, employee_code, role, branch_id, position_id, start_date)
  values ('owner.ujian@ogfix.test', 'Owner Ujian', 'UJI-001', 'owner', v_branch,
          (select id from public.positions where name = 'Pemilik'), public.kl_today())
  on conflict (email) do update set full_name = excluded.full_name
  returning id into v_owner;

  insert into public.staff (email, full_name, employee_code, role, branch_id, position_id, start_date)
  values ('supervisor.ujian@ogfix.test', 'Supervisor Ujian', 'UJI-002', 'supervisor', v_branch,
          (select id from public.positions where name = 'Supervisor'), public.kl_today())
  on conflict (email) do update set full_name = excluded.full_name
  returning id into v_sup;

  insert into public.staff (email, full_name, employee_code, role, branch_id, position_id, supervisor_id, start_date)
  values ('staff.ujian@ogfix.test', 'Staff Ujian', 'UJI-003', 'staff', v_branch,
          (select id from public.positions where name = 'Technician'), v_sup, public.kl_today())
  on conflict (email) do update set full_name = excluded.full_name
  returning id into v_staff;

  insert into public.staff_departments (staff_id, department_id, is_primary)
  select v_owner, id, true from public.departments where name = 'Pengurusan'
  on conflict do nothing;
  insert into public.staff_departments (staff_id, department_id, is_primary)
  select v_sup, id, true from public.departments where name = 'Admin dan Customer Service'
  on conflict do nothing;
  insert into public.staff_departments (staff_id, department_id, is_primary)
  select v_staff, id, (name = 'Phone Repair') from public.departments where name in ('Phone Repair', 'Laptop & Computer Repair')
  on conflict do nothing;

  -- 2) Akaun log masuk (email telah disahkan)
  for r in
    select * from (values
      ('owner.ujian@ogfix.test', v_owner_pw),
      ('supervisor.ujian@ogfix.test', v_supervisor_pw),
      ('staff.ujian@ogfix.test', v_staff_pw)
    ) as a(email, pw)
  loop
    select id into v_uid from auth.users where email = r.email;
    if v_uid is null then
      v_uid := gen_random_uuid();
      insert into auth.users (
        instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
        confirmation_token, recovery_token, email_change_token_new, email_change)
      values (
        '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated', r.email,
        extensions.crypt(r.pw, extensions.gen_salt('bf')), now(),
        '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');
      insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values (gen_random_uuid(), v_uid, v_uid::text,
              jsonb_build_object('sub', v_uid::text, 'email', r.email, 'email_verified', true),
              'email', now(), now(), now());
    else
      update auth.users set encrypted_password = extensions.crypt(r.pw, extensions.gen_salt('bf')),
        email_confirmed_at = coalesce(email_confirmed_at, now())
      where id = v_uid;
      update public.staff set user_id = v_uid where email = r.email and user_id is null;
    end if;
  end loop;

  raise notice 'Akaun ujian sedia: owner.ujian@ogfix.test, supervisor.ujian@ogfix.test, staff.ujian@ogfix.test';
end;
$$;
