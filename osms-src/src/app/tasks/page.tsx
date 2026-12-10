'use client';

import { ClipboardList, Plus, Search } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useMemo, useState } from 'react';
import { DepartmentSelect, PeriodSelect, StaffSelect, periodRange, type Period } from '@/components/filters';
import { TaskRow } from '@/components/task-bits';
import { Card, Empty, Input, LinkButton, Loading, PageHeader, Segmented, Select } from '@/components/ui';
import { useApp } from '@/lib/app';
import { addDays, isLate, isOpen, klToday, OPEN_STATUSES, PRIORITY_ORDER } from '@/lib/format';
import { must, useAsync } from '@/lib/hooks';
import { sb } from '@/lib/supabase';
import type { Task } from '@/lib/types';

export default function TasksPage() {
  return (
    <Suspense fallback={<Loading />}>
      <TasksInner />
    </Suspense>
  );
}

const STATUS_FILTERS = ['', 'open', 'late', 'not_started', 'in_progress', 'pending_review', 'needs_revision', 'on_hold', 'completed'] as const;

function sortTasks(list: Task[]) {
  return [...list].sort(
    (a, b) =>
      Number(!isOpen(a)) - Number(!isOpen(b)) ||
      Number(isLate(b)) - Number(isLate(a)) ||
      PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] ||
      (a.due_at || '9').localeCompare(b.due_at || '9'),
  );
}

function TasksInner() {
  const { isManager } = useApp();
  return isManager ? <ManagerTasks /> : <MyTasks />;
}

function MyTasks() {
  const { t, me } = useApp();
  const [tab, setTab] = useState<'open' | 'today' | 'done'>('open');
  const today = klToday();

  const { data, loading } = useAsync(async () => {
    let q = sb().from('tasks').select('*').eq('assignee_id', me!.id);
    if (tab === 'open') q = q.in('status', [...OPEN_STATUSES, 'pending_review']);
    if (tab === 'today') q = q.eq('assigned_date', today);
    if (tab === 'done') q = q.eq('status', 'completed').gte('assigned_date', addDays(today, -30)).order('completed_at', { ascending: false });
    return must(await q.limit(500)) as Task[];
  }, [tab, me?.id, today]);

  const list = tab === 'done' ? data || [] : sortTasks(data || []);

  return (
    <div className="space-y-5">
      <PageHeader title={t('tasks.myTitle')} subtitle={t('task.steps')} />
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'open', label: t('tasks.open') },
          { value: 'today', label: t('common.today') },
          { value: 'done', label: t('status.completed') },
        ]}
      />
      {loading && !data ? (
        <Loading />
      ) : list.length === 0 ? (
        <Card>
          <Empty icon={<ClipboardList className="size-10" />} title={t('tasks.empty')} />
        </Card>
      ) : (
        <div className="space-y-2">
          {list.map((x) => (
            <TaskRow key={x.id} task={x} />
          ))}
        </div>
      )}
    </div>
  );
}

function ManagerTasks() {
  const { t, refs } = useApp();
  const params = useSearchParams();
  const qsFrom = params.get('from');
  const qsTo = params.get('to');
  const [period, setPeriod] = useState<Period>(qsFrom && qsTo ? 'custom' : 'today');
  const [custom, setCustom] = useState({ from: qsFrom || klToday(), to: qsTo || klToday() });
  const [staffId, setStaffId] = useState(params.get('staff') || '');
  const [deptId, setDeptId] = useState('');
  const [status, setStatus] = useState(params.get('status') || '');
  const [search, setSearch] = useState('');
  const range = periodRange(period, custom);

  const { data, loading } = useAsync(async () => {
    let q = sb().from('tasks').select('*').gte('assigned_date', range.from).lte('assigned_date', range.to);
    if (staffId) q = q.eq('assignee_id', staffId);
    return must(await q.limit(2000)) as Task[];
  }, [range.from, range.to, staffId]);

  const deptMembers = useMemo(() => new Set(refs.staffDepartments.filter((x) => x.department_id === deptId).map((x) => x.staff_id)), [refs.staffDepartments, deptId]);

  const list = useMemo(() => {
    const s = search.trim().toLowerCase();
    return sortTasks(
      (data || []).filter((x) => {
        if (deptId && !deptMembers.has(x.assignee_id)) return false;
        if (status === 'open' && !isOpen(x)) return false;
        if (status === 'late' && !isLate(x)) return false;
        if (status && status !== 'open' && status !== 'late' && x.status !== status) return false;
        if (s && !x.title.toLowerCase().includes(s)) return false;
        return true;
      }),
    );
  }, [data, deptId, deptMembers, status, search]);

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('tasks.title')}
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
        <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status" className="w-auto min-w-40">
          {STATUS_FILTERS.map((s) => (
            <option key={s} value={s}>
              {s === '' ? t('tasks.allStatus') : s === 'open' ? t('tasks.open') : t(`status.${s}`)}
            </option>
          ))}
        </Select>
        <div className="relative min-w-48 flex-1">
          <Search className="pointer-events-none absolute top-3.5 left-3 size-4 text-neutral-400" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('common.search')} className="pl-9" aria-label={t('common.search')} />
        </div>
      </div>
      {loading && !data ? (
        <Loading />
      ) : list.length === 0 ? (
        <Card>
          <Empty icon={<ClipboardList className="size-10" />} title={t('tasks.empty')} />
        </Card>
      ) : (
        <>
          <p className="text-xs text-neutral-500">{list.length}</p>
          <div className="space-y-2">
            {list.map((x) => (
              <TaskRow key={x.id} task={x} showAssignee />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
