'use client';

import { Gauge } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { PeriodSelect, periodRange, useManagedStaff, type Period } from '@/components/filters';
import { Notice } from '@/components/ops-bits';
import { Badge, Card, Empty, Loading, PageHeader, Progress, Select, type Tone } from '@/components/ui';
import { useApp } from '@/lib/app';
import { fmtDate, klToday } from '@/lib/format';
import { must, useAsync } from '@/lib/hooks';
import type { MessageKey } from '@/lib/messages';
import { sb } from '@/lib/supabase';
import type { KpiRow } from '@/lib/types';

const STATUS_TONE: Record<KpiRow['status'], Tone> = { ok: 'green', below: 'red', pending: 'purple', no_data: 'neutral' };

export default function KpiPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Kpi />
    </Suspense>
  );
}

function Kpi() {
  const { t, me, isOwner, staffName } = useApp();
  const sp = useSearchParams();
  const managed = useManagedStaff().filter((d) => d.role !== 'owner');
  const [staffId, setStaffId] = useState(isOwner ? sp.get('staff') || managed[0]?.id || '' : me?.id || '');
  const [period, setPeriod] = useState<Period>('month');
  const [custom, setCustom] = useState({ from: klToday(), to: klToday() });
  const range = periodRange(period, custom);
  const target = isOwner ? staffId : me?.id || '';

  const { data, loading } = useAsync(async () => {
    if (!target) return [];
    return ((must(await sb().rpc('kpi_staff', { p_staff: target, p_from: range.from, p_to: range.to })) as KpiRow[]) || []) as KpiRow[];
  }, [target, range.from, range.to]);

  return (
    <div className="space-y-5">
      <PageHeader title={t('kpi.title')} subtitle={`${staffName(target)} · ${fmtDate(range.from)} – ${fmtDate(range.to)}`} />
      <div className="flex flex-wrap gap-2">
        {isOwner && (
          <Select value={staffId} onChange={(e) => setStaffId(e.target.value)} aria-label={t('dash.staffMember')} className="w-auto min-w-40">
            {managed.map((d) => (
              <option key={d.id} value={d.id}>
                {d.display_name || d.full_name}
              </option>
            ))}
          </Select>
        )}
        <PeriodSelect value={period} onChange={setPeriod} custom={custom} onCustom={setCustom} />
      </div>
      <Notice tone="neutral">{t('kpi.rules')}</Notice>
      {loading && !data ? (
        <Loading />
      ) : !data?.length ? (
        <Card>
          <Empty icon={<Gauge className="size-10" />} title={t('kpi.empty')} />
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {data.map((k) => {
            const waiting = Number((k.detail as { waiting_owner?: number } | undefined)?.waiting_owner || 0);
            const d = k.detail as { done?: number; na?: number; deferred?: number; total?: number } | undefined;
            return (
              <Card key={k.key} className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold">{t(`kpiRow.${k.key}` as MessageKey)}</p>
                  <Badge tone={STATUS_TONE[k.status]}>{t(`kpiStatus.${k.status}` as MessageKey)}</Badge>
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-bold tabular-nums">{k.value == null ? '—' : `${k.value}%`}</span>
                  <span className="text-sm text-neutral-500">
                    {t('kpi.target')} {k.target}%{k.den ? ` · ${k.num}/${k.den}` : ''}
                  </span>
                </div>
                {k.value != null && <Progress value={k.value} tone={k.status === 'ok' ? 'brand' : 'amber'} />}
                <p className="text-xs text-neutral-500">{t(`kpiFormula.${k.key}` as MessageKey)}</p>
                {k.key === 'checklist' && d?.total ? (
                  <p className="text-xs text-neutral-500">{t('kpi.checklistDetail', { done: d.done ?? 0, na: d.na ?? 0, deferred: d.deferred ?? 0, total: d.total })}</p>
                ) : null}
                {waiting > 0 && <p className="text-xs text-violet-700 dark:text-violet-300">{t('kpi.waitingOwner', { n: waiting })}</p>}
                {k.status === 'no_data' && (k.detail as { source?: string } | undefined)?.source && <p className="text-xs text-amber-700 dark:text-amber-300">{t('kpi.noSource')}</p>}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
