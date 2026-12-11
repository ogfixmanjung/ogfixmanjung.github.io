'use client';

import { Bell, CalendarDays, CheckCheck, ClipboardList, Gauge, LayoutDashboard, ListChecks, LogOut, Menu, Moon, Repeat, Settings, Sun, Truck, User, Users, Wallet, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { useApp } from '@/lib/app';
import type { MessageKey } from '@/lib/messages';
import type { Responsibility } from '@/lib/types';
import { avatarUrl } from './task-bits';
import { Avatar, Button, Card, Loading, cx } from './ui';

const PUBLIC = ['/login', '/register', '/forgot', '/reset-password'];

interface NavItem {
  href: string;
  key: MessageKey;
  icon: typeof LayoutDashboard;
  show: 'all' | 'manager' | 'owner' | Responsibility;
}

const NAV: NavItem[] = [
  { href: '/', key: 'nav.dashboard', icon: LayoutDashboard, show: 'all' },
  { href: '/tasks/', key: 'nav.tasks', icon: ClipboardList, show: 'all' },
  { href: '/followups/', key: 'nav.followups', icon: ListChecks, show: 'all' },
  { href: '/approvals/', key: 'nav.approvals', icon: CheckCheck, show: 'manager' },
  { href: '/roster/', key: 'nav.roster', icon: CalendarDays, show: 'all' },
  { href: '/suppliers/', key: 'nav.suppliers', icon: Truck, show: 'supplier' },
  { href: '/payroll/', key: 'nav.payroll', icon: Wallet, show: 'payroll' },
  { href: '/kpi/', key: 'nav.kpi', icon: Gauge, show: 'all' },
  { href: '/templates/', key: 'nav.templates', icon: Repeat, show: 'manager' },
  { href: '/staff/', key: 'nav.staff', icon: Users, show: 'manager' },
  { href: '/notifications/', key: 'nav.notifications', icon: Bell, show: 'all' },
  { href: '/settings/', key: 'nav.settings', icon: Settings, show: 'owner' },
  { href: '/profile/', key: 'nav.profile', icon: User, show: 'all' },
];

function norm(p: string) {
  return p.endsWith('/') ? p : `${p}/`;
}

export function Logo({ className }: { className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/osms/logo.svg" alt="OGFIX" className={cx('logo-invert h-7 w-auto', className)} />;
}

export function Shell({ children }: { children: ReactNode }) {
  const app = useApp();
  const { ready, configured, session, me, meError, t } = app;
  const pathname = usePathname() || '/';
  const router = useRouter();
  const isPublic = PUBLIC.some((p) => norm(pathname).startsWith(norm(p)));

  useEffect(() => {
    if (!ready || !configured) return;
    if (!session && !isPublic) router.replace('/login/');
    if (session && me && (norm(pathname) === '/login/' || norm(pathname) === '/register/')) router.replace('/');
  }, [ready, configured, session, me, isPublic, pathname, router]);

  if (!ready) return <Loading />;

  if (!configured) {
    return (
      <AuthFrame>
        <Card className="space-y-2">
          <h1 className="text-lg font-semibold">{t('setup.title')}</h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">{t('setup.body')}</p>
        </Card>
      </AuthFrame>
    );
  }

  if (isPublic) return <AuthFrame>{children}</AuthFrame>;
  if (!session) return <Loading />;

  if (meError || !me) {
    if (!meError) return <Loading />;
    return (
      <AuthFrame>
        <Card className="space-y-4">
          <p className="text-sm text-neutral-700 dark:text-neutral-300">{t('auth.noStaffRecord')}</p>
          <Button variant="secondary" onClick={app.signOut} icon={<LogOut className="size-4" />}>
            {t('auth.logout')}
          </Button>
        </Card>
      </AuthFrame>
    );
  }

  return <AppLayout>{children}</AppLayout>;
}

export function AuthFrame({ children }: { children: ReactNode }) {
  const { t, lang, setLang } = useApp();
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm space-y-6">
        <div className="space-y-3 text-center">
          <Logo className="mx-auto h-10" />
          <div>
            <p className="text-xs font-semibold tracking-[0.2em] text-brand-700 uppercase dark:text-brand-300">{t('app.short')}</p>
            <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">{t('auth.tagline')}</p>
          </div>
        </div>
        {children}
        <div className="flex justify-center gap-1 text-xs">
          {(['ms', 'en'] as const).map((l) => (
            <button key={l} onClick={() => setLang(l)} className={cx('rounded-lg px-2 py-1', lang === l ? 'bg-neutral-200 font-semibold dark:bg-neutral-800' : 'text-neutral-500')}>
              {l === 'ms' ? 'Bahasa Melayu' : 'English'}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function AppLayout({ children }: { children: ReactNode }) {
  const { me, t, isManager, isOwner, hasResp, unread, badges, refreshUnread, signOut, theme, setTheme, settings } = useApp();
  const pathname = norm(usePathname() || '/');
  const [open, setOpen] = useState(false);
  const items = NAV.filter(
    (n) =>
      n.show === 'all' ||
      (n.show === 'manager' && isManager) ||
      (n.show === 'owner' && isOwner) ||
      ((n.show === 'roster' || n.show === 'supplier' || n.show === 'payroll' || n.show === 'frontdesk') && hasResp(n.show)),
  );
  const matches = (href: string) => (href === '/' ? pathname === '/' : pathname.startsWith(href));
  // Halaman semasa: padanan paling panjang (contoh /payroll/run/ → Payroll)
  const current = items.filter((n) => matches(n.href)).sort((a, b) => b.href.length - a.href.length)[0];
  const active = (href: string) => current?.href === href;
  const labelFor = (n: NavItem) => (n.href === '/tasks/' && !isManager ? t('nav.myTasks') : t(n.key));

  useEffect(() => setOpen(false), [pathname]);
  // Kemas kini nombor merah setiap kali tukar halaman
  useEffect(() => {
    refreshUnread();
  }, [pathname, refreshUnread]);

  const badgeFor = (href: string) => (href === '/notifications/' ? unread : badges[href] || 0);

  // Bar bawah telefon: ikut kerja pengguna. Selebihnya dalam "Lagi".
  const modules = (['/roster/', '/suppliers/', '/payroll/'] as const).filter((h) =>
    hasResp(h === '/roster/' ? 'roster' : h === '/suppliers/' ? 'supplier' : 'payroll'),
  );
  const mobileHrefs = isManager
    ? ['/', '/tasks/', '/approvals/', '/staff/']
    : modules.length
      ? ['/', '/tasks/', ...modules]
      : ['/', '/tasks/', '/followups/', '/roster/'];
  const mobileItems = mobileHrefs.map((h) => items.find((n) => n.href === h)).filter((n): n is NavItem => !!n);
  const moreActive = !!current && !mobileHrefs.includes(current.href);
  const moreBadge = items.some((n) => !mobileHrefs.includes(n.href) && n.href !== '/notifications/' && badgeFor(n.href) > 0);

  const isDark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');

  const navList = (
    <nav className="space-y-0.5">
      {items.map((n) => (
        <Link
          key={n.href}
          href={n.href}
          className={cx(
            'flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-medium transition',
            active(n.href)
              ? 'bg-brand-500 font-semibold text-white shadow-sm shadow-brand-500/30 dark:bg-brand-500'
              : 'text-neutral-700 hover:bg-brand-50 hover:text-brand-700 dark:text-neutral-300 dark:hover:bg-neutral-800',
          )}
          aria-current={active(n.href) ? 'page' : undefined}
        >
          <n.icon className="size-[18px]" aria-hidden />
          <span className="flex-1">{labelFor(n)}</span>
          {badgeFor(n.href) > 0 && (
            <span className={cx('min-w-5 rounded-full px-1.5 text-center text-xs font-semibold', active(n.href) ? 'bg-white text-red-600' : 'bg-red-500 text-white')}>{badgeFor(n.href)}</span>
          )}
        </Link>
      ))}
    </nav>
  );

  const userBox = me && (
    <div className="space-y-2 border-t border-neutral-200 pt-3 dark:border-neutral-800">
      <div className="flex items-center gap-3 px-2">
        <Avatar name={me.full_name} url={avatarUrl(me.avatar_path)} size={36} />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-neutral-900 dark:text-white">{me.display_name || me.full_name}</p>
          <p className="truncate text-xs text-neutral-500">{t(`role.${me.role}`)}</p>
        </div>
      </div>
      <div className="flex gap-1">
        <button
          onClick={() => setTheme(isDark ? 'light' : 'dark')}
          className="flex items-center justify-center rounded-xl px-3 py-2 text-sm text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
          aria-label={t('profile.theme')}
          title={t('profile.theme')}
        >
          {isDark || theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </button>
        <button onClick={signOut} className="flex flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm whitespace-nowrap text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800">
          <LogOut className="size-4" /> {t('auth.logout')}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh lg:flex">
      {/* Sidebar desktop */}
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-6 border-r border-neutral-200/80 bg-white/70 p-4 backdrop-blur-xl lg:flex dark:border-neutral-800 dark:bg-neutral-950/70">
        <Link href="/" className="flex items-center gap-2 px-2 pt-1">
          <Logo />
          <span className="text-xs font-semibold tracking-[0.18em] text-brand-700 dark:text-brand-300">OSMS</span>
        </Link>
        <div className="flex-1 overflow-y-auto">{navList}</div>
        {userBox}
      </aside>

      {/* Bar atas mudah alih */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-neutral-200/80 bg-white/80 px-4 backdrop-blur-xl lg:hidden dark:border-neutral-800 dark:bg-neutral-950/80">
        <div className="flex min-w-0 items-center gap-2">
          <Link href="/" className="flex shrink-0 items-center gap-2">
            <Logo className="h-6" />
            <span className={cx('text-[11px] font-semibold tracking-[0.18em] text-brand-700 dark:text-brand-300', current && current.href !== '/' && 'hidden min-[400px]:inline')}>OSMS</span>
          </Link>
          {current && current.href !== '/' && (
            <span className="flex min-w-0 items-center gap-1.5 rounded-full bg-brand-500 px-2.5 py-1 text-xs font-semibold text-white" aria-current="page">
              <current.icon className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">{labelFor(current)}</span>
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Link href="/notifications/" className="relative rounded-full p-2 text-neutral-700 dark:text-neutral-300" aria-label={t('nav.notifications')}>
            <Bell className="size-5" />
            {unread > 0 && <span className="absolute top-1 right-1 min-w-4 rounded-full bg-red-500 px-1 text-center text-[10px] leading-4 font-semibold text-white">{unread}</span>}
          </Link>
        </div>
      </header>

      {/* Laci menu mudah alih */}
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="animate-fade-in absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <div className="animate-slide-up absolute inset-y-0 right-0 flex w-72 flex-col gap-4 bg-white p-4 dark:bg-neutral-950">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-neutral-500">{settings.company.name}</span>
              <button onClick={() => setOpen(false)} className="rounded-full p-2" aria-label={t('common.close')}>
                <X className="size-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">{navList}</div>
            {userBox}
          </div>
        </div>
      )}

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-5 pb-28 sm:px-6 lg:px-10 lg:pt-10 lg:pb-12">
        <div className="animate-fade-in">{children}</div>
      </main>

      {/* Navigasi bawah mudah alih */}
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-neutral-200/80 bg-white/85 backdrop-blur-xl lg:hidden dark:border-neutral-800 dark:bg-neutral-950/85">
        <div className="mx-auto flex max-w-lg justify-around">
          {mobileItems.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              aria-current={active(n.href) ? 'page' : undefined}
              className={cx('flex min-w-0 flex-1 flex-col items-center gap-0.5 py-1.5 text-[11px]', active(n.href) ? 'font-semibold text-brand-600 dark:text-brand-300' : 'font-medium text-neutral-500')}
            >
              <span className={cx('relative flex h-7 w-12 items-center justify-center rounded-full transition', active(n.href) && 'bg-brand-500 text-white')}>
                <n.icon className="size-[20px]" aria-hidden />
                {badgeFor(n.href) > 0 && (
                  <span className="absolute -top-1 right-0.5 min-w-4 rounded-full bg-red-500 px-1 text-center text-[10px] leading-4 font-semibold text-white ring-2 ring-white dark:ring-neutral-950">
                    {badgeFor(n.href)}
                  </span>
                )}
              </span>
              <span className="max-w-full truncate">{n.href === '/tasks/' ? t('nav.tasks') : labelFor(n)}</span>
            </Link>
          ))}
          <button
            onClick={() => setOpen(true)}
            className={cx('flex min-w-0 flex-1 flex-col items-center gap-0.5 py-1.5 text-[11px]', moreActive ? 'font-semibold text-brand-600 dark:text-brand-300' : 'font-medium text-neutral-500')}
          >
            <span className={cx('relative flex h-7 w-12 items-center justify-center rounded-full transition', moreActive && 'bg-brand-500 text-white')}>
              <Menu className="size-[20px]" aria-hidden />
              {moreBadge && <span className="absolute top-0 right-2 size-2.5 rounded-full bg-red-500 ring-2 ring-white dark:ring-neutral-950" />}
            </span>
            {t('nav.more')}
          </button>
        </div>
      </nav>
    </div>
  );
}
