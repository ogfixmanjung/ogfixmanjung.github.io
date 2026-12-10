import type { DisplayStatus, Task } from './types';

export const TZ = 'Asia/Kuala_Lumpur';

/** Tarikh hari ini (YYYY-MM-DD) mengikut waktu Malaysia */
export function klToday(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** Tambah hari pada tarikh ISO (YYYY-MM-DD) */
export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/** Hari dalam minggu (0 = Ahad) bagi tarikh ISO */
export function dayOfWeek(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function startOfWeek(iso: string): string {
  // Minggu bermula Isnin
  const dow = dayOfWeek(iso);
  return addDays(iso, dow === 0 ? -6 : 1 - dow);
}

export function startOfMonth(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

export function endOfMonth(iso: string): string {
  const [y, m] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** Tukar tarikh + masa tempatan Malaysia (YYYY-MM-DD, HH:mm) kepada ISO UTC */
export function klToIso(date: string, time: string): string {
  // Malaysia tiada waktu musim panas: sentiasa UTC+8
  return new Date(`${date}T${time || '00:00'}:00+08:00`).toISOString();
}

/** Pecahkan cap masa ISO kepada tarikh & masa Malaysia */
export function isoToKl(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  return { date, time };
}

/** DD/MM/YYYY */
export function fmtDate(value: string | null | undefined): string {
  if (!value) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-');
    return `${d}/${m}/${y}`;
  }
  const { date } = isoToKl(value);
  const [y, m, d] = date.split('-');
  return `${d}/${m}/${y}`;
}

export function fmtTime(value: string | null | undefined, format: '12h' | '24h' = '24h', lang: 'ms' | 'en' = 'ms'): string {
  if (!value) return '—';
  const d = new Date(value);
  if (format === '24h') {
    return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  }
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(d);
  const h = parts.find((p) => p.type === 'hour')?.value;
  const m = parts.find((p) => p.type === 'minute')?.value;
  const pm = parts.find((p) => p.type === 'dayPeriod')?.value === 'PM';
  if (lang === 'ms') {
    const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }).format(d));
    const period = hour < 12 ? 'PG' : hour < 14 ? 'TGH' : hour < 19 ? 'PTG' : 'MLM';
    return `${h}:${m} ${period}`;
  }
  return `${h}:${m} ${pm ? 'PM' : 'AM'}`;
}

export function fmtDateTime(value: string | null | undefined, format: '12h' | '24h' = '24h', lang: 'ms' | 'en' = 'ms'): string {
  if (!value) return '—';
  return `${fmtDate(value)} ${fmtTime(value, format, lang)}`;
}

/** Masa relatif ringkas: "5 min lalu" */
export function fmtRelative(value: string, lang: 'ms' | 'en' = 'ms'): string {
  const diff = (Date.now() - new Date(value).getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(lang === 'ms' ? 'ms' : 'en', { numeric: 'auto', style: 'short' });
  if (Math.abs(diff) < 60) return rtf.format(-Math.round(diff), 'second');
  if (Math.abs(diff) < 3600) return rtf.format(-Math.round(diff / 60), 'minute');
  if (Math.abs(diff) < 86400) return rtf.format(-Math.round(diff / 3600), 'hour');
  if (Math.abs(diff) < 86400 * 7) return rtf.format(-Math.round(diff / 86400), 'day');
  return fmtDate(value);
}

export function fmtDuration(seconds: number, lang: 'ms' | 'en' = 'ms'): string {
  if (!seconds || seconds < 60) return lang === 'ms' ? '< 1 min' : '< 1 min';
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  if (h === 0) return `${m} min`;
  return lang === 'ms' ? `${h} jam ${m} min` : `${h} h ${m} min`;
}

/** Jumlah masa digunakan termasuk sesi yang sedang berjalan */
export function liveTimeSpent(task: Pick<Task, 'time_spent_seconds' | 'active_since'>): number {
  const running = task.active_since ? Math.max(0, (Date.now() - new Date(task.active_since).getTime()) / 1000) : 0;
  return Math.round((task.time_spent_seconds || 0) + running);
}

export const OPEN_STATUSES = ['not_started', 'in_progress', 'needs_revision', 'on_hold'] as const;

export function isOpen(task: Pick<Task, 'status'>): boolean {
  return (OPEN_STATUSES as readonly string[]).includes(task.status);
}

/** Lewat = tarikh akhir telah berlalu dan tugasan belum dihantar */
export function isLate(task: Pick<Task, 'status' | 'due_at'>): boolean {
  return Boolean(task.due_at && isOpen(task) && new Date(task.due_at).getTime() < Date.now());
}

export function displayStatus(task: Pick<Task, 'status' | 'due_at'>): DisplayStatus {
  return isLate(task) ? 'late' : task.status;
}

export const PRIORITY_ORDER: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

export function pct(n: number, d: number): number | null {
  if (!d) return null;
  return Math.round((n / d) * 100);
}
