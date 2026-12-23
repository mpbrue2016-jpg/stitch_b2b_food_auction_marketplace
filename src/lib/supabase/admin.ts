import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { resolveSupabaseAdminEnv } from './config';

export const isSupabaseAdminConfigured = resolveSupabaseAdminEnv().configured;

const globalForAdminSupabase = globalThis as typeof globalThis & {
  __varejistaSupabaseAdminClient?: SupabaseClient;
};

export function createAdminSupabaseClient(): SupabaseClient {
  if (typeof window !== 'undefined') {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY nunca pode ser instanciada no navegador.');
  }
  const { url: supabaseUrl, serviceRoleKey, configured } = resolveSupabaseAdminEnv();
  if (!configured) {
    throw new Error(
      'Supabase Admin não configurado. Defina NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY (ou SUPABASE_SECRET_KEY).'
    );
  }
  if (!globalForAdminSupabase.__varejistaSupabaseAdminClient) {
    globalForAdminSupabase.__varejistaSupabaseAdminClient = createClient(
      supabaseUrl,
      serviceRoleKey,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
          detectSessionInUrl: false,
        },
      }
    );
  }
  return globalForAdminSupabase.__varejistaSupabaseAdminClient;
}
