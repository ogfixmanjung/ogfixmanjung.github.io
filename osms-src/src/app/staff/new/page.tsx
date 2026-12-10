'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { StaffForm } from '@/components/StaffForm';
import { PageHeader } from '@/components/ui';
import { useApp } from '@/lib/app';

export default function NewStaffPage() {
  const { t, isOwner, toast } = useApp();
  const router = useRouter();
  if (!isOwner) return <p className="text-sm text-neutral-500">{t('error.forbidden')}</p>;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        back={
          <Link href="/staff/" className="mb-2 inline-flex items-center gap-1 text-sm text-neutral-500 hover:text-neutral-800">
            <ArrowLeft className="size-4" /> {t('common.back')}
          </Link>
        }
        title={t('staff.add')}
      />
      <StaffForm
        onSaved={(id) => {
          toast(t('staff.created'));
          router.replace(`/staff/view/?id=${id}`);
        }}
        onCancel={() => router.back()}
      />
    </div>
  );
}
