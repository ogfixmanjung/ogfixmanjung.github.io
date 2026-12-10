'use client';

import { CheckCheck } from 'lucide-react';
import { TaskRow } from '@/components/task-bits';
import { Card, Empty, Loading, PageHeader } from '@/components/ui';
import { useApp } from '@/lib/app';
import { fmtRelative } from '@/lib/format';
import { must, useAsync } from '@/lib/hooks';
import { sb } from '@/lib/supabase';
import type { Task } from '@/lib/types';

export default function ApprovalsPage() {
  const { t, me, isManager, lang } = useApp();
  const { data, loading } = useAsync(async () => {
    const rows = must(await sb().from('tasks').select('*').eq('status', 'pending_review').neq('assignee_id', me!.id).order('submitted_at')) as Task[];
    return rows;
  }, [me?.id]);

  if (!isManager) return <p className="text-sm text-neutral-500">{t('error.forbidden')}</p>;

  return (
    <div className="space-y-5">
      <PageHeader title={t('approvals.title')} subtitle={data ? `${data.length} ${t('status.pending_review').toLowerCase()}` : undefined} />
      {loading && !data ? (
        <Loading />
      ) : !data?.length ? (
        <Card>
          <Empty icon={<CheckCheck className="size-10" />} title={t('approvals.empty')} />
        </Card>
      ) : (
        <div className="space-y-2">
          {data.map((x) => (
            <div key={x.id}>
              <TaskRow task={x} showAssignee />
              {x.submitted_at && <p className="mt-1 ml-4 text-xs text-neutral-400">{fmtRelative(x.submitted_at, lang)}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
