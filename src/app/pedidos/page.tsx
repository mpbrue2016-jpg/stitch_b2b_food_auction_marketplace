'use client';

import React, { useState, useEffect, useCallback, useRef, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { useEnvironment } from '@/components/EnvironmentProvider';
import { DemoBadge, DidacticHint } from '@/components/DemoBadge';
import { isAuthorizedAdminProfile } from '@/lib/auth-admin';
import { EscrowOrder, FiscalDocument, FiscalDocumentType } from '@/lib/types';

function PedidosContent() {
  const searchParams = useSearchParams();
  const requestedOrderId = searchParams.get('orderId');
  const handledDeepLinkRef = useRef<string | null>(null);
  const { user, profile, loading: authLoading } = useAuth();
  const { isDemoMode, sandbox, simulateScheduleDock, simulateConfirmDelivery } = useEnvironment();
  const [orders, setOrders] = useState<EscrowOrder[]>([]);
  const [fiscalDocs, setFiscalDocs] = useState<FiscalDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [authRequired, setAuthRequired] = useState(false);

  const [selectedOrderForDoca, setSelectedOrderForDoca] = useState<EscrowOrder | null>(null);
  const [selectedDoca, setSelectedDoca] = useState('Doca 03A');
  const [selectedDate, setSelectedDate] = useState(() =>
    new Date(Date.now() + 86400000 * 2).toISOString().split('T')[0]
  );
  const [selectedSlot, setSelectedSlot] = useState('10:00 - 11:00');
  const [placaCaminhao, setPlacaCaminhao] = useState('');
  const [nomeMotorista, setNomeMotorista] = useState('');
  const [docaSubmitting, setDocaSubmitting] = useState(false);
  const [docaError, setDocaError] = useState<string | null>(null);
  const [docaSuccess, setDocaSuccess] = useState(false);
  const [passeHash, setPasseHash] = useState<string | null>(null);
  const [releasingOrderId, setReleasingOrderId] = useState<string | null>(null);
  const [selectedOrderForTermo, setSelectedOrderForTermo] = useState<EscrowOrder | null>(null);
  const [orderNotice, setOrderNotice] = useState<string | null>(null);
  const [disputeOrder, setDisputeOrder] = useState<EscrowOrder | null>(null);
  const [disputeReason, setDisputeReason] = useState('');
  const [disputeSubmitting, setDisputeSubmitting] = useState(false);

  // Estado emissão / vinculação de NF-e / DANFE / MDF-e
  const [fiscalTipo, setFiscalTipo] = useState<FiscalDocumentType>('nfe');
  const [fiscalChave, setFiscalChave] = useState('');
  const [fiscalNumero, setFiscalNumero] = useState('');
  const [fiscalSerie, setFiscalSerie] = useState('1');
  const [fiscalDanfeUrl, setFiscalDanfeUrl] = useState('');
  const [fiscalSubmitting, setFiscalSubmitting] = useState(false);
  const [fiscalFeedback, setFiscalFeedback] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<
    | 'todos'
    | 'aguardando_pagamento'
    | 'em_custodia_escrow'
    | 'em_disputa'
    | 'repasse_liquidado_d0'
    | 'estornado'
  >('todos');

  const loadOrders = useCallback(async () => {
    try {
      const [ordersRes, docasRes, fiscalRes] = await Promise.all([
        fetch('/api/pedidos?env=original', { cache: 'no-store' }),
        fetch('/api/docas?env=original', { cache: 'no-store' }),
        fetch('/api/fiscal?env=original', { cache: 'no-store' }),
      ]);

      if (ordersRes.status === 401) {
        setAuthRequired(true);
        setOrders([]);
        setFiscalDocs([]);
        return;
      }

      const ordersData = ordersRes.ok ? await ordersRes.json() : null;
      const docasData = docasRes.ok ? await docasRes.json() : null;
      const fiscalData = fiscalRes.ok ? await fiscalRes.json() : null;
      const baseOrders: EscrowOrder[] = Array.isArray(ordersData?.orders) ? ordersData.orders : [];
      const appointments = Array.isArray(docasData?.appointments) ? docasData.appointments : [];
      setFiscalDocs(Array.isArray(fiscalData?.documents) ? fiscalData.documents : []);

      setAuthRequired(false);
      setOrders(
        baseOrders.map((order) => {
          const apt = appointments.find(
            (a: { pedidoId?: string; orderId?: string }) =>
              a.pedidoId === order.codigoPedido || a.orderId === order.id
          );
          if (!apt) return order;
          return {
            ...order,
            docaAgendada: `${apt.docaNumero} • ${apt.cdOrigem} (${apt.dataAgendada} às ${apt.janelaHoraria} • Placa ${apt.placaVeiculo} • ${apt.passeEntradaHash})`,
            statusLogistica:
              order.statusLogistica === 'entregue' || order.statusLogistica === 'conferido_doca'
                ? order.statusLogistica
                : 'em_transito_fob',
          };
        })
      );
    } catch {
      // keep state on transient error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isDemoMode) {
      setAuthRequired(false);
      setLoading(false);
      setOrders(sandbox.simulatedOrders);
      fetch('/api/fiscal?env=modelo', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (Array.isArray(data?.documents)) setFiscalDocs(data.documents);
        })
        .catch(() => {});
      return;
    }

    if (authLoading) return;
    if (!user) {
      setAuthRequired(true);
      setLoading(false);
      setOrders([]);
      setFiscalDocs([]);
      return;
    }
    setLoading(true);
    void loadOrders();
  }, [isDemoMode, sandbox.simulatedOrders, user, authLoading, loadOrders]);

  const handleAgendarDoca = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrderForDoca) return;

    setDocaError(null);
    setDocaSubmitting(true);

    if (isDemoMode || selectedOrderForDoca.isDemo) {
      const apt = simulateScheduleDock({
        pedidoId: selectedOrderForDoca.codigoPedido,
        janelaHoraria: selectedSlot,
        placaVeiculo: placaCaminhao,
        motoristaNome: nomeMotorista,
        dataAgendada: selectedDate,
        docaNumero: selectedDoca,
      });
      setPasseHash(apt.passeEntradaHash);
      setDocaSubmitting(false);
      setDocaSuccess(true);
      setTimeout(() => {
        setDocaSuccess(false);
        setPasseHash(null);
        setSelectedOrderForDoca(null);
      }, 2400);
      return;
    }

    try {
      const res = await fetch('/api/docas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pedidoId: selectedOrderForDoca.codigoPedido,
          docaNumero: selectedDoca,
          dataAgendada: selectedDate,
          janelaHoraria: selectedSlot,
          placaVeiculo: placaCaminhao,
          motoristaNome: nomeMotorista,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setDocaError(data?.error || 'Não foi possível confirmar o agendamento da doca.');
        setDocaSubmitting(false);
        return;
      }

      const apt = data.appointment;
      setPasseHash(apt?.passeEntradaHash || null);

      setOrders((prev) =>
        prev.map((o) =>
          o.id === selectedOrderForDoca.id
            ? {
                ...o,
                docaAgendada: `${apt.docaNumero} • ${apt.cdOrigem} (${apt.dataAgendada} às ${apt.janelaHoraria} • Placa ${apt.placaVeiculo} • ${apt.passeEntradaHash})`,
                statusLogistica: 'em_transito_fob',
              }
            : o
        )
      );
      setDocaSubmitting(false);
      setDocaSuccess(true);
      setTimeout(() => {
        setDocaSuccess(false);
        setPasseHash(null);
        setSelectedOrderForDoca(null);
      }, 2400);
    } catch {
      setDocaError('Falha de comunicação com o servidor WMS. Tente novamente.');
      setDocaSubmitting(false);
    }
  };

  const handleConfirmDelivery = async (order: EscrowOrder) => {
    setReleasingOrderId(order.id);
    setOrderNotice(null);

    if (isDemoMode || order.isDemo) {
      simulateConfirmDelivery(order.id);
      setOrderNotice(
        `SIMULAÇÃO — AMBIENTE MODELO: Recebimento FOB simulado para ${order.codigoPedido}. Nenhuma liquidação real foi executada.`
      );
      setReleasingOrderId(null);
      return;
    }

    try {
      const res = await fetch('/api/pedidos', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: order.id, action: 'confirm_delivery' }),
      });
      const data = await res.json();
      if (res.ok && data?.order) {
        setOrders((prev) => prev.map((o) => (o.id === order.id ? data.order : o)));
        setOrderNotice(
          `Recebimento FOB confirmado para ${order.codigoPedido}. Custódia Escrow liquidada D+0 ao fornecedor!`
        );
      } else {
        setOrderNotice(data?.error || 'Não foi possível liquidar a custódia Escrow neste pedido.');
      }
    } catch {
      setOrderNotice('Não foi possível confirmar a liberação D+0. Tente novamente.');
    } finally {
      setReleasingOrderId(null);
    }
  };

  const handleOpenDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disputeOrder || disputeReason.trim().length < 5) return;

    if (isDemoMode || disputeOrder.isDemo) {
      setOrders((prev) =>
        prev.map((o) =>
          o.id === disputeOrder.id
            ? {
                ...o,
                statusPagamento: 'em_disputa',
                motivoDisputa: `[SIMULAÇÃO] ${disputeReason.trim()}`,
              }
            : o
        )
      );
      setOrderNotice(
        `SIMULAÇÃO — AMBIENTE MODELO: Mediação registrada localmente para ${disputeOrder.codigoPedido}.`
      );
      setDisputeOrder(null);
      setDisputeReason('');
      return;
    }

    setDisputeSubmitting(true);
    try {
      const res = await fetch('/api/pedidos', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: disputeOrder.id,
          action: 'open_dispute',
          reason: disputeReason.trim(),
        }),
      });
      const data = await res.json();
      if (res.ok && data?.order) {
        setOrders((prev) => prev.map((o) => (o.id === disputeOrder.id ? data.order : o)));
        setOrderNotice(
          `Divergência protocolada para ${disputeOrder.codigoPedido}. O saldo Escrow foi bloqueado preventivamente para mediação.`
        );
        setDisputeOrder(null);
        setDisputeReason('');
      } else {
        setOrderNotice(data?.error || 'Não foi possível registrar a divergência.');
      }
    } catch {
      setOrderNotice('Falha de comunicação ao registrar divergência Escrow.');
    } finally {
      setDisputeSubmitting(false);
    }
  };

  const handleAttachFiscalDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrderForTermo) return;
    setFiscalFeedback(null);

    const cleanKey = fiscalChave.replace(/\D/g, '');
    if (!/^\d{44}$/.test(cleanKey)) {
      setFiscalFeedback('A Chave de Acesso SEFAZ deve ter exatamente 44 dígitos numéricos.');
      return;
    }

    if (isDemoMode || selectedOrderForTermo.isDemo) {
      const simDoc: FiscalDocument = {
        id: `demo-fiscal-${Date.now()}`,
        orderId: selectedOrderForTermo.id,
        tipoDocumento: fiscalTipo,
        chaveAcesso: cleanKey,
        numeroNf: fiscalNumero ? Number(fiscalNumero) : 42999,
        serie: fiscalSerie || '1',
        status: 'autorizada_sefaz_modelo',
        protocoloAutorizacao: `13526${Date.now().toString().slice(-10)}`,
        criadoEm: new Date().toISOString(),
        isDemo: true,
      };
      setFiscalDocs((prev) => [simDoc, ...prev]);
      setFiscalFeedback('SIMULAÇÃO — AMBIENTE MODELO: Documento fiscal demonstrativo anexado localmente.');
      setFiscalChave('');
      setFiscalNumero('');
      setFiscalDanfeUrl('');
      return;
    }

    setFiscalSubmitting(true);
    try {
      const res = await fetch('/api/fiscal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: selectedOrderForTermo.id,
          tipoDocumento: fiscalTipo,
          chaveAcesso: cleanKey,
          numeroNf: fiscalNumero ? Number(fiscalNumero) : undefined,
          serie: fiscalSerie || '1',
          danfeUrl: fiscalDanfeUrl.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.document) {
        setFiscalDocs((prev) => [data.document, ...prev]);
        setFiscalFeedback(data.message || 'Documento fiscal registrado no Supabase.');
        setFiscalChave('');
        setFiscalNumero('');
        setFiscalDanfeUrl('');
      } else {
        setFiscalFeedback(data?.error || 'Não foi possível registrar o documento fiscal.');
      }
    } catch {
      setFiscalFeedback('Erro de comunicação ao registrar documento fiscal.');
    } finally {
      setFiscalSubmitting(false);
    }
  };

  const visibleOrders = isDemoMode ? sandbox.simulatedOrders : orders;
  const filteredOrders = visibleOrders.filter((o) =>
    statusFilter === 'todos' ? true : o.statusPagamento === statusFilter
  );

  useEffect(() => {
    if (!requestedOrderId || loading) return;
    if (handledDeepLinkRef.current === requestedOrderId) return;
    const matched = visibleOrders.find(
      (o) => o.id === requestedOrderId || o.codigoPedido === requestedOrderId
    );
    if (matched) {
      handledDeepLinkRef.current = requestedOrderId;
      setFiscalFeedback(null);
      setSelectedOrderForTermo(matched);
    }
  }, [requestedOrderId, loading, visibleOrders]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Header */}
      <div className="space-y-1">
        <nav className="text-xs text-on-surface-variant flex items-center gap-1.5">
          <Link href="/" className="hover:text-primary">Início</Link>
          <span>/</span>
          <span className="font-bold text-primary">Histórico de Pedidos &amp; Agendamento de Docas FOB</span>
        </nav>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            {isDemoMode && (
              <div className="mb-1 flex items-center gap-2 flex-wrap">
                <DemoBadge compact />
              </div>
            )}
            <h1 className="text-2xl sm:text-3xl font-extrabold text-on-surface">
              Histórico de Pedidos &amp; Retiradas FOB
            </h1>
            <p className="text-xs sm:text-sm text-on-surface-variant">
              Acompanhe a custódia fiduciária escrow e agende a doca de retirada no Centro de Distribuição.
            </p>
          </div>
          <Link
            href="/catalogo"
            className="bg-primary hover:bg-primary-container text-white px-4 py-2.5 rounded-xl font-bold text-xs flex items-center gap-1.5 shadow-sm transition-colors"
          >
            <span className="material-symbols-outlined text-[18px]">search</span>
            <span>Explorar Mais Lotes</span>
          </Link>
        </div>
      </div>

      {isDemoMode && (
        <DidacticHint
          title="Pedidos, Docas FOB & Custódia Escrow (Modelo)"
          text="Simule o agendamento de doca no Centro de Distribuição e a confirmação de entrega para visualizar como a plataforma protege comprador e fornecedor até a conferência cega."
        />
      )}

      {orderNotice && (
        <div className="p-3.5 bg-secondary-container/30 border border-secondary text-secondary font-bold text-xs rounded-xl flex items-center justify-between gap-2">
          <span>{orderNotice}</span>
          <button
            type="button"
            onClick={() => setOrderNotice(null)}
            className="text-secondary hover:underline text-[11px]"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Status Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {(
          [
            { id: 'todos', label: 'Todos' },
            { id: 'aguardando_pagamento', label: 'Aguardando PIX' },
            { id: 'em_custodia_escrow', label: 'Custódia Ativa' },
            { id: 'em_disputa', label: 'Em Disputa' },
            { id: 'repasse_liquidado_d0', label: 'Liquidados D+0' },
            { id: 'estornado', label: 'Estornados' },
          ] as const
        ).map((tab) => {
          const count =
            tab.id === 'todos'
              ? visibleOrders.length
              : visibleOrders.filter((o) => o.statusPagamento === tab.id).length;
          const active = statusFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors whitespace-nowrap ${
                active
                  ? 'bg-primary text-white border-primary shadow-sm'
                  : 'bg-surface-container-lowest text-on-surface-variant border-outline-variant/30 hover:text-on-surface'
              }`}
            >
              {tab.label} ({count})
            </button>
          );
        })}
      </div>

      {/* Orders List */}
      <div className="space-y-4">
        {loading ? (
          <div className="bg-surface-container-lowest p-10 rounded-2xl border border-outline-variant/30 text-center space-y-2">
            <div className="w-8 h-8 rounded-full border-4 border-primary/20 border-t-primary animate-spin mx-auto" />
            <p className="text-xs font-bold text-on-surface-variant">
              Carregando ordens Escrow e agendamentos de doca...
            </p>
          </div>
        ) : authRequired ? (
          <div className="bg-surface-container-lowest p-8 rounded-2xl border border-outline-variant/30 text-center space-y-3">
            <span className="material-symbols-outlined text-primary text-4xl">lock</span>
            <h3 className="text-sm font-extrabold text-on-surface">
              Autentique-se para gerenciar pedidos e docas FOB
            </h3>
            <p className="text-xs text-on-surface-variant max-w-md mx-auto">
              Acesse com seu CNPJ para visualizar termos de arremate, agendar retirada e liberar custódia Escrow.
            </p>
            <Link
              href="/login?redirect=/pedidos"
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-container text-white text-xs font-bold"
            >
              Entrar na Conta B2B
            </Link>
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="bg-surface-container-lowest p-8 rounded-2xl border border-outline-variant/30 text-center space-y-2">
            <span className="material-symbols-outlined text-outline text-3xl">local_shipping</span>
            <p className="text-sm font-bold text-on-surface">
              Nenhum pedido Escrow encontrado nesta categoria.
            </p>
            <Link href="/catalogo" className="inline-block text-xs font-bold text-primary hover:underline">
              Explorar lotes para arremate imediato
            </Link>
          </div>
        ) : (
          filteredOrders.map((order) => (
            <div
              key={order.id}
              className="bg-surface-container-lowest p-6 rounded-2xl border border-outline-variant/30 shadow-sm space-y-4"
            >
              {/* Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-surface-container pb-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap mb-1">
                    {(isDemoMode || order.isDemo) && <DemoBadge compact />}
                    <span className="text-[10px] uppercase font-bold text-on-surface-variant">
                      {order.codigoPedido} • Arrematado em {new Date(order.criadoEm).toLocaleDateString('pt-BR')}
                    </span>
                  </div>
                  <h3 className="font-extrabold text-base text-on-surface">
                    <Link href={`/leiloes/${order.loteId}`} className="hover:text-primary transition-colors">
                      {order.tituloLote}
                    </Link>
                  </h3>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-3 py-1 rounded-full text-xs font-bold uppercase ${
                      order.statusPagamento === 'em_custodia_escrow'
                        ? 'bg-primary-fixed text-on-primary-fixed'
                        : order.statusPagamento === 'em_disputa'
                        ? 'bg-tertiary-fixed text-on-tertiary-fixed'
                        : order.statusPagamento === 'estornado'
                        ? 'bg-error-container text-on-error-container'
                        : order.statusPagamento === 'aguardando_pagamento'
                        ? 'bg-surface-container-high text-on-surface'
                        : 'bg-secondary-fixed text-on-secondary-fixed'
                    }`}
                  >
                    {order.statusPagamento === 'em_custodia_escrow'
                      ? 'Custódia Escrow Ativa'
                      : order.statusPagamento === 'em_disputa'
                      ? 'Em Disputa / Bloqueado'
                      : order.statusPagamento === 'estornado'
                      ? 'Estornado ao Comprador'
                      : order.statusPagamento === 'aguardando_pagamento'
                      ? 'Aguardando PIX'
                      : 'Liquidado D+0'}
                  </span>
                  <span
                    className={`px-3 py-1 rounded-full text-xs font-bold uppercase ${
                      order.statusLogistica === 'entregue' ||
                      order.statusLogistica === 'conferido_doca'
                        ? 'bg-secondary-fixed text-on-secondary-fixed'
                        : 'bg-surface-container text-on-surface-variant'
                    }`}
                  >
                    {order.statusLogistica === 'entregue'
                      ? 'Retirada Concluída'
                      : order.statusLogistica === 'conferido_doca'
                      ? 'Conferência Cega OK'
                      : order.statusLogistica === 'em_transito_fob'
                      ? 'Doca Confirmada'
                      : 'Aguardando Agendamento'}
                  </span>
                </div>
              </div>

              {/* Financial & Logistics Info */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 bg-surface-container-low p-4 rounded-xl text-xs">
                <div>
                  <span className="text-on-surface-variant block">Fornecedor / Indústria:</span>
                  <strong className="text-on-surface">{order.fornecedorNome}</strong>
                </div>
                <div>
                  <span className="text-on-surface-variant block">Valor Total Arremate:</span>
                  <strong className="text-primary font-extrabold text-sm">
                    R$ {order.valorTotalArremate.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                  </strong>
                </div>
                <div>
                  <span className="text-on-surface-variant block">Comissão ({order.percentualComissao}%):</span>
                  <strong className="text-on-surface">
                    R$ {order.valorComissaoPlataforma.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                  </strong>
                </div>
                <div>
                  <span className="text-on-surface-variant block">Repasse Líquido Fornecedor:</span>
                  <strong className="text-secondary font-bold">
                    R$ {order.valorRepasseLiquidoFornecedor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                  </strong>
                </div>
              </div>

              {/* Dock status banner */}
              <div className="p-3 bg-surface-container-low rounded-xl text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary text-[20px]">warehouse</span>
                  <div>
                    <span className="font-bold text-on-surface block">Status da Doca FOB:</span>
                    <span className="text-on-surface-variant">{order.docaAgendada || 'Doca não agendada'}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {order.statusPagamento === 'aguardando_pagamento' && (
                    <Link
                      href={`/checkout?orderId=${encodeURIComponent(order.id)}`}
                      className="px-4 py-2 bg-secondary hover:bg-secondary-container text-white hover:text-on-secondary-container font-bold text-xs rounded-xl shadow-sm transition-all flex items-center gap-1.5"
                    >
                      <span className="material-symbols-outlined text-[16px]">qr_code_2</span>
                      <span>Finalizar Pagamento PIX</span>
                    </Link>
                  )}

                  {order.statusLogistica === 'agendamento_doca' &&
                    order.statusPagamento === 'em_custodia_escrow' && (
                      <button
                        type="button"
                        onClick={() => setSelectedOrderForDoca(order)}
                        className="px-4 py-2 bg-primary hover:bg-primary-container text-white font-bold text-xs rounded-xl shadow-sm transition-all flex items-center gap-1.5"
                      >
                        <span className="material-symbols-outlined text-[16px]">schedule</span>
                        <span>Agendar Doca de Retirada</span>
                      </button>
                    )}

                  {order.statusPagamento === 'em_custodia_escrow' &&
                    (order.statusLogistica === 'em_transito_fob' ||
                      order.statusLogistica === 'conferido_doca' ||
                      order.statusLogistica === 'entregue') && (
                      <button
                        type="button"
                        disabled={releasingOrderId === order.id}
                        onClick={() => void handleConfirmDelivery(order)}
                        className="px-4 py-2 bg-secondary hover:bg-secondary-container text-white hover:text-on-secondary-container font-bold text-xs rounded-xl shadow-sm transition-all flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <span className="material-symbols-outlined text-[16px]">verified</span>
                        <span>
                          {releasingOrderId === order.id
                            ? 'Liquidando SPI D+0...'
                            : 'Confirmar Retirada & Liberar Escrow (D+0)'}
                        </span>
                      </button>
                    )}

                  {order.statusPagamento === 'em_custodia_escrow' && (
                    <button
                      type="button"
                      onClick={() => {
                        setDisputeOrder(order);
                        setDisputeReason('');
                      }}
                      className="px-3.5 py-2 bg-error-container/70 hover:bg-error-container text-on-error-container font-bold text-xs rounded-xl transition-all flex items-center gap-1.5"
                    >
                      <span className="material-symbols-outlined text-[16px]">report_problem</span>
                      <span>Abrir Divergência</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setFiscalFeedback(null);
                      setSelectedOrderForTermo(order);
                    }}
                    className="px-3.5 py-2 bg-white hover:bg-surface-container text-on-surface border border-outline-variant/40 font-bold text-xs rounded-xl transition-all flex items-center gap-1.5"
                  >
                    <span className="material-symbols-outlined text-[16px] text-primary">description</span>
                    <span>
                      Ver Termo / DANFE
                      {fiscalDocs.some((d) => d.orderId === order.id)
                        ? ` (${fiscalDocs.filter((d) => d.orderId === order.id).length})`
                        : ''}
                    </span>
                  </button>
                </div>
              </div>

              {order.motivoDisputa && (
                <div className="p-3 bg-error-container/30 border border-error/30 rounded-xl text-xs text-on-error-container">
                  <strong>Registro de Mediação Escrow:</strong> {order.motivoDisputa}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Modal de Agendamento de Doca FOB */}
      {selectedOrderForDoca && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-surface-container-lowest rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-outline-variant/30 space-y-5 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-surface-container pb-3">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-primary text-[24px]">local_shipping</span>
                <div>
                  <h3 className="font-extrabold text-base text-on-surface">Agendamento de Doca FOB</h3>
                  <p className="text-xs text-on-surface-variant">Centro de Distribuição Jundiaí - SP (Doca 03A)</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrderForDoca(null)}
                className="text-on-surface-variant hover:text-on-surface"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            {docaSuccess ? (
              <div className="p-6 bg-secondary-container/20 rounded-xl text-center space-y-2 border border-secondary/30">
                <span className="material-symbols-outlined text-secondary text-4xl">check_circle</span>
                <h4 className="font-bold text-sm text-secondary">Doca Agendada com Sucesso no WMS!</h4>
                <p className="text-xs text-on-surface-variant">
                  Passe de entrada emitido para a placa <strong>{placaCaminhao}</strong> no horário <strong>{selectedSlot}</strong>.
                </p>
                {passeHash && (
                  <p className="text-[11px] font-mono font-bold text-primary bg-white/80 inline-block px-3 py-1 rounded-lg border border-outline-variant/40">
                    Passe: {passeHash}
                  </p>
                )}
              </div>
            ) : (
              <form onSubmit={handleAgendarDoca} className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-on-surface uppercase mb-1">Data da Retirada:</label>
                    <input
                      type="date"
                      min={new Date().toISOString().split('T')[0]}
                      value={selectedDate}
                      onChange={(e) => setSelectedDate(e.target.value)}
                      className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30 font-bold text-on-surface"
                      required
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-on-surface uppercase mb-1">Doca do CD:</label>
                    <select
                      value={selectedDoca}
                      onChange={(e) => setSelectedDoca(e.target.value)}
                      className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30 cursor-pointer font-bold text-on-surface"
                    >
                      <option value="Doca 03A">Doca 03A (Paletizada Padrão)</option>
                      <option value="Doca 03B">Doca 03B (Paletizada Padrão)</option>
                      <option value="Doca 01">Doca 01 (Giro Rápido)</option>
                      <option value="Doca 02 Refrigerada">Doca 02 (Cadeia Fria / Frios)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-on-surface uppercase mb-1">Janela Horária de Retirada:</label>
                  <select
                    value={selectedSlot}
                    onChange={(e) => setSelectedSlot(e.target.value)}
                    className="w-full bg-surface-container-low px-3 py-2.5 rounded-xl border border-outline-variant/30 cursor-pointer font-bold text-on-surface"
                  >
                    <option value="08:00 - 09:00">08:00 às 09:00</option>
                    <option value="10:00 - 11:00">10:00 às 11:00 (Recomendado)</option>
                    <option value="14:00 - 15:00">14:00 às 15:00</option>
                    <option value="16:00 - 17:00">16:00 às 17:00</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-on-surface uppercase mb-1">Placa do Veículo (Mercosul):</label>
                    <input
                      type="text"
                      value={placaCaminhao}
                      onChange={(e) => setPlacaCaminhao(e.target.value)}
                      placeholder="Ex: BRA2E19"
                      className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30 uppercase font-mono font-bold"
                      required
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-on-surface uppercase mb-1">Nome do Motorista:</label>
                    <input
                      type="text"
                      value={nomeMotorista}
                      onChange={(e) => setNomeMotorista(e.target.value)}
                      placeholder="Nome completo do motorista"
                      className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/30"
                      required
                    />
                  </div>
                </div>

                <div className="p-3 bg-surface-container-low rounded-xl text-[11px] text-on-surface-variant space-y-1">
                  <span className="font-bold text-on-surface block">Requisitos de Segurança na Doca:</span>
                  <p>• Obrigatório uso de EPI (colete refletivo, bota com biqueira de aço).</p>
                  <p>• Apresentação de DANFE e MDF-e na cancela de acesso.</p>
                </div>

                {docaError && (
                  <div className="p-2.5 bg-error-container text-on-error-container rounded-lg text-xs font-bold">
                    {docaError}
                  </div>
                )}

                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDocaError(null);
                      setSelectedOrderForDoca(null);
                    }}
                    className="px-4 py-2 border rounded-xl font-bold"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={docaSubmitting}
                    className="px-5 py-2 bg-primary text-white font-bold rounded-xl shadow-md disabled:opacity-50"
                  >
                    {docaSubmitting ? 'Homologando no WMS...' : 'Confirmar Agendamento'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Modal do Termo de Arremate / Dossiê Fiscal DANFE */}
      {selectedOrderForTermo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-surface-container-lowest rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl border border-outline-variant/30 space-y-4">
            <div className="flex items-center justify-between border-b border-surface-container pb-3">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-primary text-[24px]">verified</span>
                <div>
                  <h3 className="font-extrabold text-base text-on-surface">
                    Termo de Arremate &amp; Dossiê Fiscal NF-e / WORM
                  </h3>
                  <p className="text-xs text-on-surface-variant font-mono">
                    Protocolo {selectedOrderForTermo.codigoPedido}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrderForTermo(null)}
                className="text-on-surface-variant hover:text-on-surface"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="space-y-3 text-xs bg-surface-container-low p-4 rounded-xl border border-surface-container">
              <div className="flex justify-between">
                <span className="text-on-surface-variant">Objeto / Lote Arrematado:</span>
                <strong className="text-on-surface text-right">{selectedOrderForTermo.tituloLote}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-on-surface-variant">Comprador Varejista:</span>
                <strong className="text-on-surface">{selectedOrderForTermo.compradorNome}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-on-surface-variant">Indústria / Fornecedor:</span>
                <strong className="text-on-surface">{selectedOrderForTermo.fornecedorNome}</strong>
              </div>
              <div className="flex justify-between border-t border-surface-container pt-2">
                <span className="text-on-surface-variant">Valor Bruto Homologado:</span>
                <strong className="text-primary font-extrabold">
                  R$ {selectedOrderForTermo.valorTotalArremate.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-on-surface-variant">
                  Take Rate Plataforma ({selectedOrderForTermo.percentualComissao}%):
                </span>
                <strong className="text-on-surface">
                  R$ {selectedOrderForTermo.valorComissaoPlataforma.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                </strong>
              </div>
              <div className="flex justify-between">
                <span className="text-on-surface-variant">Repasse Líquido Indústria:</span>
                <strong className="text-secondary font-bold">
                  R$ {selectedOrderForTermo.valorRepasseLiquidoFornecedor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                </strong>
              </div>
              <div className="pt-2 border-t border-surface-container">
                <span className="text-on-surface-variant block mb-1">Doca / Logística FOB:</span>
                <span className="font-semibold text-on-surface">
                  {selectedOrderForTermo.docaAgendada || 'Aguardando agendamento de Doca FOB'}
                </span>
              </div>
              <div className="pt-2 border-t border-surface-container">
                <span className="text-on-surface-variant block mb-1">Selo Criptográfico WORM (SHA-256):</span>
                <code className="block bg-white px-2.5 py-1.5 rounded border border-outline-variant/30 font-mono text-[11px] text-primary break-all">
                  {selectedOrderForTermo.termoArremateHash || `SHA256:${selectedOrderForTermo.codigoPedido}`}
                </code>
              </div>
              {selectedOrderForTermo.comprovantePix && (
                <div className="pt-2 border-t border-surface-container">
                  <span className="text-on-surface-variant block mb-1">Identificação da transação PIX:</span>
                  <code className="block bg-secondary-container/20 px-2.5 py-1.5 rounded border border-secondary/30 font-mono text-[11px] text-secondary break-all">
                    {selectedOrderForTermo.comprovantePix}
                  </code>
                </div>
              )}
              {selectedOrderForTermo.motivoDisputa && (
                <div className="pt-2 border-t border-surface-container">
                  <span className="text-on-surface-variant block mb-1">Ocorrência / Mediação Escrow:</span>
                  <p className="bg-error-container/30 px-2.5 py-1.5 rounded border border-error/30 text-[11px] text-on-error-container">
                    {selectedOrderForTermo.motivoDisputa}
                  </p>
                </div>
              )}
            </div>

            {/* Documentos Fiscais SEFAZ (NF-e / DANFE / MDF-e) vinculados */}
            <div className="space-y-2.5 text-xs bg-surface-container-low p-4 rounded-xl border border-surface-container">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-on-surface uppercase flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-primary text-[18px]">receipt_long</span>
                  Documentos Fiscais Vinculados (SEFAZ)
                </span>
                <span className="text-[10px] font-bold text-secondary">
                  {fiscalDocs.filter((d) => d.orderId === selectedOrderForTermo.id).length} anexo(s)
                </span>
              </div>

              {fiscalDocs.filter((d) => d.orderId === selectedOrderForTermo.id).length === 0 ? (
                <p className="text-on-surface-variant text-[11px]">
                  Nenhuma NF-e / DANFE / MDF-e vinculada a este pedido ainda.
                </p>
              ) : (
                <div className="space-y-2">
                  {fiscalDocs
                    .filter((d) => d.orderId === selectedOrderForTermo.id)
                    .map((doc) => (
                      <div
                        key={doc.id}
                        className="p-2.5 bg-white rounded-lg border border-outline-variant/30 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-extrabold uppercase text-primary">
                            {doc.tipoDocumento.toUpperCase()}
                            {doc.numeroNf ? ` Nº ${doc.numeroNf}` : ''}
                            {doc.serie ? ` / Série ${doc.serie}` : ''}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-secondary-fixed text-on-secondary-fixed font-bold text-[10px] uppercase">
                            {doc.status}
                          </span>
                        </div>
                        <div className="font-mono text-[10px] text-on-surface-variant break-all">
                          Chave SEFAZ: {doc.chaveAcesso}
                        </div>
                        {doc.protocoloAutorizacao && (
                          <div className="font-mono text-[10px] text-on-surface-variant">
                            Protocolo: {doc.protocoloAutorizacao}
                          </div>
                        )}
                        {doc.danfeUrl && doc.danfeUrl.startsWith('https://') && (
                          <a
                            href={doc.danfeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-primary hover:underline"
                          >
                            <span className="material-symbols-outlined text-[14px]">open_in_new</span>
                            <span>Abrir DANFE / XML</span>
                          </a>
                        )}
                      </div>
                    ))}
                </div>
              )}

              {(isDemoMode ||
                selectedOrderForTermo.fornecedorId === user?.id ||
                isAuthorizedAdminProfile(profile)) && (
                <form
                  onSubmit={handleAttachFiscalDoc}
                  className="pt-3 mt-2 border-t border-surface-container space-y-2.5"
                >
                  <span className="block font-bold text-on-surface text-[11px] uppercase">
                    Vincular Nova NF-e / DANFE / MDF-e ao Pedido
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <select
                      value={fiscalTipo}
                      onChange={(e) => setFiscalTipo(e.target.value as FiscalDocumentType)}
                      className="bg-white px-2.5 py-2 rounded-lg border border-outline-variant/40 text-xs font-bold"
                    >
                      <option value="nfe">NF-e</option>
                      <option value="danfe">DANFE</option>
                      <option value="mdf">MDF-e</option>
                      <option value="cte">CT-e</option>
                    </select>
                    <input
                      type="number"
                      min="1"
                      placeholder="Nº NF (Ex: 42100)"
                      value={fiscalNumero}
                      onChange={(e) => setFiscalNumero(e.target.value)}
                      className="bg-white px-2.5 py-2 rounded-lg border border-outline-variant/40 text-xs"
                    />
                    <input
                      type="text"
                      maxLength={10}
                      placeholder="Série (Ex: 1)"
                      value={fiscalSerie}
                      onChange={(e) => setFiscalSerie(e.target.value)}
                      className="bg-white px-2.5 py-2 rounded-lg border border-outline-variant/40 text-xs"
                    />
                    <input
                      type="url"
                      placeholder="URL DANFE HTTPS (opcional)"
                      value={fiscalDanfeUrl}
                      onChange={(e) => setFiscalDanfeUrl(e.target.value)}
                      className="bg-white px-2.5 py-2 rounded-lg border border-outline-variant/40 text-xs"
                    />
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      required
                      maxLength={44}
                      placeholder="Chave de Acesso SEFAZ (44 dígitos numéricos)"
                      value={fiscalChave}
                      onChange={(e) => setFiscalChave(e.target.value.replace(/\D/g, '').slice(0, 44))}
                      className="flex-1 bg-white px-3 py-2 rounded-lg border border-outline-variant/40 text-xs font-mono"
                    />
                    <button
                      type="submit"
                      disabled={fiscalSubmitting}
                      className="px-4 py-2 bg-secondary hover:bg-secondary-container text-white hover:text-on-secondary-container font-bold rounded-lg text-xs shrink-0 disabled:opacity-50"
                    >
                      {fiscalSubmitting ? 'Registrando...' : '+ Anexar Documento'}
                    </button>
                  </div>
                  {fiscalFeedback && (
                    <p className="text-[11px] font-bold text-primary">{fiscalFeedback}</p>
                  )}
                </form>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2 bg-primary hover:bg-primary-container text-white font-bold rounded-xl text-xs flex items-center gap-1.5"
              >
                <span className="material-symbols-outlined text-[16px]">print</span>
                <span>Imprimir / Salvar PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedOrderForTermo(null)}
                className="px-4 py-2 border border-outline-variant/40 rounded-xl text-xs font-bold"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Abertura de Divergência / Disputa Escrow */}
      {disputeOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-surface-container-lowest rounded-2xl max-w-md w-full p-6 shadow-2xl border border-outline-variant/30 space-y-4">
            <div className="flex items-center justify-between border-b border-surface-container pb-3">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-error text-[22px]">gavel</span>
                <div>
                  <h3 className="font-extrabold text-base text-on-surface">
                    Bloqueio Preventivo Escrow
                  </h3>
                  <p className="text-xs text-on-surface-variant font-mono">
                    {disputeOrder.codigoPedido}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDisputeOrder(null)}
                className="text-on-surface-variant hover:text-on-surface"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <form onSubmit={handleOpenDispute} className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-on-surface uppercase mb-1">
                  Descreva a divergência na conferência / carga:
                </label>
                <textarea
                  rows={3}
                  required
                  minLength={5}
                  value={disputeReason}
                  onChange={(e) => setDisputeReason(e.target.value)}
                  placeholder="Ex: Divergência de quantidade na doca, avaria em 2 paletes ou data de validade abaixo do anunciado..."
                  className="w-full bg-surface-container-low px-3 py-2 rounded-xl border border-outline-variant/40 text-xs focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDisputeOrder(null)}
                  className="px-4 py-2 border border-outline-variant/40 rounded-xl font-bold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={disputeSubmitting || disputeReason.trim().length < 5}
                  className="px-4 py-2 bg-error text-white font-bold rounded-xl shadow-sm disabled:opacity-50"
                >
                  {disputeSubmitting ? 'Registrando...' : 'Bloquear Custódia & Abrir Disputa'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function PedidosPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 text-center">
          <div className="w-8 h-8 rounded-full border-4 border-primary/20 border-t-primary animate-spin mx-auto mb-3" />
          <p className="text-xs font-bold text-on-surface-variant">
            Carregando Histórico de Pedidos &amp; Dossiê Fiscal...
          </p>
        </div>
      }
    >
      <PedidosContent />
    </Suspense>
  );
}
