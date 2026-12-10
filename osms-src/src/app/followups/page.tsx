'use client';

import { CalendarClock, Check, ListChecks, X } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { StaffSelect } from '@/components/filters';
import { ReasonModal } from '@/components/ops-bits';
import { Badge, Button, Card, Empty, Loading, PageHeader, Segmented, cx } from '@/components/ui';
import { useApp } from '@/lib/app';
import { fmtDate, fmtDateTime, klToday } from '@/lib/format';
import { must, useAsync } from '@/lib/hooks';
import { sb } from '@/lib/supabase';
import type { Followup } from '@/lib/types';

type Tab = 'open' | 'closed';

export default function FollowupsPage() {
  const { t, isOwner, me, staffName, toast, toastError, timeFormat, lang } = useApp();
  const [tab, setTab] = useState<Tab>('open');
  const [staffId, setStaffId] = useState('');
  const [action, setAction] = useState<null | { f: Followup; kind: 'resolve' | 'reschedule' | 'cancel' }>(null);
  const [busy, setBusy] = useState(false);
  const today = klToday();

  const { data, loading, reload } = useAsync(async () => {
    let q = sb().from('task_followups').select('*');
    q = tab === 'open' ? q.eq('status', 'open').order('follow_up_date') : q.neq('status', 'open').order('resolved_at', { ascending: false }).limit(100);
    return (must(await q) as Followup[]) || [];
  }, [tab]);

  const rows = useMemo(() => (data || []).filter((f) => !staffId || f.staff_id === staffId), [data, staffId]);

  async function run(reason: string, date: string) {
    if (!action) return;
    setBusy(true);
    try {
      must(await sb().rpc('followup_update', { p_id: action.f.id, p_action: action.kind, p_note: reason, p_date: date || null }));
      toast(t('common.saved'));
      setAction(null);
      reload();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader title={t('followups.title')} subtitle={t('followups.subtitle')} />
      <div className="flex flex-wrap gap-2">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'open', label: t('followups.open') },
            { value: 'closed', label: t('followups.closed') },
          ]}
        />
        {isOwner && <StaffSelect value={staffId} onChange={setStaffId} />}
      </div>
      {loading && !data ? (
        <Loading />
      ) : !rows.length ? (
        <Card>
          <Empty icon={<ListChecks className="size-10" />} title={t('followups.empty')} />
        </Card>
      ) : (
        <div className="space-y-2">
          {rows.map((f) => {
            const due = f.status === 'open' && f.follow_up_date <= today;
            return (
              <Card key={f.id} className="space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium">{f.item_text}</p>
                    <p className="text-sm text-neutral-600 dark:text-neutral-400">“{f.reason}”</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {f.status === 'open' ? (
                      <Badge tone={due ? 'red' : 'amber'}>
                        <CalendarClock className="size-3.5" /> {fmtDate(f.follow_up_date)}
                      </Badge>
                    ) : (
                      <Badge tone={f.status === 'resolved' ? 'green' : 'neutral'}>{t(`followups.status.${f.status}` as 'followups.status.resolved')}</Badge>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500">
                  <span>
                    {(isOwner || f.staff_id !== me?.id) && `${staffName(f.staff_id)} · `}
                    <Link href={`/tasks/view/?id=${f.task_id}`} className="text-brand-700 hover:underline dark:text-brand-300">
                      {t('followups.viewTask')}
                    </Link>
                  </span>
                  {f.status !== 'open' && f.resolution && (
                    <span>
                      {staffName(f.resolved_by)} · {fmtDateTime(f.resolved_at, timeFormat, lang)} — “{f.resolution}”
                    </span>
                  )}
                </div>
                {f.status === 'open' && (
                  <div className={cx('flex flex-wrap gap-2')}>
                    <Button size="sm" variant="success" icon={<Check className="size-4" />} onClick={() => setAction({ f, kind: 'resolve' })}>
                      {t('followups.resolve')}
                    </Button>
                    <Button size="sm" variant="secondary" icon={<CalendarClock className="size-4" />} onClick={() => setAction({ f, kind: 'reschedule' })}>
                      {t('followups.reschedule')}
                    </Button>
                    <Button size="sm" variant="ghost" icon={<X className="size-4" />} onClick={() => setAction({ f, kind: 'cancel' })}>
                      {t('followups.cancel')}
                    </Button>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
      <ReasonModal
        open={!!action}
        title={action ? t(`followups.${action.kind}` as 'followups.resolve') : ''}
        label={action?.kind === 'resolve' ? t('followups.resolution') : t('followups.reason')}
        withDate={action?.kind === 'reschedule'}
        dateLabel={t('item.followUpDate')}
        minDate={today}
        busy={busy}
        onClose={() => setAction(null)}
        onSubmit={run}
      />
    </div>
  );
}
