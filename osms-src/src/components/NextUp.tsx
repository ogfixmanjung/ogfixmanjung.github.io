'use client';

import { AlertTriangle, ArrowRight, CalendarDays, CheckCircle2, Clock, ListChecks, RotateCcw, Truck, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { useApp } from '@/lib/app';
import { addDays, fmtDate, fmtTime, isOpen, PRIORITY_ORDER } from '@/lib/format';
import type { Followup, PayrollRun, Roster, SupplierReport, Task } from '@/lib/types';
import { Card, cx } from './ui';

type Tone = 'red' | 'amber' | 'brand';

interface Action {
  key: string;
  tone: Tone;
  icon: ReactNode;
  title: string;
  why: string;
  href: string;
  deadline?: Date;
}

interface Props {
  today: string;
  weekStart: string;
  todayTasks: Task[];
  overdue: Task[];
  followups: Followup[];
  rosterNext?: Roster;
  rRoster: boolean;
  report?: SupplierReport;
  run?: PayrollRun;
  hasIdle: boolean;
}

/** Kad "Buat ni dulu": satu perkara paling penting sekarang + 2 seterusnya */
export function NextUp(p: Props) {
  const { t, timeFormat } = useApp();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  const taskAction = (x: Task, tone: Tone, why: string): Action => ({
    key: x.id,
    tone,
    icon: <Clock className="size-5" />,
    title: x.title,
    why,
    href: `/tasks/view/?id=${x.id}`,
    deadline: x.due_at ? new Date(x.due_at) : undefined,
  });

  const list: Action[] = [];
  const seen = new Set<string>();
  const add = (a: Action) => {
    if (seen.has(a.key)) return;
    seen.add(a.key);
    list.push(a);
  };

  const open = [...p.overdue, ...p.todayTasks].filter((x) => isOpen(x) && !x.excused);

  // 1. Dipulangkan untuk dibetulkan
  for (const x of open.filter((x) => x.status === 'needs_revision')) add({ ...taskAction(x, 'red', t('next.revision')), icon: <RotateCcw className="size-5" /> });
  const fix = { tone: 'red' as const, icon: <RotateCcw className="size-5" /> };
  if (p.rRoster && p.rosterNext?.status === 'rejected')
    add({ ...fix, key: 'roster', title: t('next.rosterRejected'), why: p.rosterNext.review_note || t('next.fixAndResend'), href: `/roster/edit/?id=${p.rosterNext.id}` });
  if (p.report?.status === 'rejected') add({ ...fix, key: 'report', title: t('next.reportRejected'), why: p.report.review_note || t('next.fixAndResend'), href: '/suppliers/?tab=statements' });
  if (p.run?.status === 'rejected') add({ ...fix, key: 'run', title: t('next.payrollRejected'), why: p.run.review_note || t('next.fixAndResend'), href: `/payroll/run/?id=${p.run.id}` });

  // 2. Tertunggak dari hari sebelum
  for (const x of [...p.overdue].filter((x) => isOpen(x) && !x.excused).sort((a, b) => a.assigned_date.localeCompare(b.assigned_date)))
    add({ ...taskAction(x, 'red', t('next.overdue', { date: fmtDate(x.assigned_date) })), icon: <AlertTriangle className="size-5" /> });

  // Roster minggu depan belum dihantar (tarikh akhir Sabtu 6:00 petang)
  const rosterDeadline = new Date(`${addDays(p.weekStart, 5)}T18:00:00+08:00`);
  const rosterTodo = p.rRoster && (!p.rosterNext || p.rosterNext.status === 'draft');
  const rosterAction: Action = {
    key: 'roster',
    tone: rosterDeadline.getTime() - now < 24 * 3600e3 ? 'red' : 'amber',
    icon: <CalendarDays className="size-5" />,
    title: t('next.rosterTodo'),
    why: t('next.rosterWhy'),
    href: p.rosterNext ? `/roster/edit/?id=${p.rosterNext.id}` : `/roster/edit/?week=${addDays(p.weekStart, 7)}`,
    deadline: rosterDeadline,
  };
  if (rosterTodo && rosterDeadline.getTime() - now < 24 * 3600e3) add(rosterAction);

  // 3. Tugasan hari ini: yang ada masa tamat dahulu, kemudian ikut keutamaan
  const todayOpen = p.todayTasks
    .filter((x) => isOpen(x) && !x.excused)
    .sort(
      (a, b) =>
        (a.due_at ? new Date(a.due_at).getTime() : Infinity) - (b.due_at ? new Date(b.due_at).getTime() : Infinity) ||
        PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority],
    );
  for (const x of todayOpen) {
    const late = x.due_at && new Date(x.due_at).getTime() < now;
    const why = x.due_at ? t('next.dueAt', { time: fmtTime(x.due_at, timeFormat) }) : t('next.todayTask');
    add(taskAction(x, late ? 'red' : x.priority === 'urgent' || x.priority === 'high' ? 'amber' : 'brand', why));
  }

  // 4. Follow-up yang sampai tarikh
  for (const f of p.followups.filter((f) => f.follow_up_date <= p.today))
    add({
      key: `f-${f.id}`,
      tone: f.follow_up_date < p.today ? 'red' : 'amber',
      icon: <ListChecks className="size-5" />,
      title: f.item_text,
      why: t('next.followupWhy', { date: fmtDate(f.follow_up_date) }),
      href: '/followups/',
    });

  if (rosterTodo) add(rosterAction);
  if (p.run?.status === 'draft')
    add({ key: 'run', tone: 'brand', icon: <Wallet className="size-5" />, title: t('next.payrollDraft'), why: t('next.draftWhy'), href: `/payroll/run/?id=${p.run.id}` });
  if (p.report?.status === 'draft')
    add({ key: 'report', tone: 'brand', icon: <Truck className="size-5" />, title: t('next.reportDraft'), why: t('next.draftWhy'), href: '/suppliers/?tab=statements' });

  const [first, ...rest] = list;

  if (!first) {
    return (
      <Card className="flex items-center gap-4 bg-brand-50 ring-brand-200 dark:bg-brand-500/10 dark:ring-brand-500/30">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-brand-500 text-white">
          <CheckCircle2 className="size-6" />
        </span>
        <div>
          <p className="font-semibold text-brand-800 dark:text-brand-200">{t('next.allDone')}</p>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">{p.hasIdle ? t('next.allDoneIdle') : t('next.allDoneHint')}</p>
        </div>
      </Card>
    );
  }

  const toneCls: Record<Tone, string> = {
    red: 'bg-red-50 ring-red-200 dark:bg-red-500/10 dark:ring-red-500/30',
    amber: 'bg-amber-50 ring-amber-200 dark:bg-amber-500/10 dark:ring-amber-500/30',
    brand: 'bg-brand-50 ring-brand-200 dark:bg-brand-500/10 dark:ring-brand-500/30',
  };
  const iconCls: Record<Tone, string> = { red: 'bg-red-600 text-white', amber: 'bg-amber-500 text-white', brand: 'bg-brand-500 text-white' };

  return (
    <section aria-labelledby="next-up" className="space-y-2">
      <Card className={cx('space-y-3', toneCls[first.tone])}>
        <p id="next-up" className="text-xs font-semibold tracking-wide text-neutral-600 uppercase dark:text-neutral-300">
          👉 {t('next.title')}
        </p>
        <div className="flex items-start gap-3">
          <span className={cx('flex size-11 shrink-0 items-center justify-center rounded-full', iconCls[first.tone])}>{first.icon}</span>
          <div className="min-w-0 flex-1">
            <p className="text-lg leading-snug font-semibold text-neutral-900 dark:text-white">{first.title}</p>
            <p className="text-sm text-neutral-600 dark:text-neutral-400">{first.why}</p>
            {first.deadline && <Countdown deadline={first.deadline} now={now} />}
          </div>
        </div>
        <Link
          href={first.href}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-500 px-4 py-3 text-base font-semibold text-white shadow-sm transition hover:bg-brand-600 sm:w-auto sm:justify-self-start"
        >
          {t('next.open')} <ArrowRight className="size-5" />
        </Link>
      </Card>
      {rest.length > 0 && (
        <div className="px-1">
          <p className="mb-1 text-xs font-medium text-neutral-500">{t('next.then')}</p>
          <ul className="space-y-1">
            {rest.slice(0, 2).map((a) => (
              <li key={a.key}>
                <Link href={a.href} className="flex items-center gap-2 rounded-lg py-1 text-sm hover:underline">
                  <span className={cx('size-2 shrink-0 rounded-full', a.tone === 'red' ? 'bg-red-500' : a.tone === 'amber' ? 'bg-amber-500' : 'bg-brand-500')} />
                  <span className="min-w-0 flex-1 truncate">{a.title}</span>
                  {a.deadline && <span className="shrink-0 text-xs text-neutral-500 tabular-nums">{leftText(a.deadline, now, t)}</span>}
                </Link>
              </li>
            ))}
          </ul>
          {rest.length > 2 && <p className="mt-1 text-xs text-neutral-500">{t('next.more', { n: rest.length - 2 })}</p>}
        </div>
      )}
    </section>
  );
}

type T = ReturnType<typeof useApp>['t'];

function duration(ms: number, t: T): string {
  const mins = Math.max(1, Math.round(Math.abs(ms) / 60000));
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  if (d) return [t('next.days', { n: d }), h ? t('next.hours', { n: h }) : ''].filter(Boolean).join(' ');
  if (h) return [t('next.hours', { n: h }), m ? t('next.mins', { n: m }) : ''].filter(Boolean).join(' ');
  return t('next.mins', { n: m });
}

function leftText(deadline: Date, now: number, t: T) {
  const ms = deadline.getTime() - now;
  return ms < 0 ? t('next.late', { time: duration(ms, t) }) : t('next.left', { time: duration(ms, t) });
}

function Countdown({ deadline, now }: { deadline: Date; now: number }) {
  const { t } = useApp();
  const ms = deadline.getTime() - now;
  const tone = ms < 0 ? 'bg-red-600 text-white' : ms < 3 * 3600e3 ? 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300' : 'bg-white text-neutral-700 dark:bg-neutral-900 dark:text-neutral-300';
  return (
    <span className={cx('mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-semibold tabular-nums', tone)}>
      <Clock className="size-4" /> {leftText(deadline, now, t)}
    </span>
  );
}
