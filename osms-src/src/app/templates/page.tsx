'use client';

import { Camera, Pencil, Plus, Repeat, Send, Zap } from 'lucide-react';
import Link from 'next/link';
import { Badge, Button, Card, Empty, LinkButton, Loading, PageHeader, Toggle } from '@/components/ui';
import { useApp } from '@/lib/app';
import { must, useAsync } from '@/lib/hooks';
import { sb } from '@/lib/supabase';
import type { TaskTemplate } from '@/lib/types';

export default function TemplatesPage() {
  const { t, isManager, isOwner, me, refs, refName, staffName, toast, toastError } = useApp();
  const { data, loading, reload, setData } = useAsync(async () => {
    return must(await sb().from('task_templates').select('*').order('recurrence', { ascending: false }).order('title')) as TaskTemplate[];
  }, []);

  if (!isManager) return <p className="text-sm text-neutral-500">{t('error.forbidden')}</p>;

  async function setActive(tpl: TaskTemplate, v: boolean) {
    try {
      must(await sb().from('task_templates').update({ is_active: v }).eq('id', tpl.id).select('id'));
      setData((d) => d?.map((x) => (x.id === tpl.id ? { ...x, is_active: v } : x)) || d);
    } catch (e) {
      toastError(e);
    }
  }

  async function generate() {
    try {
      const n = must(await sb().rpc('generate_recurring_tasks')) as number;
      toast(t('templates.generated', { n }));
      reload();
    } catch (e) {
      toastError(e);
    }
  }

  function scheduleText(tpl: TaskTemplate) {
    if (tpl.recurrence === 'none') return t('templates.oneOff');
    if (tpl.recurrence === 'monthly' && tpl.anchor === 'payroll_cutoff') return `${t('recurrence.monthly')}: ${t('templates.afterCutoff')}`;
    if (tpl.recurrence === 'monthly') return `${t('recurrence.monthly')}: ${(tpl.recurrence_days.length ? tpl.recurrence_days : [1]).join(', ')}`;
    const days = tpl.recurrence === 'weekly' && !tpl.recurrence_days.length ? [1] : tpl.recurrence_days;
    const dayText = days.length === 0 || days.length === 7 ? t('templates.everyDay') : days.map((d) => t(`dow.${d}` as 'dow.0')).join(', ');
    return `${t(`recurrence.${tpl.recurrence}`)} · ${dayText} · ${tpl.due_time.slice(0, 5)}`;
  }

  function assignText(tpl: TaskTemplate) {
    if (tpl.assign_mode === 'all') return t('assignMode.all');
    if (tpl.assign_mode === 'department') return refName(refs.departments.find((d) => d.id === tpl.department_id));
    return tpl.assignee_ids.map((id) => staffName(id)).join(', ') || '—';
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('templates.title')}
        subtitle={t('templates.subtitle')}
        action={
          <>
            <Button variant="secondary" onClick={generate} icon={<Zap className="size-4" />}>
              {t('templates.generateNow')}
            </Button>
            <LinkButton href="/templates/edit/" icon={<Plus className="size-4" />}>
              {t('templates.new')}
            </LinkButton>
          </>
        }
      />
      {loading && !data ? (
        <Loading />
      ) : !data?.length ? (
        <Card>
          <Empty icon={<Repeat className="size-10" />} title={t('templates.empty')} />
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {data.map((tpl) => {
            const canEdit = isOwner || tpl.created_by === me?.id;
            return (
              <Card key={tpl.id} className={tpl.is_active ? '' : 'opacity-60'}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {tpl.recurrence !== 'none' ? (
                        <Badge tone="brand">
                          <Repeat className="size-3" /> {t(`recurrence.${tpl.recurrence}`)}
                        </Badge>
                      ) : (
                        <Badge>{t('templates.oneOff')}</Badge>
                      )}
                      <Badge>{t(`priority.${tpl.priority}`)}</Badge>
                      {tpl.requires_proof && (
                        <Badge tone="amber">
                          <Camera className="size-3" />
                        </Badge>
                      )}
                    </div>
                    <h3 className="mt-2 font-semibold">{tpl.title}</h3>
                    <p className="mt-1 text-xs text-neutral-500">{scheduleText(tpl)}</p>
                    <p className="mt-0.5 text-xs text-neutral-500">
                      {t('templates.assignMode')}: {assignText(tpl)}
                    </p>
                    <p className="mt-0.5 text-xs text-neutral-500">
                      {tpl.points} {t('common.points')} · {tpl.checklist.length} {t('tasks.checklist').toLowerCase()}
                    </p>
                  </div>
                  {canEdit && (
                    <Link href={`/templates/edit/?id=${tpl.id}`} className="rounded-xl p-2 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800" aria-label={t('common.edit')}>
                      <Pencil className="size-4" />
                    </Link>
                  )}
                </div>
                <div className="mt-3 flex items-center justify-between gap-2 border-t border-neutral-100 pt-3 dark:border-neutral-800">
                  {canEdit ? (
                    <Toggle checked={tpl.is_active} onChange={(v) => setActive(tpl, v)} label={tpl.is_active ? t('templates.active') : t('templates.paused')} />
                  ) : (
                    <span className="text-sm text-neutral-500">{tpl.is_active ? t('templates.active') : t('templates.paused')}</span>
                  )}
                  <LinkButton href={`/tasks/new/?template=${tpl.id}`} variant="ghost" size="sm" icon={<Send className="size-4" />}>
                    {t('templates.useNow')}
                  </LinkButton>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
