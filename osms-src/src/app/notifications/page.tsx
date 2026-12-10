'use client';

import { Bell, CheckCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Button, Card, Empty, Loading, PageHeader, cx } from '@/components/ui';
import { useApp } from '@/lib/app';
import { fmtRelative } from '@/lib/format';
import { must, useAsync } from '@/lib/hooks';
import type { MessageKey } from '@/lib/messages';
import { sb } from '@/lib/supabase';
import type { NotificationRow } from '@/lib/types';

export default function NotificationsPage() {
  const { t, lang, refreshUnread, toastError, staffName } = useApp();
  const router = useRouter();
  const { data, loading, reload } = useAsync(async () => {
    return must(await sb().from('notifications').select('*').order('created_at', { ascending: false }).limit(100)) as NotificationRow[];
  }, []);

  async function markAll() {
    try {
      must(await sb().from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null).select('id'));
      await reload();
      refreshUnread();
    } catch (e) {
      toastError(e);
    }
  }

  async function open(n: NotificationRow) {
    if (!n.read_at) {
      await sb().from('notifications').update({ read_at: new Date().toISOString() }).eq('id', n.id);
      refreshUnread();
    }
    if (n.link) router.push(n.link);
  }

  const unread = (data || []).filter((n) => !n.read_at).length;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHeader
        title={t('notif.title')}
        action={
          unread > 0 && (
            <Button variant="secondary" size="sm" onClick={markAll} icon={<CheckCheck className="size-4" />}>
              {t('notif.markAll')}
            </Button>
          )
        }
      />
      {loading && !data ? (
        <Loading />
      ) : !data?.length ? (
        <Card>
          <Empty icon={<Bell className="size-10" />} title={t('notif.empty')} />
        </Card>
      ) : (
        <Card className="divide-y divide-neutral-100 p-0 sm:p-0 dark:divide-neutral-800">
          {data.map((n) => {
            const key = `notif.${n.type}` as MessageKey;
            const staffId = typeof n.data?.staff_id === 'string' ? n.data.staff_id : null;
            return (
              <button key={n.id} onClick={() => open(n)} className="flex w-full items-start gap-3 px-4 py-3.5 text-left transition hover:bg-neutral-50 dark:hover:bg-neutral-800/60">
                <span className={cx('mt-1.5 size-2 shrink-0 rounded-full', n.read_at ? 'bg-transparent' : 'bg-brand-600')} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className={cx('block text-sm', !n.read_at && 'font-semibold')}>
                    {t(key) !== key ? t(key) : n.type}
                    {staffId ? ` · ${staffName(staffId)}` : ''}
                  </span>
                  <span className="block truncate text-sm text-neutral-600 dark:text-neutral-400">{n.title}</span>
                  {n.body && <span className="block text-sm text-neutral-500">“{n.body}”</span>}
                </span>
                <span className="shrink-0 text-xs text-neutral-400">{fmtRelative(n.created_at, lang)}</span>
              </button>
            );
          })}
        </Card>
      )}
    </div>
  );
}
