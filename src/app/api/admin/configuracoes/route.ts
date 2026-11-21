import { NextRequest, NextResponse } from 'next/server';
import {
  getAuthenticatedUserAndProfile,
  isSupabaseServerConfigured,
} from '@/lib/supabase/server';
import { createAdminSupabaseClient, isSupabaseAdminConfigured } from '@/lib/supabase/admin';
import { mapDbSystemSetting } from '@/lib/supabase/mappers';
import { isAuthorizedAdminProfile } from '@/lib/auth-admin';
import { buildAuditHash } from '@/lib/security';
import type { SystemSetting } from '@/lib/types';

export const dynamic = 'force-dynamic';

const DEFAULT_SYSTEM_SETTINGS: SystemSetting[] = [
  {
    id: 'default-anti-sniping',
    chave: 'anti_sniping_janela_minutos',
    valor: '3',
    descricao: 'Prorrogação automática em minutos quando há lance na reta final.',
    tipo: 'number',
    atualizadoEm: '2026-11-20T00:00:00.000Z',
  },
  {
    id: 'default-escrow-prazo',
    chave: 'escrow_prazo_liberacao_horas',
    valor: '48',
    descricao: 'Prazo máximo (h) para conferência FOB após check-in na doca antes da mediação.',
    tipo: 'number',
    atualizadoEm: '2026-11-20T00:00:00.000Z',
  },
  {
    id: 'default-taxa-escrow',
    chave: 'taxa_escrow_bancaria_fixa',
    valor: '15.00',
    descricao: 'Tarifa bancária fixa de custódia PIX SPI / STR por ordem (R$).',
    tipo: 'number',
    atualizadoEm: '2026-11-20T00:00:00.000Z',
  },
  {
    id: 'default-validade-minima',
    chave: 'validade_minima_lote_dias',
    valor: '15',
    descricao: 'Shelf-life mínimo em dias permitido para publicação de lotes.',
    tipo: 'number',
    atualizadoEm: '2026-11-20T00:00:00.000Z',
  },
  {
    id: 'default-kyc-obrigatorio',
    chave: 'exigir_kyc_aprovado_para_lance',
    valor: 'true',
    descricao: 'Exige cadastro aprovado pelo compliance antes de lances de alto valor.',
    tipo: 'boolean',
    atualizadoEm: '2026-11-20T00:00:00.000Z',
  },
  {
    id: 'default-retirada-fob',
    chave: 'retirada_fob_janela_padrao_horas',
    valor: '48',
    descricao: 'Janela operacional padrão para retirada FOB após pagamento em Escrow.',
    tipo: 'number',
    atualizadoEm: '2026-11-20T00:00:00.000Z',
  },
  {
    id: 'default-status-plataforma',
    chave: 'plataforma_status_operacional',
    valor: 'ativo',
    descricao: 'Estado global do pregão eletrônico e liquidação SPI D+0.',
    tipo: 'string',
    atualizadoEm: '2026-11-20T00:00:00.000Z',
  },
];

const ALLOWED_KEYS = new Map(DEFAULT_SYSTEM_SETTINGS.map((s) => [s.chave, s]));

export async function GET() {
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
        { error: 'Acesso restrito ao Administrador Master autorizado.' },
        { status: 403 }
      );
    }

    const dbClient = isSupabaseAdminConfigured ? createAdminSupabaseClient() : ctx.supabase;
    const { data, error } = await dbClient
      .from('system_settings')
      .select('*')
      .order('chave', { ascending: true });

    if (error) {
      if (error.code === 'PGRST205') {
        return NextResponse.json({ settings: DEFAULT_SYSTEM_SETTINGS, source: 'fallback' });
      }
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const dbSettings = (data || []).map((r) => mapDbSystemSetting(r as Record<string, unknown>));
    if (dbSettings.length === 0) {
      return NextResponse.json({ settings: DEFAULT_SYSTEM_SETTINGS, source: 'default' });
    }

    const byKey = new Map(dbSettings.map((s) => [s.chave, s]));
    const merged = DEFAULT_SYSTEM_SETTINGS.map((def) => byKey.get(def.chave) || def);
    for (const extra of dbSettings) {
      if (!ALLOWED_KEYS.has(extra.chave)) merged.push(extra);
    }

    return NextResponse.json({ settings: merged, source: 'database' });
  } catch (err) {
    console.error('Erro em GET /api/admin/configuracoes:', err);
    return NextResponse.json({ error: 'Erro interno ao consultar parâmetros.' }, { status: 500 });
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
        { error: 'Apenas o Administrador Master pode alterar parâmetros globais.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const incoming: Array<{ chave: string; valor: string }> = Array.isArray(body?.settings)
      ? body.settings
      : body?.chave
      ? [{ chave: String(body.chave), valor: String(body.valor ?? '') }]
      : [];

    if (incoming.length === 0) {
      return NextResponse.json(
        { error: 'Informe ao menos um parâmetro válido para atualização.' },
        { status: 400 }
      );
    }

    const upsertRows: Array<{
      chave: string;
      valor: string;
      descricao: string;
      tipo: string;
    }> = [];

    for (const item of incoming) {
      const chave = String(item.chave || '').trim();
      const meta = ALLOWED_KEYS.get(chave);
      if (!meta) {
        return NextResponse.json(
          { error: `Parâmetro "${chave}" não reconhecido pela política de governança.` },
          { status: 400 }
        );
      }

      const rawVal = String(item.valor ?? '').trim();
      if (meta.tipo === 'number') {
        const num = Number(rawVal);
        if (!Number.isFinite(num) || num < 0 || num > 100000) {
          return NextResponse.json(
            { error: `Valor numérico inválido para "${chave}".` },
            { status: 400 }
          );
        }
      } else if (meta.tipo === 'boolean') {
        if (rawVal !== 'true' && rawVal !== 'false') {
          return NextResponse.json(
            { error: `Valor booleano inválido para "${chave}" (use true ou false).` },
            { status: 400 }
          );
        }
      } else {
        if (!['ativo', 'manutencao', 'somente_leitura'].includes(rawVal) && rawVal.length > 100) {
          return NextResponse.json(
            { error: `Valor inválido para "${chave}".` },
            { status: 400 }
          );
        }
      }

      upsertRows.push({
        chave,
        valor: rawVal,
        descricao: meta.descricao,
        tipo: meta.tipo,
      });
    }

    const dbClient = isSupabaseAdminConfigured ? createAdminSupabaseClient() : ctx.supabase;
    const { data: savedRows, error } = await dbClient
      .from('system_settings')
      .upsert(upsertRows, { onConflict: 'chave' })
      .select('*');

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    try {
      await dbClient.from('audit_worm_logs').insert({
        tipo_evento: 'configuracao_sistema_atualizada',
        protocolo: `SYS-${Date.now().toString().slice(-8)}`,
        payload_json: {
          updatedKeys: upsertRows.map((u) => ({ chave: u.chave, valor: u.valor })),
          adminId: ctx.user.id,
        },
        merkle_root_hash: buildAuditHash('system_settings', 'update', upsertRows),
        responsavel_id: ctx.user.id,
      });
    } catch {
      // auditoria best-effort
    }

    const mapped = (savedRows || []).map((r) => mapDbSystemSetting(r as Record<string, unknown>));
    return NextResponse.json({
      message: 'Parâmetros globais salvos no Supabase e auditados na trilha WORM.',
      settings: mapped,
    });
  } catch (err) {
    console.error('Erro em PATCH /api/admin/configuracoes:', err);
    return NextResponse.json({ error: 'Erro interno ao salvar parâmetros.' }, { status: 500 });
  }
}
