import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createClient,
  getIsSupabaseConfigured,
  isSupabaseConfigured,
  resolveClientSupabase,
} from './supabase/client';

export function getSupabaseClient(): SupabaseClient {
  return createClient();
}

// Proxy transparente: caso a configuração seja hidratada em runtime via /api/auth/config,
// todas as referências importadas de `supabase` passam a delegar para o cliente real.
export const supabase: SupabaseClient = new Proxy({} as SupabaseClient, {
  get(_target, prop) {
    const active = createClient() as unknown as Record<PropertyKey, unknown>;
    const value = Reflect.get(active, prop);
    return typeof value === 'function' ? value.bind(active) : value;
  },
});

export { getIsSupabaseConfigured, isSupabaseConfigured, resolveClientSupabase };
