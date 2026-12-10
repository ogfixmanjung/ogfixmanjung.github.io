'use client';

import { ImagePlus, PackageX, Plus, Send, Trash2, Truck } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { ApprovalBadge, MonthInput, Notice, RETURN_TONE, ReasonModal, ReviewActions, fmtMonth, fmtRM, num } from '@/components/ops-bits';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, PageHeader, Segmented, Select, Textarea, Toggle, type Tone } from '@/components/ui';
import { useApp } from '@/lib/app';
import { fmtDate, fmtDateTime, klToday, startOfMonth } from '@/lib/format';
import { must, useAsync } from '@/lib/hooks';
import type { MessageKey } from '@/lib/messages';
import { sb } from '@/lib/supabase';
import { type ReturnStatus, type StatementLine, type Supplier, type SupplierReport, type SupplierReturn, type SupplierStatement } from '@/lib/types';

type Tab = 'returns' | 'statements' | 'list';

/** Status seterusnya yang dibenarkan (sama dengan semakan pangkalan data) */
const NEXT: Record<ReturnStatus, ReturnStatus[]> = {
  belum_diproses: ['menunggu_supplier'],
  menunggu_supplier: ['diluluskan', 'ditolak'],
  diluluskan: ['dalam_penghantaran', 'selesai'],
  dalam_penghantaran: ['selesai'],
  ditolak: ['selesai'],
  selesai: [],
};

export default function SuppliersPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Suppliers />
    </Suspense>
  );
}

function Suppliers() {
  const { t, hasResp } = useApp();
  const sp = useSearchParams();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>((sp.get('tab') as Tab) || 'returns');
  const [period, setPeriod] = useState(sp.get('period') || startOfMonth(klToday()));

  useEffect(() => {
    router.replace(`/suppliers/?tab=${tab}&period=${period}`, { scroll: false });
  }, [tab, period, router]);

  const suppliers = useAsync(async () => (must(await sb().from('suppliers').select('*').order('name')) as Supplier[]) || [], []);

  if (!hasResp('supplier')) return <p className="text-sm text-neutral-500">{t('error.forbidden')}</p>;

  return (
    <div className="space-y-5">
      <PageHeader title={t('suppliers.title')} subtitle={t('suppliers.subtitle')} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'returns', label: t('suppliers.returns') },
            { value: 'statements', label: t('suppliers.statements') },
            { value: 'list', label: t('suppliers.list') },
          ]}
        />
        {tab !== 'list' && (
          <div className="flex items-center gap-2 text-sm">
            <span className="text-neutral-500">{t('common.month')}</span>
            <MonthInput value={period} onChange={setPeriod} id="sup-period" />
          </div>
        )}
      </div>
      {suppliers.loading && !suppliers.data ? (
        <Loading />
      ) : tab === 'returns' ? (
        <ReturnsTab period={period} suppliers={suppliers.data || []} />
      ) : tab === 'statements' ? (
        <StatementsTab period={period} suppliers={suppliers.data || []} />
      ) : (
        <SupplierList suppliers={suppliers.data || []} reload={suppliers.reload} />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ RETURNS */

const EMPTY_RETURN = {
  supplier_id: '',
  product_name: '',
  quantity: 1,
  reason: 'rosak' as SupplierReturn['reason'],
  reason_note: '',
  status: 'belum_diproses' as ReturnStatus,
  contacted_on: '',
  supplier_ref: '',
  tracking_no: '',
  resolution: '' as '' | NonNullable<SupplierReturn['resolution']>,
  refund_amount: '',
  credit_note_no: '',
  credit_amount: '',
  notes: '',
};

function ReturnsTab({ period, suppliers }: { period: string; suppliers: Supplier[] }) {
  const { t, isOwner, staffName, toast, toastError, timeFormat, lang } = useApp();
  const [edit, setEdit] = useState<SupplierReturn | 'new' | null>(null);
  const [form, setForm] = useState(EMPTY_RETURN);
  const [busy, setBusy] = useState(false);
  const [photos, setPhotos] = useState<{ path: string; url: string }[]>([]);
  const supName = useMemo(() => new Map(suppliers.map((s) => [s.id, s.name])), [suppliers]);

  const { data, loading, reload } = useAsync(async () => {
    // Return bulan dipilih + semua yang masih terbuka dari bulan terdahulu
    const rows = must(
      await sb().from('supplier_returns').select('*').or(`period.eq.${period},and(period.lt.${period},status.neq.selesai)`).order('created_at', { ascending: false }),
    ) as SupplierReturn[];
    return rows || [];
  }, [period]);

  async function open(r: SupplierReturn | 'new') {
    setEdit(r);
    setPhotos([]);
    if (r === 'new') {
      setForm({ ...EMPTY_RETURN, supplier_id: suppliers.find((s) => s.is_active)?.id || '' });
      return;
    }
    setForm({
      supplier_id: r.supplier_id,
      product_name: r.product_name,
      quantity: r.quantity,
      reason: r.reason,
      reason_note: r.reason_note || '',
      status: r.status,
      contacted_on: r.contacted_on || '',
      supplier_ref: r.supplier_ref || '',
      tracking_no: r.tracking_no || '',
      resolution: r.resolution || '',
      refund_amount: r.refund_amount?.toString() || '',
      credit_note_no: r.credit_note_no || '',
      credit_amount: r.credit_amount?.toString() || '',
      notes: r.notes || '',
    });
    if (r.photo_paths.length) {
      const res = await sb().storage.from('supplier-files').createSignedUrls(r.photo_paths, 3600);
      setPhotos((res.data || []).map((x, i) => ({ path: r.photo_paths[i], url: x.signedUrl || '' })));
    }
  }

  async function save() {
    setBusy(true);
    try {
      const row = {
        supplier_id: form.supplier_id,
        product_name: form.product_name.trim(),
        quantity: Math.max(1, Math.round(Number(form.quantity) || 1)),
        reason: form.reason,
        reason_note: form.reason_note.trim() || null,
        status: form.status,
        contacted_on: form.contacted_on || null,
        supplier_ref: form.supplier_ref.trim() || null,
        tracking_no: form.tracking_no.trim() || null,
        resolution: form.resolution || null,
        refund_amount: num(form.refund_amount),
        credit_note_no: form.credit_note_no.trim() || null,
        credit_amount: num(form.credit_amount),
        notes: form.notes.trim() || null,
      };
      if (edit === 'new') must(await sb().from('supplier_returns').insert({ ...row, period }).select('id'));
      else if (edit) must(await sb().from('supplier_returns').update(row).eq('id', edit.id).select('id'));
      toast(t('common.saved'));
      setEdit(null);
      reload();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!edit || edit === 'new' || !confirm(t('common.confirmDelete'))) return;
    try {
      must(await sb().from('supplier_returns').delete().eq('id', edit.id).select('id'));
      if (edit.photo_paths.length) await sb().storage.from('supplier-files').remove(edit.photo_paths);
      setEdit(null);
      reload();
    } catch (e) {
      toastError(e);
    }
  }

  async function upload(files: FileList | null) {
    if (!files || !edit || edit === 'new') return;
    setBusy(true);
    try {
      const paths = [...edit.photo_paths];
      for (const f of Array.from(files).slice(0, 5)) {
        if (f.size > 10 * 1024 * 1024) {
          toast(t('error.fileTooBig'), 'error');
          continue;
        }
        const ext = (f.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
        const path = `${edit.id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
        must(await sb().storage.from('supplier-files').upload(path, f, { contentType: f.type }));
        paths.push(path);
      }
      const r = must(await sb().from('supplier_returns').update({ photo_paths: paths }).eq('id', edit.id).select('*').single()) as SupplierReturn;
      reload();
      await open(r);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  const statusOptions: ReturnStatus[] =
    edit && edit !== 'new' ? (isOwner ? (['belum_diproses', 'menunggu_supplier', 'diluluskan', 'ditolak', 'dalam_penghantaran', 'selesai'] as ReturnStatus[]) : [edit.status, ...NEXT[edit.status]]) : ['belum_diproses'];
  const showResolution = form.status === 'diluluskan' || form.status === 'dalam_penghantaran' || form.status === 'selesai';
  const valid = !!form.supplier_id && form.product_name.trim().length > 0 && Number(form.quantity) > 0;

  const counts = useMemo(() => {
    const c: Partial<Record<ReturnStatus, number>> = {};
    for (const r of data || []) c[r.status] = (c[r.status] || 0) + 1;
    return c;
  }, [data]);

  return (
    <div className="space-y-3">
      <Notice tone="neutral">{t('suppliers.returnRule')}</Notice>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(RETURN_TONE) as ReturnStatus[]).map((s) =>
            counts[s] ? (
              <Badge key={s} tone={RETURN_TONE[s]}>
                {t(`returnStatus.${s}` as MessageKey)}: {counts[s]}
              </Badge>
            ) : null,
          )}
        </div>
        <Button icon={<Plus className="size-4" />} onClick={() => open('new')} disabled={!suppliers.length}>
          {t('suppliers.newReturn')}
        </Button>
      </div>
      {!suppliers.length && <Notice tone="amber">{t('suppliers.addSupplierFirst')}</Notice>}
      {loading && !data ? (
        <Loading />
      ) : !data?.length ? (
        <Card>
          <Empty icon={<PackageX className="size-10" />} title={t('suppliers.noReturns')} />
        </Card>
      ) : (
        <div className="space-y-2">
          {data.map((r) => (
            <button key={r.id} type="button" onClick={() => open(r)} className="block w-full text-left">
              <Card className="flex flex-wrap items-start justify-between gap-2 transition hover:ring-brand-300">
                <div className="min-w-0">
                  <p className="font-medium">
                    {r.product_name} <span className="text-neutral-500">× {r.quantity}</span>
                  </p>
                  <p className="text-xs text-neutral-500">
                    {supName.get(r.supplier_id)} · {t(`returnReason.${r.reason}` as MessageKey)}
                    {r.period !== period && ` · ${fmtMonth(r.period)}`}
                    {r.supplier_ref && ` · ${t('suppliers.ref')}: ${r.supplier_ref}`}
                  </p>
                  {r.resolution && (
                    <p className="text-xs text-neutral-500">
                      {t(`resolution.${r.resolution}` as MessageKey)}
                      {r.refund_amount != null && ` · ${fmtRM(r.refund_amount)}`}
                      {r.credit_note_no && ` · CN ${r.credit_note_no}`}
                    </p>
                  )}
                </div>
                <Badge tone={RETURN_TONE[r.status]}>{t(`returnStatus.${r.status}` as MessageKey)}</Badge>
              </Card>
            </button>
          ))}
        </div>
      )}

      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit === 'new' ? t('suppliers.newReturn') : t('suppliers.editReturn')}
        footer={
          <>
            {edit && edit !== 'new' && (isOwner || edit.status === 'belum_diproses') && (
              <Button variant="ghost" onClick={remove} icon={<Trash2 className="size-4 text-red-500" />}>
                {t('common.delete')}
              </Button>
            )}
            <Button variant="secondary" onClick={() => setEdit(null)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={save} loading={busy} disabled={!valid}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <Field label={t('suppliers.supplier')} required htmlFor="rs">
          <Select id="rs" value={form.supplier_id} onChange={(e) => setForm({ ...form, supplier_id: e.target.value })}>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id} disabled={!s.is_active && s.id !== form.supplier_id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-2">
            <Field label={t('suppliers.product')} required htmlFor="rp">
              <Input id="rp" value={form.product_name} onChange={(e) => setForm({ ...form, product_name: e.target.value })} maxLength={200} />
            </Field>
          </div>
          <Field label={t('suppliers.qty')} required htmlFor="rq">
            <Input id="rq" type="number" min={1} value={form.quantity} onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('suppliers.reason')} htmlFor="rr">
            <Select id="rr" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value as SupplierReturn['reason'] })}>
              {(['rosak', 'salah_item', 'lain'] as const).map((x) => (
                <option key={x} value={x}>
                  {t(`returnReason.${x}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('common.status')} htmlFor="rst">
            <Select id="rst" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as ReturnStatus })} disabled={edit === 'new'}>
              {statusOptions.map((s) => (
                <option key={s} value={s}>
                  {t(`returnStatus.${s}` as MessageKey)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label={`${t('suppliers.reasonNote')} (${t('common.optional')})`} htmlFor="rrn">
          <Input id="rrn" value={form.reason_note} onChange={(e) => setForm({ ...form, reason_note: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('suppliers.contactedOn')} htmlFor="rc">
            <Input id="rc" type="date" value={form.contacted_on} onChange={(e) => setForm({ ...form, contacted_on: e.target.value })} />
          </Field>
          <Field label={t('suppliers.ref')} htmlFor="rref">
            <Input id="rref" value={form.supplier_ref} onChange={(e) => setForm({ ...form, supplier_ref: e.target.value })} />
          </Field>
        </div>
        {(form.status === 'dalam_penghantaran' || form.tracking_no) && (
          <Field label={t('suppliers.tracking')} htmlFor="rtr">
            <Input id="rtr" value={form.tracking_no} onChange={(e) => setForm({ ...form, tracking_no: e.target.value })} />
          </Field>
        )}
        {showResolution && (
          <div className="space-y-3 rounded-xl bg-neutral-50 p-3 dark:bg-neutral-800/50">
            <Field label={t('suppliers.resolution')} hint={t('suppliers.resolutionHint')} htmlFor="rres">
              <Select id="rres" value={form.resolution} onChange={(e) => setForm({ ...form, resolution: e.target.value as typeof form.resolution })}>
                <option value="">—</option>
                {(['refund', 'credit_note', 'ganti', 'tiada'] as const).map((x) => (
                  <option key={x} value={x}>
                    {t(`resolution.${x}`)}
                  </option>
                ))}
              </Select>
            </Field>
            {form.resolution === 'refund' && (
              <Field label={t('suppliers.refundAmount')} required htmlFor="rra">
                <Input id="rra" type="number" min={0} step="0.01" value={form.refund_amount} onChange={(e) => setForm({ ...form, refund_amount: e.target.value })} />
              </Field>
            )}
            {form.resolution === 'credit_note' && (
              <div className="grid grid-cols-2 gap-3">
                <Field label={t('suppliers.creditNoteNo')} required htmlFor="rcn">
                  <Input id="rcn" value={form.credit_note_no} onChange={(e) => setForm({ ...form, credit_note_no: e.target.value })} />
                </Field>
                <Field label={t('suppliers.creditAmount')} htmlFor="rca">
                  <Input id="rca" type="number" min={0} step="0.01" value={form.credit_amount} onChange={(e) => setForm({ ...form, credit_amount: e.target.value })} />
                </Field>
              </div>
            )}
          </div>
        )}
        <Field label={`${t('common.notes')} (${t('common.optional')})`} htmlFor="rn">
          <Textarea id="rn" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="min-h-16" />
        </Field>
        {edit && edit !== 'new' && (
          <div className="space-y-2">
            <p className="text-sm font-medium">{t('suppliers.photos')}</p>
            <div className="flex flex-wrap gap-2">
              {photos.map((p) => (
                <a key={p.path} href={p.url} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt="" className="size-20 rounded-lg object-cover ring-1 ring-neutral-200" />
                </a>
              ))}
              <label className="flex size-20 cursor-pointer items-center justify-center rounded-lg border border-dashed border-neutral-300 text-neutral-400 hover:text-brand-600">
                <ImagePlus className="size-6" />
                <input type="file" accept="image/*,application/pdf" multiple className="sr-only" onChange={(e) => upload(e.target.files)} />
              </label>
            </div>
            <p className="text-xs text-neutral-500">
              {t('suppliers.updatedBy')} {staffName(edit.updated_by || edit.created_by)} · {fmtDateTime(edit.updated_at, timeFormat, lang)}
              {edit.closed_at && ` · ${t('returnStatus.selesai')} ${fmtDate(edit.closed_at)}`}
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
}

/* --------------------------------------------------------------- STATEMENTS */

const EMPTY_LINE = { invoice_no: '', invoice_date: '', invoice_amount: '', paid_amount: '0', credit_amount: '0', due_date: '', verification: 'belum_disemak' as StatementLine['verification'], notes: '' };
const VERIFY_TONE: Record<StatementLine['verification'], Tone> = { belum_disemak: 'neutral', disahkan: 'green', tidak_sepadan: 'red' };

function balance(l: Pick<StatementLine, 'invoice_amount' | 'paid_amount' | 'credit_amount'>) {
  return Math.max(0, Number(l.invoice_amount) - Number(l.paid_amount) - Number(l.credit_amount));
}

function StatementsTab({ period, suppliers }: { period: string; suppliers: Supplier[] }) {
  const { t, isOwner, staffName, toast, toastError, timeFormat, lang } = useApp();
  const [addStmt, setAddStmt] = useState(false);
  const [stmtForm, setStmtForm] = useState({ supplier_id: '', received_on: klToday() });
  const [line, setLine] = useState<{ stmt: string; line?: StatementLine } | null>(null);
  const [lineForm, setLineForm] = useState(EMPTY_LINE);
  const [busy, setBusy] = useState<string | null>(null);
  const [reportNote, setReportNote] = useState('');
  const [returnEdit, setReturnEdit] = useState(false);
  const supName = useMemo(() => new Map(suppliers.map((s) => [s.id, s.name])), [suppliers]);

  const { data, loading, reload } = useAsync(async () => {
    const c = sb();
    const stmts = (must(await c.from('supplier_statements').select('*').eq('period', period)) as SupplierStatement[]) || [];
    const lines = stmts.length ? ((must(await c.from('supplier_statement_lines').select('*').in('statement_id', stmts.map((s) => s.id)).order('invoice_date')) as StatementLine[]) || []) : [];
    const report = (must(await c.from('supplier_reports').select('*').eq('period', period).maybeSingle()) as SupplierReport | null) || null;
    return { stmts, lines, report };
  }, [period]);

  const report = data?.report || null;
  const locked = report?.status === 'pending_approval' || report?.status === 'approved';
  const totals = useMemo(() => {
    const l = data?.lines || [];
    return {
      invoice: l.reduce((a, x) => a + Number(x.invoice_amount), 0),
      paid: l.reduce((a, x) => a + Number(x.paid_amount), 0),
      credit: l.reduce((a, x) => a + Number(x.credit_amount), 0),
      balance: l.reduce((a, x) => a + balance(x), 0),
      unverified: l.filter((x) => x.verification !== 'disahkan').length,
    };
  }, [data]);

  async function createStmt() {
    setBusy('stmt');
    try {
      must(await sb().from('supplier_statements').insert({ supplier_id: stmtForm.supplier_id, period, received_on: stmtForm.received_on || null }).select('id'));
      setAddStmt(false);
      reload();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(null);
    }
  }

  async function deleteStmt(id: string) {
    if (!confirm(t('common.confirmDelete'))) return;
    try {
      must(await sb().from('supplier_statements').delete().eq('id', id).select('id'));
      reload();
    } catch (e) {
      toastError(e);
    }
  }

  function openLine(stmt: string, l?: StatementLine) {
    setLine({ stmt, line: l });
    setLineForm(
      l
        ? {
            invoice_no: l.invoice_no,
            invoice_date: l.invoice_date || '',
            invoice_amount: String(l.invoice_amount),
            paid_amount: String(l.paid_amount),
            credit_amount: String(l.credit_amount),
            due_date: l.due_date || '',
            verification: l.verification,
            notes: l.notes || '',
          }
        : EMPTY_LINE,
    );
  }

  async function saveLine() {
    if (!line) return;
    setBusy('line');
    try {
      const row = {
        invoice_no: lineForm.invoice_no.trim(),
        invoice_date: lineForm.invoice_date || null,
        invoice_amount: num(lineForm.invoice_amount) ?? 0,
        paid_amount: num(lineForm.paid_amount) ?? 0,
        credit_amount: num(lineForm.credit_amount) ?? 0,
        due_date: lineForm.due_date || null,
        verification: lineForm.verification,
        notes: lineForm.notes.trim() || null,
      };
      if (line.line) must(await sb().from('supplier_statement_lines').update(row).eq('id', line.line.id).select('id'));
      else must(await sb().from('supplier_statement_lines').insert({ ...row, statement_id: line.stmt }).select('id'));
      setLine(null);
      reload();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(null);
    }
  }

  async function deleteLine() {
    if (!line?.line || !confirm(t('common.confirmDelete'))) return;
    try {
      must(await sb().from('supplier_statement_lines').delete().eq('id', line.line.id).select('id'));
      setLine(null);
      reload();
    } catch (e) {
      toastError(e);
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

  if (loading && !data) return <Loading />;
  const used = new Set((data?.stmts || []).map((s) => s.supplier_id));
  const available = suppliers.filter((s) => s.is_active && !used.has(s.id));
  const today = klToday();

  return (
    <div className="space-y-3">
      <Notice tone="neutral">{t('suppliers.statementRule')}</Notice>
      {report?.status === 'rejected' && report.review_note && <Notice tone="red" title={t('approval.rejected')}>{report.review_note}</Notice>}
      {locked && <Notice tone={report?.status === 'approved' ? 'green' : 'purple'} title={t(`approval.${report!.status}` as MessageKey)}>{t('suppliers.lockedHint')}</Notice>}

      <div className="flex justify-end">
        {!locked && (
          <Button
            icon={<Plus className="size-4" />}
            disabled={!available.length}
            onClick={() => {
              setStmtForm({ supplier_id: available[0]?.id || '', received_on: today });
              setAddStmt(true);
            }}
          >
            {t('suppliers.newStatement')}
          </Button>
        )}
      </div>

      {!data?.stmts.length ? (
        <Card>
          <Empty icon={<Truck className="size-10" />} title={t('suppliers.noStatements')} />
        </Card>
      ) : (
        data.stmts.map((s) => {
          const lines = data.lines.filter((l) => l.statement_id === s.id);
          const bal = lines.reduce((a, x) => a + balance(x), 0);
          return (
            <Card key={s.id} className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{supName.get(s.supplier_id)}</p>
                  <p className="text-xs text-neutral-500">
                    {t('suppliers.receivedOn')}: {fmtDate(s.received_on)} · {t('suppliers.balance')}: <b>{fmtRM(bal)}</b>
                  </p>
                </div>
                {!locked && (
                  <div className="flex gap-1">
                    <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={() => openLine(s.id)}>
                      {t('suppliers.addInvoice')}
                    </Button>
                    {!lines.length && (
                      <Button size="sm" variant="ghost" onClick={() => deleteStmt(s.id)} aria-label={t('common.delete')}>
                        <Trash2 className="size-4 text-red-500" />
                      </Button>
                    )}
                  </div>
                )}
              </div>
              {lines.length > 0 && (
                <div className="-mx-4 overflow-x-auto sm:mx-0">
                  <table className="w-full min-w-[720px] text-sm">
                    <thead>
                      <tr className="text-left text-xs text-neutral-500">
                        <th className="px-2 py-1 font-medium">{t('suppliers.invoiceNo')}</th>
                        <th className="px-2 py-1 font-medium">{t('common.date')}</th>
                        <th className="px-2 py-1 text-right font-medium">{t('suppliers.amount')}</th>
                        <th className="px-2 py-1 text-right font-medium">{t('suppliers.paid')}</th>
                        <th className="px-2 py-1 text-right font-medium">{t('suppliers.creditNote')}</th>
                        <th className="px-2 py-1 text-right font-medium">{t('suppliers.balance')}</th>
                        <th className="px-2 py-1 font-medium">{t('suppliers.dueDate')}</th>
                        <th className="px-2 py-1 font-medium">{t('suppliers.verification')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lines.map((l) => {
                        const overdue = !!l.due_date && l.due_date < today && balance(l) > 0;
                        return (
                          <tr
                            key={l.id}
                            onClick={() => !locked && openLine(s.id, l)}
                            className={`border-t border-neutral-100 dark:border-neutral-800 ${locked ? '' : 'cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-800/50'}`}
                          >
                            <td className="px-2 py-1.5 font-medium">{l.invoice_no}</td>
                            <td className="px-2 py-1.5">{fmtDate(l.invoice_date)}</td>
                            <td className="px-2 py-1.5 text-right tabular-nums">{fmtRM(l.invoice_amount)}</td>
                            <td className="px-2 py-1.5 text-right tabular-nums">{fmtRM(l.paid_amount)}</td>
                            <td className="px-2 py-1.5 text-right tabular-nums">{fmtRM(l.credit_amount)}</td>
                            <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{fmtRM(balance(l))}</td>
                            <td className={`px-2 py-1.5 ${overdue ? 'font-semibold text-red-600' : ''}`}>{fmtDate(l.due_date)}</td>
                            <td className="px-2 py-1.5">
                              <Badge tone={VERIFY_TONE[l.verification]}>{t(`verify.${l.verification}` as MessageKey)}</Badge>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          );
        })
      )}

      {/* Ringkasan & laporan kepada pemilik */}
      <Card className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold">
            {t('suppliers.report')} {fmtMonth(period)}
          </p>
          <ApprovalBadge status={report?.status || 'draft'} />
        </div>
        <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
          <Stat label={t('suppliers.amount')} value={fmtRM(totals.invoice)} />
          <Stat label={t('suppliers.paid')} value={fmtRM(totals.paid)} />
          <Stat label={t('suppliers.creditNote')} value={fmtRM(totals.credit)} />
          <Stat label={t('suppliers.outstanding')} value={fmtRM(totals.balance)} strong />
          <Stat label={t('suppliers.unverified')} value={String(totals.unverified)} />
        </dl>
        {report?.submitted_at && (
          <p className="text-xs text-neutral-500">
            {t('roster.submittedBy')} {staffName(report.submitted_by)} · {fmtDateTime(report.submitted_at, timeFormat, lang)}
            {report.total_outstanding != null && ` · ${t('suppliers.outstanding')} ${fmtRM(report.total_outstanding)}`}
          </p>
        )}
        {report?.notes && <p className="text-sm whitespace-pre-wrap">{report.notes}</p>}
        {!locked && (
          <>
            <Field label={`${t('suppliers.reportNotes')} (${t('common.optional')})`} hint={t('suppliers.reportNotesHint')} htmlFor="rnote">
              <Textarea id="rnote" value={reportNote} onChange={(e) => setReportNote(e.target.value)} className="min-h-16" />
            </Field>
            {totals.unverified > 0 && <p className="text-xs text-amber-700 dark:text-amber-300">{t('suppliers.unverifiedWarn', { n: totals.unverified })}</p>}
            <div className="flex justify-end">
              <Button
                icon={<Send className="size-4" />}
                disabled={!data?.stmts.length}
                loading={busy === 'supplier_report_submit'}
                onClick={async () => {
                  if (await rpc('supplier_report_submit', { p_period: period, p_notes: reportNote }, t('suppliers.reportSent'))) setReportNote('');
                }}
              >
                {t('suppliers.submitReport')}
              </Button>
            </div>
          </>
        )}
        {isOwner && report && (report.status === 'pending_approval' || report.status === 'approved') && (
          <div className="flex justify-end">
            {report.status === 'pending_approval' ? (
              <ReviewActions
                busy={busy === 'supplier_report_review'}
                onApprove={() => rpc('supplier_report_review', { p_id: report.id, p_approve: true, p_note: null }, t('approval.approvedMsg'))}
                onReject={(n) => rpc('supplier_report_review', { p_id: report.id, p_approve: false, p_note: n }, t('approval.rejectedMsg'))}
              />
            ) : (
              <Button variant="secondary" onClick={() => setReturnEdit(true)}>
                {t('suppliers.returnForEdit')}
              </Button>
            )}
          </div>
        )}
        <p className="text-xs text-neutral-500">{t('suppliers.noPaymentHint')}</p>
      </Card>

      <ReasonModal
        open={returnEdit}
        title={t('suppliers.returnForEdit')}
        label={t('approval.rejectReason')}
        busy={busy === 'supplier_report_review'}
        onClose={() => setReturnEdit(false)}
        onSubmit={async (n) => {
          if (report && (await rpc('supplier_report_review', { p_id: report.id, p_approve: false, p_note: n }, t('approval.rejectedMsg')))) setReturnEdit(false);
        }}
      />

      <Modal
        open={addStmt}
        onClose={() => setAddStmt(false)}
        title={t('suppliers.newStatement')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAddStmt(false)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={createStmt} loading={busy === 'stmt'} disabled={!stmtForm.supplier_id}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <Field label={t('suppliers.supplier')} required htmlFor="ss">
          <Select id="ss" value={stmtForm.supplier_id} onChange={(e) => setStmtForm({ ...stmtForm, supplier_id: e.target.value })}>
            {available.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('suppliers.receivedOn')} htmlFor="sro">
          <Input id="sro" type="date" value={stmtForm.received_on} onChange={(e) => setStmtForm({ ...stmtForm, received_on: e.target.value })} />
        </Field>
      </Modal>

      <Modal
        open={!!line}
        onClose={() => setLine(null)}
        title={line?.line ? t('suppliers.editInvoice') : t('suppliers.addInvoice')}
        footer={
          <>
            {line?.line && (
              <Button variant="ghost" onClick={deleteLine} icon={<Trash2 className="size-4 text-red-500" />}>
                {t('common.delete')}
              </Button>
            )}
            <Button variant="secondary" onClick={() => setLine(null)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={saveLine} loading={busy === 'line'} disabled={!lineForm.invoice_no.trim() || num(lineForm.invoice_amount) == null}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('suppliers.invoiceNo')} required htmlFor="li">
            <Input id="li" value={lineForm.invoice_no} onChange={(e) => setLineForm({ ...lineForm, invoice_no: e.target.value })} maxLength={80} />
          </Field>
          <Field label={t('common.date')} htmlFor="ld">
            <Input id="ld" type="date" value={lineForm.invoice_date} onChange={(e) => setLineForm({ ...lineForm, invoice_date: e.target.value })} />
          </Field>
          <Field label={`${t('suppliers.amount')} (RM)`} required htmlFor="la">
            <Input id="la" type="number" min={0} step="0.01" value={lineForm.invoice_amount} onChange={(e) => setLineForm({ ...lineForm, invoice_amount: e.target.value })} />
          </Field>
          <Field label={`${t('suppliers.paid')} (RM)`} htmlFor="lp">
            <Input id="lp" type="number" min={0} step="0.01" value={lineForm.paid_amount} onChange={(e) => setLineForm({ ...lineForm, paid_amount: e.target.value })} />
          </Field>
          <Field label={`${t('suppliers.creditNote')} (RM)`} htmlFor="lc">
            <Input id="lc" type="number" min={0} step="0.01" value={lineForm.credit_amount} onChange={(e) => setLineForm({ ...lineForm, credit_amount: e.target.value })} />
          </Field>
          <Field label={t('suppliers.dueDate')} htmlFor="ldd">
            <Input id="ldd" type="date" value={lineForm.due_date} onChange={(e) => setLineForm({ ...lineForm, due_date: e.target.value })} />
          </Field>
        </div>
        <p className="text-sm">
          {t('suppliers.balance')}:{' '}
          <b>{fmtRM(balance({ invoice_amount: num(lineForm.invoice_amount) ?? 0, paid_amount: num(lineForm.paid_amount) ?? 0, credit_amount: num(lineForm.credit_amount) ?? 0 }))}</b>
        </p>
        <Field label={t('suppliers.verification')} htmlFor="lv">
          <Select id="lv" value={lineForm.verification} onChange={(e) => setLineForm({ ...lineForm, verification: e.target.value as StatementLine['verification'] })}>
            {(['belum_disemak', 'disahkan', 'tidak_sepadan'] as const).map((v) => (
              <option key={v} value={v}>
                {t(`verify.${v}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={`${t('common.notes')} (${t('common.optional')})`} htmlFor="ln">
          <Input id="ln" value={lineForm.notes} onChange={(e) => setLineForm({ ...lineForm, notes: e.target.value })} />
        </Field>
      </Modal>
    </div>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-lg bg-neutral-50 px-3 py-2 dark:bg-neutral-800/50">
      <dt className="text-xs text-neutral-500">{label}</dt>
      <dd className={strong ? 'font-semibold' : ''}>{value}</dd>
    </div>
  );
}

/* ---------------------------------------------------------- SUPPLIER LIST */

function SupplierList({ suppliers, reload }: { suppliers: Supplier[]; reload: () => void }) {
  const { t, toastError } = useApp();
  const [edit, setEdit] = useState<Supplier | 'new' | null>(null);
  const [form, setForm] = useState({ name: '', contact_person: '', phone: '', email: '', notes: '', is_active: true });
  const [busy, setBusy] = useState(false);

  function open(s: Supplier | 'new') {
    setEdit(s);
    setForm(
      s === 'new'
        ? { name: '', contact_person: '', phone: '', email: '', notes: '', is_active: true }
        : { name: s.name, contact_person: s.contact_person || '', phone: s.phone || '', email: s.email || '', notes: s.notes || '', is_active: s.is_active },
    );
  }

  async function save() {
    setBusy(true);
    try {
      const row = {
        name: form.name.trim(),
        contact_person: form.contact_person.trim() || null,
        phone: form.phone.trim() || null,
        email: form.email.trim() || null,
        notes: form.notes.trim() || null,
        is_active: form.is_active,
      };
      if (edit === 'new') must(await sb().from('suppliers').insert(row).select('id'));
      else if (edit) must(await sb().from('suppliers').update(row).eq('id', edit.id).select('id'));
      setEdit(null);
      reload();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button icon={<Plus className="size-4" />} onClick={() => open('new')}>
          {t('suppliers.newSupplier')}
        </Button>
      </div>
      {!suppliers.length ? (
        <Card>
          <Empty icon={<Truck className="size-10" />} title={t('suppliers.noSuppliers')} />
        </Card>
      ) : (
        <Card className="divide-y divide-neutral-100 p-0 sm:p-0 dark:divide-neutral-800">
          {suppliers.map((s) => (
            <button key={s.id} type="button" onClick={() => open(s)} className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-neutral-50 dark:hover:bg-neutral-800/50">
              <div>
                <p className="font-medium">{s.name}</p>
                <p className="text-xs text-neutral-500">{[s.contact_person, s.phone].filter(Boolean).join(' · ') || '—'}</p>
              </div>
              {!s.is_active && <Badge>{t('common.inactive')}</Badge>}
            </button>
          ))}
        </Card>
      )}
      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit === 'new' ? t('suppliers.newSupplier') : t('suppliers.editSupplier')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEdit(null)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={save} loading={busy} disabled={!form.name.trim()}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <Field label={t('suppliers.name')} required htmlFor="sn">
          <Input id="sn" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={120} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('suppliers.contact')} htmlFor="sc">
            <Input id="sc" value={form.contact_person} onChange={(e) => setForm({ ...form, contact_person: e.target.value })} />
          </Field>
          <Field label={t('staff.phone')} htmlFor="sp">
            <Input id="sp" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </Field>
        </div>
        <Field label={t('staff.email')} htmlFor="se">
          <Input id="se" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </Field>
        <Field label={`${t('common.notes')} (${t('common.optional')})`} htmlFor="snt">
          <Textarea id="snt" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="min-h-16" />
        </Field>
        <Toggle checked={form.is_active} onChange={(v) => setForm({ ...form, is_active: v })} label={t('suppliers.active')} />
      </Modal>
    </div>
  );
}
