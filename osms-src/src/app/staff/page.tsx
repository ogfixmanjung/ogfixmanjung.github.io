'use client';

import { Plus, Search, Users } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { DepartmentSelect } from '@/components/filters';
import { avatarUrl } from '@/components/task-bits';
import { Avatar, Badge, Card, Empty, Input, LinkButton, Loading, PageHeader, Select } from '@/components/ui';
import { useApp } from '@/lib/app';
import { must, useAsync } from '@/lib/hooks';
import { sb } from '@/lib/supabase';
import type { Staff } from '@/lib/types';

export default function StaffListPage() {
  const { t, refs, refName, isManager, isOwner } = useApp();
  const [q, setQ] = useState('');
  const [dept, setDept] = useState('');
  const [status, setStatus] = useState('current');

  const { data, loading } = useAsync(async () => must(await sb().from('staff').select('*').order('full_name')) as Staff[], []);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    const members = new Set(refs.staffDepartments.filter((x) => x.department_id === dept).map((x) => x.staff_id));
    return (data || []).filter(
      (x) =>
        (!s || `${x.full_name} ${x.display_name || ''} ${x.employee_code} ${x.email}`.toLowerCase().includes(s)) &&
        (!dept || members.has(x.id)) &&
        (status === 'all' || (status === 'current' ? x.employment_status === 'active' || x.employment_status === 'on_leave' : x.employment_status === status)),
    );
  }, [data, q, dept, status, refs.staffDepartments]);

  if (!isManager) return <p className="text-sm text-neutral-500">{t('error.forbidden')}</p>;

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('staff.title')}
        action={
          isOwner && (
            <LinkButton href="/staff/new/" icon={<Plus className="size-4" />}>
              {t('staff.add')}
            </LinkButton>
          )
        }
      />
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute top-3.5 left-3 size-4 text-neutral-400" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('staff.searchPlaceholder')} className="pl-9" aria-label={t('common.search')} />
        </div>
        <DepartmentSelect value={dept} onChange={setDept} />
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-auto" aria-label={t('staff.status')}>
          <option value="current">
            {t('empStatus.active')} + {t('empStatus.on_leave')}
          </option>
          <option value="inactive">{t('empStatus.inactive')}</option>
          <option value="resigned">{t('empStatus.resigned')}</option>
          <option value="all">{t('common.all')}</option>
        </Select>
      </div>
      {loading && !data ? (
        <Loading />
      ) : !list.length ? (
        <Card>
          <Empty icon={<Users className="size-10" />} title={t('staff.empty')} />
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((s) => {
            const depts = refs.staffDepartments
              .filter((x) => x.staff_id === s.id)
              .sort((a, b) => Number(b.is_primary) - Number(a.is_primary))
              .map((x) => refs.departments.find((d) => d.id === x.department_id));
            return (
              <Link key={s.id} href={`/staff/view/?id=${s.id}`} className="block rounded-2xl bg-white p-4 ring-1 ring-black/[0.04] transition hover:ring-brand-300 dark:bg-neutral-900 dark:ring-white/[0.06] dark:hover:ring-brand-700">
                <div className="flex items-center gap-3">
                  <Avatar name={s.full_name} url={avatarUrl(s.avatar_path)} size={44} />
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{s.full_name}</p>
                    <p className="truncate text-xs text-neutral-500">
                      {s.employee_code} · {refName(refs.positions.find((p) => p.id === s.position_id))}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <Badge tone={s.role === 'owner' ? 'brand' : s.role === 'supervisor' ? 'purple' : 'neutral'}>{t(`role.${s.role}`)}</Badge>
                  {s.employment_status !== 'active' && <Badge tone={s.employment_status === 'on_leave' ? 'amber' : 'red'}>{t(`empStatus.${s.employment_status}`)}</Badge>}
                  {!s.user_id && <Badge tone="amber">{t('staff.accountPending')}</Badge>}
                  {depts.map((d) => d && <Badge key={d.id}>{refName(d)}</Badge>)}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
