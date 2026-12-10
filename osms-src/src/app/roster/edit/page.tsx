'use client';

import { ArrowLeft, Copy, Printer, RotateCcw, Send, Share2, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useMemo, useState } from 'react';
import { ApprovalBadge, Notice, ReasonModal, ReviewActions } from '@/components/ops-bits';
import { Button, Card, Empty, Field, Input, Loading, Modal, PageHeader, Select, Textarea, cx } from '@/components/ui';
import { useApp } from '@/lib/app';
import { addDays, dayOfWeek, fmtDate, fmtDateTime, klToday, startOfWeek } from '@/lib/format';
import { must, useAsync } from '@/lib/hooks';
import type { MessageKey } from '@/lib/messages';
import { sb } from '@/lib/supabase';
import { OFF_KINDS, type Roster, type RosterShift, type ShiftKind } from '@/lib/types';

export default function RosterEditPage() {
  return (
    <Suspense fallback={<Loading />}>
      <RosterEdit />
    </Suspense>
  );
}

function shiftHours(s: Pick<RosterShift, 'kind' | 'start_time' | 'end_time' | 'break_minutes'>): number {
  if (s.kind !== 'work' || !s.start_time || !s.end_time) return 0;
  const [sh, sm] = s.start_time.split(':').map(Number);
  const [eh, em] = s.end_time.split(':').map(Number);
  let h = eh + em / 60 - (sh + sm / 60);
  if (h <= 0) h += 24;
  return Math.max(0, Math.round((h - (s.break_minutes || 0) / 60) * 100) / 100);
}

const KINDS: ShiftKind[] = ['work', ...OFF_KINDS];

function RosterEdit() {
  const { t, me, refs, isOwner, hasResp, staffName, toast, toastError, timeFormat, lang } = useApp();
  const router = useRouter();
  const sp = useSearchParams();
  const id = sp.get('id') || '';
  const weekParam = sp.get('week') || '';
  const canEdit = hasResp('roster');
  const [busy, setBusy] = useState<string | null>(null);
  const [cell, setCell] = useState<null | { staffId: string; date: string; shift?: RosterShift }>(null);
  const [form, setForm] = useState({ kind: 'work' as ShiftKind, start_time: '12:00', end_time: '21:00', break_minutes: 60, ot_hours: 0, note: '' });
  const [reopen, setReopen] = useState(false);
  const [notes, setNotes] = useState<string | null>(null);

  const { data, loading, reload } = useAsync(async () => {
    const c = sb();
    let roster: Roster | null = null;
    if (id) roster = must(await c.from('rosters').select('*').eq('id', id).maybeSingle()) as Roster | null;
    else if (weekParam) roster = (must(await c.from('rosters').select('*').eq('week_start', startOfWeek(weekParam)).limit(1)) as Roster[])[0] || null;
    const shifts = roster ? ((must(await c.from('roster_shifts').select('*').eq('roster_id', roster.id)) as RosterShift[]) || []) : [];
    return { roster, shifts };
  }, [id, weekParam]);

  const roster = data?.roster || null;
  const editable = !!roster && canEdit && (roster.status === 'draft' || roster.status === 'rejected');
  const days = roster ? Array.from({ length: 7 }, (_, i) => addDays(roster.week_start, i)) : [];

  const staffRows = useMemo(() => {
    const inRoster = new Set((data?.shifts || []).map((s) => s.staff_id));
    return refs.directory.filter((d) => inRoster.has(d.id) || (editable && d.role !== 'owner' && (d.employment_status === 'active' || d.employment_status === 'on_leave')));
  }, [refs.directory, data, editable]);

  const shiftMap = useMemo(() => {
    const m = new Map<string, RosterShift>();
    for (const s of data?.shifts || []) m.set(`${s.staff_id}|${s.work_date}`, s);
    return m;
  }, [data]);

  async function create() {
    setBusy('create');
    try {
      const r = must(await sb().from('rosters').insert({ week_start: startOfWeek(weekParam || klToday()), branch_id: me?.branch_id || null }).select('*').single()) as Roster;
      router.replace(`/roster/edit/?id=${r.id}`);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(null);
    }
  }

  async function copyPrevious() {
    if (!roster) return;
    setBusy('copy');
    try {
      const prevWeek = addDays(roster.week_start, -7);
      const prev = (must(await sb().from('rosters').select('id').eq('week_start', prevWeek).limit(1)) as { id: string }[])[0];
      if (!prev) {
        toast(t('roster.noPrevious'), 'info');
        return;
      }
      const ps = must(await sb().from('roster_shifts').select('*').eq('roster_id', prev.id)) as RosterShift[];
      const rows = ps.map((s) => ({
        roster_id: roster.id,
        staff_id: s.staff_id,
        work_date: addDays(s.work_date, 7),
        kind: s.kind,
        start_time: s.start_time,
        end_time: s.end_time,
        break_minutes: s.break_minutes,
        ot_hours: s.ot_hours,
        note: s.note,
      }));
      if (rows.length) must(await sb().from('roster_shifts').upsert(rows, { onConflict: 'roster_id,staff_id,work_date' }).select('id'));
      toast(t('roster.copied', { n: rows.length }));
      reload();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(null);
    }
  }

  function openCell(staffId: string, date: string) {
    const shift = shiftMap.get(`${staffId}|${date}`);
    if (!editable) return;
    setForm({
      kind: shift?.kind || 'work',
      start_time: shift?.start_time?.slice(0, 5) || '12:00',
      end_time: shift?.end_time?.slice(0, 5) || '21:00',
      break_minutes: shift?.break_minutes ?? 60,
      ot_hours: Number(shift?.ot_hours || 0),
      note: shift?.note || '',
    });
    setCell({ staffId, date, shift });
  }

  async function saveCell() {
    if (!cell || !roster) return;
    setBusy('cell');
    try {
      const work = form.kind === 'work';
      must(
        await sb()
          .from('roster_shifts')
          .upsert(
            {
              roster_id: roster.id,
              staff_id: cell.staffId,
              work_date: cell.date,
              kind: form.kind,
              start_time: work ? form.start_time : null,
              end_time: work ? form.end_time : null,
              break_minutes: work ? Math.max(0, Math.round(form.break_minutes)) : 0,
              ot_hours: work ? Math.max(0, form.ot_hours) : 0,
              note: form.note.trim() || null,
            },
            { onConflict: 'roster_id,staff_id,work_date' },
          )
          .select('id'),
      );
      setCell(null);
      reload();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(null);
    }
  }

  async function clearCell() {
    if (!cell?.shift) return setCell(null);
    setBusy('cell');
    try {
      must(await sb().from('roster_shifts').delete().eq('id', cell.shift.id).select('id'));
      setCell(null);
      reload();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(null);
    }
  }

  async function rpc(name: string, args: Record<string, unknown>, msg: string) {
    setBusy(name);
    try {
      must(await sb().rpc(name, args));
      toast(msg);
      reload();
      return true;
    } catch (e) {
      toastError(e);
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function saveNotes() {
    if (!roster || notes === null) return;
    try {
      must(await sb().from('rosters').update({ notes: notes.trim() || null }).eq('id', roster.id).select('id'));
      toast(t('common.saved'));
      setNotes(null);
      reload();
    } catch (e) {
      toastError(e);
    }
  }

  async function removeRoster() {
    if (!roster || !confirm(t('common.confirmDelete'))) return;
    try {
      must(await sb().from('rosters').delete().eq('id', roster.id).select('id'));
      router.replace('/roster/');
    } catch (e) {
      toastError(e);
    }
  }

  if (loading && !data) return <Loading />;

  const back = (
    <Link href="/roster/" className="mb-2 inline-flex items-center gap-1 text-sm text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200">
      <ArrowLeft className="size-4" /> {t('common.back')}
    </Link>
  );

  if (!roster) {
    return (
      <div className="space-y-5">
        <PageHeader back={back} title={t('roster.title')} />
        <Card>
          <Empty
            title={weekParam && canEdit ? `${t('roster.week')} ${fmtDate(startOfWeek(weekParam))} – ${fmtDate(addDays(startOfWeek(weekParam), 6))}` : t('error.notFound')}
            action={
              weekParam &&
              canEdit && (
                <Button onClick={create} loading={busy === 'create'}>
                  {t('roster.create')}
                </Button>
              )
            }
          />
        </Card>
      </div>
    );
  }

  const deadline = addDays(roster.week_start, -2);
  const totals = (staffId: string) => {
    const list = (data?.shifts || []).filter((s) => s.staff_id === staffId);
    return {
      hours: list.reduce((a, s) => a + shiftHours(s), 0),
      ot: list.reduce((a, s) => a + Number(s.ot_hours || 0), 0),
      off: list.filter((s) => s.kind !== 'work').length,
      days: list.filter((s) => s.kind === 'work').length,
    };
  };

  return (
    <div className="space-y-5">
      <PageHeader
        back={back}
        title={`${t('roster.week')} ${fmtDate(roster.week_start)} – ${fmtDate(addDays(roster.week_start, 6))}`}
        subtitle={`${t('roster.deadlineLabel')}: ${fmtDate(deadline)} 6:00 PTG`}
        action={
          <>
            <ApprovalBadge status={roster.status} />
            <Button variant="ghost" size="sm" icon={<Printer className="size-4" />} onClick={() => window.print()}>
              {t('common.print')}
            </Button>
          </>
        }
      />

      {roster.status === 'rejected' && roster.review_note && <Notice tone="red" title={t('approval.rejected')}>{roster.review_note}</Notice>}
      {roster.status === 'draft' && roster.review_note && <Notice tone="amber" title={t('roster.reopened')}>{roster.review_note}</Notice>}
      {roster.status === 'pending_approval' && (
        <Notice tone="purple" title={t('approval.pending_approval')}>
          {t('roster.pendingHint')} {roster.submitted_at && `· ${staffName(roster.prepared_by)} · ${fmtDateTime(roster.submitted_at, timeFormat, lang)}`}
        </Notice>
      )}
      {roster.status === 'approved' && <Notice tone="green" title={t('approval.approved')}>{t('roster.approvedHint')}</Notice>}

      {editable && (
        <div className="flex flex-wrap gap-2 print:hidden">
          <Button variant="secondary" size="sm" icon={<Copy className="size-4" />} loading={busy === 'copy'} onClick={copyPrevious}>
            {t('roster.copyPrevious')}
          </Button>
          <p className="self-center text-xs text-neutral-500">{t('roster.tapCell')}</p>
        </div>
      )}

      <Card className="overflow-x-auto p-0 sm:p-0">
        <table className="w-full min-w-[860px] text-sm">
          <thead>
            <tr className="border-b border-neutral-100 text-left text-xs text-neutral-500 dark:border-neutral-800">
              <th className="sticky left-0 bg-white px-3 py-2 font-medium dark:bg-neutral-900">{t('dash.staffMember')}</th>
              {days.map((d) => (
                <th key={d} className="px-2 py-2 text-center font-medium">
                  {t(`dow.${dayOfWeek(d)}` as 'dow.0')}
                  <span className="block font-normal">{fmtDate(d).slice(0, 5)}</span>
                </th>
              ))}
              <th className="px-2 py-2 text-right font-medium">{t('roster.hours')}</th>
              <th className="px-2 py-2 text-right font-medium">OT</th>
            </tr>
          </thead>
          <tbody>
            {staffRows.map((st) => {
              const tot = totals(st.id);
              return (
                <tr key={st.id} className="border-b border-neutral-50 last:border-0 dark:border-neutral-800/60">
                  <td className="sticky left-0 bg-white px-3 py-2 font-medium dark:bg-neutral-900">{st.display_name || st.full_name}</td>
                  {days.map((d) => {
                    const s = shiftMap.get(`${st.id}|${d}`);
                    return (
                      <td key={d} className="px-1 py-1 text-center">
                        <button
                          type="button"
                          disabled={!editable}
                          onClick={() => openCell(st.id, d)}
                          aria-label={`${st.full_name} ${fmtDate(d)}`}
                          className={cx(
                            'min-h-11 w-full rounded-lg px-1 py-1 text-xs leading-tight',
                            !s && 'text-neutral-300 dark:text-neutral-600',
                            s?.kind === 'work' && 'bg-brand-50 text-brand-900 dark:bg-brand-500/15 dark:text-brand-100',
                            s && s.kind !== 'work' && (s.kind === 'mc' ? 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300' : 'bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300'),
                            editable && 'hover:ring-1 hover:ring-brand-400',
                          )}
                        >
                          {!s ? (editable ? '+' : '—') : s.kind === 'work' ? (
                            <>
                              {s.start_time?.slice(0, 5)}–{s.end_time?.slice(0, 5)}
                              {Number(s.ot_hours) > 0 && <span className="block font-semibold">+{Number(s.ot_hours)} OT</span>}
                            </>
                          ) : (
                            t(`offKind.${s.kind}` as MessageKey)
                          )}
                        </button>
                      </td>
                    );
                  })}
                  <td className="px-2 py-2 text-right tabular-nums">{tot.hours.toFixed(1)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{tot.ot ? tot.ot.toFixed(1) : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      <Card className="space-y-2">
        <Field label={t('roster.notes')} htmlFor="rn">
          {editable ? (
            <Textarea id="rn" value={notes ?? roster.notes ?? ''} onChange={(e) => setNotes(e.target.value)} className="min-h-16" placeholder={t('roster.notesPlaceholder')} />
          ) : (
            <p className="text-sm whitespace-pre-wrap">{roster.notes || '—'}</p>
          )}
        </Field>
        {editable && notes !== null && (
          <div className="flex justify-end">
            <Button size="sm" variant="secondary" onClick={saveNotes}>
              {t('common.save')}
            </Button>
          </div>
        )}
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div>
          {(isOwner || (canEdit && roster.status === 'draft')) && (
            <Button variant="ghost" onClick={removeRoster} icon={<Trash2 className="size-4 text-red-500" />}>
              {t('common.delete')}
            </Button>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {isOwner && ['pending_approval', 'approved', 'published'].includes(roster.status) && (
            <Button variant="ghost" icon={<RotateCcw className="size-4" />} onClick={() => setReopen(true)}>
              {t('roster.reopen')}
            </Button>
          )}
          {editable && (
            <Button icon={<Send className="size-4" />} loading={busy === 'roster_submit'} onClick={() => rpc('roster_submit', { p_id: roster.id }, t('roster.submitted'))}>
              {t('roster.submit')}
            </Button>
          )}
          {isOwner && roster.status === 'pending_approval' && (
            <ReviewActions
              busy={busy === 'roster_review'}
              onApprove={() => rpc('roster_review', { p_id: roster.id, p_approve: true, p_note: null }, t('approval.approvedMsg'))}
              onReject={(note) => rpc('roster_review', { p_id: roster.id, p_approve: false, p_note: note }, t('approval.rejectedMsg'))}
            />
          )}
          {canEdit && roster.status === 'approved' && (
            <Button variant="success" icon={<Share2 className="size-4" />} loading={busy === 'roster_publish'} onClick={() => rpc('roster_publish', { p_id: roster.id }, t('roster.published'))}>
              {t('roster.publish')}
            </Button>
          )}
        </div>
      </div>

      <Modal
        open={!!cell}
        onClose={() => setCell(null)}
        title={cell ? `${staffName(cell.staffId)} · ${fmtDate(cell.date)}` : ''}
        footer={
          <>
            {cell?.shift && (
              <Button variant="ghost" onClick={clearCell} disabled={busy === 'cell'}>
                {t('roster.clear')}
              </Button>
            )}
            <Button variant="secondary" onClick={() => setCell(null)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={saveCell} loading={busy === 'cell'} disabled={form.kind === 'work' && (!form.start_time || !form.end_time)}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <Field label={t('roster.kind')} htmlFor="sk">
          <Select id="sk" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as ShiftKind })}>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {k === 'work' ? t('roster.work') : t(`offKind.${k}` as MessageKey)}
              </option>
            ))}
          </Select>
        </Field>
        {form.kind === 'work' && (
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('roster.start')} htmlFor="ss">
              <Input id="ss" type="time" value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} />
            </Field>
            <Field label={t('roster.end')} htmlFor="se">
              <Input id="se" type="time" value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} />
            </Field>
            <Field label={t('roster.break')} htmlFor="sb">
              <Input id="sb" type="number" min={0} max={600} value={form.break_minutes} onChange={(e) => setForm({ ...form, break_minutes: Number(e.target.value) })} />
            </Field>
            <Field label={t('roster.ot')} htmlFor="so">
              <Input id="so" type="number" min={0} max={24} step={0.5} value={form.ot_hours} onChange={(e) => setForm({ ...form, ot_hours: Number(e.target.value) })} />
            </Field>
          </div>
        )}
        {form.kind === 'work' && (
          <p className="text-sm text-neutral-500">
            {t('roster.hours')}: {shiftHours({ kind: 'work', start_time: form.start_time, end_time: form.end_time, break_minutes: form.break_minutes }).toFixed(2)}
          </p>
        )}
        <Field label={`${t('offdays.note')} (${t('common.optional')})`} htmlFor="sn">
          <Input id="sn" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        </Field>
      </Modal>

      <ReasonModal
        open={reopen}
        title={t('roster.reopen')}
        label={t('roster.reopenReason')}
        busy={busy === 'roster_reopen'}
        onClose={() => setReopen(false)}
        onSubmit={async (r) => {
          if (await rpc('roster_reopen', { p_id: roster.id, p_reason: r }, t('roster.reopened'))) setReopen(false);
        }}
      />
    </div>
  );
}
