'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button, Card, Field, Input } from '@/components/ui';
import { useApp } from '@/lib/app';
import { errorKey } from '@/lib/errors';
import { appUrl, sb } from '@/lib/supabase';

export default function RegisterPage() {
  const { t } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (password.length < 8) return setError(t('error.weakPassword'));
    if (password !== confirm) return setError(t('error.passwordMismatch'));
    setBusy(true);
    const { data, error: err } = await sb().auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      options: { emailRedirectTo: appUrl('/login/') },
    });
    setBusy(false);
    if (err) return setError(t(errorKey(err)));
    // Supabase memulangkan pengguna tanpa identiti jika email sudah wujud
    if (data.user && data.user.identities && data.user.identities.length === 0) return setError(t('error.userExists'));
    if (!data.session) setDone(true);
  }

  if (done) {
    return (
      <Card className="space-y-4 p-6">
        <p className="text-sm text-neutral-700 dark:text-neutral-300">{t('auth.registerDone')}</p>
        <Link href="/login/" className="block text-center text-sm font-medium text-brand-700 dark:text-brand-300">
          {t('auth.login')}
        </Link>
      </Card>
    );
  }

  return (
    <Card className="p-6 sm:p-7">
      <h1 className="text-xl font-semibold tracking-tight">{t('auth.registerTitle')}</h1>
      <p className="mt-1 mb-5 text-sm text-neutral-500">{t('auth.registerHint')}</p>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label={t('auth.email')} htmlFor="email">
          <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label={t('auth.password')} htmlFor="pw" hint={t('error.weakPassword')}>
          <Input id="pw" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Field label={t('auth.confirmPassword')} htmlFor="pw2">
          <Input id="pw2" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </Field>
        {error && (
          <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!email || !password}>
          {t('auth.register')}
        </Button>
      </form>
      <Link href="/login/" className="mt-5 block text-center text-sm text-neutral-600 hover:underline dark:text-neutral-400">
        {t('auth.haveAccount')}
      </Link>
    </Card>
  );
}
