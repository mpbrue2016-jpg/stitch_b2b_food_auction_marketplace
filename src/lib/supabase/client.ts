import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isConfiguredSupabaseEnv } from './config';

const buildSupabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
const buildSupabaseAnonKey = (
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  ''
).trim();

export const isSupabaseConfigured = isConfiguredSupabaseEnv(buildSupabaseUrl, buildSupabaseAnonKey);

const globalForSupabase = globalThis as typeof globalThis & {
  __varejistaSupabaseBrowserClient?: SupabaseClient;
  __varejistaSupabaseServerFallbackClient?: SupabaseClient;
  __varejistaSupabaseRuntimeConfigured?: boolean;
  __varejistaSupabaseRuntimePromise?: Promise<{ configured: boolean; client: SupabaseClient }>;
};

export function getIsSupabaseConfigured(): boolean {
  return isSupabaseConfigured || Boolean(globalForSupabase.__varejistaSupabaseRuntimeConfigured);
}

export function createClient(): SupabaseClient {
  if (typeof window === 'undefined') {
    if (!isSupabaseConfigured) {
      if (!globalForSupabase.__varejistaSupabaseServerFallbackClient) {
        globalForSupabase.__varejistaSupabaseServerFallbackClient = createBrowserClient(
          'https://placeholder-project.supabase.co',
          'placeholder-anon-key',
          { isSingleton: false }
        );
      }
      return globalForSupabase.__varejistaSupabaseServerFallbackClient;
    }

    if (!globalForSupabase.__varejistaSupabaseServerFallbackClient) {
      globalForSupabase.__varejistaSupabaseServerFallbackClient = createBrowserClient(
        buildSupabaseUrl,
        buildSupabaseAnonKey,
        { isSingleton: false }
      );
    }
    return globalForSupabase.__varejistaSupabaseServerFallbackClient;
  }

  if (!globalForSupabase.__varejistaSupabaseBrowserClient) {
    globalForSupabase.__varejistaSupabaseBrowserClient = isSupabaseConfigured
      ? createBrowserClient(buildSupabaseUrl, buildSupabaseAnonKey, { isSingleton: true })
      : createBrowserClient(
          'https://placeholder-project.supabase.co',
          'placeholder-anon-key',
          { isSingleton: true }
        );
  }

  return globalForSupabase.__varejistaSupabaseBrowserClient;
}

export async function resolveClientSupabase(): Promise<{
  configured: boolean;
  client: SupabaseClient;
}> {
  if (getIsSupabaseConfigured()) {
    return { configured: true, client: createClient() };
  }

  if (typeof window === 'undefined') {
    return { configured: false, client: createClient() };
  }

  if (!globalForSupabase.__varejistaSupabaseRuntimePromise) {
    globalForSupabase.__varejistaSupabaseRuntimePromise = fetch('/api/auth/config', {
      cache: 'no-store',
    })
      .then(async (res) => {
        if (!res.ok) return { configured: false, client: createClient() };
        const data = await res.json().catch(() => null);
        const url = typeof data?.supabaseUrl === 'string' ? data.supabaseUrl.trim() : '';
        const anonKey =
          typeof data?.supabaseAnonKey === 'string' ? data.supabaseAnonKey.trim() : '';

        if (data?.configured && isConfiguredSupabaseEnv(url, anonKey)) {
          globalForSupabase.__varejistaSupabaseBrowserClient = createBrowserClient(url, anonKey, {
            isSingleton: true,
          });
          globalForSupabase.__varejistaSupabaseRuntimeConfigured = true;
          return {
            configured: true,
            client: globalForSupabase.__varejistaSupabaseBrowserClient,
          };
        }
        return { configured: false, client: createClient() };
      })
      .catch(() => ({ configured: false, client: createClient() }));
  }

  const resolved = await globalForSupabase.__varejistaSupabaseRuntimePromise;
  if (!resolved.configured) {
    globalForSupabase.__varejistaSupabaseRuntimePromise = undefined;
  }
  return resolved;
}
