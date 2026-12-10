'use client';

import { Plus, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { ApprovalBadge, MonthInput, Notice, fmtMonth, fmtRM, num } from '@/components/ops-bits';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, PageHeader, Segmented, Select, Textarea } from '@/components/ui';
import { useApp } from '@/lib/app';
import { fmtDate, fmtDateTime, klToday, startOfMonth } from '@/lib/format';
import { must, useAsync } from '@/lib/hooks';
import { sb } from '@/lib/supabase';
import type { DirectoryEntry, PayrollRun, StaffPay } from '@/lib/types';

type Tab = 'runs' | 'pay';

export default function PayrollPage() {
  const { t, hasResp, isOwner, settings, toastError } = useApp();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('runs');
  const [period, setPeriod] = useState(startOfMonth(klToday()));
  const [busy, setBusy] = useState(false);

  const runs = useAsync(async () => (must(await sb().from('payroll_runs').select('*').order('period', { ascending: false }).limit(24)) as PayrollRun[]) || [], []);

  if (!hasResp('payroll')) return <p className="text-sm text-neutral-500">{t('error.forbidden')}</p>;

  async function create() {
    setBusy(true);
    try {
      const r = must(await sb().rpc('payroll_run_create', { p_period: period })) as PayrollRun;
      router.push(`/payroll/run/?id=${r.id}`);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  const cutoff = settings.payroll?.cutoff_day;

  return (
    <div className="space-y-5">
      <PageHeader title={t('payroll.title')} subtitle={t('payroll.subtitle')} />
      <Notice tone="neutral">{t('payroll.confidential')}</Notice>
      <Segmented<Tab>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'runs', label: t('payroll.runs') },
          { value: 'pay', label: t('payroll.paySettings') },
        ]}
      />
      {tab === 'runs' ? (
        <div className="space-y-3">
          {cutoff == null ? (
            <Notice tone="amber" title={t('payroll.noCutoff')}>
              {isOwner ? (
                <Link href="/settings/?tab=payroll" className="underline">
                  {t('payroll.setCutoff')}
                </Link>
              ) : (
                t('payroll.askOwnerCutoff')
              )}
            </Notice>
          ) : (
            <p className="text-sm text-neutral-500">{t('payroll.cutoffInfo', { day: cutoff === 0 ? t('payroll.lastDay') : String(cutoff) })}</p>
          )}
          <Card className="flex flex-wrap items-end gap-3">
            <Field label={t('payroll.period')} htmlFor="pp">
              <MonthInput id="pp" value={period} onChange={setPeriod} />
            </Field>
            <Button icon={<Plus className="size-4" />} onClick={create} loading={busy} disabled={cutoff == null}>
              {t('payroll.createDraft')}
            </Button>
          </Card>
          {runs.loading && !runs.data ? (
            <Loading />
          ) : !runs.data?.length ? (
            <Card>
              <Empty icon={<Wallet className="size-10" />} title={t('payroll.noRuns')} />
            </Card>
          ) : (
            <div className="space-y-2">
              {runs.data.map((r) => (
                <Link key={r.id} href={`/payroll/run/?id=${r.id}`} className="block">
                  <Card className="flex flex-wrap items-center justify-between gap-2 transition hover:ring-brand-300">
                    <div>
                      <p className="font-medium">
                        {t('payroll.title')} {fmtMonth(r.period)}
                      </p>
                      <p className="text-xs text-neutral-500">
                        {fmtDate(r.period_start)} – {fmtDate(r.period_end)}
                      </p>
                    </div>
                    <ApprovalBadge status={r.status} />
                  </Card>
                </Link>
              ))}
            </div>
          )}
        </div>
      ) : (
        <PaySettings />
      )}
    </div>
  );
}

function PaySettings() {
  const { t, refs, staffName, toast, toastError, timeFormat, lang } = useApp();
  const [edit, setEdit] = useState<DirectoryEntry | null>(null);
  const [form, setForm] = useState({ pay_type: 'monthly' as StaffPay['pay_type'], basic_salary: '', hourly_rate: '', ot_rate: '', fixed_allowance: '', notes: '', reason: '' });
  const [busy, setBusy] = useState(false);

  const { data, loading, reload } = useAsync(async () => (must(await sb().from('staff_pay').select('*')) as StaffPay[]) || [], []);
  const payMap = useMemo(() => new Map((data || []).map((p) => [p.staff_id, p])), [data]);
  const staff = refs.directory.filter((d) => d.role !== 'owner' && (d.employment_status === 'active' || d.employment_status === 'on_leave'));

  function open(d: DirectoryEntry) {
    const p = payMap.get(d.id);
    setEdit(d);
    setForm({
      pay_type: p?.pay_type || 'monthly',
      basic_salary: p?.basic_salary?.toString() || '',
      hourly_rate: p?.hourly_rate?.toString() || '',
      ot_rate: p?.ot_rate?.toString() || '',
      fixed_allowance: p?.fixed_allowance ? String(p.fixed_allowance) : '',
      notes: p?.notes || '',
      reason: '',
    });
  }

  async function save() {
    if (!edit) return;
    setBusy(true);
    try {
      must(
        await sb().rpc('staff_pay_save', {
          p_staff: edit.id,
          p_data: {
            pay_type: form.pay_type,
            basic_salary: num(form.basic_salary),
            hourly_rate: num(form.hourly_rate),
            ot_rate: num(form.ot_rate),
            fixed_allowance: num(form.fixed_allowance) ?? 0,
            notes: form.notes,
          },
          p_reason: form.reason,
        }),
      );
      toast(t('common.saved'));
      setEdit(null);
      reload();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) return <Loading />;
  return (
    <div className="space-y-3">
      <p className="text-sm text-neutral-500">{t('payroll.paySettingsHint')}</p>
      <Card className="divide-y divide-neutral-100 p-0 sm:p-0 dark:divide-neutral-800">
        {staff.map((d) => {
          const p = payMap.get(d.id);
          return (
            <button key={d.id} type="button" onClick={() => open(d)} className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left hover:bg-neutral-50 dark:hover:bg-neutral-800/50">
              <div>
                <p className="font-medium">{d.full_name}</p>
                {p ? (
                  <p className="text-xs text-neutral-500">
                    {t(`payType.${p.pay_type}`)} · {p.pay_type === 'monthly' ? fmtRM(p.basic_salary) : `${fmtRM(p.hourly_rate)}/${t('payroll.hour')}`}
                    {p.ot_rate != null && ` · OT ${fmtRM(p.ot_rate)}/${t('payroll.hour')}`}
                    {p.fixed_allowance > 0 && ` · ${t('payroll.allowance')} ${fmtRM(p.fixed_allowance)}`}
                  </p>
                ) : (
                  <p className="text-xs text-amber-600">{t('payroll.notSet')}</p>
                )}
              </div>
              {p && <span className="text-xs text-neutral-400">{fmtDateTime(p.updated_at, timeFormat, lang)} · {staffName(p.updated_by)}</span>}
            </button>
          );
        })}
      </Card>
      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit?.full_name || ''}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEdit(null)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={save} loading={busy} disabled={!form.reason.trim()}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <Field label={t('payroll.payType')} htmlFor="pt">
          <Select id="pt" value={form.pay_type} onChange={(e) => setForm({ ...form, pay_type: e.target.value as StaffPay['pay_type'] })}>
            <option value="monthly">{t('payType.monthly')}</option>
            <option value="hourly">{t('payType.hourly')}</option>
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          {form.pay_type === 'monthly' ? (
            <Field label={`${t('payroll.basicSalary')} (RM)`} htmlFor="bs">
              <Input id="bs" type="number" min={0} step="0.01" value={form.basic_salary} onChange={(e) => setForm({ ...form, basic_salary: e.target.value })} />
            </Field>
          ) : (
            <Field label={`${t('payroll.hourlyRate')} (RM)`} htmlFor="hr">
              <Input id="hr" type="number" min={0} step="0.01" value={form.hourly_rate} onChange={(e) => setForm({ ...form, hourly_rate: e.target.value })} />
            </Field>
          )}
          <Field label={`${t('payroll.otRate')} (RM/${t('payroll.hour')})`} htmlFor="or">
            <Input id="or" type="number" min={0} step="0.01" value={form.ot_rate} onChange={(e) => setForm({ ...form, ot_rate: e.target.value })} />
          </Field>
          <Field label={`${t('payroll.fixedAllowance')} (RM)`} htmlFor="fa">
            <Input id="fa" type="number" min={0} step="0.01" value={form.fixed_allowance} onChange={(e) => setForm({ ...form, fixed_allowance: e.target.value })} />
          </Field>
        </div>
        <p className="text-xs text-neutral-500">{t('payroll.noEstimate')}</p>
        <Field label={`${t('common.notes')} (${t('common.optional')})`} htmlFor="pn">
          <Input id="pn" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        </Field>
        <Field label={t('payroll.changeReason')} required htmlFor="prs">
          <Textarea id="prs" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className="min-h-16" />
        </Field>
        {!form.reason.trim() && <Badge tone="amber">{t('payroll.reasonRequired')}</Badge>}
      </Modal>
    </div>
  );
}
