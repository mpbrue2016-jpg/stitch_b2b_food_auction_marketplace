import { NextRequest, NextResponse } from 'next/server';
import {
  getAuthenticatedUserAndProfile,
  isSupabaseServerConfigured,
} from '@/lib/supabase/server';
import { createAdminSupabaseClient, isSupabaseAdminConfigured } from '@/lib/supabase/admin';
import { mapDbFiscalDocument } from '@/lib/supabase/mappers';
import { isAuthorizedAdminProfile } from '@/lib/auth-admin';
import { buildAuditHash } from '@/lib/security';
import { DEMO_ORDERS, DEMO_SUPPLIER_ID } from '@/lib/demo-data';
import type { FiscalDocument, FiscalDocumentType } from '@/lib/types';

export const dynamic = 'force-dynamic';

const VALID_DOC_TYPES: FiscalDocumentType[] = ['nfe', 'danfe', 'mdf', 'damdf_cte', 'cte'];

const DEMO_FISCAL_DOCUMENTS: FiscalDocument[] = [
  {
    id: 'demo-fiscal-001',
    orderId: 'o1000000-0000-0000-0000-000000000001',
    tipoDocumento: 'nfe',
    chaveAcesso: '35261198765432000110550010000421001000421001',
    numeroNf: 42100,
    serie: '1',
    cnpjEmitente: '98.765.432/0001-10',
    cnpjDestinatario: '12.345.678/0001-90',
    valorTotal: 3500,
    status: 'autorizada_sefaz_modelo',
    protocoloAutorizacao: '135260000421009',
    criadoEm: new Date(Date.now() - 86400 * 1000).toISOString(),
    isDemo: true,
  },
  {
    id: 'demo-fiscal-002',
    orderId: 'o1000000-0000-0000-0000-000000000002',
    tipoDocumento: 'danfe',
    chaveAcesso: '35261198765432000110550010000419001000419002',
    numeroNf: 41900,
    serie: '1',
    cnpjEmitente: '98.765.432/0001-10',
    cnpjDestinatario: '12.345.678/0001-90',
    valorTotal: 9200,
    status: 'autorizada_sefaz_modelo',
    protocoloAutorizacao: '135260000419004',
    criadoEm: new Date(Date.now() - 86400 * 1000 * 3).toISOString(),
    isDemo: true,
  },
];

function sanitizeExternalDocUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString().slice(0, 500);
    }
  } catch {
    // non-URL ignored
  }
  return null;
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const envParam = searchParams.get('env');
  const orderId = searchParams.get('orderId');

  if (envParam === 'modelo') {
    const list = orderId
      ? DEMO_FISCAL_DOCUMENTS.filter((d) => d.orderId === orderId)
      : DEMO_FISCAL_DOCUMENTS;
    return NextResponse.json({ documents: list, env: 'modelo' });
  }

  if (!isSupabaseServerConfigured) {
    return NextResponse.json(
      { error: 'Supabase não configurado no ambiente.', documents: [] },
      { status: 503 }
    );
  }

  try {
    const ctx = await getAuthenticatedUserAndProfile();
    if (!ctx?.user || !ctx.profile) {
      return NextResponse.json(
        { error: 'Autenticação obrigatória para consultar documentos fiscais.', documents: [] },
        { status: 401 }
      );
    }

    const dbClient = isSupabaseAdminConfigured ? createAdminSupabaseClient() : ctx.supabase;
    const isAdmin = isAuthorizedAdminProfile(ctx.profile);

    if (orderId) {
      if (orderId.startsWith('demo-') || orderId.startsWith('o1000000-')) {
        return NextResponse.json({ documents: [], env: 'original' });
      }

      const { data: orderRow } = await dbClient
        .from('orders')
        .select('id, comprador_id, fornecedor_id, is_demo')
        .eq('id', orderId)
        .maybeSingle();

      if (!orderRow) {
        return NextResponse.json({ error: 'Pedido não encontrado.', documents: [] }, { status: 404 });
      }

      const isOwner =
        String(orderRow.comprador_id) === ctx.user.id ||
        String(orderRow.fornecedor_id) === ctx.user.id ||
        isAdmin;

      if (!isOwner) {
        return NextResponse.json({ error: 'Acesso negado ao dossiê fiscal.' }, { status: 403 });
      }

      const { data: docs, error } = await dbClient
        .from('fiscal_documents')
        .select('*')
        .eq('order_id', orderId)
        .order('created_at', { ascending: false });

      if (error) {
        if (error.code === 'PGRST205') {
          return NextResponse.json({ documents: [], env: 'original' });
        }
        return NextResponse.json({ error: error.message, documents: [] }, { status: 500 });
      }

      const mapped = (docs || [])
        .filter((d) => !(d as { is_demo?: boolean }).is_demo)
        .map((d) => mapDbFiscalDocument(d as Record<string, unknown>));

      return NextResponse.json({ documents: mapped, env: 'original' });
    }

    // Sem orderId: lista documentos fiscais pertinentes aos pedidos do usuário
    let ordersQuery = dbClient.from('orders').select('id, is_demo');
    if (!isAdmin) {
      ordersQuery = ordersQuery.or(
        `comprador_id.eq.${ctx.user.id},fornecedor_id.eq.${ctx.user.id}`
      );
    }
    const { data: userOrders } = await ordersQuery.limit(100);
    const realOrderIds = (userOrders || [])
      .filter((o) => !(o as { is_demo?: boolean }).is_demo)
      .map((o) => String(o.id));

    if (realOrderIds.length === 0) {
      return NextResponse.json({ documents: [], env: 'original' });
    }

    const { data: docs, error } = await dbClient
      .from('fiscal_documents')
      .select('*')
      .in('order_id', realOrderIds)
      .order('created_at', { ascending: false });

    if (error) {
      if (error.code === 'PGRST205') {
        return NextResponse.json({ documents: [], env: 'original' });
      }
      return NextResponse.json({ error: error.message, documents: [] }, { status: 500 });
    }

    const mapped = (docs || [])
      .filter((d) => !(d as { is_demo?: boolean }).is_demo)
      .map((d) => mapDbFiscalDocument(d as Record<string, unknown>));

    return NextResponse.json({ documents: mapped, env: 'original' });
  } catch (err) {
    console.error('Erro em GET /api/fiscal:', err);
    return NextResponse.json({ error: 'Erro interno ao consultar documentos fiscais.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  if (!isSupabaseServerConfigured) {
    return NextResponse.json({ error: 'Supabase não configurado no ambiente.' }, { status: 503 });
  }

  try {
    const ctx = await getAuthenticatedUserAndProfile();
    if (!ctx?.user || !ctx.profile) {
      return NextResponse.json({ error: 'Autenticação obrigatória.' }, { status: 401 });
    }

    const body = await req.json();
    const {
      orderId,
      tipoDocumento = 'nfe',
      chaveAcesso,
      numeroNf,
      serie = '1',
      danfeUrl,
      xmlUrl,
      protocoloAutorizacao,
    } = body;

    if (!orderId || !chaveAcesso) {
      return NextResponse.json(
        { error: 'Informe o pedido (orderId) e a Chave de Acesso SEFAZ (44 dígitos).' },
        { status: 400 }
      );
    }

    if (
      String(orderId).startsWith('demo-') ||
      String(orderId).startsWith('o1000000-') ||
      DEMO_ORDERS.some((d) => d.id === orderId)
    ) {
      return NextResponse.json(
        { error: 'Pedidos do Ambiente Modelo não aceitam emissão fiscal real.' },
        { status: 403 }
      );
    }

    const cleanKey = String(chaveAcesso).replace(/\D/g, '');
    if (!/^\d{44}$/.test(cleanKey)) {
      return NextResponse.json(
        { error: 'A Chave de Acesso SEFAZ deve conter exatamente 44 dígitos numéricos.' },
        { status: 400 }
      );
    }

    const safeType: FiscalDocumentType = VALID_DOC_TYPES.includes(tipoDocumento)
      ? tipoDocumento
      : 'nfe';
    const parsedNumero = numeroNf !== undefined && numeroNf !== '' ? Number(numeroNf) : null;
    if (parsedNumero !== null && (!Number.isInteger(parsedNumero) || parsedNumero <= 0)) {
      return NextResponse.json({ error: 'Número da NF-e inválido.' }, { status: 400 });
    }

    const dbClient = isSupabaseAdminConfigured ? createAdminSupabaseClient() : ctx.supabase;
    const { data: orderRow, error: ordErr } = await dbClient
      .from('orders')
      .select(
        '*, comprador:profiles!orders_comprador_id_fkey(cnpj), fornecedor:profiles!orders_fornecedor_id_fkey(cnpj)'
      )
      .eq('id', orderId)
      .maybeSingle();

    if (ordErr || !orderRow) {
      return NextResponse.json({ error: 'Pedido Escrow não localizado.' }, { status: 404 });
    }

    if (
      (orderRow as { is_demo?: boolean }).is_demo === true ||
      String(orderRow.fornecedor_id || '') === DEMO_SUPPLIER_ID
    ) {
      return NextResponse.json(
        { error: 'Registros demonstrativos não aceitam emissão fiscal real.' },
        { status: 403 }
      );
    }

    const isAdmin = isAuthorizedAdminProfile(ctx.profile);
    const isSupplier = String(orderRow.fornecedor_id) === ctx.user.id;
    if (!isSupplier && !isAdmin) {
      return NextResponse.json(
        { error: 'Apenas o fornecedor emissor do lote ou Administrador Master pode vincular NF-e/DANFE.' },
        { status: 403 }
      );
    }

    const buyerObj = (orderRow.comprador || {}) as { cnpj?: string };
    const supplierObj = (orderRow.fornecedor || {}) as { cnpj?: string };

    const safeDanfeUrl = sanitizeExternalDocUrl(danfeUrl);
    const safeXmlUrl = sanitizeExternalDocUrl(xmlUrl);

    const insertPayload: Record<string, unknown> = {
      order_id: orderRow.id,
      tipo_documento: safeType,
      chave_acesso: cleanKey,
      numero_nf: parsedNumero,
      serie: String(serie || '1').trim().slice(0, 10),
      cnpj_emitente: supplierObj.cnpj ? String(supplierObj.cnpj).slice(0, 18) : null,
      cnpj_destinatario: buyerObj.cnpj ? String(buyerObj.cnpj).slice(0, 18) : null,
      valor_total: Number(orderRow.valor_total_arremate || 0),
      status: 'autorizada',
      xml_url: safeXmlUrl,
      danfe_url: safeDanfeUrl,
      protocolo_autorizacao:
        typeof protocoloAutorizacao === 'string' && protocoloAutorizacao.trim()
          ? protocoloAutorizacao.trim().slice(0, 50)
          : `135${Date.now().toString().slice(-12)}`,
      is_demo: false,
    };

    let { data: insertedDoc, error: insErr } = await dbClient
      .from('fiscal_documents')
      .insert(insertPayload)
      .select('*')
      .single();

    if (insErr && insErr.code === '42703' && insErr.message?.includes('is_demo')) {
      delete insertPayload.is_demo;
      const retry = await dbClient
        .from('fiscal_documents')
        .insert(insertPayload)
        .select('*')
        .single();
      insertedDoc = retry.data;
      insErr = retry.error;
    }

    if (insErr || !insertedDoc) {
      const duplicate = insErr?.code === '23505';
      return NextResponse.json(
        {
          error: duplicate
            ? 'Esta Chave de Acesso SEFAZ (44 dígitos) já está vinculada a outro documento fiscal.'
            : insErr?.message || 'Erro ao registrar documento fiscal no Supabase.',
        },
        { status: duplicate ? 409 : 400 }
      );
    }

    try {
      await dbClient.from('notifications').insert({
        user_id: orderRow.comprador_id,
        titulo: `Documento Fiscal (${safeType.toUpperCase()}) Emitido • ${orderRow.codigo_pedido}`,
        mensagem: `Chave SEFAZ ${cleanKey.slice(0, 12)}... vinculada para conferência e liberação na doca FOB.`,
        canal: 'in_app',
      });

      await dbClient.from('audit_worm_logs').insert({
        tipo_evento: 'documento_fiscal_emitido',
        protocolo: String(orderRow.codigo_pedido),
        payload_json: {
          orderId: orderRow.id,
          fiscalId: insertedDoc.id,
          tipoDocumento: safeType,
          chaveAcesso: cleanKey,
        },
        merkle_root_hash: buildAuditHash(String(orderRow.codigo_pedido), 'fiscal_emitido', {
          chaveAcesso: cleanKey,
          tipoDocumento: safeType,
        }),
        responsavel_id: ctx.user.id,
      });
    } catch {
      // logs e alertas não bloqueantes
    }

    return NextResponse.json(
      {
        message: `${safeType.toUpperCase()} registrada com sucesso no dossiê fiscal do pedido ${orderRow.codigo_pedido}.`,
        document: mapDbFiscalDocument(insertedDoc as Record<string, unknown>),
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('Erro em POST /api/fiscal:', err);
    return NextResponse.json({ error: 'Erro interno ao registrar documento fiscal.' }, { status: 500 });
  }
}
