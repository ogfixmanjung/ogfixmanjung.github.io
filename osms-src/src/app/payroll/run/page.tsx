'use client';

import { ArrowLeft, FileText, Plus, RotateCcw, Send, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useMemo, useState } from 'react';
import { ApprovalBadge, Notice, ReasonModal, ReviewActions, fmtMonth, fmtRM, missingFields, num } from '@/components/ops-bits';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Select, Textarea } from '@/components/ui';
import { useApp } from '@/lib/app';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { must, useAsync } from '@/lib/hooks';
import type { MessageKey } from '@/lib/messages';
import { sb } from '@/lib/supabase';
import type { MoneyLine, PayrollChange, PayrollItem, PayrollRun } from '@/lib/types';

export default function PayrollRunPage() {
  return (
    <Suspense fallback={<Loading />}>
      <PayrollRunView />
    </Suspense>
  );
}

const NUM_FIELDS = [
  'days_worked',
  'hours_worked',
  'leave_days',
  'mc_days',
  'absent_days',
  'unpaid_leave_days',
  'hourly_rate',
  'basic_pay',
  'ot_hours',
  'ot_rate',
  'epf_employee',
  'epf_employer',
  'socso_employee',
  'socso_employer',
  'eis_employee',
  'eis_employer',
  'pcb',
] as const;
type NumField = (typeof NUM_FIELDS)[number];
type ItemForm = Record<NumField, string> & { pay_type: PayrollItem['pay_type']; allowances: { name: string; amount: string }[]; deductions: { name: string; amount: string }[]; notes: string; reason: string };

function toForm(i: PayrollItem): ItemForm {
  const f = { pay_type: i.pay_type, notes: i.notes || '', reason: '' } as ItemForm;
  for (const k of NUM_FIELDS) f[k] = i[k] == null ? '' : String(i[k]);
  f.allowances = (i.allowances || []).map((a) => ({ name: a.name, amount: String(a.amount) }));
  f.deductions = (i.deductions || []).map((a) => ({ name: a.name, amount: String(a.amount) }));
  return f;
}

function preview(f: ItemForm) {
  const n = (k: NumField) => num(f[k]) ?? 0;
  const basic = f.pay_type === 'hourly' && f.hourly_rate !== '' && f.hours_worked !== '' ? Math.round(n('hours_worked') * n('hourly_rate') * 100) / 100 : n('basic_pay');
  const ot = f.ot_rate === '' ? 0 : Math.round(n('ot_hours') * n('ot_rate') * 100) / 100;
  const allow = f.allowances.reduce((a, x) => a + (num(x.amount) ?? 0), 0);
  const ded = f.deductions.reduce((a, x) => a + (num(x.amount) ?? 0), 0) + n('epf_employee') + n('socso_employee') + n('eis_employee') + n('pcb');
  const gross = basic + ot + allow;
  return { basic, ot, gross, ded, net: gross - ded };
}

function PayrollRunView() {
  const { t, refs, isOwner, hasResp, staffName, toast, toastError, timeFormat, lang } = useApp();
  const id = useSearchParams().get('id') || '';
  const [edit, setEdit] = useState<PayrollItem | null>(null);
  const [form, setForm] = useState<ItemForm | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [reopen, setReopen] = useState(false);
  const [addStaff, setAddStaff] = useState('');

  const { data, loading, reload } = useAsync(async () => {
    const c = sb();
    const run = must(await c.from('payroll_runs').select('*').eq('id', id).maybeSingle()) as PayrollRun | null;
    if (!run) return null;
    const items = (must(await c.from('payroll_items').select('*').eq('run_id', id)) as PayrollItem[]) || [];
    const changes = (must(await c.from('payroll_changes').select('*').eq('run_id', id).order('created_at', { ascending: false }).limit(100)) as PayrollChange[]) || [];
    return { run, items, changes };
  }, [id]);

  const items = useMemo(() => [...(data?.items || [])].sort((a, b) => staffName(a.staff_id).localeCompare(staffName(b.staff_id))), [data, staffName]);

  if (!hasResp('payroll')) return <p className="text-sm text-neutral-500">{t('error.forbidden')}</p>;
  if (loading && !data) return <Loading />;
  if (!data) return <p className="text-sm text-neutral-500">{t('error.notFound')}</p>;

  const { run, changes } = data;
  const editable = run.status === 'draft' || run.status === 'rejected';
  const incomplete = items.filter((i) => missingFields(i).length > 0).length;
  const total = items.reduce(
    (a, i) => ({ gross: a.gross + Number(i.gross_pay), ded: a.ded + Number(i.total_deductions), net: a.net + Number(i.net_pay), ot: a.ot + Number(i.ot_amount) }),
    { gross: 0, ded: 0, net: 0, ot: 0 },
  );
  const inRun = new Set(items.map((i) => i.staff_id));
  const addable = refs.directory.filter((d) => d.role !== 'owner' && !inRun.has(d.id) && d.employment_status !== 'resigned');

  async function rpc(name: string, args: Record<string, unknown>, msg: string) {
    setBusy(name);
    try {
      must(await sb().rpc(name, args));
      toast(msg);
      reload();
      return true;
    } catch (e) {
      toastError(e);
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function saveItem() {
    if (!edit || !form) return;
    const p_data: Record<string, unknown> = { pay_type: form.pay_type, notes: form.notes };
    for (const k of NUM_FIELDS) p_data[k] = num(form[k]);
    p_data.allowances = form.allowances.filter((x) => x.name.trim() || x.amount).map((x) => ({ name: x.name.trim(), amount: num(x.amount) }));
    p_data.deductions = form.deductions.filter((x) => x.name.trim() || x.amount).map((x) => ({ name: x.name.trim(), amount: num(x.amount) }));
    if (await rpc('payroll_item_save', { p_item: edit.id, p_data, p_reason: form.reason }, t('common.saved'))) {
      setEdit(null);
      setForm(null);
    }
  }

  const back = (
    <Link href="/payroll/" className="mb-2 inline-flex items-center gap-1 text-sm text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200">
      <ArrowLeft className="size-4" /> {t('common.back')}
    </Link>
  );

  const pv = form ? preview(form) : null;

  return (
    <div className="space-y-5">
      <PageHeader
        back={back}
        title={`${t('payroll.title')} ${fmtMonth(run.period)}`}
        subtitle={`${t('payroll.cutoffPeriod')}: ${fmtDate(run.period_start)} – ${fmtDate(run.period_end)}`}
        action={<ApprovalBadge status={run.status} />}
      />
      {run.review_note && (run.status === 'rejected' || run.status === 'draft') && (
        <Notice tone={run.status === 'rejected' ? 'red' : 'amber'} title={run.status === 'rejected' ? t('approval.rejected') : t('roster.reopened')}>
          {run.review_note}
        </Notice>
      )}
      {run.status === 'pending_approval' && <Notice tone="purple" title={t('approval.pending_approval')}>{t('payroll.pendingHint')}</Notice>}
      {run.status === 'approved' && <Notice tone="green" title={t('approval.approved')}>{t('payroll.approvedHint')}</Notice>}
      {editable && incomplete > 0 && <Notice tone="amber">{t('payroll.incompleteHint', { n: incomplete })}</Notice>}

      <Card className="overflow-x-auto p-0 sm:p-0">
        <table className="w-full min-w-[820px] text-sm">
          <thead>
            <tr className="border-b border-neutral-100 text-left text-xs text-neutral-500 dark:border-neutral-800">
              <th className="px-3 py-2 font-medium">{t('dash.staffMember')}</th>
              <th className="px-2 py-2 text-right font-medium">{t('payroll.basic')}</th>
              <th className="px-2 py-2 text-right font-medium">OT</th>
              <th className="px-2 py-2 text-right font-medium">{t('payroll.gross')}</th>
              <th className="px-2 py-2 text-right font-medium">{t('payroll.deductions')}</th>
              <th className="px-2 py-2 text-right font-medium">{t('payroll.net')}</th>
              <th className="px-2 py-2 font-medium">{t('common.status')}</th>
              <th className="px-2 py-2" />
            </tr>
          </thead>
          <tbody>
            {items.map((i) => {
              const miss = missingFields(i);
              return (
                <tr key={i.id} className="border-b border-neutral-50 last:border-0 dark:border-neutral-800/60">
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      className="text-left font-medium hover:text-brand-700 hover:underline"
                      onClick={() => {
                        setEdit(i);
                        setForm(toForm(i));
                      }}
                    >
                      {staffName(i.staff_id)}
                    </button>
                    <p className="text-xs text-neutral-500">
                      {t(`payType.${i.pay_type}` as MessageKey)}
                      {i.planned_hours != null && ` · ${t('payroll.rosterHours')} ${Number(i.planned_hours)}`}
                      {Number(i.mc_days) + Number(i.leave_days) + Number(i.unpaid_leave_days) > 0 &&
                        ` · ${t('offKind.annual')} ${Number(i.leave_days)} · MC ${Number(i.mc_days)} · ${t('offKind.unpaid')} ${Number(i.unpaid_leave_days)}`}
                    </p>
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">{i.basic_pay == null ? '—' : fmtRM(i.basic_pay)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{Number(i.ot_hours) ? `${Number(i.ot_hours)}j · ${fmtRM(i.ot_amount)}` : '—'}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{fmtRM(i.gross_pay)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{fmtRM(i.total_deductions)}</td>
                  <td className="px-2 py-2 text-right font-semibold tabular-nums">{fmtRM(i.net_pay)}</td>
                  <td className="px-2 py-2">
                    {miss.length ? (
                      <div className="flex flex-wrap gap-1">
                        {miss.map((m) => (
                          <Badge key={m} tone="amber">
                            {t(`payroll.miss.${m}` as MessageKey)}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <Badge tone="green">{t('payroll.complete')}</Badge>
                    )}
                  </td>
                  <td className="px-2 py-2 text-right">
                    <Link href={`/payroll/slip/?item=${i.id}`} className="inline-flex items-center gap-1 text-xs text-brand-700 hover:underline dark:text-brand-300">
                      <FileText className="size-3.5" /> {t('payroll.slip')}
                    </Link>
                  </td>
                </tr>
              );
            })}
            <tr className="bg-neutral-50 font-semibold dark:bg-neutral-800/50">
              <td className="px-3 py-2">{t('common.total')}</td>
              <td />
              <td className="px-2 py-2 text-right tabular-nums">{fmtRM(total.ot)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{fmtRM(total.gross)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{fmtRM(total.ded)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{fmtRM(total.net)}</td>
              <td colSpan={2} />
            </tr>
          </tbody>
        </table>
      </Card>

      {editable && addable.length > 0 && (
        <Card className="flex flex-wrap items-end gap-2">
          <Field label={t('payroll.addStaff')} htmlFor="ad">
            <Select id="ad" value={addStaff} onChange={(e) => setAddStaff(e.target.value)}>
              <option value="">—</option>
              {addable.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.full_name}
                </option>
              ))}
            </Select>
          </Field>
          <Button
            variant="secondary"
            icon={<Plus className="size-4" />}
            disabled={!addStaff}
            loading={busy === 'payroll_item_add'}
            onClick={async () => {
              if (await rpc('payroll_item_add', { p_run: run.id, p_staff: addStaff }, t('common.saved'))) setAddStaff('');
            }}
          >
            {t('common.add')}
          </Button>
        </Card>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        {isOwner && (run.status === 'approved' || run.status === 'pending_approval') && (
          <Button variant="ghost" icon={<RotateCcw className="size-4" />} onClick={() => setReopen(true)}>
            {t('roster.reopen')}
          </Button>
        )}
        {editable && (
          <Button icon={<Send className="size-4" />} loading={busy === 'payroll_run_submit'} onClick={() => rpc('payroll_run_submit', { p_run: run.id }, t('payroll.submitted'))}>
            {t('payroll.submit')}
          </Button>
        )}
        {isOwner && run.status === 'pending_approval' && (
          <ReviewActions
            busy={busy === 'payroll_run_review'}
            onApprove={() => rpc('payroll_run_review', { p_run: run.id, p_approve: true, p_note: null }, t('approval.approvedMsg'))}
            onReject={(n) => rpc('payroll_run_review', { p_run: run.id, p_approve: false, p_note: n }, t('approval.rejectedMsg'))}
          />
        )}
      </div>

      <Card className="space-y-2">
        <p className="font-semibold">{t('payroll.changeLog')}</p>
        {!changes.length ? (
          <p className="text-sm text-neutral-500">—</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {changes.map((c) => (
              <li key={c.id} className="border-l-2 border-neutral-200 pl-3 dark:border-neutral-700">
                <p>
                  <b>{staffName(c.actor_id)}</b> · {t(`payroll.action.${c.action}` as MessageKey)}
                  {c.staff_id && ` · ${staffName(c.staff_id)}`}
                </p>
                <p className="text-neutral-600 dark:text-neutral-400">{c.reason}</p>
                {Object.keys(c.changes || {}).length > 0 && (
                  <p className="text-xs text-neutral-500">
                    {Object.entries(c.changes)
                      .map(([k, v]) => `${k}: ${fmtVal(v.from)} → ${fmtVal(v.to)}`)
                      .join(' · ')}
                  </p>
                )}
                <p className="text-xs text-neutral-400">{fmtDateTime(c.created_at, timeFormat, lang)}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <ReasonModal
        open={reopen}
        title={t('roster.reopen')}
        label={t('roster.reopenReason')}
        busy={busy === 'payroll_run_reopen'}
        onClose={() => setReopen(false)}
        onSubmit={async (r) => {
          if (await rpc('payroll_run_reopen', { p_run: run.id, p_reason: r }, t('roster.reopened'))) setReopen(false);
        }}
      />

      <Modal
        open={!!edit && !!form}
        onClose={() => {
          setEdit(null);
          setForm(null);
        }}
        title={edit ? staffName(edit.staff_id) : ''}
        footer={
          editable ? (
            <>
              <Button
                variant="secondary"
                onClick={() => {
                  setEdit(null);
                  setForm(null);
                }}
              >
                {t('common.cancel')}
              </Button>
              <Button onClick={saveItem} loading={busy === 'payroll_item_save'} disabled={!form?.reason.trim()}>
                {t('common.save')}
              </Button>
            </>
          ) : undefined
        }
      >
        {form && edit && (
          <fieldset disabled={!editable} className="space-y-4">
            {edit.planned_hours != null && (
              <p className="text-xs text-neutral-500">
                {t('payroll.fromRoster')}: {Number(edit.planned_hours)} {t('payroll.hours')} · OT {Number(edit.planned_ot_hours || 0)} {t('payroll.hours')}
              </p>
            )}
            <Section title={t('payroll.attendance')}>
              {(['days_worked', 'hours_worked', 'leave_days', 'mc_days', 'absent_days', 'unpaid_leave_days'] as const).map((k) => (
                <NumInput key={k} k={k} form={form} setForm={setForm} label={t(`payroll.f.${k}` as MessageKey)} />
              ))}
            </Section>
            <Section title={t('payroll.pay')}>
              <Field label={t('payroll.payType')} htmlFor="ipt">
                <Select id="ipt" value={form.pay_type} onChange={(e) => setForm({ ...form, pay_type: e.target.value as PayrollItem['pay_type'] })}>
                  <option value="monthly">{t('payType.monthly')}</option>
                  <option value="hourly">{t('payType.hourly')}</option>
                </Select>
              </Field>
              {form.pay_type === 'hourly' && <NumInput k="hourly_rate" form={form} setForm={setForm} label={`${t('payroll.hourlyRate')} (RM)`} />}
              <NumInput k="basic_pay" form={form} setForm={setForm} label={`${t('payroll.basic')} (RM)`} disabled={form.pay_type === 'hourly' && form.hourly_rate !== '' && form.hours_worked !== ''} />
              <NumInput k="ot_hours" form={form} setForm={setForm} label={t('payroll.f.ot_hours')} />
              <NumInput k="ot_rate" form={form} setForm={setForm} label={`${t('payroll.otRate')} (RM)`} />
            </Section>
            <Lines title={t('payroll.allowances')} list={form.allowances} onChange={(allowances) => setForm({ ...form, allowances })} />
            <Lines title={t('payroll.otherDeductions')} list={form.deductions} onChange={(deductions) => setForm({ ...form, deductions })} />
            <Section title={t('payroll.statutory')} hint={t('payroll.statutoryHint')}>
              {(['epf_employee', 'epf_employer', 'socso_employee', 'socso_employer', 'eis_employee', 'eis_employer', 'pcb'] as const).map((k) => (
                <NumInput key={k} k={k} form={form} setForm={setForm} label={t(`payroll.f.${k}` as MessageKey)} />
              ))}
            </Section>
            {pv && (
              <div className="grid grid-cols-3 gap-2 rounded-xl bg-neutral-50 p-3 text-sm dark:bg-neutral-800/50">
                <div>
                  <p className="text-xs text-neutral-500">{t('payroll.gross')}</p>
                  <p className="font-semibold">{fmtRM(pv.gross)}</p>
                </div>
                <div>
                  <p className="text-xs text-neutral-500">{t('payroll.deductions')}</p>
                  <p className="font-semibold">{fmtRM(pv.ded)}</p>
                </div>
                <div>
                  <p className="text-xs text-neutral-500">{t('payroll.net')}</p>
                  <p className="font-semibold">{fmtRM(pv.net)}</p>
                </div>
              </div>
            )}
            <Field label={`${t('common.notes')} (${t('common.optional')})`} htmlFor="inote">
              <Input id="inote" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </Field>
            {editable && (
              <Field label={t('payroll.changeReason')} required htmlFor="ireason">
                <Textarea id="ireason" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className="min-h-16" />
              </Field>
            )}
          </fieldset>
        )}
      </Modal>
    </div>
  );
}

function fmtVal(v: unknown): string {
  if (v == null) return '—';
  if (Array.isArray(v)) return v.map((x: MoneyLine) => `${x.name} ${x.amount}`).join(', ') || '[]';
  return String(v);
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold">{title}</p>
      {hint && <p className="text-xs text-neutral-500">{hint}</p>}
      <div className="grid grid-cols-2 gap-3">{children}</div>
    </div>
  );
}

function NumInput({ k, form, setForm, label, disabled }: { k: NumField; form: ItemForm; setForm: (f: ItemForm) => void; label: string; disabled?: boolean }) {
  return (
    <Field label={label} htmlFor={`f-${k}`}>
      <Input id={`f-${k}`} type="number" min={0} step="0.01" value={form[k]} disabled={disabled} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
    </Field>
  );
}

function Lines({ title, list, onChange }: { title: string; list: { name: string; amount: string }[]; onChange: (l: { name: string; amount: string }[]) => void }) {
  const { t } = useApp();
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold">{title}</p>
        <Button type="button" size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => onChange([...list, { name: '', amount: '' }])}>
          {t('common.add')}
        </Button>
      </div>
      {list.map((x, i) => (
        <div key={i} className="flex gap-2">
          <Input value={x.name} placeholder={t('payroll.itemName')} aria-label={t('payroll.itemName')} onChange={(e) => onChange(list.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} />
          <Input
            type="number"
            min={0}
            step="0.01"
            value={x.amount}
            placeholder="RM"
            aria-label="RM"
            className="w-32"
            onChange={(e) => onChange(list.map((y, j) => (j === i ? { ...y, amount: e.target.value } : y)))}
          />
          <Button type="button" variant="ghost" size="sm" aria-label={t('common.delete')} onClick={() => onChange(list.filter((_, j) => j !== i))}>
            <Trash2 className="size-4 text-red-500" />
          </Button>
        </div>
      ))}
    </div>
  );
}
