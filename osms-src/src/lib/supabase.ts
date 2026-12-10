import { createClient, type SupabaseClient } from '@supabase/supabase-js';

declare global {
  interface Window {
    OSMS_CONFIG?: { supabaseUrl?: string; supabaseAnonKey?: string };
  }
}

let client: SupabaseClient | null = null;

export function isConfigured(): boolean {
  if (typeof window === 'undefined') return false;
  const c = window.OSMS_CONFIG;
  return Boolean(c?.supabaseUrl && c?.supabaseAnonKey);
}

/** Sambungan Supabase (dibaca daripada /osms/config.js semasa aplikasi dibuka). */
export function sb(): SupabaseClient {
  if (client) return client;
  const c = window.OSMS_CONFIG;
  if (!c?.supabaseUrl || !c?.supabaseAnonKey) throw new Error('OSMS_NOT_CONFIGURED');
  client = createClient(c.supabaseUrl, c.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'osms-auth' },
  });
  return client;
}

/** Laluan penuh aplikasi (dengan basePath) untuk pautan dalam email. */
export function appUrl(path: string): string {
  return `${window.location.origin}/osms${path.startsWith('/') ? path : `/${path}`}`;
}
