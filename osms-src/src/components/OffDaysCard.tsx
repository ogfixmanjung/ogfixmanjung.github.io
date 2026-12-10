'use client';

import { CalendarOff, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '@/lib/app';
import { fmtDate, klToday } from '@/lib/format';
import { must, useAsync } from '@/lib/hooks';
import type { MessageKey } from '@/lib/messages';
import { sb } from '@/lib/supabase';
import { OFF_KINDS, type OffDay, type OffKind } from '@/lib/types';
import { Badge, Button, Card, Field, Input, Modal, SectionTitle, Select } from './ui';

/** Hari cuti pekerja: tugasan harian tidak dijana pada tarikh ini */
export function OffDaysCard({ staffId }: { staffId: string }) {
  const { t, isOwner, hasResp, me, toast, toastError } = useApp();
  const canEdit = isOwner || (hasResp('roster') && staffId !== me?.id);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ from: klToday(), to: klToday(), kind: 'off' as OffKind, note: '' });
  const from = klToday(-30);

  const { data, reload } = useAsync(async () => {
    return (must(await sb().from('staff_off_days').select('*').eq('staff_id', staffId).gte('off_date', from).order('off_date')) as OffDay[]) || [];
  }, [staffId]);

  async function add() {
    if (!f.from || (f.to && f.to < f.from)) return;
    const dates: string[] = [];
    for (let d = new Date(`${f.from}T00:00:00Z`); d <= new Date(`${f.to || f.from}T00:00:00Z`) && dates.length < 62; d = new Date(d.getTime() + 86400e3)) {
      dates.push(d.toISOString().slice(0, 10));
    }
    setBusy(true);
    try {
      must(
        await sb()
          .from('staff_off_days')
          .upsert(
            dates.map((off_date) => ({ staff_id: staffId, off_date, kind: f.kind, note: f.note.trim() || null })),
            { onConflict: 'staff_id,off_date' },
          )
          .select('id'),
      );
      toast(t('common.saved'));
      setOpen(false);
      reload();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  async function remove(o: OffDay) {
    if (!confirm(t('common.confirmDelete'))) return;
    try {
      must(await sb().from('staff_off_days').delete().eq('id', o.id).select('id'));
      reload();
    } catch (e) {
      toastError(e);
    }
  }

  const upcoming = (data || []).filter((o) => o.off_date >= klToday());
  const past = (data || []).filter((o) => o.off_date < klToday());

  return (
    <Card>
      <SectionTitle
        action={
          canEdit && (
            <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>
              {t('offdays.add')}
            </Button>
          )
        }
      >
        {t('offdays.title')}
      </SectionTitle>
      <p className="mb-3 text-xs text-neutral-500">{t('offdays.hint')}</p>
      {!data?.length ? (
        <p className="flex items-center gap-2 text-sm text-neutral-500">
          <CalendarOff className="size-4" /> {t('offdays.none')}
        </p>
      ) : (
        <ul className="divide-y divide-neutral-100 text-sm dark:divide-neutral-800">
          {[...upcoming, ...past.reverse().slice(0, 5)].map((o) => (
            <li key={o.id} className="flex items-center gap-2 py-2">
              <span className={o.off_date < klToday() ? 'text-neutral-400 tabular-nums' : 'font-medium tabular-nums'}>{fmtDate(o.off_date)}</span>
              <Badge tone={o.kind === 'mc' ? 'red' : o.kind === 'off' ? 'neutral' : 'blue'}>{t(`offKind.${o.kind}` as MessageKey)}</Badge>
              {o.source === 'roster' && <Badge tone="brand">{t('offdays.fromRoster')}</Badge>}
              <span className="min-w-0 flex-1 truncate text-neutral-500">{o.note}</span>
              {(isOwner || (canEdit && o.source === 'manual')) && (
                <button onClick={() => remove(o)} className="rounded-lg p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10" aria-label={t('common.delete')}>
                  <Trash2 className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t('offdays.add')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={add} loading={busy} disabled={!f.from || (!!f.to && f.to < f.from)}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('offdays.from')} htmlFor="of">
            <Input id="of" type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value, to: f.to < e.target.value ? e.target.value : f.to })} />
          </Field>
          <Field label={t('offdays.to')} htmlFor="ot">
            <Input id="ot" type="date" min={f.from} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
          </Field>
        </div>
        <Field label={t('offdays.kind')} htmlFor="ok">
          <Select id="ok" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as OffKind })}>
            {OFF_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`offKind.${k}` as MessageKey)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={`${t('offdays.note')} (${t('common.optional')})`} htmlFor="on">
          <Input id="on" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
      </Modal>
    </Card>
  );
}
