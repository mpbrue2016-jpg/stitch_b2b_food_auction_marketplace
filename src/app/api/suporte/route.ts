import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserAndProfile, isSupabaseServerConfigured } from '@/lib/supabase/server';
import { createAdminSupabaseClient, isSupabaseAdminConfigured } from '@/lib/supabase/admin';
import { buildAuditHash, extractClientIp } from '@/lib/security';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Dados do chamado inválidos.' }, { status: 400 });
    }

    const nome = String(body.nome || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const categoria = String(body.categoria || 'duvida_operacional').trim();
    const pedidoCodigo = String(body.pedidoCodigo || '').trim();
    const mensagem = String(body.mensagem || '').trim();

    if (nome.length < 3) {
      return NextResponse.json({ error: 'Informe seu nome ou razão social.' }, { status: 400 });
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'Informe um e-mail válido para retorno.' }, { status: 400 });
    }
    if (mensagem.length < 10) {
      return NextResponse.json(
        { error: 'Descreva o atendimento com pelo menos 10 caracteres.' },
        { status: 400 }
      );
    }

    const protocolo = `SUP-${Date.now().toString().slice(-8)}`;
    const ip = extractClientIp(req);

    if (isSupabaseServerConfigured) {
      const ctx = await getAuthenticatedUserAndProfile();
      const dbClient = isSupabaseAdminConfigured ? createAdminSupabaseClient() : ctx?.supabase;
      if (dbClient) {
        await dbClient.from('audit_worm_logs').insert({
          tipo_evento: 'suporte_chamado_aberto',
          protocolo,
          payload_json: {
            nome: nome.slice(0, 120),
            email: email.slice(0, 160),
            categoria: categoria.slice(0, 60),
            pedidoCodigo: pedidoCodigo.slice(0, 60) || null,
            mensagem: mensagem.slice(0, 2000),
            ip,
          },
          merkle_root_hash: buildAuditHash(protocolo, 'suporte_chamado_aberto', {
            email,
            categoria,
          }),
          responsavel_id: ctx?.user?.id || null,
        });

        if (ctx?.user?.id) {
          await dbClient.from('notifications').insert({
            user_id: ctx.user.id,
            titulo: `Chamado de suporte aberto • ${protocolo}`,
            mensagem: `Sua solicitação (${categoria}) foi registrada. Retornaremos pelo e-mail ${email}.`,
            canal: 'in_app',
          });
        }
      }
    }

    return NextResponse.json(
      {
        protocolo,
        message: 'Chamado de suporte registrado com sucesso.',
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('Erro em POST /api/suporte:', err);
    return NextResponse.json(
      { error: 'Erro interno ao registrar chamado de suporte.' },
      { status: 500 }
    );
  }
}
