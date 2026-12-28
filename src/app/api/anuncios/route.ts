import { NextRequest, NextResponse } from 'next/server';
import {
  createServerSupabaseClient,
  getAuthenticatedUserAndProfile,
  isSupabaseServerConfigured,
} from '@/lib/supabase/server';
import { createAdminSupabaseClient, isSupabaseAdminConfigured } from '@/lib/supabase/admin';
import { isAuthorizedAdminProfile } from '@/lib/auth-admin';
import { generatePixEmvPayload } from '@/lib/pix-emv';
import { DEMO_AD_PRICING_PLANS, DEMO_PAID_ANNOUNCEMENTS } from '@/lib/demo-data';
import type {
  AdAnnouncementStatus,
  AdAnnouncementTarget,
  AdAnnouncementType,
  AdPricingPlan,
  PaidAnnouncement,
} from '@/lib/types';

function getMarketplacePixReceiverKey(): string {
  return (
    process.env.MARKETPLACE_PIX_KEY?.trim() ||
    process.env.PIX_ESCROW_KEY?.trim() ||
    'marketplace@varejistaonline.com.br'
  );
}

function getWriteClient(fallbackSupabase: ReturnType<typeof createServerSupabaseClient>) {
  return isSupabaseAdminConfigured ? createAdminSupabaseClient() : fallbackSupabase;
}

function mapDbPlan(row: Record<string, unknown>): AdPricingPlan {
  return {
    id: String(row.id),
    slug: String(row.slug || ''),
    nome: String(row.nome || ''),
    tipoAlvo: (row.tipo_alvo as AdAnnouncementTarget) || 'ambos',
    duracaoDias: Number(row.duracao_dias ?? 30),
    preco: Number(row.preco ?? 0),
    descricao: String(row.descricao || ''),
    destaque: Boolean(row.destaque ?? false),
    ordem: Number(row.ordem ?? 1),
    ativo: Boolean(row.ativo ?? true),
    criadoEm: row.created_at ? String(row.created_at) : undefined,
    atualizadoEm: row.updated_at ? String(row.updated_at) : undefined,
  };
}

function mapDbAnnouncement(row: Record<string, unknown>): PaidAnnouncement {
  const plan = (row.ad_pricing_plans || null) as Record<string, unknown> | null;
  const profile = (row.profiles || null) as Record<string, unknown> | null;

  return {
    id: String(row.id),
    codigoAnuncio: String(row.codigo_anuncio || ''),
    userId: row.user_id ? String(row.user_id) : undefined,
    planId: row.plan_id ? String(row.plan_id) : '',
    planNome: plan?.nome ? String(plan.nome) : undefined,
    anuncianteNome:
      (profile?.nome_fantasia ? String(profile.nome_fantasia) : '') ||
      (profile?.razao_social ? String(profile.razao_social) : '') ||
      undefined,
    tipo: (row.tipo as AdAnnouncementType) || 'produto',
    titulo: String(row.titulo || ''),
    descricao: String(row.descricao || ''),
    categoria: String(row.categoria || ''),
    valorReferencia:
      row.valor_referencia !== null && row.valor_referencia !== undefined
        ? Number(row.valor_referencia)
        : null,
    valorPlanoPago: Number(row.valor_plano_pago ?? 0),
    duracaoDias: Number(row.duracao_dias ?? 30),
    cidade: String(row.cidade || ''),
    uf: String(row.uf || 'SP').toUpperCase(),
    contatoComercial: String(row.contato_comercial || ''),
    linkDestino: row.link_destino ? String(row.link_destino) : null,
    imagemUrl: row.imagem_url ? String(row.imagem_url) : null,
    status: (row.status as AdAnnouncementStatus) || 'aguardando_pagamento',
    pixTxid: row.pix_txid ? String(row.pix_txid) : null,
    pixCopiaCola: row.pix_copia_cola ? String(row.pix_copia_cola) : null,
    pagoEm: row.pago_em ? String(row.pago_em) : null,
    expiraEm: row.expira_em ? String(row.expira_em) : null,
    isDemo: Boolean(row.is_demo ?? false),
    criadoEm: String(row.created_at || new Date().toISOString()),
    atualizadoEm: row.updated_at ? String(row.updated_at) : undefined,
  };
}

function isValidAdImageUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/images/') && !trimmed.includes('..')) {
    return /^\/images\/[a-zA-Z0-9/_.-]+$/.test(trimmed);
  }
  if (trimmed.startsWith('https://')) return true;
  if (/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(trimmed)) {
    return trimmed.length <= 750_000;
  }
  return false;
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const envParam = (searchParams.get('env') || 'modelo').toLowerCase();
  const scope = (searchParams.get('scope') || 'public').toLowerCase();
  const tipoFilter = searchParams.get('tipo')?.trim().toLowerCase() || '';
  const marketplacePixKey = getMarketplacePixReceiverKey();

  const filterDemoAnnouncements = (items: PaidAnnouncement[]) => {
    return items.filter((item) => {
      if (tipoFilter && (tipoFilter === 'produto' || tipoFilter === 'servico')) {
        if (item.tipo !== tipoFilter) return false;
      }
      if (scope === 'public') {
        return item.status === 'ativo';
      }
      return true;
    });
  };

  if (!isSupabaseServerConfigured) {
    if (envParam === 'original') {
      return NextResponse.json({
        plans: [],
        announcements: [],
        marketplacePixKey,
        env: 'original',
      });
    }
    return NextResponse.json({
      plans: DEMO_AD_PRICING_PLANS,
      announcements: filterDemoAnnouncements(DEMO_PAID_ANNOUNCEMENTS),
      marketplacePixKey,
      env: 'modelo',
    });
  }

  try {
    const authCtx = await getAuthenticatedUserAndProfile();
    const supabase = authCtx?.supabase || createServerSupabaseClient();
    const isAdmin = isAuthorizedAdminProfile(authCtx?.profile);

    if (scope === 'admin' && !isAdmin) {
      return NextResponse.json(
        { error: 'Acesso restrito ao Administrador Master.' },
        { status: 403 }
      );
    }

    if (scope === 'mine' && !authCtx?.user) {
      return NextResponse.json(
        { error: 'Faça login para visualizar seus anúncios.' },
        { status: 401 }
      );
    }

    const readClient = isAdmin ? getWriteClient(supabase) : supabase;

    let plansQuery = readClient
      .from('ad_pricing_plans')
      .select('*')
      .order('ordem', { ascending: true })
      .order('preco', { ascending: true });

    if (scope !== 'admin') {
      plansQuery = plansQuery.eq('ativo', true);
    }

    const { data: planRows, error: plansErr } = await plansQuery;
    const dbPlans = !plansErr && Array.isArray(planRows)
      ? (planRows as Record<string, unknown>[]).map(mapDbPlan)
      : [];

    const plans = dbPlans.length > 0 ? dbPlans : envParam === 'original' ? [] : DEMO_AD_PRICING_PLANS;

    if (envParam === 'modelo') {
      return NextResponse.json({
        plans,
        announcements: filterDemoAnnouncements(DEMO_PAID_ANNOUNCEMENTS),
        marketplacePixKey,
        env: 'modelo',
      });
    }

    let annQuery = readClient
      .from('paid_announcements')
      .select('*, ad_pricing_plans(nome), profiles(nome_fantasia, razao_social)')
      .order('created_at', { ascending: false });

    if (envParam === 'original') {
      annQuery = annQuery.eq('is_demo', false);
    }

    if (scope === 'public') {
      annQuery = annQuery.eq('status', 'ativo');
    } else if (scope === 'mine' && authCtx?.user) {
      annQuery = annQuery.eq('user_id', authCtx.user.id);
    }

    if (tipoFilter === 'produto' || tipoFilter === 'servico') {
      annQuery = annQuery.eq('tipo', tipoFilter);
    }

    const { data: annRows, error: annErr } = await annQuery;
    const dbAnnouncements = !annErr && Array.isArray(annRows)
      ? (annRows as Record<string, unknown>[]).map(mapDbAnnouncement)
      : [];

    const finalAnnouncements =
      envParam === 'all' && isAdmin
        ? [...dbAnnouncements, ...DEMO_PAID_ANNOUNCEMENTS.filter((d) => !dbAnnouncements.some((x) => x.codigoAnuncio === d.codigoAnuncio))]
        : dbAnnouncements;

    return NextResponse.json({
      plans,
      announcements: finalAnnouncements,
      marketplacePixKey,
      env: envParam === 'all' ? 'all' : 'original',
    });
  } catch (err) {
    console.error('Erro GET /api/anuncios:', err);
    return NextResponse.json(
      { error: 'Falha ao consultar tabela de preços e anúncios.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  if (!isSupabaseServerConfigured) {
    return NextResponse.json(
      { error: 'Supabase não configurado para contratação de anúncios.' },
      { status: 503 }
    );
  }

  try {
    const authCtx = await getAuthenticatedUserAndProfile();
    if (!authCtx?.user || !authCtx.profile) {
      return NextResponse.json(
        { error: 'Autenticação necessária para publicar anúncio pago no Marketplace.' },
        { status: 401 }
      );
    }

    if (authCtx.profile.statusAprovacao === 'suspenso' || authCtx.profile.statusAprovacao === 'rejeitado') {
      return NextResponse.json(
        { error: 'Sua conta está suspensa ou bloqueada para publicação de anúncios.' },
        { status: 403 }
      );
    }

    const body = (await req.json()) as Record<string, unknown>;
    const motivos: string[] = [];

    const planId = String(body.planId || '').trim();
    const tipo = String(body.tipo || 'produto').trim().toLowerCase();
    const titulo = String(body.titulo || '').trim();
    const descricao = String(body.descricao || '').trim();
    const categoria = String(body.categoria || '').trim();
    const cidade = String(body.cidade || authCtx.profile.endereco?.cidade || '').trim();
    const uf = String(body.uf || authCtx.profile.endereco?.uf || 'SP')
      .trim()
      .toUpperCase()
      .slice(0, 2);
    const contatoComercial = String(
      body.contatoComercial || authCtx.profile.telefone || authCtx.profile.email || ''
    ).trim();
    const linkDestino = String(body.linkDestino || '').trim();
    const rawValorRef = body.valorReferencia;
    const valorReferencia =
      rawValorRef !== undefined && rawValorRef !== null && String(rawValorRef).trim() !== ''
        ? Number(rawValorRef)
        : null;

    if (!planId) motivos.push('Selecione um plano da Tabela de Preços de Anúncios.');
    if (tipo !== 'produto' && tipo !== 'servico') {
      motivos.push('Tipo de anúncio inválido: escolha "produto" ou "servico".');
    }
    if (titulo.length < 5) {
      motivos.push('O título do anúncio deve ter pelo menos 5 caracteres.');
    }
    if (descricao.length < 15) {
      motivos.push('Descreva o produto ou serviço com pelo menos 15 caracteres.');
    }
    if (!categoria) {
      motivos.push('Informe a categoria do anúncio (ex.: Cerealista, Frete Refrigerado, Embalagens).');
    }
    if (!cidade) {
      motivos.push('Informe a cidade de atendimento ou origem do produto.');
    }
    if (!contatoComercial) {
      motivos.push('Informe um telefone/WhatsApp ou e-mail comercial para contato direto.');
    }
    if (valorReferencia !== null && (!Number.isFinite(valorReferencia) || valorReferencia < 0)) {
      motivos.push('Valor de referência inválido.');
    }
    if (body.imagemUrl && !isValidAdImageUrl(body.imagemUrl)) {
      motivos.push('URL ou arquivo da imagem do anúncio inválido.');
    }

    if (motivos.length > 0) {
      return NextResponse.json(
        { error: motivos[0], motivos },
        { status: 400 }
      );
    }

    const dbClient = getWriteClient(authCtx.supabase);
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(planId);
    const { data: planRow, error: planErr } = await dbClient
      .from('ad_pricing_plans')
      .select('*')
      .eq(isUuid ? 'id' : 'slug', planId)
      .maybeSingle();

    if (planErr || !planRow || !planRow.ativo) {
      return NextResponse.json(
        { error: 'Plano de anúncio não encontrado ou desativado na Tabela de Preços.' },
        { status: 400 }
      );
    }

    const plan = mapDbPlan(planRow as Record<string, unknown>);
    if (plan.tipoAlvo !== 'ambos' && plan.tipoAlvo !== tipo) {
      return NextResponse.json(
        {
          error: `O plano "${plan.nome}" é exclusivo para anúncios de ${plan.tipoAlvo}. Selecione um plano compatível.`,
        },
        { status: 400 }
      );
    }

    const suffix = Math.floor(1000 + Math.random() * 9000);
    const codigoAnuncio = `ANU-${new Date().getFullYear()}-${suffix}`;
    const txid = codigoAnuncio.replace(/[^A-Za-z0-9]/g, '').slice(0, 25);
    const pixReceiverKey = getMarketplacePixReceiverKey();

    const pixCopiaCola = generatePixEmvPayload({
      amount: Math.max(0.01, plan.preco),
      txid,
      pixKey: pixReceiverKey,
      description: `ANUNCIO ${codigoAnuncio}`,
      merchantName: 'VAREJISTA ONLINE MKT',
      merchantCity: 'SAO PAULO',
    });

    const { data: inserted, error: insertErr } = await dbClient
      .from('paid_announcements')
      .insert({
        codigo_anuncio: codigoAnuncio,
        user_id: authCtx.user.id,
        plan_id: plan.id,
        tipo,
        titulo,
        descricao,
        categoria,
        valor_referencia: valorReferencia,
        valor_plano_pago: plan.preco,
        duracao_dias: plan.duracaoDias,
        cidade,
        uf,
        contato_comercial: contatoComercial,
        link_destino: linkDestino || null,
        imagem_url: body.imagemUrl ? String(body.imagemUrl).trim() : null,
        status: 'aguardando_pagamento',
        pix_txid: txid,
        pix_copia_cola: pixCopiaCola,
        is_demo: false,
      })
      .select('*, ad_pricing_plans(nome), profiles(nome_fantasia, razao_social)')
      .single();

    if (insertErr || !inserted) {
      console.error('Erro ao criar anúncio pago:', insertErr);
      return NextResponse.json(
        { error: 'Não foi possível registrar o anúncio para pagamento PIX.' },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        message: `Anúncio ${codigoAnuncio} criado! Efetue o pagamento PIX direto para o Marketplace (R$ ${plan.preco.toFixed(2)}) para liberação na vitrine.`,
        announcement: mapDbAnnouncement(inserted as Record<string, unknown>),
        pixCopiaCola,
        txid,
        valorPlano: plan.preco,
        pixReceiverKey,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('Erro POST /api/anuncios:', err);
    return NextResponse.json(
      { error: 'Erro interno ao processar anúncio pago.' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  if (!isSupabaseServerConfigured) {
    return NextResponse.json({ error: 'Supabase não configurado.' }, { status: 503 });
  }

  try {
    const authCtx = await getAuthenticatedUserAndProfile();
    if (!authCtx?.user || !authCtx.profile) {
      return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
    }

    const isAdmin = isAuthorizedAdminProfile(authCtx.profile);
    const dbClient = getWriteClient(authCtx.supabase);
    const body = (await req.json()) as Record<string, unknown>;
    const entity = String(body.entity || 'announcement').toLowerCase();

    if (entity === 'plan') {
      if (!isAdmin) {
        return NextResponse.json(
          { error: 'Somente o Administrador Master pode editar a Tabela de Preços de Anúncios.' },
          { status: 403 }
        );
      }

      const action = String(body.action || 'update').toLowerCase();
      if (action === 'create') {
        const nome = String(body.nome || '').trim();
        const slugRaw = String(body.slug || nome)
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 50);
        const tipoAlvo = String(body.tipoAlvo || 'ambos').toLowerCase();
        const duracaoDias = Number(body.duracaoDias ?? 30);
        const preco = Number(body.preco ?? 0);

        if (!nome || !slugRaw || !['produto', 'servico', 'ambos'].includes(tipoAlvo)) {
          return NextResponse.json({ error: 'Dados inválidos para criar plano de anúncio.' }, { status: 400 });
        }
        if (!Number.isFinite(duracaoDias) || duracaoDias < 1 || !Number.isFinite(preco) || preco < 0) {
          return NextResponse.json({ error: 'Preço e duração em dias devem ser válidos.' }, { status: 400 });
        }

        const { data: created, error } = await dbClient
          .from('ad_pricing_plans')
          .insert({
            slug: `${slugRaw}_${Date.now().toString().slice(-4)}`,
            nome,
            tipo_alvo: tipoAlvo,
            duracao_dias: Math.round(duracaoDias),
            preco: Number(preco.toFixed(2)),
            descricao: String(body.descricao || '').trim(),
            destaque: Boolean(body.destaque ?? false),
            ordem: Number(body.ordem ?? 10),
            ativo: body.ativo !== false,
          })
          .select('*')
          .single();

        if (error || !created) {
          return NextResponse.json({ error: error?.message || 'Falha ao criar plano.' }, { status: 500 });
        }

        return NextResponse.json({
          message: 'Novo plano adicionado à Tabela de Preços de Anúncios.',
          plan: mapDbPlan(created as Record<string, unknown>),
        });
      }

      const id = String(body.id || '').trim();
      if (!id) {
        return NextResponse.json({ error: 'Informe o ID do plano a atualizar.' }, { status: 400 });
      }

      const updates: Record<string, unknown> = {};
      if (typeof body.nome === 'string' && body.nome.trim()) updates.nome = body.nome.trim();
      if (typeof body.tipoAlvo === 'string' && ['produto', 'servico', 'ambos'].includes(body.tipoAlvo)) {
        updates.tipo_alvo = body.tipoAlvo;
      }
      if (body.duracaoDias !== undefined && Number(body.duracaoDias) >= 1) {
        updates.duracao_dias = Math.round(Number(body.duracaoDias));
      }
      if (body.preco !== undefined && Number(body.preco) >= 0) {
        updates.preco = Number(Number(body.preco).toFixed(2));
      }
      if (typeof body.descricao === 'string') updates.descricao = body.descricao.trim();
      if (typeof body.destaque === 'boolean') updates.destaque = body.destaque;
      if (body.ordem !== undefined && Number.isFinite(Number(body.ordem))) updates.ordem = Number(body.ordem);
      if (typeof body.ativo === 'boolean') updates.ativo = body.ativo;

      const { data: updated, error } = await dbClient
        .from('ad_pricing_plans')
        .update(updates)
        .eq('id', id)
        .select('*')
        .single();

      if (error || !updated) {
        return NextResponse.json({ error: error?.message || 'Falha ao atualizar plano.' }, { status: 500 });
      }

      return NextResponse.json({
        message: 'Plano da Tabela de Preços atualizado com sucesso.',
        plan: mapDbPlan(updated as Record<string, unknown>),
      });
    }

    // Mutação em paid_announcements
    const id = String(body.id || '').trim();
    const action = String(body.action || '').trim().toLowerCase();
    if (!id || !action) {
      return NextResponse.json({ error: 'Informe o ID do anúncio e a ação desejada.' }, { status: 400 });
    }

    const { data: currentRow, error: fetchErr } = await dbClient
      .from('paid_announcements')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (fetchErr || !currentRow) {
      return NextResponse.json({ error: 'Anúncio pago não encontrado.' }, { status: 404 });
    }

    const isOwner = String(currentRow.user_id || '') === authCtx.user.id;
    if (!isAdmin && !isOwner) {
      return NextResponse.json({ error: 'Sem permissão para alterar este anúncio.' }, { status: 403 });
    }

    const updates: Record<string, unknown> = {};
    let message = 'Anúncio atualizado com sucesso.';

    if (action === 'informar_pagamento') {
      if (currentRow.status !== 'aguardando_pagamento') {
        return NextResponse.json({ error: 'Este anúncio não está aguardando pagamento.' }, { status: 400 });
      }
      updates.status = 'pago_em_analise';
      updates.pago_em = new Date().toISOString();
      message = 'Pagamento informado! O Administrador Master irá confirmar o PIX e ativar seu anúncio na vitrine.';
    } else if (action === 'pausar') {
      updates.status = 'pausado';
      message = 'Anúncio pausado.';
    } else if (
      action === 'confirmar_pagamento_e_ativar' ||
      action === 'ativar' ||
      action === 'reativar'
    ) {
      if (!isAdmin) {
        return NextResponse.json(
          { error: 'Somente o Administrador Master pode aprovar o PIX e publicar o anúncio na vitrine.' },
          { status: 403 }
        );
      }
      const dias = Math.max(1, Number(currentRow.duracao_dias || 30));
      const now = new Date();
      const expiraEm = new Date(now.getTime() + dias * 86400 * 1000).toISOString();
      updates.status = 'ativo';
      updates.pago_em = currentRow.pago_em || now.toISOString();
      updates.expira_em = expiraEm;
      message = 'Pagamento confirmado ao Marketplace e anúncio ativado na vitrine!';
    } else if (action === 'rejeitar') {
      if (!isAdmin) {
        return NextResponse.json({ error: 'Ação exclusiva do Administrador Master.' }, { status: 403 });
      }
      updates.status = 'rejeitado';
      message = 'Anúncio rejeitado pelo Administrador Master.';
    } else if (action === 'editar') {
      if (!isAdmin && currentRow.status !== 'aguardando_pagamento') {
        return NextResponse.json(
          { error: 'Somente o Administrador Master pode editar anúncios já pagos/ativos.' },
          { status: 403 }
        );
      }
      if (typeof body.titulo === 'string' && body.titulo.trim()) updates.titulo = body.titulo.trim();
      if (typeof body.descricao === 'string') updates.descricao = body.descricao.trim();
      if (typeof body.categoria === 'string' && body.categoria.trim()) updates.categoria = body.categoria.trim();
      if (typeof body.contatoComercial === 'string' && body.contatoComercial.trim()) {
        updates.contato_comercial = body.contatoComercial.trim();
      }
      if (body.valorReferencia !== undefined) {
        updates.valor_referencia = body.valorReferencia === null ? null : Number(body.valorReferencia);
      }
      message = 'Dados do anúncio atualizados.';
    } else {
      return NextResponse.json({ error: `Ação desconhecida: ${action}` }, { status: 400 });
    }

    const { data: updatedAnn, error: upErr } = await dbClient
      .from('paid_announcements')
      .update(updates)
      .eq('id', id)
      .select('*, ad_pricing_plans(nome), profiles(nome_fantasia, razao_social)')
      .single();

    if (upErr || !updatedAnn) {
      return NextResponse.json({ error: upErr?.message || 'Falha ao atualizar anúncio.' }, { status: 500 });
    }

    return NextResponse.json({
      message,
      announcement: mapDbAnnouncement(updatedAnn as Record<string, unknown>),
    });
  } catch (err) {
    console.error('Erro PATCH /api/anuncios:', err);
    return NextResponse.json({ error: 'Erro interno ao atualizar anúncio.' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  if (!isSupabaseServerConfigured) {
    return NextResponse.json({ error: 'Supabase não configurado.' }, { status: 503 });
  }

  try {
    const authCtx = await getAuthenticatedUserAndProfile();
    if (!authCtx?.user || !authCtx.profile) {
      return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
    }

    const isAdmin = isAuthorizedAdminProfile(authCtx.profile);
    const dbClient = getWriteClient(authCtx.supabase);
    const { searchParams } = new URL(req.url);
    const entity = (searchParams.get('entity') || 'announcement').toLowerCase();
    const id = searchParams.get('id')?.trim() || '';

    if (!id) {
      return NextResponse.json({ error: 'ID obrigatório para exclusão.' }, { status: 400 });
    }

    if (entity === 'plan') {
      if (!isAdmin) {
        return NextResponse.json({ error: 'Exclusivo do Administrador Master.' }, { status: 403 });
      }
      const { error } = await dbClient.from('ad_pricing_plans').delete().eq('id', id);
      if (error) {
        return NextResponse.json(
          { error: 'Não foi possível excluir o plano (desative-o se já possuir histórico de anúncios).' },
          { status: 400 }
        );
      }
      return NextResponse.json({ message: 'Plano removido da Tabela de Preços.' });
    }

    const { data: row } = await dbClient
      .from('paid_announcements')
      .select('id, user_id, status')
      .eq('id', id)
      .maybeSingle();

    if (!row) {
      return NextResponse.json({ error: 'Anúncio não encontrado.' }, { status: 404 });
    }

    const isOwner = String(row.user_id || '') === authCtx.user.id;
    if (!isAdmin && (!isOwner || row.status !== 'aguardando_pagamento')) {
      return NextResponse.json(
        { error: 'Apenas o Administrador Master pode excluir anúncios já pagos ou de terceiros.' },
        { status: 403 }
      );
    }

    const { error: delErr } = await dbClient.from('paid_announcements').delete().eq('id', id);
    if (delErr) {
      return NextResponse.json({ error: delErr.message }, { status: 500 });
    }

    return NextResponse.json({ message: 'Anúncio excluído com sucesso.' });
  } catch (err) {
    console.error('Erro DELETE /api/anuncios:', err);
    return NextResponse.json({ error: 'Erro interno ao excluir registro.' }, { status: 500 });
  }
}
