import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserAndProfile, isSupabaseServerConfigured } from '@/lib/supabase/server';
import { createAdminSupabaseClient, isSupabaseAdminConfigured } from '@/lib/supabase/admin';
import { buildAuditHash, extractClientIp } from '@/lib/security';

const ALLOWED_TYPES = new Set([
  'confirmacao_acesso',
  'correcao_dados',
  'portabilidade',
  'eliminacao_anonimizacao',
  'revogacao_consentimento',
  'duvida_dpo',
]);

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Dados da solicitação inválidos.' }, { status: 400 });
    }

    const nome = String(body.nome || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const documento = String(body.documento || '').trim();
    const tipoSolicitacao = String(body.tipoSolicitacao || 'confirmacao_acesso').trim();
    const detalhes = String(body.detalhes || '').trim();

    if (nome.length < 3) {
      return NextResponse.json({ error: 'Informe seu nome completo (mínimo 3 caracteres).' }, { status: 400 });
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'Informe um e-mail válido para retorno.' }, { status: 400 });
    }
    if (!ALLOWED_TYPES.has(tipoSolicitacao)) {
      return NextResponse.json({ error: 'Tipo de solicitação LGPD inválido.' }, { status: 400 });
    }
    if (detalhes.length < 10) {
      return NextResponse.json(
        { error: 'Descreva sua solicitação com pelo menos 10 caracteres.' },
        { status: 400 }
      );
    }

    const protocolo = `LGPD-${Date.now().toString().slice(-8)}`;
    const ip = extractClientIp(req);

    if (isSupabaseServerConfigured) {
      const ctx = await getAuthenticatedUserAndProfile();
      const dbClient = isSupabaseAdminConfigured ? createAdminSupabaseClient() : ctx?.supabase;
      if (dbClient) {
        await dbClient.from('audit_worm_logs').insert({
          tipo_evento: 'solicitacao_lgpd_titular',
          protocolo,
          payload_json: {
            nome: nome.slice(0, 120),
            email: email.slice(0, 160),
            documento: documento.slice(0, 30),
            tipoSolicitacao,
            detalhes: detalhes.slice(0, 1500),
            ip,
          },
          merkle_root_hash: buildAuditHash(protocolo, 'solicitacao_lgpd_titular', {
            email,
            tipoSolicitacao,
          }),
          responsavel_id: ctx?.user?.id || null,
        });

        if (ctx?.user?.id) {
          await dbClient.from('notifications').insert({
            user_id: ctx.user.id,
            titulo: `Solicitação LGPD registrada • ${protocolo}`,
            mensagem: `Recebemos sua requisição (${tipoSolicitacao}). O retorno será enviado para ${email} no prazo legal.`,
            canal: 'in_app',
          });
        }
      }
    }

    return NextResponse.json(
      {
        protocolo,
        message:
          'Solicitação registrada com protocolo auditável. O Encarregado de Dados (DPO) responderá no prazo legal.',
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('Erro em POST /api/lgpd:', err);
    return NextResponse.json(
      { error: 'Erro interno ao registrar solicitação LGPD.' },
      { status: 500 }
    );
  }
}
