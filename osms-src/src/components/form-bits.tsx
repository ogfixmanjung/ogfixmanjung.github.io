'use client';

import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '@/lib/app';
import type { DraftItem } from '@/lib/types';
import { useManagedStaff } from './filters';
import { avatarUrl } from './task-bits';
import { Avatar, Button, Input, cx } from './ui';

export function ChecklistEditor({ items, onChange }: { items: DraftItem[]; onChange: (v: DraftItem[]) => void }) {
  const { t } = useApp();
  const [draft, setDraft] = useState('');
  const add = (kind: 'item' | 'heading' = 'item') => {
    const v = draft.trim();
    if (!v) return;
    onChange([...items, kind === 'heading' ? { text: v, kind } : { text: v }]);
    setDraft('');
  };
  const move = (i: number, d: number) => {
    const next = [...items];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x);
    onChange(next);
  };
  const patch = (i: number, p: Partial<DraftItem>) => onChange(items.map((x, j) => (j === i ? { ...x, ...p } : x)));
  let n = 0;
  return (
    <div className="space-y-2">
      {items.map((it, i) => {
        const heading = it.kind === 'heading';
        if (!heading) n++;
        return (
          <div key={i} className={cx('flex flex-wrap items-center gap-1.5 sm:flex-nowrap', heading && 'pt-2')}>
            <span className="w-5 text-right text-xs text-neutral-400 tabular-nums">{heading ? '§' : `${n}.`}</span>
            <Input
              value={it.text}
              onChange={(e) => patch(i, { text: e.target.value })}
              className={cx('h-10 min-w-0 flex-1', heading && 'font-semibold')}
              aria-label={`${t('taskForm.checklist')} ${i + 1}`}
            />
            {!heading && (
              <button
                type="button"
                onClick={() => patch(i, { conditional: !it.conditional })}
                aria-pressed={!!it.conditional}
                title={t('checklist.conditionalHint')}
                className={cx(
                  'rounded-lg px-2 py-1.5 text-xs font-medium whitespace-nowrap ring-1',
                  it.conditional ? 'bg-amber-50 text-amber-800 ring-amber-300 dark:bg-amber-500/15 dark:text-amber-200' : 'text-neutral-500 ring-neutral-200 dark:ring-neutral-700',
                )}
              >
                {t('checklist.conditional')}
              </button>
            )}
            <button type="button" disabled={i === 0} onClick={() => move(i, -1)} className="rounded-lg p-2 text-neutral-500 hover:bg-neutral-100 disabled:opacity-30 dark:hover:bg-neutral-800" aria-label="↑">
              <ArrowUp className="size-4" />
            </button>
            <button type="button" disabled={i === items.length - 1} onClick={() => move(i, 1)} className="rounded-lg p-2 text-neutral-500 hover:bg-neutral-100 disabled:opacity-30 dark:hover:bg-neutral-800" aria-label="↓">
              <ArrowDown className="size-4" />
            </button>
            <button type="button" onClick={() => onChange(items.filter((_, j) => j !== i))} className="rounded-lg p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10" aria-label={t('common.delete')}>
              <Trash2 className="size-4" />
            </button>
          </div>
        );
      })}
      <div className="flex flex-wrap gap-2 sm:flex-nowrap">
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
          placeholder={t('taskForm.itemPlaceholder')}
          className="h-10 min-w-0 flex-1"
          aria-label={t('taskForm.addItem')}
        />
        <Button type="button" variant="secondary" onClick={() => add()} icon={<Plus className="size-4" />} disabled={!draft.trim()}>
          {t('taskForm.addItem')}
        </Button>
        <Button type="button" variant="ghost" onClick={() => add('heading')} disabled={!draft.trim()}>
          {t('checklist.addHeading')}
        </Button>
      </div>
      {items.some((x) => x.conditional) && <p className="text-xs text-neutral-500">{t('checklist.conditionalHint')}</p>}
    </div>
  );
}

/** Tukar item daripada pangkalan data kepada item borang */
export function toDraft(items: (DraftItem | string)[] | null | undefined): DraftItem[] {
  return (items || []).map((c) => (typeof c === 'string' ? { text: c } : { text: c.text, kind: c.kind === 'heading' ? 'heading' : undefined, conditional: c.conditional || undefined }));
}

/** Item borang → JSON untuk disimpan */
export function fromDraft(items: DraftItem[]): DraftItem[] {
  return items
    .map((x) => ({ ...x, text: x.text.trim() }))
    .filter((x) => x.text)
    .map((x) => (x.kind === 'heading' ? { text: x.text, kind: 'heading' as const } : x.conditional ? { text: x.text, conditional: true } : { text: x.text }));
}

/** Pilih seorang atau lebih pekerja */
export function StaffPicker({ value, onChange, multiple = true, excludeSelf }: { value: string[]; onChange: (v: string[]) => void; multiple?: boolean; excludeSelf?: boolean }) {
  const { t, me, isOwner } = useApp();
  const staff = useManagedStaff().filter((s) => (excludeSelf || !isOwner ? s.id !== me?.id : true));
  const toggle = (id: string) => {
    if (!multiple) return onChange([id]);
    onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  };
  return (
    <div className="space-y-2">
      {multiple && (
        <div className="flex flex-wrap gap-1.5">
          {value.length > 0 && (
            <button type="button" onClick={() => onChange([])} className="rounded-full px-2.5 py-1 text-xs text-neutral-500 hover:underline">
              {t('common.reset')}
            </button>
          )}
        </div>
      )}
      <div className="grid max-h-72 gap-1.5 overflow-y-auto rounded-xl p-0.5 sm:grid-cols-2">
        {staff.map((s) => {
          const on = value.includes(s.id);
          return (
            <button
              type="button"
              key={s.id}
              onClick={() => toggle(s.id)}
              aria-pressed={on}
              className={cx(
                'flex items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm ring-1 transition',
                on ? 'bg-brand-50 ring-brand-500 dark:bg-brand-900/40' : 'ring-neutral-200 hover:bg-neutral-50 dark:ring-neutral-700 dark:hover:bg-neutral-800',
              )}
            >
              <Avatar name={s.full_name} url={avatarUrl(s.avatar_path)} size={28} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{s.display_name || s.full_name}</span>
                <span className="block text-xs text-neutral-500">
                  {s.employee_code}
                  {s.employment_status === 'on_leave' && ` · ${t('empStatus.on_leave')}`}
                </span>
              </span>
              <span className={cx('size-5 shrink-0 rounded-full ring-1', on ? 'bg-brand-600 ring-brand-600' : 'ring-neutral-300 dark:ring-neutral-600')} aria-hidden>
                {on && (
                  <svg viewBox="0 0 20 20" className="size-5 text-white" fill="currentColor">
                    <path d="M8.2 13.3 5 10.1l1.1-1.1 2.1 2.1 5.7-5.7L15 6.5z" />
                  </svg>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
