'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button, Card, Field, Input } from '@/components/ui';
import { useApp } from '@/lib/app';
import { errorKey } from '@/lib/errors';
import { appUrl, sb } from '@/lib/supabase';

export default function ForgotPage() {
  const { t } = useApp();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const { error: err } = await sb().auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: appUrl('/reset-password/') });
    setBusy(false);
    if (err) return setError(t(errorKey(err)));
    setSent(true);
  }

  return (
    <Card className="p-6 sm:p-7">
      <h1 className="text-xl font-semibold tracking-tight">{t('auth.resetTitle')}</h1>
      {sent ? (
        <p className="mt-4 text-sm text-neutral-700 dark:text-neutral-300" role="status">
          {t('auth.resetSent')}
        </p>
      ) : (
        <>
          <p className="mt-1 mb-5 text-sm text-neutral-500">{t('auth.resetHint')}</p>
          <form onSubmit={submit} className="space-y-4">
            <Field label={t('auth.email')} htmlFor="email">
              <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            {error && (
              <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">
                {error}
              </p>
            )}
            <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!email}>
              {t('auth.resetSend')}
            </Button>
          </form>
        </>
      )}
      <Link href="/login/" className="mt-5 block text-center text-sm text-neutral-600 hover:underline dark:text-neutral-400">
        {t('common.back')}
      </Link>
    </Card>
  );
}
