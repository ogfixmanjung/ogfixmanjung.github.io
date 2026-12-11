'use client';

import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { errorKey } from './errors';
import { klToday, OPEN_STATUSES } from './format';
import { messages, type Lang, type MessageKey } from './messages';
import { isConfigured, sb } from './supabase';
import type { Branch, DirectoryEntry, RefItem, Responsibility, Settings, Staff, StaffDepartment } from './types';

export type Theme = 'light' | 'dark' | 'system';

interface Refs {
  departments: RefItem[];
  positions: RefItem[];
  categories: RefItem[];
  branches: Branch[];
  directory: DirectoryEntry[];
  staffDepartments: StaffDepartment[];
}

interface Toast {
  id: number;
  text: string;
  kind: 'success' | 'error' | 'info';
}

interface AppState {
  ready: boolean;
  configured: boolean;
  session: Session | null;
  me: Staff | null;
  meError: boolean;
  settings: Settings;
  refs: Refs;
  lang: Lang;
  theme: Theme;
  timeFormat: '12h' | '24h';
  isOwner: boolean;
  isManager: boolean;
  /** Pemilik, atau pekerja yang diberi tanggungjawab ini */
  hasResp: (r: Responsibility) => boolean;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
  setLang: (l: Lang) => void;
  setTheme: (th: Theme) => void;
  reloadMe: () => Promise<void>;
  reloadRefs: () => Promise<void>;
  loadSettings: () => Promise<void>;
  toast: (text: string, kind?: Toast['kind']) => void;
  toastError: (err: unknown) => void;
  signOut: () => Promise<void>;
  /** Nama pekerja daripada direktori */
  staffName: (id: string | null | undefined) => string;
  refName: (item: RefItem | undefined | null) => string;
  unread: number;
  /** Nombor merah pada menu, ikut href (contoh '/tasks/': 3) */
  badges: Record<string, number>;
  /** Muat semula notifikasi belum dibaca + nombor merah menu */
  refreshUnread: () => Promise<void>;
}

const DEFAULT_SETTINGS: Settings = {
  company: { name: 'OGFIX MANJUNG', system_name: 'OGFIX Staff Management System' },
  locale: { default_language: 'ms', time_format: '24h', timezone: 'Asia/Kuala_Lumpur', currency: 'RM' },
  tasks: { supervisor_can_approve: true, require_checklist_complete: true },
  payroll: { cutoff_day: null, submit_days: 3 },
};

const EMPTY_REFS: Refs = { departments: [], positions: [], categories: [], branches: [], directory: [], staffDepartments: [] };

const Ctx = createContext<AppState | null>(null);

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside provider');
  return v;
}

function applyTheme(th: Theme) {
  const dark = th === 'dark' || (th === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [me, setMe] = useState<Staff | null>(null);
  const [meError, setMeError] = useState(false);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [refs, setRefs] = useState<Refs>(EMPTY_REFS);
  const [lang, setLangState] = useState<Lang>('ms');
  const [theme, setThemeState] = useState<Theme>('system');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [unread, setUnread] = useState(0);
  const [badges, setBadges] = useState<Record<string, number>>({});
  const meRef = useRef<Staff | null>(null);
  const toastId = useRef(0);

  const t = useCallback(
    (key: MessageKey, vars?: Record<string, string | number>) => {
      let s: string = messages[lang][key] ?? messages.ms[key] ?? key;
      if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
      return s;
    },
    [lang],
  );

  const toast = useCallback((text: string, kind: Toast['kind'] = 'success') => {
    const id = ++toastId.current;
    setToasts((x) => [...x, { id, text, kind }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), kind === 'error' ? 6000 : 3500);
  }, []);

  const toastError = useCallback(
    (err: unknown) => {
      console.error(err);
      toast(t(errorKey(err)), 'error');
    },
    [t, toast],
  );

  const loadSettings = useCallback(async () => {
    const { data } = await sb().from('app_settings').select('key, value');
    if (!data) return;
    const next = structuredClone(DEFAULT_SETTINGS) as unknown as Record<string, Record<string, unknown>>;
    for (const row of data as { key: string; value: Record<string, unknown> }[]) {
      next[row.key] = { ...(next[row.key] || {}), ...row.value };
    }
    setSettings(next as unknown as Settings);
  }, []);

  const reloadRefs = useCallback(async () => {
    const c = sb();
    const [d, p, cat, b, dir, sd] = await Promise.all([
      c.from('departments').select('*').order('sort_order').order('name'),
      c.from('positions').select('*').order('sort_order').order('name'),
      c.from('task_categories').select('*').order('sort_order').order('name'),
      c.from('branches').select('*').order('name'),
      c.from('staff_directory').select('*').order('full_name'),
      c.from('staff_departments').select('*'),
    ]);
    setRefs({
      departments: (d.data as RefItem[]) || [],
      positions: (p.data as RefItem[]) || [],
      categories: (cat.data as RefItem[]) || [],
      branches: (b.data as Branch[]) || [],
      directory: (dir.data as DirectoryEntry[]) || [],
      staffDepartments: (sd.data as StaffDepartment[]) || [],
    });
  }, []);

  const refreshUnread = useCallback(async () => {
    if (!isConfigured()) return;
    const c = sb();
    const { count } = await c.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null);
    setUnread(count || 0);

    // Nombor merah menu: perkara yang perlu tindakan pengguna ini
    const m = meRef.current;
    if (!m) return;
    const today = klToday();
    const owner = m.role === 'owner';
    const manager = owner || m.role === 'supervisor';
    const resp = (r: Responsibility) => owner || !!m.responsibilities?.includes(r);
    const num = async (q: PromiseLike<{ count: number | null; error: unknown }>) => {
      const r = await q;
      return r.error ? 0 : r.count || 0;
    };
    const head = { count: 'exact' as const, head: true };
    let follow = c.from('task_followups').select('id', head).eq('status', 'open').lte('follow_up_date', today);
    if (!owner) follow = follow.eq('staff_id', m.id);
    // Pemilik: menunggu kelulusan. Staf bertanggungjawab: dipulangkan untuk dibetulkan.
    const opsStatus = owner ? 'pending_approval' : 'rejected';
    const zero = Promise.resolve(0);
    const [tasks, approvals, followups, rosters, reports, runs] = await Promise.all([
      num(
        c
          .from('tasks')
          .select('id', head)
          .eq('assignee_id', m.id)
          .lte('assigned_date', today)
          .eq('excused', false)
          .in('status', [...OPEN_STATUSES]),
      ),
      manager ? num(c.from('tasks').select('id', head).eq('status', 'pending_review').neq('assignee_id', m.id)) : zero,
      num(follow),
      resp('roster') ? num(c.from('rosters').select('id', head).eq('status', opsStatus)) : zero,
      resp('supplier') ? num(c.from('supplier_reports').select('id', head).eq('status', opsStatus)) : zero,
      resp('payroll') ? num(c.from('payroll_runs').select('id', head).eq('status', opsStatus)) : zero,
    ]);
    setBadges({ '/tasks/': tasks, '/approvals/': approvals, '/followups/': followups, '/roster/': rosters, '/suppliers/': reports, '/payroll/': runs });
  }, []);

  const loadMe = useCallback(
    async (s: Session | null) => {
      if (!s) {
        meRef.current = null;
        setBadges({});
        setMe(null);
        setMeError(false);
        return;
      }
      const c = sb();
      const { data: id } = await c.rpc('auth_staff_id');
      if (!id) {
        setMe(null);
        setMeError(true);
        return;
      }
      const { data } = await c.from('staff').select('*').eq('id', id).single();
      meRef.current = (data as Staff) || null;
      setMe((data as Staff) || null);
      setMeError(!data);
      if (data) {
        const l = (data as Staff).language;
        if (l === 'ms' || l === 'en') setLangState(l);
        await Promise.all([loadSettings(), reloadRefs(), refreshUnread()]);
        // Jana tugasan berulang hari ini (idempotent) — tidak menghalang paparan
        c.rpc('generate_recurring_tasks').then(() => c.rpc('osms_tick')).then(() => refreshUnread());
      }
    },
    [loadSettings, reloadRefs, refreshUnread],
  );

  const reloadMe = useCallback(async () => {
    const { data } = await sb().auth.getSession();
    await loadMe(data.session);
  }, [loadMe]);

  // Mula: tema, bahasa & sesi
  useEffect(() => {
    const th = (localStorage.getItem('osms-theme') as Theme) || 'system';
    setThemeState(th);
    applyTheme(th);
    const l = localStorage.getItem('osms-lang');
    if (l === 'ms' || l === 'en') setLangState(l);

    if (!isConfigured()) {
      setConfigured(false);
      setReady(true);
      return;
    }
    const c = sb();
    let first = true;
    const { data: sub } = c.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
        // Elak panggilan Supabase terus dalam callback (cadangan rasmi): tangguh sedikit
        setTimeout(async () => {
          await loadMe(s);
          if (first) {
            first = false;
            setReady(true);
          }
        }, 0);
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [loadMe]);

  // Ikut perubahan tema peranti jika "Ikut peranti"
  useEffect(() => {
    if (theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const fn = () => applyTheme('system');
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // Semak notifikasi baharu secara berkala
  useEffect(() => {
    if (!me) return;
    const id = setInterval(refreshUnread, 60000);
    const onFocus = () => refreshUnread();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(id);
      window.removeEventListener('focus', onFocus);
    };
  }, [me, refreshUnread]);

  const setLang = useCallback(
    (l: Lang) => {
      setLangState(l);
      localStorage.setItem('osms-lang', l);
      if (me) sb().from('staff').update({ language: l }).eq('id', me.id).then(() => undefined);
    },
    [me],
  );

  const setTheme = useCallback((th: Theme) => {
    setThemeState(th);
    localStorage.setItem('osms-theme', th);
    applyTheme(th);
  }, []);

  const signOut = useCallback(async () => {
    await sb().auth.signOut();
    meRef.current = null;
    setBadges({});
    setMe(null);
    setRefs(EMPTY_REFS);
  }, []);

  const value = useMemo<AppState>(() => {
    const dirMap = new Map(refs.directory.map((d) => [d.id, d]));
    return {
      ready,
      configured,
      session,
      me,
      meError,
      settings,
      refs,
      lang,
      theme,
      timeFormat: settings.locale.time_format === '12h' ? '12h' : '24h',
      isOwner: me?.role === 'owner',
      isManager: me?.role === 'owner' || me?.role === 'supervisor',
      hasResp: (r) => me?.role === 'owner' || !!me?.responsibilities?.includes(r),
      t,
      setLang,
      setTheme,
      reloadMe,
      reloadRefs,
      loadSettings,
      toast,
      toastError,
      signOut,
      staffName: (id) => {
        if (!id) return '—';
        const d = dirMap.get(id);
        return d ? d.display_name || d.full_name : '—';
      },
      refName: (item) => (item ? (lang === 'en' && item.name_en ? item.name_en : item.name) : '—'),
      unread,
      badges,
      refreshUnread,
    };
  }, [ready, configured, session, me, meError, settings, refs, lang, theme, t, setLang, setTheme, reloadMe, reloadRefs, toast, toastError, signOut, unread, badges, refreshUnread, loadSettings]);

  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-3 z-[100] flex flex-col items-center gap-2 px-4" aria-live="polite">
        {toasts.map((x) => (
          <div
            key={x.id}
            role={x.kind === 'error' ? 'alert' : 'status'}
            className={`animate-slide-up pointer-events-auto max-w-md rounded-2xl px-4 py-3 text-sm font-medium shadow-lg backdrop-blur ${
              x.kind === 'error'
                ? 'bg-red-600 text-white'
                : x.kind === 'info'
                  ? 'bg-neutral-900/90 text-white dark:bg-white/90 dark:text-neutral-900'
                  : 'bg-brand-700 text-white'
            }`}
          >
            {x.text}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
