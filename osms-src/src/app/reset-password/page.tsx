'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Card, Field, Input } from '@/components/ui';
import { useApp } from '@/lib/app';
import { errorKey } from '@/lib/errors';
import { sb } from '@/lib/supabase';

/** Dibuka daripada pautan "set semula kata laluan" dalam email. */
export default function ResetPasswordPage() {
  const { t, session, toast } = useApp();
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (password.length < 8) return setError(t('error.weakPassword'));
    if (password !== confirm) return setError(t('error.passwordMismatch'));
    setBusy(true);
    const { error: err } = await sb().auth.updateUser({ password });
    setBusy(false);
    if (err) return setError(t(errorKey(err)));
    toast(t('auth.passwordUpdated'));
    router.replace('/');
  }

  return (
    <Card className="p-6 sm:p-7">
      <h1 className="mb-5 text-xl font-semibold tracking-tight">{t('auth.updatePassword')}</h1>
      {!session ? (
        <p className="text-sm text-neutral-600 dark:text-neutral-400">{t('common.loading')}</p>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Field label={t('auth.newPassword')} htmlFor="pw" hint={t('error.weakPassword')}>
            <Input id="pw" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Field label={t('auth.confirmPassword')} htmlFor="pw2">
            <Input id="pw2" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </Field>
          {error && (
            <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">
              {error}
            </p>
          )}
          <Button type="submit" size="lg" className="w-full" loading={busy}>
            {t('auth.updatePassword')}
          </Button>
        </form>
      )}
    </Card>
  );
}
