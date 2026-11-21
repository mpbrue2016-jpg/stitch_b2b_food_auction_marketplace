import { createServerSupabaseClient } from '@/lib/supabase/server';
import { createAdminSupabaseClient, isSupabaseAdminConfigured } from '@/lib/supabase/admin';
import { normalizeGtinString } from '@/lib/gtin';

export interface ApiLogInput {
  provider: string;
  gtin: string;
  statusCode: number;
  latency: number;
  userId?: string | null;
  timestamp?: string;
}

export interface BarcodeDetailedLogInput extends ApiLogInput {
  gtinTipo?: string | null;
  cacheHit: boolean;
  encontrado: boolean;
  tipoResultado:
    | 'cache_hit'
    | 'sucesso_api'
    | 'nao_encontrado'
    | 'erro_autenticacao'
    | 'franquia_esgotada'
    | 'erro_provedor'
    | 'codigo_invalido'
    | 'edicao_manual';
  mensagem: string;
  ipOrigem?: string | null;
}

function getSafeDbClient(fallbackClient?: ReturnType<typeof createServerSupabaseClient>) {
  if (isSupabaseAdminConfigured) {
    return createAdminSupabaseClient();
  }
  return fallbackClient ?? createServerSupabaseClient();
}

function sanitizeGtinForLog(rawGtin: string): string {
  const digits = normalizeGtinString(rawGtin);
  if (digits) return digits.slice(0, 14);
  const trimmed = String(rawGtin || '').trim().replace(/\s+/g, '');
  return (trimmed || 'INVALIDO').slice(0, 14);
}

/**
 * Registra uma chamada de consulta de código de barras na tabela `public.api_logs`
 * do Supabase (provider, gtin, timestamp, status_code, latency, user_id).
 */
export async function recordApiLog(
  entry: ApiLogInput,
  dbClient?: ReturnType<typeof createServerSupabaseClient>
): Promise<void> {
  try {
    const client = getSafeDbClient(dbClient);
    const safeStatus = Number.isFinite(entry.statusCode) ? Math.round(entry.statusCode) : 500;
    const safeLatency = Number.isFinite(entry.latency) ? Math.max(0, Math.round(entry.latency)) : 0;

    await client.from('api_logs').insert({
      provider: String(entry.provider || 'desconhecido').trim().slice(0, 40),
      gtin: sanitizeGtinForLog(entry.gtin),
      timestamp: entry.timestamp || new Date().toISOString(),
      status_code: safeStatus,
      latency: safeLatency,
      user_id: entry.userId || null,
    });
  } catch {
    // Registro não bloqueante caso a migration ainda não tenha sido aplicada no banco remoto
  }
}

/**
 * Registra a consulta simultaneamente em `api_logs` e na auditoria estendida `barcode_api_logs`.
 */
export async function recordBarcodeQueryLog(
  entry: BarcodeDetailedLogInput,
  dbClient?: ReturnType<typeof createServerSupabaseClient>
): Promise<void> {
  const client = getSafeDbClient(dbClient);
  const gtin = sanitizeGtinForLog(entry.gtin);
  const safeStatus = Number.isFinite(entry.statusCode) ? Math.round(entry.statusCode) : 500;
  const safeLatency = Number.isFinite(entry.latency) ? Math.max(0, Math.round(entry.latency)) : 0;
  const nowIso = entry.timestamp || new Date().toISOString();

  await Promise.allSettled([
    recordApiLog(
      {
        provider: entry.provider,
        gtin,
        statusCode: safeStatus,
        latency: safeLatency,
        userId: entry.userId,
        timestamp: nowIso,
      },
      client
    ),
    client.from('barcode_api_logs').insert({
      gtin,
      gtin_tipo: entry.gtinTipo || null,
      provider_utilizado: String(entry.provider || 'desconhecido').trim().slice(0, 40),
      cache_hit: entry.cacheHit,
      encontrado: entry.encontrado,
      status_http: safeStatus,
      tipo_resultado: entry.tipoResultado,
      mensagem: String(entry.mensagem || '').slice(0, 500),
      latencia_ms: safeLatency,
      user_id: entry.userId || null,
      ip_origem: entry.ipOrigem || null,
    }),
  ]);
}
