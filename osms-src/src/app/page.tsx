'use client';

import { Activity, AlertTriangle, CheckCircle2, ClipboardList, Clock, Hourglass, Plus, Users } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { BranchSelect, PeriodSelect, StaffSelect, periodRange, useManagedStaff, type Period } from '@/components/filters';
import { OwnerApprovals } from '@/components/OwnerApprovals';
import { StaffDashboard } from '@/components/StaffDashboard';
import { avatarUrl } from '@/components/task-bits';
import { Avatar, Card, Empty, LinkButton, Loading, PageHeader, Progress, SectionTitle, StatTile } from '@/components/ui';
import { useApp } from '@/lib/app';
import { fmtDate, fmtRelative, isLate, isOpen, klToday, pct } from '@/lib/format';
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
/* Dashboard pemilik                                                  */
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
  const { t, me, staffName, lang, isOwner } = useApp();
  const greeting = useGreeting();
  const [period, setPeriod] = useState<Period>('today');
  const [custom, setCustom] = useState({ from: klToday(), to: klToday() });
  const [staffId, setStaffId] = useState('');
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

  const staffInScope = useMemo(() => {
    return managed.filter(
      (s) =>
        s.role !== 'owner' &&
        (!staffId || s.id === staffId) &&
        (!branchId || s.branch_id === branchId),
    );
  }, [managed, staffId, branchId]);

  const tasks = useMemo(() => {
    const all = data?.tasks || [];
    return all.filter(
      (x) =>
        (!staffId || x.assignee_id === staffId) &&
        (!branchId || x.branch_id === branchId),
    );
  }, [data, staffId, branchId]);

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

          {isOwner && <OwnerApprovals />}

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
                <Link href={staffId ? `/kpi/?staff=${staffId}` : '/kpi/'} className="font-medium text-brand-700 dark:text-brand-300">
                  {t('kpi.open')} →
                </Link>
              </div>
            </Card>

            <Card className="lg:col-span-2">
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
          </div>

          <div>
            <Card>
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
