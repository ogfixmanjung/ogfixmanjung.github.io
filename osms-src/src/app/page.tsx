'use client';

import { Activity, AlertTriangle, ArrowRight, CheckCircle2, ClipboardList, Clock, Hourglass, Plus, Users } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { BranchSelect, DepartmentSelect, PeriodSelect, StaffSelect, periodRange, useManagedStaff, type Period } from '@/components/filters';
import { TaskRow, avatarUrl } from '@/components/task-bits';
import { Avatar, Card, Empty, LinkButton, Loading, PageHeader, Progress, SectionTitle, StatTile } from '@/components/ui';
import { useApp } from '@/lib/app';
import { endOfMonth, fmtDate, fmtRelative, isLate, isOpen, klToday, pct, PRIORITY_ORDER, startOfMonth } from '@/lib/format';
import { must, useAsync } from '@/lib/hooks';
import { sb } from '@/lib/supabase';
import type { Task, TaskEvent } from '@/lib/types';

export default function DashboardPage() {
  const { isManager } = useApp();
  return isManager ? <ManagerDashboard /> : <StaffDashboard />;
}

function useGreeting() {
  const { t } = useApp();
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuala_Lumpur', hour: '2-digit', hour12: false }).format(new Date()));
  return h < 12 ? t('dash.greetingMorning') : h < 19 ? t('dash.greetingAfternoon') : t('dash.greetingEvening');
}

/* ------------------------------------------------------------------ */
/* Dashboard pemilik / supervisor                                       */
/* ------------------------------------------------------------------ */

interface Stats {
  total: number;
  inProgress: number;
  completed: number;
  open: number;
  late: number;
  pending: number;
  counted: number;
  points: number;
}

function computeStats(tasks: Task[]): Stats {
  const counted = tasks.filter((x) => !x.excused);
  return {
    total: tasks.length,
    inProgress: tasks.filter((x) => x.status === 'in_progress').length,
    completed: tasks.filter((x) => x.status === 'completed').length,
    open: tasks.filter((x) => isOpen(x)).length,
    late: tasks.filter((x) => isLate(x)).length,
    pending: tasks.filter((x) => x.status === 'pending_review').length,
    counted: counted.length,
    points: tasks.reduce((s, x) => s + (x.status === 'completed' ? x.points_awarded || 0 : 0), 0),
  };
}

function ManagerDashboard() {
  const { t, me, refs, staffName, refName, lang } = useApp();
  const greeting = useGreeting();
  const [period, setPeriod] = useState<Period>('today');
  const [custom, setCustom] = useState({ from: klToday(), to: klToday() });
  const [staffId, setStaffId] = useState('');
  const [deptId, setDeptId] = useState('');
  const [branchId, setBranchId] = useState('');
  const range = periodRange(period, custom);
  const managed = useManagedStaff();

  const { data, loading } = useAsync(async () => {
    const c = sb();
    const [tasks, events] = await Promise.all([
      c.from('tasks').select('*').gte('assigned_date', range.from).lte('assigned_date', range.to).limit(5000),
      c.from('task_events').select('*, tasks(title, assignee_id)').order('created_at', { ascending: false }).limit(15),
    ]);
    return {
      tasks: must(tasks) as Task[],
      events: must(events) as (TaskEvent & { tasks: { title: string; assignee_id: string } | null })[],
    };
  }, [range.from, range.to]);

  const deptMembers = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const sd of refs.staffDepartments) {
      if (!m.has(sd.department_id)) m.set(sd.department_id, new Set());
      m.get(sd.department_id)!.add(sd.staff_id);
    }
    return m;
  }, [refs.staffDepartments]);

  const staffInScope = useMemo(() => {
    return managed.filter(
      (s) =>
        s.role !== 'owner' &&
        (!staffId || s.id === staffId) &&
        (!deptId || deptMembers.get(deptId)?.has(s.id)) &&
        (!branchId || s.branch_id === branchId),
    );
  }, [managed, staffId, deptId, branchId, deptMembers]);

  const tasks = useMemo(() => {
    const all = data?.tasks || [];
    return all.filter(
      (x) =>
        (!staffId || x.assignee_id === staffId) &&
        (!deptId || deptMembers.get(deptId)?.has(x.assignee_id)) &&
        (!branchId || x.branch_id === branchId),
    );
  }, [data, staffId, deptId, branchId, deptMembers]);

  const stats = computeStats(tasks);
  const productivity = pct(tasks.filter((x) => !x.excused && x.status === 'completed').length, stats.counted);
  const activeStaff = staffInScope.filter((s) => s.employment_status === 'active').length;
  const onLeave = staffInScope.filter((s) => s.employment_status === 'on_leave').length;
  const working = new Set(tasks.filter((x) => x.status === 'in_progress').map((x) => x.assignee_id)).size;
  const avgPoints = staffInScope.length ? Math.round(stats.points / Math.max(1, staffInScope.length)) : 0;

  const perStaff = useMemo(() => {
    return staffInScope
      .map((s) => {
        const mine = tasks.filter((x) => x.assignee_id === s.id);
        const st = computeStats(mine);
        return { s, st, rate: pct(mine.filter((x) => !x.excused && x.status === 'completed').length, st.counted) };
      })
      .sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1));
  }, [staffInScope, tasks]);

  const perDept = useMemo(() => {
    return refs.departments
      .filter((d) => d.is_active)
      .map((d) => {
        const members = deptMembers.get(d.id) || new Set();
        const mine = tasks.filter((x) => members.has(x.assignee_id));
        const counted = mine.filter((x) => !x.excused);
        return { d, total: mine.length, rate: pct(counted.filter((x) => x.status === 'completed').length, counted.length), late: mine.filter(isLate).length };
      })
      .filter((x) => x.total > 0);
  }, [refs.departments, deptMembers, tasks]);

  const periodQS = `from=${range.from}&to=${range.to}`;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${greeting}, ${me?.display_name || me?.full_name?.split(' ')[0] || ''}`}
        subtitle={`${t('dash.ownerTitle')} · ${range.from === range.to ? fmtDate(range.from) : `${fmtDate(range.from)} – ${fmtDate(range.to)}`}`}
        action={
          <LinkButton href="/tasks/new/" icon={<Plus className="size-4" />}>
            {t('tasks.new')}
          </LinkButton>
        }
      />

      <div className="flex flex-wrap gap-2">
        <PeriodSelect value={period} onChange={setPeriod} custom={custom} onCustom={setCustom} />
        <StaffSelect value={staffId} onChange={setStaffId} />
        <DepartmentSelect value={deptId} onChange={setDeptId} />
        <BranchSelect value={branchId} onChange={setBranchId} />
      </div>

      {loading && !data ? (
        <Loading />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            <StatTile label={t('dash.activeStaff')} value={activeStaff} sub={`${t('dash.onLeave')}: ${onLeave}`} icon={<Users className="size-4" />} href="/staff/" />
            <StatTile label={t('dash.onDuty')} value={working} icon={<Activity className="size-4" />} />
            <StatTile label={t('dash.tasksToday')} value={stats.total} icon={<ClipboardList className="size-4" />} href={`/tasks/?${periodQS}`} />
            <StatTile label={t('dash.inProgress')} value={stats.inProgress} icon={<Clock className="size-4" />} href={`/tasks/?${periodQS}&status=in_progress`} />
            <StatTile label={t('dash.completed')} value={stats.completed} tone="brand" icon={<CheckCircle2 className="size-4" />} href={`/tasks/?${periodQS}&status=completed`} />
            <StatTile label={t('dash.notDone')} value={stats.open} href={`/tasks/?${periodQS}&status=open`} />
            <StatTile label={t('dash.late')} value={stats.late} tone={stats.late ? 'red' : undefined} icon={<AlertTriangle className="size-4" />} href={`/tasks/?${periodQS}&status=late`} />
            <StatTile label={t('dash.pendingReview')} value={stats.pending} tone={stats.pending ? 'amber' : undefined} icon={<Hourglass className="size-4" />} href="/approvals/" />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-1">
              <SectionTitle>{t('dash.productivity')}</SectionTitle>
              <div className="flex items-end gap-2">
                <span className="text-5xl font-semibold tracking-tight tabular-nums">{productivity === null ? '—' : `${productivity}%`}</span>
              </div>
              <Progress value={productivity} className="mt-3" />
              <p className="mt-3 text-xs text-neutral-500">{t('dash.productivityHint')}</p>
              <div className="mt-4 flex items-center justify-between border-t border-neutral-100 pt-3 text-sm dark:border-neutral-800">
                <span className="text-neutral-500">{t('dash.avgPoints')}</span>
                <span className="font-semibold tabular-nums">{avgPoints}</span>
              </div>
              <div className="mt-2 flex items-center justify-between text-sm">
                <span className="text-neutral-500">KPI</span>
                <span className="font-medium text-neutral-400">{t('common.notEvaluated')}</span>
              </div>
            </Card>

            <Card className="lg:col-span-2">
              <SectionTitle>{t('dash.byDepartment')}</SectionTitle>
              {perDept.length === 0 ? (
                <p className="py-6 text-center text-sm text-neutral-500">{t('common.noData')}</p>
              ) : (
                <ul className="space-y-3">
                  {perDept.map(({ d, total, rate, late }) => (
                    <li key={d.id}>
                      <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                        <span className="font-medium">{refName(d)}</span>
                        <span className="text-neutral-500 tabular-nums">
                          {rate === null ? '—' : `${rate}%`} · {total} {lang === 'ms' ? 'tugasan' : 'tasks'}
                          {late > 0 && <span className="ml-1 text-red-600">· {late} {t('status.late').toLowerCase()}</span>}
                        </span>
                      </div>
                      <Progress value={rate} tone={rate !== null && rate < 60 ? 'amber' : 'brand'} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-5">
            <Card className="lg:col-span-3">
              <SectionTitle>{t('dash.byStaff')}</SectionTitle>
              {perStaff.length === 0 ? (
                <Empty title={t('staff.empty')} />
              ) : (
                <div className="-mx-2 overflow-x-auto">
                  <table className="w-full min-w-[480px] text-sm">
                    <thead>
                      <tr className="text-left text-xs text-neutral-500">
                        <th className="px-2 py-2 font-medium">{t('dash.staffMember')}</th>
                        <th className="px-2 py-2 text-right font-medium">{t('dash.tasksToday')}</th>
                        <th className="px-2 py-2 text-right font-medium">{t('dash.completed')}</th>
                        <th className="px-2 py-2 text-right font-medium">{t('dash.late')}</th>
                        <th className="px-2 py-2 text-right font-medium">{t('common.points')}</th>
                        <th className="w-32 px-2 py-2 font-medium">%</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                      {perStaff.map(({ s, st, rate }) => (
                        <tr key={s.id}>
                          <td className="px-2 py-2.5">
                            <Link href={`/staff/view/?id=${s.id}`} className="flex items-center gap-2 font-medium hover:underline">
                              <Avatar name={s.full_name} url={avatarUrl(s.avatar_path)} size={28} />
                              <span className="truncate">{s.display_name || s.full_name}</span>
                              {s.employment_status === 'on_leave' && <span className="text-xs font-normal text-amber-600">({t('empStatus.on_leave')})</span>}
                            </Link>
                          </td>
                          <td className="px-2 py-2.5 text-right tabular-nums">{st.total}</td>
                          <td className="px-2 py-2.5 text-right tabular-nums">{st.completed}</td>
                          <td className={`px-2 py-2.5 text-right tabular-nums ${st.late ? 'font-semibold text-red-600' : ''}`}>{st.late}</td>
                          <td className="px-2 py-2.5 text-right tabular-nums">{st.points}</td>
                          <td className="px-2 py-2.5">
                            <div className="flex items-center gap-2">
                              <Progress value={rate} className="flex-1" />
                              <span className="w-9 text-right text-xs tabular-nums">{rate === null ? '—' : `${rate}%`}</span>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card className="lg:col-span-2">
              <SectionTitle>{t('dash.recentActivity')}</SectionTitle>
              {!data?.events.length ? (
                <p className="py-6 text-center text-sm text-neutral-500">{t('dash.noActivity')}</p>
              ) : (
                <ul className="space-y-3">
                  {data.events.map((ev) => (
                    <li key={ev.id} className="flex gap-3 text-sm">
                      <Avatar name={staffName(ev.actor_id)} size={28} />
                      <div className="min-w-0 flex-1">
                        <p className="text-neutral-800 dark:text-neutral-200">
                          <span className="font-medium">{staffName(ev.actor_id)}</span> ·{' '}
                          {ev.action === 'status' && ev.to_status ? t(`status.${ev.to_status}`) : t(`task.event.${ev.action}` as 'task.event.created')}
                        </p>
                        <Link href={`/tasks/view/?id=${ev.task_id}`} className="block truncate text-xs text-neutral-500 hover:underline">
                          {ev.tasks?.title}
                          {ev.tasks && ev.tasks.assignee_id !== ev.actor_id ? ` → ${staffName(ev.tasks.assignee_id)}` : ''}
                        </Link>
                      </div>
                      <span className="shrink-0 text-xs text-neutral-400">{fmtRelative(ev.created_at, lang)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Dashboard pekerja                                                    */
/* ------------------------------------------------------------------ */

function StaffDashboard() {
  const { t, me, lang } = useApp();
  const greeting = useGreeting();
  const today = klToday();

  const { data, loading } = useAsync(async () => {
    const c = sb();
    const monthStart = startOfMonth(today);
    const [todayTasks, overdue, month, feedback] = await Promise.all([
      c.from('tasks').select('*').eq('assignee_id', me!.id).eq('assigned_date', today),
      c.from('tasks').select('*').eq('assignee_id', me!.id).lt('assigned_date', today).in('status', ['not_started', 'in_progress', 'needs_revision', 'on_hold']).order('assigned_date'),
      c.from('tasks').select('status, points_awarded, excused').eq('assignee_id', me!.id).gte('assigned_date', monthStart).lte('assigned_date', endOfMonth(today)),
      c.from('tasks').select('id, title, admin_note, reviewed_at, status, reviewed_by').eq('assignee_id', me!.id).not('admin_note', 'is', null).order('reviewed_at', { ascending: false, nullsFirst: false }).limit(5),
    ]);
    return {
      today: must(todayTasks) as Task[],
      overdue: must(overdue) as Task[],
      month: must(month) as Pick<Task, 'status' | 'points_awarded' | 'excused'>[],
      feedback: must(feedback) as Pick<Task, 'id' | 'title' | 'admin_note' | 'reviewed_at' | 'status' | 'reviewed_by'>[],
    };
  }, [me?.id, today]);

  const todayTasks = useMemo(
    () =>
      [...(data?.today || [])].sort(
        (a, b) =>
          Number(!isOpen(a)) - Number(!isOpen(b)) ||
          PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] ||
          (a.due_at || '9').localeCompare(b.due_at || '9'),
      ),
    [data],
  );
  const counted = todayTasks.filter((x) => !x.excused);
  const doneToday = counted.filter((x) => x.status === 'completed' || x.status === 'pending_review').length;
  const completion = pct(doneToday, counted.length);
  const points = (data?.month || []).reduce((s, x) => s + (x.status === 'completed' ? x.points_awarded || 0 : 0), 0);
  const waiting = todayTasks.filter((x) => x.status === 'pending_review').length + (data?.overdue || []).filter((x) => x.status === 'pending_review').length;
  const open = todayTasks.filter(isOpen).length + (data?.overdue.length || 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${greeting}, ${me?.display_name || me?.full_name.split(' ')[0]}`}
        subtitle={`${t('dash.staffTitle')} · ${fmtDate(today)}`}
      />
      {me?.work_schedule && (
        <p className="-mt-3 flex items-center gap-2 text-sm text-neutral-600 dark:text-neutral-400">
          <Clock className="size-4" /> {t('dash.workHours')}: {me.work_schedule}
        </p>
      )}

      {loading && !data ? (
        <Loading />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile label={t('dash.myToday')} value={todayTasks.length} />
            <StatTile label={t('dash.myOpen')} value={open} tone={open ? 'amber' : undefined} />
            <StatTile label={t('dash.myWaiting')} value={waiting} />
            <StatTile label={t('dash.myPoints')} value={points} tone="brand" sub={`KPI: ${t('common.notEvaluated')}`} />
          </div>

          <Card>
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="font-medium">{t('dash.myCompletion')}</span>
              <span className="font-semibold tabular-nums">{completion === null ? '—' : `${completion}%`}</span>
            </div>
            <Progress value={completion} className="mt-2" />
          </Card>

          {(data?.overdue.length || 0) > 0 && (
            <section>
              <SectionTitle>
                <span className="flex items-center gap-2 text-red-600">
                  <AlertTriangle className="size-4" /> {t('dash.overdue')}
                </span>
              </SectionTitle>
              <div className="space-y-2">
                {data!.overdue.map((x) => (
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

          <Card>
            <SectionTitle>{t('dash.feedback')}</SectionTitle>
            {!data?.feedback.length ? (
              <p className="text-sm text-neutral-500">{t('dash.noFeedback')}</p>
            ) : (
              <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {data.feedback.map((f) => (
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
        </>
      )}
    </div>
  );
}
