'use client';

import { AlertTriangle, CalendarClock, Camera, ChevronRight, Repeat } from 'lucide-react';
import Link from 'next/link';
import { useApp } from '@/lib/app';
import { displayStatus, fmtDate, fmtTime, klToday, isoToKl } from '@/lib/format';
import type { DisplayStatus, Priority, Task } from '@/lib/types';
import { checklistStats } from './ops-bits';
import { Avatar, Badge, cx, type Tone } from './ui';

const statusTone: Record<DisplayStatus, Tone> = {
  not_started: 'neutral',
  in_progress: 'blue',
  pending_review: 'purple',
  completed: 'green',
  needs_revision: 'amber',
  on_hold: 'neutral',
  late: 'red',
};

const priorityTone: Record<Priority, Tone> = { low: 'neutral', medium: 'blue', high: 'amber', urgent: 'red' };

export function StatusBadge({ task }: { task: Pick<Task, 'status' | 'due_at'> }) {
  const { t } = useApp();
  const s = displayStatus(task);
  return (
    <Badge tone={statusTone[s]}>
      {s === 'late' && <AlertTriangle className="size-3" aria-hidden />}
      {t(`status.${s}`)}
    </Badge>
  );
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  const { t } = useApp();
  return <Badge tone={priorityTone[priority]}>{t(`priority.${priority}`)}</Badge>;
}

export function DueLabel({ dueAt }: { dueAt: string | null }) {
  const { t, timeFormat, lang } = useApp();
  if (!dueAt) return <span>{t('tasks.noDue')}</span>;
  const { date } = isoToKl(dueAt);
  const today = klToday();
  return (
    <span className="inline-flex items-center gap-1">
      <CalendarClock className="size-3.5" aria-hidden />
      {date === today ? t('tasks.dueToday') : fmtDate(dueAt)} {fmtTime(dueAt, timeFormat, lang)}
    </span>
  );
}

export function TaskRow({ task, showAssignee }: { task: Task; showAssignee?: boolean }) {
  const { t, staffName, refs } = useApp();
  // N/A tidak dikira; tajuk bahagian diabaikan
  const stats = checklistStats(task.checklist);
  const done = stats.done;
  const total = stats.total - stats.na;
  const dir = refs.directory.find((d) => d.id === task.assignee_id);
  return (
    <Link
      href={`/tasks/view/?id=${task.id}`}
      className={cx(
        'group flex items-center gap-3 rounded-2xl bg-white p-3.5 ring-1 ring-black/[0.04] transition hover:ring-brand-300 sm:p-4 dark:bg-neutral-900 dark:ring-white/[0.06] dark:hover:ring-brand-700',
        task.excused && 'opacity-60',
      )}
    >
      <span
        className={cx(
          'h-10 w-1 shrink-0 rounded-full',
          task.priority === 'urgent' ? 'bg-red-500' : task.priority === 'high' ? 'bg-amber-500' : task.priority === 'medium' ? 'bg-blue-500' : 'bg-neutral-300 dark:bg-neutral-600',
        )}
        aria-hidden
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="truncate font-medium text-neutral-900 dark:text-white">{task.title}</span>
          {task.template_id && <Repeat className="size-3.5 text-neutral-400" aria-label={t('tasks.recurringBadge')} />}
          {task.requires_proof && <Camera className="size-3.5 text-neutral-400" aria-label={t('tasks.proofRequired')} />}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500 dark:text-neutral-400">
          <StatusBadge task={task} />
          <PriorityBadge priority={task.priority} />
          <DueLabel dueAt={task.due_at} />
          {total > 0 && <span>{t('task.checklistProgress', { done, total })}</span>}
          {task.excused && <Badge>{t('tasks.excused')}</Badge>}
        </div>
        {showAssignee && (
          <div className="mt-1.5 flex items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-300">
            <Avatar name={staffName(task.assignee_id)} size={18} url={avatarUrl(dir?.avatar_path)} />
            {staffName(task.assignee_id)}
          </div>
        )}
      </div>
      <ChevronRight className="size-4 shrink-0 text-neutral-300 transition group-hover:translate-x-0.5" aria-hidden />
    </Link>
  );
}

export function avatarUrl(path: string | null | undefined): string | null {
  if (!path || typeof window === 'undefined') return null;
  const base = window.OSMS_CONFIG?.supabaseUrl;
  return base ? `${base}/storage/v1/object/public/avatars/${path}` : null;
}
