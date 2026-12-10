'use client';

import { useState } from 'react';
import { useApp } from '@/lib/app';
import { must } from '@/lib/hooks';
import { sb } from '@/lib/supabase';
import { RESPONSIBILITIES, type EmploymentStatus, type EmploymentType, type Responsibility, type Role, type Staff } from '@/lib/types';
import { Button, Card, Field, Input, Select, Textarea, cx } from './ui';

interface Props {
  staff?: Staff;
  onSaved: (id: string) => void;
  onCancel: () => void;
}

const ROLES: Role[] = ['staff', 'owner'];
const STATUSES: EmploymentStatus[] = ['active', 'on_leave', 'inactive', 'resigned'];
const TYPES: EmploymentType[] = ['full_time', 'part_time', 'contract', 'intern'];

export function StaffForm({ staff, onSaved, onCancel }: Props) {
  const { t, refs, refName, me, toastError, reloadRefs } = useApp();
  const self = staff?.id === me?.id;
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [f, setF] = useState({
    full_name: staff?.full_name || '',
    display_name: staff?.display_name || '',
    employee_code: staff?.employee_code || '',
    email: staff?.email || '',
    phone: staff?.phone || '',
    role: (staff?.role || 'staff') as Role,
    position_id: staff?.position_id || '',
    branch_id: staff?.branch_id || refs.branches.find((b) => b.is_active)?.id || '',
    supervisor_id: staff?.supervisor_id || '',
    start_date: staff?.start_date || '',
    employment_status: (staff?.employment_status || 'active') as EmploymentStatus,
    employment_type: (staff?.employment_type || 'full_time') as EmploymentType,
    job_scope: staff?.job_scope || '',
    work_schedule: staff?.work_schedule || '',
    skill_level: staff?.skill_level ?? '',
    responsibilities: (staff?.responsibilities || []) as Responsibility[],
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const err: Record<string, string> = {};
    const email = f.email.trim().toLowerCase();
    if (f.full_name.trim().length < 2) err.full_name = t('common.required');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) err.email = t('common.required');
    setErrors(err);
    if (Object.keys(err).length) return;
    setBusy(true);
    const row: Record<string, unknown> = {
      full_name: f.full_name.trim(),
      display_name: f.display_name.trim() || null,
      email,
      phone: f.phone.trim() || null,
      role: f.role,
      position_id: f.position_id || null,
      branch_id: f.branch_id || null,
      supervisor_id: f.supervisor_id || null,
      start_date: f.start_date || null,
      employment_status: f.employment_status,
      employment_type: f.employment_type,
      job_scope: f.job_scope.trim() || null,
      work_schedule: f.work_schedule.trim() || null,
      skill_level: f.skill_level === '' ? null : Number(f.skill_level),
      responsibilities: f.role === 'owner' ? [] : f.responsibilities,
    };
    if (f.employee_code.trim()) row.employee_code = f.employee_code.trim().toUpperCase();
    if (staff && staff.user_id) delete row.email; // email akaun berdaftar tidak ditukar dari sini
    try {
      const c = sb();
      let id = staff?.id;
      if (staff) {
        must(await c.from('staff').update(row).eq('id', staff.id).select('id'));
      } else {
        const created = must(await c.from('staff').insert(row).select('id').single()) as { id: string };
        id = created.id;
      }
      await reloadRefs();
      onSaved(id!);
    } catch (e2) {
      toastError(e2);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-5" noValidate>
      <Card className="grid gap-4 sm:grid-cols-2">
        <Field label={t('staff.fullName')} htmlFor="fn" required error={errors.full_name}>
          <Input id="fn" value={f.full_name} onChange={(e) => set('full_name', e.target.value)} autoComplete="off" />
        </Field>
        <Field label={t('staff.displayName')} htmlFor="dn">
          <Input id="dn" value={f.display_name} onChange={(e) => set('display_name', e.target.value)} />
        </Field>
        <Field label={t('staff.email')} htmlFor="em" required error={errors.email} hint={staff?.user_id ? undefined : t('staff.emailHint')}>
          <Input id="em" type="email" value={f.email} disabled={Boolean(staff?.user_id)} onChange={(e) => set('email', e.target.value)} autoComplete="off" />
        </Field>
        <Field label={t('staff.phone')} htmlFor="ph">
          <Input id="ph" type="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} />
        </Field>
        <Field label={t('staff.employeeCode')} htmlFor="code" hint={staff ? undefined : t('staff.employeeCodeHint')}>
          <Input id="code" value={f.employee_code} onChange={(e) => set('employee_code', e.target.value)} />
        </Field>
        <Field label={t('staff.role')} htmlFor="role">
          <Select id="role" value={f.role} disabled={self} onChange={(e) => set('role', e.target.value as Role)}>
            {(staff?.role === 'supervisor' ? [...ROLES, 'supervisor' as Role] : ROLES).map((r) => (
              <option key={r} value={r}>
                {t(`role.${r}`)}
              </option>
            ))}
          </Select>
        </Field>
      </Card>

      <Card className="grid gap-4 sm:grid-cols-2">
        <Field label={t('staff.position')} htmlFor="pos">
          <Select id="pos" value={f.position_id} onChange={(e) => set('position_id', e.target.value)}>
            <option value="">—</option>
            {refs.positions
              .filter((p) => p.is_active || p.id === f.position_id)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {refName(p)}
                </option>
              ))}
          </Select>
        </Field>
        {refs.branches.length > 0 && (
          <Field label={t('staff.branch')} htmlFor="br">
            <Select id="br" value={f.branch_id} onChange={(e) => set('branch_id', e.target.value)}>
              <option value="">—</option>
              {refs.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label={t('staff.startDate')} htmlFor="sd">
          <Input id="sd" type="date" value={f.start_date} onChange={(e) => set('start_date', e.target.value)} />
        </Field>
        <Field label={t('staff.status')} htmlFor="st">
          <Select id="st" value={f.employment_status} disabled={self} onChange={(e) => set('employment_status', e.target.value as EmploymentStatus)}>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`empStatus.${s}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('staff.type')} htmlFor="ty">
          <Select id="ty" value={f.employment_type} onChange={(e) => set('employment_type', e.target.value as EmploymentType)}>
            {TYPES.map((s) => (
              <option key={s} value={s}>
                {t(`empType.${s}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('staff.skillLevel')} htmlFor="sk">
          <Select id="sk" value={String(f.skill_level)} onChange={(e) => set('skill_level', e.target.value === '' ? '' : Number(e.target.value))}>
            <option value="">—</option>
            {[0, 1, 2, 3, 4, 5].map((l) => (
              <option key={l} value={l}>
                {t(`staff.skill.${l}` as 'staff.skill.0')}
              </option>
            ))}
          </Select>
        </Field>
        {f.role !== 'owner' && (
          <div className="sm:col-span-2">
            <Field label={t('staff.responsibilities')} hint={t('staff.responsibilitiesHint')}>
              <div className="flex flex-wrap gap-1.5">
                {RESPONSIBILITIES.map((r) => {
                  const on = f.responsibilities.includes(r);
                  return (
                    <button
                      key={r}
                      type="button"
                      aria-pressed={on}
                      onClick={() => set('responsibilities', on ? f.responsibilities.filter((x) => x !== r) : [...f.responsibilities, r])}
                      className={cx('rounded-full px-3 py-1.5 text-sm font-medium ring-1 transition', on ? 'bg-brand-700 text-white ring-brand-700' : 'ring-neutral-200 dark:ring-neutral-700')}
                    >
                      {t(`resp.${r}`)}
                    </button>
                  );
                })}
              </div>
            </Field>
          </div>
        )}
      </Card>

      <Card className="space-y-4">
        <Field label={t('staff.jobScope')} htmlFor="js">
          <Textarea id="js" value={f.job_scope} onChange={(e) => set('job_scope', e.target.value)} />
        </Field>
        <Field label={t('staff.schedule')} htmlFor="ws">
          <Input id="ws" value={f.work_schedule} placeholder={t('staff.schedulePlaceholder')} onChange={(e) => set('work_schedule', e.target.value)} />
        </Field>
      </Card>

      <div className="sticky bottom-20 z-10 flex justify-end gap-2 lg:bottom-4">
        <Button type="button" variant="secondary" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" size="lg" loading={busy} className="shadow-lg">
          {t('common.save')}
        </Button>
      </div>
    </form>
  );
}
