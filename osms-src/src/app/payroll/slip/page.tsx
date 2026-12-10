'use client';

import { ArrowLeft, Printer } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { fmtMonth, fmtRM, missingFields } from '@/components/ops-bits';
import { Button, Loading } from '@/components/ui';
import { useApp } from '@/lib/app';
import { fmtDate } from '@/lib/format';
import { must, useAsync } from '@/lib/hooks';
import type { MessageKey } from '@/lib/messages';
import { sb } from '@/lib/supabase';
import type { PayrollItem, PayrollRun } from '@/lib/types';

export default function PayslipPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Payslip />
    </Suspense>
  );
}

function Payslip() {
  const { t, hasResp, settings, refs } = useApp();
  const itemId = useSearchParams().get('item') || '';
  const { data, loading } = useAsync(async () => {
    const item = must(await sb().from('payroll_items').select('*').eq('id', itemId).maybeSingle()) as PayrollItem | null;
    if (!item) return null;
    const run = must(await sb().from('payroll_runs').select('*').eq('id', item.run_id).single()) as PayrollRun;
    return { item, run };
  }, [itemId]);

  if (!hasResp('payroll')) return <p className="text-sm text-neutral-500">{t('error.forbidden')}</p>;
  if (loading && !data) return <Loading />;
  if (!data) return <p className="text-sm text-neutral-500">{t('error.notFound')}</p>;
  const { item: i, run } = data;
  const staff = refs.directory.find((d) => d.id === i.staff_id);
  const draft = run.status !== 'approved';
  const miss = missingFields(i);

  const earnings: [string, number][] = [
    [t('payroll.basic'), Number(i.basic_pay || 0)],
    ...(Number(i.ot_hours) > 0 ? ([[`OT (${Number(i.ot_hours)} ${t('payroll.hours')} × ${fmtRM(i.ot_rate)})`, Number(i.ot_amount)]] as [string, number][]) : []),
    ...(i.allowances || []).map((a) => [a.name, Number(a.amount)] as [string, number]),
  ];
  const deductions: [string, number][] = [
    [t('payroll.f.epf_employee'), Number(i.epf_employee || 0)],
    [t('payroll.f.socso_employee'), Number(i.socso_employee || 0)],
    [t('payroll.f.eis_employee'), Number(i.eis_employee || 0)],
    [t('payroll.f.pcb'), Number(i.pcb || 0)],
    ...(i.deductions || []).map((a) => [a.name, Number(a.amount)] as [string, number]),
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between print:hidden">
        <Link href={`/payroll/run/?id=${run.id}`} className="inline-flex items-center gap-1 text-sm text-neutral-500 hover:text-neutral-800">
          <ArrowLeft className="size-4" /> {t('common.back')}
        </Link>
        <Button variant="secondary" icon={<Printer className="size-4" />} onClick={() => window.print()}>
          {t('common.print')}
        </Button>
      </div>
      <div className="relative mx-auto max-w-2xl rounded-2xl bg-white p-6 text-sm text-neutral-900 ring-1 ring-neutral-200 print:ring-0">
        {draft && <p className="absolute top-4 right-6 rounded border-2 border-red-500 px-2 py-0.5 text-xs font-bold tracking-widest text-red-600">{t('payroll.draftStamp')}</p>}
        <p className="text-lg font-bold">{settings.company.name}</p>
        <p className="text-neutral-500">
          {t('payroll.slip')} · {fmtMonth(run.period)} ({fmtDate(run.period_start)} – {fmtDate(run.period_end)})
        </p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <p>
            <span className="text-neutral-500">{t('dash.staffMember')}:</span> <b>{staff?.full_name}</b>
          </p>
          <p>
            <span className="text-neutral-500">{t('staff.code')}:</span> {staff?.employee_code}
          </p>
          <p>
            <span className="text-neutral-500">{t('payroll.payType')}:</span> {t(`payType.${i.pay_type}` as MessageKey)}
          </p>
          <p>
            <span className="text-neutral-500">{t('payroll.f.days_worked')}:</span> {i.days_worked ?? '—'} · {t('offKind.annual')} {Number(i.leave_days)} · MC {Number(i.mc_days)}
          </p>
        </div>
        <div className="mt-5 grid gap-6 sm:grid-cols-2">
          <SlipTable title={t('payroll.earnings')} rows={earnings} total={Number(i.gross_pay)} totalLabel={t('payroll.gross')} />
          <SlipTable title={t('payroll.deductions')} rows={deductions} total={Number(i.total_deductions)} totalLabel={t('payroll.deductions')} />
        </div>
        <div className="mt-5 flex items-center justify-between rounded-xl bg-neutral-100 px-4 py-3">
          <span className="font-semibold">{t('payroll.net')}</span>
          <span className="text-lg font-bold">{fmtRM(i.net_pay)}</span>
        </div>
        <p className="mt-3 text-xs text-neutral-500">
          {t('payroll.employerContrib')}: EPF {fmtRM(i.epf_employer)} · SOCSO {fmtRM(i.socso_employer)} · EIS {fmtRM(i.eis_employer)}
        </p>
        {miss.length > 0 && <p className="mt-2 text-xs font-semibold text-amber-700">{t('payroll.slipIncomplete')}</p>}
        {draft && <p className="mt-2 text-xs text-neutral-500">{t('payroll.slipDraftNote')}</p>}
      </div>
    </div>
  );
}

function SlipTable({ title, rows, total, totalLabel }: { title: string; rows: [string, number][]; total: number; totalLabel: string }) {
  return (
    <div>
      <p className="mb-1 font-semibold">{title}</p>
      <table className="w-full">
        <tbody>
          {rows.map(([k, v], idx) => (
            <tr key={idx} className="border-b border-neutral-100">
              <td className="py-1">{k}</td>
              <td className="py-1 text-right tabular-nums">{fmtRM(v)}</td>
            </tr>
          ))}
          <tr className="font-semibold">
            <td className="py-1">{totalLabel}</td>
            <td className="py-1 text-right tabular-nums">{fmtRM(total)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
