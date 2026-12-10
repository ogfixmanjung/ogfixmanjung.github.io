'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Card, Field, Input } from '@/components/ui';
import { useApp } from '@/lib/app';
import { errorKey } from '@/lib/errors';
import { sb } from '@/lib/supabase';

export default function LoginPage() {
  const { t } = useApp();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const { error: err } = await sb().auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    setBusy(false);
    if (err) {
      setError(t(errorKey(err)));
      return;
    }
    router.replace('/');
  }

  return (
    <Card className="p-6 sm:p-7">
      <h1 className="mb-5 text-xl font-semibold tracking-tight">{t('auth.login')}</h1>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label={t('auth.email')} htmlFor="email">
          <Input id="email" type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label={t('auth.password')} htmlFor="password">
          <Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && (
          <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!email || !password}>
          {busy ? t('auth.loggingIn') : t('auth.login')}
        </Button>
      </form>
      <div className="mt-5 flex flex-col items-center gap-2 text-sm">
        <Link href="/forgot/" className="text-brand-700 hover:underline dark:text-brand-300">
          {t('auth.forgot')}
        </Link>
        <Link href="/register/" className="text-neutral-600 hover:underline dark:text-neutral-400">
          {t('auth.register')}
        </Link>
      </div>
    </Card>
  );
}
