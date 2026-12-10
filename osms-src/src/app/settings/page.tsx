'use client';

import { Pencil, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, PageHeader, SectionTitle, Segmented, Select, Textarea, Toggle } from '@/components/ui';
import { useApp } from '@/lib/app';
import { fmtDateTime } from '@/lib/format';
import { must, useAsync } from '@/lib/hooks';
import { sb } from '@/lib/supabase';
import { StaffPicker } from '@/components/form-bits';
import type { Branch, IdleTask, RefItem, Settings } from '@/lib/types';

type Tab = 'general' | 'payroll' | 'idle' | 'positions' | 'categories' | 'branches' | 'audit';

export default function SettingsPage() {
  const { t, isOwner } = useApp();
  const [tab, setTab] = useState<Tab>('general');
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('tab');
    if (q === 'payroll' || q === 'idle') setTab(q);
  }, []);
  if (!isOwner) return <p className="text-sm text-neutral-500">{t('error.forbidden')}</p>;
  return (
    <div className="space-y-5">
      <PageHeader title={t('settings.title')} />
      <Segmented
        value={tab}
        onChange={setTab}
        className="max-w-full"
        options={[
          { value: 'general', label: t('settings.company') },
          { value: 'payroll', label: t('nav.payroll') },
          { value: 'idle', label: t('idle.title') },
          { value: 'positions', label: t('settings.positions') },
          { value: 'categories', label: t('settings.categories') },
          { value: 'branches', label: t('settings.branches') },
          { value: 'audit', label: t('settings.audit') },
        ]}
      />
      {tab === 'general' && <General />}
      {tab === 'payroll' && <PayrollSettings />}
      {tab === 'idle' && <IdleTasks />}
      {tab === 'positions' && <RefList table="positions" />}
      {tab === 'categories' && <RefList table="task_categories" withColor />}
      {tab === 'branches' && <Branches />}
      {tab === 'audit' && <Audit />}
    </div>
  );
}

function General() {
  const { t, settings, toast, toastError, reloadMe } = useApp();
  const [s, setS] = useState<Settings>(settings);
  const [busy, setBusy] = useState(false);
  useEffect(() => setS(settings), [settings]);

  async function save() {
    setBusy(true);
    try {
      const rows = (['company', 'locale', 'tasks'] as const).map((key) => ({ key, value: s[key] }));
      must(await sb().from('app_settings').upsert(rows).select('key'));
      await reloadMe();
      toast(t('common.saved'));
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-2xl space-y-4">
      <Card className="space-y-4">
        <SectionTitle>{t('settings.company')}</SectionTitle>
        <Field label={t('settings.companyName')} htmlFor="cn">
          <Input id="cn" value={s.company.name} onChange={(e) => setS({ ...s, company: { ...s.company, name: e.target.value } })} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('settings.defaultLanguage')} htmlFor="dl">
            <Select id="dl" value={s.locale.default_language} onChange={(e) => setS({ ...s, locale: { ...s.locale, default_language: e.target.value as 'ms' | 'en' } })}>
              <option value="ms">Bahasa Melayu</option>
              <option value="en">English</option>
            </Select>
          </Field>
          <Field label={t('settings.timeFormat')} htmlFor="tf">
            <Select id="tf" value={s.locale.time_format} onChange={(e) => setS({ ...s, locale: { ...s.locale, time_format: e.target.value as '12h' | '24h' } })}>
              <option value="24h">{t('settings.time24')}</option>
              <option value="12h">{t('settings.time12')}</option>
            </Select>
          </Field>
        </div>
        <p className="text-xs text-neutral-500">Asia/Kuala_Lumpur · DD/MM/YYYY · RM</p>
      </Card>
      <Card className="space-y-2">
        <SectionTitle>{t('settings.taskRules')}</SectionTitle>
        <Toggle checked={s.tasks.require_checklist_complete} onChange={(v) => setS({ ...s, tasks: { ...s.tasks, require_checklist_complete: v } })} label={t('settings.requireChecklist')} />
      </Card>
      <div className="flex justify-end">
        <Button onClick={save} loading={busy} size="lg">
          {t('common.save')}
        </Button>
      </div>
    </div>
  );
}

function RefList({ table, withColor }: { table: 'departments' | 'positions' | 'task_categories'; withColor?: boolean }) {
  const { t, toast, toastError, reloadRefs } = useApp();
  const [edit, setEdit] = useState<Partial<RefItem> | null>(null);
  const [busy, setBusy] = useState(false);
  const { data, loading, reload } = useAsync(async () => must(await sb().from(table).select('*').order('sort_order').order('name')) as RefItem[], [table]);

  async function save() {
    if (!edit?.name?.trim()) return;
    setBusy(true);
    const row: Record<string, unknown> = {
      name: edit.name.trim(),
      name_en: edit.name_en?.trim() || null,
      sort_order: Number(edit.sort_order) || 0,
      is_active: edit.is_active ?? true,
    };
    if (withColor) row.color = edit.color || null;
    try {
      if (edit.id) must(await sb().from(table).update(row).eq('id', edit.id).select('id'));
      else must(await sb().from(table).insert(row).select('id'));
      setEdit(null);
      await Promise.all([reload(), reloadRefs()]);
      toast(t('common.saved'));
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) return <Loading />;
  return (
    <Card className="max-w-2xl">
      <SectionTitle
        action={
          <Button size="sm" onClick={() => setEdit({ is_active: true, sort_order: (data?.length || 0) + 1, color: '#123E30' })} icon={<Plus className="size-4" />}>
            {t('settings.addNew')}
          </Button>
        }
      >
        {t(table === 'departments' ? 'settings.departments' : table === 'positions' ? 'settings.positions' : 'settings.categories')}
      </SectionTitle>
      <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
        {(data || []).map((r) => (
          <li key={r.id} className="flex items-center gap-3 py-2.5">
            {withColor && <span className="size-3 rounded-full" style={{ background: r.color || '#999' }} />}
            <div className="min-w-0 flex-1">
              <p className="font-medium">{r.name}</p>
              {r.name_en && <p className="text-xs text-neutral-500">{r.name_en}</p>}
            </div>
            {!r.is_active && <Badge>{t('common.inactive')}</Badge>}
            <button onClick={() => setEdit(r)} className="rounded-lg p-2 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800" aria-label={t('common.edit')}>
              <Pencil className="size-4" />
            </button>
          </li>
        ))}
      </ul>
      <Modal
        open={edit !== null}
        onClose={() => setEdit(null)}
        title={edit?.id ? t('common.edit') : t('settings.addNew')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEdit(null)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={save} loading={busy} disabled={!edit?.name?.trim()}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <Field label={t('common.name')} htmlFor="rn" required>
          <Input id="rn" value={edit?.name || ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} autoFocus />
        </Field>
        <Field label={t('common.nameEn')} htmlFor="ren">
          <Input id="ren" value={edit?.name_en || ''} onChange={(e) => setEdit({ ...edit, name_en: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="#" htmlFor="so">
            <Input id="so" type="number" value={edit?.sort_order ?? 0} onChange={(e) => setEdit({ ...edit, sort_order: Number(e.target.value) })} />
          </Field>
          {withColor && (
            <Field label={t('settings.color')} htmlFor="col">
              <Input id="col" type="color" value={edit?.color || '#123E30'} onChange={(e) => setEdit({ ...edit, color: e.target.value })} className="p-1" />
            </Field>
          )}
        </div>
        <Toggle checked={edit?.is_active ?? true} onChange={(v) => setEdit({ ...edit, is_active: v })} label={t('common.active')} />
      </Modal>
    </Card>
  );
}

function Branches() {
  const { t, toast, toastError, reloadRefs, refs } = useApp();
  const [edit, setEdit] = useState<Partial<Branch> | null>(null);
  const [busy, setBusy] = useState(false);
  const { data, loading, reload } = useAsync(async () => must(await sb().from('branches').select('*').order('name')) as Branch[], []);
  const managers = refs.directory.filter((d) => d.role !== 'staff');

  async function save() {
    if (!edit?.name?.trim() || !edit.code?.trim()) return;
    setBusy(true);
    const row = {
      code: edit.code.trim().toUpperCase(),
      name: edit.name.trim(),
      address: edit.address?.trim() || null,
      phone: edit.phone?.trim() || null,
      manager_id: edit.manager_id || null,
      is_active: edit.is_active ?? true,
    };
    try {
      if (edit.id) must(await sb().from('branches').update(row).eq('id', edit.id).select('id'));
      else must(await sb().from('branches').insert(row).select('id'));
      setEdit(null);
      await Promise.all([reload(), reloadRefs()]);
      toast(t('common.saved'));
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) return <Loading />;
  return (
    <Card className="max-w-2xl">
      <SectionTitle
        action={
          <Button size="sm" onClick={() => setEdit({ is_active: true })} icon={<Plus className="size-4" />}>
            {t('settings.addNew')}
          </Button>
        }
      >
        {t('settings.branches')}
      </SectionTitle>
      <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
        {(data || []).map((b) => (
          <li key={b.id} className="flex items-center gap-3 py-2.5">
            <Badge tone="brand">{b.code}</Badge>
            <div className="min-w-0 flex-1">
              <p className="font-medium">{b.name}</p>
              {b.address && <p className="text-xs text-neutral-500">{b.address}</p>}
            </div>
            {!b.is_active && <Badge>{t('common.inactive')}</Badge>}
            <button onClick={() => setEdit(b)} className="rounded-lg p-2 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800" aria-label={t('common.edit')}>
              <Pencil className="size-4" />
            </button>
          </li>
        ))}
      </ul>
      <Modal
        open={edit !== null}
        onClose={() => setEdit(null)}
        title={edit?.id ? t('common.edit') : t('settings.addNew')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEdit(null)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={save} loading={busy} disabled={!edit?.name?.trim() || !edit?.code?.trim()}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-3 gap-3">
          <Field label={t('settings.branchCode')} htmlFor="bc" required>
            <Input id="bc" value={edit?.code || ''} maxLength={20} onChange={(e) => setEdit({ ...edit, code: e.target.value })} />
          </Field>
          <div className="col-span-2">
            <Field label={t('common.name')} htmlFor="bn" required>
              <Input id="bn" value={edit?.name || ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </Field>
          </div>
        </div>
        <Field label={t('settings.address')} htmlFor="ba">
          <Input id="ba" value={edit?.address || ''} onChange={(e) => setEdit({ ...edit, address: e.target.value })} />
        </Field>
        <Field label={t('staff.phone')} htmlFor="bp">
          <Input id="bp" value={edit?.phone || ''} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} />
        </Field>
        <Field label={t('settings.manager')} htmlFor="bm">
          <Select id="bm" value={edit?.manager_id || ''} onChange={(e) => setEdit({ ...edit, manager_id: e.target.value })}>
            <option value="">—</option>
            {managers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.full_name}
              </option>
            ))}
          </Select>
        </Field>
        <Toggle checked={edit?.is_active ?? true} onChange={(v) => setEdit({ ...edit, is_active: v })} label={t('common.active')} />
      </Modal>
    </Card>
  );
}

interface AuditRow {
  id: number;
  actor_id: string | null;
  table_name: string;
  record_id: string | null;
  action: string;
  created_at: string;
  new_data: Record<string, unknown> | null;
  old_data: Record<string, unknown> | null;
}

function Audit() {
  const { t, staffName, timeFormat, lang } = useApp();
  const { data, loading } = useAsync(
    async () => must(await sb().from('audit_log').select('id, actor_id, table_name, record_id, action, created_at, new_data, old_data').order('created_at', { ascending: false }).limit(100)) as AuditRow[],
    [],
  );
  if (loading && !data) return <Loading />;
  return (
    <Card>
      <SectionTitle>{t('settings.audit')}</SectionTitle>
      <p className="-mt-2 mb-3 text-xs text-neutral-500">{t('settings.auditHint')}</p>
      <div className="-mx-2 overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="text-left text-xs text-neutral-500">
              <th className="px-2 py-2 font-medium">#</th>
              <th className="px-2 py-2 font-medium">{t('dash.staffMember')}</th>
              <th className="px-2 py-2 font-medium">{t('settings.table')}</th>
              <th className="px-2 py-2 font-medium">{t('settings.action')}</th>
              <th className="px-2 py-2 font-medium">{t('settings.record')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {(data || []).map((r) => {
              const label = (r.new_data?.title || r.new_data?.full_name || r.new_data?.name || r.old_data?.title || r.old_data?.full_name || r.old_data?.name || r.record_id) as string;
              const changed =
                r.action === 'update' && r.new_data && r.old_data
                  ? Object.keys(r.new_data).filter((k) => k !== 'updated_at' && JSON.stringify(r.new_data![k]) !== JSON.stringify(r.old_data![k]))
                  : [];
              return (
                <tr key={r.id} className="align-top">
                  <td className="px-2 py-2 text-xs whitespace-nowrap text-neutral-500">{fmtDateTime(r.created_at, timeFormat, lang)}</td>
                  <td className="px-2 py-2">{r.actor_id ? staffName(r.actor_id) : t('settings.system')}</td>
                  <td className="px-2 py-2 font-mono text-xs">{r.table_name}</td>
                  <td className="px-2 py-2">
                    <Badge tone={r.action === 'delete' ? 'red' : r.action === 'insert' ? 'green' : 'blue'}>{r.action}</Badge>
                    {changed.length > 0 && <p className="mt-1 font-mono text-[11px] text-neutral-500">{changed.slice(0, 6).join(', ')}</p>}
                  </td>
                  <td className="max-w-56 truncate px-2 py-2">{label}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function PayrollSettings() {
  const { t, settings, toast, toastError, loadSettings } = useApp();
  const [day, setDay] = useState<string>(settings.payroll?.cutoff_day == null ? '' : String(settings.payroll.cutoff_day));
  const [submitDays, setSubmitDays] = useState(String(settings.payroll?.submit_days ?? 3));
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      const d = day === '' ? null : Math.min(31, Math.max(0, Math.round(Number(day))));
      const sd = Math.min(15, Math.max(0, Math.round(Number(submitDays) || 0)));
      must(await sb().from('app_settings').upsert({ key: 'payroll', value: { cutoff_day: d, submit_days: sd } }).select('key'));
      await loadSettings();
      toast(t('common.saved'));
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="max-w-2xl space-y-4">
      <SectionTitle>{t('nav.payroll')}</SectionTitle>
      <Field label={t('settings.cutoffDay')} hint={t('settings.cutoffDayHint')} htmlFor="cod">
        <Select id="cod" value={day} onChange={(e) => setDay(e.target.value)} className="w-auto">
          <option value="">{t('settings.notSet')}</option>
          <option value="0">{t('payroll.lastDay')}</option>
          {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t('settings.submitDays')} hint={t('settings.submitDaysHint')} htmlFor="sdd">
        <Input id="sdd" type="number" min={0} max={15} value={submitDays} onChange={(e) => setSubmitDays(e.target.value)} className="w-28" />
      </Field>
      <p className="text-xs text-neutral-500">{t('settings.payrollNote')}</p>
      <div className="flex justify-end">
        <Button onClick={save} loading={busy}>
          {t('common.save')}
        </Button>
      </div>
    </Card>
  );
}

function IdleTasks() {
  const { t, staffName, toastError } = useApp();
  const [edit, setEdit] = useState<IdleTask | 'new' | null>(null);
  const [form, setForm] = useState({ title: '', description: '', assignee_ids: [] as string[], sort_order: 0, is_active: true });
  const [busy, setBusy] = useState(false);
  const { data, loading, reload } = useAsync(async () => (must(await sb().from('idle_tasks').select('*').order('sort_order').order('title')) as IdleTask[]) || [], []);

  function open(x: IdleTask | 'new') {
    setEdit(x);
    setForm(
      x === 'new'
        ? { title: '', description: '', assignee_ids: [], sort_order: (data?.length || 0) + 1, is_active: true }
        : { title: x.title, description: x.description || '', assignee_ids: x.assignee_ids, sort_order: x.sort_order, is_active: x.is_active },
    );
  }

  async function save() {
    setBusy(true);
    try {
      const row = { title: form.title.trim(), description: form.description.trim() || null, assignee_ids: form.assignee_ids, sort_order: form.sort_order, is_active: form.is_active };
      if (edit === 'new') must(await sb().from('idle_tasks').insert(row).select('id'));
      else if (edit) must(await sb().from('idle_tasks').update(row).eq('id', edit.id).select('id'));
      setEdit(null);
      reload();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!edit || edit === 'new' || !confirm(t('common.confirmDelete'))) return;
    try {
      must(await sb().from('idle_tasks').delete().eq('id', edit.id).select('id'));
      setEdit(null);
      reload();
    } catch (e) {
      toastError(e);
    }
  }

  if (loading && !data) return <Loading />;
  return (
    <div className="max-w-2xl space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-neutral-500">{t('idle.settingsHint')}</p>
        <Button icon={<Plus className="size-4" />} onClick={() => open('new')}>
          {t('common.add')}
        </Button>
      </div>
      {!data?.length ? (
        <Card>
          <Empty title={t('idle.empty')} />
        </Card>
      ) : (
        <Card className="divide-y divide-neutral-100 p-0 sm:p-0 dark:divide-neutral-800">
          {data.map((x) => (
            <button key={x.id} type="button" onClick={() => open(x)} className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-neutral-50 dark:hover:bg-neutral-800/50">
              <div>
                <p className="font-medium">{x.title}</p>
                <p className="text-xs text-neutral-500">{x.assignee_ids.length ? x.assignee_ids.map(staffName).join(', ') : t('idle.everyone')}</p>
              </div>
              {!x.is_active && <Badge>{t('common.inactive')}</Badge>}
            </button>
          ))}
        </Card>
      )}
      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit === 'new' ? t('common.add') : t('common.edit')}
        footer={
          <>
            {edit && edit !== 'new' && (
              <Button variant="ghost" onClick={remove}>
                {t('common.delete')}
              </Button>
            )}
            <Button variant="secondary" onClick={() => setEdit(null)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={save} loading={busy} disabled={form.title.trim().length < 2}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <Field label={t('taskForm.title')} required htmlFor="it">
          <Input id="it" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={160} />
        </Field>
        <Field label={`${t('taskForm.description')} (${t('common.optional')})`} htmlFor="id">
          <Textarea id="id" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="min-h-16" />
        </Field>
        <Field label={t('idle.assignees')} hint={t('idle.assigneesHint')}>
          <StaffPicker value={form.assignee_ids} onChange={(v) => setForm({ ...form, assignee_ids: v })} />
        </Field>
        <Field label={t('settings.sortOrder')} htmlFor="iso">
          <Input id="iso" type="number" value={form.sort_order} onChange={(e) => setForm({ ...form, sort_order: Number(e.target.value) })} className="w-28" />
        </Field>
        <Toggle checked={form.is_active} onChange={(v) => setForm({ ...form, is_active: v })} label={t('common.active')} />
      </Modal>
    </div>
  );
}
