'use client';

import { ArrowLeft, Camera, Mail, Pencil, Phone, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { OffDaysCard } from '@/components/OffDaysCard';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useRef, useState } from 'react';
import { StaffForm } from '@/components/StaffForm';
import { TaskRow, avatarUrl } from '@/components/task-bits';
import { Avatar, Badge, Button, Card, Empty, LinkButton, Loading, PageHeader, Progress, SectionTitle, StatTile } from '@/components/ui';
import { useApp } from '@/lib/app';
import { addDays, fmtDate, isLate, isOpen, klToday, pct } from '@/lib/format';
import { must, useAsync } from '@/lib/hooks';
import { compressImage } from '@/lib/image';
import { sb } from '@/lib/supabase';
import type { Staff, Task } from '@/lib/types';

export default function StaffViewPage() {
  return (
    <Suspense fallback={<Loading />}>
      <StaffView />
    </Suspense>
  );
}

function StaffView() {
  const { t, refs, refName, isOwner, me, toast, toastError, reloadRefs, reloadMe } = useApp();
  const id = useSearchParams().get('id') || '';
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const from = addDays(klToday(), -29);

  const { data, loading, reload } = useAsync(async () => {
    const c = sb();
    const [s, tasks] = await Promise.all([
      c.from('staff').select('*').eq('id', id).maybeSingle(),
      c.from('tasks').select('*').eq('assignee_id', id).gte('assigned_date', from).order('assigned_date', { ascending: false }).limit(500),
    ]);
    return { staff: must(s) as Staff | null, tasks: (must(tasks) as Task[]) || [] };
  }, [id, from]);

  if (loading && !data) return <Loading />;
  const s = data?.staff;
  if (!s) return <Card><Empty title={t('error.notFound')} /></Card>;

  if (editing) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title={t('staff.edit')} subtitle={s.full_name} />
        <StaffForm
          staff={s}
          onSaved={() => {
            toast(t('common.saved'));
            setEditing(false);
            reload();
            if (s.id === me?.id) reloadMe();
          }}
          onCancel={() => setEditing(false)}
        />
      </div>
    );
  }

  const tasks = data!.tasks;
  const counted = tasks.filter((x) => !x.excused);
  const completed = tasks.filter((x) => x.status === 'completed');
  const rate = pct(counted.filter((x) => x.status === 'completed').length, counted.length);
  const points = completed.reduce((sum, x) => sum + (x.points_awarded || 0), 0);
  const late = tasks.filter((x) => isLate(x) || x.submitted_late).length;
  const open = tasks.filter(isOpen).length;
  const canAssign = s.id !== me?.id || isOwner;

  async function uploadPhoto(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const small = await compressImage(file, 512, 0.85);
      const path = `${s!.id}/${Date.now()}.jpg`;
      must(await sb().storage.from('avatars').upload(path, small, { contentType: small.type, upsert: true }));
      must(await sb().from('staff').update({ avatar_path: path }).eq('id', s!.id).select('id'));
      if (s!.avatar_path) await sb().storage.from('avatars').remove([s!.avatar_path]);
      await Promise.all([reload(), reloadRefs()]);
      if (s!.id === me?.id) reloadMe();
    } catch (e) {
      toastError(e);
    } finally {
      setUploading(false);
    }
  }

  async function remove() {
    if (!confirm(t('staff.deleteConfirm'))) return;
    try {
      must(await sb().from('staff').delete().eq('id', s!.id).select('id'));
      await reloadRefs();
      toast(t('common.deleted'));
      router.replace('/staff/');
    } catch (e) {
      toastError(e);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Link href="/staff/" className="inline-flex items-center gap-1 text-sm text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200">
        <ArrowLeft className="size-4" /> {t('common.back')}
      </Link>

      <Card className="flex flex-col gap-5 sm:flex-row sm:items-center">
        <div className="relative self-start">
          <Avatar name={s.full_name} url={avatarUrl(s.avatar_path)} size={88} />
          {(isOwner || s.id === me?.id) && (
            <>
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => uploadPhoto(e.target.files)} />
              <button
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
                className="absolute -right-1 -bottom-1 rounded-full bg-brand-700 p-2 text-white shadow ring-2 ring-white dark:ring-neutral-900"
                aria-label={t('staff.changePhoto')}
                title={t('staff.changePhoto')}
              >
                <Camera className="size-4" />
              </button>
            </>
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{s.full_name}</h1>
            <p className="text-sm text-neutral-500">
              {s.employee_code} · {refName(refs.positions.find((p) => p.id === s.position_id))}
              {s.display_name ? ` · “${s.display_name}”` : ''}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Badge tone={s.role === 'owner' ? 'brand' : s.role === 'supervisor' ? 'purple' : 'neutral'}>{t(`role.${s.role}`)}</Badge>
            <Badge tone={s.employment_status === 'active' ? 'green' : s.employment_status === 'on_leave' ? 'amber' : 'red'}>{t(`empStatus.${s.employment_status}`)}</Badge>
            <Badge>{t(`empType.${s.employment_type}`)}</Badge>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-neutral-600 dark:text-neutral-400">
            <span className="inline-flex items-center gap-1">
              <Mail className="size-4" /> {s.email}
            </span>
            {s.phone && (
              <a href={`tel:${s.phone}`} className="inline-flex items-center gap-1 hover:underline">
                <Phone className="size-4" /> {s.phone}
              </a>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2 sm:flex-col">
          {canAssign && s.employment_status === 'active' && (
            <LinkButton href={`/tasks/new/?staff=${s.id}`} icon={<Plus className="size-4" />}>
              {t('tasks.new')}
            </LinkButton>
          )}
          {isOwner && (
            <Button variant="secondary" onClick={() => setEditing(true)} icon={<Pencil className="size-4" />}>
              {t('common.edit')}
            </Button>
          )}
        </div>
      </Card>

      {!s.user_id && (
        <div className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
          <p className="font-semibold">
            {t('staff.account')}: {t('staff.accountPending')}
          </p>
          <p>{t('staff.accountPendingHint', { email: s.email })}</p>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <SectionTitle>{t('staff.profile')}</SectionTitle>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <Row label={t('staff.startDate')}>{fmtDate(s.start_date)}</Row>
            <Row label={t('staff.branch')}>{refs.branches.find((b) => b.id === s.branch_id)?.name || '—'}</Row>
            <Row label={t('staff.skillLevel')}>{s.skill_level === null ? '—' : t(`staff.skill.${s.skill_level}` as 'staff.skill.0')}</Row>
            <Row label={t('staff.account')}>{s.user_id ? t('staff.accountLinked') : t('staff.accountPending')}</Row>
          </dl>
          {!!s.responsibilities?.length && (
            <div className="mt-4">
              <p className="text-xs text-neutral-500">{t('staff.responsibilities')}</p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {s.responsibilities.map((r) => (
                  <Badge key={r} tone="brand">
                    {t(`resp.${r}`)}
                  </Badge>
                ))}
              </div>
            </div>
          )}
          {s.work_schedule && (
            <div className="mt-4">
              <p className="text-xs text-neutral-500">{t('staff.schedule')}</p>
              <p className="text-sm">{s.work_schedule}</p>
            </div>
          )}
          {s.job_scope && (
            <div className="mt-4">
              <p className="text-xs text-neutral-500">{t('staff.jobScope')}</p>
              <p className="text-sm whitespace-pre-wrap">{s.job_scope}</p>
            </div>
          )}
        </Card>

        <Card>
          <SectionTitle>{t('staff.taskSummary30')}</SectionTitle>
          <div className="grid grid-cols-2 gap-2">
            <StatTile label={t('dash.tasksToday')} value={tasks.length} />
            <StatTile label={t('dash.completed')} value={completed.length} tone="brand" />
            <StatTile label={t('dash.late')} value={late} tone={late ? 'red' : undefined} />
            <StatTile label={t('task.pointsAwarded')} value={points} />
          </div>
          <div className="mt-4 flex items-center justify-between text-sm">
            <span className="text-neutral-500">{t('staff.completionRate')}</span>
            <span className="font-semibold tabular-nums">{rate === null ? t('common.notEvaluated') : `${rate}%`}</span>
          </div>
          <Progress value={rate} className="mt-2" />
          <p className="mt-4 text-xs text-neutral-400">{t('staff.phase2')}</p>
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <OffDaysCard staffId={s.id} />
        <Card className="flex flex-col justify-between gap-3">
          <SectionTitle>{t('nav.kpi')}</SectionTitle>
          <p className="text-sm text-neutral-500">{t('kpi.profileHint')}</p>
          <LinkButton href={`/kpi/?staff=${s.id}`} variant="secondary">
            {t('kpi.open')}
          </LinkButton>
        </Card>
      </div>

      <section>
        <SectionTitle
          action={
            <Link href={`/tasks/?staff=${s.id}&from=${from}&to=${klToday()}`} className="text-sm font-medium text-brand-700 dark:text-brand-300">
              {t('common.viewAll')}
            </Link>
          }
        >
          {t('staff.taskRecord')} {open > 0 && <span className="ml-1 text-sm font-normal text-neutral-500">· {open} {t('tasks.open').toLowerCase()}</span>}
        </SectionTitle>
        {!tasks.length ? (
          <Card>
            <Empty title={t('tasks.empty')} />
          </Card>
        ) : (
          <div className="space-y-2">
            {tasks.slice(0, 15).map((x) => (
              <TaskRow key={x.id} task={x} />
            ))}
          </div>
        )}
      </section>

      {isOwner && s.id !== me?.id && (
        <div className="pt-4 text-right">
          <Button variant="ghost" onClick={remove} icon={<Trash2 className="size-4 text-red-500" />}>
            {t('common.delete')}
          </Button>
        </div>
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-neutral-500">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}
