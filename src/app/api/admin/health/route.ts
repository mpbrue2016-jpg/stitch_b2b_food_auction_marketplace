import { NextResponse } from 'next/server';
import {
  getAuthenticatedUserAndProfile,
} from '@/lib/supabase/server';
import { resolveSupabasePublicEnv } from '@/lib/supabase/config';
import { createAdminSupabaseClient, isSupabaseAdminConfigured } from '@/lib/supabase/admin';
import { isAuthorizedAdminProfile } from '@/lib/auth-admin';
import { getPspConfiguration } from '@/lib/psp-provider';

export const dynamic = 'force-dynamic';

export async function GET() {
  if (!resolveSupabasePublicEnv().configured) {
    return NextResponse.json(
      {
        ok: false,
        configured: false,
        error: 'Variáveis NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY ausentes.',
      },
      { status: 503 }
    );
  }

  try {
    const ctx = await getAuthenticatedUserAndProfile();
    if (!ctx?.user || !ctx.profile) {
      return NextResponse.json({ error: 'Autenticação obrigatória.' }, { status: 401 });
    }
    if (!isAuthorizedAdminProfile(ctx.profile)) {
      return NextResponse.json(
        { error: 'Acesso restrito ao Administrador Master único autorizado.' },
        { status: 403 }
      );
    }

    const dbClient = isSupabaseAdminConfigured ? createAdminSupabaseClient() : ctx.supabase;
    const startedAt = Date.now();
    const { count, error: dbErr } = await dbClient
      .from('categories')
      .select('*', { count: 'exact', head: true });
    const latencyMs = Date.now() - startedAt;

    const { error: schemaErr } = await dbClient
      .from('auctions')
      .select('id, is_demo')
      .limit(1);

    const schemaReady = !schemaErr;

    return NextResponse.json({
      ok: !dbErr,
      configured: true,
      adminKeyConfigured: isSupabaseAdminConfigured,
      schemaReady,
      schemaMessage: schemaErr
        ? 'Migrations de separação (is_demo) pendentes no SQL Editor.'
        : 'Schema completo sincronizado (is_demo ativo).',
      latencyMs,
      categoriesCount: count ?? 0,
      checkedAt: new Date().toISOString(),
      readiness: {
        webhookSecretConfigured: Boolean(process.env.PAYMENT_WEBHOOK_SECRET?.trim()),
        pixEscrowKeyConfigured: Boolean(process.env.PIX_ESCROW_KEY?.trim()),
        dynamicPspConfigured: getPspConfiguration().dynamicPspConfigured,
        pspProvider: getPspConfiguration().provider,
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
        adminExclusivePasswordConfigured: Boolean(process.env.ADMIN_EXCLUSIVE_PASSWORD?.trim()),
        adminMasterEnvConfigured: Boolean(
          process.env.ADMIN_MASTER_EMAIL?.trim() && process.env.ADMIN_MASTER_CPF?.trim()
        ),
        gtinProviderConfigured: Boolean(
          process.env.OSCBR_API_TOKEN?.trim() ||
            process.env.SI5_API_TOKEN?.trim() ||
            process.env.KODEBAR_API_KEY?.trim()
        ),
      },
    });
  } catch (err) {
    console.error('Erro em GET /api/admin/health:', err);
    return NextResponse.json(
      { ok: false, error: 'Falha ao consultar integridade do Supabase.' },
      { status: 500 }
    );
  }
}
