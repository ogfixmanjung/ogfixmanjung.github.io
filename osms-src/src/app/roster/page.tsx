'use client';

import { CalendarDays, Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ApprovalBadge } from '@/components/ops-bits';
import { Button, Card, Empty, Field, Input, Loading, Modal, PageHeader } from '@/components/ui';
import { useApp } from '@/lib/app';
import { addDays, fmtDate, fmtDateTime, klToday, startOfWeek } from '@/lib/format';
import { must, useAsync } from '@/lib/hooks';
import { sb } from '@/lib/supabase';
import type { Roster } from '@/lib/types';
import { useRouter } from 'next/navigation';

export default function RosterListPage() {
  const { t, hasResp, staffName, timeFormat, lang } = useApp();
  const router = useRouter();
  const canEdit = hasResp('roster');
  const [open, setOpen] = useState(false);
  const [week, setWeek] = useState(addDays(startOfWeek(klToday()), 7));

  const { data, loading } = useAsync(async () => {
    return (must(await sb().from('rosters').select('*').order('week_start', { ascending: false }).limit(30)) as Roster[]) || [];
  }, []);

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('roster.title')}
        subtitle={canEdit ? t('roster.subtitle') : t('roster.subtitleStaff')}
        action={
          canEdit && (
            <Button icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>
              {t('roster.new')}
            </Button>
          )
        }
      />
      {loading && !data ? (
        <Loading />
      ) : !data?.length ? (
        <Card>
          <Empty icon={<CalendarDays className="size-10" />} title={canEdit ? t('roster.empty') : t('roster.emptyStaff')} />
        </Card>
      ) : (
        <div className="space-y-2">
          {data.map((r) => (
            <Link key={r.id} href={`/roster/edit/?id=${r.id}`} className="block">
              <Card className="flex flex-wrap items-center justify-between gap-2 transition hover:ring-brand-300">
                <div>
                  <p className="font-medium">
                    {t('roster.week')} {fmtDate(r.week_start)} – {fmtDate(addDays(r.week_start, 6))}
                  </p>
                  <p className="text-xs text-neutral-500">
                    {r.submitted_at ? `${t('roster.submittedBy')} ${staffName(r.prepared_by)} · ${fmtDateTime(r.submitted_at, timeFormat, lang)}` : t('roster.notSubmitted')}
                  </p>
                </div>
                <ApprovalBadge status={r.status} />
              </Card>
            </Link>
          ))}
        </div>
      )}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t('roster.new')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => router.push(`/roster/edit/?week=${startOfWeek(week)}`)}>{t('common.continue')}</Button>
          </>
        }
      >
        <Field label={t('roster.weekStart')} hint={t('roster.weekStartHint')} htmlFor="wk">
          <Input id="wk" type="date" value={week} onChange={(e) => setWeek(e.target.value)} />
        </Field>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          {fmtDate(startOfWeek(week))} – {fmtDate(addDays(startOfWeek(week), 6))}
        </p>
      </Modal>
    </div>
  );
}
