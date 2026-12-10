'use client';

import { useApp } from '@/lib/app';
import { addDays, endOfMonth, klToday, startOfMonth, startOfWeek } from '@/lib/format';
import { Input, Select } from './ui';

export type Period = 'today' | 'yesterday' | 'week' | 'month' | 'custom';

export function periodRange(p: Period, custom: { from: string; to: string }): { from: string; to: string } {
  const today = klToday();
  switch (p) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday':
      return { from: addDays(today, -1), to: addDays(today, -1) };
    case 'week':
      return { from: startOfWeek(today), to: addDays(startOfWeek(today), 6) };
    case 'month':
      return { from: startOfMonth(today), to: endOfMonth(today) };
    case 'custom':
      return custom.from && custom.to && custom.from <= custom.to ? custom : { from: today, to: today };
  }
}

export function PeriodSelect({
  value,
  onChange,
  custom,
  onCustom,
}: {
  value: Period;
  onChange: (p: Period) => void;
  custom: { from: string; to: string };
  onCustom: (c: { from: string; to: string }) => void;
}) {
  const { t } = useApp();
  return (
    <>
      <Select value={value} onChange={(e) => onChange(e.target.value as Period)} aria-label={t('common.filter')} className="w-auto min-w-36">
        <option value="today">{t('common.today')}</option>
        <option value="yesterday">{t('common.yesterday')}</option>
        <option value="week">{t('common.thisWeek')}</option>
        <option value="month">{t('common.thisMonth')}</option>
        <option value="custom">{t('common.custom')}</option>
      </Select>
      {value === 'custom' && (
        <>
          <Input type="date" aria-label={t('common.from')} value={custom.from} onChange={(e) => onCustom({ ...custom, from: e.target.value })} className="w-auto" />
          <Input type="date" aria-label={t('common.to')} value={custom.to} onChange={(e) => onCustom({ ...custom, to: e.target.value })} className="w-auto" />
        </>
      )}
    </>
  );
}

/** Senarai pekerja yang boleh dipilih oleh pengguna semasa (pemilik: semua; supervisor: diri + seliaan) */
export function useManagedStaff() {
  const { refs, me, isOwner } = useApp();
  return refs.directory.filter(
    (d) => (d.employment_status === 'active' || d.employment_status === 'on_leave') && (isOwner || d.supervisor_id === me?.id || d.id === me?.id),
  );
}

export function StaffSelect({ value, onChange, includeSelf = true }: { value: string; onChange: (v: string) => void; includeSelf?: boolean }) {
  const { t, me } = useApp();
  const list = useManagedStaff().filter((d) => includeSelf || d.id !== me?.id);
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} aria-label={t('tasks.assignee')} className="w-auto min-w-40">
      <option value="">{t('tasks.allStaff')}</option>
      {list.map((d) => (
        <option key={d.id} value={d.id}>
          {d.display_name || d.full_name}
        </option>
      ))}
    </Select>
  );
}

export function DepartmentSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t, refs, refName } = useApp();
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} aria-label={t('staff.departments')} className="w-auto min-w-40">
      <option value="">{t('tasks.allDepartments')}</option>
      {refs.departments
        .filter((d) => d.is_active)
        .map((d) => (
          <option key={d.id} value={d.id}>
            {refName(d)}
          </option>
        ))}
    </Select>
  );
}

export function BranchSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t, refs } = useApp();
  const active = refs.branches.filter((b) => b.is_active);
  if (active.length < 2) return null;
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} aria-label={t('staff.branch')} className="w-auto min-w-36">
      <option value="">{t('common.all')}</option>
      {active.map((b) => (
        <option key={b.id} value={b.id}>
          {b.name}
        </option>
      ))}
    </Select>
  );
}
