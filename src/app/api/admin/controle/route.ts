import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  getAuthenticatedUserAndProfile,
  mapDbProfileToUserProfile,
} from '@/lib/supabase/server';
import { resolveSupabasePublicEnv } from '@/lib/supabase/config';
import { createAdminSupabaseClient, isSupabaseAdminConfigured } from '@/lib/supabase/admin';
import {
  isAuthorizedAdminProfile,
  isSoleAdminCpf,
  isSoleAdminEmail,
} from '@/lib/auth-admin';
import {
  buildAuditHash,
  isValidCnpjDigits,
  isValidCpfDigits,
} from '@/lib/security';
import { formatCnpj, formatCpf } from '@/lib/format';

export const dynamic = 'force-dynamic';

type ControlEntity = 'profile' | 'auction' | 'order' | 'proposal' | 'bid' | 'category';

const ALLOWED_PROFILE_STATUS = new Set([
  'aprovado',
  'em_analise',
  'pendente',
  'suspenso',
  'rejeitado',
]);

const ALLOWED_AUCTION_STATUS = new Set([
  'ativo',
  'reta_final',
  'encerrado',
  'homologado',
  'cancelado',
]);

const ALLOWED_PAYMENT_STATUS = new Set([
  'aguardando_pagamento',
  'em_custodia_escrow',
  'repasse_liquidado_d0',
  'estornado',
  'em_disputa',
]);

const ALLOWED_LOGISTICS_STATUS = new Set([
  'agendamento_doca',
  'em_transito_fob',
  'conferido_doca',
  'entregue',
  'divergencia',
]);

const ALLOWED_PROPOSAL_STATUS = new Set([
  'pendente',
  'aceita',
  'recusada',
  'contraproposta',
]);

async function requireAuthorizedMasterAdmin() {
  if (!resolveSupabasePublicEnv().configured) {
    return {
      errorResponse: NextResponse.json(
        { error: 'Supabase não configurado no ambiente.' },
        { status: 503 }
      ),
    };
  }

  const ctx = await getAuthenticatedUserAndProfile();
  if (!ctx?.user || !ctx.profile) {
    return {
      errorResponse: NextResponse.json(
        { error: 'Autenticação obrigatória.' },
        { status: 401 }
      ),
    };
  }

  if (!isAuthorizedAdminProfile(ctx.profile)) {
    return {
      errorResponse: NextResponse.json(
        { error: 'Acesso exclusivo do Administrador Master autorizado.' },
        { status: 403 }
      ),
    };
  }

  const dbClient = isSupabaseAdminConfigured ? createAdminSupabaseClient() : ctx.supabase;
  return { adminUserId: ctx.user.id, dbClient };
}

async function logAdminControlAudit(
  dbClient: SupabaseClient,
  adminUserId: string,
  eventType: string,
  entity: string,
  targetId: string,
  details: Record<string, unknown>
) {
  try {
    const protocolo = `ADM-${entity.toUpperCase().slice(0, 4)}-${targetId.slice(0, 8).toUpperCase()}`;
    await dbClient.from('audit_worm_logs').insert({
      tipo_evento: eventType,
      protocolo,
      payload_json: {
        entity,
        targetId,
        ...details,
        adminId: adminUserId,
        timestamp: new Date().toISOString(),
      },
      merkle_root_hash: buildAuditHash(targetId, eventType, details),
      responsavel_id: adminUserId,
    });
  } catch {
    // Auditoria secundária não deve impedir mutação administrativa já confirmada
  }
}

export async function GET() {
  try {
    const guard = await requireAuthorizedMasterAdmin();
    if (guard.errorResponse) return guard.errorResponse;
    const { dbClient } = guard;

    const [
      profilesRes,
      auctionsRes,
      ordersRes,
      proposalsRes,
      bidsRes,
      categoriesRes,
    ] = await Promise.all([
      dbClient.from('profiles').select('*').order('created_at', { ascending: false }).limit(200),
      dbClient
        .from('auctions')
        .select('*, products(id, titulo, marca, gtin_ean, total_caixas, paletes_pbr, fornecedor_id, data_validade, categories(id, nome, slug))')
        .order('created_at', { ascending: false })
        .limit(200),
      dbClient.from('orders').select('*').order('created_at', { ascending: false }).limit(200),
      dbClient
        .from('negotiation_proposals')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200),
      dbClient.from('bids').select('*').order('created_at', { ascending: false }).limit(200),
      dbClient.from('categories').select('*').order('nome', { ascending: true }),
    ]);

    const warnings: string[] = [];
    if (profilesRes.error) warnings.push(`profiles: ${profilesRes.error.message}`);
    if (auctionsRes.error) warnings.push(`auctions: ${auctionsRes.error.message}`);
    if (ordersRes.error) warnings.push(`orders: ${ordersRes.error.message}`);
    if (proposalsRes.error) warnings.push(`negotiation_proposals: ${proposalsRes.error.message}`);
    if (bidsRes.error) warnings.push(`bids: ${bidsRes.error.message}`);
    if (categoriesRes.error) warnings.push(`categories: ${categoriesRes.error.message}`);

    const profileRows = profilesRes.data;
    const auctionRows = auctionsRes.data;
    const orderRows = ordersRes.data;
    const proposalRows = proposalsRes.data;
    const bidRows = bidsRes.data;
    const categoryRows = categoriesRes.data;

    const profiles = (profileRows || []).map((row) =>
      mapDbProfileToUserProfile(row as Record<string, unknown>)
    );

    const auctions = (auctionRows || []).map((row) => {
      const r = row as Record<string, unknown>;
      const prod = (r.products || {}) as Record<string, unknown>;
      const cat = (prod.categories || {}) as Record<string, unknown>;
      return {
        id: String(r.id),
        codigoLote: String(r.codigo_lote || ''),
        produtoId: String(r.produto_id || prod.id || ''),
        titulo: String(prod.titulo || 'Lote sem título'),
        marca: String(prod.marca || ''),
        gtinEan: String(prod.gtin_ean || ''),
        totalCaixas: Number(prod.total_caixas || 0),
        paletes: Number(prod.paletes_pbr || 0),
        fornecedorId: String(prod.fornecedor_id || ''),
        categoriaNome: String(cat.nome || 'Geral'),
        tipoVenda: String(r.tipo_venda || 'leilao'),
        status: String(r.status || 'ativo'),
        precoInicial: Number(r.preco_inicial || 0),
        lanceAtual: Number(r.lance_atual || 0),
        precoUnitarioAtual: Number(r.preco_unitario_atual || 0),
        dataValidade: String(prod.data_validade || ''),
        isDemo: Boolean(r.is_demo ?? false),
        createdAt: String(r.created_at || ''),
      };
    });

    const orders = (orderRows || []).map((row) => {
      const r = row as Record<string, unknown>;
      return {
        id: String(r.id),
        codigoPedido: String(r.codigo_pedido || ''),
        auctionId: r.auction_id ? String(r.auction_id) : null,
        compradorId: String(r.comprador_id || ''),
        fornecedorId: String(r.fornecedor_id || ''),
        valorTotalArremate: Number(r.valor_total_arremate || 0),
        valorComissaoPlataforma: Number(r.valor_comissao_plataforma || 0),
        valorRepasseLiquido: Number(r.valor_repasse_liquido || 0),
        statusPagamento: String(r.status_pagamento || 'aguardando_pagamento'),
        statusLogistica: String(r.status_logistica || 'agendamento_doca'),
        tipoFrete: String(r.tipo_frete || 'FOB'),
        emDisputa: Boolean(r.em_disputa ?? false),
        isDemo: Boolean(r.is_demo ?? false),
        createdAt: String(r.created_at || ''),
      };
    });

    const proposals = (proposalRows || []).map((row) => {
      const r = row as Record<string, unknown>;
      return {
        id: String(r.id),
        auctionId: String(r.auction_id || ''),
        compradorId: String(r.comprador_id || ''),
        fornecedorId: String(r.fornecedor_id || ''),
        quantidadeCaixas: Number(r.quantidade_caixas || 0),
        precoUnitarioOfertado: Number(r.preco_unitario_ofertado || 0),
        valorTotalProposta: Number(r.valor_total_proposta || 0),
        contrapropostaPrecoUnitario: r.contraproposta_preco_unitario
          ? Number(r.contraproposta_preco_unitario)
          : null,
        status: String(r.status || 'pendente'),
        isDemo: Boolean(r.is_demo ?? false),
        createdAt: String(r.created_at || ''),
      };
    });

    const bids = (bidRows || []).map((row) => {
      const r = row as Record<string, unknown>;
      return {
        id: String(r.id),
        auctionId: String(r.auction_id || ''),
        compradorId: String(r.comprador_id || ''),
        valorLance: Number(r.valor_lance || 0),
        status: String(r.status || 'ativo'),
        isDemo: Boolean(r.is_demo ?? false),
        createdAt: String(r.created_at || ''),
      };
    });

    const categories = (categoryRows || []).map((row) => {
      const r = row as Record<string, unknown>;
      return {
        id: String(r.id),
        nome: String(r.nome || ''),
        slug: String(r.slug || ''),
        ativo: Boolean(r.ativo ?? true),
      };
    });

    return NextResponse.json({
      adminKeyConfigured: isSupabaseAdminConfigured,
      warnings,
      profiles,
      auctions,
      orders,
      proposals,
      bids,
      categories,
    });
  } catch (err) {
    console.error('Erro em GET /api/admin/controle:', err);
    return NextResponse.json(
      { error: 'Erro interno ao consultar registros do banco de dados.' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const guard = await requireAuthorizedMasterAdmin();
    if (guard.errorResponse) return guard.errorResponse;
    const { adminUserId, dbClient } = guard;

    const body = await req.json().catch(() => null);
    const entity = body?.entity as ControlEntity | undefined;
    const id = typeof body?.id === 'string' ? body.id.trim() : '';
    const action = typeof body?.action === 'string' ? body.action.trim() : 'editar';
    const payload = (body?.payload && typeof body.payload === 'object' ? body.payload : {}) as Record<
      string,
      unknown
    >;

    if (!entity || !id) {
      return NextResponse.json(
        { error: 'Informe entity e id para alterar o registro.' },
        { status: 400 }
      );
    }

    if (entity === 'profile') {
      const { data: existing, error: fetchErr } = await dbClient
        .from('profiles')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (fetchErr || !existing) {
        return NextResponse.json({ error: 'Usuário não localizado no banco.' }, { status: 404 });
      }

      if (isSoleAdminEmail(String(existing.email || '')) || id === adminUserId) {
        return NextResponse.json(
          { error: 'A conta titular do Administrador Master não pode ser suspensa ou rebaixada.' },
          { status: 403 }
        );
      }

      const updateFields: Record<string, unknown> = {};

      if (action === 'suspender') {
        updateFields.status_aprovacao = 'suspenso';
      } else if (action === 'reativar') {
        updateFields.status_aprovacao = 'aprovado';
      } else {
        if (typeof payload.razaoSocial === 'string' && payload.razaoSocial.trim().length >= 2) {
          updateFields.razao_social = payload.razaoSocial.trim().slice(0, 255);
        }
        if (typeof payload.nomeFantasia === 'string' && payload.nomeFantasia.trim().length >= 2) {
          updateFields.nome_fantasia = payload.nomeFantasia.trim().slice(0, 255);
        }
        if (typeof payload.telefone === 'string') {
          updateFields.telefone = payload.telefone.trim().slice(0, 30) || null;
        }
        if (typeof payload.cidade === 'string' && payload.cidade.trim()) {
          updateFields.cidade = payload.cidade.trim().slice(0, 100);
        }
        if (typeof payload.uf === 'string' && payload.uf.trim().length === 2) {
          updateFields.uf = payload.uf.trim().toUpperCase();
        }
        if (payload.role === 'comprador' || payload.role === 'fornecedor') {
          updateFields.role = payload.role;
        } else if (payload.role === 'admin') {
          return NextResponse.json(
            { error: 'Não é permitido promover outra conta para Administrador Master.' },
            { status: 403 }
          );
        }
        if (payload.tipoPessoa === 'PF' || payload.tipoPessoa === 'PJ') {
          updateFields.tipo_pessoa = payload.tipoPessoa;
        }
        if (
          typeof payload.perfilComercial === 'string' &&
          ['comprador', 'fornecedor', 'anunciante', 'empresa', 'pessoa_fisica'].includes(
            payload.perfilComercial
          )
        ) {
          updateFields.perfil_comercial = payload.perfilComercial;
        }
        if (typeof payload.cpf === 'string') {
          const rawCpf = payload.cpf.trim();
          if (!rawCpf) {
            updateFields.cpf = null;
          } else {
            if (!isValidCpfDigits(rawCpf)) {
              return NextResponse.json({ error: 'CPF inválido.' }, { status: 400 });
            }
            if (isSoleAdminCpf(rawCpf)) {
              return NextResponse.json(
                { error: 'CPF reservado exclusivamente ao Administrador Master.' },
                { status: 403 }
              );
            }
            updateFields.cpf = formatCpf(rawCpf);
          }
        }
        if (typeof payload.cnpj === 'string') {
          const rawCnpj = payload.cnpj.trim();
          if (!rawCnpj) {
            updateFields.cnpj = null;
          } else {
            if (!isValidCnpjDigits(rawCnpj)) {
              return NextResponse.json({ error: 'CNPJ inválido.' }, { status: 400 });
            }
            updateFields.cnpj = formatCnpj(rawCnpj);
          }
        }
        if (payload.limiteCreditoEscrow !== undefined) {
          const lim = Number(payload.limiteCreditoEscrow);
          if (!Number.isFinite(lim) || lim < 0 || lim > 50_000_000) {
            return NextResponse.json(
              { error: 'Limite de crédito Escrow inválido.' },
              { status: 400 }
            );
          }
          updateFields.limite_credito_escrow = Number(lim.toFixed(2));
        }
        if (
          typeof payload.statusAprovacao === 'string' &&
          ALLOWED_PROFILE_STATUS.has(payload.statusAprovacao)
        ) {
          updateFields.status_aprovacao = payload.statusAprovacao;
        }
      }

      if (Object.keys(updateFields).length === 0) {
        return NextResponse.json(
          { error: 'Nenhum campo válido informado para atualização.' },
          { status: 400 }
        );
      }

      let { data: updated, error: upErr } = await dbClient
        .from('profiles')
        .update(updateFields)
        .eq('id', id)
        .select('*')
        .single();

      // Compatibilidade se migrations 20261119/20261120 ainda estiverem pendentes
      if (upErr && (upErr.code === '42703' || upErr.code === '23502')) {
        const retryFields = { ...updateFields };
        delete retryFields.tipo_pessoa;
        delete retryFields.perfil_comercial;
        if (upErr.message?.toLowerCase().includes('cpf')) {
          delete retryFields.cpf;
        }
        if (retryFields.cnpj === null) {
          retryFields.cnpj = `PF-${id.slice(0, 10).toUpperCase()}`;
        }
        const retry = await dbClient
          .from('profiles')
          .update(retryFields)
          .eq('id', id)
          .select('*')
          .single();
        updated = retry.data;
        upErr = retry.error;
      }

      if (upErr || !updated) {
        return NextResponse.json(
          { error: upErr?.message || 'Não foi possível atualizar o usuário.' },
          { status: 400 }
        );
      }

      if (isSupabaseAdminConfigured && (action === 'suspender' || action === 'reativar')) {
        try {
          const adminAuth = createAdminSupabaseClient();
          await adminAuth.auth.admin.updateUserById(id, {
            ban_duration: action === 'suspender' ? '876000h' : 'none',
          });
        } catch {
          // status_aprovacao no banco já bloqueia autenticação
        }
      }

      await logAdminControlAudit(dbClient, adminUserId, `admin_usuario_${action}`, 'profile', id, {
        fields: Object.keys(updateFields),
        statusAprovacao: updated.status_aprovacao,
      });

      return NextResponse.json({
        ok: true,
        profile: mapDbProfileToUserProfile(updated as Record<string, unknown>),
      });
    }

    if (entity === 'auction') {
      const { data: auctionRow, error: aFetchErr } = await dbClient
        .from('auctions')
        .select('id, produto_id, status')
        .eq('id', id)
        .maybeSingle();

      if (aFetchErr || !auctionRow) {
        return NextResponse.json({ error: 'Lote/leilão não localizado.' }, { status: 404 });
      }

      const auctionPatch: Record<string, unknown> = {};
      if (action === 'suspender') {
        auctionPatch.status = 'cancelado';
      } else if (action === 'reativar') {
        auctionPatch.status = 'ativo';
      } else if (action === 'encerrar') {
        auctionPatch.status = 'encerrado';
      } else {
        if (typeof payload.status === 'string' && ALLOWED_AUCTION_STATUS.has(payload.status)) {
          auctionPatch.status = payload.status;
        }
        if (
          payload.tipoVenda === 'leilao' ||
          payload.tipoVenda === 'venda_direta' ||
          payload.tipoVenda === 'giro_rapido'
        ) {
          auctionPatch.tipo_venda = payload.tipoVenda;
        }
        if (payload.lanceAtual !== undefined) {
          const val = Number(payload.lanceAtual);
          if (Number.isFinite(val) && val > 0) auctionPatch.lance_atual = Number(val.toFixed(2));
        }
        if (payload.precoUnitarioAtual !== undefined) {
          const val = Number(payload.precoUnitarioAtual);
          if (Number.isFinite(val) && val > 0)
            auctionPatch.preco_unitario_atual = Number(val.toFixed(2));
        }
      }

      if (Object.keys(auctionPatch).length > 0) {
        const { error: aUpErr } = await dbClient
          .from('auctions')
          .update(auctionPatch)
          .eq('id', id);
        if (aUpErr) {
          return NextResponse.json({ error: aUpErr.message }, { status: 400 });
        }
      }

      const productPatch: Record<string, unknown> = {};
      if (typeof payload.titulo === 'string' && payload.titulo.trim().length >= 3) {
        productPatch.titulo = payload.titulo.trim().slice(0, 255);
      }
      if (payload.totalCaixas !== undefined) {
        const c = Number(payload.totalCaixas);
        if (Number.isFinite(c) && c > 0) productPatch.total_caixas = Math.round(c);
      }
      if (payload.paletes !== undefined) {
        const p = Number(payload.paletes);
        if (Number.isFinite(p) && p >= 0) productPatch.paletes_pbr = Math.round(p);
      }

      if (Object.keys(productPatch).length > 0 && auctionRow.produto_id) {
        await dbClient.from('products').update(productPatch).eq('id', auctionRow.produto_id);
      }

      await logAdminControlAudit(dbClient, adminUserId, `admin_lote_${action}`, 'auction', id, {
        auctionPatch,
        productPatch,
      });

      return NextResponse.json({ ok: true });
    }

    if (entity === 'order') {
      const orderPatch: Record<string, unknown> = {};
      if (action === 'suspender') {
        orderPatch.status_pagamento = 'estornado';
        orderPatch.status_logistica = 'divergencia';
        orderPatch.em_disputa = true;
      } else {
        if (
          typeof payload.statusPagamento === 'string' &&
          ALLOWED_PAYMENT_STATUS.has(payload.statusPagamento)
        ) {
          orderPatch.status_pagamento = payload.statusPagamento;
        }
        if (
          typeof payload.statusLogistica === 'string' &&
          ALLOWED_LOGISTICS_STATUS.has(payload.statusLogistica)
        ) {
          orderPatch.status_logistica = payload.statusLogistica;
        }
        if (typeof payload.emDisputa === 'boolean') {
          orderPatch.em_disputa = payload.emDisputa;
        }
        if (payload.valorTotalArremate !== undefined) {
          const val = Number(payload.valorTotalArremate);
          if (Number.isFinite(val) && val >= 0) {
            orderPatch.valor_total_arremate = Number(val.toFixed(2));
          }
        }
      }

      if (Object.keys(orderPatch).length === 0) {
        return NextResponse.json({ error: 'Nenhum campo válido informado para pedido.' }, { status: 400 });
      }

      let { error: ordErr } = await dbClient.from('orders').update(orderPatch).eq('id', id);
      if (ordErr && ordErr.code === '42703' && 'em_disputa' in orderPatch) {
        const retryPatch = { ...orderPatch };
        delete retryPatch.em_disputa;
        const retry = await dbClient.from('orders').update(retryPatch).eq('id', id);
        ordErr = retry.error;
      }
      if (ordErr) {
        return NextResponse.json({ error: ordErr.message }, { status: 400 });
      }

      await logAdminControlAudit(dbClient, adminUserId, `admin_pedido_${action}`, 'order', id, orderPatch);
      return NextResponse.json({ ok: true });
    }

    if (entity === 'proposal') {
      const propPatch: Record<string, unknown> = {};
      if (action === 'suspender') {
        propPatch.status = 'recusada';
      } else if (typeof payload.status === 'string' && ALLOWED_PROPOSAL_STATUS.has(payload.status)) {
        propPatch.status = payload.status;
      }
      if (payload.contrapropostaPrecoUnitario !== undefined) {
        const v = Number(payload.contrapropostaPrecoUnitario);
        if (Number.isFinite(v) && v > 0) propPatch.contraproposta_preco_unitario = Number(v.toFixed(2));
      }

      const { error: propErr } = await dbClient
        .from('negotiation_proposals')
        .update(propPatch)
        .eq('id', id);
      if (propErr) {
        return NextResponse.json({ error: propErr.message }, { status: 400 });
      }

      await logAdminControlAudit(dbClient, adminUserId, `admin_proposta_${action}`, 'proposal', id, propPatch);
      return NextResponse.json({ ok: true });
    }

    if (entity === 'category') {
      const catPatch: Record<string, unknown> = {};
      if (typeof payload.nome === 'string' && payload.nome.trim().length >= 2) {
        catPatch.nome = payload.nome.trim().slice(0, 120);
      }
      if (typeof payload.ativo === 'boolean') {
        catPatch.ativo = payload.ativo;
      }
      const { error: catErr } = await dbClient.from('categories').update(catPatch).eq('id', id);
      if (catErr) {
        return NextResponse.json({ error: catErr.message }, { status: 400 });
      }

      await logAdminControlAudit(dbClient, adminUserId, 'admin_categoria_editar', 'category', id, catPatch);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Entidade não suportada para alteração.' }, { status: 400 });
  } catch (err) {
    console.error('Erro em PATCH /api/admin/controle:', err);
    return NextResponse.json(
      { error: 'Erro interno ao atualizar registro administrativo.' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const guard = await requireAuthorizedMasterAdmin();
    if (guard.errorResponse) return guard.errorResponse;
    const { adminUserId, dbClient } = guard;

    const { searchParams } = new URL(req.url);
    const body = await req.json().catch(() => null);
    const entity = (searchParams.get('entity') || body?.entity || '') as ControlEntity;
    const id = String(searchParams.get('id') || body?.id || '').trim();

    if (!entity || !id) {
      return NextResponse.json(
        { error: 'Parâmetros obrigatórios: entity e id.' },
        { status: 400 }
      );
    }

    if (entity === 'profile') {
      const { data: existing } = await dbClient
        .from('profiles')
        .select('id, email')
        .eq('id', id)
        .maybeSingle();

      if (!existing) {
        return NextResponse.json({ error: 'Usuário não encontrado.' }, { status: 404 });
      }
      if (isSoleAdminEmail(String(existing.email || '')) || id === adminUserId) {
        return NextResponse.json(
          { error: 'A conta titular do Administrador Master não pode ser excluída.' },
          { status: 403 }
        );
      }

      // Remove dependências em ordem referencial segura
      await dbClient
        .from('dock_appointments')
        .delete()
        .or(`comprador_id.eq.${id},fornecedor_id.eq.${id}`);
      await dbClient
        .from('negotiation_proposals')
        .delete()
        .or(`comprador_id.eq.${id},fornecedor_id.eq.${id}`);

      const { data: relatedOrders } = await dbClient
        .from('orders')
        .select('id')
        .or(`comprador_id.eq.${id},fornecedor_id.eq.${id}`);
      const orderIds = (relatedOrders || []).map((o) => String(o.id));
      if (orderIds.length > 0) {
        await dbClient.from('payment_transactions').delete().in('order_id', orderIds);
        await dbClient.from('fiscal_documents').delete().in('order_id', orderIds);
        await dbClient.from('orders').delete().in('id', orderIds);
      }

      await dbClient.from('bids').delete().eq('comprador_id', id);
      await dbClient.from('auctions').update({ vencedor_id: null }).eq('vencedor_id', id);

      const { data: ownedProducts } = await dbClient
        .from('products')
        .select('id')
        .eq('fornecedor_id', id);
      const prodIds = (ownedProducts || []).map((p) => String(p.id));
      if (prodIds.length > 0) {
        await dbClient.from('auctions').delete().in('produto_id', prodIds);
        await dbClient.from('products').delete().in('id', prodIds);
      }

      await dbClient.from('carts').delete().eq('user_id', id);
      await dbClient.from('user_documents').delete().eq('user_id', id);
      await dbClient.from('notifications').delete().eq('user_id', id);

      const { error: delProfileErr } = await dbClient.from('profiles').delete().eq('id', id);
      if (delProfileErr) {
        return NextResponse.json(
          {
            error: `Não foi possível remover o perfil (${delProfileErr.message}). Se houver logs WORM vinculados, utilize Suspender.`,
          },
          { status: 409 }
        );
      }

      let authDeleted = false;
      if (isSupabaseAdminConfigured) {
        try {
          const adminAuth = createAdminSupabaseClient();
          const { error: authDelErr } = await adminAuth.auth.admin.deleteUser(id);
          authDeleted = !authDelErr;
        } catch {
          authDeleted = false;
        }
      }

      await logAdminControlAudit(dbClient, adminUserId, 'admin_usuario_excluido', 'profile', id, {
        email: existing.email,
        authDeleted,
      });

      return NextResponse.json({
        ok: true,
        authDeleted,
        message: authDeleted
          ? 'Usuário removido do banco de dados e do Supabase Auth.'
          : 'Perfil e registros vinculados removidos do banco (para apagar também no Auth, configure SUPABASE_SERVICE_ROLE_KEY).',
      });
    }

    if (entity === 'auction') {
      const { data: aRow } = await dbClient
        .from('auctions')
        .select('id, produto_id')
        .eq('id', id)
        .maybeSingle();

      if (!aRow) {
        return NextResponse.json({ error: 'Lote/leilão não encontrado.' }, { status: 404 });
      }

      await dbClient.from('negotiation_proposals').delete().eq('auction_id', id);
      await dbClient.from('bids').delete().eq('auction_id', id);
      await dbClient.from('orders').update({ auction_id: null }).eq('auction_id', id);

      const { error: delAucErr } = await dbClient.from('auctions').delete().eq('id', id);
      if (delAucErr) {
        return NextResponse.json({ error: delAucErr.message }, { status: 400 });
      }

      if (aRow.produto_id) {
        await dbClient.from('products').delete().eq('id', aRow.produto_id);
      }

      await logAdminControlAudit(dbClient, adminUserId, 'admin_lote_excluido', 'auction', id, {
        produtoId: aRow.produto_id,
      });
      return NextResponse.json({ ok: true });
    }

    if (entity === 'order') {
      await dbClient.from('dock_appointments').delete().eq('order_id', id);
      await dbClient.from('payment_transactions').delete().eq('order_id', id);
      await dbClient.from('fiscal_documents').delete().eq('order_id', id);
      const { error: delOrdErr } = await dbClient.from('orders').delete().eq('id', id);
      if (delOrdErr) {
        return NextResponse.json({ error: delOrdErr.message }, { status: 400 });
      }
      await logAdminControlAudit(dbClient, adminUserId, 'admin_pedido_excluido', 'order', id, {});
      return NextResponse.json({ ok: true });
    }

    if (entity === 'proposal') {
      const { error } = await dbClient.from('negotiation_proposals').delete().eq('id', id);
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
      await logAdminControlAudit(dbClient, adminUserId, 'admin_proposta_excluida', 'proposal', id, {});
      return NextResponse.json({ ok: true });
    }

    if (entity === 'bid') {
      const { error } = await dbClient.from('bids').delete().eq('id', id);
      if (error) return NextResponse.json({ error: error.message }, { status: 400 });
      await logAdminControlAudit(dbClient, adminUserId, 'admin_lance_excluido', 'bid', id, {});
      return NextResponse.json({ ok: true });
    }

    if (entity === 'category') {
      const { error } = await dbClient.from('categories').delete().eq('id', id);
      if (error) {
        return NextResponse.json(
          { error: 'Não foi possível excluir categoria vinculada a produtos ativos.' },
          { status: 409 }
        );
      }
      await logAdminControlAudit(dbClient, adminUserId, 'admin_categoria_excluida', 'category', id, {});
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Entidade não suportada para exclusão.' }, { status: 400 });
  } catch (err) {
    console.error('Erro em DELETE /api/admin/controle:', err);
    return NextResponse.json(
      { error: 'Erro interno ao excluir registro administrativo.' },
      { status: 500 }
    );
  }
}
