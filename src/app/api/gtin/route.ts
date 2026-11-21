import { NextRequest, NextResponse } from 'next/server';
import {
  createServerSupabaseClient,
  getAuthenticatedUserAndProfile,
  isSupabaseServerConfigured,
} from '@/lib/supabase/server';
import { createAdminSupabaseClient, isSupabaseAdminConfigured } from '@/lib/supabase/admin';
import { mapDbGtinCatalogProduct } from '@/lib/supabase/mappers';
import { isAuthorizedAdminProfile } from '@/lib/auth-admin';
import { extractClientIp } from '@/lib/security';
import { recordBarcodeQueryLog } from '@/lib/api-logs';
import {
  sanitizeCest,
  sanitizeExternalImageUrl,
  sanitizeNcm,
  validateBarcodeInput,
} from '@/lib/gtin';
import {
  DEFAULT_PROVIDER_LIST,
  isProviderTokenConfigured,
  lookupDemoGtinProduct,
  querySingleExternalProvider,
  type ProviderQuotaConfig,
} from '@/lib/gtin-providers';
import {
  getGtinFromLocalCache,
  setGtinInLocalCache,
} from '@/lib/gtin-cache';
import type {
  BarcodeLookupAttempt,
  BarcodeProviderId,
  GtinCatalogProduct,
} from '@/lib/types';

export const dynamic = 'force-dynamic';

interface RateBucket {
  timestamps: number[];
}

const RATE_WINDOW_MS = 60_000;
const MAX_REQ_PER_USER_PER_MIN = 20;
const MAX_REQ_PER_IP_PER_MIN = 30;
const MIN_REFRESH_COOLDOWN_MS = 60_000;

const globalGtinState = globalThis as typeof globalThis & {
  __varejistaGtinRateByUser?: Map<string, RateBucket>;
  __varejistaGtinRateByIp?: Map<string, RateBucket>;
  __varejistaGtinInFlight?: Map<string, Promise<GtinLookupResponsePayload>>;
};

const rateByUser = (globalGtinState.__varejistaGtinRateByUser ??= new Map());
const rateByIp = (globalGtinState.__varejistaGtinRateByIp ??= new Map());
const inFlightLookups = (globalGtinState.__varejistaGtinInFlight ??= new Map());

interface GtinLookupResponsePayload {
  httpStatus: number;
  body: Record<string, unknown>;
}

function checkRateLimit(store: Map<string, RateBucket>, key: string, maxLimit: number): number | null {
  const now = Date.now();
  const bucket = store.get(key) || { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((ts) => now - ts < RATE_WINDOW_MS);
  if (bucket.timestamps.length >= maxLimit) {
    const oldest = bucket.timestamps[0];
    const retryAfterSec = Math.max(1, Math.ceil((RATE_WINDOW_MS - (now - oldest)) / 1000));
    store.set(key, bucket);
    return retryAfterSec;
  }
  bucket.timestamps.push(now);
  store.set(key, bucket);
  return null;
}

async function writeBarcodeLog(
  dbClient: ReturnType<typeof createServerSupabaseClient>,
  entry: {
    gtin: string;
    gtinTipo?: string | null;
    providerUtilizado: string;
    cacheHit: boolean;
    encontrado: boolean;
    statusHttp: number;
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
    latenciaMs: number;
    userId?: string | null;
    ipOrigem?: string | null;
  }
) {
  await recordBarcodeQueryLog(
    {
      provider: entry.providerUtilizado,
      gtin: entry.gtin,
      gtinTipo: entry.gtinTipo,
      cacheHit: entry.cacheHit,
      encontrado: entry.encontrado,
      statusCode: entry.statusHttp,
      tipoResultado: entry.tipoResultado,
      mensagem: entry.mensagem,
      latency: entry.latenciaMs,
      userId: entry.userId,
      ipOrigem: entry.ipOrigem,
    },
    dbClient
  );
}

async function loadOrderedProviderQuotas(
  dbClient: ReturnType<typeof createServerSupabaseClient>
): Promise<ProviderQuotaConfig[]> {
  const today = new Date().toISOString().slice(0, 10);
  const currentMonth = new Date().toISOString().slice(0, 7);

  try {
    const { data, error } = await dbClient
      .from('barcode_api_quotas')
      .select('*')
      .order('prioridade', { ascending: true });

    if (error || !Array.isArray(data) || data.length === 0) {
      return DEFAULT_PROVIDER_LIST;
    }

    const result: ProviderQuotaConfig[] = [];
    for (const raw of data as Record<string, unknown>[]) {
      const provider = raw.provider as BarcodeProviderId;
      const refDay = String(raw.data_referencia_diaria || today);
      const refMonth = String(raw.mes_referencia_mensal || currentMonth);
      let dailyUsed = Number(raw.consumo_diario ?? 0);
      let monthlyUsed = Number(raw.consumo_mensal ?? 0);

      const updates: Record<string, unknown> = {};
      if (refDay !== today) {
        dailyUsed = 0;
        updates.consumo_diario = 0;
        updates.data_referencia_diaria = today;
      }
      if (refMonth !== currentMonth) {
        monthlyUsed = 0;
        updates.consumo_mensal = 0;
        updates.mes_referencia_mensal = currentMonth;
      }
      if (Object.keys(updates).length > 0) {
        await dbClient.from('barcode_api_quotas').update(updates).eq('provider', provider);
      }

      result.push({
        provider,
        nomeExibicao: String(raw.nome_exibicao || provider),
        prioridade: Number(raw.prioridade ?? 1),
        ativo: Boolean(raw.ativo ?? true),
        limiteDiario: Number(raw.limite_diario ?? 100),
        limiteMensal: Number(raw.limite_mensal ?? 3000),
        consumoDiario: dailyUsed,
        consumoMensal: monthlyUsed,
        dataReferenciaDiaria: today,
        mesReferenciaMensal: currentMonth,
      });
    }
    return result.sort((a, b) => a.prioridade - b.prioridade);
  } catch {
    return DEFAULT_PROVIDER_LIST;
  }
}

async function recordProviderCallQuota(
  dbClient: ReturnType<typeof createServerSupabaseClient>,
  cfg: ProviderQuotaConfig,
  outcomeStatus: { httpStatus?: number; errorMsg?: string | null; countConsumption: boolean }
) {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const currentMonth = new Date().toISOString().slice(0, 7);
    await dbClient
      .from('barcode_api_quotas')
      .update({
        consumo_diario: outcomeStatus.countConsumption ? cfg.consumoDiario + 1 : cfg.consumoDiario,
        consumo_mensal: outcomeStatus.countConsumption ? cfg.consumoMensal + 1 : cfg.consumoMensal,
        data_referencia_diaria: today,
        mes_referencia_mensal: currentMonth,
        ultimo_status_http: outcomeStatus.httpStatus ?? null,
        ultimo_erro: outcomeStatus.errorMsg ? outcomeStatus.errorMsg.slice(0, 400) : null,
        ultima_chamada_em: new Date().toISOString(),
      })
      .eq('provider', cfg.provider);
  } catch {
    // non-fatal when migration pending
  }
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const rawCode = searchParams.get('code') || searchParams.get('gtin') || '';
  const envParam = searchParams.get('env') || 'original';
  const forceRefresh = searchParams.get('refresh') === 'true';
  const clientIp = extractClientIp(req);

  const ipRetry = checkRateLimit(rateByIp, clientIp, MAX_REQ_PER_IP_PER_MIN);
  if (ipRetry !== null) {
    return NextResponse.json(
      {
        error: `Muitas consultas em sequência. Aguarde ${ipRetry}s antes de consultar outro código de barras.`,
        code: 'RATE_LIMITED',
      },
      { status: 429, headers: { 'Retry-After': String(ipRetry) } }
    );
  }

  const requestStartedAt = Date.now();
  const validation = validateBarcodeInput(rawCode);

  // Modo Modelo (Demonstrativo isolado sem consumo de APIs externas nem escrita real)
  if (envParam === 'modelo') {
    if (!validation.valid) {
      return NextResponse.json(
        {
          error: validation.error,
          gtin: validation.gtin,
          gtinTipo: validation.format,
          code: 'INVALID_GTIN',
        },
        { status: 400 }
      );
    }

    const demoProduct = lookupDemoGtinProduct(validation.gtin);
    if (!demoProduct) {
      return NextResponse.json(
        {
          found: false,
          gtin: validation.gtin,
          gtinTipo: validation.format,
          restrictedCirculation: validation.restrictedCirculation,
          allowManualEntry: true,
          env: 'modelo',
          error:
            'Código válido não incluído no catálogo modelo de demonstração. Você pode preencher os dados manualmente ou testar os exemplos demonstrativos.',
          attempts: [
            {
              provider: 'modelo_demo',
              nomeExibicao: 'Catálogo Modelo Demonstrativo',
              status: 'nao_encontrado',
              httpStatus: 404,
              latenciaMs: 4,
              mensagem: `GTIN ${validation.gtin} não encontrado nos exemplos demonstrativos.`,
            },
          ],
        },
        { status: 404 }
      );
    }

    return NextResponse.json({
      found: true,
      cached: true,
      env: 'modelo',
      origin: 'modelo_demo',
      product: demoProduct,
      attempts: [
        {
          provider: 'modelo_demo',
          nomeExibicao: 'Catálogo Modelo Demonstrativo',
          status: 'encontrado',
          httpStatus: 200,
          latenciaMs: 3,
          mensagem: 'Produto demonstrativo carregado sem consumo de franquia.',
        },
      ],
    });
  }

  if (!isSupabaseServerConfigured) {
    return NextResponse.json(
      { error: 'Supabase não configurado para consultas no Ambiente Original.' },
      { status: 503 }
    );
  }

  const ctx = await getAuthenticatedUserAndProfile();
  if (!ctx?.user || !ctx.profile) {
    return NextResponse.json(
      { error: 'Autenticação obrigatória para consultar códigos de barras no Ambiente Original.' },
      { status: 401 }
    );
  }

  const authenticatedUserId = ctx.user.id;
  const userRetry = checkRateLimit(rateByUser, authenticatedUserId, MAX_REQ_PER_USER_PER_MIN);
  if (userRetry !== null) {
    return NextResponse.json(
      {
        error: `Limite de consultas por minuto atingido para sua conta. Aguarde ${userRetry}s.`,
        code: 'USER_RATE_LIMITED',
      },
      { status: 429, headers: { 'Retry-After': String(userRetry) } }
    );
  }

  if (!validation.valid) {
    const dbLogClient = isSupabaseAdminConfigured ? createAdminSupabaseClient() : ctx.supabase;
    await writeBarcodeLog(dbLogClient, {
      gtin: validation.gtin || rawCode,
      gtinTipo: validation.format,
      providerUtilizado: 'validacao_gs1',
      cacheHit: false,
      encontrado: false,
      statusHttp: 400,
      tipoResultado: 'codigo_invalido',
      mensagem: validation.error || 'Código GTIN inválido.',
      latenciaMs: Date.now() - requestStartedAt,
      userId: authenticatedUserId,
      ipOrigem: clientIp,
    });
    return NextResponse.json(
      {
        error: validation.error,
        gtin: validation.gtin,
        gtinTipo: validation.format,
        code: 'INVALID_GTIN',
      },
      { status: 400 }
    );
  }

  if (validation.restrictedCirculation) {
    const dbClient = isSupabaseAdminConfigured ? createAdminSupabaseClient() : ctx.supabase;
    await writeBarcodeLog(dbClient, {
      gtin: validation.gtin,
      gtinTipo: validation.format,
      providerUtilizado: 'nenhum',
      cacheHit: false,
      encontrado: false,
      statusHttp: 400,
      tipoResultado: 'codigo_invalido',
      mensagem: 'Código de circulação restrita (prefixo interno 200-299). Requer preenchimento manual.',
      latenciaMs: 0,
      userId: authenticatedUserId,
      ipOrigem: clientIp,
    });
    return NextResponse.json(
      {
        found: false,
        gtin: validation.gtin,
        gtinTipo: validation.format,
        restrictedCirculation: true,
        allowManualEntry: true,
        error:
          'Este código pertence à faixa de circulação restrita (pesagem/etiqueta interna de loja) e não existe nas bases globais GS1. Preencha os dados manualmente.',
        attempts: [],
      },
      { status: 422 }
    );
  }

  const canRefresh =
    forceRefresh && (ctx.profile.role === 'fornecedor' || isAuthorizedAdminProfile(ctx.profile));
  const dbClient = isSupabaseAdminConfigured ? createAdminSupabaseClient() : ctx.supabase;
  const gtin = validation.gtin;
  const gtinTipo = validation.format!;

  // Deduplicação em memória para evitar chamadas paralelas duplicadas ao mesmo GTIN
  const flightKey = `${gtin}:${canRefresh ? 'refresh' : 'cache'}`;
  const existingFlight = inFlightLookups.get(flightKey);
  if (existingFlight) {
    const sharedResult = await existingFlight;
    return NextResponse.json(sharedResult.body, { status: sharedResult.httpStatus });
  }

  const lookupPromise = (async (): Promise<GtinLookupResponsePayload> => {
    const attempts: BarcodeLookupAttempt[] = [];

    // 0. Verificar Cache Local 24h no Backend (Memória Temporária / Redis) antes do banco e APIs
    const localCheckStarted = Date.now();
    const localHit = await getGtinFromLocalCache(gtin);
    if (localHit) {
      const withinLocalCooldown = Date.now() - localHit.entry.cachedAt < MIN_REFRESH_COOLDOWN_MS;
      if (!canRefresh || withinLocalCooldown) {
        const localLatency = Math.max(1, Date.now() - localCheckStarted);
        const expiresIso = new Date(localHit.entry.expiresAt).toISOString();
        const layerLabel =
          localHit.layer === 'redis_24h'
            ? 'Cache Backend Redis (24h)'
            : 'Cache Local Backend (24h)';

        if (localHit.entry.found && localHit.entry.product) {
          attempts.push({
            provider: 'cache_memoria_24h',
            nomeExibicao: layerLabel,
            status: 'cache_hit',
            httpStatus: 200,
            latenciaMs: localLatency,
            mensagem: `Produto recuperado do cache backend 24h (${localHit.layer}) sem consultar APIs externas.`,
          });

          await writeBarcodeLog(dbClient, {
            gtin,
            gtinTipo,
            providerUtilizado: 'cache_memoria_24h',
            cacheHit: true,
            encontrado: true,
            statusHttp: 200,
            tipoResultado: 'cache_hit',
            mensagem: `Cache local 24h hit (${localHit.layer}) para ${gtin} (${localHit.entry.product.nome}).`,
            latenciaMs: localLatency,
            userId: authenticatedUserId,
            ipOrigem: clientIp,
          });

          return {
            httpStatus: 200,
            body: {
              found: true,
              cached: true,
              cacheLayer: localHit.layer,
              cacheTtlHours: 24,
              cacheExpiresAt: expiresIso,
              env: 'original',
              origin: 'cache_memoria_24h',
              originalOrigin: localHit.entry.originalOrigin,
              product: { ...localHit.entry.product, origemDados: 'cache_memoria_24h' as const },
              attempts,
            },
          };
        }

        if (!localHit.entry.found) {
          attempts.push({
            provider: 'cache_memoria_24h',
            nomeExibicao: layerLabel,
            status: 'nao_encontrado',
            httpStatus: 404,
            latenciaMs: localLatency,
            mensagem: `Consulta negativa em cache backend 24h (${localHit.layer}). Preencha os dados manualmente se necessário.`,
          });

          await writeBarcodeLog(dbClient, {
            gtin,
            gtinTipo,
            providerUtilizado: 'cache_memoria_24h',
            cacheHit: true,
            encontrado: false,
            statusHttp: 404,
            tipoResultado: 'nao_encontrado',
            mensagem: `Cache negativo 24h (${localHit.layer}) evitou nova chamada às APIs para ${gtin}.`,
            latenciaMs: localLatency,
            userId: authenticatedUserId,
            ipOrigem: clientIp,
          });

          return {
            httpStatus: 404,
            body: {
              found: false,
              cached: true,
              cacheLayer: localHit.layer,
              cacheTtlHours: 24,
              cacheExpiresAt: expiresIso,
              gtin,
              gtinTipo,
              allowManualEntry: true,
              code: 'NOT_FOUND_CACHED',
              error: `Produto com código ${gtin} (${gtinTipo}) já consultado nas últimas 24h e não encontrado nas APIs externas. Preencha os dados manualmente para cadastrá-lo no catálogo.`,
              attempts,
            },
          };
        }
      }
    }

    // 1. Verificar Cache persistente no Supabase (evita consumo duplicado de franquias)
    try {
      const { data: cachedRow } = await dbClient
        .from('gtin_catalog_cache')
        .select('*')
        .eq('gtin', gtin)
        .maybeSingle();

      if (cachedRow) {
        const mapped = mapDbGtinCatalogProduct(cachedRow as Record<string, unknown>);
        const lastQueryMs = new Date(mapped.ultimaConsultaEm).getTime();
        const withinCooldown = !Number.isNaN(lastQueryMs) && Date.now() - lastQueryMs < MIN_REFRESH_COOLDOWN_MS;

        if (!canRefresh || withinCooldown) {
          await setGtinInLocalCache({
            gtin,
            found: true,
            product: mapped,
            originalOrigin: mapped.origemDados,
          });

          attempts.push({
            provider: 'cache_supabase',
            nomeExibicao: 'Cache Persistente (Supabase)',
            status: 'cache_hit',
            httpStatus: 200,
            latenciaMs: 5,
            mensagem: `Produto recuperado do cache persistente (origem original: ${mapped.origemDados}).`,
          });

          await writeBarcodeLog(dbClient, {
            gtin,
            gtinTipo,
            providerUtilizado: 'cache_supabase',
            cacheHit: true,
            encontrado: true,
            statusHttp: 200,
            tipoResultado: 'cache_hit',
            mensagem: `Cache hit para ${gtin} (${mapped.nome}).`,
            latenciaMs: 5,
            userId: authenticatedUserId,
            ipOrigem: clientIp,
          });

          return {
            httpStatus: 200,
            body: {
              found: true,
              cached: true,
              cacheLayer: 'supabase',
              cacheTtlHours: 24,
              env: 'original',
              origin: 'cache_supabase',
              originalOrigin: mapped.origemDados,
              product: { ...mapped, origemDados: 'cache_supabase' as const },
              attempts,
            },
          };
        }
      }
    } catch {
      // Se gtin_catalog_cache ainda não existir no banco remoto, segue para APIs externas
    }

    // 2. Estratégia sequencial: OSCBR API GTIN -> SI5 Global -> Kodebar
    const providers = await loadOrderedProviderQuotas(dbClient);
    let authErrorCount = 0;
    let quotaExhaustedCount = 0;
    let unconfiguredCount = 0;
    let networkErrorCount = 0;

    for (const cfg of providers) {
      if (!cfg.ativo) {
        attempts.push({
          provider: cfg.provider,
          nomeExibicao: cfg.nomeExibicao,
          status: 'desativado',
          latenciaMs: 0,
          mensagem: `${cfg.nomeExibicao} desativado pelo Administrador Master.`,
        });
        continue;
      }

      if (!isProviderTokenConfigured(cfg.provider)) {
        unconfiguredCount++;
        attempts.push({
          provider: cfg.provider,
          nomeExibicao: cfg.nomeExibicao,
          status: 'token_nao_configurado',
          latenciaMs: 0,
          mensagem: `Token não configurado no ambiente para ${cfg.nomeExibicao}.`,
        });
        continue;
      }

      if (
        (cfg.limiteDiario > 0 && cfg.consumoDiario >= cfg.limiteDiario) ||
        (cfg.limiteMensal > 0 && cfg.consumoMensal >= cfg.limiteMensal)
      ) {
        quotaExhaustedCount++;
        const quotaMsg = `Franquia atingida em ${cfg.nomeExibicao} (${cfg.consumoDiario}/${cfg.limiteDiario} dia • ${cfg.consumoMensal}/${cfg.limiteMensal} mês).`;
        attempts.push({
          provider: cfg.provider,
          nomeExibicao: cfg.nomeExibicao,
          status: 'franquia_esgotada',
          httpStatus: 429,
          latenciaMs: 0,
          mensagem: quotaMsg,
        });
        await writeBarcodeLog(dbClient, {
          gtin,
          gtinTipo,
          providerUtilizado: cfg.provider,
          cacheHit: false,
          encontrado: false,
          statusHttp: 429,
          tipoResultado: 'franquia_esgotada',
          mensagem: quotaMsg,
          latenciaMs: 0,
          userId: authenticatedUserId,
          ipOrigem: clientIp,
        });
        continue;
      }

      const outcome = await querySingleExternalProvider(cfg.provider, cfg.nomeExibicao, gtin);
      attempts.push({
        provider: outcome.provider,
        nomeExibicao: outcome.nomeExibicao,
        status: outcome.status,
        httpStatus: outcome.httpStatus,
        latenciaMs: outcome.latenciaMs,
        mensagem: outcome.mensagem,
      });

      const countAsQuota =
        outcome.status === 'encontrado' ||
        outcome.status === 'nao_encontrado' ||
        outcome.status === 'circulacao_restrita';

      await recordProviderCallQuota(dbClient, cfg, {
        httpStatus: outcome.httpStatus,
        errorMsg: outcome.status === 'encontrado' ? null : outcome.mensagem,
        countConsumption: countAsQuota,
      });

      if (outcome.status === 'encontrado' && outcome.product) {
        // Persistir no Supabase sem duplicar GTIN (upsert onConflict: 'gtin')
        const nowIso = new Date().toISOString();
        let savedProduct: GtinCatalogProduct = {
          ...outcome.product,
          edicaoManual: false,
          ultimaConsultaEm: nowIso,
        };

        try {
          const { data: upserted } = await dbClient
            .from('gtin_catalog_cache')
            .upsert(
              {
                gtin,
                gtin_tipo: gtinTipo,
                nome: outcome.product.nome,
                marca: outcome.product.marca,
                descricao: outcome.product.descricao,
                categoria: outcome.product.categoria,
                imagem_url: outcome.product.imagemUrl || null,
                peso: outcome.product.peso,
                embalagem: outcome.product.embalagem,
                ncm: outcome.product.ncm,
                cest: outcome.product.cest,
                origem_dados: cfg.provider,
                edicao_manual: false,
                raw_payload: outcome.rawPayload || {},
                criado_por: authenticatedUserId,
                atualizado_por: authenticatedUserId,
                ultima_consulta_em: nowIso,
              },
              { onConflict: 'gtin' }
            )
            .select('*')
            .maybeSingle();

          if (upserted) {
            savedProduct = mapDbGtinCatalogProduct(upserted as Record<string, unknown>);
          }
        } catch {
          // Mantém resultado normalizado mesmo se migration ainda estiver pendente
        }

        await setGtinInLocalCache({
          gtin,
          found: true,
          product: savedProduct,
          originalOrigin: cfg.provider,
        });

        await writeBarcodeLog(dbClient, {
          gtin,
          gtinTipo,
          providerUtilizado: cfg.provider,
          cacheHit: false,
          encontrado: true,
          statusHttp: outcome.httpStatus || 200,
          tipoResultado: 'sucesso_api',
          mensagem: outcome.mensagem,
          latenciaMs: outcome.latenciaMs,
          userId: authenticatedUserId,
          ipOrigem: clientIp,
        });

        return {
          httpStatus: 200,
          body: {
            found: true,
            cached: false,
            cacheTtlHours: 24,
            env: 'original',
            origin: cfg.provider,
            product: savedProduct,
            attempts,
          },
        };
      }

      if (outcome.status === 'erro_autenticacao') {
        authErrorCount++;
        await writeBarcodeLog(dbClient, {
          gtin,
          gtinTipo,
          providerUtilizado: cfg.provider,
          cacheHit: false,
          encontrado: false,
          statusHttp: outcome.httpStatus || 401,
          tipoResultado: 'erro_autenticacao',
          mensagem: outcome.mensagem,
          latenciaMs: outcome.latenciaMs,
          userId: authenticatedUserId,
          ipOrigem: clientIp,
        });
      } else if (outcome.status === 'franquia_esgotada') {
        quotaExhaustedCount++;
        await writeBarcodeLog(dbClient, {
          gtin,
          gtinTipo,
          providerUtilizado: cfg.provider,
          cacheHit: false,
          encontrado: false,
          statusHttp: 429,
          tipoResultado: 'franquia_esgotada',
          mensagem: outcome.mensagem,
          latenciaMs: outcome.latenciaMs,
          userId: authenticatedUserId,
          ipOrigem: clientIp,
        });
      } else if (outcome.status === 'erro_provedor') {
        networkErrorCount++;
        await writeBarcodeLog(dbClient, {
          gtin,
          gtinTipo,
          providerUtilizado: cfg.provider,
          cacheHit: false,
          encontrado: false,
          statusHttp: outcome.httpStatus || 502,
          tipoResultado: 'erro_provedor',
          mensagem: outcome.mensagem,
          latenciaMs: outcome.latenciaMs,
          userId: authenticatedUserId,
          ipOrigem: clientIp,
        });
      } else {
        await writeBarcodeLog(dbClient, {
          gtin,
          gtinTipo,
          providerUtilizado: cfg.provider,
          cacheHit: false,
          encontrado: false,
          statusHttp: outcome.httpStatus || 404,
          tipoResultado: 'nao_encontrado',
          mensagem: outcome.mensagem,
          latenciaMs: outcome.latenciaMs,
          userId: authenticatedUserId,
          ipOrigem: clientIp,
        });
      }
    }

    if (unconfiguredCount === providers.length) {
      await writeBarcodeLog(dbClient, {
        gtin,
        gtinTipo,
        providerUtilizado: 'nenhum',
        cacheHit: false,
        encontrado: false,
        statusHttp: 503,
        tipoResultado: 'erro_provedor',
        mensagem:
          'Nenhuma API externa de GTIN (OSCBR, SI5 Global ou Kodebar) possui token configurado no servidor.',
        latenciaMs: Date.now() - requestStartedAt,
        userId: authenticatedUserId,
        ipOrigem: clientIp,
      });
      return {
        httpStatus: 503,
        body: {
          found: false,
          gtin,
          gtinTipo,
          allowManualEntry: true,
          code: 'PROVIDERS_NOT_CONFIGURED',
          error:
            'Nenhuma API externa de GTIN (OSCBR, SI5 Global ou Kodebar) possui token configurado no servidor. Preencha os dados manualmente ou configure os tokens em variáveis de ambiente.',
          attempts,
        },
      };
    }

    if (authErrorCount > 0 && networkErrorCount === 0 && attempts.every((a) => a.status !== 'nao_encontrado')) {
      return {
        httpStatus: 502,
        body: {
          found: false,
          gtin,
          gtinTipo,
          allowManualEntry: true,
          code: 'PROVIDER_AUTH_ERROR',
          error:
            'Falha de autenticação nos provedores de código de barras configurados. Verifique os tokens no servidor ou preencha o produto manualmente.',
          attempts,
        },
      };
    }

    if (quotaExhaustedCount > 0 && attempts.every((a) => a.status !== 'nao_encontrado')) {
      return {
        httpStatus: 429,
        body: {
          found: false,
          gtin,
          gtinTipo,
          allowManualEntry: true,
          code: 'QUOTA_EXCEEDED',
          error:
            'A franquia de consultas das APIs externas foi atingida. Você pode preencher o produto manualmente e salvá-lo no catálogo interno.',
          attempts,
        },
      };
    }

    if (
      authErrorCount === 0 &&
      networkErrorCount === 0 &&
      quotaExhaustedCount === 0 &&
      unconfiguredCount < providers.length
    ) {
      await setGtinInLocalCache({
        gtin,
        found: false,
        originalOrigin: 'nao_encontrado',
      });
    }

    return {
      httpStatus: 404,
      body: {
        found: false,
        gtin,
        gtinTipo,
        allowManualEntry: true,
        code: 'NOT_FOUND',
        error: `Produto com código ${gtin} (${gtinTipo}) não encontrado nas bases consultadas. Preencha os dados manualmente para salvá-lo no catálogo.`,
        attempts,
      },
    };
  })();

  inFlightLookups.set(flightKey, lookupPromise);
  try {
    const result = await lookupPromise;
    return NextResponse.json(result.body, { status: result.httpStatus });
  } finally {
    inFlightLookups.delete(flightKey);
  }
}

async function handleSaveOrUpdateCatalog(req: NextRequest) {
  if (!isSupabaseServerConfigured) {
    return NextResponse.json({ error: 'Supabase não configurado no ambiente.' }, { status: 503 });
  }

  try {
    const ctx = await getAuthenticatedUserAndProfile();
    if (!ctx?.user || !ctx.profile) {
      return NextResponse.json({ error: 'Autenticação obrigatória.' }, { status: 401 });
    }
    const isAdmin = isAuthorizedAdminProfile(ctx.profile);
    if (ctx.profile.role !== 'fornecedor' && !isAdmin) {
      return NextResponse.json(
        { error: 'Apenas fornecedores ou administradores podem salvar/editar itens no catálogo GTIN.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const validation = validateBarcodeInput(body.gtin);
    if (!validation.valid || !validation.format) {
      return NextResponse.json(
        { error: validation.error || 'Código GTIN inválido.' },
        { status: 400 }
      );
    }

    const nome = String(body.nome || '').trim();
    if (nome.length < 3) {
      return NextResponse.json(
        { error: 'Informe o nome comercial do produto (mínimo 3 caracteres).' },
        { status: 400 }
      );
    }

    const safeImg = body.imagemUrl ? sanitizeExternalImageUrl(body.imagemUrl) : undefined;
    if (body.imagemUrl && !safeImg) {
      return NextResponse.json(
        { error: 'URL de imagem inválida. Utilize caminho local seguro (/images/...) ou endereço HTTPS público.' },
        { status: 400 }
      );
    }

    const dbClient = isSupabaseAdminConfigured ? createAdminSupabaseClient() : ctx.supabase;
    const { data: existing } = await dbClient
      .from('gtin_catalog_cache')
      .select('id, origem_dados, criado_por')
      .eq('gtin', validation.gtin)
      .maybeSingle();

    const preservedOrigin =
      existing?.origem_dados && existing.origem_dados !== 'cache_supabase'
        ? String(existing.origem_dados)
        : 'manual';

    const payload = {
      gtin: validation.gtin,
      gtin_tipo: validation.format,
      nome: nome.slice(0, 255),
      marca: String(body.marca || '').trim().slice(0, 140),
      descricao: String(body.descricao || '').trim().slice(0, 1500),
      categoria: String(body.categoria || '').trim().slice(0, 140),
      imagem_url: safeImg || null,
      peso: String(body.peso || '').trim().slice(0, 60),
      embalagem: String(body.embalagem || '').trim().slice(0, 160),
      ncm: sanitizeNcm(body.ncm),
      cest: sanitizeCest(body.cest),
      origem_dados: preservedOrigin,
      edicao_manual: true,
      criado_por: existing?.criado_por || ctx.user.id,
      atualizado_por: ctx.user.id,
      ultima_consulta_em: new Date().toISOString(),
    };

    const { data: savedRow, error: upsertErr } = await dbClient
      .from('gtin_catalog_cache')
      .upsert(payload, { onConflict: 'gtin' })
      .select('*')
      .single();

    if (upsertErr || !savedRow) {
      return NextResponse.json(
        { error: upsertErr?.message || 'Erro ao salvar dados no catálogo GTIN do Supabase.' },
        { status: 500 }
      );
    }

    const mappedSavedProduct = mapDbGtinCatalogProduct(savedRow as Record<string, unknown>);
    await setGtinInLocalCache({
      gtin: validation.gtin,
      found: true,
      product: mappedSavedProduct,
      originalOrigin: preservedOrigin,
    });

    await writeBarcodeLog(dbClient, {
      gtin: validation.gtin,
      gtinTipo: validation.format,
      providerUtilizado: preservedOrigin,
      cacheHit: false,
      encontrado: true,
      statusHttp: 200,
      tipoResultado: 'edicao_manual',
      mensagem: existing
        ? `Dados do GTIN ${validation.gtin} atualizados manualmente sem duplicidade.`
        : `Produto GTIN ${validation.gtin} salvo manualmente no catálogo.`,
      latenciaMs: 0,
      userId: ctx.user.id,
      ipOrigem: extractClientIp(req),
    });

    return NextResponse.json({
      saved: true,
      updatedExisting: Boolean(existing),
      message: existing
        ? `GTIN ${validation.gtin} atualizado no catálogo Supabase (sem duplicar registro).`
        : `GTIN ${validation.gtin} cadastrado no catálogo Supabase.`,
      product: mappedSavedProduct,
    });
  } catch (err) {
    console.error('Erro em POST/PATCH /api/gtin:', err);
    return NextResponse.json({ error: 'Erro interno ao salvar produto GTIN.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  return handleSaveOrUpdateCatalog(req);
}

export async function PATCH(req: NextRequest) {
  return handleSaveOrUpdateCatalog(req);
}
