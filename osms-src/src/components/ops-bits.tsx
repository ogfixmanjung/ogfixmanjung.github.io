'use client';

import { Check, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useApp } from '@/lib/app';
import type { MessageKey } from '@/lib/messages';
import type { ChecklistItem, ItemStatus, PayrollItem, ReturnStatus, RosterStatus } from '@/lib/types';
import { Badge, Button, Field, Input, Modal, Textarea, type Tone } from './ui';

/** RM 1,234.50 */
export function fmtRM(n: number | string | null | undefined): string {
  if (n === null || n === undefined || n === '') return '—';
  const v = Number(n);
  return `RM ${v.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function num(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

const APPROVAL_TONE: Record<RosterStatus, Tone> = {
  draft: 'neutral',
  pending_approval: 'purple',
  approved: 'green',
  rejected: 'red',
  published: 'brand',
};

export function ApprovalBadge({ status }: { status: RosterStatus | null | undefined }) {
  const { t } = useApp();
  if (!status) return <Badge>{t('approval.none')}</Badge>;
  return <Badge tone={APPROVAL_TONE[status]}>{t(`approval.${status}` as MessageKey)}</Badge>;
}

export const ITEM_TONE: Record<ItemStatus, Tone> = {
  not_started: 'neutral',
  in_progress: 'blue',
  done: 'green',
  na: 'neutral',
  deferred: 'amber',
};

export function ItemStatusBadge({ status }: { status: ItemStatus }) {
  const { t } = useApp();
  return <Badge tone={ITEM_TONE[status]}>{t(`item.${status}` as MessageKey)}</Badge>;
}

export function itemStatus(c: ChecklistItem): ItemStatus {
  return c.status || (c.done ? 'done' : 'not_started');
}

/** Statistik checklist. N/A tidak dikira dalam pembahagi peratus. */
export function checklistStats(list: ChecklistItem[] | null | undefined) {
  const items = (list || []).filter((c) => c.kind !== 'heading');
  const s = { total: items.length, done: 0, na: 0, deferred: 0, open: 0, pct: null as number | null };
  for (const c of items) {
    const st = itemStatus(c);
    if (st === 'done') s.done++;
    else if (st === 'na') s.na++;
    else if (st === 'deferred') s.deferred++;
    else s.open++;
  }
  const den = s.total - s.na;
  s.pct = den > 0 ? Math.round((s.done / den) * 100) : null;
  return s;
}

/** Modal ringkas: sebab wajib (dan tarikh pilihan) */
export function ReasonModal({
  open,
  title,
  label,
  hint,
  confirmLabel,
  withDate,
  dateLabel,
  minDate,
  busy,
  danger,
  onClose,
  onSubmit,
}: {
  open: boolean;
  title: string;
  label: string;
  hint?: string;
  confirmLabel?: string;
  withDate?: boolean;
  dateLabel?: string;
  minDate?: string;
  busy?: boolean;
  danger?: boolean;
  onClose: () => void;
  onSubmit: (reason: string, date: string) => void | Promise<void>;
}) {
  const { t } = useApp();
  const [reason, setReason] = useState('');
  const [date, setDate] = useState('');
  const valid = reason.trim().length > 0 && (!withDate || !!date);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            disabled={!valid}
            loading={busy}
            onClick={async () => {
              await onSubmit(reason.trim(), date);
              setReason('');
              setDate('');
            }}
          >
            {confirmLabel || t('common.save')}
          </Button>
        </>
      }
    >
      <Field label={label} hint={hint} required htmlFor="reason-modal">
        <Textarea id="reason-modal" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
      </Field>
      {withDate && (
        <Field label={dateLabel || t('common.date')} required htmlFor="reason-date">
          <Input id="reason-date" type="date" min={minDate} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      )}
    </Modal>
  );
}

/** Butang lulus / tolak (pemilik) dengan sebab wajib untuk tolak */
export function ReviewActions({ onApprove, onReject, busy, approveLabel, rejectLabel }: { onApprove: () => void; onReject: (note: string) => Promise<boolean | void>; busy?: boolean; approveLabel?: string; rejectLabel?: string }) {
  const { t } = useApp();
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => setOpen(true)} icon={<X className="size-4" />} disabled={busy}>
          {rejectLabel || t('approval.reject')}
        </Button>
        <Button variant="success" onClick={onApprove} loading={busy} icon={<Check className="size-4" />}>
          {approveLabel || t('approval.approve')}
        </Button>
      </div>
      <ReasonModal
        open={open}
        title={rejectLabel || t('approval.reject')}
        label={t('approval.rejectReason')}
        confirmLabel={rejectLabel || t('approval.reject')}
        busy={busy}
        onClose={() => setOpen(false)}
        onSubmit={async (r) => {
          const res = await onReject(r);
          if (res !== false) setOpen(false);
        }}
      />
    </>
  );
}

/** Kotak maklumat berwarna */
export function Notice({ tone, title, children }: { tone: 'amber' | 'neutral' | 'brand' | 'purple' | 'green' | 'red'; title?: string; children?: ReactNode }) {
  const tones = {
    amber: 'bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200',
    neutral: 'bg-neutral-100 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200',
    brand: 'bg-brand-50 text-brand-900 dark:bg-brand-500/10 dark:text-brand-100',
    purple: 'bg-violet-50 text-violet-900 dark:bg-violet-500/10 dark:text-violet-200',
    green: 'bg-emerald-50 text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200',
    red: 'bg-red-50 text-red-900 dark:bg-red-500/10 dark:text-red-200',
  };
  return (
    <div className={`rounded-xl px-4 py-3 text-sm ${tones[tone]}`}>
      {title && <p className="font-semibold">{title}</p>}
      {children && <div className={title ? 'mt-0.5' : ''}>{children}</div>}
    </div>
  );
}

/** Pemilih bulan: nilai sentiasa YYYY-MM-01 */
export function MonthInput({ value, onChange, id }: { value: string; onChange: (v: string) => void; id?: string }) {
  return <Input id={id} type="month" value={value.slice(0, 7)} onChange={(e) => e.target.value && onChange(`${e.target.value}-01`)} className="w-auto" />;
}

export function fmtMonth(iso: string | null | undefined): string {
  if (!iso) return '—';
  return `${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/** Sama seperti payroll_item_missing() dalam pangkalan data */
export function missingFields(i: PayrollItem): string[] {
  const m: string[] = [];
  if (i.basic_pay == null) m.push('basic_pay');
  if (Number(i.ot_hours) > 0 && i.ot_rate == null) m.push('ot_rate');
  if (i.epf_employee == null || i.epf_employer == null) m.push('epf');
  if (i.socso_employee == null || i.socso_employer == null) m.push('socso');
  if (i.eis_employee == null || i.eis_employer == null) m.push('eis');
  if (i.pcb == null) m.push('pcb');
  return m;
}


export const RETURN_TONE: Record<ReturnStatus, Tone> = {
  belum_diproses: 'neutral',
  menunggu_supplier: 'amber',
  diluluskan: 'blue',
  ditolak: 'red',
  dalam_penghantaran: 'purple',
  selesai: 'green',
};

