'use client';

import { ArrowLeft, Camera, Check, FileText, Pause, Pencil, Play, Send, ShieldOff, Star, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { PriorityBadge, StatusBadge, avatarUrl } from '@/components/task-bits';
import { Avatar, Badge, Button, Card, Empty, Field, Loading, Modal, Progress, SectionTitle, Textarea, cx } from '@/components/ui';
import { useApp } from '@/lib/app';
import { fmtDate, fmtDateTime, fmtDuration, isLate, liveTimeSpent } from '@/lib/format';
import { must, useAsync } from '@/lib/hooks';
import { ACCEPTED_PROOF, MAX_FILE, compressImage } from '@/lib/image';
import { sb } from '@/lib/supabase';
import type { Task, TaskEvent, TaskProof } from '@/lib/types';

export default function TaskViewPage() {
  return (
    <Suspense fallback={<Loading />}>
      <TaskView />
    </Suspense>
  );
}

interface ProofWithUrl extends TaskProof {
  url: string | null;
}

function TaskView() {
  const app = useApp();
  const { t, me, staffName, refs, refName, timeFormat, lang, toast, toastError, isOwner, settings } = app;
  const router = useRouter();
  const id = useSearchParams().get('id') || '';
  const [busy, setBusy] = useState<string | null>(null);
  const [doneIds, setDoneIds] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [dirty, setDirty] = useState(false);
  const [holdOpen, setHoldOpen] = useState(false);
  const [holdReason, setHoldReason] = useState('');
  const [reviewOpen, setReviewOpen] = useState<null | 'approve' | 'revise'>(null);
  const [quality, setQuality] = useState(5);
  const [reviewNote, setReviewNote] = useState('');
  const [excuseOpen, setExcuseOpen] = useState(false);
  const [excuseReason, setExcuseReason] = useState('');
  const [, tick] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);

  const { data, loading, reload, setData } = useAsync(async () => {
    const c = sb();
    const [task, proofs, events] = await Promise.all([
      c.from('tasks').select('*').eq('id', id).maybeSingle(),
      c.from('task_proofs').select('*').eq('task_id', id).order('created_at'),
      c.from('task_events').select('*').eq('task_id', id).order('created_at', { ascending: false }),
    ]);
    const tk = must(task) as Task | null;
    const pr = (must(proofs) as TaskProof[]) || [];
    const withUrls: ProofWithUrl[] = await Promise.all(
      pr.map(async (p) => {
        const { data: s } = await c.storage.from('task-proofs').createSignedUrl(p.storage_path, 3600);
        return { ...p, url: s?.signedUrl || null };
      }),
    );
    return { task: tk, proofs: withUrls, events: (must(events) as TaskEvent[]) || [] };
  }, [id]);

  const task = data?.task;

  useEffect(() => {
    if (!task) return;
    setDoneIds(task.checklist.filter((c) => c.done).map((c) => c.id));
    setNote(task.staff_note || '');
    setDirty(false);
  }, [task]);

  // Kemas kini pemasa setiap 30 saat semasa tugasan berjalan
  useEffect(() => {
    if (task?.status !== 'in_progress') return;
    const h = setInterval(() => tick((x) => x + 1), 30000);
    return () => clearInterval(h);
  }, [task?.status]);

  if (loading && !data) return <Loading />;
  if (!task) {
    return (
      <Card>
        <Empty title={t('error.notFound')} action={<Link href="/tasks/" className="text-sm text-brand-700">{t('common.back')}</Link>} />
      </Card>
    );
  }

  const mine = task.assignee_id === me?.id;
  const canWork = mine && ['not_started', 'in_progress', 'needs_revision', 'on_hold'].includes(task.status);
  const canCheck = mine && ['in_progress', 'needs_revision'].includes(task.status);
  const directory = refs.directory.find((d) => d.id === task.assignee_id);
  const isSupervisorOf = directory?.supervisor_id === me?.id;
  const canReview = task.status === 'pending_review' && !mine && (isOwner || (me?.role === 'supervisor' && isSupervisorOf && settings.tasks.supervisor_can_approve));
  const canManage = !mine ? isOwner || (me?.role === 'supervisor' && isSupervisorOf) : isOwner;
  const canExcuse = !mine && (isOwner || (me?.role === 'supervisor' && isSupervisorOf && settings.tasks.supervisor_can_approve));
  const totalItems = task.checklist.length;
  const doneCount = doneIds.length;
  const category = refs.categories.find((c) => c.id === task.category_id);

  async function rpc(name: string, args: Record<string, unknown>, okMsg: string) {
    setBusy(name);
    try {
      const res = must(await sb().rpc(name, args)) as Task;
      setData((d) => (d ? { ...d, task: res } : d));
      toast(okMsg);
      reload();
      app.refreshUnread();
      return true;
    } catch (e) {
      toastError(e);
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function saveProgress(silent = false) {
    if (!dirty) return true;
    setBusy('save');
    try {
      const res = must(await sb().rpc('task_save_progress', { p_task: task!.id, p_done_ids: doneIds, p_staff_note: note })) as Task;
      setData((d) => (d ? { ...d, task: res } : d));
      setDirty(false);
      if (!silent) toast(t('common.saved'));
      return true;
    } catch (e) {
      toastError(e);
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function submit() {
    if (!(await saveProgress(true))) return;
    await rpc('task_submit', { p_task: task!.id, p_staff_note: note }, t('task.submitted'));
  }

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy('upload');
    try {
      for (const raw of Array.from(files)) {
        if (!ACCEPTED_PROOF.split(',').includes(raw.type)) throw new Error('invalid_mime_type');
        const file = await compressImage(raw);
        if (file.size > MAX_FILE) throw new Error('Payload too large');
        const ext = (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
        const path = `${task!.id}/${crypto.randomUUID()}.${ext}`;
        must(await sb().storage.from('task-proofs').upload(path, file, { contentType: file.type, upsert: false }));
        const ins = await sb().from('task_proofs').insert({ task_id: task!.id, storage_path: path, file_name: raw.name.slice(0, 120), mime_type: file.type, uploaded_by: me!.id });
        if (ins.error) {
          await sb().storage.from('task-proofs').remove([path]);
          throw ins.error;
        }
      }
      toast(t('common.saved'));
      reload();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function removeProof(p: ProofWithUrl) {
    if (!confirm(t('common.confirmDelete'))) return;
    try {
      must(await sb().from('task_proofs').delete().eq('id', p.id).select('id'));
      await sb().storage.from('task-proofs').remove([p.storage_path]);
      reload();
    } catch (e) {
      toastError(e);
    }
  }

  async function deleteTask() {
    if (!confirm(t('task.deleteConfirm'))) return;
    try {
      const paths = (data?.proofs || []).map((p) => p.storage_path);
      if (paths.length) await sb().storage.from('task-proofs').remove(paths);
      must(await sb().from('tasks').delete().eq('id', task!.id).select('id'));
      toast(t('common.deleted'));
      router.replace('/tasks/');
    } catch (e) {
      toastError(e);
    }
  }

  const spent = liveTimeSpent(task);
  const late = isLate(task);

  return (
    <div className="mx-auto max-w-3xl space-y-4 pb-6">
      <Link href="/tasks/" className="inline-flex items-center gap-1 text-sm text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200">
        <ArrowLeft className="size-4" /> {t('common.back')}
      </Link>

      <Card className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap gap-1.5">
              <StatusBadge task={task} />
              <PriorityBadge priority={task.priority} />
              <Badge>{t(`type.${task.task_type}`)}</Badge>
              {category && <Badge tone="brand">{refName(category)}</Badge>}
              {task.excused && <Badge tone="amber">{t('tasks.excused')}</Badge>}
            </div>
            <h1 className="text-2xl font-semibold tracking-tight">{task.title}</h1>
          </div>
          {canManage && (
            <div className="flex gap-1">
              {task.status !== 'completed' && (
                <Link href={`/tasks/new/?id=${task.id}`} className="rounded-xl p-2 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800" aria-label={t('common.edit')} title={t('common.edit')}>
                  <Pencil className="size-4" />
                </Link>
              )}
              {isOwner && (
                <button onClick={deleteTask} className="rounded-xl p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10" aria-label={t('common.delete')} title={t('common.delete')}>
                  <Trash2 className="size-4" />
                </button>
              )}
            </div>
          )}
        </div>

        {task.description && <p className="text-[15px] whitespace-pre-wrap text-neutral-700 dark:text-neutral-300">{task.description}</p>}

        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
          <Info label={t('tasks.assignee')}>
            <span className="flex items-center gap-1.5">
              <Avatar name={staffName(task.assignee_id)} url={avatarUrl(directory?.avatar_path)} size={20} />
              {staffName(task.assignee_id)}
            </span>
          </Info>
          <Info label={t('task.assignedBy')}>{staffName(task.assigned_by)}</Info>
          <Info label={t('tasks.assignedDate')}>{fmtDate(task.assigned_date)}</Info>
          <Info label={t('tasks.due')}>
            <span className={cx(late && 'font-semibold text-red-600')}>{task.due_at ? fmtDateTime(task.due_at, timeFormat, lang) : t('tasks.noDue')}</span>
          </Info>
          <Info label={t('taskForm.points')}>
            {task.points} · {t(`difficulty.${task.difficulty}` as 'difficulty.1')}
          </Info>
          <Info label={t('taskForm.estimate')}>{task.estimated_minutes ? `${task.estimated_minutes} ${t('common.minutes')}` : '—'}</Info>
          {task.started_at && <Info label={t('task.startedAt')}>{fmtDateTime(task.started_at, timeFormat, lang)}</Info>}
          {task.started_at && <Info label={t('task.timeSpent')}>{fmtDuration(spent, lang)}</Info>}
          {task.submitted_at && (
            <Info label={t('task.submittedAt')}>
              {fmtDateTime(task.submitted_at, timeFormat, lang)}
              {task.submitted_late && <span className="block text-xs text-red-600">{t('task.submittedLate')}</span>}
            </Info>
          )}
          {task.completed_at && <Info label={t('task.completedAt')}>{fmtDateTime(task.completed_at, timeFormat, lang)}</Info>}
          {task.reviewed_by && <Info label={t('task.reviewedBy')}>{staffName(task.reviewed_by)}</Info>}
          {task.status === 'completed' && (
            <Info label={t('task.pointsAwarded')}>
              <span className="flex items-center gap-1 font-semibold text-brand-700 dark:text-brand-300">
                {task.points_awarded}
                <span className="flex">
                  {Array.from({ length: 5 }, (_, i) => (
                    <Star key={i} className={cx('size-3.5', i < (task.quality_rating || 0) ? 'fill-amber-400 text-amber-400' : 'text-neutral-300')} />
                  ))}
                </span>
              </span>
            </Info>
          )}
          {task.revision_count > 0 && <Info label={t('task.revisions')}>{task.revision_count}</Info>}
        </dl>

        {task.status === 'needs_revision' && task.admin_note && <Notice tone="amber" title={t('status.needs_revision')} body={task.admin_note} />}
        {task.status === 'on_hold' && task.hold_reason && <Notice tone="neutral" title={t('task.holdReasonLabel')} body={task.hold_reason} />}
        {task.excused && task.excuse_reason && <Notice tone="neutral" title={t('task.excuseReason')} body={task.excuse_reason} />}
        {task.status !== 'needs_revision' && task.admin_note && <Notice tone="brand" title={t('task.adminNote')} body={task.admin_note} />}
        {mine && task.status === 'pending_review' && <Notice tone="purple" title={t('status.pending_review')} body={t('task.waitingReview')} />}
        {mine && task.status === 'completed' && <Notice tone="green" title={t('status.completed')} body={t('task.doneMessage')} />}
      </Card>

      {/* Tindakan utama pekerja */}
      {mine && (task.status === 'not_started' || task.status === 'on_hold' || task.status === 'needs_revision') && (
        <Button size="lg" className="w-full" onClick={() => rpc('task_start', { p_task: task.id }, t('task.started'))} loading={busy === 'task_start'} icon={<Play className="size-5" />}>
          {task.status === 'not_started' ? t('task.start') : t('task.resume')}
        </Button>
      )}

      {totalItems > 0 && (
        <Card>
          <SectionTitle action={<span className="text-sm text-neutral-500 tabular-nums">{t('task.checklistProgress', { done: doneCount, total: totalItems })}</span>}>
            {t('tasks.checklist')}
          </SectionTitle>
          <Progress value={(doneCount / totalItems) * 100} className="mb-3" />
          <ul className="space-y-1">
            {task.checklist.map((item) => {
              const on = doneIds.includes(item.id);
              return (
                <li key={item.id}>
                  <label className={cx('flex items-start gap-3 rounded-xl px-2 py-2.5', canCheck ? 'cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-800' : 'cursor-default')}>
                    <input
                      type="checkbox"
                      className="peer sr-only"
                      checked={on}
                      disabled={!canCheck}
                      onChange={() => {
                        setDoneIds((x) => (on ? x.filter((y) => y !== item.id) : [...x, item.id]));
                        setDirty(true);
                      }}
                    />
                    <span
                      className={cx(
                        'mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-lg ring-1 transition peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500',
                        on ? 'bg-brand-600 text-white ring-brand-600' : 'ring-neutral-300 dark:ring-neutral-600',
                      )}
                      aria-hidden
                    >
                      {on && <Check className="size-4" />}
                    </span>
                    <span className={cx('text-[15px]', on && 'text-neutral-400 line-through')}>{item.text}</span>
                  </label>
                </li>
              );
            })}
          </ul>
          {!canCheck && mine && task.status === 'not_started' && <p className="mt-2 text-xs text-neutral-500">{t('task.steps')}</p>}
        </Card>
      )}

      <Card>
        <SectionTitle
          action={
            (canWork || canManage) &&
            task.status !== 'completed' &&
            task.status !== 'pending_review' && (
              <>
                <input ref={fileRef} type="file" accept={ACCEPTED_PROOF} multiple className="hidden" onChange={(e) => upload(e.target.files)} />
                <Button variant="secondary" size="sm" onClick={() => fileRef.current?.click()} loading={busy === 'upload'} icon={<Camera className="size-4" />}>
                  {busy === 'upload' ? t('task.uploading') : t('task.uploadProof')}
                </Button>
              </>
            )
          }
        >
          {t('tasks.proof')}
          {task.requires_proof && <Badge tone="amber" className="ml-2 align-middle">{t('tasks.proofRequired')}</Badge>}
        </SectionTitle>
        {!data?.proofs.length ? (
          <p className="text-sm text-neutral-500">{t('task.noProof')}</p>
        ) : (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {data.proofs.map((p) => (
              <div key={p.id} className="group relative aspect-square overflow-hidden rounded-xl bg-neutral-100 dark:bg-neutral-800">
                <a href={p.url || '#'} target="_blank" rel="noreferrer" className="block size-full">
                  {p.mime_type?.startsWith('image/') && p.url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.url} alt={p.file_name || ''} className="size-full object-cover" loading="lazy" />
                  ) : (
                    <span className="flex size-full flex-col items-center justify-center gap-1 p-2 text-center text-xs text-neutral-500">
                      <FileText className="size-6" />
                      <span className="line-clamp-2 break-all">{p.file_name}</span>
                    </span>
                  )}
                </a>
                {((p.uploaded_by === me?.id && canWork) || isOwner) && task.status !== 'pending_review' && task.status !== 'completed' && (
                  <button onClick={() => removeProof(p)} className="absolute top-1 right-1 rounded-full bg-black/60 p-1 text-white" aria-label={t('common.delete')}>
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {(mine || task.staff_note) && (
        <Card>
          <Field label={t('task.staffNote')} htmlFor="note">
            {canWork ? (
              <Textarea
                id="note"
                value={note}
                placeholder={t('task.staffNotePlaceholder')}
                onChange={(e) => {
                  setNote(e.target.value);
                  setDirty(true);
                }}
                className="min-h-20"
              />
            ) : (
              <p className="text-sm whitespace-pre-wrap text-neutral-700 dark:text-neutral-300">{task.staff_note || '—'}</p>
            )}
          </Field>
        </Card>
      )}

      {mine && canCheck && (
        <div className="sticky bottom-20 z-10 flex flex-wrap gap-2 rounded-2xl bg-white/80 p-2 shadow-lg ring-1 ring-black/5 backdrop-blur-xl lg:bottom-4 dark:bg-neutral-900/80 dark:ring-white/10">
          <Button variant="ghost" onClick={() => setHoldOpen(true)} icon={<Pause className="size-4" />}>
            {t('task.hold')}
          </Button>
          <Button variant="secondary" onClick={() => saveProgress()} disabled={!dirty} loading={busy === 'save'}>
            {t('task.saveProgress')}
          </Button>
          <Button className="flex-1" onClick={submit} loading={busy === 'task_submit'} icon={<Send className="size-4" />}>
            {t('task.submit')}
          </Button>
        </div>
      )}

      {canReview && (
        <div className="sticky bottom-20 z-10 flex gap-2 rounded-2xl bg-white/80 p-2 shadow-lg ring-1 ring-black/5 backdrop-blur-xl lg:bottom-4 dark:bg-neutral-900/80 dark:ring-white/10">
          <Button variant="secondary" className="flex-1" onClick={() => setReviewOpen('revise')} icon={<Pencil className="size-4" />}>
            {t('task.requestRevision')}
          </Button>
          <Button variant="success" className="flex-1" onClick={() => setReviewOpen('approve')} icon={<Check className="size-4" />}>
            {t('task.approve')}
          </Button>
        </div>
      )}

      {canExcuse && task.status !== 'completed' && (
        <button
          onClick={() => (task.excused ? rpc('task_set_excused', { p_task: task.id, p_excused: false, p_reason: null }, t('task.excusedSaved')) : setExcuseOpen(true))}
          className="flex items-center gap-2 text-sm text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
        >
          <ShieldOff className="size-4" />
          {task.excused ? t('task.unexcuse') : t('task.excuse')}
        </button>
      )}

      <Card>
        <SectionTitle>{t('task.history')}</SectionTitle>
        <ol className="relative space-y-3 border-l border-neutral-200 pl-4 dark:border-neutral-800">
          {(data?.events || []).map((ev) => (
            <li key={ev.id} className="text-sm">
              <span className="absolute -left-[5px] mt-1.5 size-2.5 rounded-full bg-brand-600" aria-hidden />
              <p>
                <span className="font-medium">{staffName(ev.actor_id)}</span> —{' '}
                {ev.action === 'status' && ev.to_status ? t(`status.${ev.to_status}`) : t(`task.event.${ev.action}` as 'task.event.created')}
              </p>
              {ev.note && <p className="text-neutral-600 dark:text-neutral-400">“{ev.note}”</p>}
              <p className="text-xs text-neutral-400">{fmtDateTime(ev.created_at, timeFormat, lang)}</p>
            </li>
          ))}
        </ol>
      </Card>

      <Modal
        open={holdOpen}
        onClose={() => setHoldOpen(false)}
        title={t('task.holdTitle')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setHoldOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              loading={busy === 'task_hold'}
              disabled={!holdReason.trim()}
              onClick={async () => {
                await saveProgress(true);
                if (await rpc('task_hold', { p_task: task.id, p_reason: holdReason }, t('task.held'))) {
                  setHoldOpen(false);
                  setHoldReason('');
                }
              }}
            >
              {t('task.hold')}
            </Button>
          </>
        }
      >
        <Field label={t('task.holdReason')} hint={t('task.holdHint')} htmlFor="hold">
          <Textarea id="hold" value={holdReason} onChange={(e) => setHoldReason(e.target.value)} autoFocus />
        </Field>
      </Modal>

      <Modal
        open={reviewOpen !== null}
        onClose={() => setReviewOpen(null)}
        title={reviewOpen === 'approve' ? t('task.approve') : t('task.requestRevision')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setReviewOpen(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant={reviewOpen === 'approve' ? 'success' : 'primary'}
              loading={busy === 'task_review'}
              disabled={reviewOpen === 'revise' && !reviewNote.trim()}
              onClick={async () => {
                const ok = await rpc(
                  'task_review',
                  { p_task: task.id, p_approve: reviewOpen === 'approve', p_quality: reviewOpen === 'approve' ? quality : null, p_admin_note: reviewNote },
                  reviewOpen === 'approve' ? t('task.approved') : t('task.revisionSent'),
                );
                if (ok) {
                  setReviewOpen(null);
                  setReviewNote('');
                }
              }}
            >
              {reviewOpen === 'approve' ? t('task.approve') : t('task.requestRevision')}
            </Button>
          </>
        }
      >
        {reviewOpen === 'approve' && (
          <Field label={t('task.quality')} hint={`${t('task.qualityHint')} → ${Math.round((task.points * quality) / 5)} ${t('common.points')}`}>
            <div className="flex gap-1" role="radiogroup" aria-label={t('task.quality')}>
              {[1, 2, 3, 4, 5].map((q) => (
                <button key={q} type="button" role="radio" aria-checked={quality === q} onClick={() => setQuality(q)} className="rounded-lg p-1" aria-label={String(q)}>
                  <Star className={cx('size-8 transition', q <= quality ? 'fill-amber-400 text-amber-400' : 'text-neutral-300')} />
                </button>
              ))}
            </div>
          </Field>
        )}
        <Field label={reviewOpen === 'approve' ? `${t('task.adminNote')} (${t('common.optional')})` : t('task.revisionReason')} htmlFor="rn" required={reviewOpen === 'revise'}>
          <Textarea id="rn" value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} />
        </Field>
      </Modal>

      <Modal
        open={excuseOpen}
        onClose={() => setExcuseOpen(false)}
        title={t('task.excuse')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setExcuseOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              disabled={!excuseReason.trim()}
              loading={busy === 'task_set_excused'}
              onClick={async () => {
                if (await rpc('task_set_excused', { p_task: task.id, p_excused: true, p_reason: excuseReason }, t('task.excusedSaved'))) {
                  setExcuseOpen(false);
                  setExcuseReason('');
                }
              }}
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-neutral-600 dark:text-neutral-400">{t('task.excuseHint')}</p>
        <Field label={t('task.excuseReason')} htmlFor="ex" required>
          <Textarea id="ex" value={excuseReason} onChange={(e) => setExcuseReason(e.target.value)} />
        </Field>
      </Modal>
    </div>
  );
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-neutral-500">{label}</dt>
      <dd className="mt-0.5 font-medium text-neutral-900 dark:text-neutral-100">{children}</dd>
    </div>
  );
}

function Notice({ tone, title, body }: { tone: 'amber' | 'neutral' | 'brand' | 'purple' | 'green'; title: string; body: string }) {
  const tones = {
    amber: 'bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200',
    neutral: 'bg-neutral-100 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200',
    brand: 'bg-brand-50 text-brand-900 dark:bg-brand-500/10 dark:text-brand-100',
    purple: 'bg-violet-50 text-violet-900 dark:bg-violet-500/10 dark:text-violet-200',
    green: 'bg-emerald-50 text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200',
  };
  return (
    <div className={cx('rounded-xl px-4 py-3 text-sm', tones[tone])}>
      <p className="font-semibold">{title}</p>
      <p className="mt-0.5 whitespace-pre-wrap">{body}</p>
    </div>
  );
}
