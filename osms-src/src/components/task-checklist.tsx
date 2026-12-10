'use client';

import { CalendarClock, Check, CircleDashed, Clock, MessageSquareText, MinusCircle } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '@/lib/app';
import { fmtDate, fmtDateTime, klToday } from '@/lib/format';
import { must } from '@/lib/hooks';
import type { MessageKey } from '@/lib/messages';
import { sb } from '@/lib/supabase';
import type { ChecklistItem, ItemStatus, Task } from '@/lib/types';
import { ItemStatusBadge, checklistStats, itemStatus } from './ops-bits';
import { Badge, Button, Card, Field, Input, Modal, Progress, SectionTitle, Textarea, cx } from './ui';

const QUICK: { s: ItemStatus; icon: typeof Check }[] = [
  { s: 'not_started', icon: CircleDashed },
  { s: 'in_progress', icon: Clock },
  { s: 'done', icon: Check },
  { s: 'na', icon: MinusCircle },
  { s: 'deferred', icon: CalendarClock },
];

/**
 * Checklist tugasan dengan 5 status bagi setiap item:
 * Belum Mula · Dalam Proses · Selesai · Tidak Berkaitan (N/A) · Tertangguh.
 */
export function TaskChecklist({ task, editable, onChange }: { task: Task; editable: boolean; onChange: (t: Task) => void }) {
  const { t, staffName, timeFormat, lang, toastError } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const [modal, setModal] = useState<null | { item: ChecklistItem; status: ItemStatus }>(null);
  const [reason, setReason] = useState('');
  const [date, setDate] = useState('');
  const [note, setNote] = useState('');
  const stats = checklistStats(task.checklist);
  if (!stats.total) return null;

  async function update(item: ChecklistItem, status: ItemStatus, r?: string, d?: string, n?: string | null) {
    setBusy(item.id);
    try {
      const res = must(
        await sb().rpc('task_item_update', {
          p_task: task.id,
          p_item: item.id,
          p_status: status,
          p_reason: r ?? null,
          p_follow_up: d || null,
          p_note: n === undefined ? item.note || null : n,
        }),
      ) as Task;
      onChange(res);
      return true;
    } catch (e) {
      toastError(e);
      return false;
    } finally {
      setBusy(null);
    }
  }

  function choose(item: ChecklistItem, status: ItemStatus) {
    if (status === 'na' || status === 'deferred') {
      setReason(status === itemStatus(item) ? item.reason || '' : '');
      setDate(item.follow_up_date || '');
      setNote(item.note || '');
      setModal({ item, status });
      return;
    }
    update(item, status);
  }

  function openNote(item: ChecklistItem) {
    setReason(item.reason || '');
    setDate(item.follow_up_date || '');
    setNote(item.note || '');
    setModal({ item, status: itemStatus(item) });
  }

  const needReason = modal && (modal.status === 'na' || modal.status === 'deferred');
  const modalValid = !modal || ((!needReason || reason.trim()) && (modal.status !== 'deferred' || date));

  return (
    <Card>
      <SectionTitle
        action={
          <span className="text-sm text-neutral-500 tabular-nums">
            {t('task.checklistProgress', { done: stats.done, total: stats.total - stats.na })}
            {stats.pct !== null && ` · ${stats.pct}%`}
          </span>
        }
      >
        {t('tasks.checklist')}
      </SectionTitle>
      <Progress value={stats.pct} className="mb-2" />
      <div className="mb-3 flex flex-wrap gap-1.5 text-xs">
        <Badge tone="green">
          {t('item.done')}: {stats.done}
        </Badge>
        <Badge>
          {t('item.na')}: {stats.na}
        </Badge>
        <Badge tone="amber">
          {t('item.deferred')}: {stats.deferred}
        </Badge>
        <Badge tone="blue">
          {t('checklist.open')}: {stats.open}
        </Badge>
      </div>
      {editable && <p className="mb-2 text-xs text-neutral-500">{t('checklist.howTo')}</p>}
      <ul className="space-y-1">
        {task.checklist.map((item) => {
          if (item.kind === 'heading') {
            return (
              <li key={item.id} className="pt-3 pb-1 text-xs font-semibold tracking-wide text-brand-700 uppercase dark:text-brand-300">
                {item.text}
              </li>
            );
          }
          const st = itemStatus(item);
          return (
            <li key={item.id} className={cx('rounded-xl px-2 py-2.5', st === 'done' && 'bg-emerald-50/50 dark:bg-emerald-500/5')} data-item={item.text}>
              <div className="flex flex-wrap items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className={cx('text-[15px]', (st === 'done' || st === 'na') && 'text-neutral-500')}>
                    {item.text}
                    {item.conditional && (
                      <Badge tone="amber" className="ml-1.5 align-middle">
                        {t('checklist.conditional')}
                      </Badge>
                    )}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-neutral-500">
                    <ItemStatusBadge status={st} />
                    {st === 'done' && item.done_at && (
                      <span>
                        {staffName(item.done_by)} · {fmtDateTime(item.done_at, timeFormat, lang)}
                      </span>
                    )}
                    {item.reason && <span>“{item.reason}”</span>}
                    {st === 'deferred' && item.follow_up_date && (
                      <span className="font-medium text-amber-700 dark:text-amber-300">
                        {t('item.followUpOn')} {fmtDate(item.follow_up_date)}
                      </span>
                    )}
                    {item.note && <span className="rounded bg-neutral-100 px-1.5 dark:bg-neutral-800">{item.note}</span>}
                  </div>
                </div>
                {editable && (
                  <button onClick={() => openNote(item)} className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800" title={t('item.note')} aria-label={`${t('item.note')}: ${item.text}`}>
                    <MessageSquareText className="size-4" />
                  </button>
                )}
              </div>
              {editable && (
                <div className="mt-2 flex flex-wrap gap-1" role="radiogroup" aria-label={item.text}>
                  {QUICK.map(({ s, icon: Icon }) => (
                    <button
                      key={s}
                      role="radio"
                      aria-checked={st === s}
                      disabled={busy === item.id}
                      onClick={() => choose(item, s)}
                      className={cx(
                        'inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium ring-1 transition disabled:opacity-50',
                        st === s
                          ? s === 'done'
                            ? 'bg-emerald-600 text-white ring-emerald-600'
                            : s === 'deferred'
                              ? 'bg-amber-500 text-white ring-amber-500'
                              : s === 'in_progress'
                                ? 'bg-blue-600 text-white ring-blue-600'
                                : 'bg-neutral-700 text-white ring-neutral-700'
                          : 'text-neutral-600 ring-neutral-200 hover:bg-neutral-50 dark:text-neutral-300 dark:ring-neutral-700 dark:hover:bg-neutral-800',
                      )}
                    >
                      <Icon className="size-3.5" aria-hidden />
                      {t(`item.${s}` as MessageKey)}
                    </button>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <Modal
        open={!!modal}
        onClose={() => setModal(null)}
        title={modal ? `${t(`item.${modal.status}` as MessageKey)} — ${modal.item.text}` : ''}
        footer={
          <>
            <Button variant="secondary" onClick={() => setModal(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              disabled={!modalValid}
              loading={!!modal && busy === modal.item.id}
              onClick={async () => {
                if (!modal) return;
                if (await update(modal.item, modal.status, needReason ? reason.trim() : undefined, modal.status === 'deferred' ? date : undefined, note.trim() || null)) setModal(null);
              }}
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        {needReason && (
          <Field label={modal!.status === 'na' ? t('item.naReason') : t('item.deferReason')} required htmlFor="ir">
            <Textarea id="ir" value={reason} onChange={(e) => setReason(e.target.value)} className="min-h-20" autoFocus />
            {modal!.status === 'na' && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {(['item.naNoEvent', 'item.naNotApplicable'] as MessageKey[]).map((k) => (
                  <button key={k} type="button" onClick={() => setReason(t(k))} className="rounded-full bg-neutral-100 px-2.5 py-1 text-xs dark:bg-neutral-800">
                    {t(k)}
                  </button>
                ))}
              </div>
            )}
          </Field>
        )}
        {modal?.status === 'deferred' && (
          <Field label={t('item.followUpDate')} required htmlFor="fd">
            <Input id="fd" type="date" min={klToday()} value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        )}
        <Field label={`${t('item.note')} (${t('common.optional')})`} hint={t('item.noteHint')} htmlFor="in">
          <Input id="in" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        </Field>
      </Modal>
    </Card>
  );
}
