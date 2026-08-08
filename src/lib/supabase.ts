import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
// Accept either name. `VITE_SUPABASE_PUBLISHABLE_KEY` matches the parent
// inventory app; `VITE_SUPABASE_ANON_KEY` is the older Supabase convention.
// They hold the same value — both work.
const SUPABASE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
  (import.meta.env as Record<string, string | undefined>)['VITE_SUPABASE_ANON_KEY'];

/**
 * Whether the Supabase env vars are present.
 *
 * This deliberately does NOT throw. These values are read while this module is
 * being evaluated, which happens before React mounts — so throwing here kills
 * the whole app and the browser shows a blank white page with only a console
 * message. App.tsx checks this flag and renders a setup screen instead, so a
 * missing .env explains itself.
 */
export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_KEY);

if (!isSupabaseConfigured) {
  console.error(
    'Missing Supabase env vars. Copy .env.example to .env and set ' +
    'VITE_SUPABASE_URL + VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY).'
  );
}

// Placeholders keep createClient() from throwing on an invalid URL so the app
// can boot far enough to render the setup screen. No request is ever made:
// App.tsx short-circuits before any query runs.
const CLIENT_URL = SUPABASE_URL || 'https://placeholder.supabase.co';
const CLIENT_KEY = SUPABASE_KEY || 'placeholder-key';

/**
 * Single Supabase client shared with the parent inventory app
 * (`app.medstocksy.in`). Same project = same auth session = SSO.
 *
 * Auth tokens persist in localStorage with key `sb-<project-ref>-auth-token`.
 * If the user signs into the inventory app, opening medcrm in the same browser
 * picks up the session automatically — no second login.
 */
export const supabase = createClient<Database>(CLIENT_URL, CLIENT_KEY, {
  auth: {
    storage: localStorage,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: 'pkce',
  },
  global: {
    headers: { 'x-application-name': 'medcrm-v1' },
  },
});

/** Type-safe table references — use throughout the app. */
export type Tables<T extends keyof Database['public']['Tables']> =
  Database['public']['Tables'][T]['Row'];
export type Inserts<T extends keyof Database['public']['Tables']> =
  Database['public']['Tables'][T]['Insert'];
export type Updates<T extends keyof Database['public']['Tables']> =
  Database['public']['Tables'][T]['Update'];
