'use client';

import { CalendarDays, ClipboardCheck, ListChecks, Truck, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useApp } from '@/lib/app';
import { useAsync } from '@/lib/hooks';
import { sb } from '@/lib/supabase';
import { Card, SectionTitle, cx } from './ui';

/** Kad pemilik: perkara yang menunggu kelulusan / tindakan */
export function OwnerApprovals() {
  const { t } = useApp();
  const { data } = useAsync(async () => {
    const c = sb();
    const count = async (q: PromiseLike<{ count: number | null; error: unknown }>) => {
      const r = await q;
      if (r.error) throw r.error;
      return r.count || 0;
    };
    const [tasks, rosters, reports, runs, follow] = await Promise.all([
      count(c.from('tasks').select('id', { count: 'exact', head: true }).eq('status', 'pending_review')),
      count(c.from('rosters').select('id', { count: 'exact', head: true }).eq('status', 'pending_approval')),
      count(c.from('supplier_reports').select('id', { count: 'exact', head: true }).eq('status', 'pending_approval')),
      count(c.from('payroll_runs').select('id', { count: 'exact', head: true }).eq('status', 'pending_approval')),
      count(c.from('task_followups').select('id', { count: 'exact', head: true }).eq('status', 'open')),
    ]);
    return { tasks, rosters, reports, runs, follow };
  }, []);

  const items = [
    { key: 'tasks', label: t('approvals.tasks'), n: data?.tasks, href: '/approvals/', icon: ClipboardCheck },
    { key: 'rosters', label: t('approvals.rosters'), n: data?.rosters, href: '/roster/', icon: CalendarDays },
    { key: 'reports', label: t('approvals.supplier'), n: data?.reports, href: '/suppliers/?tab=statements', icon: Truck },
    { key: 'runs', label: t('approvals.payroll'), n: data?.runs, href: '/payroll/', icon: Wallet },
    { key: 'follow', label: t('nav.followups'), n: data?.follow, href: '/followups/', icon: ListChecks },
  ];

  return (
    <Card>
      <SectionTitle>{t('approvals.waitingYou')}</SectionTitle>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {items.map((x) => (
          <Link
            key={x.key}
            href={x.href}
            className={cx(
              'flex flex-col gap-1 rounded-xl px-3 py-2.5 ring-1 transition hover:ring-brand-300',
              x.n ? 'bg-amber-50 ring-amber-200 dark:bg-amber-500/10 dark:ring-amber-500/30' : 'ring-neutral-200 dark:ring-neutral-800',
            )}
          >
            <span className="flex items-center gap-1.5 text-xs text-neutral-500">
              <x.icon className="size-3.5" /> {x.label}
            </span>
            <span className="text-xl font-semibold tabular-nums">{x.n ?? '—'}</span>
          </Link>
        ))}
      </div>
    </Card>
  );
}
