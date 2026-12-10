'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { ChecklistEditor, StaffPicker, fromDraft, toDraft } from '@/components/form-bits';
import { Button, Card, Field, Input, Loading, PageHeader, Select, Textarea, Toggle } from '@/components/ui';
import { useApp } from '@/lib/app';
import { isoToKl, klToday, klToIso } from '@/lib/format';
import { must } from '@/lib/hooks';
import { sb } from '@/lib/supabase';
import type { DraftItem, Priority, Task, TaskTemplate, TaskType } from '@/lib/types';

export default function NewTaskPage() {
  return (
    <Suspense fallback={<Loading />}>
      <TaskForm />
    </Suspense>
  );
}

const TYPES: TaskType[] = ['individual', 'daily', 'weekly', 'monthly', 'group', 'special', 'emergency'];
const PRIORITIES: Priority[] = ['low', 'medium', 'high', 'urgent'];

interface FormState {
  title: string;
  description: string;
  assignees: string[];
  category_id: string;
  task_type: TaskType;
  priority: Priority;
  difficulty: number;
  points: number;
  estimated_minutes: string;
  assigned_date: string;
  due_date: string;
  due_time: string;
  checklist: DraftItem[];
  requires_review: boolean;
  requires_proof: boolean;
  admin_note: string;
  save_template: boolean;
  template_id: string;
}

const blank = (): FormState => ({
  title: '',
  description: '',
  assignees: [],
  category_id: '',
  task_type: 'individual',
  priority: 'medium',
  difficulty: 2,
  points: 10,
  estimated_minutes: '',
  assigned_date: klToday(),
  due_date: klToday(),
  due_time: '18:00',
  checklist: [],
  requires_proof: false,
  requires_review: true,
  admin_note: '',
  save_template: false,
  template_id: '',
});

function TaskForm() {
  const { t, refs, refName, me, toast, toastError, isManager } = useApp();
  const router = useRouter();
  const params = useSearchParams();
  const editId = params.get('id');
  const presetTemplate = params.get('template');
  const presetStaff = params.get('staff');
  const [f, setF] = useState<FormState>(blank);
  const [templates, setTemplates] = useState<TaskTemplate[]>([]);
  const [loading, setLoading] = useState(Boolean(editId));
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    sb()
      .from('task_templates')
      .select('*')
      .eq('is_active', true)
      .order('title')
      .then(({ data }) => {
        const list = (data as TaskTemplate[]) || [];
        setTemplates(list);
        if (presetTemplate && !editId) {
          const tpl = list.find((x) => x.id === presetTemplate);
          if (tpl) applyTemplate(tpl);
        }
      });
    if (presetStaff && !editId) setF((x) => ({ ...x, assignees: [presetStaff] }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!editId) return;
    (async () => {
      try {
        const task = must(await sb().from('tasks').select('*').eq('id', editId).single()) as Task;
        const due = task.due_at ? isoToKl(task.due_at) : null;
        setF({
          ...blank(),
          title: task.title,
          description: task.description || '',
          assignees: [task.assignee_id],
          category_id: task.category_id || '',
          task_type: task.task_type,
          priority: task.priority,
          difficulty: task.difficulty,
          points: task.points,
          estimated_minutes: task.estimated_minutes ? String(task.estimated_minutes) : '',
          assigned_date: task.assigned_date,
          due_date: due?.date || '',
          due_time: due?.time || '',
          checklist: toDraft(task.checklist),
          requires_proof: task.requires_proof,
          requires_review: task.requires_review,
          admin_note: task.admin_note || '',
        });
      } catch (e) {
        toastError(e);
      } finally {
        setLoading(false);
      }
    })();
  }, [editId, toastError]);

  function applyTemplate(tpl: TaskTemplate) {
    setF((x) => ({
      ...x,
      template_id: tpl.id,
      title: tpl.title,
      description: tpl.description || '',
      category_id: tpl.category_id || '',
      task_type: tpl.task_type === 'idle' || tpl.task_type === 'sop' ? 'individual' : tpl.task_type,
      priority: tpl.priority,
      difficulty: tpl.difficulty,
      points: tpl.points,
      estimated_minutes: tpl.estimated_minutes ? String(tpl.estimated_minutes) : '',
      checklist: toDraft(tpl.checklist),
      requires_proof: tpl.requires_proof,
      requires_review: tpl.requires_review,
      due_time: tpl.due_time?.slice(0, 5) || x.due_time,
      assignees: x.assignees.length ? x.assignees : tpl.assign_mode === 'individual' ? tpl.assignee_ids : x.assignees,
    }));
  }

  function validate() {
    const e: Record<string, string> = {};
    if (f.title.trim().length < 2) e.title = t('common.required');
    if (!f.assignees.length) e.assignees = t('taskForm.selectStaff');
    if (f.points < 0 || f.points > 1000 || !Number.isFinite(f.points)) e.points = '0–1000';
    if (f.due_date && f.due_date < f.assigned_date) e.due_date = `≥ ${f.assigned_date.split('-').reverse().join('/')}`;
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!validate()) return;
    setBusy(true);
    const base = {
      title: f.title.trim(),
      description: f.description.trim() || null,
      category_id: f.category_id || null,
      priority: f.priority,
      difficulty: f.difficulty,
      points: Math.round(f.points),
      estimated_minutes: f.estimated_minutes ? Math.max(1, Math.round(Number(f.estimated_minutes))) : null,
      assigned_date: f.assigned_date,
      due_at: f.due_date ? klToIso(f.due_date, f.due_time || '23:59') : null,
      requires_proof: f.requires_proof,
      requires_review: f.requires_review,
      admin_note: f.admin_note.trim() || null,
    };
    try {
      const c = sb();
      if (editId) {
        const prev = must(await c.from('tasks').select('checklist').eq('id', editId).single()) as Pick<Task, 'checklist'>;
        // Kekalkan status tanda bagi item yang sama
        const checklist = fromDraft(f.checklist).map((d) => {
          const p = prev.checklist.find((x) => x.text === d.text && (x.kind || 'item') === (d.kind || 'item'));
          return p ? { ...p, conditional: !!d.conditional } : d;
        });
        must(await c.from('tasks').update({ ...base, task_type: f.task_type, assignee_id: f.assignees[0], checklist }).eq('id', editId).select('id'));
        toast(t('common.saved'));
        router.push(`/tasks/view/?id=${editId}`);
        return;
      }
      const group = f.assignees.length > 1 ? crypto.randomUUID() : null;
      const type: TaskType = f.assignees.length > 1 && f.task_type === 'individual' ? 'group' : f.task_type;
      const rows = f.assignees.map((assignee_id) => ({
        ...base,
        task_type: type,
        assignee_id,
        group_id: group,
        template_id: f.template_id || null,
        checklist: fromDraft(f.checklist),
      }));
      const created = must(await c.from('tasks').insert(rows).select('id')) as { id: string }[];
      if (f.save_template && !f.template_id) {
        await c.from('task_templates').insert({
          title: base.title,
          description: base.description,
          category_id: base.category_id,
          task_type: type,
          priority: base.priority,
          difficulty: base.difficulty,
          points: base.points,
          estimated_minutes: base.estimated_minutes,
          checklist: fromDraft(f.checklist),
          requires_proof: base.requires_proof,
          requires_review: base.requires_review,
          assign_mode: 'individual',
          assignee_ids: f.assignees,
          recurrence: 'none',
          due_time: f.due_time || '18:00',
          created_by: me!.id,
        });
      }
      toast(created.length > 1 ? t('taskForm.createdMany', { n: created.length }) : t('taskForm.created'));
      router.push(created.length === 1 ? `/tasks/view/?id=${created[0].id}` : '/tasks/');
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  if (!isManager) return <p className="text-sm text-neutral-500">{t('error.forbidden')}</p>;
  if (loading) return <Loading />;

  return (
    <form onSubmit={submit} className="mx-auto max-w-3xl space-y-5" noValidate>
      <PageHeader
        back={
          <Link href={editId ? `/tasks/view/?id=${editId}` : '/tasks/'} className="mb-2 inline-flex items-center gap-1 text-sm text-neutral-500 hover:text-neutral-800">
            <ArrowLeft className="size-4" /> {t('common.back')}
          </Link>
        }
        title={editId ? t('taskForm.editTitle') : t('taskForm.newTitle')}
      />

      {!editId && templates.length > 0 && (
        <Card>
          <Field label={t('taskForm.fromTemplate')} htmlFor="tpl">
            <Select
              id="tpl"
              value={f.template_id}
              onChange={(e) => {
                const tpl = templates.find((x) => x.id === e.target.value);
                if (tpl) applyTemplate(tpl);
                else set('template_id', '');
              }}
            >
              <option value="">{t('taskForm.noTemplate')}</option>
              {templates.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}
                </option>
              ))}
            </Select>
          </Field>
        </Card>
      )}

      <Card className="space-y-4">
        <Field label={t('taskForm.title')} htmlFor="title" required error={errors.title}>
          <Input id="title" value={f.title} maxLength={160} onChange={(e) => set('title', e.target.value)} />
        </Field>
        <Field label={t('taskForm.description')} htmlFor="desc">
          <Textarea id="desc" value={f.description} onChange={(e) => set('description', e.target.value)} />
        </Field>
        <Field label={t('taskForm.assignTo')} required error={errors.assignees} hint={editId ? undefined : t('taskForm.assignHint')}>
          <StaffPicker value={f.assignees} onChange={(v) => set('assignees', v)} multiple={!editId} />
        </Field>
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
            {PRIORITIES.map((x) => (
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
        <Field label={t('taskForm.points')} htmlFor="pts" error={errors.points}>
          <Input id="pts" type="number" inputMode="numeric" min={0} max={1000} value={f.points} onChange={(e) => set('points', Number(e.target.value))} />
        </Field>
        <Field label={t('taskForm.estimate')} htmlFor="est">
          <Input id="est" type="number" inputMode="numeric" min={1} value={f.estimated_minutes} onChange={(e) => set('estimated_minutes', e.target.value)} />
        </Field>
        <Field label={t('taskForm.assignedDate')} htmlFor="ad">
          <Input id="ad" type="date" value={f.assigned_date} onChange={(e) => set('assigned_date', e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('taskForm.dueDate')} htmlFor="dd" error={errors.due_date}>
            <Input id="dd" type="date" value={f.due_date} onChange={(e) => set('due_date', e.target.value)} />
          </Field>
          <Field label={t('taskForm.dueTime')} htmlFor="dt">
            <Input id="dt" type="time" value={f.due_time} onChange={(e) => set('due_time', e.target.value)} />
          </Field>
        </div>
      </Card>

      <Card className="space-y-4">
        <Field label={t('taskForm.checklist')}>
          <ChecklistEditor items={f.checklist} onChange={(v) => set('checklist', v)} />
        </Field>
        <Toggle checked={f.requires_proof} onChange={(v) => set('requires_proof', v)} label={t('taskForm.requiresProof')} />
        <Toggle checked={f.requires_review} onChange={(v) => set('requires_review', v)} label={t('taskForm.requiresReview')} />
        <Field label={t('taskForm.adminNote')} htmlFor="an">
          <Textarea id="an" value={f.admin_note} onChange={(e) => set('admin_note', e.target.value)} className="min-h-16" />
        </Field>
        {!editId && !f.template_id && <Toggle checked={f.save_template} onChange={(v) => set('save_template', v)} label={t('taskForm.saveAsTemplate')} />}
      </Card>

      <div className="sticky bottom-20 z-10 flex justify-end gap-2 lg:bottom-4">
        <Button type="button" variant="secondary" onClick={() => router.back()}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" loading={busy} size="lg" className="shadow-lg">
          {busy ? t('common.saving') : editId ? t('common.save') : f.assignees.length > 1 ? t('taskForm.assignMany', { n: f.assignees.length }) : t('taskForm.assign')}
        </Button>
      </div>
    </form>
  );
}
