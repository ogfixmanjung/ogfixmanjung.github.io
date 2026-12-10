'use client';

import { LogOut } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { avatarUrl } from '@/components/task-bits';
import { Avatar, Button, Card, Field, Input, PageHeader, Segmented, SectionTitle } from '@/components/ui';
import { useApp, type Theme } from '@/lib/app';
import { errorKey } from '@/lib/errors';
import { must } from '@/lib/hooks';
import { sb } from '@/lib/supabase';

export default function ProfilePage() {
  const { t, me, refs, refName, lang, setLang, theme, setTheme, toast, toastError, reloadMe, reloadRefs, signOut } = useApp();
  const [displayName, setDisplayName] = useState(me?.display_name || '');
  const [phone, setPhone] = useState(me?.phone || '');
  const [busy, setBusy] = useState(false);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState('');

  if (!me) return null;

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      must(await sb().from('staff').update({ display_name: displayName.trim() || null, phone: phone.trim() || null }).eq('id', me!.id).select('id'));
      await Promise.all([reloadMe(), reloadRefs()]);
      toast(t('common.saved'));
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwError('');
    if (pw.length < 8) return setPwError(t('error.weakPassword'));
    if (pw !== pw2) return setPwError(t('error.passwordMismatch'));
    setPwBusy(true);
    const { error } = await sb().auth.updateUser({ password: pw });
    setPwBusy(false);
    if (error) return setPwError(t(errorKey(error)));
    setPw('');
    setPw2('');
    toast(t('auth.passwordUpdated'));
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHeader title={t('profile.title')} />

      <Card className="flex items-center gap-4">
        <Avatar name={me.full_name} url={avatarUrl(me.avatar_path)} size={64} />
        <div className="min-w-0">
          <p className="text-lg font-semibold">{me.full_name}</p>
          <p className="text-sm text-neutral-500">
            {me.employee_code} · {t(`role.${me.role}`)} · {refName(refs.positions.find((p) => p.id === me.position_id))}
          </p>
          <p className="text-sm text-neutral-500">{me.email}</p>
          <Link href={`/staff/view/?id=${me.id}`} className="text-sm font-medium text-brand-700 dark:text-brand-300">
            {t('staff.profile')} →
          </Link>
        </div>
      </Card>

      <Card>
        <form onSubmit={saveProfile} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('staff.displayName')} htmlFor="dn">
              <Input id="dn" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
            </Field>
            <Field label={t('staff.phone')} htmlFor="ph">
              <Input id="ph" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </Field>
          </div>
          <div className="flex justify-end">
            <Button type="submit" loading={busy}>
              {t('common.save')}
            </Button>
          </div>
        </form>
      </Card>

      <Card className="space-y-4">
        <SectionTitle>{t('profile.preferences')}</SectionTitle>
        <Field label={t('profile.language')}>
          <Segmented
            value={lang}
            onChange={setLang}
            options={[
              { value: 'ms', label: 'Bahasa Melayu' },
              { value: 'en', label: 'English' },
            ]}
          />
        </Field>
        <Field label={t('profile.theme')}>
          <Segmented<Theme>
            value={theme}
            onChange={setTheme}
            options={[
              { value: 'light', label: t('profile.themeLight') },
              { value: 'dark', label: t('profile.themeDark') },
              { value: 'system', label: t('profile.themeSystem') },
            ]}
          />
        </Field>
      </Card>

      <Card>
        <SectionTitle>{t('profile.security')}</SectionTitle>
        <form onSubmit={changePassword} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('auth.newPassword')} htmlFor="pw">
              <Input id="pw" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
            </Field>
            <Field label={t('auth.confirmPassword')} htmlFor="pw2">
              <Input id="pw2" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
            </Field>
          </div>
          {pwError && (
            <p role="alert" className="text-sm text-red-600">
              {pwError}
            </p>
          )}
          <div className="flex justify-end">
            <Button type="submit" variant="secondary" loading={pwBusy} disabled={!pw}>
              {t('auth.updatePassword')}
            </Button>
          </div>
        </form>
      </Card>

      <Button variant="ghost" onClick={signOut} icon={<LogOut className="size-4" />} className="w-full">
        {t('auth.logout')}
      </Button>
    </div>
  );
}
