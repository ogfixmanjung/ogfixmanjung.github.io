-- =============================================================================
-- OSMS — Buang akaun UJIAN dan semua data ujiannya.
-- Jalankan di Supabase Dashboard → SQL Editor sebelum sistem digunakan secara rasmi.
-- Akaun sebenar (bukan @ogfix.test) tidak disentuh.
-- =============================================================================

delete from storage.objects
where bucket_id = 'task-proofs'
  and public.storage_path_uuid(name) in (
    select t.id from public.tasks t
    join public.staff s on s.id = t.assignee_id
    where s.email like '%@ogfix.test');

delete from public.tasks
where assignee_id in (select id from public.staff where email like '%@ogfix.test');

delete from public.task_templates
where created_by in (select id from public.staff where email like '%@ogfix.test')
  and not exists (
    select 1 from public.staff s
    where s.id = any (task_templates.assignee_ids) and s.email not like '%@ogfix.test');

delete from auth.users where email like '%@ogfix.test';
delete from public.staff where email like '%@ogfix.test';
