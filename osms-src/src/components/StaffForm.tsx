'use client';

import { useState } from 'react';
import { useApp } from '@/lib/app';
import { must } from '@/lib/hooks';
import { sb } from '@/lib/supabase';
import type { EmploymentStatus, EmploymentType, Role, Staff } from '@/lib/types';
import { Button, Card, Field, Input, Select, Textarea, cx } from './ui';

interface Props {
  staff?: Staff;
  departmentIds?: { id: string; primary: boolean }[];
  onSaved: (id: string) => void;
  onCancel: () => void;
}

const ROLES: Role[] = ['staff', 'supervisor', 'owner'];
const STATUSES: EmploymentStatus[] = ['active', 'on_leave', 'inactive', 'resigned'];
const TYPES: EmploymentType[] = ['full_time', 'part_time', 'contract', 'intern'];

export function StaffForm({ staff, departmentIds = [], onSaved, onCancel }: Props) {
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
    departments: departmentIds,
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const supervisors = refs.directory.filter((d) => (d.role === 'supervisor' || d.role === 'owner') && d.id !== staff?.id && d.employment_status !== 'resigned');

  function toggleDept(id: string) {
    const has = f.departments.find((d) => d.id === id);
    if (has) set('departments', f.departments.filter((d) => d.id !== id));
    else set('departments', [...f.departments, { id, primary: f.departments.length === 0 }]);
  }

  function setPrimary(id: string) {
    set(
      'departments',
      f.departments.map((d) => ({ ...d, primary: d.id === id })),
    );
  }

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
      // Jabatan: buang yang tidak dipilih, kemudian simpan pilihan semasa
      const keep = f.departments.map((d) => d.id);
      const del = c.from('staff_departments').delete().eq('staff_id', id!);
      must(await (keep.length ? del.not('department_id', 'in', `(${keep.join(',')})`) : del).select('staff_id'));
      if (f.departments.length) {
        const hasPrimary = f.departments.some((d) => d.primary);
        must(
          await c
            .from('staff_departments')
            .upsert(f.departments.map((d, i) => ({ staff_id: id!, department_id: d.id, is_primary: hasPrimary ? d.primary : i === 0 })))
            .select('staff_id'),
        );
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
            {ROLES.map((r) => (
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
        <Field label={t('staff.supervisor')} htmlFor="sup">
          <Select id="sup" value={f.supervisor_id} onChange={(e) => set('supervisor_id', e.target.value)}>
            <option value="">—</option>
            {supervisors.map((s) => (
              <option key={s.id} value={s.id}>
                {s.full_name} ({t(`role.${s.role}`)})
              </option>
            ))}
          </Select>
        </Field>
        <div className="sm:col-span-2">
          <Field label={t('staff.departments')}>
            <div className="flex flex-wrap gap-2">
              {refs.departments
                .filter((d) => d.is_active || f.departments.some((x) => x.id === d.id))
                .map((d) => {
                  const sel = f.departments.find((x) => x.id === d.id);
                  return (
                    <span key={d.id} className={cx('inline-flex items-center overflow-hidden rounded-full ring-1', sel ? 'ring-brand-600' : 'ring-neutral-200 dark:ring-neutral-700')}>
                      <button type="button" onClick={() => toggleDept(d.id)} aria-pressed={Boolean(sel)} className={cx('px-3 py-1.5 text-sm', sel && 'bg-brand-700 font-medium text-white')}>
                        {refName(d)}
                      </button>
                      {sel && (
                        <button
                          type="button"
                          onClick={() => setPrimary(d.id)}
                          className={cx('border-l border-white/30 px-2 py-1.5 text-xs', sel.primary ? 'bg-brand-900 text-white' : 'bg-brand-600 text-white/80')}
                          title={t('staff.primary')}
                        >
                          {sel.primary ? `★ ${t('staff.primary')}` : '☆'}
                        </button>
                      )}
                    </span>
                  );
                })}
            </div>
          </Field>
        </div>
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
