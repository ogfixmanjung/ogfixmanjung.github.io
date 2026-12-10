-- =============================================================================
-- OSMS — Daftar PEMILIK sebenar (jalankan sekali sahaja)
--
-- 1. Tukar email dan nama di bawah.
-- 2. Supabase Dashboard → SQL Editor → tampal → Run.
-- 3. Buka https://ogfixmanjung.github.io/osms/register/ dan daftar akaun
--    menggunakan email yang SAMA. Akaun akan menjadi Pemilik secara automatik.
-- =============================================================================

insert into public.staff (email, full_name, role, branch_id, position_id, start_date)
values (
  lower('EMAIL_PEMILIK@gmail.com'),   -- ◄ tukar
  'Nama Penuh Pemilik',               -- ◄ tukar
  'owner',
  (select id from public.branches order by created_at limit 1),
  (select id from public.positions where name = 'Pemilik'),
  public.kl_today()
)
on conflict (email) do update set role = 'owner';

insert into public.staff_departments (staff_id, department_id, is_primary)
select s.id, d.id, true
from public.staff s, public.departments d
where s.email = lower('EMAIL_PEMILIK@gmail.com')   -- ◄ tukar (sama seperti di atas)
  and d.name = 'Pengurusan'
on conflict do nothing;
