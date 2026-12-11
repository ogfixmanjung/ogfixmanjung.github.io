'use client';

import { AlertTriangle, ArrowRight, CalendarClock, CheckCircle2, Clock, Coffee, ListChecks } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useApp } from '@/lib/app';
import { addDays, endOfMonth, fmtDate, fmtRelative, isOpen, klToday, PRIORITY_ORDER, startOfMonth, startOfWeek } from '@/lib/format';
import { must, useAsync } from '@/lib/hooks';
import { sb } from '@/lib/supabase';
import type { Followup, IdleLog, IdleTask, PayrollRun, Roster, SupplierReport, SupplierReturn, Task } from '@/lib/types';
import { NextUp } from './NextUp';
import { ApprovalBadge, checklistStats, fmtMonth } from './ops-bits';
import { StatusBadge, TaskRow } from './task-bits';
import { Badge, Button, Card, Empty, Input, Loading, PageHeader, Progress, SectionTitle, StatTile } from './ui';

function useGreeting() {
  const { t } = useApp();
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuala_Lumpur', hour: '2-digit', hour12: false }).format(new Date()));
  return h < 12 ? t('dash.greetingMorning') : h < 19 ? t('dash.greetingAfternoon') : t('dash.greetingEvening');
}

export function StaffDashboard() {
  const { t, me, lang, hasResp, toast, toastError } = useApp();
  const greeting = useGreeting();
  const today = klToday();
  const weekStart = startOfWeek(today);
  const nextWeek = addDays(weekStart, 7);
  const monthStart = startOfMonth(today);
  const [idleNote, setIdleNote] = useState<Record<string, string>>({});
  const rRoster = hasResp('roster');
  const rSupplier = hasResp('supplier');
  const rPayroll = hasResp('payroll');

  const { data, loading, reload } = useAsync(async () => {
    const c = sb();
    const id = me!.id;
    const empty = Promise.resolve({ data: [], error: null });
    const [todayTasks, overdue, period, feedback, followups, idle, idleLogs, rosters, returns, reports, runs, month] = await Promise.all([
      c.from('tasks').select('*').eq('assignee_id', id).eq('assigned_date', today),
      c.from('tasks').select('*').eq('assignee_id', id).lt('assigned_date', today).in('status', ['not_started', 'in_progress', 'needs_revision', 'on_hold']).order('assigned_date'),
      c.from('tasks').select('*').eq('assignee_id', id).gte('assigned_date', monthStart < weekStart ? monthStart : weekStart).lte('assigned_date', endOfMonth(today)).in('task_type', ['weekly', 'monthly']),
      c.from('tasks').select('id, title, admin_note, reviewed_at, status').eq('assignee_id', id).not('admin_note', 'is', null).order('reviewed_at', { ascending: false, nullsFirst: false }).limit(5),
      c.from('task_followups').select('*').eq('staff_id', id).eq('status', 'open').order('follow_up_date').limit(20),
      c.from('idle_tasks').select('*').eq('is_active', true).order('sort_order').order('title'),
      c.from('idle_task_logs').select('*').eq('staff_id', id).eq('log_date', today),
      rRoster ? c.from('rosters').select('*').in('week_start', [weekStart, nextWeek]) : empty,
      rSupplier ? c.from('supplier_returns').select('id, status').eq('period', monthStart) : empty,
      rSupplier ? c.from('supplier_reports').select('*').eq('period', monthStart) : empty,
      rPayroll ? c.from('payroll_runs').select('*').order('period', { ascending: false }).limit(1) : empty,
      c.from('tasks').select('status, points_awarded').eq('assignee_id', id).eq('status', 'completed').gte('assigned_date', monthStart).lte('assigned_date', endOfMonth(today)),
    ]);
    return {
      today: must(todayTasks) as Task[],
      overdue: must(overdue) as Task[],
      period: must(period) as Task[],
      feedback: must(feedback) as Pick<Task, 'id' | 'title' | 'admin_note' | 'reviewed_at' | 'status'>[],
      followups: must(followups) as Followup[],
      idle: must(idle) as IdleTask[],
      idleLogs: must(idleLogs) as IdleLog[],
      rosters: must(rosters) as Roster[],
      returns: must(returns) as Pick<SupplierReturn, 'id' | 'status'>[],
      reports: must(reports) as SupplierReport[],
      runs: must(runs) as PayrollRun[],
      points: (must(month) as Pick<Task, 'status' | 'points_awarded'>[]).reduce((sum, x) => sum + (x.points_awarded || 0), 0),
    };
  }, [me?.id, today]);

  const todayTasks = useMemo(
    () =>
      [...(data?.today || [])].sort(
        (a, b) => Number(!isOpen(a)) - Number(!isOpen(b)) || PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || (a.due_at || '9').localeCompare(b.due_at || '9'),
      ),
    [data],
  );

  if (loading && !data) return <Loading />;
  const d = data!;
  const counted = todayTasks.filter((x) => !x.excused);
  const done = counted.filter((x) => x.status === 'completed' || x.status === 'pending_review').length;
  const notDone = counted.filter(isOpen).length;
  const items = checklistStats(counted.flatMap((x) => x.checklist));
  const soon = counted.filter((x) => isOpen(x) && x.due_at && new Date(x.due_at).getTime() - Date.now() < 3 * 3600e3 && new Date(x.due_at).getTime() > Date.now()).length;
  const weekly = d.period.filter((x) => x.task_type === 'weekly' && x.assigned_date >= weekStart);
  const monthly = d.period.filter((x) => x.task_type === 'monthly' && x.assigned_date >= monthStart);
  const monthlyOverdue = monthly.filter((x) => isOpen(x) && x.due_at && new Date(x.due_at) < new Date());
  const followDue = d.followups.filter((f) => f.follow_up_date <= today);
  const rosterNext = d.rosters.find((r) => r.week_start === nextWeek);
  const report = d.reports[0];
  const run = d.runs[0];
  const returnCounts = d.returns.reduce<Record<string, number>>((m, r) => ({ ...m, [r.status]: (m[r.status] || 0) + 1 }), {});
  const idleDone = new Set(d.idleLogs.map((l) => l.idle_task_id));

  async function logIdle(task: IdleTask) {
    try {
      must(await sb().from('idle_task_logs').insert({ idle_task_id: task.id, note: idleNote[task.id]?.trim() || null }).select('id'));
      toast(t('idle.logged'));
      setIdleNote((x) => ({ ...x, [task.id]: '' }));
      reload();
    } catch (e) {
      toastError(e);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title={`${greeting}, ${me?.display_name || me?.full_name.split(' ')[0]}`} subtitle={`${t('dash.staffTitle')} · ${fmtDate(today)}`} />
      {me?.work_schedule && (
        <p className="-mt-3 flex items-center gap-2 text-sm text-neutral-600 dark:text-neutral-400">
          <Clock className="size-4" /> {t('dash.workHours')}: {me.work_schedule}
        </p>
      )}

      <NextUp
        today={today}
        weekStart={weekStart}
        todayTasks={d.today}
        overdue={d.overdue}
        followups={d.followups}
        rosterNext={rosterNext}
        rRoster={rRoster}
        report={rSupplier ? report : undefined}
        run={rPayroll ? run : undefined}
        hasIdle={d.idle.length > 0}
      />

      {/* ---------------- HARI INI ---------------- */}
      <section className="space-y-3">
        <SectionTitle>{t('dash.today')}</SectionTitle>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <StatTile label={t('dash.myToday')} value={counted.length} />
          <StatTile label={t('dash.completed')} value={done} tone="brand" />
          <StatTile label={t('dash.notDone')} value={notDone} tone={notDone ? 'amber' : undefined} />
          <StatTile label={t('dash.deferredItems')} value={items.deferred} tone={items.deferred ? 'amber' : undefined} href="/followups/" />
          <StatTile label={t('dash.dueSoon')} value={soon} tone={soon ? 'red' : undefined} />
          <StatTile label={t('dash.myPoints')} value={d.points} tone="brand" href="/kpi/" />
        </div>
        <Card>
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="font-medium">{t('dash.checklistProgress')}</span>
            <span className="font-semibold tabular-nums">{items.pct === null ? '—' : `${items.pct}%`}</span>
          </div>
          <Progress value={items.pct} className="mt-2" />
          <p className="mt-2 text-xs text-neutral-500">{t('dash.checklistProgressHint', { done: items.done, total: items.total - items.na, na: items.na })}</p>
        </Card>
      </section>

      {d.overdue.length > 0 && (
        <section>
          <SectionTitle>
            <span className="flex items-center gap-2 text-red-600">
              <AlertTriangle className="size-4" /> {t('dash.overdue')}
            </span>
          </SectionTitle>
          <div className="space-y-2">
            {d.overdue.map((x) => (
              <TaskRow key={x.id} task={x} />
            ))}
          </div>
        </section>
      )}

      <section>
        <SectionTitle
          action={
            <Link href="/tasks/" className="flex items-center gap-1 text-sm font-medium text-brand-700 dark:text-brand-300">
              {t('common.viewAll')} <ArrowRight className="size-4" />
            </Link>
          }
        >
          {t('dash.myToday')} · {t('tasks.byPriority').toLowerCase()}
        </SectionTitle>
        {todayTasks.length === 0 ? (
          <Card>
            <Empty icon={<CheckCircle2 className="size-10" />} title={t('dash.nothingToday')} />
          </Card>
        ) : (
          <div className="space-y-2">
            {todayTasks.map((x) => (
              <TaskRow key={x.id} task={x} />
            ))}
          </div>
        )}
      </section>

      {d.followups.length > 0 && (
        <Card>
          <SectionTitle
            action={
              <Link href="/followups/" className="text-sm font-medium text-brand-700 dark:text-brand-300">
                {t('common.viewAll')}
              </Link>
            }
          >
            <span className="flex items-center gap-2">
              <ListChecks className="size-4" /> {t('nav.followups')} {followDue.length > 0 && <Badge tone="red">{followDue.length}</Badge>}
            </span>
          </SectionTitle>
          <ul className="divide-y divide-neutral-100 text-sm dark:divide-neutral-800">
            {d.followups.slice(0, 5).map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-2 py-2">
                <span className="min-w-0 truncate">{f.item_text}</span>
                <Badge tone={f.follow_up_date <= today ? 'red' : 'amber'}>
                  <CalendarClock className="size-3" /> {fmtDate(f.follow_up_date)}
                </Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* ---------------- MINGGU INI ---------------- */}
      {(weekly.length > 0 || rRoster) && (
        <section className="space-y-3">
          <SectionTitle>{t('dash.thisWeek')}</SectionTitle>
          <div className="grid gap-3 md:grid-cols-2">
            {rRoster && (
              <Card className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">
                    {t('dash.rosterNext')} ({fmtDate(nextWeek)})
                  </span>
                  <ApprovalBadge status={rosterNext?.status} />
                </div>
                <p className="text-xs text-neutral-500">{t('dash.rosterDeadline')}</p>
                <Link href={rosterNext ? `/roster/edit/?id=${rosterNext.id}` : `/roster/edit/?week=${nextWeek}`} className="text-sm font-medium text-brand-700 dark:text-brand-300">
                  {rosterNext ? t('roster.open') : t('roster.create')} →
                </Link>
              </Card>
            )}
            {weekly.map((x) => (
              <TaskStatusCard key={x.id} task={x} />
            ))}
          </div>
        </section>
      )}

      {/* ---------------- BULAN INI ---------------- */}
      {(monthly.length > 0 || rSupplier || rPayroll) && (
        <section className="space-y-3">
          <SectionTitle>
            {t('dash.thisMonth')} · {fmtMonth(monthStart)}
          </SectionTitle>
          <div className="grid gap-3 md:grid-cols-3">
            {rSupplier && (
              <Card className="space-y-2">
                <p className="font-medium">{t('dash.returnStatus')}</p>
                {d.returns.length === 0 ? (
                  <p className="text-sm text-neutral-500">{t('suppliers.noReturns')}</p>
                ) : (
                  <div className="flex flex-wrap gap-1">
                    {Object.entries(returnCounts).map(([k, v]) => (
                      <Badge key={k} tone={k === 'selesai' ? 'green' : k === 'menunggu_supplier' ? 'purple' : 'neutral'}>
                        {t(`returnStatus.${k}` as 'returnStatus.selesai')}: {v}
                      </Badge>
                    ))}
                  </div>
                )}
                <Link href="/suppliers/" className="text-sm font-medium text-brand-700 dark:text-brand-300">
                  {t('common.viewAll')} →
                </Link>
              </Card>
            )}
            {rSupplier && (
              <Card className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-medium">{t('dash.statementStatus')}</p>
                  <ApprovalBadge status={report?.status} />
                </div>
                <Link href="/suppliers/?tab=statements" className="text-sm font-medium text-brand-700 dark:text-brand-300">
                  {t('common.viewAll')} →
                </Link>
              </Card>
            )}
            {rPayroll && (
              <Card className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-medium">
                    {t('dash.payrollStatus')} {run && `(${fmtMonth(run.period)})`}
                  </p>
                  <ApprovalBadge status={run?.status} />
                </div>
                <Link href={run ? `/payroll/run/?id=${run.id}` : '/payroll/'} className="text-sm font-medium text-brand-700 dark:text-brand-300">
                  {t('common.viewAll')} →
                </Link>
              </Card>
            )}
          </div>
          {monthlyOverdue.length > 0 && (
            <Card>
              <SectionTitle>
                <span className="text-red-600">{t('dash.monthlyOverdue')}</span>
              </SectionTitle>
              <div className="space-y-2">
                {monthlyOverdue.map((x) => (
                  <TaskRow key={x.id} task={x} />
                ))}
              </div>
            </Card>
          )}
          {monthly.length > 0 && (
            <div className="grid gap-3 md:grid-cols-2">
              {monthly.map((x) => (
                <TaskStatusCard key={x.id} task={x} />
              ))}
            </div>
          )}
        </section>
      )}

      {/* ---------------- IDLE TASK ---------------- */}
      {d.idle.length > 0 && (
        <Card>
          <SectionTitle>
            <span className="flex items-center gap-2">
              <Coffee className="size-4" /> {t('idle.title')}
            </span>
          </SectionTitle>
          <p className="mb-3 text-xs text-neutral-500">{t('idle.hint')}</p>
          <ul className="space-y-2">
            {d.idle.map((it) => (
              <li key={it.id} className="flex flex-wrap items-center gap-2 rounded-xl px-2 py-1.5 sm:flex-nowrap">
                <span className="min-w-0 flex-1 text-sm">
                  {it.title}
                  {idleDone.has(it.id) && (
                    <Badge tone="green" className="ml-2">
                      {t('idle.doneToday')}
                    </Badge>
                  )}
                </span>
                <Input
                  value={idleNote[it.id] || ''}
                  onChange={(e) => setIdleNote((x) => ({ ...x, [it.id]: e.target.value }))}
                  placeholder={t('idle.notePlaceholder')}
                  className="h-9 w-full sm:w-56"
                  aria-label={`${t('idle.notePlaceholder')}: ${it.title}`}
                />
                <Button size="sm" variant="secondary" onClick={() => logIdle(it)}>
                  {t('idle.log')}
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <SectionTitle>{t('dash.feedback')}</SectionTitle>
        {!d.feedback.length ? (
          <p className="text-sm text-neutral-500">{t('dash.noFeedback')}</p>
        ) : (
          <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {d.feedback.map((f) => (
              <li key={f.id} className="py-2.5">
                <Link href={`/tasks/view/?id=${f.id}`} className="text-sm font-medium hover:underline">
                  {f.title}
                </Link>
                <p className="text-sm text-neutral-600 dark:text-neutral-400">“{f.admin_note}”</p>
                {f.reviewed_at && <p className="text-xs text-neutral-400">{fmtRelative(f.reviewed_at, lang)}</p>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function TaskStatusCard({ task }: { task: Task }) {
  const st = checklistStats(task.checklist);
  return (
    <Link href={`/tasks/view/?id=${task.id}`} className="block">
      <Card className="space-y-2 transition hover:ring-brand-300">
        <div className="flex items-start justify-between gap-2">
          <span className="font-medium">{task.title}</span>
          <StatusBadge task={task} />
        </div>
        {st.total > 0 && <Progress value={st.pct} />}
        <p className="text-xs text-neutral-500">{task.due_at ? fmtDate(task.due_at) : ''}</p>
      </Card>
    </Link>
  );
}
