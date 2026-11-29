import { NextRequest, NextResponse } from 'next/server';
import {
  getAuthenticatedUserAndProfile,
  isSupabaseServerConfigured,
} from '@/lib/supabase/server';
import { createAdminSupabaseClient, isSupabaseAdminConfigured } from '@/lib/supabase/admin';
import {
  mapDbApiLog,
  mapDbBarcodeLog,
  mapDbBarcodeQuota,
  mapDbGtinCatalogProduct,
} from '@/lib/supabase/mappers';
import { isAuthorizedAdminProfile } from '@/lib/auth-admin';
import { buildAuditHash } from '@/lib/security';
import { recordApiLog } from '@/lib/api-logs';
import {
  DEFAULT_PROVIDER_LIST,
  isProviderTokenConfigured,
} from '@/lib/gtin-providers';
import {
  sanitizeCest,
  sanitizeExternalImageUrl,
  sanitizeNcm,
  validateBarcodeInput,
} from '@/lib/gtin';
import {
  clearGtinLocalCache,
  getGtinLocalCacheStats,
  setGtinInLocalCache,
} from '@/lib/gtin-cache';
import type { BarcodeProviderId, GtinDailyCreditPoint } from '@/lib/types';

export const dynamic = 'force-dynamic';

function buildEmptyDailySeries(days: number): Map<string, GtinDailyCreditPoint> {
  const map = new Map<string, GtinDailyCreditPoint>();
  const now = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    const dateKey = d.toISOString().slice(0, 10);
    const [, month, day] = dateKey.split('-');
    map.set(dateKey, {
      date: dateKey,
      label: `${day}/${month}`,
      oscbr: 0,
      si5_global: 0,
      kodebar: 0,
      cacheHits: 0,
      totalApis: 0,
    });
  }
  return map;
}

export async function GET(req: NextRequest) {
  if (!isSupabaseServerConfigured) {
    return NextResponse.json({ error: 'Supabase não configurado.' }, { status: 503 });
  }

  try {
    const ctx = await getAuthenticatedUserAndProfile();
    if (!ctx?.user || !ctx.profile) {
      return NextResponse.json({ error: 'Autenticação obrigatória.' }, { status: 401 });
    }
    if (!isAuthorizedAdminProfile(ctx.profile)) {
      return NextResponse.json(
        { error: 'Acesso restrito ao Administrador Master único.' },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const search = searchParams.get('q')?.trim() || '';
    const rawDays = Number(searchParams.get('days') || '14');
    const daysWindow = Number.isFinite(rawDays)
      ? Math.min(30, Math.max(7, Math.round(rawDays)))
      : 14;

    const cutoffDate = new Date();
    cutoffDate.setUTCDate(cutoffDate.getUTCDate() - (daysWindow - 1));
    cutoffDate.setUTCHours(0, 0, 0, 0);
    const cutoffIso = cutoffDate.toISOString();

    const dbClient = isSupabaseAdminConfigured ? createAdminSupabaseClient() : ctx.supabase;

    let catalogQuery = dbClient
      .from('gtin_catalog_cache')
      .select('*')
      .order('updated_at', { ascending: false })
      .limit(80);

    if (search) {
      const safeTerm = search.replace(/[%_,]/g, '');
      if (safeTerm) {
        catalogQuery = catalogQuery.or(
          `gtin.ilike.%${safeTerm}%,nome.ilike.%${safeTerm}%,marca.ilike.%${safeTerm}%`
        );
      }
    }

    const [quotasRes, logsRes, apiLogsRes, chartLogsRes, catalogRes, totalCatalogRes] = await Promise.all([
      dbClient
        .from('barcode_api_quotas')
        .select('*')
        .order('prioridade', { ascending: true }),
      dbClient
        .from('barcode_api_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(60),
      dbClient
        .from('api_logs')
        .select('*')
        .order('timestamp', { ascending: false })
        .limit(80),
      dbClient
        .from('api_logs')
        .select('provider, status_code, timestamp')
        .gte('timestamp', cutoffIso)
        .in('provider', ['oscbr', 'si5_global', 'kodebar', 'cache_supabase', 'cache_memoria_24h'])
        .order('timestamp', { ascending: true })
        .limit(5000),
      catalogQuery,
      dbClient
        .from('gtin_catalog_cache')
        .select('id', { count: 'exact', head: true }),
    ]);

    const today = new Date().toISOString().slice(0, 10);
    const currentMonth = new Date().toISOString().slice(0, 7);

    const providers =
      !quotasRes.error && Array.isArray(quotasRes.data) && quotasRes.data.length > 0
        ? quotasRes.data.map((row) => {
            const mapped = mapDbBarcodeQuota(
              row as Record<string, unknown>,
              isProviderTokenConfigured(row.provider as BarcodeProviderId)
            );
            return {
              ...mapped,
              consumoDiario: mapped.dataReferenciaDiaria === today ? mapped.consumoDiario : 0,
              consumoMensal: mapped.mesReferenciaMensal === currentMonth ? mapped.consumoMensal : 0,
            };
          })
        : DEFAULT_PROVIDER_LIST.map((p) => ({
            ...p,
            tokenConfigurado: isProviderTokenConfigured(p.provider),
            ultimoStatusHttp: null,
            ultimoErro: null,
            ultimaChamadaEm: null,
          }));

    const logs =
      !logsRes.error && Array.isArray(logsRes.data)
        ? logsRes.data.map((r) => mapDbBarcodeLog(r as Record<string, unknown>))
        : [];

    const apiLogs =
      !apiLogsRes.error && Array.isArray(apiLogsRes.data)
        ? apiLogsRes.data.map((r) => mapDbApiLog(r as Record<string, unknown>))
        : [];

    const catalog =
      !catalogRes.error && Array.isArray(catalogRes.data)
        ? catalogRes.data.map((r) => mapDbGtinCatalogProduct(r as Record<string, unknown>))
        : [];

    const dailySeriesMap = buildEmptyDailySeries(daysWindow);
    if (!chartLogsRes.error && Array.isArray(chartLogsRes.data)) {
      for (const row of chartLogsRes.data as Array<{
        provider?: string;
        status_code?: number;
        timestamp?: string;
      }>) {
        const dateKey = String(row.timestamp || '').slice(0, 10);
        const bucket = dailySeriesMap.get(dateKey);
        if (!bucket) continue;

        const provider = String(row.provider || '');
        const statusCode = Number(row.status_code ?? 200);
        // Créditos de API consumidos correspondem a respostas efetivas do provedor (200, 404, 422)
        const billedCall = statusCode === 200 || statusCode === 404 || statusCode === 422;

        if (
          (provider === 'cache_supabase' || provider === 'cache_memoria_24h') &&
          statusCode === 200
        ) {
          bucket.cacheHits += 1;
        } else if (billedCall && provider === 'oscbr') {
          bucket.oscbr += 1;
          bucket.totalApis += 1;
        } else if (billedCall && provider === 'si5_global') {
          bucket.si5_global += 1;
          bucket.totalApis += 1;
        } else if (billedCall && provider === 'kodebar') {
          bucket.kodebar += 1;
          bucket.totalApis += 1;
        }
      }
    }
    const dailyConsumption = Array.from(dailySeriesMap.values());

    const totalConsultas = logs.length;
    const cacheHits = logs.filter((l) => l.cacheHit).length;
    const apiHits = logs.filter((l) => l.tipoResultado === 'sucesso_api').length;
    const notFoundCount = logs.filter((l) => l.tipoResultado === 'nao_encontrado').length;
    const authErrorsCount = logs.filter((l) => l.tipoResultado === 'erro_autenticacao').length;
    const quotaErrorsCount = logs.filter((l) => l.tipoResultado === 'franquia_esgotada').length;

    return NextResponse.json({
      providers,
      logs,
      apiLogs,
      dailyConsumption,
      daysWindow,
      catalog,
      localCacheStats: getGtinLocalCacheStats(),
      stats: {
        totalConsultas,
        cacheHits,
        taxaCachePercent: totalConsultas > 0 ? Math.round((cacheHits / totalConsultas) * 100) : 0,
        apiHits,
        notFoundCount,
        authErrorsCount,
        quotaErrorsCount,
        totalCatalogo: totalCatalogRes.count ?? catalog.length,
      },
    });
  } catch (err) {
    console.error('Erro em GET /api/admin/gtin:', err);
    return NextResponse.json(
      { error: 'Erro interno ao consultar painel de APIs GTIN.' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  if (!isSupabaseServerConfigured) {
    return NextResponse.json({ error: 'Supabase não configurado.' }, { status: 503 });
  }

  try {
    const ctx = await getAuthenticatedUserAndProfile();
    if (!ctx?.user || !ctx.profile) {
      return NextResponse.json({ error: 'Autenticação obrigatória.' }, { status: 401 });
    }
    if (!isAuthorizedAdminProfile(ctx.profile)) {
      return NextResponse.json(
        { error: 'Somente o Administrador Master pode alterar franquias ou editar o catálogo GTIN.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const dbClient = isSupabaseAdminConfigured ? createAdminSupabaseClient() : ctx.supabase;

    if (body.action === 'clear_local_cache') {
      const clearedEntries = clearGtinLocalCache();
      try {
        await dbClient.from('audit_worm_logs').insert({
          tipo_evento: 'gtin_cache_limpo',
          protocolo: 'GTIN-CACHE-24H',
          payload_json: { clearedEntries, adminId: ctx.user.id },
          merkle_root_hash: buildAuditHash('GTIN-CACHE-24H', 'gtin_cache_limpo', {
            clearedEntries,
          }),
          responsavel_id: ctx.user.id,
        });
      } catch {
        // Auditoria WORM opcional se tabela estiver ausente
      }

      return NextResponse.json({
        message: `Cache local de 24h limpo com sucesso (${clearedEntries} entrada(s) removida(s) da memória).`,
        localCacheStats: getGtinLocalCacheStats(),
      });
    }

    if (body.action === 'update_provider') {
      const provider = String(body.provider || '') as BarcodeProviderId;
      if (!['oscbr', 'si5_global', 'kodebar'].includes(provider)) {
        return NextResponse.json({ error: 'Provedor GTIN inválido.' }, { status: 400 });
      }

      const updates: Record<string, unknown> = {};
      if (typeof body.ativo === 'boolean') updates.ativo = body.ativo;
      if (body.prioridade !== undefined) {
        const prio = Number(body.prioridade);
        if (!Number.isFinite(prio) || prio < 1 || prio > 10) {
          return NextResponse.json({ error: 'Prioridade deve estar entre 1 e 10.' }, { status: 400 });
        }
        updates.prioridade = Math.round(prio);
      }
      if (body.limiteDiario !== undefined) {
        const ld = Number(body.limiteDiario);
        if (!Number.isFinite(ld) || ld < 0 || ld > 1_000_000) {
          return NextResponse.json({ error: 'Limite diário inválido.' }, { status: 400 });
        }
        updates.limite_diario = Math.round(ld);
      }
      if (body.limiteMensal !== undefined) {
        const lm = Number(body.limiteMensal);
        if (!Number.isFinite(lm) || lm < 0 || lm > 10_000_000) {
          return NextResponse.json({ error: 'Limite mensal inválido.' }, { status: 400 });
        }
        updates.limite_mensal = Math.round(lm);
      }
      if (body.resetDaily === true) {
        updates.consumo_diario = 0;
        updates.data_referencia_diaria = new Date().toISOString().slice(0, 10);
        updates.ultimo_erro = null;
      }

      let { data: updatedQuota, error: qErr } = await dbClient
        .from('barcode_api_quotas')
        .update(updates)
        .eq('provider', provider)
        .select('*')
        .maybeSingle();

      if (!updatedQuota && !qErr) {
        const def = DEFAULT_PROVIDER_LIST.find((d) => d.provider === provider);
        const upsertRes = await dbClient
          .from('barcode_api_quotas')
          .upsert(
            {
              provider,
              nome_exibicao: def?.nomeExibicao || provider,
              prioridade: def?.prioridade ?? 1,
              ativo: def?.ativo ?? true,
              limite_diario: def?.limiteDiario ?? 100,
              limite_mensal: def?.limiteMensal ?? 3000,
              ...updates,
            },
            { onConflict: 'provider' }
          )
          .select('*')
          .single();
        updatedQuota = upsertRes.data;
        qErr = upsertRes.error;
      }

      if (qErr || !updatedQuota) {
        return NextResponse.json(
          { error: qErr?.message || 'Erro ao atualizar configuração de franquia.' },
          { status: 500 }
        );
      }

      try {
        await dbClient.from('audit_worm_logs').insert({
          tipo_evento: 'gtin_quota_atualizada',
          protocolo: `GTIN-API-${provider.toUpperCase()}`,
          payload_json: { provider, updates, adminId: ctx.user.id },
          merkle_root_hash: buildAuditHash(`GTIN-${provider}`, 'gtin_quota_atualizada', updates),
          responsavel_id: ctx.user.id,
        });
      } catch {
        // Auditoria WORM opcional se tabela estiver ausente
      }

      return NextResponse.json({
        message: `Configuração e franquia de ${updatedQuota.nome_exibicao} atualizadas no Supabase.`,
        provider: mapDbBarcodeQuota(
          updatedQuota as Record<string, unknown>,
          isProviderTokenConfigured(provider)
        ),
      });
    }

    if (body.action === 'update_catalog') {
      const validation = validateBarcodeInput(body.gtin);
      if (!validation.valid || !validation.format) {
        return NextResponse.json(
          { error: validation.error || 'GTIN inválido.' },
          { status: 400 }
        );
      }
      const nome = String(body.nome || '').trim();
      if (nome.length < 3) {
        return NextResponse.json({ error: 'Nome do produto inválido.' }, { status: 400 });
      }
      const safeImg = body.imagemUrl ? sanitizeExternalImageUrl(body.imagemUrl) : undefined;
      if (body.imagemUrl && !safeImg) {
        return NextResponse.json(
          { error: 'URL de imagem deve ser HTTPS pública ou caminho local /images/...' },
          { status: 400 }
        );
      }

      const { data: existing } = await dbClient
        .from('gtin_catalog_cache')
        .select('origem_dados, criado_por')
        .eq('gtin', validation.gtin)
        .maybeSingle();

      const origin =
        existing?.origem_dados && existing.origem_dados !== 'cache_supabase'
          ? String(existing.origem_dados)
          : 'manual';

      const { data: savedRow, error: saveErr } = await dbClient
        .from('gtin_catalog_cache')
        .upsert(
          {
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
            origem_dados: origin,
            edicao_manual: true,
            criado_por: existing?.criado_por || ctx.user.id,
            atualizado_por: ctx.user.id,
            ultima_consulta_em: new Date().toISOString(),
          },
          { onConflict: 'gtin' }
        )
        .select('*')
        .single();

      if (saveErr || !savedRow) {
        return NextResponse.json(
          { error: saveErr?.message || 'Erro ao editar produto GTIN.' },
          { status: 500 }
        );
      }

      const mappedSavedProduct = mapDbGtinCatalogProduct(savedRow as Record<string, unknown>);
      await setGtinInLocalCache({
        gtin: validation.gtin,
        found: true,
        product: mappedSavedProduct,
        originalOrigin: origin,
      });

      await recordApiLog(
        {
          provider: origin,
          gtin: validation.gtin,
          statusCode: 200,
          latency: 0,
          userId: ctx.user.id,
        },
        dbClient
      );

      return NextResponse.json({
        message: `Produto ${validation.gtin} salvo manualmente pelo Administrador Master.`,
        product: mappedSavedProduct,
      });
    }

    return NextResponse.json({ error: 'Ação administrativa inválida.' }, { status: 400 });
  } catch (err) {
    console.error('Erro em PATCH /api/admin/gtin:', err);
    return NextResponse.json({ error: 'Erro interno no painel GTIN.' }, { status: 500 });
  }
}
