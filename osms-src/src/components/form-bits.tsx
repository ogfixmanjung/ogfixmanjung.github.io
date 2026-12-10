'use client';

import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '@/lib/app';
import { useManagedStaff } from './filters';
import { avatarUrl } from './task-bits';
import { Avatar, Button, Input, cx } from './ui';

export function ChecklistEditor({ items, onChange }: { items: string[]; onChange: (v: string[]) => void }) {
  const { t } = useApp();
  const [draft, setDraft] = useState('');
  const add = () => {
    const v = draft.trim();
    if (!v) return;
    onChange([...items, v]);
    setDraft('');
  };
  const move = (i: number, d: number) => {
    const next = [...items];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x);
    onChange(next);
  };
  return (
    <div className="space-y-2">
      {items.map((it, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <span className="w-5 text-right text-xs text-neutral-400 tabular-nums">{i + 1}.</span>
          <Input value={it} onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))} className="h-10" aria-label={`${t('taskForm.checklist')} ${i + 1}`} />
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
      ))}
      <div className="flex gap-2">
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
          className="h-10"
          aria-label={t('taskForm.addItem')}
        />
        <Button type="button" variant="secondary" onClick={add} icon={<Plus className="size-4" />} disabled={!draft.trim()}>
          {t('taskForm.addItem')}
        </Button>
      </div>
    </div>
  );
}

/** Pilih seorang atau lebih pekerja, dengan pilihan pantas ikut jabatan */
export function StaffPicker({ value, onChange, multiple = true, excludeSelf }: { value: string[]; onChange: (v: string[]) => void; multiple?: boolean; excludeSelf?: boolean }) {
  const { t, refs, refName, me, isOwner } = useApp();
  const staff = useManagedStaff().filter((s) => (excludeSelf || !isOwner ? s.id !== me?.id : true));
  const toggle = (id: string) => {
    if (!multiple) return onChange([id]);
    onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  };
  const pickDept = (deptId: string) => {
    const ids = refs.staffDepartments.filter((x) => x.department_id === deptId).map((x) => x.staff_id);
    const allowed = ids.filter((id) => staff.some((s) => s.id === id));
    onChange(Array.from(new Set([...value, ...allowed])));
  };
  return (
    <div className="space-y-2">
      {multiple && (
        <div className="flex flex-wrap gap-1.5">
          <span className="self-center text-xs text-neutral-500">{t('taskForm.byDepartment')}:</span>
          {refs.departments
            .filter((d) => d.is_active)
            .map((d) => (
              <button key={d.id} type="button" onClick={() => pickDept(d.id)} className="rounded-full bg-neutral-100 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-brand-50 hover:text-brand-700 dark:bg-neutral-800 dark:text-neutral-300">
                + {refName(d)}
              </button>
            ))}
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
