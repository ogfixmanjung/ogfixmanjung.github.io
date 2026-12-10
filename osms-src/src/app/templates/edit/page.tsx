'use client';

import { ArrowLeft, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { ChecklistEditor, StaffPicker, fromDraft, toDraft } from '@/components/form-bits';
import { Button, Card, Field, Input, Loading, PageHeader, Segmented, Select, Textarea, Toggle, cx } from '@/components/ui';
import { useApp } from '@/lib/app';
import { must } from '@/lib/hooks';
import { sb } from '@/lib/supabase';
import type { AssignMode, DraftItem, Priority, Recurrence, TaskTemplate, TaskType } from '@/lib/types';

const KPI_KEYS = ['daily_checklist', 'weekly_stock', 'roster', 'supplier_return', 'supplier_statement', 'payroll'] as const;

export default function TemplateEditPage() {
  return (
    <Suspense fallback={<Loading />}>
      <TemplateEdit />
    </Suspense>
  );
}

const TYPES: TaskType[] = ['daily', 'weekly', 'monthly', 'individual', 'group', 'special', 'emergency'];

function TemplateEdit() {
  const { t, refs, refName, me, isOwner, isManager, toast, toastError } = useApp();
  const router = useRouter();
  const id = useSearchParams().get('id');
  const [loading, setLoading] = useState(Boolean(id));
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [f, setF] = useState({
    title: '',
    description: '',
    category_id: '',
    task_type: 'daily' as TaskType,
    priority: 'medium' as Priority,
    difficulty: 2,
    points: 10,
    estimated_minutes: '',
    checklist: [] as DraftItem[],
    requires_proof: false,
    requires_review: true,
    skip_off_days: true,
    anchor_payroll: false,
    kpi_key: '',
    assign_mode: 'individual' as AssignMode,
    assignee_ids: [] as string[],
    department_id: '',
    recurrence: 'daily' as Recurrence,
    recurrence_days: [] as number[],
    month_days: '1',
    due_time: '18:00',
    due_offset_days: 0,
    starts_on: '',
    ends_on: '',
    is_active: true,
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    if (!id) return;
    (async () => {
      try {
        const tpl = must(await sb().from('task_templates').select('*').eq('id', id).single()) as TaskTemplate;
        setF({
          title: tpl.title,
          description: tpl.description || '',
          category_id: tpl.category_id || '',
          task_type: tpl.task_type,
          priority: tpl.priority,
          difficulty: tpl.difficulty,
          points: tpl.points,
          estimated_minutes: tpl.estimated_minutes ? String(tpl.estimated_minutes) : '',
          checklist: toDraft(tpl.checklist),
          requires_proof: tpl.requires_proof,
          requires_review: tpl.requires_review,
          skip_off_days: tpl.skip_off_days,
          anchor_payroll: tpl.anchor === 'payroll_cutoff',
          kpi_key: tpl.kpi_key || '',
          assign_mode: tpl.assign_mode === 'department' ? 'individual' : tpl.assign_mode,
          assignee_ids: tpl.assignee_ids,
          department_id: tpl.department_id || '',
          recurrence: tpl.recurrence,
          recurrence_days: tpl.recurrence === 'monthly' ? [] : tpl.recurrence_days,
          month_days: tpl.recurrence === 'monthly' ? tpl.recurrence_days.join(', ') || '1' : '1',
          due_time: tpl.due_time.slice(0, 5),
          due_offset_days: tpl.due_offset_days,
          starts_on: tpl.starts_on || '',
          ends_on: tpl.ends_on || '',
          is_active: tpl.is_active,
        });
      } catch (e) {
        toastError(e);
      } finally {
        setLoading(false);
      }
    })();
  }, [id, toastError]);

  function parseMonthDays(): number[] | null {
    const nums = f.month_days
      .split(/[,\s]+/)
      .filter(Boolean)
      .map(Number);
    if (!nums.length || nums.some((n) => !Number.isInteger(n) || n < 1 || n > 31)) return null;
    return Array.from(new Set(nums)).sort((a, b) => a - b);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const err: Record<string, string> = {};
    if (f.title.trim().length < 2) err.title = t('common.required');
    if (f.assign_mode === 'individual' && !f.assignee_ids.length) err.assignees = t('taskForm.selectStaff');
    const anchored = f.recurrence === 'monthly' && f.anchor_payroll;
    const monthDays = f.recurrence === 'monthly' && !anchored ? parseMonthDays() : null;
    if (f.recurrence === 'monthly' && !anchored && !monthDays) err.month_days = '1–31';
    if (f.starts_on && f.ends_on && f.ends_on < f.starts_on) err.ends_on = '≥ ' + f.starts_on;
    setErrors(err);
    if (Object.keys(err).length) return;
    setBusy(true);
    const row = {
      title: f.title.trim(),
      description: f.description.trim() || null,
      category_id: f.category_id || null,
      task_type: f.task_type,
      priority: f.priority,
      difficulty: f.difficulty,
      points: Math.max(0, Math.min(1000, Math.round(f.points))),
      estimated_minutes: f.estimated_minutes ? Math.max(1, Math.round(Number(f.estimated_minutes))) : null,
      checklist: fromDraft(f.checklist),
      requires_proof: f.requires_proof,
      requires_review: f.requires_review,
      skip_off_days: f.skip_off_days,
      anchor: anchored ? 'payroll_cutoff' : null,
      kpi_key: f.kpi_key || null,
      assign_mode: f.assign_mode,
      assignee_ids: f.assign_mode === 'individual' ? f.assignee_ids : [],
      department_id: f.assign_mode === 'department' ? f.department_id : null,
      recurrence: f.recurrence,
      recurrence_days: f.recurrence === 'monthly' ? (anchored ? [] : monthDays!) : f.recurrence === 'none' ? [] : f.recurrence_days,
      due_time: f.due_time || '18:00',
      due_offset_days: Math.max(0, Math.min(31, Math.round(f.due_offset_days))),
      starts_on: f.starts_on || null,
      ends_on: f.ends_on || null,
      is_active: f.is_active,
    };
    try {
      if (id) must(await sb().from('task_templates').update(row).eq('id', id).select('id'));
      else must(await sb().from('task_templates').insert({ ...row, created_by: me!.id }).select('id'));
      // Jana terus tugasan hari ini bagi template berulang yang baharu / dikemas kini
      if (row.recurrence !== 'none' && row.is_active) await sb().rpc('generate_recurring_tasks');
      toast(t('common.saved'));
      router.push('/templates/');
    } catch (e2) {
      toastError(e2);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!id || !confirm(t('common.confirmDelete'))) return;
    try {
      must(await sb().from('task_templates').delete().eq('id', id).select('id'));
      toast(t('common.deleted'));
      router.push('/templates/');
    } catch (e) {
      toastError(e);
    }
  }

  if (!isManager) return <p className="text-sm text-neutral-500">{t('error.forbidden')}</p>;
  if (loading) return <Loading />;

  return (
    <form onSubmit={save} className="mx-auto max-w-3xl space-y-5" noValidate>
      <PageHeader
        back={
          <Link href="/templates/" className="mb-2 inline-flex items-center gap-1 text-sm text-neutral-500 hover:text-neutral-800">
            <ArrowLeft className="size-4" /> {t('common.back')}
          </Link>
        }
        title={id ? t('templates.edit') : t('templates.new')}
        action={
          id ? (
            <Button type="button" variant="ghost" onClick={remove} icon={<Trash2 className="size-4 text-red-500" />}>
              {t('common.delete')}
            </Button>
          ) : undefined
        }
      />

      <Card className="space-y-4">
        <Field label={t('taskForm.title')} htmlFor="title" required error={errors.title}>
          <Input id="title" value={f.title} maxLength={160} onChange={(e) => set('title', e.target.value)} />
        </Field>
        <Field label={t('taskForm.description')} htmlFor="desc">
          <Textarea id="desc" value={f.description} onChange={(e) => set('description', e.target.value)} />
        </Field>
      </Card>

      <Card className="space-y-4">
        <Field label={t('templates.recurrence')}>
          <Segmented
            value={f.recurrence}
            onChange={(v) => set('recurrence', v)}
            options={(['none', 'daily', 'weekly', 'monthly'] as Recurrence[]).map((r) => ({ value: r, label: t(`recurrence.${r}`) }))}
          />
        </Field>
        {(f.recurrence === 'daily' || f.recurrence === 'weekly') && (
          <Field label={t('templates.days')} hint={f.recurrence === 'daily' ? t('templates.daysHint') : undefined}>
            <div className="flex flex-wrap gap-1.5">
              {[1, 2, 3, 4, 5, 6, 0].map((d) => {
                const on = f.recurrence_days.includes(d);
                return (
                  <button
                    type="button"
                    key={d}
                    aria-pressed={on}
                    onClick={() => set('recurrence_days', on ? f.recurrence_days.filter((x) => x !== d) : [...f.recurrence_days, d])}
                    className={cx('h-10 w-12 rounded-xl text-sm font-medium ring-1 transition', on ? 'bg-brand-700 text-white ring-brand-700' : 'ring-neutral-200 dark:ring-neutral-700')}
                  >
                    {t(`dow.${d}` as 'dow.0')}
                  </button>
                );
              })}
            </div>
          </Field>
        )}
        {f.recurrence === 'monthly' && (
          <Toggle checked={f.anchor_payroll} onChange={(v) => set('anchor_payroll', v)} label={t('templates.anchorPayroll')} />
        )}
        {f.recurrence === 'monthly' && !f.anchor_payroll && (
          <Field label={t('templates.monthDays')} hint={t('templates.monthDaysHint')} error={errors.month_days} htmlFor="md">
            <Input id="md" value={f.month_days} onChange={(e) => set('month_days', e.target.value)} inputMode="numeric" />
          </Field>
        )}
        {f.recurrence !== 'none' && <Toggle checked={f.skip_off_days} onChange={(v) => set('skip_off_days', v)} label={t('templates.skipOffDays')} />}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('templates.dueTime')} htmlFor="due">
            <Input id="due" type="time" value={f.due_time} onChange={(e) => set('due_time', e.target.value)} />
          </Field>
          <Field label={t('templates.dueOffset')} htmlFor="off">
            <Input id="off" type="number" min={0} max={31} value={f.due_offset_days} onChange={(e) => set('due_offset_days', Number(e.target.value))} />
          </Field>
          {f.recurrence !== 'none' && (
            <>
              <Field label={`${t('templates.startsOn')} (${t('common.optional')})`} htmlFor="so">
                <Input id="so" type="date" value={f.starts_on} onChange={(e) => set('starts_on', e.target.value)} />
              </Field>
              <Field label={`${t('templates.endsOn')} (${t('common.optional')})`} htmlFor="eo" error={errors.ends_on}>
                <Input id="eo" type="date" value={f.ends_on} onChange={(e) => set('ends_on', e.target.value)} />
              </Field>
            </>
          )}
        </div>
      </Card>

      <Card className="space-y-4">
        <Field label={t('templates.assignMode')}>
          <Segmented
            value={f.assign_mode}
            onChange={(v) => set('assign_mode', v)}
            options={(isOwner ? (['individual', 'all'] as AssignMode[]) : (['individual'] as AssignMode[])).map((m) => ({ value: m, label: t(`assignMode.${m}`) }))}
          />
        </Field>
        {f.assign_mode === 'individual' && (
          <Field label={t('taskForm.assignTo')} error={errors.assignees}>
            <StaffPicker value={f.assignee_ids} onChange={(v) => set('assignee_ids', v)} />
          </Field>
        )}
      </Card>

      <Card className="grid gap-4 sm:grid-cols-2">
        <Field label={t('taskForm.category')} htmlFor="cat">
          <Select id="cat" value={f.category_id} onChange={(e) => set('category_id', e.target.value)}>
            <option value="">—</option>
            {refs.categories
              .filter((c) => c.is_active || c.id === f.category_id)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {refName(c)}
                </option>
              ))}
          </Select>
        </Field>
        <Field label={t('taskForm.type')} htmlFor="type">
          <Select id="type" value={f.task_type} onChange={(e) => set('task_type', e.target.value as TaskType)}>
            {TYPES.map((x) => (
              <option key={x} value={x}>
                {t(`type.${x}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('taskForm.priority')} htmlFor="prio">
          <Select id="prio" value={f.priority} onChange={(e) => set('priority', e.target.value as Priority)}>
            {(['low', 'medium', 'high', 'urgent'] as Priority[]).map((x) => (
              <option key={x} value={x}>
                {t(`priority.${x}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('taskForm.difficulty')} htmlFor="diff">
          <Select id="diff" value={f.difficulty} onChange={(e) => set('difficulty', Number(e.target.value))}>
            {[1, 2, 3].map((x) => (
              <option key={x} value={x}>
                {t(`difficulty.${x}` as 'difficulty.1')}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('taskForm.points')} htmlFor="pts">
          <Input id="pts" type="number" min={0} max={1000} value={f.points} onChange={(e) => set('points', Number(e.target.value))} />
        </Field>
        <Field label={t('taskForm.estimate')} htmlFor="est">
          <Input id="est" type="number" min={1} value={f.estimated_minutes} onChange={(e) => set('estimated_minutes', e.target.value)} />
        </Field>
      </Card>

      <Card className="space-y-4">
        <Field label={t('taskForm.checklist')}>
          <ChecklistEditor items={f.checklist} onChange={(v) => set('checklist', v)} />
        </Field>
        <Toggle checked={f.requires_proof} onChange={(v) => set('requires_proof', v)} label={t('taskForm.requiresProof')} />
        <Toggle checked={f.requires_review} onChange={(v) => set('requires_review', v)} label={t('taskForm.requiresReview')} />
        <Field label={`${t('templates.kpiKey')} (${t('common.optional')})`} hint={t('templates.kpiKeyHint')} htmlFor="kpi">
          <Select id="kpi" value={f.kpi_key} onChange={(e) => set('kpi_key', e.target.value)}>
            <option value="">—</option>
            {KPI_KEYS.map((k) => (
              <option key={k} value={k}>
                {t(`kpi.${k}` as 'kpi.payroll')}
              </option>
            ))}
          </Select>
        </Field>
        <Toggle checked={f.is_active} onChange={(v) => set('is_active', v)} label={t('templates.active')} />
      </Card>

      <div className="sticky bottom-20 z-10 flex justify-end gap-2 lg:bottom-4">
        <Button type="button" variant="secondary" onClick={() => router.back()}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" size="lg" loading={busy} className="shadow-lg">
          {t('common.save')}
        </Button>
      </div>
    </form>
  );
}
